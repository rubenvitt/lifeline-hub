//! Hinweise über den Hub, meldende Seite (LLH-1495, design.md D2–D5; nach Fach A gezogen in
//! LLH-2699, ADR-0204): [`vormerken`] und [`vormerken_erledigt`] schreiben nach dem Commit eines
//! Hinweises eine Zeile in `hinweis_ausgang`, wenn die erreichte Seite Hinweise annimmt
//! ([`ziele`]). Senden, Quittieren und die erreichte Seite liegen in `instanz::spiegel::hinweis`
//! (Fachmodule darüber), ebenso der Abgleich, den [`wecken`] anstößt.

use crate::benachrichtigung::{Adressat, Anlass, BenachrichtigungArt, BenachrichtigungBezugTyp};
use serde::{Deserialize, Serialize};
use sqlx::SqliteConnection;
use std::collections::HashMap;
use std::sync::{Mutex, MutexGuard};
use std::time::Instant;

/// Höchstzahl Adressaten je Hinweis (heute höchstens drei je Schreibweg).
pub const ADRESSATEN_MAX: usize = 32;

/// Höchstzahl Bezüge eines erledigten Hinweises; größere Mengen teilt [`vormerken_erledigt`].
pub const BEZUEGE_MAX: usize = 200;

/// Ein Adressat mit lokalen Kennungen, wie er in `hinweis_ausgang.daten` steht.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdressatLokal {
    pub art: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub wert: Option<String>,
}

/// Inhalt von `hinweis_ausgang.daten`: der Anlass mit den Kennungen dieser Instanz.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Gespeichert {
    pub art: String,
    pub bezug_typ: String,
    pub bezug_ids: Vec<i64>,
    #[serde(default)]
    pub erledigen: bool,
    #[serde(default)]
    pub ausloeser: Option<i64>,
    #[serde(default)]
    pub adressaten: Vec<AdressatLokal>,
    #[serde(default)]
    pub einheit_id: Option<i64>,
    #[serde(default)]
    pub durch_einheit_id: Option<i64>,
}

pub fn adressat_lokal(a: &Adressat) -> AdressatLokal {
    let (art, wert) = match a {
        Adressat::Funktion(f) => ("funktion", Some(f.as_str().to_string())),
        Adressat::Person(id) => ("person", Some(id.to_string())),
        Adressat::Nutzer(id) => ("nutzer", Some(id.to_string())),
        Adressat::ModulLeser(m) => ("modul_leser", Some((*m).to_string())),
        Adressat::ModulSchreiber(m) => ("modul_schreiber", Some((*m).to_string())),
        Adressat::Fuehrungskraefte => ("fuehrungskraefte", None),
        Adressat::Einsatzleitung => ("einsatzleitung", None),
        // Reist nie: ein Anlass am Adapter hat keinen Einsatz und keine Hub-Ziele (LLH-2026).
        // Die erreichte Seite kennt die Textform nicht und verwirft ihn.
        Adressat::OrgAdmins => ("org_admins", None),
    };
    AdressatLokal {
        art: art.into(),
        wert,
    }
}

/// Ein Hub, über den die Hinweise eines Einsatzes reisen und der iOS-Push anbietet, den das
/// Push-Relais aber sperrt (LLH-2074): iPhones von Hub-Konten bekommen dann nichts, und diese
/// Instanz pusht ihnen nicht selbst (die Geräte sind am Hub angemeldet). Die Einsatzleitung sieht
/// es im Einsatz (`EinsatzAnzeige::ios_push_hub_gesperrt`). Gelesen über die Spalte
/// `ios_push_hub_gesperrt_spalte!` in `einsatz::repo`, deren Menge die von [`ziele`] ist.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, utoipa::ToSchema)]
pub struct IosPushHubSperre {
    /// Name des Hubs, wie er sich meldet.
    pub hub_name: String,
    /// Seit wann das Relais ihn sperrt (UTC), wie der Hub es meldet.
    pub since: String,
}

/// Eine Kopplung einer Org, über die Hinweise eines Einsatzes reisen.
#[derive(Debug, Clone, Copy, PartialEq, Eq, sqlx::FromRow)]
pub struct Ziel {
    pub kopplung_org_id: i64,
    /// Die erreichte Seite bietet Web Push an: dann pusht diese Instanz nicht selbst (D4).
    pub web_push: bool,
    /// Die erreichte Seite bietet iOS-Push an (LLH-2040); getrennt von Web Push.
    pub ios_push: bool,
}

/// Ein Push-Kanal. Die Kopplung gilt je Kanal (LLH-2040): Für ein Konto vom Hub lässt diese
/// Instanz den eigenen Push nur in dem Kanal aus, den der Hub selbst anbietet.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kanal {
    WebPush,
    IosPush,
}

impl Kanal {
    /// Bietet die erreichte Seite dieses Ziels den Kanal an?
    pub fn bei(self, ziel: &Ziel) -> bool {
        match self {
            Kanal::WebPush => ziel.web_push,
            Kanal::IosPush => ziel.ios_push,
        }
    }

