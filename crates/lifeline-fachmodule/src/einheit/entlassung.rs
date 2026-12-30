//! Eine ganze Einheit samt Untereinheiten entlassen und zurücknehmen (LLH-2541, Wahl E1; Entwurf
//! `docs/superpowers/specs/2026-12-09-jcfdl3w5-kraefte-umgliedern-design.md`, „Entlassen einer
//! ganzen Einheit“; Plan `docs/superpowers/plans/2026-12-09-jcfdl3w5-einheit-entlassen.md`).
//!
//! Umfang ist die Einheit mit allen aktiven Untereinheiten (Teilbaum). Jede aktive Person, jedes
//! Fahrzeug und jeder Materialposten einer dieser Einheiten (Material auch auf einem ihrer
//! Fahrzeuge) geht wie über die Einzelroute, mit gemerktem Vorzustand an der Zeile, aber ohne
//! deren ETB-Eintrag. Reihenfolge Personal → Material → Fahrzeuge, danach jede Einheit weich
//! aufgelöst von unten nach oben ([`crate::einheit::repo::Aufloesung::Entlassen`]). Ein
//! ETB-Eintrag für alles. Den Vorzustand der Einheiten hält die Wurzel
//! ([`EinheitEntlassungVorzustand`]).
//!
//! Die Rücknahme (nur die entlassende Person, nur innerhalb von
//! [`crate::entlassung::RUECKNAHME_FRIST_MINUTEN`]) ist eine bewusste Ausnahme zu „eine aufgelöste
//! Einheit wird nicht reaktiviert“ (LLH-1079), nur für dieses Entlassen. Sie nimmt die Einheiten
//! von oben nach unten wieder auf, dann Fahrzeuge → Material → Personal je über die Rücknahme der
//! Einzelroute, damit Führung, Sitz auf dem Fahrzeug und Beladung zurückkommen. Was davon nicht
//! geht, steht in `ausgelassen`; der Rest kommt trotzdem zurück. Auch die Schicht, die genau dieses
//! Entlassen beendet hat, läuft wieder, an jeder Einheit des Teilbaums: Sonst erwartete niemand
//! mehr eine Rückmeldung von ihr (`meldung::rueckmeldung`). Bereitstellungsraum, Einträge als
//! ablösende Einheit, gekoppelte Geräte und Skizzenbezüge kommen nicht zurück und stehen dann
//! ebenso dort.

use crate::entlassung::{RuecknahmeAusgelassen, VorzustandTabelle};
use crate::error::AppError;
use crate::kraefte_disposition::ids_json;
use serde::{Deserialize, Serialize};
use sqlx::SqliteConnection;
use utoipa::ToSchema;

/// Höchstzahl je Liste in `expected` (`src/AGENTS.md`, „Eingabegrenzen“): so viele Kräfte hat
/// keine Einheit.
pub const ERWARTET_LISTE_MAX: usize = 2_000;

/// Name einer Einheit im Teilbaum (Vorschau).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct EinheitKurz {
    pub id: i64,
    pub name: String,
}

/// Funkrufname eines Fahrzeugs im Teilbaum (Vorschau).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct FahrzeugKurz {
    pub id: i64,
    pub funkrufname: String,
}

/// Antwort von `GET …/units/{eid}/stand-down`: wer mit dem Entlassen geht. `einheiten` ist der
/// Teilbaum, die Einheit selbst zuerst; die übrigen Listen nach Kennung. `gesperrt` nennt ein
/// fehlendes Schreibrecht in Worten; dann lehnt das Entlassen mit 403 ab.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct EinheitEntlassungVorschau {
    pub einheiten: Vec<EinheitKurz>,
    pub personal: Vec<i64>,
    pub fahrzeuge: Vec<FahrzeugKurz>,
    pub material: Vec<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gesperrt: Option<String>,
}

/// Antwort von `POST …/units/{eid}/stand-down`: bis wann die Rücknahme gelingt.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct EinheitEntlassungAntwort {
    pub ruecknahme_bis: String,
}

/// Antwort von `POST …/units/{eid}/stand-down/undo`: was nicht zurückkam.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct EinheitEntlassungRuecknahmeAntwort {
    pub ausgelassen: Vec<RuecknahmeAusgelassen>,
}

/// Body von `POST …/units/{eid}/stand-down`, ganz optional. `expected` sind die Kennungen der
/// Vorschau; weicht der Stand ab, 409 `veraltet`.
#[derive(Debug, Default, Deserialize)]
pub struct EinheitEntlassungBody {
    #[serde(default)]
    pub expected: Option<EinheitEntlassungErwartet>,
}

/// `expected` von [`EinheitEntlassungBody`]: alle vier Listen Pflicht, Reihenfolge egal.
#[derive(Debug, Clone, Deserialize)]
pub struct EinheitEntlassungErwartet {
    pub personal: Vec<i64>,
    pub vehicles: Vec<i64>,
    pub material: Vec<i64>,
    pub units: Vec<i64>,
}

impl EinheitEntlassungErwartet {
    /// Gedeckelt vor dem Entdoppeln (400), dann sortiert und entdoppelt.
    pub fn normalisiert(mut self) -> Result<Self, AppError> {
        for (feld, liste) in [
            ("personal", &mut self.personal),
            ("vehicles", &mut self.vehicles),
            ("material", &mut self.material),
            ("units", &mut self.units),
        ] {
            if liste.len() > ERWARTET_LISTE_MAX {
                return Err(AppError::Validation(format!(
                    "expected.{feld} darf höchstens {ERWARTET_LISTE_MAX} Einträge haben"
                )));
            }
            liste.sort_unstable();
            liste.dedup();
        }
        Ok(self)
    }
}

/// Eine Einheit des Teilbaums im Vorzustand: wo sie hing und welche Sprechgruppen sie trug.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct EinheitVorzustand {
    pub id: i64,
    #[serde(default)]
    pub ueber_einheit_id: Option<i64>,
    #[serde(default)]
    pub sprechgruppen: Vec<i64>,
}

