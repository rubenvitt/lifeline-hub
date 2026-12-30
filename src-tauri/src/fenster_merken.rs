//! Fenster und Schirme merken (LLH-2731, Epic LLH-2726 „Mehrere Bildschirme“): je Fenster
//! Schirm, Lage, Größe, maximiert, Vollbild und die zuletzt offene Seite, gespeichert in
//! `<app_config_dir>/fenster.json`, beim Start wiederhergestellt.
//!
//! Hier stehen nur reine Funktionen und die Datei; `main.rs` misst die Fenster und baut sie. Das
//! Plugin `tauri-plugin-window-state` deckt den Auftrag nicht: Es merkt Lage und Größe je
//! Kennung, aber weder welche Fenster offen waren noch ihre Seite, und es kennt keine Regel für
//! einen fehlenden Schirm.
//!
//! Regeln beim Start ([`plane`]):
//! - Das **Arbeitsfenster** öffnet immer, auf seinem Schirm, wenn es den noch gibt, sonst dort,
//!   wo das System ein neues Fenster hinlegt.
//! - Ein **Nebenfenster** und die **Wand** öffnen nur auf ihrem eigenen Schirm. Fehlt er (Laptop
//!   allein, Fernseher aus), bleiben sie zu und stehen unter „Fehlende Fenster öffnen“ im Menü,
//!   statt sich auf einen anderen Schirm zu stapeln.
//! - Die **Seite** ist nur der Pfad, nie Query oder Fragment: die tragen Freitext (ETB-Suche
//!   `?q=`), und die Datei bleibt liegen. Sie gilt nur für denselben Server; nach einem
//!   Serverwechsel beginnt jedes Fenster auf der Startseite.
//!
//! Eine fehlende, kaputte oder fremde Datei heißt „nichts gemerkt“: dann ein Fenster wie bisher.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use url::Url;

pub const DATEINAME: &str = "fenster.json";

/// So viele Fenster merkt sich die Hülle höchstens; mehr stellt sie nicht wieder her.
pub const MAX_FENSTER: usize = 8;

/// Welche Rolle ein Fenster beim Start hat.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Art {
    /// Das Fenster `main`: öffnet immer.
    Arbeit,
    /// Ein weiteres Fenster (`neben-*`).
    Neben,
    /// Die Wand (LLH-2730) für den Fernseher, Fenster `neben-wand`.
    Wand,
}

/// Ein Schirm, wie das System ihn meldet, in physischen Pixeln.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Schirm {
    /// Name des Schirms, sofern das System einen nennt (macOS, Windows).
    pub name: Option<String>,
    pub x: i32,
    pub y: i32,
    pub breite: u32,
    pub hoehe: u32,
}

/// Lage eines Fensters, in physischen Pixeln: `x`/`y` relativ zur linken oberen Ecke seines
/// Schirms, Größe des Inhalts (ohne Rahmen).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Lage {
    pub x: i32,
    pub y: i32,
    pub breite: u32,
    pub hoehe: u32,
    #[serde(default)]
    pub maximiert: bool,
    #[serde(default)]
    pub vollbild: bool,
}

/// Ein gemerktes Fenster.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Gemerkt {
    pub art: Art,
    /// Pfad der zuletzt offenen Seite auf dem gemerkten Server, ohne Query und Fragment.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub seite: Option<String>,
    /// Der Schirm, auf dem das Fenster stand; fehlt, wenn das System keinen nannte.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub schirm: Option<Schirm>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lage: Option<Lage>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Datei {
    /// Origin des Servers, zu dem die Seiten gehören.
    pub server: String,
    pub fenster: Vec<Gemerkt>,
}

pub fn pfad(konfig_dir: &Path) -> PathBuf {
    konfig_dir.join(DATEINAME)
}

pub fn lesen(konfig_dir: &Path) -> Option<Datei> {
    let inhalt = fs::read_to_string(pfad(konfig_dir)).ok()?;
    serde_json::from_str(&inhalt).ok()
}

pub fn schreiben(konfig_dir: &Path, datei: &Datei) -> io::Result<()> {
    fs::create_dir_all(konfig_dir)?;
    // Erst daneben schreiben, dann umbenennen: ein Absturz mitten im Schreiben lässt die alte
    // Datei stehen statt einer halben.
    let neu = konfig_dir.join(format!("{DATEINAME}.neu"));
    fs::write(&neu, serde_json::to_vec_pretty(datei)?)?;
    fs::rename(neu, pfad(konfig_dir))
}

