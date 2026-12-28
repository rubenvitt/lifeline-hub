//! `einheit::repo` über Fach A (LLH-2700, ADR-0204): gibt das Modul aus `lifeline-einsatz` weiter
//! (`pub use`) und ergänzt das Auflösen. Die Fachmodule darüber geben beides unter demselben Pfad
//! weiter.

pub use lifeline_einsatz::einheit::repo::*;

use crate::error::AppError;
use sqlx::{SqliteConnection, SqlitePool};

/// Hält die letzte Besetzung einer Einheit fest, bevor [`aufloesen_tx`] ihre Kräfte löst
/// (LLH-1266, design.md D1): je aktive Person mit Führer-Kennzeichen und Sitz, je aktives
/// Fahrzeug und je aktiver Materialposten mit Menge. Das Kennzeichen
/// `besetzung_festgehalten` setzt `aufloesen_tx` mit dem Endzustand.
pub async fn festhalten_letzte_besetzung_tx(
    conn: &mut SqliteConnection,
    id: i64,
) -> Result<(), AppError> {
    sqlx::query(
        "INSERT INTO einsatz_einheit_letzte_besetzung \
             (einheit_id, art, personal_id, ist_fuehrer, auf_fahrzeug_id) \
         SELECT ?1, 'personal', ep.id, COALESCE(ep.id = e.fuehrer_id, 0), ep.fahrzeug_id \
         FROM einsatz_personal ep JOIN einsatz_einheit e ON e.id = ep.einheit_id \
         WHERE ep.einheit_id = ?1 AND ep.beendet_at IS NULL ORDER BY ep.id",
    )
    .bind(id)
    .execute(&mut *conn)
    .await?;
    sqlx::query(
        "INSERT INTO einsatz_einheit_letzte_besetzung (einheit_id, art, fahrzeug_id) \
         SELECT ?1, 'fahrzeug', id FROM einsatz_fahrzeug \
         WHERE einheit_id = ?1 AND beendet_at IS NULL ORDER BY id",
    )
    .bind(id)
    .execute(&mut *conn)
    .await?;
    sqlx::query(
        "INSERT INTO einsatz_einheit_letzte_besetzung (einheit_id, art, material_id, menge) \
         SELECT ?1, 'material', id, menge FROM einsatz_material \
         WHERE einheit_id = ?1 AND beendet_at IS NULL ORDER BY id",
    )
    .bind(id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Spurprüfungen vor dem echten Löschen einer Einheit, je SQL und Grund ([`find_spur_tx`]).
pub const SPUREN_EINHEIT: &[(&str, &str)] = &[
    (
        "SELECT EXISTS(SELECT 1 FROM einsatz_kraft_zeitachse WHERE einheit_id = ?)",
        "Die Einheit hat eine Zeitachse",
    ),
    (
        "SELECT EXISTS(SELECT 1 FROM einsatz_abloesung \
                       WHERE einheit_id = ?1 OR abloesende_einheit_id = ?1)",
        "Die Einheit steht in der Ablösung",
    ),
    // LLH-1122 (Mig 0212): die Liste der Ablöser (befüllt ab LLH-1132) zählt wie die
    // Einzelplanung `abloesende_einheit_id` oben.
    (
        "SELECT EXISTS(SELECT 1 FROM einsatz_abloesung_abloeser WHERE einheit_id = ?)",
        "Die Einheit ist als Ablösung geplant",
    ),
    // LLH-1319 (Mig 0264): Ziel eines geplanten Besatzungswechsels und die vor einem Vollzug
    // gesicherte Ablöser-Liste zählen wie die Liste selbst.
    (
        "SELECT EXISTS(SELECT 1 FROM einsatz_abloesung_besatzung_plan WHERE einheit_id = ?)",
        "Ein geplanter Besatzungswechsel nennt die Einheit",
    ),
    (
        "SELECT EXISTS(SELECT 1 FROM einsatz_abloesung_planung_vorher WHERE einheit_id = ?)",
        "Die Einheit ist als Ablösung geplant",
    ),
    // LLH-1150 (Mig 0216): eine Besatzung stand beim Besatzungswechsel in der Einheit; seit
    // LLH-1319 (Mig 0264) auch: der Wechsel hat sie dorthin verteilt.
    (
        "SELECT EXISTS(SELECT 1 FROM einsatz_abloesung_besatzung \
                       WHERE einheit_vorher_id = ?1 OR einheit_nachher_id = ?1)",
        "Ein Besatzungswechsel nennt die Einheit",
    ),
    // LLH-1552 (Mig 0277): ein Block des Schichtplans an der Einheit. Die Einheit bleibt
    // aufgelöst stehen, der Block mit dem Befund „verfügbar“.
    (
        "SELECT EXISTS(SELECT 1 FROM einsatz_planschicht WHERE einheit_id = ?)",
        "Der Schichtplan nennt die Einheit",
    ),
    (
        "SELECT EXISTS(SELECT 1 FROM etb_eintrag_einheit WHERE einheit_id = ?)",
        "Einträge im Einsatztagebuch nennen die Einheit",
    ),
    (
        "SELECT EXISTS(SELECT 1 FROM br_belegung WHERE objekt_typ = 'einheit' AND objekt_id = ?)",
        "Die Einheit war in einem Bereitstellungsraum",
    ),
    (
        "SELECT EXISTS(SELECT 1 FROM auftrag_empfaenger WHERE einheit_id = ?)",
        "Die Einheit ist Empfänger eines Auftrags",
    ),
    (
        "SELECT EXISTS(SELECT 1 FROM meldung WHERE einheit_id = ?)",
        "Eine Meldung oder Rückmeldung nennt die Einheit",
    ),
    // LLH-1567 (design.md D3): die Kontakte je Streife zählen im Bericht. Eine stornierte
    // Person ist eine Fehleingabe und keine Spur; ihren Verweis leert `ON DELETE SET NULL`.
    (
        "SELECT EXISTS(SELECT 1 FROM einsatz_person \
                       WHERE versorgende_einheit_id = ? AND storniert_at IS NULL)",
        "Die Einheit hat Patienten versorgt",
    ),
    (
        "SELECT EXISTS(SELECT 1 FROM einsatz_dokument WHERE bezug_einheit_id = ?)",
        "Ein Dokument bezieht sich auf die Einheit",
    ),
    (
        "SELECT EXISTS(SELECT 1 FROM befehl_verteiler WHERE einheit_id = ?1) \
             OR EXISTS(SELECT 1 FROM lagebericht_verteiler WHERE einheit_id = ?1)",
        "Ein Verteiler nennt die Einheit",
    ),
    (
        "SELECT EXISTS(SELECT 1 FROM verpflegung_ausgabe WHERE einheit_id = ?)",
        "Eine Verpflegungsausgabe nennt die Einheit",
    ),
    (
        "SELECT EXISTS(SELECT 1 FROM einsatz_personal WHERE einheit_id = ?)",
        "Der Einheit gehört Personal an",
    ),
    (
        "SELECT EXISTS(SELECT 1 FROM einsatz_fahrzeug WHERE einheit_id = ?)",
        "Der Einheit gehören Fahrzeuge an",
    ),
    (
        "SELECT EXISTS(SELECT 1 FROM einsatz_material WHERE einheit_id = ?)",
        "Der Einheit gehört Material an",
    ),
];

/// Der erste Grund, warum eine Einheit nicht spurlos gelöscht werden darf (design.md D3): eine
/// Zeitachse, eine Schicht der Ablösung, eine ETB-Verknüpfung, eine Belegung eines
/// Bereitstellungsraums, ein Auftrag, eine Meldung, ein versorgter Patient (LLH-1567), ein
/// Dokument, ein Verteiler, eine (auch zurückgenommene) Verpflegungsausgabe an sie (LLH-1055,
/// design.md D9) oder eine (auch beendete) Kraft mit Verweis auf sie. `None` = keine Spur.
pub async fn find_spur_tx(
    conn: &mut SqliteConnection,
    id: i64,
) -> Result<Option<&'static str>, AppError> {
    for &(sql, grund) in SPUREN_EINHEIT {
        let hat: bool = sqlx::query_scalar(sql)
            .bind(id)
            .fetch_one(&mut *conn)
            .await?;
        if hat {
            return Ok(Some(grund));
        }
    }
    Ok(None)
}

/// Wie eine Einheit gehen soll.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Aufloesung {
    /// Auflösen (Normalweg): mit Spur weich, ohne Spur echt gelöscht (Spec
    /// `kraefte-entlassung` „Leere Einheit gelöscht“).
    Aufloesen,
    /// Stornieren einer Fehlanlage: nur ohne Spur, echt gelöscht; mit Spur 422.
    Stornieren,
    /// Teil des Entlassens der ganzen Einheit (LLH-2541, `einheit::entlassung`): wie
    /// [`Self::Aufloesen`], aber nie gelöscht, damit die Rücknahme sie wieder aufnehmen kann. Die
    /// letzte Besetzung hält der Aufrufer fest, bevor er die Kräfte entlässt; aufgelöste
    /// Unter-Einheiten bleiben unter ihr hängen (aktive gibt es dann keine mehr, der Teilbaum geht
    /// von unten nach oben).
    Entlassen,
}

