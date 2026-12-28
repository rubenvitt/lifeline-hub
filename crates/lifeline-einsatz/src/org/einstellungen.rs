//! Org-weite Einstellungen — 1:1 je Organisation.
//!
//! Spiegelt `einsatz::einstellungen` ohne einsatzspezifische Felder (kein standard_modul,
//! basemap_modus, karten_zoom_start, fachebenen_sichtbar, keine Nummern-Startwerte).
//! Effektivwert = Einsatz-Override ?? Org-Default ?? fester Fallback. Die Validatoren kommen aus
//! `einsatz::einstellungen`.

use super::aufbewahrung_kategorie::KategorieVorgabe;
use crate::auth::admin_audit::{AdminAktion, ZugangsAngaben};
use crate::error::AppError;
use serde::Serialize;
use sqlx::SqlitePool;
use utoipa::ToSchema;

/// Org-Einstellungen wie in der DB abgelegt (1:1 per Organisation). Alle Felder
/// optional — `None` = kein Org-Default (hartkodierter Fallback greift im Resolver).
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct OrgEinstellungen {
    pub org_id: i64,
    // Anzeige-Konventionen.
    pub zeitzone: Option<String>,
    pub zeitdarstellung: Option<String>,
    pub einheiten: Option<String>,
    pub koordinatenformat: Option<String>,
    /// Kennung der PZC-Liste (`person::pzc`); `None` = die Vorgabe gilt.
    pub pzc_liste: Option<String>,
    /// Vorsichtungsverfahren, das die Helfer-App vorgibt (LLH-2449, `helfer::vorsichtung`);
    /// `None` = keine Vorgabe, das Handy wählt selbst.
    pub vorsichtung_verfahren: Option<String>,
    // Aufbewahrung.
    pub retention_dauer_tage: Option<i64>,
    /// Skelett-Frist in Tagen ab Abschluss (LFH-750); `None` = das Skelett bleibt unbegrenzt.
    pub skelett_dauer_tage: Option<i64>,
    /// Nachbereitung in Tagen ab Abschluss (LLH-1494); `None` = keine Nachbereitungsfrist.
    pub nachbereitung_tage: Option<i64>,
    // Nummernkreis-Präfixe (display-only; Startwerte bleiben Einsatz-only).
    pub etb_nummer_praefix: Option<String>,
    pub meldung_nummer_praefix: Option<String>,
    pub auftrag_nummer_praefix: Option<String>,
    // Präfix der Einsatznummer: NICHT nur Anzeige — `einsatz::repo::anlegen` friert es in die
    // Nummer ein. NULL = `einsatz::nummer::PRAEFIX_VORGABE`.
    pub einsatz_nummer_praefix: Option<String>,
    // Default-Fristen.
    pub meldung_bestaetigung_frist_min: Option<i64>,
    pub auftrag_quittierung_frist_min: Option<i64>,
    pub rueckmeldung_frist_min: Option<i64>,
    // Schwelle „wartet lange“ im Bereitstellungsraum (LLH-2277); NULL = Vorgabe 120 min.
    pub br_wartezeit_schwelle_min: Option<i64>,
    // Auto-ETB-Schalter: 0 = aus; NULL/1 = an.
    pub auto_etb_eintraege: Option<i64>,
    // Geocoder-Basis-URL (serverseitig; kein Leak an Mitglieder).
    pub geocoder_url: Option<String>,
    // Fremdebenen dürfen Ziele im eigenen Netz abrufen (LLH-2099): 0 = nein (Standard), 1 = ja.
    pub fremdebenen_lan_erlaubt: i64,
    // Helfer-App: „Ortung im Einsatz“ und „Auch Personen orten“, 0 = aus (Vorgabe), 1 = an.
    pub ortung_im_einsatz: i64,
    pub ortung_personen: i64,
    /// Wer „Ortung im Einsatz“ zuletzt eingeschaltet und damit Einwilligung bzw.
    /// Betriebsvereinbarung bestätigt hat, und wann.
    pub ortung_bestaetigt_von: Option<i64>,
    pub ortung_bestaetigt_at: Option<String>,
    pub geaendert_at: Option<String>,
    pub geaendert_von: Option<i64>,
}

/// Was die Organisation an Ortung freigegeben hat (Helfer-App, Spec
/// `2026-11-24-vakwvkpg-helfer-app-design.md`, „Ortung der Organisation“).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OrtungFreigabe {
    /// „Ortung im Einsatz“: das Häkchen „Mich orten lassen“ der Helfer-App und die
    /// Positionsmeldung sind erlaubt (Einladung und Anmeldung gehen auch ohne, LLH-2391).
    pub im_einsatz: bool,
    /// „Auch Personen orten“: nur zusammen mit `im_einsatz`.
    pub personen: bool,
}

/// Aufbewahrungs-Dauer, Skelett-Frist und Nachbereitung der Organisation in Tagen; `None` = keine
/// Frist. Die Admin-Spur vergleicht sie vor und nach dem Speichern (LLH-2140).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Fristen {
    pub aufbewahrung: Option<i64>,
    pub skelett: Option<i64>,
    pub nachbereitung: Option<i64>,
}

/// Ein Eintrag der Admin-Spur für einen echten Wechsel einer Frist oder eines Ortungsschalters
/// (LLH-2120, LLH-2140). Wer ihn schreibt, entscheidet der Aufrufer: die Person am Formular oder,
/// am Spiegel, die Gegenstelle, deren Stammdaten übernommen wurden (LLH-2161).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SpurWechsel {
    pub aktion: AdminAktion,
    /// Schlüssel der Einstellung für [`crate::auth::admin_audit::Ziel::Org`].
    pub ziel: &'static str,
    /// Bei Fristen alter und neuer Wert (`tage_vorher`, `tage`); bei Schaltern keine, die Aktion
    /// nennt die Richtung.
    pub angaben: Option<ZugangsAngaben>,
}

