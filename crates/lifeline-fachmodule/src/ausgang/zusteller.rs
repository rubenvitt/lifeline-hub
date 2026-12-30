//! Der Weg nach draußen für den Lauf des Ausgangskorbs (LLH-2093, Spec Abschnitt 3; kanalneutral
//! seit LLH-2094, Spec `2026-11-25-ntaizave-ausgang-matrix-design.md` Abschnitt 6). Der Lauf gibt
//! je Versand einen [`Versandauftrag`] und bekommt [`Zustellt`] oder einen [`Fehlschlag`] mit dem
//! fertigen deutschen ETB-Grund zurück; die Zuordnung zu `AusgangFehler`, Wiederholung, ETB und
//! Abschluss bleiben im Lauf. Produktiv stellt [`SmtpZusteller`] E-Mails über den SMTP-Client mit
//! den Vertrauensankern des Systems zu und [`MatrixZusteller`] Nachrichten in Matrix-Räume über
//! den Client der Anbindung; Tests setzen einen eigenen [`Zusteller`] oder einen eigenen
//! [`SmtpTransport`] ein (Muster `public_api::webhook::ziel::Zusteller`). Das Fax hat einen
//! eigenen Weg mit Übergabe und späterer Abfrage des Stands ([`FaxZusteller`], LLH-2095); beide
//! Wege trägt [`Zustellwege`].

use std::sync::Arc;

mod matrix;
mod threema;
pub use matrix::{MatrixZusteller, MATRIX_ZUSTELL_ZEITLIMIT};
pub use threema::{
    teile_text, threema_teile, Teil, ThreemaZusteller, ZielWahl, THREEMA_ZUSTELL_ZEITLIMIT,
};

use chrono::{DateTime, Utc};
use futures::future::BoxFuture;

use super::nachricht::{self, Anhang, Schnappschuss};
pub use crate::adapter::lauf::Versandzugang;
use crate::adapter::sipgate::{self, FaxAuftrag, FaxStatus, SipgateFehler, SipgateZugang};
use crate::adapter::smtp::{self, SmtpFehler};
use crate::adapter::smtp_art::smtp_ziel;
use crate::externe_stelle::KanalArt;

/// Was ein Versand zum Zustellen braucht. Der Aufrufer hält dabei keine Datenbankverbindung.
pub struct Versandauftrag<'a> {
    /// Kennung der Zeile in `ausgang` (Message-ID, später Transaktions-ID je Teil).
    pub versand_id: &'a str,
    pub kanal: KanalArt,
    /// Zugang der Anbindung, die diesen Kanal bedient.
    pub zugang: &'a Versandzugang,
    pub adresse: &'a str,
    /// Dokument, aus dem der Versand stammt: entscheidet, ob `inhalt` Markdown ist
    /// ([`super::darstellung::ist_markdown`], LLH-2665).
    pub quelle: super::QuelleArt,
    pub betreff: &'a str,
    pub inhalt: &'a str,
    pub anhaenge: &'a [Anhang],
    /// Das PDF des Versands als `(Dateiname, Bytes)`; nur die E-Mail hängt es an (als erstes,
    /// LLH-2095), Matrix sendet es nicht.
    pub pdf: Option<(&'a str, &'a [u8])>,
    /// Schon gesendete und gemerkte Teile eines früheren Versuchs (`ausgang_teil`); der Zusteller
    /// lässt sie aus. Bei SMTP immer leer.
    pub gesendet: &'a [i64],
    /// Der gemerkte öffentliche Schlüssel des Empfängers als Hex (`org_threema_schluessel`,
    /// LLH-2096); nur bei Threema gesetzt, und nur wenn schon einer gemerkt ist.
    pub threema_schluessel: Option<&'a str>,
}

/// Warum eine Zustellung scheiterte, kanalneutral. Der Lauf ordnet daraus `AusgangFehler` zu.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Zustellfehler {
    /// Im Wiederholungsfenster erneut versuchen; `nicht_vor` ist eine Untergrenze für den
    /// nächsten Versuch (SMTP: immer `None`).
    Voruebergehend { nicht_vor: Option<DateTime<Utc>> },
    /// Die Gegenseite lehnt die Nachricht ab.
    Abgelehnt,
    /// Ob die Nachricht hinaus ist, weiß niemand; nie selbst wiederholt.
    Ungewiss,
    /// Die Anbindung ist nicht nutzbar; `pruefung_vorziehen` lässt ihren Lauf es gleich selbst
    /// feststellen und melden (ADR-0086).
    Anbindung { pruefung_vorziehen: bool },
    /// Kein Zutritt zum Ziel (Matrix-Raum).
    KeinZutritt,
    /// Verschlüsseln nicht möglich (Matrix).
    Verschluesselung,
    /// Die Nachricht ist der Gegenseite zu groß.
    ZuGross,
}

