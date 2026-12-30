//! Zentraler Einsatz-Zugriffs-Extractor (LFH-121).
//!
//! Bündelt das in ~200 Handlern von Hand wiederholte Gate-Vorspiel
//! (Einsatz laden → Rolle bestimmen → Org-Zugehörigkeit prüfen) in einen
//! wiederverwendbaren Axum-Extractor. Ein Handler zieht `EinsatzKontext` deklarativ
//! in die Signatur und ruft danach nur noch das fachlich passende Gate
//! (`fordere_lesezugriff`/`fordere_modul_schreiben`/…) auf `self`. Seit LLH-2282 entscheiden
//! die Gates über die Rechtemenge des Kontexts ([`EinsatzKontext::rechte`]), nie über den
//! Rollennamen (Entwurf `docs/superpowers/specs/2026-12-07-ryz4tkb6-rechtematrix-einsatzrollen-design.md`, §5).
//!
//! Der **Org-Isolations-Floor** ([`berechtigung::fordere_org_zugehoerigkeit`]) läuft
//! dabei IMMER im Extractor — damit die Cross-Org-Lücke (LFH-115) für neue Sub-Routen
//! strukturell nicht mehr „vergessen" werden kann (der Guard-Test
//! `tests/einsatz_kontext_guard.rs` erzwingt, dass jede `/api/incidents/{id}/…`-Route
//! den Extractor zieht).
//!
//! Bewusst zieht der Extractor NICHT die volle Lese-Policy (`fordere_lesezugriff`):
//! deren DSGVO-Hard-Blocks (Aufbewahrungsfrist/Tombstone) sperren auch höhere
//! Berechtigungen und würden `aufbewahrungsfrist_setzen` (Admin/Einsatzleitung
//! verlängert reaktiv die Frist eines abgelaufenen Einsatzes) aussperren. Das
//! Read-/Write-/Aktiv-/Modul-Gate bleibt darum explizit im Handler — jetzt aber
//! deklarativ über die Helfer-Methoden, ohne wiederholtes Laden/Rolle-Bestimmen.

use crate::auth::session::CurrentUser;
use crate::auth::Benutzer;
use crate::einsatz::modul::{ModulMarker, OhneModul};
use crate::einsatz::recht::{EinsatzRecht, RechtMarker, Rechte};
use crate::einsatz::{berechtigung, repo as einsatz_repo, Einsatz, EinsatzRolle};
use crate::error::AppError;
use crate::geraet::GeraetKontext;
use axum::extract::{FromRef, FromRequestParts, Path};
use axum::http::request::Parts;
use sqlx::SqlitePool;
use std::collections::HashMap;
use std::marker::PhantomData;
use std::ops::Deref;

/// Der zugriffs-geprüfte Kontext eines einsatz-gebundenen Handlers: der geladene
/// Einsatz, die Rolle des aufrufenden Benutzers darin (`None` = kein Mitglied), seine Rechte und
/// der Benutzer selbst. Bei erfolgreicher Extraktion ist der **Org-Floor** bereits
/// bestanden (Mitglied ODER fremdeinsatz-leseberechtigt).
pub struct EinsatzKontext {
    pub einsatz: Einsatz,
    /// Grundstufe der Mitgliedschaft (bei einem Gerät die geliehene Rolle der Ansicht). Seit
    /// LLH-2282 nur Mitgliedschaftsmerkmal, Anzeige und Fallback; die Gates fragen [`Self::rechte`].
    pub rolle: Option<EinsatzRolle>,
    /// Wirksame Rechte (LLH-2282, Entwurf §4): Mitglied aus der Mitgliedschaft, Gerät aus der
    /// Ansicht (`Funktionsansicht::rechte`), ohne Mitgliedschaft leer.
    pub rechte: Rechte,
    pub benutzer: Benutzer,
    /// Gerätesitzung (LFH-892): Kopplung, Ansicht und Stelle. `None` bei einer Person. Die
    /// Routenschranke hat `CurrentUser` schon geprüft; Handler mit Stellenbindung lesen hier die
    /// UHS der Kopplung.
    pub geraet: Option<GeraetKontext>,
}

impl<S> FromRequestParts<S> for EinsatzKontext
where
    S: Send + Sync,
    SqlitePool: FromRef<S>,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, Self::Rejection> {
        let CurrentUser(benutzer) = CurrentUser::from_request_parts(parts, state).await?;

        // Alle einsatz-gebundenen Routen tragen den Einsatz als `{id}` (einheitlich
        // über alle 162 Routen, per app.rs verifiziert). Keyed-Extraktion statt
        // positionell, damit verschachtelte Pfade (`{id}/…/{child_id}`) egal sind.
        let Path(params) = Path::<HashMap<String, String>>::from_request_parts(parts, state)
            .await
            .map_err(|_| AppError::NotFound)?;
        let einsatz_id: i64 = params
            .get("id")
            .and_then(|s| s.parse().ok())
            .ok_or(AppError::NotFound)?;

        // Den Einsatz eines Geräts hat `CurrentUser` schon gegen die Kopplung geprüft (sonst 404).
        let geraet = parts.extensions.get::<GeraetKontext>().cloned();
        Self::load(&SqlitePool::from_ref(state), einsatz_id, benutzer, geraet).await
    }
}

