use super::*;
use crate::{
    adapters::postgres::client::PostgresClient,
    app::migrations::migrate,
    domains::{
        deals::{
            model::DealFields,
            repository::{CreateDealRecord, DealRepository},
        },
        documents::store::repository::DocumentStore,
        memberships::{model::DealRole, repository::MembershipRepository},
    },
};

#[tokio::test]
async fn durable_workers_process_files_concurrently_within_the_configured_limit() {
    use crate::adapters::openai::client::OpenAiClient;
    use axum::{routing::post, Json, Router};
    use serde_json::{json, Value};
    use tokio::sync::{mpsc, Semaphore};

    for concurrency in [1, 2] {
        let gate = Arc::new(Semaphore::new(0));
        let embeddings_gate = gate.clone();
        let (started, mut starts) = mpsc::unbounded_channel();
        let provider = Router::new()
            .route(
                "/decisions",
                post(|| async {
                    Json(json!({"answers": [
                        {"type":"choice","name":"primary_category","choice":"product_architecture"},
                        {"type":"choice","name":"secondary_category","choice":"none"}
                    ]}))
                }),
            )
            .route(
                "/embeddings",
                post(move |Json(body): Json<Value>| {
                    let gate = embeddings_gate.clone();
                    let started = started.clone();
                    async move {
                        started.send(()).unwrap();
                        gate.acquire().await.unwrap().forget();
                        let data = body["input"]
                            .as_array()
                            .unwrap()
                            .iter()
                            .enumerate()
                            .map(|(index, _)| json!({"index":index,"embedding":vec![0.5;1536]}))
                            .collect::<Vec<_>>();
                        Json(json!({"data":data,"usage":{"prompt_tokens":1,"total_tokens":1}}))
                    }
                }),
            );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let (stop, stopped) = tokio::sync::oneshot::channel();
        let server = tokio::spawn(async move {
            axum::serve(listener, provider)
                .with_graceful_shutdown(async {
                    let _ = stopped.await;
                })
                .await
                .unwrap();
        });
        let db = crate::domains::documents::test_support::database().await;
        let files = DocumentStore::new(db.clone());
        let queue = DocumentJobRepository {
            db: db.clone(),
            profile: files.profile().clone(),
        };
        let ingestion = Arc::new(DocumentIngestionService::new(
            files,
            queue.clone(),
            Some(Arc::new(OpenAiClient::with_embeddings_url(
                format!("http://{address}/embeddings"),
                crate::integration_support::prompt_catalog(),
                std::num::NonZeroUsize::new(1536).unwrap(),
            ))),
            "text-embedding-3-small".into(),
            "unused".into(),
            concurrency,
        ));
        let mut ids = Vec::new();
        for index in 0..3 {
            let (id, _) = queue
                .admit(
                    "DEAL-SQL".into(),
                    1,
                    UploadedDocument {
                        filename: format!("evidence-{index}.txt"),
                        bytes: format!("Synthetic architecture evidence {index}").into_bytes(),
                    },
                    true,
                )
                .await
                .unwrap();
            ids.push(id);
        }
        let jobs = DocumentJobService::new(ingestion.clone(), Duration::from_secs(600));
        for _ in 0..concurrency {
            tokio::time::timeout(Duration::from_secs(10), starts.recv())
                .await
                .unwrap()
                .unwrap();
        }
        // Provider calls remain blocked: multiple files must already be processing,
        // and workers must not claim the remaining input beyond the configured bound.
        let processing: i64 =
            sqlx::query_scalar("SELECT count(*) FROM document_jobs WHERE status='processing'")
                .fetch_one(db.pool())
                .await
                .unwrap();
        let queued: i64 =
            sqlx::query_scalar("SELECT count(*) FROM document_jobs WHERE status='queued'")
                .fetch_one(db.pool())
                .await
                .unwrap();
        assert_eq!(processing, concurrency as i64);
        assert_eq!(queued, (3 - concurrency) as i64);

        gate.add_permits(1);
        tokio::time::timeout(Duration::from_secs(10), starts.recv())
            .await
            .unwrap()
            .unwrap();
        // A completed attempt frees its worker for another queued file.
        gate.add_permits(3);
        tokio::time::timeout(Duration::from_secs(10), async {
            loop {
                let mut completed = 0;
                for id in &ids {
                    let job = queue.job(id).await.unwrap();
                    if let Some(result) = job.result {
                        assert!(result.success, "{:?}", result.error);
                        completed += 1;
                    }
                }
                if completed == ids.len() {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        })
        .await
        .unwrap();
        let weak = Arc::downgrade(&ingestion);
        drop(jobs);
        drop(ingestion);
        tokio::time::timeout(Duration::from_secs(5), async {
            while weak.upgrade().is_some() {
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        })
        .await
        .unwrap();
        stop.send(()).unwrap();
        server.await.unwrap();
        assert!(tokio::net::TcpStream::connect(address).await.is_err());
    }
}

#[tokio::test]
async fn current_members_can_observe_shared_jobs_and_revocation_stops_event_delivery() {
    let db = PostgresClient::test_database().await.unwrap();
    migrate(&db, Default::default()).await.unwrap();
    db.with_connection(async |connection| {
        connection.execute(
            "INSERT INTO users(id,username,email,first_name,last_name,password_hash) VALUES(1,'owner','owner@example.test','Test','Owner','unusable'),(2,'viewer','viewer@example.test','Test','Viewer','unusable'),(3,'outsider','outsider@example.test','Test','Outsider','unusable')", Vec::<crate::adapters::postgres::query::SqlValue>::new(),
        ).await?;
        Ok(())
     }).await.unwrap();
    let fields: DealFields = serde_json::from_value(serde_json::json!({
        "dealName": "Jobs",
        "dealCode": null,
        "engagementType": "buy_side",
        "transactionType": "unknown",
        "status": "pipeline",
        "startDate": null,
        "expectedCloseDate": null,
        "actualCloseDate": null,
        "engagementCompletedDate": null,
        "parties": [],
        "scopes": []
    }))
    .unwrap();
    DealRepository::new(db.clone())
        .create(CreateDealRecord {
            deal_id: "DEAL-JOBS".into(),
            user_id: 1,
            fields,
            local_path: None,
            sharepoint_link: None,
        })
        .await
        .unwrap();
    let memberships = MembershipRepository::new(db.clone());
    memberships
        .add_member(
            "DEAL-JOBS".into(),
            1,
            "viewer@example.test".into(),
            DealRole::Viewer,
        )
        .await
        .unwrap();
    let ingestion = Arc::new(DocumentIngestionService::new(
        DocumentStore::new(db.clone()),
        super::super::job_repository::DocumentJobRepository {
            db: db.clone(),
            profile: crate::domains::documents::store::search_repository::EmbeddingProfile::new(
                "text-embedding-3-small".into(),
                1536,
            ),
        },
        None,
        "test".into(),
        "test".into(),
        1,
    ));
    let jobs = Arc::new(DocumentJobService::new(
        ingestion.clone(),
        Duration::from_secs(60),
    ));
    let (id, _) = jobs
        .queue
        .admit(
            "DEAL-JOBS".into(),
            1,
            UploadedDocument {
                filename: "shared.pdf".into(),
                bytes: b"accepted input".to_vec(),
            },
            false,
        )
        .await
        .unwrap();
    assert!(jobs.subscribe_owned(&id, 2).await.is_ok());
    assert!(jobs.subscribe_owned(&id, 3).await.is_err());
    assert!(jobs.subscribe_owned("foreign-job", 2).await.is_err());
    let actor = crate::domains::identity::model::AuthenticatedUser {
        user: crate::domains::users::repository::UserRepository::new(db)
            .by_id(2)
            .await
            .unwrap()
            .unwrap(),
        token_hash: "synthetic".into(),
        expires_at: 4102444800,
    };
    let response = super::super::handler::process_document_job_events_handler(
        axum::Extension(actor),
        axum::extract::State(super::super::handler::DocumentIngestionHttpState {
            document_ingestion: ingestion,
            document_jobs: jobs.clone(),
        }),
        axum::extract::Path(id.clone()),
    )
    .await
    .unwrap();
    use axum::response::IntoResponse;
    use futures_util::StreamExt;
    let mut stream = response.into_response().into_body().into_data_stream();
    assert!(
        String::from_utf8(stream.next().await.unwrap().unwrap().to_vec())
            .unwrap()
            .contains("event: processing")
    );
    memberships
        .remove_member("DEAL-JOBS".into(), 1, 2, 1)
        .await
        .unwrap();
    assert!(tokio::time::timeout(Duration::from_secs(2), stream.next())
        .await
        .unwrap()
        .is_none());
    assert!(jobs.authorize_job(&id, 2).await.is_err());
}
