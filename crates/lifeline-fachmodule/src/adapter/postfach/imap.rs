//! IMAP-Client der Anbindung „Postfach“ (LLH-1195, Design-Doc
//! `docs/superpowers/specs/2026-12-24-h102pt2t-postfach-alarme-design.md`, „Abholen“).
//!
//! Wie `adapter::smtp`: die Verbindung geht nur an die **geprüfte IP** (`check_host`,
//! `erste_erlaubte`), TLS ist implizit (Port 993) und läuft über die übergebene `ClientConfig`
//! (Vorgabe `instanz::zertifikat::webpki_config`). Das Protokoll spricht `async-imap`; was es
//! lesen darf, deckelt [`Begrenzt`] über die ganze Sitzung, denn sein eigener Puffer wüchse bis
//! 512 MiB.
//!
//! Ablauf eines Abrufs: Gruß, LOGIN, SELECT des Ordners. Ohne passenden Cursor (erster Lauf,
//! andere UIDVALIDITY) wird nur die Basis gesetzt, nichts geholt. Sonst: die Mails, die der
//! letzte Lauf übernommen hat, als gelesen markieren und in den Ablageordner verschieben (nur mit
//! MOVE), neue UIDs über dem Cursor suchen (höchstens [`ABRUF_MAX`]), Umschlag und Größe lesen,
//! Mails erlaubter Absender ganz holen (`BODY.PEEK[]`, ändert nichts), LOGOUT. Markiert wird also
//! erst nach dem Commit der Übernahme: eine ungelesene Mail ist im Postfach noch nicht verarbeitet.
//! Abgewiesene Mails bleiben unberührt. Der Probelauf prüft Anmeldung und Ordner mit EXAMINE und
//! ändert nichts.
//!
//! Kein Geheimnis und kein Text des Servers in Log oder Fehler: [`PostfachFehler`] trägt nur
//! einen Code.

use std::collections::BTreeSet;
use std::fmt;
use std::io;
use std::net::SocketAddr;
use std::pin::Pin;
use std::sync::Arc;
use std::task::{Context, Poll};
use std::time::Duration;

use age::secrecy::{ExposeSecret, SecretString};
use async_imap::error::Error as ImapError;
use async_imap::imap_proto::{Response, Status};
use futures::TryStreamExt;
use rustls_pki_types::ServerName;
use tokio::io::{AsyncRead, AsyncWrite, ReadBuf};
use tokio::net::TcpStream;
use tokio::time::{timeout_at, Instant};
use tokio_rustls::TlsConnector;

use super::mail::{Absenderliste, MAIL_MAX};
use crate::adapter::smtp::erste_erlaubte;
use crate::adapter::zustand::AdapterFehler;
use crate::public_api::webhook::ziel::{check_host, ZielFehler};

/// Frist für Namensauflösung und Verbindungsaufbau.
pub const VERBINDUNG_ZEITLIMIT: Duration = Duration::from_secs(5);
/// Frist für den TLS-Handshake.
pub const TLS_ZEITLIMIT: Duration = Duration::from_secs(30);
/// Frist für die ganze Sitzung.
pub const SITZUNG_ZEITLIMIT: Duration = Duration::from_secs(120);
/// Höchstzahl neuer Mails je Abruf; der Rest kommt im nächsten.
pub const ABRUF_MAX: usize = 20;
/// Was eine Sitzung höchstens liest (alle Antworten zusammen).
pub const SITZUNG_BYTES_MAX: u64 = (ABRUF_MAX as u64 + 2) * MAIL_MAX as u64;

/// Das Postfach einer Anbindung.
pub struct PostfachZiel<'a> {
    pub host: &'a str,
    pub port: u16,
    pub lan_erlaubt: bool,
    pub benutzer: &'a str,
    pub passwort: &'a SecretString,
    /// Ordner, in dem die Depeschen ankommen (`INBOX`).
    pub ordner: &'a str,
    /// Ordner, in den gelesene Depeschen verschoben werden; `None`: sie bleiben liegen.
    pub ablage: Option<&'a str>,
}

impl fmt::Debug for PostfachZiel<'_> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("PostfachZiel")
            .field("host", &self.host)
            .field("port", &self.port)
            .field("lan_erlaubt", &self.lan_erlaubt)
            .field("ordner", &self.ordner)
            .field("ablage", &self.ablage)
            .finish_non_exhaustive()
    }
}

