use crate::persistence::Settings;
use crate::services::skill_usage::RecentSkillUsage;
use crate::services::skill_usage_cache::{self, SkillUsageCache};
use crate::store::AppState;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::sync::atomic::Ordering;
use std::sync::Mutex;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::TrayIconBuilder;
use tauri::{App, AppHandle, Emitter, Manager, Wry};
use tauri_plugin_opener::OpenerExt;

pub const SKILL_COMPANION_ITEMS_SETTING: &str = "skill_companion_items";

const TRAY_ID: &str = "skill-zoo-tray";
const MENU_OPEN: &str = "tray-open";
const MENU_WEBSITE: &str = "tray-website";
const MENU_SETTINGS: &str = "tray-settings";
const MENU_QUIT: &str = "tray-quit";
const OFFICIAL_WEBSITE_URL: &str = "https://www.luochang.ink/skill-zoo/";
const NAVIGATE_EVENT: &str = "navigate";
const MENU_COMPANION_COPY_HINT: &str = "skill-companion-copy-hint";
const MENU_COMPANION_ADD: &str = "skill-companion-add";
const COMPANION_MENU_ID: &str = "skill-companion-menu";
const COMPANION_MENU_PREFIX: &str = "skill-companion:";
const MENU_RECENT_USAGE: &str = "skill-recent-usage";
const MENU_RECENT_COPY_HINT: &str = "skill-recent-copy-hint";
const MENU_RECENT_RETRY: &str = "skill-recent-retry";
const MENU_RECENT_EMPTY: &str = "skill-recent-empty";
const RECENT_MENU_ID: &str = "skill-recent-menu";
const RECENT_MENU_PREFIX: &str = "skill-recent:";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillCompanionItem {
    pub id: String,
    pub content: String,
}

#[derive(Default)]
pub struct TrayState {
    root_menu: Mutex<Option<Menu<Wry>>>,
    open_item: Mutex<Option<MenuItem<Wry>>>,
    website_item: Mutex<Option<MenuItem<Wry>>>,
    settings_item: Mutex<Option<MenuItem<Wry>>>,
    quit_item: Mutex<Option<MenuItem<Wry>>>,
    companion_menu: Mutex<Option<Submenu<Wry>>>,
    recent_menu: Mutex<Option<Submenu<Wry>>>,
    language: Mutex<TrayLanguage>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
enum TrayLanguage {
    #[default]
    En,
    Zh,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TrayLabels {
    open_main_window: &'static str,
    open_official_website: &'static str,
    settings: &'static str,
    skill_companion: &'static str,
    recent_skills: &'static str,
    copy_hint: &'static str,
    add_companion: &'static str,
    empty_recent: &'static str,
    view_usage: &'static str,
    quit: &'static str,
}

impl TrayLanguage {
    fn from_code(language: &str) -> Self {
        if language.to_ascii_lowercase().starts_with("zh") {
            Self::Zh
        } else {
            Self::En
        }
    }

