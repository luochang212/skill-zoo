use crate::error::CommandError;

#[tauri::command]
pub async fn pick_folder(window: tauri::WebviewWindow) -> Result<Option<String>, CommandError> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    let parent = window.clone();
    window
        .run_on_main_thread(move || {
            let dialog = rfd::AsyncFileDialog::new();
            #[cfg(any(target_os = "macos", target_os = "windows"))]
            let dialog = dialog.set_parent(&parent);
            let future = dialog.pick_folder();
            std::thread::spawn(move || {
                let picked = tauri::async_runtime::block_on(future)
                    .map(|handle| handle.path().to_string_lossy().into_owned());
                let _ = tx.send(picked);
            });
        })
        .map_err(|e| CommandError::from(e.to_string()))?;
    rx.await.map_err(|e| CommandError::from(e.to_string()))
}