/// Bis wohin ein Postfach gelesen ist.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct Cursor {
    pub uidvalidity: u32,
    /// Höchste UID, die schon verarbeitet (oder abgewiesen) ist.
    pub uid: u32,
}

/// Was ein Abruf tun soll.
#[derive(Debug, Clone, Copy)]
pub struct Auftrag<'a> {
    /// „Verbindung prüfen“: anmelden, Ordner prüfen, nichts ändern.
    pub probe: bool,
    /// Bisheriger Stand; `None` setzt die Basis.
    pub cursor: Option<Cursor>,
    /// UIDs, die der letzte Abruf übernommen hat: jetzt als gelesen markieren und in die Ablage.
    pub erledigt: &'a [u32],
    pub absender: &'a Absenderliste,
}

/// Eine geholte Mail.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Abgeholt {
    pub uid: u32,
    pub roh: Vec<u8>,
}

/// Warum eine Mail liegen blieb.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Abweisung {
    /// Absender nicht in der Liste (oder keiner).
    Absender,
    /// Größer als [`MAIL_MAX`].
    Groesse,
}

/// Eine Mail, die liegen bleibt.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Abgewiesen {
    pub uid: u32,
    /// Absender laut Umschlag.
    pub absender: Option<String>,
    pub grund: Abweisung,
}

/// Ergebnis eines Abrufs.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Abholung {
    /// Neuer Stand; `None` beim Probelauf.
    pub cursor: Option<Cursor>,
    /// Zahl der Mails im Ordner (Probelauf).
    pub im_ordner: Option<u32>,
    /// Die Basis wurde gesetzt (erster Lauf, neue UIDVALIDITY): nichts geholt.
    pub basis: bool,
    pub mails: Vec<Abgeholt>,
    pub abgewiesen: Vec<Abgewiesen>,
}

/// Warum ein Abruf scheiterte. Nur Codes, nie Text des Servers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PostfachFehler {
    Dns,
    ZielIntern,
    Verbindung,
    Zeitueberschreitung,
    Tls,
    /// Anmeldung abgelehnt.
    Anmeldung,
    /// Ordner oder Ablage gibt es nicht (oder sie sind nicht wählbar).
    Ordner,
    /// Antwort nicht lesbar oder unerwartet.
    Antwort,
    /// Der Server schickte mehr als [`SITZUNG_BYTES_MAX`].
    ZuGross,
}

impl PostfachFehler {
    /// Code des Adapter-Rahmens.
    pub fn adapter_fehler(self) -> AdapterFehler {
        match self {
            PostfachFehler::Dns => AdapterFehler::Dns,
            PostfachFehler::ZielIntern => AdapterFehler::ZielIntern,
            PostfachFehler::Verbindung => AdapterFehler::Verbindung,
            PostfachFehler::Zeitueberschreitung => AdapterFehler::Zeitueberschreitung,
            PostfachFehler::Tls => AdapterFehler::Tls,
            PostfachFehler::Anmeldung => AdapterFehler::Abgelehnt,
            PostfachFehler::Ordner => AdapterFehler::ZielUngueltig,
            PostfachFehler::Antwort => AdapterFehler::AntwortUngueltig,
            PostfachFehler::ZuGross => AdapterFehler::ZuGross,
        }
    }
}

/// Verbindet sich mit dem Postfach und ruft ab.
pub async fn abholen(
    ziel: &PostfachZiel<'_>,
    tls: Arc<rustls::ClientConfig>,
    auftrag: Auftrag<'_>,
) -> Result<Abholung, PostfachFehler> {
    let ende = Instant::now() + SITZUNG_ZEITLIMIT;
    let strom = verbinde(ziel, ende).await?;
    sitzung(strom, ziel, tls, auftrag, ende).await
}

