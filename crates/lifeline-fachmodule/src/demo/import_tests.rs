//! Repo-Tests des Imports `importieren_tx` (LFH-690, design.md D5, D6, D8, D9) gegen die voll
//! migrierte DB. Die HTTP-Route kommt in Block 5; bis dahin laufen die Prüfungen aus dem Brief
//! hier über `importieren_tx`, wie der Aufrufer sie fährt: in `write_retry!`.
//!
//! Der Importzeitpunkt ist fest ([`JETZT`]), damit Schrittzeiten als Literale vergleichbar sind.

use std::collections::BTreeMap;

use chrono::NaiveDateTime;
use sqlx::SqlitePool;

use super::entfernen::entfernen_tx;
use super::import::{importieren_tx, ImportErgebnis};
use super::szenario::{self, EtbArt, Vorgang, DREHBUCH};
use super::test_hilfen::{
    admin_anlegen, anzahl, einsatz_anlegen, kataloge_seeden, org_anlegen, zeilen,
};
use super::{DemoBericht, DemoBerichtZeile, DemoLage, DemoStammdatenArt, DemoVorgang};
use crate::error::AppError;

// ---------------------------------------------------------------------------------------------
// Aufbau
// ---------------------------------------------------------------------------------------------

const JETZT: &str = "2026-09-25 12:00:00";
fn jetzt() -> NaiveDateTime {
    crate::zeit::parse(JETZT).unwrap()
}

fn zeit_vor(min: i64) -> String {
    crate::zeit::formatiere(jetzt() - chrono::Duration::minutes(min))
}

struct Org {
    org: i64,
    admin: i64,
}

/// Org mit den Katalogen des Bootstraps und einem System-Admin, ohne Import.
async fn org_mit_admin(pool: &SqlitePool, org_id: i64) -> Org {
    org_anlegen(pool, org_id).await;
    kataloge_seeden(pool, org_id).await;
    let admin = admin_anlegen(pool, org_id).await;
    Org { org: org_id, admin }
}

/// Der Import so, wie die Route ihn fahren wird: eine `write_retry!`-Transaktion.
async fn importieren(
    pool: &SqlitePool,
    org: &Org,
    jetzt: NaiveDateTime,
) -> Result<ImportErgebnis, AppError> {
    crate::write_retry!(pool, |conn| {
        importieren_tx(conn, org.org, org.admin, DemoLage::Starkregen, jetzt).await
    })
}

/// Zeilenbild aller Tabellen, die ein Import beschreibt, instanzweit. `1 = ?` bindet den
/// einen Parameter, den `zeilen` verlangt.
async fn bild(pool: &SqlitePool) -> Vec<(&'static str, Vec<String>)> {
    let mut bild = Vec::new();
    for tabelle in [
        "einsatz",
        "einsatz_mitgliedschaft",
        "demo_import",
        "demo_herkunft",
        "fahrzeug",
        "personal",
        "personal_qualifikation",
        "material",
        "etb_eintrag",
        "einsatzabschnitt",
        "einsatz_einheit",
        "einsatz_fahrzeug",
        "einsatz_personal",
        "einsatz_fuehrungsstelle",
        "benutzer",
        // Block 4.3: die Module des vollständigen Drehbuchs.
        "einsatz_person",
        "person_sichtung",
        "person_uhs_belegung",
        "uhs",
        "uhs_platz",
        "bereitstellungsraum",
        "evakuierungsbezirk",
        "evakuierung_stand",
        "betreuungsstelle",
        "betreuungsstelle_belegung",
        "lage_zone",
        "gefahrengebiet",
        "gefahr_bewertung",
        "meldung",
        "auftrag",
        "auftrag_empfaenger",
        "etb_eintrag_einheit",
        "kommunikation_status",
        "befehl",
        "lagebericht",
        "erinnerung",
    ] {
        bild.push((tabelle, zeilen(pool, tabelle, "1 = ?", 1).await));
    }
    bild
}

