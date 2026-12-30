//! Speicher der Instanzkopplung (design.md D2, D3, D6, D9; `migrations/0300_instanz_kopplung.sql`).

use super::basis32::{b64, fingerabdruck, parse_b64};
use super::code::Ableitung;
use super::{InstanzKopplungArt, InstanzKopplungRichtung, InstanzKopplungZustand};
use crate::error::AppError;
use serde::Serialize;
use sqlx::{SqliteConnection, SqlitePool};
use utoipa::ToSchema;

/// Eine Kopplung, wie sie in der DB steht.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct KopplungZeile {
    pub id: i64,
    pub gegenueber_kennung: String,
    pub gegenueber_schluessel: String,
    pub gegenueber_name: String,
    pub richtung: String,
    pub gegenueber_adresse: Option<String>,
    pub zustand: String,
    pub zuletzt_gesehen_at: Option<String>,
    pub gegenueber_softwarestand: Option<String>,
    pub gegenueber_protokoll: Option<i64>,
    pub letzter_fehler: Option<String>,
    pub hinweis: Option<String>,
    pub uhr_abweichung_s: Option<i64>,
    pub fehlversuche: i64,
    pub naechste_meldung_at: Option<String>,
    pub angebahnt_at: Option<String>,
    pub erstellt_at: String,
    /// Erreichte Seite: age-Empfänger des Gegenübers aus seiner letzten Meldung (LLH-1493, D6).
    pub gegenueber_age_empfaenger: Option<String>,
    /// Erreichte Seite: das Gegenüber hat die Datenträgerverschlüsselung bestätigt.
    pub gegenueber_datentraeger_verschluesselt: bool,
    /// Art der Kopplung (LLH-1497, design.md D1): `standard` oder `vor_ort`.
    pub art: String,
    /// Meldende Seite einer Direktkopplung: beglaubigter Fingerabdruck des TLS-Zertifikats der
    /// erreichten Seite (design.md D3).
    pub tls_zertifikat: Option<String>,
    /// Erreichte Seite: der Fingerabdruck, den die meldende Seite zuletzt als gespeichert nannte.
    pub tls_zertifikat_gemeldet: Option<String>,
    /// Meldende Seite: das Gegenüber nimmt Hinweise an (LLH-1495, design.md D4).
    pub gegenueber_hinweise: bool,
    /// Meldende Seite: das Gegenüber bietet Web Push an.
    pub gegenueber_web_push: bool,
    /// Meldende Seite: das Gegenüber bietet iOS-Push an (LLH-2040), aus seiner Meldeantwort.
    pub gegenueber_ios_push: bool,
    /// Meldende Seite: seit wann das Push-Relais das Gegenüber sperrt (LLH-2074), aus seiner
    /// Meldeantwort; `None` = nicht gesperrt oder ein älterer Hub.
    pub gegenueber_ios_push_gesperrt_seit: Option<String>,
    /// Beide Seiten: das Gegenüber kennt die Einsatzrolle `mitarbeit` (LLH-1817, design.md D7).
    /// Ohne sie geht `mitarbeit` als `beobachter` hinaus.
    pub gegenueber_rolle_mitarbeit: bool,
    /// Erreichte Seite: das ELW nimmt vermittelte Helfergeräte an (LLH-2392, ADR-0153).
    pub gegenueber_helfer_vermittlung: bool,
    /// Erreichte Seite: das ELW nimmt vermittelte Sichtungen der Helfer-App an (LLH-2450,
    /// ADR-0184).
    pub gegenueber_helfer_sichtung: bool,
    /// Beide Seiten: `LIFELINE_FUEHRUNG` des Gegenübers aus seiner letzten Meldung bzw.
    /// Meldeantwort (LLH-2487); `None` = unbekannt (ein älterer Stand nennt ihn nicht).
    pub gegenueber_fuehrung_an: Option<bool>,
    /// Beide Seiten: öffentlicher ML-DSA-65-Schlüssel des Gegenübers (Base64url) aus seiner
    /// Meldung bzw. Meldeantwort (LLH-2653, ADR-0191). Ist er bekannt, gilt von ihm nur noch die
    /// Hybrid-Signatur.
    pub gegenueber_schluessel_pq: Option<String>,
}

impl KopplungZeile {
    /// Wogegen Anfragen und Antworten des Gegenübers geprüft werden (ADR-0191); `None`, wenn ein
    /// gespeicherter Schlüssel unlesbar ist.
    pub fn pruefschluessel(&self) -> Option<super::signatur::Pruefschluessel> {
        super::signatur::Pruefschluessel::gegenueber(
            &self.gegenueber_schluessel,
            self.gegenueber_schluessel_pq.as_deref(),
        )
    }

    /// Ob an das Gegenüber hybrid signiert wird: es hat zuletzt mindestens
    /// [`super::PROTOKOLL_HYBRID`] gemeldet, oder sein ML-DSA-Schlüssel ist schon bekannt (dann
    /// kann es hybrid prüfen, auch wenn der gemerkte Stand älter ist; LLH-2653).
    pub fn is_hybrid(&self) -> bool {
        self.gegenueber_schluessel_pq.is_some()
            || self
                .gegenueber_protokoll
                .is_some_and(|p| p >= i64::from(super::PROTOKOLL_HYBRID))
    }

    pub fn zustand(&self) -> Option<InstanzKopplungZustand> {
        InstanzKopplungZustand::parse(&self.zustand)
    }
    pub fn richtung(&self) -> Option<InstanzKopplungRichtung> {
        InstanzKopplungRichtung::parse(&self.richtung)
    }
    /// Art der Kopplung; eine unbekannte gilt als die engere `vor_ort` (nichts fließt zu viel).
    pub fn art(&self) -> InstanzKopplungArt {
        InstanzKopplungArt::parse(&self.art).unwrap_or(InstanzKopplungArt::VorOrt)
    }

    /// Regel des Führungswechsels zu diesem Gegenüber (LLH-1678, design.md D1).
    pub fn wechselregel(&self) -> super::Wechselregel {
        super::wechselregel(self.art(), self.gegenueber_protokoll)
    }
}

const KOPPLUNG_SPALTEN: &str = "id, gegenueber_kennung, gegenueber_schluessel, gegenueber_name, \
     richtung, gegenueber_adresse, zustand, zuletzt_gesehen_at, gegenueber_softwarestand, \
     gegenueber_protokoll, letzter_fehler, hinweis, uhr_abweichung_s, fehlversuche, \
     naechste_meldung_at, angebahnt_at, erstellt_at, gegenueber_age_empfaenger, \
     gegenueber_datentraeger_verschluesselt, art, tls_zertifikat, tls_zertifikat_gemeldet, \
     gegenueber_hinweise, gegenueber_web_push, gegenueber_ios_push, gegenueber_ios_push_gesperrt_seit, \
     gegenueber_rolle_mitarbeit, gegenueber_helfer_vermittlung, gegenueber_helfer_sichtung, \
     gegenueber_fuehrung_an, gegenueber_schluessel_pq";

/// Eine Org-Zuordnung einer Kopplung.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct OrgZeile {
    pub id: i64,
    pub kopplung_id: i64,
    pub org_id: i64,
    pub fremde_org_kennung: String,
    pub fremde_org_name: String,
    pub angelegt_at: String,
    pub widerrufen_at: Option<String>,
    pub widerruf_gemeldet_at: Option<String>,
    pub unterschrift_stand: i64,
    /// Meldende Seite: übernommener Stand der Stammdaten (LLH-1493, D2).
    pub stammdaten_stand: i64,
    /// Meldende Seite: was diese Instanz beim letzten Melden empfangen konnte
    /// (`stammdaten::empfangs_kennzeichen`).
    pub stammdaten_arten: Option<String>,
    /// Meldende Seite: Hinweise aus der Übernahme, zeilenweise.
    pub stammdaten_hinweis: Option<String>,
    /// Erreichte Seite einer Direktkopplung: bis zu diesem Stand gelten die Schlüssel der meldenden
    /// Seite als Grundstock (LLH-1678, design.md D6).
    pub unterschrift_grundstock_bis: Option<i64>,
    /// Meldende Seite einer Direktkopplung: bis hierher hat die erreichte Seite die eigenen
    /// Schlüssel quittiert (LLH-1678, design.md D6).
    pub unterschrift_gesendet_bis: i64,
}

const ORG_SPALTEN: &str = "id, kopplung_id, org_id, fremde_org_kennung, fremde_org_name, \
     angelegt_at, widerrufen_at, widerruf_gemeldet_at, unterschrift_stand, stammdaten_stand, \
     stammdaten_arten, stammdaten_hinweis, unterschrift_grundstock_bis, unterschrift_gesendet_bis";

/// Erreichte Seite einer Direktkopplung: setzt einmal, bis zu welchem Stand die Schlüssel der
/// meldenden Seite als Grundstock gelten, und liefert den geltenden Wert (LLH-1678, design.md D6).
pub async fn save_unterschrift_grundstock_bis(
    conn: &mut SqliteConnection,
    kopplung_org_id: i64,
    bis: i64,
) -> Result<i64, AppError> {
    Ok(sqlx::query_scalar(
        "UPDATE instanz_kopplung_org \
         SET unterschrift_grundstock_bis = COALESCE(unterschrift_grundstock_bis, ?) \
         WHERE id = ? RETURNING unterschrift_grundstock_bis",
    )
    .bind(bis)
    .bind(kopplung_org_id)
    .fetch_one(&mut *conn)
    .await?)
}

