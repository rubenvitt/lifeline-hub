//! Auftrags-Eingabe: Request-DTOs + geteilte Validierung/Normalisierung (LFH-124).
//! Route-übergreifend genutzt (POST /auftraege sowie die Heraufstufungen aus ETB,
//! Meldung und Chat) — liegt daher im Domänenmodul `auftrag`, nicht in einem
//! Route-Modul. Routes rufen dieses Modul, nicht andere Routes.
use crate::auftrag::repo;
use crate::auftrag::{
    AUFTRAG_TEXT_MAX, BEFEHLSFELD_MAX, EMPFAENGER_MAX, EMPF_ABSCHNITT, EMPF_EINHEIT, EMPF_EXTERN,
    EMPF_FAHRZEUG, EMPF_FUNKTION, EMPF_PERSON, EXTERN_BEZEICHNUNG_MAX, PRIO_NORMAL,
    RICHTUNG_INTERN,
};
use crate::error::AppError;
use crate::routen_support::{
    deserialize_optional_field, hoechstens, pflicht_max, pruefe_koordinate,
};
use std::collections::HashSet;

use serde::Deserialize;

/// Normalisiert einen Eingabe-Zeitstempel auf 'YYYY-MM-DD HH:MM:SS' (UTC); nur Jahre aus
/// [`crate::zeit::JAHRE`] (LFH-1060), sonst 400.
fn parse_zeit(roh: &str, was: &str) -> Result<String, AppError> {
    let normal = crate::zeit::normalisiere_eingabe(roh)
        .ok_or_else(|| AppError::Validation("Ungültiger Zeitpunkt".into()))?;
    crate::zeit::im_jahresbereich(normal, was)
}

fn trimme(o: &Option<String>) -> Option<&str> {
    o.as_deref().map(str::trim).filter(|s| !s.is_empty())
}

/// Ein Feld des Befehlsschemas: getrimmt, leer → `None`, höchstens [`BEFEHLSFELD_MAX`].
fn befehlsfeld(o: &Option<String>, feld: &str) -> Result<Option<String>, AppError> {
    let w = trimme(o);
    if let Some(w) = w {
        hoechstens(w, feld, BEFEHLSFELD_MAX)?;
    }
    Ok(w.map(str::to_string))
}

/// Schlüssel, unter dem zwei Empfänger-Zeilen dasselbe Ziel meinen (LFH-937, design.md D3):
/// Typ wörtlich (wie ihn die Validierung prüft) und jedes Ziel-Feld, Texte getrimmt.
type EmpfaengerSchluessel<'a> = (&'a str, [Option<i64>; 4], [Option<&'a str>; 4]);

fn empfaenger_schluessel(r: &EmpfaengerEingabeReq) -> EmpfaengerSchluessel<'_> {
    (
        r.empfaenger_typ.as_str(),
        [r.abschnitt_id, r.einheit_id, r.person_id, r.fahrzeug_id],
        [
            trimme(&r.funktion),
            trimme(&r.funktion_text),
            trimme(&r.extern_kategorie),
            trimme(&r.extern_bezeichnung),
        ],
    )
}