/// Die Wechsel von Fristen und Ortungsschaltern zwischen dem Stand vorher und `nachher`, in fester
/// Reihenfolge (Ortung, Personen, Aufbewahrung, Skelett, Nachbereitung). Ohne Wechsel leer. Geht
/// die Ortung aus, während Personen geortet wurden, wechseln beide Schalter, also zwei Einträge.
pub fn spur_wechsel(
    fristen_vorher: Fristen,
    ortung_vorher: OrtungFreigabe,
    nachher: &OrgEinstellungen,
) -> Vec<SpurWechsel> {
    let ortung_neu = nachher.ortung_freigabe();
    let schalter = [
        (
            ortung_vorher.im_einsatz,
            ortung_neu.im_einsatz,
            AdminAktion::OrtungEingeschaltet,
            AdminAktion::OrtungAusgeschaltet,
            "ortung",
        ),
        (
            ortung_vorher.personen,
            ortung_neu.personen,
            AdminAktion::OrtungPersonenEingeschaltet,
            AdminAktion::OrtungPersonenAusgeschaltet,
            "ortung_personen",
        ),
    ];
    let fristen_neu = nachher.fristen();
    let fristen = [
        (
            fristen_vorher.aufbewahrung,
            fristen_neu.aufbewahrung,
            AdminAktion::AufbewahrungFristGeaendert,
            "aufbewahrung_frist",
        ),
        (
            fristen_vorher.skelett,
            fristen_neu.skelett,
            AdminAktion::SkelettFristGeaendert,
            "skelett_frist",
        ),
        (
            fristen_vorher.nachbereitung,
            fristen_neu.nachbereitung,
            AdminAktion::NachbereitungFristGeaendert,
            "nachbereitung_frist",
        ),
    ];
    let schalter = schalter
        .into_iter()
        .filter(|(alt, neu, ..)| alt != neu)
        .map(|(_, neu, an, aus, ziel)| SpurWechsel {
            aktion: if neu { an } else { aus },
            ziel,
            angaben: None,
        });
    let fristen =
        fristen
            .into_iter()
            .filter(|(alt, neu, ..)| alt != neu)
            .map(|(alt, neu, aktion, ziel)| SpurWechsel {
                aktion,
                ziel,
                angaben: Some(ZugangsAngaben {
                    tage_vorher: alt,
                    tage: neu,
                    ..ZugangsAngaben::default()
                }),
            });
    schalter.chain(fristen).collect()
}

/// Liest die Ortungs-Freigabe der Organisation; ohne Zeile ist beides aus.
pub async fn ortung_der_org(pool: &SqlitePool, org_id: i64) -> Result<OrtungFreigabe, AppError> {
    Ok(laden_oder_default(pool, org_id).await?.ortung_freigabe())
}

impl OrgEinstellungen {
    /// Die Ortungs-Freigabe dieser Einstellungen: „Personen orten“ gilt nur mit „Ortung im
    /// Einsatz“.
    pub fn ortung_freigabe(&self) -> OrtungFreigabe {
        let im_einsatz = self.ortung_im_einsatz != 0;
        OrtungFreigabe {
            im_einsatz,
            personen: im_einsatz && self.ortung_personen != 0,
        }
    }

    /// Die drei Fristen dieser Einstellungen (LLH-2140).
    pub fn fristen(&self) -> Fristen {
        Fristen {
            aufbewahrung: self.retention_dauer_tage,
            skelett: self.skelett_dauer_tage,
            nachbereitung: self.nachbereitung_tage,
        }
    }

    pub fn leer(org_id: i64) -> Self {
        Self {
            org_id,
            zeitzone: None,
            zeitdarstellung: None,
            einheiten: None,
            koordinatenformat: None,
            pzc_liste: None,
            vorsichtung_verfahren: None,
            retention_dauer_tage: None,
            skelett_dauer_tage: None,
            nachbereitung_tage: None,
            etb_nummer_praefix: None,
            meldung_nummer_praefix: None,
            auftrag_nummer_praefix: None,
            einsatz_nummer_praefix: None,
            meldung_bestaetigung_frist_min: None,
            auftrag_quittierung_frist_min: None,
            rueckmeldung_frist_min: None,
            br_wartezeit_schwelle_min: None,
            auto_etb_eintraege: None,
            geocoder_url: None,
            fremdebenen_lan_erlaubt: 0,
            ortung_im_einsatz: 0,
            ortung_personen: 0,
            ortung_bestaetigt_von: None,
            ortung_bestaetigt_at: None,
            geaendert_at: None,
            geaendert_von: None,
        }
    }

    /// API-Darstellung: flache 1:1-Spiegelung aller Felder inkl. Audit (Admin-Endpunkt), dazu
    /// die Kategorie-Vorgaben aus eigener Tabelle (LFH-749).
    pub fn anzeige(
        &self,
        aufbewahrung_kategorien: Vec<KategorieVorgabe>,
    ) -> OrgEinstellungenAnzeige {
        OrgEinstellungenAnzeige {
            aufbewahrung_kategorien,
            org_id: self.org_id,
            zeitzone: self.zeitzone.clone(),
            zeitdarstellung: self.zeitdarstellung.clone(),
            einheiten: self.einheiten.clone(),
            koordinatenformat: self.koordinatenformat.clone(),
            pzc_liste: self.pzc_liste.clone(),
            vorsichtung_verfahren: self.vorsichtung_verfahren.clone(),
            retention_dauer_tage: self.retention_dauer_tage,
            skelett_dauer_tage: self.skelett_dauer_tage,
            nachbereitung_tage: self.nachbereitung_tage,
            etb_nummer_praefix: self.etb_nummer_praefix.clone(),
            meldung_nummer_praefix: self.meldung_nummer_praefix.clone(),
            auftrag_nummer_praefix: self.auftrag_nummer_praefix.clone(),
            einsatz_nummer_praefix: self.einsatz_nummer_praefix.clone(),
            meldung_bestaetigung_frist_min: self.meldung_bestaetigung_frist_min,
            auftrag_quittierung_frist_min: self.auftrag_quittierung_frist_min,
            rueckmeldung_frist_min: self.rueckmeldung_frist_min,
            br_wartezeit_schwelle_min: self.br_wartezeit_schwelle_min,
            auto_etb_eintraege: self.auto_etb_eintraege,
            geocoder_url: self.geocoder_url.clone(),
            fremdebenen_lan_erlaubt: self.fremdebenen_lan_erlaubt != 0,
            ortung_im_einsatz: self.ortung_im_einsatz != 0,
            ortung_personen: self.ortung_personen != 0,
            ortung_bestaetigt_at: self.ortung_bestaetigt_at.clone(),
            geaendert_at: self.geaendert_at.clone(),
            geaendert_von: self.geaendert_von,
        }
    }

