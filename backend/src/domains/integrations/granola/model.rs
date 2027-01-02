use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct ConnectInput {
    pub api_key: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct ImportInput {
    pub note_id: String,
    #[serde(default)]
    pub content: ImportContent,
}

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub(crate) enum ImportContent {
    #[default]
    Summary,
    Transcript,
}

impl ImportContent {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Summary => "summary",
            Self::Transcript => "transcript",
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ConnectionStatus {
    pub available: bool,
    pub connected: bool,
    pub connected_at: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct NoteItem {
    pub id: String,
    pub title: Option<String>,
    pub owner_name: Option<String>,
    pub created_at: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct NotesPage {
    pub items: Vec<NoteItem>,
    pub next_cursor: Option<String>,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(untagged)]
pub(crate) enum ImportResult {
    #[serde(rename_all = "camelCase")]
    Job { job_id: String, filename: String },
    #[serde(rename_all = "camelCase")]
    Imported { file_id: String },
}
