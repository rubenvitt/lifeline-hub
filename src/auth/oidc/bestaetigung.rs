//! Bestätigung der Sitzung über den Identitätsanbieter (LLH-2174): Die Person meldet sich beim
//! IdP erneut an (`prompt=login`, `max_age=0`); die Sitzung gilt nur dann als bestätigt, wenn es
//! dasselbe Konto ist und die `auth_time` des IdP frisch ist. Die Prüfung ist rein, damit sie ohne
//! Netz testbar bleibt.

use chrono::{DateTime, Duration, Utc};

/// So alt darf die letzte Anmeldung beim IdP höchstens sein.
const MAX_ALTER: Duration = Duration::minutes(5);

/// Erlaubte Uhrenabweichung zwischen IdP und Server, falls die `auth_time` in der Zukunft liegt.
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
    /// Die Anmeldung beim IdP liegt zu lange zurück oder `auth_time` fehlt.
    NichtFrisch,
}

/// Ob die Anmeldung beim IdP höchstens 5 Minuten zurückliegt. Fehlt `auth_time`, gilt sie nicht
/// als frisch.
pub fn auth_time_frisch(auth_time: Option<DateTime<Utc>>, jetzt: DateTime<Utc>) -> bool {
    let Some(auth_time) = auth_time else {
        return false;
    };
    let alter = jetzt - auth_time;
    alter <= MAX_ALTER && alter >= -ABWEICHUNG
}

/// Prüft, ob der IdP-Login (`gefunden` = Konto zu `(issuer, subject)`) die erwartete Person
/// frisch angemeldet hat.
pub fn pruefe_sso_bestaetigung(
    erwartet: &SsoBestaetigung,
    gefunden: Option<i64>,
    auth_time: Option<DateTime<Utc>>,
    jetzt: DateTime<Utc>,
) -> Result<(), SsoAbweisung> {
    if gefunden != Some(erwartet.benutzer_id) {
        return Err(SsoAbweisung::FalschesKonto);
    }
    if !auth_time_frisch(auth_time, jetzt) {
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
        assert!(!auth_time_frisch(None, Utc::now()));
    }

    #[test]
    fn auth_time_sechs_minuten_ist_nicht_frisch() {
        let jetzt = Utc::now();
        assert!(!auth_time_frisch(Some(jetzt - Duration::minutes(6)), jetzt));
    }

    #[test]
    fn auth_time_vier_minuten_ist_frisch() {
        let jetzt = Utc::now();
        assert!(auth_time_frisch(Some(jetzt - Duration::minutes(4)), jetzt));
    }

    #[test]
    fn auth_time_weit_in_der_zukunft_ist_nicht_frisch() {
        let jetzt = Utc::now();
        assert!(!auth_time_frisch(
            Some(jetzt + Duration::minutes(10)),
            jetzt
        ));
    }

    #[test]
    fn fremdes_konto_wird_abgewiesen() {
        let jetzt = Utc::now();
        assert_eq!(
            pruefe_sso_bestaetigung(&erwartet(), Some(8), Some(jetzt), jetzt),
            Err(SsoAbweisung::FalschesKonto)
        );
        assert_eq!(
            pruefe_sso_bestaetigung(&erwartet(), None, Some(jetzt), jetzt),
            Err(SsoAbweisung::FalschesKonto)
        );
    }

    #[test]
    fn altes_konto_wird_als_nicht_frisch_abgewiesen() {
        let jetzt = Utc::now();
        assert_eq!(
            pruefe_sso_bestaetigung(&erwartet(), Some(7), None, jetzt),
            Err(SsoAbweisung::NichtFrisch)
        );
    }

    #[test]
    fn passendes_frisches_konto_wird_bestaetigt() {
        let jetzt = Utc::now();
        assert_eq!(
            pruefe_sso_bestaetigung(&erwartet(), Some(7), Some(jetzt), jetzt),
            Ok(())
        );
    }
}
