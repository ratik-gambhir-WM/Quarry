use super::*;
use axum::{routing::get, Router};

impl GranolaClient {
    pub(crate) async fn mock(router: Router) -> (Self, tokio::task::JoinHandle<()>) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}/", listener.local_addr().unwrap());
        let task = tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
        (
            Self {
                http: reqwest::Client::new(),
                base: base.parse().unwrap(),
                // Lifecycle fixtures deliberately hold responses during SQL cleanup.
                // Deadline tests override this production-length timeout explicitly.
                timeout: Duration::from_secs(20),
            },
            task,
        )
    }
}

#[tokio::test]
async fn granola_client_maps_provider_errors_without_retaining_bodies() {
    for (status, expected) in [
        (400, GranolaError::InvalidCursor),
        (401, GranolaError::RejectedKey),
        (403, GranolaError::Forbidden),
        (404, GranolaError::NotFound),
        (429, GranolaError::RateLimited),
        (500, GranolaError::Unavailable),
    ] {
        let (client, server) = GranolaClient::mock(Router::new().route(
            "/notes",
            get(move || async move {
                (
                    axum::http::StatusCode::from_u16(status).unwrap(),
                    "sensitive upstream body",
                )
            }),
        ))
        .await;
        let result = client.list("synthetic-key", None).await;
        server.abort();
        assert_eq!(result.err(), Some(expected));
    }
}

#[tokio::test]
async fn granola_client_encodes_pagination_and_checks_response_integrity() {
    use axum::{extract::Query, http::HeaderMap, Json};
    let (client, server) =
        GranolaClient::mock(Router::new().route(
            "/notes",
            get(
                |headers: HeaderMap,
                 Query(query): Query<std::collections::HashMap<String, String>>| async move {
                    assert_eq!(headers["authorization"], "Bearer synthetic-key");
                    assert_eq!(query["cursor"], "a+/=?&");
                    assert_eq!(query["page_size"], "30");
                    Json(serde_json::json!({"notes":[],"hasMore":true,"cursor":"next"}))
                },
            ),
        ))
        .await;
    let page = client.list("synthetic-key", Some("a+/=?&")).await.unwrap();
    server.abort();
    assert!(page.has_more);
    assert_eq!(page.cursor.as_deref(), Some("next"));
    for body in [
        r#"{"notes":[]}"#,
        r#"{"notes":[],"hasMore":true,"cursor":null}"#,
        r#"{"notes":[{"id":"n"}],"hasMore":false,"cursor":null}"#,
    ] {
        let (client, server) =
            GranolaClient::mock(Router::new().route("/notes", get(move || async move { body })))
                .await;
        assert_eq!(
            client.list("synthetic-key", None).await.err(),
            Some(GranolaError::InvalidResponse)
        );
        server.abort();
    }
}

#[tokio::test]
async fn granola_client_bounds_time_and_response_bytes() {
    let (mut client, server) = GranolaClient::mock(Router::new().route(
        "/notes",
        get(|| async {
            tokio::time::sleep(Duration::from_secs(1)).await;
            "{}"
        }),
    ))
    .await;
    client.timeout = Duration::from_millis(10);
    assert_eq!(
        client.list("synthetic-key", None).await.err(),
        Some(GranolaError::Unavailable)
    );
    server.abort();
    let (client, server) = GranolaClient::mock(Router::new().route(
        "/notes",
        get(|| async { "x".repeat(MAX_RESPONSE_BYTES + 1) }),
    ))
    .await;
    assert_eq!(
        client.list("synthetic-key", None).await.err(),
        Some(GranolaError::InvalidResponse)
    );
    server.abort();
}

#[tokio::test]
async fn granola_transcript_client_preserves_speakers_timings_and_cursor() {
    use axum::{extract::Query, http::HeaderMap, Json};
    let (client, server) = GranolaClient::mock(Router::new().route(
        "/notes/not_1234567890abcd/transcript",
        get(|headers: HeaderMap, Query(query): Query<std::collections::HashMap<String, String>>| async move {
            assert_eq!(headers["authorization"], "Bearer synthetic-key");
            assert_eq!(query["page_size"], "100");
            assert_eq!(query["cursor"], "a+/=?&");
            Json(serde_json::json!({"transcript":[{"speaker":{"name":"Alice","diarization_label":"Speaker A","source":"microphone","attribution":"me"},"text":"Original words\nSecond line","start_time":"2026-12-30T12:00:00Z","end_time":null}],"hasMore":true,"cursor":"next"}))
        }),
    )).await;
    let page = client
        .transcript("synthetic-key", "not_1234567890abcd", Some("a+/=?&"))
        .await
        .unwrap();
    assert!(page.has_more);
    assert_eq!(page.cursor.as_deref(), Some("next"));
    let item = &page.transcript[0];
    assert_eq!(item.text, "Original words\nSecond line");
    assert_eq!(
        item.speaker.as_ref().unwrap().name.as_deref(),
        Some("Alice")
    );
    assert_eq!(item.start_time.as_deref(), Some("2026-12-30T12:00:00Z"));
    assert!(item.end_time.is_none());
    server.abort();
}

#[tokio::test]
async fn granola_transcript_client_rejects_incomplete_and_oversized_pages() {
    for body in [
        serde_json::json!({"transcript":[],"hasMore":true,"cursor":null}),
        serde_json::json!({"transcript":[],"hasMore":true,"cursor":"bad\ncursor"}),
        serde_json::json!({"transcript":[{"speaker":null}],"hasMore":false,"cursor":null}),
        serde_json::json!({"transcript":vec![serde_json::json!({"text":"words"});101],"hasMore":false,"cursor":null}),
    ] {
        let (client, server) = GranolaClient::mock(Router::new().route(
            "/notes/not_1234567890abcd/transcript",
            get(move || {
                let body = body.clone();
                async { axum::Json(body) }
            }),
        ))
        .await;
        assert_eq!(
            client
                .transcript("synthetic-key", "not_1234567890abcd", None)
                .await
                .err(),
            Some(GranolaError::InvalidResponse)
        );
        server.abort();
    }
}
