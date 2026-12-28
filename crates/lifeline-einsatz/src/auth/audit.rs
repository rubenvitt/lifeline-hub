//! Auth-Audit-Spur (LFH-249/F30): wer sich wann angemeldet hat — und wer es vergeblich
//! versucht hat.
//!
//! Vorher hinterließen Login und Logout keinerlei Spur: ein fehlgeschlagener
//! Anmeldeversuch war nach Abschluss des Requests nicht mehr nachweisbar, Brute-Force
//! gegen das ELW-Login damit unsichtbar. Für ein Führungssystem im Behördenbetrieb ist
//! das eine Frage, die beantwortbar sein muss.
//!
//! **Warum eine Tabelle und nicht nur `tracing`:** nur so ist die Spur revisionssicher,
//! im Backup enthalten und über die API auswertbar — der Unterschied zwischen einer
//! Debugging-Hilfe und einem Zugriffsnachweis. Zusätzlich geht jedes Ereignis in den
//! `tracing`-Log, wo es im Request-Span (Methode, Pfad, Request-ID) landet. Gelesen wird die
//! Spur über `GET /api/access-log/logins` (System-Admin, LFH-1097, [`liste`]).
//!
//! **Personenbezug:** Benutzername und IP sind personenbezogene Daten. Anders als die
//! Einsatzdaten hängen sie an keiner Einsatz-Aufbewahrungsfrist, brauchen also eine
//! eigene — [`AUFBEWAHRUNG_TAGE`], durchgesetzt von [`purge_abgelaufene`] im
//! Purge-Scheduler.

use crate::auth::benutzername;
use crate::auth::spur::SpurFilter;
use crate::auth::spur_nachholen;
use crate::wire_enum::wire_enum;
use serde::Serialize;
use sqlx::{QueryBuilder, Sqlite, SqlitePool};
use utoipa::ToSchema;

/// Aufbewahrungsfrist der Audit-Spur in Tagen.
///
/// Abwägung: lang genug, um einen Vorfall rückwirkend zu untersuchen (ein Angriff fällt
/// selten am selben Tag auf), kurz genug, dass keine unbegrenzte Sammlung
/// personenbezogener Anmeldedaten entsteht.
pub const AUFBEWAHRUNG_TAGE: i64 = 90;

wire_enum! {
    /// Protokolliertes Anmelde-Ereignis. Die Wire-Werte stehen als CHECK in
    /// `migrations/0091_auth_audit.sql`, erweitert in `0143_auth_audit_passwortwechsel.sql`,
    /// `0169_auth_audit_sitzung_beendet.sql`, `0401_totp_einrichtung.sql` und
    /// `0405_passkey_bestaetigung.sql` — beide Seiten müssen zusammenpassen (Test
    /// `jede_variante_passiert_den_db_check`). Zugleich Schema-Anker der Union in
    /// [`AnmeldeEintragAnzeige`] (LFH-120).
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum Ereignis {
        LoginOk => "login_ok",
        LoginFehlgeschlagen => "login_fehlgeschlagen",
        Logout => "logout",
        /// Selbst gewechseltes Passwort (LFH-827), nach dem Commit des neuen Hashes.
        PasswortGeaendert => "passwort_geaendert",
        /// Passwortwechsel mit falschem Alt-Passwort abgewiesen (LFH-827). In einer gültigen
        /// Sitzung ist das das Muster einer übernommenen Sitzung, die das Konto kapern will.
        PasswortWechselAbgewiesen => "passwort_wechsel_abgewiesen",
        /// Eine Person hat eine ihrer anderen Sitzungen über die Sitzungsliste beendet (LFH-1092),
        /// ein Eintrag je Sitzung. Beendet ein Admin, steht es in `admin_audit`.
        SitzungBeendet => "sitzung_beendet",
        /// Die Person hat ihren zweiten Faktor (TOTP) im Profil eingerichtet und bestätigt
        /// (LLH-2175), nach dem Speichern der Recovery-Codes.
        ZweitfaktorAktiviert => "zweitfaktor_aktiviert",
        /// Einrichtung des zweiten Faktors abgewiesen (LLH-2175): falsches Passwort beim Start
        /// (Anmeldeweg `passwort`) oder falscher Code beim Bestätigen (Anmeldeweg `totp`). In einer
        /// gültigen Sitzung das Muster einer übernommenen Sitzung, die einen fremden
        /// Authenticator einrichten will.
        ZweitfaktorEinrichtungAbgewiesen => "zweitfaktor_einrichtung_abgewiesen",
        /// Ein Passkey wurde im Konto registriert (LLH-2174).
        PasskeyRegistriert => "passkey_registriert",
        /// Ein Passkey wurde aus dem Konto entfernt (LLH-2174).
        PasskeyEntfernt => "passkey_entfernt",
        /// Eine Bestätigung der Sitzung wurde abgewiesen (LLH-2174), etwa mit falschem Passwort.
        BestaetigungAbgewiesen => "bestaetigung_abgewiesen",
    }
}

