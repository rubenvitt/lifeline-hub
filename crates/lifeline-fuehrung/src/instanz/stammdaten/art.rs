//! Beschreibung je verteilter Stammdatenart (design.md D1, D2, D5): Tabelle, Schlüssel, Spalten
//! der Lieferung, Verweise auf andere Arten, natürlicher Schlüssel für den ersten Abgleich, wie eine
//! verwendete Zeile stillgelegt wird, und Unterlisten. Liefern und Übernehmen lesen nur diese
//! Tabelle; eine neue Art braucht hier einen Eintrag und ihre Trigger in einer Migration (der Guard
//! unten prüft beides gegeneinander).

use super::StammdatenArt;

/// Wie eine Zeile ihrer Art eindeutig heißt.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Schluessel {
    /// `id INTEGER PRIMARY KEY`, je Instanz vergeben: die Gegenseite bildet sie über die Herkunft ab.
    Id,
    /// Eine Textspalte, die mit `org_id` den Primärschlüssel bildet; sie heißt überall gleich.
    Spalte(&'static str),
    /// Genau eine Zeile je Org (`org_id` ist der Primärschlüssel).
    Org,
}

/// Ein Verweis einer Spalte auf eine Zeile einer anderen (oder derselben) Art.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Verweis {
    pub spalte: &'static str,
    pub ziel: StammdatenArt,
}

/// Eine Unterliste, die mit ihrer Elternzeile geliefert und ersetzt wird.
#[derive(Debug, Clone, Copy)]
pub struct Unterliste {
    pub tabelle: &'static str,
    pub eltern_spalte: &'static str,
    pub spalten: &'static [&'static str],
    pub verweise: &'static [Verweis],
}

/// Alles, was Liefern und Übernehmen über eine Art wissen müssen.
#[derive(Debug, Clone, Copy)]
pub struct ArtBeschreibung {
    pub art: StammdatenArt,
    pub tabelle: &'static str,
    pub schluessel: Schluessel,
    /// Spalten der Lieferung ohne `id`, `org_id` und Spalten, die nur hier gelten (Zeitstempel,
    /// „geändert von“).
    pub spalten: &'static [&'static str],
    pub verweise: &'static [Verweis],
    /// Spalte im Format `[{"q": <qualifikation_id>, "n": <anzahl>}]` (`personal::quali_soll`).
    pub quali_soll: Option<&'static str>,
    /// Natürlicher Schlüssel für den ersten Abgleich (D5), eine oder mehrere Spalten, die alle
    /// gleich sein müssen (Change `kjezbk06-stammdaten-kataloge`, D3); leer = nie abgleichen
    /// (Konten) oder der Schlüssel ist ohnehin gleich ([`Schluessel::Spalte`], [`Schluessel::Org`]).
    pub natuerlich: &'static [&'static str],
    /// Spalte und Wert, mit denen eine verwendete Zeile stillgelegt wird, wenn die Quelle sie
    /// löscht; `None` = die Zeile wird gelöscht.
    pub stilllegen: Option<(&'static str, &'static str)>,
    /// Nur dieser Teil der Tabelle ist die Art, als SQL-Bedingung über ihre Spalten (D2 der Change
    /// `kjezbk06-stammdaten-kataloge`): Sprechgruppen nur im Org-Katalog. Gilt beim Liefern, im
    /// ersten Abgleich und in den Log-Triggern der Migration; eine Konstante dieser Datei.
    pub bereich: Option<&'static str>,
    /// Markierung, die es je Org nur einmal gibt (`ist_vorgabe`, `zustaendig`). Trägt die gelieferte
    /// Zeile sie, verlieren die übrigen Zeilen der Org sie bei der Übernahme (D4 der Change
    /// `kjezbk06-stammdaten-kataloge`).
    pub exklusiv: Option<&'static str>,
    pub unterlisten: &'static [Unterliste],
}

