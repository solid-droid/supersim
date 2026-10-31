// Prevents an extra console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

/// Asks NVIDIA Optimus for the fast graphics chip (read by the driver from the export table, see build.rs).
#[unsafe(no_mangle)]
#[used]
pub static NvOptimusEnablement: u32 = 1;

/// Asks AMD PowerXpress / switchable graphics for the fast chip.
#[unsafe(no_mangle)]
#[used]
pub static AmdPowerXpressRequestHighPerformance: i32 = 1;

fn main() {
    supersim_app_lib::run()
}
