use super::*;
use crate::domains::documents::formats::{ParsedQuarryFile, QuarryFile};

#[test]
fn text_dispatch_preserves_filename_source_and_content_identity() {
    let bytes = b"# Evidence\n\n- [source](https://example.com)\n";
    let mut document_id = None;
    for filename in ["notes.md", "notes.Md", "notes.txt", "notes.TXT"] {
        let parsed = QuarryFile::from_bytes(filename, bytes.to_vec())
            .unwrap()
            .parse("deal-1")
            .unwrap();
        let ParsedQuarryFile::Text(assembly) = parsed else {
            panic!("expected text assembly");
        };
        assert_eq!(assembly.document.file_name, filename);
        assert_eq!(
            assembly.document.source_type,
            filename
                .split('.')
                .next_back()
                .unwrap()
                .to_ascii_lowercase()
        );
        assert_eq!(assembly.document.content_hash, sha256_hex(bytes));
        assert_eq!(assembly.document.file_size_bytes, bytes.len() as u64);
        assert!(assembly.document.local_path.is_none());
        assert_eq!(assembly.chunks[0].text.as_bytes(), bytes);
        if let Some(expected) = &document_id {
            assert_eq!(&assembly.document.document_id, expected);
        }
        document_id = Some(assembly.document.document_id);
    }
}

#[test]
fn text_chunks_preserve_unicode_markdown_and_exact_offsets() {
    let text = "# José 🏗️\r\n\r\n  - item\tvalue\n| key | value |\n".repeat(300);
    let bytes = format!("\u{feff}{text}");
    let assembly =
        parse_text_chunks_from_bytes(bytes.as_bytes(), "notes.md", None, "deal-1").unwrap();
    assert!(assembly.chunks.len() > 1);
    assert_eq!(
        assembly
            .chunks
            .iter()
            .map(|chunk| chunk.text.as_str())
            .collect::<String>(),
        text
    );
    assert_eq!(assembly.chunks.first().unwrap().start_offset, 0);
    assert_eq!(assembly.chunks.last().unwrap().end_offset, text.len());
    for (index, chunk) in assembly.chunks.iter().enumerate() {
        assert_eq!(chunk.sequence_number as usize, index + 1);
        assert_eq!(&text[chunk.start_offset..chunk.end_offset], chunk.text);
        assert_eq!(chunk.content_hash, sha256_hex(chunk.text.as_bytes()));
        assert_eq!(chunk.document_id, assembly.document.document_id);
        assert_eq!(chunk.deal_id, "deal-1");
        assert!(chunk.page_numbers.is_none() && chunk.section_title.is_none());
        assert!(chunk.embedding.is_none());
        assert!(chunk.token_count <= 800);
        if index > 0 {
            assert_eq!(assembly.chunks[index - 1].end_offset, chunk.start_offset);
        }
    }
    assert_eq!(
        assembly.document.token_count,
        assembly
            .chunks
            .iter()
            .map(|chunk| u64::from(chunk.token_count))
            .sum::<u64>()
    );
    let replay =
        parse_text_chunks_from_bytes(bytes.as_bytes(), "notes.md", None, "deal-1").unwrap();
    assert_eq!(assembly.chunks[0].chunk_id, replay.chunks[0].chunk_id);
}

#[test]
fn text_skips_whitespace_only_chunks_and_keeps_original_offsets() {
    let text = format!(
        "{}# Evidence José{}Second note{}",
        " ".repeat(40_000),
        "\n".repeat(40_000),
        "\u{2003}".repeat(40_000),
    );
    let bytes = format!("\u{feff}{text}");
    let assembly =
        parse_text_chunks_from_bytes(bytes.as_bytes(), "notes.md", None, "deal-1").unwrap();

    assert_eq!(parse_text_from_bytes(bytes.as_bytes()).unwrap(), text);
    assert!(assembly.chunks.len() >= 2);
    let mut previous_end = 0;
    for (index, chunk) in assembly.chunks.iter().enumerate() {
        assert!(!chunk.text.trim().is_empty());
        assert_eq!(chunk.sequence_number as usize, index + 1);
        assert_eq!(&text[chunk.start_offset..chunk.end_offset], chunk.text);
        assert!(text[previous_end..chunk.start_offset].trim().is_empty());
        assert_eq!(chunk.content_hash, sha256_hex(chunk.text.as_bytes()));
        assert!(chunk.token_count <= 800);
        assert!(chunk.text.len() <= 131_072);
        previous_end = chunk.end_offset;
    }
    assert!(text[previous_end..].trim().is_empty());
    assert_eq!(
        assembly.document.token_count,
        assembly
            .chunks
            .iter()
            .map(|chunk| u64::from(chunk.token_count))
            .sum::<u64>()
    );
}

#[test]
fn text_decoding_removes_only_one_leading_bom() {
    let text = "  # Heading\r\n\tJosé\u{feff}\n ";
    assert_eq!(parse_text_from_bytes(text.as_bytes()).unwrap(), text);
    assert_eq!(
        parse_text_from_bytes(format!("\u{feff}{text}").as_bytes()).unwrap(),
        text
    );
}

#[test]
fn text_rejects_invalid_encoding_nul_and_empty_content() {
    for (bytes, reason) in [
        (vec![0xff, 0xfe, 65, 0], "UTF-8"),
        (b"valid\0text".to_vec(), "NUL"),
        (b" \r\n\t".to_vec(), "non-whitespace"),
        (Vec::new(), "non-whitespace"),
        ("\u{feff} \u{2003}".as_bytes().to_vec(), "non-whitespace"),
    ] {
        assert!(parse_text_from_bytes(&bytes).unwrap_err().contains(reason));
        assert!(parse_text_chunks_from_bytes(&bytes, "notes.txt", None, "deal-1").is_err());
    }
}

#[test]
#[ignore = "large-input regression; run explicitly with --ignored"]
fn text_rejects_more_than_ten_thousand_chunks_before_embedding() {
    // Each digit and separating space is a token, exceeding 8,000,000 tokens.
    let text = "1 ".repeat(4_000_001);
    let error =
        parse_text_chunks_from_bytes(text.as_bytes(), "large.txt", None, "deal-1").unwrap_err();
    assert_eq!(error, "text document exceeds 10000 chunks");
}
