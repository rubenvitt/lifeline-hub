use super::einsatz_uhs::sse_uhs;
use crate::app::AppState;
use crate::einsatz::einstellungen::etb_startwert;
use crate::einsatz::kontext::{EinsatzLesezugriff, EinsatzSchreibfreigabe, EinsatzSchreibzugriff};
use crate::einsatz::modul::{Material, Nachforderungen};
use crate::error::AppError;
use crate::extract::JsonBody;
use crate::extract::PfadParam;
use crate::geraet::{stelle, Bindungsart};
use crate::material::bewegung::{self, MaterialMovementKind, MaterialMovementResult};
use crate::material::disposition_repo::{self, AdhocDaten, MaterialPatch};
pub(crate) use crate::material::live::sse_material;
use crate::material::ort::{self, MaterialOrt, OrtPatch};
use crate::material::{
    EinsatzMaterialAnzeige, MaterialArt, MaterialEntlassungAntwort, MaterialEntlassungVorzustand,
    MaterialPatchAntwort, MaterialRuecknahmeAntwort, MaterialStatus, MaterialStatusRuecknahmeBeleg,
    ADHOC_TEXT_MAX, BEMERKUNG_MAX,
};
use crate::routes::support::{
    deserialize_optional_field, merke_client_id, optional_max, optional_max_tri, parse_client_id,
    parse_flag, pflicht_max, trimme_tri, zeile_mit_client_id, KraftTabelle,
};
use axum::extract::{Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::Json;
use serde::Deserialize;

/// Live-Ereignis des Orts eines Postens (LLH-1224, Spec `material-modell`, „Ortswechsel live“):
/// `material` erreicht die Leser von Einheit, Fahrzeug, UHS und Bereitstellungsraum ohne
/// Materialrecht nicht (LLH-1182); sie laden über das Ereignis ihres Orts nach.
pub(super) fn sse_ort(state: &AppState, einsatz_id: i64, ort: MaterialOrt) {
    match ort {
        MaterialOrt::Einheit(id) => super::einsatz_einheit::sse_einheit(state, einsatz_id, id),
        MaterialOrt::Fahrzeug(id) => super::einsatz_fahrzeug::sse_fahrzeug(state, einsatz_id, id),
        MaterialOrt::Uhs(id) => sse_uhs(state, einsatz_id, id),
        MaterialOrt::Bereitstellungsraum(id) => {
            super::einsatz_bereitstellungsraum::sse_br(state, einsatz_id, id)
        }
    }
}

/// Nach einem Ortswechsel: alter und neuer Ort melden.
fn sse_ortswechsel(state: &AppState, einsatz_id: i64, wechsel: ort::OrtWechsel) {
    if wechsel.is_changed() {
        for o in [wechsel.vorher, wechsel.nachher].into_iter().flatten() {
            sse_ort(state, einsatz_id, o);
        }
    }
}

/// Art aus dem Body: unbekannt → 400 (Statuscode-Konvention, unbekannter Enum-Wert).
fn parse_art(art: Option<&str>) -> Result<Option<MaterialArt>, AppError> {
    art.map(|a| MaterialArt::parse(a).ok_or_else(|| AppError::Validation("Unbekannte Art".into())))
        .transpose()
}

#[derive(Debug, Deserialize)]
pub struct ListeParams {
    /// `1` = statt des aktiven das aus dem Einsatz genommene Material (LLH-1079, Nachweis).
    #[serde(default)]
    entlassene: Option<String>,
}

/// GET /api/incidents/{id}/material — aktives Material (aufgelöst), mit `?entlassene=1` das aus
/// dem Einsatz genommene (Spec `kraefte-entlassung`). Storniertes liefert keine der beiden. Nur
/// Lesezugriff.
pub async fn liste(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Material>,
    Query(params): Query<ListeParams>,
) -> Result<Json<Vec<EinsatzMaterialAnzeige>>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let aktiv = ctx.einsatz.ist_aktiv();
    let mut liste = if parse_flag(params.entlassene.as_deref(), "entlassene")? {
        disposition_repo::list_entlassene(&state.pool, einsatz_id, aktiv).await?
    } else {
        disposition_repo::list(&state.pool, einsatz_id, aktiv).await?
    };
    // Stellenbindung (LLH-1252, LLH-2536): ein Gerät liest nur das Material seiner eigenen
    // Stelle, über deren Art (UHS bzw. Bereitstellungsraum); jedes andere Gerät keins
    // (`frontend/src/geraet/AGENTS.md`, „Stellenbindung je Art“, „Material im Feld“).
    if let Some(geraet) = ctx.geraet.as_ref() {
        liste.retain(|em| ort::geraet_sieht_ort(Some(geraet), em.ort()));
        crate::material::limit_bestandsdoppel_to_rows(&mut liste);
    }
    Ok(Json(liste))
}