    pub fn labels(self) -> TrayLabels {
        match self {
            Self::En => TrayLabels {
                open_main_window: "Open main window",
                open_official_website: "Open official website",
                settings: "Settings",
                skill_companion: "Common Commands",
                recent_skills: "Recently Used",
                copy_hint: "Click an item to copy",
                add_companion: "Add new item...",
                empty_recent: "No recent skills",
                view_usage: "View usage",
                quit: "Quit",
            },
            Self::Zh => TrayLabels {
                open_main_window: "打开主界面",
                open_official_website: "打开官方网站",
                settings: "设置",
                skill_companion: "常用指令",
                recent_skills: "最近使用",
                copy_hint: "点击条目即可复制",
                add_companion: "添加新条目…",
                empty_recent: "暂无最近使用",
                view_usage: "查看使用情况",
                quit: "退出",
            },
        }
    }
}

pub fn parse_skill_companion_items(settings: &Settings) -> Vec<SkillCompanionItem> {
    settings
        .get(SKILL_COMPANION_ITEMS_SETTING)
        .and_then(|json| serde_json::from_str::<Vec<SkillCompanionItem>>(json).ok())
        .unwrap_or_default()
}

pub fn validate_skill_companion_items(items: &[SkillCompanionItem]) -> Result<(), String> {
    let mut ids = HashSet::new();
    for item in items {
        if item.id.trim().is_empty() {
            return Err("Skill companion item id cannot be empty".to_string());
        }
        if item.content.trim().is_empty() {
            return Err("Skill companion item content cannot be empty".to_string());
        }
        if !ids.insert(item.id.as_str()) {
            return Err("Skill companion item ids must be unique".to_string());
        }
    }
    Ok(())
}

pub fn companion_item_id_from_menu_id(menu_id: &str) -> Option<&str> {
    menu_id.strip_prefix(COMPANION_MENU_PREFIX)
}

pub fn recent_skill_name_from_menu_id(menu_id: &str) -> Option<&str> {
    menu_id.strip_prefix(RECENT_MENU_PREFIX)
}

pub fn setup_tray(app: &mut App) -> tauri::Result<()> {
    app.manage(TrayState::default());

    let app_handle = app.handle().clone();
    let labels = TrayLanguage::default().labels();
    let companion_menu = build_companion_submenu(&app_handle, labels)?;
    let recent_menu = build_recent_submenu(&app_handle, labels)?;
    let open = MenuItem::with_id(
        &app_handle,
        MENU_OPEN,
        labels.open_main_window,
        true,
        None::<&str>,
    )?;
    let website = MenuItem::with_id(
        &app_handle,
        MENU_WEBSITE,
        labels.open_official_website,
        true,
        None::<&str>,
    )?;
    let settings = MenuItem::with_id(
        &app_handle,
        MENU_SETTINGS,
        labels.settings,
        true,
        None::<&str>,
    )?;
    let quit = MenuItem::with_id(&app_handle, MENU_QUIT, labels.quit, true, None::<&str>)?;
    let menu = Menu::with_items(
        &app_handle,
        &[
            &open,
            &website,
            &PredefinedMenuItem::separator(&app_handle)?,
            &companion_menu,
            &recent_menu,
            &PredefinedMenuItem::separator(&app_handle)?,
            &settings,
            &PredefinedMenuItem::separator(&app_handle)?,
            &quit,
        ],
    )?;

    #[cfg(target_os = "macos")]
    let tray_icon =
        tauri::image::Image::from_bytes(include_bytes!("../../icons/tray-template.png"))?;
    #[cfg(not(target_os = "macos"))]
    let tray_icon =
        tauri::image::Image::from_bytes(include_bytes!("../../icons/tray-windows.png"))?;
    let tray = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .icon_templated(tray_icon)
        .tooltip("Skill Zoo")
        .show_menu_on_left_click(true)
        .on_menu_event(handle_tray_menu_event)
        .on_tray_icon_event(|tray, event| {
            if matches!(
                event,
                tauri::tray::TrayIconEvent::Enter { .. } | tauri::tray::TrayIconEvent::Click { .. }
            ) {
                skill_usage_cache::refresh_selected(tray.app_handle());
            }
        });

    tray.build(app)?;

    let state = app.state::<TrayState>();
    state.root_menu.lock().unwrap().replace(menu);
    state.open_item.lock().unwrap().replace(open);
    state.website_item.lock().unwrap().replace(website);
    state.settings_item.lock().unwrap().replace(settings);
    state.quit_item.lock().unwrap().replace(quit);
    state.companion_menu.lock().unwrap().replace(companion_menu);
    state.recent_menu.lock().unwrap().replace(recent_menu);
    let handle = app_handle.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            let agent = skill_usage_cache::selected_agent(&handle);
            let _ = skill_usage_cache::load_usage(&handle, agent).await;
            tokio::time::sleep(std::time::Duration::from_secs(30)).await;
        }
    });

    Ok(())
}

pub fn current_language_code(app: &AppHandle) -> &'static str {
    app.try_state::<TrayState>()
        .map(|state| match *state.language.lock().unwrap() {
            TrayLanguage::Zh => "zh",
            TrayLanguage::En => "en",
        })
        .unwrap_or("en")
}