/// ETB des Einsatzes nach `lfd_nr`: (lfd_nr, typ, inhalt, ereigniszeit, received_at).
async fn etb(pool: &SqlitePool, einsatz_id: i64) -> Vec<(i64, String, String, String, String)> {
    sqlx::query_as(
        "SELECT lfd_nr, typ, inhalt, ereigniszeit, received_at FROM etb_eintrag \
         WHERE einsatz_id = ? ORDER BY lfd_nr",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await
    .unwrap()
}

fn erwarte_status(ergebnis: Result<ImportErgebnis, AppError>, status: u16, enthaelt: &str) {
    match ergebnis {
        Err(e) => {
            assert_eq!(e.status().as_u16(), status, "{e:?}");
            assert!(
                e.to_string().contains(enthaelt),
                "Meldung „{e}“ nennt nicht „{enthaelt}“"
            );
        }
        Ok(erg) => panic!("erwartet {status}, bekommen Ok({erg:?})"),
    }
}

/// Die ETB-Einträge, die das Drehbuch erzeugen muss, in Zeitfolge: (typ, inhalt, Schrittzeit).
/// Nachgerechnet aus den Daten und den Katalog-Startlisten, mit denselben Textfunktionen wie
/// Handler und Import; die Zahl und einzelne Wortlaute pinnt der Test daneben als Literal.
fn erwartete_etb() -> Vec<(String, String, String)> {
    let funkruf = |schluessel: &str| {
        szenario::FAHRZEUGE
            .iter()
            .find(|f| f.schluessel == schluessel)
            .unwrap()
            .funkrufname
    };
    let fms_label = |anker: i64| {
        crate::fahrzeug::STATUS_STARTLISTE
            .iter()
            .find(|(_, _, a, _)| *a == anker)
            .unwrap()
            .0
    };
    let erster_gebunden = crate::fahrzeug::STATUS_STARTLISTE
        .iter()
        .filter(|(_, k, _, _)| *k == crate::katalog::KATEGORIE_GEBUNDEN)
        .min_by_key(|(_, _, _, sortier)| *sortier)
        .unwrap()
        .0;
    // Mitgebrachte Qualifikationen (ADR-0174) hängt der Import in ihrer Reihenfolge hinten an,
    // je 10 hinter der bisher höchsten Sortierung.
    let quali_sortier = |label: &str| {
        let start = crate::personal::QUALIFIKATION_STARTLISTE;
        start
            .iter()
            .find(|(l, _)| *l == label)
            .map(|(_, sortier)| *sortier)
            .unwrap_or_else(|| {
                let hoechste = start.iter().map(|(_, sortier)| *sortier).max().unwrap();
                let i = szenario::STARKREGEN
                    .qualifikationen
                    .iter()
                    .position(|q| q.label == label)
                    .unwrap_or_else(|| {
                        panic!("Qualifikation {label} weder Start noch mitgebracht")
                    });
                hoechste + 10 * (i as i64 + 1)
            })
    };

    let personal_name = |schluessel: &str| {
        szenario::PERSONAL
            .iter()
            .find(|p| p.schluessel == schluessel)
            .unwrap()
            .name
    };
    // Befehl und Lagebericht: Skelett der Vorlage, befüllt aus dem Szenario.
    let befuellt = |schluessel: &[&str], d: &szenario::DokumentVorlage| -> Vec<(String, String)> {
        schluessel
            .iter()
            .map(|k| {
                let text = d
                    .abschnitte
                    .iter()
                    .find(|(s, _)| s == k)
                    .map(|(_, t)| t.to_string())
                    .unwrap_or_default();
                (k.to_string(), text)
            })
            .collect()
    };

    let material_name = |schluessel: &str| {
        szenario::MATERIAL
            .iter()
            .find(|m| m.schluessel == schluessel)
            .unwrap()
            .bezeichnung
    };

    let mut einheiten = BTreeMap::new();
    let mut status: BTreeMap<&str, &str> = BTreeMap::new();
    let mut material_status = BTreeMap::new();
    let mut uhs = BTreeMap::new();
    let mut registrier_nr = 0;
    // Bezirk: (Bezeichnung, Plangröße, letzter Stand); Stelle: (Bezeichnung, Kapazität,
    // letzte Belegung).
    let mut bezirke: BTreeMap<&str, (&str, i64, Option<i64>)> = BTreeMap::new();
    let mut stellen: BTreeMap<&str, (&str, i64, Option<i64>)> = BTreeMap::new();
    // Module (LLH-2496): Nachforderung → Kurztext, Schaden → Registriernummer, Einheit →
    // Handstatus, Einheit → Schichtlänge.
    let mut nachforderungen: BTreeMap<&str, String> = BTreeMap::new();
    let mut schaeden: BTreeMap<&str, i64> = BTreeMap::new();
    let mut tier_nr = 0;
    let mut handstatus: BTreeMap<&str, &str> = BTreeMap::new();
    let mut schichten: BTreeMap<&str, i64> = BTreeMap::new();
    let mut erwartet = Vec::new();
    for schritt in DREHBUCH {
        let zeit = zeit_vor(schritt.vor_min);
        let mut eintrag =
            |typ: &str, inhalt: String| erwartet.push((typ.to_string(), inhalt, zeit.clone()));
        match schritt.vorgang {
            Vorgang::PersonalZuEinheit { personal, einheit } => eintrag(
                "system",
                crate::einheit::etb_text_personal_zugeordnet(
                    einheiten[einheit],
                    personal_name(personal),
                ),
            ),
            Vorgang::Besatzung { fahrzeug, personal } => eintrag(
                "system",
                crate::fahrzeug::etb_text_besatzung_zugeordnet(
                    funkruf(fahrzeug),
                    &personal
                        .iter()
                        .map(|p| personal_name(p).to_string())
                        .collect::<Vec<_>>(),
                ),
            ),
            Vorgang::MaterialDisponieren { material, einheit } => {
                material_status.insert(material, crate::material::MaterialStatus::Einsatzbereit);
                eintrag(
                    "system",
                    crate::material::etb_text_disponiert(
                        material_name(material),
                        1,
                        Some(&format!("Einheit «{}»", einheiten[einheit])),
                    ),
                );
            }
            Vorgang::MaterialStatus {
                material,
                status: neu,
            } => {
                let alt = material_status[material];
                if alt != neu {
                    eintrag(
                        "system",
                        crate::material::etb_text_status_wechsel(material_name(material), alt, neu),
                    );
                }
                material_status.insert(material, neu);
            }
            Vorgang::Einsatzleiter { personal } => eintrag(
                "system",
                format!("Einsatzleitung übernommen: {}", personal_name(personal)),
            ),
            Vorgang::PersonalAnUhs { personal, uhs: u } => {
                let p = szenario::PERSONAL
                    .iter()
                    .find(|p| p.schluessel == personal)
                    .unwrap();
                let mut qualis = p.qualifikationen.to_vec();
                qualis.sort_by_key(|q| quali_sortier(q));
                let funktion = qualis.join(", ");
                eintrag(
                    "system",
                    crate::uhs::kraefte::etb_text_zugeordnet(
                        &crate::personal::etb_bezeichnung(p.name, Some(&funktion)),
                        uhs[u],
                    ),
                );
            }
            Vorgang::Gefahrengebiet(v) => {
                eintrag(
                    "system",
                    crate::lage_zone::etb_text("gefahrengebiet", Some(v.label), "eingerichtet"),
                );
                eintrag(
                    "system",
                    crate::gefahr::etb_text_bewertung(
                        v.gefahrentyp,
                        v.schutzobjekt,
                        Some(v.label),
                        0,
                        v.warnstufe,
                    ),
                );
            }
            Vorgang::Uhs(v) => {
                uhs.insert(v.schluessel, v.bezeichnung);
                eintrag(
                    "system",
                    crate::uhs::etb_text_status(v.bezeichnung, v.typ, "aktiv").unwrap(),
                );
            }
            Vorgang::Bereitstellungsraum(v) => eintrag(
                "system",
                crate::bereitstellungsraum::etb_text_status(v.bezeichnung, "aktiv").unwrap(),
            ),
            Vorgang::Person(v) => {
                registrier_nr += 1;
                eintrag("system", crate::person::etb_text_erfasst(registrier_nr));
                if let Some(k) = v.sichtung {
                    eintrag("system", crate::person::etb_text_sichtung(registrier_nr, k));
                }
                if let Some(u) = v.uhs {
                    eintrag(
                        "system",
                        crate::person::etb_text_uhs_aufnahme(registrier_nr, uhs[u]),
                    );
                }
            }
            // Die Starkregen-Lage erfasst keinen Verbleib; die Stadtfest-Lage prüft ihn eigens.
            Vorgang::Verbleib(_) => panic!("Verbleib im Starkregen-Drehbuch"),
            Vorgang::Bezirk(v) => {
                bezirke.insert(v.schluessel, (v.bezeichnung, v.plan_personen, None));
                eintrag(
                    "entscheidung",
                    crate::betreuung::etb_text::bezirk_angelegt(
                        v.bezeichnung,
                        v.plan_personen,
                        v.plan_erhebung,
                    ),
                );
            }
            Vorgang::Stand {
                bezirk,
                evakuiert,
                erhebung,
            } => {
                let (bez, plan, vorher) = bezirke[bezirk];
                eintrag(
                    "meldung",
                    crate::betreuung::etb_text::stand_gemeldet(
                        bez, evakuiert, erhebung, vorher, plan,
                    ),
                );
                bezirke.insert(bezirk, (bez, plan, Some(evakuiert)));
            }
            Vorgang::Stelle(v) => {
                stellen.insert(v.schluessel, (v.bezeichnung, v.kapazitaet, None));
                eintrag(
                    "system",
                    crate::betreuung::etb_text::stelle_angelegt(
                        v.bezeichnung,
                        v.art,
                        Some(v.kapazitaet),
                    ),
                );
            }
            Vorgang::StelleInBetrieb { stelle, .. } => eintrag(
                "system",
                crate::betreuung::etb_text::stelle_status(
                    stellen[stelle].0,
                    crate::betreuung::BetreuungsstelleStatus::InBetrieb,
                    crate::betreuung::BetreuungsstelleStatus::Vorbereitet,
                ),
            ),
            Vorgang::Belegung { stelle, belegt } => {
                let (bez, kap, vorher) = stellen[stelle];
                eintrag(
                    "meldung",
                    crate::betreuung::etb_text::belegung_gemeldet(bez, belegt, vorher, Some(kap)),
                );
                stellen.insert(stelle, (bez, kap, Some(belegt)));
            }
            // Eine Lagemeldung schreibt ihren ETB-Eintrag als Typ „Lage“ (Meldungseingang).
            Vorgang::Meldung(v) if v.meldungsart == crate::meldung::ART_LAGEMELDUNG => {
                eintrag("lage", v.inhalt.to_string())
            }
            Vorgang::Meldung(v) => eintrag("meldung", v.inhalt.to_string()),
            Vorgang::Auftrag(v) => eintrag("anordnung", v.text.to_string()),
            Vorgang::AuftragVollzug { meldung, .. } => eintrag("meldung", meldung.to_string()),
            Vorgang::Befehl(d) => {
                let v = crate::befehl::vorlage(d.vorlage).unwrap();
                let schluessel: Vec<&str> = v.abschnitte.iter().map(|a| a.schluessel).collect();
                let abschnitte: Vec<crate::befehl::Abschnitt> = befuellt(&schluessel, &d)
                    .into_iter()
                    .map(|(schluessel, text)| crate::befehl::Abschnitt { schluessel, text })
                    .collect();
                eintrag(
                    "anordnung",
                    crate::befehl::render_snapshot(
                        &crate::zeitdarstellung::Zeitstil::VORGABE,
                        v,
                        d.titel,
                        &zeit,
                        &abschnitte,
                    ),
                );
            }
            Vorgang::Lagebericht(d) => {
                let v = crate::lagebericht::vorlage(d.vorlage).unwrap();
                let schluessel: Vec<&str> = v.abschnitte.iter().map(|a| a.schluessel).collect();
                let abschnitte: Vec<crate::lagebericht::Abschnitt> = befuellt(&schluessel, &d)
                    .into_iter()
                    .map(|(schluessel, text)| crate::lagebericht::Abschnitt {
                        schluessel,
                        text,
                        uebernommen_at: None,
                        vorformuliert_at: None,
                    })
                    .collect();
                eintrag(
                    "lage",
                    crate::lagebericht::render_snapshot(
                        &crate::zeitdarstellung::Zeitstil::VORGABE,
                        v,
                        d.titel,
                        &zeit,
                        &abschnitte,
                    ),
                );
            }
            Vorgang::Erinnerung(_)
            | Vorgang::ErinnerungErledigt { .. }
            | Vorgang::LagebesprechungTermin { .. } => {}
            Vorgang::Abschnitt(v) => eintrag(
                "system",
                crate::einsatzabschnitt::etb_text_angelegt(v.name, v.lagezustand),
            ),
            Vorgang::Einheit(v) => {
                einheiten.insert(v.schluessel, v.name);
                eintrag("system", crate::einheit::etb_text_gebildet(v.name));
            }
            Vorgang::FahrzeugDisponieren { fahrzeug } => {
                status.insert(fahrzeug, erster_gebunden);
                eintrag(
                    "system",
                    crate::fahrzeug::etb_text_disponiert(funkruf(fahrzeug)),
                );
            }
            Vorgang::FahrzeugZuEinheit { fahrzeug, einheit } => eintrag(
                "system",
                crate::einheit::etb_text_fahrzeug_zugeordnet(einheiten[einheit], funkruf(fahrzeug)),
            ),
            Vorgang::FmsStatus { fahrzeug, fms } => {
                let alt = status[fahrzeug];
                let neu = fms_label(fms);
                if alt != neu {
                    eintrag(
                        "system",
                        crate::fahrzeug::etb_text_status_wechsel(
                            funkruf(fahrzeug),
                            Some(alt),
                            Some(neu),
                        ),
                    );
                }
                status.insert(fahrzeug, neu);
            }
            Vorgang::PersonalDisponieren { personal } => {
                let p = szenario::PERSONAL
                    .iter()
                    .find(|p| p.schluessel == personal)
                    .unwrap();
                let mut qualis = p.qualifikationen.to_vec();
                qualis.sort_by_key(|q| quali_sortier(q));
                let funktion = qualis.join(", ");
                eintrag(
                    "system",
                    crate::personal::etb_text_disponiert(p.name, Some(&funktion)),
                );
            }
            Vorgang::Etb { art, inhalt, .. } => eintrag(art.typ(), inhalt.to_string()),
            // Die Zeiträume und Eintreffzeiten stehen ausgeschrieben: der Test rechnet mit dem
            // festen `jetzt()` (25.09.2026 12:00 UTC), der Text in der Suite-Zone (+2 h).
            Vorgang::Nachforderung(v) => {
                let kurz = format!("{}× {}", v.anzahl.unwrap_or(1), v.art);
                eintrag("meldung", format!("Nachforderung: {kurz}"));
                nachforderungen.insert(v.schluessel, kurz);
            }
            Vorgang::NachforderungZusage {
                nachforderung,
                rufnamen,
                eintreffen_in_min,
            } => {
                let eta = match eintreffen_in_min {
                    -120 => "251200sep26",
                    45 => "251445sep26",
                    andere => panic!("Eintreffen in {andere} min nicht ausgeschrieben"),
                };
                let rufnamen: Vec<String> = rufnamen.iter().map(|r| r.to_string()).collect();
                eintrag(
                    "system",
                    crate::nachforderung::repo::zusage_text(
                        &nachforderungen[nachforderung],
                        None,
                        &rufnamen,
                        Some(eta),
                    ),
                );
            }
            Vorgang::NachforderungStufe {
                nachforderung,
                nach,
                ..
            } => eintrag(
                "system",
                format!("Nachforderung {}: {nach}", nachforderungen[nachforderung]),
            ),
            Vorgang::Verpflegungsstelle(v) => eintrag(
                "system",
                format!(
                    "Verpflegungsstelle ‚{}‘ (Feldküche) in Betrieb genommen.",
                    v.bezeichnung
                ),
            ),
            Vorgang::Zeitfenster(v) => {
                let zeitraum = match v.schluessel {
                    "fruehstueck" => "250930sep26–1030",
                    "mittag" => "251330sep26–1530",
                    andere => panic!("Zeitfenster {andere} nicht ausgeschrieben"),
                };
                let stellen: Vec<&str> = v
                    .stellen
                    .iter()
                    .map(|k| match *k {
                        "feldkueche" => "‚Feldküche Gesamtschule‘",
                        andere => panic!("Stelle {andere} nicht ausgeschrieben"),
                    })
                    .collect();
                eintrag(
                    "system",
                    format!(
                        "Verpflegung ‚{}‘ {zeitraum} angelegt: Bedarf {} EP ({} Kräfte, {} \
                         Betreute); an {}.",
                        v.bezeichnung,
                        v.bedarf_kraefte + v.bedarf_betreute,
                        v.bedarf_kraefte,
                        v.bedarf_betreute,
                        stellen.join(", ")
                    ),
                );
            }
            // Eine Ausgabe schreibt keinen Eintrag (Verpflegung, design.md D5).
            Vorgang::Ausgabe { .. } => {}
            Vorgang::Tier(v) => {
                tier_nr += 1;
                eintrag(
                    "system",
                    crate::tier::etb_text_erfasst(
                        tier_nr,
                        crate::tier::Spezies::parse(v.spezies).unwrap(),
                        v.status == "vermisst",
                    ),
                );
            }
            Vorgang::Schaden(v) => {
                let nr = schaeden.len() as i64 + 1;
                schaeden.insert(v.schluessel, nr);
                eintrag(
                    "system",
                    crate::schaden::etb_text_angelegt(
                        nr,
                        crate::schaden::SchadenTyp::parse(v.typ).unwrap(),
                        crate::schaden::Ausmass::parse(v.ausmass).unwrap(),
                        v.gefahrenart
                            .map(|g| crate::gefahr::Gefahrentyp::parse(g).unwrap()),
                        None,
                    ),
                );
            }
            Vorgang::SchadenUebergabe { schaden, .. } => eintrag(
                "system",
                crate::schaden::etb_text_uebergeben(schaeden[schaden]),
            ),
            Vorgang::Handstatus { einheit, fms } => {
                let neu = fms_label(fms);
                eintrag(
                    "system",
                    format!(
                        "Einheit «{}»: Status «{}» → «{neu}»",
                        einheiten[einheit],
                        handstatus.get(einheit).copied().unwrap_or("—")
                    ),
                );
                handstatus.insert(einheit, neu);
            }
            Vorgang::HandstatusLabel { einheit, status } => {
                let neu = status;
                eintrag(
                    "system",
                    format!(
                        "Einheit «{}»: Status «{}» → «{neu}»",
                        einheiten[einheit],
                        handstatus.get(einheit).copied().unwrap_or("—")
                    ),
                );
                handstatus.insert(einheit, neu);
            }
            Vorgang::Schicht {
                einheit,
                rhythmus_min,
            } => {
                schichten.insert(einheit, rhythmus_min);
                eintrag(
                    "system",
                    format!(
                        "Ablösung: Schicht von «{}» begonnen, Schichtlänge {}",
                        einheiten[einheit],
                        crate::abloesung::rhythmus_text(rhythmus_min)
                    ),
                );
            }
            Vorgang::SchichtAbloeser { einheit, abloeser } => eintrag(
                "system",
                format!(
                    "Ablösung «{}»: ablösende Einheit «{}» geplant",
                    einheiten[einheit],
                    abloeser
                        .iter()
                        .map(|a| einheiten[a])
                        .collect::<Vec<_>>()
                        .join("», «")
                ),
            ),
            Vorgang::SchichtVollzug {
                einheit,
                abloeser,
                folge_rhythmus_min,
            } => {
                eintrag(
                    "meldung",
                    format!(
                        "Ablösung vollzogen: «{}» durch «{}». Abschnitt «Logistik» an «{}» \
                         übergeben.",
                        einheiten[einheit], einheiten[abloeser], einheiten[abloeser]
                    ),
                );
                // Die Folgeschicht erbt die Schichtlänge der abgelösten und wird dann gesetzt.
                eintrag(
                    "system",
                    format!(
                        "Ablösung «{}»: Schichtlänge {} → {}",
                        einheiten[abloeser],
                        crate::abloesung::rhythmus_text(schichten[einheit]),
                        crate::abloesung::rhythmus_text(folge_rhythmus_min)
                    ),
                );
                schichten.insert(abloeser, folge_rhythmus_min);
            }
        }
    }
    erwartet
}

// ---------------------------------------------------------------------------------------------
// Einsatz, Kopf, Bericht
// ---------------------------------------------------------------------------------------------

#[tokio::test]
async fn import_legt_den_uebungseinsatz_samt_kopf_und_bericht_an() {
    let pool = crate::db::test_pool().await;
    let o = org_mit_admin(&pool, 1).await;

    let erg = importieren(&pool, &o, jetzt()).await.expect("importieren");

    let (org, bezeichnung, einsatzart, stichwort, begonnen, status): (
        i64,
        String,
        String,
        Option<String>,
        String,
        String,
    ) = sqlx::query_as(
        "SELECT org_id, bezeichnung, einsatzart, stichwort, begonnen_at, status \
         FROM einsatz WHERE id = ?",
    )
    .bind(erg.einsatz_id)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(org, o.org);
    assert!(bezeichnung.starts_with("ÜBUNG – "), "{bezeichnung}");
    assert_eq!(bezeichnung, "ÜBUNG – Starkregen Musterstadt");
    assert_eq!(einsatzart, "uebung");
    assert_eq!(stichwort.as_deref(), Some("Unwetter – Starkregen"));
    assert_eq!(begonnen, "2026-09-25 07:00:00", "Beginn T−5 h");
    assert_eq!(status, "aktiv");

    let (kopf_org, kopf_einsatz, von, at, entfernt, json): (
        i64,
        i64,
        Option<i64>,
        String,
        Option<String>,
        String,
    ) = sqlx::query_as(
        "SELECT org_id, einsatz_id, importiert_von, importiert_at, entfernt_at, bericht \
         FROM demo_import WHERE id = ?",
    )
    .bind(erg.import_id)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(kopf_org, o.org);
    assert_eq!(kopf_einsatz, erg.einsatz_id);
    assert_eq!(von, Some(o.admin));
    assert_eq!(at, JETZT);
    assert_eq!(entfernt, None);

    let zeile = |art, angelegt| DemoBerichtZeile {
        art,
        angelegt,
        mitbenutzt: 0,
        entfernt: 0,
        behalten: 0,
    };
    let erwartet = DemoBericht {
        vorgang: DemoVorgang::Importiert,
        zeitpunkt: JETZT.into(),
        je_art: vec![
            zeile(DemoStammdatenArt::Fahrzeug, 8),
            zeile(DemoStammdatenArt::Personal, 19),
            zeile(DemoStammdatenArt::Material, 4),
            zeile(DemoStammdatenArt::EinheitVorlage, 6),
            zeile(DemoStammdatenArt::Schichtmodell, 1),
            zeile(DemoStammdatenArt::Planung, 0),
            zeile(DemoStammdatenArt::Konto, 0),
            zeile(DemoStammdatenArt::Qualifikation, 5),
            zeile(DemoStammdatenArt::Einheitenstatus, 2),
            zeile(DemoStammdatenArt::ZeichenBegriff, 1),
            zeile(DemoStammdatenArt::UebungDrehbuch, 1),
        ],
    };
    assert_eq!(erg.bericht, erwartet);
    assert_eq!(
        serde_json::from_str::<DemoBericht>(&json).unwrap(),
        erwartet,
        "gespeicherter Bericht == Rückgabe"
    );
}

/// Einzige Mitgliedschaft ist der Admin als Einsatzleitung; der Import legt kein
/// Benutzerkonto an und ändert keins.
#[tokio::test]
async fn einzige_mitgliedschaft_ist_der_admin_und_benutzer_bleiben_zeilengleich() {
    let pool = crate::db::test_pool().await;
    let o = org_mit_admin(&pool, 1).await;
    // Ein weiteres Konto derselben Org: es darf nicht Mitglied werden.
    sqlx::query(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
         VALUES (?, 'Weitere Person', 'weitere', 'x')",
    )
    .bind(o.org)
    .execute(&pool)
    .await
    .unwrap();
    let vorher = zeilen(&pool, "benutzer", "1 = ?", 1).await;
    assert_eq!(vorher.len(), 2, "Vorbedingung: zwei Konten");

    let erg = importieren(&pool, &o, jetzt()).await.expect("importieren");

    let mitglieder: Vec<(i64, String)> = sqlx::query_as(
        "SELECT benutzer_id, einsatz_rolle FROM einsatz_mitgliedschaft WHERE einsatz_id = ?",
    )
    .bind(erg.einsatz_id)
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        mitglieder,
        vec![(o.admin, crate::einsatz::EINSATZ_ROLLE_LEITUNG.to_string())]
    );
    assert_eq!(zeilen(&pool, "benutzer", "1 = ?", 1).await, vorher);
}

