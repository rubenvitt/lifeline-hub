//! Werte der Gegenstelle, die die Übernahme prüft, bevor sie sie schreibt (LLH-2339, Entwurf
//! `docs/superpowers/specs/2026-12-01-pujt97kp-spiegel-zeitspalten-pruefen-design.md`):
//! Zeitpunkte in Zeitspalten und Zahlen, die in Zeitrechnungen gehen.
//!
//! Eine Zeitspalte ist eine TEXT-Spalte einer gespiegelten Tabelle, deren Name auf `_at`, `_seit`
//! oder `_bis` endet oder die in [`ZEITPUNKTE_OHNE_ENDUNG`] steht, und die nicht in
//! [`KEINE_ZEITPUNKTE`] steht. Die Tests dieses Moduls halten beide Listen vollständig.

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
    ("etb_eintrag", "von", "Absender, Freitext"),
    ("auftrag", "zeit", "Freitext „Zeit/Wann“"),
    ("gefahr_bewertung", "gemeldet_von", "Meldende Stelle, Freitext"),
    (
        "fernmeldeskizze_verbindung",
        "von_art",
        "Art des Elements am Anfang einer Verbindung",
    ),
];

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

    /// (Tabelle, Spalte, Typ, Vorgabe) aller gelieferten Spalten gespiegelter Tabellen, aus dem
    /// Schema der Migrationen.
    async fn spalten() -> Vec<(&'static str, String, String, Option<String>)> {
        let pool = crate::db::test_pool().await;
        let mut alle = Vec::new();
        for g in art::GESPIEGELT {
            let t = g.tabelle;
            let info: Vec<(String, String, Option<String>)> = sqlx::query_as(
                sqlx::AssertSqlSafe(format!(
                    "SELECT name, type, dflt_value FROM pragma_table_info('{t}')"
                )),
            )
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
        ["zeit", "datum", "seit", "bis", "von", "frist", "termin", "uhr"]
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
            .chain(KEINE_ZEITPUNKTE.iter().map(|(t, s, _)| (*t, *s)));
        let veraltet: Vec<String> = eintraege
            .filter(|(t, s)| !gibt_es(t, s))
            .map(|(t, s)| format!("{t}.{s}"))
            .collect();
        assert!(veraltet.is_empty(), "{veraltet:?}");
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
}