#[derive(Debug, Deserialize)]
pub struct EmpfaengerEingabeReq {
    pub empfaenger_typ: String,
    pub abschnitt_id: Option<i64>,
    pub einheit_id: Option<i64>,
    pub person_id: Option<i64>,
    pub fahrzeug_id: Option<i64>,
    pub funktion_text: Option<String>,
    /// Katalogcode bei `empfaenger_typ = 'funktion'` (LFH-549); `funktion_text` ist dann die
    /// Bezeichnung (Führungshilfspersonal/Fachberater) oder leer.
    #[serde(default)]
    pub funktion: Option<String>,
    pub extern_kategorie: Option<String>,
    pub extern_bezeichnung: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct NeuerAuftrag {
    pub auftrag_text: String,
    pub absicht: Option<String>,
    pub lage: Option<String>,
    pub ort: Option<String>,
    /// Koordinate des Ziels (LLH-1114), aus dem Ortsfeld: nur als Paar und nur neben `ort` (422).
    #[serde(default)]
    pub ort_lat: Option<f64>,
    #[serde(default)]
    pub ort_lon: Option<f64>,
    pub zeit: Option<String>,
    pub mittel: Option<String>,
    pub verbindung: Option<String>,
    pub sicherheit: Option<String>,
    /// Weg der Einheit (FwDV 100: Einheit – Auftrag – Mittel – Ziel – Weg, LLH-1091).
    pub weg: Option<String>,
    pub prioritaet: Option<String>,
    /// Richtung intern/extern (LFH-87); Default 'intern'.
    pub richtung: Option<String>,
    /// Quittierfrist.
    pub frist_at: Option<String>,
    /// Erledigungsfrist (LLH-2743): nicht vor der Quittierfrist (422).
    #[serde(default)]
    pub erledigungsfrist_at: Option<String>,
    /// Optional: Erteilzeitpunkt (mündlich/per Funk nachträglich). Default = jetzt.
    pub erteilt_at: Option<String>,
    pub empfaenger: Vec<EmpfaengerEingabeReq>,
}

/// Prüft Slot-Konsistenz + Einsatz-Zugehörigkeit einer Empfänger-Zeile.
/// `s7_aktiv` kommt aus der Labelkarte, die [`validate_neuer_auftrag`] einmal je Request lädt.
async fn validate_empfaenger(
    pool: &sqlx::SqlitePool,
    einsatz_id: i64,
    req: &EmpfaengerEingabeReq,
    s7_aktiv: bool,
) -> Result<repo::EmpfaengerEingabe, AppError> {
    let belegt = [
        req.abschnitt_id.is_some(),
        req.einheit_id.is_some(),
        req.person_id.is_some(),
        req.fahrzeug_id.is_some(),
        // Der Funktions-Slot ist belegt durch Code ODER Text (Code + Bezeichnung zählt einmal).
        trimme(&req.funktion_text).is_some() || trimme(&req.funktion).is_some(),
        trimme(&req.extern_bezeichnung).is_some(),
    ]
    .iter()
    .filter(|b| **b)
    .count();
    if belegt != 1 {
        return Err(AppError::Validation(
            "Empfänger braucht genau ein Ziel".into(),
        ));
    }

    async fn gehoert(
        pool: &sqlx::SqlitePool,
        tab: &str,
        id: i64,
        einsatz_id: i64,
    ) -> Result<bool, AppError> {
        let q = format!("SELECT 1 FROM {tab} WHERE id = ? AND einsatz_id = ?");
        Ok(sqlx::query_scalar::<_, i64>(sqlx::AssertSqlSafe(&*q))
            .bind(id)
            .bind(einsatz_id)
            .fetch_optional(pool)
            .await?
            .is_some())
    }

    let typ = match req.empfaenger_typ.as_str() {
        EMPF_ABSCHNITT => {
            let id = req
                .abschnitt_id
                .ok_or_else(|| AppError::Validation("abschnitt_id fehlt".into()))?;
            if !gehoert(pool, "einsatzabschnitt", id, einsatz_id).await? {
                return Err(AppError::Validation(
                    "Abschnitt gehört nicht zum Einsatz".into(),
                ));
            }
            EMPF_ABSCHNITT
        }
        EMPF_EINHEIT => {
            let id = req
                .einheit_id
                .ok_or_else(|| AppError::Validation("einheit_id fehlt".into()))?;
            if !gehoert(pool, "einsatz_einheit", id, einsatz_id).await? {
                return Err(AppError::Validation(
                    "Einheit gehört nicht zum Einsatz".into(),
                ));
            }
            // Eine aufgelöste Einheit ist kein neues Ziel mehr (409, LLH-1079); als bisheriger
            // Empfänger bleibt sie (siehe `validate_empfaenger_liste`).
            let mut conn = pool.acquire().await?;
            crate::einheit::repo::require_aktiv_tx(&mut conn, einsatz_id, id).await?;
            EMPF_EINHEIT
        }
        EMPF_PERSON => {
            let id = req
                .person_id
                .ok_or_else(|| AppError::Validation("person_id fehlt".into()))?;
            if !gehoert(pool, "einsatz_personal", id, einsatz_id).await? {
                return Err(AppError::Validation(
                    "Person gehört nicht zum Einsatz".into(),
                ));
            }
            let mut conn = pool.acquire().await?;
            crate::personal::disposition_repo::require_aktiv_tx(&mut conn, einsatz_id, id).await?;
            EMPF_PERSON
        }
        EMPF_FAHRZEUG => {
            let id = req
                .fahrzeug_id
                .ok_or_else(|| AppError::Validation("fahrzeug_id fehlt".into()))?;
            if !gehoert(pool, "einsatz_fahrzeug", id, einsatz_id).await? {
                return Err(AppError::Validation(
                    "Fahrzeug gehört nicht zum Einsatz".into(),
                ));
            }
            // Ein entlassenes oder storniertes Fahrzeug ist kein neues Ziel mehr (409, LLH-1079);
            // als bisheriger Empfänger bleibt es (siehe `validate_empfaenger_liste`).
            let mut conn = pool.acquire().await?;
            crate::fahrzeug::disposition_repo::require_aktiv_tx(&mut conn, einsatz_id, id).await?;
            EMPF_FAHRZEUG
        }
        EMPF_FUNKTION => {
            if trimme(&req.funktion_text).is_none() && trimme(&req.funktion).is_none() {
                return Err(AppError::Validation("funktion_text fehlt".into()));
            }
            EMPF_FUNKTION
        }
        EMPF_EXTERN => {
            let kat = req.extern_kategorie.as_deref().map(str::trim).unwrap_or("");
            if !crate::auftrag::extern_kategorie_gueltig(kat) {
                return Err(AppError::Validation(
                    "Ungültige externe Adressat-Kategorie".into(),
                ));
            }
            // Die Länge prüft schon `validate_neuer_auftrag` vor der ersten Abfrage.
            if trimme(&req.extern_bezeichnung).is_none() {
                return Err(AppError::Validation("externe Bezeichnung fehlt".into()));
            }
            EMPF_EXTERN
        }
        _ => return Err(AppError::Validation("Ungültiger Empfänger-Typ".into())),
    };

    // Katalogcode und Text in ihrer Doppelrolle (LFH-549). Nur am Funktionsempfänger; ein
    // Code an einem anderen Typ ist ein zweites Ziel und oben schon als solches abgewiesen.
    let angabe = if typ == EMPF_FUNKTION {
        crate::fuehrung::pruefe_funktion(
            req.funktion.as_deref(),
            req.funktion_text.as_deref(),
            s7_aktiv,
        )?
    } else {
        crate::fuehrung::Funktionsangabe {
            funktion: None,
            text: trimme(&req.funktion_text).map(str::to_string),
        }
    };

    let ist_extern = typ == EMPF_EXTERN;
    Ok(repo::EmpfaengerEingabe {
        empfaenger_typ: typ.to_string(),
        abschnitt_id: req.abschnitt_id,
        einheit_id: req.einheit_id,
        person_id: req.person_id,
        fahrzeug_id: req.fahrzeug_id,
        funktion_text: angabe.text,
        funktion: angabe.funktion,
        // extern_* nur bei externem Adressat übernehmen (sonst verirrte Werte an anderen Typen).
        extern_kategorie: ist_extern
            .then(|| trimme(&req.extern_kategorie).map(str::to_string))
            .flatten(),
        extern_bezeichnung: ist_extern
            .then(|| trimme(&req.extern_bezeichnung).map(str::to_string))
            .flatten(),
    })
}

/// Pflicht und Obergrenze der Empfängerliste (LFH-937), vor jeder Abfrage; gezählt vor dem
/// Entdoppeln.
fn check_empfaenger_zahl(empfaenger: &[EmpfaengerEingabeReq]) -> Result<(), AppError> {
    if empfaenger.is_empty() {
        return Err(AppError::Validation(
            "Mindestens ein Empfänger ist erforderlich".into(),
        ));
    }
    if empfaenger.len() > EMPFAENGER_MAX {
        return Err(AppError::Validation(format!(
            "Höchstens {EMPFAENGER_MAX} Empfänger je Auftrag"
        )));
    }
    Ok(())
}

/// Meint die Eingabe-Zeile genau diesen gespeicherten Empfänger? Verglichen wird in der Form, in
/// der [`validate_empfaenger`] speichert (Texte getrimmt, Katalogcode als Code).
fn is_bestand(r: &EmpfaengerEingabeReq, b: &repo::EmpfaengerEingabe) -> bool {
    r.empfaenger_typ == b.empfaenger_typ
        && [r.abschnitt_id, r.einheit_id, r.person_id, r.fahrzeug_id]
            == [b.abschnitt_id, b.einheit_id, b.person_id, b.fahrzeug_id]
        && trimme(&r.funktion) == b.funktion.map(|f| f.as_str())
        && trimme(&r.funktion_text) == b.funktion_text.as_deref()
        && trimme(&r.extern_kategorie) == b.extern_kategorie.as_deref()
        && trimme(&r.extern_bezeichnung) == b.extern_bezeichnung.as_deref()
}

/// Prüft eine Empfängerliste so, wie das Erteilen sie prüft (LFH-937, design.md D3): gleiche Ziele
/// zusammengeführt (erste Nennung und Reihenfolge bleiben), Textgrenzen vor der ersten Abfrage,
/// dann jede Zeile auf Slot und Einsatz-Zugehörigkeit. Geteilt von Erteilen und Berichtigen
/// (LLH-1098); die Zahl prüft [`check_empfaenger_zahl`] vorher. Eine Zeile, die einen Empfänger
/// aus `bestand` wiederholt, wird nicht neu geprüft, sondern übernommen (LLH-1176): ein seit dem
/// Erteilen aufgelöstes Ziel hält die Berichtigung eines anderen Felds nicht auf.
async fn validate_empfaenger_liste(
    pool: &sqlx::SqlitePool,
    einsatz_id: i64,
    liste: &[EmpfaengerEingabeReq],
    bestand: &[repo::EmpfaengerEingabe],
) -> Result<Vec<repo::EmpfaengerEingabe>, AppError> {
    let mut gesehen = HashSet::new();
    let eindeutig: Vec<(&EmpfaengerEingabeReq, Option<&repo::EmpfaengerEingabe>)> = liste
        .iter()
        .filter(|r| gesehen.insert(empfaenger_schluessel(r)))
        .map(|r| (r, bestand.iter().find(|b| is_bestand(r, b))))
        .collect();
    let neu: Vec<&EmpfaengerEingabeReq> = eindeutig
        .iter()
        .filter(|(_, b)| b.is_none())
        .map(|(r, _)| *r)
        .collect();
    // Textgrenzen der Empfänger vor der ersten Abfrage, damit eine 400 nie hinter einer 422
    // eines früheren Empfängers verschwindet (`src/AGENTS.md`, „Eingabegrenzen“).
    for r in &neu {
        if let Some(t) = trimme(&r.funktion_text) {
            hoechstens(t, "Funktion/Bezeichnung", crate::fuehrung::TEXT_MAX)?;
        }
        if let Some(b) = trimme(&r.extern_bezeichnung) {
            hoechstens(b, "Externe Bezeichnung", EXTERN_BEZEICHNUNG_MAX)?;
        }
    }
    // Die Labelkarte einmal je Request, nicht je Funktionsempfänger.
    let s7_aktiv = if neu
        .iter()
        .any(|r| r.empfaenger_typ.as_str() == EMPF_FUNKTION)
    {
        let mut conn = pool.acquire().await?;
        crate::fuehrung::repo::labelkarte_fuer_einsatz(&mut conn, einsatz_id)
            .await?
            .s7_aktiv
    } else {
        false
    };
    let mut empfaenger = Vec::new();
    for (r, b) in eindeutig {
        empfaenger.push(match b {
            Some(b) => b.clone(),
            None => validate_empfaenger(pool, einsatz_id, r, s7_aktiv).await?,
        });
    }
    Ok(empfaenger)
}

/// Prüft den Verteiler eines Befehls oder Lageberichts (LLH-1172, Change
/// `kz5udbog-verteiler-vorlagendokument`, design.md D3) nach den Regeln der Auftragsempfänger:
/// höchstens [`EMPFAENGER_MAX`] Einträge, gezählt vor dem Entdoppeln, dann dieselbe Zeilenprüfung.
/// Anders als beim Auftrag darf die Liste leer sein, und Person und Fahrzeug sind keine Empfänger
/// (400), beides vor der ersten Abfrage.
pub async fn validate_verteiler(
    pool: &sqlx::SqlitePool,
    einsatz_id: i64,
    liste: &[EmpfaengerEingabeReq],
) -> Result<Vec<repo::EmpfaengerEingabe>, AppError> {
    if liste.len() > EMPFAENGER_MAX {
        return Err(AppError::Validation(format!(
            "Höchstens {EMPFAENGER_MAX} Empfänger je Verteiler"
        )));
    }
    if liste
        .iter()
        .any(|r| matches!(r.empfaenger_typ.as_str(), EMPF_PERSON | EMPF_FAHRZEUG))
    {
        return Err(AppError::Validation(
            "Person und Fahrzeug sind im Verteiler keine Empfänger".into(),
        ));
    }
    validate_empfaenger_liste(pool, einsatz_id, liste, &[]).await
}

/// Validierte, besitzende Auftrags-Eingabe. Geteilt zwischen POST /auftraege und der
/// Chat→Auftrag-Heraufstufung (LFH-101), damit BEIDE Pfade dieselben Pflicht-, Slot-
/// und Zugehörigkeitsprüfungen durchlaufen. `daten()` baut daraus die borrowende
/// `repo::AuftragDaten`.
pub struct ValidierterAuftrag {
    text: String,
    absicht: Option<String>,
    lage: Option<String>,
    ort: Option<String>,
    ort_punkt: Option<(f64, f64)>,
    zeit: Option<String>,
    mittel: Option<String>,
    verbindung: Option<String>,
    sicherheit: Option<String>,
    weg: Option<String>,
    prioritaet: String,
    richtung: String,
    frist_at: Option<String>,
    erledigungsfrist_at: Option<String>,
    erteilt_at: String,
    empfaenger: Vec<repo::EmpfaengerEingabe>,
}

impl ValidierterAuftrag {
    pub fn daten(&self) -> repo::AuftragDaten<'_> {
        repo::AuftragDaten {
            auftrag_text: &self.text,
            absicht: self.absicht.as_deref(),
            lage: self.lage.as_deref(),
            ort: self.ort.as_deref(),
            ort_punkt: self.ort_punkt,
            zeit: self.zeit.as_deref(),
            mittel: self.mittel.as_deref(),
            verbindung: self.verbindung.as_deref(),
            sicherheit: self.sicherheit.as_deref(),
            weg: self.weg.as_deref(),
            prioritaet: &self.prioritaet,
            richtung: &self.richtung,
            frist_at: self.frist_at.as_deref(),
            erledigungsfrist_at: self.erledigungsfrist_at.as_deref(),
            erteilt_at: &self.erteilt_at,
            empfaenger: self.empfaenger.clone(),
        }
    }
}

