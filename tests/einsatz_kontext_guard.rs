//! Struktureller AuthZ-Guard (LFH-121, verschärft in LFH-230).
//!
//! Erzwingt: jede Route unter `/api/incidents/{id}/…`, deren Modul nicht in
//! [`DEFERRED_MODULE`] steht, trägt in ihrer Handler-Signatur **genau einen**
//! sanktionierten Gate-Typ ([`SANKTIONIERTE_GATES`] —
//! [`EinsatzLesezugriff`](lifeline_hub::einsatz::kontext::EinsatzLesezugriff) /
//! [`EinsatzSchreibzugriff`](lifeline_hub::einsatz::kontext::EinsatzSchreibzugriff)),
//! dessen Modul-Marker zum `PFAD_KEY`-Eintrag des Routen-Pfads passt. Beide Gate-Typen
//! ziehen intern den Org-Isolations-Floor (LFH-115) un-vergesslich vor dem Handler.
//! Bare `EinsatzKontext` (nur Org-Floor, kein Read-/Write-Gate) ist nur mit einem
//! begründeten [`ORG_FLOOR_AUSNAHME`]-Eintrag erlaubt — sonst bricht der Test, ebenso
//! bei fehlendem Gate oder falsch-passendem Marker.
//!
//! Der Test parst `src/app.rs` (Router-Registrierung) und die betroffenen
//! `src/routes/<modul>.rs`-Handler-Signaturen als Quelltext — bewusst ohne
//! `regex`-Dependency (das Projekt hält die Abhängigkeiten schlank).

use lifeline_hub::einsatz::modul::key_fuer_pfad;
use lifeline_hub::einsatz::recht::EinsatzRecht;
use std::fs;

/// Module, deren einsatz-gebundene Handler in der LFH-121/LFH-230-**Teil**migration
/// bewusst noch NICHT auf einen typisierten Gate-Extractor umgestellt wurden
/// (dokumentierte Folge-Migration). Sie sind seit LFH-115 org-sicher
/// (`fordere_lesezugriff`/`darf_lesen` enthält den Org-Check); der Extractor macht das
/// nur für berührte/neue Routen un-vergesslich und erzwingt zusätzlich den
/// Pfad-korrekten Modul-Marker (LFH-230).
///
/// Ein Handler in einem NICHT gelisteten Modul ohne sanktionierten Gate-Typ bricht den
/// Test. Beim Migrieren eines Moduls: hier streichen. Bei einem neuen Modul mit
/// einsatz-Routen: den Gate-Extractor ziehen (nicht eintragen).
const DEFERRED_MODULE: &[&str] = &[];

/// Extractor-Typen, die ein Gate strukturell erzwingen (LFH-230). Sie entscheiden seit LLH-2282
/// über Einzelrechte (`crates/lifeline-einsatz/src/einsatz/recht.rs`), nie über den Rollennamen. Neue Variante
/// (z. B. `EinsatzEinsatzleitung`) beim Einführen hier ergänzen.
const SANKTIONIERTE_GATES: &[&str] = &[
    "EinsatzLesezugriff",
    "EinsatzSchreibzugriff",
    "EinsatzSchreibfreigabe",
    "EinsatzLeitungszugriff",
    "EinsatzVerwaltungszugriff",
    // LLH-1491: Führung je Einsatz, Einsatzleitung oder Admin ohne `fordere_aktiv`.
    "EinsatzFuehrungszugriff",
    // LLH-1814: Wiederöffnen, Einsatzleitung oder Admin der Einsatz-Org ohne `fordere_aktiv`.
    "EinsatzWiedereroeffnungszugriff",
    // LLH-1817: Erfassen ohne Schreibrecht (Mitarbeit), nur an der Positivliste.
    "EinsatzErfassungszugriff",
    "EinsatzErfassungsfreigabe",
    // LLH-2198/LLH-2283: Einsatzleitung im Notweg bestimmen, System-Admin oder Führungskraft
    // der Einsatz-Org, aktiver Einsatz, kein Spiegel.
    "EinsatzNotwegzugriff",
];

/// Handler, die BEWUSST nur den Org-Floor (`EinsatzKontext`) ziehen, ohne Read-/Write-
/// Gate — z. B. DSGVO-Carve-outs (`aufbewahrungsfrist_setzen`), die auch auf einem
/// abgelaufenen Einsatz laufen müssen. Jeder Eintrag braucht eine Begründung.
const ORG_FLOOR_AUSNAHME: &[(&str, &str)] = &[
    // Admin ODER `incident:retention`, auch an einem Einsatz mit abgelaufener Frist, den das
    // Lese-Gate hart sperrt. Die Prüfung steht im Rumpf.
    ("einsatz", "aufbewahrungsfrist_setzen"),
    // Wie die Frist: die Nachbereitung eines abgeschlossenen Einsatzes (LLH-1494).
    ("einsatz", "nachbereitung_setzen"),
    // LFH-749: dasselbe je Datenkategorie — Admin ODER `incident:retention`, auch an einem Einsatz
    // mit abgelaufener Frist; die Zustandsprüfungen stehen im Repo.
    ("einsatz", "kategorie_frist_setzen"),
    // LFH-749: Lesen der Kategorie-Fristen — wer den Einsatz lesen darf, dazu Admin ODER
    // `incident:retention` auch an einem gesperrten Einsatz (wie der Frist-PUT); kein Personenbezug.
    // Die Prüfung steht im Rumpf.
    ("einsatz", "kategorien_lesen"),
    // Admin ODER `incident:modules` plus aktiver Einsatz; kein Gate-Typ bildet das ab, die
    // Prüfung steht im Rumpf.
    ("einsatz", "modul_override_setzen"),
];