pub fn set_tray_language(app: &AppHandle, language: &str) -> Result<(), String> {
    let Some(tray_state) = app.try_state::<TrayState>() else {
        return Ok(());
    };
    let language = TrayLanguage::from_code(language);
    let labels = language.labels();
    {
        let mut current = tray_state.language.lock().map_err(|e| e.to_string())?;
        *current = language;
    }
    if let Some(open_item) = tray_state
        .open_item
        .lock()
        .map_err(|e| e.to_string())?
        .clone()
    {
        open_item
            .set_text(labels.open_main_window)
            .map_err(|e| e.to_string())?;
    }
    if let Some(website_item) = tray_state
        .website_item
        .lock()
        .map_err(|e| e.to_string())?
        .clone()
    {
        website_item
            .set_text(labels.open_official_website)
            .map_err(|e| e.to_string())?;
    }
    if let Some(settings_item) = tray_state
        .settings_item
        .lock()
        .map_err(|e| e.to_string())?
        .clone()
    {
        settings_item
            .set_text(labels.settings)
            .map_err(|e| e.to_string())?;
    }
    if let Some(quit_item) = tray_state
        .quit_item
        .lock()
        .map_err(|e| e.to_string())?
        .clone()
    {
        quit_item.set_text(labels.quit).map_err(|e| e.to_string())?;
    }
    if let Some(companion_menu) = tray_state
        .companion_menu
        .lock()
        .map_err(|e| e.to_string())?
        .clone()
    {
        companion_menu
            .set_text(labels.skill_companion)
            .map_err(|e| e.to_string())?;
    }
    if let Some(recent_menu) = tray_state
        .recent_menu
        .lock()
        .map_err(|e| e.to_string())?
        .clone()
    {
        recent_menu
            .set_text(labels.recent_skills)
            .map_err(|e| e.to_string())?;
    }
    refresh_recent_skills_menu(app)?;
    refresh_skill_companion_menu(app)
}

pub fn refresh_skill_companion_menu(app: &AppHandle) -> Result<(), String> {
    let Some(tray_state) = app.try_state::<TrayState>() else {
        return Ok(());
    };
    let Some(companion_menu) = tray_state.companion_menu.lock().unwrap().clone() else {
        return Ok(());
    };
    let items = {
        let app_state = app.state::<AppState>();
        let settings = app_state.settings.lock().map_err(|e| e.to_string())?;
        parse_skill_companion_items(&settings)
    };
    let language = *tray_state.language.lock().map_err(|e| e.to_string())?;
    replace_companion_menu_items(app, &companion_menu, &items, language.labels())
        .map_err(|e| e.to_string())
}

fn build_companion_submenu(app: &AppHandle, labels: TrayLabels) -> tauri::Result<Submenu<Wry>> {
    let submenu = Submenu::with_id(app, COMPANION_MENU_ID, labels.skill_companion, true)?;
    let items = {
        let app_state = app.state::<AppState>();
        let settings = app_state.settings.lock().expect("settings mutex poisoned");
        parse_skill_companion_items(&settings)
    };
    replace_companion_menu_items(app, &submenu, &items, labels)?;
    Ok(submenu)
}

fn build_recent_submenu(app: &AppHandle, labels: TrayLabels) -> tauri::Result<Submenu<Wry>> {
    let submenu = Submenu::with_id(app, RECENT_MENU_ID, labels.recent_skills, true)?;
    populate_recent_menu(app, &submenu, labels)?;
    Ok(submenu)
}

