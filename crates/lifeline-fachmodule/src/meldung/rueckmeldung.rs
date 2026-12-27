//! Hinweis „Rückmeldung überfällig“ (LLH-1425, Katalog LLH-1142 E1, Spec `benachrichtigungen`,
//! „Rückmeldung überfällig“).
//!
//! **Was überfällig heißt:** dasselbe wie im Meldebild (LFH-610, `frontend/src/meldungen/
//! rueckmeldung.ts`): die jüngste an die Einheit gebundene Meldung ([`repo::letzte_je_einheit`],
//! ohne aufgelöste Einheiten) plus die wirksame Rückmeldefrist (Einsatz vor Organisation vor
//! [`super::RUECKMELDUNG_FRIST_DEFAULT_MIN`]) liegt nicht nach `jetzt`. Hat sich eine Einheit noch
//! nie zurückgemeldet, läuft die Frist ab dem Eintreffen ihrer offenen Einsatzperiode in der
//! Kräfte-Zeitachse ([`seit_eintreffen`], LLH-2277); bis dahin steht sie als „keine Rückmeldung“.
//! Ohne Eintreffen (nur alarmiert) erwartet niemand eine Rückmeldung, sie meldet nichts.
//!
//! **Ruhende Einheit** (LLH-2512, [`Periodenlage`]): von einer abgelösten oder entlassenen Einheit
//! erwartet niemand eine Rückmeldung, auch wenn ihre letzte alt ist; sie meldet nichts, der Client
//! zeigt sie nicht als überfällig (`LetzteRueckmeldung::ruht`). Ruhend heißt: sie hat
//! Einsatzperioden, aber keine offene mit Eintreffen (abgelöst, entlassen, erneut nur alarmiert),
//! oder, ohne offenes Eintreffen, Schichten der Ablösung, aber keine laufende mehr (vollzogen oder
//! beendet; ohne Status-Marken schreibt der Vollzug keine Zeitachse). Trifft sie nach ihrer
//! letzten Rückmeldung neu ein, läuft die Frist ab diesem Eintreffen ([`Anker::Eintreffen`]).
//! Alle anderen rechnen wie bisher ab der letzten Rückmeldung. Direkt an
//! einen Abschnitt gebundene Meldungen melden nichts: die Rückmeldung
//! eines Abschnitts rechnet der Client über den Teilbaum aus denen seiner Einheiten, ein eigener
//! Hinweis wiederholte sie.
//!
//! **Je Überfälligkeit genau einmal:** der Merker `einsatz_einheit.rueckmeldung_ueberfaellig_
//! meldung_id` hält die Meldung, deren Überfälligkeit schon gemeldet ist. Er wird VOR dem Melden
//! per Vergleich gesetzt; nur wer die Zeile damit trifft, meldet (Muster
//! `lagebesprechung::ankuendigung`). Ein weiterer Takt oder ein paralleler Lauf findet ihn
//! gesetzt. Kommt eine neue Rückmeldung, ist die jüngste eine andere Meldung: ihre spätere
//! Überfälligkeit meldet wieder. Eine längere Frist macht eine schon gemeldete Überfälligkeit nicht
//! rückgängig; eine nachgereichte ältere Meldung ändert die jüngste nicht. Für eine Einheit ohne
//! Rückmeldung hält `rueckmeldung_ueberfaellig_eintreffen_at` das Eintreffen, ab dem die gemeldete
//! Frist lief; ein neues Eintreffen (nach Ablösung oder Entlassung) meldet wieder.
//!
//! **An wen:** wer im Einsatz Meldungen bearbeiten kann (`Adressat::ModulSchreiber("meldungen")`,
//! wie der Eingang einer Meldung ohne Empfängerfunktion): die Rückmeldungen liest nur, wer das
//! Modul Meldungen lesen darf (`GET …/reports/check-ins`). Bezug ist die Einheit; wer
//! etwas bekommt, entscheidet [`crate::benachrichtigung::melden`] (`src/AGENTS.md`,
//! Benachrichtigungen), auch das Leserecht am Modul Einheiten.

use chrono::{DateTime, Utc};
use sqlx::{SqliteConnection, SqlitePool};
use std::collections::{HashMap, HashSet};

use super::repo;
use crate::benachrichtigung::{
    melden, Adressat, Anlass, BenachrichtigungArt, BenachrichtigungBezugTyp, Bezug,
};
use crate::error::AppError;
use crate::live::LiveHub;