/// Eine gelungene Zustellung. `teile` sind die dabei gesendeten Teile als `(teil, event_id)`;
/// bei SMTP leer.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Zustellt {
    pub teile: Vec<(i64, String)>,
    /// Der beim Gateway abgefragte Schlüssel des Empfängers, wenn noch keiner gemerkt war
    /// (Threema, LLH-2096); der Lauf merkt ihn mit dem Ergebnis.
    pub neuer_schluessel: Option<String>,
}

/// Eine gescheiterte Zustellung. `grund` ist der fertige, feste deutsche Grund für den ETB-Text
/// (nie ein Text der Gegenseite), `smtp_status` füllt die Spalte `fehler_status`, `teile` sind
/// die bis zum Fehler gesendeten Teile.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Fehlschlag {
    pub fehler: Zustellfehler,
    pub grund: String,
    pub smtp_status: Option<u16>,
    pub teile: Vec<(i64, String)>,
    /// Wie [`Zustellt::neuer_schluessel`]: auch ein Fehlschlag nach der Abfrage merkt ihn.
    pub neuer_schluessel: Option<String>,
}

/// Stellt einen Versand über den Zugang seiner Anbindung zu.
pub trait Zusteller: Send + Sync {
    fn zustellen<'a>(
        &'a self,
        auftrag: &'a Versandauftrag<'a>,
    ) -> BoxFuture<'a, Result<Zustellt, Fehlschlag>>;
}

/// Die SMTP-Sitzung hinter [`SmtpZusteller`]: `von` und `an` sind die Umschlagadressen
/// (MAIL FROM, RCPT TO), `mail` die fertigen Bytes. Produktiv [`TlsTransport`]; Tests spielen
/// hier `SmtpFehler` ab und sehen die fertige Mail.
pub trait SmtpTransport: Send + Sync {
    fn senden<'a>(
        &'a self,
        zugang: &'a Versandzugang,
        von: &'a str,
        an: &'a str,
        mail: &'a [u8],
    ) -> BoxFuture<'a, Result<(), SmtpFehler>>;
}

impl<T: SmtpTransport + ?Sized> SmtpTransport for Arc<T> {
    fn senden<'a>(
        &'a self,
        zugang: &'a Versandzugang,
        von: &'a str,
        an: &'a str,
        mail: &'a [u8],
    ) -> BoxFuture<'a, Result<(), SmtpFehler>> {
        (**self).senden(zugang, von, an, mail)
    }
}

/// Der echte SMTP-Client. Die TLS-Konfiguration (Plattform-Verifier) wird einmal gebaut; fehlt
/// sie (keine Vertrauensanker), scheitert jede Zustellung mit `Tls`, nie ohne Prüfung.
pub struct TlsTransport {
    tls: Option<Arc<rustls::ClientConfig>>,
}

impl TlsTransport {
    /// Baut die TLS-Konfiguration; scheitert das, steht es einmal im Log.
    pub fn produktiv() -> Self {
        let tls = match crate::instanz::zertifikat::webpki_config() {
            Ok(c) => Some(Arc::new(c)),
            Err(e) => {
                tracing::error!(
                    "Ausgang per E-Mail: keine Vertrauensanker des Systems, Zustellungen \
                     scheitern: {e}"
                );
                None
            }
        };
        TlsTransport { tls }
    }
}

impl SmtpTransport for TlsTransport {
    fn senden<'a>(
        &'a self,
        zugang: &'a Versandzugang,
        von: &'a str,
        an: &'a str,
        mail: &'a [u8],
    ) -> BoxFuture<'a, Result<(), SmtpFehler>> {
        Box::pin(async move {
            let Some(tls) = self.tls.clone() else {
                return Err(SmtpFehler::Tls);
            };
            // Nach `check_einstellungen` scheitert das nur bei Altdaten; das Ziel ist dann so
            // unbrauchbar wie ein gesperrtes (Fehler der Anbindung, Einzelheit an ihr).
            let ziel = smtp_ziel(
                &zugang.einstellungen,
                &zugang.geheimnisse,
                zugang.lan_erlaubt,
                smtp::EHLO_VORGABE,
            )
            .map_err(|_| SmtpFehler::ZielIntern)?;
            smtp::sende(&ziel, tls, von, an, mail).await
        })
    }
}

