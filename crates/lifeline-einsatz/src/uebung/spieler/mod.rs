//! Gespielte Stellen (LLH-2718, ADR-0205): Trainingsmodus 4/11, der Rahmen, in dem eine Stelle
//! „spielt, als wäre sie besetzt“.
//!
//! - **Wer schreibt:** je Rolle ein eigenes Konto ([`konto`]); UHS und Einheit schreiben unter
//!   einer internen Gerätekopplung ihres Einsatzes, nur über die Routen ihrer Funktionsansicht
//!   ([`akteur`]). Die Marke „gespielt“ ist das Verfasserkonto: [`gespielt_von_sql`].
//! - **Was sie tut:** ein Ablaufmodell je Stellenart ([`modell`], Teile 5–7) rechnet in festen
//!   Schritten von [`SCHRITT_MS`] Übungszeit; Zufall nur über den Startwert ([`zufall`]), Namen
//!   und Wortlaut aus [`namen`] und [`text`].
//! - **Wann:** [`takt`] ruft der Takt der Regie (LLH-2717) für jede laufende Übung. Er holt die
//!   Schritte bis zur Übungszeit jetzt nach, höchstens [`SCHRITTE_JE_TAKT`] je Aufruf. Wann er
//!   läuft, ändert den Ablauf nicht; Pause hält alles an, ein Sprung holt nach.
//! - **Gespielt oder besetzt:** je Rolle umschaltbar ([`gespielt_setzen`]), auch während der Übung.
//!   Koppelt jemand ein echtes Gerät an der Stelle einer gespielten UHS oder Einheit, schaltet der
//!   Takt sie auf besetzt ([`uebernahmen`], LLH-2719).
//!
//! Den Zustand je Stelle hält `uebung_rolle` (`lauf_ms`, `zufall`, `lauf`); er übersteht einen
//! Neustart und geht mit dem Spiegel. Kein Timer hier (ADR-0205): der Takt kommt von außen.

pub mod akteur;
pub mod einheit;
pub mod konto;
pub mod leitstelle;
pub mod modell;
pub mod namen;
pub mod rueckfrage;
pub mod text;
pub mod uhs;
pub mod wortlaut;
pub mod zufall;

use axum::Router;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use sqlx::{SqliteConnection, SqlitePool};

use self::modell::{Ablaufmodell, Handlung, Modelle, Schritt, Stelle};
use self::zufall::Zufall;
use super::drehbuch::Rollenart;
use super::{parse_ms, uebungszeit_ms, Uebungseinsatz};
use crate::error::AppError;

/// Schrittweite der Ablaufmodelle in Übungszeit.
pub const SCHRITT_MS: i64 = 10_000;

/// Höchstens so viele Schritte je Stelle und Aufruf; den Rest holt der nächste Takt nach. Ein
/// Sprung um eine Stunde braucht so 360 Schritte, also sechs Takte.
pub const SCHRITTE_JE_TAKT: i64 = 60;

/// Größter Lauf (`uebung_rolle.lauf`), wie der CHECK der Migration 0495.
pub const LAUF_BYTES_MAX: usize = 16 * 1024;

/// So viele abgewiesene Handlungen hält der Lauf einer Stelle für Regie und Auswertung.
const ABGEWIESEN_MAX: usize = 10;

/// SQL-Ausdruck: die Rolle der gespielten Stelle, deren Konto in der Spalte steht, „Übungsregie“
/// für das Konto der Regie (digitale Einlagen, LLH-2717), sonst NULL. Die Marke „gespielt“ am
/// Lesen (Meldung, ETB-Eintrag, Person …): der Verfasser ist ein Konto des Trainingsmodus. Am Hub
/// bildet der Spiegel beide Seiten auf denselben Stellvertreter ab.
macro_rules! gespielt_von_sql {
    ($spalte:literal) => {
        concat!(
            "COALESCE((SELECT ur.rolle FROM uebung_rolle ur WHERE ur.konto_id = ",
            $spalte,
            "), (SELECT 'Übungsregie' FROM uebung ue WHERE ue.regie_konto_id = ",
            $spalte,
            "))"
        )
    };
}
pub(crate) use gespielt_von_sql;

/// Derselbe Ausdruck wie [`gespielt_von_sql`] für Abfragen außerhalb dieses Crates, die ein
/// einziges Literal sein müssen und ihn deshalb ausschreiben: Ihr Test vergleicht mit diesem
/// Wert (Handstatus der Einheit, LLH-2720).
pub fn gespielt_von(spalte: &str) -> String {
    format!(
        "COALESCE((SELECT ur.rolle FROM uebung_rolle ur WHERE ur.konto_id = {spalte}), \
         (SELECT 'Übungsregie' FROM uebung ue WHERE ue.regie_konto_id = {spalte}))"
    )
}

