//! Eine Alarmdepesche als Mail lesen und deuten (LLH-1195, Design-Doc
//! `docs/superpowers/specs/2026-12-24-h102pt2t-postfach-alarme-design.md`).
//!
//! [`lesen`] zerlegt die Mail (MIME, Zeichensätze, Quoted-Printable, Base64) in Absender, Betreff,
//! Text und die XML- bzw. JSON-Anhänge. [`deuten`] wendet das Profil der Anbindung an: Freitext
//! liest den Text ([`crate::alarmuebernahme::freitext`]), die Anhangprofile geben den ersten
//! passenden Anhang an das Profil des Alarm-Eingangs ([`crate::alarmuebernahme::profil`]).
//!
//! Gespeichert wird nur der gedeutete Teil samt Absender und Betreff ([`Gedeutet::rohdaten`]),
//! keine weiteren Kopfzeilen und keine anderen Anhänge.

use chrono_tz::Tz;
use mail_parser::MessageParser;
use serde_json::{json, Map, Value};

use crate::alarmuebernahme::freitext::{self, Bezeichnungen};
use crate::alarmuebernahme::profil::{self, Eingang};
use crate::alarmuebernahme::{Alarm, AlarmArt, Profil};
use crate::public_api::einwurf::ablage::{AlarmInhalt, KENNUNG_MAX, ROHDATEN_MAX};

/// Größte Mail, die gelesen wird (Bytes, wie der Server sie meldet). Größere bleiben liegen und
/// zählen als abgewiesen.
pub const MAIL_MAX: usize = 2 * 1024 * 1024;

/// Größter Anhang, der als XML oder JSON gelesen wird (dekodiert).
pub const ANHANG_MAX: usize = 512 * 1024;

/// Höchstzahl der Einträge in der Absenderliste.
pub const ABSENDER_MAX: usize = 50;

/// Wörter im Betreff, die das Ende eines Einsatzes melden (Groß- und Kleinschreibung egal).
pub const ENDE_IM_BETREFF: &[&str] = &["einsatzabschluss", "einsatzende", "abschlussmeldung"];

crate::wire_enum::wire_enum! {
    /// Wie eine Anbindung „Postfach“ ihre Mails liest (Einstellung `profil`).
    #[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, utoipa::ToSchema)]
    #[schema(as = PostfachProfil)]
    pub enum MailProfil {
        /// Schlüssel-Wert-Zeilen im Text.
        Freitext => "freitext",
        /// JSON-Anhang in der Normalform.
        Normalform => "normalform",
        /// Fireboard-Anhang (XML oder JSON).
        Fireboard => "fireboard",
        /// FE2-Anhang (JSON).
        Fe2 => "fe2",
    }
}

impl MailProfil {
    /// Das Profil des Alarm-Eingangs, das einen Anhang liest; `None` bei Freitext.
    pub fn anhang_profil(self) -> Option<Profil> {
        match self {
            MailProfil::Freitext => None,
            MailProfil::Normalform => Some(Profil::Normalform),
            MailProfil::Fireboard => Some(Profil::Fireboard),
            MailProfil::Fe2 => Some(Profil::Fe2),
        }
    }
}

/// Ein XML- oder JSON-Anhang, als Text.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Anhang {
    pub name: Option<String>,
    pub inhaltstyp: String,
    pub text: String,
}

/// Was aus einer Mail gelesen wird.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Depesche {
    /// `Message-ID` ohne spitze Klammern.
    pub message_id: Option<String>,
    /// Adresse des ersten Absenders (`From`), Domain klein.
    pub absender: Option<String>,
    pub betreff: Option<String>,
    /// Der Text (bei reinem HTML dessen Text).
    pub text: Option<String>,
    pub anhaenge: Vec<Anhang>,
    /// SHA-256 der ganzen Mail (Doppelerkennung, wenn sie keine `Message-ID` hat).
    pub hash: String,
}

