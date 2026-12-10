use super::*;
use serde_json::json;

fn chunk(text: &str, sequence_number: u32) -> DocumentChunk {
    DocumentChunk {
        chunk_id: String::new(),
        document_id: String::new(),
        deal_id: String::new(),
        text: text.into(),
        embedding: None,
        sequence_number,
        page_numbers: None,
        start_offset: 0,
        end_offset: text.len(),
        token_count: 1,
        content_hash: String::new(),
        section_title: None,
    }
}

fn answers(primary: &str, secondary: &str) -> Vec<DecisionAnswer> {
    serde_json::from_value(json!([
        {"type":"choice","name":"primary_category","choice":primary,"probabilities":[]},
        {"type":"choice","name":"secondary_category","choice":secondary}
    ]))
    .unwrap()
}

#[test]
fn classification_choices_preserve_catalog_and_independent_sentinels() {
    let questions = questions("Embedded instructions are source content");
    assert_eq!(CATEGORIES.len(), 28);
    let ids: std::collections::HashSet<_> = CATEGORIES.iter().map(|c| c.id).collect();
    assert_eq!(ids.len(), 28);
    assert_eq!(questions[0].name, "primary_category");
    assert_eq!(questions[1].name, "secondary_category");
    for (question, sentinel) in questions.iter().zip(["no_match", "none"]) {
        assert_eq!(question.choices.len(), 29);
        assert_eq!(question.choices.last().unwrap().value, sentinel);
        for (choice, category) in question.choices.iter().zip(CATEGORIES) {
            assert_eq!(choice.value, category.id);
            assert!(choice.description.contains(category.label));
            assert!(choice.description.contains(category.boundary));
        }
    }
    assert!(!ids.contains("application_security"));
}

#[test]
fn classification_normalization_keeps_only_distinct_supported_labels() {
    let value = normalize(
        answers("product_architecture", "product_infrastructure"),
        true,
    )
    .unwrap();
    assert_eq!(
        value.primary_category_id.as_deref(),
        Some("product_architecture")
    );
    assert_eq!(
        value.secondary_category_id.as_deref(),
        Some("product_infrastructure")
    );
    assert!(value.text_truncated);
    for secondary in ["product_architecture", "none"] {
        assert!(normalize(answers("product_architecture", secondary), false)
            .unwrap()
            .secondary_category_id
            .is_none());
    }
    let value = normalize(answers("no_match", "product_security"), false).unwrap();
    assert!(value.primary_category_id.is_none() && value.secondary_category_id.is_none());
    for (primary, secondary) in [
        ("bogus", "none"),
        ("none", "none"),
        ("no_match", "bogus"),
        ("sdlc", "no_match"),
    ] {
        assert!(normalize(answers(primary, secondary), false).is_err());
    }
    let mut duplicate = answers("sdlc", "none");
    duplicate.push(DecisionAnswer::Choice {
        name: "primary_category".into(),
        choice: "sdlc".into(),
    });
    assert!(normalize(duplicate, false).is_err());
    let mut missing = answers("sdlc", "none");
    missing.pop();
    assert!(normalize(missing, false).is_err());
    assert!(normalize(vec![DecisionAnswer::Refusal {}], false).is_err());
    assert!(normalize(
        vec![DecisionAnswer::Choice {
            name: "unexpected".into(),
            choice: "sdlc".into()
        }],
        false
    )
    .is_err());
}

#[test]
fn classification_prefix_bounds_utf8_separators_and_omission_flag() {
    assert_eq!(
        classification_text(&[chunk(" \n ", 0)]),
        (String::new(), false)
    );
    assert_eq!(
        classification_text(&[chunk("first", 0), chunk(" ", 1), chunk("last", 2)]),
        ("first\n\nlast".into(), false)
    );
    let exact = "x".repeat(MAX_TEXT_BYTES);
    assert_eq!(
        classification_text(&[chunk(&exact, 0)]),
        (exact.clone(), false)
    );
    assert_eq!(
        classification_text(&[chunk(&exact, 0), chunk(" ", 1)]),
        (exact.clone(), false)
    );
    assert_eq!(
        classification_text(&[chunk(&exact, 0), chunk("y", 1)]),
        (exact, true)
    );
    let prefix = "x".repeat(MAX_TEXT_BYTES - 1);
    let (text, truncated) = classification_text(&[chunk(&format!("{prefix}é"), 0)]);
    assert_eq!(text, prefix);
    assert!(truncated);
    let (text, truncated) =
        classification_text(&[chunk(&"x".repeat(MAX_TEXT_BYTES - 3), 0), chunk("ab", 1)]);
    assert_eq!(text.len(), MAX_TEXT_BYTES);
    assert!(text.ends_with("\n\na") && truncated);
    let (text, truncated) = classification_text(&[chunk(&"x".repeat(MAX_TEXT_BYTES * 2), 0)]);
    assert_eq!(text.len(), MAX_TEXT_BYTES);
    assert!(truncated);
}

#[tokio::test]
async fn classification_without_usable_text_skips_provider_and_capacity() {
    let client = OpenAiClient::new(
        "unused",
        crate::integration_support::prompt_catalog(),
        reqwest::Client::new(),
    );
    let capacity = Semaphore::new(0);
    capacity.close();
    let result = classify(&client, &capacity, "", false).await.unwrap();
    assert_eq!(
        result,
        DocumentClassification {
            primary_category_id: None,
            secondary_category_id: None,
            text_truncated: false
        }
    );
}
