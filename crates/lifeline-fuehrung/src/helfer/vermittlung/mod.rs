//! Vermittlung der Helfergeräte vom Hub an das ELW (LLH-2392, ADR-0153): Der Hub reicht Anmeldung,
//! Ziel, „Ich bin raus“ und Position über die Instanzkopplung an das ELW weiter, das den Einsatz
//! führt. Hier der Schalter der Fähigkeit `helfer_vermittlung`, die Grenzen und die Einträge der
//! Helferfelder im `SpiegelPaket`.
//!
//! - [`ausgang`]: der Ausgang des Hubs; eine Meldung bleibt, bis das ELW sie quittiert.
//! - [`abbildung`]: Verweise auf Zeilen des Einsatzes zwischen Hub und ELW.
//! - [`hub`]: die vermittelte Helfer-Kopplung am Hub.
//! - [`fern`]: das ELW verarbeitet die Meldungen des Hubs und schickt seine Entscheide.
//! - [`positionen`]: der Positionspuffer des Hubs, nur im Speicher.
//! - [`sichtung`]: Sichtungen der Helfer-App an einen Einsatz, den ein ELW führt (LLH-2450).

pub mod abbildung;
pub mod ausgang;
pub mod fern;
pub mod hub;
pub mod positionen;
pub mod sichtung;

use self::abbildung::Verweis;
use crate::wire_enum::wire_enum;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

/// Höchstzahl Meldungen je Antwort des Hubs.
pub const HELFER_MELDUNGEN_MAX: usize = 200;
/// Höchstzahl Meldungen einer Helfer-Kopplung (`ferne_kennung`) je Antwort, ohne `raus` und
/// `abgemeldet`: Das ELW arbeitet die Meldungen einer Kennung der Reihe nach ab und hält bei der
/// ersten offenen an. Hängt eine Kopplung, belegen ihre Meldungen so nicht den Platz der übrigen.
pub const HELFER_MELDUNGEN_JE_KENNUNG_MAX: usize = 20;
/// Höchstens so viele Bytes Meldungen je Antwort, die älteste zuerst; Stopp an der ersten, die
/// nicht mehr passt.
pub const HELFER_MELDUNGEN_BYTES_MAX: usize = 64 * 1024;
/// Größte `daten` (JSON) einer Meldung oder eines Entscheids.
pub const HELFER_DATEN_BYTES_MAX: usize = 16 * 1024;
/// Höchstzahl Entscheide je Anfrage des ELW.
pub const HELFER_ENTSCHEIDE_MAX: usize = 100;
/// Höchstzahl Meldungs- bzw. Entscheid-Quittungen je Paket.
pub const HELFER_QUITTUNGEN_MAX: usize = 200;
/// Höchstzahl gewünschter bzw. gelieferter Positionen je Paket.
pub const HELFER_POSITIONEN_MAX: usize = 200;
/// Alle Helferfelder der Anfrage des ELW zusammen.
pub const HELFER_ANFRAGE_BYTES_MAX: usize = 32 * 1024;
/// Alle Helferfelder der Antwort des Hubs zusammen.
pub const HELFER_ANTWORT_BYTES_MAX: usize = 96 * 1024;
/// Höchstzahl offener Meldungen je Einsatz am Hub; sind es so viele, ist `join`, Ziel, Pause und
/// Quittung 503 [`GRUND_AUSGANG_VOLL`].
pub const AUSGANG_JE_EINSATZ_MAX: usize = 500;
/// Danach löscht der Takt eine Meldung ohne Zustellung, außer `raus` und `abgemeldet`: die bleiben
/// bis zur Quittung, sonst hielte das ELW eine bestätigte Kraft bis zu ihrem Ablauf.
pub const AUSGANG_ALTER_MAX: Duration = Duration::from_secs(24 * 60 * 60);
/// Danach verfällt eine gepufferte Position.
pub const POSITION_ALTER_MAX: Duration = Duration::from_secs(120);
/// Größte `ferne_kennung` (UUID v4 in Bindestrich-Form).
pub const KENNUNG_BYTES_MAX: usize = 36;
/// Größte `art` einer Meldung oder eines Entscheids im Paket (Text, damit eine neue Art das Paket
/// nicht unlesbar macht).
pub const ART_BYTES_MAX: usize = 32;
/// Größter Zeitpunkt im Paket (`seit` einer Meldung, `zeitpunkt` einer Position).
pub const ZEITPUNKT_BYTES_MAX: usize = 40;