/// Meldende Seite einer Direktkopplung: die Quittung der erreichten Seite für die eigenen
/// Schlüssel, nur vorwärts (LLH-1678, design.md D6).
pub async fn save_unterschrift_gesendet_bis(
    conn: &mut SqliteConnection,
    kopplung_org_id: i64,
    bis: i64,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE instanz_kopplung_org \
         SET unterschrift_gesendet_bis = MAX(unterschrift_gesendet_bis, ?) WHERE id = ?",
    )
    .bind(bis)
    .bind(kopplung_org_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Wie weit die Schlüssel des Gegenübers dieser Zuordnung hier übernommen sind.
pub async fn load_unterschrift_stand(
    conn: &mut SqliteConnection,
    kopplung_org_id: i64,
) -> Result<i64, AppError> {
    Ok(
        sqlx::query_scalar("SELECT unterschrift_stand FROM instanz_kopplung_org WHERE id = ?")
            .bind(kopplung_org_id)
            .fetch_one(&mut *conn)
            .await?,
    )
}

// ── Kopplungscodes ───────────────────────────────────────────────────────────────────────────

/// Stellt einen Code aus: speichert nur die Ableitungen (design.md D2).
pub async fn code_ausstellen(
    pool: &SqlitePool,
    org_id: i64,
    ableitung: &Ableitung,
    von: i64,
    laeuft_ab_at: &str,
    art: InstanzKopplungArt,
    adresse: Option<&str>,
) -> Result<(), AppError> {
    sqlx::query(
        "INSERT INTO instanz_kopplungscode (suche, org_id, k_einloeser, k_aussteller, \
         ausgestellt_von, laeuft_ab_at, art, adresse) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&ableitung.suche)
    .bind(org_id)
    .bind(b64(&ableitung.k_einloeser))
    .bind(b64(&ableitung.k_aussteller))
    .bind(von)
    .bind(laeuft_ab_at)
    .bind(art.as_str())
    .bind(adresse)
    .execute(pool)
    .await?;
    Ok(())
}

/// Ein offener Code, wie das Einlösen ihn braucht.
#[derive(Debug, Clone)]
pub struct OffenerCode {
    pub org_id: i64,
    pub k_einloeser: [u8; 32],
    pub k_aussteller: [u8; 32],
    pub ausgestellt_von: Option<i64>,
    /// Art der Kopplung, die der Code stiftet (LLH-1497).
    pub art: InstanzKopplungArt,
    /// Normalisierte Adresse, an die ein Standardcode gebunden ist (LLH-2233); `None` bei „vor
    /// Ort“.
    pub adresse: Option<String>,
}

/// Liest einen noch nicht eingelösten, nicht abgelaufenen Code.
pub async fn find_offener_code(
    conn: &mut SqliteConnection,
    suche: &str,
    jetzt: &str,
) -> Result<Option<OffenerCode>, AppError> {
    let zeile: Option<(i64, String, String, Option<i64>, String, Option<String>)> = sqlx::query_as(
        "SELECT org_id, k_einloeser, k_aussteller, ausgestellt_von, art, adresse \
         FROM instanz_kopplungscode \
         WHERE suche = ? AND eingeloest_at IS NULL AND laeuft_ab_at > ?",
    )
    .bind(suche)
    .bind(jetzt)
    .fetch_optional(&mut *conn)
    .await?;
    let Some((org_id, ke, ka, von, art, adresse)) = zeile else {
        return Ok(None);
    };
    let lesen = |t: &str| -> Result<[u8; 32], AppError> {
        parse_b64(t)
            .and_then(|b| b.try_into().ok())
            .ok_or_else(|| AppError::Internal("Kopplungscode beschädigt".into()))
    };
    Ok(Some(OffenerCode {
        org_id,
        k_einloeser: lesen(&ke)?,
        k_aussteller: lesen(&ka)?,
        ausgestellt_von: von,
        art: InstanzKopplungArt::parse(&art)
            .ok_or_else(|| AppError::Internal("Kopplungscode beschädigt".into()))?,
        adresse,
    }))
}

/// Verbraucht einen Code genau einmal; `false`, wenn ein anderer schneller war.
pub async fn consume_code(
    conn: &mut SqliteConnection,
    suche: &str,
    jetzt: &str,
) -> Result<bool, AppError> {
    let n = sqlx::query(
        "UPDATE instanz_kopplungscode SET eingeloest_at = ? \
         WHERE suche = ? AND eingeloest_at IS NULL AND laeuft_ab_at > ?",
    )
    .bind(jetzt)
    .bind(suche)
    .bind(jetzt)
    .execute(&mut *conn)
    .await?
    .rows_affected();
    Ok(n == 1)
}

// ── Kopplungen ───────────────────────────────────────────────────────────────────────────────

pub async fn find_kopplung(
    conn: &mut SqliteConnection,
    kennung: &str,
) -> Result<Option<KopplungZeile>, AppError> {
    Ok(sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {KOPPLUNG_SPALTEN} FROM instanz_kopplung WHERE gegenueber_kennung = ?"
    )))
    .bind(kennung)
    .fetch_optional(&mut *conn)
    .await?)
}

/// Kennung der Gegenstelle und Name der Org dort für eine Org-Zuordnung (für die Admin-Spur);
/// `None`, wenn es die Zuordnung nicht mehr gibt.
pub async fn load_zuordnung_gegenstelle(
    conn: &mut SqliteConnection,
    kopplung_org_id: i64,
) -> Result<Option<(String, String)>, AppError> {
    Ok(sqlx::query_as(
        "SELECT k.gegenueber_kennung, o.fremde_org_name FROM instanz_kopplung_org o \
         JOIN instanz_kopplung k ON k.id = o.kopplung_id WHERE o.id = ?",
    )
    .bind(kopplung_org_id)
    .fetch_optional(&mut *conn)
    .await?)
}

pub async fn load_kopplung(pool: &SqlitePool, id: i64) -> Result<KopplungZeile, AppError> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {KOPPLUNG_SPALTEN} FROM instanz_kopplung WHERE id = ?"
    )))
    .bind(id)
    .fetch_optional(pool)
    .await?
    .ok_or(AppError::NotFound)
}

/// Was beim Koppeln über das Gegenüber feststeht.
#[derive(Debug, Clone)]
pub struct Gegenueber<'a> {
    pub kennung: &'a str,
    pub schluessel_b64: &'a str,
    pub name: &'a str,
    pub softwarestand: &'a str,
    pub protokoll: u32,
    /// Art der Kopplung (LLH-1497); eine bestehende Kopplung mit aktiver Org behält ihre.
    pub art: InstanzKopplungArt,
}

/// Ergebnis von [`create_or_renew_kopplung`]: die Kopplung und ihre Adresse vor dem Erneuern
/// (`None` bei einer neuen Kopplung).
#[derive(Debug, Clone)]
pub struct Erneuert {
    pub id: i64,
    pub adresse_vorher: Option<String>,
}

/// Legt die Kopplung an oder erneuert eine bestehende (neuer Code derselben Gegenstelle). Eine
/// bestehende Kopplung in der anderen Richtung ist ein Konflikt: Orgs, die schon gekoppelt sind,
/// verlören sonst ihre Richtung. `zustand_neu` gilt nur, wenn die Kopplung neu ist oder nicht
/// mehr aktiv war.
///
/// Die Adresse ist nicht signiert (LLH-2181, INST-02): Eine andere Adresse nimmt das Erneuern nur
/// an, solange keine andere Org als `org_id` (die einlösende) die Kopplung aktiv nutzt; sonst
/// lenkte der Admin einer Org den Verkehr aller Orgs um.
pub async fn create_or_renew_kopplung(
    conn: &mut SqliteConnection,
    g: &Gegenueber<'_>,
    richtung: InstanzKopplungRichtung,
    adresse: Option<&str>,
    org_id: Option<i64>,
    zustand_neu: InstanzKopplungZustand,
    jetzt: &str,
) -> Result<Erneuert, AppError> {
    let angebahnt = (zustand_neu == InstanzKopplungZustand::Angebahnt).then_some(jetzt);
    if let Some(alt) = find_kopplung(conn, g.kennung).await? {
        if alt.richtung() != Some(richtung) {
            return Err(AppError::Conflict(
                "Mit dieser Instanz besteht schon eine Kopplung in der anderen Richtung.".into(),
            ));
        }
        // Eine andere Art, solange eine Org-Zuordnung gilt: nie (Spec `instanz-kopplung`, „Eine
        // weitere Org übernimmt die Art der Kopplung“). Ohne aktive Org darf sie wechseln, aber
        // nicht, solange dorthin gelieferte Geheimnisse gelten: sonst ginge „ELW verloren“ für sie
        // verloren (Review LLH-1497).
        if alt.art() != g.art && is_art_fest(conn, alt.id).await? {
            return Err(AppError::Conflict(art_konflikt(alt.art())));
        }
        // Ein anderer Schlüssel unter bekannter Kennung: solange eine Org-Zuordnung gilt, nie.
        // Die Kennung ist nicht geheim, sonst übernähme ein Code einer anderen Org die Kopplung.
        if alt.gegenueber_schluessel != g.schluessel_b64
            && !list_orgs_aktiv(conn, alt.id).await?.is_empty()
        {
            return Err(AppError::Conflict(
                "Unter dieser Kennung ist schon eine Instanz mit einem anderen Schlüssel gekoppelt."
                    .into(),
            ));
        }
        if alt.gegenueber_adresse.as_deref() != adresse
            && list_orgs_aktiv(conn, alt.id)
                .await?
                .iter()
                .any(|o| Some(o.org_id) != org_id)
        {
            return Err(AppError::UnprocessableEntity(format!(
                "Diese Instanz ist hier schon unter {} gekoppelt. Die Adresse ändert sich nur, \
                 solange keine andere Organisation die Kopplung nutzt.",
                alt.gegenueber_adresse.as_deref().unwrap_or("ohne Adresse")
            )));
        }
        let aktiv = alt.zustand() == Some(InstanzKopplungZustand::Aktiv);
        sqlx::query(
            "UPDATE instanz_kopplung SET \
             gegenueber_schluessel_pq = CASE WHEN gegenueber_schluessel = ? \
                 THEN gegenueber_schluessel_pq ELSE NULL END, \
             gegenueber_schluessel = ?, gegenueber_name = ?, \
             gegenueber_adresse = ?, gegenueber_softwarestand = ?, gegenueber_protokoll = ?, \
             zustand = CASE WHEN ? THEN zustand ELSE ? END, \
             angebahnt_at = CASE WHEN ? THEN angebahnt_at ELSE ? END, \
             letzter_fehler = NULL, hinweis = NULL, fehlversuche = 0, naechste_meldung_at = NULL, \
             art = ? WHERE id = ?",
        )
        .bind(g.schluessel_b64)
        .bind(g.schluessel_b64)
        .bind(g.name)
        .bind(adresse)
        .bind(g.softwarestand)
        .bind(i64::from(g.protokoll))
        .bind(aktiv)
        .bind(zustand_neu.as_str())
        .bind(aktiv)
        .bind(angebahnt)
        .bind(g.art.as_str())
        .bind(alt.id)
        .execute(&mut *conn)
        .await?;
        return Ok(Erneuert {
            id: alt.id,
            adresse_vorher: alt.gegenueber_adresse,
        });
    }
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO instanz_kopplung (gegenueber_kennung, gegenueber_schluessel, gegenueber_name, \
         richtung, gegenueber_adresse, zustand, gegenueber_softwarestand, gegenueber_protokoll, \
         angebahnt_at, art) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
    )
    .bind(g.kennung)
    .bind(g.schluessel_b64)
    .bind(g.name)
    .bind(richtung.as_str())
    .bind(adresse)
    .bind(zustand_neu.as_str())
    .bind(g.softwarestand)
    .bind(i64::from(g.protokoll))
    .bind(angebahnt)
    .bind(g.art.as_str())
    .fetch_one(&mut *conn)
    .await?;
    Ok(Erneuert {
        id,
        adresse_vorher: None,
    })
}