    /// Schlanke Darstellung ohne Audit-Felder für den Einsatz-Endpoint, damit
    /// `geaendert_at`/`geaendert_von` nicht an Einsatz-Mitglieder gehen.
    pub fn anzeige_hinweis(&self) -> OrgEinstellungenHinweis {
        OrgEinstellungenHinweis {
            org_id: self.org_id,
            zeitzone: self.zeitzone.clone(),
            zeitdarstellung: self.zeitdarstellung.clone(),
            einheiten: self.einheiten.clone(),
            koordinatenformat: self.koordinatenformat.clone(),
            pzc_liste: self.pzc_liste.clone(),
            retention_dauer_tage: self.retention_dauer_tage,
            etb_nummer_praefix: self.etb_nummer_praefix.clone(),
            meldung_nummer_praefix: self.meldung_nummer_praefix.clone(),
            auftrag_nummer_praefix: self.auftrag_nummer_praefix.clone(),
            meldung_bestaetigung_frist_min: self.meldung_bestaetigung_frist_min,
            auftrag_quittierung_frist_min: self.auftrag_quittierung_frist_min,
            rueckmeldung_frist_min: self.rueckmeldung_frist_min,
            br_wartezeit_schwelle_min: self.br_wartezeit_schwelle_min,
            auto_etb_eintraege: self.auto_etb_eintraege,
        }
    }
}

/// API-Darstellung der Org-Einstellungen (flach, alle Felder serialisiert).
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct OrgEinstellungenAnzeige {
    pub org_id: i64,
    pub zeitzone: Option<String>,
    #[schema(value_type = Option<crate::einsatz::einstellungen::Zeitdarstellung>)]
    pub zeitdarstellung: Option<String>,
    #[schema(value_type = Option<crate::einsatz::einstellungen::EinheitenSystem>)]
    pub einheiten: Option<String>,
    #[schema(value_type = Option<crate::einsatz::einstellungen::Koordinatenformat>)]
    pub koordinatenformat: Option<String>,
    /// Kennung der PZC-Liste (`GET /api/pzc-lists`); `null` = die Vorgabe gilt.
    pub pzc_liste: Option<String>,
    /// Vorsichtungsverfahren für die Helfer-App (LLH-2449, Kennung aus
    /// `crates/lifeline-fachmodule/src/helfer/vorsichtung.json`); `null` = keine Vorgabe.
    pub vorsichtung_verfahren: Option<String>,
    pub retention_dauer_tage: Option<i64>,
    /// Skelett-Frist in Tagen ab Abschluss (LFH-750); fehlt = das Skelett bleibt unbegrenzt.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub skelett_dauer_tage: Option<i64>,
    /// Nachbereitung in Tagen ab Abschluss (LLH-1494); fehlt = keine Nachbereitungsfrist.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub nachbereitung_tage: Option<i64>,
    /// Dauer und Rechtsgrundlage je Datenkategorie (LFH-749); leer = keine Kategorie hat eine
    /// eigene Frist.
    pub aufbewahrung_kategorien: Vec<KategorieVorgabe>,
    pub etb_nummer_praefix: Option<String>,
    pub meldung_nummer_praefix: Option<String>,
    pub auftrag_nummer_praefix: Option<String>,
    pub einsatz_nummer_praefix: Option<String>,
    pub meldung_bestaetigung_frist_min: Option<i64>,
    pub auftrag_quittierung_frist_min: Option<i64>,
    /// Rückmeldefrist in Minuten (LFH-610); fehlt = keine eigene Vorgabe.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rueckmeldung_frist_min: Option<i64>,
    /// Schwelle „wartet lange“ im Bereitstellungsraum (LLH-2277); fehlt = keine eigene Vorgabe.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub br_wartezeit_schwelle_min: Option<i64>,
    pub auto_etb_eintraege: Option<i64>,
    pub geocoder_url: Option<String>,
    /// Fremdebenen dürfen Ziele im eigenen Netz abrufen (LLH-2099); Standard `false`.
    pub fremdebenen_lan_erlaubt: bool,
    /// „Ortung im Einsatz“ (Helfer-App); Vorgabe aus.
    pub ortung_im_einsatz: bool,
    /// „Auch Personen orten“; nur an, wenn `ortung_im_einsatz` an ist.
    pub ortung_personen: bool,
    /// Wann „Ortung im Einsatz“ zuletzt eingeschaltet und bestätigt wurde.
    pub ortung_bestaetigt_at: Option<String>,
    pub geaendert_at: Option<String>,
    pub geaendert_von: Option<i64>,
}

/// Schlanke API-Darstellung für den Einsatz-Endpoint: nur Konventions-Felder,
/// KEIN `geaendert_at`, KEIN `geaendert_von` — Audit-Schutz für Non-Admin-Mitglieder.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct OrgEinstellungenHinweis {
    pub org_id: i64,
    pub zeitzone: Option<String>,
    #[schema(value_type = Option<crate::einsatz::einstellungen::Zeitdarstellung>)]
    pub zeitdarstellung: Option<String>,
    #[schema(value_type = Option<crate::einsatz::einstellungen::EinheitenSystem>)]
    pub einheiten: Option<String>,
    #[schema(value_type = Option<crate::einsatz::einstellungen::Koordinatenformat>)]
    pub koordinatenformat: Option<String>,
    /// Kennung der PZC-Liste (`GET /api/pzc-lists`); `null` = die Vorgabe gilt.
    pub pzc_liste: Option<String>,
    pub retention_dauer_tage: Option<i64>,
    pub etb_nummer_praefix: Option<String>,
    pub meldung_nummer_praefix: Option<String>,
    pub auftrag_nummer_praefix: Option<String>,
    pub meldung_bestaetigung_frist_min: Option<i64>,
    pub auftrag_quittierung_frist_min: Option<i64>,
    /// Rückmeldefrist in Minuten (LFH-610); fehlt = keine eigene Vorgabe.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rueckmeldung_frist_min: Option<i64>,
    /// Schwelle „wartet lange“ im Bereitstellungsraum (LLH-2277); fehlt = keine eigene Vorgabe.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub br_wartezeit_schwelle_min: Option<i64>,
    pub auto_etb_eintraege: Option<i64>,
}

/// Eingabe für `speichern`, vom Handler bereits getrimmt und validiert.
#[derive(Debug, Default)]
pub struct OrgEinstellungenDaten<'a> {
    pub zeitzone: Option<&'a str>,
    pub zeitdarstellung: Option<&'a str>,
    pub einheiten: Option<&'a str>,
    pub koordinatenformat: Option<&'a str>,
    pub pzc_liste: Option<&'a str>,
    pub vorsichtung_verfahren: Option<&'a str>,
    pub retention_dauer_tage: Option<i64>,
    pub skelett_dauer_tage: Option<i64>,
    pub nachbereitung_tage: Option<i64>,
    pub etb_nummer_praefix: Option<&'a str>,
    pub meldung_nummer_praefix: Option<&'a str>,
    pub auftrag_nummer_praefix: Option<&'a str>,
    pub einsatz_nummer_praefix: Option<&'a str>,
    pub meldung_bestaetigung_frist_min: Option<i64>,
    pub auftrag_quittierung_frist_min: Option<i64>,
    pub rueckmeldung_frist_min: Option<i64>,
    pub br_wartezeit_schwelle_min: Option<i64>,
    pub auto_etb_eintraege: Option<i64>,
    /// „Ortung im Einsatz“: `None` lässt den gespeicherten Wert stehen. Geht der Schalter von aus
    /// auf an, hält `speichern` den Erfasser als Bestätigenden fest.
    pub ortung_im_einsatz: Option<bool>,
    /// „Auch Personen orten“: `None` = unverändert. Den Zusammenhang mit `ortung_im_einsatz`
    /// prüft der Handler.
    pub ortung_personen: Option<bool>,
    /// Kategorie-Vorgaben (LFH-749), bereits geprüft: `Some` ersetzt die Liste, `None` lässt sie
    /// unverändert (anders als die übrigen Felder kein Vollersatz, damit ein älterer Client sie
    /// nicht still löscht).
    pub aufbewahrung_kategorien: Option<&'a [KategorieVorgabe]>,
}

