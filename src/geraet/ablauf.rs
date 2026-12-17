//! Ablauf einer Kopplung an einer Verpflegungsstelle (LLH-1316).
//!
//! Eine Kopplung endet still, sobald `laeuft_ab_at` verstrichen ist; kein Schreibweg läuft dabei.
//! Die Stellenliste der Verpflegung zeigt an jeder Stelle `geraet_gekoppelt` und sperrt danach
//! „Stornieren“. Damit sie nicht bis zum nächsten Abruf einen veralteten Stand zeigt, meldet der
//! Takt des Erinnerungs-Planers ([`crate::erinnerung::scheduler`]) je Einsatz ein `verpflegung`,
//! sobald dort eine solche Kopplung im Fenster `(seit, bis]` abgelaufen ist.
//!
//! Derselbe Takt warnt die Leitung 30 Minuten vor dem Ablauf einer bestätigten Helfer-Kopplung
//! (Spec `docs/superpowers/specs/2026-11-24-vakwvkpg-helfer-app-design.md`, „Dauer“): ein
//! System-Eintrag im ETB je Einsatz und Takt, live verteilt ([`warne_helfer`]).
//!
//! Derselbe Takt löscht die Personenposition abgelaufener Helfer-Kopplungen
//! ([`raeume_helfer`], `helfer::ende`): ein Ablauf schreibt sonst nichts, und die Person bliebe
//! auf der Karte. Das richtet sich nach dem Zustand, nicht nach dem Fenster, und holt deshalb auch
//! einen Ablauf während eines Neustarts nach.
//!
//! Derselbe Takt löscht am Hub Meldungen der Vermittlung, die das ELW nach
//! `helfer::vermittlung::AUSGANG_ALTER_MAX` nicht abgeholt hat oder deren Instanzkopplung nicht
//! mehr aktiv ist, und beendet vermittelte und
//! ferne Kopplungen ohne Gegenstelle ([`raeume_vermittlung`]).
//!
//! Das Fenster ([`AblaufFenster`]) führt der Planer im Speicher. Ein Ablauf während eines Neustarts bleibt ungemeldet:
//! nach dem Neustart holen die Clients ohnehin alles neu (neuer Live-Kanal, Lücke).

use crate::error::AppError;
use crate::live::{LiveEvent, LiveHub};
use chrono::{DateTime, Duration, Utc};
use sqlx::SqlitePool;

/// Vorlauf der Warnung vor dem Ablauf einer bestätigten Helfer-Kopplung.
pub const HELFER_WARNUNG_MINUTEN: i64 = 30;

/// Vorlauf des Hinweises „Kopplung läuft ab“ an die Einsatzleitung (LLH-2277): die letzte
/// Stunde, die das Gerät selbst hervorhebt.
pub const VORWARNUNG_MINUTEN: i64 = 60;

/// Hinweis „Kopplung läuft ab“ (LLH-2277, Entwurf 8): je gekoppeltem Gerät eines aktiven
/// Einsatzes, dessen Ablauf binnen [`VORWARNUNG_MINUTEN`] bevorsteht, einmal je Ablaufzeit an die
/// Einsatzleitung (sie darf verlängern). Der Merker `vorgewarnt_fuer_ablauf_at` hält die Ablaufzeit,
/// zu der gewarnt ist; er wird VOR dem Melden per Vergleich gesetzt, also meldet ein Verlängern
/// (neue Ablaufzeit) wieder, ein Neustart nicht. Helfer-Kopplungen bleiben bei ihrer ETB-Warnung
/// ([`warne_helfer`]); noch nie eingelöste Kopplungen und Spiegel bleiben still. Liefert die Zahl
/// der Hinweise; Fehler werden geloggt.
pub async fn vorwarnen(pool: &SqlitePool, live: &LiveHub, jetzt: DateTime<Utc>) -> usize {
    use crate::benachrichtigung::{
        melden, Adressat, Anlass, BenachrichtigungArt, BenachrichtigungBezugTyp, Bezug,
    };
    let zeilen: Result<Vec<(i64, i64, String)>, sqlx::Error> =
        sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT gk.id, gk.einsatz_id, gk.laeuft_ab_at \
             FROM geraet_kopplung gk JOIN einsatz e ON e.id = gk.einsatz_id \
             WHERE gk.ansicht <> 'helfer' AND gk.widerrufen_at IS NULL \
               AND gk.gekoppelt_at IS NOT NULL \
               AND gk.laeuft_ab_at > ? AND gk.laeuft_ab_at <= ? \
               AND gk.vorgewarnt_fuer_ablauf_at IS NOT gk.laeuft_ab_at \
               AND e.status = 'aktiv' AND e.geloescht_at IS NULL AND {} \
             ORDER BY gk.einsatz_id, gk.laeuft_ab_at, gk.id",
            crate::einsatz::spiegel_filter::nicht_gespiegelt("gk.einsatz_id")
        )))
        .bind(crate::zeit::formatiere_utc(jetzt))
        .bind(crate::zeit::formatiere_utc(
            jetzt + Duration::minutes(VORWARNUNG_MINUTEN),
        ))
        .fetch_all(pool)
        .await;
    let zeilen = match zeilen {
        Ok(z) => z,
        Err(e) => {
            tracing::warn!("Ablauf der Kopplungen nicht geprüft: {e}");
            return 0;
        }
    };
    let mut n = 0;
    for (id, einsatz_id, laeuft_ab_at) in zeilen {
        let gemerkt = sqlx::query(
            "UPDATE geraet_kopplung SET vorgewarnt_fuer_ablauf_at = ?1 \
             WHERE id = ?2 AND laeuft_ab_at = ?1 AND vorgewarnt_fuer_ablauf_at IS NOT ?1",
        )
        .bind(&laeuft_ab_at)
        .bind(id)
        .execute(pool)
        .await;
        match gemerkt {
            Ok(r) if r.rows_affected() == 1 => {}
            Ok(_) => continue,
            Err(e) => {
                tracing::warn!(kopplung_id = id, fehler = %e, "Ablauf der Kopplung nicht gemerkt");
                continue;
            }
        }
        melden(
            pool,
            live,
            Anlass::neu(
                einsatz_id,
                BenachrichtigungArt::KopplungLaeuftAb,
                Bezug::neu(BenachrichtigungBezugTyp::GeraetKopplung, id),
            )
            .an(Adressat::Einsatzleitung),
        )
        .await;
        n += 1;
    }
    n
}