/// Stellt E-Mails zu: baut die Nachricht aus dem Auftrag, übergibt sie dem [`SmtpTransport`] und
/// ordnet dessen `SmtpFehler` einem [`Fehlschlag`] mit festem Grund zu.
pub struct SmtpZusteller<T: SmtpTransport = TlsTransport> {
    transport: T,
}

impl SmtpZusteller {
    /// Der produktive Zusteller über [`TlsTransport`].
    pub fn produktiv() -> Self {
        SmtpZusteller {
            transport: TlsTransport::produktiv(),
        }
    }
}

impl<T: SmtpTransport> SmtpZusteller<T> {
    /// Ein Zusteller über einen eigenen Transport (für Tests).
    pub fn mit_transport(transport: T) -> Self {
        SmtpZusteller { transport }
    }
}

impl<T: SmtpTransport> Zusteller for SmtpZusteller<T> {
    fn zustellen<'a>(
        &'a self,
        auftrag: &'a Versandauftrag<'a>,
    ) -> BoxFuture<'a, Result<Zustellt, Fehlschlag>> {
        Box::pin(async move {
            // Nur E-Mail; ein Versand eines anderen Kanals darf nie als Mail hinausgehen.
            if auftrag.kanal != KanalArt::Email {
                return Err(kanal_nicht_bedient());
            }
            let (von, mail) = baue_smtp_mail(auftrag)?;
            self.transport
                .senden(auftrag.zugang, &von, auftrag.adresse, &mail)
                .await
                .map(|()| Zustellt::default())
                .map_err(smtp_fehlschlag)
        })
    }
}

/// Übergibt ein Fax und fragt seinen Stand ab (LLH-2095). Der Aufrufer hält dabei keine
/// Datenbankverbindung.
pub trait FaxZusteller: Send + Sync {
    /// Übergibt das Fax; liefert die Session-ID des Anbieters.
    fn senden<'a>(
        &'a self,
        zugang: &'a Versandzugang,
        auftrag: &'a FaxAuftrag<'a>,
    ) -> BoxFuture<'a, Result<String, SipgateFehler>>;

    /// Stand der Session.
    fn status<'a>(
        &'a self,
        zugang: &'a Versandzugang,
        session: &'a str,
    ) -> BoxFuture<'a, Result<FaxStatus, SipgateFehler>>;
}

/// Beide Wege nach draußen, wie der Lauf sie braucht: `mail` stellt einen [`Versandauftrag`] zu
/// (produktiv die [`Zustellerwahl`] für E-Mail und Matrix), `fax` übergibt Faxe und fragt ihren
/// Stand ab.
#[derive(Clone)]
pub struct Zustellwege {
    pub mail: Arc<dyn Zusteller>,
    pub fax: Arc<dyn FaxZusteller>,
}

/// Die echte sipgate-API (`adapter::sipgate`).
pub struct SipgateZusteller;

/// Zugang aus der Anbindung; ohne Token-ID oder Token ist die Anmeldung so gut wie abgelehnt.
fn sipgate_zugang(zugang: &Versandzugang) -> Result<SipgateZugang<'_>, SipgateFehler> {
    let token_id = zugang
        .einstellung("token_id")
        .ok_or(SipgateFehler::Status(401))?;
    let token = zugang
        .geheimnisse
        .get("token")
        .ok_or(SipgateFehler::Status(401))?;
    Ok(SipgateZugang {
        token_id,
        token,
        lan_erlaubt: zugang.lan_erlaubt,
    })
}

impl FaxZusteller for SipgateZusteller {
    fn senden<'a>(
        &'a self,
        zugang: &'a Versandzugang,
        auftrag: &'a FaxAuftrag<'a>,
    ) -> BoxFuture<'a, Result<String, SipgateFehler>> {
        Box::pin(async move { sipgate::senden(&sipgate_zugang(zugang)?, auftrag).await })
    }

    fn status<'a>(
        &'a self,
        zugang: &'a Versandzugang,
        session: &'a str,
    ) -> BoxFuture<'a, Result<FaxStatus, SipgateFehler>> {
        Box::pin(async move { sipgate::status(&sipgate_zugang(zugang)?, session).await })
    }
}