// ---------------------------------------------------------------------------------------------
// Drehbuch
// ---------------------------------------------------------------------------------------------

/// Abschnitte nach D9: vier, EA 1.1 unter EA 1, Lagezustand gemischt.
/// Einheiten mit Typ aus dem Katalog, je einem Abschnitt zugeordnet.
#[tokio::test]
async fn abschnitte_und_einheiten_nach_dem_drehbuch() {
    let pool = crate::db::test_pool().await;
    let o = org_mit_admin(&pool, 1).await;
    let erg = importieren(&pool, &o, jetzt()).await.expect("importieren");

    let abschnitte: Vec<(String, String, Option<String>, Option<String>)> = sqlx::query_as(
        "SELECT a.kurzbezeichnung, a.name, u.kurzbezeichnung, a.lagezustand \
         FROM einsatzabschnitt a LEFT JOIN einsatzabschnitt u ON u.id = a.ueber_abschnitt_id \
         WHERE a.einsatz_id = ? ORDER BY a.id",
    )
    .bind(erg.einsatz_id)
    .fetch_all(&pool)
    .await
    .unwrap();
    let s = |x: &str| x.to_string();
    assert_eq!(
        abschnitte,
        vec![
            (s("EA 1"), s("Sanitätsdienst"), None, Some(s("angespannt"))),
            (s("EA 2"), s("Betreuung"), None, Some(s("planmaessig"))),
            (s("EA 3"), s("Logistik"), None, Some(s("planmaessig"))),
            (
                s("EA 1.1"),
                s("UHS Turnhalle"),
                Some(s("EA 1")),
                Some(s("kritisch"))
            ),
            (s("EA 4"), s("Personensuche"), None, Some(s("angespannt"))),
        ]
    );

    // Der Logistiktrupp ist vor 60 min abgelöst und hat seinen Abschnitt übergeben (LLH-2496).
    let einheiten: Vec<(String, String, Option<String>, i64)> = sqlx::query_as(
        "SELECT e.name, t.label, a.kurzbezeichnung, t.org_id FROM einsatz_einheit e \
         JOIN einheit_typ t ON t.id = e.typ_id LEFT JOIN einsatzabschnitt a ON a.id = e.abschnitt_id \
         WHERE e.einsatz_id = ? ORDER BY e.id",
    )
    .bind(erg.einsatz_id)
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        einheiten,
        vec![
            (
                s("Sanitätszug Musterstadt"),
                s("Zug"),
                Some(s("EA 1")),
                o.org
            ),
            (s("Rettungsstaffel"), s("Staffel"), Some(s("EA 1")), o.org),
            (s("Betreuungsgruppe"), s("Gruppe"), Some(s("EA 2")), o.org),
            (s("Logistiktrupp"), s("Trupp"), None, o.org),
            (
                s("Sanitätsgruppe UHS"),
                s("Gruppe"),
                Some(s("EA 1.1")),
                o.org
            ),
            (
                s("Rettungshundegruppe"),
                s("Gruppe"),
                Some(s("EA 4")),
                o.org
            ),
            (s("RH-Trupp Fläche 1"), s("Trupp"), Some(s("EA 4")), o.org),
            (s("RH-Trupp Fläche 2"), s("Trupp"), Some(s("EA 4")), o.org),
            (
                s("RH-Trupp Mantrailing"),
                s("Trupp"),
                Some(s("EA 4")),
                o.org
            ),
            (
                s("Erkundungstrupp Mühlbach"),
                s("Trupp"),
                Some(s("EA 3")),
                o.org
            ),
            // Nachgefordert, nur alarmiert: Ablöser der Rettungsstaffel (LLH-2512).
            (s("Sanitätsgruppe 2"), s("Gruppe"), Some(s("EA 1")), o.org),
        ]
    );
}

/// Alle acht Stamm-Fahrzeuge disponiert und einer Einheit zugeordnet, FMS gemischt 2 · 3 · 4
/// · 6; alle zwölf Personen disponiert mit einem `gebunden`-Status.
#[tokio::test]
async fn fahrzeuge_und_personal_disponiert_fms_gemischt() {
    let pool = crate::db::test_pool().await;
    let o = org_mit_admin(&pool, 1).await;
    let erg = importieren(&pool, &o, jetzt()).await.expect("importieren");

    let fahrzeuge: Vec<(String, Option<i64>, String, i64)> = sqlx::query_as(
        "SELECT ef.snap_funkrufname, s.fms_anker, e.name, s.org_id FROM einsatz_fahrzeug ef \
         JOIN fahrzeug_status s ON s.id = ef.status_id \
         JOIN einsatz_einheit e ON e.id = ef.einheit_id \
         JOIN fahrzeug f ON f.id = ef.fahrzeug_id \
         WHERE ef.einsatz_id = ? ORDER BY f.id",
    )
    .bind(erg.einsatz_id)
    .fetch_all(&pool)
    .await
    .unwrap();
    let s = |x: &str| x.to_string();
    assert_eq!(
        fahrzeuge,
        vec![
            (
                s("Musterstadt 11-1"),
                Some(4),
                s("Sanitätszug Musterstadt"),
                o.org
            ),
            (s("Musterstadt 83-1"), Some(4), s("Rettungsstaffel"), o.org),
            (s("Musterstadt 83-2"), Some(3), s("Rettungsstaffel"), o.org),
            (
                s("Musterstadt 85-1"),
                Some(2),
                s("Sanitätsgruppe UHS"),
                o.org
            ),
            (
                s("Musterstadt 85-2"),
                Some(6),
                s("Sanitätsgruppe UHS"),
                o.org
            ),
            (
                s("Musterstadt 64-1"),
                Some(4),
                s("Sanitätsgruppe UHS"),
                o.org
            ),
            (s("Musterstadt 19-1"), Some(4), s("Betreuungsgruppe"), o.org),
            (s("Musterstadt 93-1"), Some(3), s("Logistiktrupp"), o.org),
        ]
    );

    let personal: Vec<(String, String)> = sqlx::query_as(
        "SELECT ep.snap_name, s.kategorie FROM einsatz_personal ep \
         JOIN personal_status s ON s.id = ep.status_id \
         JOIN personal p ON p.id = ep.personal_id \
         WHERE ep.einsatz_id = ? AND p.org_id = ? ORDER BY p.id",
    )
    .bind(erg.einsatz_id)
    .bind(o.org)
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        personal.iter().map(|(n, _)| n.as_str()).collect::<Vec<_>>(),
        szenario::PERSONAL
            .iter()
            .map(|p| p.name)
            .collect::<Vec<_>>()
    );
    assert!(
        personal.iter().all(|(_, k)| k == "gebunden"),
        "{personal:?}"
    );
}

/// Kräftebaum (LLH-1230): Rettungsstaffel und Sanitätsgruppe UHS stehen unter dem Zug, die
/// Fahrzeuge tragen Besatzung aus der eigenen Einheit, die Sanitäterin der UHS-Gruppe sitzt auf
/// keinem Fahrzeug, und zwei Posten stehen bei Einheiten, einer davon mit Ausfall.
#[tokio::test]
async fn kraeftebaum_mit_unterstellung_besatzung_und_material() {
    let pool = crate::db::test_pool().await;
    let o = org_mit_admin(&pool, 1).await;
    let erg = importieren(&pool, &o, jetzt()).await.expect("importieren");
    let s = |x: &str| x.to_string();

    let unterstellt: Vec<(String, String)> = sqlx::query_as(
        "SELECT e.name, u.name FROM einsatz_einheit e \
         JOIN einsatz_einheit u ON u.id = e.ueber_einheit_id \
         WHERE e.einsatz_id = ? ORDER BY e.id",
    )
    .bind(erg.einsatz_id)
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        unterstellt,
        vec![
            (s("Rettungsstaffel"), s("Sanitätszug Musterstadt")),
            (s("Sanitätsgruppe UHS"), s("Sanitätszug Musterstadt")),
            (s("RH-Trupp Fläche 1"), s("Rettungshundegruppe")),
            (s("RH-Trupp Fläche 2"), s("Rettungshundegruppe")),
            (s("RH-Trupp Mantrailing"), s("Rettungshundegruppe")),
        ]
    );

    // Je Kraft: Fahrzeug der Besatzung (Funkrufname), Einheit der Kraft, Einheit des Fahrzeugs.
    let besatzung: Vec<(String, Option<String>, Option<String>, Option<String>)> = sqlx::query_as(
        "SELECT ep.snap_name, ef.snap_funkrufname, e.name, fe.name \
             FROM einsatz_personal ep \
             LEFT JOIN einsatz_fahrzeug ef ON ef.id = ep.fahrzeug_id \
             LEFT JOIN einsatz_einheit e ON e.id = ep.einheit_id \
             LEFT JOIN einsatz_einheit fe ON fe.id = ef.einheit_id \
             JOIN personal p ON p.id = ep.personal_id \
             WHERE ep.einsatz_id = ? ORDER BY p.id",
    )
    .bind(erg.einsatz_id)
    .fetch_all(&pool)
    .await
    .unwrap();
    for (name, fahrzeug, einheit, fahrzeug_einheit) in &besatzung {
        if fahrzeug.is_some() {
            assert_eq!(
                einheit, fahrzeug_einheit,
                "{name}: Besatzung aus der eigenen Einheit"
            );
        }
    }
    let ohne: Vec<&str> = besatzung
        .iter()
        .filter(|(_, f, _, _)| f.is_none())
        .map(|(n, _, _, _)| n.as_str())
        .collect();
    // Leon und Tim sind der Erkundungstrupp, der ohne Fahrzeug fährt (LLH-2496); die
    // Rettungshundegruppe kommt zu Fuß mit ihren Hunden (LLH-2533).
    assert_eq!(
        ohne,
        vec![
            "Clara Muster",
            "Leon Muster",
            "Tim Exempel",
            "Ida Muster",
            "Ben Beispiel",
            "Jana Probe",
            "Lea Vorlage",
            "Finn Exempel",
            "Tom Platzhalter",
            "Eva Muster"
        ],
        "„Ohne Fahrzeug“"
    );
    let auf = |funkruf: &str| {
        besatzung
            .iter()
            .filter(|(_, f, _, _)| f.as_deref() == Some(funkruf))
            .count()
    };
    assert_eq!(auf("Musterstadt 11-1"), 2, "ELW");
    assert_eq!(auf("Musterstadt 83-1"), 2, "RTW 1");
    assert_eq!(auf("Musterstadt 64-1"), 1, "GW-San");
    assert_eq!(auf("Musterstadt 85-1"), 0, "KTW 1");

    let material: Vec<(String, String, String)> = sqlx::query_as(
        "SELECT em.snap_bezeichnung, em.status, e.name FROM einsatz_material em \
         JOIN einsatz_einheit e ON e.id = em.einheit_id \
         WHERE em.einsatz_id = ? ORDER BY em.id",
    )
    .bind(erg.einsatz_id)
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        material,
        vec![
            (
                s("Sanitätsrucksack"),
                s("desinfektion_noetig"),
                s("Rettungsstaffel")
            ),
            (
                s("Feldbettensatz (20 Stück)"),
                s("einsatzbereit"),
                s("Betreuungsgruppe")
            ),
        ]
    );
}