#[derive(Debug, Deserialize)]
pub struct AdhocBody {
    pub bezeichnung: String,
    pub kategorie: Option<String>,
    pub bestandsnummer: Option<String>,
    pub traegerorganisation: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct DisponierenBody {
    pub material_id: Option<i64>,
    pub adhoc: Option<AdhocBody>,
    pub menge: Option<i64>,
    /// Nur Ad-hoc (LLH-1224, design.md D1): fehlt = Vorgabe aus der Menge; neben `material_id`
    /// 422, die Art kommt dann aus dem Stamm.
    pub art: Option<String>,
    /// Ort beim Disponieren, höchstens eines der vier Felder (design.md D7).
    pub einheit_id: Option<i64>,
    pub einsatz_fahrzeug_id: Option<i64>,
    pub uhs_id: Option<i64>,
    pub br_id: Option<i64>,
    /// Übernahme aus einer eingetroffenen Nachforderung (LLH-1226, design.md D1): der Posten
    /// verweist auf sie, der ETB-Eintrag nennt sie.
    pub nachforderung_id: Option<i64>,
    /// Weiterer Posten aus einer Nachforderung, die schon einen trägt (design.md D3); fehlt =
    /// `false`, dann ist ein vorhandener Posten 409.
    pub ergaenzen: Option<bool>,
    /// Idempotenzschlüssel (LLH-2695): Steht im Einsatz schon ein Posten unter ihm, legt der
    /// zweite Versuch nichts an und liefert ihn im jetzigen Stand.
    pub client_id: Option<String>,
}

/// POST /api/incidents/{id}/material — Stamm-Material disponieren ODER Ad-hoc anlegen, optional
/// gleich an einen Ort (LLH-1224) und als Übernahme aus einer Nachforderung (LLH-1226).
/// Schreibberechtigt + aktiver Einsatz. Schreibt EINEN ETB-Eintrag (Menge, Ort, Herkunft).
/// Reihenfolge: 400 (Feld) → 422 (Kombination: `ergaenzen` ohne Bezug, zwei Orte, Art am Stamm) →
/// 403 (Bezug ohne Freigabe der Nachforderungen) → in der Transaktion 404/422/409 (Nachforderung:
/// fremd, nicht eingetroffen, schon übernommen) und 404/409/422 (Stamm, Gerät mit Menge über 1,
/// Ziel). Mit `client_id` wiederholbar (LLH-2695): Steht der Posten schon, antwortet die
/// Wiederholung vor allen Prüfungen in der Transaktion 201 mit ihm, ohne ETB und Live-Meldung.
pub async fn disponieren(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Material>,
    JsonBody(body): JsonBody<DisponierenBody>,
) -> Result<(StatusCode, Json<EinsatzMaterialAnzeige>), AppError> {
    let einsatz_id = ctx.einsatz.id;
    let menge = body.menge.unwrap_or(1);
    if menge < 1 {
        return Err(AppError::Validation("Menge muss mindestens 1 sein".into()));
    }
    let art = parse_art(body.art.as_deref())?;
    let client_id = parse_client_id(body.client_id.as_deref())?;

    // Vor der Tx: XOR Stamm/Ad-hoc bestimmen + Ad-hoc-Felder validieren/trimmen (Reinheits-
    // Kontrakt: Validierung + Body-Konsum vor der Tx). Die Owned-Holder überleben die
    // write_retry!-Closure, die je Versuch `AdhocDaten` (Copy) aus dem `Ziel`-Enum kopiert.
    enum Ziel<'a> {
        Stamm(i64),
        Adhoc(AdhocDaten<'a>),
    }
    let bezeichnung_owned;
    let kategorie_owned;
    let bestandsnummer_owned;
    let traeger_owned;
    let ziel = match (body.material_id, body.adhoc) {
        (Some(material_id), None) => Ziel::Stamm(material_id),
        (None, Some(adhoc)) => {
            // Grenzen (LLH-1093, `src/AGENTS.md`, „Eingabegrenzen“): 400 vor der Transaktion.
            bezeichnung_owned = pflicht_max(&adhoc.bezeichnung, "Bezeichnung", ADHOC_TEXT_MAX)?;
            kategorie_owned = optional_max(adhoc.kategorie, "Kategorie", ADHOC_TEXT_MAX)?;
            bestandsnummer_owned =
                optional_max(adhoc.bestandsnummer, "Bestandsnummer", ADHOC_TEXT_MAX)?;
            traeger_owned = optional_max(
                adhoc.traegerorganisation,
                "Trägerorganisation",
                ADHOC_TEXT_MAX,
            )?;
            Ziel::Adhoc(AdhocDaten {
                bezeichnung: &bezeichnung_owned,
                kategorie: kategorie_owned.as_deref(),
                bestandsnummer: bestandsnummer_owned.as_deref(),
                traegerorganisation: traeger_owned.as_deref(),
            })
        }
        _ => {
            return Err(AppError::Validation(
                "Entweder material_id (Stamm) oder adhoc angeben, nicht beides".into(),
            ))
        }
    };
    // Nach allen 400: die Feld-Kombinationen (422).
    let ergaenzen = body.ergaenzen.unwrap_or(false);
    if ergaenzen && body.nachforderung_id.is_none() {
        return Err(AppError::UnprocessableEntity(
            "Ergänzen nur mit Nachforderung".into(),
        ));
    }
    let ort_patch = OrtPatch {
        einheit_id: body.einheit_id.map(Some),
        einsatz_fahrzeug_id: body.einsatz_fahrzeug_id.map(Some),
        uhs_id: body.uhs_id.map(Some),
        br_id: body.br_id.map(Some),
    };
    ort_patch.validate()?;
    let ort_ziel = ort_patch.ziel(None).flatten();
    if art.is_some() && matches!(ziel, Ziel::Stamm(_)) {
        return Err(AppError::UnprocessableEntity(
            "Die Art kommt aus dem Stamm".into(),
        ));
    }
    // Ein Bezug liest die Nachforderung: erst die Freigabe ihres Moduls (403), sonst verriete
    // 404 gegen 201 ihre Existenz (design.md D1, wie `routes/verpflegung.rs`).
    let nachforderung_id = body.nachforderung_id;
    if nachforderung_id.is_some() {
        // Leseweg: der Bezug liest die Nachforderung.
        ctx.fordere_zielmodul::<Nachforderungen>(&state.pool)
            .await?;
    }

    // F06/LFH-244 Tier-A: Domänen-Write + System-ETB-Eintrag atomar in EINER Tx
    // (BEGIN IMMEDIATE + Retry). Der In-Tx-Reload liefert die frische Anzeige (bei Stamm-
    // Material stammt die Bezeichnung erst aus dem Snapshot des INSERT) für ETB-Text UND
    // Response. SSE erst nach dem Commit.
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let (anzeige, etb_id) = crate::write_retry!(&state.pool, |conn| {
        if let Some(cid) = client_id.as_deref() {
            if let Some(id) =
                zeile_mit_client_id(conn, KraftTabelle::Material, einsatz_id, cid).await?
            {
                let anzeige = disposition_repo::load_anzeige_tx(conn, einsatz_id, id, true).await?;
                return Ok((anzeige, None));
            }
        }
        // Status und Übernahmen der Nachforderung erst hier: sie kippen sonst zwischen Prüfung
        // und Schreiben (design.md D2).
        let herkunft = match nachforderung_id {
            Some(nid) => Some(
                crate::nachforderung::repo::check_uebernahme_tx(conn, einsatz_id, nid, ergaenzen)
                    .await?,
            ),
            None => None,
        };
        let em_id = match &ziel {
            Ziel::Stamm(material_id) => {
                disposition_repo::disponiere_stamm_tx(
                    conn,
                    einsatz_id,
                    ctx.einsatz.org_id,
                    *material_id,
                    menge,
                    ctx.benutzer.id,
                    nachforderung_id,
                )
                .await?
            }
            Ziel::Adhoc(daten) => {
                disposition_repo::disponiere_adhoc_tx(
                    conn,
                    einsatz_id,
                    *daten,
                    art,
                    menge,
                    ctx.benutzer.id,
                    nachforderung_id,
                )
                .await?
            }
        };
        // Der Ort über den einen Schreibweg (design.md D9), mit der Prüfung des Ziels (D8).
        let ort_text = match ort_ziel {
            Some(o) => {
                ort::set_ort_tx(conn, einsatz_id, em_id, Some(o)).await?;
                Some(ort::ort_text_tx(conn, einsatz_id, Some(o)).await?)
            }
            None => None,
        };
        merke_client_id(conn, KraftTabelle::Material, em_id, client_id.as_deref()).await?;
        let anzeige = disposition_repo::load_anzeige_tx(conn, einsatz_id, em_id, true).await?;
        let text = crate::material::etb_text_disponiert(
            &anzeige.bezeichnung,
            anzeige.menge,
            ort_text.as_deref(),
        );
        let text = match &herkunft {
            Some(bezeichnung) => crate::material::etb_text_aus_nachforderung(&text, bezeichnung),
            None => text,
        };
        let etb_id =
            crate::etb::system_audit_tx(conn, einsatz_id, ctx.benutzer.id, startwert, &text)
                .await?;
        Ok((anzeige, Some(etb_id)))
    })?;
    let Some(etb_id) = etb_id else {
        return Ok((StatusCode::CREATED, Json(anzeige)));
    };
    super::etb_verteilen(&state, einsatz_id, [etb_id]);
    sse_material(&state, einsatz_id, anzeige.id);
    if let Some(o) = anzeige.ort() {
        sse_ort(&state, einsatz_id, o);
    }
    notify_nachforderung(&state, &anzeige);
    Ok((StatusCode::CREATED, Json(anzeige)))
}

/// Material im Dialog „Eintreffen“ einer Nachforderung (LLH-2296, Entwurf Variante A): Art, Menge
/// und Ort wie bei „Als Material übernehmen“ (LLH-1226), höchstens ein Ort.
#[derive(Debug, Default, Deserialize)]
pub struct EintreffenMaterialBody {
    pub art: Option<String>,
    pub menge: Option<i64>,
    pub einheit_id: Option<i64>,
    pub einsatz_fahrzeug_id: Option<i64>,
    pub uhs_id: Option<i64>,
    pub br_id: Option<i64>,
}

/// Geprüfte Angaben von [`EintreffenMaterialBody`]: 400 (Menge, Art), 422 (zwei Orte).
#[derive(Debug, Clone, Copy)]
pub(crate) struct EintreffenMaterial {
    art: Option<MaterialArt>,
    menge: i64,
    ort: Option<MaterialOrt>,
}

impl EintreffenMaterialBody {
    pub(crate) fn pruefen(&self) -> Result<EintreffenMaterial, AppError> {
        let menge = self.menge.unwrap_or(1);
        if menge < 1 {
            return Err(AppError::Validation("Menge muss mindestens 1 sein".into()));
        }
        let art = parse_art(self.art.as_deref())?;
        let ort_patch = OrtPatch {
            einheit_id: self.einheit_id.map(Some),
            einsatz_fahrzeug_id: self.einsatz_fahrzeug_id.map(Some),
            uhs_id: self.uhs_id.map(Some),
            br_id: self.br_id.map(Some),
        };
        ort_patch.validate()?;
        Ok(EintreffenMaterial {
            art,
            menge,
            ort: ort_patch.ziel(None).flatten(),
        })
    }
}

/// Legt in der Transaktion des Aufrufers den Ad-hoc-Posten einer eingetroffenen Nachforderung an
/// (LLH-2296): Bezeichnung = Art der Nachforderung, Verweis auf sie, der Ort über den einen
/// Schreibweg. Prüft wie die Übernahme (`check_uebernahme_tx`: eingetroffen, noch kein Posten).
/// Schreibt KEINEN ETB-Eintrag; liefert den Posten und den Satz „Material «…» (×…) disponiert,
/// Ort …“ für den einen Eintrag des Aufrufers.
pub(crate) async fn eintreffen_material_tx(
    conn: &mut sqlx::SqliteConnection,
    einsatz_id: i64,
    benutzer_id: i64,
    nachforderung_id: i64,
    bezeichnung: &str,
    m: EintreffenMaterial,
) -> Result<(EinsatzMaterialAnzeige, String), AppError> {
    crate::nachforderung::repo::check_uebernahme_tx(conn, einsatz_id, nachforderung_id, false)
        .await?;
    let bezeichnung = pflicht_max(bezeichnung, "Bezeichnung", ADHOC_TEXT_MAX)?;
    let em_id = disposition_repo::disponiere_adhoc_tx(
        conn,
        einsatz_id,
        AdhocDaten {
            bezeichnung: &bezeichnung,
            kategorie: None,
            bestandsnummer: None,
            traegerorganisation: None,
        },
        m.art,
        m.menge,
        benutzer_id,
        Some(nachforderung_id),
    )
    .await?;
    let ort_text = match m.ort {
        Some(o) => {
            ort::set_ort_tx(conn, einsatz_id, em_id, Some(o)).await?;
            Some(ort::ort_text_tx(conn, einsatz_id, Some(o)).await?)
        }
        None => None,
    };
    let anzeige = disposition_repo::load_anzeige_tx(conn, einsatz_id, em_id, true).await?;
    let text = crate::material::etb_text_disponiert(
        &anzeige.bezeichnung,
        anzeige.menge,
        ort_text.as_deref(),
    );
    Ok((anzeige, text))
}

/// Live nach dem Commit eines Postens aus dem Dialog „Eintreffen“ (LLH-2296): Posten und Ort.
pub(crate) fn notify_eintreffen_material(state: &AppState, anzeige: &EinsatzMaterialAnzeige) {
    sse_material(state, anzeige.einsatz_id, anzeige.id);
    if let Some(o) = anzeige.ort() {
        sse_ort(state, anzeige.einsatz_id, o);
    }
}

/// Die Karte einer Nachforderung zeigt ihre Posten (LLH-1226, design.md D7): `nachforderung`
/// folgt, wenn ein verknüpfter Posten entsteht oder seine Zählung sich ändert (Übernahme,
/// Aufteilen, Stornieren, Reaktivieren). Mengen, Status und Orte liest die Karte aus der
/// Material-Query, die auf `material` hört.
fn notify_nachforderung(state: &AppState, posten: &EinsatzMaterialAnzeige) {
    if posten.nachforderung_id.is_some() {
        super::nachforderung::sse(state, posten.einsatz_id);
    }
}

/// Abfrage des Rückgängig nach dem Lösen (LLH-1924, Spec `material-am-ort`): `nur_wenn_frei=1`
/// lehnt mit 409 ab, wenn der Posten inzwischen an einem anderen Ort liegt.
#[derive(Debug, Default, Deserialize)]
pub struct NurWennFreiParams {
    nur_wenn_frei: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct DispoPatchBody {
    pub menge: Option<i64>,
    /// Ausgegebene Menge eines Verbrauchsguts als neuer Gesamtwert (LLH-1224, design.md D4).
    pub ausgegeben: Option<i64>,
    pub status: Option<String>,
    /// Art der Zeile (LLH-1224, design.md D10); `null` → 400 (eine Zeile hat immer eine Art).
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub art: Option<Option<String>>,
    /// Tri-State (F12-c/LFH-266): fehlend = unverändert, `null`/`""` = leeren, Wert = setzen.
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub bemerkung: Option<Option<String>>,
    /// Der eine Ort (LLH-1224, design.md D7), je Feld Tri-State: fehlt = unverändert, Wert =
    /// dorthin (der bisherige Ort geht), `null` = von diesem Ort lösen. Mehr als ein Wert → 422.
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub einheit_id: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub einsatz_fahrzeug_id: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub uhs_id: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub br_id: Option<Option<i64>>,
    /// Ad-hoc-Angaben (LLH-1093, design.md D6), symmetrisch zum Ad-hoc-Body; an einem
    /// Stamm-Posten 422. `bezeichnung` ist Pflicht: `null` oder leer → 400.
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub bezeichnung: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub kategorie: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub bestandsnummer: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub traegerorganisation: Option<Option<String>>,
    /// Feld-CAS (LLH-1945, Spec `formularseiten`, „Einzelangabe prüft auf zwischenzeitliche
    /// Änderung“): je Angabe der Wert beim Öffnen; fehlt = kein Vergleich, `null` = leer erwartet.
    pub erwartet: Option<DispoErwartet>,
}

/// Altwerte des Postens, dreiwertig wie [`DispoPatchBody`]. Der Ort ist EINE Angabe und wird als
/// Ganzes verglichen (alle vier Spalten, fehlend = leer): ein Wechsel nennt im Patch nur das neue
/// Ziel, gesehen hat die Oberfläche den ganzen Ort. Der Status wird mit einem Antippen gesetzt und
/// vergleicht deshalb den gesehenen. Menge, Ausgabe und Art tragen keinen: sie gehen über Dialoge
/// und Handlungen mit eigenem ETB-Eintrag, nicht über eine Einzelangabe.
#[derive(Debug, Default, Deserialize)]
pub struct DispoErwartet {
    pub status: Option<String>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub bemerkung: Option<Option<String>>,
    pub ort: Option<OrtErwartet>,
    pub bezeichnung: Option<String>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub kategorie: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub bestandsnummer: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub traegerorganisation: Option<Option<String>>,
}

/// Der Ort beim Öffnen: die vier Spalten des einen Orts (höchstens eine gesetzt).
#[derive(Debug, Default, Deserialize)]
pub struct OrtErwartet {
    #[serde(default)]
    pub einheit_id: Option<i64>,
    #[serde(default)]
    pub einsatz_fahrzeug_id: Option<i64>,
    #[serde(default)]
    pub uhs_id: Option<i64>,
    #[serde(default)]
    pub br_id: Option<i64>,
}

impl OrtErwartet {
    /// Liegt der Posten noch, wo er gesehen wurde?
    fn matches(&self, posten: &EinsatzMaterialAnzeige) -> bool {
        self.einheit_id == posten.einheit_id
            && self.einsatz_fahrzeug_id == posten.einsatz_fahrzeug_id
            && self.uhs_id == posten.uhs_id
            && self.br_id == posten.br_id
    }
}

/// PATCH /api/incidents/{id}/material/{em_id} — Menge, Ausgabe, Status, Art, Bemerkung, der eine
/// Ort und bei Ad-hoc-Posten Bezeichnung, Kategorie, Bestandsnummer und Träger (LLH-1093,
/// LLH-1224). Je geändertem Aspekt ein ETB-Eintrag in der Folge Menge, Ausgabe, Status, Art,
/// Angaben, Ort (design.md D11); eine reine Bemerkung schreibt keinen. Reihenfolge: 400 (Feld) →
/// 422 (zwei Orte) → 404 (Zeile) → 409 (beendet) → 422 (Stamm-Posten, Art/Menge/Ausgabe/Status)
/// → 404/409/422 (Ziel).
pub async fn update(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Material>,
    PfadParam((_eid, em_id)): PfadParam<(i64, i64)>,
    Query(params): Query<NurWennFreiParams>,
    JsonBody(body): JsonBody<DispoPatchBody>,
) -> Result<Json<MaterialPatchAntwort>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let nur_wenn_frei = parse_flag(params.nur_wenn_frei.as_deref(), "nur_wenn_frei")?;
    if let Some(menge) = body.menge {
        if menge < 1 {
            return Err(AppError::Validation("Menge muss mindestens 1 sein".into()));
        }
    }
    if let Some(ausgegeben) = body.ausgegeben {
        if ausgegeben < 0 {
            return Err(AppError::Validation(
                "Ausgabe darf nicht negativ sein".into(),
            ));
        }
    }
    // Status validieren (festes Enum). Ungültig → Validation.
    let status = body
        .status
        .as_deref()
        .map(|s| {
            MaterialStatus::parse(s)
                .ok_or_else(|| AppError::Validation("Unbekannter Status".into()))
        })
        .transpose()?;
    let art = match body.art {
        Some(None) => return Err(AppError::Validation("Art darf nicht leer sein".into())),
        Some(Some(a)) => parse_art(Some(&a))?,
        None => None,
    };