/// Lädt die Org-Einstellungen; ohne Zeile Defaults (alle `None`). Strikt per `org_id`.
/// Executor-generisch, damit `meldung::repo::anlegen_tx` in derselben Transaktion liest.
pub async fn laden_oder_default(
    executor: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
    org_id: i64,
) -> Result<OrgEinstellungen, AppError> {
    let row = sqlx::query_as::<_, OrgEinstellungen>(
        "SELECT org_id, zeitzone, zeitdarstellung, einheiten, koordinatenformat, pzc_liste, \
                vorsichtung_verfahren, retention_dauer_tage, skelett_dauer_tage, nachbereitung_tage, etb_nummer_praefix, \
                meldung_nummer_praefix, auftrag_nummer_praefix, einsatz_nummer_praefix, meldung_bestaetigung_frist_min, \
                auftrag_quittierung_frist_min, rueckmeldung_frist_min, br_wartezeit_schwelle_min, auto_etb_eintraege, geocoder_url, \
                fremdebenen_lan_erlaubt, ortung_im_einsatz, ortung_personen, ortung_bestaetigt_von, \
                ortung_bestaetigt_at, geaendert_at, geaendert_von \
         FROM org_einstellungen WHERE org_id = ?",
    )
    .bind(org_id)
    .fetch_optional(executor)
    .await?;
    Ok(row.unwrap_or_else(|| OrgEinstellungen::leer(org_id)))
}

/// Dürfen Fremdebenen dieser Org Ziele im eigenen Netz abrufen (LLH-2099)? Ohne Zeile `false`.
/// Der Abruf einer URL-Ebene (`karte::fremdebene`) fragt vor jedem Abruf, nicht beim Anlegen:
/// ein Entzug wirkt sofort.
pub async fn is_fremdebenen_lan_erlaubt(pool: &SqlitePool, org_id: i64) -> Result<bool, AppError> {
    let wert: Option<i64> = sqlx::query_scalar(
        "SELECT fremdebenen_lan_erlaubt FROM org_einstellungen WHERE org_id = ?",
    )
    .bind(org_id)
    .fetch_optional(pool)
    .await?;
    Ok(wert.is_some_and(|w| w != 0))
}

