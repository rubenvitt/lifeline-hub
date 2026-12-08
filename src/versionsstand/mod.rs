//! Versionsstand der Instanz (Spec `versionsstand`, Change neuigkeiten-versionshinweise).
//!
//! Der Server schreibt beim Start seine Version in eine Zeile je Instanz und erkennt daraus einen
//! Versionswechsel. Der Lesestand gilt je Person (LLH-2286) und steht im Benutzer-Einstellungsfach;
//! ein Versionswechsel lässt ihn unberührt, damit ein ungelesener Hinweis bestehen bleibt. Die
//! Übergänge stehen hier als reine Funktionen, die Persistenz in [`repo`].

pub mod repo;

use serde::Serialize;
use utoipa::ToSchema;

/// Die Antwort von `GET /api/release-notes` und `POST /api/release-notes/read`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct VersionsstandAnzeige {
    /// Die laufende Version des Servers.
    pub laufend: String,
    /// Die Version davor, nur wenn ein Versionswechsel stattfand.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub zuletzt_gestartet: Option<String>,
    /// Die Version, bis zu der die angemeldete Person die Neuigkeiten gelesen hat.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gelesen_bis: Option<String>,
}

/// Die Anzeige für eine Person mit ihrem eigenen Lesestand `eigener` (LLH-2286).
///
/// Ohne eigenen Lesestand gilt die zuletzt gestartete Version als gelesen: wer nach einem Update
/// dazukommt, sieht die letzte Aktualisierung einmal; auf einer Instanz ohne Versionswechsel gibt
/// es nichts zu lesen. Die Instanzspalte `gelesen_bis` zählt dabei nicht mehr; den Stand, den sie
/// trug, hat Migration 0433 jeder bestehenden Person als eigenen übernommen.
pub fn anzeige_fuer_person(stand: Versionsstand, eigener: Option<String>) -> VersionsstandAnzeige {
    let gelesen_bis = eigener
        .or_else(|| stand.zuletzt_gestartet.clone())
        .unwrap_or_else(|| stand.laufend.clone());
    VersionsstandAnzeige {
        laufend: stand.laufend,
        zuletzt_gestartet: stand.zuletzt_gestartet,
        gelesen_bis: Some(gelesen_bis),
    }
}

/// Der gespeicherte Stand einer Instanz.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Versionsstand {
    /// Die Version, die der Server zuletzt gestartet hat.
    pub laufend: String,
    /// Die Version davor, sobald ein Wechsel stattfand.
    pub zuletzt_gestartet: Option<String>,
    /// Bis LLH-2286 der Lesestand aller Personen; heute nur noch vom Start mitgeführt und nicht
    /// mehr gelesen (Quelle der Übernahme in Migration 0433).
    pub gelesen_bis: Option<String>,
}

/// Der Stand nach einem Start mit `laufend`.
///
/// Ohne Zeile legt der erste Start den Stand an und markiert die laufende Version als gelesen:
/// eine frische Instanz bekommt keinen Hinweis. Gleiche Version lässt alles stehen. Eine andere
/// Version schiebt die bisherige nach `zuletzt_gestartet`, und `gelesen_bis` bleibt.
pub fn nach_start(bisher: Option<&Versionsstand>, laufend: &str) -> Versionsstand {
    match bisher {
        None => Versionsstand {
            laufend: laufend.to_owned(),
            zuletzt_gestartet: None,
            gelesen_bis: Some(laufend.to_owned()),
        },
        Some(stand) if stand.laufend == laufend => stand.clone(),
        Some(stand) => Versionsstand {
            laufend: laufend.to_owned(),
            zuletzt_gestartet: Some(stand.laufend.clone()),
            gelesen_bis: stand.gelesen_bis.clone(),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn stand(laufend: &str, zuletzt: Option<&str>, gelesen: Option<&str>) -> Versionsstand {
        Versionsstand {
            laufend: laufend.into(),
            zuletzt_gestartet: zuletzt.map(Into::into),
            gelesen_bis: gelesen.map(Into::into),
        }
    }

    #[test]
    fn erster_start_markiert_die_laufende_version_als_gelesen() {
        assert_eq!(
            nach_start(None, "1.0.0-alpha.106"),
            stand("1.0.0-alpha.106", None, Some("1.0.0-alpha.106"))
        );
    }

    #[test]
    fn gleiche_version_nach_neustart_aendert_nichts() {
        let bisher = stand(
            "1.0.0-alpha.106",
            Some("1.0.0-alpha.100"),
            Some("1.0.0-alpha.100"),
        );
        assert_eq!(nach_start(Some(&bisher), "1.0.0-alpha.106"), bisher);
    }

    #[test]
    fn update_schiebt_die_alte_version_und_laesst_den_lesestand() {
        let bisher = stand("1.0.0-alpha.100", None, Some("1.0.0-alpha.100"));
        assert_eq!(
            nach_start(Some(&bisher), "1.0.0-alpha.106"),
            stand(
                "1.0.0-alpha.106",
                Some("1.0.0-alpha.100"),
                Some("1.0.0-alpha.100")
            )
        );
    }

    #[test]
    fn der_eigene_lesestand_gilt_vor_allem_anderen() {
        let instanz = stand(
            "1.0.0-alpha.106",
            Some("1.0.0-alpha.100"),
            Some("1.0.0-alpha.90"),
        );
        assert_eq!(
            anzeige_fuer_person(instanz, Some("1.0.0-alpha.106".into())).gelesen_bis,
            Some("1.0.0-alpha.106".into())
        );
    }

    #[test]
    fn ohne_eigenen_lesestand_gilt_die_vorversion_gelesen() {
        // Die Instanzspalte `gelesen_bis` zählt nicht mehr: sie ist nur noch die Quelle der
        // Übernahme (Migration 0433).
        let instanz = stand(
            "1.0.0-alpha.106",
            Some("1.0.0-alpha.100"),
            Some("1.0.0-alpha.90"),
        );
        let anzeige = anzeige_fuer_person(instanz, None);
        assert_eq!(anzeige.gelesen_bis, Some("1.0.0-alpha.100".into()));
        assert_eq!(anzeige.zuletzt_gestartet, Some("1.0.0-alpha.100".into()));
        assert_eq!(anzeige.laufend, "1.0.0-alpha.106");
    }

    #[test]
    fn ohne_eigenen_lesestand_und_ohne_versionswechsel_ist_alles_gelesen() {
        let instanz = stand("1.0.0-alpha.106", None, None);
        assert_eq!(
            anzeige_fuer_person(instanz, None).gelesen_bis,
            Some("1.0.0-alpha.106".into())
        );
    }

    #[test]
    fn wechsel_in_den_stabilen_kanal_zaehlt_als_versionswechsel() {
        let bisher = stand("1.0.0-alpha.106", None, Some("1.0.0-alpha.106"));
        assert_eq!(
            nach_start(Some(&bisher), "1.0.0"),
            stand("1.0.0", Some("1.0.0-alpha.106"), Some("1.0.0-alpha.106"))
        );
    }
}