    // Bemerkung ist Tri-State (F12-c/LFH-266): absent = unverändert, `null` oder ""/Whitespace
    // = leeren (Spalte auf NULL), Wert = setzen. Das Trimmen/Leer-Kollabieren passiert hier in
    // der Route, das Repo bleibt dumm.
    let bemerkung = optional_max_tri(body.bemerkung, "Bemerkung", BEMERKUNG_MAX)?;
    let bezeichnung = body
        .bezeichnung
        .map(|b| pflicht_max(b.as_deref().unwrap_or(""), "Bezeichnung", ADHOC_TEXT_MAX))
        .transpose()?;
    let kategorie = optional_max_tri(body.kategorie, "Kategorie", ADHOC_TEXT_MAX)?;
    let bestandsnummer = optional_max_tri(body.bestandsnummer, "Bestandsnummer", ADHOC_TEXT_MAX)?;
    let traeger = optional_max_tri(
        body.traegerorganisation,
        "Trägerorganisation",
        ADHOC_TEXT_MAX,
    )?;
    // Nach allen 400: zwei Orte mit Wert sind eine Feld-Kombination (422), vor der Transaktion.
    let ort_patch = OrtPatch {
        einheit_id: body.einheit_id,
        einsatz_fahrzeug_id: body.einsatz_fahrzeug_id,
        uhs_id: body.uhs_id,
        br_id: body.br_id,
    };
    ort_patch.validate()?;
    // Ein Gerät (LLH-2536) setzt am Posten seiner Stelle nur Status und Bemerkung; Menge, Ausgabe,
    // Art, Angaben und Ort bleiben der Führung (Ausgabe geht über `movements`).
    if ctx.geraet.is_some()
        && (body.menge.is_some()
            || body.ausgegeben.is_some()
            || art.is_some()
            || bezeichnung.is_some()
            || kategorie.is_some()
            || bestandsnummer.is_some()
            || traeger.is_some()
            || !ort_patch.is_empty()
            || nur_wenn_frei)
    {
        return Err(AppError::Forbidden);
    }
    fn tri(w: &Option<Option<String>>) -> Option<Option<&str>> {
        w.as_ref().map(|o| o.as_deref())
    }

