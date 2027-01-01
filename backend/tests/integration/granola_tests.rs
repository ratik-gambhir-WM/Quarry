use crate::{
    adapters::{granola::GranolaClient, postgres::client::PostgresClient},
    app::http::auth::{authenticate, AuthBoundary},
    domains::{
        deals::deletion::{self, service::DealDeletionService, DeletionRepository},
        documents::{
            store::search_repository::EmbeddingProfile, test_support::database, DocumentAdmissions,
        },
        identity::{
            access::ResourceAccess, repository::IdentityRepository, service::IdentityService,
        },
        integrations::granola::{repository::GranolaRepository, route, service::GranolaService},
        memberships::{repository::MembershipRepository, service::DealAccessService},
        users::repository::UserRepository,
    },
};
use axum::{
    body::{to_bytes, Body},
    extract::Query,
    http::{Request, StatusCode},
    routing::get,
    Json, Router,
};
use serde_json::{json, Value};
use std::sync::{
    atomic::{AtomicUsize, Ordering},
    Arc,
};
use tower::ServiceExt;

async fn app(provider: Router) -> (Router, PostgresClient, tokio::task::JoinHandle<()>) {
    let db = database().await;
    let (client, server) = GranolaClient::mock(provider).await;
    let config = crate::integration_support::config([(
        "QUARRY_GRANOLA_ENCRYPTION_KEY",
        "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc=",
    )])
    .unwrap();
    let service = Arc::new(GranolaService::new(
        GranolaRepository::new(
            db.clone(),
            DocumentAdmissions {
                db: db.clone(),
                profile: EmbeddingProfile::new("text-embedding-3-small".into(), 1536),
            },
        ),
        client,
        config.granola_encryption_key.as_ref(),
    ));
    let identity = Arc::new(IdentityService::new(IdentityRepository::new(
        db.clone(),
        UserRepository::new(db.clone()),
    )));
    let policy = Arc::new(DealAccessService::new(MembershipRepository::new(
        db.clone(),
    )));
    let access = ResourceAccess::new(db.clone(), policy.clone());
    let deletions = DealDeletionService::new(
        DeletionRepository::new(db.clone()),
        policy.lifecycle().clone(),
        Arc::new(
            crate::domains::documents::viewing::service::StoredDocumentService::new(
                crate::domains::documents::store::repository::DocumentStore::new(db.clone()),
                crate::adapters::office::converter::OfficeConverter::new(None),
            ),
        ),
    );
    let router = Router::new().nest(
        "/api/v1",
        route::routes(service)
            .merge(deletion::route::routes(deletions))
            .route_layer(axum::middleware::from_fn_with_state(
                AuthBoundary { identity, access },
                authenticate,
            )),
    );
    (router, db, server)
}

async fn request(
    app: &Router,
    method: &str,
    path: &str,
    actor: i64,
    body: Value,
) -> (StatusCode, Value) {
    let mut req = Request::builder()
        .method(method)
        .uri(path)
        .header("content-type", "application/json");
    if actor > 0 {
        req = req
            .header(
                "authorization",
                format!("Bearer {}", if actor == 1 { "a" } else { "b" }.repeat(43)),
            )
            .header("x-user-id", actor.to_string());
    }
    let response = app
        .clone()
        .oneshot(req.body(Body::from(body.to_string())).unwrap())
        .await
        .unwrap();
    let status = response.status();
    let bytes = to_bytes(response.into_body(), 1024 * 1024).await.unwrap();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}
const ROOT: &str = "/api/v1/connections/granola";
const IMPORT: &str = "/api/v1/deals/DEAL-SQL/granola/import";

#[tokio::test]
async fn granola_http_unconfigured_bootstrap_exposes_status_and_explicit_failures() {
    let app = crate::integration_support::authenticated_test_application()
        .await
        .unwrap();
    assert_eq!(
        request(&app.router, "GET", ROOT, 1, Value::Null).await.1,
        json!({"available":false,"connected":false,"connectedAt":null})
    );
    assert_eq!(
        request(&app.router, "POST", ROOT, 1, json!({"apiKey":"synthetic"}))
            .await
            .0,
        StatusCode::SERVICE_UNAVAILABLE
    );
    assert_eq!(
        request(&app.router, "GET", &format!("{ROOT}/notes"), 1, Value::Null)
            .await
            .0,
        StatusCode::SERVICE_UNAVAILABLE
    );
    assert_eq!(
        request(&app.router, "DELETE", ROOT, 1, Value::Null).await.0,
        StatusCode::NO_CONTENT
    );
}

