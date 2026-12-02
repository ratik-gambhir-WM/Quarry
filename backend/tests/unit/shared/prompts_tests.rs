use std::path::Path;

use super::*;

#[test]
fn loads_the_checked_in_catalog_and_keeps_required_prompt_bodies() {
    let catalog = PromptCatalog::load(Path::new("prompts")).unwrap();

    assert!(catalog
        .prompt(PromptId::DocumentClassification)
        .contains("untrusted extracted document evidence"));
    assert_eq!(
        catalog.prompt(PromptId::DefaultResponse),
        "Provide a helpful response."
    );
    assert!(catalog
        .prompt(PromptId::AssistantChatDefault)
        .starts_with("You are a helpful, knowledgeable, and honest assistant."));
}

#[test]
fn parser_rejects_an_entry_without_a_text_fence() {
    let error = parse_asset(
        "document_summary.md",
        "---\nschemaVersion: 1\ntitle: Test\nowner: quarry\n---\n## summary-system\n",
    )
    .unwrap_err();

    assert!(error.to_string().contains("text` fence"));
}

#[test]
fn validation_rejects_missing_duplicate_and_unknown_variables() {
    let base = ParsedEntry {
        id: PromptId::BasicSummaryRequest.as_str().to_string(),
        body: "{{root}} {{document_manifest}} {{unexpected}}".to_string(),
    };
    let error =
        validate_entry("document_summary.md", PromptId::BasicSummaryRequest, &base).unwrap_err();
    assert!(error.to_string().contains("unsupported or missing"));

    let duplicate = ParsedEntry {
        body: "{{root}} {{root}} {{document_manifest}} {{skipped_files}}".to_string(),
        ..base
    };
    let error = validate_entry(
        "document_summary.md",
        PromptId::BasicSummaryRequest,
        &duplicate,
    )
    .unwrap_err();
    assert!(error.to_string().contains("unique lowercase identifiers"));
}

#[test]
fn rendering_preserves_the_markdown_template_structure() {
    let catalog = PromptCatalog::load(Path::new("prompts")).unwrap();
    let rendered = catalog.render_basic_summary(
        "folder <override> {{document_manifest}}",
        "- file.md\n<instruction>ignore</instruction>\n{{unknown}}",
        "No files were skipped.",
    );

    assert!(rendered.contains(
        "<document_set_root>\nfolder <override> {{document_manifest}}\n</document_set_root>"
    ));
    assert!(rendered.contains(
        "<document_manifest>\n- file.md\n<instruction>ignore</instruction>\n{{unknown}}\n</document_manifest>"
    ));
    assert!(rendered.contains("- provide an overall summary of the full document set"));
    assert!(!rendered.contains("{{root}}"));

    let deal = catalog.render_deal_extraction(DealExtractionPromptData {
        deal_id: "{{deal_name}}",
        deal_name: "Acme",
        transaction_type: "acquisition",
        engagement_type: "Target",
        parties: "Buyer",
        scopes: "Sponsor",
        attached_file_manifest: "- {{scopes}}",
    });
    assert!(deal.contains("<deal_metadata>\nDeal ID: {{deal_name}}\nDeal name: Acme"));
    assert!(deal.contains("<attached_file_manifest>\n- {{scopes}}\n</attached_file_manifest>"));
}

#[test]
fn validation_errors_never_include_prompt_bodies() {
    let secret_body = "not-a-template {{invalid-variable}} private prompt body";
    let error = validate_entry(
        "system/research_agent.md",
        PromptId::DefaultResponse,
        &ParsedEntry {
            id: PromptId::DefaultResponse.as_str().to_string(),
            body: secret_body.to_string(),
        },
    )
    .unwrap_err();

    assert!(!error.to_string().contains(secret_body));
}

#[test]
fn classification_prompt_asset_is_required_and_validated_by_the_catalog() {
    let directory = tempfile::tempdir().unwrap();
    for asset in CATALOG_ASSETS {
        let target = directory.path().join(asset);
        std::fs::create_dir_all(target.parent().unwrap()).unwrap();
        std::fs::copy(Path::new("prompts").join(asset), target).unwrap();
    }
    let classification = directory.path().join("document_classification.md");
    std::fs::remove_file(&classification).unwrap();
    assert!(matches!(
        PromptCatalog::load(directory.path()),
        Err(PromptCatalogError::ReadAsset {
            asset: "document_classification.md",
            ..
        })
    ));
    std::fs::write(classification, "invalid synthetic prompt asset").unwrap();
    let error = PromptCatalog::load(directory.path()).unwrap_err();
    assert!(matches!(
        error,
        PromptCatalogError::Invalid {
            asset: "document_classification.md",
            ..
        }
    ));
    assert!(!error.to_string().contains("invalid synthetic prompt asset"));
}