fn replace_companion_menu_items(
    app: &AppHandle,
    menu: &Submenu<Wry>,
    items: &[SkillCompanionItem],
    labels: TrayLabels,
) -> tauri::Result<()> {
    while menu.remove_at(0)?.is_some() {}

    let menu_items: Vec<_> = items
        .iter()
        .filter_map(|item| companion_menu_title(&item.content).map(|title| (item, title)))
        .collect();
    let add_item = MenuItem::with_id(
        app,
        MENU_COMPANION_ADD,
        labels.add_companion,
        true,
        None::<&str>,
    )?;

    if menu_items.is_empty() {
        menu.append(&add_item)?;
        return Ok(());
    }

    for (item, title) in menu_items {
        menu.append(&MenuItem::with_id(
            app,
            format!("{COMPANION_MENU_PREFIX}{}", item.id),
            &title,
            true,
            None::<&str>,
        )?)?;
    }

    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&add_item)?;
    menu.append(&MenuItem::with_id(
        app,
        MENU_COMPANION_COPY_HINT,
        labels.copy_hint,
        false,
        None::<&str>,
    )?)?;

    Ok(())
}

pub fn refresh_recent_skills_menu(app: &AppHandle) -> Result<(), String> {
    let Some(tray_state) = app.try_state::<TrayState>() else {
        return Ok(());
    };
    let Some(recent_menu) = tray_state.recent_menu.lock().unwrap().clone() else {
        return Ok(());
    };
    let language = *tray_state.language.lock().map_err(|e| e.to_string())?;
    populate_recent_menu(app, &recent_menu, language.labels()).map_err(|e| e.to_string())
}

fn replace_recent_menu_items(
    app: &AppHandle,
    menu: &Submenu<Wry>,
    recent: &[RecentSkillUsage],
    labels: TrayLabels,
) -> tauri::Result<()> {
    while menu.remove_at(0)?.is_some() {}

    if recent.is_empty() {
        menu.append(&MenuItem::with_id(
            app,
            MENU_RECENT_EMPTY,
            labels.empty_recent,
            false,
            None::<&str>,
        )?)?;
        return Ok(());
    }

    for item in recent {
        menu.append(&MenuItem::with_id(
            app,
            format!("{RECENT_MENU_PREFIX}{}", item.name),
            truncate_menu_title(&item.command),
            true,
            None::<&str>,
        )?)?;
    }

    Ok(())
}

fn populate_recent_menu(
    app: &AppHandle,
    menu: &Submenu<Wry>,
    labels: TrayLabels,
) -> tauri::Result<()> {
    let agent = skill_usage_cache::selected_agent(app);
    menu.set_text(labels.recent_skills)?;
    let snapshot = app.state::<SkillUsageCache>().snapshot(&agent);
    let recent = snapshot
        .usage
        .as_ref()
        .map(|u| u.recent.as_slice())
        .unwrap_or_default();
    replace_recent_menu_items(app, menu, recent, labels)?;
    if snapshot.error.is_some() || snapshot.usage.is_none() {
        while menu.remove_at(0)?.is_some() {}
        let zh = labels == TrayLanguage::Zh.labels();
        let title = if snapshot.loading {
            if zh {
                "正在读取…"
            } else {
                "Loading usage…"
            }
        } else if snapshot.error.is_some() {
            if zh {
                "读取失败，点击重试"
            } else {
                "Could not read usage. Click to retry"
            }
        } else if zh {
            "正在读取…"
        } else {
            "Loading usage…"
        };
        menu.append(&MenuItem::with_id(
            app,
            MENU_RECENT_RETRY,
            title,
            snapshot.error.is_some() && !snapshot.loading,
            None::<&str>,
        )?)?;
        for item in recent {
            menu.append(&MenuItem::with_id(
                app,
                format!("{RECENT_MENU_PREFIX}{}", item.name),
                truncate_menu_title(&item.command),
                true,
                None::<&str>,
            )?)?;
        }
    }
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&MenuItem::with_id(
        app,
        MENU_RECENT_USAGE,
        labels.view_usage,
        true,
        None::<&str>,
    )?)?;
    if !recent.is_empty() {
        menu.append(&MenuItem::with_id(
            app,
            MENU_RECENT_COPY_HINT,
            labels.copy_hint,
            false,
            None::<&str>,
        )?)?;
    }
    Ok(())
}