/// Fälligkeit einer Rückmeldung: `ereigniszeit` + `frist_min` (UTC). Ein nicht parsebarer
/// Altwert fällt auf die Ereigniszeit selbst zurück — die Einheit gilt dann sofort als
/// überfällig, was auffällt, statt still als rechtzeitig durchzugehen.
pub fn faellig_at(ereigniszeit: &str, frist_min: i64) -> String {
    crate::zeit::plus_minuten(ereigniszeit, frist_min).unwrap_or_else(|| ereigniszeit.to_string())
}

/// Ob eine Rückmeldung mit Fälligkeit `faellig_at` zum Zeitpunkt `jetzt` überfällig ist; wie der
/// Client (`rueckmeldungZustand`): ab der Fälligkeit, ein unlesbarer Wert gilt als überfällig.
pub fn ist_ueberfaellig(faellig_at: &str, jetzt: DateTime<Utc>) -> bool {
    crate::zeit::parse_utc(faellig_at).is_none_or(|f| f <= jetzt)
}

/// Die wirksame Rückmeldefrist eines Einsatzes in Minuten (Einsatz ?? Organisation ?? Vorgabe).
pub async fn frist_min(pool: &SqlitePool, einsatz_id: i64, org_id: i64) -> Result<i64, AppError> {
    let einst = crate::einsatz::einstellungen::laden_oder_default(pool, einsatz_id).await?;
    let org_einst = crate::org::einstellungen::laden_oder_default(pool, org_id).await?;
    Ok(frist_aus(&einst, &org_einst))
}

fn frist_aus(
    einst: &crate::einsatz::einstellungen::EinsatzEinstellungen,
    org_einst: &crate::org::einstellungen::OrgEinstellungen,
) -> i64 {
    crate::einsatz::effektiv::effektive_rueckmeldung_frist_min(einst, org_einst)
        .unwrap_or(super::RUECKMELDUNG_FRIST_DEFAULT_MIN)
}

/// Was die Einsatzperioden der Einheiten eines Einsatzes über ihre Rückmeldepflicht sagen
/// (LLH-2277, LLH-2512). Einheiten ohne jede Periode stehen in keiner der beiden Mengen.
#[derive(Debug, Default)]
pub struct Periodenlage {
    /// Eintreffen der offenen Periode je Einheit, wo sie eins trägt.
    pub eintreffen: HashMap<i64, String>,
    /// Einheiten ohne offenes Eintreffen, die Perioden haben (abgelöst, entlassen oder erneut nur
    /// alarmiert) oder deren Schichten alle vollzogen oder beendet sind. Von ihnen erwartet
    /// niemand eine Rückmeldung.
    pub ruhend: HashSet<i64>,
}

impl Periodenlage {
    pub async fn load(conn: &mut SqliteConnection, einsatz_id: i64) -> Result<Self, AppError> {
        let mut lage = Self::default();
        for p in crate::zeitachse::repo::perioden_einheiten(&mut *conn, einsatz_id).await? {
            match crate::zeitachse::perioden::offenes_eintreffen(&p.perioden) {
                Some(e) => {
                    lage.eintreffen.insert(p.einheit_id, e.to_string());
                }
                None if !p.perioden.is_empty() => {
                    lage.ruhend.insert(p.einheit_id);
                }
                None => {}
            }
        }
        // Abgelöst ohne Zeitachse: alle Schichten vollzogen oder beendet, keine läuft.
        let abgeloest: Vec<i64> = sqlx::query_scalar(
            "SELECT einheit_id FROM einsatz_abloesung WHERE einsatz_id = ? \
             GROUP BY einheit_id HAVING SUM(status = 'laufend') = 0",
        )
        .bind(einsatz_id)
        .fetch_all(&mut *conn)
        .await?;
        for id in abgeloest {
            if !lage.eintreffen.contains_key(&id) {
                lage.ruhend.insert(id);
            }
        }
        Ok(lage)
    }

