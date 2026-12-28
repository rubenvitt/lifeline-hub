//! Fachliche Prüfungen am Verbleib und an der Sichtung (LLH-2698): von den Routen der Personen
//! und vom Import der Übungslagen gemeinsam genutzt.

use crate::error::AppError;
use crate::person::{Sichtungskategorie, TransportDurch, VerbleibArt, VerbleibStatus};

/// Ob eine Sichtung die Person neu in SK I bringt (Spec `benachrichtigungen`, „Neue Person der
/// Sichtungskategorie I“): Erfassung oder Hochstufung auf SK I ja; war sie schon SK I, oder geht
/// es in eine andere Kategorie (auch herab), nein. `vorher` ist der Stand vor dieser Sichtung,
/// `None` ohne bisherige Sichtung.
pub fn wird_sk1(vorher: Option<Sichtungskategorie>, neu: Sichtungskategorie) -> bool {
    neu == Sichtungskategorie::Sk1 && vorher != Some(Sichtungskategorie::Sk1)
}

/// Paarung von Art, Status, Fahrer-Angabe und Fahrzeug (LLH-1332, Spec `patienten-uebergabe`):
/// die Fahrer-Angabe nur beim Transport, ein Eigentransport nur mit Fahrzeug, ein Fahrzeug nur
/// beim Eigentransport, die Übergabe nur beim Eigentransport. Jeder Verstoß ist 422.
pub fn pruefe_fahrer_angabe(
    art: VerbleibArt,
    status: Option<VerbleibStatus>,
    durch: Option<TransportDurch>,
    einsatz_fahrzeug_id: Option<i64>,
) -> Result<(), AppError> {
    let fehler = |text: &str| Err(AppError::UnprocessableEntity(text.into()));
    if durch.is_some() && art != VerbleibArt::Transport {
        return fehler("Wer fährt, gibt es nur beim Verbleib Transport");
    }
    let eigen = durch == Some(TransportDurch::Eigen);
    if eigen && einsatz_fahrzeug_id.is_none() {
        return fehler("Ein Eigentransport braucht ein Fahrzeug aus dem Einsatz");
    }
    if !eigen && einsatz_fahrzeug_id.is_some() {
        return fehler("Ein Fahrzeug aus dem Einsatz gibt es nur beim Eigentransport");
    }
    if status == Some(VerbleibStatus::Uebergeben) && !eigen {
        return fehler("Eine Übergabe gibt es nur beim Eigentransport");
    }
    Ok(())
}

/// Angaben am Verbleib aus LLH-1568, jede für sich schon geprüft (400).
pub struct VerbleibAngaben {
    pub einsatznummer: Option<String>,
    pub entlassen_an: Option<crate::person::EntlassenAn>,
    pub gegen_rat: Option<crate::person::GegenRat>,
    pub unterschrift: Option<crate::person::Unterschrift>,
}

/// Paarung der Angaben aus LLH-1568 mit der Art (Spec `verbleib-angaben`, design.md D3): die
/// Einsatznummer nur beim fremden Transport, „Entlassen an“ nur bei der Entlassung, „Gegen Rat“
/// bei Entlassung und Transport, die Unterschrift nur mit „Gegen Rat“, nichts davon an einer
/// Übergabe. Jeder Verstoß ist 422.
pub fn pruefe_verbleib_angaben(
    art: VerbleibArt,
    status: Option<VerbleibStatus>,
    durch: Option<TransportDurch>,
    a: &VerbleibAngaben,
) -> Result<(), AppError> {
    let fehler = |text: &str| Err(AppError::UnprocessableEntity(text.into()));
    let uebergabe = status == Some(VerbleibStatus::Uebergeben);
    let hat_angabe = a.einsatznummer.is_some()
        || a.entlassen_an.is_some()
        || a.gegen_rat.is_some()
        || a.unterschrift.is_some();
    if uebergabe && hat_angabe {
        return fehler("Eine Übergabe trägt keine weiteren Angaben zum Verbleib");
    }
    if a.einsatznummer.is_some()
        && (art != VerbleibArt::Transport || durch == Some(TransportDurch::Eigen))
    {
        return fehler(
            "Eine Einsatznummer der Leitstelle gibt es nur beim Transport durch ein fremdes Rettungsmittel",
        );
    }
    if a.entlassen_an.is_some() && art != VerbleibArt::Entlassung {
        return fehler("„Entlassen an“ gibt es nur bei der Entlassung");
    }
    if a.gegen_rat.is_some() && !matches!(art, VerbleibArt::Entlassung | VerbleibArt::Transport) {
        return fehler("„Gegen Rat“ gibt es nur bei Entlassung und Transport");
    }
    if a.unterschrift.is_some() && a.gegen_rat.is_none() {
        return fehler("Eine Unterschrift gibt es nur zu einer Ablehnung gegen Rat");
    }
    Ok(())
}
