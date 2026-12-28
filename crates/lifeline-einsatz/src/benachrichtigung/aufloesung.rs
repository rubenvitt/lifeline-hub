//! Empfängerauflösung (design.md D3): aus den Adressaten eines [`Anlass`] die Menge der Nutzer,
//! die eine Benachrichtigung bekommen. Alle Ausschlüsse stehen hier und nur hier:
//!
//! 1. `Funktion` → alle Mitglieder, deren `einsatz_mitgliedschaft.fuehrungsfunktion` sie trägt
//!    (i6k6mzed, design.md D2). Für EL gilt zuerst der Einsatzleiter der Führungsstelle
//!    (`einsatz_personal` → `personal.benutzer_id`); nur ohne ihn die Mitgliedschaft. Wer nicht
//!    zur Führung gehört (`incident:leadership`, LLH-2282 Entwurf §9; vorher das Schreibrecht,
//!    LLH-2008), den erreicht eine Funktion nicht, ebenso keine Mitgliedschaft.
//! 2. `Person` → `personal.benutzer_id` des Einsatzpersonals; ohne Verknüpfung niemand.
//! 3. `ModulLeser` → Mitglieder mit Leserecht am Modul; `ModulSchreiber` → nur die mit
//!    `module:<m>:write`, ebenso mit Zugriff aufs Modul; `Einsatzleitung` → die mit
//!    `incident:members` (LLH-2282, Entwurf §9).
//! 4. Danach entfallen: der Auslöser, Gerätekonten, inaktive Konten, wer den Einsatz nicht lesen
//!    darf und wer das Modul des Bezugs nicht lesen darf. Wer bei Stufe Hinweis die Art
//!    abgeschaltet hat (D6), bekommt sie still: nur im Verlauf (LLH-1143, design.md D2).
//! 5. Ebenso still wird sie, wenn die Vorgabe des Einsatzes ([`super::vorgabe`], LLH-1421,
//!    design.md D3) sie für JEDE Funktion des Empfängers still stellt: lauter gewinnt. Seine
//!    Funktionen sind EL, wenn er als Einsatzleiter an der Führungsstelle erfasst ist, und die
//!    Funktion seiner Mitgliedschaft; hat er keine, zählt er als „ohne Funktion“.
//!
//! Dieselbe Rechteprüfung ([`Leserecht`]) gilt erneut beim Lesen einer Benachrichtigung.

use super::vorgabe::{self, VorgabeFunktion};
use super::{Adressat, Anlass, BenachrichtigungArt, BenachrichtigungStufe, Ort};
use crate::auth::Benutzer;
use crate::einsatz::berechtigung::{darf_lesen, lade_modul_regeln, modul_freigabe, ModulPerson};
use crate::einsatz::modul::{Erinnerungen, ModulMarker};
use crate::einsatz::modul_override::EinsatzModulOverride;
use crate::einsatz::recht::{EinsatzRecht, Rechte};
use crate::einsatz::{repo as einsatz_repo, Einsatz, EinsatzRolle};
use crate::error::AppError;
use crate::fuehrung::Fuehrungsfunktion;
use crate::org::modul_einstellung::OrgModulVorgabe;
use chrono::Utc;
use sqlx::SqlitePool;
use std::collections::{BTreeMap, BTreeSet, HashMap};

/// Ergebnis der Auflösung: die Organisation des Einsatzes (für den Org-Kanal), die Empfänger,
/// die benachrichtigt werden, und die, für die die Benachrichtigung still ist (Art abgeschaltet,
/// LLH-1143, design.md D2; oder still per Vorgabe des Einsatzes, LLH-1421), je aufsteigend und
/// disjunkt.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Aufgeloest {
    pub org_id: i64,
    pub benutzer_ids: Vec<i64>,
    pub still_ids: Vec<i64>,
}

/// Die Leserechte eines Einsatzes, einmal geladen: Einsatz, Modulregeln, Rollen der Mitglieder.
/// Beantwortet für einen Nutzer, ob er den Einsatz und ein Modul darin lesen darf, mit genau der
/// Auswertung der Routen (`darf_lesen`, `modul_freigabe`).
pub struct Leserecht {
    pub einsatz: Einsatz,
    overrides: HashMap<String, EinsatzModulOverride>,
    org_defaults: HashMap<String, OrgModulVorgabe>,
    rollen: HashMap<i64, EinsatzRolle>,
    /// Wirksame Rechte der Mitglieder (LLH-2282): Lese-Policy, Modulstufe und die Adressaten
    /// Funktion, Modul-Schreiber und Einsatzleitung fragen sie.
    rechte: HashMap<i64, Rechte>,
}

