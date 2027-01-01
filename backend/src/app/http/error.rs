use axum::{
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use serde::Serialize;
use thiserror::Error;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ErrorBody {
    error: String,
}

#[derive(Debug, Error)]
pub enum AppError {
    #[error("{0}")]
    ProviderForbidden(String),
    #[error("note content exceeds size limit")]
    PayloadTooLarge,
    #[error("content-type must be application/json")]
    UnsupportedMediaType,
    #[error("invalid credentials or expired session")]
    Unauthorized,
    #[error("operation is not permitted")]
    Forbidden,
    #[error("too many authentication attempts; retry later")]
    RateLimited,
    #[error("{0}")]
    BadRequest(String),
    #[error("{0}")]
    NotFound(String),
    #[error("{0}")]
    Conflict(String),
    #[error("{0}")]
    Unavailable(String),
    #[error("internal server error")]
    Internal(String),
}

impl AppError {
    pub fn bad_request(message: impl Into<String>) -> Self {
        Self::BadRequest(message.into())
    }

    pub fn not_found(message: impl Into<String>) -> Self {
        Self::NotFound(message.into())
    }

    pub fn internal(message: impl Into<String>) -> Self {
        Self::Internal(message.into())
    }
}

impl From<crate::shared::error::ServiceError> for AppError {
    fn from(error: crate::shared::error::ServiceError) -> Self {
        use crate::shared::error::ServiceError;
        match error {
            ServiceError::ProviderForbidden(message) => Self::ProviderForbidden(message),
            ServiceError::Forbidden => Self::Forbidden,
            ServiceError::Unauthorized => Self::Unauthorized,
            ServiceError::RateLimited => Self::RateLimited,
            ServiceError::Validation(message) => Self::BadRequest(message),
            ServiceError::NotFound(message) => Self::NotFound(message),
            ServiceError::Conflict(message) => Self::Conflict(message),
            ServiceError::Unavailable(message) => Self::Unavailable(message),
            ServiceError::Internal(message) => Self::Internal(message),
        }
    }
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        let unauthorized = matches!(self, Self::Unauthorized);
        let unavailable = matches!(&self, Self::Unavailable(message) if message == "save queue capacity exhausted");
        let limited = matches!(self, Self::RateLimited);
        let (status, message) = match self {
            Self::ProviderForbidden(message) => (StatusCode::FORBIDDEN, message),
            Self::PayloadTooLarge => (
                StatusCode::PAYLOAD_TOO_LARGE,
                "note content exceeds size limit".into(),
            ),
            Self::UnsupportedMediaType => (
                StatusCode::UNSUPPORTED_MEDIA_TYPE,
                "content-type must be application/json".into(),
            ),
            Self::Unauthorized => (
                StatusCode::UNAUTHORIZED,
                "invalid credentials or expired session".into(),
            ),
            Self::Forbidden => (StatusCode::FORBIDDEN, "operation is not permitted".into()),
            Self::RateLimited => (
                StatusCode::TOO_MANY_REQUESTS,
                "too many authentication attempts; retry later".into(),
            ),
            Self::BadRequest(message) => (StatusCode::BAD_REQUEST, message),
            Self::NotFound(message) => (StatusCode::NOT_FOUND, message),
            Self::Conflict(message) => (StatusCode::CONFLICT, message),
            Self::Unavailable(message) => (StatusCode::SERVICE_UNAVAILABLE, message),
            Self::Internal(context) => {
                tracing::error!(error = %context, "request failed with an internal error");
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "internal server error".to_string(),
                )
            }
        };

        let mut response = (status, Json(ErrorBody { error: message })).into_response();
        if unauthorized {
            response
                .headers_mut()
                .insert("www-authenticate", "Bearer".parse().unwrap());
        }
        if unavailable {
            response
                .headers_mut()
                .insert("retry-after", axum::http::HeaderValue::from_static("1"));
        }
        if limited {
            response
                .headers_mut()
                .insert("retry-after", "60".parse().unwrap());
        }
        response
    }
}

pub type AppResult<T> = Result<T, AppError>;
