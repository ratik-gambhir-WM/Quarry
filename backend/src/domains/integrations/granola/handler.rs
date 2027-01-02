use super::{model::*, service::GranolaService, validate};
use crate::{
    app::{
        config::SecretString,
        http::error::{AppError, AppResult},
    },
    domains::identity::model::AuthenticatedUser,
};
use axum::{
    extract::{
        rejection::{JsonRejection, QueryRejection},
        Path, Query, State,
    },
    http::StatusCode,
    Extension, Json,
};
use std::sync::Arc;

pub(super) async fn status(
    State(service): State<Arc<GranolaService>>,
    Extension(actor): Extension<AuthenticatedUser>,
) -> AppResult<Json<ConnectionStatus>> {
    Ok(Json(service.status(actor.user.id).await?))
}

pub(super) async fn connect(
    State(service): State<Arc<GranolaService>>,
    Extension(actor): Extension<AuthenticatedUser>,
    input: Result<Json<ConnectInput>, JsonRejection>,
) -> AppResult<Json<ConnectionStatus>> {
    let Json(input) =
        input.map_err(|_| AppError::bad_request("invalid Granola connection request"))?;
    validate::key(&input.api_key)?;
    Ok(Json(
        service
            .connect(actor.user.id, SecretString::new(input.api_key))
            .await?,
    ))
}

pub(super) async fn disconnect(
    State(service): State<Arc<GranolaService>>,
    Extension(actor): Extension<AuthenticatedUser>,
) -> AppResult<StatusCode> {
    service.disconnect(actor.user.id).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct PageQuery {
    cursor: Option<String>,
}

pub(super) async fn notes(
    State(service): State<Arc<GranolaService>>,
    Extension(actor): Extension<AuthenticatedUser>,
    query: Result<Query<PageQuery>, QueryRejection>,
) -> AppResult<Json<NotesPage>> {
    let Query(query) = query.map_err(|_| AppError::bad_request("invalid Granola query"))?;
    validate::cursor(query.cursor.as_deref())?;
    Ok(Json(
        service
            .notes(actor.user.id, query.cursor.as_deref())
            .await?,
    ))
}

pub(super) async fn import(
    State(service): State<Arc<GranolaService>>,
    Extension(actor): Extension<AuthenticatedUser>,
    Path(deal): Path<String>,
    input: Result<Json<ImportInput>, JsonRejection>,
) -> AppResult<(StatusCode, Json<ImportResult>)> {
    let Json(input) = input.map_err(|_| AppError::bad_request("invalid Granola import request"))?;
    let note = validate::note(&input.note_id)?;
    // AuthBoundary has already validated deal and required Upload before entering this handler.
    let result = service
        .import(deal, actor.user.id, note, input.content)
        .await?;
    let status = if matches!(result, ImportResult::Job { .. }) {
        StatusCode::ACCEPTED
    } else {
        StatusCode::OK
    };
    Ok((status, Json(result)))
}