impl Leserecht {
    /// Lädt die Rechte des Einsatzes; `NotFound`, wenn es ihn nicht gibt.
    pub async fn laden(pool: &SqlitePool, einsatz_id: i64) -> Result<Self, AppError> {
        let einsatz = einsatz_repo::laden(pool, einsatz_id).await?;
        let (overrides, org_defaults) = lade_modul_regeln(pool, einsatz.id, einsatz.org_id).await?;
        let mitglieder: Vec<(i64, EinsatzRolle, Rechte)> =
            sqlx::query_as::<_, (i64, String, Option<String>)>(
                "SELECT benutzer_id, einsatz_rolle, rechte FROM einsatz_mitgliedschaft \
                 WHERE einsatz_id = ?",
            )
            .bind(einsatz.id)
            .fetch_all(pool)
            .await?
            .into_iter()
            .filter_map(|(id, r, rechte)| {
                let rolle = EinsatzRolle::parse(&r)?;
                Some((
                    id,
                    rolle,
                    crate::einsatzrolle::rechte_der_mitgliedschaft(rolle, rechte.as_deref()),
                ))
            })
            .collect();
        let rollen = mitglieder.iter().map(|(id, r, _)| (*id, *r)).collect();
        let rechte = mitglieder.into_iter().map(|(id, _, r)| (id, r)).collect();
        Ok(Self {
            einsatz,
            overrides,
            org_defaults,
            rollen,
            rechte,
        })
    }

    /// Ob `benutzer` Mitglied des Einsatzes ist.
    pub fn ist_mitglied(&self, benutzer_id: i64) -> bool {
        self.rollen.contains_key(&benutzer_id)
    }

    /// Ob `benutzer` eine Benachrichtigung der Art `art` am Bezugsmodul `modul` lesen darf: wie
    /// [`Self::darf`], für eine Art der Archivakte (LLH-2635) stattdessen als aktiver System-Admin
    /// der Org des Einsatzes, auch wenn der Einsatz gesperrt ist.
    pub fn darf_art(
        &self,
        benutzer: &Benutzer,
        art: BenachrichtigungArt,
        modul: Option<&str>,
    ) -> bool {
        if art.liest_archivakte() {
            return benutzer.aktiv
                && benutzer.ist_admin()
                && benutzer.org_id == self.einsatz.org_id;
        }
        self.darf(benutzer, modul)
    }

    /// Ob `benutzer` den Einsatz lesen darf und, falls `modul` gesetzt ist, auch dieses Modul.
    pub fn darf(&self, benutzer: &Benutzer, modul: Option<&str>) -> bool {
        let rolle = self.rollen.get(&benutzer.id).copied();
        let leer = Rechte::default();
        let rechte = self.rechte.get(&benutzer.id).unwrap_or(&leer);
        let e = &self.einsatz;
        if !darf_lesen(
            benutzer,
            e.org_id,
            e.status.as_str(),
            e.abgeschlossen_at.as_deref(),
            e.retention_bis.as_deref(),
            e.geloescht_at.as_deref(),
            rolle,
            rechte,
            Utc::now(),
        ) {
            return false;
        }
        // Benachrichtigungen erreichen nur Personen, nie ein Gerät: Führung = das Recht, und ein
        // Mitglied liest nur die Module seiner Rechte (LLH-2526).
        let person = match rolle {
            Some(_) => ModulPerson::mitglied(rechte),
            None => ModulPerson::default(),
        };
        // Leseweg: ob die Person den Anlass im Modul sehen darf.
        modul.is_none_or(|m| {
            modul_freigabe(
                &self.overrides,
                &self.org_defaults,
                m,
                benutzer,
                e.org_id,
                person,
            )
            .zugriff
        })
    }

    /// Die Mitglieder, deren Rechte `pruefe` erfüllen.
    fn mitglieder_mit(&self, pruefe: impl Fn(&Rechte) -> bool) -> Vec<i64> {
        self.rechte
            .iter()
            .filter(|(_, r)| pruefe(r))
            .map(|(id, _)| *id)
            .collect()
    }

    /// Ob `benutzer_id` Mitglied ist und seine Rechte `pruefe` erfüllen.
    fn hat(&self, benutzer_id: i64, pruefe: impl Fn(&Rechte) -> bool) -> bool {
        self.rechte.get(&benutzer_id).is_some_and(pruefe)
    }
}