/// Vorzustand des Entlassens an der Wurzel-Einheit (`einsatz_einheit.entlassung_vorzustand`,
/// Migration 0449). Nur der Server schreibt und liest ihn.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct EinheitEntlassungVorzustand {
    pub entlassen_at: String,
    pub entlassen_von: i64,
    /// Der Teilbaum, Wurzel zuerst, jede Einheit nach ihrer Über-Einheit.
    pub einheiten: Vec<EinheitVorzustand>,
    #[serde(default)]
    pub personal: Vec<i64>,
    #[serde(default)]
    pub fahrzeuge: Vec<i64>,
    #[serde(default)]
    pub material: Vec<i64>,
    /// Eine Einheit hat einen Bereitstellungsraum verlassen.
    #[serde(default)]
    pub br: bool,
    /// Eine Einheit war als ablösende eingetragen.
    #[serde(default)]
    pub abloeser: bool,
    /// Gekoppelte Geräte einer Einheit wurden widerrufen.
    #[serde(default)]
    pub geraete: bool,
    /// Eine Einheit stand in der Fernmeldeskizze.
    #[serde(default)]
    pub skizze: bool,
}

/// Wer mit dem Entlassen geht ([`lade_umfang_tx`]).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Umfang {
    /// Teilbaum, Wurzel zuerst, Ebene für Ebene (`(id, name, ueber_einheit_id)`).
    pub einheiten: Vec<(i64, String, Option<i64>)>,
    pub personal: Vec<i64>,
    pub fahrzeuge: Vec<(i64, String)>,
    pub material: Vec<i64>,
}

impl Umfang {
    pub fn einheit_ids(&self) -> Vec<i64> {
        self.einheiten.iter().map(|(id, _, _)| *id).collect()
    }

    fn fahrzeug_ids(&self) -> Vec<i64> {
        self.fahrzeuge.iter().map(|(id, _)| *id).collect()
    }

    /// Stimmt der Stand mit `expected` überein (beide sortiert und entdoppelt)?
    pub fn passt_zu(&self, erwartet: &EinheitEntlassungErwartet) -> bool {
        let mut einheiten = self.einheit_ids();
        einheiten.sort_unstable();
        self.personal == erwartet.personal
            && self.fahrzeug_ids() == erwartet.vehicles
            && self.material == erwartet.material
            && einheiten == erwartet.units
    }

    pub fn vorschau(&self, gesperrt: Option<String>) -> EinheitEntlassungVorschau {
        EinheitEntlassungVorschau {
            einheiten: self
                .einheiten
                .iter()
                .map(|(id, name, _)| EinheitKurz {
                    id: *id,
                    name: name.clone(),
                })
                .collect(),
            personal: self.personal.clone(),
            fahrzeuge: self
                .fahrzeuge
                .iter()
                .map(|(id, funkrufname)| FahrzeugKurz {
                    id: *id,
                    funkrufname: funkrufname.clone(),
                })
                .collect(),
            material: self.material.clone(),
            gesperrt,
        }
    }
}

/// Welche Module die Person beschreiben darf, deren Kräfte das Entlassen berührt. Das Recht
/// Einheiten setzt das Gate der Route voraus.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct EntlassungRechte {
    pub einheiten: bool,
    pub personal: bool,
    pub fahrzeuge: bool,
    pub material: bool,
}

/// Das fehlende Schreibrecht in Worten, wenn der Umfang eine Kraft dieses Moduls hat („Entlassen
/// braucht das Schreibrecht Fahrzeuge“), sonst `None`. Querweg ins Zielmodul (`src/AGENTS.md`,
/// „Querwege prüfen das Zielrecht“).
pub fn gesperrt(umfang: &Umfang, rechte: EntlassungRechte) -> Option<String> {
    let mut fehlt: Vec<String> = Vec::new();
    for (noetig, darf, modul) in [
        (true, rechte.einheiten, "Einheiten"),
        (!umfang.personal.is_empty(), rechte.personal, "Personal"),
        (!umfang.fahrzeuge.is_empty(), rechte.fahrzeuge, "Fahrzeuge"),
        (!umfang.material.is_empty(), rechte.material, "Material"),
    ] {
        if noetig && !darf {
            fehlt.push(modul.to_string());
        }
    }
    if fehlt.is_empty() {
        return None;
    }
    Some(format!(
        "Entlassen braucht das Schreibrecht {}",
        aufzaehlung(&fehlt)
    ))
}

fn aufzaehlung(teile: &[String]) -> String {
    match teile {
        [] => String::new(),
        [eins] => eins.clone(),
        [vorne @ .., letztes] => format!("{} und {letztes}", vorne.join(", ")),
    }
}