    // Feld-CAS (LLH-1945): Altwert nur mit Änderung derselben Angabe (422), nach allen 400 und
    // der Ortskombination; Formen wie der Patch (getrimmt, leer = ohne Angabe).
    let erwartet = body.erwartet.unwrap_or_default();
    crate::feld_cas::pruefe_felder(
        &[
            (
                "bemerkung",
                erwartet.bemerkung.is_some(),
                bemerkung.is_some(),
            ),
            ("ort", erwartet.ort.is_some(), !ort_patch.is_empty()),
            ("status", erwartet.status.is_some(), status.is_some()),
            (
                "bezeichnung",
                erwartet.bezeichnung.is_some(),
                bezeichnung.is_some(),
            ),
            (
                "kategorie",
                erwartet.kategorie.is_some(),
                kategorie.is_some(),
            ),
            (
                "bestandsnummer",
                erwartet.bestandsnummer.is_some(),
                bestandsnummer.is_some(),
            ),
            (
                "traegerorganisation",
                erwartet.traegerorganisation.is_some(),
                traeger.is_some(),
            ),
        ],
        &[],
    )?;
    let erwartet_bemerkung = trimme_tri(erwartet.bemerkung);
    let erwartet_bezeichnung = erwartet.bezeichnung.as_deref().map(str::trim);
    let erwartet_kategorie = trimme_tri(erwartet.kategorie);
    let erwartet_bestandsnummer = trimme_tri(erwartet.bestandsnummer);
    let erwartet_traeger = trimme_tri(erwartet.traegerorganisation);
    let altwerte = {
        use crate::feld_cas::ExpectedValue::{Integer, Text};
        fn text(v: &Option<Option<String>>) -> Option<crate::feld_cas::ExpectedValue<'_>> {
            v.as_ref().map(|v| Text(v.as_deref()))
        }
        let mut w = crate::feld_cas::ExpectedValues::new();
        w.push("bemerkung", text(&erwartet_bemerkung));
        w.push("status", erwartet.status.as_deref().map(|s| Text(Some(s))));
        if let Some(o) = &erwartet.ort {
            w.push("einheit_id", Some(Integer(o.einheit_id)));
            w.push("einsatz_fahrzeug_id", Some(Integer(o.einsatz_fahrzeug_id)));
            w.push("uhs_id", Some(Integer(o.uhs_id)));
            w.push("br_id", Some(Integer(o.br_id)));
        }
        w.push(
            "snap_bezeichnung",
            erwartet_bezeichnung.map(|n| Text(Some(n))),
        );
        w.push("snap_kategorie", text(&erwartet_kategorie));
        w.push("snap_bestandsnummer", text(&erwartet_bestandsnummer));
        w.push("snap_traegerorganisation", text(&erwartet_traeger));
        w
    };

    let jetzt = crate::zeit::jetzt();
    let patch = MaterialPatch {
        menge: body.menge,
        ausgegeben: body.ausgegeben,
        status,
        art,
        bemerkung: tri(&bemerkung),
        ort: ort_patch,
        bezeichnung: bezeichnung.as_deref(),
        kategorie: tri(&kategorie),
        bestandsnummer: tri(&bestandsnummer),
        traegerorganisation: tri(&traeger),
        gesetzt_von: Some(ctx.benutzer.id),
        gesetzt_at: Some(&jetzt),
    };

    // F06/LFH-244 Tier-A: Domänen-Update und die System-ETB-Einträge atomar in EINER Tx (BEGIN
    // IMMEDIATE + Retry). Vor- und Nachzustand liest die Tx selbst; der Reload (`nachher`) liefert
    // die frischen Werte für ETB-Texte UND Response. SSE erst nach dem Commit.
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let (vorher, nachher, etb_ids) = crate::write_retry!(&state.pool, |conn| {
        let vorher = disposition_repo::load_anzeige_tx(conn, einsatz_id, em_id, true).await?;
        // Gerät: nur ein Posten an der eigenen Stelle (fremd 404, LLH-2536).
        ort::fordere_ort_des_geraets(ctx.geraet.as_ref(), vorher.ort())?;
        if nur_wenn_frei {
            // Rückgängig nach dem Lösen (LLH-1924): nur wenn der Posten nicht inzwischen woanders
            // liegt. Ein Patch ohne Ortsziel prüft nichts.
            let aktuell = ort::load_ort_tx(conn, einsatz_id, em_id).await?;
            if let Some(ziel) = patch.ort.ziel(aktuell) {
                ort::require_ort_frei_tx(conn, einsatz_id, em_id, ziel).await?;
            }
        }
        disposition_repo::update_tx(conn, einsatz_id, em_id, patch, &altwerte).await?;
        let nachher = disposition_repo::load_anzeige_tx(conn, einsatz_id, em_id, true).await?;
        let mut texte = Vec::new();
        if vorher.menge != nachher.menge {
            texte.push(format!(
                "Material «{}»: Menge {} → {}",
                nachher.bezeichnung, vorher.menge, nachher.menge
            ));
        }
        if vorher.ausgegeben != nachher.ausgegeben {
            texte.push(crate::material::etb_text_ausgabe(
                &nachher.bezeichnung,
                vorher.ausgegeben,
                nachher.ausgegeben,
                nachher.menge,
            ));
        }
        if vorher.status != nachher.status {
            texte.push(crate::material::etb_text_status_wechsel(
                &nachher.bezeichnung,
                vorher.status,
                nachher.status,
            ));
        }
        if vorher.art != nachher.art {
            texte.push(crate::material::etb_text_art_geaendert(
                &nachher.bezeichnung,
                vorher.art,
                nachher.art,
            ));
        }
        // LLH-1093, design.md D6: ein Eintrag für alle geänderten Ad-hoc-Angaben.
        if let Some(text) = crate::material::etb_text_angaben(&vorher, &nachher) {
            texte.push(text);
        }
        if vorher.ort() != nachher.ort() {
            texte.push(crate::material::etb_text_ort_gewechselt(
                &nachher.bezeichnung,
                nachher.menge,
                &ort::ort_text_tx(conn, einsatz_id, vorher.ort()).await?,
                &ort::ort_text_tx(conn, einsatz_id, nachher.ort()).await?,
            ));
        }
        let mut etb_ids = Vec::new();
        for text in &texte {
            etb_ids.push(
                crate::etb::system_audit_tx(conn, einsatz_id, ctx.benutzer.id, startwert, text)
                    .await?,
            );
        }
        Ok((vorher, nachher, etb_ids))
    })?;
    super::etb_verteilen(&state, einsatz_id, etb_ids);
    sse_material(&state, einsatz_id, em_id);
    notify_orte(&state, einsatz_id, &vorher, &nachher);
    // Beleg für „Rückgängig“ (LLH-1986), nur bei einem echten Wechsel ohne geänderte Menge oder
    // Art (die überholen ihn, `update_tx`).
    let status_ruecknahme = (vorher.status != nachher.status
        && vorher.menge == nachher.menge
        && vorher.art == nachher.art)
        .then(|| MaterialStatusRuecknahmeBeleg {
            vorher_status: Some(vorher.status),
            status: nachher.status,
            gesetzt_at: jetzt.clone(),
        });
    Ok(Json(MaterialPatchAntwort {
        material: nachher,
        status_ruecknahme,
    }))
}