/// Der Lauf einer Stelle, wie er in `uebung_rolle.lauf` steht: der Zustand des Modells, sein
/// Zustandstext für die Regie und die zuletzt abgewiesenen Handlungen.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
struct Lauf {
    #[serde(default)]
    modell: Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    lage: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    abgewiesen: Vec<Abgewiesen>,
    /// Gehörte und offene Rückfragen (LLH-2722).
    #[serde(default, skip_serializing_if = "rueckfrage::Rueckfragen::ist_leer")]
    rueckfragen: rueckfrage::Rueckfragen,
    /// Das Faktenblatt für die Regie (Sprechzettel), Satz für Satz.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    fakten: Vec<String>,
    /// Wie oft der Wortlaut vom Sprachmodell und wie oft vom Baustein kam (LLH-2723).
    #[serde(default, skip_serializing_if = "wortlaut::Zaehler::ist_leer")]
    wortlaut: wortlaut::Zaehler,
}

/// Eine abgewiesene Handlung (Status nicht 2xx): Übungszeit, Anfrage, Antwort, Anlass.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Abgewiesen {
    pub ms: i64,
    pub methode: String,
    pub pfad: String,
    pub status: u16,
    pub anlass: String,
}

/// Eine ausgeführte Handlung, für Log und Tests.
#[derive(Debug, Clone, PartialEq)]
pub struct Ausgefuehrt {
    pub rolle: String,
    pub uebungszeit_ms: i64,
    pub handlung: Handlung,
    pub status: u16,
}

/// Was ein Takt getan hat.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct TaktBericht {
    /// Gelaufene Schritte je Rolle, in Reihenfolge.
    pub schritte: Vec<(String, i64)>,
    pub handlungen: Vec<Ausgefuehrt>,
    /// ETB-Einträge der Rollen, die ein echtes Gerät übernommen hat ([`uebernahmen`]).
    pub uebernommen: Vec<i64>,
    /// Ein Ruf ans Sprachmodell scheiterte (LLH-2723): der Aufrufer pausiert das Modell der Org.
    pub wortlaut_gescheitert: bool,
}

/// Eine Stelle während eines Takts: ihre Zeile, ihr Modell und ihr Lauf bis zum Schreiben.
struct Spieler<'m> {
    r: RolleZeile,
    stelle: Stelle,
    modell: &'m dyn Ablaufmodell,
    lauf: Lauf,
    zufall: Zufall,
    naechster: i64,
    zuletzt: Option<i64>,
    n: i64,
}

/// Eine Rolle, wie der Takt sie liest.
#[derive(sqlx::FromRow)]
struct RolleZeile {
    id: i64,
    rolle: String,
    art: String,
    uhs_id: Option<i64>,
    einheit_id: Option<i64>,
    gespielt: bool,
    lauf_ms: Option<i64>,
    zufall: Option<i64>,
    lauf: Option<String>,
    kopplung_id: Option<i64>,
    gespielt_seit: Option<String>,
    /// Bezeichnung der UHS bzw. Name der Einheit, an deren Stelle die Rolle spielt.
    stelle_name: Option<String>,
}

/// Ein Takt der gespielten Stellen einer Übung, mit den Ablaufmodellen dieses Stands und, wenn
/// gegeben und der Schalter der Übung an ist, dem Sprachmodell der Org (LLH-2723). Der Bericht
/// nennt die ETB-Einträge der Übernahmen durch ein echtes Gerät, damit der Aufrufer sie live
/// zustellt, und ob ein Ruf ans Modell scheiterte.
pub async fn takt(
    pool: &SqlitePool,
    router: &Router,
    uebung_id: i64,
    jetzt: DateTime<Utc>,
    wahl: Option<wortlaut::Wahl<'_>>,
) -> Result<TaktBericht, AppError> {
    takt_mit_wortlaut(
        pool,
        router,
        uebung_id,
        jetzt,
        &modell::Standardmodelle,
        wahl,
    )
    .await
}

/// Ein Takt mit gegebenen Modellen, ohne Sprachmodell (Tests: Probemodell). Läuft die Übung
/// nicht, ist der Einsatz kein Übungseinsatz mehr, geführt woanders oder der Trainingsmodus aus,
/// tut er nichts.
pub async fn takt_mit(
    pool: &SqlitePool,
    router: &Router,
    uebung_id: i64,
    jetzt: DateTime<Utc>,
    modelle: &dyn Modelle,
) -> Result<TaktBericht, AppError> {
    takt_mit_wortlaut(pool, router, uebung_id, jetzt, modelle, None).await
}