/// Ein Audit-Ereignis. `benutzername` trägt beim Passwort-Fehlschlag den VERSUCHTEN Namen (der
/// womöglich gar nicht existiert — genau das ist die interessante Information einer
/// Brute-Force-Spur). `benutzer_id` steht bei Erfolg und bei einem Fehlschlag, dessen Benutzer
/// der Server schon selbst festgestellt hat, etwa am Zweitfaktor nach bestandenem Passwort
/// (LFH-792). Die Passwort-Ereignisse entstehen in einer angemeldeten Sitzung und tragen deshalb
/// immer beides.
#[derive(Debug, Clone)]
pub struct AuditEintrag<'a> {
    pub ereignis: Ereignis,
    pub benutzername: Option<&'a str>,
    pub benutzer_id: Option<i64>,
    pub peer_ip: Option<String>,
    pub provider: &'a str,
}

/// Schreibt ein Audit-Ereignis. Der Benutzername geht gekürzt hinein
/// ([`crate::auth::benutzername::fuer_protokoll`], LFH-921): ein versuchter Name bleibt 90 Tage
/// liegen, und kein Aufrufer soll die Grenze selbst einhalten müssen.
///
/// `org_id` hält der Server selbst fest (LLH-1151): die Org des Kontos aus `benutzer_id`, sonst
/// die des Kontos, dessen Name dem versuchten entspricht (ungekürzt, wie der Login vergleicht),
/// sonst keine. Ohne Org ist der Eintrag serverweit ([`liste`]).
///
/// **Schlägt bewusst nie nach außen durch.** Einen Einsatzkräfte-Login zu verweigern, weil die
/// Audit-Tabelle klemmt, wäre im Feld der schlechtere Ausgang. Scheitert das Schreiben, holt der
/// Server den Eintrag mit seinem Zeitpunkt nach (LLH-2629, [`crate::auth::spur_nachholen`]); was
/// trotzdem verloren geht, meldet er laut.
pub async fn schreibe(pool: &SqlitePool, eintrag: AuditEintrag<'_>) {
    let zeile = AnmeldeZeile {
        ereignis: eintrag.ereignis,
        benutzername: eintrag.benutzername.map(str::to_string),
        benutzer_id: eintrag.benutzer_id,
        peer_ip: eintrag.peer_ip,
        provider: eintrag.provider.to_string(),
        zeitpunkt: crate::zeit::jetzt(),
    };
    spur_nachholen::schreiben(pool, spur_nachholen::Zeile::Anmeldung(zeile)).await;
}