/// Sammelt den Umfang des Entlassens: die aktive Einheit `eid` (aufgelöst → 409, fremd → 404)
/// mit allen aktiven Untereinheiten und deren aktiven Kräften. Material zählt auch, wenn es auf
/// einem Fahrzeug des Teilbaums liegt: es geht mit dem Fahrzeug.
pub async fn lade_umfang_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    eid: i64,
) -> Result<Umfang, AppError> {
    super::repo::require_aktiv_tx(conn, einsatz_id, eid).await?;
    let alle: Vec<(i64, String, Option<i64>)> = sqlx::query_as(
        "SELECT id, name, ueber_einheit_id FROM einsatz_einheit \
         WHERE einsatz_id = ? AND aufgeloest_at IS NULL ORDER BY sortier, id",
    )
    .bind(einsatz_id)
    .fetch_all(&mut *conn)
    .await?;
    let einheiten = teilbaum(&alle, eid);
    let ids = ids_json(&einheiten.iter().map(|(id, _, _)| *id).collect::<Vec<_>>());
    let personal: Vec<i64> = sqlx::query_scalar(
        "SELECT id FROM einsatz_personal \
         WHERE einsatz_id = ?1 AND beendet_at IS NULL \
           AND einheit_id IN (SELECT value FROM json_each(?2)) ORDER BY id",
    )
    .bind(einsatz_id)
    .bind(&ids)
    .fetch_all(&mut *conn)
    .await?;
    let fahrzeug_ids: Vec<i64> = sqlx::query_scalar(
        "SELECT id FROM einsatz_fahrzeug \
         WHERE einsatz_id = ?1 AND beendet_at IS NULL \
           AND einheit_id IN (SELECT value FROM json_each(?2)) ORDER BY id",
    )
    .bind(einsatz_id)
    .bind(&ids)
    .fetch_all(&mut *conn)
    .await?;
    let mut fahrzeuge = Vec::with_capacity(fahrzeug_ids.len());
    for ef_id in &fahrzeug_ids {
        let anzeige =
            crate::fahrzeug::disposition_repo::load_anzeige_tx(conn, einsatz_id, *ef_id, true)
                .await?;
        fahrzeuge.push((*ef_id, anzeige.funkrufname));
    }
    let material: Vec<i64> = sqlx::query_scalar(
        "SELECT id FROM einsatz_material \
         WHERE einsatz_id = ?1 AND beendet_at IS NULL \
           AND (einheit_id IN (SELECT value FROM json_each(?2)) \
                OR einsatz_fahrzeug_id IN (SELECT value FROM json_each(?3))) ORDER BY id",
    )
    .bind(einsatz_id)
    .bind(&ids)
    .bind(ids_json(&fahrzeug_ids))
    .fetch_all(&mut *conn)
    .await?;
    Ok(Umfang {
        einheiten,
        personal,
        fahrzeuge,
        material,
    })
}

/// Der Teilbaum unter `wurzel` aus allen aktiven Einheiten, Wurzel zuerst, Ebene für Ebene in der
/// Reihenfolge von `alle`. Mit Besucht-Menge, damit ein kaputter Zyklus endet (wie
/// `repo::kumuliere`).
fn teilbaum(alle: &[(i64, String, Option<i64>)], wurzel: i64) -> Vec<(i64, String, Option<i64>)> {
    let mut ergebnis: Vec<(i64, String, Option<i64>)> = Vec::new();
    let Some(w) = alle.iter().find(|(id, _, _)| *id == wurzel) else {
        return ergebnis;
    };
    let mut besucht = std::collections::HashSet::from([wurzel]);
    ergebnis.push(w.clone());
    let mut i = 0;
    while i < ergebnis.len() {
        let eltern = ergebnis[i].0;
        for e in alle {
            if e.2 == Some(eltern) && besucht.insert(e.0) {
                ergebnis.push(e.clone());
            }
        }
        i += 1;
    }
    ergebnis
}

/// Was das Entlassen getan hat: für den ETB-Text und die Live-Meldungen nach dem Commit.
#[derive(Debug, Default)]
pub struct Entlassen {
    pub name: String,
    /// Teilbaum, Wurzel zuerst.
    pub einheiten: Vec<i64>,
    pub personal: Vec<(i64, crate::personal::PersonalEntlassungVorzustand)>,
    pub material: Vec<(i64, crate::material::disposition_repo::Entlassen)>,
    pub fahrzeuge: Vec<(i64, crate::fahrzeug::disposition_repo::Entlassen)>,
    /// Je Einheit (von unten nach oben) das Ergebnis des Auflösens.
    pub aufgeloest: Vec<(i64, super::repo::Aufgeloest)>,
    /// Der ETB-Eintrag des Entlassens und die getrennter Ortungen (LLH-2091).
    pub etb_ids: Vec<i64>,
}