impl EinsatzKontext {
    /// Grenze beim Vergeben von Rechten (LLH-2282, ADR-0170): wer eine Rolle zuweist oder ein
    /// Gerät koppelt, gibt nie mehr, als er selbst hat. `None` nur für den Org-Admin des Einsatzes
    /// (Admin-Schreibwege, `src/AGENTS.md`).
    pub fn rechtegrenze(&self) -> Option<&Rechte> {
        if self.geraet.is_none()
            && self.benutzer.ist_admin()
            && self.benutzer.org_id == self.einsatz.org_id
        {
            None
        } else {
            Some(&self.rechte)
        }
    }

    /// 403 mit Grund, wenn `vergeben` über [`Self::rechtegrenze`] hinausgeht; `was` nennt, was
    /// vergeben wird („Die Ansicht Verpflegung“).
    pub fn fordere_innerhalb_rechtegrenze(
        &self,
        vergeben: &Rechte,
        was: &str,
    ) -> Result<(), AppError> {
        match self.rechtegrenze() {
            Some(grenze) if !vergeben.ist_teilmenge_von(grenze) => Err(AppError::ForbiddenMit(
                format!("{was} hat mehr Rechte als die eigene Rolle im Einsatz."),
            )),
            _ => Ok(()),
        }
    }

    /// Baut den Kontext wie der Extractor, ohne Anfrage: Einsatz laden, Rolle bestimmen,
    /// Org-Floor. Für Wege, die für einen bestimmten Benutzer prüfen, was eine Route ihm
    /// antworten würde (iOS-Push, LLH-2040: Absender und Wortlaut nur mit Leserecht).
    pub async fn load(
        pool: &SqlitePool,
        einsatz_id: i64,
        benutzer: Benutzer,
        geraet: Option<GeraetKontext>,
    ) -> Result<Self, AppError> {
        let einsatz = einsatz_repo::laden(pool, einsatz_id).await?;
        // Ein Gerät ist nie Mitglied: Rolle und Rechte kommen aus der Ansicht (design.md D5).
        let (rolle, rechte) = match &geraet {
            Some(g) => (Some(g.ansicht.rolle()), g.ansicht.rechte()),
            None => match einsatz_repo::mitgliedschaft_von(pool, einsatz_id, benutzer.id).await? {
                Some((rolle, rechte)) => (Some(rolle), rechte),
                None => (None, Rechte::default()),
            },
        };
        berechtigung::fordere_org_zugehoerigkeit(&benutzer, einsatz.org_id, rolle)?;
        Ok(EinsatzKontext {
            einsatz,
            rolle,
            rechte,
            benutzer,
            geraet,
        })
    }

    /// Lese-Gate inkl. DSGVO-Zeit-Policy (Nachlauffrist/Aufbewahrungsfrist/Tombstone).
    pub fn fordere_lesezugriff(&self) -> Result<(), AppError> {
        berechtigung::fordere_lesezugriff(&self.benutzer, &self.einsatz, self.rolle, &self.rechte)
    }

    /// Einsatzrecht-Gate (LLH-2282, Entwurf §5): `Forbidden` ohne das Recht `recht`.
    pub fn fordere_recht(&self, recht: EinsatzRecht) -> Result<(), AppError> {
        berechtigung::fordere_recht(&self.rechte, recht)
    }

    /// Schreib-Gate eines Moduls: `module:<modul>:write`; `None` = in irgendeinem Modul.
    pub fn fordere_modul_schreiben(&self, modul: Option<&str>) -> Result<(), AppError> {
        berechtigung::fordere_schreibrecht(&self.rechte, modul)
    }

    /// Erfassungs-Gate eines Moduls: `module:<modul>:record` (oder `write`); `None` = in
    /// irgendeinem Modul (LLH-1817, LLH-2282).
    pub fn fordere_modul_erfassen(&self, modul: Option<&str>) -> Result<(), AppError> {
        berechtigung::fordere_erfassungsrecht(&self.rechte, modul)
    }

