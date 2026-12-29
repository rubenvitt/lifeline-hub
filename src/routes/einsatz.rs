use crate::app::AppState;
use crate::auth::session::CurrentUser;
use crate::benachrichtigung::{
    self, Adressat, Anlass, BenachrichtigungArt, BenachrichtigungBezugTyp, Bezug,
};
use crate::einsatz::aufbewahrung_kategorie::KategorieAufbewahrungAnzeige;
use crate::einsatz::berechtigung::ist_fristverkuerzung;
use crate::einsatz::kontext::{
    EinsatzKontext, EinsatzLeitungszugriff, EinsatzLesezugriff, EinsatzNotwegzugriff,
    EinsatzVerwaltungszugriff, EinsatzWiedereroeffnungszugriff,
};
use crate::einsatz::recht::{EinsatzAbschliessen, EinsatzRecht, ZugriffVerwalten};
use crate::einsatz::repo::RollenZuweisung;
use crate::einsatz::{
    einstellungen, modul, modul_override, repo, EinsatzAnzeige, EinsatzRolle, Einsatzart,
    MitgliedAnzeige, MitgliedAuswahl, EINSATZ_ROLLE_LEITUNG,
};
use crate::error::AppError;
use crate::extract::JsonBody;
use crate::extract::PfadParam;
use crate::live::org::einsatzliste_melden;
use crate::org::modul_einstellung::{self as org_modul_einstellung, OrgModulEinstellung};
use crate::routes::support::{self, pflicht};
use axum::extract::State;
use axum::http::StatusCode;
use axum::Json;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use utoipa::ToSchema;

/// Meldet eine Änderung des Einsatzkopfs an alle Abonnenten (LFH-555). Nur nach dem Commit
/// rufen; die Nutzlast trägt nur die Einsatzkennung, die Kopfdaten holt der GET.
///
/// Meldet zugleich `einsatzliste` an die Leser des Einsatzes (LFH-734): die Liste zeigt
/// dieselben Kopfspalten. Jeder `einsatz`-Emitter läuft hierüber oder über
/// [`kopf_geaendert_fuer`], auch der aus dem Stab; der Purge-Lauf ruft denselben Kern
/// `live::org::kopf_melden`.
pub(crate) async fn kopf_geaendert(state: &AppState, einsatz_id: i64) {
    kopf_geaendert_fuer(state, einsatz_id, &[]).await;
}

/// [`kopf_geaendert`] für eine Mitgliedschaftsänderung (LFH-854): `einsatzliste` erreicht
/// zusätzlich `betroffene`, auch wenn sie nicht (mehr) Leser sind. `einsatz` geht an jeden
/// Abonnenten des Stroms; das ist kein Leck, weil die Mitgliederliste mit allen Rollen hinter
/// derselben Tür liegt (`EinsatzLesezugriff` ohne Modul, Herleitung
/// `openspec/changes/archive/2026-10-04-lfh-854-rollenwechsel-live/design.md`, D2). So wird
/// `meine_rolle` auf dem Schirm der betroffenen Person ohne Neuladen frisch, und mit ihr das
/// Schreibrecht.
pub(crate) async fn kopf_geaendert_fuer(state: &AppState, einsatz_id: i64, betroffene: &[i64]) {
    crate::live::org::kopf_melden(&state.pool, &state.live, einsatz_id, betroffene).await;
}

/// Nach einer Änderung der Mitgliedschaft (Aufnahme, Rolle, Führungsfunktion, Entfernen): der
/// Kopf (`meine_*`, Schreibrecht, Einsatzliste der betroffenen Person; LFH-854) und die
/// Mitgliederliste, aus der S1–S6 auflösen (`mitglieder`, i6k6mzed D2).
async fn mitglieder_geaendert(state: &AppState, einsatz_id: i64, betroffen: i64) {
    mitglieder_geaendert_fuer(state, einsatz_id, &[betroffen]).await;
}

/// [`mitglieder_geaendert`] für mehrere Personen auf einmal, etwa nach dem Nachführen einer
/// geänderten Einsatzrolle (LLH-2282).
///
/// Die Live-Ströme der Betroffenen in diesem Einsatz enden (LLH-2526): ihr Filter stammt aus
/// dem Aufbau, und ein abgewähltes Lesen soll nicht im offenen Strom weiterlaufen. Der
/// Neuaufbau holt das Verpasste über `Last-Event-ID` nach, gefiltert nach den neuen Rechten.
pub(crate) async fn mitglieder_geaendert_fuer(
    state: &AppState,
    einsatz_id: i64,
    betroffene: &[i64],
) {
    kopf_geaendert_fuer(state, einsatz_id, betroffene).await;
    state.live.melde_rechte_geaendert(einsatz_id, betroffene);
    state
        .live
        .publiziere_einsatz(einsatz_id, crate::live::LiveEvent::Mitglieder);
}

#[derive(Debug, Deserialize)]
pub struct NeuerEinsatz {
    pub bezeichnung: String,
    pub stichwort: Option<String>,
    /// Einsatzart. Absent → DB-Default `'realeinsatz'`. Ein unbekannter Wert ist
    /// **400**, nicht 422: das Feld scheitert für sich, nicht am Zusammenhang
    /// (Statuscode-Konvention, `crates/lifeline-kern/src/error.rs`) — dieselbe Linie wie im PATCH.
    pub einsatzart: Option<String>,
    /// Alarmzeit. Absent → DB-Default `datetime('now')`.
    pub begonnen_at: Option<String>,
    /// Einsatzort (LFH-1175). Leer oder absent → ohne Ort.
    pub einsatzort: Option<String>,
    /// Koordinate des Einsatzorts, nur als Paar ([`pruefe_koordinate`]).
    #[serde(default, deserialize_with = "support::deserialize_optional_field")]
    pub einsatzort_lat: Option<Option<f64>>,
    #[serde(default, deserialize_with = "support::deserialize_optional_field")]
    pub einsatzort_lon: Option<Option<f64>>,
    /// Einsatz-Vorlage der eigenen Organisation (LLH-1375, Spec `einsatz-vorlagen`). Absent oder
    /// `null` → keine Modulwerte. Fremd oder unbekannt → **400**, ohne dass ein Einsatz entsteht.
    #[serde(default)]
    pub vorlage_id: Option<i64>,
    /// Personen, die mit dem Einsatz gleich aufgenommen werden (LLH-1820). Absent oder leer →
    /// nur die anlegende Person (Einsatzleitung). Jede ungültige Angabe ist **400**, und dann
    /// entsteht kein Einsatz.
    #[serde(default)]
    pub mitglieder: Option<Vec<NeuesMitglied>>,
    /// Einsatzvorschlag aus einer Alarmmeldung, den dieser Einsatz annimmt (LLH-1192, Design-Doc
    /// D7). Fremd oder unbekannt → **404**, nicht mehr offen oder abgelaufen → **409**; dann
    /// entsteht kein Einsatz.
    #[serde(default)]
    pub einsatzvorschlag_id: Option<i64>,
}

/// Eine Person für [`NeuerEinsatz::mitglieder`]; die Rolle wird per `EinsatzRolle::parse` geprüft.
#[derive(Debug, Deserialize)]
pub struct NeuesMitglied {
    pub benutzer_id: i64,
    pub rolle: String,
}

/// Prüft die Mitglieder beim Anlegen, bevor etwas geschrieben wird (LLH-1820): Obergrenze, Rolle,
/// keine Person doppelt, nicht die anlegende Person. Ob eine Person aufnehmbar ist, prüft
/// `repo::anlegen_mit_mitgliedern` in der Transaktion.
fn pruefe_mitglieder(
    mitglieder: Vec<NeuesMitglied>,
    ersteller_id: i64,
) -> Result<Vec<(i64, EinsatzRolle)>, AppError> {
    if mitglieder.len() > crate::einsatz::MITGLIEDER_MAX {
        return Err(AppError::Validation(format!(
            "Mitglieder: höchstens {} Personen",
            crate::einsatz::MITGLIEDER_MAX
        )));
    }
    let mut gesehen = std::collections::HashSet::new();
    mitglieder
        .into_iter()
        .map(|m| {
            let rolle = EinsatzRolle::parse(m.rolle.trim())
                .ok_or_else(|| AppError::Validation("Mitglieder: ungültige Rolle".into()))?;
            if m.benutzer_id == ersteller_id {
                return Err(AppError::Validation(
                    "Mitglieder: Wer anlegt, ist schon Einsatzverwaltung.".into(),
                ));
            }
            if !gesehen.insert(m.benutzer_id) {
                return Err(AppError::Validation(
                    "Mitglieder: Eine Person steht doppelt in der Liste.".into(),
                ));
            }
            Ok((m.benutzer_id, rolle))
        })
        .collect()
}

/// Prüft die Koordinate des Einsatzorts im Tri-State von Anlegen und PATCH (LFH-1175, Spec
/// `ortsfeld`, „Koordinate des Einsatzorts wird geprüft“). Breite und Länge kommen nur als Paar:
/// beide fehlen, beide `null` oder beide mit Wert. Ein halbes Paar ist **422**, ein Wert außerhalb
/// des Bereichs **400** (`src/AGENTS.md`, Statuscode-Konvention). Liefert das gesetzte Paar.
pub(crate) fn pruefe_koordinate(
    lat: Option<Option<f64>>,
    lon: Option<Option<f64>>,
) -> Result<Option<(f64, f64)>, AppError> {
    // Erst jeder Wert für sich (400), dann das Paar (422): ein halbes Paar mit einem Wert außerhalb
    // des Bereichs scheitert schon am Feld.
    let ausserhalb = |w: Option<Option<f64>>, grenze: f64| matches!(w, Some(Some(x)) if !(-grenze..=grenze).contains(&x));
    if ausserhalb(lat, 90.0) || ausserhalb(lon, 180.0) {
        return Err(AppError::Validation(
            "Koordinate außerhalb des gültigen Bereichs".into(),
        ));
    }
    match (lat, lon) {
        (None, None) | (Some(None), Some(None)) => Ok(None),
        (Some(Some(lat)), Some(Some(lon))) => Ok(Some((lat, lon))),
        _ => Err(AppError::UnprocessableEntity(
            "Breite und Länge des Einsatzorts nur gemeinsam setzen oder leeren".into(),
        )),
    }
}

/// Nach dem Anlegen eines Einsatzes: Einsatzliste und Benachrichtigung „Neuer Einsatz“. Auch für
/// einen Einsatz, der mit der Übernahme einer Planung entsteht (`routes::planung`, LLH-1587).
pub(crate) async fn publish_neuer_einsatz(state: &AppState, einsatz_id: i64, benutzer_id: i64) {
    einsatzliste_melden(&state.pool, &state.live, einsatz_id, &[]).await;
    // Spec `benachrichtigungen`, „Neuer Einsatz“: an die Führungskräfte der Org, die ihn lesen
    // dürfen; wer ihn nicht lesen darf, erfährt nichts (Auflösung, `src/AGENTS.md`).
    benachrichtigung::melden(
        &state.pool,
        &state.live,
        Anlass::neu(
            einsatz_id,
            BenachrichtigungArt::EinsatzNeu,
            Bezug::neu(BenachrichtigungBezugTyp::Einsatz, einsatz_id),
        )
        .von(benutzer_id)
        .an(Adressat::Fuehrungskraefte),
    )
    .await;
}

