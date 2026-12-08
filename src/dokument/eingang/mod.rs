//! Dokumenten-Eingang (LLH-2292, ADR-0170): ein Eingang je Einsatz vor der Dokumentenablage.
//!
//! Die Mitarbeit legt Dateien hinein, Externe ohne Konto über einen wechselnden QR-Code
//! ([`anzeige`], [`zugriff`]). Einsatzleitung und Führungspersonal sichten: übernehmen (es entsteht
//! ein normales Dokument auf derselben Datei) oder verwerfen ([`repo`]). Was im Eingang liegt, ist
//! kein Dokument: es steht nicht in der Dokumentliste, der Einsatzakte und dem Modulzähler.
//!
//! Entwurf: `docs/superpowers/specs/2026-12-07-m672hah8-dokumenten-eingang-design.md`.

use crate::wire_enum::wire_enum;
use base64::Engine;
use serde::Serialize;
use utoipa::ToSchema;

pub mod anzeige;
pub mod repo;
pub mod zugriff;

/// Präfix jedes Codes: in einem Log oder einer Nachricht als Lifeline-Code erkennbar.
pub const CODE_PRAEFIX: &str = "llh_de_";

/// So lange gilt ein Code ab seiner Erzeugung.
pub const CODE_GUELTIG_MINUTEN: i64 = 15;

/// Takt, in dem die offene Anzeige einen neuen Code holt. Ein Code gilt also
/// `CODE_GUELTIG_MINUTEN * 60 - CODE_TAKT_SEKUNDEN` Sekunden über seinen Nachfolger hinaus.
pub const CODE_TAKT_SEKUNDEN: i64 = 600;

/// Höchstens so viele Dateien nimmt ein Code an.
pub const DATEIEN_JE_CODE: i64 = 20;

/// Höchstens so viele Uploads laufen gleichzeitig über einen Code.
pub const UPLOADS_JE_CODE: usize = 2;

/// Längste Angabe von Name und Stelle eines Absenders in Zeichen.
pub const ABSENDER_MAX: usize = 80;

/// Längster Hinweis zu einem Eingang in Zeichen.
pub const HINWEIS_MAX: usize = 500;

/// Grund, aus dem „QR-Code für Externe“ gesperrt ist, solange die Instanz Uploads von Externen
/// nicht verschlüsselt annehmen kann.
pub const OHNE_HTTPS: &str = "Dieser Server ist nicht über HTTPS erreichbar; Externe könnten ihre \
                              Dateien unverschlüsselt senden.";

wire_enum! {
    /// Woher ein Eingang kommt. In der Tabelle deutsch (`mitarbeit`, `extern`), siehe
    /// [`InboxOrigin::db_wert`].
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum InboxOrigin {
        /// Eine Person im Einsatz (Rolle Mitarbeit) hat die Datei abgelegt.
        Staff => "staff",
        /// Ein Externer hat die Datei über den QR-Code geschickt.
        External => "external",
    }
}

impl InboxOrigin {
    /// Wert der Spalte `dokument_eingang.herkunft`.
    pub const fn db_wert(self) -> &'static str {
        match self {
            InboxOrigin::Staff => "mitarbeit",
            InboxOrigin::External => "extern",
        }
    }

    /// Aus dem Wert der Spalte `herkunft`.
    pub fn aus_db(wert: &str) -> Option<Self> {
        match wert {
            "mitarbeit" => Some(InboxOrigin::Staff),
            "extern" => Some(InboxOrigin::External),
            _ => None,
        }
    }
}

wire_enum! {
    /// Stand eines Eingangs. In der Tabelle deutsch (`offen`, `uebernommen`, `verworfen`), siehe
    /// [`InboxStatus::db_wert`].
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum InboxStatus {
        Open => "open",
        Accepted => "accepted",
        Discarded => "discarded",
    }
}

