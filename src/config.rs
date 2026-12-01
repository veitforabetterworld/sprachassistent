//! The few settings that have to come from the environment. Everything else lives in the database and is
//! changed in the admin area.
//!
//! On the host (instance `sprachassistent`, deploy/) pm2 starts the server with only the harmless variables of the
//! ecosystem (STATE_DIR, VEIT_INSTANCE_FILE, HOST, PORT, ...). Like Node with `--env-file`, the server then reads the
//! instance file and STATE_DIR/env itself; the environment wins, then the instance file, then STATE_DIR/env.
//! Without STATE_DIR (locally) it reads `.env` in the working directory, as before.

use std::env;
use std::path::PathBuf;

use anyhow::{Context, Result};

#[derive(Debug, Clone)]
pub struct Config {
    pub database_url: String,
    pub host: String,
    pub port: u16,
    /// Speech recognition model and Piper voices (`vits-piper-*` directories).
    pub models_dir: PathBuf,
    /// Self-hosted SearXNG with the JSON format enabled (`deploy/host/searxng`).
    pub searxng_url: String,
    /// Headless Chromium for pages built by JavaScript; empty means /usr/bin/chromium if present.
    pub browser_bin: String,
    /// Account Chromium runs as when the server runs as root (`deploy/host/browser.sh`).
    pub browser_user: String,
}

/// Loads the environment files (see the module comment). Variables already set are kept.
pub fn load_env_files() -> Result<()> {
    let state_dir = non_empty("STATE_DIR");
    let instance = non_empty("VEIT_INSTANCE_FILE");
    if state_dir.is_none() && instance.is_none() {
        let _ = dotenvy::dotenv();
        return Ok(());
    }
    let mut files: Vec<PathBuf> = Vec::new();
    files.extend(instance.map(PathBuf::from));
    files.extend(state_dir.map(|dir| PathBuf::from(dir).join("env")));
    for file in files {
        if file.exists() {
            dotenvy::from_path(&file)
                .with_context(|| format!("{} nicht lesbar", file.display()))?;
        }
    }
    Ok(())
}

impl Config {
    pub fn from_env() -> Result<Self> {
        load_env_files()?;
        Ok(Self {
            database_url: var(
                "DATABASE_URL",
                "postgres://sprachassistent:sprachassistent@localhost:5432/sprachassistent",
            ),
            // HOST/PORT from the ecosystem on the host; API_HOST/API_PORT as before in a local .env.
            host: var("HOST", &var("API_HOST", "127.0.0.1")),
            port: var("PORT", &var("API_PORT", "3020"))
                .parse()
                .context("PORT/API_PORT ist keine Zahl")?,
            models_dir: var("MODELS_DIR", "models").into(),
            searxng_url: var("SEARXNG_URL", "http://127.0.0.1:8888"),
            browser_bin: var("BROWSER_BIN", ""),
            browser_user: var("BROWSER_USER", "sprachassistent-browser"),
        })
    }
}

fn non_empty(key: &str) -> Option<String> {
    env::var(key).ok().filter(|v| !v.trim().is_empty())
}

fn var(key: &str, default: &str) -> String {
    env::var(key)
        .ok()
        .filter(|v| !v.trim().is_empty())
        .unwrap_or_else(|| default.to_string())
}