/// Leitet aus Erteilzeit + Default-Minuten eine absolute Quittierfrist ab (DB-Format).
/// Defensiv `None` statt Panik bei (theoretisch unmöglichem) Parse-Fehler.
fn frist_aus_minuten(erteilt: &str, min: i64) -> Option<String> {
    crate::zeit::plus_minuten(erteilt, min)
}

/// Validiert + normalisiert eine Auftrags-Eingabe: Auftragstext UND >=1 Empfänger
/// (Pflicht-Akzeptanzkriterium), Priorität, Frist/Erteilzeit (Parsing) sowie jede
/// Empfänger-Zeile (Slot-Konsistenz + Einsatz-Zugehörigkeit). `now` ist der Default
/// für `erteilt_at`. Fehlt `frist_at` und ist `default_quittierung_frist_min` gesetzt
/// (LFH-133), wird die Frist aus Erteilzeit + Minuten abgeleitet. Gemeinsamer Eingang
/// für POST /auftraege und die Heraufstufungen.
pub async fn validate_neuer_auftrag(
    pool: &sqlx::SqlitePool,
    einsatz_id: i64,
    req: &NeuerAuftrag,
    now: &str,
    default_quittierung_frist_min: Option<i64>,
) -> Result<ValidierterAuftrag, AppError> {
    // Grenzen vor jeder Abfrage (LFH-937, `src/AGENTS.md`, „Eingabegrenzen“).
    let text = pflicht_max(&req.auftrag_text, "Auftragstext", AUFTRAG_TEXT_MAX)?;
    check_empfaenger_zahl(&req.empfaenger)?;
    let absicht = befehlsfeld(&req.absicht, "Absicht")?;
    let lage = befehlsfeld(&req.lage, "Lage")?;
    // „Ziel/Ort“: das Ziel der Ausführung nach FwDV 100 (LLH-1091, design.md D3).
    let ort = befehlsfeld(&req.ort, "Ziel/Ort")?;
    let zeit = befehlsfeld(&req.zeit, "Zeit")?;
    let mittel = befehlsfeld(&req.mittel, "Mittel")?;
    let verbindung = befehlsfeld(&req.verbindung, "Verbindung")?;
    let sicherheit = befehlsfeld(&req.sicherheit, "Sicherheit")?;
    let weg = befehlsfeld(&req.weg, "Weg")?;
    let prioritaet = req.prioritaet.as_deref().unwrap_or(PRIO_NORMAL);
    if !crate::auftrag::prioritaet_gueltig(prioritaet) {
        return Err(AppError::Validation("Ungültige Priorität".into()));
    }
    let richtung = req
        .richtung
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(RICHTUNG_INTERN);
    if !crate::auftrag::richtung_gueltig(richtung) {
        return Err(AppError::Validation("Ungültige Richtung".into()));
    }
    let erteilt = match trimme(&req.erteilt_at) {
        Some(e) => parse_zeit(e, "Erteilzeit")?,
        None => now.to_string(),
    };
    // Frist: expliziter Request-Wert; sonst (LFH-133) aus Default-Quittierfrist abgeleitet
    // (Erteilzeit + Minuten); ohne beides keine Frist (heutiges Verhalten).
    let erledigungsfrist = trimme(&req.erledigungsfrist_at)
        .map(|f| parse_zeit(f, "Erledigungsfrist"))
        .transpose()?;
    let frist = match trimme(&req.frist_at) {
        Some(f) => Some(parse_zeit(f, "Frist")?),
        // Die Vorgabe rückt nie hinter die Erledigungsfrist (LLH-2743): wer bis 10 Minuten
        // erledigt haben will, will nicht erst nach der Org-Vorgabe von 30 Minuten quittiert sehen.
        None => default_quittierung_frist_min
            .and_then(|min| frist_aus_minuten(&erteilt, min))
            .map(|f| match &erledigungsfrist {
                Some(e) if *e < f => e.clone(),
                _ => f,
            }),
    };

    // Nach allen Feldfehlern (400): Koordinate des Ziels und Reihenfolge der Fristen als
    // Zusammenhang (422).
    let ort_punkt = ziel_punkt(ort.as_deref(), req.ort_lat, req.ort_lon)?;
    pruefe_fristfolge(frist.as_deref(), erledigungsfrist.as_deref())?;

    let empfaenger = validate_empfaenger_liste(pool, einsatz_id, &req.empfaenger, &[]).await?;

    Ok(ValidierterAuftrag {
        text: text.to_string(),
        absicht,
        lage,
        ort,
        ort_punkt,
        zeit,
        mittel,
        verbindung,
        sicherheit,
        weg,
        prioritaet: prioritaet.to_string(),
        richtung: richtung.to_string(),
        frist_at: frist,
        erledigungsfrist_at: erledigungsfrist,
        erteilt_at: erteilt,
        empfaenger,
    })
}

