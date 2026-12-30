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

use crate::einsatz::modul::{ist_ausblendbar, MODUL_KEYS};
use crate::einsatz::recht::{mitgeliefert, EinsatzRecht, Rechte};
use crate::einsatz::EinsatzRolle;
use crate::error::AppError;

/// Höchstlänge des Namens einer Einsatzrolle (Zeichen nach dem Trimmen, LFH-937).
pub const NAME_MAX: usize = 60;
/// Höchstlänge der Kurzbeschreibung.
pub const BESCHREIBUNG_MAX: usize = 200;
/// Höchstzahl der Rechte in einer Anfrage (vor dem Entdoppeln); der Katalog hat weniger.
pub const RECHTE_MAX: usize = 200;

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
/// JSON-Array der Wire-Schlüssel, jedes `write` um sein `record` und jedes `write` und `record`
/// um sein `read` ergänzt (LLH-2526).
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

/// Prüft die Rechte einer Rolle beim Speichern (Entwurf §1): jeder Schlüssel aus dem Katalog,
/// sonst 400 mit den unbekannten (das Feld für sich, `src/AGENTS.md`, Statuscode-Konvention);
/// Schreiben schließt Erfassen ein, beide schließen Lesen ein (LLH-2526): ein `write` ohne sein
/// `record` oder ein `write`/`record` ohne sein `read` ist 422 mit den fehlenden (ein
/// Zusammenhang). Eine zu lange Liste ist 400.
pub fn pruefe_rechte(keys: &[String]) -> Result<Rechte, AppError> {
    if keys.len() > RECHTE_MAX {
        return Err(AppError::Validation(format!(
            "Höchstens {RECHTE_MAX} Rechte je Rolle"
        )));
    }
    let rechte = Rechte::aus_keys(keys).map_err(|unbekannt| {
        AppError::Validation(format!("Unbekannte Rechte: {}", unbekannt.join(", ")))
    })?;
    let gesetzt = rechte.keys();
    let fehlend: Vec<String> = rechte
        .clone()
        .vervollstaendigt()
        .keys()
        .into_iter()
        .filter(|k| !gesetzt.contains(k))
        .collect();
    if !fehlend.is_empty() {
        return Err(AppError::UnprocessableEntity(format!(
            "Schreiben schließt Erfassen und Lesen ein, Erfassen schließt Lesen ein; es fehlt: {}",
            fehlend.join(", ")
        )));
    }
    Ok(rechte)
}