fn origin(url: &Url) -> String {
    url.origin().ascii_serialization()
}

/// Die Wand eines Einsatzes, wie `istWandPfad` im Frontend (`frontend/src/routing/deeplinks.ts`).
pub fn ist_wand_pfad(pfad: &str) -> bool {
    let Some(rest) = pfad.strip_prefix("/einsaetze/") else {
        return false;
    };
    let rest = rest.strip_suffix('/').unwrap_or(rest);
    match rest.split_once('/') {
        Some((id, "wand")) => !id.is_empty() && id.bytes().all(|b| b.is_ascii_digit()),
        _ => false,
    }
}

/// Die Wand des Einsatzes, in dem `seite` steht (`/einsaetze/<id>/…`), auf dem Server `server`.
pub fn wand_ziel(server: &Url, seite: &Url) -> Option<Url> {
    if origin(server) != origin(seite) {
        return None;
    }
    let rest = seite.path().strip_prefix("/einsaetze/")?;
    let id = rest.split('/').next()?;
    if id.is_empty() || !id.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    server.join(&format!("/einsaetze/{id}/wand")).ok()
}

/// Was von `seite` gemerkt wird: nur der Pfad, und nur für eine Seite des Servers.
pub fn seite_von(server: &Url, seite: &Url) -> Option<String> {
    (matches!(seite.scheme(), "http" | "https") && origin(server) == origin(seite))
        .then(|| seite.path().to_string())
}

/// Die Adresse, mit der ein gemerktes Fenster beginnt: seine Seite auf dem Server, wenn die Datei
/// zu diesem Server gehört und der Pfad dort bleibt; sonst die Startseite.
pub fn ziel_von(server: &Url, datei_server: &str, seite: Option<&str>) -> Url {
    let gleich = datei_server == origin(server);
    seite
        .filter(|pfad| gleich && pfad.starts_with('/') && !pfad.starts_with("//"))
        .and_then(|pfad| server.join(pfad).ok())
        .filter(|ziel| origin(ziel) == origin(server))
        .unwrap_or_else(|| server.clone())
}

/// Der Schirm eines gemerkten Fensters unter den heutigen: zuerst derselbe Name in gleicher Größe
/// und Lage, dann derselbe Name in gleicher Größe, dann derselbe Name. Ohne Namen zählt nur, was
/// in Größe und Lage gleich ist. `None` heißt: der Schirm fehlt.
pub fn finde_schirm<'a>(gemerkt: &Schirm, heute: &'a [Schirm]) -> Option<&'a Schirm> {
    let gleiche_groesse = |s: &&Schirm| s.breite == gemerkt.breite && s.hoehe == gemerkt.hoehe;
    let gleiche_lage = |s: &&Schirm| s.x == gemerkt.x && s.y == gemerkt.y;
    match &gemerkt.name {
        Some(name) => {
            let gleicher_name: Vec<&Schirm> = heute
                .iter()
                .filter(|s| s.name.as_ref() == Some(name))
                .collect();
            gleicher_name
                .iter()
                .find(|s| gleiche_groesse(s) && gleiche_lage(s))
                .or_else(|| gleicher_name.iter().find(|s| gleiche_groesse(s)))
                .or_else(|| gleicher_name.first())
                .copied()
        }
        None => heute.iter().find(|s| gleiche_groesse(s) && gleiche_lage(s)),
    }
}

/// Wohin ein Fenster auf seinem wiedergefundenen Schirm kommt, absolut in physischen Pixeln. Hat
/// der Schirm eine andere Auflösung als damals, rückt die Lage anteilig mit; das Fenster bleibt
/// ganz auf dem Schirm.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Platzierung {
    pub x: i32,
    pub y: i32,
    pub breite: u32,
    pub hoehe: u32,
    pub maximiert: bool,
    pub vollbild: bool,
}