    /// Ab wann die Frist der Einheit mit der jüngsten Rückmeldung `r` läuft; `None`, wenn sie ruht.
    pub fn anker<'a>(&'a self, r: &'a super::LetzteRueckmeldung) -> Option<Anker<'a>> {
        if self.ruhend.contains(&r.bezug_id) {
            return None;
        }
        let meldung = Anker::Meldung {
            meldung_id: r.meldung_id,
            zeit: &r.ereigniszeit,
        };
        let Some(eintreffen) = self.eintreffen.get(&r.bezug_id) else {
            return Some(meldung);
        };
        let spaeter = match (
            crate::zeit::parse_utc(eintreffen),
            crate::zeit::parse_utc(&r.ereigniszeit),
        ) {
            (Some(e), Some(m)) => e > m,
            _ => false,
        };
        Some(if spaeter {
            Anker::Eintreffen(eintreffen)
        } else {
            meldung
        })
    }
}

/// Beginn der Rückmeldefrist einer Einheit mit Rückmeldung (LLH-2512).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Anker<'a> {
    /// Ihre jüngste Rückmeldung.
    Meldung { meldung_id: i64, zeit: &'a str },
    /// Ihr Eintreffen, das nach der jüngsten Rückmeldung liegt (neu eingetroffen).
    Eintreffen(&'a str),
}

impl Anker<'_> {
    pub fn zeit(&self) -> &str {
        match self {
            Self::Meldung { zeit, .. } | Self::Eintreffen(zeit) => zeit,
        }
    }
}

/// Einheiten ohne jede gebundene Meldung, deren offene Einsatzperiode ein Eintreffen trägt, mit
/// diesem Eintreffen (LLH-2277); ohne aufgelöste Einheiten, nach Kennung geordnet.
pub async fn seit_eintreffen(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    lage: &Periodenlage,
) -> Result<Vec<(i64, String)>, AppError> {
    let mut ohne: Vec<i64> = sqlx::query_scalar(
        "SELECT e.id FROM einsatz_einheit e \
         WHERE e.einsatz_id = ? AND e.aufgeloest_at IS NULL \
           AND NOT EXISTS (SELECT 1 FROM meldung m WHERE m.einheit_id = e.id)",
    )
    .bind(einsatz_id)
    .fetch_all(&mut *conn)
    .await?;
    ohne.sort_unstable();
    Ok(ohne
        .into_iter()
        .filter_map(|id| lage.eintreffen.get(&id).map(|e| (id, e.clone())))
        .collect())
}

/// Merkt eine Überfälligkeit ab `anker` als gemeldet: den Merker der Meldung bzw. des
/// Eintreffens per Vergleich (s. Modulkopf). `true`, wenn diese Zeile ihn gesetzt hat.
async fn merken(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    einheit_id: i64,
    anker: Anker<'_>,
) -> Result<bool, AppError> {
    let q = match anker {
        Anker::Meldung { meldung_id, .. } => sqlx::query(
            "UPDATE einsatz_einheit SET rueckmeldung_ueberfaellig_meldung_id = ?1 \
             WHERE id = ?2 AND einsatz_id = ?3 \
               AND rueckmeldung_ueberfaellig_meldung_id IS NOT ?1",
        )
        .bind(meldung_id),
        Anker::Eintreffen(eintreffen) => sqlx::query(
            "UPDATE einsatz_einheit SET rueckmeldung_ueberfaellig_eintreffen_at = ?1 \
             WHERE id = ?2 AND einsatz_id = ?3 \
               AND rueckmeldung_ueberfaellig_eintreffen_at IS NOT ?1",
        )
        .bind(eintreffen),
    };
    Ok(q.bind(einheit_id)
        .bind(einsatz_id)
        .execute(&mut *conn)
        .await?
        .rows_affected()
        == 1)
}