/// Ein vom Fax-Doppel übergebenes Fax.
#[derive(Debug, Clone)]
pub struct GesendetesFax {
    pub faxline_id: String,
    pub empfaenger: String,
    pub dateiname: String,
    pub pdf: Vec<u8>,
    pub mit_token: bool,
}

/// Das Fax-Doppel der e2e-Suite und der Tests (LLH-2095): nimmt jedes Fax an (Session
/// `sess-<n>`) und meldet es beim ersten Abfragen als gesendet, sofern nichts anderes geplant
/// ist. Ohne Netz; im Betrieb nur über [`testfaxzusteller`] und damit nur im Debug-Build.
#[derive(Default)]
pub struct AufzeichnenderFaxZusteller {
    gesendet: std::sync::Mutex<Vec<GesendetesFax>>,
    senden_plan: std::sync::Mutex<std::collections::VecDeque<Result<String, SipgateFehler>>>,
    status_plan: std::sync::Mutex<std::collections::VecDeque<Result<FaxStatus, SipgateFehler>>>,
    abfragen: std::sync::atomic::AtomicUsize,
}

impl AufzeichnenderFaxZusteller {
    pub fn gesendet(&self) -> Vec<GesendetesFax> {
        self.gesendet.lock().unwrap().clone()
    }
    /// Das Ergebnis des nächsten Sendens.
    pub fn plane_senden(&self, e: Result<String, SipgateFehler>) {
        self.senden_plan.lock().unwrap().push_back(e);
    }
    /// Das Ergebnis der nächsten Abfrage.
    pub fn plane_status(&self, e: Result<FaxStatus, SipgateFehler>) {
        self.status_plan.lock().unwrap().push_back(e);
    }
    /// Wie oft der Stand abgefragt wurde.
    pub fn abfragen(&self) -> usize {
        self.abfragen.load(std::sync::atomic::Ordering::SeqCst)
    }
}

impl FaxZusteller for AufzeichnenderFaxZusteller {
    fn senden<'a>(
        &'a self,
        zugang: &'a Versandzugang,
        auftrag: &'a FaxAuftrag<'a>,
    ) -> BoxFuture<'a, Result<String, SipgateFehler>> {
        Box::pin(async move {
            let mut liste = self.gesendet.lock().unwrap();
            liste.push(GesendetesFax {
                faxline_id: auftrag.faxline_id.to_string(),
                empfaenger: auftrag.empfaenger.to_string(),
                dateiname: auftrag.dateiname.to_string(),
                pdf: auftrag.pdf.to_vec(),
                mit_token: zugang.geheimnisse.contains_key("token"),
            });
            let n = liste.len();
            drop(liste);
            self.senden_plan
                .lock()
                .unwrap()
                .pop_front()
                .unwrap_or_else(|| Ok(format!("sess-{n}")))
        })
    }

    fn status<'a>(
        &'a self,
        _zugang: &'a Versandzugang,
        _session: &'a str,
    ) -> BoxFuture<'a, Result<FaxStatus, SipgateFehler>> {
        Box::pin(async move {
            self.abfragen
                .fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            self.status_plan
                .lock()
                .unwrap()
                .pop_front()
                .unwrap_or(Ok(FaxStatus::Gesendet))
        })
    }
}

/// Der Fehlschlag eines Kanals, den der Zusteller nicht bedient (fester Grund, nie gesendet).
fn kanal_nicht_bedient() -> Fehlschlag {
    Fehlschlag {
        fehler: Zustellfehler::Anbindung {
            pruefung_vorziehen: false,
        },
        grund: "Kanal wird hier nicht zugestellt".into(),
        smtp_status: None,
        teile: Vec::new(),
        neuer_schluessel: None,
    }
}

/// Die Weiche des Laufs: gibt jeden Versand dem Zusteller seines Kanals (LLH-2094, Spec
/// Abschnitt 6) und Threema (LLH-2096). Das Fax geht nicht hier, sondern über
/// [`Zustellwege::fax`]; es scheitert hier ohne Netz.
pub struct Zustellerwahl {
    email: Arc<dyn Zusteller>,
    matrix: Arc<dyn Zusteller>,
    threema: Arc<dyn Zusteller>,
}