    /// Ob dieser Kontext im Modul nur erfasst, aber nicht schreibt (bis LLH-2282 „Rolle
    /// Mitarbeit“): dann gelten die Eigen-Prüfungen des Erfassungs-Gates (`src/AGENTS.md`,
    /// „Erfassungs-Gate (LLH-1817)“). `None` = über alle Module: erfasst irgendwo, schreibt nirgends.
    pub fn erfasst_nur(&self, modul: Option<&str>) -> bool {
        match modul {
            Some(m) => self.rechte.darf_erfassen(m) && !self.rechte.darf_schreiben(m),
            None => self.rechte.darf_irgendwo_erfassen() && !self.rechte.darf_irgendwo_schreiben(),
        }
    }

    /// Einsatzrecht `recht` ODER System-Admin der Einsatz-Org (Kopfdaten, Einstellungen,
    /// Führungsstelle mit `incident:edit`; Führung mit `incident:command`; Wiederöffnen mit
    /// `incident:close`).
    pub fn fordere_recht_oder_admin(&self, recht: EinsatzRecht) -> Result<(), AppError> {
        berechtigung::fordere_recht_oder_admin(
            &self.benutzer,
            self.einsatz.org_id,
            &self.rechte,
            recht,
        )
    }

    /// Schreib-Freeze: der Einsatz muss noch aktiv (beschreibbar) sein.
    pub fn fordere_aktiv(&self) -> Result<(), AppError> {
        berechtigung::fordere_aktiv(&self.einsatz)
    }

    /// Ob die Modulstufe „Führung im Einsatz“ (`einsatzfuehrung`) diesen Kontext durchlässt
    /// (LFH-1150, design.md D4; seit LLH-2282 `incident:leadership`): ein gekoppeltes Gerät nie,
    /// denn seine Ansicht ist ein Schreibrecht an einer Stelle und keine Person in Führung; sonst
    /// ein Mitglied mit dem Führungsrecht.
    pub fn modul_fuehrung(&self) -> bool {
        self.geraet.is_none()
            && self.rolle.is_some()
            && self.rechte.hat_einsatzrecht(EinsatzRecht::Leadership)
    }