/// Die Erledigungsfrist liegt nicht vor der Quittierfrist (LLH-2743), sonst 422. Beide im
/// kanonischen Format (`zeit::FORMAT`), dort ordnet der Textvergleich richtig.
pub(crate) fn pruefe_fristfolge(
    quittierfrist: Option<&str>,
    erledigungsfrist: Option<&str>,
) -> Result<(), AppError> {
    match (quittierfrist, erledigungsfrist) {
        (Some(q), Some(e)) if e < q => Err(AppError::UnprocessableEntity(
            "Die Erledigungsfrist liegt vor der Quittierfrist".into(),
        )),
        _ => Ok(()),
    }
}

/// Koordinate des Ziels (LLH-1114, design.md D3): ein Paar im gültigen Bereich und nur neben einem
/// Text „Ziel/Ort“ — ein Punkt ohne Wort ist im Befehlsschema nicht vorlesbar. Sonst 422.
pub(crate) fn ziel_punkt(
    ort: Option<&str>,
    lat: Option<f64>,
    lon: Option<f64>,
) -> Result<Option<(f64, f64)>, AppError> {
    pruefe_koordinate(lat, lon, "ort_lat", "ort_lon")?;
    match (lat, lon) {
        (Some(_), Some(_)) if ort.is_none() => Err(AppError::UnprocessableEntity(
            "Eine Koordinate des Ziels braucht einen Text „Ziel/Ort“".into(),
        )),
        (Some(la), Some(lo)) => Ok(Some((la, lo))),
        _ => Ok(None),
    }
}