/// Spalten von `org_einstellungen`, die je Instanz gelten und nie verteilt werden (LLH-2131,
/// Entwurf `docs/superpowers/specs/2026-11-25-tp87hv3e-fremdebenen-lan-elw-design.md`). Der
/// Schutz-Trigger `org_einstellungen_schutz_u` lässt eine Änderung nur dieser Spalten auch an einer
/// Zeile vom Hub durch (`migrations/0396_org_einstellungen_schutz_lokal.sql`); jede Spalte der
/// Tabelle steht entweder hier oder in der Beschreibung der Art (Test
/// `jede_spalte_der_org_einstellungen_ist_verteilt_oder_lokal`).
pub const ORG_EINSTELLUNGEN_LOKAL: &[&str] = &[
    // Das LAN der Instanz ist ein anderes Netz als das des Hubs (ADR-0102).
    "fremdebenen_lan_erlaubt",
    // Eine Adresse im Netz der Instanz (LLH-2183): die LAN-Adresse des Hubs zeigt im Netz des ELW
    // auf einen anderen Rechner, und ein Hub bestimmte sonst Abrufziele im Netz des ELW.
    "geocoder_url",
    // Lokale Benutzer-id, wie `geaendert_von`.
    "ortung_bestaetigt_von",
    "geaendert_at",
    "geaendert_von",
];

const FAHRZEUG: StammdatenArt = StammdatenArt::Fahrzeug;
const PERSONAL: StammdatenArt = StammdatenArt::Personal;
const MATERIAL: StammdatenArt = StammdatenArt::Material;
const SCHICHTMODELL: StammdatenArt = StammdatenArt::Schichtmodell;
const EINSATZ_VORLAGE: StammdatenArt = StammdatenArt::EinsatzVorlage;

