use super::*;

const BERLIN: Tz = chrono_tz::Europe::Berlin;

fn freitext_mail() -> Vec<u8> {
    concat!(
        "From: \"ILS Musterstadt\" <Alarm@Leitstelle.Example>\r\n",
        "To: alarm@wache.example\r\n",
        "Subject: Alarm B 2 Hauptstr.\r\n",
        "Message-ID: <abc-123@leitstelle.example>\r\n",
        "Content-Type: text/plain; charset=ISO-8859-1\r\n",
        "Content-Transfer-Encoding: quoted-printable\r\n",
        "\r\n",
        "Einsatznummer: 2026-77\r\n",
        "Stichwort: B 2\r\n",
        "Stra=DFe: Hauptstra=DFe 5\r\n",
        "Ort: Musterstadt\r\n",
        "Alarmzeit: 24.12.2026 14:05\r\n",
        "Sachverhalt: Rauch aus Dachstuhl\r\n",
    )
    .as_bytes()
    .to_vec()
}

fn anhang_mail(typ: &str, name: &str, inhalt: &str) -> Vec<u8> {
    format!(
        concat!(
            "From: alarm@leitstelle.example\r\n",
            "Subject: Einsatzdaten\r\n",
            "Message-ID: <xml-1@leitstelle.example>\r\n",
            "Content-Type: multipart/mixed; boundary=\"b\"\r\n",
            "\r\n",
            "--b\r\n",
            "Content-Type: text/plain; charset=utf-8\r\n",
            "\r\n",
            "Siehe Anhang.\r\n",
            "--b\r\n",
            "Content-Type: application/pdf; name=depesche.pdf\r\n",
            "Content-Disposition: attachment; filename=depesche.pdf\r\n",
            "Content-Transfer-Encoding: base64\r\n",
            "\r\n",
            "JVBERi0xLjQK\r\n",
            "--b\r\n",
            "Content-Type: {typ}; charset=utf-8; name={name}\r\n",
            "Content-Disposition: attachment; filename={name}\r\n",
            "\r\n",
            "{inhalt}\r\n",
            "--b--\r\n",
        ),
        typ = typ,
        name = name,
        inhalt = inhalt
    )
    .into_bytes()
}

const FIREBOARD_XML: &str = "<fireboardOperation version=\"1.0\"><uniqueId>FB-9</uniqueId>\
    <basicData><externalNumber>2026-9</externalNumber><keyword>H 1</keyword>\
    <announcement>Baum auf Straße</announcement><location>Am Markt 1, Musterstadt</location>\
    </basicData></fireboardOperation>";

#[test]
fn freitext_mail_mit_latin1_und_quoted_printable() {
    let d = lesen(&freitext_mail()).expect("Mail");
    assert_eq!(d.absender.as_deref(), Some("Alarm@leitstelle.example"));
    assert_eq!(d.message_id.as_deref(), Some("abc-123@leitstelle.example"));
    assert_eq!(d.betreff.as_deref(), Some("Alarm B 2 Hauptstr."));
    let g = deuten(&d, MailProfil::Freitext, &Bezeichnungen::default(), BERLIN);
    let a = g.alarm.expect("gedeutet");
    assert_eq!(a.stichwort.as_deref(), Some("B 2"));
    assert_eq!(a.ort.strasse.as_deref(), Some("Hauptstraße"));
    assert_eq!(a.external_id.as_deref(), Some("2026-77"));
    assert_eq!(a.message_id.as_deref(), Some("abc-123@leitstelle.example"));
    assert_eq!(a.art, AlarmArt::Neu);
    assert_eq!(g.inhalt.external_id.as_deref(), Some("2026-77"));
    assert_eq!(
        g.inhalt.message_id.as_deref(),
        Some("abc-123@leitstelle.example")
    );
    let roh: Value = serde_json::from_str(&g.inhalt.rohdaten).unwrap();
    assert_eq!(roh["absender"], "Alarm@leitstelle.example");
    assert_eq!(roh["inhaltstyp"], "text/plain");
    assert!(roh["body"].as_str().unwrap().contains("Hauptstraße 5"));
    // Keine weiteren Kopfzeilen.
    assert!(roh.get("to").is_none() && !g.inhalt.rohdaten.contains("wache.example"));
}