/// Entlässt die Einheit `eid` samt Teilbaum in der Transaktion des Aufrufers (Modulkopf). Abweichender
/// Stand gegen `erwartet` → [`AppError::Veraltet`]; fehlt ein Recht für eine vorhandene Kraft →
/// 403 mit Grund. Schreibt den einen ETB-Eintrag (verknüpft mit jeder Einheit des Teilbaums) und
/// den Vorzustand an der Wurzel.
#[allow(clippy::too_many_arguments)]
pub async fn entlassen_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    eid: i64,
    benutzer_id: i64,
    jetzt: &str,
    startwert: i64,
    erwartet: Option<&EinheitEntlassungErwartet>,
    rechte: EntlassungRechte,
) -> Result<Entlassen, AppError> {
    let umfang = lade_umfang_tx(conn, einsatz_id, eid).await?;
    if let Some(e) = erwartet {
        if !umfang.passt_zu(e) {
            return Err(AppError::Veraltet);
        }
    }
    if let Some(grund) = gesperrt(&umfang, rechte) {
        return Err(AppError::ForbiddenMit(grund));
    }
    let mut vorzustand = EinheitEntlassungVorzustand {
        entlassen_at: jetzt.to_string(),
        entlassen_von: benutzer_id,
        personal: umfang.personal.clone(),
        fahrzeuge: umfang.fahrzeug_ids(),
        material: umfang.material.clone(),
        ..EinheitEntlassungVorzustand::default()
    };
    // Vor dem Entlassen der Kräfte: die Sprechgruppen, ob eine Einheit in der Skizze steht, und
    // ihre letzte Besetzung (LLH-1266), die das Auflösen sonst leer fände.
    for (id, _, ueber) in &umfang.einheiten {
        let sprechgruppen: Vec<i64> = sqlx::query_scalar(
            "SELECT sprechgruppe_id FROM einsatz_einheit_sprechgruppe \
             WHERE einheit_id = ? ORDER BY sprechgruppe_id",
        )
        .bind(id)
        .fetch_all(&mut *conn)
        .await?;
        vorzustand.einheiten.push(EinheitVorzustand {
            id: *id,
            ueber_einheit_id: *ueber,
            sprechgruppen,
        });
        vorzustand.skizze |= in_skizze_tx(conn, einsatz_id, *id).await?;
        super::repo::festhalten_letzte_besetzung_tx(conn, *id).await?;
    }

    let mut ergebnis = Entlassen {
        name: umfang.einheiten[0].1.clone(),
        einheiten: umfang.einheit_ids(),
        ..Entlassen::default()
    };
    for ep_id in &umfang.personal {
        let e = crate::personal::disposition_repo::entlassen_tx(
            conn,
            einsatz_id,
            *ep_id,
            benutzer_id,
            jetzt,
        )
        .await?;
        let v = e.vorzustand(jetzt);
        crate::entlassung::merke_vorzustand_tx(
            conn,
            VorzustandTabelle::Personal,
            einsatz_id,
            *ep_id,
            &v,
        )
        .await?;
        ergebnis.personal.push((*ep_id, v));
    }
    for em_id in &umfang.material {
        let e = crate::material::disposition_repo::entlassen_tx(
            conn,
            einsatz_id,
            *em_id,
            benutzer_id,
            jetzt,
        )
        .await?;
        crate::entlassung::merke_vorzustand_tx(
            conn,
            VorzustandTabelle::Material,
            einsatz_id,
            *em_id,
            &e.vorzustand(jetzt),
        )
        .await?;
        ergebnis.material.push((*em_id, e));
    }
    for (ef_id, funkrufname) in &umfang.fahrzeuge {
        let e = crate::fahrzeug::disposition_repo::entlassen_tx(
            conn,
            einsatz_id,
            *ef_id,
            benutzer_id,
            jetzt,
        )
        .await?;
        crate::entlassung::merke_vorzustand_tx(
            conn,
            VorzustandTabelle::Fahrzeug,
            einsatz_id,
            *ef_id,
            &e.vorzustand(jetzt),
        )
        .await?;
        // Die Ortung endet mit dem Fahrzeug: eigener Eintrag wie an der Einzelroute (LLH-2091).
        if e.ortung.is_some() {
            ergebnis.etb_ids.push(
                crate::etb::system_audit_tx(
                    conn,
                    einsatz_id,
                    benutzer_id,
                    startwert,
                    &crate::fahrzeug::etb_text_getrennt(funkrufname),
                )
                .await?,
            );
        }
        ergebnis.fahrzeuge.push((*ef_id, e));
    }
    for (id, _, _) in umfang.einheiten.iter().rev() {
        let a = super::repo::aufloesen_tx(
            conn,
            einsatz_id,
            *id,
            benutzer_id,
            jetzt,
            super::repo::Aufloesung::Entlassen,
        )
        .await?;
        vorzustand.br |= a.br.is_some();
        vorzustand.abloeser |= a.is_abloeser_entfernt;
        vorzustand.geraete |= !a.geraete.is_empty();
        ergebnis.aufgeloest.push((*id, a));
    }

    let fahrzeuge: Vec<String> = umfang.fahrzeuge.iter().map(|(_, f)| f.clone()).collect();
    let untereinheiten: Vec<String> = umfang.einheiten[1..]
        .iter()
        .map(|(_, n, _)| n.clone())
        .collect();
    let etb_id = crate::etb::system_audit_tx(
        conn,
        einsatz_id,
        benutzer_id,
        startwert,
        &super::etb_text_entlassen(
            &ergebnis.name,
            umfang.personal.len(),
            &fahrzeuge,
            umfang.material.len(),
            &untereinheiten,
        ),
    )
    .await?;
    for id in &ergebnis.einheiten {
        crate::etb::repo::link_einheit_tx(conn, etb_id, *id).await?;
    }
    ergebnis.etb_ids.insert(0, etb_id);
    crate::entlassung::merke_vorzustand_tx(
        conn,
        VorzustandTabelle::Einheit,
        einsatz_id,
        eid,
        &vorzustand,
    )
    .await?;
    Ok(ergebnis)
}

/// Steht die Einheit in der Fernmeldeskizze (Lage oder Verbindung)? Das Auflösen vergisst sie
/// dort; die Rücknahme bringt es nicht zurück.
async fn in_skizze_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    id: i64,
) -> Result<bool, AppError> {
    let element = crate::fernmeldewesen::fernmeldeskizze::Element::Einheit(id);
    let (art, bezug_id) = element
        .bezug()
        .map(|b| (Some(b.art.as_str()), b.id))
        .unwrap_or((None, None));
    Ok(sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM fernmeldeskizze_lage WHERE einsatz_id = ?1 AND element = ?2) \
             OR EXISTS(SELECT 1 FROM fernmeldeskizze_verbindung WHERE einsatz_id = ?1 \
                 AND ((von_art = ?3 AND von_id IS ?4) OR (nach_art = ?3 AND nach_id IS ?4)))",
    )
    .bind(einsatz_id)
    .bind(element.schluessel())
    .bind(art)
    .bind(bezug_id)
    .fetch_one(&mut *conn)
    .await?)
}

/// Welche Module die Person beschreiben darf, in die die Rücknahme zurückbindet. Eine Kraft ohne
/// Recht ihres Moduls bleibt entlassen und steht in `ausgelassen`; die übrigen Rechte reicht die
/// Rücknahme an die der Einzelrouten weiter.
#[derive(Debug, Clone, Copy)]
pub struct RuecknahmeRechte {
    pub personal: bool,
    pub fahrzeuge: bool,
    pub material: bool,
    pub bereitstellungsraeume: bool,
    pub unfallhilfsstellen: bool,
    pub einsatzabschnitte: bool,
    pub einsatzdaten: bool,
}

/// Was die Rücknahme zurückgebracht hat (für die Live-Meldungen) und was sie ausgelassen hat.
#[derive(Debug, Default)]
pub struct Ruecknahme {
    pub name: String,
    /// Wieder aufgenommene Einheiten, Wurzel zuerst.
    pub einheiten: Vec<i64>,
    /// Mindestens eine Schicht läuft wieder.
    pub is_schicht_wieder_offen: bool,
    pub fahrzeuge: Vec<(i64, crate::fahrzeug::disposition_repo::Ruecknahme)>,
    pub material: Vec<(i64, crate::material::disposition_repo::Ruecknahme)>,
    pub personal: Vec<(i64, crate::personal::ruecknahme::Ruecknahme)>,
    pub ausgelassen: Vec<RuecknahmeAusgelassen>,
    /// Der ETB-Eintrag der Rücknahme und die wiederhergestellter Ortungen (LLH-2091).
    pub etb_ids: Vec<i64>,
}

