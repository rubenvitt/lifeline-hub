//! Ruf an ein Sprachmodell (LLH-2308, ADR-0178, Design-Doc
//! `docs/superpowers/specs/2026-12-11-w4b4l8l3-lagebericht-ki-vorformulieren-design.md`).
//!
//! Protokoll: OpenAI-kompatible Chat-Completions (`POST {adresse}/chat/completions`), das ein
//! Modell im eigenen Netz (Ollama, vLLM) ebenso spricht wie ein Anbieter. Ins Modell gehen nur
//! Anweisung, Abschnittsname und Faktenblatt ([`Anfrage`]); nichts davon und nichts aus der
//! Antwort steht in einem Log oder Fehler.
//!
//! Die Naht [`Weg`] liegt im [`super::Rahmen`]: produktiv der echte Ruf über den
//! [`LiveKontext`], in Tests ein Doppel ohne Netz (der Zielschutz ließe keinen lokalen
//! Testserver zu).

use std::sync::Arc;

use age::secrecy::ExposeSecret;
use futures::future::BoxFuture;
use serde_json::{json, Value};

use super::art::Fehlschlag;
use super::live::LiveKontext;
use super::zustand::AdapterFehler;

/// Platz des API-Schlüssels (optional: ein Modell im eigenen Netz braucht oft keinen).
pub const PLATZ_SCHLUESSEL: &str = "schluessel";

/// Deckel der Antwort des Modells (JSON).
pub const ANTWORT_MAX: usize = 64 * 1024;

/// Höchstlänge des vorformulierten Texts in Zeichen; mehr gilt als ungültige Antwort.
pub const TEXT_MAX: usize = 4096;

/// Was das Modell bekommt, außer der Anweisung.
pub struct Anfrage<'a> {
    /// Name des Abschnitts, wie die Vorlage ihn zeigt („Eigene Lage“).
    pub abschnitt: &'a str,
    /// Das Faktenblatt der Übernahme-Quelle.
    pub facts: &'a str,
}

/// Rumpf für `chat/completions`.
pub fn build_body(modell: &str, anfrage: &Anfrage, anweisung: &str) -> Value {
    json!({
        "model": modell,
        "temperature": 0.2,
        "stream": false,
        "messages": [
            { "role": "system", "content": anweisung },
            {
                "role": "user",
                "content": format!("Abschnitt: {}\n\nFakten:\n{}", anfrage.abschnitt, anfrage.facts),
            },
        ],
    })
}

/// Der Text der ersten Wahl; leer, fehlend oder zu lang ist `AntwortUngueltig`.
pub fn parse_text(v: &Value) -> Result<String, AdapterFehler> {
    let text = v
        .pointer("/choices/0/message/content")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|t| !t.is_empty() && t.chars().count() <= TEXT_MAX)
        .ok_or(AdapterFehler::AntwortUngueltig)?;
    Ok(text.to_string())
}

/// `{adresse}/{pfad}` ohne doppelten Schrägstrich.
pub fn endpunkt(adresse: &str, pfad: &str) -> String {
    format!("{}/{}", adresse.trim_end_matches('/'), pfad)
}

/// Formuliert einen Abschnitt. Produktiv der echte Ruf, in Tests ein Doppel.
pub trait Formulierer: Send + Sync + 'static {
    fn formuliere<'a>(
        &'a self,
        kontext: &'a LiveKontext,
        anfrage: &'a Anfrage<'a>,
        anweisung: &'a str,
    ) -> BoxFuture<'a, Result<String, Fehlschlag>>;
}

struct EchterFormulierer;

impl Formulierer for EchterFormulierer {
    fn formuliere<'a>(
        &'a self,
        kontext: &'a LiveKontext,
        anfrage: &'a Anfrage<'a>,
        anweisung: &'a str,
    ) -> BoxFuture<'a, Result<String, Fehlschlag>> {
        Box::pin(async move {
            let ungueltig = || Fehlschlag::new(AdapterFehler::EinstellungUngueltig);
            let adresse = kontext.einstellung_text("adresse").ok_or_else(ungueltig)?;
            let modell = kontext.einstellung_text("modell").ok_or_else(ungueltig)?;
            let mut req = kontext
                .request(
                    reqwest::Method::POST,
                    &endpunkt(adresse, "chat/completions"),
                )?
                .json(&build_body(modell, anfrage, anweisung));
            if let Some(s) = kontext.geheimnis(PLATZ_SCHLUESSEL) {
                req = req.bearer_auth(s.expose_secret());
            }
            let antwort = kontext.send(req).await?;
            let v: Value = kontext.read_json(antwort, ANTWORT_MAX).await?;
            parse_text(&v).map_err(Fehlschlag::new)
        })
    }
}

/// Der Weg zum Modell im Rahmen; Vorgabe ist der echte Ruf.
#[derive(Clone)]
pub struct Weg(pub Arc<dyn Formulierer>);

impl Default for Weg {
    fn default() -> Self {
        Weg(Arc::new(EchterFormulierer))
    }
}

impl std::fmt::Debug for Weg {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("sprachmodell::Weg")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn body_traegt_modell_anweisung_und_fakten() {
        let a = Anfrage {
            abschnitt: "Eigene Lage",
            facts: "- 3 Einheiten",
        };
        let b = build_body("llama3", &a, "Formuliere.");
        assert_eq!(b["model"], "llama3");
        assert_eq!(b["stream"], false);
        assert_eq!(b["messages"][0]["role"], "system");
        assert_eq!(b["messages"][0]["content"], "Formuliere.");
        assert_eq!(
            b["messages"][1]["content"],
            "Abschnitt: Eigene Lage\n\nFakten:\n- 3 Einheiten"
        );
    }

    #[test]
    fn antwort_liefert_ersten_text() {
        let v = json!({ "choices": [ { "message": { "content": "  Drei Einheiten.\n" } } ] });
        assert_eq!(parse_text(&v).unwrap(), "Drei Einheiten.");
    }

    #[test]
    fn antwort_ohne_text_ist_ungueltig() {
        for v in [
            json!({}),
            json!({ "choices": [] }),
            json!({ "choices": [ { "message": { "content": "   " } } ] }),
            json!({ "choices": [ { "message": { "content": 3 } } ] }),
            json!({ "choices": [ { "message": { "content": "x".repeat(TEXT_MAX + 1) } } ] }),
        ] {
            assert_eq!(parse_text(&v), Err(AdapterFehler::AntwortUngueltig), "{v}");
        }
    }

    #[test]
    fn endpunkt_ohne_doppelten_schraegstrich() {
        assert_eq!(
            endpunkt("https://api.example.org/v1/", "models"),
            "https://api.example.org/v1/models"
        );
        assert_eq!(
            endpunkt("http://10.0.0.5:11434/v1", "chat/completions"),
            "http://10.0.0.5:11434/v1/chat/completions"
        );
    }
}
