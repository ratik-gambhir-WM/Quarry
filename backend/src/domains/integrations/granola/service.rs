use super::{credentials::Credentials, model::*, repository::GranolaRepository};
use crate::{
    adapters::granola::{GranolaClient, GranolaError, Note, TranscriptItem},
    app::config::{GranolaEncryptionKey, SecretString},
    domains::documents::{PreparedInput, UploadedDocument},
    shared::error::{ServiceError, ServiceResult},
};

const MAX_IMPORT_BYTES: usize = 2 * 1024 * 1024;
const MAX_TRANSCRIPT_PAGES: usize = 100;

pub(crate) struct GranolaService {
    repository: GranolaRepository,
    client: GranolaClient,
    credentials: Option<Credentials>,
}

impl GranolaService {
    pub fn new(
        repository: GranolaRepository,
        client: GranolaClient,
        key: Option<&GranolaEncryptionKey>,
    ) -> Self {
        Self {
            repository,
            client,
            credentials: key.map(|key| Credentials::new(key.bytes())),
        }
    }

    fn credentials(&self) -> ServiceResult<&Credentials> {
        self.credentials
            .as_ref()
            .ok_or_else(|| ServiceError::unavailable("Granola integration is not configured"))
    }

    pub async fn status(&self, actor: i64) -> ServiceResult<ConnectionStatus> {
        let connected_at = self.repository.connected_at(actor).await?;
        Ok(ConnectionStatus {
            available: self.credentials.is_some(),
            connected: connected_at.is_some(),
            connected_at,
        })
    }

    pub async fn connect(&self, actor: i64, key: SecretString) -> ServiceResult<ConnectionStatus> {
        let credentials = self.credentials()?;
        self.client
            .list(key.expose(), None)
            .await
            .map_err(|e| provider_error(e, true))?;
        let encrypted = credentials.encrypt(actor, key.expose())?;
        self.repository.save(actor, encrypted).await?;
        self.status(actor).await
    }

    pub async fn disconnect(&self, actor: i64) -> ServiceResult<()> {
        Ok(self.repository.disconnect(actor).await?)
    }

    async fn key(&self, actor: i64) -> ServiceResult<SecretString> {
        let credentials = self.credentials()?;
        let encrypted = self.repository.key(actor).await?.ok_or_else(|| {
            ServiceError::Conflict("Connect your personal Granola account first".into())
        })?;
        credentials.decrypt(actor, encrypted)
    }

    pub async fn notes(&self, actor: i64, cursor: Option<&str>) -> ServiceResult<NotesPage> {
        let key = self.key(actor).await?;
        let page = self
            .client
            .list(key.expose(), cursor)
            .await
            .map_err(|e| provider_error(e, false))?;
        Ok(NotesPage {
            items: page
                .notes
                .into_iter()
                .map(|n| NoteItem {
                    id: n.id.to_ascii_lowercase(),
                    title: n.title,
                    owner_name: n.owner.name,
                    created_at: n.created_at,
                })
                .collect(),
            next_cursor: if page.has_more { page.cursor } else { None },
        })
    }

    pub async fn import(
        &self,
        deal: String,
        actor: i64,
        note_id: String,
        content: ImportContent,
    ) -> ServiceResult<ImportResult> {
        let key = self.key(actor).await?;
        if let Some(result) = self
            .repository
            .imported(&deal, actor, &note_id, content)
            .await?
        {
            return Ok(result);
        }
        let note = self
            .client
            .note(key.expose(), &note_id)
            .await
            .map_err(|e| provider_error(e, false))?;
        let bytes = match content {
            ImportContent::Summary => markdown(&note)?,
            ImportContent::Transcript => tokio::time::timeout(
                std::time::Duration::from_secs(60),
                self.transcript_markdown(key.expose(), &note),
            )
            .await
            .map_err(|_| {
                ServiceError::unavailable("Granola transcript import timed out; retry later")
            })??,
        };
        let input = PreparedInput::new(UploadedDocument {
            filename: match content {
                ImportContent::Summary => format!("granola-{note_id}.md"),
                ImportContent::Transcript => format!("granola-{note_id}-transcript.md"),
            },
            bytes,
        })
        .await?;
        // Admission rechecks Upload after provider I/O and fences deletion/changed membership.
        Ok(self
            .repository
            .admit(deal, actor, note_id, content, note.web_url, input)
            .await?)
    }