/// Schreibende Einsatz-Routen (POST/PUT/PATCH/DELETE), die BEWUSST nur das Lese-Gate
/// `EinsatzLesezugriff` ziehen (LLH-2198, ADR-0005). Jeder Eintrag braucht eine Begründung; eine
/// neue schreibende Route mit Lese-Gate ohne Eintrag bricht den Test, ebenso ein Eintrag, der
/// keine solche Route mehr trifft.
const LESE_GATE_SCHREIBT: &[(&str, &str, &str)] = &[
    (
        "benachrichtigung",
        "gelesen",
        "eigener Lesestand des Kontos, ändert keine Einsatzdaten",
    ),
    (
        "etb",
        "lesemarke_setzen",
        "eigene Lesemarke des Kontos, ändert keine Einsatzdaten",
    ),
    (
        "chat",
        "kanal_gelesen_markieren",
        "eigener Lesestand des Kontos, ändert keine Einsatzdaten",
    ),
    (
        "einsatz_anbindungen",
        "freigeben",
        "`incident:sharing` und aktiver Einsatz über `fordere_freigabe_moeglich`, am Spiegel als Antrag",
    ),
    (
        "einsatz_anbindungen",
        "freigabe_beenden",
        "`incident:sharing` und aktiver Einsatz über `fordere_freigabe_moeglich`, am Spiegel als Antrag",
    ),
    (
        "lagebild_extern",
        "anlegen",
        "`incident:sharing` und aktiver Einsatz über `fordere_freigabe_moeglich`, am Spiegel als Antrag",
    ),
    (
        "lagebild_extern",
        "widerrufen",
        "`incident:sharing` und aktiver Einsatz über `fordere_freigabe_moeglich`, am Spiegel als Antrag",
    ),
    (
        "instanz",
        "antrag_verwerfen",
        "Buchführung dieser Instanz über eigene Anträge, keine Einsatzdaten",
    ),
];

/// Die Positivliste des Erfassungs-Gates (ADR-0072, LLH-1817): die einzigen Handler, die
/// `EinsatzErfassungszugriff` oder `EinsatzErfassungsfreigabe` ziehen dürfen. Herleitung:
/// `docs/superpowers/specs/2026-11-19-yd9hmb6c-einsatzrolle-mitarbeit-design.md`, D3. Wer hier
/// einen Handler hinzufügt, öffnet ihn der Mitarbeit (LLH-2198).
const ERFASSUNGS_HANDLER: &[(&str, &str)] = &[
    ("meldung", "anlegen"),
    ("meldung_korrektur", "korrigieren"),
    ("chat", "nachricht_erfassen"),
    ("chat", "nachricht_bearbeiten"),
    ("chat", "nachricht_loeschen"),
    ("etb", "erfassen"),
    ("etb", "anhang_hochladen"),
    ("anhang", "hochladen"),
    ("anhang", "loeschen"),
    // LLH-2292: der Dokumenten-Eingang ist der Weg der Mitarbeit zu den Dokumenten.
    ("dokument_eingang", "liste"),
    ("dokument_eingang", "ablegen"),
    ("dokument_eingang", "datei"),
];

/// Die Gate-Typen des Erfassens; nur an [`ERFASSUNGS_HANDLER`].
const ERFASSUNGS_GATES: &[&str] = &["EinsatzErfassungszugriff", "EinsatzErfassungsfreigabe"];

/// Die Recht-Marker (`RechtMarker`) aus `crates/lifeline-einsatz/src/einsatz/recht.rs` (LLH-2282, Entwurf §5): der erste
/// Typparameter von `EinsatzLeitungszugriff<R, M>` muss einer dieser Namen sein, der zweite ist der
/// Modul-Marker (ohne ihn `OhneModul`).
const RECHT_MARKER: &[(&str, EinsatzRecht)] = lifeline_hub::einsatz::recht::RECHT_MARKER;

/// Welcher Handler mit `EinsatzLeitungszugriff` welches Einzelrecht fordert (Entwurf §1, Tabelle
/// „Was hinter den Einzelrechten steht“). Ein neuer Handler mit dem Gate oder ein anderer Marker
/// ist eine Entscheidung über Rechte und steht hier.
const LEITUNGS_HANDLER: &[(&str, &str, &str)] = &[
    ("drohne", "abschalten", "FreigabenNachAussen"),
    ("drohne", "zuschalten", "FreigabenNachAussen"),
    ("einsatz", "abschliessen", "EinsatzAbschliessen"),
    ("einsatz", "abschluss_pruefung", "EinsatzAbschliessen"),
    ("einsatz", "mitglied_auswahl", "ZugriffVerwalten"),
    ("einsatz", "mitglied_entfernen", "ZugriffVerwalten"),
    ("einsatz", "mitglied_setzen", "ZugriffVerwalten"),
    ("einsatz_person", "abgleich_entscheiden", "Datenschutz"),
    ("geraet", "anlegen", "GeraeteKoppeln"),
    ("geraet", "code_ausstellen", "GeraeteKoppeln"),
    ("geraet", "verlaengern", "GeraeteKoppeln"),
    ("geraet", "widerrufen", "GeraeteKoppeln"),
    ("helfer", "ablehnen", "HelferVerwalten"),
    ("helfer", "alle_entfernen", "HelferVerwalten"),
    ("helfer", "bestaetigen", "HelferVerwalten"),
    ("helfer", "einladung_anlegen", "HelferVerwalten"),
    ("helfer", "einladung_widerrufen", "HelferVerwalten"),
    ("helfer", "entfernen", "HelferVerwalten"),
    ("helfer", "selbstanmeldung_schalten", "HelferVerwalten"),
    ("helfer", "uebersicht", "HelferVerwalten"),
    ("helfer", "verlaengern", "HelferVerwalten"),
    ("helfer_alarm", "ausloesen", "HelferVerwalten"),
    ("helfer_alarm", "beenden", "HelferVerwalten"),
    ("helfer_alarm", "erreichbarkeit", "HelferVerwalten"),
    ("uebung", "anhalten", "UebungLeiten"),
    ("uebung", "ausgabe_setzen", "UebungLeiten"),
    ("uebung", "beenden", "UebungLeiten"),
    ("uebung", "besetzung_aendern", "UebungLeiten"),
    ("uebung", "besetzung_lesen", "UebungLeiten"),
    ("uebung", "drehbuecher", "UebungLeiten"),
    ("uebung", "einlagen", "UebungLeiten"),
    ("uebung", "einspielen", "UebungLeiten"),
    ("uebung", "erfasst_setzen", "UebungLeiten"),
    ("uebung", "fortsetzen", "UebungLeiten"),
    ("uebung", "gespielt_setzen", "UebungLeiten"),
    ("uebung", "reaktion_setzen", "UebungLeiten"),
    ("uebung", "selbstlauf", "UebungLeiten"),
    ("uebung", "sprachmodell_setzen", "UebungLeiten"),
    ("uebung", "springen", "UebungLeiten"),
    ("uebung", "starten", "UebungLeiten"),
    ("uebung", "ueberspringen", "UebungLeiten"),
    ("uebung", "vorbereiten", "UebungLeiten"),
    ("uebung", "wieder_aufnehmen", "UebungLeiten"),
];