/// Body von `PATCH …/tasks/{aid}` (LLH-1098, design.md D6): Teil-Patch. Ein fehlendes Feld
/// bleibt; `null` (oder leer) leert ein optionales Feld. Empfänger ersetzen die ganze Liste.
#[derive(Debug, Default, Deserialize)]
pub struct AuftragPatch {
    #[serde(default)]
    pub auftrag_text: Option<String>,
    #[serde(default)]
    pub empfaenger: Option<Vec<EmpfaengerEingabeReq>>,
    #[serde(default)]
    pub prioritaet: Option<String>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub frist_at: Option<Option<String>>,
    /// Erledigungsfrist (LLH-2743), wie `frist_at`.
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub erledigungsfrist_at: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub absicht: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub lage: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub ort: Option<Option<String>>,
    /// Koordinate des Ziels (LLH-1114): nur beide zusammen, `null` für beide entfernt den Punkt.
    /// Ein geleerter `ort` leert ihn mit (design.md D3).
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub ort_lat: Option<Option<f64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub ort_lon: Option<Option<f64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub zeit: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub mittel: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub verbindung: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub sicherheit: Option<Option<String>>,
    /// Weg der Einheit (FwDV 100, LLH-1091).
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub weg: Option<Option<String>>,
}