/// Löst den Namen auf, prüft die Adressen und verbindet sich mit der ersten erlaubten (nie erneut
/// mit dem Namen).
async fn verbinde(ziel: &PostfachZiel<'_>, ende: Instant) -> Result<TcpStream, PostfachFehler> {
    let host = check_host(ziel.host, ziel.lan_erlaubt).map_err(|e| match e {
        ZielFehler::Intern | ZielFehler::Localhost => PostfachFehler::ZielIntern,
        _ => PostfachFehler::Dns,
    })?;
    let frist = (Instant::now() + VERBINDUNG_ZEITLIMIT).min(ende);
    let adressen: Vec<SocketAddr> =
        match timeout_at(frist, tokio::net::lookup_host((host.as_str(), ziel.port))).await {
            Err(_) => return Err(PostfachFehler::Zeitueberschreitung),
            Ok(Err(_)) => return Err(PostfachFehler::Dns),
            Ok(Ok(a)) => a.collect(),
        };
    if adressen.is_empty() {
        return Err(PostfachFehler::Dns);
    }
    let adresse = erste_erlaubte(adressen, ziel.lan_erlaubt).ok_or(PostfachFehler::ZielIntern)?;
    match timeout_at(frist, TcpStream::connect(adresse)).await {
        Err(_) => Err(PostfachFehler::Zeitueberschreitung),
        Ok(Err(_)) => Err(PostfachFehler::Verbindung),
        Ok(Ok(s)) => Ok(s),
    }
}

/// Eine Sitzung über einen verbundenen Strom: TLS, dann der Dialog. Generisch, damit Tests sie
/// über `tokio::io::duplex` mit einem geskripteten Server fahren.
pub(crate) async fn sitzung<S>(
    strom: S,
    ziel: &PostfachZiel<'_>,
    tls: Arc<rustls::ClientConfig>,
    auftrag: Auftrag<'_>,
    ende: Instant,
) -> Result<Abholung, PostfachFehler>
where
    S: AsyncRead + AsyncWrite + Unpin + Send + fmt::Debug + 'static,
{
    let name = ServerName::try_from(ziel.host.trim().trim_end_matches('.').to_ascii_lowercase())
        .map_err(|_| PostfachFehler::Tls)?;
    let frist = (Instant::now() + TLS_ZEITLIMIT).min(ende);
    let strom = match timeout_at(frist, TlsConnector::from(tls).connect(name, strom)).await {
        Err(_) => return Err(PostfachFehler::Zeitueberschreitung),
        Ok(Err(_)) => return Err(PostfachFehler::Tls),
        Ok(Ok(s)) => s,
    };
    let strom = Begrenzt::new(strom, SITZUNG_BYTES_MAX);
    match timeout_at(ende, dialog(strom, ziel, auftrag)).await {
        Err(_) => Err(PostfachFehler::Zeitueberschreitung),
        Ok(ergebnis) => ergebnis,
    }
}

async fn dialog<T>(
    strom: T,
    ziel: &PostfachZiel<'_>,
    auftrag: Auftrag<'_>,
) -> Result<Abholung, PostfachFehler>
where
    T: AsyncRead + AsyncWrite + Unpin + Send + fmt::Debug,
{
    let mut client = async_imap::Client::new(strom);
    let gruss = client
        .read_response()
        .await
        .map_err(io_fehler)?
        .ok_or(PostfachFehler::Verbindung)?;
    if !matches!(
        gruss.parsed(),
        Response::Data {
            status: Status::Ok,
            ..
        }
    ) {
        return Err(PostfachFehler::Antwort);
    }
    let mut session = client
        .login(ziel.benutzer, ziel.passwort.expose_secret())
        .await
        .map_err(|(e, _)| match e {
            ImapError::No(_) | ImapError::Bad(_) | ImapError::Validate(_) => {
                PostfachFehler::Anmeldung
            }
            e => einordnen(e),
        })?;
    let ergebnis = abruf(&mut session, ziel, auftrag).await;
    if ergebnis.is_ok() {
        // Ein Fehler beim Abmelden ändert nichts mehr am Ergebnis.
        let _ = session.logout().await;
    }
    ergebnis
}