/// Speichert die Org-Einstellungen (UPSERT auf `org_id`); setzt die Audit-Felder.
/// Vollersatz-Semantik: alle Felder werden überschrieben (leer = None), außer den
/// Kategorie-Vorgaben (s. [`OrgEinstellungenDaten::aufbewahrung_kategorien`]). Eine Transaktion.
pub async fn speichern(
    pool: &SqlitePool,
    org_id: i64,
    erfasser_id: i64,
    daten: OrgEinstellungenDaten<'_>,
) -> Result<Gespeichert, AppError> {
    let im = daten.ortung_im_einsatz.map(i64::from);
    let personen = daten.ortung_personen.map(i64::from);
    // Den Schalter für Fremdebenen im eigenen Netz schreibt nur [`save_fremdebenen_lan`], die
    // Geocoder-URL nur [`save_geocoder`]: beide gelten je Instanz und bleiben hier unberührt
    // (LLH-2131, LLH-2183).
    // `BEGIN IMMEDIATE`: die Ortungs-Schalter vor dem Speichern werden in derselben Transaktion
    // unter Schreibsperre gelesen. Zwei Admins, die gleichzeitig schalten, sehen je den Stand des
    // anderen, und der Eintrag der Admin-Spur folgt dem echten Wechsel (LLH-2099, LLH-2120);
    // ebenso die Fristen (LLH-2140).
    let mut tx = pool.begin_with("BEGIN IMMEDIATE").await?;
    // Liefert ein Hub die Org-Einstellungen, ist dieser Weg als Ganzes gesperrt, auch wenn die
    // verteilten Werte gleich blieben: Kategorie-Vorgaben, Ortungs-Folgen und Audit-Felder hängen
    // an ihm. Der Schutz-Trigger fängt seit LLH-2131 nur noch geänderte verteilte Spalten.
    let vom_hub: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM stammdaten_herkunft \
         WHERE art = 'org_einstellungen' AND org_id = ? AND lokaler_schluessel = '')",
    )
    .bind(org_id)
    .fetch_one(&mut *tx)
    .await?;
    if vom_hub {
        return Err(AppError::Conflict("Wird am Hub gepflegt.".into()));
    }
    let vorher = laden_oder_default(&mut *tx, org_id).await?;
    let ortung_vorher = vorher.ortung_freigabe();
    let fristen_vorher = vorher.fristen();
    sqlx::query(
        "INSERT INTO org_einstellungen \
            (org_id, zeitzone, zeitdarstellung, einheiten, koordinatenformat, \
             retention_dauer_tage, skelett_dauer_tage, nachbereitung_tage, etb_nummer_praefix, \
             meldung_nummer_praefix, auftrag_nummer_praefix, einsatz_nummer_praefix, \
             meldung_bestaetigung_frist_min, auftrag_quittierung_frist_min, rueckmeldung_frist_min, \
             br_wartezeit_schwelle_min, auto_etb_eintraege, pzc_liste, vorsichtung_verfahren, \
             ortung_im_einsatz, ortung_personen, ortung_bestaetigt_von, ortung_bestaetigt_at, \
             geaendert_at, geaendert_von) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, \
                 COALESCE(?, 0), COALESCE(?, 0), \
                 CASE WHEN ? = 1 THEN ? END, CASE WHEN ? = 1 THEN datetime('now') END, \
                 datetime('now'), ?) \
         ON CONFLICT(org_id) DO UPDATE SET \
             zeitzone = excluded.zeitzone, \
             zeitdarstellung = excluded.zeitdarstellung, \
             einheiten = excluded.einheiten, \
             koordinatenformat = excluded.koordinatenformat, \
             retention_dauer_tage = excluded.retention_dauer_tage, \
             skelett_dauer_tage = excluded.skelett_dauer_tage, \
             nachbereitung_tage = excluded.nachbereitung_tage, \
             etb_nummer_praefix = excluded.etb_nummer_praefix, \
             meldung_nummer_praefix = excluded.meldung_nummer_praefix, \
             auftrag_nummer_praefix = excluded.auftrag_nummer_praefix, \
             einsatz_nummer_praefix = excluded.einsatz_nummer_praefix, \
             meldung_bestaetigung_frist_min = excluded.meldung_bestaetigung_frist_min, \
             auftrag_quittierung_frist_min = excluded.auftrag_quittierung_frist_min, \
             rueckmeldung_frist_min = excluded.rueckmeldung_frist_min, \
             br_wartezeit_schwelle_min = excluded.br_wartezeit_schwelle_min, \
             auto_etb_eintraege = excluded.auto_etb_eintraege, \
             pzc_liste = excluded.pzc_liste, \
             vorsichtung_verfahren = excluded.vorsichtung_verfahren, \
             ortung_im_einsatz = COALESCE(?, ortung_im_einsatz), \
             ortung_personen = COALESCE(?, ortung_personen), \
             ortung_bestaetigt_von = CASE WHEN ? = 1 AND ortung_im_einsatz = 0 THEN ? \
                                          ELSE ortung_bestaetigt_von END, \
             ortung_bestaetigt_at = CASE WHEN ? = 1 AND ortung_im_einsatz = 0 \
                                         THEN datetime('now') ELSE ortung_bestaetigt_at END, \
             geaendert_at = excluded.geaendert_at, \
             geaendert_von = excluded.geaendert_von",
    )
    .bind(org_id)
    .bind(daten.zeitzone)
    .bind(daten.zeitdarstellung)
    .bind(daten.einheiten)
    .bind(daten.koordinatenformat)
    .bind(daten.retention_dauer_tage)
    .bind(daten.skelett_dauer_tage)
    .bind(daten.nachbereitung_tage)
    .bind(daten.etb_nummer_praefix)
    .bind(daten.meldung_nummer_praefix)
    .bind(daten.auftrag_nummer_praefix)
    .bind(daten.einsatz_nummer_praefix)
    .bind(daten.meldung_bestaetigung_frist_min)
    .bind(daten.auftrag_quittierung_frist_min)
    .bind(daten.rueckmeldung_frist_min)
    .bind(daten.br_wartezeit_schwelle_min)
    .bind(daten.auto_etb_eintraege)
    .bind(daten.pzc_liste)
    .bind(daten.vorsichtung_verfahren)
    // Ortung, erst für die neue Zeile, dann für das Update (SET liest die alten Werte, die
    // Bestätigung greift also nur beim Wechsel von aus auf an).
    .bind(im)
    .bind(personen)
    .bind(im)
    .bind(erfasser_id)
    .bind(im)
    .bind(erfasser_id)
    .bind(im)
    .bind(personen)
    .bind(im)
    .bind(erfasser_id)
    .bind(im)
    .execute(&mut *tx)
    .await?;
    if let Some(vorgaben) = daten.aufbewahrung_kategorien {
        super::aufbewahrung_kategorie::ersetzen(&mut tx, org_id, erfasser_id, vorgaben).await?;
    }
    // Ohne Personenortung (auch mit „Ortung im Einsatz“ aus) verschwinden die Personen der
    // laufenden Helfer von der Karte, in derselben Transaktion (Spec Helfer-App, „Org-Schalter“).
    let personen_geloescht = if daten.ortung_personen == Some(false) {
        crate::helfer::position::personen_der_org_loeschen(&mut tx, org_id).await?
    } else {
        Vec::new()
    };
    // Den Endstand noch unter der Schreibsperre lesen: nach dem Commit könnte ein zweiter Admin
    // schon umgeschaltet haben, und die Admin-Spur würde dessen Stand mit unserem Vorher
    // vergleichen (LLH-2120, Review).
    let einstellungen = laden_oder_default(&mut *tx, org_id).await?;
    tx.commit().await?;
    Ok(Gespeichert {
        einstellungen,
        personen_geloescht,
        ortung_vorher,
        fristen_vorher,
    })
}

/// Ergebnis von [`speichern`].
pub struct Gespeichert {
    /// Stand nach dem Speichern, in derselben Transaktion gelesen wie die `*_vorher`-Werte.
    pub einstellungen: OrgEinstellungen,
    /// `(einsatz_id, person_id)` der Helfer, deren Personenposition gelöscht wurde; der Aufrufer
    /// meldet sie nach dem Commit live.
    pub personen_geloescht: Vec<(i64, i64)>,
    /// Ortungs-Schalter vor dem Speichern (LLH-2120), in derselben Transaktion gelesen; der
    /// Handler schreibt bei echtem Wechsel die Admin-Spur.
    pub ortung_vorher: OrtungFreigabe,
    /// Fristen vor dem Speichern (LLH-2140), ebenso in derselben Transaktion gelesen.
    pub fristen_vorher: Fristen,
}

/// Ergebnis von [`save_fremdebenen_lan`].
pub struct FremdebenenLanGespeichert {
    pub einstellungen: OrgEinstellungen,
    /// Wert vor dem Speichern, in derselben Transaktion gelesen; der Handler schreibt bei echtem
    /// Wechsel die Admin-Spur.
    pub vorher: bool,
}