/// Reihenfolge der Übernahme: wer verwiesen wird, kommt vorher. Verweise auf die eigene Art
/// (Qualifikation, Vorlage) setzt erst der zweite Durchgang.
pub const BESCHREIBUNGEN: &[ArtBeschreibung] = &[
    ArtBeschreibung {
        art: StammdatenArt::Konto,
        tabelle: "benutzer",
        schluessel: Schluessel::Id,
        spalten: &[
            "benutzername",
            "anzeigename",
            "system_rolle",
            "org_rolle",
            "aktiv",
        ],
        verweise: &[],
        quali_soll: None,
        natuerlich: &[],
        stilllegen: Some(("aktiv", "0")),
        bereich: None,
        exklusiv: None,
        unterlisten: &[],
    },
    ArtBeschreibung {
        art: StammdatenArt::OrgEinstellungen,
        tabelle: "org_einstellungen",
        schluessel: Schluessel::Org,
        spalten: &[
            "zeitzone",
            "zeitdarstellung",
            "einheiten",
            "koordinatenformat",
            "retention_dauer_tage",
            "etb_nummer_praefix",
            "meldung_nummer_praefix",
            "auftrag_nummer_praefix",
            "meldung_bestaetigung_frist_min",
            "auftrag_quittierung_frist_min",
            "auto_etb_eintraege",
            "rueckmeldung_frist_min",
            "br_wartezeit_schwelle_min",
            "einsatz_nummer_praefix",
            "skelett_dauer_tage",
            "nachbereitung_tage",
            // Helfer-App: der Schalter gilt am Spiegel wie am Hub. `ortung_bestaetigt_von` ist eine
            // lokale Benutzer-id und bleibt wie `geaendert_von` daheim.
            "ortung_im_einsatz",
            "ortung_personen",
            "ortung_bestaetigt_at",
            // PZC-Liste (LLH-2549): am Spiegel gilt dieselbe Leitstelle wie am Hub.
            "pzc_liste",
            // Vorsichtung der Helfer-App (LLH-2449): dieselbe Vorgabe wie am Hub.
            "vorsichtung_verfahren",
            // Trainingsmodus (LLH-2715): die Organisation entscheidet ihn am Hub.
            "trainingsmodus",
        ],
        verweise: &[],
        quali_soll: None,
        natuerlich: &[],
        stilllegen: None,
        bereich: None,
        exklusiv: None,
        unterlisten: &[],
    },
    ArtBeschreibung {
        art: StammdatenArt::ModulEinstellung,
        tabelle: "org_modul_einstellung",
        schluessel: Schluessel::Spalte("modul_key"),
        spalten: &["benoetigte_rolle", "sichtbar"],
        verweise: &[],
        quali_soll: None,
        natuerlich: &[],
        stilllegen: None,
        bereich: None,
        exklusiv: None,
        unterlisten: &[],
    },
    ArtBeschreibung {
        art: StammdatenArt::Fuehrungsfunktion,
        tabelle: "org_fuehrungsfunktion",
        schluessel: Schluessel::Spalte("funktion"),
        spalten: &["label", "aktiv"],
        verweise: &[],
        quali_soll: None,
        natuerlich: &[],
        stilllegen: None,
        bereich: None,
        exklusiv: None,
        unterlisten: &[],
    },
    ArtBeschreibung {
        art: StammdatenArt::FahrzeugStatus,
        tabelle: "fahrzeug_status",
        schluessel: Schluessel::Id,
        spalten: &[
            "label",
            "kategorie",
            "farbe",
            "fms_anker",
            "sortier",
            "aktiv",
            "zeitachse_marke",
        ],
        verweise: &[],
        quali_soll: None,
        natuerlich: &["label"],
        stilllegen: Some(("aktiv", "0")),
        bereich: None,
        exklusiv: None,
        unterlisten: &[],
    },
    ArtBeschreibung {
        art: StammdatenArt::PersonalStatus,
        tabelle: "personal_status",
        schluessel: Schluessel::Id,
        spalten: &[
            "label",
            "kategorie",
            "farbe",
            "sortier",
            "aktiv",
            "zeitachse_marke",
            "pause",
        ],
        verweise: &[],
        quali_soll: None,
        natuerlich: &["label"],
        stilllegen: Some(("aktiv", "0")),
        bereich: None,
        exklusiv: None,
        unterlisten: &[],
    },
    ArtBeschreibung {
        art: StammdatenArt::Qualifikation,
        tabelle: "qualifikation",
        schluessel: Schluessel::Id,
        spalten: &["label", "sortier", "aktiv", "schliesst_ein_id"],
        verweise: &[Verweis {
            spalte: "schliesst_ein_id",
            ziel: StammdatenArt::Qualifikation,
        }],
        quali_soll: None,
        natuerlich: &["label"],
        stilllegen: Some(("aktiv", "0")),
        bereich: None,
        exklusiv: None,
        unterlisten: &[],
    },
    ArtBeschreibung {
        art: StammdatenArt::EinheitTyp,
        tabelle: "einheit_typ",
        schluessel: Schluessel::Id,
        spalten: &[
            "label",
            "soll_fuehrer",
            "soll_unterfuehrer",
            "soll_mannschaft",
            "sortier",
            "aktiv",
            "quali_soll",
        ],
        verweise: &[],
        quali_soll: Some("quali_soll"),
        natuerlich: &["label"],
        stilllegen: Some(("aktiv", "0")),
        bereich: None,
        exklusiv: None,
        unterlisten: &[],
    },
    ArtBeschreibung {
        art: FAHRZEUG,
        tabelle: "fahrzeug",
        schluessel: Schluessel::Id,
        spalten: &[
            "funkrufname",
            "fahrzeugtyp",
            "traegerorganisation",
            "kennzeichen",
            "opta",
            "standort",
            "fms_issi",
            "sondersignal",
            "tragenkapazitaet",
            "staerke_fuehrer",
            "staerke_unterfuehrer",
            "staerke_mannschaft",
            "bemerkung",
            "dienststatus",
        ],
        verweise: &[],
        quali_soll: None,
        natuerlich: &["funkrufname"],
        stilllegen: Some(("dienststatus", "ausser_dienst")),
        bereich: None,
        exklusiv: None,
        unterlisten: &[],
    },
    ArtBeschreibung {
        art: MATERIAL,
        tabelle: "material",
        schluessel: Schluessel::Id,
        spalten: &[
            "bezeichnung",
            "kategorie",
            "bestandsnummer",
            "traegerorganisation",
            "standort",
            "bemerkung",
            "dienststatus",
            "art",
        ],
        verweise: &[],
        quali_soll: None,
        natuerlich: &["bestandsnummer"],
        stilllegen: Some(("dienststatus", "ausser_dienst")),
        bereich: None,
        exklusiv: None,
        unterlisten: &[],
    },
    ArtBeschreibung {
        art: PERSONAL,
        tabelle: "personal",
        schluessel: Schluessel::Id,
        spalten: &[
            "benutzer_id",
            "name",
            "personalnummer",
            "traegerorganisation",
            "telefon",
            "staerke_position",
            "bemerkung",
            "dienststatus",
        ],
        verweise: &[Verweis {
            spalte: "benutzer_id",
            ziel: StammdatenArt::Konto,
        }],
        quali_soll: None,
        natuerlich: &["personalnummer"],
        stilllegen: Some(("dienststatus", "ausser_dienst")),
        bereich: None,
        exklusiv: None,
        unterlisten: &[Unterliste {
            tabelle: "personal_qualifikation",
            eltern_spalte: "personal_id",
            spalten: &["qualifikation_id"],
            verweise: &[Verweis {
                spalte: "qualifikation_id",
                ziel: StammdatenArt::Qualifikation,
            }],
        }],
    },
    ArtBeschreibung {
        art: StammdatenArt::EinheitVorlage,
        tabelle: "einheit_vorlage",
        schluessel: Schluessel::Id,
        spalten: &[
            "name",
            "typ_id",
            "ueber_vorlage_id",
            "funkrufname",
            "tz_fachaufgabe",
            "tz_organisation",
            "soll_fuehrer",
            "soll_unterfuehrer",
            "soll_mannschaft",
            "bemerkung",
            "sortier",
            "aktiv",
            "quali_soll",
        ],
        verweise: &[
            Verweis {
                spalte: "typ_id",
                ziel: StammdatenArt::EinheitTyp,
            },
            Verweis {
                spalte: "ueber_vorlage_id",
                ziel: StammdatenArt::EinheitVorlage,
            },
        ],
        quali_soll: Some("quali_soll"),
        natuerlich: &["name"],
        stilllegen: Some(("aktiv", "0")),
        bereich: None,
        exklusiv: None,
        unterlisten: &[
            Unterliste {
                tabelle: "einheit_vorlage_fahrzeug",
                eltern_spalte: "vorlage_id",
                spalten: &["fahrzeug_id", "sortier"],
                verweise: &[Verweis {
                    spalte: "fahrzeug_id",
                    ziel: FAHRZEUG,
                }],
            },
            Unterliste {
                tabelle: "einheit_vorlage_personal",
                eltern_spalte: "vorlage_id",
                spalten: &["personal_id", "fahrzeug_id", "staerke_position"],
                verweise: &[
                    Verweis {
                        spalte: "personal_id",
                        ziel: PERSONAL,
                    },
                    Verweis {
                        spalte: "fahrzeug_id",
                        ziel: FAHRZEUG,
                    },
                ],
            },
            Unterliste {
                tabelle: "einheit_vorlage_material",
                eltern_spalte: "vorlage_id",
                spalten: &["material_id", "menge", "fahrzeug_id", "sortier"],
                verweise: &[
                    Verweis {
                        spalte: "material_id",
                        ziel: MATERIAL,
                    },
                    Verweis {
                        spalte: "fahrzeug_id",
                        ziel: FAHRZEUG,
                    },
                ],
            },
        ],
    },
    // ── Übrige Kataloge (LLH-1613, Change `kjezbk06-stammdaten-kataloge`, D1) ──
    ArtBeschreibung {
        art: SCHICHTMODELL,
        tabelle: "schichtmodell",
        schluessel: Schluessel::Id,
        spalten: &[
            "bezeichnung",
            "typ",
            "rhythmus_minuten",
            "wechselzeiten",
            "mindestdauer_minuten",
            "vorwarnung_minuten",
            "planungsvorlauf_minuten",
            "ist_vorgabe",
        ],
        verweise: &[],
        quali_soll: None,
        natuerlich: &["bezeichnung"],
        stilllegen: None,
        bereich: None,
        exklusiv: Some("ist_vorgabe"),
        unterlisten: &[],
    },
    ArtBeschreibung {
        art: EINSATZ_VORLAGE,
        tabelle: "einsatz_vorlage",
        schluessel: Schluessel::Id,
        spalten: &["bezeichnung", "einsatzart", "sortier", "schichtmodell_id"],
        verweise: &[Verweis {
            spalte: "schichtmodell_id",
            ziel: SCHICHTMODELL,
        }],
        quali_soll: None,
        natuerlich: &["bezeichnung"],
        stilllegen: None,
        bereich: None,
        exklusiv: None,
        unterlisten: &[Unterliste {
            tabelle: "einsatz_vorlage_modul_aus",
            eltern_spalte: "vorlage_id",
            spalten: &["modul_key"],
            verweise: &[],
        }],
    },
    ArtBeschreibung {
        art: StammdatenArt::StichwortVorschlag,
        tabelle: "einsatz_stichwort_vorschlag",
        schluessel: Schluessel::Id,
        spalten: &["text", "sortier", "vorlage_id"],
        verweise: &[Verweis {
            spalte: "vorlage_id",
            ziel: EINSATZ_VORLAGE,
        }],
        quali_soll: None,
        natuerlich: &["text"],
        stilllegen: None,
        bereich: None,
        exklusiv: None,
        unterlisten: &[],
    },
    ArtBeschreibung {
        art: StammdatenArt::VerpflegungVorlage,
        tabelle: "verpflegung_vorlage",
        schluessel: Schluessel::Id,
        spalten: &["bezeichnung", "beginn", "ende", "verpflegungsart", "aktiv"],
        verweise: &[],
        quali_soll: None,
        natuerlich: &["bezeichnung"],
        stilllegen: Some(("aktiv", "0")),
        bereich: None,
        exklusiv: None,
        unterlisten: &[],
    },
    ArtBeschreibung {
        art: StammdatenArt::Sprechgruppe,
        tabelle: "sprechgruppe",
        schluessel: Schluessel::Id,
        spalten: &[
            "bezeichnung",
            "betriebsart",
            "hinweis",
            "aktiv",
            "sortier",
            "netz",
            "sicherheit",
        ],
        verweise: &[],
        quali_soll: None,
        natuerlich: &["betriebsart", "bezeichnung"],
        stilllegen: Some(("aktiv", "0")),
        bereich: Some("einsatz_id IS NULL"),
        exklusiv: None,
        unterlisten: &[],
    },
    ArtBeschreibung {
        art: StammdatenArt::EtbBaustein,
        tabelle: "etb_baustein",
        schluessel: Schluessel::Id,
        spalten: &[
            "label",
            "typ",
            "inhalt",
            "meldeweg",
            "veranlassung",
            "sortier",
            "aktiv",
        ],
        verweise: &[],
        quali_soll: None,
        natuerlich: &["label"],
        stilllegen: Some(("aktiv", "0")),
        bereich: None,
        exklusiv: None,
        unterlisten: &[],
    },
    ArtBeschreibung {
        art: StammdatenArt::ExterneStelle,
        tabelle: "org_externe_stelle",
        schluessel: Schluessel::Id,
        spalten: &[
            "bezeichnung",
            "art",
            "rufnummer",
            "funkrufname",
            "aktiv",
            "zustaendig",
            // Krankenhaus (LLH-2551); ein älterer Hub liefert sie nicht, dann bleiben sie leer.
            "fachrichtungen",
            "ort",
        ],
        verweise: &[],
        quali_soll: None,
        natuerlich: &["bezeichnung"],
        stilllegen: Some(("aktiv", "0")),
        bereich: None,
        exklusiv: Some("zustaendig"),
        unterlisten: &[],
    },
    // `geaendert_at` ist NOT NULL ohne Vorgabe: der Zeitpunkt des Hubs geht mit (D1).
    ArtBeschreibung {
        art: StammdatenArt::UnterkunftRichtwert,
        tabelle: "org_unterkunft_richtwert",
        schluessel: Schluessel::Spalte("schluessel"),
        spalten: &["wert", "geaendert_at"],
        verweise: &[],
        quali_soll: None,
        natuerlich: &[],
        stilllegen: None,
        bereich: None,
        exklusiv: None,
        unterlisten: &[],
    },
    // Eigene Begriffe im Wortkatalog der Zeichen (LLH-2579): niemand verweist auf sie, also
    // gelöscht statt stillgelegt; das Kürzel ist je Org eindeutig (NOCASE) und der Abgleich.
    ArtBeschreibung {
        art: StammdatenArt::ZeichenBegriff,
        tabelle: "zeichen_begriff",
        schluessel: Schluessel::Id,
        spalten: &[
            "kuerzel",
            "name",
            "suchwoerter",
            "beschreibung",
            "zeichen_spec",
        ],
        verweise: &[],
        quali_soll: None,
        natuerlich: &["kuerzel"],
        stilllegen: None,
        bereich: None,
        exklusiv: None,
        unterlisten: &[],
    },
    // Drehbücher des Trainingsmodus (LLH-2716): ein JSON-Dokument je Zeile; eine Übung hält eine
    // Abschrift und verweist nicht darauf, also gelöscht statt stillgelegt. Der Titel ist je Org
    // eindeutig (NOCASE) und der Abgleich.
    ArtBeschreibung {
        art: StammdatenArt::UebungDrehbuch,
        tabelle: "uebung_drehbuch",
        schluessel: Schluessel::Id,
        spalten: &["bezeichnung", "inhalt"],
        verweise: &[],
        quali_soll: None,
        natuerlich: &["bezeichnung"],
        stilllegen: None,
        bereich: None,
        exklusiv: None,
        unterlisten: &[],
    },
];