/// POST /api/incidents — neuen Einsatz anlegen; Ersteller wird Einsatzleitung.
/// Erfordert Anlege-Berechtigung (System-Admin oder org-weite Führungskraft).
pub async fn anlegen(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    crate::extract::PeerIp(peer_ip): crate::extract::PeerIp,
    JsonBody(req): JsonBody<NeuerEinsatz>,
) -> Result<(StatusCode, Json<EinsatzAnzeige>), AppError> {
    if !benutzer.darf_einsatz_anlegen() {
        return Err(AppError::Forbidden);
    }
    pflicht(&req.bezeichnung, "Bezeichnung")?;
    let stichwort = req
        .stichwort
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let einsatzart = req
        .einsatzart
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    if let Some(art) = einsatzart {
        Einsatzart::parse(art)
            .ok_or_else(|| AppError::Validation("Ungültige Einsatzart".into()))?;
    }
    let begonnen_at = match req
        .begonnen_at
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(z) => Some(crate::etb::normalisiere_zeit(z)?),
        None => None,
    };
    let adresse =
        support::optional_max(req.einsatzort, "Einsatzort", crate::einsatz::EINSATZORT_MAX)?;
    let koordinate = pruefe_koordinate(req.einsatzort_lat, req.einsatzort_lon)?;
    let mitglieder: Vec<(i64, repo::RollenZuweisung)> =
        pruefe_mitglieder(req.mitglieder.unwrap_or_default(), benutzer.id)?
            .into_iter()
            .map(|(id, rolle)| (id, rolle.into()))
            .collect();

    let daten = repo::NeuerEinsatzDaten {
        bezeichnung: req.bezeichnung.trim(),
        stichwort,
        einsatzart,
        begonnen_at: begonnen_at.as_deref(),
        ort: repo::NeuerEinsatzort {
            adresse: adresse.as_deref(),
            koordinate,
        },
        vorlage_id: req.vorlage_id,
    };
    let einsatz = match req.einsatzvorschlag_id {
        None => repo::anlegen_mit_mitgliedern(&state.pool, daten, benutzer.id, &mitglieder).await?,
        Some(vorschlag_id) => {
            crate::routes::einsatzvorschlag::annehmen(
                &state,
                &benutzer,
                peer_ip,
                vorschlag_id,
                daten,
                &mitglieder,
            )
            .await?
        }
    };
    publish_neuer_einsatz(&state, einsatz.id, benutzer.id).await;
    // Jede mit aufgenommene Person bekommt den Hinweis „Aufgenommen in …“ wie über „Zugriff“
    // (Spec `benachrichtigungen`, „Aufnahme in einen Einsatz“; `mitglied_setzen`).
    for (ziel_id, _) in &mitglieder {
        benachrichtigung::melden(
            &state.pool,
            &state.live,
            Anlass::neu(
                einsatz.id,
                BenachrichtigungArt::EinsatzAufnahme,
                Bezug::neu(BenachrichtigungBezugTyp::Einsatz, einsatz.id),
            )
            .von(benutzer.id)
            .an(Adressat::Nutzer(*ziel_id)),
        )
        .await;
    }
    Ok((
        StatusCode::CREATED,
        Json(
            einsatz
                .anzeige(
                    Some(EINSATZ_ROLLE_LEITUNG.to_string()),
                    // Ein frisch angelegter Einsatz hat keine Führungsstelle — Literal statt
                    // Abfrage.
                    None,
                    &repo::labelkarte(&state.pool, einsatz.id).await?,
                )
                // Die Anlegende ist mitgelieferte Einsatzleitung, ohne eigene Rolle.
                .mit_rechten(
                    &crate::einsatz::recht::mitgeliefert(EinsatzRolle::Einsatzleitung),
                    None,
                ),
        ),
    ))
}

/// Der Einsatzkopf aus Sicht des Anfragenden: Rolle, Führungsstelle und Rechte (`meine_rechte`,
/// `meine_rolle_name`, LLH-2282). Die Rechte stammen aus dem Kontext, ein Gerät trägt seine
/// Ansicht, ein Fremdleser keine.
async fn kopf_anzeige(
    state: &AppState,
    ctx: &crate::einsatz::kontext::EinsatzKontext,
    einsatz: &crate::einsatz::Einsatz,
) -> Result<EinsatzAnzeige, AppError> {
    let id = einsatz.id;
    let rolle_name = repo::rolle_name_von(&state.pool, id, ctx.benutzer.id).await?;
    Ok(einsatz
        .anzeige(
            ctx.rolle.map(|r| r.as_str().to_string()),
            repo::fuehrungsstelle_von(&state.pool, id, ctx.benutzer.id).await?,
            &repo::labelkarte(&state.pool, id).await?,
        )
        .mit_rechten(&ctx.rechte, rolle_name))
}

/// GET /api/incidents — alle Einsätze mit der Rolle des Abfragenden (`meine_rolle`).
pub async fn liste(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
) -> Result<Json<Vec<EinsatzAnzeige>>, AppError> {
    Ok(Json(repo::liste_fuer(&state.pool, &benutzer).await?))
}

/// GET /api/incidents/{id} — Einsatz-Detail; gemäß DSGVO-Lese-Policy.
/// Mitglieder (je nach Status/Frist) sowie höhere Berechtigungen (auch ohne
/// Mitgliedschaft) dürfen lesen; `meine_rolle` ist dann ggf. `null`.
pub async fn detail(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff,
) -> Result<Json<EinsatzAnzeige>, AppError> {
    let id = ctx.einsatz.id;
    let mut anzeige = kopf_anzeige(&state, &ctx, &ctx.einsatz).await?;
    // Lagemonitor und Verpflegung erhalten keine Freitexte, die Personen nennen können (LFH-892,
    // Spec `lagemonitor`, „Keine personenbezogenen Daten“; LFH-1044): Sachverhalt, meldende Stelle
    // und die Ortsangabe fehlen (eine Wohnanschrift ist personenbezogen). Die Karte braucht nur
    // den Punkt.
    if ctx
        .geraet
        .as_ref()
        .is_some_and(|g| g.ansicht.ohne_personenbezug())
    {
        anzeige.sachverhalt = None;
        anzeige.meldende_stelle = None;
        anzeige.einsatzort = None;
    }
    // Den Einsatzleiter bekommt keine Gerätesitzung (LLH-1168, design.md D3b): er gehört der
    // Führungsstelle, und die liest kein Gerät.
    if ctx.geraet.is_some() {
        anzeige.einsatzleiter = None;
        // Wie die übrigen Personenfelder des Kopfs (LLH-1814): kein Name an ein Gerät.
        anzeige.abgeschlossen_von_name = None;
    } else {
        // Wer welche Angabe zuletzt geändert hat (LLH-1834): nur für Personensitzungen, die die
        // Kopfdaten bearbeiten; ein Gerät bekommt keine Benutzernamen.
        anzeige.vermerke = crate::einsatz::feld_vermerk::load(
            &state.pool,
            id,
            crate::einsatz::feld_vermerk::Objekt::Einsatz,
        )
        .await?;
    }
    Ok(Json(anzeige))
}

/// POST /api/incidents/{id}/close — Einsatz abschließen (read-only).
/// Nur Einsatzleitung, nur wenn der Einsatz aktuell aktiv ist.
pub async fn abschliessen(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<EinsatzAbschliessen>,
) -> Result<Json<EinsatzAnzeige>, AppError> {
    let id = ctx.einsatz.id;

    let ergebnis = repo::abschliessen(&state.pool, id, ctx.benutzer.id).await?;
    // Mit dem Abschluss enden alle Kopplungen (LFH-892): jede Gerätesitzung prüft den Einsatz
    // bei der nächsten Anfrage, offene Live-Ströme enden hier sofort.
    for kopplung_id in crate::geraet::repo::offene_ids(&state.pool, id).await? {
        state.live.melde_kopplung_ende(kopplung_id);
    }
    // Erst nach dem Commit: der Store der Drohnenquellen ist nur das Abbild der Datenbank
    // (LLH-2105). Hält inzwischen ein anderer laufender Einsatz die Quelle, bleibt sie an. Der
    // Abschluss steht schon; ein Lesefehler hier heilt der nächste Lauf der Art.
    if let Err(e) = crate::routes::drohne::sync_store(&state, &ergebnis.drohnen_abgeschaltet).await
    {
        tracing::error!("Drohnen-Store nach dem Abschluss nicht nachgeführt: {e}");
    }
    kopf_geaendert(&state, id).await;
    etb_eintraege_melden(&state, id, &ergebnis.etb_eintrag_ids);
    // Offene Helfer-Alarme sind mit dem Einsatz beendet: die Geräte erfahren es auf der Live-Route.
    for alarm_id in &ergebnis.helfer_alarm_ids {
        state.live.publiziere_helfer_alarm(id, *alarm_id);
        crate::helfer::alarm::melde_ende(&state.pool, &state.live, *alarm_id).await;
    }
    // Ohne Dauer an Einsatz und Org bleibt der Einsatz ohne Frist (LLH-2277, Stelle 9): die
    // System-Admins der Org erfahren es, damit niemand ihn still unbegrenzt aufbewahrt.
    if ergebnis.einsatz.retention_bis.is_none() {
        benachrichtigung::melden(
            &state.pool,
            &state.live,
            Anlass::neu(
                id,
                BenachrichtigungArt::AufbewahrungOhneFrist,
                Bezug::neu(BenachrichtigungBezugTyp::Einsatz, id),
            )
            .von(ctx.benutzer.id)
            .an(Adressat::OrgAdmins),
        )
        .await;
    }
    // Kopplung und Einwurf-Position sind weg (LLH-2091): offene Fahrzeug- und Lagekartenschirme
    // ziehen nach.
    for ef_id in &ergebnis.ortung_ef_ids {
        crate::ortung::publiziere(
            &state.live,
            id,
            crate::ortung::Ortungsziel::Fahrzeug(*ef_id),
        );
    }
    Ok(Json(kopf_anzeige(&state, &ctx, &ergebnis.einsatz).await?))
}

/// Der Hinweis „Einsatz ohne Aufbewahrungsfrist“ (LLH-2277) ist für alle erledigt: die Frist steht
/// oder der Einsatz ist wieder offen.
async fn aufbewahrung_ohne_frist_erledigen(state: &AppState, einsatz_id: i64) {
    benachrichtigung::erledigen(
        &state.pool,
        &state.live,
        einsatz_id,
        BenachrichtigungArt::AufbewahrungOhneFrist,
        BenachrichtigungBezugTyp::Einsatz,
        &[einsatz_id],
    )
    .await;
}