/// Löst die Empfänger eines Anlasses auf (Regeln im Modulkopf).
pub async fn empfaenger(pool: &SqlitePool, anlass: &Anlass) -> Result<Aufgeloest, AppError> {
    let einsatz_id = match &anlass.ort {
        Ort::Einsatz(id) => *id,
        // Ohne Einsatz (LLH-2026): eigene Regeln in `super::adapter`.
        Ort::Adapter { org_id, .. } => {
            return super::adapter::empfaenger(pool, *org_id, anlass).await
        }
        // Ohne Einsatz (LLH-1192): die Anlegeberechtigten der Org, `super::einsatzvorschlag`.
        Ort::Einsatzvorschlag { org_id, .. } => {
            return super::einsatzvorschlag::empfaenger(pool, *org_id, anlass).await
        }
    };
    let recht = Leserecht::laden(pool, einsatz_id).await?;
    let einsatz_id = recht.einsatz.id;

    // Je Kandidat die Wege, auf denen er adressiert ist: `None` = ohne eigenes Modul (Funktion,
    // Person, Nutzer), `Some(m)` = als Leser von `m`. Ein Weg genügt.
    let mut wege: BTreeMap<i64, Vec<Option<&'static str>>> = BTreeMap::new();
    for adressat in &anlass.adressaten {
        let (ids, modul) = match *adressat {
            Adressat::Funktion(f) => (funktion_nutzer(pool, &recht, f).await?, None),
            Adressat::Person(ep) => (person_nutzer(pool, einsatz_id, ep).await?, None),
            Adressat::Nutzer(id) => (vec![id], None),
            Adressat::ModulLeser(m) => (recht.rollen.keys().copied().collect(), Some(m)),
            Adressat::ModulSchreiber(m) => (recht.mitglieder_mit(|r| r.darf_schreiben(m)), Some(m)),
            Adressat::Einsatzleitung => (
                recht.mitglieder_mit(|r| r.hat_einsatzrecht(EinsatzRecht::Members)),
                None,
            ),
            // Am Einsatz die System-Admins seiner Org, auch ohne Mitgliedschaft (LLH-2277): wie
            // beim Adapter aktiv, Admin und aus dieser Org.
            Adressat::OrgAdmins => (
                org_nutzer(pool, recht.einsatz.org_id)
                    .await?
                    .into_iter()
                    .filter(|b| b.aktiv && b.ist_admin() && b.org_id == recht.einsatz.org_id)
                    .map(|b| b.id)
                    .collect(),
                None,
            ),
            Adressat::Fuehrungskraefte => (
                org_nutzer(pool, recht.einsatz.org_id)
                    .await?
                    .into_iter()
                    .filter(|b| b.darf_fremdeinsatz_lesen(recht.einsatz.org_id))
                    .map(|b| b.id)
                    .collect(),
                None,
            ),
        };
        for id in ids {
            wege.entry(id).or_default().push(modul);
        }
    }
    if let Some(ausloeser) = anlass.ausloeser {
        wege.remove(&ausloeser);
    }
    if wege.is_empty() {
        return Ok(Aufgeloest {
            org_id: recht.einsatz.org_id,
            benutzer_ids: Vec::new(),
            still_ids: Vec::new(),
        });
    }

    let kandidaten: Vec<i64> = wege.keys().copied().collect();
    let benutzer = personen_konten(pool, &kandidaten).await?;
    let abgeschaltet = if anlass.art.stufe() == BenachrichtigungStufe::Hinweis {
        let mut still = abgeschaltet_fuer(pool, &kandidaten, anlass.art).await?;
        still.extend(still_per_vorgabe(pool, einsatz_id, anlass.art, &kandidaten).await?);
        still
    } else {
        BTreeSet::new()
    };
    let bezug_modul = anlass.bezug.typ.modul();
    let (still_ids, benutzer_ids): (Vec<i64>, Vec<i64>) = benutzer
        .iter()
        .filter(|b| recht.darf_art(b, anlass.art, bezug_modul))
        .filter(|b| {
            wege.get(&b.id).is_some_and(|w| {
                w.iter()
                    .any(|m| m.is_none_or(|m| recht.darf_art(b, anlass.art, Some(m))))
            })
        })
        .map(|b| b.id)
        .partition(|id| abgeschaltet.contains(id));
    Ok(Aufgeloest {
        org_id: recht.einsatz.org_id,
        benutzer_ids,
        still_ids,
    })
}

