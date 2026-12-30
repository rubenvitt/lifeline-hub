//! IMAP-Client gegen einen kleinen Schein-Server über `tokio::io::duplex`, mit TLS über ein
//! rcgen-Zertifikat (wie `adapter::smtp::tests`).

use super::*;
use rustls_pki_types::{CertificateDer, PrivateKeyDer, PrivatePkcs8KeyDer};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio_rustls::TlsAcceptor;

use crate::instanz::zertifikat::provider;

struct Schluessel {
    server: Arc<rustls::ServerConfig>,
    client: Arc<rustls::ClientConfig>,
}

fn schluessel() -> Schluessel {
    let ck = rcgen::generate_simple_self_signed(vec!["localhost".to_string()]).unwrap();
    let cert: CertificateDer<'static> = ck.cert.der().clone();
    let key = PrivateKeyDer::Pkcs8(PrivatePkcs8KeyDer::from(ck.signing_key.serialize_der()));
    let server = rustls::ServerConfig::builder_with_provider(provider())
        .with_safe_default_protocol_versions()
        .unwrap()
        .with_no_client_auth()
        .with_single_cert(vec![cert.clone()], key)
        .unwrap();
    let mut wurzeln = rustls::RootCertStore::empty();
    wurzeln.add(cert).unwrap();
    let verifier =
        rustls::client::WebPkiServerVerifier::builder_with_provider(Arc::new(wurzeln), provider())
            .build()
            .unwrap();
    let client = rustls::ClientConfig::builder_with_provider(provider())
        .with_safe_default_protocol_versions()
        .unwrap()
        .dangerous()
        .with_custom_certificate_verifier(verifier)
        .with_no_client_auth();
    Schluessel {
        server: Arc::new(server),
        client: Arc::new(client),
    }
}

/// Eine Mail im Schein-Postfach.
#[derive(Clone)]
struct Mail {
    uid: u32,
    von: (&'static str, &'static str),
    roh: Vec<u8>,
    /// Größe, die der Server meldet (sonst die echte).
    groesse: Option<usize>,
}

fn mail(uid: u32, von: (&'static str, &'static str)) -> Mail {
    Mail {
        uid,
        von,
        roh: format!(
            "From: {}@{}\r\nSubject: Alarm {uid}\r\nMessage-ID: <m{uid}@x>\r\n\r\nStichwort: B {uid}\r\n",
            von.0, von.1
        )
        .into_bytes(),
        groesse: None,
    }
}

const LEITSTELLE: (&str, &str) = ("alarm", "Leitstelle.Example");
const FREMD: (&str, &str) = ("werbung", "spam.example");

#[derive(Clone)]
struct Postfach {
    uidvalidity: u32,
    mails: Vec<Mail>,
    anmeldung: bool,
    ordner: Vec<&'static str>,
    move_faehig: bool,
}

impl Default for Postfach {
    fn default() -> Self {
        Postfach {
            uidvalidity: 42,
            mails: Vec::new(),
            anmeldung: true,
            ordner: vec!["INBOX", "Erledigt"],
            move_faehig: true,
        }
    }
}

impl Postfach {
    fn uid_next(&self) -> u32 {
        self.mails.iter().map(|m| m.uid).max().unwrap_or(0) + 1
    }

    fn menge(&self, text: &str) -> Vec<&Mail> {
        let uids: Vec<u32> = text.split(',').filter_map(|u| u.parse().ok()).collect();
        self.mails
            .iter()
            .filter(|m| uids.contains(&m.uid))
            .collect()
    }