fn handle_tray_menu_event(app: &AppHandle, event: tauri::menu::MenuEvent) {
    let id = event.id().as_ref();
    match id {
        MENU_OPEN => show_main_window(app),
        MENU_WEBSITE => {
            if let Err(error) = app.opener().open_url(OFFICIAL_WEBSITE_URL, None::<&str>) {
                eprintln!("Failed to open official website: {error}");
            }
        }
        MENU_SETTINGS => {
            show_main_window(app);
            if let Err(error) = app.emit(NAVIGATE_EVENT, "settings") {
                eprintln!("Failed to emit navigate event: {error}");
            }
        }
        MENU_COMPANION_ADD | MENU_RECENT_USAGE => {
            show_main_window(app);
            if let Err(error) = app.emit(
                NAVIGATE_EVENT,
                if id == MENU_RECENT_USAGE {
                    "settings:skill-usage"
                } else {
                    "settings:skill-companion"
                },
            ) {
                eprintln!("Failed to emit companion navigation event: {error}");
            }
        }
        MENU_QUIT => app.exit(0),
        MENU_RECENT_RETRY => skill_usage_cache::refresh_selected(app),
        _ => {
            if let Some(item_id) = companion_item_id_from_menu_id(id) {
                if let Err(error) = copy_companion_item(app, item_id) {
                    eprintln!("Failed to copy skill companion item: {error}");
                }
            } else if let Some(skill_name) = recent_skill_name_from_menu_id(id) {
                if let Err(error) = copy_recent_skill(skill_name) {
                    eprintln!("Failed to copy recent skill: {error}");
                }
            }
        }
    }
}