/// Ob die Art einer Kopplung feststeht: eine gültige Org-Zuordnung oder dorthin gelieferte
/// Kontogeheimnisse (die „ELW verloren“ noch entwerten können muss).
pub async fn is_art_fest(conn: &mut SqliteConnection, kopplung_id: i64) -> Result<bool, AppError> {
    if !list_orgs_aktiv(conn, kopplung_id).await?.is_empty() {
        return Ok(true);
    }
    Ok(sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM instanz_geheimnis_lieferung l \
         JOIN instanz_kopplung_org o ON o.id = l.kopplung_org_id WHERE o.kopplung_id = ?)",
    )
    .bind(kopplung_id)
    .fetch_one(&mut *conn)
    .await?)
}

/// Text des Konflikts, wenn ein Code einer anderen Art auf eine bestehende Kopplung trifft.
pub fn art_konflikt(bestehend: InstanzKopplungArt) -> String {
    match bestehend {
        InstanzKopplungArt::VorOrt => "Mit dieser Instanz besteht schon eine Direktkopplung vor \
             Ort. Bitte einen Code der Art „Direktkopplung vor Ort“ verwenden."
            .into(),
        InstanzKopplungArt::Standard => "Mit dieser Instanz besteht schon eine \
             Standardkopplung. Bitte einen Code ohne „Direktkopplung vor Ort“ verwenden."
            .into(),
    }
}

/// Bindet eine Org dieser Instanz an eine Org des Gegenübers. Ist eine der beiden in dieser
/// Kopplung schon aktiv gebunden, ist das ein Konflikt.
pub async fn create_org_zuordnung(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    org_id: i64,
    fremde_org_kennung: &str,
    fremde_org_name: &str,
    von: Option<i64>,
    bestaetigt: bool,
) -> Result<i64, AppError> {
    let schon: Option<i64> = sqlx::query_scalar(
        "SELECT id FROM instanz_kopplung_org WHERE kopplung_id = ? AND widerrufen_at IS NULL \
         AND (org_id = ? OR fremde_org_kennung = ?)",
    )
    .bind(kopplung_id)
    .bind(org_id)
    .bind(fremde_org_kennung)
    .fetch_optional(&mut *conn)
    .await?;
    if schon.is_some() {
        return Err(AppError::Conflict(
            "Diese Organisation ist mit dieser Instanz schon gekoppelt.".into(),
        ));
    }
    if let Some(voll) = check_org_platz(conn, kopplung_id).await? {
        return Err(voll);
    }
    // Ein älterer, nie gemeldeter Widerruf derselben Zuordnung ist mit der neuen erledigt; er
    // ginge sonst mit der nächsten Meldung hinaus und träfe die neue.
    sqlx::query(
        "UPDATE instanz_kopplung_org SET widerruf_gemeldet_at = datetime('now') \
         WHERE kopplung_id = ? AND widerrufen_at IS NOT NULL AND widerruf_gemeldet_at IS NULL \
         AND (org_id = ? OR fremde_org_kennung = ?)",
    )
    .bind(kopplung_id)
    .bind(org_id)
    .bind(fremde_org_kennung)
    .execute(&mut *conn)
    .await?;
    let id = sqlx::query_scalar(
        "INSERT INTO instanz_kopplung_org (kopplung_id, org_id, fremde_org_kennung, \
         fremde_org_name, angelegt_von, bestaetigt_at) \
         VALUES (?, ?, ?, ?, ?, CASE WHEN ? THEN datetime('now') END) RETURNING id",
    )
    .bind(kopplung_id)
    .bind(org_id)
    .bind(fremde_org_kennung)
    .bind(fremde_org_name)
    .bind(von)
    .bind(bestaetigt)
    .fetch_one(&mut *conn)
    .await?;
    // Vorhandene Akten der Org gehen an diese Kopplung (LLH-1491).
    crate::instanz::fuehrung::repo::renew_stand_der_org(conn, org_id).await?;
    Ok(id)
}

/// Hat die Kopplung noch Platz für eine Zuordnung? Eine Meldung nennt jede aktive Zuordnung und
/// trägt höchstens [`ORGS_MAX`](super::melden::ORGS_MAX) Orgs; mit mehr würde sie dauerhaft
/// abgelehnt (LLH-2019). Kürzen geht nicht: Die erreichte Seite ließe eine nie genannte Zuordnung
/// verfallen (`discard_angebahnte`). `Some` ist die Abweisung (409, wie „schon gekoppelt“).
pub async fn check_org_platz(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
) -> Result<Option<AppError>, AppError> {
    let max = super::melden::ORGS_MAX;
    let aktiv: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM instanz_kopplung_org WHERE kopplung_id = ? AND widerrufen_at IS NULL",
    )
    .bind(kopplung_id)
    .fetch_one(&mut *conn)
    .await?;
    Ok((aktiv >= max as i64).then(|| {
        AppError::Conflict(format!(
            "Mit dieser Instanz sind schon {max} Organisationen gekoppelt, mehr trägt eine \
             Kopplung nicht. Erst eine Zuordnung widerrufen."
        ))
    }))
}

/// Erreichte Seite: das Gegenüber hat die Zuordnung gemeldet.
pub async fn confirm_org(conn: &mut SqliteConnection, org_zeile_id: i64) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE instanz_kopplung_org SET bestaetigt_at = datetime('now') \
         WHERE id = ? AND bestaetigt_at IS NULL",
    )
    .bind(org_zeile_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Alle Org-Zuordnungen einer Kopplung, die noch gelten.
pub async fn list_orgs_aktiv(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
) -> Result<Vec<OrgZeile>, AppError> {
    Ok(sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {ORG_SPALTEN} FROM instanz_kopplung_org \
         WHERE kopplung_id = ? AND widerrufen_at IS NULL ORDER BY id"
    )))
    .bind(kopplung_id)
    .fetch_all(&mut *conn)
    .await?)
}

/// Org-Zuordnungen, die hier widerrufen wurden und deren Widerruf das Gegenüber noch nicht
/// signiert erhalten hat.
pub async fn list_orgs_widerruf_offen(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
) -> Result<Vec<OrgZeile>, AppError> {
    Ok(sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {ORG_SPALTEN} FROM instanz_kopplung_org WHERE kopplung_id = ? \
         AND widerrufen_at IS NOT NULL AND widerruf_gemeldet_at IS NULL ORDER BY id"
    )))
    .bind(kopplung_id)
    .fetch_all(&mut *conn)
    .await?)
}

/// Setzt den Zustand einer Kopplung danach, ob noch eine Org-Zuordnung gilt: ohne gültige wird
/// eine angebahnte oder aktive Kopplung `ohne` (`widerrufen` oder `vom_gegenueber_widerrufen`).
/// Ein schon gesetzter Widerruf bleibt, wie er ist: wer zuerst widerrufen hat, steht fest.
pub async fn update_zustand_nach_orgs(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    ohne: InstanzKopplungZustand,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE instanz_kopplung SET zustand = ? WHERE id = ? \
         AND zustand IN ('angebahnt', 'aktiv') AND NOT EXISTS \
         (SELECT 1 FROM instanz_kopplung_org WHERE kopplung_id = ? AND widerrufen_at IS NULL)",
    )
    .bind(ohne.as_str())
    .bind(kopplung_id)
    .bind(kopplung_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Ist die Kopplung aktiv und gilt noch mindestens eine ihrer Org-Zuordnungen? Davon hängt ab, ob
/// eine Meldung die Führung austauscht (LLH-2182, INST-04).
pub async fn is_aktiv_mit_zuordnung(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
) -> Result<bool, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM instanz_kopplung k \
         JOIN instanz_kopplung_org o ON o.kopplung_id = k.id \
         WHERE k.id = ? AND k.zustand = 'aktiv' AND o.widerrufen_at IS NULL)",
    )
    .bind(kopplung_id)
    .fetch_one(&mut *conn)
    .await?)
}

/// Widerruft eine Org-Zuordnung (`von = None`: durch das Gegenüber). `None`, wenn sie schon
/// widerrufen war; sonst die Einsätze, deren Führung der Widerruf geändert hat (LLH-1491). Ihren
/// Kopf meldet der Aufrufer nach dem Commit.
pub async fn org_widerrufen(
    conn: &mut SqliteConnection,
    org_zeile_id: i64,
    von: Option<i64>,
    jetzt: &str,
    gemeldet: bool,
) -> Result<Option<Vec<i64>>, AppError> {
    let n = sqlx::query(
        "UPDATE instanz_kopplung_org SET widerrufen_at = ?, widerrufen_von = ?, \
         widerruf_gemeldet_at = CASE WHEN ? THEN ? ELSE NULL END \
         WHERE id = ? AND widerrufen_at IS NULL",
    )
    .bind(jetzt)
    .bind(von)
    .bind(gemeldet)
    .bind(jetzt)
    .bind(org_zeile_id)
    .execute(&mut *conn)
    .await?
    .rows_affected();
    if n != 1 {
        return Ok(None);
    }
    {
        crate::auth::unterschrift::repo::fremde_der_zuordnung_widerrufen(conn, org_zeile_id, jetzt)
            .await?;
        // Übernommene Stammdaten gehören danach der Instanz (LLH-1493, design.md D3).
        crate::instanz::stammdaten::herkunft::delete_fuer_zuordnung(conn, org_zeile_id).await?;
        crate::instanz::stammdaten::konflikt::delete_fuer_zuordnung(conn, org_zeile_id).await?;
        // Der Abgleich ihrer Einsätze endet; Spiegel bleiben lesbar (LLH-1492, D14).
        crate::instanz::spiegel::beende_fuer_zuordnung(conn, org_zeile_id, jetzt).await?;
        // Einsätze, die das Gegenüber führte, holt diese Instanz zurück (LLH-1491). Über eine
        // Direktkopplung nicht: das wäre eine Notübernahme gegen die Gegenstelle vor Ort, und
        // beide ELW führten danach denselben Einsatz (LLH-1497, Spec `instanz-fuehrung`, „Über
        // eine Direktkopplung wechselt die Führung nicht“). Der Spiegel bleibt lesbar stehen.
        // Der Org-Schlüssel wie in `fuehrung::repo::list_orgs_der_kopplung`: an einem Hub die
        // Kennung der Org dort, sonst die eigene Kennung mit der Org-ID.
        let (org_id, gegenueber, art, org_schluessel): (i64, String, String, String) =
            sqlx::query_as(
                "SELECT o.org_id, k.gegenueber_kennung, k.art, \
                 CASE WHEN k.richtung = 'meldet_sich' THEN o.fremde_org_kennung \
                 ELSE (SELECT kennung FROM instanz_identitaet) || '/' || o.org_id END \
                 FROM instanz_kopplung_org o \
             JOIN instanz_kopplung k ON k.id = o.kopplung_id WHERE o.id = ?",
            )
            .bind(org_zeile_id)
            .fetch_one(&mut *conn)
            .await?;
        // Eine unbekannte Art gilt wie `KopplungZeile::art` als die engere: vor Ort.
        let art =
            super::InstanzKopplungArt::parse(&art).unwrap_or(super::InstanzKopplungArt::VorOrt);
        if !art.traegt(super::Fluss::Fuehrungswechsel) {
            return Ok(Some(Vec::new()));
        }
        Ok(Some(
            crate::instanz::fuehrung::repo::release_nach_widerruf(
                conn,
                org_id,
                &org_schluessel,
                &gegenueber,
            )
            .await?,
        ))
    }
}