/// Einsätze mit einer nicht widerrufenen Kopplung an einer Verpflegungsstelle, deren Ende in
/// `(seit, bis]` liegt.
pub async fn einsaetze_mit_ablauf(
    pool: &SqlitePool,
    seit: DateTime<Utc>,
    bis: DateTime<Utc>,
) -> Result<Vec<i64>, sqlx::Error> {
    sqlx::query_scalar(
        "SELECT DISTINCT einsatz_id FROM geraet_kopplung \
         WHERE verpflegungsstelle_id IS NOT NULL AND widerrufen_at IS NULL \
           AND laeuft_ab_at > ? AND laeuft_ab_at <= ? \
         ORDER BY einsatz_id",
    )
    .bind(crate::zeit::formatiere_utc(seit))
    .bind(crate::zeit::formatiere_utc(bis))
    .fetch_all(pool)
    .await
}

/// Meldet je betroffenem Einsatz ein `verpflegung` (Nutzlast `{einsatz_id}`). Liefert die Zahl
/// der Einsätze; ein Fehler der Abfrage geht an den Aufrufer, damit er das Fenster behält.
pub async fn melde_abgelaufene(
    pool: &SqlitePool,
    live: &LiveHub,
    seit: DateTime<Utc>,
    bis: DateTime<Utc>,
) -> Result<usize, sqlx::Error> {
    let einsaetze = einsaetze_mit_ablauf(pool, seit, bis).await?;
    for einsatz_id in &einsaetze {
        live.publiziere_einsatz(*einsatz_id, LiveEvent::Verpflegung);
    }
    Ok(einsaetze.len())
}

/// Eine bestätigte Helfer-Kopplung, deren Warnzeit im Fenster liegt.
#[derive(sqlx::FromRow)]
struct BaldAbgelaufen {
    einsatz_id: i64,
    anzeigename: String,
    laeuft_ab_at: String,
    /// Wer bestätigt hat; der ETB-Eintrag steht unter seinem Namen.
    von: i64,
}