/// Alle Einheiten mit laufender Rückmeldepflicht und ihrem Anker: die mit Rückmeldung (ohne
/// ruhende, [`Periodenlage::anker`]) und die ohne, aber eingetroffen ([`seit_eintreffen`]).
pub async fn pflichten(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<Vec<(i64, AnkerBesitz)>, AppError> {
    let lage = Periodenlage::load(&mut *conn, einsatz_id).await?;
    let mut alle = Vec::new();
    for r in repo::letzte_je_einheit(&mut *conn, einsatz_id).await? {
        if let Some(a) = lage.anker(&r) {
            alle.push((r.bezug_id, AnkerBesitz::von(a)));
        }
    }
    for (einheit_id, eintreffen) in seit_eintreffen(&mut *conn, einsatz_id, &lage).await? {
        alle.push((einheit_id, AnkerBesitz::Eintreffen(eintreffen)));
    }
    Ok(alle)
}

/// [`Anker`] mit eigenem Text, damit er die geladenen Listen überlebt.
pub enum AnkerBesitz {
    Meldung { meldung_id: i64, zeit: String },
    Eintreffen(String),
}

impl AnkerBesitz {
    fn von(a: Anker<'_>) -> Self {
        match a {
            Anker::Meldung { meldung_id, zeit } => Self::Meldung {
                meldung_id,
                zeit: zeit.to_string(),
            },
            Anker::Eintreffen(e) => Self::Eintreffen(e.to_string()),
        }
    }

    pub fn anker(&self) -> Anker<'_> {
        match self {
            Self::Meldung { meldung_id, zeit } => Anker::Meldung {
                meldung_id: *meldung_id,
                zeit,
            },
            Self::Eintreffen(e) => Anker::Eintreffen(e),
        }
    }
}

/// Merkt die zum Zeitpunkt `jetzt` schon überfälligen Rückmeldungen eines Einsatzes als
/// gemeldet, OHNE zu melden; liefert ihre Zahl. Für einen Bestand, der auf einmal entsteht
/// (Demo-Import, `demo::import`, D10 „kein Alarm auf Vorrat“): sonst meldete der erste Takt
/// danach jede Einheit des Drehbuchs zugleich. Was erst später überfällig wird, meldet der Takt
/// wie sonst.
pub async fn vormerken_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    org_id: i64,
    jetzt: DateTime<Utc>,
) -> Result<u64, AppError> {
    let einst = crate::einsatz::einstellungen::laden_oder_default(&mut *conn, einsatz_id).await?;
    let org_einst = crate::org::einstellungen::laden_oder_default(&mut *conn, org_id).await?;
    let frist = frist_aus(&einst, &org_einst);
    let mut anzahl = 0;
    for (einheit_id, a) in pflichten(&mut *conn, einsatz_id).await? {
        let anker = a.anker();
        if ist_ueberfaellig(&faellig_at(anker.zeit(), frist), jetzt)
            && merken(&mut *conn, einsatz_id, einheit_id, anker).await?
        {
            anzahl += 1;
        }
    }
    Ok(anzahl)
}

/// Ein Lauf für den Zeitpunkt `jetzt` über alle laufenden Einsätze: meldet jede neu überfällige
/// Rückmeldung einer Einheit. Liefert die Zahl der Meldungen (Einheiten, nicht Empfänger). Ein
/// Fehler in einem Einsatz wird geloggt und hält die anderen nicht auf.
pub async fn ueberfaellige_melden(
    pool: &SqlitePool,
    live: &LiveHub,
    jetzt: DateTime<Utc>,
) -> usize {
    // Spiegel bleiben aus (LLH-1492, design.md D10): ihre Hinweise kommen vom Führer.
    let einsaetze: Vec<(i64, i64)> = match sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT id, org_id FROM einsatz WHERE status = 'aktiv' AND geloescht_at IS NULL \
           AND geschwaerzt_at IS NULL AND {} ORDER BY id",
        crate::einsatz::spiegel_filter::nicht_gespiegelt("einsatz.id")
    )))
    .fetch_all(pool)
    .await
    {
        Ok(v) => v,
        Err(e) => {
            tracing::warn!("Rückmeldungen nicht geprüft: {e}");
            return 0;
        }
    };
    let mut anzahl = 0;
    for (einsatz_id, org_id) in einsaetze {
        match melden_fuer(pool, live, einsatz_id, org_id, jetzt).await {
            Ok(n) => anzahl += n,
            Err(e) => tracing::warn!(einsatz_id, fehler = %e, "Rückmeldungen nicht geprüft"),
        }
    }
    anzahl
}