pub async fn mark_widerruf_gemeldet(
    conn: &mut SqliteConnection,
    org_zeile_ids: &[i64],
    jetzt: &str,
) -> Result<(), AppError> {
    for id in org_zeile_ids {
        sqlx::query("UPDATE instanz_kopplung_org SET widerruf_gemeldet_at = ? WHERE id = ?")
            .bind(jetzt)
            .bind(id)
            .execute(&mut *conn)
            .await?;
    }
    Ok(())
}

/// Hält fest, was eine Meldung des Gegenübers (erreichte Seite) oder eine Antwort darauf
/// (meldende Seite) über es verrät, und macht eine angebahnte Kopplung aktiv.
pub async fn mark_gesehen(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    softwarestand: &str,
    protokoll: u32,
    uhr_abweichung_s: Option<i64>,
    jetzt: &str,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE instanz_kopplung SET zuletzt_gesehen_at = ?, gegenueber_softwarestand = ?, \
         gegenueber_protokoll = ?, uhr_abweichung_s = COALESCE(?, uhr_abweichung_s), \
         zustand = CASE WHEN zustand = 'angebahnt' THEN 'aktiv' ELSE zustand END, \
         angebahnt_at = NULL WHERE id = ?",
    )
    .bind(jetzt)
    .bind(softwarestand)
    .bind(i64::from(protokoll))
    .bind(uhr_abweichung_s)
    .bind(kopplung_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Beide Seiten: der ML-DSA-65-Schlüssel des Gegenübers aus seiner Meldung bzw. Meldeantwort
/// (LLH-2653, ADR-0191). Gespeichert wird nur der erste: Ein anderer unter bestehender Kopplung
/// gilt nicht (einen neuen Schlüssel bringt nur das Neukoppeln, das ihn mit dem Ed25519-Schlüssel
/// zurücksetzt). Ein unlesbarer wird übergangen. Liefert, ob er neu gespeichert wurde.
pub async fn save_schluessel_pq(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    schluessel_pq: Option<&str>,
) -> Result<bool, AppError> {
    let Some(text) = schluessel_pq.filter(|t| super::hybrid::parse_oeffentlich(t).is_some()) else {
        return Ok(false);
    };
    let n = sqlx::query(
        "UPDATE instanz_kopplung SET gegenueber_schluessel_pq = ? \
         WHERE id = ? AND gegenueber_schluessel_pq IS NULL",
    )
    .bind(text)
    .bind(kopplung_id)
    .execute(&mut *conn)
    .await?
    .rows_affected();
    if n == 0 {
        let gespeichert: Option<String> = sqlx::query_scalar(
            "SELECT gegenueber_schluessel_pq FROM instanz_kopplung WHERE id = ?",
        )
        .bind(kopplung_id)
        .fetch_optional(&mut *conn)
        .await?
        .flatten();
        if gespeichert.as_deref().is_some_and(|g| g != text) {
            tracing::warn!(
                kopplung = kopplung_id,
                "Gegenüber nennt einen anderen ML-DSA-Schlüssel; der gespeicherte gilt weiter"
            );
        }
    }
    Ok(n > 0)
}

/// Meldende Seite: die Fähigkeiten des Gegenübers aus seiner Meldeantwort (LLH-1495, D4;
/// `rolle_mitarbeit` LLH-1817, design.md D7; `ios_push` LLH-2040; Sperre am Relais LLH-2074).
pub async fn save_faehigkeiten(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    hinweise: bool,
    web_push: bool,
    ios_push: bool,
    ios_push_gesperrt_seit: Option<&str>,
    rolle_mitarbeit: bool,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE instanz_kopplung SET gegenueber_hinweise = ?, gegenueber_web_push = ?, \
         gegenueber_ios_push = ?, gegenueber_ios_push_gesperrt_seit = ? WHERE id = ?",
    )
    .bind(hinweise)
    .bind(web_push)
    .bind(ios_push)
    .bind(ios_push_gesperrt_seit)
    .bind(kopplung_id)
    .execute(&mut *conn)
    .await?;
    save_rolle_mitarbeit(conn, kopplung_id, rolle_mitarbeit).await
}

/// Die Fähigkeit `rolle_mitarbeit` des Gegenübers, frisch aus der DB (LLH-1817, design.md D7).
/// Liefern und Übernehmen lesen sie hier statt aus einer geladenen [`KopplungZeile`]: Ein
/// Austausch, der die Zeile vor dem Wechsel geladen hat, verbrauchte sonst die einmalige
/// Nachlieferung mit dem alten Wert.
pub async fn load_gegenueber_rolle_mitarbeit(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
) -> Result<bool, AppError> {
    Ok(
        sqlx::query_scalar("SELECT gegenueber_rolle_mitarbeit FROM instanz_kopplung WHERE id = ?")
            .bind(kopplung_id)
            .fetch_optional(&mut *conn)
            .await?
            .unwrap_or(false),
    )
}

/// Ob das Gegenüber die Einsatzrolle `mitarbeit` kennt (LLH-1817, design.md D7); die erreichte
/// Seite ruft das mit der Anfrage, die meldende über [`save_faehigkeiten`] mit der Antwort. Lernt
/// die Kopplung die Fähigkeit neu (0 → 1), gehen die Mitarbeiten, die das Gegenüber bisher als
/// `beobachter` bekam, einmal neu hinaus (`spiegel::liefern::resend_mitarbeit`). Der
/// Wechsel steht in der Bedingung des UPDATE: eine weitere Meldung mit 1 ändert keine Zeile und
/// liefert nichts nach. Beim selben Wechsel setzt `spiegel::nachtrag` die Grenze als Führer und
/// merkt als Spiegel die festgehaltenen Mitarbeiten zum Nachtragen vor (LLH-2007).
pub async fn save_rolle_mitarbeit(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    rolle_mitarbeit: bool,
) -> Result<(), AppError> {
    let geaendert = sqlx::query(
        "UPDATE instanz_kopplung SET gegenueber_rolle_mitarbeit = ? \
         WHERE id = ? AND gegenueber_rolle_mitarbeit IS NOT ?",
    )
    .bind(rolle_mitarbeit)
    .bind(kopplung_id)
    .bind(rolle_mitarbeit)
    .execute(&mut *conn)
    .await?
    .rows_affected();
    if rolle_mitarbeit && geaendert > 0 {
        super::spiegel::liefern::resend_mitarbeit(conn, kopplung_id).await?;
        // Als Führer: ab hier zählt eine Bearbeitung als bewusste Wahl. Als Spiegel: was gegen
        // den älteren Führer festgehalten wurde, geht ihm einmal nach (LLH-2007).
        super::spiegel::nachtrag::save_grenze(conn, kopplung_id).await?;
        super::spiegel::nachtrag::queue_nachtraege(conn, kopplung_id).await?;
    }
    Ok(())
}

/// Die Fähigkeit `rollen_rechte` des Gegenübers (Spalte `gegenueber_rollen_rechte`, Migration
/// 0440; LLH-2282, Entwurf §7), frisch aus der DB wie [`load_gegenueber_rolle_mitarbeit`].
/// Liefern, Übernehmen und der Führungswechsel lesen sie hier.
pub async fn load_gegenueber_rollen_rechte(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
) -> Result<bool, AppError> {
    Ok(
        sqlx::query_scalar("SELECT gegenueber_rollen_rechte FROM instanz_kopplung WHERE id = ?")
            .bind(kopplung_id)
            .fetch_optional(&mut *conn)
            .await?
            .unwrap_or(false),
    )
}

/// Ob das Gegenüber eigene Einsatzrollen kennt (LLH-2282, Entwurf §7); die erreichte Seite ruft
/// das mit der Anfrage, die meldende mit der Antwort. Muster [`save_rolle_mitarbeit`]: Lernt die
/// Kopplung die Fähigkeit neu (0 → 1), gehen die Mitgliedschaften mit eigener Rolle, die das
/// Gegenüber bisher ohne ihre Rechte bekam, einmal neu hinaus
/// (`spiegel::liefern::resend_rollen_rechte`). Der Wechsel steht in der Bedingung des UPDATE.
pub async fn save_rollen_rechte(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    rollen_rechte: bool,
) -> Result<(), AppError> {
    let geaendert = sqlx::query(
        "UPDATE instanz_kopplung SET gegenueber_rollen_rechte = ? \
         WHERE id = ? AND gegenueber_rollen_rechte IS NOT ?",
    )
    .bind(rollen_rechte)
    .bind(kopplung_id)
    .bind(rollen_rechte)
    .execute(&mut *conn)
    .await?
    .rows_affected();
    if rollen_rechte && geaendert > 0 {
        super::spiegel::liefern::resend_rollen_rechte(conn, kopplung_id).await?;
    }
    Ok(())
}

/// Die Fähigkeit `rollen_lesen` des Gegenübers (Spalte `gegenueber_rollen_lesen`, Migration
/// 0444; LLH-2526, Entwurf §5), frisch aus der DB wie [`load_gegenueber_rollen_rechte`].
pub async fn load_gegenueber_rollen_lesen(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
) -> Result<bool, AppError> {
    Ok(
        sqlx::query_scalar("SELECT gegenueber_rollen_lesen FROM instanz_kopplung WHERE id = ?")
            .bind(kopplung_id)
            .fetch_optional(&mut *conn)
            .await?
            .unwrap_or(false),
    )
}

/// Ob das Gegenüber abwählbares Lesen je Modul kennt (LLH-2526, Entwurf §5); aufgerufen wie
/// [`save_rollen_rechte`]. Ändert sich die Fähigkeit, in **beide** Richtungen, gehen die
/// Mitgliedschaften mit eigener Rolle einmal neu hinaus
/// (`spiegel::liefern::resend_rollen_rechte`): Eine, die nicht alle Module liest, geht einem
/// Gegenüber ohne die Fähigkeit als Löschung zu und einem mit ihr wieder als Zeile.
pub async fn save_rollen_lesen(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    rollen_lesen: bool,
) -> Result<(), AppError> {
    let geaendert = sqlx::query(
        "UPDATE instanz_kopplung SET gegenueber_rollen_lesen = ? \
         WHERE id = ? AND gegenueber_rollen_lesen IS NOT ?",
    )
    .bind(rollen_lesen)
    .bind(kopplung_id)
    .bind(rollen_lesen)
    .execute(&mut *conn)
    .await?
    .rows_affected();
    if geaendert > 0 {
        super::spiegel::liefern::resend_rollen_rechte(conn, kopplung_id).await?;
    }
    Ok(())
}