/// Die Nutzer einer Funktion (Spec „Meine Funktion“): alle Mitglieder mit dieser Funktion; für
/// EL zuerst der Einsatzleiter der Führungsstelle, ersatzweise die Mitgliedschaft. Wer nicht zur
/// Führung gehört (`incident:leadership`, LLH-2282 Entwurf §9; bis dahin das Schreibrecht,
/// LLH-2008), fällt heraus: mitgeliefert Mitarbeit und Beobachter, dazu jedes Nicht-Mitglied,
/// auch der Admin (LFH-1118). Ein solcher Einsatzleiter gilt als nicht da.
async fn funktion_nutzer(
    pool: &SqlitePool,
    recht: &Leserecht,
    funktion: Fuehrungsfunktion,
) -> Result<Vec<i64>, AppError> {
    let einsatz_id = recht.einsatz.id;
    let handelt = |id: &i64| recht.hat(*id, |r| r.hat_einsatzrecht(EinsatzRecht::Leadership));
    if funktion == Fuehrungsfunktion::El {
        let mut einsatzleiter = einsatzleiter_nutzer(pool, einsatz_id).await?;
        einsatzleiter.retain(handelt);
        if !einsatzleiter.is_empty() {
            return Ok(einsatzleiter);
        }
    }
    let mut mitglieder: Vec<i64> = sqlx::query_scalar(
        "SELECT benutzer_id FROM einsatz_mitgliedschaft \
         WHERE einsatz_id = ? AND fuehrungsfunktion = ? ORDER BY benutzer_id",
    )
    .bind(einsatz_id)
    .bind(funktion.as_str())
    .fetch_all(pool)
    .await?;
    mitglieder.retain(handelt);
    Ok(mitglieder)
}

/// Ob die Funktion `funktion` im Einsatz jemanden erreicht und ob `benutzer_id` die Erinnerung
/// noch bearbeiten darf (`module:erinnerungen:write`, LLH-2282; vorher das Schreibrecht im
/// Einsatz), nach denselben Regeln wie [`empfaenger`]. Für den Ersatz einer Erinnerung an eine
/// unbesetzte Funktion (LLH-2277, `erinnerung::benachrichtigung`); einen allgemeinen Ersatz gibt
/// es in der Auflösung nicht.
pub async fn funktion_besetzt_und_handelt(
    pool: &SqlitePool,
    einsatz_id: i64,
    funktion: Fuehrungsfunktion,
    benutzer_id: i64,
) -> Result<(bool, bool), AppError> {
    let recht = Leserecht::laden(pool, einsatz_id).await?;
    let besetzt = !funktion_nutzer(pool, &recht, funktion).await?.is_empty();
    let handelt = recht.hat(benutzer_id, |r| {
        Erinnerungen::KEY.is_some_and(|m| r.darf_schreiben(m))
    });
    Ok((besetzt, handelt))
}

/// Der verknüpfte Nutzer des Einsatzleiters der Führungsstelle, sofern er aus dem Personal kommt.
async fn einsatzleiter_nutzer(pool: &SqlitePool, einsatz_id: i64) -> Result<Vec<i64>, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT p.benutzer_id FROM einsatz_fuehrungsstelle f \
         JOIN einsatz_personal ep ON ep.id = f.einsatzleiter_personal_id \
         JOIN personal p ON p.id = ep.personal_id \
         WHERE f.einsatz_id = ? AND f.einsatzleiter_art = 'personal' \
           AND p.benutzer_id IS NOT NULL",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?)
}

/// Wer von `ids` die Art nach der Vorgabe des Einsatzes still bekommt (LLH-1421, design.md D3):
/// jede seiner Funktionen ist für die Art still. Hat er eine Funktion, für die sie Eingang ist,
/// bekommt er sie als Eingang; lieber ein Eingang zu viel als ein verlorener.
async fn still_per_vorgabe(
    pool: &SqlitePool,
    einsatz_id: i64,
    art: BenachrichtigungArt,
    ids: &[i64],
) -> Result<BTreeSet<i64>, AppError> {
    let still = vorgabe::still_fuer(pool, einsatz_id, art).await?;
    if still.is_empty() {
        return Ok(BTreeSet::new());
    }
    let funktionen = funktionen_der_nutzer(pool, einsatz_id).await?;
    Ok(ids
        .iter()
        .copied()
        .filter(|id| match funktionen.get(id) {
            Some(fs) if !fs.is_empty() => fs.iter().all(|f| still.contains(f)),
            _ => still.contains(&VorgabeFunktion::Ohne),
        })
        .collect())
}