/// Schreibt je Einsatz einen ETB-Eintrag für die bestätigten, offenen Helfer-Kopplungen eines
/// aktiven Einsatzes, deren Ende in `(seit, bis]` + [`HELFER_WARNUNG_MINUTEN`] liegt, und
/// verteilt ihn live. Liefert die Zahl der Einträge.
pub async fn warne_helfer(
    pool: &SqlitePool,
    live: &LiveHub,
    seit: DateTime<Utc>,
    bis: DateTime<Utc>,
) -> Result<usize, AppError> {
    let vorlauf = Duration::minutes(HELFER_WARNUNG_MINUTEN);
    let zeilen: Vec<BaldAbgelaufen> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT gk.einsatz_id, COALESCE(gk.anzeigename, gk.bezeichnung) AS anzeigename, \
                gk.laeuft_ab_at, COALESCE(gk.bestaetigt_von, gk.erstellt_von) AS von \
         FROM geraet_kopplung gk JOIN einsatz e ON e.id = gk.einsatz_id \
         WHERE gk.ansicht = 'helfer' AND gk.helfer_zustand = 'aktiv' \
           AND gk.widerrufen_at IS NULL AND gk.laeuft_ab_at > ? AND gk.laeuft_ab_at <= ? \
           AND e.status = 'aktiv' AND e.geloescht_at IS NULL AND {} \
         ORDER BY gk.einsatz_id, gk.laeuft_ab_at, gk.id",
        crate::einsatz::spiegel_filter::nicht_gespiegelt("gk.einsatz_id")
    )))
    .bind(crate::zeit::formatiere_utc(seit + vorlauf))
    .bind(crate::zeit::formatiere_utc(bis + vorlauf))
    .fetch_all(pool)
    .await?;
    let mut je_einsatz: Vec<(i64, i64, Vec<BaldAbgelaufen>)> = Vec::new();
    for z in zeilen {
        match je_einsatz.last_mut() {
            Some((eid, _, liste)) if *eid == z.einsatz_id => liste.push(z),
            _ => je_einsatz.push((z.einsatz_id, z.von, vec![z])),
        }
    }
    let mut n = 0;
    for (einsatz_id, von, liste) in je_einsatz {
        // Je Einsatz für sich: ein Fehler hier hielte sonst das Fenster an, und der nächste Takt
        // schriebe die Warnungen der übrigen Einsätze ein zweites Mal.
        match warne_einsatz(pool, einsatz_id, von, &liste).await {
            Ok(etb_id) => {
                live.publiziere(einsatz_id, etb_id);
                n += 1;
            }
            Err(e) => tracing::error!(error = %e, einsatz_id, "Helfer-Warnung nicht geschrieben"),
        }
    }
    Ok(n)
}

async fn warne_einsatz(
    pool: &SqlitePool,
    einsatz_id: i64,
    von: i64,
    liste: &[BaldAbgelaufen],
) -> Result<i64, AppError> {
    let startwert = crate::einsatz::einstellungen::etb_startwert(pool, einsatz_id).await?;
    // Zone und Darstellung des Einsatzes wie jeder andere Servertext (LLH-2278), nie UTC roh.
    let stil = crate::zeitdarstellung::zeitstil_laden(pool, einsatz_id).await?;
    let text = warnung_text(liste, &stil.mit_stellen());
    crate::write_retry!(pool, |conn| {
        crate::etb::system_audit_tx(conn, einsatz_id, von, startwert, &text).await
    })
}

/// Löscht die Personenposition abgelaufener Helfer-Kopplungen, leert das Profil beendeter
/// (LLH-2453, `helfer::ende::raeume_profil_beendeter`) und meldet je Person `personal`
/// und je Kopplung `helfer`. Liefert die Zahl der Personen.
pub async fn raeume_helfer(pool: &SqlitePool, live: &LiveHub) -> Result<usize, AppError> {
    let geraeumt = crate::write_retry!(pool, |conn| {
        // Stufe 2 (ADR-0111): Push-Anmeldungen beendeter Kopplungen gehen mit.
        crate::helfer::push::delete_ended(conn).await?;
        // LLH-2453: das Telefon fällt mit dem Ende, auch mit dem stillen Ablauf; am Hub das ganze
        // Profil der vermittelten Kopplung.
        crate::helfer::ende::raeume_profil_beendeter(conn).await?;
        crate::helfer::ende::raeume_abgelaufene(conn, None).await
    })?;
    for g in &geraeumt {
        live.publiziere_objekt(
            g.einsatz_id,
            LiveEvent::Personal,
            "personal_id",
            g.person_id,
        );
        live.publiziere_helfer(g.einsatz_id, g.kopplung_id);
    }
    Ok(geraeumt.len())
}

/// Löscht Meldungen der Vermittlung, die älter als `helfer::vermittlung::AUSGANG_ALTER_MAX`
/// sind oder an einer nicht mehr aktiven Instanzkopplung hängen, und beendet verwaiste vermittelte und ferne Kopplungen
/// (`helfer::vermittlung::hub::beende_verwaiste`, LLH-2392). Ein Fehler steht im Log und hält
/// den Takt nicht an.
pub async fn raeume_vermittlung(pool: &SqlitePool) {
    match crate::helfer::vermittlung::ausgang::delete_veraltet(pool).await {
        Ok(0) => {}
        Ok(anzahl) => {
            tracing::info!(
                anzahl,
                "Vermittlung: veraltete Meldungen ohne Zustellung gelöscht"
            );
        }
        Err(e) => tracing::warn!(error = %e, "Vermittlung: veraltete Meldungen nicht gelöscht"),
    }
    // Sichtungen der Helfer-App (LLH-2450): Stücke und Antworten nach 24 h.
    match crate::helfer::vermittlung::sichtung::delete_veraltet(pool).await {
        Ok(0) => {}
        Ok(anzahl) => {
            tracing::info!(anzahl, "Vermittlung: veraltete Sichtungsstücke gelöscht");
        }
        Err(e) => tracing::warn!(
            status = e.status().as_u16(),
            "Vermittlung: veraltete Sichtungsstücke nicht gelöscht"
        ),
    }
    match crate::helfer::vermittlung::hub::beende_verwaiste(pool).await {
        Ok(0) => {}
        Ok(anzahl) => tracing::info!(anzahl, "Vermittlung: verwaiste Kopplungen beendet"),
        Err(e) => tracing::warn!(error = %e, "Vermittlung: verwaiste Kopplungen nicht beendet"),
    }
}

