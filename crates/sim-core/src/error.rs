use thiserror::Error;

#[derive(Debug, Error)]
pub enum SqError {
    #[error("unknown command `{0}`")]
    UnknownCommand(String),
    #[error("invalid arguments for `{command}`: {message}")]
    InvalidArgs { command: String, message: String },
    #[error("config error in {path}: {message}")]
    Config { path: String, message: String },
    #[error("validation failed for {kind}: {errors:?}")]
    Validation { kind: String, errors: Vec<String> },
    #[error("command `{0}` is not deterministic and cannot run in a deterministic context")]
    NotDeterministic(String),
    #[error("not found: {0}")]
    NotFound(String),
    #[error(transparent)]
    Io(#[from] std::io::Error),
    #[error(transparent)]
    Json(#[from] serde_json::Error),
    #[error(transparent)]
    Other(#[from] anyhow::Error),
}

pub type SqResult<T> = Result<T, SqError>;
pub type SimError = SqError;
pub type SimResult<T> = Result<T, SimError>;
