//! Eigene Einsatzrollen der Organisation (LLH-2282, Entwurf
//! `docs/superpowers/specs/2026-12-07-ryz4tkb6-rechtematrix-einsatzrollen-design.md`, §3 und §4).
//!
//! Eine eigene Rolle ist ein Name mit einer Rechtemenge aus dem Katalog [`crate::einsatz::recht`].
//! Die mitgelieferten Rollen stehen nicht hier, sondern im Code ([`recht::mitgeliefert`]), damit
//! sie neue Module mitbekommen. Zugewiesen wird eine eigene Rolle über
//! `einsatz::repo::setze_mitgliedschaft` mit `RollenZuweisung::Eigene`; die Mitgliedschaft trägt
//! dann einen Abzug von Name und Rechten, der am Spiegel ohne diese Tabelle lesbar bleibt.
//!
//! [`recht::mitgeliefert`]: crate::einsatz::recht::mitgeliefert

pub mod repo;

use crate::einsatz::recht::{mitgeliefert, Rechte};
use crate::einsatz::EinsatzRolle;

/// Eine eigene Einsatzrolle der Organisation, wie sie gespeichert ist.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Einsatzrolle {
    pub id: i64,
    pub org_id: i64,
    pub name: String,
    pub beschreibung: Option<String>,
    pub rechte: Rechte,
    /// Stand des Rechtekatalogs beim letzten Speichern (`recht::KATALOG_STAND`); ist der Katalog
    /// neuer, kennt die Rolle seine neuen Rechte nicht (fail-closed).
    pub katalog_stand: i64,
}

/// Felder einer Rolle beim Anlegen und Ändern, schon geprüft (Name getrimmt und nicht leer,
/// Rechte aus dem Katalog).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EinsatzrolleEingabe {
    pub name: String,
    pub beschreibung: Option<String>,
    pub rechte: Rechte,
}

/// Eine Rechtemenge als Spaltenwert (`einsatzrolle.rechte`, `einsatz_mitgliedschaft.rechte`):
/// JSON-Array der Wire-Schlüssel, jedes `write` um sein `record` ergänzt.
pub fn rechte_als_spalte(rechte: &Rechte) -> String {
    serde_json::Value::from(rechte.clone().vervollstaendigt().keys()).to_string()
}

/// Liest eine Rechte-Spalte. Fail-closed: ein Schlüssel, den der Katalog nicht (mehr) kennt,
/// fällt weg, und ein Wert, der kein Array aus Texten ist, ergibt keine Rechte; beides steht als
/// Warnung im Log.
pub fn rechte_aus_spalte(json: &str) -> Rechte {
    let keys: Vec<String> = match serde_json::from_str(json) {
        Ok(keys) => keys,
        Err(e) => {
            tracing::warn!(fehler = %e, "Rechte-Spalte unlesbar, gilt als leer");
            return Rechte::default();
        }
    };
    match Rechte::aus_keys(&keys) {
        Ok(rechte) => rechte,
        Err(unbekannt) => {
            tracing::warn!(
                ?unbekannt,
                "Rechte-Spalte nennt unbekannte Rechte, sie fallen weg"
            );
            let bekannt: Vec<String> = keys
                .into_iter()
                .filter(|k| !unbekannt.contains(k))
                .collect();
            Rechte::aus_keys(&bekannt).unwrap_or_default()
        }
    }
}

/// Die wirksamen Rechte einer Mitgliedschaft (Entwurf §4): der Abzug aus der Spalte `rechte`, bei
/// NULL (mitgelieferte Rolle) die Rechte der Rolle in `einsatz_rolle` aus dem Code.
pub fn rechte_der_mitgliedschaft(einsatz_rolle: EinsatzRolle, spalte: Option<&str>) -> Rechte {
    match spalte {
        Some(json) => rechte_aus_spalte(json),
        None => mitgeliefert(einsatz_rolle),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rechte(keys: &[&str]) -> Rechte {
        let keys: Vec<String> = keys.iter().map(|k| k.to_string()).collect();
        Rechte::aus_keys(&keys).unwrap()
    }

    #[test]
    fn rechte_spalte_ergaenzt_record_und_liest_sich_zurueck() {
        let spalte = rechte_als_spalte(&rechte(&["module:etb:write", "incident:edit"]));
        assert_eq!(
            spalte,
            r#"["module:etb:record","module:etb:write","incident:edit"]"#
        );
        assert_eq!(
            rechte_aus_spalte(&spalte),
            rechte(&["module:etb:write", "module:etb:record", "incident:edit"])
        );
    }

    #[test]
    fn mitgliedschaft_ohne_abzug_traegt_die_mitgelieferte_rolle() {
        assert_eq!(
            rechte_der_mitgliedschaft(EinsatzRolle::Mitarbeit, None),
            mitgeliefert(EinsatzRolle::Mitarbeit)
        );
        assert_eq!(
            rechte_der_mitgliedschaft(EinsatzRolle::Einsatzleitung, Some(r#"["incident:edit"]"#)),
            rechte(&["incident:edit"])
        );
    }

    #[test]
    fn unbekannte_rechte_fallen_beim_lesen_weg() {
        assert_eq!(
            rechte_aus_spalte(r#"["incident:edit","module:gibtsnicht:write"]"#),
            rechte(&["incident:edit"])
        );
        assert_eq!(rechte_aus_spalte("kein json"), Rechte::default());
        assert_eq!(rechte_aus_spalte(r#"{"a":1}"#), Rechte::default());
    }
}