    /// Wer hier die Modulfreigabe erfragt (LLH-2526): Führung wie [`Self::modul_fuehrung`] und,
    /// für ein Mitglied, seine Rechte für das Lesen je Modul. Ein Gerät liest nach seiner Ansicht
    /// (`lese_module`), ein Fremdleser ohne Mitgliedschaft nach der Org-Achse; beide ohne
    /// Leseschranke der Rechte.
    pub fn modul_person(&self) -> berechtigung::ModulPerson<'_> {
        berechtigung::ModulPerson {
            fuehrung: self.modul_fuehrung(),
            lesen: (self.geraet.is_none() && self.rolle.is_some()).then_some(&self.rechte),
        }
    }

    /// Ob die Rechte dieses Kontexts das Modul lesen lassen (LLH-2526), ohne Ausblenden und
    /// Modulstufe: ein Mitglied nach `module:<m>:read`, außer es ist Admin oder Führungskraft der
    /// Einsatz-Org (die Org-Achse geht vor); Gerät und Fremdleser immer. Für Antworten, die ein
    /// nicht lesbares Modul anders behandeln als ein ausgeblendetes (Einsatzakte).
    pub fn liest_modul(&self, modul_key: &str) -> bool {
        self.modul_person()
            .lesen
            .is_none_or(|r| r.darf_lesen(modul_key))
            || self.benutzer.darf_fremdeinsatz_lesen(self.einsatz.org_id)
    }

    /// Modul-Sichtbarkeit/-Rolle (LFH-132) für `modul_key` prüfen (lädt Override-Maps). Prüft
    /// nur die Freigabe, kein Recht: außerhalb dieser Datei nur auf Lesewegen, mit einem
    /// Kommentar `Leseweg` darüber (Wächter in `tests/einsatz_kontext_guard.rs`). Wer im Modul
    /// schreibt oder erfasst, nimmt [`Self::fordere_schreibzugriff`] bzw.
    /// [`Self::fordere_erfassungszugriff`] (LLH-2282).
    pub async fn fordere_modul_zugriff(
        &self,
        pool: &SqlitePool,
        modul_key: &str,
    ) -> Result<(), AppError> {
        berechtigung::fordere_modul_zugriff_laden(
            pool,
            self.einsatz.id,
            self.einsatz.org_id,
            modul_key,
            &self.benutzer,
            self.modul_person(),
        )
        .await
    }

    /// Ob dieser Kontext das Modul `modul_key` sehen darf, als Antwort statt Fehler (LLH-2198):
    /// für Antworten, die ein Teil ohne Recht weglassen (UHS-Detail, Betreuungsübersicht). Ein
    /// gekoppeltes Gerät zusätzlich nur, wenn seine Ansicht das Modul führt
    /// (`Funktionsansicht::lese_module`). Ein 403 heißt `false`, jeder andere Fehler bleibt einer.
    pub async fn darf_modul(&self, pool: &SqlitePool, modul_key: &str) -> Result<bool, AppError> {
        if let Some(g) = &self.geraet {
            if !g.ansicht.lese_module().contains(&modul_key) {
                return Ok(false);
            }
        }
        match self.fordere_modul_zugriff(pool, modul_key).await {
            Ok(()) => Ok(true),
            Err(AppError::Forbidden | AppError::ForbiddenMit(_) | AppError::KeinLesezugriff(_)) => {
                Ok(false)
            }
            Err(e) => Err(e),
        }
    }

    /// Modulfreigabe eines anderen Moduls, das ein Weg aus seinem Quellmodul heraus liest
    /// (Spec `modul-freigabe`; LFH-904 Chat, LFH-1051 ETB und Meldungen). Der Extractor prüft
    /// nur das Quellmodul; das Zielmodul kommt als Marker, damit kein Key als Literal driftet.
    /// Nur für Lesewege (ein Bezug, eine Vorschau, Namen in einer Antwort): ein Weg, der im
    /// Zielmodul schreibt oder erfasst, nimmt [`Self::fordere_zielmodul_schreiben`] bzw.
    /// [`Self::fordere_zielmodul_erfassen`] (LLH-2282).
    pub async fn fordere_zielmodul<Z: ModulMarker>(
        &self,
        pool: &SqlitePool,
    ) -> Result<(), AppError> {
        let key = Z::KEY.expect("Zielmodul ist an ein Modul gebunden");
        self.fordere_modul_zugriff(pool, key).await
    }

    /// Wie [`Self::fordere_zielmodul`], als Antwort statt Fehler wie [`Self::darf_modul`]: für
    /// Antworten, die einen Teil aus dem Zielmodul ohne dessen Freigabe weglassen (LLH-2694,
    /// Namen der Besatzung nur mit Freigabe Personal). Ein gekoppeltes Gerät nur, wenn seine
    /// Ansicht das Modul führt.
    pub async fn darf_zielmodul<Z: ModulMarker>(
        &self,
        pool: &SqlitePool,
    ) -> Result<bool, AppError> {
        let key = Z::KEY.expect("Zielmodul ist an ein Modul gebunden");
        self.darf_modul(pool, key).await
    }

    /// Ein Querweg, der ins Zielmodul `Z` schreibt (LLH-2282): `module:<Z>:write` wie das
    /// Schreib-Gate des Moduls selbst, dann seine Freigabe wie [`Self::fordere_zielmodul`]. Ohne
    /// das Recht `Forbidden`. Sonst schriebe eine eigene Rolle mit Schreibrecht in einem Modul
    /// über dessen Querwege in jedes andere.
    pub async fn fordere_zielmodul_schreiben<Z: ModulMarker>(
        &self,
        pool: &SqlitePool,
    ) -> Result<(), AppError> {
        let key = Z::KEY.expect("Zielmodul ist an ein Modul gebunden");
        self.fordere_schreibzugriff(pool, key).await
    }

    /// Wie [`Self::fordere_zielmodul_schreiben`], als Antwort statt Fehler: für die Rücknahme
    /// eines Entlassens, die einen Teil ohne Recht auslässt statt abzulehnen (LLH-1722,
    /// LLH-1922).
    pub async fn darf_zielmodul_schreiben<Z: ModulMarker>(
        &self,
        pool: &SqlitePool,
    ) -> Result<bool, AppError> {
        als_antwort(self.fordere_zielmodul_schreiben::<Z>(pool).await)
    }

    /// Ein Querweg, der im Zielmodul `Z` nur erfasst (LLH-2282): `module:<Z>:record` (oder
    /// `write`) wie das Erfassungs-Gate, dann die Freigabe. Nur, wo die mitgelieferte Mitarbeit
    /// heute über den Querweg erfasst; die Eigen-Prüfungen bleiben beim Aufrufer
    /// ([`Self::erfasst_nur`]).
    pub async fn fordere_zielmodul_erfassen<Z: ModulMarker>(
        &self,
        pool: &SqlitePool,
    ) -> Result<(), AppError> {
        let key = Z::KEY.expect("Zielmodul ist an ein Modul gebunden");
        self.fordere_erfassungszugriff(pool, key).await
    }

    /// Wie [`Self::fordere_zielmodul_schreiben`] für ein Modul, das erst zur Laufzeit feststeht
    /// (Quelle eines Versands, Art eines Antrags) oder als Key vorliegt (LLH-2282):
    /// `module:<modul_key>:write`, dann die Freigabe wie [`Self::fordere_modul_zugriff`].
    pub async fn fordere_schreibzugriff(
        &self,
        pool: &SqlitePool,
        modul_key: &str,
    ) -> Result<(), AppError> {
        self.fordere_modul_schreiben(Some(modul_key))?;
        self.fordere_modul_zugriff(pool, modul_key).await
    }

    /// Wie [`Self::fordere_zielmodul_erfassen`] für ein Modul als Key (LLH-2282):
    /// `module:<modul_key>:record` (oder `write`), dann die Freigabe.
    pub async fn fordere_erfassungszugriff(
        &self,
        pool: &SqlitePool,
        modul_key: &str,
    ) -> Result<(), AppError> {
        self.fordere_modul_erfassen(Some(modul_key))?;
        self.fordere_modul_zugriff(pool, modul_key).await
    }
}