/// `reason` des 503, wenn der Ausgang eines Einsatzes [`AUSGANG_JE_EINSATZ_MAX`] erreicht hat.
pub const GRUND_AUSGANG_VOLL: &str = "relay_backlog";

/// Ob eine Kennung eines Helfers ins Paket darf: höchstens [`KENNUNG_BYTES_MAX`] Byte und
/// nennbar wie eine Aktenkennung (belegt im JSON genau ihre Länge).
pub fn is_kennung_gueltig(kennung: &str) -> bool {
    kennung.len() <= KENNUNG_BYTES_MAX
        && crate::instanz::spiegel::paket::is_kennung_nennbar(kennung)
}

/// Ob ein Fehler beim Anwenden einer Meldung oder eines Entscheids eine fachliche Ablehnung ist,
/// die ein erneuter Versuch nicht ändert: ein 4xx, aber kein 409 aus der Datenbank. Ein Abbruch
/// durch UNIQUE, FK oder den Schreibschutz eines Spiegels nennt `AppError::status` zwar 409, er
/// hängt aber am Stand anderer Zeilen und kann mit der nächsten Runde gelingen, also wie ein 5xx
/// keine Quittung. Ein CHECK (422) hängt nur an den Werten der Zeile selbst und bleibt fachlich.
pub fn is_fachlich_abgelehnt(fehler: &crate::error::AppError) -> bool {
    let status = fehler.status();
    status.is_client_error()
        && !(matches!(fehler, crate::error::AppError::Database(_))
            && status == axum::http::StatusCode::CONFLICT)
}

/// Ob `daten` einer Meldung oder eines Entscheids als JSON höchstens
/// [`HELFER_DATEN_BYTES_MAX`] Byte belegen.
pub fn is_daten_klein(daten: &serde_json::Value) -> bool {
    serde_json::to_vec(daten).is_ok_and(|v| v.len() <= HELFER_DATEN_BYTES_MAX)
}

impl HelferMeldung {
    /// Die Art der Meldung; `None`, wenn diese Seite sie nicht kennt.
    pub fn art(&self) -> Option<MeldungArt> {
        MeldungArt::parse(&self.art)
    }

    /// Ob die Meldung die Prüfung des Pakets beim ELW besteht (`SpiegelPaket::check`): Kennung,
    /// Einsatzkennung, Längen von Art und Zeitpunkt und Größe der Daten.
    pub fn is_gueltig(&self) -> bool {
        is_kennung_gueltig(&self.kennung)
            && crate::instanz::spiegel::paket::is_kennung_nennbar(&self.einsatz)
            && self.art.len() <= ART_BYTES_MAX
            && self.seit.len() <= ZEITPUNKT_BYTES_MAX
            && is_daten_klein(&self.daten)
    }
}

impl HelferPosition {
    /// Ob die Koordinaten im Wertebereich liegen, die Genauigkeit endlich und nicht negativ und
    /// der Zeitpunkt höchstens [`ZEITPUNKT_BYTES_MAX`] Byte lang ist.
    pub fn is_gueltig(&self) -> bool {
        is_kennung_gueltig(&self.kennung)
            && self.zeitpunkt.len() <= ZEITPUNKT_BYTES_MAX
            && (-90.0..=90.0).contains(&self.lat)
            && (-180.0..=180.0).contains(&self.lon)
            && self.genauigkeit.is_none_or(|g| g.is_finite() && g >= 0.0)
    }
}

wire_enum! {
    /// Art einer Meldung des Hubs an das ELW (`helfer_vermittlung_ausgang.art`, CHECK in
    /// Migration 0417).
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
    pub enum MeldungArt {
        /// Das Helfergerät hat sich angemeldet (Profil und Ziel in `daten`).
        Angemeldet => "angemeldet",
        /// Das Gerät hat sein Ziel geändert.
        ZielGeaendert => "ziel_geaendert",
        /// Das Gerät hat sich abgemeldet.
        Abgemeldet => "abgemeldet",
        /// „Ich bin raus“.
        Raus => "raus",
        /// Die Ortung ist pausiert.
        Pausiert => "pausiert",
        /// Die Ortung läuft wieder.
        Fortgesetzt => "fortgesetzt",
        /// Ein Schritt an einem Auftrag (Annehmen, Ablehnen, Erledigt).
        Quittung => "quittung",
        /// „Frei“ ohne Auftrag (LLH-2156): das ELW meldet Ziel und Person frei.
        Frei => "frei",
    }
}