/// ETB-Text der Vorwarnung; das Ende in Zone und Darstellung des Einsatzes (LLH-2278).
fn warnung_text(liste: &[BaldAbgelaufen], stil: &crate::zeitdarstellung::Zeitstil) -> String {
    let namen: Vec<String> = liste
        .iter()
        .map(|z| format!("„{}“", z.anzeigename))
        .collect();
    let ende = liste
        .last()
        .map(|z| stil.zeitpunkt_text(&z.laeuft_ab_at))
        .unwrap_or_default();
    match namen.as_slice() {
        [einer] => format!("Anmeldung von Helfer {einer} endet um {ende}."),
        _ => format!(
            "Anmeldung von {} Helfern endet bis {ende}: {}.",
            namen.len(),
            namen.join(", ")
        ),
    }
}

/// Führt das Fenster von Takt zu Takt. Es rückt nur nach einer gelungenen Prüfung vor: scheitert
/// die Abfrage, prüft der nächste Takt dasselbe Fenster mit, statt den Ablauf zu verlieren.
#[derive(Debug, Clone, Copy)]
pub struct AblaufFenster {
    letzter: DateTime<Utc>,
}

impl AblaufFenster {
    /// Beginnt bei `start`: Abläufe davor gelten als bekannt.
    pub fn ab(start: DateTime<Utc>) -> Self {
        Self { letzter: start }
    }

    /// Ein Takt bis `jetzt`: Abläufe an Verpflegungsstellen melden, Helfer vor dem Ablauf
    /// warnen, veraltete Meldungen der Vermittlung löschen und verwaiste vermittelte Kopplungen
    /// beenden. Liefert die Zahl der gemeldeten Einsätze (Verpflegung). Der ETB-Wächter
    /// (`etb::nachlauf::klammer`, `src/AGENTS.md`, „ETB live verteilen“) prüft die Warnungen; eine
    /// Lücke steht im Log.
    pub async fn takt(
        &mut self,
        pool: &SqlitePool,
        live: &LiveHub,
        jetzt: DateTime<Utc>,
    ) -> Result<usize, AppError> {
        let (ergebnis, luecken) = crate::etb::nachlauf::klammer(pool, async {
            let n = melde_abgelaufene(pool, live, self.letzter, jetzt).await?;
            warne_helfer(pool, live, self.letzter, jetzt).await?;
            raeume_helfer(pool, live).await?;
            raeume_vermittlung(pool).await;
            Ok::<_, AppError>(n)
        })
        .await;
        if !luecken.is_empty() {
            tracing::error!("{}", crate::etb::nachlauf::melde(&luecken));
        }
        let n = ergebnis?;
        self.letzter = jetzt;
        Ok(n)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::zeitdarstellung::{Zeitdarstellung, Zeitstil};

    fn kopplung(name: &str, ende: &str) -> BaldAbgelaufen {
        BaldAbgelaufen {
            einsatz_id: 1,
            anzeigename: name.to_string(),
            laeuft_ab_at: ende.to_string(),
            von: 1,
        }
    }

    /// LLH-2278: Das Ende steht in Zone und Darstellung des Einsatzes, nicht als UTC-Rohwert.
    #[test]
    fn warnung_nennt_ende_in_der_schreibweise_des_einsatzes() {
        let eine = [kopplung("Anna", "2026-12-03 13:30:00")];
        assert_eq!(
            warnung_text(&eine, &Zeitstil::VORGABE),
            "Anmeldung von Helfer „Anna“ endet um 031430dez26."
        );
        let datum = Zeitstil::new(chrono_tz::Europe::Berlin, Zeitdarstellung::DatumUhrzeit);
        let zwei = [
            kopplung("Anna", "2026-12-03 13:30:00"),
            kopplung("Ben", "2026-12-03 13:40:00"),
        ];
        assert_eq!(
            warnung_text(&zwei, &datum),
            "Anmeldung von 2 Helfern endet bis 03.12.26 14:40: „Anna“, „Ben“."
        );
    }
}