fn note() -> Value {
    json!({"id":"not_1234567890abcd","title":"Synthetic meeting","created_at":"2026-12-30T12:00:00Z","web_url":"https://notes.granola.ai/d/synthetic","calendar_event":null,"attendees":[],"summary_text":"Public summary","summary_markdown":null,"private_notes_text":"DO NOT IMPORT PRIVATE","private_notes_markdown":"DO NOT IMPORT PRIVATE","transcript":[{"text":"DO NOT IMPORT TRANSCRIPT"}]})
}

#[tokio::test]
async fn granola_http_connection_validation_isolation_and_import_contract() {
    let calls = Arc::new(AtomicUsize::new(0));
    let counted = calls.clone();
    let provider = Router::new().route("/notes",get(move |Query(query): Query<std::collections::HashMap<String,String>>| {
        counted.fetch_add(1,Ordering::SeqCst);
        async move { Json(json!({"notes":[{"id":"not_1234567890abcd","title":null,"owner":{"name":null},"created_at":"2026-12-30T12:00:00Z"}],"hasMore":true,"cursor":query.get("cursor").cloned().unwrap_or("next".into())})) }
    })).route("/notes/{id}",get(|Query(query): Query<std::collections::HashMap<String,String>>| async move { assert!(query.is_empty()); Json(note()) }));
    let (app, db, server) = app(provider).await;
    assert_eq!(
        request(&app, "GET", ROOT, 0, Value::Null).await.0,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        request(&app, "GET", ROOT, 1, Value::Null).await.1,
        json!({"available":true,"connected":false,"connectedAt":null})
    );
    assert_eq!(
        request(&app, "GET", &format!("{ROOT}/notes"), 1, Value::Null)
            .await
            .0,
        StatusCode::CONFLICT
    );
    for body in [
        json!({"apiKey":""}),
        json!({"apiKey":"bad\nkey"}),
        json!({"apiKey":"x","userId":2}),
    ] {
        assert_eq!(
            request(&app, "POST", ROOT, 1, body).await.0,
            StatusCode::BAD_REQUEST
        );
    }
    assert_eq!(calls.load(Ordering::SeqCst), 0);
    let (status, connected) =
        request(&app, "POST", ROOT, 1, json!({"apiKey":"synthetic-key"})).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(connected["connected"], true);
    assert!(connected["connectedAt"].is_string());
    assert_eq!(connected.as_object().unwrap().len(), 3);
    assert_eq!(
        request(&app, "GET", ROOT, 2, Value::Null).await.1["connected"],
        false
    );
    let encrypted: Vec<u8> =
        sqlx::query_scalar("SELECT encrypted_key FROM granola_connections WHERE user_id=1")
            .fetch_one(db.pool())
            .await
            .unwrap();
    assert!(!encrypted.windows(13).any(|w| w == b"synthetic-key"));
    let (_, page) = request(
        &app,
        "GET",
        &format!("{ROOT}/notes?cursor=a%2B%2F%3D"),
        1,
        Value::Null,
    )
    .await;
    assert_eq!(page["nextCursor"], "a+/=");
    assert_eq!(page["items"][0]["title"], Value::Null);
    assert_eq!(page["items"][0]["ownerName"], Value::Null);
    assert_eq!(
        request(
            &app,
            "GET",
            &format!("{ROOT}/notes?cursor="),
            1,
            Value::Null
        )
        .await
        .0,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        request(&app, "POST", IMPORT, 1, json!({"noteId":"../secret"}))
            .await
            .0,
        StatusCode::BAD_REQUEST
    );
    // Both a viewer and a non-member stop before a provider request.
    let before = calls.load(Ordering::SeqCst);
    assert_eq!(
        request(
            &app,
            "POST",
            IMPORT,
            2,
            json!({"noteId":"not_1234567890abcd"})
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );
    sqlx::query("INSERT INTO deal_memberships(deal_id,user_id,role,joined_at,updated_at) VALUES('DEAL-SQL',2,'viewer','now','now')").execute(db.pool()).await.unwrap();
    assert_eq!(
        request(
            &app,
            "POST",
            IMPORT,
            2,
            json!({"noteId":"not_1234567890abcd"})
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );
    assert_eq!(calls.load(Ordering::SeqCst), before);
    let (status, job) = request(
        &app,
        "POST",
        IMPORT,
        1,
        json!({"noteId":"NOT_1234567890ABCD"}),
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED);
    assert_eq!(job["filename"], "granola-not_1234567890abcd.md");
    assert!(job["jobId"].is_string());
    assert_eq!(
        request(
            &app,
            "POST",
            IMPORT,
            1,
            json!({"noteId":"not_1234567890abcd"})
        )
        .await
        .1,
        job
    );
    let input: Vec<u8> =
        sqlx::query_scalar("SELECT input_bytes FROM document_jobs WHERE job_id=$1")
            .bind(job["jobId"].as_str().unwrap())
            .fetch_one(db.pool())
            .await
            .unwrap();
    let text = String::from_utf8(input).unwrap();
    assert!(text.contains("Public summary"));
    assert!(!text.contains("DO NOT IMPORT"));
    assert_eq!(
        request(&app, "DELETE", ROOT, 1, Value::Null).await.0,
        StatusCode::NO_CONTENT
    );
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM granola_imports")
        .fetch_one(db.pool())
        .await
        .unwrap();
    assert_eq!(count, 1);
    assert_eq!(
        request(
            &app,
            "POST",
            IMPORT,
            1,
            json!({"noteId":"not_1234567890abcd"})
        )
        .await
        .0,
        StatusCode::CONFLICT
    );
    server.abort();
}

#[tokio::test]
async fn granola_http_provider_failures_are_sanitized_and_do_not_become_session_failures() {
    use axum::http::HeaderMap;
    use axum::response::IntoResponse;
    let saved_status = Arc::new(AtomicUsize::new(0));
    let selected = saved_status.clone();
    let provider = Router::new().route(
        "/notes",
        get(move |headers: HeaderMap| {
            let selected = selected.clone();
            async move {
                let mut code = headers["authorization"]
                    .to_str()
                    .unwrap()
                    .strip_prefix("Bearer ")
                    .unwrap()
                    .parse::<u16>()
                    .unwrap();
                if selected.load(Ordering::SeqCst) != 0 {
                    code = 401;
                }
                if code == 200 {
                    return Json(json!({"notes":[],"hasMore":false,"cursor":null})).into_response();
                }
                (
                    StatusCode::from_u16(code).unwrap(),
                    "private upstream diagnostic",
                )
                    .into_response()
            }
        }),
    );
    let (app, _db, server) = app(provider).await;
    for (upstream, expected) in [(401, 400), (403, 403), (404, 404), (429, 503), (500, 503)] {
        let (status, body) = request(
            &app,
            "POST",
            ROOT,
            1,
            json!({"apiKey":upstream.to_string()}),
        )
        .await;
        assert_eq!(status.as_u16(), expected);
        assert!(body["error"].as_str().unwrap().contains("Granola"));
        assert!(!body.to_string().contains("private upstream"));
    }
    // Saved-key rejection has a different contract from rejected connect input.
    assert_eq!(
        request(&app, "POST", ROOT, 1, json!({"apiKey":"200"}))
            .await
            .0,
        StatusCode::OK
    );
    saved_status.store(401, Ordering::SeqCst);
    assert_eq!(
        request(&app, "GET", &format!("{ROOT}/notes"), 1, Value::Null)
            .await
            .0,
        StatusCode::CONFLICT
    );
    server.abort();
}

#[tokio::test]
async fn granola_http_revocation_and_deletion_during_fetch_prevent_job_admission() {
    for deleting in [false, true] {
        use tokio::sync::Semaphore;
        let entered = Arc::new(Semaphore::new(0));
        let release = Arc::new(Semaphore::new(0));
        let e = entered.clone();
        let r = release.clone();
        let provider = Router::new()
            .route(
                "/notes",
                get(|| async { Json(json!({"notes":[],"hasMore":false,"cursor":null})) }),
            )
            .route(
                "/notes/{id}",
                get(move || {
                    let e = e.clone();
                    let r = r.clone();
                    async move {
                        e.add_permits(1);
                        r.acquire().await.unwrap().forget();
                        Json(note())
                    }
                }),
            );
        let (app, db, server) = app(provider).await;
        assert_eq!(
            request(&app, "POST", ROOT, 1, json!({"apiKey":"synthetic"}))
                .await
                .0,
            StatusCode::OK
        );
        let importing_app = app.clone();
        let task = tokio::spawn(async move {
            request(
                &importing_app,
                "POST",
                IMPORT,
                1,
                json!({"noteId":"not_1234567890abcd"}),
            )
            .await
        });
        entered.acquire().await.unwrap().forget();
        let expected = if deleting {
            let (status, receipt) = request(
                &app,
                "DELETE",
                "/api/v1/deals/DEAL-SQL?expectedRevision=1",
                1,
                Value::Null,
            )
            .await;
            assert_eq!(status, StatusCode::ACCEPTED);
            // Cleanup must complete while the Granola response is still held, proving no admission hold.
            tokio::time::timeout(std::time::Duration::from_secs(5), async {
                loop {
                    let (_, current) = request(
                        &app,
                        "GET",
                        receipt["statusUrl"].as_str().unwrap(),
                        1,
                        Value::Null,
                    )
                    .await;
                    if current["status"] == "completed" {
                        break;
                    }
                    tokio::time::sleep(std::time::Duration::from_millis(20)).await;
                }
            })
            .await
            .expect("slow provider must not delay deal deletion");
            StatusCode::NOT_FOUND
        } else {
            sqlx::query(
                "UPDATE deal_memberships SET role='viewer' WHERE deal_id='DEAL-SQL' AND user_id=1",
            )
            .execute(db.pool())
            .await
            .unwrap();
            StatusCode::FORBIDDEN
        };
        release.add_permits(1);
        assert_eq!(task.await.unwrap().0, expected);
        let count: i64 = sqlx::query_scalar("SELECT count(*) FROM document_jobs")
            .fetch_one(db.pool())
            .await
            .unwrap();
        assert_eq!(count, 0);
        server.abort();
    }
}

fn transcript_page(text: &str, more: bool) -> Value {
    json!({"transcript":[{"text":text,"speaker":{"name":"Alice","diarization_label":"Speaker A","source":"microphone","attribution":"me"},"start_time":"2026-12-30T12:00:00Z","end_time":"2026-12-30T12:01:00Z"}],"hasMore":more,"cursor":if more {Some("a+/=?&")}else{None}})
}

#[tokio::test]
async fn granola_http_imports_all_transcript_pages_separately_from_summary() {
    let calls = Arc::new(AtomicUsize::new(0));
    let counted = calls.clone();
    let provider = Router::new()
        .route(
            "/notes",
            get(|| async { Json(json!({"notes":[],"hasMore":false,"cursor":null})) }),
        )
        .route("/notes/{id}", get(|| async { Json(note()) }))
        .route(
            "/notes/{id}/transcript",
            get(
                move |Query(query): Query<std::collections::HashMap<String, String>>| {
                    counted.fetch_add(1, Ordering::SeqCst);
                    async move {
                        assert_eq!(query["page_size"], "100");
                        if let Some(cursor) = query.get("cursor") {
                            assert_eq!(cursor, "a+/=?&");
                            Json(transcript_page("Final original words", false))
                        } else {
                            Json(transcript_page("First original words", true))
                        }
                    }
                },
            ),
        );
    let (app, db, server) = app(provider).await;
    request(&app, "POST", ROOT, 1, json!({"apiKey":"synthetic"})).await;
    for body in [
        json!({"noteId":"not_1234567890abcd","content":"invalid"}),
        json!({"noteId":"not_1234567890abcd","content":null}),
    ] {
        assert_eq!(
            request(&app, "POST", IMPORT, 1, body).await.0,
            StatusCode::BAD_REQUEST
        );
    }
    sqlx::query("INSERT INTO deal_memberships(deal_id,user_id,role,joined_at,updated_at) VALUES('DEAL-SQL',2,'viewer','now','now')").execute(db.pool()).await.unwrap();
    assert_eq!(
        request(
            &app,
            "POST",
            IMPORT,
            2,
            json!({"noteId":"not_1234567890abcd","content":"transcript"})
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );
    assert_eq!(calls.load(Ordering::SeqCst), 0);
    let (status, transcript) = request(
        &app,
        "POST",
        IMPORT,
        1,
        json!({"noteId":"not_1234567890abcd","content":"transcript"}),
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED);
    assert_eq!(
        transcript["filename"],
        "granola-not_1234567890abcd-transcript.md"
    );
    assert_eq!(calls.load(Ordering::SeqCst), 2);
    let bytes: Vec<u8> =
        sqlx::query_scalar("SELECT input_bytes FROM document_jobs WHERE job_id=$1")
            .bind(transcript["jobId"].as_str().unwrap())
            .fetch_one(db.pool())
            .await
            .unwrap();
    let text = String::from_utf8(bytes).unwrap();
    assert!(text.contains("First original words"));
    assert!(text.contains("Final original words"));
    assert!(text.contains("Speaker A"));
    assert!(text.contains("2026-12-30T12:01:00Z"));
    assert!(!text.contains("Public summary"));
    assert!(!text.contains("DO NOT IMPORT"));
    assert_eq!(
        request(
            &app,
            "POST",
            IMPORT,
            1,
            json!({"noteId":"not_1234567890abcd","content":"transcript"})
        )
        .await
        .1,
        transcript
    );
    assert_eq!(calls.load(Ordering::SeqCst), 2);
    let (status, summary) = request(
        &app,
        "POST",
        IMPORT,
        1,
        json!({"noteId":"not_1234567890abcd"}),
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED);
    assert_ne!(summary["jobId"], transcript["jobId"]);
    server.abort();
}

#[tokio::test]
async fn granola_http_transcript_failures_never_admit_partial_content() {
    for failure in ["forbidden", "rejected", "empty", "repeated", "partial"] {
        let provider = Router::new()
            .route("/notes",get(||async{Json(json!({"notes":[],"hasMore":false,"cursor":null}))}))
            .route("/notes/{id}",get(||async{let mut n=note();n["summary_text"]=Value::Null;Json(n)}))
            .route("/notes/{id}/transcript",get(move |Query(query):Query<std::collections::HashMap<String,String>>|async move {
                use axum::response::IntoResponse;
                match failure {
                    "forbidden" => (StatusCode::FORBIDDEN,"sensitive provider body").into_response(),
                    "rejected" => (StatusCode::UNAUTHORIZED,"sensitive provider body").into_response(),
                    "empty" => Json(json!({"transcript":[],"hasMore":false,"cursor":null})).into_response(),
                    "partial" if query.contains_key("cursor") => (StatusCode::SERVICE_UNAVAILABLE,"sensitive provider body").into_response(),
                    _ => Json(transcript_page("First page only",true)).into_response(),
                }
            }));
        let (app, db, server) = app(provider).await;
        request(&app, "POST", ROOT, 1, json!({"apiKey":"synthetic"})).await;
        let (status, error) = request(
            &app,
            "POST",
            IMPORT,
            1,
            json!({"noteId":"not_1234567890abcd","content":"transcript"}),
        )
        .await;
        assert_eq!(
            status,
            match failure {
                "forbidden" => StatusCode::FORBIDDEN,
                "rejected" => StatusCode::CONFLICT,
                "empty" => StatusCode::NOT_FOUND,
                _ => StatusCode::SERVICE_UNAVAILABLE,
            }
        );
        assert!(!error.to_string().contains("sensitive provider body"));
        let count: i64 = sqlx::query_scalar("SELECT count(*) FROM document_jobs")
            .fetch_one(db.pool())
            .await
            .unwrap();
        assert_eq!(count, 0);
        assert_eq!(
            request(&app, "GET", ROOT, 1, Value::Null).await.0,
            StatusCode::OK
        );
        server.abort();
    }
}