/// Wie [`takt_mit`], mit dem Sprachmodell, das den Wortlaut formulieren darf (LLH-2723). Ist der
/// Schalter der Übung aus (`uebung.sprachmodell`), bleibt es bei den Bausteinen.
pub async fn takt_mit_wortlaut(
    pool: &SqlitePool,
    router: &Router,
    uebung_id: i64,
    jetzt: DateTime<Utc>,
    modelle: &dyn Modelle,
    wahl: Option<wortlaut::Wahl<'_>>,
) -> Result<TaktBericht, AppError> {
    let mut bericht = TaktBericht::default();
    let kopf: Option<(i64, String, i64, Option<String>, Option<String>, bool)> = sqlx::query_as(
        "SELECT einsatz_id, zustand, uebungszeit_ms, laeuft_seit, drehbuch, sprachmodell = 1 \
         FROM uebung WHERE id = ?",
    )
    .bind(uebung_id)
    .fetch_optional(pool)
    .await?;
    let Some((einsatz_id, zustand, stand_ms, laeuft_seit, drehbuch, sprachmodell)) = kopf else {
        return Ok(bericht);
    };
    let mut wortlautlauf = wortlaut::Wortlautlauf::neu(wahl.filter(|_| sprachmodell));
    if zustand != super::UebungZustand::Laeuft.as_str() {
        return Ok(bericht);
    }
    let jetzt_ms = uebungszeit_ms(stand_ms, laeuft_seit.as_deref().and_then(parse_ms), jetzt);
    let drehbuch: Value = drehbuch
        .as_deref()
        .and_then(|d| serde_json::from_str(d).ok())
        .unwrap_or(Value::Null);
    let startwert = drehbuch["seed"].as_u64().unwrap_or(0);

    let zu_spielen = |r: &RolleZeile| {
        r.gespielt && Rollenart::parse(&r.art).is_some_and(|art| modelle.fuer(art).is_some())
    };
    let mut rollen = {
        let mut conn = pool.acquire().await?;
        if !darf_spielen(&mut conn, einsatz_id).await? {
            return Ok(bericht);
        }
        let mut rollen = rollen_laden(&mut conn, uebung_id).await?;
        if !uebernahme_kandidaten(&mut conn, uebung_id)
            .await?
            .is_empty()
        {
            drop(conn);
            bericht.uebernommen = crate::write_retry!(pool, |conn| {
                let merkmal = super::check_uebungseinsatz(conn, einsatz_id).await?;
                uebernahmen(conn, &merkmal, uebung_id).await
            })?;
            let mut conn = pool.acquire().await?;
            rollen = rollen_laden(&mut conn, uebung_id).await?;
        }
        rollen
    };
    rollen.retain(|r| zu_spielen(r));
    if rollen.is_empty() {
        return Ok(bericht);
    }
    // Konten und Kopplungen fehlen nur beim ersten Takt (oder für eine neu gespielte Rolle).
    if rollen.iter().any(|r| r.kopplung_id.is_none()) {
        let ids: Vec<i64> = rollen.iter().map(|r| r.id).collect();
        rollen = crate::write_retry!(pool, |conn| {
            let merkmal = super::check_uebungseinsatz(conn, einsatz_id).await?;
            for id in &ids {
                konto::kopplung_der_rolle(conn, &merkmal, *id).await?;
            }
            rollen_laden(conn, uebung_id).await
        })?;
        rollen.retain(|r| zu_spielen(r));
    }

    let jetzt_text = crate::zeit::formatiere_utc(jetzt);
    let mut spieler: Vec<Spieler<'_>> = rollen
        .into_iter()
        .filter_map(|r| {
            let art = Rollenart::parse(&r.art)?;
            let modell = modelle.fuer(art)?;
            let stelle = Stelle {
                einsatz_id,
                rolle: r.rolle.clone(),
                art,
                uhs_id: r.uhs_id,
                einheit_id: r.einheit_id,
                parameter: parameter(&drehbuch, &r.rolle),
            };
            let lauf: Lauf = r
                .lauf
                .as_deref()
                .and_then(|l| serde_json::from_str(l).ok())
                .unwrap_or_default();
            let zufall = r
                .zufall
                .map(Zufall::aus_stand)
                .unwrap_or_else(|| Zufall::fuer_rolle(startwert, &r.rolle));
            Some(Spieler {
                naechster: r.lauf_ms.map_or(0, |ms| ms + SCHRITT_MS),
                zuletzt: None,
                n: 0,
                r,
                stelle,
                modell,
                lauf,
                zufall,
            })
        })
        .collect();

    // Rückfragen hören (LLH-2722): neue Meldungen an die Stellen, bevor sie weiterrechnen.
    let gehoert = {
        let mut conn = pool.acquire().await?;
        rueckfragen_hoeren(&mut conn, einsatz_id, startwert, jetzt_ms, &mut spieler).await?
    };

    // Schritt für Schritt über alle Stellen: zuerst die früheste Übungszeit, bei Gleichstand die
    // Rolle in Reihenfolge der Besetzung. So hängt die Reihenfolge der Handlungen nicht davon ab,
    // wann und wie oft der Takt läuft.
    while let Some(i) = spieler
        .iter()
        .enumerate()
        .filter(|(_, s)| s.naechster <= jetzt_ms && s.n < SCHRITTE_JE_TAKT)
        .min_by_key(|(i, s)| (s.naechster, *i))
        .map(|(i, _)| i)
    {
        let s = &mut spieler[i];
        let schritt = Schritt {
            nr: s.naechster / SCHRITT_MS,
            uebungszeit_ms: s.naechster,
            jetzt: jetzt_text.clone(),
        };
        bericht.schritte.push((s.r.rolle.clone(), schritt.nr));
        let jetzt_schritt = schritt.jetzt.clone();
        let ms = schritt.uebungszeit_ms;
        schritt_spielen(
            router,
            s.modell,
            &s.stelle,
            s.r.kopplung_id,
            &mut s.lauf,
            &mut s.zufall,
            schritt,
            &mut wortlautlauf,
            &mut bericht,
        )
        .await;
        rueckfragen_beantworten(
            router,
            s,
            ms,
            &jetzt_schritt,
            &mut wortlautlauf,
            &mut bericht,
        )
        .await;
        s.zuletzt = Some(s.naechster);
        s.naechster += SCHRITT_MS;
        s.n += 1;
    }

    bericht.wortlaut_gescheitert = wortlautlauf.gescheitert;
    for (i, mut s) in spieler.into_iter().enumerate() {
        let Some(lauf_ms) = s.zuletzt.or(s.r.lauf_ms.filter(|_| gehoert[i])) else {
            continue;
        };
        s.lauf.lage = s.modell.lage(&s.stelle, &s.lauf.modell);
        s.lauf.fakten = s
            .modell
            .faktenblatt(&s.stelle, &s.lauf.modell, lauf_ms)
            .fakten
            .into_iter()
            .map(|f| f.text)
            .collect();
        let text = serde_json::to_string(&s.lauf).map_err(|e| AppError::Internal(e.to_string()))?;
        // Ein zu großer Lauf bleibt beim alten Stand; die Schritte zählen trotzdem, damit die
        // Stelle nicht dieselben Handlungen noch einmal schickt.
        let text = if text.len() > LAUF_BYTES_MAX {
            tracing::warn!(rolle = %s.r.rolle, bytes = text.len(), "Lauf der gespielten Stelle zu groß");
            None
        } else {
            Some(text)
        };
        let stand = s.zufall.stand();
        let id = s.r.id;
        crate::write_retry!(pool, |conn| {
            sqlx::query(
                "UPDATE uebung_rolle SET lauf_ms = ?, zufall = ?, lauf = COALESCE(?, lauf) \
                 WHERE id = ?",
            )
            .bind(lauf_ms)
            .bind(stand)
            .bind(&text)
            .bind(id)
            .execute(&mut *conn)
            .await?;
            Ok::<_, AppError>(())
        })?;
    }
    Ok(bericht)
}