    /// Antwort auf einen Befehl (ohne Tag); die abschließende Zeile ergänzt der Server.
    fn antwort(&self, befehl: &str) -> (Vec<u8>, &'static str) {
        let mut aus = Vec::new();
        let (wort, rest) = befehl.split_once(' ').unwrap_or((befehl, ""));
        match wort.to_ascii_uppercase().as_str() {
            "LOGIN" if self.anmeldung => (aus, "OK angemeldet"),
            "LOGIN" => (aus, "NO [AUTHENTICATIONFAILED] nein"),
            "SELECT" | "EXAMINE" => {
                if !self.ordner.contains(&rest.trim_matches('"')) {
                    return (aus, "NO kein solcher Ordner");
                }
                aus.extend(
                    format!(
                        "* {} EXISTS\r\n* 0 RECENT\r\n* FLAGS (\\Seen)\r\n\
                         * OK [UIDVALIDITY {}] u\r\n* OK [UIDNEXT {}] n\r\n",
                        self.mails.len(),
                        self.uidvalidity,
                        self.uid_next()
                    )
                    .bytes(),
                );
                (aus, "OK [READ-WRITE] gewählt")
            }
            "CAPABILITY" => {
                let mv = if self.move_faehig { " MOVE" } else { "" };
                aus.extend(format!("* CAPABILITY IMAP4rev1{mv}\r\n").bytes());
                (aus, "OK")
            }
            "LOGOUT" => {
                aus.extend(b"* BYE tschuess\r\n");
                (aus, "OK")
            }
            "UID" => self.uid(rest),
            _ => (aus, "BAD unbekannt"),
        }
    }

    fn uid(&self, befehl: &str) -> (Vec<u8>, &'static str) {
        let mut aus = Vec::new();
        let teile: Vec<&str> = befehl.splitn(3, ' ').collect();
        match teile[0].to_ascii_uppercase().as_str() {
            "SEARCH" => {
                let ab: u32 = teile[2].trim_end_matches(":*").parse().unwrap_or(1);
                let mut uids: Vec<u32> = self
                    .mails
                    .iter()
                    .map(|m| m.uid)
                    .filter(|u| *u >= ab)
                    .collect();
                if uids.is_empty() {
                    uids.extend(self.mails.iter().map(|m| m.uid).max());
                }
                for u in uids {
                    aus.extend(format!(" {u}").bytes());
                }
                let mut zeile = b"* SEARCH".to_vec();
                zeile.extend(aus);
                zeile.extend(b"\r\n");
                (zeile, "OK")
            }
            "FETCH" => {
                let (menge, was) = teile[1..]
                    .join(" ")
                    .split_once(' ')
                    .map_or((String::new(), String::new()), |(a, b)| {
                        (a.to_string(), b.to_string())
                    });
                for (i, m) in self.menge(&menge).into_iter().enumerate() {
                    if was.contains("ENVELOPE") {
                        aus.extend(
                            format!(
                                "* {} FETCH (UID {} RFC822.SIZE {} ENVELOPE (NIL \"Alarm\" \
                                 ((NIL NIL \"{}\" \"{}\")) NIL NIL NIL NIL NIL NIL NIL))\r\n",
                                i + 1,
                                m.uid,
                                m.groesse.unwrap_or(m.roh.len()),
                                m.von.0,
                                m.von.1
                            )
                            .bytes(),
                        );
                    } else {
                        aus.extend(
                            format!(
                                "* {} FETCH (UID {} BODY[] {{{}}}\r\n",
                                i + 1,
                                m.uid,
                                m.roh.len()
                            )
                            .bytes(),
                        );
                        aus.extend(&m.roh);
                        aus.extend(b")\r\n");
                    }
                }
                (aus, "OK")
            }
            "STORE" | "MOVE" => (aus, "OK"),
            _ => (aus, "BAD unbekannt"),
        }
    }
}

/// Fährt den Schein-Server; liefert die gesehenen Befehle ohne Tag.
async fn server(
    strom: tokio::io::DuplexStream,
    tls: Arc<rustls::ServerConfig>,
    postfach: Postfach,
) -> Vec<String> {
    let strom = TlsAcceptor::from(tls).accept(strom).await.unwrap();
    let mut r = BufReader::new(strom);
    r.get_mut()
        .write_all(b"* OK IMAP bereit\r\n")
        .await
        .unwrap();
    r.get_mut().flush().await.unwrap();
    let mut gesehen = Vec::new();
    loop {
        let mut zeile = String::new();
        match r.read_line(&mut zeile).await {
            Ok(0) | Err(_) => break,
            Ok(_) => {}
        }
        let zeile = zeile.trim_end().to_string();
        let Some((tag, befehl)) = zeile.split_once(' ') else {
            break;
        };
        gesehen.push(befehl.to_string());
        let (aus, ende) = postfach.antwort(befehl);
        let w = r.get_mut();
        w.write_all(&aus).await.unwrap();
        w.write_all(format!("{tag} {ende}\r\n").as_bytes())
            .await
            .unwrap();
        w.flush().await.unwrap();
        if befehl.eq_ignore_ascii_case("LOGOUT") {
            break;
        }
    }
    gesehen
}