/// Der ETB folgt dem Drehbuch Eintrag für Eintrag: Typ, Wortlaut und Schrittzeit, in der
/// Reihenfolge der laufenden Nummer. Das pinnt die System-Einträge je Vorgangsart (D5) und
/// die Zeitfolge zugleich.
#[tokio::test]
async fn etb_folgt_dem_drehbuch_mit_system_eintraegen_je_vorgang() {
    let pool = crate::db::test_pool().await;
    let o = org_mit_admin(&pool, 1).await;
    let erg = importieren(&pool, &o, jetzt()).await.expect("importieren");

    let ist = etb(&pool, erg.einsatz_id).await;
    let erwartet = erwartete_etb();
    assert_eq!(ist.len(), 199, "Zahl der ETB-Einträge des Drehbuchs");
    assert_eq!(
        ist.iter()
            .map(|(_, typ, inhalt, zeit, _)| (typ.clone(), inhalt.clone(), zeit.clone()))
            .collect::<Vec<_>>(),
        erwartet
    );
    assert_eq!(
        ist.iter().map(|e| e.0).collect::<Vec<_>>(),
        (1..=ist.len() as i64).collect::<Vec<i64>>(),
        "laufende Nummer ab dem Startwert 1, lückenlos"
    );

    let je_typ = |typ: &str| ist.iter().filter(|e| e.1 == typ).count();
    // Alle fünf Pflicht-Typen der Spec: Lage 5 + Lagebericht + 2 Lagemeldungen; Entscheidung 5
    // + Bezirk angeordnet; Meldung 6 Meldungen + 3 Vollzüge + 2 Stand- + 2 Belegungsmeldungen
    // + 3 Nachforderungen + Ablösung vollzogen; Anordnung 5 Aufträge + Befehl; System aus den
    // Vorgängen. Die Personensuche (LLH-2533) bringt je eine Lagemeldung, Entscheidung,
    // drei Rückmeldungen und einen Auftrag mit; LLH-2512 die Rückmeldung des Erkundungstrupps
    // und die gebildete Sanitätsgruppe 2.
    assert_eq!(je_typ("lage"), 9);
    assert_eq!(je_typ("entscheidung"), 7);
    assert_eq!(je_typ("meldung"), 21);
    assert_eq!(je_typ("anordnung"), 7);
    assert_eq!(je_typ("system"), 155);

    // Einzelne Wortlaute als Literal, unabhängig von den Textfunktionen.
    let inhalte: Vec<&str> = ist.iter().map(|e| e.2.as_str()).collect();
    for literal in [
        "Abschnitt «Sanitätsdienst» angelegt (Lage: angespannt)",
        "Abschnitt «UHS Turnhalle» angelegt (Lage: kritisch)",
        "Einheit «Sanitätsgruppe UHS» gebildet",
        "Fahrzeug «Musterstadt 85-2» disponiert",
        "Einheit «Rettungsstaffel»: Fahrzeug «Musterstadt 83-2» zugeordnet",
        "Fahrzeug «Musterstadt 85-2»: Status «4 – Am Einsatzort» → «6 – Nicht einsatzbereit»",
        "Person «Max Mustermann (Zugführer, Sprechfunker)» disponiert",
        "Einsatzleitung übernommen: Max Mustermann",
        "Einheit «Rettungsstaffel»: «Anna Probe» zugeordnet",
        "«Anna Probe (Notarzt)» an UHS «Turnhalle Musterstadt» eingesetzt",
        "Gefahrengebiet «Überflutung Unterstadt» eingerichtet",
        "Gefahr «Ertrinken» für «Menschen» in «Überflutung Unterstadt» auf Warnstufe «hoch» gesetzt.",
        "Gefahr «Einsturz» für «Sachwerte» in «Hangrutsch Kirchberg» auf Warnstufe «mittel» gesetzt.",
        "Bereitstellungsraum Parkplatz Stadion Nord in Betrieb genommen",
        "Person R-009: Sichtung SK I",
        "Person R-001: Aufnahme in Turnhalle Musterstadt (Inbox)",
        "Person R-012 erfasst",
        "Fahrzeug «Musterstadt 83-1»: 2 Kräfte als Besatzung zugeordnet: Anna Probe, Paul Probe",
        "Fahrzeug «Musterstadt 64-1»: «Lena Beispiel» als Besatzung zugeordnet",
        "Material «Sanitätsrucksack» (×1) disponiert, Ort Einheit «Rettungsstaffel»",
        "Material «Sanitätsrucksack»: Status «einsatzbereit» → «Desinfektion nötig»",
    ] {
        assert!(inhalte.contains(&literal), "fehlt: {literal}");
    }
    // Der Bezirk schreibt seine Entscheidung ohne fachliches Zeitfeld; der Import stellt sie
    // auf die Schrittzeit T−228 min (Nachtrag D9), nicht auf `datetime('now')`.
    let bezirk: Vec<&(i64, String, String, String, String)> = ist
        .iter()
        .filter(|e| e.1 == "entscheidung" && e.2.starts_with("Evakuierung Bezirk"))
        .collect();
    assert_eq!(bezirk.len(), 1);
    assert_eq!(bezirk[0].3, "2026-09-25 08:12:00");
}

/// Die eigene Führungsstelle hat den Zugführer als Einsatzleiter (LLH-1169), seit der
/// Schrittzeit und über denselben Patch wie die Route. Führungsstelle (Organigramm, Funkplan) und
/// Einsatzkopf (Kopfleiste) lesen ihn, das ETB hat genau einen Übernahme-Eintrag; Entfernen nimmt
/// die Zeile mit dem Einsatz.
#[tokio::test]
async fn einsatzleiter_ist_der_zugfuehrer_seit_seinem_schritt() {
    use crate::einsatz::fuehrungsstelle::EinsatzleiterArt;
    let pool = crate::db::test_pool().await;
    let o = org_mit_admin(&pool, 1).await;
    let erg = importieren(&pool, &o, jetzt()).await.expect("importieren");

    let zugfuehrer: i64 = sqlx::query_scalar(
        "SELECT id FROM einsatz_personal WHERE einsatz_id = ? AND snap_name = 'Max Mustermann'",
    )
    .bind(erg.einsatz_id)
    .fetch_one(&pool)
    .await
    .unwrap();
    let el = crate::einsatz::fuehrungsstelle::load(&pool, erg.einsatz_id)
        .await
        .unwrap()
        .einsatzleiter
        .expect("Einsatzleiter gesetzt");
    assert_eq!(el.art, EinsatzleiterArt::Personal);
    assert_eq!(el.name.as_deref(), Some("Max Mustermann"));
    assert_eq!(el.personal_id, Some(zugfuehrer));
    assert!(el.personal_noch_disponiert);
    assert_eq!(el.seit, zeit_vor(277));
    let kopf = crate::einsatz::repo::laden(&pool, erg.einsatz_id)
        .await
        .unwrap();
    assert_eq!(kopf.einsatzleiter.anzeige(), Some(el));

    let uebergaben: Vec<_> = etb(&pool, erg.einsatz_id)
        .await
        .into_iter()
        .filter(|e| {
            e.2.starts_with("Einsatzleitung ") || e.2.starts_with("Übergabe der Einsatzleitung")
        })
        .map(|(_, typ, inhalt, zeit, _)| (typ, inhalt, zeit))
        .collect();
    assert_eq!(
        uebergaben,
        vec![(
            "system".to_string(),
            "Einsatzleitung übernommen: Max Mustermann".to_string(),
            zeit_vor(277),
        )]
    );

    crate::write_retry!(&pool, |conn| {
        entfernen_tx(conn, o.org, DemoLage::Starkregen).await
    })
    .expect("entfernen");
    assert_eq!(
        anzahl(
            &pool,
            "SELECT COUNT(*) FROM einsatz_fuehrungsstelle WHERE einsatz_id = ?",
            erg.einsatz_id
        )
        .await,
        0
    );
}

/// Szenariouhr (D9): jeder Eintrag trägt als Eingangszeit seine Ereigniszeit, die
/// Ereigniszeiten steigen mit der laufenden Nummer, der erste liegt beim Einsatzbeginn, der
/// jüngste vor dem Importzeitpunkt.
#[tokio::test]
async fn etb_chronologie_und_eingangszeit_gleich_ereigniszeit() {
    let pool = crate::db::test_pool().await;
    let o = org_mit_admin(&pool, 1).await;
    let erg = importieren(&pool, &o, jetzt()).await.expect("importieren");

    let ist = etb(&pool, erg.einsatz_id).await;
    assert!(!ist.is_empty());
    for (lfd, _, inhalt, ereignis, eingang) in &ist {
        assert_eq!(
            eingang, ereignis,
            "Nr. {lfd} «{inhalt}»: keine Nachtrag-Marke"
        );
    }
    for paar in ist.windows(2) {
        assert!(
            paar[0].3 <= paar[1].3,
            "Ereigniszeit fällt: Nr. {} {} → Nr. {} {}",
            paar[0].0,
            paar[0].3,
            paar[1].0,
            paar[1].3
        );
    }
    assert_eq!(
        ist[0].3, "2026-09-25 07:00:00",
        "erster Eintrag beim Einsatzbeginn"
    );
    assert!(
        ist[ist.len() - 1].3.as_str() < JETZT,
        "jüngster vor dem Import"
    );
}

/// Die Szenariouhr ist an den Demo-Einsatz gebunden: ein vorher angelegter Nachbar-Einsatz mit
/// nachgetragenem Fach- und einem System-Eintrag behält beide Zeitstempel zeilengleich.
#[tokio::test]
async fn nachbar_einsatz_behaelt_seine_etb_zeiten() {
    let pool = crate::db::test_pool().await;
    let o = org_mit_admin(&pool, 1).await;
    let nachbar = einsatz_anlegen(&pool, o.admin, "Echter Einsatz").await;
    for (lfd, typ, ereignis, eingang) in [
        (1, "lage", "2026-09-25 08:00:00", "2026-09-25 09:30:00"),
        (2, "system", "2026-09-25 09:00:00", "2026-09-25 09:00:05"),
    ] {
        sqlx::query(
            "INSERT INTO etb_eintrag \
                (einsatz_id, lfd_nr, typ, inhalt, erfasser_id, ereigniszeit, received_at) \
             VALUES (?, ?, ?, 'Nachbar', ?, ?, ?)",
        )
        .bind(nachbar)
        .bind(lfd)
        .bind(typ)
        .bind(o.admin)
        .bind(ereignis)
        .bind(eingang)
        .execute(&pool)
        .await
        .unwrap();
    }
    let vorher = zeilen(&pool, "etb_eintrag", "einsatz_id = ?", nachbar).await;
    assert_eq!(vorher.len(), 2);

    let erg = importieren(&pool, &o, jetzt()).await.expect("importieren");

    assert!(erg.einsatz_id > nachbar);
    assert_eq!(
        zeilen(&pool, "etb_eintrag", "einsatz_id = ?", nachbar).await,
        vorher
    );
}

// ---------------------------------------------------------------------------------------------
// Szenario: Lage, Betroffene und Module (Block 4.3)
// ---------------------------------------------------------------------------------------------

/// Spec „Überblick zeigt die Lage“: der Einsatz meldet die Lagekennzahl `evakuiert`, aber keine
/// `pegel`. Gelesen über `einsatz::repo::laden` und `lagekennzahl::ableiten`, dieselbe Ableitung
/// wie die Einsatzanzeige. Dazu die Abwesenheit selbst: kein maßgeblicher Pegel (Spec: „Einen
/// maßgeblichen Pegel MUST NOT der Import festlegen“).
#[tokio::test]
async fn ueberblick_zeigt_evakuiert_und_keinen_pegel() {
    let pool = crate::db::test_pool().await;
    let o = org_mit_admin(&pool, 1).await;
    let erg = importieren(&pool, &o, jetzt()).await.expect("importieren");

    let e = crate::einsatz::repo::laden(&pool, erg.einsatz_id)
        .await
        .unwrap();
    let kennzahlen = crate::einsatz::lagekennzahl::ableiten(
        e.pegel_festgelegt,
        e.evakuierung_angeordnet,
        e.nachforderungen_gewaehlt,
        e.sanitaetsdienst_gewaehlt,
    );
    assert_eq!(
        kennzahlen,
        vec![crate::einsatz::lagekennzahl::Lagekennzahl::Evakuiert]
    );
    assert_eq!(
        anzahl(
            &pool,
            "SELECT COUNT(*) FROM einsatz_pegel WHERE einsatz_id = ?",
            erg.einsatz_id
        )
        .await,
        0,
        "kein maßgeblicher Pegel"
    );
}