/// GET /api/incidents/{id}/closure/check — offene Punkte vor dem Abschluss (LLH-1814, Spec
/// `einsatz-abschluss`, „Offene Punkte vor dem Abschluss“). Nur Einsatzleitung eines aktiven
/// Einsatzes; gezählt wird über den ganzen Einsatz, ohne Filter nach Modulfreigabe. Texte und
/// Bezeichnungen nur aus Modulen, die die Person lesen darf (design.md D1).
pub async fn abschluss_pruefung(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<EinsatzAbschliessen>,
) -> Result<Json<crate::einsatz::abschluss::AbschlussPruefung>, AppError> {
    let lesbar = crate::einsatz::berechtigung::erlaubte_module(
        &state.pool,
        ctx.einsatz.id,
        ctx.einsatz.org_id,
        &ctx.benutzer,
        ctx.modul_person(),
    )
    .await?;
    Ok(Json(
        crate::einsatz::abschluss::load_pruefung(
            &state.pool,
            ctx.einsatz.id,
            &crate::zeit::jetzt(),
            &lesbar,
        )
        .await?,
    ))
}

/// Body von `POST …/reopen`: der Grund ist Pflicht.
#[derive(Debug, Deserialize)]
pub struct Wiedereroeffnen {
    #[serde(default)]
    pub grund: Option<String>,
}

/// POST /api/incidents/{id}/reopen — einen abgeschlossenen Einsatz binnen
/// `NACHLAUF_STUNDEN` wieder öffnen (LLH-1814, Spec `einsatz-abschluss`, design.md D4). Gate
/// `EinsatzWiedereroeffnungszugriff` (Einsatzleitung oder Admin der Einsatz-Org, kein Gerät).
/// Grund fehlt, leer oder über `etb::INHALT_MAX` → 400; Zustand, Frist, Aufbewahrung → 422;
/// Spiegel und CAS → 409. Er geht unverändert ins ETB und trägt darum dessen Grenze.
pub async fn wiedereroeffnen(
    State(state): State<AppState>,
    ctx: EinsatzWiedereroeffnungszugriff,
    JsonBody(req): JsonBody<Wiedereroeffnen>,
) -> Result<Json<EinsatzAnzeige>, AppError> {
    let id = ctx.einsatz.id;
    let grund = support::pflicht_max(
        req.grund.as_deref().unwrap_or_default(),
        "Grund",
        crate::etb::INHALT_MAX,
    )?;
    // Ein fremd geführter Einsatz ist hier ein Spiegel (wie `fordere_aktiv` am Spiegel, 409).
    if ctx.einsatz.fuehrung.fuehrung_fremd || ctx.einsatz.spiegel.spiegel_ist {
        return Err(AppError::Conflict(
            "Dieser Einsatz ist ein Spiegel; wieder öffnen kann nur die führende Instanz.".into(),
        ));
    }
    let ergebnis =
        repo::wiedereroeffnen(&state.pool, id, ctx.benutzer.id, &grund, chrono::Utc::now()).await?;
    kopf_geaendert(&state, id).await;
    etb_eintraege_melden(&state, id, &ergebnis.etb_eintrag_ids);
    // Ein offener Einsatz braucht noch keine Frist (LLH-2277); ein neuer Abschluss meldet neu.
    aufbewahrung_ohne_frist_erledigen(&state, id).await;
    // Wie jeder andere Widerruf einer Kopplung an einer Verpflegungsstelle (LLH-1316,
    // `routes::geraet`): die Stellenliste zieht `geraet_gekoppelt` live nach.
    if ergebnis.verpflegung_geaendert {
        state
            .live
            .publiziere_einsatz(id, crate::live::LiveEvent::Verpflegung);
    }
    Ok(Json(kopf_anzeige(&state, &ctx, &ergebnis.einsatz).await?))
}

#[derive(Debug, Deserialize)]
pub struct FristSetzen {
    /// Neue Aufbewahrungsfrist (ISO-8601/RFC3339 oder SQLite-Format); `null`/leer
    /// hebt die Frist auf (unbegrenzt).
    pub retention_bis: Option<String>,
    /// Pflicht-Bestätigung bei Verkürzung der Frist (sonst 409).
    #[serde(default)]
    pub bestaetigt: bool,
}

/// PUT /api/incidents/{id}/retention-period — Aufbewahrungsfrist setzen, ändern
/// oder aufheben (LFH-130). Nur mit `incident:retention` (LLH-2282) oder als System-Admin der
/// Einsatz-Org. Eine Verkürzung (inkl. erstmaligem Setzen auf einen bislang unbegrenzten Einsatz)
/// erfordert `bestaetigt=true`. Schreibt einen ETB-System-Eintrag als Audit. Die Frist greift
/// erst ab Einsatzabschluss (reaktive Lese-Sperre), nie auf aktive Einsätze.
pub async fn aufbewahrungsfrist_setzen(
    State(state): State<AppState>,
    ctx: EinsatzKontext,
    JsonBody(req): JsonBody<FristSetzen>,
) -> Result<Json<EinsatzAnzeige>, AppError> {
    let id = ctx.einsatz.id;
    // Administrativ: `incident:retention` (LLH-2282; mitgeliefert nur die Einsatzleitung) oder
    // System-Admin der Einsatz-Org — derselbe Org-Schnitt wie am Archiv
    // (`aufbewahrung::fordere_archivzugriff`, LFH-753). Der Extractor-Floor hält den Admin einer
    // fremden Org schon auf (ADR-0136); der Schnitt steht hier trotzdem, weil das Recht ein
    // anderes ist als das Lesen.
    ctx.fordere_recht_oder_admin(EinsatzRecht::Retention)?;

    // LFH-23 (design.md D6): an einem geschwärzten Einsatz oder nach Ende der Karenz gibt es
    // nichts mehr zu fristen (409, endgültiger Lebenszyklus-Zustand), an einem vorgemerkten
    // innerhalb der Karenz ist das Wiederherstellen der Weg (422, umkehrbar). Die Prüfung
    // steht VOR dem frühen Rücksprung bei unveränderter Frist und vor der
    // Verkürzungsprüfung: sonst antwortete ein unveränderter PUT hier mit 200, und die
    // Schwärzung käme trotzdem (Phase B liest `retention_bis` nicht).
    let (geloescht_at, geschwaerzt_at) =
        crate::aufbewahrung::repo::tombstones(&state.pool, id).await?;
    if let Some(sperre) = crate::aufbewahrung::frist_sperre(
        geloescht_at.as_deref(),
        geschwaerzt_at.as_deref(),
        chrono::Utc::now(),
    ) {
        return Err(sperre);
    }

    // Neue Frist normalisieren; leer/None = aufheben.
    let neue_frist = match req
        .retention_bis
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(s) => Some(crate::etb::normalisiere_zeit(s)?),
        None => None,
    };

    let alt = ctx.einsatz.retention_bis.as_deref();
    // Unverändert → kein UPDATE, kein Audit-Eintrag (kein Rauschen im ETB).
    if alt == neue_frist.as_deref() {
        let anzeige = kopf_anzeige(&state, &ctx, &ctx.einsatz).await?;
        return Ok(Json(ohne_kopf_pii_wenn_gesperrt(
            anzeige,
            &ctx.einsatz,
            &ctx.benutzer,
            ctx.rolle,
            &ctx.rechte,
        )));
    }
    if ist_fristverkuerzung(alt, neue_frist.as_deref()) && !req.bestaetigt {
        return Err(AppError::Conflict(
            "Verkürzung der Aufbewahrungsfrist muss bestätigt werden".into(),
        ));
    }

    // Alte und neue Frist im ETB in Zone und Darstellung des Einsatzes (LLH-1540).
    let stil = crate::zeitdarstellung::zeitstil_laden(&state.pool, id).await?;
    let audit = repo::frist_audit(&stil.mit_stellen(), alt, neue_frist.as_deref());

    let ergebnis = repo::frist_setzen(
        &state.pool,
        id,
        ctx.benutzer.id,
        neue_frist.as_deref(),
        &audit,
        chrono::Utc::now(),
    )
    .await?;
    kopf_geaendert(&state, id).await;
    etb_eintraege_melden(&state, id, &ergebnis.etb_eintrag_ids);
    let aktualisiert = ergebnis.einsatz;
    if aktualisiert.retention_bis.is_some() {
        aufbewahrung_ohne_frist_erledigen(&state, id).await;
    }
    let anzeige = kopf_anzeige(&state, &ctx, &aktualisiert).await?;
    Ok(Json(ohne_kopf_pii_wenn_gesperrt(
        anzeige,
        &aktualisiert,
        &ctx.benutzer,
        ctx.rolle,
        &ctx.rechte,
    )))
}

#[derive(Debug, Deserialize)]
pub struct NachbereitungSetzen {
    /// Neues Ende der Nachbereitung (ISO-8601/RFC3339 oder SQLite-Format); `null`/leer hebt
    /// die Nachbereitungsfrist auf. Pflichtfeld: fehlt es, ist das 400 (äußeres `None`), damit
    /// ein unvollständiger Body keine Frist aufhebt.
    #[serde(default, deserialize_with = "vorhanden")]
    pub nachbereitung_bis: Option<Option<String>>,
}

/// Unterscheidet ein gesendetes `null` (`Some(None)`) von einem fehlenden Feld (`None`).
fn vorhanden<'de, D>(d: D) -> Result<Option<Option<String>>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    Option::<String>::deserialize(d).map(Some)
}

/// PUT /api/incidents/{id}/follow-up — Nachbereitungsfrist setzen, ändern oder aufheben
/// (LLH-1494, design.md D1). Rechte wie der Frist-PUT: `incident:retention` oder System-Admin der
/// Einsatz-Org. Nur an einem abgeschlossenen Einsatz (laufend 422), der weder vorgemerkt noch
/// geschwärzt noch übergeben ist (409); am Spiegel 409 aus dem Schutz. Fehlt das Feld, 400.
/// ETB-Eintrag mit altem und neuem Wert.
pub async fn nachbereitung_setzen(
    State(state): State<AppState>,
    ctx: EinsatzKontext,
    JsonBody(req): JsonBody<NachbereitungSetzen>,
) -> Result<Json<EinsatzAnzeige>, AppError> {
    let id = ctx.einsatz.id;
    ctx.fordere_recht_oder_admin(EinsatzRecht::Retention)?;
    let Some(bis) = req.nachbereitung_bis else {
        return Err(AppError::Validation(
            "nachbereitung_bis fehlt (null hebt die Frist auf)".into(),
        ));
    };
    let neu = match bis.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(s) => Some(crate::etb::normalisiere_zeit(s)?),
        None => None,
    };
    let ergebnis =
        crate::einsatz::nachbereitung::setzen(&state.pool, id, ctx.benutzer.id, neu.as_deref())
            .await?;
    if !ergebnis.etb_eintrag_ids.is_empty() {
        kopf_geaendert(&state, id).await;
        etb_eintraege_melden(&state, id, &ergebnis.etb_eintrag_ids);
    }
    let aktualisiert = ergebnis.einsatz;
    let anzeige = kopf_anzeige(&state, &ctx, &aktualisiert).await?;
    Ok(Json(ohne_kopf_pii_wenn_gesperrt(
        anzeige,
        &aktualisiert,
        &ctx.benutzer,
        ctx.rolle,
        &ctx.rechte,
    )))
}