/// Erreichte Seite: ob das ELW die Fähigkeit `helfer_vermittlung` nennt (LLH-2392). Eine
/// Änderung zieht nichts nach; die Vermittlung liest den Wert, wenn sie ihn braucht.
pub async fn save_helfer_vermittlung(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    an: bool,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE instanz_kopplung SET gegenueber_helfer_vermittlung = ? \
         WHERE id = ? AND gegenueber_helfer_vermittlung IS NOT ?",
    )
    .bind(an)
    .bind(kopplung_id)
    .bind(an)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Erreichte Seite: ob das ELW die Fähigkeit `helfer_sichtung` nennt (LLH-2450, ADR-0184).
pub async fn save_helfer_sichtung(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    an: bool,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE instanz_kopplung SET gegenueber_helfer_sichtung = ? \
         WHERE id = ? AND gegenueber_helfer_sichtung IS NOT ?",
    )
    .bind(an)
    .bind(kopplung_id)
    .bind(an)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Beide Seiten: Schalterstand der Führung je Einsatz beim Gegenüber aus seiner Meldung bzw.
/// Meldeantwort (LLH-2487). `None` (ein älterer Stand nennt ihn nicht) schreibt „unbekannt“.
pub async fn save_gegenueber_fuehrung(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    an: Option<bool>,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE instanz_kopplung SET gegenueber_fuehrung_an = ? \
         WHERE id = ? AND gegenueber_fuehrung_an IS NOT ?",
    )
    .bind(an)
    .bind(kopplung_id)
    .bind(an)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Meldende Seite: Zahl offener Einsatzvorschläge, die der Hub für diese Zuordnung nannte
/// (LLH-1679, ADR-0202). `None` (ein älterer Hub) schreibt „unbekannt“. Ob sich die Zahl
/// geändert hat (dann meldet der Aufrufer sie live).
pub async fn save_hub_vorschlaege(
    conn: &mut SqliteConnection,
    kopplung_org_id: i64,
    offen: Option<i64>,
) -> Result<bool, AppError> {
    let offen = offen.map(|n| n.max(0));
    Ok(sqlx::query(
        "UPDATE instanz_kopplung_org SET hub_vorschlaege_offen = ? \
         WHERE id = ? AND hub_vorschlaege_offen IS NOT ?",
    )
    .bind(offen)
    .bind(kopplung_org_id)
    .bind(offen)
    .execute(&mut *conn)
    .await?
    .rows_affected()
        > 0)
}

/// Meldende Seite: Ergebnis eines Meldeversuchs. Bei Erfolg (`fehler = None`) beginnt der Abstand
/// wieder von vorn, sonst verdoppelt er sich bis zur Obergrenze (design.md D4).
pub async fn save_meldeversuch(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    fehler: Option<&str>,
    naechste_meldung_at: &str,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE instanz_kopplung SET letzter_fehler = ?, \
         fehlversuche = CASE WHEN ? IS NULL THEN 0 ELSE fehlversuche + 1 END, \
         naechste_meldung_at = ? WHERE id = ?",
    )
    .bind(fehler)
    .bind(fehler)
    .bind(naechste_meldung_at)
    .bind(kopplung_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Grund eines gescheiterten Neuauflösens (LLH-2181): nur der Text, Fehlversuche und nächste
/// Meldung hat der Meldelauf schon gesetzt. Nur, solange die Kopplung noch so steht wie beim Start
/// des Jobs (`kopplung`: Adresse und Schlüssel) und seither keine Meldung durchkam
/// (`fehlversuche > 0`); sonst überschriebe ein veralteter Job ein neues Einlösen (LLH-2235).
pub async fn save_letzter_fehler(
    conn: &mut SqliteConnection,
    kopplung: &KopplungZeile,
    fehler: &str,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE instanz_kopplung SET letzter_fehler = ? \
         WHERE id = ? AND fehlversuche > 0 AND gegenueber_adresse IS ? \
         AND gegenueber_schluessel = ?",
    )
    .bind(fehler)
    .bind(kopplung.id)
    .bind(kopplung.gegenueber_adresse.as_deref())
    .bind(&kopplung.gegenueber_schluessel)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Meldende Seite: die Kopplungen, die sich jetzt melden sollen. Das sind die aktiven und die,
/// deren eigener Widerruf noch nicht zugestellt ist (design.md D9): Ihre Meldung trägt nur noch
/// den Widerruf und wird nachgestellt, bis die Gegenseite sie signiert quittiert.
pub async fn list_faellige_meldungen(
    pool: &SqlitePool,
    jetzt: &str,
) -> Result<Vec<KopplungZeile>, AppError> {
    Ok(sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {KOPPLUNG_SPALTEN} FROM instanz_kopplung k \
         WHERE richtung = 'meldet_sich' \
         AND (zustand = 'aktiv' OR (zustand <> 'angebahnt' AND EXISTS ( \
             SELECT 1 FROM instanz_kopplung_org o WHERE o.kopplung_id = k.id \
             AND o.widerrufen_at IS NOT NULL AND o.widerruf_gemeldet_at IS NULL))) \
         AND (naechste_meldung_at IS NULL OR naechste_meldung_at <= ?) ORDER BY id"
    )))
    .bind(jetzt)
    .fetch_all(pool)
    .await?)
}

/// Aktive Kopplungen, in denen diese Instanz erreichte Seite ist (Neustempeln nach einem
/// Rückschritt des Zählers, LLH-1708).
pub async fn list_erreicht_aktiv(
    conn: &mut SqliteConnection,
) -> Result<Vec<KopplungZeile>, AppError> {
    Ok(sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {KOPPLUNG_SPALTEN} FROM instanz_kopplung \
         WHERE richtung = 'wird_gemeldet' AND zustand = 'aktiv' ORDER BY id"
    )))
    .fetch_all(&mut *conn)
    .await?)
}

/// Meldet sich bei dieser Instanz eine andere, angebahnt oder aktiv, für irgendeine Org? Dann ist
/// sie erreichte Seite (ein Hub), und ein privater Archiv-Schlüssel hat hier nichts zu suchen
/// (LLH-1711, design.md D3). Die Org-Zuordnungen eingespielter Archivblöcke stehen immer auf
/// `widerrufen` und zählen nicht. Eine Direktkopplung vor Ort zählt auch nicht (LLH-1888): sie
/// macht die ausstellende Seite nicht zum Hub. Ausgenommen ist nur `vor_ort`, damit eine künftige
/// Art erst einmal sperrt (Change `r3r7ul21-archiv-direktkopplung-kein-hub`, design.md D1).
pub async fn wird_erreicht(pool: &SqlitePool) -> Result<bool, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM instanz_kopplung WHERE richtung = 'wird_gemeldet' \
         AND zustand IN ('angebahnt', 'aktiv') AND art <> 'vor_ort')",
    )
    .fetch_one(pool)
    .await?)
}

/// Aktive Kopplungen, in denen diese Instanz sich meldet (Abgleich der Einsätze, LLH-1492).
pub async fn list_meldend_aktiv(pool: &SqlitePool) -> Result<Vec<KopplungZeile>, AppError> {
    Ok(sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {KOPPLUNG_SPALTEN} FROM instanz_kopplung \
         WHERE richtung = 'meldet_sich' AND zustand = 'aktiv' ORDER BY id"
    )))
    .fetch_all(pool)
    .await?)
}

// ── Stammdaten (LLH-1493) ────────────────────────────────────────────────────────────────────

/// Meldende Seite: was diese Instanz empfangen kann, hat sich geändert (Update,
/// Plattenbestätigung) — die Nachlieferung beginnt bei 0 (design.md D2).
pub async fn save_stammdaten_kennzeichen(
    conn: &mut SqliteConnection,
    org_zeile_id: i64,
    kennzeichen: &str,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE instanz_kopplung_org SET stammdaten_arten = ?, stammdaten_stand = 0 \
         WHERE id = ? AND stammdaten_arten IS NOT ?",
    )
    .bind(kennzeichen)
    .bind(org_zeile_id)
    .bind(kennzeichen)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Meldende Seite: Stände der Schlüssel und Stammdaten einer Org-Zuordnung, wie sie jetzt sind.
pub async fn load_staende(
    conn: &mut SqliteConnection,
    org_zeile_id: i64,
) -> Result<(i64, i64), AppError> {
    Ok(sqlx::query_as(
        "SELECT unterschrift_stand, stammdaten_stand FROM instanz_kopplung_org WHERE id = ?",
    )
    .bind(org_zeile_id)
    .fetch_one(&mut *conn)
    .await?)
}

/// Meldende Seite: übernommener Stand, nur vorwärts und nur, wenn er noch der gemeldete ist. Hat
/// „Erneut abgleichen“ ihn inzwischen auf 0 gesetzt, bleibt es dabei.
pub async fn save_stammdaten_stand(
    conn: &mut SqliteConnection,
    org_zeile_id: i64,
    gemeldet: i64,
    bis: i64,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE instanz_kopplung_org SET stammdaten_stand = ? \
         WHERE id = ? AND stammdaten_stand = ? AND ? > stammdaten_stand",
    )
    .bind(bis)
    .bind(org_zeile_id)
    .bind(gemeldet)
    .bind(bis)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Höchstzahl gemerkter Hinweise je Org-Zuordnung (die jüngsten bleiben).
pub const STAMMDATEN_HINWEISE_MAX: usize = 20;

/// Meldende Seite: hängt Hinweise an (ohne Doppel). Sie bleiben, bis „Erneut abgleichen“ sie
/// leert, weil die betroffene Zeile erst dann wieder kommt.
pub async fn add_stammdaten_hinweise(
    conn: &mut SqliteConnection,
    org_zeile_id: i64,
    hinweise: &[String],
) -> Result<(), AppError> {
    if hinweise.is_empty() {
        return Ok(());
    }
    let alt: Option<String> =
        sqlx::query_scalar("SELECT stammdaten_hinweis FROM instanz_kopplung_org WHERE id = ?")
            .bind(org_zeile_id)
            .fetch_optional(&mut *conn)
            .await?
            .flatten();
    let mut zeilen: Vec<String> = alt
        .as_deref()
        .unwrap_or_default()
        .lines()
        .map(str::to_string)
        .collect();
    for h in hinweise {
        if !zeilen.contains(h) {
            zeilen.push(h.clone());
        }
    }
    let ueberzaehlig = zeilen.len().saturating_sub(STAMMDATEN_HINWEISE_MAX);
    zeilen.drain(..ueberzaehlig);
    sqlx::query("UPDATE instanz_kopplung_org SET stammdaten_hinweis = ? WHERE id = ?")
        .bind(zeilen.join("\n"))
        .bind(org_zeile_id)
        .execute(&mut *conn)
        .await?;
    Ok(())
}