/// Ein Schritt einer Stelle: Handlungen rechnen, nacheinander ausführen, Antworten zurückgeben.
/// Eine abgewiesene Handlung bricht nichts ab; sie steht im Log und im Lauf der Stelle.
#[allow(clippy::too_many_arguments)]
async fn schritt_spielen(
    router: &Router,
    modell: &dyn Ablaufmodell,
    stelle: &Stelle,
    kopplung_id: Option<i64>,
    lauf: &mut Lauf,
    zufall: &mut Zufall,
    schritt: Schritt,
    wortlautlauf: &mut wortlaut::Wortlautlauf<'_>,
    bericht: &mut TaktBericht,
) {
    let ms = schritt.uebungszeit_ms;
    for h in modell.schritt(stelle, &mut lauf.modell, zufall, schritt) {
        // Das Sprachmodell formuliert nur den Wortlaut; das Ablaufmodell bekommt seine Handlung
        // unverändert zurück (LLH-2723).
        let gesendet = wortlaut::anwenden(
            wortlautlauf,
            stelle.art,
            &stelle.rolle,
            &h,
            &mut lauf.wortlaut,
        )
        .await;
        let ergebnis = akteur::ausfuehren(router, kopplung_id, &gesendet).await;
        if !ergebnis.status.is_success() {
            tracing::info!(
                rolle = %stelle.rolle,
                methode = %h.methode,
                pfad = %h.pfad,
                status = ergebnis.status.as_u16(),
                anlass = %h.anlass,
                "Handlung der gespielten Stelle abgewiesen"
            );
            if lauf.abgewiesen.len() >= ABGEWIESEN_MAX {
                lauf.abgewiesen.remove(0);
            }
            lauf.abgewiesen.push(Abgewiesen {
                ms,
                methode: h.methode.to_string(),
                pfad: h.pfad.clone(),
                status: ergebnis.status.as_u16(),
                anlass: h.anlass.clone(),
            });
        }
        modell.antwort(stelle, &mut lauf.modell, &h, &ergebnis);
        bericht.handlungen.push(Ausgefuehrt {
            rolle: stelle.rolle.clone(),
            uebungszeit_ms: ms,
            status: ergebnis.status.as_u16(),
            handlung: gesendet,
        });
    }
}