fn passwort() -> SecretString {
    SecretString::from("geheim".to_string())
}

fn liste() -> Absenderliste {
    Absenderliste::lesen("alarm@leitstelle.example").unwrap()
}

async fn fahre(
    postfach: Postfach,
    ablage: Option<&str>,
    auftrag: Auftrag<'_>,
) -> (Result<Abholung, PostfachFehler>, Vec<String>) {
    let k = schluessel();
    let pw = passwort();
    let ziel = PostfachZiel {
        host: "localhost",
        port: 993,
        lan_erlaubt: false,
        benutzer: "nutzer",
        passwort: &pw,
        ordner: "INBOX",
        ablage,
    };
    let (c, s) = tokio::io::duplex(64 * 1024);
    let server = tokio::spawn(server(s, k.server, postfach));
    let ergebnis = sitzung(
        c,
        &ziel,
        k.client,
        auftrag,
        Instant::now() + SITZUNG_ZEITLIMIT,
    )
    .await;
    (ergebnis, server.await.unwrap())
}

fn auftrag<'a>(cursor: Option<Cursor>, liste: &'a Absenderliste) -> Auftrag<'a> {
    Auftrag {
        probe: false,
        cursor,
        erledigt: &[],
        absender: liste,
    }
}

const CURSOR: Cursor = Cursor {
    uidvalidity: 42,
    uid: 4,
};

#[tokio::test]
async fn erster_lauf_setzt_nur_die_basis() {
    let l = liste();
    let p = Postfach {
        mails: vec![mail(3, LEITSTELLE), mail(4, LEITSTELLE)],
        ..Postfach::default()
    };
    let (e, gesehen) = fahre(p, None, auftrag(None, &l)).await;
    let a = e.unwrap();
    assert!(a.basis && a.mails.is_empty());
    assert_eq!(a.cursor, Some(CURSOR));
    assert_eq!(gesehen[0], "LOGIN \"nutzer\" \"geheim\"");
    assert!(!gesehen.iter().any(|b| b.starts_with("UID")));
    assert_eq!(gesehen.last().unwrap(), "LOGOUT");
}

#[tokio::test]
async fn neue_mails_erlaubter_absender_werden_geholt_und_gelesen_markiert() {
    let l = liste();
    let p = Postfach {
        mails: vec![
            mail(4, LEITSTELLE),
            mail(5, LEITSTELLE),
            mail(6, FREMD),
            mail(7, LEITSTELLE),
        ],
        ..Postfach::default()
    };
    let (e, gesehen) = fahre(p, None, auftrag(Some(CURSOR), &l)).await;
    let a = e.unwrap();
    assert!(!a.basis);
    assert_eq!(
        a.mails.iter().map(|m| m.uid).collect::<Vec<_>>(),
        vec![5, 7]
    );
    assert!(String::from_utf8_lossy(&a.mails[0].roh).contains("Stichwort: B 5"));
    assert_eq!(
        a.abgewiesen,
        vec![Abgewiesen {
            uid: 6,
            absender: Some("werbung@spam.example".into()),
            grund: Abweisung::Absender
        }]
    );
    assert_eq!(
        a.cursor,
        Some(Cursor {
            uidvalidity: 42,
            uid: 7
        })
    );
    assert!(gesehen.contains(&"UID SEARCH UID 5:*".to_string()));
    assert!(gesehen.contains(&"UID FETCH 5,7 (UID BODY.PEEK[])".to_string()));
    // Markiert wird erst im nächsten Lauf, nach dem Commit der Übernahme.
    assert!(!gesehen
        .iter()
        .any(|b| b.contains("STORE") || b.contains("MOVE")));
}