    async fn transcript_markdown(&self, key: &str, note: &Note) -> ServiceResult<Vec<u8>> {
        let mut text = metadata(note)?;
        text.push_str("## Raw transcript\n\n");
        let mut cursor = None;
        let mut seen = std::collections::HashSet::new();
        let mut has_text = false;
        for _ in 0..MAX_TRANSCRIPT_PAGES {
            let page = self
                .client
                .transcript(key, &note.id, cursor.as_deref())
                .await
                .map_err(|e| provider_error(e, false))?;
            for item in page.transcript {
                if !item.text.trim().is_empty() {
                    has_text = true;
                }
                append_transcript(&mut text, item)?;
            }
            if !page.has_more {
                if !has_text {
                    return Err(ServiceError::not_found("Granola note has no transcript"));
                }
                return Ok(text.into_bytes());
            }
            let next = page.cursor.ok_or_else(|| {
                ServiceError::unavailable("Granola returned an invalid transcript cursor")
            })?;
            if !seen.insert(next.clone()) {
                return Err(ServiceError::unavailable(
                    "Granola repeated a transcript page; retry later",
                ));
            }
            cursor = Some(next);
        }
        Err(ServiceError::unavailable(
            "Granola transcript exceeds the 100-page import limit",
        ))
    }
}

fn provider_error(error: GranolaError, connecting: bool) -> ServiceError {
    match error {
        GranolaError::RejectedKey if connecting => {
            ServiceError::validation("Granola rejected the API key")
        }
        GranolaError::RejectedKey => {
            ServiceError::Conflict("Granola rejected the saved key; reconnect your account".into())
        }
        GranolaError::Forbidden => ServiceError::ProviderForbidden(error.to_string()),
        GranolaError::NotFound => ServiceError::not_found(error.to_string()),
        GranolaError::InvalidCursor => ServiceError::validation(error.to_string()),
        error => ServiceError::unavailable(error.to_string()),
    }
}

fn markdown(note: &Note) -> ServiceResult<Vec<u8>> {
    // Loaded upstream content is checked here rather than at the incoming HTTP boundary.
    let summary = note
        .summary_markdown
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| {
            note.summary_text
                .as_deref()
                .filter(|s| !s.trim().is_empty())
        })
        .ok_or_else(|| ServiceError::not_found("Granola note has no summary"))?;
    let mut text = metadata(note)?;
    text.push_str(summary.trim());
    text.push('\n');
    if text.len() > MAX_IMPORT_BYTES {
        return Err(ServiceError::unavailable(
            "Granola summary exceeds the import size limit",
        ));
    }
    Ok(text.into_bytes())
}

fn metadata(note: &Note) -> ServiceResult<String> {
    let url = url::Url::parse(&note.web_url)
        .map_err(|_| ServiceError::unavailable("Granola returned an invalid source URL"))?;
    if url.scheme() != "https"
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err(ServiceError::unavailable(
            "Granola returned an invalid source URL",
        ));
    }
    let date = note
        .calendar_event
        .as_ref()
        .and_then(|e| e.scheduled_start_time.as_deref())
        .unwrap_or(&note.created_at);
    let attendees = note
        .attendees
        .iter()
        .filter_map(|p| p.name.as_deref().or(p.email.as_deref()))
        .map(single_line)
        .collect::<Vec<_>>()
        .join(", ");
    Ok(format!(
        "# {}\n\nDate: {}\n\nAttendees: {}\n\nSource: <{}>\n\n",
        single_line(note.title.as_deref().unwrap_or("Untitled Granola note")),
        single_line(date),
        attendees,
        url,
    ))
}

fn append_transcript(text: &mut String, item: TranscriptItem) -> ServiceResult<()> {
    let speaker = item.speaker.as_ref();
    let name = speaker
        .and_then(|s| s.name.as_deref())
        .or_else(|| speaker.and_then(|s| s.diarization_label.as_deref()))
        .unwrap_or("Unknown speaker");
    // Metadata needs the upstream response; validate it here before rendering untrusted content.
    let start = item.start_time.as_deref().unwrap_or("Unknown time");
    let end = item.end_time.as_deref().unwrap_or("Unknown time");
    let source = speaker
        .and_then(|s| s.source.as_deref())
        .unwrap_or("unknown");
    let attribution = speaker
        .and_then(|s| s.attribution.as_deref())
        .unwrap_or("unknown");
    let label = speaker
        .and_then(|s| s.diarization_label.as_deref())
        .unwrap_or("unknown");
    let overhead = [name, start, end, source, attribution, label]
        .iter()
        .map(|s| s.len())
        .sum::<usize>();
    if text
        .len()
        .saturating_add(item.text.len())
        .saturating_add(overhead)
        .saturating_add(100)
        > MAX_IMPORT_BYTES
    {
        return Err(ServiceError::unavailable(
            "Granola transcript exceeds the 2 MiB import size limit",
        ));
    }
    use std::fmt::Write;
    writeln!(
        text,
        "[{} – {}] {} (speaker: {}; source: {}; attribution: {})\n\n{}\n",
        single_line(start),
        single_line(end),
        single_line(name),
        single_line(label),
        single_line(source),
        single_line(attribution),
        item.text,
    )
    .expect("writing to String cannot fail");
    Ok(())
}

fn single_line(text: &str) -> String {
    text.chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect()
}

#[cfg(test)]
#[path = "../../../../tests/unit/domains/integrations/granola/service_tests.rs"]
mod tests;
