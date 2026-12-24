//! Alarmübernahme (LLH-1192): Alarmmeldungen werden Einsatzvorschläge.
//!
//! Design-Doc `docs/superpowers/specs/2026-12-24-sbpvrbkj-alarmuebernahme-design.md`, ADR-0198.
//! Ein Einwurf-Zugang (Profil `normalform`, `boswatch`, `fireboard`, `fe2`) oder ein signierter
//! Maschinenzugang (`POST /api/v1/alarms`, nur Normalform) liefert eine Meldung; [`profil`] deutet
//! sie in die Normalform ([`Alarm`]), [`repo`] legt daraus einen Vorschlag an oder schreibt ihn
//! fort. Ein Mensch, der Einsätze anlegen darf, nimmt ihn an, verknüpft ihn mit einem laufenden
//! Einsatz oder verwirft ihn.

pub mod adapter;
pub mod divera;
pub mod freitext;
pub mod koordinate;
pub mod normalform;
pub mod profil;
pub mod repo;
pub mod veranstaltung;

use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

/// Ein offener Vorschlag gilt so viele Stunden nach der letzten Meldung als abgelaufen.
pub const ABLAUF_STUNDEN: i64 = 12;
/// Geschlossene Vorschläge (offene ab der letzten Meldung) werden nach so vielen Tagen gelöscht.
pub const AUFBEWAHRUNG_TAGE: i64 = 7;

crate::wire_enum::wire_enum! {
    /// Wie ein Absender seine Meldung schickt: je Einwurf-Zugang eingestellt, bei einem Adapter,
    /// der Alarme abruft, der Code seiner Art (LLH-1193, LLH-1195).
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
    #[schema(as = AlarmProfil)]
    pub enum Profil {
        Normalform => "normalform",
        Boswatch => "boswatch",
        Fireboard => "fireboard",
        Fe2 => "fe2",
        /// Adapterart `divera` (Divera 24/7, Abruf `GET /api/v2/alarms`).
        Divera => "divera",
        /// Adapterart `postfach` (Alarm-E-Mails).
        Postfach => "postfach",
    }
    try_from = |s| format!("Unbekanntes Profil: {s}");
}

impl Profil {
    /// Kann ein Einwurf-Zugang dieses Profil haben? Die übrigen liefert nur ihr Adapter.
    pub fn is_einwurf(self) -> bool {
        matches!(
            self,
            Profil::Normalform | Profil::Boswatch | Profil::Fireboard | Profil::Fe2
        )
    }
}

crate::wire_enum::wire_enum! {
    /// Art einer Meldung (`kind` der Normalform).
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, ToSchema)]
    pub enum AlarmArt {
        #[default]
        Neu => "neu",
        Nachtrag => "nachtrag",
        Abbruch => "abbruch",
        Abschluss => "abschluss",
    }
}

impl AlarmArt {
    /// Beendet die Quelle den Vorschlag?
    pub fn is_ende(self) -> bool {
        matches!(self, AlarmArt::Abbruch | AlarmArt::Abschluss)
    }
}

crate::wire_enum::wire_enum! {
    /// Was aus einer Meldung wurde (`alarmmeldung.deutung`, Design-Doc D3). Die Antwort des
    /// Einwurfs verrät es nicht; „Anbindungen“ zeigt es je Zugang.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
    #[schema(as = AlarmDeutung)]
    pub enum Deutung {
        /// Neuer Vorschlag oder Nachtrag übernommen.
        Vorschlag => "vorschlag",
        /// `abbruch` oder `abschluss` hat den Vorschlag beendet.
        Beendet => "beendet",
        /// Zugang ohne vermerkte Freigabe des Aufgabenträgers: nur abgelegt.
        OhneFreigabe => "ohne_freigabe",
        /// Das Profil erkennt nichts Brauchbares (weder Stichwort noch Meldung).
        Ungedeutet => "ungedeutet",
        /// `abbruch` oder `abschluss` ohne bekannten Vorschlag.
        OhneVorschlag => "ohne_vorschlag",
        /// `sequence` kleiner als die zuletzt übernommene: nur im Verlauf.
        Veraltet => "veraltet",
        /// Gleicher Inhalt wie eine frühere Meldung zum Vorschlag: nicht übernommen, Hinweis.
        Frueher => "frueher",
        /// Der Vorschlag ist schon entschieden oder beendet: nur im Verlauf.
        NachEntscheidung => "nach_entscheidung",
    }
}

/// Der Einsatzort, wie der Absender ihn nennt.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, ToSchema)]
#[schema(as = AlarmOrt)]
pub struct Einsatzort {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub strasse: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hausnummer: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub plz: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gemeinde: Option<String>,
}

impl Einsatzort {
    pub fn is_leer(&self) -> bool {
        self.text.is_none()
            && self.strasse.is_none()
            && self.hausnummer.is_none()
            && self.plz.is_none()
            && self.gemeinde.is_none()
    }

    /// Eine Zeile für das Feld „Einsatzort“: der Text des Absenders oder „Straße Nr, PLZ Ort“.
    pub fn zeile(&self) -> Option<String> {
        if let Some(text) = &self.text {
            return Some(text.clone());
        }
        let strasse = [self.strasse.as_deref(), self.hausnummer.as_deref()]
            .into_iter()
            .flatten()
            .collect::<Vec<_>>()
            .join(" ");
        let gemeinde = [self.plz.as_deref(), self.gemeinde.as_deref()]
            .into_iter()
            .flatten()
            .collect::<Vec<_>>()
            .join(" ");
        let teile: Vec<&str> = [strasse.as_str(), gemeinde.as_str()]
            .into_iter()
            .filter(|t| !t.is_empty())
            .collect();
        (!teile.is_empty()).then(|| teile.join(", "))
    }
}