fn ruecknahme_conflict() -> AppError {
    AppError::Conflict(
        "Die Entlassung der Einheit lässt sich nicht mehr zurücknehmen; ihre Kräfte lassen sich \
         erneut disponieren"
            .into(),
    )
}

const SAVEPOINT: &str = "einheit_entlassung_kraft";

/// Fehler einer Kraft, die die Rücknahme auslässt statt abzubrechen: Lebenszyklus, Zustand,
/// Recht, Sperrkonflikt. Alles andere (Datenbank, intern) bricht die ganze Rücknahme ab.
fn ist_auslassbar(e: &AppError) -> bool {
    matches!(
        e,
        AppError::Conflict(_)
            | AppError::Validation(_)
            | AppError::Forbidden
            | AppError::ForbiddenMit(_)
            | AppError::UnprocessableEntity(_)
            | AppError::Veraltet
            | AppError::NotFound
    )
}

/// Warum eine Kraft nicht zurückkam: wieder aktiv (erneut disponiert) oder sonst nicht mehr
/// zurückzunehmen (Zeitachse berichtigt, Gerät anderswo im Einsatz).
async fn grund_tx(
    conn: &mut SqliteConnection,
    tabelle: VorzustandTabelle,
    einsatz_id: i64,
    id: i64,
) -> Result<&'static str, AppError> {
    let tabelle = match tabelle {
        VorzustandTabelle::Personal => "einsatz_personal",
        VorzustandTabelle::Fahrzeug => "einsatz_fahrzeug",
        VorzustandTabelle::Material => "einsatz_material",
        VorzustandTabelle::Einheit => "einsatz_einheit",
    };
    let aktiv: Option<bool> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT beendet_at IS NULL FROM {tabelle} WHERE id = ? AND einsatz_id = ?"
    )))
    .bind(id)
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?;
    Ok(match aktiv {
        Some(true) => "inzwischen wieder im Einsatz",
        _ => "lässt sich nicht mehr zurücknehmen",
    })
}

/// Eine Kraft zählt in der Zeile ohne Recht: „1 Person“, „3 Personen“.
fn anzahl(n: usize, eins: &str, viele: &str) -> String {
    if n == 1 {
        format!("1 {eins}")
    } else {
        format!("{n} {viele}")
    }
}