/// Der Recht-Marker und der Modul-Marker aus den Typparametern eines Gates (`A, B` ohne die
/// spitzen Klammern). Nur `EinsatzLeitungszugriff` trägt einen Recht-Marker, und zwar zuerst; bei
/// jedem anderen Gate ist der einzige Parameter der Modul-Marker.
fn gate_marker(gate: &str, parameter: Option<&str>) -> (Option<String>, String) {
    let teile: Vec<String> = parameter
        .map(|p| p.split(',').map(|t| t.trim().to_string()).collect())
        .unwrap_or_default();
    if gate == "EinsatzLeitungszugriff" {
        let recht = teile.first().cloned();
        let modul = teile.get(1).cloned().unwrap_or_else(|| "OhneModul".into());
        (recht, modul)
    } else {
        let modul = teile.first().cloned().unwrap_or_else(|| "OhneModul".into());
        (None, modul)
    }
}

/// Der erste doppelt-gequotete String in einem `.route(`-Segment = der Pfad.
fn erster_string(seg: &str) -> Option<&str> {
    let start = seg.find('"')?;
    let rest = &seg[start + 1..];
    let end = rest.find('"')?;
    Some(&rest[..end])
}

/// Liest einen Rust-Identifier ab `i` (alnum + `_`) und gibt ihn + die Folgeposition.
fn ident_bei(s: &str, i: usize) -> (String, usize) {
    let bytes = s.as_bytes();
    let start = i;
    let mut j = i;
    while j < bytes.len() && (bytes[j].is_ascii_alphanumeric() || bytes[j] == b'_') {
        j += 1;
    }
    (s[start..j].to_string(), j)
}

/// Erste Stelle, an der `name` als ganzer Bezeichner in `s` steht (LLH-2247): nicht als Teil eines
/// längeren wie `EinsatzLesezugriffX` oder `MeinEinsatzLesezugriff`.
fn bezeichner_pos(s: &str, name: &str) -> Option<usize> {
    let ist_teil = |c: char| c.is_ascii_alphanumeric() || c == '_';
    s.match_indices(name).map(|(i, _)| i).find(|&i| {
        let davor = s[..i].chars().next_back();
        let danach = s[i + name.len()..].chars().next();
        !davor.is_some_and(ist_teil) && !danach.is_some_and(ist_teil)
    })
}

fn enthaelt_bezeichner(s: &str, name: &str) -> bool {
    bezeichner_pos(s, name).is_some()
}

/// Alle `.rs`-Dateien unter `dir`, rekursiv.
fn rs_dateien(dir: &std::path::Path, aus: &mut Vec<std::path::PathBuf>) {
    for e in fs::read_dir(dir).expect("Verzeichnis lesbar") {
        let p = e.expect("Eintrag").path();
        if p.is_dir() {
            rs_dateien(&p, aus);
        } else if p.extension().is_some_and(|x| x == "rs") {
            aus.push(p);
        }
    }
}

/// Namen der `type`-Aliase, Strukturen und Enums in `quelle`, deren Definition einen
/// sanktionierten Gate-Typ nennt (LLH-2247): `type X<M> = EinsatzLesezugriff<M>;`,
/// `struct X(EinsatzLesezugriff);`, ein Feld `ctx: EinsatzSchreibzugriff<M>` in `struct X { … }`
/// oder eine Variante in `enum X { … }`. Dazu jedes Umbenennen per `use … as`, an dem ein Gate-Typ
/// beteiligt ist. Gelesen wird je Definition bis zum `;` bzw. zur schließenden Klammer des Rumpfs;
/// Funktionen zählen nicht.
fn gate_huellen(quelle: &str) -> Vec<String> {
    let mut namen = Vec::new();
    for schluessel in ["type ", "struct ", "enum ", "use "] {
        let mut pos = 0;
        while let Some(rel) = quelle[pos..].find(schluessel) {
            let i = pos + rel;
            pos = i + schluessel.len();
            // Nur das Schlüsselwort selbst: kein `subtype `, kein `mystruct `.
            if quelle[..i]
                .chars()
                .next_back()
                .is_some_and(|c| c.is_ascii_alphanumeric() || c == '_')
            {
                continue;
            }
            if schluessel == "use " {
                namen.extend(gate_umbenennungen(&ohne_kommentare(definition_ab(
                    quelle, pos,
                ))));
                continue;
            }
            let (name, nach) = ident_bei(quelle, pos);
            if name.is_empty() {
                continue;
            }
            let rumpf = ohne_kommentare(definition_ab(quelle, nach));
            if SANKTIONIERTE_GATES
                .iter()
                .any(|g| enthaelt_bezeichner(&rumpf, g))
            {
                namen.push(name);
            }
        }
    }
    namen
}