/// GET /api/incidents/{id}/retention-categories — Aufbewahrung je Datenkategorie (LFH-749,
/// Spec `aufbewahrung-kategorien`, „Zustand je Kategorie“): alle drei Kategorien mit Frist,
/// Zustand und Rechtsgrundlage, bei einem aktiven Einsatz mit der Dauer der Org-Vorgabe. Kein
/// Personenbezug; lesen darf, wer den Einsatz lesen darf, dazu `incident:retention` und System-Admin
/// auch an einem gesperrten Einsatz (wie der Frist-PUT, damit das Paneel dort nicht leer bleibt).
pub async fn kategorien_lesen(
    State(state): State<AppState>,
    ctx: EinsatzKontext,
) -> Result<Json<Vec<KategorieAufbewahrungAnzeige>>, AppError> {
    // Org-Schnitt wie beim Frist-PUT (LFH-753): der Admin einer fremden Org braucht das reguläre
    // Lese-Gate.
    if ctx
        .fordere_recht_oder_admin(EinsatzRecht::Retention)
        .is_err()
    {
        ctx.fordere_lesezugriff()?;
    }
    let id = ctx.einsatz.id;
    let (_, geschwaerzt_at) = crate::aufbewahrung::repo::tombstones(&state.pool, id).await?;
    Ok(Json(
        crate::einsatz::aufbewahrung_kategorie::anzeige(
            &state.pool,
            crate::einsatz::aufbewahrung_kategorie::EinsatzStand {
                einsatz_id: id,
                org_id: ctx.einsatz.org_id,
                status: ctx.einsatz.status.as_str(),
                geschwaerzt_at: geschwaerzt_at.as_deref(),
            },
            chrono::Utc::now(),
        )
        .await?,
    ))
}

#[derive(Debug, Deserialize)]
pub struct KategorieFristSetzen {
    /// Neue Frist der Kategorie (ISO-8601/RFC3339 oder SQLite-Format); `null`/leer hebt sie
    /// auf (die Kategorie folgt der Frist des Einsatzes).
    pub retention_bis: Option<String>,
    /// Pflicht-Bestätigung bei Verkürzung (sonst 409).
    #[serde(default)]
    pub bestaetigt: bool,
    /// Rechtsgrundlage; Pflicht bei der ersten Frist einer Kategorie (sonst 422), sonst ersetzt
    /// sie die bisherige.
    #[serde(default)]
    pub rechtsgrundlage: Option<String>,
}

/// PUT /api/incidents/{id}/retention-period/{kategorie} — Frist einer Datenkategorie am
/// abgeschlossenen Einsatz setzen, verlängern oder aufheben, in der Karenz auch die Vormerkung
/// zurücknehmen (LFH-749, Spec `aufbewahrung-kategorien`). Rechte wie
/// [`aufbewahrungsfrist_setzen`]: Einsatzleitung oder System-Admin; kein Lesegate (die Antwort
/// trägt keinen Personenbezug). Die Zustandsprüfungen laufen im Repo in der schreibenden
/// Transaktion.
pub async fn kategorie_frist_setzen(
    State(state): State<AppState>,
    ctx: EinsatzKontext,
    PfadParam((_eid, kategorie)): PfadParam<(i64, String)>,
    JsonBody(req): JsonBody<KategorieFristSetzen>,
) -> Result<Json<Vec<KategorieAufbewahrungAnzeige>>, AppError> {
    use crate::einsatz::aufbewahrung_kategorie as kat;
    let id = ctx.einsatz.id;
    // Org-Schnitt wie beim Frist-PUT (LFH-753): Admin nur der Einsatz-Org, sonst
    // `incident:retention`.
    ctx.fordere_recht_oder_admin(EinsatzRecht::Retention)?;
    let Some(kategorie) = crate::einsatz::retention::Datenkategorie::parse(&kategorie) else {
        return Err(AppError::Validation(format!(
            "Unbekannte Datenkategorie: {kategorie}"
        )));
    };
    let neue_frist = match req
        .retention_bis
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(s) => Some(crate::etb::normalisiere_zeit(s)?),
        None => None,
    };
    let rechtsgrundlage = req.rechtsgrundlage.as_deref().map(str::trim);
    let jetzt = chrono::Utc::now();
    let ergebnis = kat::frist_setzen(
        &state.pool,
        id,
        ctx.benutzer.id,
        kat::FristAenderung {
            kategorie,
            neue_frist: neue_frist.as_deref(),
            rechtsgrundlage,
            bestaetigt: req.bestaetigt,
        },
        jetzt,
    )
    .await?;
    if let kat::FristErgebnis::Geaendert { etb_id } = ergebnis {
        kopf_geaendert(&state, id).await;
        // Das Ereignis mit der Kennung frischt das ETB auf wie zuvor die Listenauffrischung
        // (LLH-1976).
        super::etb_verteilen(&state, id, [etb_id]);
    }
    let einsatz = repo::laden(&state.pool, id).await?;
    let (_, geschwaerzt_at) = crate::aufbewahrung::repo::tombstones(&state.pool, id).await?;
    Ok(Json(
        kat::anzeige(
            &state.pool,
            kat::EinsatzStand {
                einsatz_id: id,
                org_id: einsatz.org_id,
                status: einsatz.status.as_str(),
                geschwaerzt_at: geschwaerzt_at.as_deref(),
            },
            jetzt,
        )
        .await?,
    ))
}

/// Meldet die System-ETB-Einträge einer Einsatz-Mutation nach dem Commit live (LFH-858): ein
/// `etb`-Ereignis je Kennung, damit offene ETB-Schirme, die Kopfzahl und der Modulzähler ohne
/// Neuladen nachziehen.
fn etb_eintraege_melden(state: &AppState, einsatz_id: i64, etb_eintrag_ids: &[i64]) {
    for &etb_id in etb_eintrag_ids {
        state.live.publiziere(einsatz_id, etb_id);
    }
}

/// Der Frist-PUT hat bewusst kein Lesegate (eine abgelaufene Frist soll reaktiv verlängert
/// werden können). Seine Antwort darf an einem für diese Person gesperrten Einsatz deshalb
/// nicht mehr zeigen als die Archivakte (LFH-23): Einsatzort samt Koordinate, meldende Stelle,
/// Sachverhalt und der Einsatzleiter (LLH-1168, design.md D3) fallen weg. Maßgeblich ist der
/// Stand NACH der Änderung — wer die Frist in die Zukunft verlegt, liest den Einsatz danach
/// wieder regulär.
fn ohne_kopf_pii_wenn_gesperrt(
    mut anzeige: EinsatzAnzeige,
    einsatz: &crate::einsatz::Einsatz,
    benutzer: &crate::auth::Benutzer,
    rolle: Option<EinsatzRolle>,
    rechte: &crate::einsatz::recht::Rechte,
) -> EinsatzAnzeige {
    let lesbar = crate::einsatz::berechtigung::darf_lesen(
        benutzer,
        einsatz.org_id,
        einsatz.status.as_str(),
        einsatz.abgeschlossen_at.as_deref(),
        einsatz.retention_bis.as_deref(),
        einsatz.geloescht_at.as_deref(),
        rolle,
        rechte,
        chrono::Utc::now(),
    );
    if !lesbar {
        anzeige.einsatzort = None;
        anzeige.einsatzort_lat = None;
        anzeige.einsatzort_lon = None;
        anzeige.meldende_stelle = None;
        anzeige.sachverhalt = None;
        anzeige.einsatzleiter = None;
    }
    anzeige
}

#[derive(Debug, Deserialize)]
pub struct EinstellungenUpdate {
    pub standard_modul: Option<String>,
    pub basemap_modus: Option<String>,
    pub karten_zoom_start: Option<f64>,
    /// JSON-Objekt {nina,dwd,pegelonline,kritis}; wird als Text gespeichert.
    pub fachebenen_sichtbar: Option<serde_json::Value>,
    // Anzeige-Konventionen (LFH-136); None/leer = projektweiter Default.
    pub zeitzone: Option<String>,
    pub zeitdarstellung: Option<String>,
    pub einheiten: Option<String>,
    pub koordinatenformat: Option<String>,
    /// Kennung der PZC-Liste (`GET /api/pzc-lists`); `null` = die der Organisation, sonst die
    /// Vorgabe. Unbekannt → 400.
    #[serde(default)]
    pub pzc_liste: Option<String>,
    // Verhalten & Automatik (LFH-133). Präfixe display-only; Startwerte/Fristen 1-basiert.
    pub etb_nummer_praefix: Option<String>,
    pub etb_nummer_start: Option<i64>,
    pub meldung_nummer_praefix: Option<String>,
    pub meldung_nummer_start: Option<i64>,
    pub auftrag_nummer_praefix: Option<String>,
    pub auftrag_nummer_start: Option<i64>,
    pub meldung_bestaetigung_frist_min: Option<i64>,
    pub auftrag_quittierung_frist_min: Option<i64>,
    pub rueckmeldung_frist_min: Option<i64>,
    /// Schwelle „wartet lange“ im Bereitstellungsraum (LLH-2277); 1–10080 min oder null.
    #[serde(default)]
    pub br_wartezeit_schwelle_min: Option<i64>,
    /// Auto-ETB-Dual-Publish: `false` schaltet ab (gespeichert als 0), `true`/fehlend = an.
    pub auto_etb_eintraege: Option<bool>,
    /// Aufbewahrungs-Dauer-Politik in Tagen (LFH-135); `null`/0 hebt sie auf bzw. ist
    /// ungültig (1..=3650). Greift erst beim Abschluss.
    pub retention_dauer_tage: Option<i64>,
}

/// GET /api/incidents/{id}/settings — Einsatz-Einstellungen (LFH-131).
/// Lesezugriff gemäß DSGVO-Lese-Policy; existiert keine Zeile → Defaults.
pub async fn einstellungen_laden(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff,
) -> Result<Json<EinstellungenMitOrgDefaults>, AppError> {
    let id = ctx.einsatz.id;
    let gespeichert = einstellungen::laden_oder_default(&state.pool, id).await?;
    let (etb_fr, meldung_fr, auftrag_fr) = freeze_flags(&state.pool, id).await?;
    let org_defaults =
        crate::org::einstellungen::laden_oder_default(&state.pool, ctx.einsatz.org_id)
            .await?
            .anzeige_hinweis();
    Ok(Json(EinstellungenMitOrgDefaults {
        einstellungen: gespeichert.anzeige_mit_freeze(etb_fr, meldung_fr, auftrag_fr),
        org_defaults,
    }))
}

/// Antwort-Shape von `einstellungen_laden`: rohe Einsatz-Override-Werte (geflacht)
/// plus org-weite Defaults als eingebettetes Objekt (ohne Audit-Felder).
#[derive(Debug, Serialize, ToSchema)]
pub struct EinstellungenMitOrgDefaults {
    #[serde(flatten)]
    einstellungen: einstellungen::EinstellungenAnzeige,
    org_defaults: crate::org::einstellungen::OrgEinstellungenHinweis,
}

/// Ermittelt die Freeze-Flags je Nummernkreis (LFH-133) aus der Daten-Existenz.
async fn freeze_flags(
    pool: &sqlx::SqlitePool,
    einsatz_id: i64,
) -> Result<(bool, bool, bool), AppError> {
    Ok((
        einstellungen::etb_nummer_vergeben(pool, einsatz_id).await?,
        einstellungen::meldung_nummer_vergeben(pool, einsatz_id).await?,
        einstellungen::auftrag_nummer_vergeben(pool, einsatz_id).await?,
    ))
}

