//! Fassungen der Fernmeldepläne (LLH-2604, [ADR-0183]): „Ausgeben …“ friert die Quellen des
//! Fernmeldenetzes als ein unveränderliches JSON-Dokument ein, wie der Lage-Snapshot
//! (`crate::lage_snapshot`). Der Client baut aus dem Dokument dieselben Pläne wie aus den
//! Live-Quellen (`frontend/src/fernmeldewesen/useNetzQuellen.ts`); der Server leitet nichts ab.
//!
//! - **Unveränderlich:** kein PATCH, kein DELETE; eine Fassung geht nur mit ihrem Einsatz. Die
//!   Schwärzung des Einsatzes leert `daten` und `aenderungen` (Registry), sonst nichts.
//! - **Immer alles:** eingefroren werden alle Quellen des ganzen Einsatzes, auch bei einem
//!   Ausschnitt; der Ausschnitt ist nur die Kennung `ab-<id>` und wird beim Ansehen angewandt.
//! - **Lesen als Ganzes:** Wer das Fernmeldewesen lesen darf, liest die ganze Fassung, ohne die
//!   Modulrechte der Quellen (ein ausgegebener Plan ist ein verteiltes Dokument). Darum darf nur
//!   ausgeben, wer jede im Einsatz sichtbare Quelle selbst lesen darf ([`pruefe_quellen`]).
//!
//! [ADR-0183]: ../../docs/architektur/entscheidungen/ADR-0183-eine-fassung-der-fernmeldeplaene-friert-ihre-quellen-auf-dem-server-ein.md

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::{SqliteConnection, SqlitePool};
use utoipa::ToSchema;

use crate::einsatz::kontext::EinsatzKontext;
use crate::error::AppError;

/// Version des Dokuments in `daten`. Ein neues Feld ist rückwärtsverträglich (ältere Fassungen
/// tragen es nicht); eine Umdeutung hebt die Version, und der Client liest beide.
pub const SCHEMA_VERSION: i64 = 1;

/// Höchstzahl der Änderungszeilen je Fassung; mehr nimmt der Server nicht an (400).
pub const AENDERUNGEN_MAX: usize = 50;
/// Höchstlänge einer Änderungszeile in Zeichen.
pub const AENDERUNG_MAX: usize = 200;
/// Höchstzahl der Lücken, die eine Fassung nennen kann (Plausibilitätsgrenze).
pub const LUECKEN_MAX: i64 = 100_000;
/// Wie viele Änderungszeilen der ETB-Eintrag nennt; der Rest steht als Zahl da.
const ETB_ZEILEN_MAX: usize = 10;

/// Die Pläne einer Fassung, in fester Reihenfolge (Reiterfolge des Moduls).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Plan {
    Kommunikationsplan,
    Funkplan,
    Skizze,
}

impl Plan {
    const ALLE: [Plan; 3] = [Plan::Kommunikationsplan, Plan::Funkplan, Plan::Skizze];

    fn wort(self) -> &'static str {
        match self {
            Plan::Kommunikationsplan => "Kommunikationsplan",
            Plan::Funkplan => "Funkplan",
            Plan::Skizze => "Fernmeldeskizze",
        }
    }
}

/// Eine Fassung ohne `daten` (Liste; `daten` kann einige hundert KB groß sein).
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct FernmeldeFassungAnzeige {
    pub id: i64,
    pub einsatz_id: i64,
    /// Fortlaufend je Einsatz, über alle Ausschnitte.
    pub nummer: i64,
    /// Ab wann die Fassung gilt (UTC).
    pub gueltig_ab: String,
    /// Die ausgegebenen Pläne, in Reiterfolge.
    pub plaene: Vec<Plan>,
    /// `ab-<id>` (Kennung im Dokument); fehlt = Gesamt.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ausschnitt: Option<String>,
    /// Bezeichnung des Abschnitts beim Ausgeben; fehlt = Gesamt.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ausschnitt_name: Option<String>,
    /// Nummer der Fassung, mit der `aenderungen` verglichen wurden; fehlt = erste Fassung.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub seit_nummer: Option<i64>,
    /// Die Änderungszeilen, wie der Dialog sie zeigte (nach Schwärzung leer).
    pub aenderungen: Vec<String>,
    /// Offene Lücken beim Ausgeben.
    pub luecken: i64,
    /// Zeitpunkt des Einfrierens (UTC).
    pub stand_at: String,
    pub schema_version: i64,
    pub erstellt_von: i64,
    pub erstellt_at: String,
}