/// Eine Meldung des Hubs an das ELW, das den Einsatz führt.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HelferMeldung {
    /// Kennung der Meldung im Ausgang des Hubs; das ELW quittiert sie damit.
    pub id: i64,
    /// `ferne_kennung` der Helfer-Kopplung.
    pub kennung: String,
    /// `einsatz.kennung` des Einsatzes.
    pub einsatz: String,
    /// Wire-Wert von [`MeldungArt`], bewusst als Text: Eine Art, die diese Seite nicht kennt
    /// (neuer Hub, `PROTOKOLL` bleibt 6), darf das Paket nicht unlesbar machen. [`Self::art`]
    /// liefert die bekannte Art, `None` heißt: quittieren und verwerfen. Der Hub setzt hier
    /// immer `MeldungArt::as_str()`.
    pub art: String,
    pub daten: serde_json::Value,
    /// Wann der Hub die Meldung eingereiht hat (`zeit::FORMAT`, UTC).
    pub seit: String,
}

/// Ein Entscheid des ELW zu einer vermittelten Helfer-Kopplung (Entscheidung 3: Stand statt
/// Ereignis). `daten` ist der ganze [`EntscheidStand`]; der Hub richtet sich allein danach.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HelferEntscheid {
    /// `ferne_kennung` der Helfer-Kopplung.
    pub kennung: String,
    /// Wire-Wert von [`EntscheidArt`], abgeleitet aus dem Unterschied zum zuletzt quittierten
    /// Stand und nur informativ; als Text wie [`HelferMeldung::art`].
    pub art: String,
    pub daten: serde_json::Value,
}

wire_enum! {
    /// Art eines Entscheids des ELW ([`HelferEntscheid::art`]), nur informativ: Der Hub wendet
    /// den Stand in `daten` an, nicht die Art.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
    pub enum EntscheidArt {
        /// Neu `aktiv`, oder an einer aktiven Kopplung mehr als nur Ziel oder Ablauf geändert.
        Bestaetigt => "bestaetigt",
        /// Die Leitung hat abgelehnt.
        Abgelehnt => "abgelehnt",
        /// Nur das Ziel ist anders.
        ZielGesetzt => "ziel_gesetzt",
        /// Die Kopplung ist beendet (Grund im Stand).
        Beendet => "beendet",
        /// Nur der Ablauf ist anders.
        Verlaengert => "verlaengert",
    }
}

/// Der Stand einer fernen Helfer-Kopplung am ELW, wie ihn der Hub übernimmt (`daten` eines
/// [`HelferEntscheid`]). Das ELW schickt ihn, solange er vom zuletzt quittierten
/// (`geraet_kopplung.vermittlung_quittiert`) abweicht.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EntscheidStand {
    /// Wire-Wert von [`crate::helfer::HelferStatus`]: `unbestaetigt`, `aktiv`, `abgelehnt` oder
    /// `beendet`.
    pub zustand: String,
    /// Bei `abgelehnt` und `beendet` der Wire-Wert von
    /// [`crate::helfer::anmeldung::HelferEndeGrund`].
    #[serde(default)]
    pub grund: Option<String>,
    /// Ziel beim ELW (Einheit oder Fahrzeug); nur bei `unbestaetigt` und `aktiv`.
    #[serde(default)]
    pub ziel: Option<Verweis>,
    /// Ob die Leitung eine Person zugeordnet hat. Bleibt für ein älteres Gegenüber neben
    /// [`Self::person_verweis`].
    #[serde(default)]
    pub person: bool,
    /// Die zugeordnete Person beim ELW (Tabelle `person`); nur bei `unbestaetigt` und `aktiv`.
    /// Der Hub setzt damit `person_id` der vermittelten Kopplung, damit Aufträge an die Person
    /// die App erreichen. Ein älteres ELW sendet sie nicht.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub person_verweis: Option<Verweis>,
    /// Ob das Gerät die Position seines Ziels schreibt.
    #[serde(default)]
    pub ortungsgeraet: bool,
    /// Ablauf der Kopplung beim ELW (`zeit::FORMAT`, UTC); nur bei `unbestaetigt` und `aktiv`.
    #[serde(default)]
    pub laeuft_ab_at: Option<String>,
}