/// Meldende Seite, „Erneut abgleichen“: Stand auf 0, Hinweise und Kontokonflikte leer; der
/// Abgleich findet die Konflikte, die noch bestehen, neu (LLH-2489).
pub async fn reset_stammdaten(pool: &SqlitePool, org_zeile_id: i64) -> Result<(), AppError> {
    let mut tx = pool.begin().await?;
    sqlx::query(
        "UPDATE instanz_kopplung_org SET stammdaten_stand = 0, stammdaten_hinweis = NULL \
         WHERE id = ?",
    )
    .bind(org_zeile_id)
    .execute(&mut *tx)
    .await?;
    crate::instanz::stammdaten::konflikt::delete_fuer_zuordnung(&mut tx, org_zeile_id).await?;
    tx.commit().await?;
    Ok(())
}

/// Erreichte Seite: age-Empfänger und Plattenbestätigung aus der letzten Meldung (D6).
pub async fn save_gegenueber_empfang(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    age: Option<&str>,
    datentraeger_verschluesselt: bool,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE instanz_kopplung SET gegenueber_age_empfaenger = ?, \
         gegenueber_datentraeger_verschluesselt = ? WHERE id = ?",
    )
    .bind(age)
    .bind(datentraeger_verschluesselt)
    .bind(kopplung_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Ausstellende Seite: Kopplungen, die länger als `minuten` auf ihre erste Meldung warten, werden
/// verworfen (design.md D2). Ihre Org-Zuordnungen gelten danach als widerrufen.
pub async fn discard_angebahnte(pool: &SqlitePool, grenze: &str) -> Result<u64, AppError> {
    let mut tx = pool.begin().await?;
    let ids: Vec<i64> = sqlx::query_scalar(
        "SELECT id FROM instanz_kopplung WHERE zustand = 'angebahnt' AND angebahnt_at <= ?",
    )
    .bind(grenze)
    .fetch_all(&mut *tx)
    .await?;
    for id in &ids {
        sqlx::query(
            "UPDATE instanz_kopplung_org SET widerrufen_at = ?, widerruf_gemeldet_at = ? \
             WHERE kopplung_id = ? AND widerrufen_at IS NULL",
        )
        .bind(grenze)
        .bind(grenze)
        .bind(id)
        .execute(&mut *tx)
        .await?;
        sqlx::query(
            "UPDATE instanz_kopplung SET zustand = 'widerrufen', angebahnt_at = NULL WHERE id = ?",
        )
        .bind(id)
        .execute(&mut *tx)
        .await?;
    }
    // Org-Zuordnungen, die das Gegenüber nie gemeldet hat (etwa eine zweite Org, deren Antwort
    // beim Einlösen verworfen wurde), verfallen ebenso.
    let verwaist: Vec<(i64, i64)> = sqlx::query_as(
        "SELECT id, kopplung_id FROM instanz_kopplung_org \
         WHERE widerrufen_at IS NULL AND bestaetigt_at IS NULL AND angelegt_at <= ?",
    )
    .bind(grenze)
    .fetch_all(&mut *tx)
    .await?;
    for (org_id, kopplung_id) in &verwaist {
        org_widerrufen(&mut *tx, *org_id, None, grenze, true).await?;
        update_zustand_nach_orgs(&mut *tx, *kopplung_id, InstanzKopplungZustand::Widerrufen)
            .await?;
    }
    tx.commit().await?;
    Ok((ids.len() + verwaist.len()) as u64)
}

/// Der Hinweis an einer Kopplung, falls einer steht.
pub async fn load_hinweis(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
) -> Result<Option<String>, AppError> {
    Ok(
        sqlx::query_scalar::<_, Option<String>>(
            "SELECT hinweis FROM instanz_kopplung WHERE id = ?",
        )
        .bind(kopplung_id)
        .fetch_optional(&mut *conn)
        .await?
        .flatten(),
    )
}

/// Setzt einen bleibenden Hinweis an der Kopplung.
pub async fn set_hinweis(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    hinweis: &str,
) -> Result<(), AppError> {
    sqlx::query("UPDATE instanz_kopplung SET hinweis = ? WHERE id = ?")
        .bind(hinweis)
        .bind(kopplung_id)
        .execute(&mut *conn)
        .await?;
    Ok(())
}

/// Alle Org-Zuordnungen einer Kopplung, auch widerrufene, jüngste zuletzt.
pub async fn list_orgs(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
) -> Result<Vec<OrgZeile>, AppError> {
    Ok(sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {ORG_SPALTEN} FROM instanz_kopplung_org WHERE kopplung_id = ? ORDER BY id"
    )))
    .bind(kopplung_id)
    .fetch_all(&mut *conn)
    .await?)
}

// ── Wiederholschutz ──────────────────────────────────────────────────────────────────────────

/// Merkt sich eine `jti`; `false`, wenn sie von diesem Absender schon kam.
pub async fn remember_jti(
    pool: &SqlitePool,
    absender: &str,
    jti: &str,
    bis: &str,
) -> Result<bool, AppError> {
    let n = sqlx::query("INSERT OR IGNORE INTO instanz_jti (absender, jti, bis) VALUES (?, ?, ?)")
        .bind(absender)
        .bind(jti)
        .bind(bis)
        .execute(pool)
        .await?
        .rows_affected();
    Ok(n == 1)
}

/// Räumt abgelaufene `jti` und Codes (Purge-Lauf).
pub async fn purge(pool: &SqlitePool, jetzt: &str) -> Result<(), sqlx::Error> {
    sqlx::query("DELETE FROM instanz_jti WHERE bis < ?")
        .bind(jetzt)
        .execute(pool)
        .await?;
    sqlx::query("DELETE FROM instanz_kopplungscode WHERE laeuft_ab_at < ?")
        .bind(jetzt)
        .execute(pool)
        .await?;
    Ok(())
}

// ── Anzeige ──────────────────────────────────────────────────────────────────────────────────

crate::wire_enum::wire_enum! {
    /// Wie weit die Protokollversionen auseinanderliegen, für die Anzeige (design.md D5).
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum InstanzProtokoll {
        /// Noch keine Meldung oder Abstand höchstens eins.
        Passt => "passt",
        /// Diese Instanz ist zu alt.
        UpdateHier => "update_hier",
        /// Das Gegenüber ist zu alt.
        UpdateGegenueber => "update_gegenueber",
    }
}

/// Eine Kopplung, wie die Admin-Seite sie zeigt: aus Sicht einer Org.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct InstanzKopplungAnzeige {
    pub id: i64,
    pub gegenueber_name: String,
    pub gegenueber_kennung: String,
    pub gegenueber_fingerabdruck: String,
    pub richtung: InstanzKopplungRichtung,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gegenueber_adresse: Option<String>,
    pub zustand: InstanzKopplungZustand,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub zuletzt_gesehen_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gegenueber_softwarestand: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gegenueber_protokoll: Option<i64>,
    pub protokoll: InstanzProtokoll,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub letzter_fehler: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hinweis: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub uhr_abweichung_s: Option<i64>,
    /// Die Org-Zuordnung der eigenen Org (die jüngste).
    pub org: InstanzOrgZuordnung,
    /// Vom Gegenüber nachgelieferte Unterschriftsschlüssel, die hier auf Bestätigung warten
    /// (LLH-1605).
    pub wartende_schluessel: i64,
    /// Die eigene Org verteilt ihre Schlüssel an diese Kopplung, hat aber keinen gültigen mehr
    /// (etwa nach dem Deaktivieren des letzten Halters): die Kopplung muss neu aufgebaut werden.
    pub ohne_gueltigen_schluessel: bool,
    /// Abgleich der Einsätze (LLH-1492, Spec `einsatz-spiegel`, „Die Seite Instanzkopplung zeigt
    /// den Abgleich“).
    pub spiegel: InstanzSpiegelStand,
    /// Art der Kopplung (LLH-1497).
    pub art: InstanzKopplungArt,
    /// Zustand des beglaubigten TLS-Zertifikats, nur an einer Direktkopplung (design.md D3).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub zertifikat: Option<InstanzZertifikatZustand>,
    /// Meldende Seite: das Push-Relais sperrt das Gegenüber seit (UTC, LLH-2074); iOS-Push an
    /// Konten vom Hub kommt nicht an. Fehlt ohne Sperre und an der erreichten Seite.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gegenueber_ios_push_gesperrt_seit: Option<String>,
    /// Schalterstand der Führung je Einsatz beim Gegenüber aus seiner letzten Meldung (LLH-2487).
    /// Fehlt = unbekannt: ein älterer Stand nennt ihn nicht, oder es kam noch keine Meldung.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gegenueber_fuehrung_an: Option<bool>,
}

crate::wire_enum::wire_enum! {
    /// Zustand des beglaubigten Zertifikats einer Direktkopplung (LLH-1497, design.md D3).
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum InstanzZertifikatZustand {
        /// Meldende Seite: gespeichert und zuletzt passend; erreichte Seite: das Gegenüber nennt
        /// das aktuelle eigene Zertifikat.
        Bestaetigt => "bestaetigt",
        /// Meldende Seite: das gezeigte Zertifikat ist nicht beglaubigt, es geht nichts hinaus.
        PasstNicht => "passt_nicht",
        /// Erreichte Seite: das Gegenüber nennt ein anderes als das aktuelle eigene Zertifikat.
        GegenstelleKenntAelteres => "gegenstelle_kennt_aelteres",
    }
}

/// `letzter_fehler` einer Direktkopplung, deren Gegenstelle ein nicht beglaubigtes Zertifikat
/// zeigt (Spec `instanz-kopplung`, „Ein neues Zertifikat wird vor den Nutzdaten bestätigt“).
pub const ZERTIFIKAT_PASST_NICHT: &str = "Zertifikat passt nicht";

