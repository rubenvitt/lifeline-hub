//! Werte der Gegenstelle, die die Übernahme prüft, bevor sie sie schreibt (LLH-2339, Entwurf
//! `docs/superpowers/specs/2026-12-01-pujt97kp-spiegel-zeitspalten-pruefen-design.md`):
//! Zeitpunkte in Zeitspalten und Zahlen, die in Zeitrechnungen gehen.
//!
//! Eine Zeitspalte ist eine TEXT-Spalte einer gespiegelten Tabelle, deren Name auf `_at`, `_seit`
//! oder `_bis` endet oder die in [`ZEITPUNKTE_OHNE_ENDUNG`] steht, und die nicht in
//! [`KEINE_ZEITPUNKTE`] steht. Die Tests dieses Moduls halten beide Listen vollständig.

use super::schema::{Spalte, Tabelle};
use serde_json::Value;

/// Zeitspalten ohne Endung `_at`, `_seit` oder `_bis` (Tabelle, Spalte).
pub const ZEITPUNKTE_OHNE_ENDUNG: &[(&str, &str)] = &[
    ("etb_eintrag", "ereigniszeit"),
    ("meldung", "ereigniszeit"),
    ("einsatz_pegel", "prognose_zeit"),
    ("lagebericht", "zeitstand"),
    ("befehl", "zeitstand"),
    ("einsatz_plan_wechsel", "zeitpunkt"),
    ("einsatz_planschicht", "von"),
    ("einsatz_planschicht", "bis"),
    ("fernmeldeskizze_schriftfeld", "gueltig_ab"),
    ("fernmelde_fassung", "gueltig_ab"),
];

/// Spalten, die nach Zeit klingen, aber keinen Zeitpunkt im kanonischen Format halten
/// (Tabelle, Spalte, Grund).
pub const KEINE_ZEITPUNKTE: &[(&str, &str, &str)] = &[
    (
        "karte_fremdebene",
        "quelle_last_modified",
        "HTTP-Kopf Last-Modified, Text der Quelle",
    ),
    ("einsatz_person", "geburtsdatum", "nur Datum"),
    (
        "einsatz_schichtmodell",
        "wechselzeiten",
        "JSON mit Uhrzeiten HH:MM",
    ),
    (
        "einsatz_einstellungen",
        "zeitdarstellung",
        "Aufzählung der Anzeige",
    ),
    ("einsatz_einstellungen", "zeitzone", "Name einer Zeitzone"),
    (
        "etb_eintrag",
        "zeitstellen",
        "JSON mit Stellen im Wortlaut (LLH-2434)",
    ),
    ("etb_eintrag", "von", "Absender, Freitext"),
    ("auftrag", "zeit", "Freitext „Zeit/Wann“"),
    (
        "gefahr_bewertung",
        "gemeldet_von",
        "Meldende Stelle, Freitext",
    ),
    (
        "fernmeldeskizze_verbindung",
        "von_art",
        "Art des Elements am Anfang einer Verbindung",
    ),
];

/// Zahlen der Gegenstelle, die in eine Zeitrechnung gehen, mit dem Prüfer der API
/// (Tabelle, Spalte, Prüfer). Ein ungültiger Wert gilt als nicht geliefert.
pub const ZAHLEN: &[(&str, &str, fn(i64) -> bool)] = &[
    (
        "einsatz_einstellungen",
        "retention_dauer_tage",
        crate::einsatz::einstellungen::ist_gueltige_retention_dauer,
    ),
    ("einsatz_einstellungen", "schichtplan_max_dienst_min", |n| {
        crate::abloesung::schichtplan::MAX_DIENST_BEREICH.contains(&n)
    }),
    ("einsatz_einstellungen", "schichtplan_min_ruhe_min", |n| {
        crate::abloesung::schichtplan::MIN_RUHE_BEREICH.contains(&n)
    }),
];

/// Was mit einem ungültigen Wert geschieht.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Umgang {
    /// Die Spalte wird `NULL` (nullbare Zeitspalte).
    Leer,
    /// Die Spalte fällt aus den Werten: Eine vorhandene Zeile behält ihren Wert, eine neue bekommt
    /// die Vorgabe (D7 der Spiegel-Change).
    NichtGeliefert,
}

/// Ein verworfener Wert.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Abweichung {
    pub spalte: String,
    pub umgang: Umgang,
    /// Der Wert der Gegenstelle, gekürzt fürs Log.
    pub wert: String,
}

