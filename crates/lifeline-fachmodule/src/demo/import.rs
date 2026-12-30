//! Import des Demo-Szenarios (LFH-690, design.md D5, D6, D8, D9).
//!
//! [`importieren_tx`] legt für eine [`DemoLage`] in **einer** Transaktion des Aufrufers an:
//! Einsatz, Kopf, Stammdaten und das Drehbuch des Szenarios ([`super::szenario::Szenario::drehbuch`]) in
//! Zeitfolge. Jeder Vorgang läuft über die
//! `_tx`-Funktion des Fach-Repos und schreibt den System-ETB-Eintrag, den der Handler im
//! Betrieb schreibt, mit derselben Textfunktion über [`crate::etb::system_audit_tx`]
//! (D5). Degradiert wird nichts: scheitert ein Eintrag, scheitert der Import, und der
//! Aufrufer rollt alles zurück.
//!
//! **Szenariouhr (D9).** Nach jedem Schritt stellt [`uhr_stellen`] die neuen ETB-Zeilen des
//! Demo-Einsatzes auf die Schrittzeit: System-Einträge bekommen sie als `ereigniszeit`
//! (fachliche Einträge tragen sie schon beim Anlegen), danach alle neuen `received_at =
//! ereigniszeit`. Die FTS-Spalten (`inhalt`/`von`/`an`/`veranlassung`) fasst das UPDATE nie
//! an; es gibt keinen `AFTER UPDATE`-Trigger, der External-Content-Index bleibt synchron.
//! `status_seit`, `disponiert_at` & Co. setzen die Repos mit `datetime('now')`; sie bleiben
//! auf der Importzeit (D9, hingenommen).
//!
//! **Fachliche Zeitfelder (Block 4.3).** Meldung, Auftrag, Vollzug, Befehl, Lagebericht,
//! Stand- und Belegungsmeldung schreiben ihren ETB-Eintrag im Repo mit einer eigenen
//! Ereigniszeit (`ereigniszeit`, `erteilt_at`, `zeitstand`, `zeitpunkt_at` …). Der Import setzt
//! diese Felder auf die Schrittzeit, die Uhr fasst die Einträge dann nur noch bei `received_at`
//! an. Die eine Ausnahme ist das Anlegen eines Evakuierungsbezirks: sein Entscheidungs-Eintrag
//! entsteht ohne fachliches Zeitfeld mit `datetime('now')`, also mit derselben „jetzt“-Semantik
//! wie ein System-Eintrag. Der Zweig stellt genau diese Einträge (`Geschrieben::etb_ids`) auf die
//! Schrittzeit ([`Ablauf::auf_schrittzeit`]); Nachtrag zu D9 in design.md.

use std::collections::BTreeMap;

use chrono::NaiveDateTime;
use sqlx::SqliteConnection;

use super::katalog::{self, KatalogIds};
use super::stammdaten::{stammdaten_importieren_tx, StammdatenErgebnis};
use super::szenario::{DokumentVorlage, Katalogeintrag, Punkt, Schritt, Vorgang};
use super::uebungskonten::{UebungskontoErgebnis, UebungskontoVorlage};
use super::{DemoBericht, DemoLage, DemoVorgang};
use crate::error::AppError;
use crate::katalog::StatusKategorie;

mod einsatzplan;
mod module;

/// Ergebnis eines gelungenen Imports; die Route (Block 5) baut daraus den Status.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ImportErgebnis {
    /// ID des neuen, aktiven Kopfes in `demo_import`.
    pub import_id: i64,
    /// ID des Demo-Einsatzes.
    pub einsatz_id: i64,
    /// Bericht des Vorgangs `importiert`, wortgleich mit `demo_import.bericht`.
    pub bericht: DemoBericht,
    /// Die Übungskonten des Imports; leer ohne Häkchen.
    pub konten: Vec<UebungskontoErgebnis>,
}

fn schrittzeit(jetzt: NaiveDateTime, vor_min: i64) -> String {
    crate::zeit::formatiere(jetzt - chrono::Duration::minutes(vor_min))
}

/// Spielt die Demo-Lage `lage` für `org_id` ein. `admin_id` wird Einsatzleitung und steht als
/// Erfasser an jedem ETB-Eintrag; `jetzt` ist der Importzeitpunkt (UTC), von dem aus alle
/// Schrittzeiten rückwärts gerechnet werden. Die Funktion committet nicht.
///
/// `jetzt` wird im Format von `datetime('now')` geschrieben (`YYYY-MM-DD HH:MM:SS`): Bruchteile
/// von Sekunden fallen weg. `importiert_at` und `bericht.zeitpunkt` sind gleich, liegen aber bis
/// zu einer Sekunde vor dem übergebenen Wert; alle Schrittzeiten rechnen vom gekürzten Wert.
///
/// Fehler, jeweils **bevor** etwas geschrieben ist:
/// - `admin_id` gehört nicht zu `org_id` → `Internal`: der Einsatz fiele sonst in die Org
///   des Admins, Kopf und Stammdaten in `org_id`.
/// - aktiver Import derselben Lage in der Org → `Conflict` (409, D3; je Lage seit LLH-1576).
/// - fehlender oder deaktivierter Katalogeintrag → `UnprocessableEntity` (422) mit Namen.
pub async fn importieren_tx(
    conn: &mut SqliteConnection,
    org_id: i64,
    admin_id: i64,
    lage: DemoLage,
    jetzt: NaiveDateTime,
) -> Result<ImportErgebnis, AppError> {
    importieren_mit_konten_tx(conn, org_id, admin_id, lage, jetzt, &[]).await
}

