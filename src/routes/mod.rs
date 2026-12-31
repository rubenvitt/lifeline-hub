pub mod abloesung;
pub mod abloesung_schichtplan;
pub mod adapter;
pub mod adapter_postfach;
pub mod anbindungen;
pub mod anbindungen_webhook;
pub mod android_push;
pub mod anhang;
pub mod archiv_einspielen;
pub mod archiv_empfaenger;
pub mod aufbewahrung;
pub mod auftrag;
pub mod ausgang;
pub mod auth;
pub mod backup;
pub mod befehl;
pub mod benachrichtigung;
pub mod benutzer;
pub mod benutzer_einstellungen;
pub mod bestaetigung;
pub mod betreuung;
pub mod betreuung_registrierung;
pub mod chat;
pub mod client_fehler;
pub mod csp_reports;
pub mod demo_daten;
#[cfg(feature = "dev-seeds")]
pub mod dev;
pub mod dokument;
pub mod dokument_eingang;
pub mod dokument_eingang_extern;
pub mod drohne;
pub mod einheit_typ;
pub mod einheit_vorlage;
pub mod einsatz;
pub mod einsatz_anbindungen;
pub mod einsatz_bereitstellungsraum;
pub mod einsatz_einheit;
pub mod einsatz_fahrzeug;
pub mod einsatz_fahrzeug_sammelstatus;
pub mod einsatz_fuehrungsstelle;
pub mod einsatz_material;
pub mod einsatz_person;
pub mod einsatz_personal;
pub mod einsatz_schaden;
pub mod einsatz_tier;
pub mod einsatz_uhs;
pub mod einsatz_uhs_kraefte;
pub mod einsatz_vorlage;
pub mod einsatzabschnitt;
pub mod einsatzakte;
pub mod einsatzrolle;
pub mod einsatzvorschlag;
pub mod einwurf_zugaenge;
pub mod erinnerung;
pub mod etb;
pub mod etb_baustein;
pub mod evakuierung;
pub mod externe_stelle;
pub mod fahrzeug;
pub mod fahrzeug_status;
pub mod fernmeldewesen;
pub mod freies_zeichen;
pub mod fuehrung;
pub mod fuehrungsfunktion;
pub mod gefahr;
pub mod geraet;
pub mod health;
pub mod helfer;
pub mod helfer_alarm;
pub mod helfer_geraet;
pub mod helferstunden;
pub mod infotelefon;
pub mod instanz;
pub mod ios_push;
pub mod karte;
pub mod karte_fremdebene;
pub mod karte_hintergrundbild;
pub mod karte_ort_suche;
pub mod karten_ansicht;
pub mod lage_snapshot;
pub mod lage_zone;
pub mod lagebericht;
pub mod lagebesprechung;
pub mod lagebild_extern;
pub mod lagekennzahl_wahl;
// Das Lagebild liegt seit LLH-2698 im Fach-Crate; Handler und Verdichtung bleiben hier erreichbar.
pub use crate::lagemonitor;
pub mod leitung_freigabe;
pub mod live;
pub mod material;
pub mod meldung;
pub mod meldung_korrektur;
pub mod meldung_vorschlag;
pub mod modul_zaehler;
pub mod nachforderung;
pub mod org_einstellungen;
pub mod organisation;
pub mod ort_suche;
pub mod ort_vorschau;
pub mod ortung;
pub mod passkeys;
pub mod pegel;
pub mod person_anhang;
pub mod person_anlass;
pub mod person_massnahme;
pub mod person_transport;
pub mod person_verletzung;
pub mod personal;
pub mod personal_status;
pub mod planung;
pub mod planung_karte;
pub mod praesenz;
pub mod programmpunkt;
pub mod pzc;
pub mod qualifikation;
pub mod schaden_anhang;
pub mod schichtmodell;
pub mod shell;
pub mod sitzung;
pub mod skizze;
pub mod speicher_belegung;
pub mod sprechgruppe;
pub mod stammdaten_eingang;
pub mod stammdaten_schnappschuss;
pub mod stichwort;
pub use crate::routen_support as support;
pub(crate) use crate::routen_support::etb_verteilen;
pub mod system;
pub mod threema_callback;
pub mod tier_anhang;
pub mod uebernahme;
pub mod uebung;
pub mod uebung_drehbuch;
pub mod uhs_anhang;
pub mod uhs_plan;
pub mod unterkunft_richtwerte;
pub mod verpflegung;
pub mod verpflegung_vorlage;
pub mod versionsstand;
pub mod verwaltung;
pub mod vorlagendokument;
pub mod web_push;
pub mod wetter;
pub mod zeichen_begriff;
pub mod zeichnung;
pub mod zeitachse;
pub mod zugangsprotokoll;

use crate::app::AppState;