async fn abruf<T>(
    s: &mut async_imap::Session<T>,
    ziel: &PostfachZiel<'_>,
    auftrag: Auftrag<'_>,
) -> Result<Abholung, PostfachFehler>
where
    T: AsyncRead + AsyncWrite + Unpin + Send + fmt::Debug,
{
    if auftrag.probe {
        let postfach = s.examine(ziel.ordner).await.map_err(ordner_fehler)?;
        if let Some(ablage) = ziel.ablage {
            s.examine(ablage).await.map_err(ordner_fehler)?;
        }
        return Ok(Abholung {
            im_ordner: Some(postfach.exists),
            ..Abholung::default()
        });
    }

    let postfach = s.select(ziel.ordner).await.map_err(ordner_fehler)?;
    let uidvalidity = postfach.uid_validity.ok_or(PostfachFehler::Antwort)?;
    let Some(cursor) = auftrag.cursor.filter(|c| c.uidvalidity == uidvalidity) else {
        // Erster Lauf oder neu aufgebautes Postfach: was schon da ist, bleibt liegen.
        let uid = match postfach.uid_next {
            Some(n) => n.saturating_sub(1),
            None => s
                .uid_search("ALL")
                .await
                .map_err(einordnen)?
                .into_iter()
                .max()
                .unwrap_or(0),
        };
        return Ok(Abholung {
            cursor: Some(Cursor { uidvalidity, uid }),
            basis: true,
            ..Abholung::default()
        });
    };

    if !auftrag.erledigt.is_empty() {
        erledigen(s, auftrag.erledigt, ziel.ablage).await?;
    }

    let Some(ab) = cursor.uid.checked_add(1) else {
        return Ok(Abholung {
            cursor: Some(cursor),
            ..Abholung::default()
        });
    };
    // `n:*` liefert auch die höchste UID, wenn sie unter n liegt (RFC 3501, 6.4.8).
    let neue: Vec<u32> = s
        .uid_search(format!("UID {ab}:*"))
        .await
        .map_err(einordnen)?
        .into_iter()
        .filter(|u| *u > cursor.uid)
        .collect::<BTreeSet<_>>()
        .into_iter()
        .take(ABRUF_MAX)
        .collect();
    let Some(&hoechste) = neue.last() else {
        return Ok(Abholung {
            cursor: Some(cursor),
            ..Abholung::default()
        });
    };

    let mut abgewiesen = Vec::new();
    let mut holen = Vec::new();
    {
        let mut antworten = s
            .uid_fetch(uid_menge(&neue), "(UID RFC822.SIZE ENVELOPE)")
            .await
            .map_err(einordnen)?;
        while let Some(f) = antworten.try_next().await.map_err(einordnen)? {
            let Some(uid) = f.uid.filter(|u| neue.contains(u)) else {
                continue;
            };
            let absender = f
                .envelope()
                .and_then(|e| e.from.as_ref())
                .and_then(|liste| liste.first())
                .and_then(|a| Some((a.mailbox.as_ref()?, a.host.as_ref()?)))
                .map(|(lokal, domain)| {
                    format!(
                        "{}@{}",
                        String::from_utf8_lossy(lokal),
                        String::from_utf8_lossy(domain).to_lowercase()
                    )
                });
            let erlaubt = absender
                .as_deref()
                .is_some_and(|a| auftrag.absender.erlaubt(a));
            let grund = if !erlaubt {
                Some(Abweisung::Absender)
            } else if f.size.is_none_or(|g| g as usize > MAIL_MAX) {
                Some(Abweisung::Groesse)
            } else {
                None
            };
            match grund {
                Some(grund) => abgewiesen.push(Abgewiesen {
                    uid,
                    absender,
                    grund,
                }),
                None => holen.push((uid, absender)),
            }
        }
    }

    let mut mails = Vec::new();
    if !holen.is_empty() {
        let uids: Vec<u32> = holen.iter().map(|(u, _)| *u).collect();
        let mut antworten = s
            .uid_fetch(uid_menge(&uids), "(UID BODY.PEEK[])")
            .await
            .map_err(einordnen)?;
        while let Some(f) = antworten.try_next().await.map_err(einordnen)? {
            let Some(uid) = f.uid.filter(|u| uids.contains(u)) else {
                continue;
            };
            if mails.iter().any(|m: &Abgeholt| m.uid == uid) {
                continue;
            }
            match f.body() {
                Some(roh) if roh.len() <= MAIL_MAX => mails.push(Abgeholt {
                    uid,
                    roh: roh.to_vec(),
                }),
                Some(_) => abgewiesen.push(Abgewiesen {
                    uid,
                    absender: holen
                        .iter()
                        .find(|(u, _)| *u == uid)
                        .and_then(|(_, a)| a.clone()),
                    grund: Abweisung::Groesse,
                }),
                None => {}
            }
        }
    }
    Ok(Abholung {
        cursor: Some(Cursor {
            uidvalidity,
            uid: hoechste,
        }),
        im_ordner: None,
        basis: false,
        mails,
        abgewiesen,
    })
}