/// Die Felder des Befehlsschemas in ihrer Reihenfolge mit Spaltenname und Wortlaut im ETB.
pub const SCHEMAFELDER: [(&str, &str); 8] = [
    ("absicht", "Absicht"),
    ("lage", "Lage"),
    // „Ziel/Ort“ wie beim Erteilen (LLH-1091, design.md D3).
    ("ort", "Ziel/Ort"),
    ("zeit", "Zeit"),
    ("mittel", "Mittel"),
    ("verbindung", "Verbindung"),
    ("sicherheit", "Sicherheit"),
    ("weg", "Weg"),
];

/// Geprüfter Teil-Patch: je Feld `None` = unverändert. Schemafelder in der Reihenfolge von
/// [`SCHEMAFELDER`].
#[derive(Debug, Default)]
pub struct ValidierteBerichtigung {
    pub auftrag_text: Option<String>,
    pub empfaenger: Option<Vec<repo::EmpfaengerEingabe>>,
    pub prioritaet: Option<String>,
    pub frist_at: Option<Option<String>>,
    pub erledigungsfrist_at: Option<Option<String>>,
    pub schema: [Option<Option<String>>; 8],
    /// Koordinate des Ziels: `None` = unverändert, `Some(None)` = entfernen. Gegen den Text prüft
    /// erst die Transaktion (der Text kann unverändert bleiben).
    pub ort_punkt: Option<Option<(f64, f64)>>,
}