/// Ein Gate-Ergebnis als Antwort: 403 (auch mit Grund oder als Lesesperre) heißt `false`, jeder
/// andere Fehler bleibt einer.
fn als_antwort(pruefung: Result<(), AppError>) -> Result<bool, AppError> {
    match pruefung {
        Ok(()) => Ok(true),
        Err(AppError::Forbidden | AppError::ForbiddenMit(_) | AppError::KeinLesezugriff(_)) => {
            Ok(false)
        }
        Err(e) => Err(e),
    }
}

/// Lese-Gate-Extractor (LFH-230): Org-Floor (via [`EinsatzKontext`]) + `fordere_lesezugriff`
/// (+ Modul-Gate `M`, falls `M::KEY` gesetzt). Der Typ ERZWINGT das Gate — ein Handler
/// unter dieser Signatur kann die Lese-Prüfung nicht mehr „vergessen". Über `Deref`
/// bleibt `ctx.einsatz`/`ctx.benutzer`/`ctx.rolle` unverändert erreichbar.
///
/// Präzedenz-Hinweis: Das Gate läuft in `from_request_parts`, also VOR den nachfolgenden
/// `Query`/`Json`-Extractoren des Handlers (früher lief es im Rumpf, nach dem Body-Parse).
/// Kein Gate liest den Body → keine Allow/Deny-Änderung; nur ein Request, der GLEICHZEITIG
/// unberechtigt UND body-/query-kaputt ist, antwortet jetzt 403 statt 400/422 (bewusst:
/// nicht autorisiert → keine Verarbeitung untrusted Eingaben).
pub struct EinsatzLesezugriff<M: ModulMarker = OhneModul>(pub EinsatzKontext, PhantomData<M>);

impl<M: ModulMarker, S> FromRequestParts<S> for EinsatzLesezugriff<M>
where
    S: Send + Sync,
    SqlitePool: FromRef<S>,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, AppError> {
        let ctx = EinsatzKontext::from_request_parts(parts, state).await?;
        ctx.fordere_lesezugriff()?;
        if let Some(key) = M::KEY {
            ctx.fordere_modul_zugriff(&SqlitePool::from_ref(state), key)
                .await?;
        }
        Ok(Self(ctx, PhantomData))
    }
}

impl<M: ModulMarker> Deref for EinsatzLesezugriff<M> {
    type Target = EinsatzKontext;
    fn deref(&self) -> &EinsatzKontext {
        &self.0
    }
}

/// Schreib-Gate-Extractor (LFH-230): Org-Floor + `module:M:write` (`fordere_modul_schreiben`;
/// ohne Modul: in irgendeinem Modul, LLH-2282) + Modul-Gate `M` + `fordere_aktiv` — in genau
/// dieser Reihenfolge (Status-Code-
/// Präzedenz UNTER den Gates erhalten). Ownership-/Objekt-Prüfungen (gehört das Kind-Objekt
/// zum Einsatz?) bleiben bewusst im Handler.
///
/// Präzedenz-Hinweis (wie bei [`EinsatzLesezugriff`]): Die Gates laufen in
/// `from_request_parts`, also VOR den nachfolgenden `Query`/`Json`-Extractoren. Kein Gate
/// liest den Body → keine Allow/Deny-Änderung; nur ein Request, der GLEICHZEITIG
/// unberechtigt/nicht-aktiv UND body-kaputt ist, antwortet jetzt 403/409 statt 400/422.
pub struct EinsatzSchreibzugriff<M: ModulMarker = OhneModul>(pub EinsatzKontext, PhantomData<M>);

impl<M: ModulMarker, S> FromRequestParts<S> for EinsatzSchreibzugriff<M>
where
    S: Send + Sync,
    SqlitePool: FromRef<S>,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, AppError> {
        let ctx = EinsatzKontext::from_request_parts(parts, state).await?;
        ctx.fordere_modul_schreiben(M::KEY)?;
        if let Some(key) = M::KEY {
            ctx.fordere_modul_zugriff(&SqlitePool::from_ref(state), key)
                .await?;
        }
        ctx.fordere_aktiv()?;
        Ok(Self(ctx, PhantomData))
    }
}

impl<M: ModulMarker> Deref for EinsatzSchreibzugriff<M> {
    type Target = EinsatzKontext;
    fn deref(&self) -> &EinsatzKontext {
        &self.0
    }
}