/// Eine Fassung mit dem eingefrorenen Dokument (`daten`; nach Schwärzung `{}`).
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct FernmeldeFassungDokument {
    #[serde(flatten)]
    pub fassung: FernmeldeFassungAnzeige,
    #[schema(value_type = Object)]
    pub daten: Value,
}

/// POST-Body „Ausgeben“.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FernmeldeFassungNeu {
    /// Die Nummer, die der Dialog als „wird Fassung n“ zeigte. Ist inzwischen eine andere
    /// ausgegeben, antwortet der Server 409, damit der Dialog seine Änderungen neu rechnet.
    pub nummer: i64,
    pub plaene: Vec<Plan>,
    /// `ab-<id>`; fehlt oder `null` = Gesamt.
    #[serde(default)]
    pub ausschnitt: Option<String>,
    /// Fehlt oder `null` = jetzt.
    #[serde(default)]
    pub gueltig_ab: Option<String>,
    /// Nummer der Fassung, gegen die der Dialog verglichen hat; `null` = erste Fassung.
    #[serde(default)]
    pub seit_nummer: Option<i64>,
    #[serde(default)]
    pub aenderungen: Vec<String>,
    pub luecken: i64,
}

/// Der geprüfte Body.
struct Geprueft {
    nummer: i64,
    plaene: [bool; 3],
    ausschnitt: Option<(String, i64)>,
    gueltig_ab: Option<String>,
    seit_nummer: Option<i64>,
    aenderungen: Vec<String>,
    luecken: i64,
}

fn pruefe(neu: FernmeldeFassungNeu) -> Result<Geprueft, AppError> {
    if neu.nummer < 1 {
        return Err(AppError::Validation("nummer muss mindestens 1 sein".into()));
    }
    let plaene = Plan::ALLE.map(|p| neu.plaene.contains(&p));
    if !plaene.iter().any(|p| *p) {
        return Err(AppError::Validation(
            "plaene: mindestens ein Plan (kommunikationsplan, funkplan, skizze)".into(),
        ));
    }
    if neu.plaene.len() > Plan::ALLE.len() {
        return Err(AppError::Validation(
            "plaene: jeder Plan höchstens einmal".into(),
        ));
    }
    let ausschnitt = match neu.ausschnitt.as_deref().map(str::trim) {
        None | Some("") => None,
        Some(k) => {
            let id = k
                .strip_prefix("ab-")
                .and_then(|r| r.parse::<i64>().ok())
                .filter(|id| *id > 0 && k == format!("ab-{id}"))
                .ok_or_else(|| {
                    AppError::Validation(format!("ausschnitt '{k}': erwartet ab-<id> oder leer"))
                })?;
            Some((k.to_string(), id))
        }
    };
    let gueltig_ab = neu
        .gueltig_ab
        .as_deref()
        .map(|roh| {
            let normal = crate::zeit::normalisiere_eingabe(roh)
                .ok_or_else(|| AppError::Validation("gueltig_ab: ungültiger Zeitpunkt".into()))?;
            crate::zeit::im_jahresbereich(normal, "gueltig_ab")
        })
        .transpose()?;
    if let Some(s) = neu.seit_nummer {
        if s < 1 || s >= neu.nummer {
            return Err(AppError::Validation(
                "seit_nummer muss eine frühere Fassung nennen".into(),
            ));
        }
    }
    if neu.aenderungen.len() > AENDERUNGEN_MAX {
        return Err(AppError::Validation(format!(
            "aenderungen: höchstens {AENDERUNGEN_MAX} Zeilen"
        )));
    }
    let mut aenderungen = Vec::with_capacity(neu.aenderungen.len());
    for zeile in neu.aenderungen {
        let zeile = zeile.trim().to_string();
        if zeile.is_empty() {
            return Err(AppError::Validation("aenderungen: leere Zeile".into()));
        }
        if zeile.chars().count() > AENDERUNG_MAX {
            return Err(AppError::Validation(format!(
                "aenderungen: eine Zeile hat höchstens {AENDERUNG_MAX} Zeichen"
            )));
        }
        aenderungen.push(zeile);
    }
    if !(0..=LUECKEN_MAX).contains(&neu.luecken) {
        return Err(AppError::Validation(format!(
            "luecken muss zwischen 0 und {LUECKEN_MAX} liegen"
        )));
    }
    Ok(Geprueft {
        nummer: neu.nummer,
        plaene,
        ausschnitt,
        gueltig_ab,
        seit_nummer: neu.seit_nummer,
        aenderungen,
        luecken: neu.luecken,
    })
}