/// Prüft einen Teil-Patch mit denselben Regeln wie das Erteilen (Spec `eingabegrenzen`): alle
/// Feldfehler 400, Grenzen vor der ersten Abfrage. Ob der Auftrag noch berichtigt werden darf
/// (422), prüft erst die Transaktion. Von den Empfängern werden nur die hinzukommenden gegen den
/// Bestand des Einsatzes geprüft (LLH-1176).
pub async fn validate_berichtigung(
    pool: &sqlx::SqlitePool,
    einsatz_id: i64,
    auftrag_id: i64,
    req: &AuftragPatch,
) -> Result<ValidierteBerichtigung, AppError> {
    let auftrag_text = req
        .auftrag_text
        .as_deref()
        .map(|t| pflicht_max(t, "Auftragstext", AUFTRAG_TEXT_MAX))
        .transpose()?;
    if let Some(e) = &req.empfaenger {
        check_empfaenger_zahl(e)?;
    }
    let roh = [
        &req.absicht,
        &req.lage,
        &req.ort,
        &req.zeit,
        &req.mittel,
        &req.verbindung,
        &req.sicherheit,
        &req.weg,
    ];
    let mut schema: [Option<Option<String>>; 8] = Default::default();
    for (i, wert) in roh.into_iter().enumerate() {
        schema[i] = wert
            .as_ref()
            .map(|w| befehlsfeld(w, SCHEMAFELDER[i].1))
            .transpose()?;
    }
    let prioritaet = match req.prioritaet.as_deref().map(str::trim) {
        Some(p) if !crate::auftrag::prioritaet_gueltig(p) => {
            return Err(AppError::Validation("Ungültige Priorität".into()))
        }
        p => p.map(str::to_string),
    };
    let frist_feld = |feld: &Option<Option<String>>, name| -> Result<_, AppError> {
        Ok(match feld {
            None => None,
            Some(f) => Some(match trimme(f) {
                Some(f) => Some(parse_zeit(f, name)?),
                None => None,
            }),
        })
    };
    let frist_at = frist_feld(&req.frist_at, "Frist")?;
    let erledigungsfrist_at = frist_feld(&req.erledigungsfrist_at, "Erledigungsfrist")?;
    let ort_punkt = match (req.ort_lat, req.ort_lon) {
        (None, None) => None,
        (Some(la), Some(lo)) => {
            pruefe_koordinate(la, lo, "ort_lat", "ort_lon")?;
            Some(la.zip(lo))
        }
        _ => {
            return Err(AppError::UnprocessableEntity(
                "ort_lat und ort_lon müssen gemeinsam gesetzt oder gemeinsam leer sein".into(),
            ))
        }
    };
    let empfaenger = match &req.empfaenger {
        Some(liste) => {
            let bestand = repo::empfaenger_bestand(pool, auftrag_id).await?;
            Some(validate_empfaenger_liste(pool, einsatz_id, liste, &bestand).await?)
        }
        None => None,
    };
    Ok(ValidierteBerichtigung {
        auftrag_text,
        empfaenger,
        prioritaet,
        frist_at,
        erledigungsfrist_at,
        schema,
        ort_punkt,
    })
}
