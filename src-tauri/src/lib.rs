mod commands;
mod launch;
mod model;
mod read;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            commands::list_runs,
            commands::get_run,
            commands::read_image,
            commands::attach_pack,
            commands::resume_alpha,
            commands::start_run,
            commands::open_folder,
            commands::recent_folders,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
