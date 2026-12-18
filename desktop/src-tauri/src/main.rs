// SLN ERP for Windows: a window that opens the live ERP (always the newest version).
// Printing, Excel downloads and the offline billing copy work as in the browser.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("could not start SLN ERP");
}
