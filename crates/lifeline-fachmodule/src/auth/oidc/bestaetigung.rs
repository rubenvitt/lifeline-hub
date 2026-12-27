//! Bestätigung der Sitzung über den Identitätsanbieter (LLH-2174): Die Person meldet sich beim
//! IdP erneut an (`prompt=login`, `max_age=0`); die Sitzung gilt nur dann als bestätigt, wenn es
//! dasselbe Konto ist und die `auth_time` des IdP nach dem Start des Flows liegt. Die Prüfung ist
//! rein, damit sie ohne Netz testbar bleibt.

use chrono::{DateTime, Duration, Utc};

/// Erlaubte Uhrenabweichung zwischen IdP und Server, in beide Richtungen.
const ABWEICHUNG: Duration = Duration::seconds(60);

/// Was der Start einer Bestätigung im State-Speicher ablegt: wer bestätigt und welche Sitzung.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SsoBestaetigung {
    pub benutzer_id: i64,
    pub kennung: String,
}

/// Warum eine Bestätigung abgewiesen wird.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SsoAbweisung {
    /// Der IdP hat ein anderes (oder kein gebundenes) Konto angemeldet.
    FalschesKonto,
    /// Die Anmeldung beim IdP liegt vor dem Start des Flows, in der Zukunft, oder `auth_time`
    /// fehlt.
    NichtFrisch,
}

/// Ob sich die Person beim IdP nach dem Start dieses Flows (`gestartet_at`) angemeldet hat, bis
/// auf [`ABWEICHUNG`] genau. Eine ältere `auth_time` kommt von einem IdP, der `prompt=login`
/// übergeht und sich an die Person erinnert; dann hat niemand etwas eingegeben. Fehlt
/// `auth_time`, gilt die Anmeldung nicht als frisch. Eine Obergrenze für das Alter braucht es
/// nicht: der State-Eintrag lebt nur kurz (`oidc::state::TTL`).
pub fn auth_time_frisch(
    auth_time: Option<DateTime<Utc>>,
    gestartet_at: DateTime<Utc>,
    jetzt: DateTime<Utc>,
) -> bool {
    let Some(auth_time) = auth_time else {
        return false;
    };
    auth_time >= gestartet_at - ABWEICHUNG && auth_time <= jetzt + ABWEICHUNG
}

/// Prüft, ob der IdP-Login (`gefunden` = Konto zu `(issuer, subject)`) die erwartete Person nach
/// dem Start des Flows (`gestartet_at`) angemeldet hat.
pub fn pruefe_sso_bestaetigung(
    erwartet: &SsoBestaetigung,
    gefunden: Option<i64>,
    auth_time: Option<DateTime<Utc>>,
    gestartet_at: DateTime<Utc>,
    jetzt: DateTime<Utc>,
) -> Result<(), SsoAbweisung> {
    if gefunden != Some(erwartet.benutzer_id) {
        return Err(SsoAbweisung::FalschesKonto);
    }
    if !auth_time_frisch(auth_time, gestartet_at, jetzt) {
        return Err(SsoAbweisung::NichtFrisch);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn erwartet() -> SsoBestaetigung {
        SsoBestaetigung {
            benutzer_id: 7,
            kennung: "k".to_string(),
        }
    }

    #[test]
    fn auth_time_fehlt_ist_nicht_frisch() {
        let jetzt = Utc::now();
        assert!(!auth_time_frisch(None, jetzt, jetzt));
    }

    #[test]
    fn auth_time_vor_dem_start_ist_nicht_frisch() {
        // Ein IdP, der `prompt=login` übergeht, liefert die Zeit der letzten echten Anmeldung.
        let jetzt = Utc::now();
        let start = jetzt - Duration::seconds(20);
        assert!(!auth_time_frisch(
            Some(start - Duration::minutes(2)),
            start,
            jetzt
        ));
    }

    #[test]
    fn auth_time_knapp_vor_dem_start_gilt_als_uhrenabweichung() {
        let jetzt = Utc::now();
        let start = jetzt - Duration::seconds(20);
        assert!(auth_time_frisch(
            Some(start - Duration::seconds(30)),
            start,
            jetzt
        ));
    }

    #[test]
    fn auth_time_nach_dem_start_ist_frisch() {
        let jetzt = Utc::now();
        let start = jetzt - Duration::seconds(20);
        assert!(auth_time_frisch(
            Some(start + Duration::seconds(10)),
            start,
            jetzt
        ));
    }

    #[test]
    fn langsame_anmeldung_nach_dem_start_ist_frisch() {
        // Die alte Grenze von fünf Minuten entfällt; der State lebt ohnehin nur kurz.
        let jetzt = Utc::now();
        let start = jetzt - Duration::minutes(8);
        assert!(auth_time_frisch(
            Some(jetzt - Duration::minutes(7)),
            start,
            jetzt
        ));
    }

    #[test]
    fn auth_time_weit_in_der_zukunft_ist_nicht_frisch() {
        let jetzt = Utc::now();
        assert!(!auth_time_frisch(
            Some(jetzt + Duration::minutes(10)),
            jetzt,
            jetzt
        ));
    }

    #[test]
    fn fremdes_konto_wird_abgewiesen() {
        let jetzt = Utc::now();
        assert_eq!(
            pruefe_sso_bestaetigung(&erwartet(), Some(8), Some(jetzt), jetzt, jetzt),
            Err(SsoAbweisung::FalschesKonto)
        );
        assert_eq!(
            pruefe_sso_bestaetigung(&erwartet(), None, Some(jetzt), jetzt, jetzt),
            Err(SsoAbweisung::FalschesKonto)
        );
    }

    #[test]
    fn ohne_auth_time_wird_als_nicht_frisch_abgewiesen() {
        let jetzt = Utc::now();
        assert_eq!(
            pruefe_sso_bestaetigung(&erwartet(), Some(7), None, jetzt, jetzt),
            Err(SsoAbweisung::NichtFrisch)
        );
    }

    #[test]
    fn anmeldung_vor_dem_start_wird_als_nicht_frisch_abgewiesen() {
        let jetzt = Utc::now();
        assert_eq!(
            pruefe_sso_bestaetigung(
                &erwartet(),
                Some(7),
                Some(jetzt - Duration::minutes(3)),
                jetzt - Duration::seconds(10),
                jetzt
            ),
            Err(SsoAbweisung::NichtFrisch)
        );
    }

    #[test]
    fn passendes_frisches_konto_wird_bestaetigt() {
        let jetzt = Utc::now();
        assert_eq!(
            pruefe_sso_bestaetigung(&erwartet(), Some(7), Some(jetzt), jetzt, jetzt),
            Ok(())
        );
    }
}