/// Die Quellen, deren Live-Endpunkt an einem eigenen Modul hängt: (Feld im Dokument, Modul-Key,
/// Name in der Antwort). Die übrigen Quellen hängen am Fernmeldewesen selbst oder an keinem
/// Modul (Sprechgruppen, Führungsstelle, Mitglieder), wie in `useNetzQuellen`.
const MODUL_QUELLEN: &[(&str, &str, &str)] = &[
    ("abschnitte", "einsatzabschnitte", "Abschnitte"),
    ("einheiten", "einheiten", "Einheiten"),
    ("fahrzeuge", "fahrzeuge", "Fahrzeuge"),
];

/// Prüft, dass die ausgebende Person jede Quelle lesen darf, deren Modul im Einsatz sichtbar ist,
/// und liefert die Felder der ausgeblendeten Quellen (sie fehlen in der Fassung wie am Schirm).
/// Sonst ließe sich über eine Fassung lesbar machen, was die Person selbst nicht sehen darf.
async fn pruefe_quellen(
    pool: &SqlitePool,
    ctx: &EinsatzKontext,
) -> Result<Vec<&'static str>, AppError> {
    let ausgeblendet = crate::einsatz::berechtigung::load_ausgeblendete_module(
        pool,
        ctx.einsatz.id,
        ctx.einsatz.org_id,
    )
    .await?;
    let mut fehlend = Vec::new();
    let mut ohne_recht = Vec::new();
    for (feld, modul, name) in MODUL_QUELLEN {
        if ausgeblendet.contains(modul) {
            fehlend.push(*feld);
            continue;
        }
        // Leseweg: die Fassung macht diese Quelle für alle Leser des Fernmeldewesens lesbar; wer
        // ausgibt, muss sie selbst lesen dürfen (ADR-0183).
        match ctx.fordere_modul_zugriff(pool, modul).await {
            Ok(()) => {}
            Err(AppError::Forbidden) => ohne_recht.push(*name),
            Err(e) => return Err(e),
        }
    }
    if !ohne_recht.is_empty() {
        return Err(AppError::ForbiddenMit(format!(
            "Ausgeben braucht Lesen in {}.",
            ohne_recht.join(", ")
        )));
    }
    Ok(fehlend)
}