/// Wie [`importieren_tx`], dazu die Übungskonten aus `konten` (LLH-2316, ADR-0164): je Vorlage
/// ein demo-markiertes Konto als Mitglied des Demo-Einsatzes, neu oder wieder genommen
/// ([`super::uebungskonten`]). Leer = ohne Häkchen, wie [`importieren_tx`].
pub async fn importieren_mit_konten_tx(
    conn: &mut SqliteConnection,
    org_id: i64,
    admin_id: i64,
    lage: DemoLage,
    jetzt: NaiveDateTime,
    konten: &[UebungskontoVorlage],
) -> Result<ImportErgebnis, AppError> {
    let sz = lage.szenario();
    let admin_org: Option<i64> = sqlx::query_scalar("SELECT org_id FROM benutzer WHERE id = ?")
        .bind(admin_id)
        .fetch_optional(&mut *conn)
        .await?;
    if admin_org != Some(org_id) {
        return Err(AppError::Internal(format!(
            "Demo-Import: Benutzer {admin_id} gehört nicht zur Org {org_id}"
        )));
    }

    // 1. Ein aktiver Import je Org und Lage. Der partielle UNIQUE-Index hält das Rennen, diese
    //    Prüfung liefert die Meldung.
    let aktiv: Option<i64> = sqlx::query_scalar(
        "SELECT id FROM demo_import WHERE org_id = ? AND szenario = ? AND entfernt_at IS NULL",
    )
    .bind(org_id)
    .bind(lage.as_str())
    .fetch_optional(&mut *conn)
    .await?;
    if aktiv.is_some() {
        return Err(AppError::Conflict(
            "Diese Demo-Lage ist für die Organisation bereits importiert.".into(),
        ));
    }

    // 2. Den ganzen Katalogbedarf auflösen, bevor geschrieben wird. Was die Lage mitbringt
    //    (LLH-2533, ADR-0174), entsteht erst mit den Stammdaten; hier nur die Prüfung, dass kein
    //    deaktivierter Eintrag gleichen Namens im Weg steht.
    let mut kataloge = katalog::aufloesen_tx(conn, org_id, &sz.katalog_bedarf_der_org()).await?;
    katalog::mitgebrachte_pruefen_tx(conn, org_id, sz).await?;

    // 3. Der Einsatz über den Betriebsweg: Einsatznummer, ID-Sperre (D6), Admin als
    //    Einsatzleitung.
    let begonnen_at = schrittzeit(jetzt, sz.beginn_vor_min);
    let einsatz_id = crate::einsatz::repo::anlegen_tx(
        conn,
        &crate::einsatz::repo::NeuerEinsatzDaten {
            bezeichnung: sz.einsatz_bezeichnung,
            stichwort: Some(sz.einsatz_stichwort),
            einsatzart: Some(crate::einsatz::EINSATZART_UEBUNG),
            begonnen_at: Some(&begonnen_at),
            // `Punkt` ist `(Länge, Breite)`, der Einsatzort `(Breite, Länge)`.
            ort: crate::einsatz::repo::NeuerEinsatzort {
                adresse: sz.einsatzort.map(|o| o.adresse),
                koordinate: sz.einsatzort.map(|o| (o.punkt.1, o.punkt.0)),
            },
            // Bewusst ohne Einsatz-Vorlage (LLH-1816, Design-Doc D6): die Startvorlagen blenden
            // Module aus, in denen die Demo Daten anlegt (etwa „Unwetter“ Personen und
            // Unfallhilfsstellen); die Demo zeigt deshalb alle Module.
            vorlage_id: None,
        },
        admin_id,
        jetzt.and_utc(),
    )
    .await?;

    // 3a. Gewählte Lagebild-Reihen der Lage (LLH-2316), wie über „Lagekennzahlen wählen“.
    if !sz.lagekennzahlen.is_empty() {
        crate::einsatz::lagekennzahl::waehlen_tx(conn, einsatz_id, admin_id, sz.lagekennzahlen)
            .await?;
    }

    // 4. Der Kopf braucht die Einsatz-ID. Der Bericht ist vorläufig und wird am Ende ersetzt;
    //    die Transaktion macht ihn nie sichtbar.
    let importiert_at = crate::zeit::formatiere(jetzt);
    let vorlaeufig = DemoBericht {
        vorgang: DemoVorgang::Importiert,
        zeitpunkt: importiert_at.clone(),
        je_art: Vec::new(),
    };
    let import_id: i64 = sqlx::query_scalar(
        "INSERT INTO demo_import (org_id, einsatz_id, importiert_von, importiert_at, bericht, \
            szenario) \
         VALUES (?, ?, ?, ?, ?, ?) RETURNING id",
    )
    .bind(org_id)
    .bind(einsatz_id)
    .bind(admin_id)
    .bind(&importiert_at)
    .bind(bericht_json(&vorlaeufig)?)
    .bind(lage.as_str())
    .fetch_one(&mut *conn)
    .await?;

    // 5. Stammdaten (D8).
    let mut stamm = stammdaten_importieren_tx(conn, org_id, import_id, sz).await?;
    for (eintrag, id) in &stamm.mitgebracht {
        kataloge.ergaenzen(*eintrag, *id);
    }

    // 5a. Schichtmodell (LLH-1122): hat der Demo-Einsatz bei der Anlage keine Vorgabe der
    //     Organisation bekommen, wird das Szenario-Modell seine Vorgabe (eine Kopie wie bei der
    //     Anlage). Eine vorhandene Org-Vorgabe bleibt die des Demo-Einsatzes. Eine Lage ohne
    //     Modell (Stadtfest) lässt den Einsatz, wie die Anlage ihn gesetzt hat.
    if let Some(modell) = stamm.schichtmodell {
        if crate::schichtmodell::repo::load_einsatz_tx(conn, einsatz_id)
            .await?
            .is_none()
        {
            let werte = crate::schichtmodell::repo::load_werte_tx(conn, org_id, modell).await?;
            crate::schichtmodell::repo::set_einsatz_tx(conn, einsatz_id, Some(&werte), admin_id)
                .await?;
        }
    }

    // 5b. Demo-Planung ohne Einsatz (LLH-1585): sie teilt das eben angelegte Personal ein.
    if let Some(vorlage) = sz.planung {
        let (angelegt, mitbenutzt) = super::planung::import_planung_tx(
            conn, org_id, import_id, admin_id, jetzt, vorlage, &stamm,
        )
        .await?;
        if let Some(z) = stamm
            .je_art
            .iter_mut()
            .find(|z| z.art == super::DemoStammdatenArt::Planung)
        {
            z.angelegt = angelegt;
            z.mitbenutzt = mitbenutzt;
        }
    }

    // 6. Das Drehbuch in Zeitfolge. Die Einstellungen von Einsatz und Org werden einmal auf
    //    der Verbindung gelesen; über den Pool fielen sie still auf Org 0 zurück (Block 3a).
    let einst = crate::einsatz::einstellungen::laden_oder_default(&mut *conn, einsatz_id).await?;
    let org_einst = crate::org::einstellungen::laden_oder_default(&mut *conn, org_id).await?;
    // Frist einer Sofortmeldung wie im Handler (`routes/meldung.rs`): Einsatz ?? Org ?? Vorgabe.
    let meldung_frist_min =
        crate::einsatz::effektiv::effektive_meldung_frist_min(&einst, &org_einst)
            .unwrap_or(crate::meldung::BESTAETIGUNG_FRIST_DEFAULT_MIN);
    let mut ablauf = Ablauf {
        einsatz_id,
        org_id,
        admin_id,
        jetzt,
        startwert: einst.etb_startwert(),
        auftrag_startwert: einst.auftrag_startwert(),
        auto_etb: crate::einsatz::effektiv::effektiv_auto_etb_aktiv(&einst, &org_einst),
        meldung_frist_min,
        kataloge: &kataloge,
        stamm: &stamm,
        abschnitte: BTreeMap::new(),
        einheiten: BTreeMap::new(),
        fahrzeuge: BTreeMap::new(),
        personal: BTreeMap::new(),
        material: BTreeMap::new(),
        uhs: BTreeMap::new(),
        plaetze: BTreeMap::new(),
        personen: BTreeMap::new(),
        bezirke: BTreeMap::new(),
        stellen: BTreeMap::new(),
        auftraege: BTreeMap::new(),
        erinnerungen: BTreeMap::new(),
        nachforderungen: BTreeMap::new(),
        verpflegungsstellen: BTreeMap::new(),
        zeitfenster: BTreeMap::new(),
        schaeden: BTreeMap::new(),
        schichten: BTreeMap::new(),
    };
    let mut letzte_etb_id = 0;
    for schritt in sz.drehbuch {
        let zeit = schrittzeit(jetzt, schritt.vor_min);
        ablauf.schritt(conn, schritt, &zeit).await?;
        letzte_etb_id = uhr_stellen(conn, einsatz_id, letzte_etb_id, &zeit).await?;
    }

    // 6. Der Schichtplan (LLH-2316) teilt die Einheiten des Drehbuchs ein, entsteht also danach.
    ablauf.einsatzplan(conn, sz.einsatzplan).await?;

    // 6a. Rückmeldungen des Drehbuchs, die schon beim Import überfällig sind, gelten als gemeldet
    //     (LLH-1425, D10): der erste Takt danach meldet nicht jede Einheit auf Vorrat.
    crate::meldung::rueckmeldung::vormerken_tx(conn, einsatz_id, org_id, jetzt.and_utc()).await?;

    // 6b. Ablösungsfristen, deren Vorlauf beim Import schon vorbei ist (Org-Vorgabe mit langer
    //     Vorwarnung), gelten als erledigt: der erste Takt meldet nichts auf Vorrat (ADR-0164).
    crate::abloesung::repo::vorlaeufe_vor_import_schliessen_tx(
        conn,
        einsatz_id,
        &crate::zeit::formatiere(jetzt),
    )
    .await?;

    // 6c. Übungskonten (LLH-2316): nur mit Häkchen, nach dem Drehbuch, damit ihre Aufnahme nicht
    //     zwischen den Schritten im ETB steht.
    let konten =
        super::uebungskonten::anlegen_tx(conn, org_id, import_id, einsatz_id, lage, konten).await?;
    if let Some(z) = stamm
        .je_art
        .iter_mut()
        .find(|z| z.art == super::DemoStammdatenArt::Konto)
    {
        z.angelegt = konten.iter().filter(|k| !k.wieder_genutzt).count() as i64;
        z.mitbenutzt = konten.iter().filter(|k| k.wieder_genutzt).count() as i64;
    }

    // 7. Bericht in den Kopf.
    let bericht = DemoBericht {
        vorgang: DemoVorgang::Importiert,
        zeitpunkt: importiert_at,
        je_art: stamm.je_art.clone(),
    };
    let geaendert = sqlx::query(
        "UPDATE demo_import SET bericht = ? WHERE id = ? AND org_id = ? AND entfernt_at IS NULL",
    )
    .bind(bericht_json(&bericht)?)
    .bind(import_id)
    .bind(org_id)
    .execute(&mut *conn)
    .await?
    .rows_affected();
    if geaendert != 1 {
        return Err(AppError::Internal(format!(
            "Demo-Import: Kopf {import_id} nicht fortgeschrieben ({geaendert} Zeilen)"
        )));
    }

    Ok(ImportErgebnis {
        import_id,
        einsatz_id,
        bericht,
        konten,
    })
}

fn bericht_json(bericht: &DemoBericht) -> Result<String, AppError> {
    serde_json::to_string(bericht)
        .map_err(|e| AppError::Internal(format!("Demo-Bericht nicht serialisierbar: {e}")))
}

