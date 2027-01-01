use super::*;

fn note() -> Note {
    serde_json::from_value(serde_json::json!({
        "id":"not_1234567890abcd","title":"Meeting","created_at":"2026-12-30T12:00:00Z",
        "web_url":"https://notes.granola.ai/d/synthetic","calendar_event":{"scheduled_start_time":"2026-12-29T10:00:00Z"},
        "attendees":[{"name":"Person","email":"person@example.invalid"}],
        "summary_markdown":"## Summary\n\nPublic summary", "summary_text":"Plain summary",
        "private_notes_markdown":"PRIVATE MARKER", "private_notes_text":"PRIVATE MARKER",
        "transcript":[{"text":"TRANSCRIPT MARKER"}]
    })).unwrap()
}

#[test]
fn granola_markdown_is_deterministic_and_excludes_private_content() {
    let mut note = note();
    let rendered = markdown(&note).unwrap();
    assert_eq!(rendered, markdown(&note).unwrap());
    let text = String::from_utf8(rendered).unwrap();
    assert_eq!(text, "# Meeting\n\nDate: 2026-12-29T10:00:00Z\n\nAttendees: Person\n\nSource: <https://notes.granola.ai/d/synthetic>\n\n## Summary\n\nPublic summary\n");
    assert!(!text.contains("PRIVATE"));
    assert!(!text.contains("TRANSCRIPT"));
    note.calendar_event = None;
    note.summary_markdown = None;
    let text = String::from_utf8(markdown(&note).unwrap()).unwrap();
    assert!(text.contains("2026-12-30T12:00:00Z"));
    assert!(text.contains("Plain summary"));
    note.summary_text = None;
    assert!(matches!(markdown(&note), Err(ServiceError::NotFound(_))));
}

#[test]
fn granola_provider_errors_never_expire_quarry_sessions() {
    for connecting in [true, false] {
        let rejected = provider_error(GranolaError::RejectedKey, connecting);
        assert!(matches!(
            rejected,
            ServiceError::Validation(_) | ServiceError::Conflict(_)
        ));
        assert!(matches!(
            provider_error(GranolaError::RateLimited, connecting),
            ServiceError::Unavailable(_)
        ));
        assert!(matches!(
            provider_error(GranolaError::Forbidden, connecting),
            ServiceError::ProviderForbidden(_)
        ));
    }
}

#[test]
fn granola_transcript_render_preserves_raw_words_and_available_metadata() {
    let mut text = String::new();
    append_transcript(&mut text, serde_json::from_value(serde_json::json!({
        "speaker":{"name":"Alice","diarization_label":"Speaker A","source":"microphone","attribution":"me"},
        "text":"Raw words\nA second line.","start_time":"2026-12-30T12:00:00Z","end_time":"2026-12-30T12:00:05Z"
    })).unwrap()).unwrap();
    assert!(text.contains("[2026-12-30T12:00:00Z – 2026-12-30T12:00:05Z] Alice"));
    assert!(text.contains("speaker: Speaker A; source: microphone; attribution: me"));
    assert!(text.contains("Raw words\nA second line."));
    append_transcript(
        &mut text,
        serde_json::from_value(serde_json::json!({"text":"Untimed","speaker":null})).unwrap(),
    )
    .unwrap();
    assert!(text.contains("Unknown time"));
    assert!(text.contains("Unknown speaker"));
    assert!(append_transcript(
        &mut text,
        serde_json::from_value(serde_json::json!({"text":"x".repeat(MAX_IMPORT_BYTES)})).unwrap()
    )
    .is_err());
}