/// Markiert die übernommenen Mails des letzten Abrufs als gelesen und verschiebt sie in die
/// Ablage. Ohne MOVE beim Server bleiben sie gelesen liegen; lehnt er ab (Ordner fehlt), auch:
/// das Abholen der Alarme geht vor, den Ordner prüft „Verbindung prüfen“.
async fn erledigen<T>(
    s: &mut async_imap::Session<T>,
    uids: &[u32],
    ablage: Option<&str>,
) -> Result<(), PostfachFehler>
where
    T: AsyncRead + AsyncWrite + Unpin + Send + fmt::Debug,
{
    let antworten = s
        .uid_store(uid_menge(uids), "+FLAGS.SILENT (\\Seen)")
        .await
        .map_err(einordnen)?;
    antworten.try_collect::<Vec<_>>().await.map_err(einordnen)?;
    let Some(ablage) = ablage else {
        return Ok(());
    };
    let faehig = s.capabilities().await.map_err(einordnen)?;
    if !faehig.has_str("MOVE") {
        return Ok(());
    }
    match s.uid_mv(uid_menge(uids), ablage).await {
        Ok(()) => Ok(()),
        Err(ImapError::No(_) | ImapError::Bad(_) | ImapError::Validate(_)) => {
            tracing::warn!("Postfach: Verschieben in die Ablage abgelehnt");
            Ok(())
        }
        Err(e) => Err(einordnen(e)),
    }
}

fn uid_menge(uids: &[u32]) -> String {
    uids.iter()
        .map(u32::to_string)
        .collect::<Vec<_>>()
        .join(",")
}

fn ordner_fehler(e: ImapError) -> PostfachFehler {
    match e {
        ImapError::No(_) | ImapError::Validate(_) => PostfachFehler::Ordner,
        e => einordnen(e),
    }
}

fn einordnen(e: ImapError) -> PostfachFehler {
    match e {
        ImapError::Io(e) => io_fehler(e),
        ImapError::ConnectionLost => PostfachFehler::Verbindung,
        _ => PostfachFehler::Antwort,
    }
}

fn io_fehler(e: io::Error) -> PostfachFehler {
    if e.get_ref().is_some_and(|i| i.is::<ZuViel>()) {
        PostfachFehler::ZuGross
    } else if e.kind() == io::ErrorKind::InvalidData {
        PostfachFehler::Antwort
    } else {
        PostfachFehler::Verbindung
    }
}

/// Der Server schickte mehr, als eine Sitzung lesen darf.
#[derive(Debug)]
struct ZuViel;

impl fmt::Display for ZuViel {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Postfach: Sitzung über dem Lesedeckel")
    }
}

impl std::error::Error for ZuViel {}

/// Ein Strom, der höchstens `rest` Bytes liest; darüber hinaus ein Fehler ([`ZuViel`]).
#[derive(Debug)]
struct Begrenzt<S> {
    inner: S,
    rest: u64,
}

impl<S> Begrenzt<S> {
    fn new(inner: S, max: u64) -> Self {
        Begrenzt { inner, rest: max }
    }
}

impl<S: AsyncRead + Unpin> AsyncRead for Begrenzt<S> {
    fn poll_read(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &mut ReadBuf<'_>,
    ) -> Poll<io::Result<()>> {
        let vorher = buf.filled().len();
        let this = &mut *self;
        match Pin::new(&mut this.inner).poll_read(cx, buf) {
            Poll::Ready(Ok(())) => {
                let gelesen = (buf.filled().len() - vorher) as u64;
                if gelesen > this.rest {
                    this.rest = 0;
                    return Poll::Ready(Err(io::Error::other(ZuViel)));
                }
                this.rest -= gelesen;
                Poll::Ready(Ok(()))
            }
            andere => andere,
        }
    }
}

impl<S: AsyncWrite + Unpin> AsyncWrite for Begrenzt<S> {
    fn poll_write(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &[u8],
    ) -> Poll<io::Result<usize>> {
        Pin::new(&mut self.inner).poll_write(cx, buf)
    }

    fn poll_flush(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut self.inner).poll_flush(cx)
    }

    fn poll_shutdown(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut self.inner).poll_shutdown(cx)
    }
}

#[cfg(test)]
mod tests;