/// Altwert eines Orts für den Feld-CAS der Kartenwege (LLH-2745, Muster LLH-1945): `erwartet`
/// trägt die Koordinate nur als Paar und nur zu einer Änderung derselben Koordinate (422);
/// `null` = unverortet gesehen. `spalten` sind Wire- und Spaltenname zugleich (`lat`/`lon`,
/// `antreff_lat`/`antreff_lon`, …). Ohne Altwert bleibt die Liste leer (kein Vergleich).
pub(crate) fn ort_altwerte(
    erwartet: (Option<Option<f64>>, Option<Option<f64>>),
    patch: (bool, bool),
    spalten: (&'static str, &'static str),
) -> Result<crate::feld_cas::ExpectedValues<'static>, crate::error::AppError> {
    let (lat_name, lon_name) = spalten;
    let meldung = format!("erwartet trägt die Koordinate nur als Paar ({lat_name} und {lon_name})");
    crate::feld_cas::pruefe_felder(
        &[
            (lat_name, erwartet.0.is_some(), patch.0),
            (lon_name, erwartet.1.is_some(), patch.1),
        ],
        &[(lat_name, lon_name, &meldung)],
    )?;
    let mut w = crate::feld_cas::ExpectedValues::new();
    w.push(
        lat_name,
        erwartet.0.map(crate::feld_cas::ExpectedValue::Real),
    );
    w.push(
        lon_name,
        erwartet.1.map(crate::feld_cas::ExpectedValue::Real),
    );
    Ok(w)
}

/// `erwartet` eines Kartenwegs, der nur den Ort vergleicht (LLH-2745): UHS, Bereitstellungsraum,
/// Schaden. Andere Felder sind ein Feldfehler (400), damit kein Vergleich still entfällt.
#[derive(Debug, Default, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct OrtErwartet {
    #[serde(default, deserialize_with = "support::deserialize_optional_field")]
    pub lat: Option<Option<f64>>,
    #[serde(default, deserialize_with = "support::deserialize_optional_field")]
    pub lon: Option<Option<f64>>,
}

/// System-Eintrag zu einer wirksamen Sprechgruppen-Änderung am Einzelweg einer Einheit, eines
/// Abschnitts oder der Führungsstelle (LLH-1265, Change `pcrn0wn1-einheit-sprechgruppen-einzelwege`,
/// D3; LLH-1456, Change `tjh219fc-abschnitt-fuehrungsstelle-sprechgruppen-einzelwege`, D2):
/// `{traeger}: Sprechgruppe «{bezeichnung}» ({TMO|DMO}) {wirkung}`. Degradiert wie
/// [`etb_system_degradiert`]: nach dem Schreiben, ein Fehler beim Lesen von Träger oder Sprechgruppe
/// wird geloggt und macht die Zuordnung nicht rückgängig. Die externe Stelle des
/// Kommunikationsplans ruft das bewusst nicht (D3).
pub(crate) async fn etb_sprechgruppe(
    state: &AppState,
    einsatz_id: i64,
    org_id: i64,
    benutzer_id: i64,
    traeger: Result<String, crate::error::AppError>,
    sprechgruppe_id: i64,
    wirkung: &str,
) {
    let gruppe = crate::sprechgruppe::repo::laden(&state.pool, org_id, sprechgruppe_id).await;
    match (traeger, gruppe) {
        (Ok(traeger), Ok(gruppe)) => {
            let inhalt = format!(
                "{traeger}: Sprechgruppe «{}» ({}) {wirkung}",
                gruppe.bezeichnung,
                gruppe.betriebsart.as_str()
            );
            etb_system_degradiert(state, einsatz_id, benutzer_id, &inhalt).await;
        }
        (traeger, gruppe) => tracing::error!(
            einsatz_id,
            sprechgruppe_id,
            traeger_fehler = ?traeger.err(),
            sprechgruppe_fehler = ?gruppe.err(),
            "ETB-Eintrag zur Sprechgruppe fehlgeschlagen (degradiert, nicht fatal)"
        ),
    }
}

/// Legt einen System-ETB-Eintrag DEGRADIERT an (F06/LFH-244, Tier-B): schlägt der ETB-Write
/// NACH dem bereits committeten Domänen-Write fehl, wird der Fehler NICHT fatal propagiert
/// (kein falscher 500) — er wird geloggt, die Domänen-Aktion samt ihres SSE-Broadcasts bleibt
/// bestehen, nur der zusätzliche ETB-SSE entfällt. Ersetzt die 12 modul-lokalen
/// `etb_system`-Kopien. Wo echte Atomarität gefordert ist, nutzt der Handler stattdessen
/// [`crate::etb::system_audit_tx`] innerhalb einer `write_retry!`-Transaktion (Tier-A).
pub(crate) async fn etb_system_degradiert(
    state: &AppState,
    einsatz_id: i64,
    benutzer_id: i64,
    inhalt: &str,
) {
    match crate::etb::system_audit(&state.pool, einsatz_id, benutzer_id, inhalt).await {
        Ok(anzeige) => state.live.publiziere(einsatz_id, anzeige.id),
        Err(e) => {
            tracing::error!(
                einsatz_id,
                fehler = ?e,
                "System-ETB-Eintrag fehlgeschlagen (degradiert, nicht fatal)"
            );
        }
    }
}