/// Ein alarmiertes Einsatzmittel. Ein Abgleich mit den Fahrzeugen der Org folgt später.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, ToSchema)]
#[schema(as = AlarmEinsatzmittel)]
pub struct Einsatzmittel {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub funkrufname: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub issi: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub opta: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fms: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ric: Option<String>,
}

/// Ein freies Feld des Absenders (Fireboard `customData`, FE2 `custom`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[schema(as = AlarmZusatz)]
pub struct Zusatz {
    pub bezeichnung: String,
    pub wert: String,
}

/// Eine Alarmmeldung in der Normalform (Konzept „Öffentliche API“, „Richtung herein“), gleich
/// aus welchem Profil. Felder, die der Absender nicht schickt, sind `None`; ein Nachtrag
/// überschreibt nur, was er mitbringt.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Alarm {
    pub external_id: Option<String>,
    pub message_id: Option<String>,
    pub sequence: Option<i64>,
    pub art: AlarmArt,
    pub is_test: bool,
    pub einsatznummer: Option<String>,
    pub stichwort: Option<String>,
    pub meldung: Option<String>,
    pub meldebild: Option<String>,
    pub ort: Einsatzort,
    pub koordinate: Option<koordinate::Wgs84>,
    /// UTC in `zeit::FORMAT`.
    pub alarmiert_at: Option<String>,
    pub meldender_name: Option<String>,
    pub meldender_telefon: Option<String>,
    pub einsatzmittel: Option<Vec<Einsatzmittel>>,
    pub zusatz: Option<Vec<Zusatz>>,
}

impl Alarm {
    /// Trägt die Meldung genug für einen Vorschlag? Ein Ende braucht nur die Kennung.
    pub fn is_deutbar(&self) -> bool {
        if self.art.is_ende() {
            return self.external_id.is_some();
        }
        self.stichwort.is_some() || self.meldung.is_some()
    }
}

/// Was eine abgelegte Meldung ausgelöst hat; nach dem Commit an [`nach_commit`].
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Folge {
    pub uebernahme: Option<repo::Uebernahme>,
    /// Ein Vorschlag, an dem gerade der Hinweis „Meldung entspricht einer früheren“ gesetzt wurde.
    pub hinweis_frueher: Option<i64>,
}

/// Deutet eine gerade abgelegte Meldung in der Transaktion der Ablage (Design-Doc D3, D5).
/// `freigegeben`: Der Zugang darf Vorschläge machen (Einwurf mit vermerkter Freigabe, signierter
/// Zugang immer); ohne Freigabe wird nur abgelegt, außer bei einem Probealarm.
pub async fn einwurf_deuten_tx(
    conn: &mut sqlx::SqliteConnection,
    quelle: &repo::Quelle<'_>,
    freigegeben: bool,
    alarm: Option<&Alarm>,
    abgelegt: crate::public_api::einwurf::ablage::Abgelegt,
    jetzt: &str,
) -> Result<Folge, crate::error::AppError> {
    use crate::public_api::einwurf::ablage::AlarmErgebnis;
    let Some(meldung_id) = abgelegt.id else {
        return Ok(Folge::default());
    };
    match abgelegt.ergebnis {
        AlarmErgebnis::Neu => {
            let uebernahme = match alarm {
                Some(a) if freigegeben || a.is_test => {
                    let bezug = repo::Meldungsbezug {
                        id: meldung_id,
                        frueher_id: abgelegt.frueher_id,
                    };
                    repo::uebernehmen_tx(conn, quelle, a, Some(bezug), jetzt).await?
                }
                Some(_) => {
                    repo::meldung_deuten_tx(conn, meldung_id, Deutung::OhneFreigabe, None).await?;
                    repo::Uebernahme::nur(Deutung::OhneFreigabe, None)
                }
                None => {
                    repo::meldung_deuten_tx(conn, meldung_id, Deutung::Ungedeutet, None).await?;
                    repo::Uebernahme::nur(Deutung::Ungedeutet, None)
                }
            };
            Ok(Folge {
                uebernahme: Some(uebernahme),
                hinweis_frueher: None,
            })
        }
        AlarmErgebnis::Wiederholung if freigegeben && alarm.is_some() => Ok(Folge {
            uebernahme: None,
            hinweis_frueher: repo::wiederholung_tx(conn, meldung_id, jetzt).await?,
        }),
        AlarmErgebnis::Wiederholung | AlarmErgebnis::Tagesgrenze => Ok(Folge::default()),
    }
}

/// Nach dem Commit: Live-Ereignis an die Anlegeberechtigten, Hinweis für einen neuen Vorschlag
/// (Probealarme melden sich nicht), Quittungen der Hinweise eines beendeten.
pub async fn nach_commit(
    pool: &sqlx::SqlitePool,
    live: &crate::live::LiveHub,
    org_id: i64,
    folge: &Folge,
) {
    let aendert = folge.hinweis_frueher.is_some()
        || folge
            .uebernahme
            .as_ref()
            .is_some_and(repo::Uebernahme::aendert_liste);
    if aendert {
        live.publiziere_einsatzvorschlaege(org_id);
    }
    let Some(u) = &folge.uebernahme else {
        return;
    };
    if !u.quittiert.is_empty() {
        crate::benachrichtigung::quittiert_zustellen_adapter(live, org_id, &u.quittiert);
    }
    if let (true, false, Some(id)) = (u.neu, u.is_test, u.vorschlag_id) {
        crate::benachrichtigung::melden(
            pool,
            live,
            crate::benachrichtigung::Anlass::einsatzvorschlag(org_id, id),
        )
        .await;
    }
}