/// Spec „Sichtung nach BBK“: jede Kategorie SK I–IV kommt vor, verteilt nach D9 (I ×1, II ×3,
/// III ×6, IV ×1), dazu eine Person ohne Sichtung. Zwölf Betroffene mit fiktiven Namen.
#[tokio::test]
async fn sichtung_nach_bbk() {
    let pool = crate::db::test_pool().await;
    let o = org_mit_admin(&pool, 1).await;
    let erg = importieren(&pool, &o, jetzt()).await.expect("importieren");

    let je_kategorie: Vec<(Option<String>, i64)> = sqlx::query_as(
        "SELECT aktuelle_sichtung, COUNT(*) FROM einsatz_person WHERE einsatz_id = ? \
         GROUP BY aktuelle_sichtung ORDER BY aktuelle_sichtung",
    )
    .bind(erg.einsatz_id)
    .fetch_all(&pool)
    .await
    .unwrap();
    let s = |x: &str| Some(x.to_string());
    assert_eq!(
        je_kategorie,
        vec![
            (None, 1),
            (s("sk1"), 1),
            (s("sk2"), 3),
            (s("sk3"), 6),
            (s("sk4"), 1)
        ]
    );
    // Die Sichtungskette trägt dieselben Kategorien (Erst-Sichtung beim Anlegen).
    assert_eq!(
        anzahl(
            &pool,
            "SELECT COUNT(*) FROM person_sichtung WHERE einsatz_id = ?",
            erg.einsatz_id
        )
        .await,
        11
    );
    // Registriernummern über den Betriebsweg: 1…12 lückenlos.
    let nummern: Vec<i64> = sqlx::query_scalar(
        "SELECT registrier_nr FROM einsatz_person WHERE einsatz_id = ? ORDER BY registrier_nr",
    )
    .bind(erg.einsatz_id)
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(nummern, (1..=12).collect::<Vec<i64>>());
    // Gesichtete sind `betroffen`, die ungesichtete bleibt `erfasst`.
    let status: Vec<(String, i64)> = sqlx::query_as(
        "SELECT status, COUNT(*) FROM einsatz_person WHERE einsatz_id = ? \
         GROUP BY status ORDER BY status",
    )
    .bind(erg.einsatz_id)
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        status,
        vec![("betroffen".to_string(), 11), ("erfasst".to_string(), 1)]
    );
}

/// Je Modul der Zustand aus D9, auf Zeilenebene: UHS aktiv mit Plätzen und Belegten, BR aktiv,
/// Betreuungsstelle in Betrieb mit zwei Belegungsmeldungen, Bezirk mit Plangröße und zwei
/// Standmeldungen, zwei Gefahrengebiete mit Warnstufe, acht Meldungen, fünf Aufträge, Befehl
/// und Lagebericht freigegeben, drei Erinnerungen, alles Personal einer Einheit zugeordnet.
#[tokio::test]
async fn module_nach_dem_drehbuch() {
    let pool = crate::db::test_pool().await;
    let o = org_mit_admin(&pool, 1).await;
    let erg = importieren(&pool, &o, jetzt()).await.expect("importieren");
    let e = erg.einsatz_id;
    let zahl = |sql: &'static str| {
        let pool = pool.clone();
        async move { anzahl(&pool, sql, e).await }
    };

    // UHS
    let uhs: Vec<(String, String, String)> = sqlx::query_as(
        "SELECT u.bezeichnung, u.status, a.kurzbezeichnung FROM uhs u \
         JOIN einsatzabschnitt a ON a.id = u.abschnitt_id WHERE u.einsatz_id = ?",
    )
    .bind(e)
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        uhs,
        vec![(
            "Turnhalle Musterstadt".to_string(),
            "aktiv".to_string(),
            "EA 1.1".to_string()
        )]
    );
    assert_eq!(
        zahl(
            "SELECT COUNT(*) FROM uhs_platz p JOIN uhs u ON u.id = p.uhs_id WHERE u.einsatz_id = ?"
        )
        .await,
        6
    );
    assert_eq!(
        zahl("SELECT COUNT(*) FROM person_uhs_belegung WHERE einsatz_id = ? AND art = 'eintritt'")
            .await,
        8
    );

    // Bereitstellungsraum: aktiv, ohne Belegung (siehe Report 4.3).
    let br: Vec<(String, String)> =
        sqlx::query_as("SELECT bezeichnung, status FROM bereitstellungsraum WHERE einsatz_id = ?")
            .bind(e)
            .fetch_all(&pool)
            .await
            .unwrap();
    assert_eq!(
        br,
        vec![("Parkplatz Stadion Nord".to_string(), "aktiv".to_string())]
    );

    // Betreuung
    let stelle: Vec<(String, String, Option<i64>, Option<i64>)> = sqlx::query_as(
        "SELECT s.bezeichnung, s.status, s.kapazitaet_personen, b.belegt \
         FROM betreuungsstelle s LEFT JOIN betreuungsstelle_belegung b ON b.id = s.belegung_id \
         WHERE s.einsatz_id = ?",
    )
    .bind(e)
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        stelle,
        vec![(
            "Gesamtschule".to_string(),
            "in_betrieb".to_string(),
            Some(150),
            Some(71)
        )]
    );
    assert_eq!(
        zahl("SELECT COUNT(*) FROM betreuungsstelle_belegung WHERE einsatz_id = ?").await,
        2
    );
    let bezirk: Vec<(String, String, i64, Option<i64>)> = sqlx::query_as(
        "SELECT b.bezeichnung, b.raeumung, b.plan_personen, s.evakuiert \
         FROM evakuierungsbezirk b LEFT JOIN evakuierung_stand s ON s.id = b.stand_id \
         WHERE b.einsatz_id = ?",
    )
    .bind(e)
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        bezirk,
        vec![(
            "Mühlbachweg 1–40".to_string(),
            "angeordnet".to_string(),
            120,
            Some(96)
        )]
    );
    assert_eq!(
        zahl("SELECT COUNT(*) FROM evakuierung_stand WHERE einsatz_id = ?").await,
        2
    );

    // Gefahrengebiete mit Warnstufe, Geometrie als Polygon.
    let gebiete: Vec<(String, String, String, String, String)> = sqlx::query_as(
        "SELECT z.label, z.geometrie_typ, b.gefahrentyp, b.schutzobjekt, b.warnstufe \
         FROM lage_zone z JOIN gefahr_bewertung b ON b.gefahrengebiet_id = z.gefahrengebiet_id \
         WHERE z.einsatz_id = ? AND z.typ = 'gefahrengebiet' ORDER BY z.id",
    )
    .bind(e)
    .fetch_all(&pool)
    .await
    .unwrap();
    let s = |x: &str| x.to_string();
    assert_eq!(
        gebiete,
        vec![
            (
                s("Überflutung Unterstadt"),
                s("Polygon"),
                s("ertrinken"),
                s("menschen"),
                s("hoch")
            ),
            (
                s("Hangrutsch Kirchberg"),
                s("Polygon"),
                s("einsturz"),
                s("sachwerte"),
                s("mittel")
            ),
        ]
    );

    // Meldungen: dreizehn, davon neun Rückmeldungen mit Einheit, eine Sofortmeldung bestätigt.
    assert_eq!(
        zahl("SELECT COUNT(*) FROM meldung WHERE einsatz_id = ?").await,
        13
    );
    assert_eq!(
        zahl("SELECT COUNT(*) FROM meldung WHERE einsatz_id = ? AND einheit_id IS NOT NULL").await,
        9
    );
    assert_eq!(
        zahl(
            "SELECT COUNT(*) FROM meldung m JOIN kommunikation_status k \
             ON k.objekt_typ = 'meldung' AND k.objekt_id = m.id \
             WHERE m.einsatz_id = ? AND m.meldungsart = 'sofortmeldung' \
             AND m.bestaetigung_pflicht = 1 AND k.quittiert_at IS NOT NULL"
        )
        .await,
        1,
        "die Sofortmeldung ist bestätigt"
    );

    // Nummernkreise über den Betriebsweg (Spec „Demo-Einsatz“): lückenlos ab dem Startwert 1.
    let meldung_nr: Vec<i64> =
        sqlx::query_scalar("SELECT lfd_nr FROM meldung WHERE einsatz_id = ? ORDER BY lfd_nr")
            .bind(e)
            .fetch_all(&pool)
            .await
            .unwrap();
    assert_eq!(meldung_nr, (1..=13).collect::<Vec<i64>>());
    let auftrag_nr: Vec<i64> =
        sqlx::query_scalar("SELECT lfd_nr FROM auftrag WHERE einsatz_id = ? ORDER BY lfd_nr")
            .bind(e)
            .fetch_all(&pool)
            .await
            .unwrap();
    assert_eq!(auftrag_nr, (1..=6).collect::<Vec<i64>>());

    // Aufträge: sechs, drei vollzogen, keiner mit Frist.
    assert_eq!(
        zahl("SELECT COUNT(*) FROM auftrag WHERE einsatz_id = ?").await,
        6
    );
    assert_eq!(
        zahl(
            "SELECT COUNT(*) FROM kommunikation_status WHERE einsatz_id = ? \
             AND objekt_typ = 'auftrag' AND vollzug_status = 'vollzogen'"
        )
        .await,
        3
    );
    assert_eq!(
        zahl("SELECT COUNT(*) FROM auftrag WHERE einsatz_id = ? AND frist_at IS NOT NULL").await,
        0
    );

    // Befehl und Lagebericht freigegeben; der Lagebericht steht auf T−1 h.
    let befehl: Vec<(String, Option<i64>)> =
        sqlx::query_as("SELECT status, etb_eintrag_id FROM befehl WHERE einsatz_id = ?")
            .bind(e)
            .fetch_all(&pool)
            .await
            .unwrap();
    assert_eq!(befehl.len(), 1);
    assert_eq!(befehl[0].0, "freigegeben");
    assert!(befehl[0].1.is_some());
    let bericht: Vec<(String, String)> =
        sqlx::query_as("SELECT status, zeitstand FROM lagebericht WHERE einsatz_id = ?")
            .bind(e)
            .fetch_all(&pool)
            .await
            .unwrap();
    assert_eq!(bericht, vec![("freigegeben".to_string(), zeit_vor(60))]);

    // Erinnerungen: zwei vergangene erledigt, eine in +20 min offen; dazu die Fristen der zwei
    // Schichten (LLH-2496). Die des vollzogenen Logistiktrupps sind erledigt, die der
    // Rettungsstaffel (Ablöser geplant) und des Erkundungstrupps liegen in der Zukunft.
    let erinnerungen: Vec<(String, String, Option<String>)> = sqlx::query_as(
        "SELECT status, faellig_at, bezug_typ FROM erinnerung WHERE einsatz_id = ? \
         ORDER BY faellig_at",
    )
    .bind(e)
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        erinnerungen,
        vec![
            (s("erledigt"), zeit_vor(179), Some(s("abloesung_planung"))),
            (s("erledigt"), zeit_vor(120), None),
            (s("erledigt"), zeit_vor(89), Some(s("abloesung_vorwarnung"))),
            (s("erledigt"), zeit_vor(59), Some(s("abloesung"))),
            (s("erledigt"), zeit_vor(45), None),
            (s("erledigt"), zeit_vor(30), Some(s("abloesung_planung"))),
            (s("offen"), zeit_vor(-20), None),
            (s("offen"), zeit_vor(-60), Some(s("abloesung_vorwarnung"))),
            (s("offen"), zeit_vor(-90), Some(s("abloesung"))),
            (s("offen"), zeit_vor(-300), Some(s("abloesung_planung"))),
            (s("offen"), zeit_vor(-390), Some(s("abloesung_vorwarnung"))),
            (s("offen"), zeit_vor(-420), Some(s("abloesung"))),
        ]
    );

    // Termin der nächsten Lagebesprechung (LLH-1752): gesetzt wie über die Seite, zum Zeitpunkt
    // der Erinnerung — sonst zeigten Seite und Großbild „kein Termin“, während sie läuft.
    let termin: Option<String> =
        sqlx::query_scalar("SELECT naechste_lagebesprechung_at FROM einsatz WHERE id = ?")
            .bind(e)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(termin, Some(zeit_vor(-20)));

    // Personal: alle zwölf Kräfte einer Einheit zugeordnet (Ist-Stärke im Meldebild).
    assert_eq!(
        zahl("SELECT COUNT(*) FROM einsatz_personal WHERE einsatz_id = ? AND einheit_id IS NULL")
            .await,
        0
    );
}

// ---------------------------------------------------------------------------------------------
// Konflikt, Katalog, Mandant
// ---------------------------------------------------------------------------------------------

/// Zweiter Import bei aktivem Kopf: 409, nichts angelegt. Einmal wie im Betrieb in
/// `write_retry!`, einmal im Autocommit: dort hielte keine Rücknahme einen späten Abbruch
/// verdeckt, die Prüfung muss also vor dem ersten Schreiben stehen.
#[tokio::test]
async fn zweiter_import_ist_409_und_schreibt_nichts() {
    let pool = crate::db::test_pool().await;
    let o = org_mit_admin(&pool, 1).await;
    importieren(&pool, &o, jetzt())
        .await
        .expect("erster Import");
    let vorher = bild(&pool).await;

    erwarte_status(importieren(&pool, &o, jetzt()).await, 409, "bereits");
    assert_eq!(bild(&pool).await, vorher);

    let mut conn = pool.acquire().await.unwrap();
    let autocommit = importieren_tx(&mut conn, o.org, o.admin, DemoLage::Starkregen, jetzt()).await;
    drop(conn);
    erwarte_status(autocommit, 409, "bereits");
    assert_eq!(
        bild(&pool).await,
        vorher,
        "im Autocommit nichts geschrieben"
    );
}