/// Ergebnis von [`pruefe`].
#[derive(Debug, Default)]
pub struct Geprueft {
    pub abweichungen: Vec<Abweichung>,
    /// Eine entfernte Pflichtspalte ohne Vorgabe: Eine neue Zeile lässt sich ohne sie nicht
    /// anlegen.
    pub pflicht_ohne_vorgabe: Option<String>,
}

/// Prüft die abgebildeten Werte einer Zeile der Tabelle `t` und setzt ungültige Zeitpunkte und
/// Zahlen nach [`Umgang`] um.
pub fn pruefe(t: &Tabelle, werte: &mut Vec<(String, Value)>) -> Geprueft {
    let mut g = Geprueft::default();
    werte.retain_mut(|(name, wert)| {
        let Some(spalte) = t.spalte(name) else {
            return true;
        };
        let umgang = if spalte.zeitpunkt {
            if ist_gueltiger_zeitpunkt(spalte, wert) {
                return true;
            }
            if spalte.nullbar {
                Umgang::Leer
            } else {
                Umgang::NichtGeliefert
            }
        } else if let Some((.., pruefer)) = ZAHLEN
            .iter()
            .find(|(tab, s, _)| *tab == t.name && *s == name.as_str())
        {
            if wert.is_null() || wert.as_i64().is_some_and(pruefer) {
                return true;
            }
            Umgang::NichtGeliefert
        } else {
            return true;
        };
        g.abweichungen.push(Abweichung {
            spalte: name.clone(),
            umgang,
            wert: kurz(wert),
        });
        match umgang {
            Umgang::Leer => {
                *wert = Value::Null;
                true
            }
            Umgang::NichtGeliefert => {
                if spalte.pflicht {
                    g.pflicht_ohne_vorgabe = Some(name.clone());
                }
                false
            }
        }
    });
    g
}

fn ist_gueltiger_zeitpunkt(spalte: &Spalte, wert: &Value) -> bool {
    match wert {
        Value::Null => true,
        Value::String(s) if s.is_empty() => spalte.vorgabe_leer,
        Value::String(s) => crate::zeit::ist_gespeicherter_zeitpunkt(s),
        _ => false,
    }
}

/// Ein Wert für Hinweis und Log, höchstens 40 Zeichen.
fn kurz(wert: &Value) -> String {
    let text = match wert {
        Value::String(s) => s.clone(),
        andere => andere.to_string(),
    };
    text.chars().take(40).collect()
}