/// Was das Auflösen über die Einheit hinaus berührt hat — für die Live-Ereignisse.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Aufgeloest {
    /// Echt gelöscht (keine Spur) statt weich aufgelöst.
    pub geloescht: bool,
    pub personal: Vec<i64>,
    pub fahrzeuge: Vec<i64>,
    pub material: Vec<i64>,
    /// Unter-Einheiten, die an die Über-Einheit gewandert sind.
    pub kinder: Vec<i64>,
    /// Bereitstellungsraum, aus dem die Einheit ausgetreten ist.
    pub br: Option<i64>,
    /// Laufende Schicht beendet oder ein fremder Verweis auf sie geleert.
    pub abloesung: bool,
    /// Sie ist nirgends mehr als ablösende eingetragen, war es aber.
    pub is_abloeser_entfernt: bool,
    /// Entfallene Planungen als ablösende Einheit (LLH-1131): ETB-Einträge und Hinweise, nach
    /// dem Commit über `routes::abloesung::publish_kopplung`.
    pub abloesung_wirkung: crate::abloesung::hinweis::Wirkung,
    /// Widerrufene Kopplungen von Einheitengeräten (LLH-1579) mit ihrem ETB-Eintrag; der
    /// Aufrufer meldet sie nach dem Commit dem Live-Kanal.
    pub geraete: Vec<GeraetWiderrufen>,
}

