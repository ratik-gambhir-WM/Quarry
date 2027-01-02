use crate::app::http::error::{AppError, AppResult};

pub(super) fn key(key: &str) -> AppResult<()> {
    if key.is_empty() || key.len() > 4096 || !key.bytes().all(|b| b.is_ascii_graphic()) {
        return Err(AppError::bad_request(
            "apiKey must be 1–4096 visible ASCII characters",
        ));
    }
    Ok(())
}

pub(super) fn note(id: &str) -> AppResult<String> {
    let normalized = id.to_ascii_lowercase();
    if normalized.len() != 18
        || !normalized.starts_with("not_")
        || !normalized[4..].bytes().all(|b| b.is_ascii_alphanumeric())
    {
        return Err(AppError::bad_request("invalid Granola noteId"));
    }
    Ok(normalized)
}

pub(super) fn cursor(cursor: Option<&str>) -> AppResult<()> {
    if cursor
        .is_some_and(|c| c.is_empty() || c.len() > 512 || !c.bytes().all(|b| b.is_ascii_graphic()))
    {
        return Err(AppError::bad_request("invalid Granola cursor"));
    }
    Ok(())
}
