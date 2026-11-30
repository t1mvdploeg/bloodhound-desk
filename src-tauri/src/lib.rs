mod commands;
mod launch;
mod model;
mod read;
mod watch;
mod write;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Must come first: a second launch focuses the running window instead of starting a second watcher.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| watch::show_main(app)))
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            watch::setup(app.handle())?;
            Ok(())
        })
        .on_window_event(|w, e| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = e {
                api.prevent_close();
                watch::hide_to_tray(tauri::Manager::app_handle(w));
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_runs,
            commands::get_run,
            commands::read_image,
            commands::attach_pack,
            commands::resume_alpha,
            commands::start_run,
            commands::open_folder,
            commands::recent_folders,
            commands::request_stop,
            commands::stop_dead_run,
            commands::get_kennel,
            commands::set_kennel,
            commands::reset_kennel,
            commands::export_report,
            commands::reveal_export,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|_app, _event| {
            // Dock click while the window is hidden in the menu bar: bring it back.
            #[cfg(target_os = "macos")]
            {
                if let tauri::RunEvent::Reopen { has_visible_windows: false, .. } = _event {
                    watch::show_main(_app);
                }
            }
        });
}