/// Nimmt das Entlassen der Einheit `eid` zurück, in der Transaktion des Aufrufers (Modulkopf).
///
/// Riegel: gemerkter Vorzustand an der Wurzel, dieselbe Person, die Wurzel noch aufgelöst mit
/// genau diesem Zeitpunkt und innerhalb von [`crate::entlassung::RUECKNAHME_FRIST_MINUTEN`];
/// sonst `Conflict`. Der Vorzustand wird geleert (eine zweite Rücknahme → 409).
#[allow(clippy::too_many_arguments)]
pub async fn zuruecknehmen_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    eid: i64,
    benutzer_id: i64,
    jetzt: &str,
    startwert: i64,
    rechte: RuecknahmeRechte,
) -> Result<Ruecknahme, AppError> {
    let zeile: Option<(String, Option<String>, Option<i64>)> = sqlx::query_as(
        "SELECT name, aufgeloest_at, aufgeloest_von FROM einsatz_einheit \
         WHERE id = ? AND einsatz_id = ?",
    )
    .bind(eid)
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?;
    let (name, aufgeloest_at, aufgeloest_von) = zeile.ok_or(AppError::NotFound)?;
    let vorzustand: Option<EinheitEntlassungVorzustand> =
        crate::entlassung::gemerkter_vorzustand_tx(
            conn,
            VorzustandTabelle::Einheit,
            einsatz_id,
            eid,
        )
        .await?;
    let Some(v) = vorzustand else {
        return Err(ruecknahme_conflict());
    };
    let im_riegel = v.entlassen_von == benutzer_id
        && aufgeloest_von == Some(benutzer_id)
        && aufgeloest_at.as_deref() == Some(v.entlassen_at.as_str())
        && v.einheiten.first().map(|e| e.id) == Some(eid)
        && crate::entlassung::is_in_ruecknahme_frist(&v.entlassen_at, jetzt);
    if !im_riegel {
        return Err(ruecknahme_conflict());
    }
    sqlx::query(
        "UPDATE einsatz_einheit SET entlassung_vorzustand = NULL WHERE id = ? AND einsatz_id = ?",
    )
    .bind(eid)
    .bind(einsatz_id)
    .execute(&mut *conn)
    .await?;

    let mut ergebnis = Ruecknahme {
        name: name.clone(),
        ..Ruecknahme::default()
    };
    for (i, e) in v.einheiten.iter().enumerate() {
        reaktiviere_einheit_tx(
            conn,
            einsatz_id,
            e,
            i == 0,
            benutzer_id,
            jetzt,
            &v,
            &mut ergebnis,
        )
        .await?;
    }

    // Fahrzeuge zuerst: Personen setzen sich auf sie, Material wird auf sie geladen.
    if !v.fahrzeuge.is_empty() && !rechte.fahrzeuge {
        ergebnis.ausgelassen.push(RuecknahmeAusgelassen::new(
            anzahl(v.fahrzeuge.len(), "Fahrzeug", "Fahrzeuge"),
            "kein Schreibrecht im Modul Fahrzeuge",
        ));
    } else {
        for ef_id in &v.fahrzeuge {
            let funkrufname =
                crate::fahrzeug::disposition_repo::load_anzeige_tx(conn, einsatz_id, *ef_id, true)
                    .await?
                    .funkrufname;
            let gemerkt: Option<crate::fahrzeug::EntlassungVorzustand> =
                crate::entlassung::gemerkter_vorzustand_tx(
                    conn,
                    VorzustandTabelle::Fahrzeug,
                    einsatz_id,
                    *ef_id,
                )
                .await?;
            let versuch = match &gemerkt {
                None => Err(ruecknahme_conflict()),
                Some(vz) => {
                    savepoint_tx(conn).await?;
                    let r = crate::fahrzeug::disposition_repo::zuruecknehmen_tx(
                        conn,
                        einsatz_id,
                        *ef_id,
                        benutzer_id,
                        jetzt,
                        vz,
                        crate::fahrzeug::disposition_repo::RuecknahmeRechte {
                            einheiten: true,
                            material: rechte.material,
                            bereitstellungsraeume: rechte.bereitstellungsraeume,
                        },
                    )
                    .await;
                    savepoint_ende_tx(conn, r.is_ok()).await?;
                    r
                }
            };
            match versuch {
                Ok(r) => {
                    if let Some(k) = &r.ortung {
                        ergebnis.etb_ids.push(
                            crate::etb::system_audit_tx(
                                conn,
                                einsatz_id,
                                benutzer_id,
                                startwert,
                                &crate::fahrzeug::etb_text_gekoppelt(
                                    &funkrufname,
                                    &k.zugang_name,
                                    &k.kennung,
                                ),
                            )
                            .await?,
                        );
                    }
                    ergebnis.ausgelassen.extend(r.ausgelassen.iter().cloned());
                    ergebnis.fahrzeuge.push((*ef_id, r));
                }
                Err(e) if ist_auslassbar(&e) => {
                    let grund =
                        grund_tx(conn, VorzustandTabelle::Fahrzeug, einsatz_id, *ef_id).await?;
                    ergebnis
                        .ausgelassen
                        .push(RuecknahmeAusgelassen::new(funkrufname, grund));
                }
                Err(e) => return Err(e),
            }
        }
    }

    if !v.material.is_empty() && !rechte.material {
        ergebnis.ausgelassen.push(RuecknahmeAusgelassen::new(
            anzahl(v.material.len(), "Materialposten", "Materialposten"),
            "kein Schreibrecht im Modul Material",
        ));
    } else {
        for em_id in &v.material {
            let bezeichnung =
                crate::material::disposition_repo::load_anzeige_tx(conn, einsatz_id, *em_id, true)
                    .await?
                    .bezeichnung;
            let gemerkt: Option<crate::material::MaterialEntlassungVorzustand> =
                crate::entlassung::gemerkter_vorzustand_tx(
                    conn,
                    VorzustandTabelle::Material,
                    einsatz_id,
                    *em_id,
                )
                .await?;
            let versuch = match &gemerkt {
                None => Err(ruecknahme_conflict()),
                Some(vz) => {
                    savepoint_tx(conn).await?;
                    let r = crate::material::disposition_repo::zuruecknehmen_tx(
                        conn,
                        einsatz_id,
                        *em_id,
                        benutzer_id,
                        jetzt,
                        vz,
                    )
                    .await;
                    savepoint_ende_tx(conn, r.is_ok()).await?;
                    r
                }
            };
            match versuch {
                Ok(r) => {
                    ergebnis.ausgelassen.extend(r.ausgelassen.iter().cloned());
                    ergebnis.material.push((*em_id, r));
                }
                Err(e) if ist_auslassbar(&e) => {
                    let grund =
                        grund_tx(conn, VorzustandTabelle::Material, einsatz_id, *em_id).await?;
                    ergebnis
                        .ausgelassen
                        .push(RuecknahmeAusgelassen::new(bezeichnung, grund));
                }
                Err(e) => return Err(e),
            }
        }
    }

    if !v.personal.is_empty() && !rechte.personal {
        ergebnis.ausgelassen.push(RuecknahmeAusgelassen::new(
            anzahl(v.personal.len(), "Person", "Personen"),
            "kein Schreibrecht im Modul Personal",
        ));
    } else {
        for ep_id in &v.personal {
            let person =
                crate::personal::disposition_repo::load_anzeige_tx(conn, einsatz_id, *ep_id, true)
                    .await?
                    .name;
            let gemerkt: Option<crate::personal::PersonalEntlassungVorzustand> =
                crate::entlassung::gemerkter_vorzustand_tx(
                    conn,
                    VorzustandTabelle::Personal,
                    einsatz_id,
                    *ep_id,
                )
                .await?;
            let versuch = match &gemerkt {
                None => Err(ruecknahme_conflict()),
                Some(vz) => {
                    savepoint_tx(conn).await?;
                    let r = crate::personal::ruecknahme::zuruecknehmen_tx(
                        conn,
                        einsatz_id,
                        *ep_id,
                        benutzer_id,
                        jetzt,
                        vz,
                        crate::personal::ruecknahme::RuecknahmeRechte {
                            einsatzdaten: rechte.einsatzdaten,
                            einheiten: true,
                            fahrzeuge: rechte.fahrzeuge,
                            unfallhilfsstellen: rechte.unfallhilfsstellen,
                            einsatzabschnitte: rechte.einsatzabschnitte,
                        },
                    )
                    .await;
                    savepoint_ende_tx(conn, r.is_ok()).await?;
                    r
                }
            };
            match versuch {
                Ok(r) => {
                    ergebnis.ausgelassen.extend(r.ausgelassen.iter().cloned());
                    ergebnis.personal.push((*ep_id, r));
                }
                Err(e) if ist_auslassbar(&e) => {
                    let grund =
                        grund_tx(conn, VorzustandTabelle::Personal, einsatz_id, *ep_id).await?;
                    ergebnis
                        .ausgelassen
                        .push(RuecknahmeAusgelassen::new(person, grund));
                }
                Err(e) => return Err(e),
            }
        }
    }

    for (betroffen, bezeichnung, grund) in [
        (v.br, "Bereitstellungsraum", "bleibt verlassen"),
        (
            v.abloeser,
            "Eintrag als ablösende Einheit",
            "bleibt entfernt",
        ),
        (v.geraete, "gekoppelte Geräte", "bleiben widerrufen"),
        (v.skizze, "Fernmeldeskizze", "Bezüge bleiben gelöst"),
    ] {
        if betroffen {
            ergebnis
                .ausgelassen
                .push(RuecknahmeAusgelassen::new(bezeichnung, grund));
        }
    }

    let etb_id = crate::etb::system_audit_tx(
        conn,
        einsatz_id,
        benutzer_id,
        startwert,
        &super::etb_text_entlassung_zurueckgenommen(&name, &ergebnis.ausgelassen),
    )
    .await?;
    for id in &ergebnis.einheiten {
        crate::etb::repo::link_einheit_tx(conn, etb_id, *id).await?;
    }
    ergebnis.etb_ids.insert(0, etb_id);
    Ok(ergebnis)
}

