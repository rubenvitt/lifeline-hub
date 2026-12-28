//! Gemeinsamer Kern der Vorlagen-Dokumente Befehl und Lagebericht: Entwurf aus einer festen
//! Vorlage, Freigabe als Snapshot ins ETB, Fortschreibung als neue Version.
//!
//! Die Arten unterscheiden sich nur in den Werten von [`Dokumentart`] (Tabelle, ETB-Typ und
//! -Rückverweis, Vorlagen, Wortlaut, Anlagen und Verteiler). Ihre Wire-Typen (`Abschnitt`, `…Anzeige`)
//! bleiben je Art eigene Structs, weil sie eigene OpenAPI-Schemanamen tragen.

pub mod anlage;
pub mod benachrichtigung;
pub mod repo;
pub mod verteiler;

use crate::error::AppError;
use crate::zeitdarstellung::Zeitstil;
use serde::de::DeserializeOwned;
use serde::Serialize;

/// Status-Konstanten.
pub const STATUS_ENTWURF: &str = "entwurf";
pub const STATUS_FREIGEGEBEN: &str = "freigegeben";

/// Ein Abschnitt der Vorlagen-Definition (fest im Code).
pub struct AbschnittDef {
    pub schluessel: &'static str,
    pub label: &'static str,
}

/// Eine Vorlage: Schlüssel, Anzeigelabel und geordnete Abschnitte.
pub struct VorlageDef {
    pub schluessel: &'static str,
    pub label: &'static str,
    pub abschnitte: &'static [AbschnittDef],
}

/// Ein gefüllter Abschnitt einer Dokumentart (so persistiert als JSON-Array-Element).
pub trait Abschnittsart:
    Serialize + DeserializeOwned + Clone + PartialEq + std::fmt::Debug + Send + Sync + 'static
{
    fn neu(schluessel: String, text: String) -> Self;
    fn schluessel(&self) -> &str;
    fn text(&self) -> &str;
    /// Prüft und vereinheitlicht ein Element vor dem Schreiben (Anlegen und PATCH); Vorgabe:
    /// nichts. Der Lagebericht bringt hier den Stand der Übernahme ins Wire-Format (LLH-1357).
    fn normalisiere(&mut self) -> Result<(), AppError> {
        Ok(())
    }
    /// Ob ein Sprachmodell den Text vorformuliert hat (LLH-2308, ADR-0178); Vorgabe: nein.
    fn vorformuliert(&self) -> bool {
        false
    }
}

/// Was eine Dokumentart vom gemeinsamen Kern unterscheidet.
pub trait Dokumentart: Send + Sync + 'static {
    type Abschnitt: Abschnittsart;
    /// Wire-Typ der Anzeige; entsteht aus dem geladenen [`repo::Dokument`].
    type Anzeige: From<repo::Dokument<Self::Abschnitt>> + Send;
    /// Wire-Typ einer Listenzeile: Kopfdaten ohne Abschnitte (LFH-931).
    type Kopf: From<repo::DokumentKopf> + Send;

    /// Tabelle der Dokumente.
    const TABELLE: &'static str;
    /// ETB-Typ des Freigabe-Snapshots.
    const ETB_TYP: &'static str;
    /// Spalte am `etb_eintrag`, die auf das Dokument zurückverweist.
    const ETB_VERWEIS: &'static str;
    /// Vorlagen-Registry der Art.
    const VORLAGEN: &'static [VorlageDef];
    /// Nomen in den Meldungen („Befehl“, „Bericht“).
    const NOMEN: &'static str;
    const NOMEN_PLURAL: &'static str;
    /// Nomen mit bestimmtem Artikel im Nominativ („Der Bericht“, „Der Befehl“). Das Genus steht je
    /// Art, damit eine Art mit anderem Genus keinen eigenen Wortlaut braucht.
    const NOMEN_MIT_ARTIKEL: &'static str;
    /// Nomen mit Präposition im Dativ („im Bericht“, „im Befehl“).
    const IM_NOMEN: &'static str;
    /// Linker der Bild-Anlagen (LFH-1028); `None` = die Art trägt keine Anlagen.
    const ANLAGEN: Option<&'static anlage::AnlagenTabelle> = None;
    /// Verteiler-Tabelle (LLH-1172); `None` = die Art trägt keinen Verteiler.
    const VERTEILER: Option<&'static verteiler::VerteilerTabelle> = None;
    /// Bezeichnung im ETB-Text einer Quittung je Verteiler-Empfänger (LLH-1173,
    /// [`verteiler::quittieren_tx`]); `None` = die Art wird nicht quittiert. Setzt
    /// [`Self::VERTEILER`] voraus.
    const QUITTUNG: Option<&'static str> = None;
    /// Benachrichtigung bei der Freigabe an die Funktionen im Verteiler (LLH-1213,
    /// [`benachrichtigung::freigegeben`]); `None` = die Freigabe benachrichtigt niemanden. Setzt
    /// [`Self::VERTEILER`] voraus.
    const BENACHRICHTIGUNG: Option<benachrichtigung::FreigabeHinweis> = None;
}