#[tokio::test]
async fn nichts_neues_laesst_den_cursor_stehen() {
    let l = liste();
    let p = Postfach {
        mails: vec![mail(4, LEITSTELLE)],
        ..Postfach::default()
    };
    let (e, gesehen) = fahre(p, None, auftrag(Some(CURSOR), &l)).await;
    let a = e.unwrap();
    assert_eq!((a.cursor, a.mails.len()), (Some(CURSOR), 0));
    assert!(!gesehen.iter().any(|b| b.starts_with("UID FETCH")));
}

#[tokio::test]
async fn neue_uidvalidity_setzt_die_basis_neu() {
    let l = liste();
    let p = Postfach {
        uidvalidity: 43,
        mails: vec![mail(1, LEITSTELLE), mail(2, LEITSTELLE)],
        ..Postfach::default()
    };
    let (e, _) = fahre(p, None, auftrag(Some(CURSOR), &l)).await;
    let a = e.unwrap();
    assert!(a.basis && a.mails.is_empty());
    assert_eq!(
        a.cursor,
        Some(Cursor {
            uidvalidity: 43,
            uid: 2
        })
    );
}

#[tokio::test]
async fn zu_grosse_mail_bleibt_liegen() {
    let l = liste();
    let mut gross = mail(5, LEITSTELLE);
    gross.groesse = Some(MAIL_MAX + 1);
    let p = Postfach {
        mails: vec![gross],
        ..Postfach::default()
    };
    let (e, gesehen) = fahre(p, None, auftrag(Some(CURSOR), &l)).await;
    let a = e.unwrap();
    assert!(a.mails.is_empty());
    assert_eq!(a.abgewiesen[0].grund, Abweisung::Groesse);
    assert_eq!(a.cursor.unwrap().uid, 5);
    assert!(!gesehen.iter().any(|b| b.contains("BODY.PEEK")));
}

#[tokio::test]
async fn hoechstens_abruf_max_je_lauf() {
    let l = liste();
    let p = Postfach {
        mails: (5..5 + ABRUF_MAX as u32 + 5)
            .map(|u| mail(u, LEITSTELLE))
            .collect(),
        ..Postfach::default()
    };
    let (e, _) = fahre(p, None, auftrag(Some(CURSOR), &l)).await;
    let a = e.unwrap();
    assert_eq!(a.mails.len(), ABRUF_MAX);
    assert_eq!(a.cursor.unwrap().uid, 4 + ABRUF_MAX as u32);
}

#[tokio::test]
async fn erledigte_werden_gelesen_markiert_und_mit_move_abgelegt() {
    let l = liste();
    let p = Postfach {
        mails: vec![mail(3, LEITSTELLE), mail(4, LEITSTELLE)],
        ..Postfach::default()
    };
    let a = Auftrag {
        erledigt: &[3, 4],
        ..auftrag(Some(CURSOR), &l)
    };
    let (e, gesehen) = fahre(p.clone(), Some("Erledigt"), a).await;
    assert!(e.is_ok());
    let store = gesehen
        .iter()
        .position(|b| b == "UID STORE 3,4 +FLAGS.SILENT (\\Seen)")
        .unwrap();
    let mv = gesehen
        .iter()
        .position(|b| b == "UID MOVE 3,4 \"Erledigt\"")
        .unwrap();
    assert!(store < mv);

    // Ohne MOVE bleiben sie gelesen liegen, ohne Ablage auch; der Abruf läuft trotzdem.
    let ohne = Postfach {
        move_faehig: false,
        ..p.clone()
    };
    let (e, gesehen) = fahre(ohne, Some("Erledigt"), a).await;
    assert!(e.is_ok());
    assert!(gesehen.iter().any(|b| b.starts_with("UID STORE 3,4")));
    assert!(!gesehen.iter().any(|b| b.contains("MOVE")));
    let (e, gesehen) = fahre(p, None, a).await;
    assert!(e.is_ok());
    assert!(gesehen.iter().any(|b| b.starts_with("UID STORE 3,4")));
    assert!(!gesehen
        .iter()
        .any(|b| b.contains("CAPABILITY") || b.contains("MOVE")));
}

