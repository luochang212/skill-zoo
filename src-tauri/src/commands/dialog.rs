use crate::error::CommandError;

#[tauri::command]
pub async fn pick_folder(app: tauri::AppHandle) -> Result<Option<String>, CommandError> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.run_on_main_thread(move || {
        let future = rfd::AsyncFileDialog::new().pick_folder();
        std::thread::spawn(move || {
            let picked = tauri::async_runtime::block_on(future)
                .map(|handle| handle.path().to_string_lossy().into_owned());
            let _ = tx.send(picked);
        });
    })
    .map_err(|e| CommandError::from(e.to_string()))?;
    rx.await.map_err(|e| CommandError::from(e.to_string()))
}