/// Setzt nur den Schalter „Fremdebenen dürfen das eigene Netz abrufen“ (LLH-2131). Er gilt je
/// Instanz und wird nie verteilt (`instanz::stammdaten::art::ORG_EINSTELLUNGEN_LOKAL`), deshalb
/// geht das auch an einer Zeile vom Hub: der Schutz-Trigger lässt lokale Spalten durch. Fehlt die
/// Zeile, entsteht sie mit Standardwerten.
///
/// `BEGIN IMMEDIATE`: der alte Wert wird unter Schreibsperre gelesen. Zwei Admins, die
/// gleichzeitig schalten, sehen je den Stand des anderen, und die Admin-Spur folgt dem echten
/// Wechsel (LLH-2099, Abschluss-Review, M5).
pub async fn save_fremdebenen_lan(
    pool: &SqlitePool,
    org_id: i64,
    erfasser_id: i64,
    erlaubt: bool,
) -> Result<FremdebenenLanGespeichert, AppError> {
    let mut tx = pool.begin_with("BEGIN IMMEDIATE").await?;
    let vorher: Option<i64> = sqlx::query_scalar(
        "SELECT fremdebenen_lan_erlaubt FROM org_einstellungen WHERE org_id = ?",
    )
    .bind(org_id)
    .fetch_optional(&mut *tx)
    .await?;
    sqlx::query(
        "INSERT INTO org_einstellungen \
            (org_id, fremdebenen_lan_erlaubt, geaendert_at, geaendert_von) \
         VALUES (?, ?, datetime('now'), ?) \
         ON CONFLICT(org_id) DO UPDATE SET \
             fremdebenen_lan_erlaubt = excluded.fremdebenen_lan_erlaubt, \
             geaendert_at = excluded.geaendert_at, \
             geaendert_von = excluded.geaendert_von",
    )
    .bind(org_id)
    .bind(i64::from(erlaubt))
    .bind(erfasser_id)
    .execute(&mut *tx)
    .await?;
    // Endstand noch unter der Schreibsperre lesen (wie in [`speichern`], LLH-2120).
    let einstellungen = laden_oder_default(&mut *tx, org_id).await?;
    tx.commit().await?;
    Ok(FremdebenenLanGespeichert {
        einstellungen,
        vorher: vorher.is_some_and(|w| w != 0),
    })
}

/// Ob `wert` für die verteilte Spalte `spalte` der Org-Einstellungen gültig ist, mit denselben
/// Prüfern wie `PUT /api/org-settings` (LLH-2183, Entscheidung 5 des Entwurfs
/// `2026-11-30-esaic10f-gegenstelle-bestimmt-zu-viel-design.md`). Die Stammdaten-Übernahme ruft
/// das für jede gelieferte Spalte; `null` gilt, wo die API `None` annimmt und die Spalte `NULL`
/// erlaubt. Eine unbekannte Spalte ist nie gültig. Wächter:
/// `tests::jede_verteilte_spalte_hat_einen_pruefer`.
pub fn is_gueltiger_verteilter_wert(spalte: &str, wert: &serde_json::Value) -> bool {
    use crate::einsatz::einstellungen as e;
    let text = |pruefer: fn(&str) -> bool| wert.is_null() || wert.as_str().is_some_and(pruefer);
    let zahl = |pruefer: fn(i64) -> bool| wert.is_null() || wert.as_i64().is_some_and(pruefer);
    let schalter = || matches!(wert.as_i64(), Some(0 | 1));
    match spalte {
        "zeitzone" => text(e::ist_gueltige_zeitzone),
        "zeitdarstellung" => text(e::ist_gueltige_zeitdarstellung),
        "einheiten" => text(e::ist_gueltiges_einheiten_system),
        "koordinatenformat" => text(e::ist_gueltiges_koordinatenformat),
        "pzc_liste" => text(crate::person::pzc::ist_gueltige_pzc_liste),
        "vorsichtung_verfahren" => text(crate::helfer::vorsichtung::ist_gueltiges_verfahren),
        "etb_nummer_praefix"
        | "meldung_nummer_praefix"
        | "auftrag_nummer_praefix"
        | "einsatz_nummer_praefix" => text(e::ist_gueltiges_nummer_praefix),
        "meldung_bestaetigung_frist_min"
        | "auftrag_quittierung_frist_min"
        | "rueckmeldung_frist_min"
        | "br_wartezeit_schwelle_min" => zahl(e::ist_gueltige_frist_min),
        "retention_dauer_tage" | "nachbereitung_tage" => zahl(e::ist_gueltige_retention_dauer),
        "skelett_dauer_tage" => zahl(e::ist_gueltige_skelett_dauer),
        "auto_etb_eintraege" => wert.is_null() || schalter(),
        "ortung_im_einsatz" | "ortung_personen" => schalter(),
        "ortung_bestaetigt_at" => {
            wert.is_null()
                || wert
                    .as_str()
                    .is_some_and(|s| crate::zeit::parse(s).is_some())
        }
        _ => false,
    }
}