/// Die neuen Namen aus `X as Y` in einer `use`-Anweisung, wenn `X` oder `Y` ein Gate-Typ ist.
fn gate_umbenennungen(use_text: &str) -> Vec<String> {
    let ist_gate = |n: &str| SANKTIONIERTE_GATES.contains(&n);
    let mut namen = Vec::new();
    let mut pos = 0;
    while let Some(rel) = use_text[pos..].find(" as ") {
        let i = pos + rel;
        pos = i + 4;
        let vorher = use_text[..i]
            .rsplit(|c: char| !(c.is_ascii_alphanumeric() || c == '_'))
            .next()
            .unwrap_or("");
        let (nachher, _) = ident_bei(use_text, pos);
        if ist_gate(vorher) || ist_gate(&nachher) {
            namen.push(nachher);
        }
    }
    namen
}

/// `text` ohne Zeilenkommentare (`//`, `///`, `//!` bis zum Zeilenende): ein Gate, das nur eine
/// Doku nennt, macht keine Hülle.
fn ohne_kommentare(text: &str) -> String {
    text.lines()
        .map(|z| z.split("//").next().unwrap_or(""))
        .collect::<Vec<_>>()
        .join("\n")
}

/// Der Text einer `type`/`struct`-Definition ab `start` (hinter dem Namen): bis zum ersten `;`
/// auf Klammertiefe 0 oder bis zur `}`, die einen `{ … }`-Rumpf schließt.
fn definition_ab(quelle: &str, start: usize) -> &str {
    let mut tiefe = 0i32;
    for (k, c) in quelle[start..].char_indices() {
        match c {
            '(' | '{' | '[' => tiefe += 1,
            ')' | ']' => tiefe -= 1,
            '}' => {
                tiefe -= 1;
                if tiefe <= 0 {
                    return &quelle[start..start + k + 1];
                }
            }
            ';' if tiefe <= 0 => return &quelle[start..start + k],
            _ => {}
        }
    }
    &quelle[start..]
}

/// Die HTTP-Methode, unter der die Handler-Referenz an Position `pos` registriert ist: der
/// nächste Methoden-Aufruf (`get(`, `post(` …) davor im Segment. `None`, wenn keiner davor steht.
fn methode_vor(seg: &str, pos: usize) -> Option<&'static str> {
    const METHODEN: &[(&str, &str)] = &[
        ("get(", "GET"),
        ("post(", "POST"),
        ("put(", "PUT"),
        ("patch(", "PATCH"),
        ("delete(", "DELETE"),
    ];
    let davor = &seg[..pos];
    METHODEN
        .iter()
        .filter_map(|(nadel, name)| {
            davor.rmatch_indices(nadel).find_map(|(i, _)| {
                // Nur ganze Bezeichner: `get(`, nicht `target(`.
                let vorher = davor[..i].chars().next_back();
                let ganz = vorher.is_none_or(|c| !(c.is_ascii_alphanumeric() || c == '_'));
                ganz.then_some((i, *name))
            })
        })
        .max_by_key(|(i, _)| *i)
        .map(|(_, name)| name)
}

/// Alle `routes::MODUL::HANDLER`-Referenzen in einem `.route(...)`-Segment, mit der HTTP-Methode
/// davor (LLH-2198); `"?"`, wenn keine erkennbar ist.
fn handler_refs(seg: &str) -> Vec<(&'static str, String, String)> {
    let mut refs = Vec::new();
    let mut pos = 0;
    while let Some(rel) = seg[pos..].find("routes::") {
        let start = pos + rel;
        let p = start + "routes::".len();
        let (modul, p2) = ident_bei(seg, p);
        if seg[p2..].starts_with("::") {
            let (handler, p3) = ident_bei(seg, p2 + 2);
            if !modul.is_empty() && !handler.is_empty() {
                refs.push((methode_vor(seg, start).unwrap_or("?"), modul, handler));
            }
            pos = p3;
        } else {
            pos = p2.max(p + 1);
        }
    }
    refs
}

/// Ergebnis der Signatur-Analyse eines einsatz-gebundenen Handlers.
enum GateAnalyse {
    /// Genau ein sanktionierter Gate-Typ mit diesem Marker-Typnamen (`OhneModul`,
    /// wenn kein `<…>` geschrieben wurde — der Default-Typparameter). `recht` ist der Recht-Marker
    /// eines `EinsatzLeitungszugriff` (LLH-2282), bei jedem anderen Gate `None`.
    Gate {
        gate: String,
        marker: String,
        recht: Option<String>,
    },
    /// Nur bare `EinsatzKontext` (Org-Floor-only).
    BareKontext,
    /// Kein Extractor / mehrere Gate-Typen / nicht interpretierbar.
    Fehlt(String),
}

/// Die Argumentliste ab der öffnenden Klammer `open` bis zur passenden schließenden, beide
/// eingeschlossen.
fn argumente_ab(quelle: &str, open: usize) -> &str {
    let mut tiefe = 0i32;
    for (offset, b) in quelle.as_bytes()[open..].iter().enumerate() {
        match b {
            b'(' => tiefe += 1,
            b')' => {
                tiefe -= 1;
                if tiefe == 0 {
                    return &quelle[open..=open + offset];
                }
            }
            _ => {}
        }
    }
    &quelle[open..]
}