#[tokio::test]
async fn anmeldung_abgelehnt() {
    let l = liste();
    let p = Postfach {
        anmeldung: false,
        ..Postfach::default()
    };
    let (e, gesehen) = fahre(p, None, auftrag(Some(CURSOR), &l)).await;
    assert_eq!(e, Err(PostfachFehler::Anmeldung));
    assert_eq!(e.unwrap_err().adapter_fehler(), AdapterFehler::Abgelehnt);
    assert!(!gesehen.iter().any(|b| b.starts_with("SELECT")));
}

#[tokio::test]
async fn fehlender_ordner_ist_ziel_ungueltig() {
    let l = liste();
    let p = Postfach {
        ordner: vec!["Posteingang"],
        ..Postfach::default()
    };
    let (e, _) = fahre(p, None, auftrag(Some(CURSOR), &l)).await;
    assert_eq!(e, Err(PostfachFehler::Ordner));
    assert_eq!(
        PostfachFehler::Ordner.adapter_fehler(),
        AdapterFehler::ZielUngueltig
    );
}

#[tokio::test]
async fn probelauf_prueft_ordner_und_ablage_ohne_zu_aendern() {
    let l = liste();
    let p = Postfach {
        mails: vec![mail(5, LEITSTELLE)],
        ..Postfach::default()
    };
    let probe = Auftrag {
        probe: true,
        ..auftrag(Some(CURSOR), &l)
    };
    let (e, gesehen) = fahre(p.clone(), Some("Erledigt"), probe).await;
    assert_eq!(
        e,
        Ok(Abholung {
            im_ordner: Some(1),
            ..Abholung::default()
        })
    );
    assert_eq!(
        gesehen,
        vec![
            "LOGIN \"nutzer\" \"geheim\"",
            "EXAMINE \"INBOX\"",
            "EXAMINE \"Erledigt\"",
            "LOGOUT"
        ]
    );
    let (e, _) = fahre(p, Some("Archiv"), probe).await;
    assert_eq!(e, Err(PostfachFehler::Ordner));
}

#[tokio::test]
async fn falsches_zertifikat_ist_tls() {
    let fremd = schluessel();
    let k = schluessel();
    let pw = passwort();
    let l = liste();
    let ziel = PostfachZiel {
        host: "localhost",
        port: 993,
        lan_erlaubt: false,
        benutzer: "nutzer",
        passwort: &pw,
        ordner: "INBOX",
        ablage: None,
    };
    let (c, s) = tokio::io::duplex(64 * 1024);
    let server = tokio::spawn(async move {
        let _ = TlsAcceptor::from(fremd.server).accept(s).await;
    });
    let e = sitzung(
        c,
        &ziel,
        k.client,
        auftrag(None, &l),
        Instant::now() + SITZUNG_ZEITLIMIT,
    )
    .await;
    assert_eq!(e, Err(PostfachFehler::Tls));
    server.await.unwrap();
}

#[tokio::test]
async fn lesedeckel_bricht_ab() {
    let (mut c, mut s) = tokio::io::duplex(1024);
    let mut b = Begrenzt::new(&mut c, 10);
    s.write_all(&[b'x'; 16]).await.unwrap();
    let mut puffer = [0u8; 16];
    let fehler = b.read(&mut puffer).await.unwrap_err();
    assert_eq!(io_fehler(fehler), PostfachFehler::ZuGross);
}

#[test]
fn debug_zeigt_kein_passwort() {
    let pw = passwort();
    let ziel = PostfachZiel {
        host: "imap.example",
        port: 993,
        lan_erlaubt: false,
        benutzer: "nutzer",
        passwort: &pw,
        ordner: "INBOX",
        ablage: None,
    };
    assert!(!format!("{ziel:?}").contains("geheim"));
}
