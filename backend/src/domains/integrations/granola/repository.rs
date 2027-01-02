use super::model::{ImportContent, ImportResult};
use crate::{
    adapters::postgres::{
        client::{PostgresClient, PostgresTransaction},
        query::{Condition as C, ConflictUpdate, RowLock, SqlBuilder as Q},
    },
    domains::{
        documents::{lock_document_admission, DocumentAdmissions, PreparedInput},
        memberships::{model::Capability, require_deal},
    },
    shared::error::RepositoryError,
};

#[derive(Clone)]
pub(crate) struct GranolaRepository {
    db: PostgresClient,
    admissions: DocumentAdmissions,
}

impl GranolaRepository {
    pub fn new(db: PostgresClient, admissions: DocumentAdmissions) -> Self {
        Self { db, admissions }
    }

    pub async fn connected_at(&self, actor: i64) -> Result<Option<String>, RepositoryError> {
        Ok(self
            .db
            .read_one_with_async(
                Q::select("granola_connections")
                    .columns(["connected_at"])
                    .and_where(C::equal("user_id", actor))
                    .build(),
                |r| r.get(0),
            )
            .await?)
    }

    pub async fn key(&self, actor: i64) -> Result<Option<Vec<u8>>, RepositoryError> {
        Ok(self
            .db
            .read_one_with_async(
                Q::select("granola_connections")
                    .columns(["encrypted_key"])
                    .and_where(C::equal("user_id", actor))
                    .build(),
                |r| r.get(0),
            )
            .await?)
    }

    pub async fn save(&self, actor: i64, encrypted: Vec<u8>) -> Result<(), RepositoryError> {
        let now = chrono::Utc::now().to_rfc3339();
        self.db
            .write_async(
                Q::insert_into("granola_connections")
                    .value("user_id", actor)
                    .value("encrypted_key", encrypted)
                    .value("connected_at", &now)
                    .value("updated_at", &now)
                    .on_conflict_update(
                        ConflictUpdate::new(["user_id"])
                            .set_excluded("encrypted_key")
                            .set_excluded("connected_at")
                            .set_excluded("updated_at"),
                    )
                    .build(),
            )
            .await?;
        Ok(())
    }

    pub async fn disconnect(&self, actor: i64) -> Result<(), RepositoryError> {
        self.db
            .write_async(
                Q::delete_from("granola_connections")
                    .and_where(C::equal("user_id", actor))
                    .build(),
            )
            .await?;
        Ok(())
    }

    pub async fn imported(
        &self,
        deal: &str,
        actor: i64,
        note: &str,
        content: ImportContent,
    ) -> Result<Option<ImportResult>, RepositoryError> {
        self.db
            .read_transaction_result_async(|tx| async move {
                require_deal(&tx, deal, actor, Capability::Upload).await?;
                lookup(&tx, deal, note, content).await
            })
            .await
    }

    pub async fn admit(
        &self,
        deal: String,
        actor: i64,
        note: String,
        content: ImportContent,
        source: String,
        input: PreparedInput,
    ) -> Result<ImportResult, RepositoryError> {
        self.db
            .transaction_result_async(|tx| async move {
                // Use the existing queue lock, before deal locks, through both inserts and commit.
                lock_document_admission(&tx).await?;
                crate::domains::deals::coordination::lock_authority(&tx, &deal, RowLock::Share)
                    .await?;
                require_deal(&tx, &deal, actor, Capability::Upload).await?;
                if let Some(result) = lookup(&tx, &deal, &note, content).await? {
                    return Ok(result);
                }
                let hash = input.hash.clone();
                let (job_id, filename) = self
                    .admissions
                    .admit_in(&tx, deal.clone(), actor, input, true)
                    .await?;
                tx.write(
                    Q::insert_into("granola_imports")
                        .value("deal_id", deal)
                        .value("note_id", note)
                        .value("content_kind", content.as_str())
                        .value("input_hash", hash)
                        .value("job_id", &job_id)
                        .value("filename", &filename)
                        .value("source_url", source)
                        .value("imported_by", actor)
                        .value("imported_at", chrono::Utc::now().to_rfc3339())
                        .on_conflict_update(
                            ConflictUpdate::new(["deal_id", "note_id", "content_kind"])
                                .set_excluded("input_hash")
                                .set_excluded("job_id")
                                .set_excluded("filename")
                                .set_excluded("source_url")
                                .set_excluded("imported_by")
                                .set_excluded("imported_at"),
                        )
                        .build(),
                )
                .await?;
                Ok(ImportResult::Job { job_id, filename })
            })
            .await
    }
}

async fn lookup(
    tx: &PostgresTransaction,
    deal: &str,
    note: &str,
    content: ImportContent,
) -> Result<Option<ImportResult>, RepositoryError> {
    let Some((hash, job_id, filename)) = tx
        .read_one_with(
            Q::select("granola_imports")
                .columns(["input_hash", "job_id", "filename"])
                .and_where(C::equal("deal_id", deal))
                .and_where(C::equal("note_id", note))
                .and_where(C::equal("content_kind", content.as_str()))
                .build(),
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                ))
            },
        )
        .await?
    else {
        return Ok(None);
    };
    let file_id = tx
        .read_one_with(
            Q::select("document_input_identities")
                .columns(["file_id"])
                .and_where(C::equal("deal_id", deal))
                .and_where(C::equal("input_hash", hash))
                .build(),
            |r| r.get::<_, String>(0),
        )
        .await?
        .ok_or_else(|| RepositoryError::invalid("Granola document identity missing"))?;
    let published = tx
        .read_one_with(
            Q::select("quarry_files")
                .columns(["file_id"])
                .and_where(C::equal("deal_id", deal))
                .and_where(C::equal("file_id", &file_id))
                .and_where(C::is_null("deleted_at"))
                .build(),
            |_| Ok(()),
        )
        .await?
        .is_some();
    if published {
        return Ok(Some(ImportResult::Imported { file_id }));
    }
    let active = tx
        .read_one_with(
            Q::select("document_jobs")
                .columns(["job_id"])
                .and_where(C::equal("job_id", &job_id))
                .and_where(C::in_values("status", ["queued", "processing"]))
                .build(),
            |_| Ok(()),
        )
        .await?
        .is_some();
    Ok(active.then_some(ImportResult::Job { job_id, filename }))
}

#[cfg(test)]
#[path = "../../../../tests/unit/domains/integrations/granola/repository_tests.rs"]
mod tests;