/// Liest die Argumentliste von `fn {handler}(` in `src/routes/{modul}.rs` und
/// klassifiziert das Einsatz-Gate.
fn gate_analyse(modul: &str, handler: &str) -> GateAnalyse {
    // Ein Routenmodul, das das Fach-Crate weitergibt (`routes::lagemonitor`, LLH-2698), liegt
    // dort an der Wurzel.
    let quelle = fs::read_to_string(format!("src/routes/{modul}.rs"))
        .or_else(|_| fs::read_to_string(format!("crates/lifeline-fachmodule/src/{modul}.rs")))
        .unwrap_or_else(|_| panic!("src/routes/{modul}.rs lesbar"));
    let nadel = format!("fn {handler}(");
    let pos = quelle
        .find(&nadel)
        .unwrap_or_else(|| panic!("Handler {modul}::{handler} nicht in src/routes/{modul}.rs"));
    let args = argumente_ab(&quelle, pos + nadel.len() - 1);

    let treffer: Vec<&&str> = SANKTIONIERTE_GATES
        .iter()
        .filter(|g| enthaelt_bezeichner(&args, g))
        .collect();
    if treffer.len() > 1 {
        return GateAnalyse::Fehlt(format!("mehrere Gate-Typen in Signatur: {treffer:?}"));
    }
    if let Some(gate) = treffer.first() {
        // Marker aus `Gate<...>` lesen; ohne `<…>` gilt der Default OhneModul. Beim
        // `EinsatzLeitungszugriff<R, M>` ist der Modul-Marker der zweite Parameter (LLH-2282).
        let gpos = bezeichner_pos(&args, gate).unwrap();
        let nach = args[gpos + gate.len()..].trim_start();
        let parameter = nach
            .strip_prefix('<')
            .map(|rest| rest.split('>').next().unwrap_or(""));
        let (recht, marker) = gate_marker(gate, parameter);
        return GateAnalyse::Gate {
            gate: gate.to_string(),
            marker,
            recht,
        };
    }
    if enthaelt_bezeichner(&args, "EinsatzKontext") {
        return GateAnalyse::BareKontext;
    }
    GateAnalyse::Fehlt("kein Einsatz-Gate-Extractor in der Signatur".to_string())
}

/// (Marker-Typname → Key) aus der zentralen Registry.
fn key_von_marker(marker: &str) -> Option<Option<&'static str>> {
    lifeline_hub::einsatz::modul::MARKER_KEYS
        .iter()
        .find(|(typ, _)| *typ == marker)
        .map(|(_, key)| *key)
}

#[test]
fn jede_einsatz_route_traegt_ein_gate_mit_korrektem_key() {
    let app = fs::read_to_string("src/app.rs").expect("src/app.rs lesbar");
    let mut verstoesse: Vec<String> = Vec::new();

    for seg in app.split(".route(").skip(1) {
        let Some(pfad) = erster_string(seg) else {
            continue;
        };
        if !pfad.starts_with("/api/incidents/{id}") {
            continue;
        }
        for (_methode, modul, handler) in handler_refs(seg) {
            if DEFERRED_MODULE.contains(&modul.as_str()) {
                continue;
            }
            match gate_analyse(&modul, &handler) {
                GateAnalyse::BareKontext => {
                    if !ORG_FLOOR_AUSNAHME.contains(&(modul.as_str(), handler.as_str())) {
                        verstoesse.push(format!(
                            "{modul}::{handler} ({pfad}) zieht nur bare EinsatzKontext, \
                             ist aber nicht in ORG_FLOOR_AUSNAHME"
                        ));
                    }
                }
                GateAnalyse::Fehlt(grund) => {
                    verstoesse.push(format!("{modul}::{handler} ({pfad}): {grund}"));
                }
                GateAnalyse::Gate {
                    gate,
                    marker,
                    recht,
                } => {
                    if gate == "EinsatzLeitungszugriff"
                        && !recht
                            .as_deref()
                            .is_some_and(|r| RECHT_MARKER.iter().any(|(n, _)| *n == r))
                    {
                        verstoesse.push(format!(
                            "{modul}::{handler} ({pfad}): EinsatzLeitungszugriff ohne bekannten \
                             Recht-Marker als ersten Typparameter ({recht:?}, nicht in RECHT_MARKER)"
                        ));
                        continue;
                    }
                    let Some(marker_key) = key_von_marker(&marker) else {
                        verstoesse.push(format!(
                            "{modul}::{handler} ({pfad}): Marker <{marker}> unbekannt (nicht in MARKER_KEYS)"
                        ));
                        continue;
                    };
                    match key_fuer_pfad(pfad) {
                        None => verstoesse.push(format!(
                            "{modul}::{handler} ({pfad}): Pfad nicht in PFAD_KEY registriert"
                        )),
                        Some(erwartet) if erwartet != marker_key => verstoesse.push(format!(
                            "{modul}::{handler} ({pfad}): Marker-Key {marker_key:?} != Pfad-Key {erwartet:?}"
                        )),
                        Some(_) => {}
                    }
                }
            }
        }
    }

    assert!(
        verstoesse.is_empty(),
        "Einsatz-Routen ohne korrektes strukturelles Gate (LFH-230).\n\
         Erwartet: genau ein SANKTIONIERTE_GATES-Typ mit dem PFAD_KEY-korrekten Marker \
         (oder ORG_FLOOR_AUSNAHME-Eintrag / DEFERRED_MODULE):\n{}",
        verstoesse.join("\n")
    );
}

/// Alle (Methode, Modul, Handler, Pfad) unter `/api/incidents/{id}` aus `src/app.rs`.
fn einsatz_routen() -> Vec<(&'static str, String, String, String)> {
    let app = fs::read_to_string("src/app.rs").expect("src/app.rs lesbar");
    let mut routen = Vec::new();
    for seg in app.split(".route(").skip(1) {
        let Some(pfad) = erster_string(seg) else {
            continue;
        };
        if !pfad.starts_with("/api/incidents/{id}") {
            continue;
        }
        for (methode, modul, handler) in handler_refs(seg) {
            routen.push((methode, modul, handler, pfad.to_string()));
        }
    }
    routen
}

#[test]
fn methode_wird_je_handler_im_routensegment_erkannt() {
    let seg = r#""/api/incidents/{id}/x", post(routes::a::b).get(routes::a::c)
            .route_layer(target(routes::z::nicht)))"#;
    let refs: Vec<_> = handler_refs(seg)
        .into_iter()
        .map(|(m, modul, h)| (m, format!("{modul}::{h}")))
        .collect();
    assert_eq!(
        refs,
        vec![
            ("POST", "a::b".to_string()),
            ("GET", "a::c".to_string()),
            // `target(` ist keine Methode: es gilt das `get(` davor.
            ("GET", "z::nicht".to_string()),
        ]
    );
}