/// Setzt nur die Geocoder-URL (LLH-2183). Sie gilt je Instanz und wird nie verteilt
/// (`instanz::stammdaten::art::ORG_EINSTELLUNGEN_LOKAL`): eine Adresse im Netz dieser Instanz.
/// Deshalb geht das auch an einer Zeile vom Hub; der Schutz-Trigger lässt lokale Spalten durch.
/// Fehlt die Zeile, entsteht sie mit Standardwerten. `url` ist bereits geprüft
/// (`einsatz::einstellungen::ist_gueltige_geocoder_url`); `None` heißt: die Vorgabe gilt.
pub async fn save_geocoder(
    pool: &SqlitePool,
    org_id: i64,
    erfasser_id: i64,
    url: Option<&str>,
) -> Result<OrgEinstellungen, AppError> {
    let mut tx = pool.begin_with("BEGIN IMMEDIATE").await?;
    sqlx::query(
        "INSERT INTO org_einstellungen (org_id, geocoder_url, geaendert_at, geaendert_von) \
         VALUES (?, ?, datetime('now'), ?) \
         ON CONFLICT(org_id) DO UPDATE SET \
             geocoder_url = excluded.geocoder_url, \
             geaendert_at = excluded.geaendert_at, \
             geaendert_von = excluded.geaendert_von",
    )
    .bind(org_id)
    .bind(url)
    .bind(erfasser_id)
    .execute(&mut *tx)
    .await?;
    let einstellungen = laden_oder_default(&mut *tx, org_id).await?;
    tx.commit().await?;
    Ok(einstellungen)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;
    use sqlx::SqlitePool;

    /// Wächter (LLH-2183): jede verteilte Spalte der Org-Einstellungen hat einen Prüfer. Eine neue
    /// Spalte in `instanz::stammdaten::art` ohne Eintrag in `is_gueltiger_verteilter_wert` fällt
    /// hier auf; die Übernahme verwürfe sonst jeden ihrer Werte.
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
            "auto_etb_eintraege" | "ortung_im_einsatz" | "ortung_personen" => json!(1),
            "ortung_bestaetigt_at" => json!("2026-11-30 10:00:00"),
            andere => panic!("Spalte {andere} ohne Beispiel im Wächter"),
        };
        let b = crate::instanz::stammdaten::art::beschreibung(
            crate::instanz::stammdaten::StammdatenArt::OrgEinstellungen,
        );
        for s in b.spalten {
            assert!(
                is_gueltiger_verteilter_wert(s, &beispiel(s)),
                "{s} hat keinen Prüfer"
            );
        }
    }

    #[test]
    fn pruefer_wie_die_api() {
        use serde_json::json;
        assert!(!is_gueltiger_verteilter_wert(
            "retention_dauer_tage",
            &json!(0)
        ));
        assert!(is_gueltiger_verteilter_wert(
            "retention_dauer_tage",
            &json!(null)
        ));
        assert!(is_gueltiger_verteilter_wert(
            "zeitzone",
            &json!("Europe/Berlin")
        ));
        // Wie die API: eine Zeitzone muss nur gesetzt sein (`ist_gueltige_zeitzone`).
        assert!(!is_gueltiger_verteilter_wert("zeitzone", &json!("  ")));
        assert!(!is_gueltiger_verteilter_wert(
            "etb_nummer_praefix",
            &json!("ABCDEFGHIJ")
        ));
        assert!(!is_gueltiger_verteilter_wert(
            "auto_etb_eintraege",
            &json!(2)
        ));
        assert!(!is_gueltiger_verteilter_wert(
            "ortung_im_einsatz",
            &json!(null)
        ));
        assert!(!is_gueltiger_verteilter_wert(
            "ortung_bestaetigt_at",
            &json!("gestern")
        ));
        assert!(!is_gueltiger_verteilter_wert(
            "meldung_bestaetigung_frist_min",
            &json!("30")
        ));
        assert!(!is_gueltiger_verteilter_wert("pzc_liste", &json!("x-1")));
        assert!(is_gueltiger_verteilter_wert("pzc_liste", &json!(null)));
        assert!(!is_gueltiger_verteilter_wert(
            "geocoder_url",
            &json!("http://x.example.org")
        ));
    }

    /// Org(1) + Benutzer; liefert die benutzer_id. `org_einstellungen` ist 1:1 je Org, ein Einsatz
    /// ist nicht nötig.
    async fn fixture(pool: &SqlitePool) -> i64 {
        sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Orga')")
            .execute(pool)
            .await
            .unwrap();
        sqlx::query_scalar::<_, i64>(
            "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'admin', 'admin', 'h') RETURNING id",
        )
        .fetch_one(pool)
        .await
        .unwrap()
    }

    #[tokio::test]
    async fn laden_oder_default_ohne_zeile_ist_leer() {
        let pool = db::test_pool().await;
        let _bid = fixture(&pool).await;

        let e = laden_oder_default(&pool, 1).await.unwrap();
        assert_eq!(e.org_id, 1);
        assert_eq!(e.zeitzone, None);
        assert_eq!(e.zeitdarstellung, None);
        assert_eq!(e.einheiten, None);
        assert_eq!(e.koordinatenformat, None);
        assert_eq!(e.pzc_liste, None);
        assert_eq!(e.retention_dauer_tage, None);
        assert_eq!(e.skelett_dauer_tage, None);
        assert_eq!(e.nachbereitung_tage, None);
        assert_eq!(e.etb_nummer_praefix, None);
        assert_eq!(e.meldung_nummer_praefix, None);
        assert_eq!(e.auftrag_nummer_praefix, None);
        assert_eq!(e.meldung_bestaetigung_frist_min, None);
        assert_eq!(e.auftrag_quittierung_frist_min, None);
        assert_eq!(e.auto_etb_eintraege, None);
        assert_eq!(e.geaendert_at, None);
        assert_eq!(e.geaendert_von, None);
    }

    #[tokio::test]
    async fn speichern_upsert_und_laden() {
        let pool = db::test_pool().await;
        let bid = fixture(&pool).await;

        // Erster Speichervorgang: alle Felder setzen.
        let vorgaben = vec![KategorieVorgabe {
            kategorie: crate::einsatz::retention::Datenkategorie::Personenauskunft,
            dauer_tage: 0,
            rechtsgrundlage: "§ 46 Abs. 5 BHKG NRW".into(),
        }];
        let g = speichern(
            &pool,
            1,
            bid,
            OrgEinstellungenDaten {
                zeitzone: Some("Europe/Berlin"),
                zeitdarstellung: Some("taktisch"),
                einheiten: Some("metrisch"),
                koordinatenformat: Some("mgrs"),
                pzc_liste: Some("by-2023-12"),
                retention_dauer_tage: Some(365),
                skelett_dauer_tage: Some(3650),
                nachbereitung_tage: Some(30),
                etb_nummer_praefix: Some("EB-"),
                meldung_nummer_praefix: Some("M-"),
                auftrag_nummer_praefix: Some("A-"),
                einsatz_nummer_praefix: Some("WF-"),
                meldung_bestaetigung_frist_min: Some(30),
                auftrag_quittierung_frist_min: Some(45),
                rueckmeldung_frist_min: Some(90),
                br_wartezeit_schwelle_min: Some(90),
                auto_etb_eintraege: Some(0),
                ortung_im_einsatz: Some(true),
                ortung_personen: Some(true),
                aufbewahrung_kategorien: Some(&vorgaben),
                vorsichtung_verfahren: Some("prior-2018"),
            },
        )
        .await
        .unwrap()
        .einstellungen;

        assert_eq!(g.org_id, 1);
        assert_eq!(g.zeitzone.as_deref(), Some("Europe/Berlin"));
        assert_eq!(g.skelett_dauer_tage, Some(3650));
        assert_eq!(g.nachbereitung_tage, Some(30));
        assert_eq!(g.einsatz_nummer_praefix.as_deref(), Some("WF-"));
        assert_eq!(
            g.auftrag_nummer_praefix.as_deref(),
            Some("A-"),
            "Nachbar nicht verrutscht"
        );
        assert_eq!(g.zeitdarstellung.as_deref(), Some("taktisch"));
        assert_eq!(g.einheiten.as_deref(), Some("metrisch"));
        assert_eq!(g.koordinatenformat.as_deref(), Some("mgrs"));
        assert_eq!(g.pzc_liste.as_deref(), Some("by-2023-12"));
        assert_eq!(g.vorsichtung_verfahren.as_deref(), Some("prior-2018"));
        assert_eq!(g.retention_dauer_tage, Some(365));
        assert_eq!(g.etb_nummer_praefix.as_deref(), Some("EB-"));
        assert_eq!(g.meldung_nummer_praefix.as_deref(), Some("M-"));
        assert_eq!(g.auftrag_nummer_praefix.as_deref(), Some("A-"));
        assert_eq!(g.meldung_bestaetigung_frist_min, Some(30));
        assert_eq!(g.auftrag_quittierung_frist_min, Some(45));
        assert_eq!(g.rueckmeldung_frist_min, Some(90));
        assert_eq!(g.auto_etb_eintraege, Some(0));
        assert_eq!(
            g.fremdebenen_lan_erlaubt, 0,
            "speichern setzt den LAN-Schalter nie"
        );
        assert_eq!(
            g.geocoder_url, None,
            "speichern setzt den Geocoder nie (LLH-2183)"
        );
        assert!(g.geaendert_at.is_some());
        assert_eq!(g.geaendert_von, Some(bid));
        assert_eq!((g.ortung_im_einsatz, g.ortung_personen), (1, 1));
        assert_eq!(g.ortung_bestaetigt_von, Some(bid), "Einschalten bestätigt");
        assert!(g.ortung_bestaetigt_at.is_some());

        // Anzeige spiegelt alle Felder.
        let a = g.anzeige(Vec::new());
        assert_eq!(a.org_id, 1);
        assert_eq!(a.retention_dauer_tage, Some(365));
        assert_eq!(a.auto_etb_eintraege, Some(0));

        // Upsert: zweites Speichern überschreibt dieselbe Zeile (Vollersatz).
        let zweite = speichern(
            &pool,
            1,
            bid,
            OrgEinstellungenDaten {
                zeitzone: Some("UTC"),
                ..Default::default()
            },
        )
        .await
        .unwrap()
        .einstellungen;
        assert_eq!(zweite.zeitzone.as_deref(), Some("UTC"));
        assert_eq!(zweite.zeitdarstellung, None);
        assert_eq!(zweite.pzc_liste, None, "Vollersatz leert die PZC-Liste");
        assert_eq!(zweite.retention_dauer_tage, None);
        assert_eq!(
            zweite.nachbereitung_tage, None,
            "Vollersatz leert die Nachbereitung"
        );
        assert_eq!(zweite.auto_etb_eintraege, None);
        assert_eq!(
            ortung_der_org(&pool, 1).await.unwrap(),
            OrtungFreigabe {
                im_einsatz: true,
                personen: true
            },
            "die Ortung fällt nicht dem Vollersatz zum Opfer"
        );

        // COUNT == 1 nach zwei Speichervorgängen (UPSERT, kein zweiter Insert).
        let anzahl: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM org_einstellungen WHERE org_id = 1")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(anzahl, 1);

        // geaendert_von ist gesetzt.
        assert_eq!(zweite.geaendert_von, Some(bid));

        // LFH-749: Kategorie-Vorgaben stehen nach dem ersten Speichern; das zweite ohne Feld
        // lässt sie stehen (kein Vollersatz für die Liste).
        assert_eq!(
            super::super::aufbewahrung_kategorie::laden(&pool, 1)
                .await
                .unwrap(),
            vorgaben
        );
    }

    #[tokio::test]
    async fn lan_schalter_liest_den_alten_wert_in_der_transaktion_und_bleibt_beim_speichern() {
        let pool = db::test_pool().await;
        let bid = fixture(&pool).await;
        let g = save_fremdebenen_lan(&pool, 1, bid, true).await.unwrap();
        assert_eq!(
            (g.einstellungen.fremdebenen_lan_erlaubt, g.vorher),
            (1, false)
        );
        assert_eq!(g.einstellungen.geaendert_von, Some(bid));
        assert!(is_fremdebenen_lan_erlaubt(&pool, 1).await.unwrap());
        let g = save_fremdebenen_lan(&pool, 1, bid, true).await.unwrap();
        assert_eq!(
            (g.einstellungen.fremdebenen_lan_erlaubt, g.vorher),
            (1, true)
        );

        // Der Vollersatz der übrigen Einstellungen lässt den Schalter stehen.
        let z = speichern(
            &pool,
            1,
            bid,
            OrgEinstellungenDaten {
                zeitzone: Some("UTC"),
                ..Default::default()
            },
        )
        .await
        .unwrap();
        assert_eq!(z.einstellungen.fremdebenen_lan_erlaubt, 1);
        assert_eq!(z.einstellungen.zeitzone.as_deref(), Some("UTC"));

        let g = save_fremdebenen_lan(&pool, 1, bid, false).await.unwrap();
        assert_eq!(
            (g.einstellungen.fremdebenen_lan_erlaubt, g.vorher),
            (0, true)
        );
        assert_eq!(
            g.einstellungen.zeitzone.as_deref(),
            Some("UTC"),
            "nur der Schalter ändert sich"
        );
    }

    #[tokio::test]
    async fn fristen_vorher_kommen_aus_der_speicher_transaktion() {
        let pool = db::test_pool().await;
        let bid = fixture(&pool).await;
        let skelett = |tage: i64| OrgEinstellungenDaten {
            skelett_dauer_tage: Some(tage),
            ..Default::default()
        };
        let g = speichern(&pool, 1, bid, skelett(3650)).await.unwrap();
        assert_eq!(
            (g.einstellungen.fristen().skelett, g.fristen_vorher.skelett),
            (Some(3650), None)
        );
        let g = speichern(&pool, 1, bid, skelett(365)).await.unwrap();
        assert_eq!(
            (g.einstellungen.fristen().skelett, g.fristen_vorher.skelett),
            (Some(365), Some(3650))
        );
    }

    #[test]
    fn spur_wechsel_nennt_nur_echte_wechsel_in_fester_reihenfolge() {
        let mut vorher = OrgEinstellungen::leer(1);
        vorher.ortung_im_einsatz = 1;
        vorher.ortung_personen = 1;
        vorher.skelett_dauer_tage = Some(3650);
        vorher.nachbereitung_tage = Some(30);
        let mut nachher = vorher.clone();
        assert_eq!(
            spur_wechsel(vorher.fristen(), vorher.ortung_freigabe(), &nachher),
            vec![]
        );
        // Ortung aus nimmt die Personen mit; Skelett verkürzt, Nachbereitung geleert.
        nachher.ortung_im_einsatz = 0;
        nachher.skelett_dauer_tage = Some(365);
        nachher.nachbereitung_tage = None;
        let w = spur_wechsel(vorher.fristen(), vorher.ortung_freigabe(), &nachher);
        let aktionen: Vec<_> = w.iter().map(|w| (w.aktion, w.ziel)).collect();
        assert_eq!(
            aktionen,
            vec![
                (AdminAktion::OrtungAusgeschaltet, "ortung"),
                (AdminAktion::OrtungPersonenAusgeschaltet, "ortung_personen"),
                (AdminAktion::SkelettFristGeaendert, "skelett_frist"),
                (
                    AdminAktion::NachbereitungFristGeaendert,
                    "nachbereitung_frist"
                ),
            ]
        );
        assert_eq!(w[0].angaben, None);
        let tage = |i: usize| {
            let a = w[i].angaben.as_ref().unwrap();
            (a.tage_vorher, a.tage)
        };
        assert_eq!(tage(2), (Some(3650), Some(365)));
        assert_eq!(tage(3), (Some(30), None));
    }
}