/// Stellt die ETB-Zeilen des Demo-Einsatzes mit `id > seit_id` auf die Schrittzeit und
/// liefert die höchste ID des Einsatzes als neuen Merker.
///
/// Beide UPDATEs sind an `einsatz_id` gebunden, sonst träfen sie die Einträge anderer
/// Einsätze (Spec: „MUST NOT ETB-Einträge anderer Einsätze berühren“). Der Merker startet
/// bei 0 und nicht bei der instanzweit höchsten ID: die Bindung an den Einsatz trägt die
/// Abgrenzung, nicht die Nummer.
async fn uhr_stellen(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    seit_id: i64,
    zeit: &str,
) -> Result<i64, AppError> {
    sqlx::query(
        "UPDATE etb_eintrag SET ereigniszeit = ? WHERE einsatz_id = ? AND id > ? AND typ = ?",
    )
    .bind(zeit)
    .bind(einsatz_id)
    .bind(seit_id)
    .bind(crate::etb::TYP_SYSTEM)
    .execute(&mut *conn)
    .await?;
    sqlx::query(
        "UPDATE etb_eintrag SET received_at = ereigniszeit WHERE einsatz_id = ? AND id > ?",
    )
    .bind(einsatz_id)
    .bind(seit_id)
    .execute(&mut *conn)
    .await?;
    let hoechste: i64 =
        sqlx::query_scalar("SELECT COALESCE(MAX(id), ?) FROM etb_eintrag WHERE einsatz_id = ?")
            .bind(seit_id)
            .bind(einsatz_id)
            .fetch_one(&mut *conn)
            .await?;
    Ok(hoechste)
}

/// Laufzustand des Drehbuchs: die IDs, die frühere Schritte angelegt haben, je Schlüssel.
struct Ablauf<'a> {
    einsatz_id: i64,
    org_id: i64,
    admin_id: i64,
    /// Importzeitpunkt; Fälligkeiten und Fristen rechnen wie die Schrittzeiten davon.
    jetzt: NaiveDateTime,
    /// ETB-Startwert aus den Einsatz-Einstellungen.
    startwert: i64,
    /// Startwert der Auftragsnummer aus den Einsatz-Einstellungen.
    auftrag_startwert: i64,
    /// Effektiver Auto-ETB-Schalter (Einsatz ?? Org), wie `auftrag::repo::anlegen` ihn liest.
    auto_etb: bool,
    /// Effektive Bestätigungsfrist einer Sofortmeldung in Minuten.
    meldung_frist_min: i64,
    kataloge: &'a KatalogIds,
    stamm: &'a StammdatenErgebnis,
    /// Abschnitt-ID je Schlüssel.
    abschnitte: BTreeMap<&'static str, i64>,
    /// Einheit-ID und Name je Schlüssel (der Name steht im ETB-Text der Zuordnung).
    einheiten: BTreeMap<&'static str, (i64, &'static str)>,
    /// `einsatz_fahrzeug.id` je Fahrzeug-Schlüssel.
    fahrzeuge: BTreeMap<&'static str, i64>,
    /// `einsatz_personal.id` je Personal-Schlüssel.
    personal: BTreeMap<&'static str, i64>,
    /// `einsatz_material.id` je Material-Schlüssel.
    material: BTreeMap<&'static str, i64>,
    /// UHS-ID je Schlüssel.
    uhs: BTreeMap<&'static str, i64>,
    /// Platz-ID je UHS-Schlüssel und Platzbezeichnung (LLH-1576).
    plaetze: BTreeMap<(&'static str, &'static str), i64>,
    /// Personen-ID und Registriernummer je Schlüssel (LLH-1576, für den Verbleib).
    personen: BTreeMap<&'static str, (i64, i64)>,
    /// Evakuierungsbezirk-ID je Schlüssel.
    bezirke: BTreeMap<&'static str, i64>,
    /// Betreuungsstellen-ID je Schlüssel.
    stellen: BTreeMap<&'static str, i64>,
    /// Auftrags-ID je Schlüssel.
    auftraege: BTreeMap<&'static str, i64>,
    /// Erinnerungs-ID je Schlüssel.
    erinnerungen: BTreeMap<&'static str, i64>,
    /// Nachforderungs-ID je Schlüssel (LLH-2316).
    nachforderungen: BTreeMap<&'static str, i64>,
    /// Verpflegungsstellen-ID je Schlüssel.
    verpflegungsstellen: BTreeMap<&'static str, i64>,
    /// Zeitfenster-ID je Schlüssel.
    zeitfenster: BTreeMap<&'static str, i64>,
    /// Schaden-ID und Registriernummer je Schlüssel.
    schaeden: BTreeMap<&'static str, (i64, i64)>,
    /// ID der laufenden Ablösungsschicht je Einheit-Schlüssel.
    schichten: BTreeMap<&'static str, i64>,
}

/// GeoJSON-Polygon aus einem offenen Außenring `(Länge, Breite)`; der Ring wird geschlossen.
fn polygon_geojson(ring: &[Punkt]) -> String {
    let mut punkte: Vec<[f64; 2]> = ring.iter().map(|(lon, lat)| [*lon, *lat]).collect();
    if let Some(erster) = punkte.first().copied() {
        punkte.push(erster);
    }
    serde_json::json!({ "type": "Polygon", "coordinates": [punkte] }).to_string()
}

/// Die Abschnitte eines Dokuments: das Skelett der Vorlage (in ihrer Reihenfolge), befüllt aus
/// den Szenario-Texten. Ein Schlüssel, den die Vorlage nicht kennt, ist ein Szenariofehler.
fn dokument_abschnitte(
    skelett: impl Iterator<Item = String>,
    d: &DokumentVorlage,
) -> Result<Vec<(String, String)>, AppError> {
    let skelett: Vec<String> = skelett.collect();
    for (k, _) in d.abschnitte {
        if !skelett.iter().any(|s| s == k) {
            return Err(AppError::Internal(format!(
                "Demo-Drehbuch: Abschnitt {k:?} fehlt in der Vorlage {:?}",
                d.vorlage
            )));
        }
    }
    Ok(skelett
        .into_iter()
        .map(|k| {
            let text = d
                .abschnitte
                .iter()
                .find(|(s, _)| *s == k)
                .map(|(_, t)| t.to_string())
                .unwrap_or_default();
            (k, text)
        })
        .collect())
}

/// Wert zu einem Schlüssel, den ein früherer Schritt angelegt haben muss. Fehlt er, ist das
/// Drehbuch falsch sortiert; das endet laut als `Internal`.
fn frueher<T: Copy>(
    werte: &BTreeMap<&'static str, T>,
    was: &str,
    schluessel: &str,
) -> Result<T, AppError> {
    werte.get(schluessel).copied().ok_or_else(|| {
        AppError::Internal(format!(
            "Demo-Drehbuch: {was} {schluessel:?} ist noch nicht angelegt"
        ))
    })
}