/// POST /api/incidents/{id}/material/{em_id}/status/undo — „Rückgängig“ nach einem
/// Statuswechsel (LLH-1986, Regel `frontend/src/kraefte/AGENTS.md`, „Quittung und Rücknahme eines
/// Statuswechsels“). Body ist der Beleg aus der Antwort des PATCH. Status inzwischen anders →
/// 409 `veraltet`; andere Person, abgelaufene Frist, inzwischen geänderte Menge oder Art → 409 mit
/// Grund. Ein ETB-Eintrag, Live-Meldungen wie beim Wechsel.
pub async fn status_zuruecknehmen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Material>,
    PfadParam((_eid, em_id)): PfadParam<(i64, i64)>,
    JsonBody(beleg): JsonBody<MaterialStatusRuecknahmeBeleg>,
) -> Result<Json<EinsatzMaterialAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let jetzt = crate::zeit::jetzt();
    let (vorher, nachher, etb_id) = crate::write_retry!(&state.pool, |conn| {
        let vorher = disposition_repo::load_anzeige_tx(conn, einsatz_id, em_id, true).await?;
        ort::fordere_ort_des_geraets(ctx.geraet.as_ref(), vorher.ort())?;
        disposition_repo::status_zuruecknehmen_tx(
            conn,
            einsatz_id,
            em_id,
            ctx.benutzer.id,
            &jetzt,
            &beleg,
        )
        .await?;
        let nachher = disposition_repo::load_anzeige_tx(conn, einsatz_id, em_id, true).await?;
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            startwert,
            &crate::material::etb_text_statuswechsel_zurueckgenommen(
                &nachher.bezeichnung,
                nachher.status,
                vorher.status,
            ),
        )
        .await?;
        Ok((vorher, nachher, etb_id))
    })?;
    super::etb_verteilen(&state, einsatz_id, [etb_id]);
    sse_material(&state, einsatz_id, em_id);
    notify_orte(&state, einsatz_id, &vorher, &nachher);
    Ok(Json(nachher))
}

/// Body von `POST …/material/{em_id}/movements` (LLH-2535): eine Menge, nie ein Stand.
#[derive(Debug, Deserialize)]
pub struct MaterialMovementBody {
    /// `issue` (entnehmen) oder `return` (zurücklegen); unbekannt → 400.
    pub kind: String,
    /// Wie viel, ab 1.
    pub quantity: i64,
    /// Idempotenzschlüssel der Offline-Queue: leer = fehlend, über 64 Zeichen = 400.
    #[serde(default)]
    pub client_id: Option<String>,
    /// Zeit am Gerät; fehlt = jetzt, Zukunft über der Toleranz = 400, sonst an jetzt gekappt.
    #[serde(default)]
    pub recorded_at: Option<String>,
}

/// POST /api/incidents/{id}/material/{em_id}/movements — Entnehmen oder Zurücklegen eines
/// Verbrauchsguts (LLH-2535, Entwurf `docs/superpowers/specs/2026-12-08-poya35au-material-im-
/// feld-design.md`). Der Server rechnet `ausgegeben ± quantity` in EINER Transaktion: zwei Plätze
/// am selben Posten addieren sich, keiner überschreibt den anderen. Ein ETB-Eintrag wie beim
/// PATCH („Ausgabe 12 → 15 (Rest 35 von 50)“), Erfasser ist das Konto (am Gerät das Gerät).
///
/// Idempotent über `client_id` wie die Verpflegungsausgabe (LFH-688): Gates im Extractor,
/// Queue-Besitzer, Felder (400), Replay-Lookup, ERST DANN `fordere_aktiv`. Ein Replay derselben
/// Bewegung antwortet 201 mit dem Posten, wie er jetzt steht, und publiziert nichts; eine andere
/// Bewegung unter derselben `client_id` ist 422. Danach 404 (Posten fremd), 409 (beendet, mehr als
/// übrig, mehr zurück als ausgegeben), 422 (Gerät).
pub async fn bewegung_buchen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibfreigabe<Material>,
    headers: HeaderMap,
    PfadParam((_eid, em_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<MaterialMovementBody>,
) -> Result<(StatusCode, Json<MaterialMovementResult>), AppError> {
    let einsatz_id = ctx.einsatz.id;
    crate::routes::support::fordere_offline_queue_benutzer(&headers, &ctx.benutzer)?;
    let kind = MaterialMovementKind::parse(body.kind.trim()).ok_or_else(|| {
        AppError::Validation("Unbekannte Bewegung (erlaubt: issue, return)".into())
    })?;
    if body.quantity < 1 {
        return Err(AppError::Validation("Menge muss mindestens 1 sein".into()));
    }
    let client_id = body
        .client_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned);
    if client_id
        .as_ref()
        .is_some_and(|cid| cid.len() > bewegung::CLIENT_ID_MAX)
    {
        return Err(AppError::Validation(format!(
            "client_id zu lang (max. {} Zeichen)",
            bewegung::CLIENT_ID_MAX
        )));
    }
    let aktiv = ctx.einsatz.ist_aktiv();
    if let Some(cid) = client_id.as_deref() {
        if let Some(gespeichert) = bewegung::load_by_client_id(&state.pool, einsatz_id, cid).await?
        {
            let movement = bewegung::check_replay(gespeichert, em_id, kind, body.quantity)?;
            let material =
                disposition_repo::load_anzeige(&state.pool, einsatz_id, em_id, aktiv).await?;
            return Ok((
                StatusCode::CREATED,
                Json(MaterialMovementResult { movement, material }),
            ));
        }
    }
    ctx.fordere_aktiv()?;
    // Uhrentoleranz einer Offline-Erfassung nach dem Replay (wie `routes/verpflegung.rs`): eine
    // schon gebuchte Bewegung käme sonst beim erneuten Senden mit 400 zurück.
    let erfasst_at =
        crate::routes::support::meldezeitpunkt(body.recorded_at.as_deref(), chrono::Utc::now())?;
    let eingabe = bewegung::BewegungEingabe {
        kind,
        menge: body.quantity,
        erfasst_at: &erfasst_at,
        client_id: client_id.as_deref(),
        gebucht_von: ctx.benutzer.id,
    };
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let (ergebnis, etb_id) = crate::write_retry!(&state.pool, |conn| {
        // Replay zuerst auch in der Transaktion: zwischen Vorab-Lookup und BEGIN IMMEDIATE kann
        // dieselbe Bewegung ein zweites Mal ankommen (Queue und Hand gleichzeitig).
        if let Some(cid) = eingabe.client_id {
            if let Some(gespeichert) =
                bewegung::load_by_client_id(&mut *conn, einsatz_id, cid).await?
            {
                let movement = bewegung::check_replay(gespeichert, em_id, kind, eingabe.menge)?;
                let material =
                    disposition_repo::load_anzeige_tx(conn, einsatz_id, em_id, true).await?;
                return Ok((MaterialMovementResult { movement, material }, None));
            }
        }
        // Gerät: nur ein Posten an der eigenen Stelle (fremd 404, LLH-2536), geprüft in der
        // Transaktion, weil die Führung ihn inzwischen woandershin gelegt haben kann.
        ort::fordere_ort_des_geraets(
            ctx.geraet.as_ref(),
            ort::load_ort_tx(conn, einsatz_id, em_id).await?,
        )?;
        let movement = bewegung::buchen_tx(conn, einsatz_id, em_id, eingabe).await?;
        let material = disposition_repo::load_anzeige_tx(conn, einsatz_id, em_id, true).await?;
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            startwert,
            &crate::material::etb_text_ausgabe(
                &material.bezeichnung,
                movement.issued_before,
                movement.issued_after,
                material.menge,
            ),
        )
        .await?;
        Ok((MaterialMovementResult { movement, material }, Some(etb_id)))
    })?;
    if let Some(etb_id) = etb_id {
        super::etb_verteilen(&state, einsatz_id, [etb_id]);
        sse_material(&state, einsatz_id, em_id);
        // Der Ort bleibt; seine Leser zeigen Ausgabe und Rest (LLH-1182).
        if let Some(o) = ergebnis.material.ort() {
            sse_ort(&state, einsatz_id, o);
        }
    }
    Ok((StatusCode::CREATED, Json(ergebnis)))
}

/// GET /api/incidents/{id}/material/{em_id}/movements — die jüngsten Bewegungen eines Postens
/// („Letzte Buchungen“ der Zählseite am Gerät, LLH-2536), neueste zuerst. Lesezugriff Material;
/// ein Gerät nur für einen Posten an seiner Stelle (fremd 404).
pub async fn bewegungen(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Material>,
    PfadParam((_eid, em_id)): PfadParam<(i64, i64)>,
) -> Result<Json<Vec<bewegung::MaterialMovementEntry>>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let ort_des_postens = {
        let mut conn = state.pool.acquire().await?;
        ort::load_ort_tx(&mut conn, einsatz_id, em_id).await?
    };
    ort::fordere_ort_des_geraets(ctx.geraet.as_ref(), ort_des_postens)?;
    Ok(Json(
        bewegung::list_letzte(&state.pool, einsatz_id, em_id).await?,
    ))
}