/// Die Funktionen der Nutzer im Einsatz (LLH-1421, design.md D1; i6k6mzed D2): EL für den
/// Einsatzleiter der Führungsstelle und die Funktion der Mitgliedschaft. Wer fehlt, hat keine.
async fn funktionen_der_nutzer(
    pool: &SqlitePool,
    einsatz_id: i64,
) -> Result<HashMap<i64, BTreeSet<VorgabeFunktion>>, AppError> {
    let mut aus: HashMap<i64, BTreeSet<VorgabeFunktion>> = HashMap::new();
    for id in einsatzleiter_nutzer(pool, einsatz_id).await? {
        aus.entry(id).or_default().insert(VorgabeFunktion::El);
    }
    let mitglieder = sqlx::query_as::<_, (i64, String)>(
        "SELECT benutzer_id, fuehrungsfunktion FROM einsatz_mitgliedschaft \
         WHERE einsatz_id = ? AND fuehrungsfunktion IS NOT NULL",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    for (id, funktion) in mitglieder {
        if let Some(f) = Fuehrungsfunktion::parse(&funktion) {
            aus.entry(id).or_default().insert(VorgabeFunktion::aus(f));
        }
    }
    Ok(aus)
}

/// Der mit einem Einsatzpersonal verknüpfte Nutzer; fremder Einsatz oder ohne Verknüpfung: keiner.
async fn person_nutzer(
    pool: &SqlitePool,
    einsatz_id: i64,
    einsatz_personal_id: i64,
) -> Result<Vec<i64>, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT p.benutzer_id FROM einsatz_personal ep \
         JOIN personal p ON p.id = ep.personal_id \
         WHERE ep.id = ? AND ep.einsatz_id = ? AND p.benutzer_id IS NOT NULL",
    )
    .bind(einsatz_personal_id)
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?)
}

const BENUTZER_SPALTEN: &str = "b.id, b.org_id, b.anzeigename, b.benutzername, b.passwort_hash, \
     b.system_rolle, b.org_rolle, b.aktiv, b.erstellt_at, b.neue_oberflaeche";

/// Aktive Konten einer Organisation ohne Gerätekonten.
pub(super) async fn org_nutzer(pool: &SqlitePool, org_id: i64) -> Result<Vec<Benutzer>, AppError> {
    let sql = format!(
        "SELECT {BENUTZER_SPALTEN} FROM benutzer b WHERE b.org_id = ? AND b.aktiv = 1 \
         AND NOT EXISTS (SELECT 1 FROM geraet_kopplung g WHERE g.benutzer_id = b.id) \
         ORDER BY b.id"
    );
    Ok(sqlx::query_as::<_, Benutzer>(sqlx::AssertSqlSafe(sql))
        .bind(org_id)
        .fetch_all(pool)
        .await?)
}

/// Die Konten der Kandidaten, ohne inaktive und ohne Gerätekonten (Spec „Gekoppelte Geräte
/// bleiben still“: jede Kopplung hat ein eigenes Konto, auch nach ihrem Ende).
async fn personen_konten(pool: &SqlitePool, ids: &[i64]) -> Result<Vec<Benutzer>, AppError> {
    let sql = format!(
        "SELECT {BENUTZER_SPALTEN} FROM benutzer b \
         WHERE b.id IN (SELECT value FROM json_each(?)) AND b.aktiv = 1 \
         AND NOT EXISTS (SELECT 1 FROM geraet_kopplung g WHERE g.benutzer_id = b.id) \
         ORDER BY b.id"
    );
    Ok(sqlx::query_as::<_, Benutzer>(sqlx::AssertSqlSafe(sql))
        .bind(serde_json::to_string(ids).expect("ID-Liste serialisierbar"))
        .fetch_all(pool)
        .await?)
}

/// Wer von `ids` die Art `art` abgeschaltet hat (Schlüssel `benachrichtigungen_aus`, D6). Ein
/// unlesbarer Wert schaltet nichts ab: lieber eine Benachrichtigung zu viel als eine verlorene.
pub(super) async fn abgeschaltet_fuer(
    pool: &SqlitePool,
    ids: &[i64],
    art: BenachrichtigungArt,
) -> Result<BTreeSet<i64>, AppError> {
    let zeilen = sqlx::query_as::<_, (i64, String)>(
        "SELECT benutzer_id, wert FROM benutzer_einstellungen \
         WHERE schluessel = ? AND benutzer_id IN (SELECT value FROM json_each(?))",
    )
    .bind(crate::benutzer_einstellungen::SCHLUESSEL_BENACHRICHTIGUNGEN_AUS)
    .bind(serde_json::to_string(ids).expect("ID-Liste serialisierbar"))
    .fetch_all(pool)
    .await?;
    Ok(zeilen
        .into_iter()
        .filter(|(_, wert)| {
            serde_json::from_str::<Vec<String>>(wert)
                .is_ok_and(|aus| aus.iter().any(|a| a == art.as_str()))
        })
        .map(|(id, _)| id)
        .collect())
}