    /// Kennwort für die Abfrage in [`push_hub_fuer`].
    pub fn kennwort(self) -> &'static str {
        match self {
            Kanal::WebPush => "web_push",
            Kanal::IosPush => "ios_push",
        }
    }
}

/// Wohin die Hinweise dieses Einsatzes reisen (D4): nur ein Einsatz, den diese Instanz führt und
/// liefert (ohne Demo- oder Review-Einsatz und ohne einen zum Abräumen vorgemerkten, wie
/// `instanz::spiegel::liefern`), und nur zu einer aktiven Kopplung, die sich meldet und Hinweise annimmt,
/// mit nicht widerrufener Zuordnung seiner Org. Was nicht geliefert wird, käme am Hub nie an.
/// Dieselbe Grundmenge liest `ios_push_hub_gesperrt_spalte!` in `einsatz::repo` (LLH-2074, dort
/// eingeschränkt auf Kopplungen mit Konten vom Hub): wer hier etwas ändert, zieht es dort nach.
pub async fn ziele(conn: &mut SqliteConnection, einsatz_id: i64) -> Result<Vec<Ziel>, sqlx::Error> {
    sqlx::query_as(concat!(
        "SELECT o.id AS kopplung_org_id, k.gegenueber_web_push AS web_push, \
                k.gegenueber_ios_push AS ios_push \
         FROM einsatz e \
         JOIN instanz_kopplung_org o ON o.org_id = e.org_id AND o.widerrufen_at IS NULL \
         JOIN instanz_kopplung k ON k.id = o.kopplung_id \
         WHERE e.id = ? AND e.spiegel = 0 AND k.richtung = 'meldet_sich' \
           AND k.zustand = 'aktiv' AND k.gegenueber_hinweise = 1 AND ",
        crate::einsatz::verlaesst_instanz_sql!(),
        " AND NOT EXISTS (SELECT 1 FROM einsatz_abraeumen m WHERE m.einsatz_id = e.id) \
         ORDER BY o.id",
    ))
    .bind(einsatz_id)
    .fetch_all(&mut *conn)
    .await
}

/// Pusht die erreichte Seite für diesen Einsatz in diesem Kanal (D4)? Dann lässt
/// [`crate::benachrichtigung`] den eigenen Push in diesem Kanal aus.
pub fn pusht_ueber_hub(ziele: &[Ziel], kanal: Kanal) -> bool {
    ziele.iter().any(|z| kanal.bei(z))
}

/// Welche dieser Konten der Hub kennt, der für diese Ziele in diesem Kanal pusht: ihr Konto kam
/// aus einer solchen Kopplung (Herkunft der Stammdaten). Nur ihnen pusht der Hub; den übrigen
/// pusht diese Instanz selbst (Entscheidung 12.11.2026, design.md D4).
pub async fn konten_am_hub(
    conn: &mut SqliteConnection,
    ziele: &[Ziel],
    kanal: Kanal,
    benutzer_ids: &[i64],
) -> Result<std::collections::HashSet<i64>, sqlx::Error> {
    let kopplungen: Vec<i64> = ziele
        .iter()
        .filter(|z| kanal.bei(z))
        .map(|z| z.kopplung_org_id)
        .collect();
    if kopplungen.is_empty() || benutzer_ids.is_empty() {
        return Ok(std::collections::HashSet::new());
    }
    let konten: Vec<String> = benutzer_ids.iter().map(i64::to_string).collect();
    let gefunden: Vec<String> = sqlx::query_scalar(
        "SELECT lokaler_schluessel FROM stammdaten_herkunft WHERE art = 'konto' \
           AND kopplung_org_id IN (SELECT value FROM json_each(?)) \
           AND lokaler_schluessel IN (SELECT value FROM json_each(?))",
    )
    .bind(serde_json::to_string(&kopplungen).expect("IDs serialisierbar"))
    .bind(serde_json::to_string(&konten).expect("IDs serialisierbar"))
    .fetch_all(&mut *conn)
    .await?;
    Ok(gefunden.iter().filter_map(|k| k.parse().ok()).collect())
}

/// Der Hub, über den dieser Nutzer Push in diesem Kanal bekommt (design.md D7): sein Konto kam
/// aus einer aktiven meldenden Kopplung seiner Org, die Hinweise annimmt und den Kanal anbietet.
/// Name und Adresse für die Seite „Benachrichtigungen“; `None` für Konten, die der Hub nicht
/// kennt, und wenn der Hub den Kanal nicht anbietet.
pub async fn push_hub_fuer(
    conn: &mut SqliteConnection,
    benutzer_id: i64,
    kanal: Kanal,
) -> Result<Option<(String, String)>, sqlx::Error> {
    sqlx::query_as(
        "SELECT k.gegenueber_name, COALESCE(k.gegenueber_adresse, '') \
         FROM stammdaten_herkunft h \
         JOIN instanz_kopplung_org o ON o.id = h.kopplung_org_id AND o.widerrufen_at IS NULL \
         JOIN instanz_kopplung k ON k.id = o.kopplung_id \
         JOIN benutzer b ON b.org_id = o.org_id \
         WHERE h.art = 'konto' AND h.lokaler_schluessel = ? AND b.id = ? \
           AND k.richtung = 'meldet_sich' AND k.zustand = 'aktiv' \
           AND k.gegenueber_hinweise = 1 \
           AND CASE ? WHEN 'web_push' THEN k.gegenueber_web_push \
                      WHEN 'ios_push' THEN k.gegenueber_ios_push ELSE 0 END = 1 \
         ORDER BY k.id LIMIT 1",
    )
    .bind(benutzer_id.to_string())
    .bind(benutzer_id)
    .bind(kanal.kennwort())
    .fetch_optional(&mut *conn)
    .await
}