/// Eine beim Auflösen widerrufene Kopplung (LLH-1579).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct GeraetWiderrufen {
    pub kopplung_id: i64,
    pub etb_id: i64,
}

/// Löst eine Einheit auf einer offenen Verbindung auf (atomar mit dem System-ETB, LLH-1079,
/// design.md D5): Mitglieder freigeben (`einheit_id = NULL` an Personal, Fahrzeug, Material),
/// Unter-Einheiten an die Über-Einheit hängen (ohne sie werden sie Wurzeln), Sprechgruppen und
/// Skizzenbezüge lösen, laufende Schicht beenden (Grund `aufloesung`, LLH-1128), einen
/// Bereitstellungsraum verlassen. Mit Spur ([`find_spur_tx`]) bleibt die Zeile als aufgelöst stehen und bekommt die
/// Entlassung in die Zeitachse (der Fan-out erreicht niemanden mehr); ohne Spur wird sie gelöscht.
/// Bleibt sie stehen, hält es vor dem Freigeben ihre letzte Besetzung fest (LLH-1266,
/// [`festhalten_letzte_besetzung_tx`]). [`Aufloesung::Stornieren`] lehnt eine Spur mit 422 ab. `NotFound`/`Conflict` wie
/// [`require_aktiv_tx`].
pub async fn aufloesen_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    id: i64,
    benutzer_id: i64,
    jetzt: &str,
    art: Aufloesung,
) -> Result<Aufgeloest, AppError> {
    require_aktiv_tx(conn, einsatz_id, id).await?;
    let spur = find_spur_tx(conn, id).await?;
    if let (Aufloesung::Stornieren, Some(grund)) = (art, spur) {
        return Err(AppError::UnprocessableEntity(format!(
            "{grund}; die Einheit lässt sich nur auflösen"
        )));
    }
    let parent: Option<i64> = sqlx::query_scalar(
        "SELECT ueber_einheit_id FROM einsatz_einheit WHERE id = ? AND einsatz_id = ?",
    )
    .bind(id)
    .bind(einsatz_id)
    .fetch_one(&mut *conn)
    .await?;

    let mut ergebnis = Aufgeloest {
        geloescht: spur.is_none() && art != Aufloesung::Entlassen,
        ..Aufgeloest::default()
    };
    // Gekoppelte Handys der Einheit (LLH-1579) enden mit ihr, wie bei einem Widerruf durch die
    // Einsatzleitung; vor dem Löschen, das die Bindung sonst nur leerte.
    let geraete =
        crate::geraet::repo::widerrufe_an_einheit(conn, einsatz_id, id, benutzer_id).await?;
    if !geraete.is_empty() {
        let name: String = sqlx::query_scalar("SELECT name FROM einsatz_einheit WHERE id = ?")
            .bind(id)
            .fetch_one(&mut *conn)
            .await?;
        let startwert = crate::einsatz::einstellungen::laden_oder_default(&mut *conn, einsatz_id)
            .await?
            .etb_startwert();
        let wie = match art {
            Aufloesung::Aufloesen => "aufgelöst",
            Aufloesung::Stornieren => "storniert",
            Aufloesung::Entlassen => "entlassen",
        };
        for (kopplung_id, anzeigename) in geraete {
            let text =
                format!("Gerät „{anzeigename}“ (Einheit) widerrufen: Einheit «{name}» {wie}.");
            let etb_id =
                crate::etb::system_audit_tx(conn, einsatz_id, benutzer_id, startwert, &text)
                    .await?;
            ergebnis.geraete.push(GeraetWiderrufen {
                kopplung_id,
                etb_id,
            });
        }
    }
    // Vor dem Lösen, nur wenn die Einheit stehen bleibt (LLH-1266, design.md D1); beim Entlassen
    // schon vor dem Entlassen der Kräfte (`einheit::entlassung`).
    if !ergebnis.geloescht && art != Aufloesung::Entlassen {
        festhalten_letzte_besetzung_tx(conn, id).await?;
    }
    for (tabelle, ziel) in [
        ("einsatz_personal", &mut ergebnis.personal),
        ("einsatz_fahrzeug", &mut ergebnis.fahrzeuge),
        ("einsatz_material", &mut ergebnis.material),
    ] {
        *ziel = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "UPDATE {tabelle} SET einheit_id = NULL WHERE einheit_id = ? RETURNING id"
        )))
        .bind(id)
        .fetch_all(&mut *conn)
        .await?;
        ziel.sort_unstable();
    }
    ergebnis.kinder = sqlx::query_scalar(
        "UPDATE einsatz_einheit SET ueber_einheit_id = ? \
         WHERE ueber_einheit_id = ? AND einsatz_id = ? \
           AND (? = 0 OR aufgeloest_at IS NULL) RETURNING id",
    )
    .bind(parent)
    .bind(id)
    .bind(einsatz_id)
    .bind(art == Aufloesung::Entlassen)
    .fetch_all(&mut *conn)
    .await?;
    ergebnis.kinder.sort_unstable();
    // Die Kinder hängen um: ihr Vermerk an der Über-Einheit nennt, wer aufgelöst hat (LLH-1834).
    for kind in &ergebnis.kinder {
        crate::einsatz::feld_vermerk::setze_tx(
            conn,
            einsatz_id,
            crate::einsatz::feld_vermerk::Objekt::Einheit(*kind),
            &["ueber_einheit_id"],
            benutzer_id,
        )
        .await?;
    }
    // Polymorphe Bezüge der Fernmeldeskizze haben keinen FK (LFH-893, design.md D3).
    crate::fernmeldewesen::fernmeldeskizze::vergiss(
        conn,
        einsatz_id,
        crate::fernmeldewesen::fernmeldeskizze::Element::Einheit(id),
    )
    .await?;
    sqlx::query("DELETE FROM einsatz_einheit_sprechgruppe WHERE einheit_id = ?")
        .bind(id)
        .execute(&mut *conn)
        .await?;
    let freigabe =
        crate::abloesung::repo::release_einheit_tx(conn, einsatz_id, id, benutzer_id, jetzt)
            .await?;
    ergebnis.abloesung = freigabe.is_changed;
    ergebnis.is_abloeser_entfernt = freigabe.is_abloeser_entfernt;
    ergebnis.abloesung_wirkung = freigabe.wirkung;
    ergebnis.br = crate::bereitstellungsraum::belegung_repo::austritt_bei_aufloesung_tx(
        conn,
        einsatz_id,
        id,
        benutzer_id,
    )
    .await?;

    if ergebnis.geloescht {
        sqlx::query("DELETE FROM einsatz_einheit WHERE id = ? AND einsatz_id = ?")
            .bind(id)
            .bind(einsatz_id)
            .execute(&mut *conn)
            .await?;
        return Ok(ergebnis);
    }
    // Erst nach dem Lösen der Mitglieder: die Entlassung bleibt an der Einheit (design.md D5).
    crate::zeitachse::repo::schreibe_tx(
        conn,
        einsatz_id,
        benutzer_id,
        crate::zeitachse::repo::Kraft::Einheit(id),
        crate::zeitachse::repo::Neu {
            art: crate::zeitachse::ZeitachseArt::Entlassung,
            zeitpunkt_at: jetzt,
            quelle: crate::zeitachse::ZeitachseQuelle::Disposition,
            notiz: None,
        },
    )
    .await?;
    sqlx::query(
        "UPDATE einsatz_einheit SET aufgeloest_at = ?, aufgeloest_von = ?, fuehrer_id = NULL, \
                besetzung_festgehalten = 1, status_gesetzt_von = NULL, \
                status_gesetzt_at = NULL, status_vorher_id = NULL, status_vorher_seit = NULL, \
                status_ereignis_id = NULL \
         WHERE id = ? AND einsatz_id = ? AND aufgeloest_at IS NULL",
    )
    .bind(jetzt)
    .bind(benutzer_id)
    .bind(id)
    .bind(einsatz_id)
    .execute(&mut *conn)
    .await?;
    Ok(ergebnis)
}

/// Pool-Wrapper mit eigener Transaktion (Auflösen als Normalweg).
pub async fn aufloesen(
    pool: &SqlitePool,
    einsatz_id: i64,
    id: i64,
    benutzer_id: i64,
) -> Result<Aufgeloest, AppError> {
    let mut tx = pool.begin().await?;
    let r = aufloesen_tx(
        &mut tx,
        einsatz_id,
        id,
        benutzer_id,
        &crate::zeit::jetzt(),
        Aufloesung::Aufloesen,
    )
    .await?;
    tx.commit().await?;
    Ok(r)
}