/// Die Beschreibung einer Art.
pub fn beschreibung(art: StammdatenArt) -> &'static ArtBeschreibung {
    BESCHREIBUNGEN
        .iter()
        .find(|b| b.art == art)
        .expect("jede Art ist beschrieben (Test `jede_art_ist_genau_einmal_beschrieben`)")
}

/// Rang in der Übernahme (Position in [`BESCHREIBUNGEN`]).
pub fn rang(art: StammdatenArt) -> usize {
    BESCHREIBUNGEN
        .iter()
        .position(|b| b.art == art)
        .unwrap_or(usize::MAX)
}

/// `json_object('a', a, 'b', b, …)` über die Spalten, für Lieferungen (D2). Die Spalten sind
/// Konstanten dieser Datei, kein Wert von außen.
pub fn json_object_sql(spalten: &[&str], praefix: &str) -> String {
    let teile: Vec<String> = spalten
        .iter()
        .map(|s| format!("'{s}', {praefix}{s}"))
        .collect();
    format!("json_object({})", teile.join(", "))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn jede_art_ist_genau_einmal_beschrieben() {
        for art in StammdatenArt::ALLE {
            assert_eq!(
                BESCHREIBUNGEN.iter().filter(|b| b.art == art).count(),
                1,
                "{art:?}"
            );
        }
    }

    #[test]
    fn verweise_zeigen_nie_auf_eine_spaetere_art_ausser_auf_sich_selbst() {
        for b in BESCHREIBUNGEN {
            let alle = b
                .verweise
                .iter()
                .chain(b.unterlisten.iter().flat_map(|u| u.verweise.iter()));
            for v in alle {
                assert!(
                    v.ziel == b.art || rang(v.ziel) < rang(b.art),
                    "{:?} verweist auf {:?}",
                    b.art,
                    v.ziel
                );
            }
        }
    }

    #[test]
    fn verweise_und_quali_soll_stehen_in_den_spalten() {
        for b in BESCHREIBUNGEN {
            let spalten: HashSet<_> = b.spalten.iter().collect();
            for v in b.verweise {
                assert!(spalten.contains(&v.spalte), "{:?}.{}", b.art, v.spalte);
            }
            if let Some(q) = b.quali_soll {
                assert!(spalten.contains(&q), "{:?}.{q}", b.art);
            }
            for n in b.natuerlich {
                assert!(spalten.contains(n), "{:?}.{n}", b.art);
            }
            if let Some(x) = b.exklusiv {
                assert!(spalten.contains(&x), "{:?}.{x}", b.art);
            }
            for u in b.unterlisten {
                let us: HashSet<_> = u.spalten.iter().collect();
                for v in u.verweise {
                    assert!(us.contains(&v.spalte), "{}.{}", u.tabelle, v.spalte);
                }
            }
        }
    }

    /// Jede beschriebene Tabelle hat Log- und Schutz-Trigger (ein Neubau einer Tabelle verliert
    /// sie still), jede Spalte gibt es, und keine andere Tabelle schreibt ins Log.
    #[tokio::test]
    async fn trigger_und_spalten_passen_zur_beschreibung() {
        let pool = crate::db::test_pool().await;
        let trigger: Vec<(String, String)> =
            sqlx::query_as("SELECT name, tbl_name FROM sqlite_master WHERE type = 'trigger'")
                .fetch_all(&pool)
                .await
                .unwrap();
        let hat = |name: &str| trigger.iter().any(|(n, _)| n == name);
        let mut tabellen: Vec<&str> = Vec::new();
        for b in BESCHREIBUNGEN {
            tabellen.push(b.tabelle);
            tabellen.extend(b.unterlisten.iter().map(|u| u.tabelle));
        }
        for t in &tabellen {
            for endung in ["log_i", "log_u", "log_d", "schutz_u", "schutz_d"] {
                assert!(hat(&format!("{t}_{endung}")), "Trigger {t}_{endung} fehlt");
            }
        }
        // Unterlisten brauchen zusätzlich den Schutz beim Einfügen: sonst hängte jeder lokale
        // Schreibweg Einträge an eine Zeile vom Hub.
        for u in BESCHREIBUNGEN.iter().flat_map(|b| b.unterlisten) {
            let t = u.tabelle;
            assert!(hat(&format!("{t}_schutz_i")), "Trigger {t}_schutz_i fehlt");
        }
        for b in BESCHREIBUNGEN {
            let spalten: Vec<String> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
                "SELECT name FROM pragma_table_info('{}')",
                b.tabelle
            )))
            .fetch_all(&pool)
            .await
            .unwrap();
            for s in b.spalten {
                assert!(spalten.iter().any(|x| x == s), "{}.{s}", b.tabelle);
            }
            for u in b.unterlisten {
                let us: Vec<String> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
                    "SELECT name FROM pragma_table_info('{}')",
                    u.tabelle
                )))
                .fetch_all(&pool)
                .await
                .unwrap();
                for s in u.spalten.iter().chain([&u.eltern_spalte]) {
                    assert!(us.iter().any(|x| x == s), "{}.{s}", u.tabelle);
                }
            }
        }
        // Log-Trigger nur an beschriebenen Tabellen und an den Passkeys (sie ändern, ob die
        // Geheimnisse eines Admins hinausgehen, D7).
        for (name, tbl) in &trigger {
            if name.ends_with("_log_i") || name.ends_with("_log_u") || name.ends_with("_log_d") {
                assert!(
                    tabellen.contains(&tbl.as_str()) || tbl == "webauthn_credential",
                    "{name} an {tbl}"
                );
            }
        }
    }

    fn org_spalten_verteilt() -> &'static [&'static str] {
        beschreibung(StammdatenArt::OrgEinstellungen).spalten
    }

    /// Eine neue Spalte an `org_einstellungen` muss eingeordnet werden: verteilt (Beschreibung)
    /// oder lokal (`ORG_EINSTELLUNGEN_LOKAL`), nie beides.
    #[tokio::test]
    async fn jede_spalte_der_org_einstellungen_ist_verteilt_oder_lokal() {
        let pool = crate::db::test_pool().await;
        let spalten: Vec<String> =
            sqlx::query_scalar("SELECT name FROM pragma_table_info('org_einstellungen')")
                .fetch_all(&pool)
                .await
                .unwrap();
        for s in spalten.iter().filter(|s| *s != "org_id") {
            let verteilt = org_spalten_verteilt().contains(&s.as_str());
            let lokal = ORG_EINSTELLUNGEN_LOKAL.contains(&s.as_str());
            assert!(
                verteilt ^ lokal,
                "org_einstellungen.{s}: verteilt={verteilt}, lokal={lokal}"
            );
        }
        for s in ORG_EINSTELLUNGEN_LOKAL {
            assert!(spalten.iter().any(|x| x == s), "lokale Spalte {s} fehlt");
        }
    }

    /// Der Schutz vergleicht genau die verteilten Spalten: eine verteilte ohne Vergleich wäre am
    /// ELW still schreibbar, eine lokale mit Vergleich gesperrt.
    #[tokio::test]
    async fn schutz_der_org_einstellungen_vergleicht_jede_verteilte_spalte() {
        let pool = crate::db::test_pool().await;
        let sql: String = sqlx::query_scalar(
            "SELECT sql FROM sqlite_master WHERE type = 'trigger' \
             AND name = 'org_einstellungen_schutz_u'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        for s in org_spalten_verteilt() {
            assert!(
                sql.contains(&format!("OLD.{s} IS NOT NEW.{s}")),
                "Vergleich {s} fehlt"
            );
        }
        for s in ORG_EINSTELLUNGEN_LOKAL {
            assert!(
                !sql.contains(&format!("OLD.{s} ")),
                "lokale Spalte {s} im Schutz"
            );
        }
    }

    /// An einer Zeile vom Hub lässt sich eine lokale Spalte ändern, eine verteilte nicht.
    #[tokio::test]
    async fn lokale_spalte_ist_auch_vom_hub_schreibbar() {
        let pool = crate::db::test_pool().await;
        let mut conn = pool.acquire().await.unwrap();
        sqlx::query("PRAGMA foreign_keys = OFF")
            .execute(&mut *conn)
            .await
            .unwrap();
        sqlx::query("INSERT INTO org_einstellungen (org_id, zeitzone) VALUES (1, 'UTC')")
            .execute(&mut *conn)
            .await
            .unwrap();
        sqlx::query(
            "INSERT INTO stammdaten_herkunft \
             (kopplung_org_id, org_id, art, fremder_schluessel, lokaler_schluessel) \
             VALUES (7, 1, 'org_einstellungen', '', '')",
        )
        .execute(&mut *conn)
        .await
        .unwrap();
        sqlx::query("UPDATE org_einstellungen SET fremdebenen_lan_erlaubt = 1 WHERE org_id = 1")
            .execute(&mut *conn)
            .await
            .unwrap();
        let fehler =
            sqlx::query("UPDATE org_einstellungen SET zeitzone = 'Europe/Berlin' WHERE org_id = 1")
                .execute(&mut *conn)
                .await
                .unwrap_err();
        assert!(
            fehler.to_string().contains(super::super::SCHUTZ_NACHRICHT),
            "{fehler}"
        );
        // Derselbe Wert in einer verteilten Spalte ist keine Änderung.
        sqlx::query(
            "UPDATE org_einstellungen SET zeitzone = 'UTC', geaendert_von = 3 WHERE org_id = 1",
        )
        .execute(&mut *conn)
        .await
        .unwrap();
    }

    /// Wächter (LLH-2183): jede verteilte Spalte der Org-Einstellungen hat einen Prüfer. Eine neue
    /// Spalte hier ohne Eintrag in `org::einstellungen::is_gueltiger_verteilter_wert` fällt auf;
    /// die Übernahme verwürfe sonst jeden ihrer Werte (früher an `org::einstellungen`, LLH-2699).
    #[test]
    fn jede_verteilte_spalte_hat_einen_pruefer() {
        use serde_json::json;
        let beispiel = |spalte: &str| match spalte {
            "zeitzone" => json!("Europe/Berlin"),
            "zeitdarstellung" => json!("taktisch"),
            "einheiten" => json!("metrisch"),
            "koordinatenformat" => json!("mgrs"),
            "pzc_liste" => json!("by-2023-12"),
            "vorsichtung_verfahren" => json!("prior-2018"),
            "retention_dauer_tage" | "nachbereitung_tage" => json!(30),
            "skelett_dauer_tage" => json!(3650),
            "etb_nummer_praefix"
            | "meldung_nummer_praefix"
            | "auftrag_nummer_praefix"
            | "einsatz_nummer_praefix" => json!("EB-"),
            "meldung_bestaetigung_frist_min"
            | "auftrag_quittierung_frist_min"
            | "rueckmeldung_frist_min"
            | "br_wartezeit_schwelle_min" => json!(30),
            "auto_etb_eintraege" | "ortung_im_einsatz" | "ortung_personen" | "trainingsmodus" => {
                json!(1)
            }
            "ortung_bestaetigt_at" => json!("2026-11-30 10:00:00"),
            andere => panic!("Spalte {andere} ohne Beispiel im Wächter"),
        };
        let b = beschreibung(crate::instanz::stammdaten::StammdatenArt::OrgEinstellungen);
        for s in b.spalten {
            assert!(
                crate::org::einstellungen::is_gueltiger_verteilter_wert(s, &beispiel(s)),
                "{s} hat keinen Prüfer"
            );
        }
    }
}
