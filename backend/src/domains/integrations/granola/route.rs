use super::{handler, service::GranolaService};
use axum::{
    extract::DefaultBodyLimit,
    routing::{get, post},
    Router,
};
use std::sync::Arc;

pub(crate) fn routes(service: Arc<GranolaService>) -> Router {
    Router::new()
        .route(
            "/connections/granola",
            get(handler::status)
                .post(handler::connect)
                .delete(handler::disconnect),
        )
        .route("/connections/granola/notes", get(handler::notes))
        .route("/deals/{deal_id}/granola/import", post(handler::import))
        .layer(DefaultBodyLimit::max(8192))
        .layer(axum::middleware::map_response(
            |mut response: axum::response::Response| async move {
                response.headers_mut().insert(
                    axum::http::header::CACHE_CONTROL,
                    axum::http::HeaderValue::from_static("no-store"),
                );
                response
            },
        ))
        .with_state(service)
}