async fn savepoint_tx(conn: &mut SqliteConnection) -> Result<(), AppError> {
    sqlx::query(sqlx::AssertSqlSafe(format!("SAVEPOINT {SAVEPOINT}")))
        .execute(&mut *conn)
        .await?;
    Ok(())
}

/// Schließt den Savepoint einer Kraft: behalten oder zurückrollen. Nach dem Zurückrollen bleibt
/// nichts von ihr geschrieben, keine halbe Kraft.
async fn savepoint_ende_tx(conn: &mut SqliteConnection, behalten: bool) -> Result<(), AppError> {
    if !behalten {
        sqlx::query(sqlx::AssertSqlSafe(format!("ROLLBACK TO {SAVEPOINT}")))
            .execute(&mut *conn)
            .await?;
    }
    sqlx::query(sqlx::AssertSqlSafe(format!("RELEASE {SAVEPOINT}")))
        .execute(&mut *conn)
        .await?;
    Ok(())
}

/// Nimmt eine Einheit des Teilbaums wieder auf: aktiv, ohne festgehaltene letzte Besetzung, an
/// ihrer Über-Einheit, mit ihren Sprechgruppen; die Entlassung in ihrer Zeitachse wird mit
/// [`crate::entlassung::GRUND_RUECKNAHME`] gestrichen, und ihre dabei beendete Schicht läuft
/// wieder, ohne Ablöser, die inzwischen aufgelöst sind (stehen in `ausgelassen`). Eine Einheit, die nicht mehr mit diesem Zeitpunkt aufgelöst ist, bleibt, wie sie ist,
/// und steht in `ausgelassen`. Hängt die Wurzel an einer inzwischen aufgelösten Über-Einheit, kommt
/// sie ohne Über-Einheit zurück.
#[allow(clippy::too_many_arguments)]
async fn reaktiviere_einheit_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    e: &EinheitVorzustand,
    ist_wurzel: bool,
    benutzer_id: i64,
    jetzt: &str,
    v: &EinheitEntlassungVorzustand,
    ergebnis: &mut Ruecknahme,
) -> Result<(), AppError> {
    let name: Option<String> =
        sqlx::query_scalar("SELECT name FROM einsatz_einheit WHERE id = ? AND einsatz_id = ?")
            .bind(e.id)
            .bind(einsatz_id)
            .fetch_optional(&mut *conn)
            .await?;
    let Some(name) = name else {
        ergebnis.ausgelassen.push(RuecknahmeAusgelassen::new(
            "Einheit",
            "nicht mehr vorhanden",
        ));
        return Ok(());
    };
    let mut ueber = e.ueber_einheit_id;
    if ist_wurzel {
        if let Some(u) = ueber {
            let ueber_zeile: Option<(String, Option<String>)> = sqlx::query_as(
                "SELECT name, aufgeloest_at FROM einsatz_einheit WHERE id = ? AND einsatz_id = ?",
            )
            .bind(u)
            .bind(einsatz_id)
            .fetch_optional(&mut *conn)
            .await?;
            match ueber_zeile {
                Some((_, None)) => {}
                Some((n, Some(_))) => {
                    ueber = None;
                    ergebnis.ausgelassen.push(RuecknahmeAusgelassen::new(
                        format!("Über-Einheit «{n}»"),
                        "inzwischen aufgelöst",
                    ));
                }
                None => {
                    ueber = None;
                    ergebnis.ausgelassen.push(RuecknahmeAusgelassen::new(
                        "Über-Einheit",
                        "nicht mehr vorhanden",
                    ));
                }
            }
        }
    }
    let r = sqlx::query(
        "UPDATE einsatz_einheit SET aufgeloest_at = NULL, aufgeloest_von = NULL, \
                besetzung_festgehalten = 0, ueber_einheit_id = ? \
         WHERE id = ? AND einsatz_id = ? AND aufgeloest_at = ? AND aufgeloest_von = ?",
    )
    .bind(ueber)
    .bind(e.id)
    .bind(einsatz_id)
    .bind(&v.entlassen_at)
    .bind(benutzer_id)
    .execute(&mut *conn)
    .await?;
    if r.rows_affected() == 0 {
        ergebnis.ausgelassen.push(RuecknahmeAusgelassen::new(
            format!("Einheit «{name}»"),
            "lässt sich nicht mehr zurücknehmen",
        ));
        return Ok(());
    }
    sqlx::query("DELETE FROM einsatz_einheit_letzte_besetzung WHERE einheit_id = ?")
        .bind(e.id)
        .execute(&mut *conn)
        .await?;
    for sg in &e.sprechgruppen {
        // Die Kennungen stammen aus dem eigenen Vorzustand; geprüft wird nur, ob es die
        // Sprechgruppe noch gibt (Katalog oder dieses Einsatzes).
        let vorhanden: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM sprechgruppe \
                           WHERE id = ? AND (einsatz_id IS NULL OR einsatz_id = ?))",
        )
        .bind(sg)
        .bind(einsatz_id)
        .fetch_one(&mut *conn)
        .await?;
        let gelungen = vorhanden
            && match crate::sprechgruppe::repo::zuordnen_tx(
                conn,
                einsatz_id,
                crate::sprechgruppe::repo::Zuordnungsziel::Einheit(e.id),
                *sg,
            )
            .await
            {
                Ok(_) => true,
                Err(AppError::Conflict(_) | AppError::UnprocessableEntity(_)) => false,
                Err(x) => return Err(x),
            };
        if !gelungen {
            ergebnis.ausgelassen.push(RuecknahmeAusgelassen::new(
                "Sprechgruppe",
                "nicht mehr zuzuordnen",
            ));
        }
    }
    let entlassung: Option<i64> = sqlx::query_scalar(
        "SELECT id FROM einsatz_kraft_zeitachse \
         WHERE einheit_id = ? AND einsatz_id = ? AND art = 'entlassung' \
           AND quelle = 'disposition' AND zeitpunkt_at = ? AND ursprung_id IS NULL \
           AND gestrichen_at IS NULL \
         ORDER BY id DESC LIMIT 1",
    )
    .bind(e.id)
    .bind(einsatz_id)
    .bind(&v.entlassen_at)
    .fetch_optional(&mut *conn)
    .await?;
    if let Some(id) = entlassung {
        crate::zeitachse::repo::streiche_tx(
            conn,
            einsatz_id,
            benutzer_id,
            crate::zeitachse::repo::Kraft::Einheit(e.id),
            id,
            crate::entlassung::GRUND_RUECKNAHME,
            false,
        )
        .await
        .map_err(|x| match x {
            AppError::UnprocessableEntity(_) => AppError::Conflict(format!(
                "Die Zeitachse der Einheit «{name}» ist seit dem Entlassen berichtigt; die \
                 Entlassung lässt sich nicht mehr zurücknehmen"
            )),
            x => x,
        })?;
    }
    // Nach dem Streichen: Erst ohne Entlassung ist ihre Periode wieder offen. Ein Ablöser, der
    // inzwischen aufgelöst ist, fällt aus ihrer Liste und wird genannt (LLH-2711).
    if let Some(schicht) = crate::abloesung::repo::reopen_nach_aufloesung_tx(
        conn,
        einsatz_id,
        benutzer_id,
        e.id,
        &v.entlassen_at,
        jetzt,
    )
    .await?
    {
        ergebnis.is_schicht_wieder_offen = true;
        for abloeser in schicht.abloeser_entfallen {
            ergebnis.ausgelassen.push(RuecknahmeAusgelassen::new(
                format!("Ablösende Einheit «{abloeser}»"),
                "inzwischen aufgelöst",
            ));
        }
    }
    ergebnis.einheiten.push(e.id);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn e(id: i64, ueber: Option<i64>) -> (i64, String, Option<i64>) {
        (id, format!("E{id}"), ueber)
    }

    #[test]
    fn teilbaum_wurzel_zuerst_ebene_fuer_ebene_und_endet_im_zyklus() {
        let alle = vec![
            e(1, None),
            e(2, Some(1)),
            e(3, Some(2)),
            e(4, Some(1)),
            e(5, None),
            // Zyklus 6 ↔ 7 unter 5.
            e(6, Some(7)),
            e(7, Some(6)),
        ];
        let ids = |w| teilbaum(&alle, w).iter().map(|x| x.0).collect::<Vec<_>>();
        assert_eq!(ids(1), vec![1, 2, 4, 3]);
        assert_eq!(ids(2), vec![2, 3]);
        assert_eq!(ids(5), vec![5]);
        assert_eq!(ids(6), vec![6, 7]);
        assert_eq!(ids(99), Vec::<i64>::new());
    }

    #[test]
    fn gesperrt_nennt_nur_module_mit_kraeften() {
        let alle = EntlassungRechte {
            einheiten: true,
            personal: true,
            fahrzeuge: true,
            material: true,
        };
        let mut u = Umfang {
            einheiten: vec![e(1, None)],
            ..Umfang::default()
        };
        let ohne = |r: EntlassungRechte| gesperrt(&u, r);
        assert_eq!(
            ohne(EntlassungRechte {
                fahrzeuge: false,
                personal: false,
                material: false,
                ..alle
            }),
            None,
            "leere Einheit braucht nur Einheiten"
        );
        assert_eq!(
            ohne(EntlassungRechte {
                einheiten: false,
                ..alle
            })
            .as_deref(),
            Some("Entlassen braucht das Schreibrecht Einheiten")
        );
        u.personal = vec![1];
        u.fahrzeuge = vec![(1, "19-1".into())];
        u.material = vec![1];
        assert_eq!(gesperrt(&u, alle), None);
        assert_eq!(
            gesperrt(
                &u,
                EntlassungRechte {
                    personal: false,
                    fahrzeuge: false,
                    material: false,
                    ..alle
                }
            )
            .as_deref(),
            Some("Entlassen braucht das Schreibrecht Personal, Fahrzeuge und Material")
        );
    }

    #[test]
    fn expected_wird_gedeckelt_sortiert_und_entdoppelt() {
        let e = EinheitEntlassungErwartet {
            personal: vec![3, 1, 3],
            vehicles: vec![],
            material: vec![2, 1],
            units: vec![9, 4],
        }
        .normalisiert()
        .unwrap();
        assert_eq!(e.personal, vec![1, 3]);
        assert_eq!(e.material, vec![1, 2]);
        assert_eq!(e.units, vec![4, 9]);
        let zu_viel = EinheitEntlassungErwartet {
            personal: vec![1; ERWARTET_LISTE_MAX + 1],
            vehicles: vec![],
            material: vec![],
            units: vec![],
        };
        assert!(matches!(
            zu_viel.normalisiert(),
            Err(AppError::Validation(_))
        ));
    }
}