pub fn show_main_window(app: &AppHandle) {
    if !app
        .try_state::<AppState>()
        .is_some_and(|state| state.main_window_ready.load(Ordering::Relaxed))
    {
        return;
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

#[tauri::command]
pub fn finish_main_window_startup(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    if !state.main_window_ready.load(Ordering::Relaxed) {
        window.show().map_err(|error| error.to_string())?;
        state.main_window_ready.store(true, Ordering::Relaxed);
        let _ = window.set_focus();
    }
    Ok(())
}

fn copy_companion_item(app: &AppHandle, item_id: &str) -> Result<(), String> {
    let item = {
        let state = app.state::<AppState>();
        let settings = state.settings.lock().map_err(|e| e.to_string())?;
        parse_skill_companion_items(&settings)
            .into_iter()
            .find(|item| item.id == item_id && !item.content.trim().is_empty())
    };
    let Some(item) = item else {
        return Ok(());
    };

    let mut clipboard = arboard::Clipboard::new().map_err(|e| e.to_string())?;
    clipboard.set_text(item.content).map_err(|e| e.to_string())
}

fn copy_recent_skill(skill_name: &str) -> Result<(), String> {
    let mut clipboard = arboard::Clipboard::new().map_err(|e| e.to_string())?;
    clipboard
        .set_text(skill_name.to_string())
        .map_err(|e| e.to_string())
}

pub fn companion_menu_title(content: &str) -> Option<String> {
    let first_line = content.lines().find_map(|line| {
        let collapsed = line.split_whitespace().collect::<Vec<_>>().join(" ");
        if collapsed.is_empty() {
            None
        } else {
            Some(collapsed)
        }
    })?;
    Some(truncate_menu_title(&first_line))
}

fn truncate_menu_title(title: &str) -> String {
    use unicode_width::{UnicodeWidthChar, UnicodeWidthStr};

    const MAX_WIDTH: usize = 36;
    const PREFIX_WIDTH: usize = 33;
    if UnicodeWidthStr::width(title) <= MAX_WIDTH {
        return title.to_string();
    }
    let mut accumulated = 0usize;
    let prefix: String = title
        .chars()
        .take_while(|ch| {
            accumulated += UnicodeWidthChar::width(*ch).unwrap_or(1);
            accumulated <= PREFIX_WIDTH
        })
        .collect();
    format!("{prefix}...")
}

#[cfg(test)]
mod tests {
    use super::{
        companion_item_id_from_menu_id, companion_menu_title, parse_skill_companion_items,
        recent_skill_name_from_menu_id, validate_skill_companion_items, SkillCompanionItem,
        TrayLanguage, SKILL_COMPANION_ITEMS_SETTING,
    };
    use crate::persistence::Settings;
    use std::collections::HashMap;

    fn item(id: &str) -> SkillCompanionItem {
        SkillCompanionItem {
            id: id.to_string(),
            content: "Use this prompt".to_string(),
        }
    }

    #[test]
    fn parse_missing_or_invalid_items_as_empty() {
        let empty = Settings {
            values: HashMap::new(),
        };
        assert!(parse_skill_companion_items(&empty).is_empty());

        let invalid = Settings {
            values: HashMap::from([(SKILL_COMPANION_ITEMS_SETTING.to_string(), "{".to_string())]),
        };
        assert!(parse_skill_companion_items(&invalid).is_empty());
    }

    #[test]
    fn parse_items_from_settings() {
        let settings = Settings {
            values: HashMap::from([(
                SKILL_COMPANION_ITEMS_SETTING.to_string(),
                r#"[{"id":"one","title":"legacy title","content":"Use this prompt","enabled":false}]"#
                    .to_string(),
            )]),
        };
        assert_eq!(parse_skill_companion_items(&settings), vec![item("one")]);
    }

    #[test]
    fn validate_rejects_empty_fields_and_duplicate_ids() {
        assert!(validate_skill_companion_items(&[item("one")]).is_ok());

        let mut empty_content = item("one");
        empty_content.content = " ".to_string();
        assert!(validate_skill_companion_items(&[empty_content]).is_err());

        assert!(validate_skill_companion_items(&[item("one"), item("one")]).is_err());
    }

    #[test]
    fn parses_companion_menu_item_ids() {
        assert_eq!(
            companion_item_id_from_menu_id("skill-companion:abc"),
            Some("abc")
        );
        assert_eq!(companion_item_id_from_menu_id("tray-open"), None);
        assert_eq!(
            recent_skill_name_from_menu_id("skill-recent:code-review"),
            Some("code-review")
        );
        assert_eq!(recent_skill_name_from_menu_id("tray-open"), None);
    }

    #[test]
    fn derives_menu_titles_from_content() {
        assert_eq!(
            companion_menu_title("\n  Review   this code  \nsecond line"),
            Some("Review this code".to_string())
        );
        assert_eq!(companion_menu_title(" \n\t"), None);
        assert_eq!(
            companion_menu_title("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMN"),
            Some("abcdefghijklmnopqrstuvwxyzABCDEFG...".to_string())
        );
        assert_eq!(
            companion_menu_title("这是一些中文测试文本用于验证截断功能是否正确工作"),
            Some("这是一些中文测试文本用于验证截断...".to_string())
        );
        assert_eq!(companion_menu_title("短文本"), Some("短文本".to_string()));
    }

    #[test]
    fn maps_tray_labels_by_language() {
        let english = TrayLanguage::from_code("en-US").labels();
        assert_eq!(english.open_main_window, "Open main window");
        assert_eq!(english.open_official_website, "Open official website");
        assert_eq!(english.settings, "Settings");
        assert_eq!(english.skill_companion, "Common Commands");
        assert_eq!(english.recent_skills, "Recently Used");
        assert_eq!(english.view_usage, "View usage");
        assert_eq!(english.copy_hint, "Click an item to copy");
        assert_eq!(english.add_companion, "Add new item...");
        assert_eq!(english.empty_recent, "No recent skills");
        assert_eq!(english.quit, "Quit");

        let chinese = TrayLanguage::from_code("zh-CN").labels();
        assert_eq!(chinese.open_main_window, "打开主界面");
        assert_eq!(chinese.open_official_website, "打开官方网站");
        assert_eq!(chinese.settings, "设置");
        assert_eq!(chinese.skill_companion, "常用指令");
        assert_eq!(chinese.recent_skills, "最近使用");
        assert_eq!(chinese.view_usage, "查看使用情况");
        assert_eq!(chinese.copy_hint, "点击条目即可复制");
        assert_eq!(chinese.add_companion, "添加新条目…");
        assert_eq!(chinese.empty_recent, "暂无最近使用");
        assert_eq!(chinese.quit, "退出");
    }
}
