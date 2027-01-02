use super::*;
use crate::domains::documents::{
    ingestion::document_commit::tests::persist_test_document,
    store::{repository::DocumentStore, search_repository::EmbeddingProfile},
    test_support::{database, sample},
    UploadedDocument,
};

fn repository(db: PostgresClient) -> GranolaRepository {
    GranolaRepository::new(
        db.clone(),
        DocumentAdmissions {
            db,
            profile: EmbeddingProfile::new("text-embedding-3-small".into(), 1536),
        },
    )
}
async fn admit(
    repo: &GranolaRepository,
    text: &str,
    actor: i64,
) -> Result<ImportResult, RepositoryError> {
    let input = PreparedInput::new(UploadedDocument {
        filename: "meeting.md".into(),
        bytes: text.as_bytes().to_vec(),
    })
    .await?;
    repo.admit(
        "DEAL-SQL".into(),
        actor,
        "not_1234567890abcd".into(),
        ImportContent::Summary,
        "https://notes.granola.ai/d/synthetic".into(),
        input,
    )
    .await
}

#[tokio::test]
async fn granola_connections_replace_disconnect_and_isolate_owners() {
    let db = database().await;
    let repo = repository(db.clone());
    repo.save(1, vec![1; 40]).await.unwrap();
    assert!(repo.key(2).await.unwrap().is_none());
    repo.save(1, vec![2; 40]).await.unwrap();
    assert_eq!(repo.key(1).await.unwrap().unwrap(), vec![2; 40]);
    repo.disconnect(2).await.unwrap();
    assert!(repo.connected_at(1).await.unwrap().is_some());
    repo.disconnect(1).await.unwrap();
    assert!(repo.key(1).await.unwrap().is_none());
}

#[tokio::test]
async fn granola_import_admission_converges_and_retries_failed_pruned_jobs() {
    let db = database().await;
    let repo = repository(db.clone());
    let (a, b) = tokio::join!(admit(&repo, "original", 1), admit(&repo, "original", 1));
    let first = a.unwrap();
    assert_eq!(first, b.unwrap());
    assert_eq!(first, admit(&repo, "changed", 1).await.unwrap());
    let ImportResult::Job { job_id, .. } = first else {
        panic!()
    };
    assert!(matches!(
        admit(&repo, "denied", 2).await,
        Err(RepositoryError::NotFound(_))
    ));
    sqlx::query("INSERT INTO deal_memberships(deal_id,user_id,role,joined_at,updated_at) VALUES('DEAL-SQL',2,'contributor','now','now')").execute(db.pool()).await.unwrap();
    assert_eq!(
        admit(&repo, "other member cannot refresh", 2)
            .await
            .unwrap(),
        ImportResult::Job {
            job_id: job_id.clone(),
            filename: "meeting.md".into()
        }
    );
    sqlx::query("UPDATE document_jobs SET status='failed' WHERE job_id=$1")
        .bind(&job_id)
        .execute(db.pool())
        .await
        .unwrap();
    assert!(repo
        .imported("DEAL-SQL", 1, "not_1234567890abcd", ImportContent::Summary)
        .await
        .unwrap()
        .is_none());
    assert_eq!(
        admit(&repo, "original", 1).await.unwrap(),
        ImportResult::Job {
            job_id: job_id.clone(),
            filename: "meeting.md".into()
        }
    );
    sqlx::query("DELETE FROM document_jobs WHERE job_id=$1")
        .bind(&job_id)
        .execute(db.pool())
        .await
        .unwrap();
    let again = admit(&repo, "original", 1).await.unwrap();
    let ImportResult::Job {
        job_id: new_job, ..
    } = again
    else {
        panic!()
    };
    assert_ne!(new_job, job_id);
    let file_id: String = sqlx::query_scalar("SELECT file_id FROM document_jobs WHERE job_id=$1")
        .bind(&new_job)
        .fetch_one(db.pool())
        .await
        .unwrap();
    let (mut doc, chunks, bytes) = sample(&file_id, "DEAL-SQL", "original", 1);
    doc.file_name = "meeting.md".into();
    doc.source_type = "md".into();
    persist_test_document(
        &DocumentStore::new(db.clone()),
        "DEAL-SQL",
        1,
        doc,
        chunks,
        bytes,
        None,
    )
    .await
    .unwrap();
    sqlx::query("DELETE FROM document_jobs WHERE job_id=$1")
        .bind(&new_job)
        .execute(db.pool())
        .await
        .unwrap();
    assert_eq!(
        admit(&repo, "newer summary is not refreshed", 1)
            .await
            .unwrap(),
        ImportResult::Imported { file_id }
    );
    repo.disconnect(1).await.unwrap();
    assert!(repo
        .imported("DEAL-SQL", 1, "not_1234567890abcd", ImportContent::Summary)
        .await
        .unwrap()
        .is_some());
    sqlx::query("DELETE FROM deals WHERE deal_id='DEAL-SQL'")
        .execute(db.pool())
        .await
        .unwrap();
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM granola_imports")
        .fetch_one(db.pool())
        .await
        .unwrap();
    assert_eq!(count, 0);
}

#[tokio::test]
async fn granola_mapping_failure_rolls_back_document_admission() {
    let db = database().await;
    let repo = repository(db.clone());
    let input = PreparedInput::new(UploadedDocument {
        filename: "meeting.md".into(),
        bytes: b"synthetic summary".to_vec(),
    })
    .await
    .unwrap();
    // An invariant failure in the final mapping write must roll back the preceding job/identity.
    assert!(repo
        .admit(
            "DEAL-SQL".into(),
            1,
            "invalid-persisted-note-id".into(),
            ImportContent::Summary,
            "https://notes.granola.ai".into(),
            input
        )
        .await
        .is_err());
    for table in [
        "document_jobs",
        "document_input_identities",
        "granola_imports",
    ] {
        let count: i64 = sqlx::query_scalar(&format!("SELECT count(*) FROM {table}"))
            .fetch_one(db.pool())
            .await
            .unwrap();
        assert_eq!(count, 0);
    }
}

#[tokio::test]
async fn granola_summary_and_transcript_have_independent_import_identities() {
    let db = database().await;
    let repo = repository(db.clone());
    let summary = admit(&repo, "summary", 1).await.unwrap();
    let input = PreparedInput::new(UploadedDocument {
        filename: "transcript.md".into(),
        bytes: b"raw transcript".to_vec(),
    })
    .await
    .unwrap();
    let transcript = repo
        .admit(
            "DEAL-SQL".into(),
            1,
            "not_1234567890abcd".into(),
            ImportContent::Transcript,
            "https://notes.granola.ai".into(),
            input,
        )
        .await
        .unwrap();
    assert_ne!(summary, transcript);
    assert_eq!(
        repo.imported("DEAL-SQL", 1, "not_1234567890abcd", ImportContent::Summary)
            .await
            .unwrap(),
        Some(summary)
    );
    assert_eq!(
        repo.imported(
            "DEAL-SQL",
            1,
            "not_1234567890abcd",
            ImportContent::Transcript
        )
        .await
        .unwrap(),
        Some(transcript)
    );
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM granola_imports")
        .fetch_one(db.pool())
        .await
        .unwrap();
    assert_eq!(count, 2);
    assert!(
        sqlx::query("UPDATE granola_imports SET content_kind='invalid'")
            .execute(db.pool())
            .await
            .is_err()
    );
}