async fn melden_fuer(
    pool: &SqlitePool,
    live: &LiveHub,
    einsatz_id: i64,
    org_id: i64,
    jetzt: DateTime<Utc>,
) -> Result<usize, AppError> {
    let pflichten = pflichten(&mut *pool.acquire().await?, einsatz_id).await?;
    if pflichten.is_empty() {
        return Ok(0);
    }
    let frist = frist_min(pool, einsatz_id, org_id).await?;
    // Die schon gemeldeten Überfälligkeiten in einem Zug: ein Takt ohne neue Überfälligkeit
    // schreibt nichts. Aufgelöste Einheiten haben keine Pflicht.
    let gemeldet: HashMap<i64, (Option<i64>, Option<String>)> =
        sqlx::query_as::<_, (i64, Option<i64>, Option<String>)>(
            "SELECT id, rueckmeldung_ueberfaellig_meldung_id, \
                    rueckmeldung_ueberfaellig_eintreffen_at FROM einsatz_einheit \
             WHERE einsatz_id = ? AND aufgeloest_at IS NULL \
               AND (rueckmeldung_ueberfaellig_meldung_id IS NOT NULL \
                    OR rueckmeldung_ueberfaellig_eintreffen_at IS NOT NULL)",
        )
        .bind(einsatz_id)
        .fetch_all(pool)
        .await?
        .into_iter()
        .map(|(id, m, e)| (id, (m, e)))
        .collect();
    let mut anzahl = 0;
    for (einheit_id, a) in pflichten {
        let anker = a.anker();
        let schon = gemeldet.get(&einheit_id).is_some_and(|(m, e)| match anker {
            Anker::Meldung { meldung_id, .. } => *m == Some(meldung_id),
            Anker::Eintreffen(z) => e.as_deref() == Some(z),
        });
        if schon || !ist_ueberfaellig(&faellig_at(anker.zeit(), frist), jetzt) {
            continue;
        }
        if merken(&mut *pool.acquire().await?, einsatz_id, einheit_id, anker).await? {
            melden(pool, live, anlass(einsatz_id, einheit_id)).await;
            anzahl += 1;
        }
    }
    Ok(anzahl)
}