/// Ein aktiver Import einer fremden Organisation sperrt die eigene nicht (Spec
/// „Import je Organisation“).
#[tokio::test]
async fn aktiver_import_einer_fremden_org_sperrt_nicht() {
    let pool = crate::db::test_pool().await;
    let a = org_mit_admin(&pool, 1).await;
    let b = org_mit_admin(&pool, 2).await;
    let erg_b = importieren(&pool, &b, jetzt()).await.expect("Import B");

    let erg_a = importieren(&pool, &a, jetzt()).await.expect("Import A");

    assert_ne!(erg_a.einsatz_id, erg_b.einsatz_id);
    assert_eq!(
        anzahl(
            &pool,
            "SELECT COUNT(*) FROM demo_import WHERE entfernt_at IS NULL AND org_id >= ?",
            0
        )
        .await,
        2
    );
}

/// Review-Punkt (a) aus 4.1, Ende zu Ende: ein deaktivierter Einheitstyp ist 422, die Meldung
/// nennt ihn, und die Datenbank ist danach zeilengleich — kein Einsatz, kein Kopf, keine
/// Stammdaten. Dazu die Autocommit-Probe: die Kataloge werden vor dem ersten Schreiben
/// aufgelöst.
#[tokio::test]
async fn deaktivierter_einheitstyp_ist_422_und_schreibt_nichts() {
    let pool = crate::db::test_pool().await;
    let o = org_mit_admin(&pool, 1).await;
    let n = sqlx::query("UPDATE einheit_typ SET aktiv = 0 WHERE org_id = ? AND label = 'Gruppe'")
        .bind(o.org)
        .execute(&pool)
        .await
        .unwrap()
        .rows_affected();
    assert_eq!(n, 1);
    let vorher = bild(&pool).await;

    erwarte_status(
        importieren(&pool, &o, jetzt()).await,
        422,
        "Katalogeintrag fehlt: Einheitstyp «Gruppe»",
    );
    assert_eq!(bild(&pool).await, vorher);

    let mut conn = pool.acquire().await.unwrap();
    let autocommit = importieren_tx(&mut conn, o.org, o.admin, DemoLage::Starkregen, jetzt()).await;
    drop(conn);
    erwarte_status(autocommit, 422, "Einheitstyp «Gruppe»");
    assert_eq!(
        bild(&pool).await,
        vorher,
        "im Autocommit nichts geschrieben"
    );
}

/// Task 4.5 (Atomarität, Spec „Import ist atomar“/Scenario „Abbruch mitten im Import“): ein
/// Fehler, der erst NACH etlichen Schreibungen entsteht, rollt den gesamten Import zurück.
/// Ein deaktivierter Katalogeintrag (Vorschlag aus dem Brief) taugt dafür nicht — der scheitert
/// schon in `katalog::aufloesen_tx`, bevor überhaupt geschrieben wurde (siehe
/// `deaktivierter_einheitstyp_ist_422_und_schreibt_nichts` oben). Stattdessen ein
/// `TEMP TRIGGER` auf `lagebericht`, dem Muster von
/// `entfernen_tests::anderer_fehler_bricht_den_ganzen_vorgang_ab` folgend: Der Lagebericht
/// (`s(60, Vorgang::Lagebericht(LAGEBERICHT))`) ist die einzige Stelle im Drehbuch, die dort
/// schreibt, und liegt bei T−60 von T−292 (frühester Schritt) bis T−10 (letzter Schritt) —
/// also spät, NACHDEM Einsatz, Kopf, alle Stammdaten, beide Gefahrengebiete, UHS, BR, Betreuung,
/// der Befehl, mehrere Meldungen/Aufträge und zwei Erinnerungen längst geschrieben sind. Der
/// Nachweis, dass der Fehler wirklich aus diesem späten Schritt stammt (und nicht aus einem viel
/// früheren gleichnamigen Trigger-Text), ist der Meldungswortlaut selbst — ein
/// Autocommit-freier Beleg, wie im Brief vorgesehen. `test_pool()` hält genau eine Verbindung
/// (`max_connections(1)`), auf der auch `write_retry!` seine Transaktion öffnet: das TEMP
/// TRIGGER der vorbereitenden `execute(&pool)`-Anweisung bleibt für die Dauer des Tests auf
/// derselben Verbindung sichtbar (wie im entfernen_tests-Vorbild).
#[tokio::test]
async fn fehler_spaet_im_drehbuch_bricht_den_import_atomar_ab() {
    let pool = crate::db::test_pool().await;
    let o = org_mit_admin(&pool, 1).await;
    sqlx::query(
        "CREATE TEMP TRIGGER lagebericht_nicht_anlegen BEFORE INSERT ON lagebericht \
         BEGIN SELECT RAISE(ABORT, 'Testfehler: Lagebericht'); END",
    )
    .execute(&pool)
    .await
    .unwrap();

    let vorher = bild(&pool).await;

    let ergebnis = importieren(&pool, &o, jetzt()).await;
    match &ergebnis {
        Err(AppError::Database(e)) => assert!(
            e.to_string().contains("Testfehler: Lagebericht"),
            "Fehler stammt nicht aus dem späten Schritt: {e}"
        ),
        andere => {
            panic!("erwartet: Datenbankfehler aus dem Lagebericht-Trigger, bekommen: {andere:?}")
        }
    }

    assert_eq!(
        bild(&pool).await,
        vorher,
        "nach dem Abbruch: kein Demo-Einsatz, keine Demo-Stammdaten, kein Kopf"
    );
}

/// Der Admin muss zur Organisation gehören, in die importiert wird: sonst landete der Einsatz
/// in seiner Org, Kopf und Stammdaten in der anderen.
#[tokio::test]
async fn admin_einer_fremden_org_ist_internal_und_schreibt_nichts() {
    let pool = crate::db::test_pool().await;
    let a = org_mit_admin(&pool, 1).await;
    let b = org_mit_admin(&pool, 2).await;
    let vorher = bild(&pool).await;

    let fremd = Org {
        org: a.org,
        admin: b.admin,
    };
    erwarte_status(importieren(&pool, &fremd, jetzt()).await, 500, "Org");
    assert_eq!(bild(&pool).await, vorher);
}

/// Mit dem echten `bootstrap_admin` hat eine frische Org alles, was der Import braucht.
#[tokio::test]
async fn import_in_frisch_gebootstrappter_org() {
    let pool = crate::db::test_pool().await;
    crate::auth::bootstrap::bootstrap_admin(&pool, "Musterstadt", "admin", Some("startpw12"))
        .await
        .unwrap();
    let (org, admin): (i64, i64) =
        sqlx::query_as("SELECT org_id, id FROM benutzer WHERE benutzername = 'admin'")
            .fetch_one(&pool)
            .await
            .unwrap();

    let erg = importieren(&pool, &Org { org, admin }, jetzt())
        .await
        .expect("Import in der gebootstrappten Org");
    assert_eq!(
        etb(&pool, erg.einsatz_id).await.len(),
        erwartete_etb().len()
    );
}

// ---------------------------------------------------------------------------------------------
// Rundlauf
// ---------------------------------------------------------------------------------------------

/// Importieren → Entfernen → Importieren gegen das aktuelle Schema: alle drei gelingen, der
/// zweite Bericht ist gleich dem ersten, und der neue Einsatz liegt über der gesperrten ID
/// des entfernten (D6).
#[tokio::test]
async fn rundlauf_import_entfernen_import() {
    let pool = crate::db::test_pool().await;
    let o = org_mit_admin(&pool, 1).await;

    let erster = importieren(&pool, &o, jetzt())
        .await
        .expect("erster Import");
    let entfernt = crate::write_retry!(&pool, |conn| {
        entfernen_tx(conn, o.org, DemoLage::Starkregen).await
    })
    .expect("entfernen");
    assert_eq!(entfernt.vorgang, DemoVorgang::Entfernt);
    let zweiter = importieren(&pool, &o, jetzt())
        .await
        .expect("zweiter Import");

    assert_eq!(zweiter.bericht, erster.bericht);
    assert!(zweiter.einsatz_id > erster.einsatz_id, "ID-Sperre (D6)");
    assert_ne!(zweiter.import_id, erster.import_id);
    assert_eq!(
        anzahl(
            &pool,
            "SELECT COUNT(*) FROM demo_import WHERE org_id = ? AND entfernt_at IS NULL",
            o.org
        )
        .await,
        1
    );
    assert_eq!(
        etb(&pool, zweiter.einsatz_id).await.len(),
        erwartete_etb().len()
    );
    assert!(etb(&pool, erster.einsatz_id).await.is_empty());
}

// ---------------------------------------------------------------------------------------------
// Alarmbudget (Task 4.4, D10)
// ---------------------------------------------------------------------------------------------

/// Task 4.4 (D10, Spec „Zeitachse relativ zum Importzeitpunkt“/Scenario „Kein Alarm nach dem
/// Import“): Der erste Takt des Erinnerungs-Schedulers nach dem Import darf nichts auslösen.
/// Belegt als Repo-Test in `crates/lifeline-fachmodule/src/demo/` statt als Integrationstest:
/// `erinnerung::scheduler::tick_einmal` und `live::LiveHub` sind crate-interne Bausteine ohne
/// HTTP-Route (die kommt erst in Block 5), und die vorhandenen Scheduler-Repo-Tests
/// (`erinnerung/scheduler.rs`) rufen sie genauso direkt — ein Integrationstest müsste denselben
/// Weg über `lifeline_hub::` nachbauen, ohne einen echten Endpunkt zusätzlich zu prüfen.
///
/// **Tragend sind zwei Zusicherungen, dazu die Gegenprobe:** `ausgeloest == 0` beim ersten Takt
/// — das trifft auf die zwei vergangenen, ERLEDIGT angelegten Erinnerungen
/// (`lagebesprechung` T−120, `abloesung` T−45; die dritte, `naechste_lagebesprechung` T+20, ist
/// offen, aber noch nicht fällig) — und der leere Live-Kanal (kein Ereignis irgendeines Tags
/// beim abonnierten Demo-Einsatz). Die Gegenprobe ist der zweite Takt (`jetzt + 25 min`): Er
/// löst die eine künftige Erinnerung tatsächlich aus und zeigt damit, dass der Test den
/// Scheduler wirklich treffen kann, statt nur an ihm vorbeizulaufen (siehe
/// `block-4.3-report.md` für die drei Erinnerungen).
///
/// Die Eskalations-Zählung daneben (`meldung.eskaliert = 1`) ist mit dem heutigen Drehbuch
/// vakuos: es legt keine Auto-Frist-Erinnerung an einer Meldung oder einem Auftrag an. Sie steht
/// als Riegel gegen eine künftige Drehbuch-Erweiterung. Ablösungsschichten trägt die Lage seit
/// LLH-2316 (ADR-0164); ihre Fristen liegen alle nach dem ersten Takt.
///
/// `jetzt` ist nahe an der echten Uhr (wie `tests/demo_daten.rs::demo_importieren`), nicht das
/// feste Test-`JETZT` dieser Datei: Der Test bildet damit genau das Risiko nach, gegen das D10
/// gebaut ist — Import und erster Scheduler-Takt kurz hintereinander im echten Betrieb.
///
/// Mutationsprobe (nicht committet): eine der beiden vergangenen Erinnerungen nach dem Import
/// per `UPDATE erinnerung SET status = 'offen' WHERE titel = 'Lagebesprechung vorbereiten'`
/// wieder auf offen gesetzt → `ausgeloest` beim ersten Takt wird 1 statt 0, der Test schlägt rot
/// fehl.
#[tokio::test]
async fn scheduler_takt_nach_import_loest_nichts_aus() {
    let pool = crate::db::test_pool().await;
    let o = org_mit_admin(&pool, 1).await;
    let jetzt_uhr = chrono::Utc::now().naive_utc();
    let erg = importieren(&pool, &o, jetzt_uhr).await.expect("Import");

    let live = crate::live::LiveHub::new();
    let mut rx = live.abonniere(erg.einsatz_id);

    // Erster Takt, praktisch im selben Moment wie der Import: null Auslösungen.
    let ausgeloest =
        crate::erinnerung::scheduler::tick_einmal(&pool, &live, jetzt_uhr.and_utc()).await;
    assert_eq!(ausgeloest, 0, "kein Alarm auf Vorrat (D10)");

    // Riegel gegen eine künftige Drehbuch-Erweiterung, mit dem HEUTIGEN Drehbuch vakuos: D10
    // legt bewusst keine Auto-Frist-Erinnerung an, also gibt es keine Meldung mit eskaliert = 1
    // — diese Zählung kann am aktuellen Szenario gar nicht rot werden, sie hält nur fest, was
    // eine spätere Erweiterung nicht unbemerkt brechen darf. Tragend ist `ausgeloest == 0` oben.
    let eskalierte: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM meldung WHERE einsatz_id = ? AND eskaliert = 1")
            .bind(erg.einsatz_id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(eskalierte, 0, "keine Eskalation");

    // Ablösungsfristen gibt es seit LLH-2316 (ADR-0164): keine davon ist beim ersten Takt fällig,
    // das belegt `ausgeloest == 0` oben; die 30-Minuten-Regel prüft
    // `keine_alarmstufe_in_den_ersten_30_minuten`.

    // Rückmeldung überfällig (LLH-1425): beim Import ist seit LLH-2512 keine Rückmeldung
    // überfällig (der Logistiktrupp ruht nach seiner Ablösung, der Erkundungstrupp hat sich nach
    // der Übernahme gemeldet); also ist nichts vorgemerkt. Das Vormerken selbst prüft
    // `rueckmeldung::tests`; dieser Takt bleibt trotzdem still (`ausgeloest == 0` oben).
    let vorgemerkt: Vec<String> = sqlx::query_scalar(
        "SELECT name FROM einsatz_einheit WHERE einsatz_id = ? \
         AND (rueckmeldung_ueberfaellig_meldung_id IS NOT NULL \
              OR rueckmeldung_ueberfaellig_eintreffen_at IS NOT NULL) ORDER BY id",
    )
    .bind(erg.einsatz_id)
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        vorgemerkt,
        Vec::<String>::new(),
        "beim Import ist keine Rückmeldung überfällig"
    );

    // Kein empfangenes Live-Ereignis, gleich welchen Tags.
    let mut empfangen = Vec::new();
    while let Ok(n) = rx.try_recv() {
        empfangen.push(n.event.as_str().to_string());
    }
    assert!(
        empfangen.is_empty(),
        "unerwartete Live-Ereignisse: {empfangen:?}"
    );

    // Zweiter Takt: der Test kann den Scheduler wirklich treffen — genau die eine künftige
    // Erinnerung (T+20) löst jetzt aus.
    let spaeter = jetzt_uhr + chrono::Duration::minutes(25);
    let ausgeloest =
        crate::erinnerung::scheduler::tick_einmal(&pool, &live, spaeter.and_utc()).await;
    assert_eq!(ausgeloest, 1, "die eine künftige Erinnerung (T+20)");
    let mut alle = Vec::new();
    while let Ok(n) = rx.try_recv() {
        alle.push(n.event.as_str().to_string());
    }
    assert_eq!(
        alle.iter().filter(|e| *e == "erinnerung").count(),
        1,
        "genau die eine Erinnerung: {alle:?}"
    );
    // Daneben nur Benachrichtigungen: „Erinnerung fällig“ an ihre Empfänger (LLH-1209) und
    // „Rückmeldung überfällig“ für Rückmeldungen, deren Frist erst nach dem Import ablief
    // (LLH-1425).
    assert!(
        alle.iter()
            .all(|e| e == "erinnerung" || e == "benachrichtigung"),
        "kein anderes Ereignis auf demselben Takt: {alle:?}"
    );
}