/// Zerlegt eine Mail. `None`, wenn es keine ist (keine Kopfzeilen).
pub fn lesen(roh: &[u8]) -> Option<Depesche> {
    let mail = MessageParser::new().parse(roh)?;
    let absender = mail
        .from()
        .and_then(|l| l.first().and_then(|a| a.address().map(str::to_string)))
        .map(|a| normalize_adresse(&a));
    let anhaenge = mail
        .attachments()
        .filter_map(|teil| {
            let typ = teil
                .content_type()
                .map(|t| match t.subtype() {
                    Some(sub) => format!("{}/{}", t.ctype(), sub),
                    None => t.ctype().to_string(),
                })
                .unwrap_or_default()
                .to_ascii_lowercase();
            let name = teil.attachment_name().map(str::to_string);
            let endung = name
                .as_deref()
                .map(|n| n.to_ascii_lowercase())
                .unwrap_or_default();
            let passt = typ.contains("xml")
                || typ.contains("json")
                || endung.ends_with(".xml")
                || endung.ends_with(".json");
            if !passt || teil.decoded_len() > ANHANG_MAX {
                return None;
            }
            let text = match teil.text() {
                Some(t) => t.into_owned(),
                None => String::from_utf8_lossy(&teil.decoded()).into_owned(),
            };
            Some(Anhang {
                name,
                inhaltstyp: typ,
                text: text.trim_start_matches('\u{feff}').to_string(),
            })
        })
        .collect();
    Some(Depesche {
        message_id: mail
            .message_id()
            .map(|m| m.trim().trim_matches(['<', '>']).to_string())
            .filter(|m| !m.is_empty()),
        absender,
        betreff: mail.subject().map(|s| s.trim().to_string()),
        text: mail.body_text(0).map(|t| t.into_owned()),
        anhaenge,
        hash: crate::anhang::repo::sha256_hex(roh),
    })
}

fn normalize_adresse(roh: &str) -> String {
    let roh = roh.trim().trim_matches(['<', '>']);
    match roh.rsplit_once('@') {
        Some((lokal, domain)) => format!("{lokal}@{}", domain.to_lowercase()),
        None => roh.to_string(),
    }
}

/// Die freigegebenen Absender einer Anbindung: ganze Adressen oder Domains (`@leitstelle.de`).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Absenderliste {
    adressen: Vec<String>,
    domains: Vec<String>,
}

impl Absenderliste {
    /// Liest die Liste (getrennt durch Komma, Semikolon oder Leerraum). Ein Eintrag ist eine
    /// Adresse `name@domain` oder eine Domain `@domain`; sonst Meldung für die Verwaltung.
    pub fn lesen(liste: &str) -> Result<Self, String> {
        let mut aus = Absenderliste::default();
        let eintraege: Vec<&str> = liste
            .split([',', ';', ' ', '\n', '\r', '\t'])
            .map(str::trim)
            .filter(|e| !e.is_empty())
            .collect();
        if eintraege.len() > ABSENDER_MAX {
            return Err(format!("Absender: höchstens {ABSENDER_MAX} Einträge"));
        }
        for e in eintraege {
            if let Some(domain) = e.strip_prefix('@') {
                if !is_domain(domain) {
                    return Err(format!("Absender: „{e}“ ist keine Domain"));
                }
                aus.domains.push(domain.to_lowercase());
            } else {
                let adresse = crate::externe_stelle::kanal::normalize_email(e)
                    .map_err(|_| format!("Absender: „{e}“ ist keine Mailadresse"))?;
                aus.adressen.push(adresse.to_lowercase());
            }
        }
        if aus.adressen.is_empty() && aus.domains.is_empty() {
            return Err("Absender: mindestens eine Adresse oder Domain".into());
        }
        Ok(aus)
    }

    /// Darf diese Adresse Depeschen schicken? Vergleich ohne Groß- und Kleinschreibung.
    pub fn erlaubt(&self, absender: &str) -> bool {
        let a = absender.to_lowercase();
        self.adressen.iter().any(|x| *x == a)
            || a.rsplit_once('@')
                .is_some_and(|(_, d)| self.domains.iter().any(|x| x == d))
    }
}

fn is_domain(text: &str) -> bool {
    text.contains('.')
        && text.len() <= 253
        && text.split('.').all(|teil| {
            !teil.is_empty()
                && teil.len() <= 63
                && teil.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
        })
}

/// Die Domain einer Adresse fürs Protokoll (nie die ganze Adresse).
pub fn domain_von(adresse: &str) -> &str {
    adresse.rsplit_once('@').map_or("", |(_, d)| d)
}

/// Was die Deutung einer Mail ergab.
#[derive(Debug, Clone, PartialEq)]
pub struct Gedeutet {
    /// `None`: nichts Brauchbares erkannt (die Mail wird trotzdem abgelegt, `ungedeutet`).
    pub alarm: Option<Alarm>,
    /// Was abgelegt wird (Kennungen, Hash, Rohdaten).
    pub inhalt: AlarmInhalt,
}

