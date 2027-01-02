//! Read-only public Granola API. Unknown/private fields are never retained in typed output.
use serde::{de::DeserializeOwned, Deserialize};
use std::time::Duration;

const BASE: &str = "https://public-api.granola.ai/v1/";
const MAX_RESPONSE_BYTES: usize = 4 * 1024 * 1024;

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum GranolaError {
    #[error("Granola rejected the API key")]
    RejectedKey,
    #[error("Granola blocked access; check the key's scopes and workspace policy")]
    Forbidden,
    #[error("Granola note or requested content is missing or inaccessible")]
    NotFound,
    #[error("Granola rate limit reached; retry later")]
    RateLimited,
    #[error("Granola is unavailable; retry later")]
    Unavailable,
    #[error("Granola returned an invalid response")]
    InvalidResponse,
    #[error("Granola rejected the cursor; restart browsing notes")]
    InvalidCursor,
}

#[derive(Deserialize)]
pub struct Person {
    pub name: Option<String>,
    pub email: Option<String>,
}

#[derive(Deserialize)]
pub struct NoteSummary {
    pub id: String,
    pub title: Option<String>,
    pub owner: Person,
    pub created_at: String,
}

#[derive(Deserialize)]
pub struct NotePage {
    pub notes: Vec<NoteSummary>,
    #[serde(rename = "hasMore")]
    pub has_more: bool,
    pub cursor: Option<String>,
}

#[derive(Deserialize)]
pub struct CalendarEvent {
    pub scheduled_start_time: Option<String>,
}

#[derive(Deserialize)]
pub struct Note {
    pub id: String,
    pub title: Option<String>,
    pub created_at: String,
    pub web_url: String,
    pub calendar_event: Option<CalendarEvent>,
    pub attendees: Vec<Person>,
    pub summary_text: Option<String>,
    pub summary_markdown: Option<String>,
}

#[derive(Deserialize)]
pub struct TranscriptSpeaker {
    pub name: Option<String>,
    pub diarization_label: Option<String>,
    pub source: Option<String>,
    pub attribution: Option<String>,
}

#[derive(Deserialize)]
pub struct TranscriptItem {
    pub speaker: Option<TranscriptSpeaker>,
    pub text: String,
    pub start_time: Option<String>,
    pub end_time: Option<String>,
}

#[derive(Deserialize)]
pub struct TranscriptPage {
    pub transcript: Vec<TranscriptItem>,
    #[serde(rename = "hasMore")]
    pub has_more: bool,
    pub cursor: Option<String>,
}

#[derive(Clone)]
pub struct GranolaClient {
    http: reqwest::Client,
    base: reqwest::Url,
    timeout: Duration,
}

impl GranolaClient {
    pub fn new(http: reqwest::Client) -> Self {
        Self {
            http,
            base: reqwest::Url::parse(BASE).expect("constant Granola URL"),
            timeout: Duration::from_secs(20),
        }
    }

    pub async fn list(&self, key: &str, cursor: Option<&str>) -> Result<NotePage, GranolaError> {
        let mut url = self.base.join("notes").expect("constant relative URL");
        url.query_pairs_mut().append_pair("page_size", "30");
        if let Some(cursor) = cursor {
            url.query_pairs_mut().append_pair("cursor", cursor);
        }
        let page: NotePage = self.get(key, url).await?;
        if page.notes.len() > 30
            || (page.has_more
                && page
                    .cursor
                    .as_ref()
                    .is_none_or(|c| c.is_empty() || c.len() > 512))
        {
            return Err(GranolaError::InvalidResponse);
        }
        Ok(page)
    }

    pub async fn note(&self, key: &str, id: &str) -> Result<Note, GranolaError> {
        let mut url = self.base.clone();
        url.path_segments_mut()
            .map_err(|_| GranolaError::InvalidResponse)?
            .pop_if_empty()
            .push("notes")
            .push(id);
        // No include=transcript. Private fields, if returned, are ignored by serde.
        let note: Note = self.get(key, url).await?;
        if !note.id.eq_ignore_ascii_case(id) {
            return Err(GranolaError::InvalidResponse);
        }
        Ok(note)
    }

    pub async fn transcript(
        &self,
        key: &str,
        id: &str,
        cursor: Option<&str>,
    ) -> Result<TranscriptPage, GranolaError> {
        let mut url = self.base.clone();
        url.path_segments_mut()
            .map_err(|_| GranolaError::InvalidResponse)?
            .pop_if_empty()
            .push("notes")
            .push(id)
            .push("transcript");
        url.query_pairs_mut().append_pair("page_size", "100");
        if let Some(cursor) = cursor {
            url.query_pairs_mut().append_pair("cursor", cursor);
        }
        let page: TranscriptPage = self.get(key, url).await?;
        if page.transcript.len() > 100
            || (page.has_more
                && page.cursor.as_ref().is_none_or(|c| {
                    c.is_empty() || c.len() > 512 || !c.bytes().all(|b| b.is_ascii_graphic())
                }))
        {
            return Err(GranolaError::InvalidResponse);
        }
        Ok(page)
    }

    async fn get<T: DeserializeOwned>(
        &self,
        key: &str,
        url: reqwest::Url,
    ) -> Result<T, GranolaError> {
        let mut response = self
            .http
            .get(url)
            .bearer_auth(key)
            .timeout(self.timeout)
            .send()
            .await
            .map_err(|_| GranolaError::Unavailable)?;
        match response.status().as_u16() {
            200 => {}
            400 => return Err(GranolaError::InvalidCursor),
            401 => return Err(GranolaError::RejectedKey),
            403 => return Err(GranolaError::Forbidden),
            404 => return Err(GranolaError::NotFound),
            429 => return Err(GranolaError::RateLimited),
            _ => return Err(GranolaError::Unavailable),
        }
        if response
            .content_length()
            .is_some_and(|n| n > MAX_RESPONSE_BYTES as u64)
        {
            return Err(GranolaError::InvalidResponse);
        }
        let mut bytes = Vec::new();
        while let Some(chunk) = response
            .chunk()
            .await
            .map_err(|_| GranolaError::Unavailable)?
        {
            if bytes.len().saturating_add(chunk.len()) > MAX_RESPONSE_BYTES {
                return Err(GranolaError::InvalidResponse);
            }
            bytes.extend_from_slice(&chunk);
        }
        serde_json::from_slice(&bytes).map_err(|_| GranolaError::InvalidResponse)
    }
}

#[cfg(test)]
#[path = "../../../tests/unit/adapters/granola/tests.rs"]
mod tests;