/// Was eine Rolle darf, in einer Zeile (Entwurf §10, „darf“). Module nur gezählt: ihre Namen
/// führt die Oberfläche (`modul.rs`, Labels bleiben im Frontend).
pub fn zusammenfassung(rechte: &Rechte) -> String {
    let module: Vec<&str> = MODUL_KEYS
        .iter()
        .copied()
        .filter(|m| ist_ausblendbar(m))
        .collect();
    let liest = module.iter().filter(|m| rechte.darf_lesen(m)).count();
    let schreibt = module.iter().filter(|m| rechte.darf_schreiben(m)).count();
    let erfasst = module
        .iter()
        .filter(|m| rechte.darf_erfassen(m) && !rechte.darf_schreiben(m))
        .count();
    let module_text = |n: usize| {
        if n == 1 {
            "1 Modul".to_string()
        } else {
            format!("{n} Modulen")
        }
    };
    let mut teile = Vec::new();
    // Lesen je Modul (LLH-2526): nur genannt, wenn die Rolle nicht alles liest.
    if liest == 0 {
        teile.push("liest kein Modul".to_string());
    } else if liest < module.len() {
        teile.push(format!("liest {liest} von {} Modulen", module.len()));
    }
    if schreibt == module.len() {
        teile.push("schreibt in allen Modulen".to_string());
    } else if schreibt > 0 {
        teile.push(format!("schreibt in {}", module_text(schreibt)));
    }
    if erfasst > 0 {
        teile.push(format!("erfasst in {}", module_text(erfasst)));
    }
    let verwaltet: Vec<&str> = EinsatzRecht::ALLE
        .iter()
        .filter(|r| rechte.hat_einsatzrecht(**r))
        .filter_map(|r| match r {
            EinsatzRecht::Edit => Some("Kopfdaten"),
            EinsatzRecht::Modules => Some("Module"),
            EinsatzRecht::Members => Some("Zugriff"),
            EinsatzRecht::Devices => Some("Geräte"),
            EinsatzRecht::Helpers => Some("Helfer"),
            EinsatzRecht::Sharing => Some("Freigaben"),
            EinsatzRecht::Close => Some("Abschluss"),
            EinsatzRecht::Retention => Some("Fristen"),
            EinsatzRecht::Privacy => Some("Datenschutz"),
            EinsatzRecht::Command => Some("Führungswechsel"),
            EinsatzRecht::Exercise => Some("Übung"),
            EinsatzRecht::ArchiveRead | EinsatzRecht::Leadership => None,
        })
        .collect();
    if !verwaltet.is_empty() {
        teile.push(format!("verwaltet {}", verwaltet.join(", ")));
    }
    if rechte.hat_einsatzrecht(EinsatzRecht::Leadership) {
        teile.push("gehört zur Führung".to_string());
    }
    if rechte.hat_einsatzrecht(EinsatzRecht::ArchiveRead) {
        teile.push("liest nach der Lesefrist".to_string());
    }
    if teile.is_empty() {
        "liest nur".to_string()
    } else {
        teile.join("; ")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rechte_pruefen_nennt_unbekannte_und_fehlendes_erfassen() {
        let keys = |k: &[&str]| k.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert_eq!(
            pruefe_rechte(&keys(&[
                "module:etb:read",
                "module:etb:record",
                "module:etb:write"
            ]))
            .unwrap(),
            rechte(&["module:etb:read", "module:etb:record", "module:etb:write"])
        );
        let fehler = pruefe_rechte(&keys(&["incident:edit", "module:x:write", "nix"]))
            .expect_err("unbekannt");
        assert!(
            matches!(&fehler, AppError::Validation(m) if m.ends_with("module:x:write, nix")),
            "{fehler:?}"
        );
        let fehler = pruefe_rechte(&keys(&["module:chat:write"])).expect_err("ohne record");
        assert!(
            matches!(&fehler, AppError::UnprocessableEntity(m) if m.ends_with("module:chat:read, module:chat:record")),
            "{fehler:?}"
        );
        // Erfassen ohne Lesen (LLH-2526).
        let fehler = pruefe_rechte(&keys(&["module:etb:record"])).expect_err("ohne read");
        assert!(
            matches!(&fehler, AppError::UnprocessableEntity(m) if m.ends_with("module:etb:read")),
            "{fehler:?}"
        );
        let zu_viele = vec!["incident:edit".to_string(); RECHTE_MAX + 1];
        assert!(matches!(
            pruefe_rechte(&zu_viele),
            Err(AppError::Validation(_))
        ));
    }

    #[test]
    fn zusammenfassung_der_mitgelieferten_und_eigener_rollen() {
        assert_eq!(
            zusammenfassung(&mitgeliefert(EinsatzRolle::Fuehrungspersonal)),
            "schreibt in allen Modulen; verwaltet Kopfdaten; gehört zur Führung"
        );
        assert_eq!(
            zusammenfassung(&mitgeliefert(EinsatzRolle::Mitarbeit)),
            "erfasst in 4 Modulen"
        );
        assert_eq!(
            zusammenfassung(&mitgeliefert(EinsatzRolle::Beobachter)),
            "liest nur"
        );
        assert_eq!(
            zusammenfassung(&rechte(&[
                "module:lagekarte:write",
                "module:etb:record",
                "incident:members",
                "incident:archive_read",
            ])),
            "liest 2 von 32 Modulen; schreibt in 1 Modul; erfasst in 1 Modul; verwaltet Zugriff; \
             liest nach der Lesefrist"
        );
        assert_eq!(
            zusammenfassung(
                &rechte(&["module:lagekarte:write", "module:etb:record"]).vervollstaendigt()
            ),
            "liest 2 von 32 Modulen; schreibt in 1 Modul; erfasst in 1 Modul"
        );
        assert_eq!(zusammenfassung(&Rechte::default()), "liest kein Modul");
    }

    fn rechte(keys: &[&str]) -> Rechte {
        let keys: Vec<String> = keys.iter().map(|k| k.to_string()).collect();
        Rechte::aus_keys(&keys).unwrap()
    }

    #[test]
    fn rechte_spalte_ergaenzt_record_und_liest_sich_zurueck() {
        let spalte = rechte_als_spalte(&rechte(&["module:etb:write", "incident:edit"]));
        assert_eq!(
            spalte,
            r#"["module:etb:read","module:etb:record","module:etb:write","incident:edit"]"#
        );
        assert_eq!(
            rechte_aus_spalte(&spalte),
            rechte(&[
                "module:etb:read",
                "module:etb:write",
                "module:etb:record",
                "incident:edit"
            ])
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