/// PUT /api/incidents/{id}/settings — Einstellungen setzen (Vollersatz).
/// Gate: Einsatz-Schreibrecht ODER System-Admin, plus aktiver Einsatz (Freeze → 409).
pub async fn einstellungen_setzen(
    State(state): State<AppState>,
    ctx: EinsatzVerwaltungszugriff,
    JsonBody(req): JsonBody<EinstellungenUpdate>,
) -> Result<Json<einstellungen::EinstellungenAnzeige>, AppError> {
    let id = ctx.einsatz.id;

    let standard_modul = bereinige(req.standard_modul);
    let basemap_modus = bereinige(req.basemap_modus);
    if let Some(m) = basemap_modus.as_deref() {
        if !einstellungen::ist_gueltiger_basemap_modus(m) {
            return Err(AppError::Validation("Ungültiger basemap_modus".into()));
        }
    }
    if let Some(z) = req.karten_zoom_start {
        if !(0.0..=28.0).contains(&z) {
            return Err(AppError::Validation(
                "karten_zoom_start muss zwischen 0 und 28 liegen".into(),
            ));
        }
    }
    // Fachebenen-JSON: muss Objekt sein; als kompakter String gespeichert.
    let fachebenen = match &req.fachebenen_sichtbar {
        Some(v) if v.is_object() => Some(v.to_string()),
        Some(serde_json::Value::Null) | None => None,
        Some(_) => {
            return Err(AppError::Validation(
                "fachebenen_sichtbar muss ein Objekt sein".into(),
            ))
        }
    };

    // Anzeige-Konventionen (LFH-136): bereinigen + Whitelist (Fehler ⇒ 400).
    let zeitzone = bereinige(req.zeitzone);
    if let Some(z) = zeitzone.as_deref() {
        if !einstellungen::ist_gueltige_zeitzone(z) {
            return Err(AppError::Validation("Ungültige zeitzone".into()));
        }
    }
    let zeitdarstellung = bereinige(req.zeitdarstellung);
    if let Some(f) = zeitdarstellung.as_deref() {
        if !einstellungen::ist_gueltige_zeitdarstellung(f) {
            return Err(AppError::Validation("Ungültige zeitdarstellung".into()));
        }
    }
    let einheiten = bereinige(req.einheiten);
    if let Some(e) = einheiten.as_deref() {
        if !einstellungen::ist_gueltiges_einheiten_system(e) {
            return Err(AppError::Validation("Ungültiges einheiten-System".into()));
        }
    }
    let koordinatenformat = bereinige(req.koordinatenformat);
    if let Some(k) = koordinatenformat.as_deref() {
        if !einstellungen::ist_gueltiges_koordinatenformat(k) {
            return Err(AppError::Validation("Ungültiges koordinatenformat".into()));
        }
    }
    let pzc_liste = bereinige(req.pzc_liste);
    if let Some(k) = pzc_liste.as_deref() {
        if !crate::person::pzc::ist_gueltige_pzc_liste(k) {
            return Err(AppError::Validation("Unbekannte pzc_liste".into()));
        }
    }

    // Verhalten & Automatik (LFH-133) — Präfixe bereinigen + validieren (400).
    let etb_nummer_praefix = bereinige(req.etb_nummer_praefix);
    let meldung_nummer_praefix = bereinige(req.meldung_nummer_praefix);
    let auftrag_nummer_praefix = bereinige(req.auftrag_nummer_praefix);
    for p in [
        &etb_nummer_praefix,
        &meldung_nummer_praefix,
        &auftrag_nummer_praefix,
    ] {
        if let Some(v) = p.as_deref() {
            if !einstellungen::ist_gueltiges_nummer_praefix(v) {
                return Err(AppError::Validation(
                    "Ungültiges Nummern-Präfix (max. 8 Zeichen, nur A-Z a-z 0-9 - _ / Leerzeichen)"
                        .into(),
                ));
            }
        }
    }
    // Startwerte validieren (400).
    for s in [
        req.etb_nummer_start,
        req.meldung_nummer_start,
        req.auftrag_nummer_start,
    ] {
        if let Some(v) = s {
            if !einstellungen::ist_gueltiger_startwert(v) {
                return Err(AppError::Validation(
                    "Startwert muss zwischen 1 und 999999 liegen".into(),
                ));
            }
        }
    }
    // Default-Fristen validieren (400).
    for f in [
        req.meldung_bestaetigung_frist_min,
        req.auftrag_quittierung_frist_min,
        req.rueckmeldung_frist_min,
        req.br_wartezeit_schwelle_min,
    ] {
        if let Some(v) = f {
            if !einstellungen::ist_gueltige_frist_min(v) {
                return Err(AppError::Validation(
                    "Frist muss zwischen 1 und 10080 Minuten liegen".into(),
                ));
            }
        }
    }
    // Aufbewahrungs-Dauer validieren (400): nur ein gesetzter Wert wird geprüft;
    // None (= keine Politik) ist zulässig und hebt eine bestehende Dauer auf.
    if let Some(v) = req.retention_dauer_tage {
        if !einstellungen::ist_gueltige_retention_dauer(v) {
            return Err(AppError::Validation(
                "Aufbewahrungs-Dauer muss zwischen 1 und 3650 Tagen liegen".into(),
            ));
        }
    }

    // Freeze-Guard (409): sobald ein Nummernkreis eine Nummer vergeben hat, sind Präfix+Startwert
    // read-only. XOR gegen Bestand (vgl. patch-xor): ein unveränderter Vollersatz-PUT darf sich
    // NICHT selbst aussperren — nur eine tatsächliche Wertänderung wird abgelehnt.
    let bestand = einstellungen::laden_oder_default(&state.pool, id).await?;
    let (etb_fr, meldung_fr, auftrag_fr) = freeze_flags(&state.pool, id).await?;
    let geaendert =
        |alt_p: &Option<String>, neu_p: &Option<String>, alt_s: Option<i64>, neu_s: Option<i64>| {
            alt_p.as_deref() != neu_p.as_deref() || alt_s != neu_s
        };
    if etb_fr
        && geaendert(
            &bestand.etb_nummer_praefix,
            &etb_nummer_praefix,
            bestand.etb_nummer_start,
            req.etb_nummer_start,
        )
    {
        return Err(AppError::Conflict(
            "ETB-Nummernkreis ist eingefroren (erste Nummer bereits vergeben)".into(),
        ));
    }
    if meldung_fr
        && geaendert(
            &bestand.meldung_nummer_praefix,
            &meldung_nummer_praefix,
            bestand.meldung_nummer_start,
            req.meldung_nummer_start,
        )
    {
        return Err(AppError::Conflict(
            "Meldungs-Nummernkreis ist eingefroren (erste Nummer bereits vergeben)".into(),
        ));
    }
    if auftrag_fr
        && geaendert(
            &bestand.auftrag_nummer_praefix,
            &auftrag_nummer_praefix,
            bestand.auftrag_nummer_start,
            req.auftrag_nummer_start,
        )
    {
        return Err(AppError::Conflict(
            "Auftrags-Nummernkreis ist eingefroren (erste Nummer bereits vergeben)".into(),
        ));
    }

    let gespeichert = einstellungen::speichern(
        &state.pool,
        id,
        ctx.benutzer.id,
        einstellungen::EinstellungenDaten {
            standard_modul: standard_modul.as_deref(),
            basemap_modus: basemap_modus.as_deref(),
            karten_zoom_start: req.karten_zoom_start,
            fachebenen_sichtbar: fachebenen.as_deref(),
            zeitzone: zeitzone.as_deref(),
            zeitdarstellung: zeitdarstellung.as_deref(),
            einheiten: einheiten.as_deref(),
            koordinatenformat: koordinatenformat.as_deref(),
            pzc_liste: pzc_liste.as_deref(),
            etb_nummer_praefix: etb_nummer_praefix.as_deref(),
            etb_nummer_start: req.etb_nummer_start,
            meldung_nummer_praefix: meldung_nummer_praefix.as_deref(),
            meldung_nummer_start: req.meldung_nummer_start,
            auftrag_nummer_praefix: auftrag_nummer_praefix.as_deref(),
            auftrag_nummer_start: req.auftrag_nummer_start,
            meldung_bestaetigung_frist_min: req.meldung_bestaetigung_frist_min,
            auftrag_quittierung_frist_min: req.auftrag_quittierung_frist_min,
            rueckmeldung_frist_min: req.rueckmeldung_frist_min,
            br_wartezeit_schwelle_min: req.br_wartezeit_schwelle_min,
            // bool → 0/1; None bleibt None (= Default an).
            auto_etb_eintraege: req.auto_etb_eintraege.map(i64::from),
            retention_dauer_tage: req.retention_dauer_tage,
        },
    )
    .await?;
    // Freeze-Flags nach dem Speichern unverändert (Daten-Existenz ändert sich durch ein PUT nicht).
    Ok(Json(
        gespeichert.anzeige_mit_freeze(etb_fr, meldung_fr, auftrag_fr),
    ))
}

/// GET /api/incidents/{id}/module-overrides — alle Modul-Overrides eines Einsatzes
/// (LFH-132), als Map `modul_key → Override`. Lesezugriff gemäß DSGVO-Lese-Policy;
/// existieren keine Overrides, ist die Map leer (= der Einsatz erbt alles). `sichtbar: null` =
/// kein eigener Wert (LLH-1179); den wirksamen Wert liefert `…/module-access`.
pub async fn modul_overrides_laden(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff,
) -> Result<Json<HashMap<String, modul_override::EinsatzModulOverride>>, AppError> {
    let id = ctx.einsatz.id;
    Ok(Json(modul_override::laden_alle(&state.pool, id).await?))
}

/// GET /api/incidents/{id}/module-defaults — die Modul-Vorgaben (Rolle, Sichtbarkeit) der
/// Organisation des Einsatzes (LLH-1183), in der Form von `GET /api/org-module-settings`.
/// Damit sieht der Editor „Module“ die Herkunft auch bei einer Einsatzleitung ohne Org-Rolle.
///
/// Gate (design.md D2 der Change `archive/2026-10-13-g145w6op-modul-vorgaben-einsatzleitung`):
/// Lesezugriff und dazu Mitgliedschaft im Einsatz oder Zugehörigkeit zu seiner Organisation. Bis
/// LLH-2353 (ADR-0136) ließ der Lesezugriff allein jeden System-Admin über die Org-Grenze; die
/// Prüfung bleibt als eigene Grenze der Vorgaben stehen.
pub async fn load_modul_vorgaben(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff,
) -> Result<Json<HashMap<String, OrgModulEinstellung>>, AppError> {
    if ctx.rolle.is_none() && ctx.benutzer.org_id != ctx.einsatz.org_id {
        return Err(AppError::Forbidden);
    }
    let vorgaben = org_modul_einstellung::laden_alle(&state.pool, ctx.einsatz.org_id).await?;
    Ok(Json(
        vorgaben
            .into_iter()
            .map(|(key, vorgabe)| (key, vorgabe.into()))
            .collect(),
    ))
}