#[test]
fn fireboard_anhang_wird_gedeutet_pdf_bleibt_draussen() {
    let d = lesen(&anhang_mail("text/xml", "einsatz.xml", FIREBOARD_XML)).unwrap();
    assert_eq!(d.anhaenge.len(), 1, "nur XML/JSON-Anhänge");
    let g = deuten(&d, MailProfil::Fireboard, &Bezeichnungen::default(), BERLIN);
    let a = g.alarm.expect("gedeutet");
    assert_eq!(a.stichwort.as_deref(), Some("H 1"));
    assert_eq!(a.external_id.as_deref(), Some("FB-9"));
    let roh: Value = serde_json::from_str(&g.inhalt.rohdaten).unwrap();
    assert_eq!(roh["anhang"], "einsatz.xml");
    assert!(roh["body"]
        .as_str()
        .unwrap()
        .starts_with("<fireboardOperation"));
    assert!(!g.inhalt.rohdaten.contains("Siehe Anhang"));
}

#[test]
fn fe2_anhang_ohne_geheimnis_in_den_rohdaten() {
    let json = r#"{"type":"ALARM","authorization":"geheim","data":{"externalId":"F-1","keyword":"B 3","message":["Brand"]}}"#;
    let d = lesen(&anhang_mail("application/json", "alarm.json", json)).unwrap();
    let g = deuten(&d, MailProfil::Fe2, &Bezeichnungen::default(), BERLIN);
    assert_eq!(g.alarm.unwrap().stichwort.as_deref(), Some("B 3"));
    assert!(!g.inhalt.rohdaten.contains("geheim"));
}

#[test]
fn anhangprofil_ohne_passenden_anhang_ist_ungedeutet() {
    let d = lesen(&freitext_mail()).unwrap();
    let g = deuten(&d, MailProfil::Fireboard, &Bezeichnungen::default(), BERLIN);
    assert!(g.alarm.is_none());
    assert!(g.inhalt.external_id.is_none());
    assert_eq!(
        g.inhalt.message_id.as_deref(),
        Some("abc-123@leitstelle.example")
    );
}

#[test]
fn abschluss_im_betreff_beendet() {
    let mail = String::from_utf8(freitext_mail())
        .unwrap()
        .replace("Subject: Alarm B 2", "Subject: Einsatzabschluss B 2");
    let d = lesen(mail.as_bytes()).unwrap();
    let a = deuten(&d, MailProfil::Freitext, &Bezeichnungen::default(), BERLIN)
        .alarm
        .unwrap();
    assert_eq!(a.art, AlarmArt::Abschluss);
}

#[test]
fn rohdaten_bleiben_unter_der_grenze() {
    let lang = format!("Stichwort: B 1\nSachverhalt: {}\n", "\"ä\\".repeat(40_000));
    let mail = format!(
        "From: a@b.example\r\nSubject: x\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n{lang}"
    );
    let d = lesen(mail.as_bytes()).unwrap();
    let g = deuten(&d, MailProfil::Freitext, &Bezeichnungen::default(), BERLIN);
    assert!(g.inhalt.rohdaten.len() <= ROHDATEN_MAX);
    let roh: Value = serde_json::from_str(&g.inhalt.rohdaten).unwrap();
    assert_eq!(roh["gekuerzt"], true);
}

#[test]
fn absenderliste_adressen_und_domains() {
    let l = Absenderliste::lesen("alarm@leitstelle.example; @ils.example\n").unwrap();
    assert!(l.erlaubt("Alarm@Leitstelle.example"));
    assert!(l.erlaubt("wer@ILS.example"));
    assert!(!l.erlaubt("wer@sub.ils.example"));
    assert!(!l.erlaubt("boese@leitstelle.example.evil"));
    assert!(Absenderliste::lesen("").is_err());
    assert!(Absenderliste::lesen("@kein-punkt").is_err());
    assert!(Absenderliste::lesen("keine adresse").is_err());
    assert_eq!(domain_von("a@b.example"), "b.example");
}

#[test]
fn keine_mail_ist_none() {
    assert!(lesen(b"").is_none());
}