impl InboxStatus {
    /// Wert der Spalte `dokument_eingang.status`.
    pub const fn db_wert(self) -> &'static str {
        match self {
            InboxStatus::Open => "offen",
            InboxStatus::Accepted => "uebernommen",
            InboxStatus::Discarded => "verworfen",
        }
    }

    /// Aus dem Wert der Spalte `status`.
    pub fn aus_db(wert: &str) -> Option<Self> {
        match wert {
            "offen" => Some(InboxStatus::Open),
            "uebernommen" => Some(InboxStatus::Accepted),
            "verworfen" => Some(InboxStatus::Discarded),
            _ => None,
        }
    }
}

/// Ein Eingang, wie die Dokumente-Seite ihn zeigt. Die Mitarbeit sieht nur ihre eigenen.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct DocumentInboxItem {
    pub id: i64,
    pub origin: InboxOrigin,
    /// Wer abgelegt hat; bei einem Externen die Person, die den Code gezeigt hat.
    pub filed_by_id: i64,
    pub filed_by_name: Option<String>,
    /// Name und Stelle des Absenders, nur bei `external`.
    pub sender_name: Option<String>,
    pub sender_unit: Option<String>,
    pub note: Option<String>,
    /// Datei des Eingangs; nach der Übernahme die des Dokuments.
    pub file_name: Option<String>,
    pub mime: Option<String>,
    pub size: Option<i64>,
    /// Zeitpunkt im Wire-Format `JJJJ-MM-TT HH:MM:SS` (UTC).
    pub received_at: String,
    pub status: InboxStatus,
    pub resolved_at: Option<String>,
    pub resolved_by_name: Option<String>,
    /// Das Dokument, das aus dem Eingang wurde.
    pub document_id: Option<i64>,
}

/// Der Eingang eines Einsatzes für die Dokumente-Seite.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct DocumentInbox {
    pub items: Vec<DocumentInboxItem>,
    /// Die Instanz nimmt Uploads von Externen an (über HTTPS oder mit dem Schalter
    /// `--dokument-eingang-allow-http`). Ohne das ist „QR-Code für Externe“ gesperrt.
    pub qr_ready: bool,
}

/// Ein Code der QR-Anzeige. Er verlässt den Server nur hier.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct InboxDisplayCode {
    pub display_id: i64,
    pub code: String,
    /// Ende der Gültigkeit im Wire-Format (UTC).
    pub valid_until: String,
    /// Nach so vielen Sekunden holt die Anzeige den nächsten Code.
    pub renew_in_seconds: i64,
}

/// Erzeugt einen neuen Code: 32 Zufallsbytes, base64url ohne Auffüllung.
pub fn neuer_code() -> String {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).expect("Zufallsquelle des Systems");
    format!(
        "{CODE_PRAEFIX}{}",
        base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
    )
}

/// SHA-256-Hex eines Codes; nur das steht in der DB.
pub fn hash(code: &str) -> String {
    crate::anhang::repo::sha256_hex(code.as_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codes_tragen_das_praefix_und_sind_verschieden() {
        let a = neuer_code();
        let b = neuer_code();
        assert!(a.starts_with(CODE_PRAEFIX));
        assert_eq!(a.len(), CODE_PRAEFIX.len() + 43);
        assert_ne!(a, b);
        assert_eq!(hash(&a).len(), 64);
        assert_ne!(hash(&a), hash(&b));
    }

    #[test]
    fn wire_werte_sind_englisch_und_die_tabelle_deutsch() {
        assert_eq!(InboxOrigin::External.as_str(), "external");
        assert_eq!(InboxStatus::parse("accepted"), Some(InboxStatus::Accepted));
        for o in InboxOrigin::ALLE {
            assert_eq!(InboxOrigin::aus_db(o.db_wert()), Some(o));
        }
        for s in InboxStatus::ALLE {
            assert_eq!(InboxStatus::aus_db(s.db_wert()), Some(s));
        }
    }

    #[test]
    fn ein_code_ueberlebt_seinen_nachfolger_um_fuenf_minuten() {
        assert_eq!(CODE_GUELTIG_MINUTEN * 60 - CODE_TAKT_SEKUNDEN, 300);
    }
}