impl EntscheidStand {
    /// Die Art des Entscheids aus dem Unterschied zum zuletzt quittierten Stand `vorher`.
    pub fn art_nach(&self, vorher: Option<&EntscheidStand>) -> EntscheidArt {
        use crate::helfer::HelferStatus;
        match HelferStatus::parse(&self.zustand) {
            Some(HelferStatus::Abgelehnt) => return EntscheidArt::Abgelehnt,
            Some(HelferStatus::Beendet) => return EntscheidArt::Beendet,
            _ => {}
        }
        let Some(v) = vorher.filter(|v| v.zustand == self.zustand) else {
            return if self.zustand == HelferStatus::Aktiv.as_str() {
                EntscheidArt::Bestaetigt
            } else {
                EntscheidArt::ZielGesetzt
            };
        };
        let sonst_gleich = self.person == v.person
            && self.person_verweis == v.person_verweis
            && self.ortungsgeraet == v.ortungsgeraet;
        if sonst_gleich && self.ziel == v.ziel {
            EntscheidArt::Verlaengert
        } else if sonst_gleich && self.laeuft_ab_at == v.laeuft_ab_at {
            EntscheidArt::ZielGesetzt
        } else {
            EntscheidArt::Bestaetigt
        }
    }
}

/// Die letzte Position eines vermittelten Helfergeräts (`zeitpunkt` in `zeit::FORMAT`, UTC).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HelferPosition {
    /// `ferne_kennung` der Helfer-Kopplung.
    pub kennung: String,
    pub lat: f64,
    pub lon: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub genauigkeit: Option<f64>,
    pub zeitpunkt: String,
}

static AKTIV: AtomicBool = AtomicBool::new(true);

/// Ob diese Instanz die Fähigkeit `helfer_vermittlung` beim Melden nennt und verarbeitet: immer,
/// außer ein Test stellt eine ältere Version nach ([`helfer_vermittlung_fuer_tests`]).
pub fn is_aktiv() -> bool {
    AKTIV.load(Ordering::Relaxed)
}

