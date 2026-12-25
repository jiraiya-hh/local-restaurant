//! One error type: what the person on the tablet is told, and what goes to the log.

use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde_json::json;

#[derive(Debug)]
pub enum Error {
	/// The request cannot be done; the text is shown to the person as it is.
	Refused(String),
	/// The device has not joined, or the action belongs to the counter.
	NotAllowed(&'static str),
	Database(rusqlite::Error),
}

pub type Result<T> = std::result::Result<T, Error>;

/// A refusal with a plain sentence for the person.
pub fn refuse<T>(text: impl Into<String>) -> Result<T> {
	Err(Error::Refused(text.into()))
}

impl From<rusqlite::Error> for Error {
	fn from(e: rusqlite::Error) -> Self {
		Error::Database(e)
	}
}

impl std::fmt::Display for Error {
	fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
		match self {
			Error::Refused(text) => f.write_str(text),
			Error::NotAllowed(text) => f.write_str(text),
			Error::Database(e) => write!(f, "The counter could not save this: {e}"),
		}
	}
}

impl IntoResponse for Error {
	fn into_response(self) -> Response {
		let status = match &self {
			Error::Refused(_) => StatusCode::CONFLICT,
			Error::NotAllowed(_) => StatusCode::FORBIDDEN,
			Error::Database(_) => StatusCode::INTERNAL_SERVER_ERROR,
		};
		if status.is_server_error() {
			eprintln!("{self}");
		}
		(status, Json(json!({ "error": self.to_string() }))).into_response()
	}
}
