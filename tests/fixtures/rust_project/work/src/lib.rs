//! Demo library.
use serde::{Deserialize, Serialize};

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
pub struct Config {
    pub retries: u32,
    pub name: String,
}

pub enum Mode {
    Fast,
    Slow { delay_ms: u64 },
}

pub trait Runner {
    fn run(&self, cfg: &Config) -> anyhow::Result<()>;
}

pub fn load(path: &str) -> anyhow::Result<Config> {
    Ok(serde_json::from_str(&std::fs::read_to_string(path)?)?)
}
