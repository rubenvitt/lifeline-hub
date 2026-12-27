//! Der Callback des Threema Gateways (LLH-2159, Design-Doc
//! `docs/superpowers/specs/2026-12-10-mitzg8hv-threema-empfangsbestaetigung-design.md`).
//!
//! Das Gateway schickt eingehende Nachrichten als Formular `from,to,messageId,date,nonce,box,mac`
//! (dazu `nickname`, nicht Teil der MAC). Die MAC ist HMAC-SHA256 über die Werte, wie sie
//! gesendet wurden, mit dem API-Secret als Schlüssel; sie wird vor allem anderen geprüft.
//! Ausgewertet wird nur die Zustellbestätigung (Typ `0x80`, Status „empfangen“ oder „gelesen“,
//! danach je 8 Bytes eine Nachrichten-ID); alles andere nimmt der Hub an und verwirft es.
//! Kein Feld, kein Inhalt und kein Schlüssel verlässt dieses Modul in einem Fehler.

use std::collections::HashMap;

use hmac::{Hmac, KeyInit, Mac};
use sha2::Sha256;

use super::krypto::{hex_decode, hex_encode};

/// Typbyte einer Zustellbestätigung.
const TYP_BESTAETIGUNG: u8 = 0x80;
/// Länge einer Nachrichten-ID in Bytes.
const ID_LAENGE: usize = 8;
/// Höchstlänge von `box` in Hex-Zeichen (7812 Bytes laut Doku).
const BOX_HEX_MAX: usize = 2 * 7812;

/// Die geprüften Felder eines Callbacks.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Felder {
    /// Threema-ID des Absenders, in Großbuchstaben.
    pub from: String,
    /// Die eigene Gateway-ID.
    pub to: String,
    pub nonce: [u8; 24],
    pub box_: Vec<u8>,
}

/// Ein gelesenes Formular: die Felder, die Eingabe der MAC und die MAC selbst.
pub struct Formular {
    pub felder: Felder,
    roh: String,
    mac: [u8; 32],
}

fn id_feld(s: &str) -> Option<String> {
    (s.len() == 8 && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'*'))
        .then(|| s.to_ascii_uppercase())
}

fn hex_fest<const N: usize>(s: &str) -> Option<[u8; N]> {
    hex_decode(s)?.try_into().ok()
}

/// Liest das Formular; `None`, wenn ein Pflichtfeld fehlt oder nicht die erwartete Form hat.
pub fn parse_formular(f: &HashMap<String, String>) -> Option<Formular> {
    let feld = |k: &str| f.get(k).map(String::as_str);
    let (from, to, message_id, date, nonce, box_, mac) = (
        feld("from")?,
        feld("to")?,
        feld("messageId")?,
        feld("date")?,
        feld("nonce")?,
        feld("box")?,
        feld("mac")?,
    );
    hex_fest::<8>(message_id)?;
    if date.is_empty() || date.len() > 20 || !date.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    if box_.is_empty() || box_.len() > BOX_HEX_MAX {
        return None;
    }
    let felder = Felder {
        from: id_feld(from)?,
        to: id_feld(to)?,
        nonce: hex_fest(nonce)?,
        box_: hex_decode(box_)?,
    };
    Some(Formular {
        felder,
        roh: [from, to, message_id, date, nonce, box_].concat(),
        mac: hex_fest(mac)?,
    })
}

impl Formular {
    /// Ob die MAC mit diesem Secret stimmt; Vergleich in konstanter Zeit.
    pub fn is_mac_gueltig(&self, secret: &str) -> bool {
        let mut m =
            <Hmac<Sha256> as KeyInit>::new_from_slice(secret.as_bytes()).expect("jede Länge");
        m.update(self.roh.as_bytes());
        m.verify_slice(&self.mac).is_ok()
    }
}

/// Was eine Zustellbestätigung meldet.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Status {
    Empfangen,
    Gelesen,
}

/// Eine Zustellbestätigung: Status und die Nachrichten-IDs (Hex klein, wie `send_e2e` sie
/// liefert).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Bestaetigung {
    pub status: Status,
    pub ids: Vec<String>,
}