pub fn platziere(lage: &Lage, damals: &Schirm, heute: &Schirm) -> Platzierung {
    let anteilig = |wert: i32, alt: u32, neu: u32| -> i64 {
        if alt == neu || alt == 0 {
            i64::from(wert)
        } else {
            i64::from(wert) * i64::from(neu) / i64::from(alt)
        }
    };
    let breite = lage.breite.min(heute.breite).max(1);
    let hoehe = lage.hoehe.min(heute.hoehe).max(1);
    let x =
        anteilig(lage.x, damals.breite, heute.breite).clamp(0, i64::from(heute.breite - breite));
    let y = anteilig(lage.y, damals.hoehe, heute.hoehe).clamp(0, i64::from(heute.hoehe - hoehe));
    Platzierung {
        x: heute.x + x as i32,
        y: heute.y + y as i32,
        breite,
        hoehe,
        maximiert: lage.maximiert,
        vollbild: lage.vollbild,
    }
}

/// Ein Fenster, das beim Start öffnet.
#[derive(Debug, Clone, PartialEq)]
pub struct Oeffnen {
    pub art: Art,
    pub ziel: Url,
    /// `None`: wo das System ein neues Fenster hinlegt (nur das Arbeitsfenster ohne Schirm).
    pub platz: Option<Platzierung>,
}

/// Was beim Start geschieht: die Fenster, die öffnen (das Arbeitsfenster zuerst), und die, deren
/// Schirm fehlt.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Plan {
    pub oeffnen: Vec<Oeffnen>,
    pub fehlend: Vec<Fehlend>,
}

/// Ein gemerktes Fenster, dessen Schirm beim Start fehlte. Das Menü öffnet es auf Wunsch.
#[derive(Debug, Clone, PartialEq)]
pub struct Fehlend {
    pub art: Art,
    pub ziel: Url,
    pub gemerkt: Gemerkt,
}

fn platz_auf(gemerkt: &Gemerkt, heute: &[Schirm]) -> Option<Platzierung> {
    let damals = gemerkt.schirm.as_ref()?;
    let lage = gemerkt.lage.as_ref()?;
    let schirm = finde_schirm(damals, heute)?;
    Some(platziere(lage, damals, schirm))
}

/// Plant den Start aus der Datei und den Schirmen, die es heute gibt. Ohne Datei ein Fenster auf
/// der Startseite wie bisher. Fehlt ein Arbeitsfenster in der Datei (es war vor den anderen
/// geschlossen worden), übernimmt das erste Nebenfenster seine Rolle.
pub fn plane(datei: Option<&Datei>, server: &Url, heute: &[Schirm]) -> Plan {
    let arbeit_allein = || Plan {
        oeffnen: vec![Oeffnen {
            art: Art::Arbeit,
            ziel: server.clone(),
            platz: None,
        }],
        fehlend: Vec::new(),
    };
    let Some(datei) = datei else {
        return arbeit_allein();
    };
    let mut fenster: Vec<Gemerkt> = datei.fenster.iter().take(MAX_FENSTER).cloned().collect();
    // Eine Wand ohne Wand-Seite ist keine: sie ginge als leeres Fenster auf.
    fenster.retain(|f| {
        f.art != Art::Wand
            || f.seite.as_deref().is_some_and(ist_wand_pfad) && datei.server == origin(server)
    });
    let arbeit = fenster
        .iter()
        .position(|f| f.art == Art::Arbeit)
        .or_else(|| fenster.iter().position(|f| f.art == Art::Neben));
    let Some(arbeit) = arbeit else {
        return arbeit_allein();
    };
    let mut erstes = fenster.remove(arbeit);
    erstes.art = Art::Arbeit;
    let mut plan = Plan {
        oeffnen: vec![Oeffnen {
            art: Art::Arbeit,
            ziel: ziel_von(server, &datei.server, erstes.seite.as_deref()),
            platz: platz_auf(&erstes, heute),
        }],
        fehlend: Vec::new(),
    };
    let mut wand_gesehen = false;
    for gemerkt in fenster {
        // Höchstens eine Wand, und nur ein Arbeitsfenster: ein zweites gilt als Nebenfenster.
        let art = match gemerkt.art {
            Art::Wand if wand_gesehen => continue,
            Art::Wand => {
                wand_gesehen = true;
                Art::Wand
            }
            Art::Arbeit | Art::Neben => Art::Neben,
        };
        let ziel = ziel_von(server, &datei.server, gemerkt.seite.as_deref());
        match platz_auf(&gemerkt, heute) {
            Some(platz) => plan.oeffnen.push(Oeffnen {
                art,
                ziel,
                platz: Some(platz),
            }),
            None => plan.fehlend.push(Fehlend { art, ziel, gemerkt }),
        }
    }
    plan
}