/// Das eingefrorene Netz (`schema_version = 1`). Jedes Feld ist die Antwort der Live-Route, die
/// `useNetzQuellen` liest, mit denselben Kürzungen wie an einer Gerätesitzung (keine Vermerke),
/// ohne Mitglieder der Einheiten und ohne Benutzernamen und Rechte der Einsatzmitglieder.
#[derive(Serialize)]
struct FassungDaten {
    version: i64,
    stand_at: String,
    /// Felder, deren Modul im Einsatz ausgeblendet war; der Client zeigt sie wie am Schirm.
    ausgeblendet: Vec<&'static str>,
    abschnitte: Vec<crate::einsatzabschnitt::EinsatzabschnittAnzeige>,
    einheiten: Vec<crate::einheit::EinheitAnzeige>,
    fahrzeuge: Vec<crate::fahrzeug::EinsatzFahrzeugAnzeige>,
    sprechgruppen: Vec<crate::sprechgruppe::SprechgruppeAnzeige>,
    fuehrungsstelle: crate::einsatz::fuehrungsstelle::FuehrungsstelleAnzeige,
    stellen: Vec<super::kommunikation::KommunikationsStelle>,
    skizze: super::fernmeldeskizze::Fernmeldeskizze,
    mitglieder: Vec<crate::einsatz::MitgliedAnzeige>,
}

async fn sammle(
    pool: &SqlitePool,
    ctx: &EinsatzKontext,
    stand_at: String,
    ausgeblendet: Vec<&'static str>,
) -> Result<FassungDaten, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let mit = |feld: &str| !ausgeblendet.contains(&feld);
    let abschnitte = if mit("abschnitte") {
        crate::einsatzabschnitt::repo::list(pool, einsatz_id).await?
    } else {
        Vec::new()
    };
    let einheiten = if mit("einheiten") {
        crate::einheit::repo::liste(pool, einsatz_id)
            .await?
            .into_iter()
            .map(|e| crate::einheit::EinheitAnzeige {
                vermerke: Default::default(),
                // Kein Plan zeigt die Mitglieder einer Einheit; Namen der Helfenden gehören
                // nicht in ein verteiltes Dokument (Führer und Leitung bleiben, sie stehen im Plan).
                personal_mitglieder: Vec::new(),
                material_mitglieder: Vec::new(),
                ..e
            })
            .collect()
    } else {
        Vec::new()
    };
    let fahrzeuge = if mit("fahrzeuge") {
        crate::fahrzeug::disposition_repo::liste(pool, einsatz_id, ctx.einsatz.ist_aktiv()).await?
    } else {
        Vec::new()
    };
    let sprechgruppen =
        crate::sprechgruppe::repo::liste_fuer_einsatz(pool, ctx.einsatz.org_id, einsatz_id)
            .await?
            .iter()
            .map(crate::sprechgruppe::Sprechgruppe::anzeige)
            .collect();
    let mut fuehrungsstelle = crate::einsatz::fuehrungsstelle::load(pool, einsatz_id).await?;
    fuehrungsstelle.vermerke = Default::default();
    let mitglieder = crate::einsatz::repo::mitglieder(pool, einsatz_id)
        .await?
        .into_iter()
        .map(|m| crate::einsatz::MitgliedAnzeige {
            benutzername: String::new(),
            rechte: Vec::new(),
            ..m
        })
        .collect();
    Ok(FassungDaten {
        version: SCHEMA_VERSION,
        stand_at,
        ausgeblendet,
        abschnitte,
        einheiten,
        fahrzeuge,
        sprechgruppen,
        fuehrungsstelle,
        stellen: super::kommunikation::laden(pool, einsatz_id).await?,
        skizze: super::fernmeldeskizze::laden(pool, einsatz_id).await?,
        mitglieder,
    })
}

/// Bezeichnung eines Abschnitts wie im Plan: „EA 1 Sanitätsdienst“ (Kurzbezeichnung und Name).
fn abschnitt_name(a: &crate::einsatzabschnitt::EinsatzabschnittAnzeige) -> String {
    match a.kurzbezeichnung.as_deref().map(str::trim) {
        Some(k) if !k.is_empty() && k != a.name.trim() => format!("{k} {}", a.name.trim()),
        _ => a.name.trim().to_string(),
    }
}