/// Die fachlichen ETB-Typen des Rumpfs kommen beide vor (Pflicht-Typen der Spec).
#[test]
fn drehbuch_traegt_lage_und_entscheidung() {
    let arten: Vec<EtbArt> = DREHBUCH
        .iter()
        .filter_map(|s| match s.vorgang {
            Vorgang::Etb { art, .. } => Some(art),
            _ => None,
        })
        .collect();
    assert!(arten.contains(&EtbArt::Lage));
    assert!(arten.contains(&EtbArt::Entscheidung));
}

/// LLH-1122: ohne Vorgabe der Organisation bekommt der Demo-Einsatz das Szenario-Modell als
/// Vorgabe (Kopie); hat die Org eine, bleibt deren Kopie aus der Anlage.
#[tokio::test]
async fn demo_einsatz_bekommt_ein_schichtmodell() {
    let pool = crate::db::test_pool().await;
    let o = org_mit_admin(&pool, 1).await;
    let erg = importieren(&pool, &o, jetzt()).await.expect("importieren");
    let kopie: (String, String) =
        sqlx::query_as("SELECT bezeichnung, typ FROM einsatz_schichtmodell WHERE einsatz_id = ?")
            .bind(erg.einsatz_id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(
        kopie,
        (
            szenario::SCHICHTMODELL_BEZEICHNUNG.to_string(),
            "wechselzeiten".to_string()
        )
    );

    let pool = crate::db::test_pool().await;
    let o = org_mit_admin(&pool, 1).await;
    sqlx::query(
        "INSERT INTO schichtmodell (org_id, bezeichnung, typ, rhythmus_minuten, ist_vorgabe) \
         VALUES (?, 'Sanitätsdienst', 'rhythmus', 360, 1)",
    )
    .bind(o.org)
    .execute(&pool)
    .await
    .unwrap();
    let erg = importieren(&pool, &o, jetzt()).await.expect("importieren");
    let bezeichnung: String =
        sqlx::query_scalar("SELECT bezeichnung FROM einsatz_schichtmodell WHERE einsatz_id = ?")
            .bind(erg.einsatz_id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(
        bezeichnung, "Sanitätsdienst",
        "die Org-Vorgabe bleibt die des Demo-Einsatzes"
    );
}

// ---------------------------------------------------------------------------------------------
// LLH-2316: Module, die bis dahin leer blieben
// ---------------------------------------------------------------------------------------------

async fn zahl(pool: &SqlitePool, sql: &str, einsatz_id: i64) -> i64 {
    sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(einsatz_id)
        .fetch_one(pool)
        .await
        .unwrap()
}

/// Nachforderungen in drei Stufen, eine Feldküche mit laufendem Zeitfenster, Tiere und Schäden
/// (Entwurf LLH-2316, „Starkregen“). Die eingetroffene Nachforderung ist nicht übernommen: sie ist
/// die Ausgangslage der Übung „Material übernehmen“.
#[tokio::test]
async fn starkregen_traegt_nachforderung_verpflegung_tiere_schaeden() {
    let pool = crate::db::test_pool().await;
    let o = org_mit_admin(&pool, 1).await;
    let e = importieren(&pool, &o, jetzt())
        .await
        .expect("Import")
        .einsatz_id;
    let n = |sql: &'static str| zahl(&pool, sql, e);

    assert_eq!(
        n("SELECT COUNT(*) FROM nachforderung WHERE einsatz_id = ?").await,
        3
    );
    assert_eq!(
        n("SELECT COUNT(*) FROM nachforderung WHERE einsatz_id = ? AND status = 'angefordert'")
            .await,
        1
    );
    let eta: String = sqlx::query_scalar(
        "SELECT eintreffen_erwartet_at FROM nachforderung \
         WHERE einsatz_id = ? AND status = 'zugesagt'",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(eta, zeit_vor(-45), "Eintreffen in 45 Minuten");
    assert_eq!(
        n(
            "SELECT COUNT(*) FROM nachforderung n WHERE n.einsatz_id = ? \
           AND n.status = 'eingetroffen' AND NOT EXISTS \
           (SELECT 1 FROM einsatz_material m WHERE m.nachforderung_id = n.id)"
        )
        .await,
        1,
        "eingetroffen, nicht übernommen"
    );

    assert_eq!(
        n("SELECT COUNT(*) FROM verpflegungsstelle WHERE einsatz_id = ? AND status = 'aktiv'")
            .await,
        1
    );
    assert_eq!(
        n("SELECT COUNT(*) FROM verpflegung_zeitfenster WHERE einsatz_id = ?").await,
        2
    );
    let laufend: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM verpflegung_zeitfenster \
         WHERE einsatz_id = ? AND von_at <= ? AND bis_at > ?",
    )
    .bind(e)
    .bind(JETZT)
    .bind(JETZT)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(laufend, 1, "ein laufendes Zeitfenster");
    assert_eq!(
        n("SELECT COUNT(*) FROM verpflegung_zeitfenster_stelle zs \
           JOIN verpflegung_zeitfenster z ON z.id = zs.zeitfenster_id WHERE z.einsatz_id = ?")
        .await,
        2,
        "beide Fenster an der Stelle"
    );
    assert_eq!(
        n("SELECT COUNT(*) FROM verpflegung_ausgabe WHERE einsatz_id = ?").await,
        2,
        "Frühstück und Mittagessen (LLH-2512)"
    );

    assert_eq!(
        n("SELECT COUNT(*) FROM einsatz_tier WHERE einsatz_id = ? \
           AND status = 'aktiv' AND halter_person_id IS NOT NULL")
        .await,
        1
    );
    assert_eq!(
        n("SELECT COUNT(*) FROM einsatz_tier WHERE einsatz_id = ? AND status = 'vermisst'").await,
        1
    );
    assert_eq!(
        n(
            "SELECT COUNT(*) FROM einsatz_schaden WHERE einsatz_id = ? AND status = 'offen' \
           AND lat IS NOT NULL AND gefahrenart IS NOT NULL"
        )
        .await,
        1
    );
    assert_eq!(
        n("SELECT COUNT(*) FROM einsatz_schaden WHERE einsatz_id = ? \
           AND status = 'uebergeben' AND uebergeben_an IS NOT NULL")
        .await,
        1
    );
}

/// Ablösung (Entwurf LLH-2316): eine vollzogene, zwei laufende Schichten mit Fälligkeit fest
/// relativ zum Import. Der Import um 17:50 Ortszeit liegt kurz vor der Wechselzeit 18:00 des
/// Schichtmodells: eine daraus berechnete Fälligkeit käme in zehn Minuten.
#[tokio::test]
async fn starkregen_hat_laufende_und_vollzogene_abloesung() {
    let pool = crate::db::test_pool().await;
    let o = org_mit_admin(&pool, 1).await;
    // 16:50 UTC = 17:50 in Berlin (Winterzeit).
    let um = crate::zeit::parse("2026-12-05 16:50:00").unwrap();
    let in_min = |m: i64| crate::zeit::formatiere(um + chrono::Duration::minutes(m));
    let e = importieren(&pool, &o, um).await.expect("Import").einsatz_id;

    let n = |sql: &'static str| zahl(&pool, sql, e);
    assert_eq!(
        n("SELECT COUNT(*) FROM einsatz_abloesung WHERE einsatz_id = ? AND status = 'abgeloest'")
            .await,
        1
    );
    let laufend: Vec<(String, String, i64)> = sqlx::query_as(
        "SELECT ee.name, a.faellig_at, \
           (SELECT COUNT(*) FROM einsatz_abloesung_abloeser x WHERE x.abloesung_id = a.id) \
         FROM einsatz_abloesung a JOIN einsatz_einheit ee ON ee.id = a.einheit_id \
         WHERE a.einsatz_id = ? AND a.status = 'laufend' ORDER BY a.faellig_at",
    )
    .bind(e)
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        laufend,
        vec![
            ("Rettungsstaffel".to_string(), in_min(90), 1),
            ("Erkundungstrupp Mühlbach".to_string(), in_min(420), 0),
        ]
    );
    // Der Planungshinweis (Vorlauf 120 min) der bald fälligen Schicht ist nicht schon beim Import
    // fällig: ihr Ablöser ist eingeplant.
    let planung_faellig: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM erinnerung WHERE einsatz_id = ? AND bezug_typ = ? \
         AND status = 'offen' AND faellig_at <= ?",
    )
    .bind(e)
    .bind(crate::kommunikation::OBJEKT_ABLOESUNG_PLANUNG)
    .bind(in_min(0))
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(planung_faellig, 0);
}