/// Nach einer Änderung an einer Zeile die Leser ihres Orts melden (`material` erreicht sie ohne
/// Materialrecht nicht, LLH-1182). Wechselt der Ort, gehen alter und neuer Ort. Sonst die Einheit
/// nur bei dem, was sie zeigt (Bezeichnung, Menge, Ausgabe, Status, Art), die übrigen Orte bei
/// jeder Änderung der Zeile (das UHS-Detail zeigt die ganze Zeile, LFH-892).
fn notify_orte(
    state: &AppState,
    einsatz_id: i64,
    vorher: &EinsatzMaterialAnzeige,
    nachher: &EinsatzMaterialAnzeige,
) {
    let wechsel = ort::OrtWechsel {
        vorher: vorher.ort(),
        nachher: nachher.ort(),
    };
    if wechsel.is_changed() {
        sse_ortswechsel(state, einsatz_id, wechsel);
        return;
    }
    let Some(o) = nachher.ort() else { return };
    let einheit_sieht = vorher.menge != nachher.menge
        || vorher.ausgegeben != nachher.ausgegeben
        || vorher.status != nachher.status
        || vorher.art != nachher.art
        || vorher.bezeichnung != nachher.bezeichnung;
    let zeile = einheit_sieht
        || vorher.bemerkung != nachher.bemerkung
        || vorher.kategorie != nachher.kategorie
        || vorher.bestandsnummer != nachher.bestandsnummer
        || vorher.traegerorganisation != nachher.traegerorganisation;
    let melden = match o {
        MaterialOrt::Einheit(_) => einheit_sieht,
        _ => zeile,
    };
    if melden {
        sse_ort(state, einsatz_id, o);
    }
}

#[derive(Debug, Deserialize)]
pub struct AufteilenBody {
    /// Die abzuteilende Menge: mindestens 1 (sonst 400) und kleiner als die Menge des Postens
    /// (sonst 422).
    pub menge: i64,
    /// Der Ort des abgeteilten Teils (t1hvaqzu, design.md D1), dieselben Tri-State-Felder wie im
    /// PATCH, bezogen auf den Ort der Ausgangszeile: fehlen alle = gleicher Ort, Wert = dorthin,
    /// `null` am aktuellen Ort = ohne Ort. Mehr als ein Wert → 422.
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub einheit_id: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub einsatz_fahrzeug_id: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub uhs_id: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub br_id: Option<Option<i64>>,
    /// Der Ort des Postens, wie er dastand; fehlt = kein Vergleich. Liegt er inzwischen woanders,
    /// 409 `veraltet`, wie am ganzen Posten (`erwartet.ort` im PATCH).
    pub expected: Option<OrtErwartet>,
    /// Idempotenzschlüssel (LLH-2695), an der abgeteilten Zeile: Steht sie schon, teilt der
    /// zweite Versuch nicht noch einmal.
    pub client_id: Option<String>,
}

/// POST /api/incidents/{id}/material/{em_id}/split — einen Posten auf zwei Zeilen aufteilen
/// (LLH-1093, design.md D8): die Ausgangszeile wird um `menge` gemindert, eine neue Zeile mit
/// `menge` übernimmt Angaben, Art, Status, Bemerkung, Ort und Dispositionszeitpunkt und beginnt
/// ohne Ausgabe (LLH-1224 D14). Nennt der Body einen Ort, steht die neue Zeile dort (t1hvaqzu,
/// design.md D1/D2). Ein ETB-Eintrag in derselben Transaktion, bei einem Ortswechsel mit altem und
/// neuem Ort (D3). Reihenfolge: 400 (`menge` < 1) → 422 (zwei Orte) → 404 (Zeile) → 409
/// (`expected`, beendet) → 422 (Gerät, `menge` ab der Menge, über dem Rest) → 404/409/422 (Ziel);
/// jede Ablehnung schreibt nichts. Liefert 201 mit `[Ausgang, neu]`. Mit `client_id`
/// wiederholbar (LLH-2695): Steht die abgeteilte Zeile schon, antwortet die Wiederholung vor
/// allen Prüfungen in der Transaktion 201 mit beiden Zeilen im jetzigen Stand, ohne ETB und
/// Live-Meldung.
pub async fn aufteilen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Material>,
    PfadParam((_eid, em_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<AufteilenBody>,
) -> Result<(StatusCode, Json<Vec<EinsatzMaterialAnzeige>>), AppError> {
    let einsatz_id = ctx.einsatz.id;
    if body.menge < 1 {
        return Err(AppError::Validation(
            "Abzuteilende Menge muss mindestens 1 sein".into(),
        ));
    }
    let ort_patch = OrtPatch {
        einheit_id: body.einheit_id,
        einsatz_fahrzeug_id: body.einsatz_fahrzeug_id,
        uhs_id: body.uhs_id,
        br_id: body.br_id,
    };
    ort_patch.validate()?;
    let client_id = parse_client_id(body.client_id.as_deref())?;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    // F06/LFH-244 Tier-A: Mindern, Anlegen, Ort und System-ETB atomar in EINER Tx; SSE erst nach
    // dem Commit.
    let (ausgang, neu, wechsel, etb_id) = crate::write_retry!(&state.pool, |conn| {
        if let Some(cid) = client_id.as_deref() {
            if let Some(id) =
                zeile_mit_client_id(conn, KraftTabelle::Material, einsatz_id, cid).await?
            {
                let ausgang =
                    disposition_repo::load_anzeige_tx(conn, einsatz_id, em_id, true).await?;
                let neu = disposition_repo::load_anzeige_tx(conn, einsatz_id, id, true).await?;
                return Ok((ausgang, neu, None, None));
            }
        }
        let vorher = disposition_repo::load_anzeige_tx(conn, einsatz_id, em_id, true).await?;
        if body.expected.as_ref().is_some_and(|o| !o.matches(&vorher)) {
            return Err(AppError::Veraltet);
        }
        let (neu_id, wechsel) =
            disposition_repo::teile_auf_tx(conn, einsatz_id, em_id, body.menge, ort_patch).await?;
        merke_client_id(conn, KraftTabelle::Material, neu_id, client_id.as_deref()).await?;
        let ortswechsel = if wechsel.is_changed() {
            Some((
                ort::ort_text_tx(conn, einsatz_id, wechsel.vorher).await?,
                ort::ort_text_tx(conn, einsatz_id, wechsel.nachher).await?,
            ))
        } else {
            None
        };
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            startwert,
            &crate::material::etb_text_aufgeteilt(
                &vorher.bezeichnung,
                vorher.menge,
                body.menge,
                ortswechsel
                    .as_ref()
                    .map(|(alt, neu)| (alt.as_str(), neu.as_str())),
            ),
        )
        .await?;
        let ausgang = disposition_repo::load_anzeige_tx(conn, einsatz_id, em_id, true).await?;
        let neu = disposition_repo::load_anzeige_tx(conn, einsatz_id, neu_id, true).await?;
        Ok((ausgang, neu, Some(wechsel), Some(etb_id)))
    })?;
    let (Some(wechsel), Some(etb_id)) = (wechsel, etb_id) else {
        return Ok((StatusCode::CREATED, Json(vec![ausgang, neu])));
    };
    super::etb_verteilen(&state, einsatz_id, [etb_id]);
    sse_material(&state, einsatz_id, ausgang.id);
    sse_material(&state, einsatz_id, neu.id);
    notify_nachforderung(&state, &ausgang);
    // Der Ort zeigt sein Material als Liste und bekommt eine Zeile dazu (`material` erreicht
    // seine Leser ohne Materialrecht nicht, LLH-1182); wandert der abgeteilte Teil, auch das Ziel
    // (Spec `material-modell`, „Ortswechsel live“).
    if let Some(o) = ausgang.ort() {
        sse_ort(&state, einsatz_id, o);
    }
    if let (true, Some(ziel)) = (wechsel.is_changed(), wechsel.nachher) {
        sse_ort(&state, einsatz_id, ziel);
    }
    Ok((StatusCode::CREATED, Json(vec![ausgang, neu])))
}

/// Body von `POST …/material/{em_id}/pass-on` (LLH-2537).
#[derive(Debug, Deserialize)]
pub struct MaterialHandoverBody {
    /// Wie viel, ab 1; höchstens der Rest.
    pub quantity: i64,
    /// Die Einheit, die das Material bekommt; sie steht im Raum des Postens.
    pub einheit_id: i64,
}