/// GET /api/incidents/{id}/module-access — die effektive Freigabe jedes Moduls für den
/// anfragenden Benutzer (LFH-669), als Map `modul_key → { sichtbar, zugriff }`.
///
/// `EinsatzLesezugriff<OhneModul>`: Org-Floor + Lesezugriff, **kein** Modul-Gate. `zugriff`
/// ist dieselbe Auswertung wie das Modul-Gate jedes Listen-Endpunkts
/// ([`crate::einsatz::berechtigung::modul_freigabe`]) — der Client übernimmt sie, statt die
/// Regel ohne die Org-Defaults nachzubauen.
pub async fn modul_freigaben_laden(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff,
) -> Result<Json<HashMap<&'static str, crate::einsatz::berechtigung::ModulFreigabe>>, AppError> {
    let mut freigaben = crate::einsatz::berechtigung::modul_freigaben(
        &state.pool,
        ctx.einsatz.id,
        ctx.einsatz.org_id,
        &ctx.benutzer,
        ctx.modul_person(),
    )
    .await?;
    crate::geraet::verenge_freigaben(ctx.geraet.as_ref(), &mut freigaben);
    Ok(Json(freigaben))
}

#[derive(Debug, Deserialize)]
pub struct ModulOverrideUpdate {
    /// Eigener Wert des Einsatzes; `null` oder fehlend = erbt (Organisation ?? sichtbar, LLH-1179).
    #[serde(default)]
    pub sichtbar: Option<bool>,
    /// 'admin' | 'fuehrungskraft' | 'einsatzfuehrung' | null (= frei); Spec `modul-freigabe`.
    pub benoetigte_rolle: Option<String>,
}

/// PUT /api/incidents/{id}/module-overrides/{modul_key} — Sichtbarkeit + benötigte
/// Rolle eines Moduls überschreiben (LFH-132); `sichtbar: null` = erbt (LLH-1179). Gate: `incident:modules` (LLH-2282) ODER System-Admin der
/// Einsatz-Org (fremde Org → 403, LFH-995), plus aktiver Einsatz (Freeze → 409). Unbekannter Modul-Key → 400. Nicht-ausblendbare
/// Module (einsatzdaten, einsatz-einstellungen) lassen sich nicht verstecken
/// (Selbst-Aussperr-Schutz) → 400. Ungültige `benoetigte_rolle` → 400.
pub async fn modul_override_setzen(
    State(state): State<AppState>,
    ctx: EinsatzKontext,
    PfadParam((_eid, modul_key)): PfadParam<(i64, String)>,
    JsonBody(req): JsonBody<ModulOverrideUpdate>,
) -> Result<Json<modul_override::EinsatzModulOverride>, AppError> {
    let id = ctx.einsatz.id;
    // Administrativ: `incident:modules` (LLH-2282; mitgeliefert nur die Einsatzleitung) oder
    // System-Admin der Einsatz-Org — derselbe Org-Schnitt wie am Frist-PUT (LFH-995). Der
    // Extractor-Floor hält den Admin einer fremden Org schon auf (ADR-0136); der Schnitt steht
    // hier für das Schreibrecht.
    ctx.fordere_recht_oder_admin(EinsatzRecht::Modules)?;
    ctx.fordere_aktiv()?; // Freeze bei Abschluss

    if !modul::ist_gueltiger_modul_key(&modul_key) {
        return Err(AppError::Validation("Unbekannter Modul-Key".into()));
    }
    // Selbst-Aussperr-Schutz: nicht-ausblendbare Module dürfen weder versteckt noch
    // rollen-beschränkt werden (beide Dimensionen, sonst Aussperrung aus den
    // Einstellungen möglich).
    let benoetigte_rolle = bereinige(req.benoetigte_rolle);
    if !modul::ist_ausblendbar(&modul_key)
        && (req.sichtbar == Some(false) || benoetigte_rolle.is_some())
    {
        return Err(AppError::Validation(
            "Dieses Modul kann nicht ausgeblendet oder rollen-beschränkt werden".into(),
        ));
    }
    if let Some(r) = benoetigte_rolle.as_deref() {
        if !modul::ist_gueltige_benoetigte_rolle(r) {
            return Err(AppError::Validation("Ungültige benoetigte_rolle".into()));
        }
    }

    let gespeichert = modul_override::setzen(
        &state.pool,
        id,
        &modul_key,
        req.sichtbar,
        benoetigte_rolle.as_deref(),
        ctx.benutzer.id,
    )
    .await?;
    Ok(Json(gespeichert))
}

#[derive(Debug, Deserialize)]
pub struct MitgliedRolle {
    /// Mitgelieferte Rolle: 'einsatzleitung' | 'fuehrungspersonal' | 'mitarbeit' | 'beobachter'.
    /// Pflicht, wenn `rolle_id` fehlt.
    #[serde(default)]
    pub einsatz_rolle: Option<String>,
    /// Eigene Einsatzrolle der Org des Einsatzes (LLH-2282); hat Vorrang vor `einsatz_rolle`.
    /// Eine fremde oder unbekannte Rolle ist 404.
    #[serde(default)]
    pub rolle_id: Option<i64>,
    #[serde(default, deserialize_with = "support::deserialize_optional_field")]
    pub fuehrungsstelle: Option<Option<String>>,
    /// Katalogcode der Führungsstelle (LFH-549); tri-state wie `fuehrungsstelle`.
    #[serde(default, deserialize_with = "support::deserialize_optional_field")]
    pub fuehrungsfunktion: Option<Option<String>>,
}

/// GET /api/incidents/{id}/members — Mitgliederliste; gemäß DSGVO-Lese-Policy.
pub async fn mitglieder(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff,
) -> Result<Json<Vec<MitgliedAnzeige>>, AppError> {
    let id = ctx.einsatz.id;
    Ok(Json(repo::mitglieder(&state.pool, id).await?))
}

/// GET /api/incidents/{id}/members/selection — die Personen, die die Einsatzleitung aufnehmen
/// kann (LFH-1141, Spec `einsatz-zugriff`). Dieselbe Tür wie [`mitglied_setzen`]: wer die Liste
/// sieht, kann aus ihr aufnehmen, auch ohne Systemrolle; die Benutzerverwaltung bleibt admin-only.
/// Gekoppelte Geräte erreichen die Route nicht (Positivliste in `crates/lifeline-fuehrung/src/geraet/mod.rs`).
pub async fn mitglied_auswahl(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<ZugriffVerwalten>,
) -> Result<Json<Vec<MitgliedAuswahl>>, AppError> {
    Ok(Json(
        repo::mitglied_auswahl(&state.pool, ctx.einsatz.id).await?,
    ))
}

/// GET /api/incidents/{id}/members/lead-candidates — die Personen, die im Notweg Einsatzleitung
/// werden können (LLH-2283, D8): aktive Personen der Einsatz-Org, die es noch nicht sind, auch die
/// anfragende. Dieselbe Tür wie [`einsatzleitung_bestimmen`] (Gate `EinsatzNotwegzugriff`).
pub async fn einsatzleitung_kandidaten(
    State(state): State<AppState>,
    ctx: EinsatzNotwegzugriff,
) -> Result<Json<Vec<MitgliedAuswahl>>, AppError> {
    Ok(Json(
        repo::einsatzleitung_kandidaten(&state.pool, ctx.einsatz.id).await?,
    ))
}

/// GET /api/incidents/member-selection — die Personen, die sich beim Anlegen gleich aufnehmen
/// lassen (LLH-1820): aktive Personen der eigenen Org ohne die anfragende Person, nur Kennung und
/// Anzeigename. Dieselbe Tür wie [`anlegen`] (`darf_einsatz_anlegen`).
pub async fn mitglied_auswahl_anlage(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
) -> Result<Json<Vec<MitgliedAuswahl>>, AppError> {
    if !benutzer.darf_einsatz_anlegen() {
        return Err(AppError::Forbidden);
    }
    Ok(Json(
        repo::mitglied_auswahl_fuer_anlage(&state.pool, benutzer.org_id, benutzer.id).await?,
    ))
}