const SELECT: &str = "\
    SELECT id, einsatz_id, nummer, gueltig_ab, plan_kommunikation, plan_funk, plan_skizze, \
           ausschnitt, ausschnitt_name, seit_nummer, aenderungen, luecken, stand_at, \
           schema_version, erstellt_von, erstellt_at \
    FROM fernmelde_fassung";

#[derive(sqlx::FromRow)]
struct Zeile {
    id: i64,
    einsatz_id: i64,
    nummer: i64,
    gueltig_ab: String,
    plan_kommunikation: bool,
    plan_funk: bool,
    plan_skizze: bool,
    ausschnitt: Option<String>,
    ausschnitt_name: Option<String>,
    seit_nummer: Option<i64>,
    aenderungen: String,
    luecken: i64,
    stand_at: String,
    schema_version: i64,
    erstellt_von: i64,
    erstellt_at: String,
}

impl Zeile {
    fn anzeige(self) -> FernmeldeFassungAnzeige {
        let plaene = Plan::ALLE
            .into_iter()
            .zip([self.plan_kommunikation, self.plan_funk, self.plan_skizze])
            .filter_map(|(p, an)| an.then_some(p))
            .collect();
        FernmeldeFassungAnzeige {
            id: self.id,
            einsatz_id: self.einsatz_id,
            nummer: self.nummer,
            gueltig_ab: self.gueltig_ab,
            plaene,
            ausschnitt: self.ausschnitt,
            ausschnitt_name: self.ausschnitt_name,
            seit_nummer: self.seit_nummer,
            // Unlesbar heißt geschwärzt oder kaputt: dann keine Zeilen, nie ein 500.
            aenderungen: serde_json::from_str(&self.aenderungen).unwrap_or_default(),
            luecken: self.luecken,
            stand_at: self.stand_at,
            schema_version: self.schema_version,
            erstellt_von: self.erstellt_von,
            erstellt_at: self.erstellt_at,
        }
    }
}

/// Alle Fassungen eines Einsatzes ohne `daten`, neueste zuerst.
pub async fn liste(
    pool: &SqlitePool,
    einsatz_id: i64,
) -> Result<Vec<FernmeldeFassungAnzeige>, AppError> {
    let zeilen = sqlx::query_as::<_, Zeile>(sqlx::AssertSqlSafe(format!(
        "{SELECT} WHERE einsatz_id = ? ORDER BY nummer DESC"
    )))
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    Ok(zeilen.into_iter().map(Zeile::anzeige).collect())
}

/// Eine Fassung mit `daten`; `None`, wenn es die Nummer im Einsatz nicht gibt.
pub async fn laden(
    pool: &SqlitePool,
    einsatz_id: i64,
    nummer: i64,
) -> Result<Option<FernmeldeFassungDokument>, AppError> {
    let mut conn = pool.acquire().await?;
    laden_tx(&mut conn, einsatz_id, nummer).await
}

async fn laden_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    nummer: i64,
) -> Result<Option<FernmeldeFassungDokument>, AppError> {
    let Some(zeile) = sqlx::query_as::<_, Zeile>(sqlx::AssertSqlSafe(format!(
        "{SELECT} WHERE einsatz_id = ? AND nummer = ?"
    )))
    .bind(einsatz_id)
    .bind(nummer)
    .fetch_optional(&mut *conn)
    .await?
    else {
        return Ok(None);
    };
    let text: String = sqlx::query_scalar("SELECT daten FROM fernmelde_fassung WHERE id = ?")
        .bind(zeile.id)
        .fetch_one(&mut *conn)
        .await?;
    let daten = serde_json::from_str(&text).unwrap_or_else(|_| Value::Object(Default::default()));
    Ok(Some(FernmeldeFassungDokument {
        fassung: zeile.anzeige(),
        daten,
    }))
}