/// Zustand des Zertifikats einer Kopplung für die Anzeige; `eigenes` ist der Fingerabdruck des
/// eigenen TLS-Zertifikats.
pub fn zertifikat_zustand(
    k: &KopplungZeile,
    eigenes: Option<&str>,
) -> Option<InstanzZertifikatZustand> {
    if k.art() != InstanzKopplungArt::VorOrt {
        return None;
    }
    match k.richtung()? {
        InstanzKopplungRichtung::MeldetSich => {
            if k.letzter_fehler.as_deref() == Some(ZERTIFIKAT_PASST_NICHT) {
                Some(InstanzZertifikatZustand::PasstNicht)
            } else {
                k.tls_zertifikat
                    .as_ref()
                    .map(|_| InstanzZertifikatZustand::Bestaetigt)
            }
        }
        InstanzKopplungRichtung::WirdGemeldet => {
            let gemeldet = k.tls_zertifikat_gemeldet.as_deref()?;
            Some(if Some(gemeldet) == eigenes {
                InstanzZertifikatZustand::Bestaetigt
            } else {
                InstanzZertifikatZustand::GegenstelleKenntAelteres
            })
        }
    }
}

/// Abgleich der Einsätze an einer Kopplung.
#[derive(Debug, Clone, Default, Serialize, ToSchema)]
pub struct InstanzSpiegelStand {
    /// Etwa „Gegenüber spiegelt noch nicht (Update nötig).“
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hinweis: Option<String>,
    /// Gelieferte und gespiegelte Einsätze der eigenen Org, jüngste zuerst (höchstens 50).
    #[schema(required)]
    pub einsaetze: Vec<InstanzSpiegelEinsatz>,
}

/// Ein Einsatz im Abgleich einer Kopplung.
#[derive(Debug, Clone, Serialize, sqlx::FromRow, ToSchema)]
pub struct InstanzSpiegelEinsatz {
    pub einsatz_id: i64,
    pub bezeichnung: String,
    /// `true`: diese Instanz spiegelt ihn; `false`: sie führt und liefert ihn.
    pub gespiegelt: bool,
    /// Gespiegelt: übernommener Stand; geliefert: zuletzt bestätigter Stand der Gegenseite.
    pub stand: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub letzter_abgleich_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hinweis: Option<String>,
    pub beendet: bool,
}

/// Lädt den Abgleich der Einsätze einer Org-Zuordnung.
async fn load_spiegel_stand(
    pool: &SqlitePool,
    k: &KopplungZeile,
    o: &OrgZeile,
) -> Result<InstanzSpiegelStand, AppError> {
    load_spiegel_stand_mit(pool, k, o, super::spiegel::kontingent::aktuell()).await
}

/// Wie [`load_spiegel_stand`] mit den Grenzen als Parameter (Tests). Ein erschöpftes Kontingent
/// der Kopplung steht im Hinweis (LLH-2184).
pub(crate) async fn load_spiegel_stand_mit(
    pool: &SqlitePool,
    k: &KopplungZeile,
    o: &OrgZeile,
    kontingent: super::spiegel::kontingent::Kontingent,
) -> Result<InstanzSpiegelStand, AppError> {
    use super::spiegel::kontingent as kt;
    let update = k
        .gegenueber_protokoll
        .filter(|p| *p < i64::from(super::PROTOKOLL_SPIEGEL))
        .map(|_| "Gegenüber spiegelt noch nicht (Update nötig).".to_string());
    let belegt = {
        let mut conn = pool.acquire().await?;
        (
            kt::count_einsaetze(&mut conn, k.id).await?,
            kt::load_bytes_belegt(&mut conn, k.id).await?,
        )
    };
    let voll = kt::build_hinweis(belegt.0, belegt.1, kontingent, &k.gegenueber_name);
    let hinweis = match (update, voll) {
        (Some(a), Some(b)) => Some(format!("{a} {b}")),
        (a, b) => a.or(b),
    };
    let einsaetze: Vec<InstanzSpiegelEinsatz> = sqlx::query_as(
        "SELECT * FROM ( \
           SELECT e.id AS einsatz_id, e.bezeichnung, 1 AS gespiegelt, s.stand, \
                  s.letzter_abgleich_at, s.hinweis, s.beendet_at IS NOT NULL AS beendet \
           FROM einsatz_spiegel s JOIN einsatz e ON e.id = s.einsatz_id \
           WHERE s.kopplung_org_id = ?1 \
           UNION ALL \
           SELECT e.id, e.bezeichnung, 0, COALESCE(z.stand, 0), NULL, NULL, 0 \
           FROM einsatz e LEFT JOIN spiegel_ziel z ON z.einsatz_id = e.id AND z.kopplung_org_id = ?1 \
           WHERE e.org_id = ?2 AND e.spiegel = 0 AND e.kennung IS NOT NULL) \
         ORDER BY einsatz_id DESC LIMIT 50",
    )
    .bind(o.id)
    .bind(o.org_id)
    .fetch_all(pool)
    .await?;
    Ok(InstanzSpiegelStand { hinweis, einsaetze })
}

#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct InstanzOrgZuordnung {
    pub id: i64,
    pub fremde_org_name: String,
    pub fremde_org_kennung: String,
    pub angelegt_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub widerrufen_at: Option<String>,
    /// Stammdaten (LLH-1493). Meldende Seite: übernommener Stand und Hinweise aus der
    /// Übernahme. Erreichte Seite: ob Kontogeheimnisse hinausgehen und an wie viele Konten sie
    /// gingen.
    pub stammdaten: InstanzStammdatenStand,
}

/// Stand der Stammdaten-Verteilung an einer Org-Zuordnung (design.md D9).
#[derive(Debug, Clone, Default, Serialize, ToSchema)]
pub struct InstanzStammdatenStand {
    pub stand: i64,
    pub hinweise: Vec<String>,
    /// Nur erreichte Seite: Geheimnisse gehen hinaus (Empfänger bekannt, Platte bestätigt).
    pub geheimnisse_verteilt: bool,
    /// Nur erreichte Seite: Konten, deren Geheimnisse an diese Kopplung gingen, über alle
    /// Zuordnungen der Org, und dort noch gelten („ELW verloren“ räumt sie).
    pub konten_mit_geheimnis: i64,
    /// Nur meldende Seite: Konten vom Hub, die wegen eines gleichnamigen Kontos hier nicht
    /// ankamen (LLH-2489); der Admin verknüpft oder benennt um.
    pub konto_konflikte: Vec<crate::instanz::stammdaten::konflikt::KontoKonfliktAnzeige>,
}

/// Die Kopplungen, an denen `org_id` beteiligt ist oder war, jüngste Zuordnung je Kopplung.
pub async fn list_fuer_org(
    pool: &SqlitePool,
    org_id: i64,
) -> Result<Vec<InstanzKopplungAnzeige>, AppError> {
    let orgs: Vec<OrgZeile> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {ORG_SPALTEN} FROM instanz_kopplung_org o WHERE org_id = ? AND id = \
         (SELECT MAX(id) FROM instanz_kopplung_org WHERE kopplung_id = o.kopplung_id AND org_id = o.org_id) \
         ORDER BY kopplung_id"
    )))
    .bind(org_id)
    .fetch_all(pool)
    .await?;
    let eigenes_tls = super::identitaet::load_tls_zertifikat(pool).await?;
    let mut aus = Vec::with_capacity(orgs.len());
    for o in orgs {
        let k = load_kopplung(pool, o.kopplung_id).await?;
        let konten: i64 = sqlx::query_scalar(
            "SELECT COUNT(DISTINCT l.benutzer_id) FROM instanz_geheimnis_lieferung l \
             JOIN instanz_kopplung_org z ON z.id = l.kopplung_org_id \
             WHERE z.kopplung_id = ? AND z.org_id = ?",
        )
        .bind(o.kopplung_id)
        .bind(o.org_id)
        .fetch_one(pool)
        .await?;
        let wartende: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM unterschrift_schluessel WHERE kopplung_org_id = ? \
             AND zustand = 'wartet_auf_bestaetigung'",
        )
        .bind(o.id)
        .fetch_one(pool)
        .await?;
        let verteilt = k.richtung() == Some(InstanzKopplungRichtung::WirdGemeldet)
            && o.widerrufen_at.is_none()
            && matches!(
                k.zustand(),
                Some(InstanzKopplungZustand::Angebahnt | InstanzKopplungZustand::Aktiv)
            );
        let ohne_gueltigen = verteilt && {
            let n: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM unterschrift_schluessel WHERE org_id = ? \
                 AND herkunft = 'lokal' AND zustand = 'gueltig'",
            )
            .bind(org_id)
            .fetch_one(pool)
            .await?;
            n == 0
        };
        let spiegel = load_spiegel_stand(pool, &k, &o).await?;
        let zertifikat = zertifikat_zustand(&k, eigenes_tls.as_deref());
        // Nur solange die Zuordnung gilt und Stammdaten hierher fließen (LLH-2489).
        let konto_konflikte = if k.richtung() == Some(InstanzKopplungRichtung::MeldetSich)
            && o.widerrufen_at.is_none()
        {
            crate::instanz::stammdaten::konflikt::list_anzeige(pool, o.id, o.org_id).await?
        } else {
            Vec::new()
        };
        let mut anzeige = to_anzeige(k, o, konten);
        anzeige.org.stammdaten.konto_konflikte = konto_konflikte;
        anzeige.zertifikat = zertifikat;
        anzeige.spiegel = spiegel;
        anzeige.wartende_schluessel = wartende;
        anzeige.ohne_gueltigen_schluessel = ohne_gueltigen;
        aus.push(anzeige);
    }
    Ok(aus)
}

/// Eine Kopplung aus Sicht von `org_id`; 404, wenn die Org nie beteiligt war.
pub async fn load_anzeige_fuer_org(
    pool: &SqlitePool,
    kopplung_id: i64,
    org_id: i64,
) -> Result<InstanzKopplungAnzeige, AppError> {
    list_fuer_org(pool, org_id)
        .await?
        .into_iter()
        .find(|k| k.id == kopplung_id)
        .ok_or(AppError::NotFound)
}

