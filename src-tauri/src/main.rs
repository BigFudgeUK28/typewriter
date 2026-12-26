#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::ipc::{InvokeBody, Request};
use tauri::{Manager, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

fn export_filter(filename: &str) -> Option<(&'static str, &'static str)> {
    let (stem, extension) = filename.rsplit_once('.')?;
    let timestamp = stem.strip_prefix("draft-")?;
    // Match draftFilename's local YYYY-MM-DD-HHMMSS, without accepting paths.
    if timestamp.len() != 17
        || !timestamp.bytes().enumerate().all(|(i, byte)| {
            if matches!(i, 4 | 7 | 10) {
                byte == b'-'
            } else {
                byte.is_ascii_digit()
            }
        })
    {
        return None;
    }
    match extension {
        "txt" => Some(("Plain text", "txt")),
        "rtf" => Some(("Rich text", "rtf")),
        "docx" => Some(("Word document", "docx")),
        "odt" => Some(("OpenDocument text", "odt")),
        _ => None,
    }
}

#[test]
fn accepts_the_app_filename_but_no_paths_or_other_extensions() {
    for extension in ["txt", "rtf", "docx", "odt"] {
        let name = format!("draft-2026-01-03-040506.{extension}");
        assert_eq!(export_filter(&name).unwrap().1, extension);
    }
    assert!(export_filter("../draft-2026-01-03-040506.txt").is_none());
    assert!(export_filter("draft-2026-01-03-040506.exe").is_none());
}

// The renderer supplies only the suggested name and encoded bytes. The user
// chooses the destination in a native dialog, with no filesystem access from JS.
#[tauri::command(async)]
fn save_draft(window: WebviewWindow, request: Request<'_>) -> Result<(), String> {
    let filename = request
        .headers()
        .get("x-draft-name")
        .and_then(|value| value.to_str().ok())
        .ok_or("Missing export name")?;
    let (label, extension) = export_filter(filename).ok_or("Invalid export name")?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Missing document bytes".into());
    };

    let choice = window
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("Export draft")
        .add_filter(label, &[extension])
        .set_file_name(filename)
        .blocking_save_file();
    if let Some(file) = choice {
        let path = file.into_path().map_err(|err| err.to_string())?;
        std::fs::write(path, bytes).map_err(|err| err.to_string())?;
    }
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![save_draft])
        .run(tauri::generate_context!())
        .expect("Could not start Typewriter");
}