impl Zustellerwahl {
    pub fn new(
        email: Arc<dyn Zusteller>,
        matrix: Arc<dyn Zusteller>,
        threema: Arc<dyn Zusteller>,
    ) -> Self {
        Zustellerwahl {
            email,
            matrix,
            threema,
        }
    }

    /// E-Mail über [`SmtpZusteller::produktiv`], Matrix über [`MatrixZusteller`] mit den Clients
    /// des Prozesses (dieselben wie in `Rahmen::matrix`), Threema über
    /// [`ThreemaZusteller::produktiv`].
    pub fn produktiv(matrix: Arc<crate::adapter::matrix::Clients>) -> Self {
        Zustellerwahl::new(
            Arc::new(SmtpZusteller::produktiv()),
            Arc::new(MatrixZusteller::new(matrix)),
            Arc::new(ThreemaZusteller::produktiv()),
        )
    }
}

impl Zusteller for Zustellerwahl {
    fn zustellen<'a>(
        &'a self,
        auftrag: &'a Versandauftrag<'a>,
    ) -> BoxFuture<'a, Result<Zustellt, Fehlschlag>> {
        match auftrag.kanal {
            KanalArt::Email => self.email.zustellen(auftrag),
            KanalArt::Matrix => self.matrix.zustellen(auftrag),
            KanalArt::Threema => self.threema.zustellen(auftrag),
            KanalArt::Fax => Box::pin(async { Err(kanal_nicht_bedient()) }),
        }
    }
}

/// Die Absenderadresse eines SMTP-Zugangs, normalisiert. Gespeichert ist sie nur getrimmt;
/// hinaus geht sie normalisiert. `None`: keine oder keine gültige Adresse.
pub fn smtp_absender(zugang: &Versandzugang) -> Option<String> {
    zugang
        .absender()
        .and_then(|a| crate::externe_stelle::kanal::normalize_email(a).ok())
}

/// Die Message-ID eines Versands (Spec E-Mail, Abschnitt 4), mit spitzen Klammern. Die Domain
/// ist die der Absenderadresse; ohne sie der Name, unter dem die Mail ohnehin hinausgeht.
fn message_id(versand_id: &str, von: &str) -> String {
    let host = von
        .rsplit_once('@')
        .map(|(_, d)| d)
        .filter(|d| !d.is_empty())
        .unwrap_or(smtp::EHLO_VORGABE);
    format!("<ausgang-{versand_id}@{host}>")
}

/// Der Fehlschlag einer unbrauchbaren Anbindung ohne Einzelheit (kein Absender, Nachricht nicht
/// baubar); derselbe Grund wie im Lauf für `anbindung_fehler` ohne SMTP-Fehler.
fn anbindung_unbrauchbar() -> Fehlschlag {
    Fehlschlag {
        fehler: Zustellfehler::Anbindung {
            pruefung_vorziehen: false,
        },
        grund: "Anbindung des Mailservers nicht nutzbar".into(),
        smtp_status: None,
        teile: Vec::new(),
        neuer_schluessel: None,
    }
}

/// Baut die Mail eines Auftrags: Umschlag-Absender und fertige Bytes.
fn baue_smtp_mail(auftrag: &Versandauftrag<'_>) -> Result<(String, Vec<u8>), Fehlschlag> {
    let von = smtp_absender(auftrag.zugang).ok_or_else(anbindung_unbrauchbar)?;
    let schnappschuss = Schnappschuss {
        betreff: auftrag.betreff.to_string(),
        inhalt: super::darstellung::klartext(auftrag.quelle, auftrag.inhalt),
    };
    let mail = nachricht::baue_mail(
        &von,
        auftrag.zugang.absender_name(),
        auftrag.adresse,
        &message_id(auftrag.versand_id, &von),
        &schnappschuss,
        auftrag.pdf,
        auftrag.anhaenge,
    )
    .map_err(|_| anbindung_unbrauchbar())?;
    Ok((von, mail))
}

