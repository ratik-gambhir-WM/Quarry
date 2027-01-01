//! Tests for the desktop Quarry API relay service.

use super::*;

#[test]
fn restricts_proxy_paths_to_the_versioned_quarry_api() {
    assert!(validate_api_path("/api/v1/deals").is_ok());
    for path in [
        "/api/v1/connections/granola",
        "/api/v1/connections/granola/notes?cursor=a%2Bb%2F%3D",
        "/api/v1/deals/DEAL-1/granola/import",
    ] {
        assert!(validate_api_path(path).is_ok());
    }
    assert!(validate_api_path("/api/v1/templates/previews?page=1").is_ok());
    assert!(validate_api_path("/api/v1/templates/template%2Fone").is_ok());
    assert!(validate_api_path("/api/v1/templates/import?mode=single").is_ok());
    assert!(validate_api_path("/api/v1/templates/import?mode=batch").is_ok());
    assert!(validate_api_path("https://example.com/api/v1/deals").is_err());
    assert!(validate_api_path("/api/v1/../secrets").is_err());
}

#[test]
fn restricts_pdf_proxy_to_deal_document_preview_routes() {
    assert!(validate_pdf_api_path("/api/v1/deals/DEAL-1/documents/file-1/pdf").is_ok());
    assert!(validate_pdf_api_path("/api/v1/deals").is_err());
    assert!(validate_pdf_api_path("/api/v1/deals/DEAL-1/documents/file-1").is_err());
    assert!(validate_pdf_api_path("/api/v1/users/example/pdf").is_err());
}

#[test]
fn restricts_powerpoint_proxy_to_the_template_export_route() {
    assert!(validate_powerpoint_api_path("/api/v1/templates/export").is_ok());
    assert!(validate_powerpoint_api_path("/api/v1/templates/example").is_err());
    assert!(validate_powerpoint_api_path("/api/v1/deals/export").is_err());
}

#[test]
fn validates_powerpoint_download_metadata() {
    assert_eq!(
        parse_powerpoint_file_name(Some("attachment; filename=\"Example.pptx\"")).unwrap(),
        "Example.pptx"
    );
    assert!(parse_powerpoint_file_name(Some("attachment; filename=\"../escape.pptx\"")).is_err());
    assert_eq!(parse_powerpoint_warning_count(Some("0")).unwrap(), 0);
    assert!(parse_powerpoint_warning_count(Some("10001")).is_err());
}