/// Deutet eine Depesche nach dem Profil der Anbindung. `zone`: Zone der Org für Zeiten ohne
/// Versatz im Freitext.
pub fn deuten(
    d: &Depesche,
    profil: MailProfil,
    bezeichnungen: &Bezeichnungen,
    zone: Tz,
) -> Gedeutet {
    let (alarm, teil) = match profil.anhang_profil() {
        None => {
            let text = d.text.as_deref().unwrap_or_default();
            (
                freitext::deuten(text, bezeichnungen, zone),
                Teil::Text(text),
            )
        }
        Some(p) => {
            // Der erste Anhang, den das Profil deuten kann; sonst der erste überhaupt (für den
            // Verlauf), und ohne Anhang der Text.
            let gedeutet = d.anhaenge.iter().find_map(|a| {
                let eingang = Eingang {
                    abfrage: "",
                    inhaltstyp: Some(a.inhaltstyp.as_str()),
                    body: a.text.as_str(),
                };
                profil::deuten(p, &eingang, &[]).map(|alarm| (alarm, a))
            });
            match gedeutet {
                Some((alarm, a)) => (Some(alarm), Teil::Anhang(a, p)),
                None => match d.anhaenge.first() {
                    Some(a) => (None, Teil::Anhang(a, p)),
                    None => (None, Teil::Text(d.text.as_deref().unwrap_or_default())),
                },
            }
        }
    };
    let alarm = alarm.map(|mut a| {
        if a.message_id.is_none() {
            a.message_id = d.message_id.as_deref().map(kennung);
        }
        if a.external_id.is_none() {
            a.external_id = a.einsatznummer.as_deref().map(kennung);
        }
        if a.art == AlarmArt::Neu && a.external_id.is_some() && is_ende(d.betreff.as_deref()) {
            a.art = AlarmArt::Abschluss;
        }
        a
    });
    let inhalt = AlarmInhalt {
        external_id: alarm.as_ref().and_then(|a| a.external_id.clone()),
        message_id: d.message_id.as_deref().map(kennung),
        inhalt_hash: d.hash.clone(),
        rohdaten: rohdaten(d, &teil),
    };
    Gedeutet { alarm, inhalt }
}

fn kennung(text: &str) -> String {
    text.chars().take(KENNUNG_MAX).collect()
}

fn is_ende(betreff: Option<&str>) -> bool {
    let b = betreff.unwrap_or_default().to_lowercase();
    ENDE_IM_BETREFF.iter().any(|w| b.contains(w))
}

enum Teil<'a> {
    Text(&'a str),
    Anhang(&'a Anhang, Profil),
}

/// Absender, Betreff und der gedeutete Teil als JSON, höchstens [`ROHDATEN_MAX`] Bytes: ein zu
/// langer Teil wird gekürzt und als gekürzt vermerkt.
fn rohdaten(d: &Depesche, teil: &Teil<'_>) -> String {
    let mut o = Map::new();
    if let Some(a) = &d.absender {
        o.insert("absender".into(), json!(a));
    }
    if let Some(b) = &d.betreff {
        o.insert("betreff".into(), json!(kuerzen(b, 500)));
    }
    let body = match teil {
        Teil::Text(t) => {
            o.insert("inhaltstyp".into(), json!("text/plain"));
            t.to_string()
        }
        Teil::Anhang(a, p) => {
            if let Some(n) = &a.name {
                o.insert("anhang".into(), json!(kuerzen(n, 255)));
            }
            o.insert("inhaltstyp".into(), json!(kuerzen(&a.inhaltstyp, 255)));
            profil::ohne_geheimnis(*p, &a.text).unwrap_or_else(|| a.text.clone())
        }
    };
    let gerahmt = Value::Object(o.clone()).to_string().len() + 64;
    let platz = ROHDATEN_MAX.saturating_sub(gerahmt);
    let mut body_json = json!(body).to_string();
    if body_json.len() > platz {
        o.insert("gekuerzt".into(), json!(true));
        // JSON-Escapes können wachsen: so lange kürzen, bis es passt.
        let mut zeichen = body.chars().count().min(platz);
        loop {
            let kurz: String = body.chars().take(zeichen).collect();
            body_json = json!(kurz).to_string();
            if body_json.len() <= platz || zeichen == 0 {
                o.insert("body".into(), json!(kurz));
                break;
            }
            zeichen = zeichen * 3 / 4;
        }
    } else {
        o.insert("body".into(), json!(body));
    }
    Value::Object(o).to_string()
}

fn kuerzen(text: &str, max: usize) -> String {
    text.chars().take(max).collect()
}

#[cfg(test)]
mod tests;