/// Liest eine entschlüsselte Nachricht als Zustellbestätigung; `None` für jeden anderen Typ,
/// für Zustimmung und Ablehnung und für eine falsche Länge.
pub fn parse_bestaetigung(typ: u8, nutzlast: &[u8]) -> Option<Bestaetigung> {
    if typ != TYP_BESTAETIGUNG
        || nutzlast.len() <= ID_LAENGE
        || (nutzlast.len() - 1) % ID_LAENGE != 0
    {
        return None;
    }
    let status = match nutzlast[0] {
        0x01 => Status::Empfangen,
        0x02 => Status::Gelesen,
        _ => return None,
    };
    let ids = nutzlast[1..].chunks(ID_LAENGE).map(hex_encode).collect();
    Some(Bestaetigung { status, ids })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn formular(secret: &str) -> HashMap<String, String> {
        let mut f: HashMap<String, String> = [
            ("from", "ECHOECHO"),
            ("to", "*TESTGW1"),
            ("messageId", "0102030405060708"),
            ("date", "1765370000"),
            ("nonce", &"04".repeat(24)),
            ("box", &"ab".repeat(40)),
            ("nickname", "Echo"),
        ]
        .into_iter()
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect();
        let roh = ["from", "to", "messageId", "date", "nonce", "box"]
            .iter()
            .map(|k| f[*k].clone())
            .collect::<String>();
        let mut m = <Hmac<Sha256> as KeyInit>::new_from_slice(secret.as_bytes()).unwrap();
        m.update(roh.as_bytes());
        f.insert("mac".into(), hex_encode(&m.finalize().into_bytes()));
        f
    }

    #[test]
    fn mac_gilt_nur_mit_richtigem_secret() {
        let f = parse_formular(&formular("geheim")).unwrap();
        assert!(f.is_mac_gueltig("geheim"));
        assert!(!f.is_mac_gueltig("anders"));
        assert_eq!(f.felder.from, "ECHOECHO");
        assert_eq!(f.felder.to, "*TESTGW1");
        assert_eq!(f.felder.nonce, [4; 24]);
    }

    #[test]
    fn nickname_zaehlt_nicht_zur_mac_aber_jedes_andere_feld() {
        let mut roh = formular("geheim");
        roh.insert("nickname".into(), "Anders".into());
        assert!(parse_formular(&roh).unwrap().is_mac_gueltig("geheim"));
        roh.insert("date".into(), "1765370001".into());
        assert!(!parse_formular(&roh).unwrap().is_mac_gueltig("geheim"));
    }

    #[test]
    fn formular_mit_kaputtem_feld_ist_none() {
        for (k, v) in [
            ("box", "zz"),
            ("box", ""),
            ("nonce", "04"),
            ("messageId", "0102"),
            ("mac", "00"),
            ("date", "12a"),
            ("from", "ECHO"),
            ("to", "*TESTGW1X"),
        ] {
            let mut f = formular("geheim");
            f.insert(k.into(), v.into());
            assert!(parse_formular(&f).is_none(), "{k}={v}");
        }
        let mut f = formular("geheim");
        f.remove("mac");
        assert!(parse_formular(&f).is_none());
        let mut f = formular("geheim");
        f.insert("box".into(), "ab".repeat(7813));
        assert!(parse_formular(&f).is_none(), "box zu lang");
    }

    #[test]
    fn bestaetigung_mit_zwei_ids() {
        let mut n = vec![0x02u8];
        n.extend(1..=16u8);
        assert_eq!(
            parse_bestaetigung(0x80, &n),
            Some(Bestaetigung {
                status: Status::Gelesen,
                ids: vec!["0102030405060708".into(), "090a0b0c0d0e0f10".into()],
            })
        );
        assert_eq!(
            parse_bestaetigung(0x80, &[1, 0, 0, 0, 0, 0, 0, 0, 9]).map(|b| b.status),
            Some(Status::Empfangen)
        );
    }

    #[test]
    fn bestaetigung_mit_falscher_laenge_ist_none() {
        for n in [vec![], vec![1u8], vec![1u8; 10]] {
            assert_eq!(parse_bestaetigung(0x80, &n), None, "{}", n.len());
        }
    }

    #[test]
    fn zustimmung_ablehnung_und_text_sind_none() {
        assert_eq!(parse_bestaetigung(0x80, &[3, 1, 2, 3, 4, 5, 6, 7, 8]), None);
        assert_eq!(parse_bestaetigung(0x80, &[4, 1, 2, 3, 4, 5, 6, 7, 8]), None);
        assert_eq!(parse_bestaetigung(0x01, &[1, 1, 2, 3, 4, 5, 6, 7, 8]), None);
    }
}