pub async fn schreiben(
    conn: &mut SqliteConnection,
    ziele: &[Ziel],
    einsatz_id: i64,
    daten: &Gespeichert,
) -> Result<(), sqlx::Error> {
    let json = serde_json::to_string(daten).expect("Hinweis serialisierbar");
    let jetzt = crate::zeit::jetzt();
    for z in ziele {
        sqlx::query(
            "INSERT INTO hinweis_ausgang (kopplung_org_id, einsatz_id, daten, erstellt_at) \
             VALUES (?, ?, ?, ?)",
        )
        .bind(z.kopplung_org_id)
        .bind(einsatz_id)
        .bind(&json)
        .bind(&jetzt)
        .execute(&mut *conn)
        .await?;
    }
    Ok(())
}

/// Merkt einen gemeldeten Anlass für die erreichte Seite vor (D2). In einer Transaktion des
/// Aufrufers, damit er alle Ziele trifft oder keines; danach [`wecken`].
pub async fn vormerken(
    conn: &mut SqliteConnection,
    ziele: &[Ziel],
    anlass: &Anlass,
) -> Result<(), sqlx::Error> {
    // Ohne Einsatz (Adapter, LLH-2026) reist nichts.
    let Some(einsatz_id) = anlass.einsatz_id() else {
        return Ok(());
    };
    if ziele.is_empty() {
        return Ok(());
    }
    let daten = Gespeichert {
        art: anlass.art.as_str().into(),
        bezug_typ: anlass.bezug.typ.as_str().into(),
        bezug_ids: vec![anlass.bezug.id],
        erledigen: false,
        ausloeser: anlass.ausloeser,
        adressaten: anlass
            .adressaten
            .iter()
            .take(ADRESSATEN_MAX)
            .map(adressat_lokal)
            .collect(),
        einheit_id: anlass.einheit_id,
        durch_einheit_id: anlass.durch_einheit_id,
    };
    schreiben(conn, ziele, einsatz_id, &daten).await
}

/// Merkt „für alle erledigt“ für die erreichte Seite vor (D5); Transaktion und Wecken wie bei
/// [`vormerken`].
pub async fn vormerken_erledigt(
    conn: &mut SqliteConnection,
    ziele: &[Ziel],
    einsatz_id: i64,
    art: BenachrichtigungArt,
    typ: BenachrichtigungBezugTyp,
    ids: &[i64],
) -> Result<(), sqlx::Error> {
    if ziele.is_empty() || ids.is_empty() {
        return Ok(());
    }
    for teil in ids.chunks(BEZUEGE_MAX) {
        let daten = Gespeichert {
            art: art.as_str().into(),
            bezug_typ: typ.as_str().into(),
            bezug_ids: teil.to_vec(),
            erledigen: true,
            ausloeser: None,
            adressaten: Vec::new(),
            einheit_id: None,
            durch_einheit_id: None,
        };
        schreiben(conn, ziele, einsatz_id, &daten).await?;
    }
    Ok(())
}

// ── Wecker des Abgleichs ────────────────────────────────────────────────────────────────────
// Der Takt selbst (`instanz::spiegel::takt`) liegt darüber; Plan und Wecker hier, damit ein
// Hinweis den Lauf wecken kann, ohne den Abgleich zu kennen.

/// Weckt den Lauf des Abgleichs sofort.
pub static WECKER: tokio::sync::Notify = tokio::sync::Notify::const_new();

/// Je Kopplung der nächste Abgleich (design.md D12).
pub static PLAN: Mutex<Option<HashMap<i64, Plan>>> = Mutex::new(None);

/// Nächster Abgleich einer Kopplung und Zahl der Fehlversuche davor.
#[derive(Debug, Clone, Copy)]
pub struct Plan {
    pub naechster: Instant,
    pub fehlversuche: u32,
}

/// Der Plan; nach einer Panik unter der Sperre gilt er weiter, statt verloren zu gehen
/// (LLH-2184).
pub fn plan_lock() -> MutexGuard<'static, Option<HashMap<i64, Plan>>> {
    PLAN.lock().unwrap_or_else(|e| e.into_inner())
}

/// Weckt den Lauf (`instanz::spiegel::takt`): alle Kopplungen gleichen beim nächsten Durchlauf ab.
pub fn wecken() {
    if let Some(p) = plan_lock().as_mut() {
        for plan in p.values_mut() {
            plan.naechster = Instant::now();
        }
    }
    WECKER.notify_one();
}