/// POST /api/incidents/{id}/material/{em_id}/pass-on — Material aus einem Bereitstellungsraum an
/// eine Einheit im selben Raum weitergeben (LLH-2537, Entwurf LLH-2298 „Weitergeben am BR“).
/// Fachlich Aufteilen mit Ort = Einheit; die ganze Menge wechselt nur den Ort. Ein ETB-Eintrag wie
/// beim Aufteilen bzw. beim Ortswechsel, Erfasser ist das Konto (am Gerät das Gerät).
///
/// Reihenfolge: 400 (`quantity` < 1) → in der Transaktion 404 (Posten fremd; am Gerät auch ein
/// Posten außerhalb des eigenen Raums) → 422 (Posten an keinem Raum) → 404/409 (Einheit fremd,
/// aufgelöst) → 403 am Gerät bzw. 422 für eine Person (Einheit nicht im Raum) → 409 (beendet, mehr
/// als der Rest) → 422 (Gerät nicht ganz). Liefert 201 mit den geänderten Zeilen: `[im Raum, bei
/// der Einheit]`, bei der ganzen Menge nur `[bei der Einheit]`.
pub async fn weitergeben(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Material>,
    PfadParam((_eid, em_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<MaterialHandoverBody>,
) -> Result<(StatusCode, Json<Vec<EinsatzMaterialAnzeige>>), AppError> {
    use crate::material::weitergabe;
    let einsatz_id = ctx.einsatz.id;
    if body.quantity < 1 {
        return Err(AppError::Validation("Menge muss mindestens 1 sein".into()));
    }
    let geraet = ctx.geraet.as_ref();
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let (ergebnis, etb_id) = crate::write_retry!(&state.pool, |conn| {
        // Quelle: am Gerät nur der eigene Raum, ein fremder Posten ist nicht vorhanden (404).
        let br_id = match weitergabe::raum_des_postens_tx(conn, einsatz_id, em_id).await {
            Err(AppError::UnprocessableEntity(_)) if geraet.is_some() => {
                return Err(AppError::NotFound)
            }
            r => r?,
        };
        stelle::fordere_stelle(geraet, Bindungsart::Bereitstellungsraum, br_id)?;
        // Ziel: eine Einheit im selben Raum; sonst Buchung in eine fremde Stelle (403) am Gerät.
        if !weitergabe::einheit_im_raum_tx(conn, einsatz_id, body.einheit_id, br_id).await? {
            return Err(if geraet.is_some() {
                AppError::Forbidden
            } else {
                AppError::UnprocessableEntity(weitergabe::NICHT_IM_RAUM.into())
            });
        }
        let w = weitergabe::weitergeben_tx(
            conn,
            einsatz_id,
            em_id,
            body.quantity,
            br_id,
            body.einheit_id,
        )
        .await?;
        let raum = ort::ort_text_tx(
            conn,
            einsatz_id,
            Some(MaterialOrt::Bereitstellungsraum(br_id)),
        )
        .await?;
        let einheit = ort::ort_text_tx(
            conn,
            einsatz_id,
            Some(MaterialOrt::Einheit(body.einheit_id)),
        )
        .await?;
        let text = match w.im_raum {
            Some(_) => crate::material::etb_text_aufgeteilt(
                &w.bei_einheit.bezeichnung,
                w.menge_vorher,
                body.quantity,
                Some((&raum, &einheit)),
            ),
            None => crate::material::etb_text_ort_gewechselt(
                &w.bei_einheit.bezeichnung,
                w.menge_vorher,
                &raum,
                &einheit,
            ),
        };
        let etb_id =
            crate::etb::system_audit_tx(conn, einsatz_id, ctx.benutzer.id, startwert, &text)
                .await?;
        Ok((w, etb_id))
    })?;
    super::etb_verteilen(&state, einsatz_id, [etb_id]);
    let mut zeilen = Vec::with_capacity(2);
    if let Some(im_raum) = ergebnis.im_raum {
        sse_material(&state, einsatz_id, im_raum.id);
        notify_nachforderung(&state, &im_raum);
        zeilen.push(im_raum);
    }
    sse_material(&state, einsatz_id, ergebnis.bei_einheit.id);
    sse_ort(
        &state,
        einsatz_id,
        MaterialOrt::Bereitstellungsraum(ergebnis.br_id),
    );
    sse_ort(
        &state,
        einsatz_id,
        MaterialOrt::Einheit(ergebnis.einheit_id),
    );
    zeilen.push(ergebnis.bei_einheit);
    Ok((StatusCode::CREATED, Json(zeilen)))
}

#[derive(Debug, Deserialize)]
pub struct VerknuepfenBody {
    pub nachforderung_id: i64,
    /// Wie bei der Übernahme (LLH-1226 D3): fehlt = `false`, dann ist ein schon übernommener
    /// Posten der Nachforderung 409.
    pub ergaenzen: Option<bool>,
}

/// POST /api/incidents/{id}/material/{em_id}/resource-request — einen vorhandenen Posten nachträglich
/// mit einer eingetroffenen Nachforderung verknüpfen (LLH-1259, design.md D1–D4); der PATCH nimmt
/// `nachforderung_id` bewusst nicht an. Gleiche Prüfungen wie die Übernahme. Reihenfolge: 400
/// (Feld) → 403 (Nachforderungen nicht freigegeben, vor jedem Lesen) → in der Transaktion 404/409
/// (Posten: fremd, beendet, schon mit Bezug) → 404/422/409 (Nachforderung: fremd, nicht
/// eingetroffen, schon übernommen ohne `ergaenzen`). Bezug und genau ein ETB-Eintrag atomar.
/// Liefert den Posten.
pub async fn verknuepfen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Material>,
    PfadParam((_eid, em_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<VerknuepfenBody>,
) -> Result<Json<EinsatzMaterialAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let nachforderung_id = body.nachforderung_id;
    let ergaenzen = body.ergaenzen.unwrap_or(false);
    // Erst die Freigabe (403), sonst verriete 404 gegen 200 die Nachforderung (LLH-1226 D1).
    // Leseweg: der Bezug liest die Nachforderung.
    ctx.fordere_zielmodul::<Nachforderungen>(&state.pool)
        .await?;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let (anzeige, etb_id) = crate::write_retry!(&state.pool, |conn| {
        let posten = disposition_repo::check_verknuepfbar_tx(conn, einsatz_id, em_id).await?;
        let herkunft = crate::nachforderung::repo::check_uebernahme_tx(
            conn,
            einsatz_id,
            nachforderung_id,
            ergaenzen,
        )
        .await?;
        disposition_repo::set_nachforderung_tx(conn, einsatz_id, em_id, nachforderung_id).await?;
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            startwert,
            &crate::material::etb_text_mit_nachforderung_verknuepft(
                &posten.bezeichnung,
                posten.menge,
                &herkunft,
            ),
        )
        .await?;
        let anzeige = disposition_repo::load_anzeige_tx(conn, einsatz_id, em_id, true).await?;
        Ok((anzeige, etb_id))
    })?;
    super::etb_verteilen(&state, einsatz_id, [etb_id]);
    sse_material(&state, einsatz_id, em_id);
    notify_nachforderung(&state, &anzeige);
    Ok(Json(anzeige))
}

/// DELETE /api/incidents/{id}/material/{em_id}/resource-request — eine Fehlzuordnung lösen (LLH-1403,
/// design.md D1–D6, Spec `nachforderung-material`, „Fehlzuordnung lösen“): nur der Bezug geht, der
/// Posten bleibt mit Menge, Ort, Art und Status. Reihenfolge: Gate Material → 403 (Nachforderungen
/// nicht freigegeben, vor jedem Lesen) → in der Transaktion 404 (fremd) / 409 (beendet) / 422 (ohne
/// Bezug). Bezug und genau ein ETB-Eintrag atomar. Danach zählt der Posten nicht mehr als
/// Übernahme; Live `material` und `nachforderung`. Liefert den Posten.
pub async fn loesen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Material>,
    PfadParam((_eid, em_id)): PfadParam<(i64, i64)>,
) -> Result<Json<EinsatzMaterialAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    // Erst die Freigabe (403), sonst verriete 422 gegen 200 den Bezug (wie `verknuepfen`).
    // Leseweg: der Bezug liest die Nachforderung.
    ctx.fordere_zielmodul::<Nachforderungen>(&state.pool)
        .await?;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let (anzeige, etb_id) = crate::write_retry!(&state.pool, |conn| {
        let (posten, _nid, herkunft) =
            disposition_repo::check_loesbar_tx(conn, einsatz_id, em_id).await?;
        disposition_repo::clear_nachforderung_tx(conn, einsatz_id, em_id).await?;
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            startwert,
            &crate::material::etb_text_von_nachforderung_geloest(
                &posten.bezeichnung,
                posten.menge,
                &herkunft,
            ),
        )
        .await?;
        let anzeige = disposition_repo::load_anzeige_tx(conn, einsatz_id, em_id, true).await?;
        Ok((anzeige, etb_id))
    })?;
    super::etb_verteilen(&state, einsatz_id, [etb_id]);
    sse_material(&state, einsatz_id, em_id);
    // Der Posten trägt den Bezug nicht mehr: die Karte zählt neu, die Rücknahme wird möglich.
    super::nachforderung::sse(&state, einsatz_id);
    Ok(Json(anzeige))
}

