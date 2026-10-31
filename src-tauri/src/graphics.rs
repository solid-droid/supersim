//! Which graphics chip the app draws on. Chrome-based web views ignore a page's request for the fast chip on
//! Windows (crbug 369219127), so the shell decides before the web view starts: it lists the machine's chips (DXGI)
//! and starts WebView2 with flags that put its GPU process (and so WebGPU) on the chosen one.
//!
//! The choice lives in `graphics.json` in the app's config folder: "best" (default: the fast chip) or "battery
//! saver" (the power-saving one). It applies on the next start. Chromium's --use-adapter-luid was tried for picking
//! a named chip and is ignored by WebView2 (2026-10-30), so only these two can be chosen; `chips()` shows which
//! chip each one means on this machine.

use serde::{Deserialize, Serialize};
use std::path::Path;

/// One graphics chip on this machine.
#[derive(Clone, Debug, Serialize)]
pub struct Chip {
    /// The adapter's LUID as "high:low" (hex): stable while the machine runs, used to pick it.
    pub id: String,
    pub name: String,
    /// Its own video memory: a fast card has gigabytes, a built-in chip little or none.
    pub memory_mb: u64,
    /// Windows' software renderer (never a good choice).
    pub software: bool,
}

#[derive(Debug, Default, Deserialize, Serialize)]
pub struct Choice {
    #[serde(default = "best")]
    pub chip: String,
}

fn best() -> String {
    "best".into()
}

/// The saved choice ("best" when there is none yet).
pub fn load(dir: &Path) -> Choice {
    std::fs::read_to_string(dir.join("graphics.json"))
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or(Choice { chip: best() })
}

pub fn save(dir: &Path, choice: &Choice) -> std::io::Result<()> {
    std::fs::create_dir_all(dir)?;
    let text = serde_json::to_string_pretty(choice).map_err(std::io::Error::other)?;
    std::fs::write(dir.join("graphics.json"), text)
}

/// Tauri's own default WebView2 flags (setting our own replaces them, so they're listed again).
const TAURI_DEFAULT_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection";

/// The WebView2 command line for a choice (anything but "battery saver" asks for the fast chip).
pub fn browser_args(choice: &Choice) -> String {
    if choice.chip == "battery saver" {
        TAURI_DEFAULT_ARGS.into()
    } else {
        format!("{TAURI_DEFAULT_ARGS} --force_high_performance_gpu")
    }
}

/// The graphics chips Windows knows about, fast ones first.
#[cfg(windows)]
pub fn chips() -> Vec<Chip> {
    use windows::Win32::Graphics::Dxgi::{CreateDXGIFactory1, DXGI_ADAPTER_FLAG_SOFTWARE, IDXGIFactory1};
    let mut found = Vec::new();
    // SAFETY: plain DXGI enumeration; every returned interface is owned and released by the windows crate.
    let Ok(factory) = (unsafe { CreateDXGIFactory1::<IDXGIFactory1>() }) else {
        return found;
    };
    for index in 0.. {
        let Ok(adapter) = (unsafe { factory.EnumAdapters1(index) }) else {
            break;
        };
        let Ok(desc) = (unsafe { adapter.GetDesc1() }) else {
            continue;
        };
        let end = desc.Description.iter().position(|&c| c == 0).unwrap_or(desc.Description.len());
        found.push(Chip {
            id: format!("{:08x}:{:08x}", desc.AdapterLuid.HighPart as u32, desc.AdapterLuid.LowPart),
            name: String::from_utf16_lossy(&desc.Description[..end]),
            memory_mb: (desc.DedicatedVideoMemory / (1024 * 1024)) as u64,
            software: desc.Flags & DXGI_ADAPTER_FLAG_SOFTWARE.0 as u32 != 0,
        });
    }
    found.sort_by(|a, b| a.software.cmp(&b.software).then(b.memory_mb.cmp(&a.memory_mb)));
    found
}

#[cfg(not(windows))]
pub fn chips() -> Vec<Chip> {
    Vec::new()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn best_asks_for_the_fast_chip_and_keeps_tauris_flags() {
        let args = browser_args(&Choice { chip: "best".into() });
        assert!(args.contains("--force_high_performance_gpu"));
        assert!(args.contains("msWebOOUI"));
    }

    #[test]
    fn an_unknown_choice_is_best() {
        assert!(browser_args(&Choice { chip: "00000000:0002f937".into() }).contains("--force_high_performance_gpu"));
    }

    #[test]
    fn battery_saver_adds_nothing() {
        assert_eq!(browser_args(&Choice { chip: "battery saver".into() }), TAURI_DEFAULT_ARGS);
    }

    /// Lists this machine's chips: `cargo test -p supersim --lib -- --ignored --nocapture list_chips`.
    #[test]
    #[ignore]
    fn list_chips() {
        for chip in chips() {
            println!("{} {} ({} MB, software {})", chip.id, chip.name, chip.memory_mb, chip.software);
        }
    }
}