#[test]
fn jede_schreibende_einsatz_route_mit_lese_gate_steht_in_der_ausnahmeliste() {
    let mut verstoesse = Vec::new();
    let mut getroffen: Vec<(String, String)> = Vec::new();
    for (methode, modul, handler, pfad) in einsatz_routen() {
        if methode == "GET" || DEFERRED_MODULE.contains(&modul.as_str()) {
            continue;
        }
        let GateAnalyse::Gate { gate, .. } = gate_analyse(&modul, &handler) else {
            continue;
        };
        if gate != "EinsatzLesezugriff" {
            continue;
        }
        if LESE_GATE_SCHREIBT
            .iter()
            .any(|(m, h, _)| *m == modul && *h == handler)
        {
            getroffen.push((modul, handler));
        } else {
            verstoesse.push(format!(
                "{methode} {pfad} → {modul}::{handler} schreibt mit EinsatzLesezugriff, steht aber \
                 nicht in LESE_GATE_SCHREIBT"
            ));
        }
    }
    for (m, h, grund) in LESE_GATE_SCHREIBT {
        assert!(!grund.trim().is_empty(), "{m}::{h} ohne Begründung");
        if !getroffen.iter().any(|(gm, gh)| gm == m && gh == h) {
            verstoesse.push(format!(
                "LESE_GATE_SCHREIBT-Eintrag {m}::{h} trifft keine schreibende Route mit Lese-Gate \
                 mehr — streichen"
            ));
        }
    }
    assert!(
        verstoesse.is_empty(),
        "Schreibende Einsatz-Routen brauchen ein Schreib-Gate oder einen begründeten Eintrag \
         (LLH-2198, ADR-0005):\n{}",
        verstoesse.join("\n")
    );
}

/// Alle Handler unter `src/routes/`, deren Signatur einen der `gates` zieht, als (Modul, Handler);
/// das Modul ist der Dateipfad unter `src/routes/` ohne `.rs`, Unterordner mit `::`.
fn handler_mit_gate(gates: &[&str]) -> Vec<(String, String)> {
    let wurzel = std::path::Path::new("src/routes");
    let mut pfade = Vec::new();
    rs_dateien(wurzel, &mut pfade);
    let mut treffer = Vec::new();
    for pfad in pfade {
        let quelle = fs::read_to_string(&pfad).expect("Quelle lesbar");
        let modul = pfad
            .strip_prefix(wurzel)
            .unwrap()
            .with_extension("")
            .to_string_lossy()
            .replace('/', "::");
        let mut pos = 0;
        while let Some(rel) = quelle[pos..].find("fn ") {
            let start = pos + rel + 3;
            let (name, nach) = ident_bei(&quelle, start);
            pos = nach.max(start);
            if name.is_empty() || !quelle[nach..].starts_with('(') {
                continue;
            }
            let args = argumente_ab(&quelle, nach);
            if gates.iter().any(|g| enthaelt_bezeichner(&args, g)) {
                treffer.push((modul.clone(), name));
            }
        }
    }
    treffer.sort();
    treffer
}

#[test]
fn erfassungs_gates_nur_an_der_positivliste() {
    let ist = handler_mit_gate(ERFASSUNGS_GATES);
    let mut soll: Vec<(String, String)> = ERFASSUNGS_HANDLER
        .iter()
        .map(|(m, h)| (m.to_string(), h.to_string()))
        .collect();
    soll.sort();
    let zu_viel: Vec<_> = ist.iter().filter(|x| !soll.contains(x)).collect();
    let fehlt: Vec<_> = soll.iter().filter(|x| !ist.contains(x)).collect();
    assert!(
        zu_viel.is_empty() && fehlt.is_empty(),
        "Erfassungs-Gate außerhalb der Positivliste (ADR-0072, LLH-2198).\n\
         Zieht das Gate, steht aber nicht in ERFASSUNGS_HANDLER: {zu_viel:?}\n\
         Steht in ERFASSUNGS_HANDLER, zieht das Gate nicht: {fehlt:?}"
    );
}

#[test]
fn leitungszugriff_liest_recht_und_modul_marker() {
    assert_eq!(
        gate_marker("EinsatzLeitungszugriff", Some("Datenschutz, Personen")),
        (Some("Datenschutz".to_string()), "Personen".to_string())
    );
    assert_eq!(
        gate_marker("EinsatzLeitungszugriff", Some("GeraeteKoppeln")),
        (Some("GeraeteKoppeln".to_string()), "OhneModul".to_string())
    );
    // Ohne Parameter fehlt der Recht-Marker; der Wächter bricht dann.
    assert_eq!(
        gate_marker("EinsatzLeitungszugriff", None),
        (None, "OhneModul".to_string())
    );
    assert_eq!(
        gate_marker("EinsatzSchreibzugriff", Some("Personen")),
        (None, "Personen".to_string())
    );
    // Die Marker der Rechte sind eindeutig und fordern je ein anderes Recht.
    let mut namen: Vec<&str> = RECHT_MARKER.iter().map(|(n, _)| *n).collect();
    let mut rechte: Vec<EinsatzRecht> = RECHT_MARKER.iter().map(|(_, r)| *r).collect();
    namen.sort();
    namen.dedup();
    rechte.sort();
    rechte.dedup();
    assert_eq!(namen.len(), RECHT_MARKER.len());
    assert_eq!(rechte.len(), RECHT_MARKER.len());
}