/// Schreibfreigabe ohne vorgezogene Aktiv-Prüfung. Dieser eng begrenzte Gate-Typ ist für
/// idempotente POST-Routen gedacht, die einen bereits committeten Replay auch nach
/// Einsatzabschluss zurückgeben müssen. Org-Floor, Schreibrecht und Modul-Gate laufen wie bei
/// [`EinsatzSchreibzugriff`] strukturell im Extractor; der Handler muss `fordere_aktiv` direkt
/// nach seinem einsatzgebundenen Replay-Lookup und vor jedem echten Insert aufrufen.
///
/// Dazu zieht der Typ die volle Lese-Policy (`fordere_lesezugriff`, LFH-769): ein Replay gibt
/// einen gespeicherten Datensatz heraus und ist damit ein Lesezugriff. Nach der Nachlauffrist
/// (außer mit `incident:archive_read`), nach Fristablauf, Vormerkung oder Schwärzung ist er 403 ohne
/// Inhalt, wie jede Leseroute dort (Totalsperre, `src/AGENTS.md`, „Aufbewahrung“). Die Sperre
/// fragt nicht, ob es den Schlüssel gibt, sonst verriete der Statuscode ihn. Am aktiven Einsatz
/// liest jedes Mitglied, dort ändert sich nichts.
pub struct EinsatzSchreibfreigabe<M: ModulMarker = OhneModul>(pub EinsatzKontext, PhantomData<M>);

impl<M: ModulMarker, S> FromRequestParts<S> for EinsatzSchreibfreigabe<M>
where
    S: Send + Sync,
    SqlitePool: FromRef<S>,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, AppError> {
        let ctx = EinsatzKontext::from_request_parts(parts, state).await?;
        ctx.fordere_modul_schreiben(M::KEY)?;
        if let Some(key) = M::KEY {
            ctx.fordere_modul_zugriff(&SqlitePool::from_ref(state), key)
                .await?;
        }
        ctx.fordere_lesezugriff()?;
        Ok(Self(ctx, PhantomData))
    }
}

impl<M: ModulMarker> Deref for EinsatzSchreibfreigabe<M> {
    type Target = EinsatzKontext;
    fn deref(&self) -> &EinsatzKontext {
        &self.0
    }
}

/// Erfassungs-Gate-Extractor (LLH-1817): wie [`EinsatzSchreibzugriff`], nur mit
/// `module:M:record` (`fordere_modul_erfassen`, LLH-2282) statt `write`: Org-Floor →
/// Erfassungsrecht → Modul-Gate `M` → `fordere_aktiv`. Lässt zusätzlich durch, wer erfassen, aber
/// nichts ändern darf (`EinsatzKontext::erfasst_nur`). Nur an Handlern der Positivliste, siehe
/// `src/AGENTS.md`, „Erfassungs-Gate (LLH-1817)“.
pub struct EinsatzErfassungszugriff<M: ModulMarker = OhneModul>(pub EinsatzKontext, PhantomData<M>);

impl<M: ModulMarker, S> FromRequestParts<S> for EinsatzErfassungszugriff<M>
where
    S: Send + Sync,
    SqlitePool: FromRef<S>,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, AppError> {
        let ctx = EinsatzKontext::from_request_parts(parts, state).await?;
        ctx.fordere_modul_erfassen(M::KEY)?;
        if let Some(key) = M::KEY {
            ctx.fordere_modul_zugriff(&SqlitePool::from_ref(state), key)
                .await?;
        }
        ctx.fordere_aktiv()?;
        Ok(Self(ctx, PhantomData))
    }
}

impl<M: ModulMarker> Deref for EinsatzErfassungszugriff<M> {
    type Target = EinsatzKontext;
    fn deref(&self) -> &EinsatzKontext {
        &self.0
    }
}

/// Wie [`EinsatzSchreibfreigabe`] (idempotenter Replay ohne vorgezogene Aktiv-Prüfung, mit
/// voller Lese-Policy), nur mit `fordere_modul_erfassen`: Org-Floor → Erfassungsrecht →
/// Modul-Gate `M` → `fordere_lesezugriff`. Der Handler ruft `fordere_aktiv` nach seinem
/// Replay-Lookup und vor jedem echten Insert selbst auf.
pub struct EinsatzErfassungsfreigabe<M: ModulMarker = OhneModul>(
    pub EinsatzKontext,
    PhantomData<M>,
);

impl<M: ModulMarker, S> FromRequestParts<S> for EinsatzErfassungsfreigabe<M>
where
    S: Send + Sync,
    SqlitePool: FromRef<S>,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, AppError> {
        let ctx = EinsatzKontext::from_request_parts(parts, state).await?;
        ctx.fordere_modul_erfassen(M::KEY)?;
        if let Some(key) = M::KEY {
            ctx.fordere_modul_zugriff(&SqlitePool::from_ref(state), key)
                .await?;
        }
        ctx.fordere_lesezugriff()?;
        Ok(Self(ctx, PhantomData))
    }
}