/// Ein Eintrag der Anmeldespur, fertig zum Einfügen (LLH-2629): der Zeitpunkt ist der des
/// Ereignisses, auch wenn der Eintrag erst später nachgeholt wird.
#[derive(Debug, Clone)]
pub(crate) struct AnmeldeZeile {
    pub ereignis: Ereignis,
    /// Ungekürzt: gekürzt wird beim Einfügen, die Org sucht der Server mit dem vollen Namen.
    pub benutzername: Option<String>,
    pub benutzer_id: Option<i64>,
    pub peer_ip: Option<String>,
    pub provider: String,
    pub zeitpunkt: String,
}

impl AnmeldeZeile {
    pub(crate) async fn einfuegen(&self, pool: &SqlitePool) -> Result<(), sqlx::Error> {
        sqlx::query(
            "INSERT INTO auth_audit (zeitpunkt, ereignis, benutzername, benutzer_id, peer_ip, provider, org_id)
             VALUES (?, ?, ?, ?, ?, ?, COALESCE(
                 (SELECT org_id FROM benutzer WHERE id = ?),
                 (SELECT org_id FROM benutzer WHERE benutzername = ? COLLATE NOCASE)))",
        )
        .bind(&self.zeitpunkt)
        .bind(self.ereignis.as_str())
        .bind(
            self.benutzername
                .as_deref()
                .map(crate::auth::benutzername::fuer_protokoll),
        )
        .bind(self.benutzer_id)
        .bind(self.peer_ip.as_deref())
        .bind(&self.provider)
        .bind(self.benutzer_id)
        .bind(self.benutzername.as_deref().map(str::trim))
        .execute(pool)
        .await?;
        Ok(())
    }
}

/// Eine Zeile der Anmeldespur, wie die Verwaltung sie liest (LFH-1097).
#[derive(Debug, Clone, Serialize, sqlx::FromRow, ToSchema)]
pub struct AnmeldeEintragAnzeige {
    pub id: i64,
    /// UTC im SQLite-Format `YYYY-MM-DD HH:MM:SS`.
    pub zeitpunkt: String,
    #[schema(value_type = Ereignis)]
    pub ereignis: String,
    /// Angemeldeter oder VERSUCHTER Name, gekürzt.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub benutzername: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub benutzer_id: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub peer_ip: Option<String>,
    /// Anmeldeweg ([`crate::auth::provider::Anmeldeweg`]).
    #[schema(value_type = crate::auth::provider::Anmeldeweg)]
    pub provider: String,
}

/// Liest die Anmeldespur der Org `org_id`, neueste zuerst (LLH-1151): ihre Einträge und die
/// serverweiten (versuchte Namen ohne Konto), nie die einer anderen Org. `konto` trifft jeden
/// protokollierten Namen, der ihn enthält, auch einen versuchten, zu dem es kein Konto gibt.
///
/// Manche Ereignisse schreiben nur `benutzer_id` (Abmeldung, Code-Tausch, Gerätekopplung): ihr
/// Name kommt aus dem Konto, gekürzt wie [`benutzername::fuer_protokoll`], damit Anzeige und
/// Kontofilter sie wie jede andere Zeile behandeln.
pub async fn liste(
    pool: &SqlitePool,
    org_id: i64,
    filter: &SpurFilter,
    ereignis: Option<Ereignis>,
) -> Result<Vec<AnmeldeEintragAnzeige>, sqlx::Error> {
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(format!(
        "SELECT * FROM (SELECT a.id, a.zeitpunkt, a.ereignis, \
         COALESCE(a.benutzername, CASE WHEN length(b.benutzername) > {n} \
           THEN substr(b.benutzername, 1, {n}) || '…' ELSE b.benutzername END) AS benutzername, \
         a.benutzer_id, a.peer_ip, a.provider, a.org_id \
         FROM auth_audit a LEFT JOIN benutzer b ON b.id = a.benutzer_id) \
         WHERE (org_id IS NULL OR org_id = ",
        n = benutzername::PROTOKOLL_LAENGE
    ));
    qb.push_bind(org_id);
    qb.push(")");
    if let Some(ereignis) = ereignis {
        qb.push(" AND ereignis = ");
        qb.push_bind(ereignis.as_str());
    }
    if let Some(konto) = &filter.konto {
        qb.push(" AND ");
        SpurFilter::konto_enthalten(&mut qb, "benutzername", konto);
    }
    filter.zeitraum_und_cursor(&mut qb);
    filter.ordnung_und_seite(&mut qb);
    qb.build_query_as().fetch_all(pool).await
}