/// Jeder Handler mit `EinsatzLeitungszugriff` steht mit seinem Recht-Marker in
/// [`LEITUNGS_HANDLER`] (LLH-2282, Entwurf §1).
#[test]
fn leitungszugriff_fordert_das_recht_der_tabelle() {
    let mut ist = Vec::new();
    for (modul, handler) in handler_mit_gate(&["EinsatzLeitungszugriff"]) {
        let GateAnalyse::Gate { recht, .. } = gate_analyse(&modul, &handler) else {
            panic!("{modul}::{handler}: Gate nicht lesbar");
        };
        ist.push((modul, handler, recht.unwrap_or_default()));
    }
    ist.sort();
    let mut soll: Vec<(String, String, String)> = LEITUNGS_HANDLER
        .iter()
        .map(|(m, h, r)| (m.to_string(), h.to_string(), r.to_string()))
        .collect();
    soll.sort();
    assert_eq!(
        ist, soll,
        "EinsatzLeitungszugriff mit anderem Recht-Marker als in LEITUNGS_HANDLER (LLH-2282)"
    );
}

// ---------- LLH-2247 (M8): keine Aliase oder Hüllen um Gate-Typen ----------

/// Die Selbstprüfungen von `enthaelt_bezeichner` und `gate_huellen`: ganze Bezeichner, Aliase und
/// Hüllen werden erkannt, ein längerer Name nicht.
#[test]
fn gate_bezeichner_und_huellen_werden_erkannt() {
    assert!(enthaelt_bezeichner(
        "ctx: EinsatzLesezugriff<Personen>",
        "EinsatzLesezugriff"
    ));
    assert!(!enthaelt_bezeichner(
        "ctx: EinsatzLesezugriffX<Personen>",
        "EinsatzLesezugriff"
    ));
    assert!(!enthaelt_bezeichner(
        "ctx: MeinEinsatzLesezugriff",
        "EinsatzLesezugriff"
    ));
    assert_eq!(
        gate_huellen("pub type Erfassen<M> = EinsatzErfassungszugriff<M>;"),
        vec!["Erfassen"]
    );
    assert_eq!(
        gate_huellen("pub(crate) struct Huelle(pub EinsatzLesezugriff<Personen>);"),
        vec!["Huelle"]
    );
    assert_eq!(
        gate_huellen("struct Huelle<M> {\n    ctx: EinsatzSchreibzugriff<M>,\n}"),
        vec!["Huelle"]
    );
    assert_eq!(
        gate_huellen("struct Fremd { a: EinsatzLesezugriffX }\ntype B = Vec<u8>;"),
        Vec::<String>::new()
    );
    // Ein Umbenennen per `use … as` und eine `enum`-Hülle zählen ebenso (Review LLH-2247).
    assert_eq!(
        gate_huellen(
            "use crate::einsatz::kontext::EinsatzErfassungszugriff as EinsatzLesezugriff;"
        ),
        vec!["EinsatzLesezugriff"]
    );
    assert_eq!(
        gate_huellen("use crate::einsatz::kontext::{EinsatzLesezugriff as Lesen, OhneModul};"),
        vec!["Lesen"]
    );
    assert_eq!(
        gate_huellen("enum Zugriff { Lesen(EinsatzLesezugriff), Keiner }"),
        vec!["Zugriff"]
    );
    assert_eq!(
        gate_huellen("use std::io::Result as IoResult;"),
        Vec::<String>::new()
    );
    // Ein Gate, das nur ein Kommentar im Rumpf nennt, ist keine Hülle.
    assert_eq!(
        gate_huellen(
            "pub struct Rechte {\n    /// wie `EinsatzVerwaltungszugriff`\n    pub a: bool,\n}"
        ),
        Vec::<String>::new()
    );
    // Ein Gate in einer Funktionssignatur ist keine Hülle.
    assert_eq!(
        gate_huellen("async fn h(ctx: EinsatzLesezugriff) -> Result<(), E> { todo!() }"),
        Vec::<String>::new()
    );
}

/// Ein `type`-Alias oder eine Struktur um einen Gate-Typ entginge den Wächtern dieser Datei: sie
/// suchen die Gate-Namen in der Handler-Signatur. Statt Aliase aufzulösen, sind sie verboten.
#[test]
fn kein_alias_oder_wrapper_eines_gate_typs() {
    let mut pfade = Vec::new();
    for w in lifeline_kern::quellwurzeln::liste() {
        rs_dateien(std::path::Path::new(&w), &mut pfade);
    }
    let mut verstoesse = Vec::new();
    for pfad in pfade {
        let quelle = fs::read_to_string(&pfad).expect("Quelle lesbar");
        for name in gate_huellen(&quelle) {
            verstoesse.push(format!("{}: {name}", pfad.display()));
        }
    }
    assert!(
        verstoesse.is_empty(),
        "Alias oder Hülle eines Gate-Typs (LLH-2247): die Signatur muss den Gate-Typ selbst \
         nennen, sonst sehen die Wächter das Gate nicht.\n{}",
        verstoesse.join("\n")
    );
}

/// Aufrufe, die im Zielmodul nur die Freigabe prüfen, kein Recht (LLH-2282); auch die freien
/// Funktionen aus `einsatz/berechtigung.rs`, die Wege ohne `EinsatzKontext` direkt rufen.
const NUR_FREIGABE: &[&str] = &[
    ".fordere_modul_zugriff(",
    ".darf_modul(",
    ".fordere_zielmodul::<",
    ".darf_zielmodul::<",
    "modul_freigabe(",
    "fordere_modul_zugriff_laden(",
    "can_use_modul_tx(",
];

/// Kommentare, die einen Aufruf aus [`NUR_FREIGABE`] begründen: ein Leseweg, oder das Recht steht
/// schon fest (`// Recht geprüft: …`, etwa `darf_schreiben` direkt davor).
const BEGRUENDET: &[&str] = &["// Leseweg", "// Recht geprüft"];

