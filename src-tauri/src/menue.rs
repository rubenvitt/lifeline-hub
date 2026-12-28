//! Anwendungsmenü der Hülle: „Server wechseln…“, „Nach Updates suchen…“ (desktop-huelle,
//! desktop-auslieferung), „Neues Fenster“ (LLH-1281), „Wand öffnen“ und „Fehlende Fenster öffnen“
//! (LLH-2731) neben den Standardeinträgen.
//!
//! Keine eigenen Tastenkürzel: ein Menükürzel fängt die Taste ab, bevor die Anwendung sie sieht,
//! und die Anwendung hat eigene (Sprungpalette u. a.). Einzige Ausnahme ist ⌘N/Strg+N für „Neues
//! Fenster“: im Browser gehört die Taste dem Browser, die Anwendung kann sie also nie belegen.
//! „Bearbeiten“ gibt es nur auf macOS — dort gehen Kopieren/Einfügen im Webview nur über
//! Menüeinträge; WebView2 kann es selbst.

use tauri::menu::{Menu, MenuEvent, MenuItem, MenuItemKind, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Manager, Wry};

const SERVER_WECHSELN: &str = "server-wechseln";
const UPDATES_SUCHEN: &str = "updates-suchen";
const NEU_LADEN: &str = "neu-laden";
const NEUES_FENSTER: &str = "neues-fenster";
const WAND_OEFFNEN: &str = "wand-oeffnen";
/// Gesperrt, bis beim Start ein Schirm fehlte; der Text nennt dann, was fehlt (LLH-2731).
const FEHLENDE_OEFFNEN: &str = "fehlende-oeffnen";

pub fn bauen(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let wechseln = MenuItem::with_id(app, SERVER_WECHSELN, "Server wechseln…", true, None::<&str>)?;
    let updates = MenuItem::with_id(
        app,
        UPDATES_SUCHEN,
        "Nach Updates suchen…",
        true,
        None::<&str>,
    )?;
    // Ohne Browserleiste der einzige Weg, eine Seite nach einem Netzausfall neu anzufordern.
    let neu_laden = MenuItem::with_id(app, NEU_LADEN, "Neu laden", true, None::<&str>)?;
    let neues_fenster = MenuItem::with_id(
        app,
        NEUES_FENSTER,
        "Neues Fenster",
        true,
        Some("CmdOrCtrl+N"),
    )?;
    let wand = MenuItem::with_id(app, WAND_OEFFNEN, "Wand öffnen", true, None::<&str>)?;
    let fehlende = MenuItem::with_id(
        app,
        FEHLENDE_OEFFNEN,
        "Fehlende Fenster öffnen",
        false,
        None::<&str>,
    )?;
    let trenner = || PredefinedMenuItem::separator(app);

    #[cfg(target_os = "macos")]
    {
        let anwendung = Submenu::with_items(
            app,
            "Lifeline Hub",
            true,
            &[
                &PredefinedMenuItem::about(app, Some("Über Lifeline Hub"), None)?,
                &updates,
                &trenner()?,
                &wechseln,
                &trenner()?,
                &PredefinedMenuItem::services(app, Some("Dienste"))?,
                &trenner()?,
                &PredefinedMenuItem::hide(app, Some("Lifeline Hub ausblenden"))?,
                &PredefinedMenuItem::hide_others(app, Some("Andere ausblenden"))?,
                &PredefinedMenuItem::show_all(app, Some("Alle einblenden"))?,
                &trenner()?,
                &PredefinedMenuItem::quit(app, Some("Lifeline Hub beenden"))?,
            ],
        )?;
        let bearbeiten = Submenu::with_items(
            app,
            "Bearbeiten",
            true,
            &[
                &PredefinedMenuItem::undo(app, Some("Widerrufen"))?,
                &PredefinedMenuItem::redo(app, Some("Wiederholen"))?,
                &trenner()?,
                &PredefinedMenuItem::cut(app, Some("Ausschneiden"))?,
                &PredefinedMenuItem::copy(app, Some("Kopieren"))?,
                &PredefinedMenuItem::paste(app, Some("Einsetzen"))?,
                &PredefinedMenuItem::select_all(app, Some("Alles auswählen"))?,
            ],
        )?;
        let fenster = Submenu::with_items(
            app,
            "Fenster",
            true,
            &[
                &neues_fenster,
                &wand,
                &fehlende,
                &neu_laden,
                &trenner()?,
                &PredefinedMenuItem::minimize(app, Some("Im Dock ablegen"))?,
                &PredefinedMenuItem::maximize(app, Some("Zoomen"))?,
                &PredefinedMenuItem::fullscreen(app, Some("Vollbild"))?,
                &trenner()?,
                &PredefinedMenuItem::close_window(app, Some("Fenster schließen"))?,
            ],
        )?;
        Menu::with_items(app, &[&anwendung, &bearbeiten, &fenster])
    }

    #[cfg(not(target_os = "macos"))]
    {
        let anwendung = Submenu::with_items(
            app,
            "Lifeline Hub",
            true,
            &[
                &neues_fenster,
                &wand,
                &fehlende,
                &trenner()?,
                &wechseln,
                &neu_laden,
                &updates,
                &trenner()?,
                &PredefinedMenuItem::quit(app, Some("Beenden"))?,
            ],
        )?;
        Menu::with_items(app, &[&anwendung])
    }
}

pub fn behandeln(app: &AppHandle, ereignis: MenuEvent) {
    match ereignis.id().as_ref() {
        SERVER_WECHSELN => crate::zeige_maske(app, None),
        UPDATES_SUCHEN => crate::update::auf_wunsch_pruefen(app.clone()),
        NEUES_FENSTER => crate::neues_fenster_aus_menue(app),
        // Wie „Neues Fenster“ nicht im Ereignis selbst bauen (Windows blockiert sonst).
        WAND_OEFFNEN => {
            let app = app.clone();
            tauri::async_runtime::spawn(async move { crate::wand_aus_menue(&app) });
        }
        FEHLENDE_OEFFNEN => {
            let app = app.clone();
            tauri::async_runtime::spawn(async move { crate::fehlende_oeffnen(&app) });
        }
        // Das Fenster mit Fokus — mit Nebenfenstern (LFH-782) ist das nicht immer das Hauptfenster.
        NEU_LADEN => {
            let fenster = app
                .webview_windows()
                .into_values()
                .find(|fenster| fenster.is_focused().unwrap_or(false))
                .or_else(|| app.get_webview_window(crate::FENSTER));
            if let Some(fenster) = fenster {
                let _ = fenster.reload();
            }
        }
        _ => {}
    }
}

/// Setzt Text und Freigabe von „Fehlende Fenster öffnen“.
pub fn fehlend_setzen(app: &AppHandle, text: &str, frei: bool) {
    let Some(eintrag) = app
        .menu()
        .and_then(|menue| finde(&menue.items().ok()?, FEHLENDE_OEFFNEN))
    else {
        return;
    };
    let _ = eintrag.set_text(text);
    let _ = eintrag.set_enabled(frei);
}

fn finde(eintraege: &[MenuItemKind<Wry>], id: &str) -> Option<MenuItem<Wry>> {
    eintraege.iter().find_map(|eintrag| match eintrag {
        MenuItemKind::MenuItem(eintrag) if eintrag.id() == id => Some(eintrag.clone()),
        MenuItemKind::Submenu(unter) => finde(&unter.items().ok()?, id),
        _ => None,
    })
}