/// Text des ETB-Eintrags einer Ausgabe. `gueltig_ab` ist schon in der Zeitdarstellung des
/// Einsatzes formatiert.
fn etb_text(
    nummer: i64,
    plaene: [bool; 3],
    ausschnitt_name: Option<&str>,
    gueltig_ab: &str,
    seit_nummer: Option<i64>,
    aenderungen: &[String],
    luecken: i64,
) -> String {
    let plaene: Vec<&str> = Plan::ALLE
        .into_iter()
        .zip(plaene)
        .filter_map(|(p, an)| an.then_some(p.wort()))
        .collect();
    let ausschnitt = match ausschnitt_name {
        Some(name) => format!("Ausschnitt {name}"),
        None => "Ausschnitt Gesamt".to_string(),
    };
    let mut text = format!(
        "Fernmeldewesen: Fassung {nummer} ausgegeben ({}), {ausschnitt}, gültig ab {gueltig_ab}.",
        plaene.join(", ")
    );
    match (seit_nummer, aenderungen.len()) {
        (_, 0) => {}
        (seit, n) => {
            let bezug = seit.map_or("Seit der letzten Fassung".to_string(), |s| {
                format!("Seit Fassung {s}")
            });
            let gezeigt: Vec<&str> = aenderungen
                .iter()
                .take(ETB_ZEILEN_MAX)
                .map(String::as_str)
                .collect();
            text.push_str(&format!(" {bezug}: {}", gezeigt.join("; ")));
            if n > ETB_ZEILEN_MAX {
                text.push_str(&format!("; und {} weitere", n - ETB_ZEILEN_MAX));
            }
            text.push('.');
        }
    }
    match luecken {
        0 => {}
        1 => text.push_str(" 1 Lücke offen."),
        n => text.push_str(&format!(" {n} Lücken offen.")),
    }
    text
}

