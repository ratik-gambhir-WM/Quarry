use std::path::Path;

use uuid::Uuid;

use super::text_chunking::token_bounded_ranges;
use crate::{
    domains::documents::model::{Document, DocumentChunk},
    shared::ids::{document_id_from_content, sha256_hex},
};

// Match canonical publication's per-document chunk limit before any provider work.
const MAX_TEXT_CHUNKS: usize = 10_000;

#[derive(Debug)]
pub struct TextAssembly {
    pub document: Document,
    pub chunks: Vec<DocumentChunk>,
}

/// Reads UTF-8 text without changing its contents, except for a leading BOM.
pub fn parse_text_from_bytes(bytes: &[u8]) -> Result<&str, String> {
    let text =
        std::str::from_utf8(bytes).map_err(|_| "text files must use UTF-8 encoding".to_string())?;
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    if text.contains('\0') {
        return Err("text files must not contain NUL characters".to_string());
    }
    if text.trim().is_empty() {
        return Err("text files must contain readable, non-whitespace text".to_string());
    }
    Ok(text)
}

/// Chunks the exact decoded text, omitting whitespace-only ranges.
/// Offsets still refer to the full decoded text, excluding a leading UTF-8 BOM.
pub fn parse_text_chunks_from_bytes(
    bytes: &[u8],
    file_name: &str,
    path: Option<&Path>,
    deal_id: &str,
) -> Result<TextAssembly, String> {
    let source_type = Path::new(file_name)
        .extension()
        .and_then(|extension| extension.to_str())
        .map(str::to_ascii_lowercase)
        .filter(|extension| matches!(extension.as_str(), "md" | "txt"))
        .ok_or_else(|| "text files must have an .md or .txt extension".to_string())?;
    let text = parse_text_from_bytes(bytes)?;
    let ranges = token_bounded_ranges(text);
    if ranges.len() > MAX_TEXT_CHUNKS {
        return Err(format!("text document exceeds {MAX_TEXT_CHUNKS} chunks"));
    }
    let content_hash = sha256_hex(bytes);
    let document_id = document_id_from_content(deal_id, &content_hash);
    let chunks: Vec<_> = ranges
        .into_iter()
        .filter(|range| !text[range.start_offset..range.end_offset].trim().is_empty())
        .enumerate()
        .map(|(index, range)| {
            let sequence_number = u32::try_from(index + 1).expect("text chunk count is bounded");
            let chunk_text = &text[range.start_offset..range.end_offset];
            let content_hash = sha256_hex(chunk_text.as_bytes());
            DocumentChunk {
                chunk_id: sha256_hex(
                    format!("{deal_id}\0{document_id}\0{sequence_number}\0{content_hash}")
                        .as_bytes(),
                ),
                document_id: document_id.clone(),
                deal_id: deal_id.to_string(),
                text: chunk_text.to_string(),
                embedding: None,
                sequence_number,
                page_numbers: None,
                section_title: None,
                start_offset: range.start_offset,
                end_offset: range.end_offset,
                token_count: u32::try_from(range.token_count)
                    .expect("text chunk tokens are bounded"),
                content_hash,
            }
        })
        .collect();
    let token_count = chunks
        .iter()
        .map(|chunk| u64::from(chunk.token_count))
        .sum();
    Ok(TextAssembly {
        document: Document {
            file_id: Uuid::new_v4().to_string(),
            document_id,
            deal_id: deal_id.to_string(),
            file_name: file_name.to_string(),
            source_type,
            local_path: path.map(|path| path.to_string_lossy().into_owned()),
            file_size_bytes: u64::try_from(bytes.len())
                .map_err(|_| "text file byte length exceeds the supported range".to_string())?,
            token_count,
            content_hash,
            rendered_pdf_path: None,
        },
        chunks,
    })
}

#[cfg(test)]
#[path = "../../../../tests/unit/domains/documents/formats/text_tests.rs"]
mod tests;