/// Einheit ohne Fahrzeug mit Status von Hand (Ausgangslage der Geräte-Übung „Auftrag an die
/// Einheit“, LLH-2316).
#[tokio::test]
async fn erkundungstrupp_ohne_fahrzeug_traegt_handstatus() {
    let pool = crate::db::test_pool().await;
    let o = org_mit_admin(&pool, 1).await;
    let e = importieren(&pool, &o, jetzt())
        .await
        .expect("Import")
        .einsatz_id;
    let (fahrzeuge, fms, kraefte): (i64, Option<i64>, i64) = sqlx::query_as(
        "SELECT (SELECT COUNT(*) FROM einsatz_fahrzeug f WHERE f.einheit_id = ee.id), \
           (SELECT s.fms_anker FROM fahrzeug_status s WHERE s.id = ee.status_id), \
           (SELECT COUNT(*) FROM einsatz_personal p WHERE p.einheit_id = ee.id) \
         FROM einsatz_einheit ee WHERE ee.einsatz_id = ? AND ee.name = 'Erkundungstrupp Mühlbach'",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!((fahrzeuge, fms, kraefte), (0, Some(4), 2));
}

/// Einsatzort in der Unterstadt (LLH-2316): „Wetter & Pegel“ zeigt das Wetter am Ort. Die
/// Koordinate liegt bei den Gefahrengebieten der Lagekarte, nicht vertauscht.
#[tokio::test]
async fn starkregen_hat_einsatzort_bei_der_lagekarte() {
    let pool = crate::db::test_pool().await;
    let o = org_mit_admin(&pool, 1).await;
    let e = importieren(&pool, &o, jetzt())
        .await
        .expect("Import")
        .einsatz_id;
    let (ort, lat, lon): (Option<String>, Option<f64>, Option<f64>) = sqlx::query_as(
        "SELECT einsatzort, einsatzort_lat, einsatzort_lon FROM einsatz WHERE id = ?",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert!(ort.is_some_and(|o| o.contains("Musterstadt")));
    let (lat, lon) = (lat.unwrap(), lon.unwrap());
    assert!((50.94..50.97).contains(&lat), "Breite {lat}");
    assert!((10.23..10.27).contains(&lon), "Länge {lon}");
}

/// ADR-0164: In den ersten 30 Minuten nach dem Import entsteht nichts der Stufe Alarm. Hinweise
/// (Vorwarnung, überfällige Rückmeldung, Erinnerung) dürfen nach dem ersten Takt kommen; die
/// Gegenprobe verlangt, dass wenigstens einer entsteht, sonst träfe der Test den Scheduler nicht.
/// `jetzt` nahe an der echten Uhr wie [`scheduler_takt_nach_import_loest_nichts_aus`].
#[tokio::test]
async fn keine_alarmstufe_in_den_ersten_30_minuten() {
    let pool = crate::db::test_pool().await;
    let o = org_mit_admin(&pool, 1).await;
    let jetzt_uhr = chrono::Utc::now().naive_utc();
    let e = importieren(&pool, &o, jetzt_uhr)
        .await
        .expect("Import")
        .einsatz_id;
    let live = crate::live::LiveHub::new();
    for minute in 0..30 {
        let takt = jetzt_uhr + chrono::Duration::minutes(minute);
        crate::erinnerung::scheduler::tick_einmal(&pool, &live, takt.and_utc()).await;
    }
    let arten: Vec<String> =
        sqlx::query_scalar("SELECT art FROM benachrichtigung WHERE einsatz_id = ?")
            .bind(e)
            .fetch_all(&pool)
            .await
            .unwrap();
    assert!(!arten.is_empty(), "Gegenprobe: kein einziger Hinweis");
    for art in &arten {
        let a = crate::benachrichtigung::BenachrichtigungArt::parse(art).expect("bekannte Art");
        assert_ne!(
            a.stufe(),
            crate::benachrichtigung::BenachrichtigungStufe::Alarm,
            "{art} in den ersten 30 Minuten: {arten:?}"
        );
    }
}

/// Eine Org mit eigener Vorgabe und langer Vorwarnung (Review LLH-2496): ihre Fristen gelten am
/// Demo-Einsatz, und eine, die schon vor dem Import fällig wäre, darf beim ersten Takt trotzdem
/// nichts auslösen (ADR-0164). Rettungsstaffel fällig in 90 min, Vorwarnung 120 → läge 30 min
/// zurück; Erkundungstrupp fällig in 420 min, Planungsvorlauf 480 → läge 60 min zurück.
#[tokio::test]
async fn org_vorgabe_mit_langer_vorwarnung_loest_beim_ersten_takt_nichts_aus() {
    let pool = crate::db::test_pool().await;
    let o = org_mit_admin(&pool, 1).await;
    sqlx::query(
        "INSERT INTO schichtmodell (org_id, bezeichnung, typ, rhythmus_minuten, ist_vorgabe, \
         vorwarnung_minuten, planungsvorlauf_minuten) \
         VALUES (?, 'Lange Vorwarnung', 'rhythmus', 720, 1, 120, 480)",
    )
    .bind(o.org)
    .execute(&pool)
    .await
    .unwrap();
    let jetzt_uhr = chrono::Utc::now().naive_utc();
    let e = importieren(&pool, &o, jetzt_uhr)
        .await
        .expect("Import")
        .einsatz_id;
    let jetzt_text = crate::zeit::formatiere(jetzt_uhr);
    let ueberfaellig: Vec<(String, String)> = sqlx::query_as(
        "SELECT bezug_typ, faellig_at FROM erinnerung WHERE einsatz_id = ? \
         AND quelle = 'auto_frist' AND status = 'offen' AND faellig_at <= ?",
    )
    .bind(e)
    .bind(&jetzt_text)
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        ueberfaellig,
        vec![],
        "offene Frist schon beim Import fällig"
    );

    let live = crate::live::LiveHub::new();
    let ausgeloest =
        crate::erinnerung::scheduler::tick_einmal(&pool, &live, jetzt_uhr.and_utc()).await;
    assert_eq!(ausgeloest, 0, "erster Takt nach dem Import");
    // Die künftigen Fristen bleiben offen: die Vorwarnung der Rettungsstaffel ist nicht verloren,
    // sie kommt nur nicht mehr — sie ist schon vorbei —, die Fälligkeit selbst bleibt.
    let offen: Vec<String> = sqlx::query_scalar(
        "SELECT bezug_typ FROM erinnerung WHERE einsatz_id = ? AND quelle = 'auto_frist' \
         AND status = 'offen' ORDER BY faellig_at",
    )
    .bind(e)
    .fetch_all(&pool)
    .await
    .unwrap();
    assert!(
        offen.iter().filter(|b| *b == "abloesung").count() == 2,
        "{offen:?}"
    );
}

/// Gegenprobe zum Stadtfest (LLH-2316): Starkregen wählt keine Reihe und hat keinen Schichtplan.
#[tokio::test]
async fn starkregen_ohne_gewaehlte_reihe_und_ohne_schichtplan() {
    let pool = crate::db::test_pool().await;
    let o = org_mit_admin(&pool, 1).await;
    let e = importieren(&pool, &o, jetzt())
        .await
        .expect("Import")
        .einsatz_id;
    let (wahl, bloecke): (i64, i64) = sqlx::query_as(
        "SELECT (SELECT COUNT(*) FROM einsatz_lagekennzahl_wahl WHERE einsatz_id = ?1), \
           (SELECT COUNT(*) FROM einsatz_planschicht WHERE einsatz_id = ?1)",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!((wahl, bloecke), (0, 0));
}

// ---------------------------------------------------------------------------------------------
// Rettungshundegruppe und mitgebrachte Katalogeinträge (LLH-2533, ADR-0174)
// ---------------------------------------------------------------------------------------------

/// Die Lage bringt die Sparten der Rettungshundeführer und die Status „Suche“/„Pause“ mit: in
/// einer Org ohne sie legt der Import sie mit Demo-Marke an, verkettet auf
/// „Rettungshundeführer“, die Status ohne FMS-Anker.
#[tokio::test]
async fn import_bringt_rettungshunde_qualifikationen_und_status_mit() {
    let pool = crate::db::test_pool().await;
    let o = org_mit_admin(&pool, 1).await;
    let erg = importieren(&pool, &o, jetzt()).await.expect("Import");

    let ketten: Vec<(String, Option<String>, i64)> = sqlx::query_as(
        "SELECT q.label, z.label, \
           EXISTS (SELECT 1 FROM demo_herkunft h WHERE h.tabelle = 'qualifikation' \
                   AND h.datensatz_id = q.id) \
         FROM qualifikation q LEFT JOIN qualifikation z ON z.id = q.schliesst_ein_id \
         WHERE q.org_id = ? AND q.label LIKE 'Rettungshundeführer%' ORDER BY q.sortier",
    )
    .bind(o.org)
    .fetch_all(&pool)
    .await
    .unwrap();
    let rh = Some("Rettungshundeführer".to_string());
    assert_eq!(
        ketten,
        vec![
            ("Rettungshundeführer".into(), None, 1),
            ("Rettungshundeführer Fläche".into(), rh.clone(), 1),
            ("Rettungshundeführer Trümmer".into(), rh.clone(), 1),
            ("Rettungshundeführer Mantrailing".into(), rh.clone(), 1),
            ("Rettungshundeführer Wasser".into(), rh, 1),
        ]
    );
    let status: Vec<(String, String, Option<i64>)> = sqlx::query_as(
        "SELECT s.label, s.kategorie, s.fms_anker FROM fahrzeug_status s \
         JOIN demo_herkunft h ON h.tabelle = 'fahrzeug_status' AND h.datensatz_id = s.id \
         WHERE s.org_id = ? ORDER BY s.sortier",
    )
    .bind(o.org)
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        status,
        vec![
            ("Suche".into(), "gebunden".into(), None),
            ("Pause".into(), "nicht_verfuegbar".into(), None),
        ]
    );
    let zeile = |art| *erg.bericht.je_art.iter().find(|z| z.art == art).unwrap();
    assert_eq!(
        (
            zeile(DemoStammdatenArt::Qualifikation).angelegt,
            zeile(DemoStammdatenArt::Einheitenstatus).angelegt
        ),
        (5, 2)
    );
}

/// Akzeptanzkriterium LLH-2533: Die Rettungshundegruppe steht mit drei Trupps, je mit Fachaufgabe
/// „Rettungshunde“ und Sparten-Soll, das ihr Hundeführer deckt; „RH-Trupp Fläche 1“ steht auf
/// „Suche“ seit T−26, „Fläche 2“ auf „Pause“, Mantrailing auf FMS 4, und Fläche 1 hat einen
/// Auftrag mit Ort.
#[tokio::test]
async fn rettungshundegruppe_mit_suche_pause_und_auftrag() {
    let pool = crate::db::test_pool().await;
    let o = org_mit_admin(&pool, 1).await;
    let e = importieren(&pool, &o, jetzt())
        .await
        .expect("Import")
        .einsatz_id;
    let trupps: Vec<(
        String,
        Option<String>,
        String,
        String,
        Option<String>,
        String,
    )> = sqlx::query_as(
        "SELECT ee.name, ee.tz_fachaufgabe, \
               (SELECT group_concat(q.label, '+') FROM json_each(ee.quali_soll) j \
                JOIN qualifikation q ON q.id = j.value ->> 'q'), \
               (SELECT group_concat(ql.label, '+') FROM einsatz_personal p \
                JOIN personal_qualifikation pq ON pq.personal_id = p.personal_id \
                JOIN qualifikation ql ON ql.id = pq.qualifikation_id \
                WHERE p.einheit_id = ee.id AND ql.label LIKE 'Rettungshundeführer %'), \
               s.label, COALESCE(ee.status_seit, '') \
             FROM einsatz_einheit ee \
             JOIN einsatz_einheit g ON g.id = ee.ueber_einheit_id \
             LEFT JOIN fahrzeug_status s ON s.id = ee.status_id \
             WHERE ee.einsatz_id = ? AND g.name = 'Rettungshundegruppe' ORDER BY ee.sortier",
    )
    .bind(e)
    .fetch_all(&pool)
    .await
    .unwrap();
    let rh = Some("rettungshunde".to_string());
    assert_eq!(
        trupps,
        vec![
            (
                "RH-Trupp Fläche 1".into(),
                rh.clone(),
                "Rettungshundeführer Fläche".into(),
                "Rettungshundeführer Fläche".into(),
                Some("Suche".into()),
                zeit_vor(26),
            ),
            (
                "RH-Trupp Fläche 2".into(),
                rh.clone(),
                "Rettungshundeführer Fläche".into(),
                "Rettungshundeführer Fläche".into(),
                Some("Pause".into()),
                zeit_vor(51),
            ),
            (
                "RH-Trupp Mantrailing".into(),
                rh,
                "Rettungshundeführer Mantrailing".into(),
                "Rettungshundeführer Mantrailing".into(),
                Some("4 – Am Einsatzort".into()),
                zeit_vor(69),
            ),
        ]
    );
    let ort: Option<String> = sqlx::query_scalar(
        "SELECT a.ort FROM auftrag a JOIN auftrag_empfaenger ae ON ae.auftrag_id = a.id \
         JOIN einsatz_einheit ee ON ee.id = ae.einheit_id \
         WHERE a.einsatz_id = ? AND ee.name = 'RH-Trupp Fläche 1'",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert!(ort.is_some_and(|o| o.contains("Mühlbach")));
}

/// ADR-0174: Ein deaktivierter Eintrag gleichen Namens bricht ab, bevor geschrieben wird; er wird
/// weder wieder aktiviert noch daneben ein zweiter angelegt.
#[tokio::test]
async fn deaktivierter_mitgebrachter_eintrag_bricht_mit_422_ab() {
    let pool = crate::db::test_pool().await;
    let o = org_mit_admin(&pool, 1).await;
    sqlx::query(
        "INSERT INTO fahrzeug_status (org_id, label, kategorie, aktiv) \
         VALUES (?, 'Suche', 'gebunden', 0)",
    )
    .bind(o.org)
    .execute(&pool)
    .await
    .unwrap();
    let vorher = bild(&pool).await;
    erwarte_status(
        importieren(&pool, &o, jetzt()).await,
        422,
        "Katalogeintrag deaktiviert: Fahrzeugstatus «Suche»",
    );
    assert_eq!(bild(&pool).await, vorher);
    assert_eq!(
        anzahl(
            &pool,
            "SELECT COUNT(*) FROM qualifikation WHERE org_id = ? AND label LIKE 'Rettungshund%'",
            o.org
        )
        .await,
        0
    );
}

/// Ein aktiver Eintrag gleichen Namens wird mitbenutzt, ohne Marke und unverändert.
#[tokio::test]
async fn vorhandene_qualifikation_wird_mitbenutzt() {
    let pool = crate::db::test_pool().await;
    let o = org_mit_admin(&pool, 1).await;
    let eigene: i64 = sqlx::query_scalar(
        "INSERT INTO qualifikation (org_id, label, sortier) \
         VALUES (?, 'Rettungshundeführer Fläche', 5) RETURNING id",
    )
    .bind(o.org)
    .fetch_one(&pool)
    .await
    .unwrap();
    let erg = importieren(&pool, &o, jetzt()).await.expect("Import");
    let (einschluss, marke): (Option<i64>, i64) = sqlx::query_as(
        "SELECT schliesst_ein_id, EXISTS (SELECT 1 FROM demo_herkunft \
           WHERE tabelle = 'qualifikation' AND datensatz_id = ?1) FROM qualifikation WHERE id = ?1",
    )
    .bind(eigene)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!((einschluss, marke), (None, 0));
    let z = *erg
        .bericht
        .je_art
        .iter()
        .find(|z| z.art == DemoStammdatenArt::Qualifikation)
        .unwrap();
    assert_eq!((z.angelegt, z.mitbenutzt), (4, 1));
}