/// Ordnet einen Fehler der SMTP-Sitzung zu (Spec E-Mail, Abschnitt 6): Art, fester Grund für
/// das ETB und SMTP-Code. Anmeldung und TLS brauchen einen Eingriff, ihr Lauf soll es gleich
/// selbst feststellen.
pub fn smtp_fehlschlag(e: SmtpFehler) -> Fehlschlag {
    let voruebergehend = Zustellfehler::Voruebergehend { nicht_vor: None };
    let anbindung = |pruefung_vorziehen| Zustellfehler::Anbindung { pruefung_vorziehen };
    let (fehler, grund) = match e {
        SmtpFehler::Voruebergehend(c) => (
            voruebergehend,
            format!("Mailserver nimmt vorübergehend nicht an (SMTP {c})"),
        ),
        SmtpFehler::Dns => (voruebergehend, "Mailserver nicht gefunden".into()),
        SmtpFehler::Zeitueberschreitung => (voruebergehend, "Mailserver antwortet nicht".into()),
        SmtpFehler::Verbindung => (voruebergehend, "Mailserver nicht erreichbar".into()),
        SmtpFehler::Abgelehnt(c) => (
            Zustellfehler::Abgelehnt,
            format!("vom Mailserver abgelehnt (SMTP {c})"),
        ),
        SmtpFehler::Ungewiss => (Zustellfehler::Ungewiss, "Zustellung unklar".into()),
        SmtpFehler::Anmeldung => (anbindung(true), "Anmeldung am Mailserver abgelehnt".into()),
        SmtpFehler::Tls => (
            anbindung(true),
            "verschlüsselte Verbindung zum Mailserver gescheitert".into(),
        ),
        SmtpFehler::ZielIntern => (
            anbindung(false),
            "Adresse des Mailservers nicht erlaubt".into(),
        ),
        SmtpFehler::Antwort => (anbindung(false), "Antwort des Mailservers unlesbar".into()),
    };
    Fehlschlag {
        fehler,
        grund,
        smtp_status: e.status(),
        teile: Vec::new(),
        neuer_schluessel: None,
    }
}

/// Das aufzeichnende Fax-Doppel, nur in einem Debug-Build (wie [`testzusteller`]).
pub fn testfaxzusteller() -> Option<Arc<AufzeichnenderFaxZusteller>> {
    cfg!(debug_assertions).then(|| Arc::new(AufzeichnenderFaxZusteller::default()))
}

/// Eine vom Test-Doppel angenommene Zustellung (ohne Text: der enthält Inhalt). `umfang` ist bei
/// E-Mail die Größe der fertigen Mail in Bytes, sonst die Zahl der Teile (Text und Anlagen).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Angenommen {
    pub kanal: KanalArt,
    pub adresse: String,
    pub umfang: usize,
}

/// Das Doppel der e2e-Suite (LLH-2093): nimmt jede Zustellung an und merkt sie sich, ohne
/// Netz. Eine E-Mail baut es wie [`SmtpZusteller`] (eine nicht baubare scheitert auch hier).
/// Nur über [`testzusteller`] zu bekommen, und das gibt es nur in Debug-Builds.
#[derive(Default)]
pub struct AufzeichnenderZusteller {
    angenommen: std::sync::Mutex<Vec<Angenommen>>,
}

impl AufzeichnenderZusteller {
    pub fn angenommen(&self) -> Vec<Angenommen> {
        self.angenommen.lock().unwrap().clone()
    }
}

impl Zusteller for AufzeichnenderZusteller {
    fn zustellen<'a>(
        &'a self,
        auftrag: &'a Versandauftrag<'a>,
    ) -> BoxFuture<'a, Result<Zustellt, Fehlschlag>> {
        Box::pin(async move {
            let umfang = match auftrag.kanal {
                KanalArt::Email => baue_smtp_mail(auftrag)?.1.len(),
                _ => 1 + auftrag.anhaenge.len(),
            };
            self.angenommen.lock().unwrap().push(Angenommen {
                kanal: auftrag.kanal,
                adresse: auftrag.adresse.to_string(),
                umfang,
            });
            Ok(Zustellt::default())
        })
    }
}