/// Ob die Spalte `spalte` der gespiegelten Tabelle `tabelle` mit SQL-Typ `typ` einen Zeitpunkt
/// hält (Moduldoku).
pub fn ist_zeitspalte(tabelle: &str, spalte: &str, typ: &str) -> bool {
    typ.eq_ignore_ascii_case("TEXT")
        && (spalte.ends_with("_at")
            || spalte.ends_with("_seit")
            || spalte.ends_with("_bis")
            || ZEITPUNKTE_OHNE_ENDUNG.contains(&(tabelle, spalte)))
        && !KEINE_ZEITPUNKTE
            .iter()
            .any(|(t, s, _)| *t == tabelle && *s == spalte)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::instanz::spiegel::art;
    use crate::instanz::spiegel::schema::{self, LOKALE_SPALTEN};
    use serde_json::json;

    fn werte(paare: &[(&str, Value)]) -> Vec<(String, Value)> {
        paare
            .iter()
            .map(|(s, v)| ((*s).to_owned(), v.clone()))
            .collect()
    }

    async fn tabelle(name: &str) -> &'static schema::Tabelle {
        schema::schema().await.unwrap().tabelle(name).unwrap()
    }

    fn wert<'a>(w: &'a [(String, Value)], spalte: &str) -> Option<&'a Value> {
        w.iter().find(|(s, _)| s == spalte).map(|(_, v)| v)
    }

    #[tokio::test]
    async fn ungueltiger_zeitpunkt_in_nullbarer_spalte_wird_leer() {
        let t = tabelle("einsatz").await;
        let mut w = werte(&[("abgeschlossen_at", json!("+262142-12-31 00:00:00"))]);
        let g = pruefe(t, &mut w);
        assert_eq!(wert(&w, "abgeschlossen_at"), Some(&Value::Null));
        assert_eq!(g.abweichungen.len(), 1);
        assert_eq!(g.abweichungen[0].spalte, "abgeschlossen_at");
        assert_eq!(g.abweichungen[0].umgang, Umgang::Leer);
        assert_eq!(g.pflicht_ohne_vorgabe, None);
    }

    #[tokio::test]
    async fn iso_mit_t_ist_ungueltig() {
        let t = tabelle("einsatz").await;
        let mut w = werte(&[("retention_bis", json!("2026-11-01T00:00:00"))]);
        let g = pruefe(t, &mut w);
        assert_eq!(wert(&w, "retention_bis"), Some(&Value::Null));
        assert_eq!(g.abweichungen[0].umgang, Umgang::Leer);
    }

    #[tokio::test]
    async fn ungueltiger_zeitpunkt_in_pflichtspalte_mit_vorgabe_faellt_weg() {
        let t = tabelle("einsatz").await;
        let mut w = werte(&[
            ("bezeichnung", json!("Hochwasser")),
            ("begonnen_at", json!("kaputt")),
        ]);
        let g = pruefe(t, &mut w);
        assert_eq!(wert(&w, "begonnen_at"), None);
        assert_eq!(wert(&w, "bezeichnung"), Some(&json!("Hochwasser")));
        assert_eq!(g.abweichungen[0].umgang, Umgang::NichtGeliefert);
        assert_eq!(g.pflicht_ohne_vorgabe, None);
    }

    #[tokio::test]
    async fn pflichtspalte_ohne_vorgabe_wird_gemeldet() {
        let t = tabelle("etb_eintrag").await;
        let mut w = werte(&[("ereigniszeit", json!("x"))]);
        let g = pruefe(t, &mut w);
        assert_eq!(wert(&w, "ereigniszeit"), None);
        assert_eq!(g.pflicht_ohne_vorgabe.as_deref(), Some("ereigniszeit"));
    }

    #[tokio::test]
    async fn leerer_text_nur_bei_vorgabe_leer() {
        let t = tabelle("einsatz").await;
        let mut w = werte(&[("angelegt_at", json!(""))]);
        assert!(pruefe(t, &mut w).abweichungen.is_empty());
        assert_eq!(wert(&w, "angelegt_at"), Some(&json!("")));
        let mut w = werte(&[("abgeschlossen_at", json!(""))]);
        assert_eq!(pruefe(t, &mut w).abweichungen[0].umgang, Umgang::Leer);
    }

    #[tokio::test]
    async fn kein_text_ist_ungueltig() {
        let t = tabelle("einsatz").await;
        for v in [json!(20261201), json!(true), json!({"a": 1})] {
            let mut w = werte(&[("abgeschlossen_at", v.clone())]);
            assert_eq!(pruefe(t, &mut w).abweichungen.len(), 1, "{v}");
            assert_eq!(wert(&w, "abgeschlossen_at"), Some(&Value::Null));
        }
    }

    #[tokio::test]
    async fn gueltige_werte_bleiben_unveraendert() {
        let t = tabelle("einsatz").await;
        let vorher = werte(&[
            ("abgeschlossen_at", json!("2026-12-01 10:00:00")),
            ("retention_bis", json!("1995-01-01 00:00:00")),
            ("geloescht_at", Value::Null),
            ("bezeichnung", json!("+262142-12-31 00:00:00")),
        ]);
        let mut w = vorher.clone();
        assert!(pruefe(t, &mut w).abweichungen.is_empty());
        assert_eq!(w, vorher);
    }

    #[tokio::test]
    async fn zahlen_ausserhalb_der_api_grenzen_fallen_weg() {
        let t = tabelle("einsatz_einstellungen").await;
        let mut w = werte(&[
            ("retention_dauer_tage", json!(1_000_000_000)),
            ("schichtplan_min_ruhe_min", json!(i64::MAX)),
            ("schichtplan_max_dienst_min", json!(59)),
        ]);
        let g = pruefe(t, &mut w);
        assert!(w.is_empty(), "{w:?}");
        assert_eq!(g.abweichungen.len(), 3);
        assert!(g
            .abweichungen
            .iter()
            .all(|a| a.umgang == Umgang::NichtGeliefert));
        assert_eq!(g.pflicht_ohne_vorgabe, None);

        let vorher = werte(&[
            ("retention_dauer_tage", json!(3650)),
            ("schichtplan_min_ruhe_min", json!(0)),
            ("schichtplan_max_dienst_min", Value::Null),
        ]);
        let mut w = vorher.clone();
        assert!(pruefe(t, &mut w).abweichungen.is_empty());
        assert_eq!(w, vorher);

        let mut w = werte(&[("retention_dauer_tage", json!(1.5))]);
        assert_eq!(pruefe(t, &mut w).abweichungen.len(), 1);
        assert!(w.is_empty());
    }

    #[test]
    fn der_wert_in_der_abweichung_ist_gekuerzt() {
        assert_eq!(kurz(&json!("x".repeat(100))).chars().count(), 40);
        assert_eq!(kurz(&json!(12)), "12");
    }

    /// (Tabelle, Spalte, Typ, Vorgabe) aller gelieferten Spalten gespiegelter Tabellen, aus dem
    /// Schema der Migrationen.
    async fn spalten() -> Vec<(&'static str, String, String, Option<String>)> {
        let pool = crate::db::test_pool().await;
        let mut alle = Vec::new();
        for g in art::GESPIEGELT {
            let t = g.tabelle;
            let info: Vec<(String, String, Option<String>)> = sqlx::query_as(sqlx::AssertSqlSafe(
                format!("SELECT name, type, dflt_value FROM pragma_table_info('{t}')"),
            ))
            .fetch_all(&pool)
            .await
            .unwrap();
            for (name, typ, vorgabe) in info {
                if !LOKALE_SPALTEN.contains(&(t, name.as_str())) {
                    alle.push((t, name, typ, vorgabe));
                }
            }
        }
        alle
    }

    fn klingt_nach_zeit(name: &str) -> bool {
        [
            "zeit", "datum", "seit", "bis", "von", "frist", "termin", "uhr",
        ]
        .iter()
        .any(|w| name.contains(w))
            || name.ends_with("_ab")
            || name.ends_with("_at")
    }

    fn ist_ausnahme(tabelle: &str, spalte: &str) -> bool {
        KEINE_ZEITPUNKTE
            .iter()
            .any(|(t, s, _)| *t == tabelle && *s == spalte)
    }

    /// Wächter: Eine neue TEXT-Spalte, die nach Zeit klingt, ist entweder Zeitspalte (Endung oder
    /// [`ZEITPUNKTE_OHNE_ENDUNG`]) oder mit Grund in [`KEINE_ZEITPUNKTE`].
    #[tokio::test]
    async fn jede_spalte_die_nach_zeit_klingt_ist_eingeordnet() {
        let fehlend: Vec<String> = spalten()
            .await
            .into_iter()
            .filter(|(t, s, typ, _)| {
                typ.eq_ignore_ascii_case("TEXT")
                    && klingt_nach_zeit(s)
                    && !ist_zeitspalte(t, s, typ)
                    && !ist_ausnahme(t, s)
            })
            .map(|(t, s, ..)| format!("{t}.{s}"))
            .collect();
        assert!(
            fehlend.is_empty(),
            "nicht eingeordnet (ZEITPUNKTE_OHNE_ENDUNG oder KEINE_ZEITPUNKTE): {fehlend:?}"
        );
    }

    /// Wächter: Eine Spalte, die „jetzt“ als Vorgabe hat, hält einen Zeitpunkt.
    #[tokio::test]
    async fn jede_spalte_mit_jetzt_vorgabe_ist_zeitspalte() {
        let schema = schema::schema().await.unwrap();
        let fehlend: Vec<String> = spalten()
            .await
            .into_iter()
            .filter(|(_, _, _, v)| v.as_deref().is_some_and(|v| v.contains("'now'")))
            .filter(|(t, s, ..)| {
                !schema
                    .tabelle(t)
                    .and_then(|tab| tab.spalte(s))
                    .is_some_and(|sp| sp.zeitpunkt)
            })
            .map(|(t, s, ..)| format!("{t}.{s}"))
            .collect();
        assert!(fehlend.is_empty(), "{fehlend:?}");
    }

    /// Wächter: Die Listen nennen nur Spalten, die es in einer gespiegelten Tabelle gibt.
    #[tokio::test]
    async fn jeder_listeneintrag_nennt_eine_gespiegelte_spalte() {
        let alle = spalten().await;
        let gibt_es = |t: &str, s: &str| alle.iter().any(|(at, as_, ..)| *at == t && as_ == s);
        let eintraege = ZEITPUNKTE_OHNE_ENDUNG
            .iter()
            .copied()
            .chain(KEINE_ZEITPUNKTE.iter().map(|(t, s, _)| (*t, *s)))
            .chain(ZAHLEN.iter().map(|(t, s, _)| (*t, *s)));
        let veraltet: Vec<String> = eintraege
            .filter(|(t, s)| !gibt_es(t, s))
            .map(|(t, s)| format!("{t}.{s}"))
            .collect();
        assert!(veraltet.is_empty(), "{veraltet:?}");
    }

    /// Wächter: Der Kopf eines Spiegels kommt immer an (`uebernehmen::kopf_uebernehmen`). Eine
    /// geprüfte Spalte (Zeitpunkt oder Zahl) in `einsatz`, die Pflicht ist und keine Vorgabe hat,
    /// ließe ihn bei einem ungültigen Wert ausfallen (LLH-2339, LLH-2346).
    #[tokio::test]
    async fn einsatz_hat_keine_zeitspalte_ohne_vorgabe() {
        let schema = schema::schema().await.unwrap();
        let einsatz = schema.tabelle("einsatz").unwrap();
        let pflicht: Vec<&str> = einsatz
            .spalten
            .iter()
            .filter(|s| {
                let zahl = ZAHLEN
                    .iter()
                    .any(|(t, n, _)| *t == "einsatz" && *n == s.name);
                (s.zeitpunkt || zahl) && s.pflicht
            })
            .map(|s| s.name.as_str())
            .collect();
        assert!(pflicht.is_empty(), "{pflicht:?}");
    }

    #[tokio::test]
    async fn einsatz_hat_die_erwarteten_zeitspalten() {
        let schema = schema::schema().await.unwrap();
        let einsatz = schema.tabelle("einsatz").unwrap();
        for name in [
            "abgeschlossen_at",
            "retention_bis",
            "geloescht_at",
            "geschwaerzt_at",
            "nachbereitung_bis",
        ] {
            let s = einsatz.spalte(name).unwrap();
            assert!(s.zeitpunkt && s.nullbar && !s.vorgabe_leer, "{name}");
        }
        let angelegt = einsatz.spalte("angelegt_at").unwrap();
        assert!(angelegt.zeitpunkt && !angelegt.nullbar && angelegt.vorgabe_leer);
        let bezeichnung = einsatz.spalte("bezeichnung").unwrap();
        assert!(!bezeichnung.zeitpunkt);
        // Eine Spalte, die nur so klingt.
        let etb = schema.tabelle("etb_eintrag").unwrap();
        assert!(!etb.spalte("von").unwrap().zeitpunkt);
        assert!(etb.spalte("ereigniszeit").unwrap().zeitpunkt);
    }

    /// Wächter: Die Demo-Daten aller Lagen bestehen die Prüfung. So verwirft sie keine Werte,
    /// die die eigenen Schreibwege erzeugen (falsch eingeordnete Spalte oder anderes Format).
    #[tokio::test]
    async fn demo_daten_aller_lagen_bestehen_die_pruefung() {
        use crate::demo::test_hilfen::{admin_anlegen, kataloge_seeden, org_anlegen};
        use crate::demo::{import::importieren_tx, DemoLage};
        let pool = crate::db::test_pool().await;
        org_anlegen(&pool, 1).await;
        kataloge_seeden(&pool, 1).await;
        let admin = admin_anlegen(&pool, 1).await;
        let jetzt = crate::zeit::parse("2026-06-01 10:00:00").unwrap();
        for lage in DemoLage::ALLE {
            crate::write_retry!(&pool, |conn| {
                importieren_tx(conn, 1, admin, lage, jetzt).await
            })
            .unwrap();
        }
        let schema = schema::schema().await.unwrap();
        let mut geprueft = 0;
        let mut fehler = Vec::new();
        for t in schema.tabellen.values() {
            let zu_pruefen = t.spalten.iter().filter(|s| {
                s.zeitpunkt
                    || ZAHLEN
                        .iter()
                        .any(|(tab, sp, _)| *tab == t.name && *sp == s.name)
            });
            for s in zu_pruefen {
                let werte: Vec<Option<String>> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
                    "SELECT CAST({} AS TEXT) FROM {}",
                    schema::angefuehrt(&s.name),
                    t.name
                )))
                .fetch_all(&pool)
                .await
                .unwrap();
                for w in werte {
                    geprueft += 1;
                    let wert = match (&w, s.zeitpunkt) {
                        (None, _) => Value::Null,
                        (Some(text), true) => Value::from(text.clone()),
                        (Some(text), false) => text
                            .parse::<i64>()
                            .map_or(Value::from(text.clone()), Value::from),
                    };
                    let mut zeile = vec![(s.name.clone(), wert)];
                    if !pruefe(t, &mut zeile).abweichungen.is_empty() {
                        fehler.push(format!("{}.{} = {w:?}", t.name, s.name));
                    }
                }
            }
        }
        assert!(
            geprueft > 1000,
            "Demo-Daten fehlen? {geprueft} Werte geprüft"
        );
        assert!(fehler.is_empty(), "{fehler:?}");
    }
}