impl<M: ModulMarker> Deref for EinsatzErfassungsfreigabe<M> {
    type Target = EinsatzKontext;
    fn deref(&self) -> &EinsatzKontext {
        &self.0
    }
}

/// Wie [`EinsatzSchreibzugriff`], nur mit dem Einzelrecht `R` statt des Modul-Schreibrechts:
/// Org-Floor → `fordere_recht(R::RECHT)` → Modul-Gate `M` → `fordere_aktiv` (LLH-2282, Entwurf
/// §5). Für Aktionen, die ein Recht der Einsatzverwaltung tragen (bei den mitgelieferten Rollen
/// allein die Einsatzleitung) und einen aktiven Einsatz verlangen. Ein eigener Typ statt
/// Schreibzugriff plus Prüfung im Rumpf, weil sonst eine Person ohne das Recht an einem
/// abgeschlossenen Einsatz 409 statt 403 bekäme. Der Recht-Marker steht zuerst, der Modul-Marker
/// als zweiter Typparameter (Wächter `tests/einsatz_kontext_guard.rs`).
pub struct EinsatzLeitungszugriff<R: RechtMarker, M: ModulMarker = OhneModul>(
    pub EinsatzKontext,
    PhantomData<(R, M)>,
);

impl<R: RechtMarker, M: ModulMarker, S> FromRequestParts<S> for EinsatzLeitungszugriff<R, M>
where
    S: Send + Sync,
    SqlitePool: FromRef<S>,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, AppError> {
        let ctx = EinsatzKontext::from_request_parts(parts, state).await?;
        ctx.fordere_recht(R::RECHT)?;
        if let Some(key) = M::KEY {
            ctx.fordere_modul_zugriff(&SqlitePool::from_ref(state), key)
                .await?;
        }
        ctx.fordere_aktiv()?;
        Ok(Self(ctx, PhantomData))
    }
}

impl<R: RechtMarker, M: ModulMarker> Deref for EinsatzLeitungszugriff<R, M> {
    type Target = EinsatzKontext;
    fn deref(&self) -> &EinsatzKontext {
        &self.0
    }
}

/// Gate der Kopfdaten-, Einstellungs- und Führungsstellen-Routen: Org-Floor →
/// `incident:edit` oder Admin (LLH-2282) → `fordere_aktiv`. Anders als [`EinsatzSchreibzugriff`] darf
/// hier auch der System-Admin der Einsatz-Org ohne Mitgliedschaft schreiben (der einer fremden
/// Org nicht, LFH-1066); ein Modul-Gate gibt es nicht.
pub struct EinsatzVerwaltungszugriff(pub EinsatzKontext);

impl<S> FromRequestParts<S> for EinsatzVerwaltungszugriff
where
    S: Send + Sync,
    SqlitePool: FromRef<S>,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, AppError> {
        let ctx = EinsatzKontext::from_request_parts(parts, state).await?;
        ctx.fordere_recht_oder_admin(EinsatzRecht::Edit)?;
        ctx.fordere_aktiv()?;
        Ok(Self(ctx))
    }
}

impl Deref for EinsatzVerwaltungszugriff {
    type Target = EinsatzKontext;
    fn deref(&self) -> &EinsatzKontext {
        &self.0
    }
}

/// Gate der Führung je Einsatz (LLH-1491, Spec `instanz-fuehrung`, design.md D5): Schalter (sonst
/// 404) → Org-Floor → `incident:command` (LLH-2282) oder System-Admin der Einsatz-Org → Lese-Policy. Bewusst
/// **ohne** `fordere_aktiv`: die Führung wird auch bedient, wenn eine andere Instanz führt oder
/// der Einsatz abgeschlossen ist (Übergabe zur Verwahrung). Ein gekoppeltes Gerät bedient sie nie.
pub struct EinsatzFuehrungszugriff(pub EinsatzKontext);

impl<S> FromRequestParts<S> for EinsatzFuehrungszugriff
where
    S: Send + Sync,
    SqlitePool: FromRef<S>,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, AppError> {
        crate::einsatz::spiegel_bausteine::fordere_enabled(&SqlitePool::from_ref(state)).await?;
        let ctx = EinsatzKontext::from_request_parts(parts, state).await?;
        if ctx.geraet.is_some() {
            return Err(AppError::Forbidden);
        }
        ctx.fordere_recht_oder_admin(EinsatzRecht::Command)?;
        ctx.fordere_lesezugriff()?;
        Ok(Self(ctx))
    }
}