/// Gibt eine Fassung aus: Rechte der Quellen prüfen, Netz einfrieren, Fassung und ETB-Eintrag in
/// EINER Transaktion schreiben. Liefert die neue Fassung und die id des ETB-Eintrags (den
/// Live-Kurzruf macht die Route nach dem Commit).
pub async fn ausgeben(
    pool: &SqlitePool,
    ctx: &EinsatzKontext,
    neu: FernmeldeFassungNeu,
) -> Result<(FernmeldeFassungDokument, i64), AppError> {
    let g = pruefe(neu)?;
    let einsatz_id = ctx.einsatz.id;
    let ausgeblendet = pruefe_quellen(pool, ctx).await?;
    let stand_at = crate::zeit::jetzt();
    let daten = sammle(pool, ctx, stand_at.clone(), ausgeblendet).await?;
    let ausschnitt = match &g.ausschnitt {
        None => None,
        Some((kennung, id)) => {
            let a = daten
                .abschnitte
                .iter()
                .find(|a| a.id == *id)
                .ok_or_else(|| {
                    AppError::UnprocessableEntity(format!(
                        "Ausschnitt {kennung}: Abschnitt gibt es im Einsatz nicht"
                    ))
                })?;
            Some((kennung.clone(), abschnitt_name(a)))
        }
    };
    let daten_text = serde_json::to_string(&daten)
        .map_err(|e| AppError::Internal(format!("Fassung-Serialisierung: {e}")))?;
    let aenderungen_text = serde_json::to_string(&g.aenderungen)
        .map_err(|e| AppError::Internal(format!("Fassung-Serialisierung: {e}")))?;
    let gueltig_ab = g.gueltig_ab.clone().unwrap_or_else(|| stand_at.clone());
    // Nur für den ETB-Text: mit Zeitstellen-Beilage (LLH-2434).
    let zeitstil = crate::zeitdarstellung::zeitstil_laden(pool, einsatz_id)
        .await?
        .mit_stellen();
    let gueltig_ab_text = crate::zeit::parse_utc(&gueltig_ab)
        .map(|t| zeitstil.zeitpunkt(t))
        .unwrap_or_else(|| gueltig_ab.clone());
    let etb_startwert = crate::einsatz::einstellungen::etb_startwert(pool, einsatz_id).await?;
    let benutzer_id = ctx.benutzer.id;

    let (dokument, etb_id) = crate::write_retry!(pool, |conn| {
        let naechste: i64 = sqlx::query_scalar(
            "SELECT COALESCE(MAX(nummer), 0) + 1 FROM fernmelde_fassung WHERE einsatz_id = ?",
        )
        .bind(einsatz_id)
        .fetch_one(&mut *conn)
        .await?;
        if naechste != g.nummer {
            return Err(AppError::Conflict(format!(
                "Inzwischen wurde Fassung {} ausgegeben.",
                naechste - 1
            )));
        }
        if let Some(s) = g.seit_nummer {
            let da: bool = sqlx::query_scalar(
                "SELECT EXISTS(SELECT 1 FROM fernmelde_fassung WHERE einsatz_id = ? AND nummer = ?)",
            )
            .bind(einsatz_id)
            .bind(s)
            .fetch_one(&mut *conn)
            .await?;
            if !da {
                return Err(AppError::UnprocessableEntity(format!(
                    "Fassung {s} gibt es im Einsatz nicht"
                )));
            }
        }
        sqlx::query(
            "INSERT INTO fernmelde_fassung \
             (einsatz_id, nummer, gueltig_ab, plan_kommunikation, plan_funk, plan_skizze, \
              ausschnitt, ausschnitt_name, seit_nummer, aenderungen, luecken, stand_at, \
              schema_version, daten, erstellt_von) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(einsatz_id)
        .bind(g.nummer)
        .bind(&gueltig_ab)
        .bind(g.plaene[0])
        .bind(g.plaene[1])
        .bind(g.plaene[2])
        .bind(ausschnitt.as_ref().map(|(k, _)| k.as_str()))
        .bind(ausschnitt.as_ref().map(|(_, n)| n.as_str()))
        .bind(g.seit_nummer)
        .bind(&aenderungen_text)
        .bind(g.luecken)
        .bind(&stand_at)
        .bind(SCHEMA_VERSION)
        .bind(&daten_text)
        .bind(benutzer_id)
        .execute(&mut *conn)
        .await?;
        let inhalt = etb_text(
            g.nummer,
            g.plaene,
            ausschnitt.as_ref().map(|(_, n)| n.as_str()),
            &gueltig_ab_text,
            g.seit_nummer,
            &g.aenderungen,
            g.luecken,
        );
        let etb_id = crate::etb::repo::anlegen_tx(
            conn,
            einsatz_id,
            benutzer_id,
            etb_startwert,
            crate::etb::repo::EintragDaten {
                typ: crate::etb::TYP_SYSTEM,
                inhalt: &inhalt,
                von: None,
                an: None,
                meldeweg: None,
                veranlassung: None,
                ereigniszeit: None,
                erfasst_lokal_at: None,
                berichtigt_eintrag_id: None,
            },
        )
        .await?;
        let dokument = laden_tx(conn, einsatz_id, g.nummer)
            .await?
            .ok_or_else(|| AppError::Internal("Fassung direkt nach Anlegen fehlt".into()))?;
        Ok((dokument, etb_id))
    })?;
    Ok((dokument, etb_id))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn neu(json: serde_json::Value) -> FernmeldeFassungNeu {
        serde_json::from_value(json).unwrap()
    }

    #[test]
    fn pruefe_nimmt_gesamt_und_abschnitt() {
        let g = pruefe(neu(serde_json::json!({
            "nummer": 2, "plaene": ["funkplan"], "luecken": 0, "seit_nummer": 1,
            "ausschnitt": "ab-7", "gueltig_ab": "2026-12-14T14:45"
        })))
        .unwrap();
        assert_eq!(g.plaene, [false, true, false]);
        assert_eq!(g.ausschnitt, Some(("ab-7".into(), 7)));
        assert_eq!(g.gueltig_ab.as_deref(), Some("2026-12-14 14:45:00"));
        let g = pruefe(neu(serde_json::json!({
            "nummer": 1, "plaene": ["skizze"], "luecken": 3, "ausschnitt": ""
        })))
        .unwrap();
        assert_eq!(g.ausschnitt, None);
        assert_eq!(g.gueltig_ab, None);
    }

    #[test]
    fn pruefe_weist_ungueltiges_ab() {
        for body in [
            serde_json::json!({"nummer": 1, "plaene": [], "luecken": 0}),
            serde_json::json!({"nummer": 0, "plaene": ["funkplan"], "luecken": 0}),
            serde_json::json!({"nummer": 1, "plaene": ["funkplan"], "luecken": -1}),
            serde_json::json!({"nummer": 1, "plaene": ["funkplan"], "luecken": 0, "ausschnitt": "eh-3"}),
            serde_json::json!({"nummer": 1, "plaene": ["funkplan"], "luecken": 0, "ausschnitt": "ab-03"}),
            serde_json::json!({"nummer": 1, "plaene": ["funkplan"], "luecken": 0, "gueltig_ab": "gestern"}),
            serde_json::json!({"nummer": 2, "plaene": ["funkplan"], "luecken": 0, "seit_nummer": 2}),
            serde_json::json!({"nummer": 2, "plaene": ["funkplan"], "luecken": 0, "aenderungen": [" "]}),
            serde_json::json!({"nummer": 2, "plaene": ["funkplan", "funkplan", "skizze", "skizze"], "luecken": 0}),
        ] {
            assert!(
                matches!(pruefe(neu(body.clone())), Err(AppError::Validation(_))),
                "{body}"
            );
        }
        let lang = "x".repeat(AENDERUNG_MAX + 1);
        assert!(pruefe(neu(serde_json::json!({
            "nummer": 2, "plaene": ["funkplan"], "luecken": 0, "aenderungen": [lang]
        })))
        .is_err());
        let viele: Vec<String> = (0..=AENDERUNGEN_MAX).map(|i| format!("z{i}")).collect();
        assert!(pruefe(neu(serde_json::json!({
            "nummer": 2, "plaene": ["funkplan"], "luecken": 0, "aenderungen": viele
        })))
        .is_err());
    }

    #[test]
    fn etb_text_nennt_plaene_ausschnitt_aenderungen_und_luecken() {
        let t = etb_text(
            4,
            [true, true, false],
            Some("EA 1 Sanitätsdienst"),
            "141445dez26",
            Some(3),
            &["+ Logistiktrupp · Rufname Musterstadt 93-1".into()],
            7,
        );
        assert_eq!(
            t,
            "Fernmeldewesen: Fassung 4 ausgegeben (Kommunikationsplan, Funkplan), Ausschnitt \
             EA 1 Sanitätsdienst, gültig ab 141445dez26. Seit Fassung 3: + Logistiktrupp · \
             Rufname Musterstadt 93-1. 7 Lücken offen."
        );
        let t = etb_text(1, [false, false, true], None, "x", None, &[], 1);
        assert_eq!(
            t,
            "Fernmeldewesen: Fassung 1 ausgegeben (Fernmeldeskizze), Ausschnitt Gesamt, gültig \
             ab x. 1 Lücke offen."
        );
    }

    #[test]
    fn etb_text_kuerzt_viele_aenderungen() {
        let zeilen: Vec<String> = (1..=12).map(|i| format!("z{i}")).collect();
        let t = etb_text(3, [true, false, false], None, "x", Some(2), &zeilen, 0);
        assert!(t.ends_with("z9; z10; und 2 weitere."), "{t}");
        assert!(t.chars().count() < crate::etb::INHALT_MAX);
    }
}