/// PUT /api/incidents/{id}/members/{benutzer_id} — Mitglied hinzufügen oder
/// dessen Rolle ändern, mitgeliefert (`einsatz_rolle`) oder eigen (`rolle_id`, LLH-2282). Nur mit
/// `incident:members`, nur bei aktivem Einsatz. Die letzte Person, die den Zugriff verwaltet, lässt
/// sich nicht herabstufen (409, Entwurf §6).
pub async fn mitglied_setzen(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<ZugriffVerwalten>,
    PfadParam((_eid, ziel_id)): PfadParam<(i64, i64)>,
    JsonBody(req): JsonBody<MitgliedRolle>,
) -> Result<Json<Vec<MitgliedAnzeige>>, AppError> {
    let id = ctx.einsatz.id;

    // Eine eigene Rolle gehört zur Org des Einsatzes (Org-Isolation); fremd oder unbekannt ist sie
    // aus Sicht dieses Einsatzes nicht da.
    let zuweisung: RollenZuweisung = match req.rolle_id {
        Some(rolle_id) => RollenZuweisung::Eigene(
            crate::einsatzrolle::repo::load(&state.pool, ctx.einsatz.org_id, rolle_id)
                .await?
                .ok_or(AppError::NotFound)?,
        ),
        None => req
            .einsatz_rolle
            .as_deref()
            .and_then(EinsatzRolle::parse)
            .ok_or_else(|| AppError::Validation("Ungültige einsatz_rolle".into()))?
            .into(),
    };
    // Führungsstelle als Katalogwert oder Freitext (LFH-549): Code und Text werden als PAAR
    // gesetzt, sobald eines der beiden Felder im Body steht; fehlen beide, bleibt der Bestand.
    // Explizites null (oder leer) auf beiden leert die Stelle.
    let fuehrungsstelle = if req.fuehrungsstelle.is_some() || req.fuehrungsfunktion.is_some() {
        let s7_aktiv = repo::labelkarte(&state.pool, id).await?.s7_aktiv;
        Some(crate::fuehrung::pruefe_funktion(
            req.fuehrungsfunktion.flatten().as_deref(),
            req.fuehrungsstelle.flatten().as_deref(),
            s7_aktiv,
        )?)
    } else {
        None
    };
    // Eine Führungsfunktion trägt nur die Führung (LLH-2064, Entwurf D2; seit LLH-2282 das Recht
    // `incident:leadership`; `src/AGENTS.md`, Benachrichtigungen). Freitext bleibt jeder Rolle;
    // ein Rollenwechsel ohne Angabe macht die bestehende Funktion im Repo zur Bezeichnung.
    if !zuweisung.traegt_funktion()
        && fuehrungsstelle
            .as_ref()
            .is_some_and(|a| a.funktion.is_some())
    {
        return Err(AppError::UnprocessableEntity(
            match zuweisung {
                RollenZuweisung::Mitgeliefert(_) => {
                    "Mitarbeit und Beobachter tragen keine Führungsfunktion"
                }
                RollenZuweisung::Eigene(_) => "Diese Rolle trägt keine Führungsfunktion",
            }
            .into(),
        ));
    }

    // Ziel-Benutzer muss existieren, zur Organisation DIESES Einsatzes gehören und aktiv
    // sein. Der Org-Bezug gehört schon hierher (F05/LFH-232): der eigentliche Guard sitzt
    // zwar in `repo::setze_rolle`, aber diese Vorabprüfung entscheidet den Statuscode
    // VORHER. Ohne `org_id`-Filter träfe ein org-fremdes, deaktiviertes Konto auf
    // 409 „deaktiviert", ein unbekanntes auf 404 — eine Einsatzleitung (kein Admin!)
    // könnte damit den ID-Raum abklopfen und die Existenz fremder Konten feststellen.
    // Ein Gerätekonto (LFH-892) ist nie Mitglied: es zählt hier als unbekannt.
    let ziel_aktiv: Option<bool> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT b.aktiv FROM benutzer b JOIN einsatz e ON e.id = ? \
         WHERE b.id = ? AND b.org_id = e.org_id AND {} AND {}",
        crate::geraet::repo::OHNE_GERAETEKONTEN,
        crate::instanz::spiegel::OHNE_STELLVERTRETER
    )))
    .bind(id)
    .bind(ziel_id)
    .fetch_optional(&state.pool)
    .await?;
    match ziel_aktiv {
        None => return Err(AppError::NotFound),
        Some(false) => return Err(AppError::Conflict("Benutzer ist deaktiviert".into())),
        Some(true) => {}
    }

    // Die letzte Person mit „Zugriff verwalten“ schützt `setze_mitgliedschaft` in seiner
    // Transaktion (LLH-2198, LLH-2282).
    // Nie mehr Rechte vergeben, als man selbst hat (LLH-2282, ADR-0170); geprüft unter dem
    // Schreib-Lock gegen die frisch gelesene Rolle.
    let aufgenommen = repo::setze_mitgliedschaft_begrenzt(
        &state.pool,
        id,
        ziel_id,
        zuweisung,
        fuehrungsstelle.as_ref(),
        ctx.rechtegrenze(),
    )
    .await?;
    // Die Liste des neuen Mitglieds bekommt den Einsatz, die der übrigen eine neue `meine_*`-Lage;
    // der Kopf auf dem Schirm der betroffenen Person ihr neues Schreibrecht (LFH-854), jeder
    // Leser die neue Mitgliederliste.
    mitglieder_geaendert(&state, id, ziel_id).await;
    // Nur eine neue Mitgliedschaft ist eine Aufnahme (Spec `benachrichtigungen`, „Aufnahme in
    // einen Einsatz“); Rollenwechsel und Wiederholung bleiben still. Org-Art: erreicht die
    // Person auch auf der Einsatzliste (`src/AGENTS.md`, Benachrichtigungen).
    if aufgenommen {
        benachrichtigung::melden(
            &state.pool,
            &state.live,
            Anlass::neu(
                id,
                BenachrichtigungArt::EinsatzAufnahme,
                Bezug::neu(BenachrichtigungBezugTyp::Einsatz, id),
            )
            .von(ctx.benutzer.id)
            .an(Adressat::Nutzer(ziel_id)),
        )
        .await;
    }
    Ok(Json(repo::mitglieder(&state.pool, id).await?))
}

/// DELETE /api/incidents/{id}/members/{benutzer_id} — Mitglied entfernen.
/// Nur mit `incident:members`, nur bei aktivem Einsatz.
/// Die letzte Person, die den Zugriff verwaltet, bleibt (409, LLH-2282, Entwurf §6).
pub async fn mitglied_entfernen(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<ZugriffVerwalten>,
    PfadParam((_eid, ziel_id)): PfadParam<(i64, i64)>,
) -> Result<Json<Vec<MitgliedAnzeige>>, AppError> {
    let id = ctx.einsatz.id;

    // 404 ohne Mitgliedschaft, 409 bei der letzten Person mit „Zugriff verwalten“ (LLH-2282).
    repo::entferne(&state.pool, id, ziel_id).await?;
    // Die entfernte Person ist kein Mitglied mehr, ihre Liste verliert den Einsatz trotzdem;
    // ihr offener Kopf verliert das Schreibrecht (LFH-854).
    mitglieder_geaendert(&state, id, ziel_id).await;
    Ok(Json(repo::mitglieder(&state.pool, id).await?))
}

/// Body von `POST …/appoint-lead` (LLH-2283, D2): der Grund ist Pflicht.
#[derive(Debug, Deserialize)]
pub struct EinsatzleitungBestimmen {
    #[serde(default)]
    pub reason: Option<String>,
}

/// POST /api/incidents/{id}/members/{benutzer_id}/appoint-lead — Notweg (LLH-2198 D3, erweitert
/// durch LLH-2283, `docs/superpowers/specs/2026-12-07-hnjmf5cr-notweg-einsatzleitung-design.md`):
/// System-Admin oder Führungskraft der Einsatz-Org gibt einer Person die mitgelieferte Rolle
/// Einsatzverwaltung (LLH-2282), auch wenn schon jemand den Zugriff verwaltet; die bisherigen
/// bleiben. Grund fehlt, leer oder über [`crate::einsatz::NOTWEG_GRUND_MAX`] → 400; Ziel hat
/// die Rolle schon → 409. Schreibt einen ETB-Systemeintrag mit Grund und einen Eintrag der
/// Admin-Spur; Folgen wie `mitglied_setzen`.
pub async fn einsatzleitung_bestimmen(
    State(state): State<AppState>,
    ctx: EinsatzNotwegzugriff,
    crate::extract::PeerIp(peer_ip): crate::extract::PeerIp,
    PfadParam((_eid, ziel_id)): PfadParam<(i64, i64)>,
    body: Option<JsonBody<EinsatzleitungBestimmen>>,
) -> Result<Json<Vec<MitgliedAnzeige>>, AppError> {
    let id = ctx.einsatz.id;
    let reason = body.and_then(|JsonBody(b)| b.reason);
    let grund = support::pflicht_max(
        reason.as_deref().unwrap_or_default(),
        "Grund",
        crate::einsatz::NOTWEG_GRUND_MAX,
    )?;
    let ergebnis =
        repo::bestimme_einsatzleitung(&state.pool, id, ziel_id, ctx.benutzer.id, &grund).await?;
    // Eine Aktion, die den Zugang ändert: genau ein Eintrag der Admin-Spur nach dem Commit
    // (`src/AGENTS.md`, „Admin-Spur“), mit Grund und Einsatz (D5).
    let benutzername: String = sqlx::query_scalar("SELECT benutzername FROM benutzer WHERE id = ?")
        .bind(ziel_id)
        .fetch_one(&state.pool)
        .await?;
    crate::auth::admin_audit::schreibe(
        &state.pool,
        crate::auth::admin_audit::AdminEintrag {
            aktion: crate::auth::admin_audit::AdminAktion::EinsatzleitungBestimmt,
            akteur: &ctx.benutzer,
            ziel: crate::auth::admin_audit::Ziel::Benutzer {
                id: ziel_id,
                benutzername: &benutzername,
            },
            angaben: Some(crate::auth::admin_audit::ZugangsAngaben {
                grund: Some(grund),
                einsaetze: Some(vec![crate::error::BetroffenerEinsatz {
                    id,
                    name: ctx.einsatz.bezeichnung.clone(),
                }]),
                ..Default::default()
            }),
            peer_ip,
        },
    )
    .await;
    etb_eintraege_melden(&state, id, &[ergebnis.etb_id]);
    mitglieder_geaendert(&state, id, ziel_id).await;
    // Die bisherige Einsatzleitung erfährt vom Notweg (D6), ohne Grund und Namen; wer selbst
    // handelt oder bestimmt wird, bekommt keinen Hinweis.
    for (bisher_id, _) in &ergebnis.bisherige {
        if *bisher_id == ctx.benutzer.id || *bisher_id == ziel_id {
            continue;
        }
        benachrichtigung::melden(
            &state.pool,
            &state.live,
            Anlass::neu(
                id,
                BenachrichtigungArt::EinsatzleitungNotweg,
                Bezug::neu(BenachrichtigungBezugTyp::Einsatz, id),
            )
            .von(ctx.benutzer.id)
            .an(Adressat::Nutzer(*bisher_id)),
        )
        .await;
    }
    if ergebnis.aufgenommen {
        benachrichtigung::melden(
            &state.pool,
            &state.live,
            Anlass::neu(
                id,
                BenachrichtigungArt::EinsatzAufnahme,
                Bezug::neu(BenachrichtigungBezugTyp::Einsatz, id),
            )
            .von(ctx.benutzer.id)
            .an(Adressat::Nutzer(ziel_id)),
        )
        .await;
    }
    Ok(Json(repo::mitglieder(&state.pool, id).await?))
}