/// Liefert die Vorlagendefinition zu einem Schlüssel, `None` bei Unbekanntem.
pub fn vorlage<T: Dokumentart>(schluessel: &str) -> Option<&'static VorlageDef> {
    T::VORLAGEN.iter().find(|v| v.schluessel == schluessel)
}

/// Leeres Abschnitts-Skelett gemäß Vorlage (Reihenfolge der Vorlage).
pub fn leere_abschnitte<A: Abschnittsart>(v: &VorlageDef) -> Vec<A> {
    v.abschnitte
        .iter()
        .map(|a| A::neu(a.schluessel.to_string(), String::new()))
        .collect()
}

/// Abschnitts-Skelett gemäß Vorlage, gefüllt mit einem Startinhalt (LFH-548): Reihenfolge und
/// Schlüsselmenge der Vorlage, das Element aus dem Startinhalt (Text und, beim Lagebericht, der
/// Stand der Übernahme, LLH-1357), sonst leer. Die Schlüssel prüft der Handler vorher
/// (`pruefe_abschnitts_schluessel`); ein fremder Schlüssel fiele hier still weg.
pub fn gefuellte_abschnitte<A: Abschnittsart>(v: &VorlageDef, startinhalt: &[A]) -> Vec<A> {
    v.abschnitte
        .iter()
        .map(|d| {
            startinhalt
                .iter()
                .find(|a| a.schluessel() == d.schluessel)
                .cloned()
                .unwrap_or_else(|| A::neu(d.schluessel.to_string(), String::new()))
        })
        .collect()
}

/// Deterministisches Markdown-Rendering (Snapshot-Inhalt für das ETB).
/// Reihenfolge = Vorlage; fehlende Abschnitte werden als leer gerendert. Der Zeitstand kommt im
/// Drahtformat herein und steht in der Rolle „Zeitpunkt“ von Zone und Darstellung des Einsatzes
/// (`zeitdarstellung::zeitstil_laden`, LLH-1476).
pub fn render_snapshot<A: Abschnittsart>(
    stil: &Zeitstil,
    v: &VorlageDef,
    titel: &str,
    zeitstand: &str,
    abschnitte: &[A],
) -> String {
    let mut out = String::new();
    out.push_str(&format!("# {titel}\n\n"));
    out.push_str(&format!(
        "_Zeitstand: {}_\n",
        stil.zeitpunkt_text(zeitstand)
    ));
    for def in v.abschnitte {
        let text = abschnitte
            .iter()
            .find(|a| a.schluessel() == def.schluessel)
            .map(|a| a.text().trim())
            .unwrap_or("");
        out.push_str(&format!("\n## {}\n", def.label));
        if text.is_empty() {
            out.push_str("_(keine Angabe)_\n");
        } else {
            out.push_str(text);
            out.push('\n');
        }
    }
    // Im freigegebenen Dokument bleibt erkennbar, was vorformuliert war (ADR-0178).
    let vorformuliert: Vec<&str> = v
        .abschnitte
        .iter()
        .filter(|def| {
            abschnitte
                .iter()
                .any(|a| a.schluessel() == def.schluessel && a.vorformuliert())
        })
        .map(|def| def.label)
        .collect();
    if !vorformuliert.is_empty() {
        out.push_str(&format!(
            "\n_Vorformuliert mit Sprachmodell: {}_\n",
            vorformuliert.join(", ")
        ));
    }
    out
}

/// Freigabe-Validierung (Spec „Offene Punkte"): Pflicht ist die Abschnitts-*Struktur*
/// (alle Vorlagen-Schlüssel vorhanden), nicht jedes einzelne Feld. Zusätzlich darf das
/// *gesamte* Dokument nicht leer sein.
pub fn validiere_freigabe<T: Dokumentart>(
    v: &VorlageDef,
    abschnitte: &[T::Abschnitt],
) -> Result<(), AppError> {
    for def in v.abschnitte {
        if !abschnitte.iter().any(|a| a.schluessel() == def.schluessel) {
            return Err(AppError::UnprocessableEntity(format!(
                "Abschnitt «{}» fehlt {}",
                def.label,
                T::IM_NOMEN
            )));
        }
    }
    if abschnitte.iter().all(|a| a.text().trim().is_empty()) {
        return Err(AppError::UnprocessableEntity(format!(
            "{} ist leer und kann nicht freigegeben werden",
            T::NOMEN_MIT_ARTIKEL
        )));
    }
    Ok(())
}