/// Höchstens so viele neue Meldungen liest ein Takt für die Rückfragen; den Rest der nächste.
const RUECKFRAGEN_JE_TAKT: i64 = 200;

/// Eine Meldung, wie die Stellen sie hören.
#[derive(sqlx::FromRow)]
struct GehoerteMeldung {
    id: i64,
    lfd_nr: i64,
    absender: String,
    empfaenger: String,
    meldeweg: String,
    meldungsart: String,
    inhalt: String,
}

/// Die Namen, unter denen die Übenden eine Stelle ansprechen: Rolle, Name der Stelle (auch mit
/// „UHS“ davor) und bei der Leitstelle „Leitstelle“.
fn namen_der_stelle(s: &Spieler<'_>) -> Vec<String> {
    let mut namen = vec![s.r.rolle.clone()];
    if let Some(n) =
        s.r.stelle_name
            .as_deref()
            .map(str::trim)
            .filter(|n| !n.is_empty())
    {
        namen.push(n.to_string());
        if s.stelle.art == Rollenart::Uhs {
            namen.push(format!("UHS {n}"));
        }
    }
    if s.stelle.art == Rollenart::Leitstelle {
        namen.push("Leitstelle".into());
    }
    namen
}

/// Hört die neuen Meldungen des Einsatzes auf Rückfragen an die Stellen ab (LLH-2722). Nur lesend:
/// Die Stelle hört die Frage wie Funk, ihr Gerät sieht fremde Meldungen nicht. Eine Stelle, die
/// zum ersten Mal (oder nach einer Besetzung wieder) zuhört, beginnt bei der jüngsten Meldung.
/// Meldungen der Konten des Trainingsmodus zählen nie. Liefert je Stelle, ob sich ihre
/// Buchführung geändert hat.
async fn rueckfragen_hoeren(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    startwert: u64,
    jetzt_ms: i64,
    spieler: &mut [Spieler<'_>],
) -> Result<Vec<bool>, AppError> {
    let mut geaendert = vec![false; spieler.len()];
    if spieler.is_empty() {
        return Ok(geaendert);
    }
    let juengste: i64 =
        sqlx::query_scalar("SELECT COALESCE(MAX(id), 0) FROM meldung WHERE einsatz_id = ?")
            .bind(einsatz_id)
            .fetch_one(&mut *conn)
            .await?;
    for (i, s) in spieler.iter_mut().enumerate() {
        let rf = &mut s.lauf.rueckfragen;
        if rf.bis.is_none() || rf.seit != s.r.gespielt_seit {
            *rf = rueckfrage::Rueckfragen {
                bis: Some(juengste),
                seit: s.r.gespielt_seit.clone(),
                offen: Vec::new(),
            };
            geaendert[i] = true;
        }
    }
    let ab = spieler
        .iter()
        .filter_map(|s| s.lauf.rueckfragen.bis)
        .min()
        .unwrap_or(juengste);
    if ab >= juengste {
        return Ok(geaendert);
    }
    let meldungen: Vec<GehoerteMeldung> = sqlx::query_as(
        "SELECT m.id, m.lfd_nr, m.absender, m.empfaenger, m.meldeweg, m.meldungsart, m.inhalt \
         FROM meldung m \
         WHERE m.einsatz_id = ? AND m.id > ? AND m.id <= ? \
           AND NOT EXISTS (SELECT 1 FROM uebung_rolle ur WHERE ur.konto_id = m.erfasst_von_id) \
           AND NOT EXISTS (SELECT 1 FROM uebung ue WHERE ue.regie_konto_id = m.erfasst_von_id) \
         ORDER BY m.id LIMIT ?",
    )
    .bind(einsatz_id)
    .bind(ab)
    .bind(juengste)
    .bind(RUECKFRAGEN_JE_TAKT)
    .fetch_all(&mut *conn)
    .await?;
    // Ohne volle Seite ist alles bis zur jüngsten gelesen (auch die Meldungen der Konten).
    let gelesen_bis = if meldungen.len() as i64 >= RUECKFRAGEN_JE_TAKT {
        meldungen.last().map_or(juengste, |m| m.id)
    } else {
        juengste
    };
    for (i, s) in spieler.iter_mut().enumerate() {
        let bis = s.lauf.rueckfragen.bis.unwrap_or(juengste);
        if bis >= gelesen_bis {
            continue;
        }
        let namen = namen_der_stelle(s);
        let namen: Vec<&str> = namen.iter().map(String::as_str).collect();
        for m in meldungen
            .iter()
            .filter(|m| m.id > bis && m.id <= gelesen_bis)
        {
            if !rueckfrage::empfaenger_passt(&m.empfaenger, &namen)
                || !rueckfrage::ist_rueckfrage(&m.meldungsart, &m.inhalt)
            {
                continue;
            }
            let rf = &mut s.lauf.rueckfragen;
            if rf.offen.len() >= rueckfrage::OFFEN_MAX {
                tracing::info!(rolle = %s.r.rolle, meldung = m.id, "Rückfrage bleibt unbeantwortet: zu viele offen");
                continue;
            }
            let ab = jetzt_ms + rueckfrage::abstand_ms(startwert, &s.r.rolle, m.id);
            rf.offen.push(rueckfrage::Offen::neu(
                m.id,
                m.lfd_nr,
                ab,
                &m.absender,
                &m.meldeweg,
                &m.inhalt,
            ));
        }
        s.lauf.rueckfragen.bis = Some(gelesen_bis);
        geaendert[i] = true;
    }
    Ok(geaendert)
}

/// Beantwortet nach dem Schritt bei Übungszeit `ms` die fälligen Rückfragen der Stelle aus ihrem
/// Faktenblatt: je Frage eine Meldung über die Route ihrer Ansicht, ein Versuch. Die Antwort geht
/// nicht ans Modell zurück, also ändert sie nie, was die Stelle tut.
async fn rueckfragen_beantworten(
    router: &Router,
    s: &mut Spieler<'_>,
    ms: i64,
    jetzt: &str,
    wortlautlauf: &mut wortlaut::Wortlautlauf<'_>,
    bericht: &mut TaktBericht,
) {
    if !s.lauf.rueckfragen.offen.iter().any(|o| o.ab <= ms) {
        return;
    }
    let blatt = s.modell.faktenblatt(&s.stelle, &s.lauf.modell, ms);
    let (faellig, rest): (Vec<_>, Vec<_>) = std::mem::take(&mut s.lauf.rueckfragen.offen)
        .into_iter()
        .partition(|o| o.ab <= ms);
    s.lauf.rueckfragen.offen = rest;
    for o in faellig {
        let h = antwort_handlung(&s.stelle, &blatt, &o, jetzt);
        let h = wortlaut::anwenden(
            wortlautlauf,
            s.stelle.art,
            &s.stelle.rolle,
            &h,
            &mut s.lauf.wortlaut,
        )
        .await;
        let ergebnis = akteur::ausfuehren(router, s.r.kopplung_id, &h).await;
        if !ergebnis.status.is_success() {
            tracing::info!(
                rolle = %s.stelle.rolle,
                meldung = o.id,
                status = ergebnis.status.as_u16(),
                "Antwort der gespielten Stelle abgewiesen"
            );
            if s.lauf.abgewiesen.len() >= ABGEWIESEN_MAX {
                s.lauf.abgewiesen.remove(0);
            }
            s.lauf.abgewiesen.push(Abgewiesen {
                ms,
                methode: h.methode.to_string(),
                pfad: h.pfad.clone(),
                status: ergebnis.status.as_u16(),
                anlass: h.anlass.clone(),
            });
        }
        bericht.handlungen.push(Ausgefuehrt {
            rolle: s.stelle.rolle.clone(),
            uebungszeit_ms: ms,
            status: ergebnis.status.as_u16(),
            handlung: h,
        });
    }
}

/// Die Meldung der Antwort: an den Absender der Frage, auf ihrem Meldeweg. Die Leitstelle meldet
/// von außen (Richtung extern, Art sonstige: sie erfasst nur), die übrigen als Lagemeldung.
fn antwort_handlung(
    stelle: &Stelle,
    blatt: &rueckfrage::Faktenblatt,
    o: &rueckfrage::Offen,
    jetzt: &str,
) -> Handlung {
    let weg = if crate::meldung::MeldeWeg::parse(&o.weg).is_some() {
        o.weg.as_str()
    } else {
        "sonstige"
    };
    let (art, richtung) = if stelle.art == Rollenart::Leitstelle {
        (
            crate::meldung::ART_SONSTIGE,
            crate::meldung::RICHTUNG_EXTERN,
        )
    } else {
        (
            crate::meldung::ART_LAGEMELDUNG,
            crate::meldung::RICHTUNG_INTERN,
        )
    };
    let antwort = o.antwort_formuliert(blatt);
    let inhalt: String = antwort.text.chars().take(crate::etb::INHALT_MAX).collect();
    Handlung::senden(
        axum::http::Method::POST,
        format!("/api/incidents/{}/reports", stelle.einsatz_id),
        serde_json::json!({
            "absender": blatt.stelle,
            "empfaenger": o.an,
            "meldeweg": weg,
            "meldungsart": art,
            "richtung": richtung,
            "prioritaet": crate::meldung::PRIO_NORMAL,
            "inhalt": inhalt,
            "ereigniszeit": jetzt,
        }),
        "rueckfrage_antwort",
    )
    .mit_wortlaut(antwort.wortlaut)
}

/// Ob der Einsatz die Stellen spielen lässt: der Prüfpunkt des Trainingsmodus ohne Schreiben.
async fn darf_spielen(conn: &mut SqliteConnection, einsatz_id: i64) -> Result<bool, AppError> {
    match super::check_uebungseinsatz(conn, einsatz_id).await {
        Ok(_) => Ok(true),
        Err(e @ (AppError::Database(_) | AppError::Internal(_))) => Err(e),
        Err(_) => Ok(false),
    }
}

async fn rollen_laden(
    conn: &mut SqliteConnection,
    uebung_id: i64,
) -> Result<Vec<RolleZeile>, AppError> {
    Ok(sqlx::query_as::<_, RolleZeile>(
        "SELECT ur.id, ur.rolle, ur.art, ur.uhs_id, ur.einheit_id, ur.gespielt = 1 AS gespielt, \
                ur.lauf_ms, ur.zufall, ur.lauf, \
                (SELECT k.id FROM geraet_kopplung k \
                  WHERE k.uebung_rolle_id = ur.id AND k.widerrufen_at IS NULL) AS kopplung_id, \
                ur.gespielt_seit, \
                COALESCE((SELECT u.bezeichnung FROM uhs u WHERE u.id = ur.uhs_id), \
                         (SELECT e.name FROM einsatz_einheit e WHERE e.id = ur.einheit_id)) \
                  AS stelle_name \
         FROM uebung_rolle ur WHERE ur.uebung_id = ? ORDER BY ur.nr",
    )
    .bind(uebung_id)
    .fetch_all(&mut *conn)
    .await?)
}

/// Parameter der Rolle aus dem Drehbuch (`cast[].model`), leer ohne.
fn parameter(drehbuch: &Value, rolle: &str) -> Map<String, Value> {
    drehbuch["cast"]
        .as_array()
        .into_iter()
        .flatten()
        .find(|r| {
            r["role"]
                .as_str()
                .is_some_and(|n| n.to_lowercase() == rolle.to_lowercase())
        })
        .and_then(|r| r["model"].as_object().cloned())
        .unwrap_or_default()
}

/// Schaltet die Rolle `nr` der offenen Übung zwischen gespielt und besetzt, auch während sie
/// läuft. Zurück auf gespielt setzt die Stelle bei der Übungszeit jetzt fort, ohne die besetzte
/// Zeit nachzuholen. Ein ETB-Eintrag hält den Wechsel fest; seine Kennung kommt zurück (`None`,
/// wenn die Rolle schon so stand). Keine offene Übung 422, unbekannte Rolle 404.
pub async fn gespielt_setzen(
    conn: &mut SqliteConnection,
    uebungseinsatz: &Uebungseinsatz,
    nr: i64,
    gespielt: bool,
    jetzt: DateTime<Utc>,
    von: i64,
) -> Result<Option<i64>, AppError> {
    let einsatz_id = uebungseinsatz.einsatz_id();
    let uebung: Option<(i64, i64, Option<String>)> = sqlx::query_as(
        "SELECT id, uebungszeit_ms, laeuft_seit FROM uebung \
         WHERE einsatz_id = ? AND zustand <> 'beendet'",
    )
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?;
    let Some((uebung_id, stand_ms, laeuft_seit)) = uebung else {
        return Err(AppError::UnprocessableEntity("Keine offene Übung".into()));
    };
    let rolle: Option<(i64, String, bool)> = sqlx::query_as(
        "SELECT id, rolle, gespielt = 1 FROM uebung_rolle WHERE uebung_id = ? AND nr = ?",
    )
    .bind(uebung_id)
    .bind(nr)
    .fetch_optional(&mut *conn)
    .await?;
    let Some((rolle_id, rolle, bisher)) = rolle else {
        return Err(AppError::NotFound);
    };
    if bisher == gespielt {
        return Ok(None);
    }
    if gespielt {
        // Der Schritt, in dem die Übungszeit jetzt liegt, gilt als gelaufen: weiter geht es mit
        // dem nächsten. Vor T+0 bleibt der Lauf leer und beginnt beim Start mit Schritt 0.
        let jetzt_ms = uebungszeit_ms(stand_ms, laeuft_seit.as_deref().and_then(parse_ms), jetzt);
        let lauf_ms = (jetzt_ms > 0).then(|| jetzt_ms / SCHRITT_MS * SCHRITT_MS);
        sqlx::query(
            "UPDATE uebung_rolle SET gespielt = 1, lauf_ms = COALESCE(?, lauf_ms), \
             gespielt_seit = datetime('now') WHERE id = ?",
        )
        .bind(lauf_ms)
        .bind(rolle_id)
        .execute(&mut *conn)
        .await?;
    } else {
        sqlx::query("UPDATE uebung_rolle SET gespielt = 0 WHERE id = ?")
            .bind(rolle_id)
            .execute(&mut *conn)
            .await?;
    }
    sqlx::query("UPDATE uebung SET geaendert_at = datetime('now') WHERE id = ?")
        .bind(uebung_id)
        .execute(&mut *conn)
        .await?;
    let inhalt = if gespielt {
        format!("Übung: {rolle} wird ab jetzt gespielt.")
    } else {
        format!("Übung: {rolle} wird ab jetzt besetzt.")
    };
    Ok(Some(
        wechsel_eintragen(conn, einsatz_id, von, &inhalt).await?,
    ))
}

/// Der ETB-Eintrag eines Wechsels zwischen gespielt und besetzt (Systemeintrag).
async fn wechsel_eintragen(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    von: i64,
    inhalt: &str,
) -> Result<i64, AppError> {
    let startwert = crate::einsatz::einstellungen::etb_startwert(&mut *conn, einsatz_id).await?;
    crate::etb::repo::anlegen_tx(
        &mut *conn,
        einsatz_id,
        von,
        startwert,
        crate::etb::repo::EintragDaten {
            typ: crate::etb::TYP_SYSTEM,
            inhalt,
            von: None,
            an: None,
            meldeweg: None,
            veranlassung: None,
            ereigniszeit: None,
            erfasst_lokal_at: None,
            berichtigt_eintrag_id: None,
        },
    )
    .await
}

/// Gespielte Rollen, an deren Stelle ein echtes Gerät gekoppelt ist (Rolle, Name der Rolle,
/// Bezeichnung des Geräts): UHS mit UHS-Tablet oder -Laptop derselben UHS, Einheit mit der
/// Ansicht Einheit derselben Einheit; nicht widerrufen, nicht abgelaufen und per Code eingelöst,
/// nachdem die Regie die Rolle zuletzt auf gespielt geschaltet hat. Interne Kopplungen der
/// gespielten Stellen zählen nie.
async fn uebernahme_kandidaten(
    conn: &mut SqliteConnection,
    uebung_id: i64,
) -> Result<Vec<(i64, String, String)>, AppError> {
    let zeilen: Vec<(i64, String, String, i64)> = sqlx::query_as(
        "SELECT * FROM (SELECT ur.id, ur.rolle, \
                (SELECT k.bezeichnung FROM geraet_kopplung k \
                  WHERE k.einsatz_id = u.einsatz_id AND k.uebung_rolle_id IS NULL \
                    AND k.widerrufen_at IS NULL AND k.laeuft_ab_at > datetime('now') \
                    AND k.gekoppelt_at IS NOT NULL \
                    AND k.gekoppelt_at > COALESCE(ur.gespielt_seit, '') \
                    AND ((ur.art = 'uhs' AND k.ansicht IN ('uhs-tablet', 'uhs-laptop') \
                          AND k.uhs_id = ur.uhs_id) \
                      OR (ur.art = 'einheit' AND k.ansicht = 'einheit' \
                          AND k.einheit_id = ur.einheit_id)) \
                  ORDER BY k.gekoppelt_at, k.id LIMIT 1) AS geraet, ur.nr \
         FROM uebung_rolle ur JOIN uebung u ON u.id = ur.uebung_id \
         WHERE ur.uebung_id = ? AND ur.gespielt = 1) \
         WHERE geraet IS NOT NULL ORDER BY nr",
    )
    .bind(uebung_id)
    .fetch_all(&mut *conn)
    .await?;
    Ok(zeilen.into_iter().map(|(id, r, g, _)| (id, r, g)).collect())
}

/// Schaltet jede gespielte Rolle auf besetzt, deren Stelle ein echtes Gerät übernommen hat
/// ([`uebernahme_kandidaten`]), mit einem ETB-Eintrag unter dem Konto der Regie. Liefert die
/// Einträge. Zurück auf gespielt schaltet nur die Regie ([`gespielt_setzen`]).
pub async fn uebernahmen(
    conn: &mut SqliteConnection,
    uebungseinsatz: &Uebungseinsatz,
    uebung_id: i64,
) -> Result<Vec<i64>, AppError> {
    let kandidaten = uebernahme_kandidaten(conn, uebung_id).await?;
    if kandidaten.is_empty() {
        return Ok(Vec::new());
    }
    let einsatz_id = uebungseinsatz.einsatz_id();
    let von = konto::regie_konto(conn, uebungseinsatz, uebung_id).await?;
    let mut eintraege = Vec::with_capacity(kandidaten.len());
    for (rolle_id, rolle, geraet) in kandidaten {
        sqlx::query("UPDATE uebung_rolle SET gespielt = 0 WHERE id = ?")
            .bind(rolle_id)
            .execute(&mut *conn)
            .await?;
        let inhalt = format!("Übung: {rolle} wird ab jetzt besetzt (Gerät „{geraet}“ gekoppelt).");
        eintraege.push(wechsel_eintragen(conn, einsatz_id, von, &inhalt).await?);
    }
    sqlx::query("UPDATE uebung SET geaendert_at = datetime('now') WHERE id = ?")
        .bind(uebung_id)
        .execute(&mut *conn)
        .await?;
    Ok(eintraege)
}

#[cfg(test)]
mod tests;