/// POST /api/incidents/{id}/material/{em_id}/stand-down — aus dem Einsatz nehmen (LLH-1079, Spec
/// `kraefte-entlassung`; die Oberfläche sagt „Aus dem Einsatz nehmen“, LLH-1093 Nr. 3). Die
/// Zeile bleibt, der Ort geht (LLH-1224 D13). Ohne Rückfrage; der Rückweg „Rückgängig“ ist
/// `…/stand-down/undo` mit dem gelieferten Vorzustand (LLH-1923), der Block „Aus dem
/// Einsatz genommen“ nimmt `…/reactivate`. Schreibt ETB-Eintrag; beendetes Material → 409.
/// Liefert das herausgenommene Material und seinen Vorzustand.
pub async fn entlassen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Material>,
    PfadParam((_eid, em_id)): PfadParam<(i64, i64)>,
) -> Result<Json<MaterialEntlassungAntwort>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let jetzt = crate::zeit::jetzt();
    // F06/LFH-244 Tier-A: Bindungen lösen, Endzustand und System-ETB atomar in EINER Tx; SSE erst
    // nach dem Commit.
    let (ergebnis, anzeige, etb_id) = crate::write_retry!(&state.pool, |conn| {
        let vorher = disposition_repo::load_anzeige_tx(conn, einsatz_id, em_id, true).await?;
        let ergebnis =
            disposition_repo::entlassen_tx(conn, einsatz_id, em_id, ctx.benutzer.id, &jetzt)
                .await?;
        // Der Rückweg steht die ganze Frist an der Zeile (LLH-2325), nicht nur im Hinweis.
        crate::entlassung::merke_vorzustand_tx(
            conn,
            crate::entlassung::VorzustandTabelle::Material,
            einsatz_id,
            em_id,
            &ergebnis.vorzustand(&jetzt),
        )
        .await?;
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            startwert,
            &crate::material::etb_text_aus_einsatz_genommen(
                &vorher.bezeichnung,
                vorher.menge,
                ergebnis.einheit.as_ref().map(|(_, name)| name.as_str()),
            ),
        )
        .await?;
        let anzeige = disposition_repo::load_anzeige_tx(conn, einsatz_id, em_id, true).await?;
        Ok((ergebnis, anzeige, etb_id))
    })?;
    super::etb_verteilen(&state, einsatz_id, [etb_id]);
    let vorzustand = ergebnis.vorzustand(&jetzt);
    sse_material(&state, einsatz_id, em_id);
    // Der Ort zeigt das Material; `material` erreicht seine Leser ohne Materialrecht nicht
    // (LLH-1182).
    if let Some(o) = ergebnis.ort {
        sse_ort(&state, einsatz_id, o);
    }
    Ok(Json(MaterialEntlassungAntwort {
        material: anzeige,
        vorzustand,
    }))
}

/// POST /api/incidents/{id}/material/{em_id}/stand-down/undo — „Rückgängig“ nach dem
/// Herausnehmen (LLH-1923, Spec `kraefte-entlassung`, „Herausnahme von Material zurücknehmen“):
/// den Vorzustand hält die Zeile seit dem Herausnehmen (LLH-2325), der Body (Vorzustand aus der
/// Antwort von `…/stand-down`) ist optional und gilt nur ohne gemerkten. Nur die herausnehmende Person, nur
/// dieses Herausnehmen, höchstens zehn Minuten danach, sonst 409; ebenso 409, wenn dasselbe Gerät
/// inzwischen in einer anderen Zeile im Einsatz steht. Mehr als ein Ort im Body → 422. Nimmt der
/// Ort den Posten nicht mehr auf, kommt er ohne Ort zurück, und der Ort steht in `ausgelassen`.
/// Nur das Recht auf Material, wie jeder Ortswechsel (Spec `material-liste`). Ein ETB-Eintrag,
/// Live-Meldungen wie beim Herausnehmen, keine Benachrichtigung.
pub async fn zuruecknehmen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Material>,
    PfadParam((_eid, em_id)): PfadParam<(i64, i64)>,
    body: Option<JsonBody<MaterialEntlassungVorzustand>>,
) -> Result<Json<MaterialRuecknahmeAntwort>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    // Der gemerkte Vorzustand geht vor (LLH-2325); ohne ihn der Body (Hinweis eines Clients vor
    // LLH-2325), ohne beides ein leerer, an dem der Riegel mit 409 ablehnt.
    let vorzustand = crate::entlassung::gemerkter_vorzustand(
        &state.pool,
        crate::entlassung::VorzustandTabelle::Material,
        einsatz_id,
        em_id,
    )
    .await?
    .or(body.map(|JsonBody(v)| v))
    .unwrap_or_default();
    vorzustand.ort()?;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let jetzt = crate::zeit::jetzt();
    let (ergebnis, anzeige, etb_id) = crate::write_retry!(&state.pool, |conn| {
        let ergebnis = disposition_repo::zuruecknehmen_tx(
            conn,
            einsatz_id,
            em_id,
            ctx.benutzer.id,
            &jetzt,
            &vorzustand,
        )
        .await?;
        let anzeige = disposition_repo::load_anzeige_tx(conn, einsatz_id, em_id, true).await?;
        let ort = match ergebnis.ort {
            Some(o) => Some(ort::ort_text_tx(conn, einsatz_id, Some(o)).await?),
            None => None,
        };
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            startwert,
            &crate::material::etb_text_herausnahme_zurueckgenommen(
                &anzeige.bezeichnung,
                anzeige.menge,
                ort.as_deref(),
                &ergebnis.ausgelassen,
            ),
        )
        .await?;
        Ok((ergebnis, anzeige, etb_id))
    })?;
    super::etb_verteilen(&state, einsatz_id, [etb_id]);
    // Live wie beim Herausnehmen: dieselben Leser, nur in der Gegenrichtung.
    sse_material(&state, einsatz_id, em_id);
    if let Some(o) = ergebnis.ort {
        sse_ort(&state, einsatz_id, o);
    }
    Ok(Json(MaterialRuecknahmeAntwort {
        material: anzeige,
        ausgelassen: ergebnis.ausgelassen,
    }))
}

/// POST /api/incidents/{id}/material/{em_id}/annul — Fehldisposition stornieren (LLH-1079,
/// design.md D3): nur ohne Ort (LLH-1224 D13) und in den ersten 15 Minuten, sonst 422 mit dem
/// Grund; beendetes Material → 409. ETB-Eintrag.
pub async fn stornieren(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Material>,
    PfadParam((_eid, em_id)): PfadParam<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let jetzt = crate::zeit::jetzt();
    let (vorher, etb_id) = crate::write_retry!(&state.pool, |conn| {
        disposition_repo::require_aktiv_tx(conn, einsatz_id, em_id).await?;
        let vorher = disposition_repo::load_anzeige_tx(conn, einsatz_id, em_id, true).await?;
        disposition_repo::stornieren_tx(conn, einsatz_id, em_id, ctx.benutzer.id, &jetzt).await?;
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            startwert,
            &crate::material::etb_text_storniert(&vorher.bezeichnung, vorher.menge),
        )
        .await?;
        Ok((vorher, etb_id))
    })?;
    super::etb_verteilen(&state, einsatz_id, [etb_id]);
    sse_material(&state, einsatz_id, em_id);
    // Ein stornierter Posten zählt nicht mehr als Übernahme (LLH-1226, design.md D3).
    notify_nachforderung(&state, &vorher);
    Ok(StatusCode::NO_CONTENT)
}

/// POST /api/incidents/{id}/material/{em_id}/reactivate — herausgenommenes oder storniertes
/// Material erneut disponieren (LLH-1079, design.md D7): Block „Aus dem Einsatz genommen“; das
/// Rückgängig nach dem Herausnehmen nimmt `…/stand-down/undo` (LLH-1923). Aktiv → 409.
/// ETB-Eintrag. Ein stornierter Posten aus einer Nachforderung zählt danach wieder als Übernahme
/// und verlangt wie diese eine eingetroffene Nachforderung (422, LLH-1226); ein schon vorhandener
/// Posten sperrt nicht, das Reaktivieren ist bewusstes Rückgängigmachen des Stornos.
pub async fn reaktivieren(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Material>,
    PfadParam((_eid, em_id)): PfadParam<(i64, i64)>,
) -> Result<Json<EinsatzMaterialAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let (anzeige, etb_id) = crate::write_retry!(&state.pool, |conn| {
        let vorher = disposition_repo::load_anzeige_tx(conn, einsatz_id, em_id, true).await?;
        let storniert = vorher.beendet_als.as_deref()
            == Some(crate::entlassung::BeendetAls::Storniert.as_str());
        if let (true, Some(nid)) = (storniert, vorher.nachforderung_id) {
            crate::nachforderung::repo::check_uebernahme_tx(conn, einsatz_id, nid, true).await?;
        }
        disposition_repo::reaktivieren_tx(
            conn,
            einsatz_id,
            ctx.einsatz.org_id,
            em_id,
            ctx.benutzer.id,
        )
        .await?;
        let anzeige = disposition_repo::load_anzeige_tx(conn, einsatz_id, em_id, true).await?;
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            startwert,
            &crate::material::etb_text_erneut_disponiert(&anzeige.bezeichnung, anzeige.menge),
        )
        .await?;
        Ok((anzeige, etb_id))
    })?;
    super::etb_verteilen(&state, einsatz_id, [etb_id]);
    sse_material(&state, einsatz_id, em_id);
    notify_nachforderung(&state, &anzeige);
    Ok(Json(anzeige))
}