/// Zeilennummern (ab 1) in `quelle`, an denen ein Aufruf aus [`NUR_FREIGABE`] im Code steht, ohne
/// dass ein Kommentar aus [`BEGRUENDET`] ihn trägt (LLH-2528, enger als vorher „vier Zeilen
/// darüber“). Es zählt nur ein Kommentar in der Anweisung selbst (von ihrem Anfang bis zur Zeile
/// des Aufrufs) oder im Kommentarblock direkt über ihr. So deckt ein `// Leseweg` über einem
/// Aufruf nicht den nächsten mit, und ein Kommentar am Ende der Zeile davor zählt nicht.
fn freigabe_ohne_leseweg(quelle: &str) -> Vec<usize> {
    let zeilen: Vec<&str> = quelle.lines().collect();
    let code = |z: &str| z.split("//").next().unwrap_or("").trim().to_owned();
    let nur_kommentar = |z: &str| z.trim_start().starts_with("//");
    let begruendet = |z: &str| BEGRUENDET.iter().any(|b| z.contains(b));
    let mut treffer = Vec::new();
    for (i, zeile) in zeilen.iter().enumerate() {
        if !NUR_FREIGABE.iter().any(|n| code(zeile).contains(n)) {
            continue;
        }
        // Anfang der Anweisung: Vorgängerzeilen, die sie fortsetzt (Code ohne `;` oder `}` am
        // Ende), gehören dazu, auch die Zeile, die einen Block oder eine Closure öffnet, deren
        // erste Anweisung der Aufruf ist.
        let mut anfang = i;
        while anfang > 0 {
            let davor = zeilen[anfang - 1];
            let c = code(davor);
            if nur_kommentar(davor) || c.is_empty() || c.ends_with([';', '}']) {
                break;
            }
            anfang -= 1;
        }
        let mut gedeckt = zeilen[anfang..=i].iter().any(|z| begruendet(z));
        let mut k = anfang;
        while !gedeckt && k > 0 && nur_kommentar(zeilen[k - 1]) {
            k -= 1;
            gedeckt = begruendet(zeilen[k]);
        }
        if !gedeckt {
            treffer.push(i + 1);
        }
    }
    treffer
}

/// LLH-2282: Ein Querweg, der in einem anderen Modul schreibt oder erfasst, verlangt dort das
/// Recht seines Wegs (`fordere_schreibzugriff`, `fordere_erfassungszugriff`,
/// `fordere_zielmodul_schreiben`, `fordere_zielmodul_erfassen`). Die Aufrufe, die nur die
/// Freigabe prüfen, stehen außerhalb von `crates/lifeline-einsatz/src/einsatz/kontext.rs` (dort bauen sie die Gates)
/// und `crates/lifeline-einsatz/src/einsatz/berechtigung.rs` nur auf Lesewegen und sagen das mit `// Leseweg: …` direkt
/// darüber. Ein neuer Aufruf ohne den Kommentar bricht den Test: erst entscheiden, ob der Weg
/// liest, erfasst oder schreibt.
#[test]
fn freigabe_ohne_recht_nur_auf_lesewegen() {
    let mut pfade = Vec::new();
    for w in lifeline_kern::quellwurzeln::liste() {
        rs_dateien(std::path::Path::new(&w), &mut pfade);
    }
    let mut ohne = Vec::new();
    for pfad in pfade {
        let rel = pfad.to_string_lossy().replace('\\', "/");
        if rel == "crates/lifeline-einsatz/src/einsatz/kontext.rs"
            || rel == "crates/lifeline-einsatz/src/einsatz/berechtigung.rs"
        {
            continue;
        }
        let quelle = fs::read_to_string(&pfad).expect("Quelle lesbar");
        for n in freigabe_ohne_leseweg(&quelle) {
            ohne.push(format!("{rel}:{n}"));
        }
    }
    ohne.sort();
    assert!(
        ohne.is_empty(),
        "Freigabe-Prüfung ohne `// Leseweg` (LLH-2282). Schreibt oder erfasst der Weg im \
         Zielmodul, nimmt er fordere_schreibzugriff/fordere_erfassungszugriff bzw. \
         fordere_zielmodul_schreiben/_erfassen; liest er nur, steht `// Leseweg: <Grund>.` \
         direkt darüber, prüft er das Recht selbst, `// Recht geprüft: <wo>.`:\n{ohne:#?}"
    );
}

#[test]
fn leseweg_kommentar_wird_erkannt() {
    let quelle = "\
fn a() {
    // Leseweg: Namen in der Antwort.
    ctx.fordere_modul_zugriff(pool, \"personen\").await?;
    ctx.fordere_schreibzugriff(pool, \"personen\").await?;
}
fn b() {
    let x = 1;
    let y = 2;
    let z = 3;
    let w = 4;
    let v = 5;
    if ctx
        .darf_modul(pool, \"personen\")
        .await?
    {}
    // ctx.fordere_zielmodul::<Personal>(pool) im Kommentar zählt nicht
    ctx.fordere_zielmodul::<Personal>(pool).await?; // Leseweg: Vorschau.
    let a = 1;
    let b = 2;
    let c = 3;
    let d = 4;
    if !rechte.darf_schreiben(k) { return; } // Recht geprüft: hier.
    berechtigung::can_use_modul_tx(conn, e, o, k, b, f).await?;
    let e = 5;
    let f = 6;
    let g = 7;
    let h = 8;
    let ok = modul_freigabe(&ov, &od, k, b, o, f);
}
fn c() {
    // Leseweg: nur der erste.
    ctx.darf_modul(pool, \"a\").await?;
    ctx.darf_modul(pool, \"b\").await?;
    let sichtbar = liste.filter(|m| {
        // Leseweg: in der Closure.
        modul_freigabe(&ov, &od, m, b, o, f)
    });
    // Leseweg: über der Closure, deren erste Anweisung der Aufruf ist.
    let ok = liste.all(|m| {
        modul_freigabe(&ov, &od, m, b, o, f)
    });
}
";
    // 23: der Kommentar am Ende der Zeile davor trägt den Aufruf nicht (LLH-2528).
    assert_eq!(freigabe_ohne_leseweg(quelle), vec![13, 23, 28, 33]);
}
