//! SuperSim desktop shell (Tauri). It starts (or reuses) a local hub, and opens the
//! window on the graphics chip the user chose (see `graphics`), which a web page can't do for itself.

mod graphics;

use serde::Serialize;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

/// What the Settings panel shows: the saved choice, every chip, and the flags this run started with.
#[derive(Serialize)]
struct GraphicsInfo {
    choice: String,
    chips: Vec<graphics::Chip>,
    args: String,
}

#[tauri::command]
fn graphics_info(app: AppHandle) -> Result<GraphicsInfo, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    let choice = graphics::load(&dir);
    let chips = graphics::chips();
    let args = graphics::browser_args(&choice);
    Ok(GraphicsInfo { choice: choice.chip, chips, args })
}

/// Saves the choice; it applies on the next start (`restart_app`).
#[tauri::command]
fn set_graphics(app: AppHandle, chip: String) -> Result<(), String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    graphics::save(&dir, &graphics::Choice { chip }).map_err(|e| e.to_string())
}

#[tauri::command]
fn restart_app(app: AppHandle) {
    app.restart();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            // The web view's flags are fixed when it starts, so the window is made here (not in tauri.conf.json),
            // after reading which chip to use.
            let dir = app.path().app_config_dir()?;
            let args = graphics::browser_args(&graphics::load(&dir));
            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
                .title("SuperSim")
                .inner_size(1360.0, 860.0)
                .additional_browser_args(&args)
                .build()?;
            #[cfg(debug_assertions)]
            window.open_devtools();
            tauri::async_runtime::spawn(async {
                // Reuses a hub that already answers (yours, or another running hub); starts one otherwise.
                if let Err(e) = sim_hub::ensure_hub(sim_hub::default_workspace(), 7700).await {
                    eprintln!("hub failed to start: {e}");
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![graphics_info, set_graphics, restart_app])
        .run(tauri::generate_context!())
        .expect("error while running SuperSim");
}