fn anlass(einsatz_id: i64, einheit_id: i64) -> Anlass {
    Anlass::neu(
        einsatz_id,
        BenachrichtigungArt::RueckmeldungUeberfaellig,
        Bezug::neu(BenachrichtigungBezugTyp::Einheit, einheit_id),
    )
    .an(Adressat::ModulSchreiber("meldungen"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn t(s: &str) -> DateTime<Utc> {
        crate::zeit::parse_utc(s).unwrap()
    }

    #[test]
    fn faellig_at_addiert_frist_ueber_die_tagesgrenze() {
        assert_eq!(faellig_at("2026-09-22 23:30:00", 60), "2026-09-23 00:30:00");
        assert_eq!(faellig_at("kaputt", 60), "kaputt");
    }

    #[test]
    fn ueberfaellig_ab_der_faelligkeit_und_bei_unlesbarem_wert() {
        let faellig = "2026-10-26 09:00:00";
        assert!(!ist_ueberfaellig(faellig, t("2026-10-26 08:59:59")));
        assert!(ist_ueberfaellig(faellig, t("2026-10-26 09:00:00")));
        assert!(ist_ueberfaellig("kaputt", t("2026-10-26 08:00:00")));
    }

    /// LLH-1492 (design.md D10): der Takt lässt Spiegel aus. Die überfällige Rückmeldung am
    /// Spiegel meldet nichts, ihr Merker bleibt leer, und kein Schreibversuch scheitert am
    /// Schutz-Trigger; die am eigenen Einsatz meldet im selben Takt.
    #[tokio::test]
    async fn spiegel_wird_ausgelassen() {
        let (puffer, _log) = crate::test_log::LogPuffer::einfangen();
        let pool = crate::db::test_pool().await;
        sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Orga')")
            .execute(&pool)
            .await
            .unwrap();
        let b: i64 = sqlx::query_scalar(
            "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'L', 'l', 'h') RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        let mut einheiten = Vec::new();
        for bezeichnung in ["Spiegel", "Eigen"] {
            let e: i64 = sqlx::query_scalar(
                "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, ?) RETURNING id",
            )
            .bind(bezeichnung)
            .fetch_one(&pool)
            .await
            .unwrap();
            let einheit: i64 = sqlx::query_scalar(
                "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, '1. Zug') RETURNING id",
            )
            .bind(e)
            .fetch_one(&pool)
            .await
            .unwrap();
            sqlx::query(
                "INSERT INTO meldung (einsatz_id, lfd_nr, absender, meldeweg, inhalt, \
                                      ereigniszeit, eingang_at, erfasst_von_id, einheit_id) \
                 VALUES (?, 1, 'Florian Nord 1', 'funk', 'Lage unverändert', \
                         '2026-10-26 08:00:00', '2026-10-26 08:00:00', ?, ?)",
            )
            .bind(e)
            .bind(b)
            .bind(einheit)
            .execute(&pool)
            .await
            .unwrap();
            einheiten.push((e, einheit));
        }
        let ((spiegel, einheit_spiegel), (_, einheit_eigen)) = (einheiten[0], einheiten[1]);
        crate::einsatz::spiegel_filter::als_spiegel_markieren(&pool, spiegel).await;

        let live = LiveHub::new();
        assert_eq!(
            ueberfaellige_melden(&pool, &live, t("2026-10-26 10:00:00")).await,
            1
        );

        let merker = |id: i64| {
            let pool = pool.clone();
            async move {
                sqlx::query_scalar::<_, Option<i64>>(
                    "SELECT rueckmeldung_ueberfaellig_meldung_id FROM einsatz_einheit WHERE id = ?",
                )
                .bind(id)
                .fetch_one(&pool)
                .await
                .unwrap()
            }
        };
        assert!(merker(einheit_eigen).await.is_some(), "der eigene meldet");
        assert_eq!(merker(einheit_spiegel).await, None, "der Spiegel nicht");
        let log = puffer.text();
        assert!(
            !log.contains(crate::instanz::spiegel::SCHUTZ_NACHRICHT),
            "{log}"
        );
    }

    /// Demo-Import (D10): Vormerken merkt die schon überfälligen Pflichten, ohne zu melden; der
    /// Takt danach meldet sie nicht mehr. Eine ruhende Einheit (LLH-2512) merkt es nicht vor.
    #[tokio::test]
    async fn vormerken_merkt_ueberfaellige_ohne_ruhende() {
        let pool = crate::db::test_pool().await;
        sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Orga')")
            .execute(&pool)
            .await
            .unwrap();
        let b: i64 = sqlx::query_scalar(
            "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'L', 'l', 'h') RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        let e: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'E') RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        let mut einheiten = Vec::new();
        for name in ["Aktiv", "Ruhend"] {
            let einheit: i64 = sqlx::query_scalar(
                "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, ?) RETURNING id",
            )
            .bind(e)
            .bind(name)
            .fetch_one(&pool)
            .await
            .unwrap();
            sqlx::query(
                "INSERT INTO meldung (einsatz_id, lfd_nr, absender, meldeweg, inhalt, \
                                      ereigniszeit, eingang_at, erfasst_von_id, einheit_id) \
                 VALUES (?, ?, ?, 'funk', 'Lage unverändert', \
                         '2026-10-26 08:00:00', '2026-10-26 08:00:00', ?, ?)",
            )
            .bind(e)
            .bind(einheit)
            .bind(name)
            .bind(b)
            .bind(einheit)
            .execute(&pool)
            .await
            .unwrap();
            einheiten.push(einheit);
        }
        for (art, zeit) in [
            ("eintreffen", "2026-10-26 07:00:00"),
            ("entlassung", "2026-10-26 08:30:00"),
        ] {
            sqlx::query(
                "INSERT INTO einsatz_kraft_zeitachse \
                 (einsatz_id, einheit_id, art, zeitpunkt_at, quelle, erfasst_von) \
                 VALUES (?, ?, ?, ?, 'nachtrag', ?)",
            )
            .bind(e)
            .bind(einheiten[1])
            .bind(art)
            .bind(zeit)
            .bind(b)
            .execute(&pool)
            .await
            .unwrap();
        }

        let jetzt = t("2026-10-26 10:00:00");
        let mut conn = pool.acquire().await.unwrap();
        assert_eq!(vormerken_tx(&mut conn, e, 1, jetzt).await.unwrap(), 1);
        drop(conn);
        let gemerkt: Vec<(i64, Option<i64>)> = sqlx::query_as(
            "SELECT id, rueckmeldung_ueberfaellig_meldung_id FROM einsatz_einheit \
             WHERE einsatz_id = ? ORDER BY id",
        )
        .bind(e)
        .fetch_all(&pool)
        .await
        .unwrap();
        assert!(gemerkt[0].1.is_some(), "{gemerkt:?}");
        assert_eq!(gemerkt[1].1, None, "die ruhende nicht: {gemerkt:?}");
        assert_eq!(ueberfaellige_melden(&pool, &LiveHub::new(), jetzt).await, 0);
    }
}