/// Text und Freigabe des Menüeintrags für fehlende Fenster: was fehlt, sonst gesperrt.
pub fn fehlend_eintrag(fehlend: &[Art]) -> (String, bool) {
    let neben = fehlend.iter().filter(|art| **art != Art::Wand).count();
    let wand = fehlend.contains(&Art::Wand);
    let mut teile = Vec::new();
    match neben {
        0 => {}
        1 => teile.push("Nebenfenster".to_string()),
        n => teile.push(format!("{n} Nebenfenster")),
    }
    if wand {
        teile.push("Wand".to_string());
    }
    if teile.is_empty() {
        ("Fehlende Fenster öffnen".to_string(), false)
    } else {
        (
            format!("Fehlende Fenster öffnen: {}", teile.join(", ")),
            true,
        )
    }
}

/// Wohin eine neue Wand kommt: auf den größten Schirm, auf dem noch kein Fenster der App steht
/// (der Fernseher), sonst `None` (dann versetzt wie jedes neue Fenster).
pub fn freier_schirm<'a>(heute: &'a [Schirm], belegt: &[Schirm]) -> Option<&'a Schirm> {
    heute
        .iter()
        .filter(|schirm| !belegt.contains(schirm))
        .max_by_key(|schirm| u64::from(schirm.breite) * u64::from(schirm.hoehe))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(s: &str) -> Url {
        Url::parse(s).unwrap()
    }

    const SERVER: &str = "https://elw.local:8443";

    fn schirm(name: &str, x: i32, breite: u32, hoehe: u32) -> Schirm {
        Schirm {
            name: Some(name.to_string()),
            x,
            y: 0,
            breite,
            hoehe,
        }
    }

    fn laptop() -> Schirm {
        schirm("Eingebaut", 0, 2880, 1800)
    }
    fn monitor() -> Schirm {
        schirm("DELL U2720Q", 2880, 3840, 2160)
    }
    fn fernseher() -> Schirm {
        schirm("LG TV", 6720, 1920, 1080)
    }

    fn lage(x: i32, y: i32) -> Lage {
        Lage {
            x,
            y,
            breite: 1600,
            hoehe: 1000,
            maximiert: false,
            vollbild: false,
        }
    }

    fn gemerkt(art: Art, seite: &str, auf: Schirm, lage: Lage) -> Gemerkt {
        Gemerkt {
            art,
            seite: Some(seite.to_string()),
            schirm: Some(auf),
            lage: Some(lage),
        }
    }

    fn elw() -> Datei {
        Datei {
            server: SERVER.to_string(),
            fenster: vec![
                gemerkt(
                    Art::Arbeit,
                    "/einsaetze/7/meldungen",
                    laptop(),
                    lage(100, 80),
                ),
                gemerkt(Art::Neben, "/einsaetze/7/lagekarte", monitor(), lage(0, 0)),
                gemerkt(
                    Art::Wand,
                    "/einsaetze/7/wand",
                    fernseher(),
                    Lage {
                        vollbild: true,
                        ..lage(0, 0)
                    },
                ),
            ],
        }
    }

    #[test]
    fn alle_schirme_da_alles_steht_wieder_an_seinem_platz() {
        let plan = plane(
            Some(&elw()),
            &url(SERVER),
            &[laptop(), monitor(), fernseher()],
        );
        assert!(plan.fehlend.is_empty());
        let arten: Vec<Art> = plan.oeffnen.iter().map(|o| o.art).collect();
        assert_eq!(arten, [Art::Arbeit, Art::Neben, Art::Wand]);
        assert_eq!(
            plan.oeffnen[0].ziel,
            url("https://elw.local:8443/einsaetze/7/meldungen")
        );
        assert_eq!(
            plan.oeffnen[1].platz.map(|p| (p.x, p.y)),
            Some((2880, 0)),
            "Nebenfenster auf dem Monitor"
        );
        let wand = plan.oeffnen[2].platz.unwrap();
        assert_eq!((wand.x, wand.vollbild), (6720, true));
    }

    #[test]
    fn nur_der_laptop_ein_fenster_und_der_rest_fehlt() {
        let plan = plane(Some(&elw()), &url(SERVER), &[laptop()]);
        assert_eq!(plan.oeffnen.len(), 1);
        assert_eq!(plan.oeffnen[0].art, Art::Arbeit);
        assert_eq!(plan.oeffnen[0].platz.map(|p| (p.x, p.y)), Some((100, 80)));
        let fehlend: Vec<Art> = plan.fehlend.iter().map(|f| f.art).collect();
        assert_eq!(fehlend, [Art::Neben, Art::Wand]);
        assert_eq!(
            fehlend_eintrag(&fehlend),
            (
                "Fehlende Fenster öffnen: Nebenfenster, Wand".to_string(),
                true
            )
        );
    }

    #[test]
    fn arbeitsfenster_ohne_seinen_schirm_oeffnet_trotzdem() {
        let plan = plane(Some(&elw()), &url(SERVER), &[monitor()]);
        assert_eq!(plan.oeffnen[0].art, Art::Arbeit);
        assert_eq!(plan.oeffnen[0].platz, None);
        assert_eq!(plan.oeffnen[1].art, Art::Neben);
        assert_eq!(plan.fehlend.len(), 1);
    }

    #[test]
    fn ohne_datei_ein_fenster_auf_der_startseite() {
        let plan = plane(None, &url(SERVER), &[laptop()]);
        assert_eq!(
            plan,
            Plan {
                oeffnen: vec![Oeffnen {
                    art: Art::Arbeit,
                    ziel: url(SERVER),
                    platz: None
                }],
                fehlend: vec![]
            }
        );
    }

    #[test]
    fn ohne_arbeitsfenster_uebernimmt_das_erste_nebenfenster() {
        let mut datei = elw();
        datei.fenster.remove(0);
        let plan = plane(
            Some(&datei),
            &url(SERVER),
            &[laptop(), monitor(), fernseher()],
        );
        assert_eq!(plan.oeffnen[0].art, Art::Arbeit);
        assert_eq!(
            plan.oeffnen[0].ziel,
            url("https://elw.local:8443/einsaetze/7/lagekarte")
        );
        assert_eq!(plan.oeffnen.len(), 2);
    }

    #[test]
    fn nur_eine_wand_mit_wand_seite() {
        let mut datei = elw();
        datei.fenster.push(gemerkt(
            Art::Wand,
            "/einsaetze/8/wand",
            fernseher(),
            lage(0, 0),
        ));
        datei.fenster.push(gemerkt(
            Art::Wand,
            "/einsaetze/8/meldungen",
            monitor(),
            lage(0, 0),
        ));
        let plan = plane(
            Some(&datei),
            &url(SERVER),
            &[laptop(), monitor(), fernseher()],
        );
        let waende = plan.oeffnen.iter().filter(|o| o.art == Art::Wand).count();
        assert_eq!(waende, 1);
        assert_eq!(plan.oeffnen.len(), 3);
    }

    #[test]
    fn anderer_server_beginnt_auf_der_startseite_ohne_wand() {
        let plan = plane(
            Some(&elw()),
            &url("https://anderer.local"),
            &[laptop(), monitor(), fernseher()],
        );
        assert!(plan
            .oeffnen
            .iter()
            .all(|o| o.ziel == url("https://anderer.local")));
        assert!(plan.oeffnen.iter().all(|o| o.art != Art::Wand));
    }

    #[test]
    fn hoechstens_max_fenster() {
        let mut datei = elw();
        for _ in 0..20 {
            datei
                .fenster
                .push(gemerkt(Art::Neben, "/", monitor(), lage(0, 0)));
        }
        let plan = plane(
            Some(&datei),
            &url(SERVER),
            &[laptop(), monitor(), fernseher()],
        );
        assert_eq!(plan.oeffnen.len() + plan.fehlend.len(), MAX_FENSTER);
    }

    #[test]
    fn schirm_wird_am_namen_erkannt_auch_wenn_er_woanders_steht() {
        let umgestellt = Schirm {
            x: -3840,
            ..monitor()
        };
        assert_eq!(
            finde_schirm(&monitor(), &[laptop(), umgestellt.clone()]),
            Some(&umgestellt)
        );
        let ohne_namen = Schirm {
            name: None,
            ..monitor()
        };
        // Ohne Namen zählen nur Größe und Lage.
        assert_eq!(
            finde_schirm(&ohne_namen, &[laptop(), monitor()]),
            Some(&monitor())
        );
        assert_eq!(
            finde_schirm(&ohne_namen, &[laptop(), umgestellt.clone()]),
            None
        );
        assert_eq!(
            finde_schirm(&ohne_namen, std::slice::from_ref(&ohne_namen)),
            Some(&ohne_namen)
        );
    }

    #[test]
    fn zwei_gleiche_monitore_unterscheidet_die_lage() {
        let links = schirm("DELL", 0, 3840, 2160);
        let rechts = schirm("DELL", 3840, 3840, 2160);
        assert_eq!(
            finde_schirm(&rechts, &[links.clone(), rechts.clone()]),
            Some(&rechts)
        );
    }

    #[test]
    fn andere_aufloesung_rueckt_anteilig_und_bleibt_auf_dem_schirm() {
        let damals = schirm("LG TV", 0, 3840, 2160);
        let heute = schirm("LG TV", 0, 1920, 1080);
        let platz = platziere(
            &Lage {
                x: 2000,
                y: 1000,
                breite: 3000,
                hoehe: 800,
                maximiert: false,
                vollbild: false,
            },
            &damals,
            &heute,
        );
        assert_eq!((platz.breite, platz.hoehe), (1920, 800));
        assert_eq!((platz.x, platz.y), (0, 280));
    }

    #[test]
    fn seite_ist_nur_der_pfad_des_servers() {
        let server = url(SERVER);
        assert_eq!(
            seite_von(
                &server,
                &url("https://elw.local:8443/einsaetze/7/tagebuch?q=Name#x")
            ),
            Some("/einsaetze/7/tagebuch".to_string())
        );
        assert_eq!(seite_von(&server, &url("https://idp.example/login")), None);
        assert_eq!(
            seite_von(&server, &url("tauri://localhost/index.html")),
            None
        );
    }

    #[test]
    fn ziel_bleibt_auf_dem_server() {
        let server = url(SERVER);
        assert_eq!(ziel_von(&server, SERVER, Some("//fremd.example/x")), server);
        assert_eq!(ziel_von(&server, SERVER, Some("x")), server);
        assert_eq!(
            ziel_von(&server, SERVER, Some("/einsaetze")),
            url("https://elw.local:8443/einsaetze")
        );
    }

    #[test]
    fn wand_pfad_wie_im_frontend() {
        assert!(ist_wand_pfad("/einsaetze/12/wand"));
        assert!(ist_wand_pfad("/einsaetze/12/wand/"));
        assert!(!ist_wand_pfad("/einsaetze/x/wand"));
        assert!(!ist_wand_pfad("/einsaetze//wand"));
        assert!(!ist_wand_pfad("/einsaetze/12/wand/mehr"));
        assert!(!ist_wand_pfad("/einsaetze/12/lagekarte"));
    }

    #[test]
    fn wand_des_einsatzes_der_vorderen_seite() {
        let server = url(SERVER);
        assert_eq!(
            wand_ziel(
                &server,
                &url("https://elw.local:8443/einsaetze/7/lagekarte?x=1")
            ),
            Some(url("https://elw.local:8443/einsaetze/7/wand"))
        );
        assert_eq!(
            wand_ziel(&server, &url("https://elw.local:8443/einsaetze")),
            None
        );
        assert_eq!(
            wand_ziel(&server, &url("https://anderer.local/einsaetze/7")),
            None
        );
    }

    #[test]
    fn menue_nennt_was_fehlt() {
        assert_eq!(
            fehlend_eintrag(&[]),
            ("Fehlende Fenster öffnen".to_string(), false)
        );
        assert_eq!(
            fehlend_eintrag(&[Art::Neben, Art::Neben]).0,
            "Fehlende Fenster öffnen: 2 Nebenfenster"
        );
        assert_eq!(
            fehlend_eintrag(&[Art::Wand]).0,
            "Fehlende Fenster öffnen: Wand"
        );
    }

    #[test]
    fn neue_wand_auf_den_groessten_freien_schirm() {
        let heute = [laptop(), monitor(), fernseher()];
        assert_eq!(
            freier_schirm(&heute, &[laptop()]),
            Some(&monitor()),
            "größter freier"
        );
        assert_eq!(
            freier_schirm(&heute, &[laptop(), monitor()]),
            Some(&fernseher())
        );
        assert_eq!(freier_schirm(&heute, &heute), None);
    }

    #[test]
    fn datei_wird_wieder_gelesen_kaputte_ist_keine() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(lesen(dir.path()), None);
        schreiben(dir.path(), &elw()).unwrap();
        assert_eq!(lesen(dir.path()), Some(elw()));
        fs::write(pfad(dir.path()), "{ kaputt").unwrap();
        assert_eq!(lesen(dir.path()), None);
    }
}