/// Das aufzeichnende Doppel, nur in einem Debug-Build; im Release-Build immer `None`, damit
/// kein Produktivbinary Mails verschluckt, auch nicht durch einen versehentlich gesetzten Schalter.
pub fn testzusteller() -> Option<Arc<AufzeichnenderZusteller>> {
    cfg!(debug_assertions).then(|| Arc::new(AufzeichnenderZusteller::default()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn doppel_nimmt_an_und_merkt_sich_nur_kanal_adresse_und_groesse() {
        let z = AufzeichnenderZusteller::default();
        let mut einstellungen = serde_json::Map::new();
        einstellungen.insert("absender".into(), "von@example.org".into());
        let zugang = Versandzugang {
            einstellungen,
            geheimnisse: Default::default(),
            lan_erlaubt: false,
            adapter_id: "a".into(),
        };
        let auftrag = Versandauftrag {
            versand_id: "v1",
            kanal: KanalArt::Email,
            zugang: &zugang,
            adresse: "an@example.org",
            quelle: crate::ausgang::QuelleArt::Lagebericht,
            betreff: "Betreff",
            inhalt: "abc",
            anhaenge: &[],
            pdf: None,
            gesendet: &[],
            threema_schluessel: None,
        };
        z.zustellen(&auftrag).await.unwrap();
        let angenommen = z.angenommen();
        assert_eq!(angenommen.len(), 1);
        assert_eq!(angenommen[0].kanal, KanalArt::Email);
        assert_eq!(angenommen[0].adresse, "an@example.org");
        assert!(angenommen[0].umfang > 3, "{angenommen:?}");
    }

    fn zugang() -> Versandzugang {
        let mut einstellungen = serde_json::Map::new();
        einstellungen.insert("absender".into(), "von@example.org".into());
        Versandzugang {
            einstellungen,
            geheimnisse: Default::default(),
            lan_erlaubt: false,
            adapter_id: "a".into(),
        }
    }

    fn auftrag<'a>(kanal: KanalArt, zugang: &'a Versandzugang) -> Versandauftrag<'a> {
        Versandauftrag {
            versand_id: "v1",
            kanal,
            zugang,
            adresse: "#lage:example.org",
            quelle: crate::ausgang::QuelleArt::Lagebericht,
            betreff: "Betreff",
            inhalt: "abc",
            anhaenge: &[],
            pdf: None,
            gesendet: &[],
            threema_schluessel: None,
        }
    }

    /// Ein Transport, der zählt, wie oft er gerufen wurde.
    #[derive(Default)]
    struct Zaehler(std::sync::atomic::AtomicUsize);

    impl SmtpTransport for Zaehler {
        fn senden<'a>(
            &'a self,
            _: &'a Versandzugang,
            _: &'a str,
            _: &'a str,
            _: &'a [u8],
        ) -> BoxFuture<'a, Result<(), SmtpFehler>> {
            self.0.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            Box::pin(async { Ok(()) })
        }
    }

    #[test]
    fn mail_eines_lageberichts_ist_klartext_ohne_markdown_zeichen() {
        let zugang = zugang();
        let mut a = auftrag(KanalArt::Email, &zugang);
        a.adresse = "an@example.org";
        a.inhalt = "## Lage\nPegel **steigt**\n- Damm\n\n-- \nSued\n";
        let mail = String::from_utf8(baue_smtp_mail(&a).unwrap().1).unwrap();
        assert!(mail.contains("Lage\r\n\r\nPegel steigt\r\n\r\n"), "{mail}");
        assert!(!mail.contains("##") && !mail.contains("**"), "{mail}");
        // Die Nachforderung ist schon Klartext und geht, wie sie ist.
        a.quelle = crate::ausgang::QuelleArt::Nachforderung;
        let mail = String::from_utf8(baue_smtp_mail(&a).unwrap().1).unwrap();
        assert!(mail.contains("## Lage"), "{mail}");
    }

    #[tokio::test]
    async fn smtp_zusteller_lehnt_andere_kanaele_ab() {
        let transport = Arc::new(Zaehler::default());
        let z = SmtpZusteller::mit_transport(transport.clone());
        let zugang = zugang();
        for kanal in [KanalArt::Matrix, KanalArt::Fax, KanalArt::Threema] {
            let f = z.zustellen(&auftrag(kanal, &zugang)).await.unwrap_err();
            assert_eq!(
                f.fehler,
                Zustellfehler::Anbindung {
                    pruefung_vorziehen: false
                },
                "{kanal:?}"
            );
        }
        assert_eq!(transport.0.load(std::sync::atomic::Ordering::SeqCst), 0);
    }

    #[tokio::test]
    async fn zustellerwahl_gibt_jedem_kanal_seinen_zusteller() {
        let email = Arc::new(AufzeichnenderZusteller::default());
        let matrix = Arc::new(AufzeichnenderZusteller::default());
        let threema = Arc::new(AufzeichnenderZusteller::default());
        let wahl = Zustellerwahl::new(email.clone(), matrix.clone(), threema.clone());
        let zugang = zugang();
        wahl.zustellen(&auftrag(KanalArt::Matrix, &zugang))
            .await
            .unwrap();
        assert!(email.angenommen().is_empty());
        assert_eq!(matrix.angenommen().len(), 1);
        let mut a = auftrag(KanalArt::Email, &zugang);
        a.adresse = "an@example.org";
        wahl.zustellen(&a).await.unwrap();
        assert_eq!(email.angenommen().len(), 1);
        wahl.zustellen(&auftrag(KanalArt::Threema, &zugang))
            .await
            .unwrap();
        assert_eq!(threema.angenommen().len(), 1);
        let f = wahl
            .zustellen(&auftrag(KanalArt::Fax, &zugang))
            .await
            .unwrap_err();
        assert!(matches!(f.fehler, Zustellfehler::Anbindung { .. }));
        assert_eq!(
            email.angenommen().len() + matrix.angenommen().len() + threema.angenommen().len(),
            3
        );
    }

    /// Die ETB-Gründe der E-Mail stehen fest: eine Änderung hier ist eine bewusste Änderung der
    /// Texte im Einsatztagebuch. Der `match` ohne Platzhalter bricht den Build, wenn ein neuer
    /// `SmtpFehler` keinen Eintrag bekommt.
    #[test]
    fn smtp_gruende_stehen_fest() {
        fn eintrag(e: SmtpFehler) -> (&'static str, Zustellfehler, Option<u16>) {
            let v = Zustellfehler::Voruebergehend { nicht_vor: None };
            let a = |p| Zustellfehler::Anbindung {
                pruefung_vorziehen: p,
            };
            match e {
                SmtpFehler::Voruebergehend(_) => (
                    "Mailserver nimmt vorübergehend nicht an (SMTP 451)",
                    v,
                    Some(451),
                ),
                SmtpFehler::Dns => ("Mailserver nicht gefunden", v, None),
                SmtpFehler::Zeitueberschreitung => ("Mailserver antwortet nicht", v, None),
                SmtpFehler::Verbindung => ("Mailserver nicht erreichbar", v, None),
                SmtpFehler::Abgelehnt(_) => (
                    "vom Mailserver abgelehnt (SMTP 550)",
                    Zustellfehler::Abgelehnt,
                    Some(550),
                ),
                SmtpFehler::Ungewiss => ("Zustellung unklar", Zustellfehler::Ungewiss, None),
                SmtpFehler::Anmeldung => ("Anmeldung am Mailserver abgelehnt", a(true), None),
                SmtpFehler::Tls => (
                    "verschlüsselte Verbindung zum Mailserver gescheitert",
                    a(true),
                    None,
                ),
                SmtpFehler::ZielIntern => ("Adresse des Mailservers nicht erlaubt", a(false), None),
                SmtpFehler::Antwort => ("Antwort des Mailservers unlesbar", a(false), None),
            }
        }
        for e in [
            SmtpFehler::Voruebergehend(451),
            SmtpFehler::Dns,
            SmtpFehler::Zeitueberschreitung,
            SmtpFehler::Verbindung,
            SmtpFehler::Abgelehnt(550),
            SmtpFehler::Ungewiss,
            SmtpFehler::Anmeldung,
            SmtpFehler::Tls,
            SmtpFehler::ZielIntern,
            SmtpFehler::Antwort,
        ] {
            let (grund, fehler, status) = eintrag(e);
            let f = smtp_fehlschlag(e);
            assert_eq!(f.grund, grund, "{e:?}");
            assert_eq!(f.fehler, fehler, "{e:?}");
            assert_eq!(f.smtp_status, status, "{e:?}");
            assert!(f.teile.is_empty());
        }
    }

    #[cfg(debug_assertions)]
    #[test]
    fn im_debug_build_gibt_es_das_doppel() {
        assert!(testzusteller().is_some());
        assert!(testfaxzusteller().is_some());
    }

    #[cfg(not(debug_assertions))]
    #[test]
    fn im_release_build_gibt_es_das_doppel_nie() {
        assert!(testzusteller().is_none());
        assert!(testfaxzusteller().is_none());
    }
}
