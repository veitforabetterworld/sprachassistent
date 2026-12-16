//! What the process log (pm2/journald) may say about a conversation: metadata only.
//!
//! Recognized speech, replies, tool inputs and results, prompts, e-mails, calendar entries, search queries and
//! visited addresses are content of the users and stay out of the log. Errors are reduced to their code (src/failure.rs),
//! HTTP statuses and the kind of a database, I/O or network error; their free text can quote a provider's echo of the
//! prompt or a tool result.
//!
//! For debugging, `LOG_CONTENT=1` writes the content and the full error text again (tokens still redacted). It is off
//! by default, read once at start and must never be set in production (README, "Datenschutz").

use std::sync::OnceLock;

use crate::failure::Failure;
use crate::secrets::redact;

/// `LOG_CONTENT=1` (or `true`): content in the log. Off unless set.
pub fn content_enabled() -> bool {
    static ENABLED: OnceLock<bool> = OnceLock::new();
    *ENABLED.get_or_init(|| {
        std::env::var("LOG_CONTENT")
            .map(|v| matches!(v.trim(), "1" | "true"))
            .unwrap_or(false)
    })
}

/// A text of a conversation: its length, or the text itself with `LOG_CONTENT=1`.
pub fn text(text: &str) -> String {
    text_with(text, content_enabled())
}

fn text_with(text: &str, content: bool) -> String {
    if content {
        redact(text)
    } else {
        format!("{} Zeichen", text.chars().count())
    }
}

/// An error for the log, without the free text that may carry content (see the module docs).
pub fn error(e: &anyhow::Error) -> String {
    error_with(e, content_enabled())
}

fn error_with(e: &anyhow::Error, content: bool) -> String {
    if content {
        return redact(&format!("{e:#}"));
    }
    let mut parts: Vec<String> = Vec::new();
    for cause in e.chain() {
        let part = if let Some(f) = cause.downcast_ref::<Failure>() {
            let statuses = http_statuses(&f.detail);
            if statuses.is_empty() {
                f.code.to_string()
            } else {
                format!("{} ({})", f.code, statuses.join(", "))
            }
        } else if let Some(db) = cause.downcast_ref::<sqlx::Error>() {
            // Messages of PostgreSQL name constraints and columns, never the bound values.
            format!("Datenbank: {db}")
        } else if let Some(io) = cause.downcast_ref::<std::io::Error>() {
            format!("E/A: {}", io.kind())
        } else if let Some(http) = cause.downcast_ref::<reqwest::Error>() {
            // Its text names the URL, which can hold a search query.
            reqwest_kind(http).to_string()
        } else {
            continue;
        };
        if !parts.contains(&part) {
            parts.push(part);
        }
    }
    if parts.is_empty() {
        "Fehler ohne Code (Text verborgen, LOG_CONTENT=1 zeigt ihn)".to_string()
    } else {
        parts.join(": ")
    }
}

/// `HTTP 429` and the like from a failure detail, without what the other side wrote after it.
fn http_statuses(detail: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut rest = detail;
    while let Some(at) = rest.find("HTTP ") {
        let after = &rest[at + 5..];
        let digits: String = after.chars().take_while(|c| c.is_ascii_digit()).collect();
        if digits.len() == 3 {
            let status = format!("HTTP {digits}");
            if !out.contains(&status) {
                out.push(status);
            }
        }
        rest = after;
    }
    out
}

fn reqwest_kind(e: &reqwest::Error) -> &'static str {
    if e.is_timeout() {
        "HTTP: Zeitüberschreitung"
    } else if e.is_connect() {
        "HTTP: keine Verbindung"
    } else if e.is_status() {
        "HTTP: Fehlerstatus"
    } else if e.is_decode() || e.is_body() {
        "HTTP: Antwort nicht lesbar"
    } else {
        "HTTP: Anfrage fehlgeschlagen"
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::failure::failure;

    #[test]
    fn texts_are_only_counted() {
        assert_eq!(text_with("Wie wird das Wetter?", false), "20 Zeichen");
        assert_eq!(
            text_with("Wie wird das Wetter?", true),
            "Wie wird das Wetter?"
        );
    }

    #[test]
    fn provider_echo_stays_out() {
        let e = failure(
            "llm.bad_request",
            "Groq: HTTP 400 Bad Request: {\"failed_generation\":\"termin mit Anna\"}; Gemini: HTTP 429: x",
        )
        .context("Antwort");
        let line = error_with(&e, false);
        assert_eq!(line, "llm.bad_request (HTTP 400, HTTP 429)");
        assert!(error_with(&e, true).contains("Anna"));
    }

    #[test]
    fn plain_messages_are_hidden() {
        let e = anyhow::anyhow!("Werkzeug meldet: Mail von Bob an Alice");
        assert!(!error_with(&e, false).contains("Bob"));
        let io = anyhow::Error::from(std::io::Error::from(std::io::ErrorKind::NotFound))
            .context("Datei x");
        assert_eq!(error_with(&io, false), "E/A: entity not found");
    }
}