impl Ablauf<'_> {
    async fn system_etb(&self, conn: &mut SqliteConnection, inhalt: &str) -> Result<(), AppError> {
        crate::etb::system_audit_tx(conn, self.einsatz_id, self.admin_id, self.startwert, inhalt)
            .await?;
        Ok(())
    }

    /// Stellt die `ereigniszeit` genau der genannten Einträge des Demo-Einsatzes auf die
    /// Schrittzeit. Nur für Einträge, die ein Repo ohne fachliches Zeitfeld mit
    /// `datetime('now')` schreibt (heute: Evakuierungsbezirk angeordnet), also dieselbe
    /// „jetzt“-Semantik, die D9 für System-Einträge begründet. `received_at` setzt danach die Uhr.
    async fn auf_schrittzeit(
        &self,
        conn: &mut SqliteConnection,
        etb_ids: &[i64],
        zeit: &str,
    ) -> Result<(), AppError> {
        for id in etb_ids {
            let n = sqlx::query(
                "UPDATE etb_eintrag SET ereigniszeit = ? WHERE id = ? AND einsatz_id = ?",
            )
            .bind(zeit)
            .bind(id)
            .bind(self.einsatz_id)
            .execute(&mut *conn)
            .await?
            .rows_affected();
            if n != 1 {
                return Err(AppError::Internal(format!(
                    "Demo-Import: ETB-Eintrag {id} nicht im Demo-Einsatz"
                )));
            }
        }
        Ok(())
    }

    /// Verbleib wie `routes/einsatz_person.rs::verbleib` (LLH-1576): dieselben Paarungsregeln
    /// (422 als `Internal`, das Drehbuch wäre falsch), das Ereignis mit der Schrittzeit, der
    /// Auto-Austritt aus der UHS bei Transport, Entlassung, Notunterkunft und Verbleib des
    /// Leichnams (LLH-2375) und der System-Eintrag ohne die Angaben aus LLH-1568. Ein Eigentransport nennt den Funkrufnamen des Fahrzeugs.
    ///
    /// Nachtrag D9: Der Austritt schreibt seine Zeit im Repo mit `datetime('now')`; der Zweig
    /// stellt genau das Austritts-Ereignis dieses Schritts auf die Schrittzeit, sonst läge jeder
    /// Aufenthalt in der UHS bis zum Import.
    async fn verbleib(
        &mut self,
        conn: &mut SqliteConnection,
        v: &super::szenario::VerbleibVorlage,
        zeit: &str,
    ) -> Result<(), AppError> {
        use crate::person::pruefung::{
            pruefe_fahrer_angabe, pruefe_verbleib_angaben, VerbleibAngaben,
        };
        use crate::person::VerbleibArt;
        let drehbuch =
            |e: AppError| AppError::Internal(format!("Demo-Drehbuch: Verbleib {}: {e}", v.person));
        let (person_id, reg) = frueher(&self.personen, "Person", v.person)?;
        let ef_id = match v.fahrzeug {
            Some(f) => Some(frueher(&self.fahrzeuge, "Fahrzeug", f)?),
            None => None,
        };
        pruefe_fahrer_angabe(v.art, v.status, v.durch, ef_id).map_err(drehbuch)?;
        pruefe_verbleib_angaben(
            v.art,
            v.status,
            v.durch,
            &VerbleibAngaben {
                einsatznummer: v.einsatznummer.map(str::to_string),
                entlassen_an: v.entlassen_an,
                gegen_rat: v.gegen_rat,
                unterschrift: v.unterschrift,
            },
        )
        .map_err(drehbuch)?;
        let transportmittel = match ef_id {
            Some(ef_id) => Some(
                crate::fahrzeug::disposition_repo::load_anzeige_tx(
                    conn,
                    self.einsatz_id,
                    ef_id,
                    true,
                )
                .await?
                .funkrufname,
            ),
            None => v.transportmittel.map(str::to_string),
        };
        let erfasst = crate::person::verbleib_repo::erfassen_tx(
            conn,
            self.einsatz_id,
            person_id,
            crate::person::verbleib_repo::VerbleibDaten {
                art: v.art.as_str(),
                transportmittel: transportmittel.as_deref(),
                ziel: v.ziel,
                status: v.status.map(|s| s.as_str()),
                zeitpunkt_at: Some(zeit),
                transport_durch: v.durch.map(|d| d.as_str()),
                einsatz_fahrzeug_id: ef_id,
                leitstelle_einsatznummer: v.einsatznummer,
                entlassen_an: v.entlassen_an,
                gegen_rat: v.gegen_rat,
                unterschrift: v.unterschrift,
                ..Default::default()
            },
            self.admin_id,
        )
        .await?;
        if !erfasst.gewinnt {
            return Err(AppError::Internal(format!(
                "Demo-Drehbuch: Verbleib {} ist nicht der jüngste",
                v.person
            )));
        }
        // Reihenfolge wie die Route: Ereignis, Austritt samt eigenem ETB-Eintrag, dann der
        // Eintrag des Verbleibs. Das Drehbuch kennt keinen nachgereichten Verbleib und keinen
        // späteren Zugang, die übrigen Bedingungen der Route entfallen.
        if matches!(
            v.art,
            VerbleibArt::Transport
                | VerbleibArt::Entlassung
                | VerbleibArt::Notunterkunft
                | VerbleibArt::Verstorben
        ) {
            let merker: i64 = sqlx::query_scalar(
                "SELECT COALESCE(MAX(id), 0) FROM person_uhs_belegung WHERE einsatz_id = ?",
            )
            .bind(self.einsatz_id)
            .fetch_one(&mut *conn)
            .await?;
            let ausgetreten = crate::uhs::auto_austritt_tx(
                conn,
                self.einsatz_id,
                person_id,
                &format!("durch Verbleib {}", v.art.as_str()),
                self.admin_id,
                self.startwert,
            )
            .await?;
            if ausgetreten.is_some() {
                sqlx::query(
                    "UPDATE person_uhs_belegung SET zeitpunkt_at = ? \
                     WHERE einsatz_id = ? AND person_id = ? AND art = 'austritt' AND id > ?",
                )
                .bind(zeit)
                .bind(self.einsatz_id)
                .bind(person_id)
                .bind(merker)
                .execute(&mut *conn)
                .await?;
            }
        }
        let text = format!(
            "Person {}: {}",
            crate::person::registrier_anzeige(reg),
            crate::person::verbleib_etb_sachverhalt(v.art, v.status, v.durch)
        );
        self.system_etb(conn, &text).await
    }

    /// Ein Schritt: der Vorgang wie im Handler, samt seinem System-ETB-Eintrag. Ein neuer
    /// [`Vorgang`] bekommt hier seinen Zweig.
    async fn schritt(
        &mut self,
        conn: &mut SqliteConnection,
        schritt: &Schritt,
        zeit: &str,
    ) -> Result<(), AppError> {
        let vor_min = schritt.vor_min;
        match schritt.vorgang {
            Vorgang::Abschnitt(v) => {
                let ueber = match v.ueber {
                    Some(s) => Some(frueher(&self.abschnitte, "Abschnitt", s)?),
                    None => None,
                };
                let id = crate::einsatzabschnitt::repo::create_tx(
                    conn,
                    self.einsatz_id,
                    &crate::einsatzabschnitt::repo::AbschnittDaten {
                        name: v.name,
                        ueber_abschnitt_id: ueber,
                        leiter_id: None,
                        bemerkung: None,
                        rufname: Some(v.rufname),
                        sortier: v.sortier,
                        kurzbezeichnung: Some(v.kurzbezeichnung),
                        lagezustand: v.lagezustand,
                        abschnittsauftrag: Some(v.abschnittsauftrag),
                    },
                )
                .await?;
                // Telefon wie `routes/einsatzabschnitt.rs::create` mit `verbindungen` (LLH-1134).
                if let Some(nummer) = v.mobil {
                    crate::einsatz::verbindungen::ersetzen_tx(
                        conn,
                        self.einsatz_id,
                        crate::einsatz::verbindungen::Bezug::Abschnitt(id),
                        &[crate::einsatz::verbindungen::Verbindung {
                            mittel: crate::fernmeldewesen::kommunikation::Verbindungsmittel::Mobil,
                            wert: nummer.to_string(),
                            hinweis: None,
                        }],
                    )
                    .await?;
                }
                self.abschnitte.insert(v.schluessel, id);
                self.system_etb(
                    conn,
                    &crate::einsatzabschnitt::etb_text_angelegt(v.name, v.lagezustand),
                )
                .await
            }
            Vorgang::Einheit(v) => {
                let abschnitt = frueher(&self.abschnitte, "Abschnitt", v.abschnitt)?;
                let ueber = match v.ueber {
                    Some(s) => Some(frueher(&self.einheiten, "Einheit", s)?.0),
                    None => None,
                };
                let typ_id = self.kataloge.id(Katalogeintrag::Einheitstyp(v.typ))?;
                // Eigenes Qualifikationssoll (LLH-2533) in der Speicherform der Route.
                let quali_soll = crate::personal::quali_soll::form(
                    &v.quali_soll
                        .iter()
                        .map(|(label, anzahl)| {
                            Ok(crate::personal::quali_soll::QualiSollEingabe {
                                qualifikation_id: self
                                    .kataloge
                                    .id(Katalogeintrag::Qualifikation(label))?,
                                anzahl: *anzahl,
                            })
                        })
                        .collect::<Result<Vec<_>, AppError>>()?,
                )?;
                let id = crate::einheit::repo::anlegen_tx(
                    conn,
                    self.einsatz_id,
                    self.org_id,
                    &crate::einheit::repo::EinheitDaten {
                        name: v.name,
                        abschnitt_id: Some(abschnitt),
                        ueber_einheit_id: ueber,
                        typ_id: Some(typ_id),
                        soll_fuehrer: None,
                        soll_unterfuehrer: None,
                        soll_mannschaft: None,
                        quali_soll: quali_soll.as_deref(),
                        bemerkung: None,
                        funkrufname: None,
                        sortier: v.sortier,
                        tz_fachaufgabe: v.tz_fachaufgabe,
                        tz_organisation: None,
                    },
                    self.admin_id,
                )
                .await?;
                self.einheiten.insert(v.schluessel, (id, v.name));
                self.system_etb(conn, &crate::einheit::etb_text_gebildet(v.name))
                    .await
            }
            Vorgang::FahrzeugDisponieren { fahrzeug } => {
                // Die 422 für einen fehlenden `gebunden`-Status kommt schon aus `aufloesen_tx`
                // (Schritt 2, vor dem ersten Schreiben). Dieser Lookup schützt nur gegen Drift
                // zwischen Bedarf und Drehbuch und endet dann als `Internal`: sonst setzte die
                // Disposition, die den Status selbst nachschlägt, still `NULL`.
                self.kataloge.id(Katalogeintrag::FahrzeugstatusKategorie(
                    StatusKategorie::Gebunden,
                ))?;
                let fahrzeug_id = self.stamm.fahrzeug(fahrzeug)?;
                let ef_id = crate::fahrzeug::disposition_repo::disponiere_stamm_tx(
                    conn,
                    self.einsatz_id,
                    self.org_id,
                    fahrzeug_id,
                    self.admin_id,
                )
                .await?
                .id;
                self.fahrzeuge.insert(fahrzeug, ef_id);
                let anzeige = crate::fahrzeug::disposition_repo::load_anzeige_tx(
                    conn,
                    self.einsatz_id,
                    ef_id,
                    true,
                )
                .await?;
                self.system_etb(
                    conn,
                    &crate::fahrzeug::etb_text_disponiert(&anzeige.funkrufname),
                )
                .await
            }
            Vorgang::FahrzeugZuEinheit { fahrzeug, einheit } => {
                let ef_id = frueher(&self.fahrzeuge, "Fahrzeug", fahrzeug)?;
                let (einheit_id, einheit_name) = frueher(&self.einheiten, "Einheit", einheit)?;
                let z = crate::einheit::mitglied_repo::zuordnen_fahrzeug_tx(
                    conn,
                    self.einsatz_id,
                    einheit_id,
                    ef_id,
                    self.admin_id,
                )
                .await?;
                let namen: Vec<String> = z.besatzung.into_iter().map(|(_, n)| n).collect();
                self.system_etb(
                    conn,
                    &crate::einheit::etb_text_mit_besatzung(
                        crate::einheit::etb_text_fahrzeug_zugeordnet(einheit_name, &z.funkrufname),
                        &namen,
                    ),
                )
                .await
            }
            Vorgang::FmsStatus { fahrzeug, fms } => {
                let ef_id = frueher(&self.fahrzeuge, "Fahrzeug", fahrzeug)?;
                let status_id = self.kataloge.id(Katalogeintrag::FahrzeugstatusFms(fms))?;
                // Wie der Handler: Vorzustand lesen, setzen, frisch lesen, ETB nur bei einem
                // echten Wechsel.
                let vorher = crate::fahrzeug::disposition_repo::load_anzeige_tx(
                    conn,
                    self.einsatz_id,
                    ef_id,
                    true,
                )
                .await?;
                crate::fahrzeug::disposition_repo::update_tx(
                    conn,
                    self.einsatz_id,
                    ef_id,
                    crate::fahrzeug::disposition_repo::FahrzeugPatch {
                        status_id: Some(status_id),
                        ..Default::default()
                    },
                    &crate::feld_cas::ExpectedValues::new(),
                )
                .await?;
                let nachher = crate::fahrzeug::disposition_repo::load_anzeige_tx(
                    conn,
                    self.einsatz_id,
                    ef_id,
                    true,
                )
                .await?;
                if vorher.status_id != nachher.status_id {
                    self.system_etb(
                        conn,
                        &crate::fahrzeug::etb_text_status_wechsel(
                            &nachher.funkrufname,
                            vorher.status_label.as_deref(),
                            nachher.status_label.as_deref(),
                        ),
                    )
                    .await?;
                }
                Ok(())
            }
            Vorgang::PersonalDisponieren { personal } => {
                // Wie beim Fahrzeug: die 422 kommt aus `aufloesen_tx`, hier nur der Drift-Schutz.
                self.kataloge.id(Katalogeintrag::PersonalstatusKategorie(
                    StatusKategorie::Gebunden,
                ))?;
                let personal_id = self.stamm.personal(personal)?;
                let ep_id = crate::personal::disposition_repo::disponieren_stamm_tx(
                    conn,
                    self.einsatz_id,
                    self.org_id,
                    personal_id,
                    None,
                    self.admin_id,
                )
                .await?
                .id;
                self.personal.insert(personal, ep_id);
                let anzeige = crate::personal::disposition_repo::load_anzeige_tx(
                    conn,
                    self.einsatz_id,
                    ep_id,
                    true,
                )
                .await?;
                self.system_etb(
                    conn,
                    &crate::personal::etb_text_disponiert(
                        &anzeige.name,
                        anzeige.funktion.as_deref(),
                    ),
                )
                .await
            }
            Vorgang::PersonalZuEinheit { personal, einheit } => {
                let ep_id = frueher(&self.personal, "Personal", personal)?;
                let (einheit_id, einheit_name) = frueher(&self.einheiten, "Einheit", einheit)?;
                let z = crate::einheit::mitglied_repo::zuordnen_personal_tx(
                    conn,
                    self.einsatz_id,
                    einheit_id,
                    ep_id,
                    Some(self.admin_id),
                )
                .await?;
                // Derselbe Wortlaut wie die Route (LLH-1262): ein Wechsel nennt die vorige
                // Einheit und eine dabei endende Führung.
                let fuehrung: Vec<&str> =
                    z.fuehrung_endet.iter().map(|(_, n)| n.as_str()).collect();
                self.system_etb(
                    conn,
                    &crate::einheit::etb_text_personal_eingeteilt(
                        einheit_name,
                        &z.name,
                        z.vorher.as_ref().map(|(_, n)| n.as_str()),
                        &fuehrung,
                    ),
                )
                .await
            }
            Vorgang::Besatzung { fahrzeug, personal } => {
                // Wie `routes/einsatz_fahrzeug.rs::besatzung_uebernehmen` (LLH-1073 D12):
                // Fahrzeug aktiv, Personen vorprüfen, ein UPDATE, ein ETB-Eintrag für alle.
                let ef_id = frueher(&self.fahrzeuge, "Fahrzeug", fahrzeug)?;
                let ep_ids = personal
                    .iter()
                    .map(|p| frueher(&self.personal, "Personal", p))
                    .collect::<Result<Vec<_>, _>>()?;
                let anzeige = crate::fahrzeug::disposition_repo::load_anzeige_tx(
                    conn,
                    self.einsatz_id,
                    ef_id,
                    true,
                )
                .await?;
                crate::fahrzeug::disposition_repo::require_aktiv_tx(conn, self.einsatz_id, ef_id)
                    .await?;
                let personen = crate::fahrzeug::besatzung_repo::check_besatzung_menge_tx(
                    conn,
                    self.einsatz_id,
                    &ep_ids,
                )
                .await?;
                crate::fahrzeug::besatzung_repo::zuordnen_besatzung_menge_tx(
                    conn,
                    self.einsatz_id,
                    ef_id,
                    &ep_ids,
                )
                .await?;
                let namen: Vec<String> = personen.into_iter().map(|p| p.name).collect();
                self.system_etb(
                    conn,
                    &crate::fahrzeug::etb_text_besatzung_zugeordnet(&anzeige.funkrufname, &namen),
                )
                .await
            }
            Vorgang::MaterialDisponieren { material, einheit } => {
                // Wie `routes/einsatz_material.rs::disponieren` mit `einheit_id`: Stamm, Menge 1,
                // Ort über den einen Schreibweg, ETB mit dem Ort.
                let material_id = self.stamm.material(material)?;
                let (einheit_id, _) = frueher(&self.einheiten, "Einheit", einheit)?;
                let em_id = crate::material::disposition_repo::disponiere_stamm_tx(
                    conn,
                    self.einsatz_id,
                    self.org_id,
                    material_id,
                    1,
                    self.admin_id,
                    None,
                )
                .await?;
                let ort = crate::material::ort::MaterialOrt::Einheit(einheit_id);
                crate::material::ort::set_ort_tx(conn, self.einsatz_id, em_id, Some(ort)).await?;
                let ort_text =
                    crate::material::ort::ort_text_tx(conn, self.einsatz_id, Some(ort)).await?;
                self.material.insert(material, em_id);
                let anzeige = crate::material::disposition_repo::load_anzeige_tx(
                    conn,
                    self.einsatz_id,
                    em_id,
                    true,
                )
                .await?;
                self.system_etb(
                    conn,
                    &crate::material::etb_text_disponiert(
                        &anzeige.bezeichnung,
                        anzeige.menge,
                        Some(&ort_text),
                    ),
                )
                .await
            }
            Vorgang::MaterialStatus { material, status } => {
                // Wie `routes/einsatz_material.rs::update` mit `status`: ETB nur bei einem Wechsel.
                let em_id = frueher(&self.material, "Material", material)?;
                let vorher = crate::material::disposition_repo::load_anzeige_tx(
                    conn,
                    self.einsatz_id,
                    em_id,
                    true,
                )
                .await?;
                crate::material::disposition_repo::update_tx(
                    conn,
                    self.einsatz_id,
                    em_id,
                    crate::material::disposition_repo::MaterialPatch {
                        status: Some(status),
                        ..Default::default()
                    },
                    &crate::feld_cas::ExpectedValues::new(),
                )
                .await?;
                if vorher.status != status {
                    self.system_etb(
                        conn,
                        &crate::material::etb_text_status_wechsel(
                            &vorher.bezeichnung,
                            vorher.status,
                            status,
                        ),
                    )
                    .await?;
                }
                Ok(())
            }
            Vorgang::Einsatzleiter { personal } => {
                // Wie `routes/einsatz_fuehrungsstelle.rs::aendern` (LFH-1199): derselbe Patch
                // schreibt Einsatzleiter und Übernahme-Eintrag, „seit“ ist die Schrittzeit.
                let ep_id = frueher(&self.personal, "Personal", personal)?;
                let patch = crate::einsatz::fuehrungsstelle::FuehrungsstellePatch {
                    einsatzleiter: Some(Some(
                        crate::einsatz::fuehrungsstelle::EinsatzleiterEingabe::Personal {
                            personal_id: ep_id,
                            seit: zeit,
                        },
                    )),
                    ..Default::default()
                };
                let schreiber = crate::einsatz::fuehrungsstelle::Schreiber {
                    benutzer_id: self.admin_id,
                    etb_startwert: self.startwert,
                };
                crate::einsatz::fuehrungsstelle::patch_tx(conn, self.einsatz_id, schreiber, &patch)
                    .await?;
                Ok(())
            }
            Vorgang::PersonalAnUhs { personal, uhs } => {
                // Wie `routes/einsatz_uhs_kraefte.rs::zuordnen` (LFH-1045): setzen, ETB.
                let ep_id = frueher(&self.personal, "Personal", personal)?;
                let uhs_id = frueher(&self.uhs, "UHS", uhs)?;
                crate::uhs::kraefte::setze_uhs_tx(conn, self.einsatz_id, ep_id, Some(uhs_id))
                    .await?;
                let kraft = crate::personal::disposition_repo::load_anzeige_tx(
                    conn,
                    self.einsatz_id,
                    ep_id,
                    true,
                )
                .await?;
                let uhs = crate::uhs::repo::laden_tx(conn, self.einsatz_id, uhs_id).await?;
                self.system_etb(
                    conn,
                    &crate::uhs::kraefte::etb_text_zugeordnet(
                        &crate::personal::etb_bezeichnung(&kraft.name, kraft.funktion.as_deref()),
                        &uhs.bezeichnung,
                    ),
                )
                .await
            }
            Vorgang::Gefahrengebiet(v) => {
                // Wie `routes/lage_zone.rs::anlegen`: Prüfung, Zone samt Gefahrengebiet-Gruppe,
                // ETB „eingerichtet“ aus der frisch geladenen Zone.
                let geometrie = polygon_geojson(v.ring);
                crate::lage_zone::validiere_neu("gefahrengebiet", "Polygon", &geometrie)?;
                let zone_id = crate::lage_zone::repo::anlegen_tx(
                    conn,
                    self.einsatz_id,
                    crate::lage_zone::repo::ZoneNeu {
                        typ: "gefahrengebiet",
                        geometrie_typ: "Polygon",
                        geometrie: &geometrie,
                        label: Some(v.label),
                        farbe: None,
                        notiz: None,
                        ansicht_id: None,
                        evakuierungsbezirk_id: None,
                        kreis: None,
                        erstellt_von: self.admin_id,
                    },
                )
                .await?;
                let zone = crate::lage_zone::repo::laden_tx(conn, self.einsatz_id, zone_id).await?;
                self.system_etb(
                    conn,
                    &crate::lage_zone::etb_text(
                        zone.typ.as_str(),
                        zone.label.as_deref(),
                        "eingerichtet",
                    ),
                )
                .await?;
                let gebiet_id = zone.gefahrengebiet_id.ok_or_else(|| {
                    AppError::Internal("Demo-Import: Gefahrengebiet ohne Gruppe".into())
                })?;
                // Wie `routes/gefahr.rs::bewerten`: Kombination prüfen, Vorwert lesen, UPSERT,
                // ETB nur bei geänderter Warnstufe. Das Label des Gebiets ist das der Zone
                // (`gebiet_anlegen` übernimmt es).
                if !crate::gefahr::kombination_gueltig(v.gefahrentyp, v.schutzobjekt) {
                    return Err(AppError::UnprocessableEntity(format!(
                        "Kombination {} × {} ist nicht zulässig",
                        v.gefahrentyp, v.schutzobjekt
                    )));
                }
                let alt = crate::gefahr::repo::aktuelle_warnstufe(
                    &mut *conn,
                    gebiet_id,
                    v.gefahrentyp,
                    v.schutzobjekt,
                )
                .await?
                .unwrap_or_else(|| "keine".to_string());
                let bewertung = crate::gefahr::repo::upsert_bewertung_tx(
                    conn,
                    gebiet_id,
                    crate::gefahr::repo::BewertungDaten {
                        gefahrentyp: v.gefahrentyp,
                        schutzobjekt: v.schutzobjekt,
                        warnstufe: v.warnstufe.as_str(),
                        beschreibung: Some(v.beschreibung),
                        gemeldet_von: None,
                        aktualisiert_von: self.admin_id,
                    },
                )
                .await?;
                if bewertung.warnstufe.as_str() != alt {
                    self.system_etb(
                        conn,
                        &crate::gefahr::etb_text_bewertung(
                            bewertung.gefahrentyp.as_str(),
                            bewertung.schutzobjekt.as_str(),
                            zone.label.as_deref(),
                            gebiet_id,
                            bewertung.warnstufe,
                        ),
                    )
                    .await?;
                }
                Ok(())
            }
            Vorgang::Uhs(v) => {
                let abschnitt = frueher(&self.abschnitte, "Abschnitt", v.abschnitt)?;
                // Anlegen schreibt im Betrieb kein ETB, Plätze auch nicht (interne Logistik).
                let uhs = crate::uhs::repo::anlegen_tx(
                    conn,
                    self.einsatz_id,
                    self.admin_id,
                    &crate::uhs::repo::NeueDaten {
                        lat: None,
                        lon: None,
                        typ: v.typ.as_str(),
                        bezeichnung: v.bezeichnung,
                        abschnitt_id: Some(abschnitt),
                        standort: Some(v.standort),
                        notiz: None,
                    },
                )
                .await?;
                for platz in v.plaetze {
                    let angelegt = crate::uhs::platz_repo::anlegen_tx(
                        conn,
                        uhs.id,
                        &crate::uhs::platz_repo::NeuerPlatz {
                            typ: platz.typ.as_str(),
                            bezeichnung: platz.bezeichnung,
                            pos_x: Some(platz.pos.0),
                            pos_y: Some(platz.pos.1),
                        },
                    )
                    .await?;
                    self.plaetze
                        .insert((v.schluessel, platz.bezeichnung), angelegt.id);
                }
                // Wie `routes/einsatz_uhs.rs::status_wechsel`: Übergang prüfen, setzen, ETB.
                if !crate::uhs::darf_uebergehen(uhs.status.as_str(), "aktiv") {
                    return Err(AppError::Internal(format!(
                        "Demo-Import: UHS-Übergang {} → aktiv nicht erlaubt",
                        uhs.status.as_str()
                    )));
                }
                crate::uhs::repo::setze_status_tx(
                    conn,
                    self.einsatz_id,
                    uhs.id,
                    "aktiv",
                    self.admin_id,
                )
                .await?;
                if let Some(text) = crate::uhs::etb_text_status(&uhs.bezeichnung, uhs.typ, "aktiv")
                {
                    self.system_etb(conn, &text).await?;
                }
                self.uhs.insert(v.schluessel, uhs.id);
                Ok(())
            }
            Vorgang::Bereitstellungsraum(v) => {
                let abschnitt = frueher(&self.abschnitte, "Abschnitt", v.abschnitt)?;
                let br = crate::bereitstellungsraum::repo::create_tx(
                    conn,
                    self.einsatz_id,
                    self.admin_id,
                    &crate::bereitstellungsraum::repo::NeueDaten {
                        bezeichnung: v.bezeichnung,
                        abschnitt_id: Some(abschnitt),
                        standort: Some(v.standort),
                        notiz: None,
                        lat: None,
                        lon: None,
                    },
                )
                .await?;
                // `setze_status_tx` prüft den Übergang selbst.
                crate::bereitstellungsraum::repo::setze_status_tx(
                    conn,
                    self.einsatz_id,
                    br.id,
                    "aktiv",
                    self.admin_id,
                )
                .await?;
                if let Some(text) =
                    crate::bereitstellungsraum::etb_text_status(&br.bezeichnung, "aktiv")
                {
                    self.system_etb(conn, &text).await?;
                }
                Ok(())
            }
            Vorgang::Person(v) => {
                // Wie `routes/einsatz_person.rs::anlegen` mit Status `erfasst`: Anlage,
                // Erst-Sichtung (hebt auf `betroffen`), Anlass und UHS-Eintritt in die Inbox oder
                // auf einen Platz, je mit System-ETB. Erfassungs-, Sichtungs-, Anlass- und
                // Eintrittszeit sind die Schrittzeit (LLH-1576: Kontakte über den Abend).
                let uhs_id = match v.uhs {
                    Some(k) => Some(frueher(&self.uhs, "UHS", k)?),
                    None => None,
                };
                let platz_id = match (v.uhs, v.platz) {
                    (Some(u), Some(p)) => {
                        Some(self.plaetze.get(&(u, p)).copied().ok_or_else(|| {
                            AppError::Internal(format!("Demo-Drehbuch: Platz {p:?} in {u:?} fehlt"))
                        })?)
                    }
                    _ => None,
                };
                let versorgende_einheit_id = match v.einheit {
                    Some(k) => Some(frueher(&self.einheiten, "Einheit", k)?.0),
                    None => None,
                };
                let (person_id, reg, war_neu) = crate::person::repo::anlegen_tx_mit_optionen(
                    conn,
                    self.einsatz_id,
                    self.admin_id,
                    crate::person::PersonStatus::Erfasst.as_str(),
                    None,
                    Some(zeit),
                    crate::person::repo::NeueDaten {
                        name: Some(v.name),
                        vorname: Some(v.vorname),
                        geschlecht: Some(v.geschlecht),
                        geburtsdatum: None,
                        alter_geschaetzt: Some(v.alter_geschaetzt),
                        herkunft_adresse: None,
                        antreff_ort: Some(v.antreff_ort),
                        melder_kontakt: None,
                        notiz: None,
                        zustand: v.zustand,
                        antreff_lat: v.antreff.map(|(_, lat)| lat),
                        antreff_lon: v.antreff.map(|(lon, _)| lon),
                        vermisst_seit: None,
                        versorgende_einheit_id,
                        meldung_id: None,
                    },
                )
                .await?;
                if !war_neu {
                    return Err(AppError::Internal(
                        "Demo-Import: Person ohne client_id nicht neu angelegt".into(),
                    ));
                }
                if let Some(k) = v.schluessel {
                    self.personen.insert(k, (person_id, reg));
                }
                self.system_etb(conn, &crate::person::etb_text_erfasst(reg))
                    .await?;
                if let Some(kategorie) = v.sichtung {
                    crate::person::sichtung_repo::erfassen_tx(
                        conn,
                        self.einsatz_id,
                        person_id,
                        &crate::person::sichtung_repo::NeueSichtung {
                            kategorie: kategorie.as_str(),
                            gesichtet_at: Some(zeit),
                            ..Default::default()
                        },
                        self.admin_id,
                        true,
                    )
                    .await?;
                    self.system_etb(conn, &crate::person::etb_text_sichtung(reg, kategorie))
                        .await?;
                }
                // Der Anlass steht nie im ETB (Kategorie Behandlung, LLH-1566).
                if v.anlass.is_some() {
                    crate::person::anlass_repo::erfassen_tx(
                        conn,
                        self.einsatz_id,
                        person_id,
                        &crate::person::anlass_repo::NeuerAnlass {
                            anlass: v.anlass,
                            zeitpunkt_at: zeit,
                            client_id: None,
                        },
                        self.admin_id,
                    )
                    .await?;
                }
                if let Some(uhs_id) = uhs_id {
                    crate::uhs::belegung_repo::eintritt_tx(
                        conn,
                        self.einsatz_id,
                        person_id,
                        uhs_id,
                        platz_id,
                        None,
                        self.admin_id,
                        Some(zeit),
                    )
                    .await?;
                    let uhs = crate::uhs::repo::laden_tx(conn, self.einsatz_id, uhs_id).await?;
                    self.system_etb(
                        conn,
                        &crate::person::etb_text_uhs_aufnahme(reg, &uhs.bezeichnung),
                    )
                    .await?;
                }
                Ok(())
            }
            Vorgang::Verbleib(v) => self.verbleib(conn, &v, zeit).await,
            Vorgang::Bezirk(v) => {
                let abschnitt = frueher(&self.abschnitte, "Abschnitt", v.abschnitt)?;
                let geschrieben = crate::betreuung::repo::bezirk_anlegen_tx(
                    conn,
                    self.einsatz_id,
                    self.admin_id,
                    self.startwert,
                    &crate::betreuung::repo::BezirkEingabe {
                        bezeichnung: v.bezeichnung.to_string(),
                        abschnitt_id: Some(abschnitt),
                        plan_personen: v.plan_personen,
                        plan_erhebung: v.plan_erhebung,
                        sammelstelle: Some(v.sammelstelle.to_string()),
                        sammelstelle_lat: None,
                        sammelstelle_lon: None,
                        notiz: None,
                    },
                )
                .await?;
                // Die Entscheidung „Evakuierung angeordnet“ trägt kein fachliches Zeitfeld und
                // stünde sonst auf `datetime('now')` (Nachtrag D9).
                self.auf_schrittzeit(conn, &geschrieben.etb_ids, zeit)
                    .await?;
                self.bezirke.insert(v.schluessel, geschrieben.id);
                Ok(())
            }
            Vorgang::Stand {
                bezirk,
                evakuiert,
                erhebung,
            } => {
                let bezirk_id = frueher(&self.bezirke, "Bezirk", bezirk)?;
                crate::betreuung::repo::stand_melden_tx(
                    conn,
                    self.einsatz_id,
                    bezirk_id,
                    self.admin_id,
                    self.startwert,
                    &crate::betreuung::repo::StandEingabe {
                        evakuiert,
                        erhebung,
                        zeitpunkt_at: zeit.to_string(),
                        // Der Import hat keine Offline-Queue, also keinen Idempotenzschlüssel
                        // (LFH-675): ohne ihn schreibt jede Meldung eine eigene Zeile.
                        client_id: None,
                    },
                )
                .await?;
                Ok(())
            }
            Vorgang::Stelle(v) => {
                let abschnitt = frueher(&self.abschnitte, "Abschnitt", v.abschnitt)?;
                let geschrieben = crate::betreuung::repo::stelle_anlegen_tx(
                    conn,
                    self.einsatz_id,
                    self.admin_id,
                    self.startwert,
                    &crate::betreuung::repo::StelleEingabe {
                        bezeichnung: v.bezeichnung.to_string(),
                        art: v.art,
                        abschnitt_id: Some(abschnitt),
                        kapazitaet_personen: Some(v.kapazitaet),
                        standort: Some(v.standort.to_string()),
                        notiz: None,
                        leitung: None,
                        kontaktweg: None,
                        // Verortet wird die Stelle mit der Inbetriebnahme (`StelleInBetrieb`).
                        lat: None,
                        lon: None,
                        belegungsart: None,
                    },
                )
                .await?;
                self.stellen.insert(v.schluessel, geschrieben.id);
                Ok(())
            }
            Vorgang::StelleInBetrieb { stelle, lage } => {
                let stelle_id = frueher(&self.stellen, "Betreuungsstelle", stelle)?;
                crate::betreuung::repo::stelle_aendern_tx(
                    conn,
                    self.einsatz_id,
                    stelle_id,
                    self.admin_id,
                    self.startwert,
                    &crate::betreuung::repo::StelleAenderung {
                        status: Some(crate::betreuung::BetreuungsstelleStatus::InBetrieb),
                        lat: lage.map(|(_, lat)| Some(lat)),
                        lon: lage.map(|(lon, _)| Some(lon)),
                        ..Default::default()
                    },
                )
                .await?;
                Ok(())
            }
            Vorgang::Belegung { stelle, belegt } => {
                let stelle_id = frueher(&self.stellen, "Betreuungsstelle", stelle)?;
                crate::betreuung::repo::belegung_melden_tx(
                    conn,
                    self.einsatz_id,
                    stelle_id,
                    self.admin_id,
                    self.startwert,
                    &crate::betreuung::repo::BelegungEingabe {
                        belegt,
                        zeitpunkt_at: zeit.to_string(),
                        client_id: None,
                    },
                )
                .await?;
                Ok(())
            }
            Vorgang::Meldung(v) => {
                let einheit_id = match v.einheit {
                    Some(k) => Some(frueher(&self.einheiten, "Einheit", k)?.0),
                    None => None,
                };
                // Wie der Handler: Sofort impliziert die Bestätigungspflicht, Frist = Eingang +
                // effektive Frist. Die Sofortmeldung des Szenarios wird im selben Schritt
                // bestätigt (D5, D10); eine unbestätigte wäre ein Alarm auf Vorrat.
                let pflicht = v.meldungsart == crate::meldung::ART_SOFORTMELDUNG
                    || v.prioritaet == crate::meldung::PRIO_SOFORT;
                if pflicht && !v.bestaetigt {
                    return Err(AppError::Internal(
                        "Demo-Drehbuch: unbestätigte Sofortmeldung verletzt D10".into(),
                    ));
                }
                if pflicht && self.meldung_frist_min <= 0 {
                    return Err(AppError::Validation(
                        "Bestätigungsfrist muss positiv sein".into(),
                    ));
                }
                let frist_at =
                    pflicht.then(|| schrittzeit(self.jetzt, vor_min - self.meldung_frist_min));
                let meldung_id = crate::meldung::repo::anlegen_tx(
                    conn,
                    self.einsatz_id,
                    self.admin_id,
                    &crate::meldung::repo::MeldungDaten {
                        absender: v.absender,
                        empfaenger: v.empfaenger,
                        empfaenger_funktion: None,
                        meldeweg: v.meldeweg,
                        inhalt: v.inhalt,
                        meldungsart: v.meldungsart,
                        prioritaet: v.prioritaet,
                        richtung: v.richtung,
                        ereigniszeit: zeit,
                        eingang_at: zeit,
                        bestaetigung_pflicht: pflicht,
                        bestaetigung_frist_at: frist_at.as_deref(),
                        einheit_id,
                        abschnitt_id: None,
                        geo: None,
                        lage_ort: None,
                    },
                )
                .await?;
                if v.bestaetigt {
                    let frisch = crate::meldung::repo::bestaetige_tx(
                        conn,
                        self.org_id,
                        self.einsatz_id,
                        meldung_id,
                        self.admin_id,
                        zeit,
                    )
                    .await?;
                    if !frisch {
                        return Err(AppError::Internal(
                            "Demo-Import: Meldung war schon bestätigt".into(),
                        ));
                    }
                }
                Ok(())
            }
            Vorgang::Auftrag(v) => {
                let (einheit_id, _) = frueher(&self.einheiten, "Einheit", v.einheit)?;
                // Ohne Frist, also auch ohne die Auto-Frist-Erinnerung des Handlers (D5, D10).
                let auftrag_id = crate::auftrag::repo::anlegen_tx(
                    conn,
                    self.einsatz_id,
                    self.admin_id,
                    self.auftrag_startwert,
                    self.startwert,
                    self.auto_etb,
                    &crate::auftrag::repo::AuftragDaten {
                        auftrag_text: v.text,
                        absicht: None,
                        lage: None,
                        ort: v.ort,
                        ort_punkt: None,
                        zeit: None,
                        mittel: None,
                        verbindung: None,
                        sicherheit: None,
                        weg: None,
                        prioritaet: crate::auftrag::PRIO_NORMAL,
                        richtung: crate::auftrag::RICHTUNG_INTERN,
                        frist_at: None,
                        erledigungsfrist_at: None,
                        erteilt_at: zeit,
                        empfaenger: vec![crate::auftrag::repo::EmpfaengerEingabe {
                            empfaenger_typ: crate::auftrag::EMPF_EINHEIT.to_string(),
                            abschnitt_id: None,
                            einheit_id: Some(einheit_id),
                            person_id: None,
                            fahrzeug_id: None,
                            funktion_text: None,
                            funktion: None,
                            extern_kategorie: None,
                            extern_bezeichnung: None,
                        }],
                    },
                )
                .await?;
                self.auftraege.insert(v.schluessel, auftrag_id);
                Ok(())
            }
            Vorgang::AuftragVollzug { auftrag, meldung } => {
                let auftrag_id = frueher(&self.auftraege, "Auftrag", auftrag)?;
                crate::auftrag::repo::melde_vollzug_tx(
                    conn,
                    self.org_id,
                    self.einsatz_id,
                    auftrag_id,
                    self.admin_id,
                    self.startwert,
                    meldung,
                    zeit,
                )
                .await?;
                Ok(())
            }
            Vorgang::Befehl(d) => {
                // Anlegen mit `zeitstand` = Schrittzeit, befüllen, freigeben. Die Freigabe
                // schreibt den Snapshot mit `ereigniszeit = zeitstand`.
                let entwurf = crate::befehl::repo::anlegen_tx(
                    conn,
                    self.einsatz_id,
                    d.vorlage,
                    d.titel,
                    zeit,
                    self.admin_id,
                )
                .await?;
                let abschnitte: Vec<crate::befehl::Abschnitt> = dokument_abschnitte(
                    entwurf.abschnitte.iter().map(|a| a.schluessel.clone()),
                    &d,
                )?
                .into_iter()
                .map(|(schluessel, text)| crate::befehl::Abschnitt { schluessel, text })
                .collect();
                crate::befehl::repo::aktualisiere_tx(
                    conn,
                    self.einsatz_id,
                    entwurf.id,
                    &crate::befehl::repo::BefehlPatch {
                        abschnitte: Some(&abschnitte),
                        ..Default::default()
                    },
                )
                .await?;
                crate::befehl::repo::freigeben_tx(conn, self.einsatz_id, entwurf.id, self.admin_id)
                    .await?;
                Ok(())
            }
            Vorgang::Lagebericht(d) => {
                let entwurf = crate::lagebericht::repo::anlegen_tx(
                    conn,
                    self.einsatz_id,
                    d.vorlage,
                    d.titel,
                    zeit,
                    self.admin_id,
                )
                .await?;
                let abschnitte: Vec<crate::lagebericht::Abschnitt> = dokument_abschnitte(
                    entwurf.abschnitte.iter().map(|a| a.schluessel.clone()),
                    &d,
                )?
                .into_iter()
                .map(|(schluessel, text)| crate::lagebericht::Abschnitt {
                    schluessel,
                    text,
                    uebernommen_at: None,
                    vorformuliert_at: None,
                })
                .collect();
                crate::lagebericht::repo::aktualisiere_tx(
                    conn,
                    self.einsatz_id,
                    entwurf.id,
                    &crate::lagebericht::repo::LageberichtPatch {
                        abschnitte: Some(&abschnitte),
                        ..Default::default()
                    },
                )
                .await?;
                crate::lagebericht::repo::freigeben_tx(
                    conn,
                    self.einsatz_id,
                    entwurf.id,
                    self.admin_id,
                )
                .await?;
                Ok(())
            }
            Vorgang::Erinnerung(v) => {
                let faellig_at = schrittzeit(self.jetzt, v.faellig_vor_min);
                let erinnerung = crate::erinnerung::repo::anlegen_tx(
                    conn,
                    self.einsatz_id,
                    self.admin_id,
                    &crate::erinnerung::repo::ErinnerungDaten {
                        titel: v.titel,
                        beschreibung: Some(v.beschreibung),
                        faellig_at: &faellig_at,
                        intervall_minuten: None,
                        empfaenger_funktion: None,
                        empfaenger_funktion_code: None,
                        bezug_typ: None,
                        bezug_id: None,
                    },
                    zeit,
                )
                .await?;
                self.erinnerungen.insert(v.schluessel, erinnerung.id);
                Ok(())
            }
            Vorgang::LagebesprechungTermin { termin_vor_min } => {
                // Derselbe Schreibweg wie die Seite (`frontend/src/lagebesprechung/AGENTS.md`,
                // „Ein Termin, ein Schreibweg“).
                let termin = schrittzeit(self.jetzt, termin_vor_min);
                crate::lagebesprechung::repo::set_termin_tx(conn, self.einsatz_id, Some(&termin))
                    .await?;
                Ok(())
            }
            Vorgang::ErinnerungErledigt { erinnerung } => {
                // Wie `routes/erinnerung.rs::erledigen`: Status und Vollzug-Achse, kein ETB.
                let erinnerung_id = frueher(&self.erinnerungen, "Erinnerung", erinnerung)?;
                crate::erinnerung::repo::status_setzen_tx(
                    conn,
                    erinnerung_id,
                    crate::erinnerung::STATUS_ERLEDIGT,
                    zeit,
                )
                .await?;
                crate::kommunikation::repo::setze_vollzug_tx(
                    conn,
                    self.org_id,
                    self.einsatz_id,
                    crate::kommunikation::OBJEKT_ERINNERUNG,
                    erinnerung_id,
                    crate::kommunikation::VOLLZUG_VOLLZOGEN,
                    self.admin_id,
                    zeit,
                )
                .await?;
                Ok(())
            }
            Vorgang::Etb {
                art,
                inhalt,
                rufname,
            } => {
                crate::etb::repo::anlegen_tx(
                    conn,
                    self.einsatz_id,
                    self.admin_id,
                    self.startwert,
                    crate::etb::repo::EintragDaten {
                        typ: art.typ(),
                        inhalt,
                        von: Some(rufname),
                        an: Some(rufname),
                        meldeweg: None,
                        veranlassung: None,
                        ereigniszeit: Some(zeit),
                        erfasst_lokal_at: None,
                        berichtigt_eintrag_id: None,
                    },
                )
                .await?;
                Ok(())
            }
            // LLH-2316: eigene Funktionen in `import/module.rs`, damit diese Funktion nicht
            // weiter wächst (der Zustandsautomat einer `async fn` mit vielen Armen sprengt sonst
            // den Speicher des Compilers).
            Vorgang::Nachforderung(_)
            | Vorgang::NachforderungZusage { .. }
            | Vorgang::NachforderungStufe { .. }
            | Vorgang::Verpflegungsstelle(_)
            | Vorgang::Zeitfenster(_)
            | Vorgang::Ausgabe { .. }
            | Vorgang::Tier(_)
            | Vorgang::Schaden(_)
            | Vorgang::SchadenUebergabe { .. }
            | Vorgang::Handstatus { .. }
            | Vorgang::HandstatusLabel { .. }
            | Vorgang::Schicht { .. }
            | Vorgang::SchichtAbloeser { .. }
            | Vorgang::SchichtVollzug { .. } => {
                Box::pin(self.modul_vorgang(conn, schritt.vorgang, zeit)).await
            }
        }
    }
}