/// Test-Hook: lässt diese Instanz wie eine ältere Version auftreten (`false`): sie nennt die
/// Fähigkeit nicht, verarbeitet keine Helferfelder und quittiert nichts. Prozessweit für jede
/// Instanz, also nur in einem Test-Binary mit nacheinander laufenden Tests aufrufen. Nicht
/// `cfg(test)`, kein Aufrufer im Produktcode.
#[doc(hidden)]
pub fn helfer_vermittlung_fuer_tests(an: bool) {
    AKTIV.store(an, Ordering::Relaxed);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn stand(zustand: &str) -> EntscheidStand {
        EntscheidStand {
            zustand: zustand.into(),
            grund: None,
            ziel: Some(Verweis {
                tabelle: "einheit".into(),
                schluessel: "3".into(),
                gegen: None,
            }),
            person: false,
            person_verweis: None,
            ortungsgeraet: false,
            laeuft_ab_at: Some("2026-12-03 12:00:00".into()),
        }
    }

    /// LLH-2409: Nur eine fachliche Ablehnung wird quittiert; ein Constraint-409 oder der
    /// Spiegelschutz ist technisch und bleibt offen wie ein 5xx.
    #[tokio::test]
    async fn constraint_und_spiegelschutz_sind_keine_fachliche_ablehnung() {
        use crate::error::AppError;
        assert!(is_fachlich_abgelehnt(&AppError::Conflict("x".into())));
        assert!(is_fachlich_abgelehnt(&AppError::Validation("x".into())));
        assert!(is_fachlich_abgelehnt(&AppError::UnprocessableEntity(
            "x".into()
        )));
        assert!(is_fachlich_abgelehnt(&AppError::NotFound));
        assert!(!is_fachlich_abgelehnt(&AppError::Internal("x".into())));
        assert!(!is_fachlich_abgelehnt(&AppError::Database(
            sqlx::Error::RowNotFound
        )));

        let pool = crate::db::test_pool().await;
        sqlx::query("CREATE TABLE t (k TEXT UNIQUE CHECK (k <> 'verboten'))")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("INSERT INTO t (k) VALUES ('a')")
            .execute(&pool)
            .await
            .unwrap();
        let unique = AppError::from(
            sqlx::query("INSERT INTO t (k) VALUES ('a')")
                .execute(&pool)
                .await
                .unwrap_err(),
        );
        assert_eq!(unique.status(), axum::http::StatusCode::CONFLICT);
        assert!(!is_fachlich_abgelehnt(&unique), "UNIQUE ist technisch");
        let check = AppError::from(
            sqlx::query("INSERT INTO t (k) VALUES ('verboten')")
                .execute(&pool)
                .await
                .unwrap_err(),
        );
        assert_eq!(check.status(), axum::http::StatusCode::UNPROCESSABLE_ENTITY);
        assert!(
            is_fachlich_abgelehnt(&check),
            "CHECK hängt nur an der Zeile"
        );

        let meldung = crate::instanz::spiegel::SCHUTZ_NACHRICHT;
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "CREATE TRIGGER t_schutz BEFORE UPDATE ON t BEGIN SELECT RAISE(ABORT, '{meldung}'); END"
        )))
        .execute(&pool)
        .await
        .unwrap();
        let schutz = AppError::from(
            sqlx::query("UPDATE t SET k = 'b'")
                .execute(&pool)
                .await
                .unwrap_err(),
        );
        assert_eq!(schutz.status(), axum::http::StatusCode::CONFLICT);
        assert!(
            !is_fachlich_abgelehnt(&schutz),
            "der Spiegelschutz ist technisch"
        );
    }

    #[test]
    fn entscheid_art_folgt_dem_unterschied() {
        let aktiv = stand("aktiv");
        assert_eq!(aktiv.art_nach(None), EntscheidArt::Bestaetigt);
        assert_eq!(
            aktiv.art_nach(Some(&stand("unbestaetigt"))),
            EntscheidArt::Bestaetigt
        );
        let mut ziel = aktiv.clone();
        ziel.ziel.as_mut().unwrap().schluessel = "4".into();
        assert_eq!(ziel.art_nach(Some(&aktiv)), EntscheidArt::ZielGesetzt);
        let mut laenger = aktiv.clone();
        laenger.laeuft_ab_at = Some("2026-12-04 12:00:00".into());
        assert_eq!(laenger.art_nach(Some(&aktiv)), EntscheidArt::Verlaengert);
        let mut ortung = aktiv.clone();
        ortung.ortungsgeraet = true;
        assert_eq!(ortung.art_nach(Some(&aktiv)), EntscheidArt::Bestaetigt);
        let mut person = aktiv.clone();
        person.person = true;
        person.person_verweis = Some(Verweis {
            tabelle: "person".into(),
            schluessel: "7".into(),
            gegen: None,
        });
        assert_eq!(person.art_nach(Some(&aktiv)), EntscheidArt::Bestaetigt);
        assert_eq!(stand("abgelehnt").art_nach(None), EntscheidArt::Abgelehnt);
        assert_eq!(
            stand("beendet").art_nach(Some(&aktiv)),
            EntscheidArt::Beendet
        );
        // Der Stand reist als `daten`; ein älteres Feld fehlt, ein Ziel ohne `gegen` auch.
        let json = serde_json::to_value(&aktiv).unwrap();
        assert_eq!(json["zustand"], "aktiv");
        assert!(
            json.get("person_verweis").is_none(),
            "ohne Person fehlt das Feld (ein älterer Hub liest es nicht)"
        );
        let knapp: EntscheidStand =
            serde_json::from_value(serde_json::json!({"zustand": "beendet", "grund": "revoked"}))
                .unwrap();
        assert_eq!(
            (knapp.ziel, knapp.person_verweis, knapp.laeuft_ab_at),
            (None, None, None)
        );
    }
}