fn to_anzeige(k: KopplungZeile, o: OrgZeile, konten_mit_geheimnis: i64) -> InstanzKopplungAnzeige {
    let geheimnisse_verteilt = k.richtung() == Some(InstanzKopplungRichtung::WirdGemeldet)
        && k.gegenueber_age_empfaenger.is_some()
        && k.gegenueber_datentraeger_verschluesselt;
    let protokoll = match k.gegenueber_protokoll.and_then(|p| u32::try_from(p).ok()) {
        Some(fremd) => match super::protokollfenster(super::PROTOKOLL, fremd) {
            super::Protokollfenster::Voll => InstanzProtokoll::Passt,
            super::Protokollfenster::NurMelden {
                veraltet: super::Seite::Eigen,
            } => InstanzProtokoll::UpdateHier,
            super::Protokollfenster::NurMelden {
                veraltet: super::Seite::Gegenueber,
            } => InstanzProtokoll::UpdateGegenueber,
        },
        None => InstanzProtokoll::Passt,
    };
    let fingerabdruck = parse_b64(&k.gegenueber_schluessel)
        .map(|b| fingerabdruck(&b))
        .unwrap_or_default();
    // Nur die meldende Seite kennt die Sperre ihres Hubs (LLH-2074).
    let gegenueber_ios_push_gesperrt_seit = (k.richtung()
        == Some(InstanzKopplungRichtung::MeldetSich))
    .then(|| k.gegenueber_ios_push_gesperrt_seit.clone())
    .flatten();
    InstanzKopplungAnzeige {
        id: k.id,
        art: k.art(),
        zertifikat: None,
        gegenueber_ios_push_gesperrt_seit,
        gegenueber_fuehrung_an: k.gegenueber_fuehrung_an,
        richtung: k
            .richtung()
            .unwrap_or(InstanzKopplungRichtung::WirdGemeldet),
        zustand: k.zustand().unwrap_or(InstanzKopplungZustand::Widerrufen),
        gegenueber_fingerabdruck: fingerabdruck,
        gegenueber_name: k.gegenueber_name,
        gegenueber_kennung: k.gegenueber_kennung,
        gegenueber_adresse: k.gegenueber_adresse,
        zuletzt_gesehen_at: k.zuletzt_gesehen_at,
        gegenueber_softwarestand: k.gegenueber_softwarestand,
        gegenueber_protokoll: k.gegenueber_protokoll,
        protokoll,
        letzter_fehler: k.letzter_fehler,
        hinweis: k.hinweis,
        uhr_abweichung_s: k.uhr_abweichung_s,
        org: InstanzOrgZuordnung {
            id: o.id,
            fremde_org_name: o.fremde_org_name,
            fremde_org_kennung: o.fremde_org_kennung,
            angelegt_at: o.angelegt_at,
            widerrufen_at: o.widerrufen_at,
            stammdaten: InstanzStammdatenStand {
                stand: o.stammdaten_stand,
                hinweise: o
                    .stammdaten_hinweis
                    .as_deref()
                    .unwrap_or_default()
                    .lines()
                    .map(str::to_string)
                    .collect(),
                geheimnisse_verteilt,
                konten_mit_geheimnis,
                konto_konflikte: Vec::new(),
            },
        },
        wartende_schluessel: 0,
        ohne_gueltigen_schluessel: false,
        spiegel: InstanzSpiegelStand::default(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn kopplung(pool: &SqlitePool, kennung: &str, richtung: &str, zustand: &str) {
        let adresse = (richtung == "meldet_sich").then_some("https://hub.example");
        sqlx::query(
            "INSERT INTO instanz_kopplung (gegenueber_kennung, gegenueber_schluessel, \
             gegenueber_name, richtung, gegenueber_adresse, zustand) VALUES (?, 'k', 'X', ?, ?, ?)",
        )
        .bind(kennung)
        .bind(richtung)
        .bind(adresse)
        .bind(zustand)
        .execute(pool)
        .await
        .unwrap();
    }

    /// LLH-1711, design.md D3: nur eine angebahnte oder aktive Kopplung, in der sich eine andere
    /// Instanz hier meldet, macht diese Instanz zur erreichten Seite.
    #[tokio::test]
    async fn erreicht_nur_mit_angebahnter_oder_aktiver_gemeldeter_kopplung() {
        let pool = crate::db::test_pool().await;
        assert!(!wird_erreicht(&pool).await.unwrap(), "ohne Kopplung");
        kopplung(&pool, "a", "meldet_sich", "aktiv").await;
        kopplung(&pool, "b", "wird_gemeldet", "widerrufen").await;
        kopplung(&pool, "c", "wird_gemeldet", "vom_gegenueber_widerrufen").await;
        // So legt das Einspielen eines Archivblocks seine Org-Zuordnung an.
        kopplung(
            &pool,
            "archiv/0123456789abcdef",
            "wird_gemeldet",
            "widerrufen",
        )
        .await;
        assert!(!wird_erreicht(&pool).await.unwrap());
        kopplung(&pool, "d", "wird_gemeldet", "angebahnt").await;
        assert!(wird_erreicht(&pool).await.unwrap(), "angebahnt");
        sqlx::query("UPDATE instanz_kopplung SET zustand = 'aktiv' WHERE gegenueber_kennung = 'd'")
            .execute(&pool)
            .await
            .unwrap();
        assert!(wird_erreicht(&pool).await.unwrap(), "aktiv");
    }

    /// LLH-1888: Die ausstellende Seite einer Direktkopplung vor Ort führt ihre Zeile als
    /// `wird_gemeldet`. Sie ist dadurch kein Hub; jede andere Art sperrt weiter.
    #[tokio::test]
    async fn eine_direktkopplung_vor_ort_macht_keinen_hub() {
        let pool = crate::db::test_pool().await;
        kopplung(&pool, "elw-2", "wird_gemeldet", "angebahnt").await;
        kopplung(&pool, "elw-3", "wird_gemeldet", "aktiv").await;
        sqlx::query("UPDATE instanz_kopplung SET art = 'vor_ort'")
            .execute(&pool)
            .await
            .unwrap();
        assert!(!wird_erreicht(&pool).await.unwrap(), "nur vor Ort");
        kopplung(&pool, "elw-4", "wird_gemeldet", "aktiv").await;
        assert!(wird_erreicht(&pool).await.unwrap(), "Standard daneben");
    }

    #[tokio::test]
    async fn wiederholung_wird_erkannt_und_abgelaufenes_geraeumt() {
        let pool = crate::db::test_pool().await;
        assert!(remember_jti(&pool, "elw", "j1", "2026-11-08 12:01:00")
            .await
            .unwrap());
        assert!(!remember_jti(&pool, "elw", "j1", "2026-11-08 12:01:00")
            .await
            .unwrap());
        assert!(remember_jti(&pool, "elw2", "j1", "2026-11-08 12:01:00")
            .await
            .unwrap());
        purge(&pool, "2026-11-08 12:00:00").await.unwrap();
        assert!(
            !remember_jti(&pool, "elw", "j1", "2026-11-08 12:01:00")
                .await
                .unwrap(),
            "noch nicht abgelaufen"
        );
        purge(&pool, "2026-11-08 12:02:00").await.unwrap();
        assert!(
            remember_jti(&pool, "elw", "j1", "2026-11-08 12:03:00")
                .await
                .unwrap(),
            "geräumt"
        );
    }

    /// LLH-2019: Eine Meldung nennt jede aktive Zuordnung und darf höchstens `ORGS_MAX` Orgs
    /// tragen. Eine Kopplung nimmt deshalb nicht mehr Zuordnungen an; widerrufene zählen nicht.
    #[tokio::test]
    async fn eine_kopplung_nimmt_hoechstens_orgs_max_aktive_zuordnungen() {
        let pool = crate::db::test_pool().await;
        kopplung(&pool, "hub", "meldet_sich", "aktiv").await;
        let k: i64 = sqlx::query_scalar("SELECT id FROM instanz_kopplung")
            .fetch_one(&pool)
            .await
            .unwrap();
        let max = crate::instanz::melden::ORGS_MAX as i64;
        for org in 1..=max + 1 {
            sqlx::query("INSERT INTO organisation (id, name) VALUES (?, ?)")
                .bind(org)
                .bind(format!("Org {org}"))
                .execute(&pool)
                .await
                .unwrap();
        }
        sqlx::query(
            "INSERT INTO instanz_kopplung_org (kopplung_id, org_id, fremde_org_kennung, \
             fremde_org_name, bestaetigt_at) \
             SELECT ?, id, 'hub/' || id, 'Hub-Org', datetime('now') FROM organisation \
             WHERE id <= ?",
        )
        .bind(k)
        .bind(max)
        .execute(&pool)
        .await
        .unwrap();
        let mut conn = pool.acquire().await.unwrap();
        let voll = create_org_zuordnung(
            &mut conn,
            k,
            max + 1,
            &format!("hub/{}", max + 1),
            "Hub-Org",
            None,
            true,
        )
        .await;
        assert!(
            matches!(&voll, Err(AppError::Conflict(m)) if m.contains(&max.to_string())),
            "{voll:?}"
        );
        sqlx::query(
            "UPDATE instanz_kopplung_org SET widerrufen_at = datetime('now') WHERE org_id = 1",
        )
        .execute(&mut *conn)
        .await
        .unwrap();
        create_org_zuordnung(
            &mut conn,
            k,
            max + 1,
            &format!("hub/{}", max + 1),
            "Hub-Org",
            None,
            true,
        )
        .await
        .expect("nach einem Widerruf ist wieder Platz");
    }
}

/// Meldende Seite: beglaubigter Fingerabdruck des TLS-Zertifikats der erreichten Seite einer
/// Direktkopplung (LLH-1497, design.md D3); `None` bei einer Standardkopplung.
pub async fn save_tls_zertifikat(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    fingerabdruck: Option<&str>,
) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE instanz_kopplung SET tls_zertifikat = ? WHERE id = ?")
        .bind(fingerabdruck)
        .bind(kopplung_id)
        .execute(&mut *conn)
        .await?;
    Ok(())
}

/// Erreichte Seite: der Fingerabdruck, den die meldende Seite in ihrer Meldung als beglaubigt
/// nennt (Anzeige des Zertifikatszustands, LLH-1497).
pub async fn save_tls_zertifikat_gemeldet(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    fingerabdruck: Option<&str>,
) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE instanz_kopplung SET tls_zertifikat_gemeldet = ? WHERE id = ?")
        .bind(fingerabdruck)
        .bind(kopplung_id)
        .execute(&mut *conn)
        .await?;
    Ok(())
}

/// Meldende Seite einer Direktkopplung: neue Adresse der Gegenstelle, im LAN gefunden und signiert
/// bestätigt (LLH-1497, design.md D6). Nur, solange Adresse und Schlüssel noch die von `kopplung`
/// sind, mit der das Neuauflösen begann (LLH-2235); `false`, wenn sich die Kopplung seither
/// geändert hat (etwa durch ein neues Einlösen).
pub async fn save_adresse(
    conn: &mut SqliteConnection,
    kopplung: &KopplungZeile,
    adresse: &str,
) -> Result<bool, sqlx::Error> {
    let geaendert = sqlx::query(
        "UPDATE instanz_kopplung SET gegenueber_adresse = ? \
         WHERE id = ? AND richtung = 'meldet_sich' AND gegenueber_adresse IS ? \
         AND gegenueber_schluessel = ?",
    )
    .bind(adresse)
    .bind(kopplung.id)
    .bind(kopplung.gegenueber_adresse.as_deref())
    .bind(&kopplung.gegenueber_schluessel)
    .execute(&mut *conn)
    .await?
    .rows_affected();
    Ok(geaendert > 0)
}