/// Trimmt einen optionalen String; leer → `None` (wird als NULL gespeichert).
fn bereinige(feld: Option<String>) -> Option<String> {
    feld.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

/// PATCH-Body der Kopfdaten (LFH-306, Tri-State): jedes Feld optional, absent =
/// unverändert, `null`/`""` = leeren. Ersetzt den früheren Vollersatz-Body
/// `KopfdatenUpdate`, der ersatzlos entfällt — er hatte genau diesen einen Aufrufer
/// (POST /api/incidents nimmt `NeuerEinsatz` und behält dort seine Pflichtfelder).
///
/// **Kein `#[serde(default)]` an den NOT-NULL-Feldern** — `bezeichnung`, `einsatzart` und
/// `begonnen_at` sind `Option<String>` ohne Attribut: absent lässt die Spalte in Ruhe,
/// `""` ist ein 400 (Statuscode-Konvention), und `begonnen_at` springt insbesondere
/// **nicht** auf `now`, wenn es fehlt.
#[derive(Debug, Deserialize)]
pub struct KopfdatenPatch {
    pub bezeichnung: Option<String>,
    #[serde(default, deserialize_with = "support::deserialize_optional_field")]
    pub stichwort: Option<Option<String>>,
    pub einsatzart: Option<String>,
    /// Nur, um das Feld zu ERKENNEN: die Einsatznummer vergibt das System beim Anlegen, sie
    /// ist danach unveränderlich (LFH-617). Mit Wert oder `null` im Body → 400. Das Tri-State
    /// bleibt, damit auch ein `null` nicht als „fehlt“ durchrutscht.
    #[serde(default, deserialize_with = "support::deserialize_optional_field")]
    pub einsatznummer_intern: Option<Option<String>>,
    #[serde(default, deserialize_with = "support::deserialize_optional_field")]
    pub leitstellen_nr: Option<Option<String>>,
    #[serde(default, deserialize_with = "support::deserialize_optional_field")]
    pub einsatzort: Option<Option<String>>,
    #[serde(default, deserialize_with = "support::deserialize_optional_field")]
    pub einsatzort_lat: Option<Option<f64>>,
    #[serde(default, deserialize_with = "support::deserialize_optional_field")]
    pub einsatzort_lon: Option<Option<f64>>,
    #[serde(default, deserialize_with = "support::deserialize_optional_field")]
    pub meldende_stelle: Option<Option<String>>,
    #[serde(default, deserialize_with = "support::deserialize_optional_field")]
    pub sachverhalt: Option<Option<String>>,
    #[serde(default, deserialize_with = "support::deserialize_optional_field")]
    pub anzahl_betroffene_initial: Option<Option<i64>>,
    /// Alarmzeit (ISO-8601/RFC3339 oder SQLite-Format).
    pub begonnen_at: Option<String>,
    /// Nur noch angenommen, um es abzulehnen (LLH-1111, design.md D3): den Termin schreibt das
    /// Modul Lagebesprechung. Ohne das Feld verwürfe serde es still, und ein alter Tab oder die
    /// Schreib-Warteschlange (LFH-705) hielte den Termin für gesetzt.
    #[serde(default, deserialize_with = "support::deserialize_optional_field")]
    pub naechste_lagebesprechung_at: Option<Option<String>>,
    /// Feld-CAS (LLH-1831, Spec `einsatzdaten-bearbeitung`, „Zeile der Kopfdaten mit Altwert
    /// speichern“): je Feld der Wert beim Öffnen; fehlt = kein Vergleich, `null` = leer erwartet.
    pub erwartet: Option<KopfErwartet>,
}

/// Altwerte der Kopfdaten, dreiwertig wie [`KopfdatenPatch`]; die Koordinate nur als Paar.
#[derive(Debug, Default, Deserialize)]
pub struct KopfErwartet {
    pub bezeichnung: Option<String>,
    #[serde(default, deserialize_with = "support::deserialize_optional_field")]
    pub stichwort: Option<Option<String>>,
    pub einsatzart: Option<String>,
    #[serde(default, deserialize_with = "support::deserialize_optional_field")]
    pub leitstellen_nr: Option<Option<String>>,
    #[serde(default, deserialize_with = "support::deserialize_optional_field")]
    pub einsatzort: Option<Option<String>>,
    #[serde(default, deserialize_with = "support::deserialize_optional_field")]
    pub einsatzort_lat: Option<Option<f64>>,
    #[serde(default, deserialize_with = "support::deserialize_optional_field")]
    pub einsatzort_lon: Option<Option<f64>>,
    #[serde(default, deserialize_with = "support::deserialize_optional_field")]
    pub meldende_stelle: Option<Option<String>>,
    #[serde(default, deserialize_with = "support::deserialize_optional_field")]
    pub sachverhalt: Option<Option<String>>,
    #[serde(default, deserialize_with = "support::deserialize_optional_field")]
    pub anzahl_betroffene_initial: Option<Option<i64>>,
    pub begonnen_at: Option<String>,
}

/// PATCH /api/incidents/{id} — Kopf-/Stammdaten als echter Teil-Patch (LFH-306).
/// Gate: Einsatz-Schreibrecht ODER System-Admin, plus aktiver Einsatz (sonst 409).
/// Feld absent = unverändert; `null`/`""` bei den optionalen Feldern = leeren.
pub async fn aktualisieren(
    State(state): State<AppState>,
    ctx: EinsatzVerwaltungszugriff,
    JsonBody(req): JsonBody<KopfdatenPatch>,
) -> Result<Json<EinsatzAnzeige>, AppError> {
    let id = ctx.einsatz.id;

    // 400, nicht stilles Ignorieren: ein alter Client hielte seine Änderung sonst für
    // gespeichert. 400 statt 422 — das Feld ist schon für sich unzulässig (LFH-267).
    if req.einsatznummer_intern.is_some() {
        return Err(AppError::Validation(
            "Die Einsatznummer vergibt das System, sie ist nicht änderbar".into(),
        ));
    }
    if req.naechste_lagebesprechung_at.is_some() {
        return Err(AppError::Validation(
            "Den Termin der nächsten Lagebesprechung setzt das Modul Lagebesprechung".into(),
        ));
    }

    // Die drei Pflichtfelder werden NUR geprüft, wenn sie gesendet wurden — sonst wäre
    // jeder Teil-Patch abgelehnt. Vorhanden-aber-leer bleibt 400 (LFH-305).
    let bezeichnung = match req.bezeichnung {
        Some(b) => {
            let b = pflicht(&b, "Bezeichnung")?;
            Some(b)
        }
        None => None,
    };
    if let Some(art) = &req.einsatzart {
        Einsatzart::parse(art)
            .ok_or_else(|| AppError::Validation("Ungültige Einsatzart".into()))?;
    }
    if let Some(Some(n)) = req.anzahl_betroffene_initial {
        if n < 0 {
            return Err(AppError::Validation(
                "Anzahl Betroffene darf nicht negativ sein".into(),
            ));
        }
    }
    let begonnen_at = match &req.begonnen_at {
        Some(z) => Some(crate::etb::normalisiere_zeit(z)?),
        None => None,
    };

    let stichwort = support::trimme_tri(req.stichwort);
    let leitstellen_nr = support::trimme_tri(req.leitstellen_nr);
    let einsatzort = support::trimme_tri(req.einsatzort);
    if let Some(Some(ort)) = &einsatzort {
        support::hoechstens(ort, "Einsatzort", crate::einsatz::EINSATZORT_MAX)?;
    }
    let meldende_stelle = support::trimme_tri(req.meldende_stelle);
    if let Some(Some(stelle)) = &meldende_stelle {
        support::hoechstens(
            stelle,
            "Meldende Stelle",
            crate::einsatz::MELDENDE_STELLE_MAX,
        )?;
    }
    let sachverhalt = support::trimme_tri(req.sachverhalt);
    // Nach allen Feldprüfungen: ein halbes Paar ist 422 (Zusammenhang), ein Feld für sich 400.
    pruefe_koordinate(req.einsatzort_lat, req.einsatzort_lon)?;

    // Feld-CAS (LLH-1831, design.md D1): Altwert nur mit Änderung desselben Felds, die
    // Koordinate nur als Paar; beides 422. Die Zeit wird wie der Patch normalisiert.
    let erwartet = req.erwartet.unwrap_or_default();
    // Lage je Feld vor den Einzelprüfungen festhalten; die Kombination (422) prüft erst danach,
    // damit ein 400 je Feld vorgeht (`src/AGENTS.md`, Statuscode-Konvention).
    let erwartet_lage: &[crate::feld_cas::FeldLage] = &[
        (
            "bezeichnung",
            erwartet.bezeichnung.is_some(),
            bezeichnung.is_some(),
        ),
        (
            "stichwort",
            erwartet.stichwort.is_some(),
            stichwort.is_some(),
        ),
        (
            "einsatzart",
            erwartet.einsatzart.is_some(),
            req.einsatzart.is_some(),
        ),
        (
            "leitstellen_nr",
            erwartet.leitstellen_nr.is_some(),
            leitstellen_nr.is_some(),
        ),
        (
            "einsatzort",
            erwartet.einsatzort.is_some(),
            einsatzort.is_some(),
        ),
        (
            "einsatzort_lat",
            erwartet.einsatzort_lat.is_some(),
            req.einsatzort_lat.is_some(),
        ),
        (
            "einsatzort_lon",
            erwartet.einsatzort_lon.is_some(),
            req.einsatzort_lon.is_some(),
        ),
        (
            "meldende_stelle",
            erwartet.meldende_stelle.is_some(),
            meldende_stelle.is_some(),
        ),
        (
            "sachverhalt",
            erwartet.sachverhalt.is_some(),
            sachverhalt.is_some(),
        ),
        (
            "anzahl_betroffene_initial",
            erwartet.anzahl_betroffene_initial.is_some(),
            req.anzahl_betroffene_initial.is_some(),
        ),
        (
            "begonnen_at",
            erwartet.begonnen_at.is_some(),
            begonnen_at.is_some(),
        ),
    ];
    let erwartet_begonnen = match &erwartet.begonnen_at {
        Some(z) => Some(crate::etb::normalisiere_zeit(z)?),
        None => None,
    };
    let erwartet_texte = [
        support::trimme_tri(erwartet.stichwort),
        support::trimme_tri(erwartet.leitstellen_nr),
        support::trimme_tri(erwartet.einsatzort),
        support::trimme_tri(erwartet.meldende_stelle),
        support::trimme_tri(erwartet.sachverhalt),
    ];
    crate::feld_cas::pruefe_felder(
        erwartet_lage,
        &[(
            "einsatzort_lat",
            "einsatzort_lon",
            "erwartet trägt die Koordinate nur als Paar (einsatzort_lat und einsatzort_lon)",
        )],
    )?;
    let altwerte = {
        use crate::feld_cas::ExpectedValue::{Integer, Real, Text};
        let mut w = crate::feld_cas::ExpectedValues::new();
        fn text(v: &Option<Option<String>>) -> Option<crate::feld_cas::ExpectedValue<'_>> {
            v.as_ref()
                .map(|v| crate::feld_cas::ExpectedValue::Text(v.as_deref()))
        }
        w.push(
            "bezeichnung",
            erwartet
                .bezeichnung
                .as_deref()
                .map(|b| Text(Some(b.trim()))),
        );
        w.push("stichwort", text(&erwartet_texte[0]));
        w.push(
            "einsatzart",
            erwartet.einsatzart.as_deref().map(|a| Text(Some(a))),
        );
        w.push("leitstellen_nr", text(&erwartet_texte[1]));
        w.push("einsatzort", text(&erwartet_texte[2]));
        w.push("einsatzort_lat", erwartet.einsatzort_lat.map(Real));
        w.push("einsatzort_lon", erwartet.einsatzort_lon.map(Real));
        w.push("meldende_stelle", text(&erwartet_texte[3]));
        w.push("sachverhalt", text(&erwartet_texte[4]));
        w.push(
            "anzahl_betroffene_initial",
            erwartet.anzahl_betroffene_initial.map(Integer),
        );
        w.push(
            "begonnen_at",
            erwartet_begonnen.as_deref().map(|z| Text(Some(z))),
        );
        w
    };

    let aktualisiert = repo::patche_kopf(
        &state.pool,
        id,
        repo::KopfPatch {
            bezeichnung: bezeichnung.as_deref(),
            stichwort: stichwort.as_ref().map(|v| v.as_deref()),
            einsatzart: req.einsatzart.as_deref(),
            leitstellen_nr: leitstellen_nr.as_ref().map(|v| v.as_deref()),
            einsatzort: einsatzort.as_ref().map(|v| v.as_deref()),
            einsatzort_lat: req.einsatzort_lat,
            einsatzort_lon: req.einsatzort_lon,
            meldende_stelle: meldende_stelle.as_ref().map(|v| v.as_deref()),
            sachverhalt: sachverhalt.as_ref().map(|v| v.as_deref()),
            anzahl_betroffene_initial: req.anzahl_betroffene_initial,
            begonnen_at: begonnen_at.as_deref(),
        },
        &altwerte,
        Some(ctx.benutzer.id),
    )
    .await?;
    kopf_geaendert(&state, id).await;

    let mut anzeige = kopf_anzeige(&state, &ctx, &aktualisiert).await?;
    anzeige.vermerke = crate::einsatz::feld_vermerk::load(
        &state.pool,
        id,
        crate::einsatz::feld_vermerk::Objekt::Einsatz,
    )
    .await?;
    Ok(Json(anzeige))
}