/// Löscht Audit-Einträge, deren Aufbewahrungsfrist abgelaufen ist. Liefert die Anzahl.
/// Idempotent — ein zweiter Lauf ohne neue Fälligkeiten liefert 0.
pub async fn purge_abgelaufene(pool: &SqlitePool) -> Result<u64, sqlx::Error> {
    let ergebnis =
        sqlx::query("DELETE FROM auth_audit WHERE zeitpunkt < datetime('now', ? || ' days')")
            .bind(format!("-{AUFBEWAHRUNG_TAGE}"))
            .execute(pool)
            .await?;
    Ok(ergebnis.rows_affected())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    /// Beweist, dass jede Enum-Variante den DB-CHECK passiert. Ein Tippfehler in
    /// `as_str()` oder ein neuer Wert ohne Migrations-Nachzug fällt hier auf — sonst erst
    /// im Betrieb, und zwar als stiller Verlust genau der Ereignisse, die man braucht.
    #[tokio::test]
    async fn jede_variante_passiert_den_db_check() {
        let pool = db::test_pool().await;

        // Über `ALLE`, nicht über eine Handliste: eine neue Variante ist damit automatisch dabei.
        for ereignis in Ereignis::ALLE {
            schreibe(
                &pool,
                AuditEintrag {
                    ereignis,
                    benutzername: Some("tester"),
                    benutzer_id: None,
                    peer_ip: Some("127.0.0.1".to_string()),
                    provider: "passwort",
                },
            )
            .await;
        }

        let anzahl: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM auth_audit")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(
            anzahl,
            Ereignis::ALLE.len() as i64,
            "jede Ereignis-Variante muss den CHECK passieren (migrations/0091, erweitert in 0143, 0169, 0401)"
        );
    }

    /// Ein langer versuchter Name liegt 90 Tage in der Tabelle; geschrieben wird er gekürzt.
    #[tokio::test]
    async fn langer_name_wird_gekuerzt_geschrieben() {
        let pool = db::test_pool().await;
        let lang = "x".repeat(100);

        schreibe(
            &pool,
            AuditEintrag {
                ereignis: Ereignis::LoginFehlgeschlagen,
                benutzername: Some(&lang),
                benutzer_id: None,
                peer_ip: None,
                provider: "passwort",
            },
        )
        .await;

        let gespeichert: String = sqlx::query_scalar("SELECT benutzername FROM auth_audit")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(gespeichert, format!("{}…", "x".repeat(64)));
    }

    #[tokio::test]
    async fn purge_loescht_nur_abgelaufene() {
        let pool = db::test_pool().await;

        // Frisch (bleibt) und deutlich zu alt (fliegt).
        sqlx::query(
            "INSERT INTO auth_audit (zeitpunkt, ereignis, provider) VALUES
             (datetime('now'), 'login_ok', 'passwort'),
             (datetime('now', '-200 days'), 'login_fehlgeschlagen', 'passwort')",
        )
        .execute(&pool)
        .await
        .unwrap();

        let geloescht = purge_abgelaufene(&pool).await.unwrap();
        assert_eq!(
            geloescht, 1,
            "nur der abgelaufene Eintrag darf gelöscht werden"
        );

        let rest: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM auth_audit")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(rest, 1);

        // Idempotenz: ein zweiter Lauf findet nichts mehr.
        assert_eq!(purge_abgelaufene(&pool).await.unwrap(), 0);
    }
}
