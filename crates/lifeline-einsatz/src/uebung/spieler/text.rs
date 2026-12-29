//! Textbausteine der gespielten Stellen (LLH-2718): die Standardformulierung je Anlass, deutsch,
//! kurz, im Funkstil. Platzhalter in geschweiften Klammern (`{stelle}`, `{anzahl}` …) füllt
//! [`formuliere`]. Die Ablaufmodelle der Teile 5–7 bringen ihre Bausteine in eigenen Listen mit
//! ([`alle_bausteine`]); das Sprachmodell (eigener Teil) ersetzt später nur die Formulierung,
//! nie den Anlass. Ohne Sprachmodell, auch offline, bleibt es bei diesen Bausteinen.

/// Anlass und Vorlage. Der Anlass ist der Schlüssel, unter dem ein Modell formulieren lässt.
pub const BAUSTEINE: &[(&str, &str)] = &[
    (
        "lage_ruhig",
        "{stelle}: Lage ruhig, keine besonderen Vorkommnisse.",
    ),
    ("eingetroffen", "{stelle}: Am Einsatzort eingetroffen."),
    (
        "einsatzbereit",
        "{stelle}: Auftrag erledigt, wieder einsatzbereit.",
    ),
    (
        "patient_gefunden",
        "{stelle}: Eine Person gefunden, {zustand}. Bitte übernehmen.",
    ),
    (
        "patient_aufgenommen",
        "{stelle}: {name} aufgenommen, {anzahl} in Behandlung.",
    ),
    ("patient_entlassen", "{stelle}: {name} entlassen."),
    ("plaetze_knapp", "{stelle}: Nur noch {frei} Plätze frei."),
    (
        "kraefte_benoetigt",
        "{stelle}: Benötigen {anzahl} weitere Kräfte.",
    ),
    (
        "transport_benoetigt",
        "{stelle}: Benötigen Transport für {name}.",
    ),
];

/// Alle Listen: die allgemeinen Bausteine und die der Modelle. Jedes Modell trägt seine eigene
/// Liste (`uhs::BAUSTEINE` …), damit die Teile 5–7 nebeneinander wachsen.
pub fn listen() -> [&'static [(&'static str, &'static str)]; 5] {
    [
        BAUSTEINE,
        super::rueckfrage::BAUSTEINE,
        super::uhs::BAUSTEINE,
        super::einheit::BAUSTEINE,
        super::leitstelle::BAUSTEINE,
    ]
}

/// Die Vorlage zum Anlass.
pub fn baustein(anlass: &str) -> Option<&'static str> {
    listen()
        .into_iter()
        .flatten()
        .find(|(a, _)| *a == anlass)
        .map(|(_, vorlage)| *vorlage)
}

/// Füllt die Platzhalter einer Vorlage. Ein Platzhalter ohne Wert bleibt stehen, damit ein
/// fehlender Wert im Test auffällt statt still zu verschwinden.
pub fn fuelle(vorlage: &str, werte: &[(&str, &str)]) -> String {
    werte
        .iter()
        .fold(vorlage.to_string(), |text, (schluessel, wert)| {
            text.replace(&format!("{{{schluessel}}}"), wert)
        })
}

/// Formuliert den Anlass mit den Werten; `None` für einen unbekannten Anlass.
pub fn formuliere(anlass: &str, werte: &[(&str, &str)]) -> Option<String> {
    baustein(anlass).map(|v| fuelle(v, werte))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fuellt_platzhalter() {
        assert_eq!(
            formuliere("kraefte_benoetigt", &[("stelle", "UHS 1"), ("anzahl", "2")]).as_deref(),
            Some("UHS 1: Benötigen 2 weitere Kräfte.")
        );
        assert_eq!(formuliere("gibt_es_nicht", &[]), None);
    }

    #[test]
    fn fehlender_wert_bleibt_sichtbar() {
        assert_eq!(
            formuliere("plaetze_knapp", &[("stelle", "UHS 1")]).as_deref(),
            Some("UHS 1: Nur noch {frei} Plätze frei.")
        );
    }

    #[test]
    fn anlaesse_sind_eindeutig_und_nennen_die_stelle() {
        let alle: Vec<(&str, &str)> = listen().into_iter().flatten().copied().collect();
        for (i, (anlass, vorlage)) in alle.iter().enumerate() {
            assert!(
                !alle[..i].iter().any(|(a, _)| a == anlass),
                "{anlass} doppelt"
            );
            assert!(vorlage.starts_with("{stelle}: "), "{anlass}");
        }
    }
}