impl Deref for EinsatzFuehrungszugriff {
    type Target = EinsatzKontext;
    fn deref(&self) -> &EinsatzKontext {
        &self.0
    }
}

/// Gate des Notwegs „Weitere Einsatzverwaltung bestimmen“ (LLH-2198 D3, erweitert durch LLH-2283,
/// `docs/superpowers/specs/2026-12-07-hnjmf5cr-notweg-einsatzleitung-design.md`, D1): Org-Floor →
/// kein Gerät (403) → System-Admin oder Führungskraft der Einsatz-Org (sonst 403) → kein Spiegel
/// (409) → `fordere_aktiv`. Bewusst ohne Einsatzrecht: der Weg ist genau für den Einsatz da, in
/// dem niemand Erreichbares mehr den Zugriff verwaltet (LLH-2282). Ob das Ziel die Rolle schon
/// hat, prüft das Repo in seiner Schreibtransaktion (`repo::bestimme_einsatzleitung`).
pub struct EinsatzNotwegzugriff(pub EinsatzKontext);

/// Meldung des 409 am Spiegel (D1).
pub const SPIEGEL_NOTWEG: &str =
    "Dieser Einsatz ist ein Spiegel; eine Einsatzverwaltung bestimmt nur die führende Instanz.";

impl<S> FromRequestParts<S> for EinsatzNotwegzugriff
where
    S: Send + Sync,
    SqlitePool: FromRef<S>,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, AppError> {
        let ctx = EinsatzKontext::from_request_parts(parts, state).await?;
        Self::check(&ctx)?;
        Ok(Self(ctx))
    }
}

impl EinsatzNotwegzugriff {
    /// Die Entscheidung des Gates auf einem schon extrahierten Kontext; eigene Funktion, damit
    /// ein Test sie mit einem Gerät prüfen kann (über HTTP hält schon die Routenschranke der
    /// Gerätesitzung jedes Gerät auf).
    pub fn check(ctx: &EinsatzKontext) -> Result<(), AppError> {
        if ctx.geraet.is_some() {
            return Err(AppError::Forbidden);
        }
        if !(ctx.benutzer.darf_notweg_einsatzleitung() && ctx.benutzer.org_id == ctx.einsatz.org_id)
        {
            return Err(AppError::Forbidden);
        }
        // Am Spiegel bestimmt die führende Instanz die Leitung (D7); vor `fordere_aktiv`, damit
        // die Meldung den Grund nennt.
        if ctx.einsatz.fuehrung.fuehrung_fremd || ctx.einsatz.spiegel.spiegel_ist {
            return Err(AppError::Conflict(SPIEGEL_NOTWEG.into()));
        }
        ctx.fordere_aktiv()
    }
}

impl Deref for EinsatzNotwegzugriff {
    type Target = EinsatzKontext;
    fn deref(&self) -> &EinsatzKontext {
        &self.0
    }
}

/// Gate des Wiederöffnens (LLH-1814, Spec `einsatz-abschluss`, design.md D4): Org-Floor → kein
/// Gerät (403) → `incident:close` (LLH-2282) oder System-Admin der Einsatz-Org (sonst 403) →
/// Lese-Policy. Bewusst
/// **ohne** `fordere_aktiv`: es wirkt gerade am abgeschlossenen Einsatz. Frist, Zustand und
/// Spiegel prüft der Repo-Vorgang `repo::wiedereroeffnen` in seiner Transaktion.
pub struct EinsatzWiedereroeffnungszugriff(pub EinsatzKontext);

impl<S> FromRequestParts<S> for EinsatzWiedereroeffnungszugriff
where
    S: Send + Sync,
    SqlitePool: FromRef<S>,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, AppError> {
        let ctx = EinsatzKontext::from_request_parts(parts, state).await?;
        Self::check(&ctx)?;
        Ok(Self(ctx))
    }
}

impl EinsatzWiedereroeffnungszugriff {
    /// Die Entscheidung des Gates auf einem schon extrahierten Kontext. Eigene Funktion, damit ein
    /// Test sie mit einem Gerät prüfen kann, das sonst durchkäme: Über HTTP hält schon die
    /// Routenschranke der Gerätesitzung jedes Gerät auf (`tests/einsatz_abschluss.rs`,
    /// `ein_geraet_bekommt_403`).
    pub fn check(ctx: &EinsatzKontext) -> Result<(), AppError> {
        if ctx.geraet.is_some() {
            return Err(AppError::Forbidden);
        }
        ctx.fordere_recht_oder_admin(EinsatzRecht::Close)?;
        ctx.fordere_lesezugriff()
    }
}

impl Deref for EinsatzWiedereroeffnungszugriff {
    type Target = EinsatzKontext;
    fn deref(&self) -> &EinsatzKontext {
        &self.0
    }
}
