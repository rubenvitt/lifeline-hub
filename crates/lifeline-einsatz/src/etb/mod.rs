pub mod lesemarke;
pub mod nachlauf;
pub mod repo;
pub mod zaehler;

use crate::error::AppError;
use crate::wire_enum::wire_enum;
use chrono::{DateTime, Utc};
use serde::Serialize;
use sqlx::{SqliteConnection, SqlitePool};
use utoipa::ToSchema;

/// Eintragstyp: Meldung.
pub const TYP_MELDUNG: &str = EtbTyp::Meldung.as_str();
/// Eintragstyp: Anordnung.
pub const TYP_ANORDNUNG: &str = EtbTyp::Anordnung.as_str();
/// Eintragstyp: Lage.
pub const TYP_LAGE: &str = EtbTyp::Lage.as_str();
/// Eintragstyp: Entscheidung.
pub const TYP_ENTSCHEIDUNG: &str = EtbTyp::Entscheidung.as_str();
/// Eintragstyp: System (automatisch durch spätere Module; in T1 nicht client-erfassbar).
pub const TYP_SYSTEM: &str = EtbTyp::System.as_str();
/// Eintragstyp: Berichtigung (verweist auf den berichtigten Eintrag).
pub const TYP_BERICHTIGUNG: &str = EtbTyp::Berichtigung.as_str();

/// Von bzw. An eines Eintrags, den das System aus einem anderen Modul schreibt und für den das
/// Modul selbst keinen Absender bzw. Empfänger kennt (LFH-894, Spec `etb-absender-empfaenger`,
/// D5 der Change). Gesetzt wird sie an genau einer Stelle, in `repo::einfuegen`; wer die Aktion
/// ausgelöst hat, steht in `erfasser_id`/`erfasser_funktion`.
pub const SYSTEM_RUFNAME: &str = "System";

/// Höchstlänge des Inhalts eines ETB-Eintrags, der von außen kommt (LFH-937, design.md D2):
/// auf jedem Weg, auf dem Text unverändert im ETB landet (Erfassung, Chat, Meldung, Vollzug).
/// Systemtexte sind ausgenommen. Spiegel: `frontend/src/api/eingabegrenzen.ts`.
pub const INHALT_MAX: usize = 20_000;

/// Höchstlänge von Von, An und Veranlassung eines ETB-Eintrags (LFH-937, design.md D2); auch
/// die Grenze des gekappten An eines Auftrags (D4).
pub const PARTEI_MAX: usize = 500;

/// Höchstlänge der Volltextsuche `q` an Liste und Zählungen des ETB (LLH-2196, QUER-02), in
/// Zeichen nach dem Trimmen; darüber 400 (`src/AGENTS.md`, „Suche einer geblätterten Liste“).
/// Spiegel: `frontend/src/api/eingabegrenzen.ts`.
pub const SUCHE_MAX: usize = 200;

/// Baut die `EintragDaten` eines pseudonymen System-ETB-Eintrags (nur `inhalt`, Rest leer).
fn system_daten(inhalt: &str) -> repo::EintragDaten<'_> {
    repo::EintragDaten {
        typ: TYP_SYSTEM,
        inhalt,
        von: None,
        an: None,
        meldeweg: None,
        veranlassung: None,
        ereigniszeit: None,
        erfasst_lokal_at: None,
        berichtigt_eintrag_id: None,
    }
}

/// Legt einen System-ETB-Eintrag INNERHALB einer offenen Transaktion an (F06/LFH-244,
/// Tier-A: atomar mit dem auslösenden Domänen-Write). Liefert die neue `id`; SSE macht der
/// Aufrufer NACH dem Commit. `startwert` reicht der pool-besitzende Aufrufer durch (LFH-133).
pub async fn system_audit_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    erfasser_id: i64,
    startwert: i64,
    inhalt: &str,
) -> Result<i64, AppError> {
    repo::anlegen_tx(
        conn,
        einsatz_id,
        erfasser_id,
        startwert,
        system_daten(inhalt),
    )
    .await
}

/// Wie [`system_audit_tx`], mit der Ereigniszeit des auslösenden Eintrags statt der Ankunft:
/// ein ohne Netz vorgemerkter medizinischer Eintrag (LLH-1138, Spec `personen-verlauf`) steht
/// zu seiner Erfassungszeit im ETB. `ereigniszeit` ist bereits gekappt (Drahtform, UTC).
pub async fn system_audit_zu_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    erfasser_id: i64,
    startwert: i64,
    inhalt: &str,
    ereigniszeit: &str,
) -> Result<i64, AppError> {
    repo::anlegen_tx(
        conn,
        einsatz_id,
        erfasser_id,
        startwert,
        repo::EintragDaten {
            ereigniszeit: Some(ereigniszeit),
            ..system_daten(inhalt)
        },
    )
    .await
}

/// Legt einen System-ETB-Eintrag auf einer frischen Pool-Connection an und liefert die
/// Anzeige (für den SSE-Broadcast). Konvenienz für den nicht-atomaren Degradations-Pfad
/// (F06/LFH-244, Tier-B) — entspricht `repo::anlegen` spezialisiert auf `TYP_SYSTEM`.
pub async fn system_audit(
    pool: &SqlitePool,
    einsatz_id: i64,
    erfasser_id: i64,
    inhalt: &str,
) -> Result<EtbEintragAnzeige, AppError> {
    repo::anlegen(pool, einsatz_id, erfasser_id, system_daten(inhalt)).await
}

wire_enum! {
    /// Eintragstyp eines ETB-Eintrags. Wird als TEXT in der DB gespeichert.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum EtbTyp {
        Meldung => "meldung",
        Anordnung => "anordnung",
        Lage => "lage",
        Entscheidung => "entscheidung",
        System => "system",
        Berichtigung => "berichtigung",
    }
    sqlx = |s| format!("Ungültiger EtbTyp: {s}");
}

impl EtbTyp {
    /// Ob dieser Typ eine Berichtigung ist (erfordert `berichtigt_eintrag_id`).
    pub fn ist_berichtigung(&self) -> bool {
        matches!(self, EtbTyp::Berichtigung)
    }

    /// Ob dieser Typ in T1 manuell vom Client erfasst werden darf.
    /// `system` ist Modulen vorbehalten und daher nicht client-erfassbar.
    pub fn darf_client_erfassen(&self) -> bool {
        !matches!(self, EtbTyp::System)
    }
}

/// Welche Eintragstypen erfasst werden dürfen (LLH-1817, design.md D3/D4): wer im ETB nur erfasst
/// (`module:etb:record` ohne `write`, LLH-2282; die mitgelieferte Mitarbeit), nur `meldung`,
/// `lage` und `berichtigung`; Anordnung und Entscheidung bleiben dem Schreibrecht. Wer schreibt,
/// ist hier nicht eingeschränkt (sein Recht prüft das Gate).
pub fn fordere_etb_typ_beim_erfassen(erfasst_nur: bool, typ: EtbTyp) -> Result<(), AppError> {
    if erfasst_nur && !matches!(typ, EtbTyp::Meldung | EtbTyp::Lage | EtbTyp::Berichtigung) {
        return Err(AppError::Forbidden);
    }
    Ok(())
}

/// Die Mitarbeit berichtigt nur einen Eintrag, den sie selbst erfasst hat (`erfasser_id`) und der
/// zu diesem Einsatz gehört; sonst 403 (design.md D3). Geprüft gegen den gespeicherten Stand.
pub async fn fordere_eigenen_eintrag(
    pool: &SqlitePool,
    einsatz_id: i64,
    eintrag_id: i64,
    benutzer_id: i64,
) -> Result<(), AppError> {
    let treffer: Option<i64> = sqlx::query_scalar(
        "SELECT 1 FROM etb_eintrag WHERE id = ? AND einsatz_id = ? AND erfasser_id = ?",
    )
    .bind(eintrag_id)
    .bind(einsatz_id)
    .bind(benutzer_id)
    .fetch_optional(pool)
    .await?;
    treffer.map(|_| ()).ok_or(AppError::Forbidden)
}

/// Die Lage bleibt der Einsatzleitung (wie beim Korrigieren der Meldung,
/// `routes::meldung_korrektur::korrigieren`): gehört zum Eintrag oder zu einem Glied seiner
/// Berichtigungs-Kette eine Meldung, die in der Lage steht oder eine Lagemeldung ist, berichtigt
/// die Mitarbeit ihn nicht; sonst 403. Welche Meldung zählt, sagt [`repo::meldung_in_lage`]
/// (LLH-2008), dieselbe Quelle wie das Feld `meldung_in_lage` der Anzeige.
pub async fn fordere_eintrag_ausserhalb_der_lage(
    pool: &SqlitePool,
    eintrag_id: i64,
) -> Result<(), AppError> {
    if repo::meldung_in_lage(pool, &[eintrag_id])
        .await?
        .contains(&eintrag_id)
    {
        return Err(AppError::Forbidden);
    }
    Ok(())
}

/// Die Mitarbeit hängt nur Dateien an, die sie selbst hochgeladen hat (`hochgeladen_von`) und die
/// zu diesem Einsatz gehören; sonst 403 (design.md D3). Ob eine Datei schon gebunden ist, prüft
/// danach das Repository in der Transaktion des Inserts.
pub async fn fordere_eigene_anhaenge(
    pool: &SqlitePool,
    einsatz_id: i64,
    anhang_ids: &[i64],
    benutzer_id: i64,
) -> Result<(), AppError> {
    for &aid in anhang_ids {
        let treffer: Option<i64> = sqlx::query_scalar(
            "SELECT 1 FROM anhang WHERE id = ? AND einsatz_id = ? AND hochgeladen_von = ?",
        )
        .bind(aid)
        .bind(einsatz_id)
        .bind(benutzer_id)
        .fetch_optional(pool)
        .await?;
        if treffer.is_none() {
            return Err(AppError::Forbidden);
        }
    }
    Ok(())
}

wire_enum! {
    /// Meldeweg eines Eintrags (optional).
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum MeldeWeg {
        Funk => "funk",
        Telefon => "telefon",
        Persoenlich => "persoenlich",
        Sonstige => "sonstige",
    }
    sqlx = |s| format!("Ungültiger MeldeWeg: {s}");
}

/// Normalisiert eine vom Client gelieferte Zeitangabe auf das SQLite-Format
/// `YYYY-MM-DD HH:MM:SS` (UTC). Akzeptiert RFC3339/ISO-8601 (z.B.
/// `2026-05-23T10:00:00Z`, wie von JS `Date.toISOString()` erzeugt) sowie das
/// SQLite-Format selbst. So bleibt die String-Sortierung nach `ereigniszeit`
/// konsistent. `Validation` (400) bei unbekanntem Format.
pub fn normalisiere_zeit(eingabe: &str) -> Result<String, AppError> {
    if let Ok(dt) = DateTime::parse_from_rfc3339(eingabe) {
        return Ok(crate::zeit::formatiere_utc(dt.with_timezone(&Utc)));
    }
    if let Some(ndt) = crate::zeit::parse(eingabe) {
        return Ok(crate::zeit::formatiere(ndt));
    }
    Err(AppError::Validation(
        "Ungültiges Zeitformat (erwartet ISO-8601)".into(),
    ))
}

/// Öffentliche Darstellung eines ETB-Eintrags für API-Antworten und SSE.
/// `erfasser_name` ist der Anzeigename des Erfassers (per JOIN ermittelt).
#[derive(Debug, Clone, Serialize, sqlx::FromRow, ToSchema)]
pub struct EtbEintragAnzeige {
    pub id: i64,
    pub lfd_nr: i64,
    pub typ: EtbTyp,
    pub inhalt: String,
    pub von: Option<String>,
    pub an: Option<String>,
    pub meldeweg: Option<MeldeWeg>,
    pub veranlassung: Option<String>,
    pub erfasser_id: i64,
    pub erfasser_name: String,
    /// Funktion des Erfassers beim Anlegen („S2", „S2/S3", „EL"; LFH-615) — Snapshot, keine
    /// Ableitung beim Lesen. Fehlt, wenn keine Funktion ableitbar war oder der Eintrag älter
    /// als die Spalte ist.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub erfasser_funktion: Option<String>,
    pub ereigniszeit: String,
    pub received_at: String,
    pub erfasst_lokal_at: Option<String>,
    pub berichtigt_eintrag_id: Option<i64>,
    /// Gesetzt, wenn dieser Eintrag der Freigabe-Snapshot eines Lageberichts ist
    /// (Timeline-Badge + Rückverlinkung). Sonst `None`.
    pub lagebericht_id: Option<i64>,
    /// Rückverweis auf den auslösenden Auftrag (LFH-52), falls aus Auftrag/Vollzug erzeugt.
    pub auftrag_id: Option<i64>,
    /// Gesetzt, wenn dieser Eintrag der Freigabe-Snapshot eines Befehls ist (LFH-64). Sonst `None`.
    pub befehl_id: Option<i64>,
    /// Rückverweis auf die Meldung, zu der dieser Eintrag gehört (Auto-ETB der Meldung,
    /// Übergabe an die Lage; LLH-1104 D1). Fehlt ohne Kopplung.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meldung_id: Option<i64>,
    /// Laufende Nummer dieser Meldung für den Namen des Verweises („Meldung #12“); abgeleitet
    /// per Unterabfrage, nie gespeichert. Fehlt mit `meldung_id`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meldung_lfd_nr: Option<i64>,
    /// Rückverweis auf die Nachforderung, deren Anlage oder Stufe dieser Eintrag protokolliert
    /// (LLH-1104 D1/D6). Fehlt ohne Kopplung.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub nachforderung_id: Option<i64>,
    /// Die Kennung, die das erfassende Gerät beim Senden vergab (Idempotenz der Warteschlange,
    /// LFH-261). Das Gerät erkennt daran seine eigenen Einträge: die Zeitachse lässt hochgerollt
    /// nur sie sofort durch, Einträge desselben Kontos von einem anderen Gerät warten hinter dem
    /// Sammelbanner (LLH-1833). Fehlt bei Einträgen ohne Kennung (Systemeinträge, ältere).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub client_id: Option<String>,
    /// Die Zeiten im Wortlaut eines Systemeintrags (LLH-2434, [`crate::zeitstellen`]): die
    /// Oberfläche schreibt sie in der wirksamen Schreibweise, auch der Wahl am Gerät, neu. Fehlt
    /// bei Einträgen ohne Zeit, von Hand und bei älteren (E4).
    #[sqlx(json(nullable))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub zeitstellen: Option<Vec<crate::zeitstellen::Zeitstelle>>,
    /// Marke „gespielt“ (LLH-2718): die Rolle der gespielten Stelle, deren Konto den Eintrag
    /// erfasst hat (auch der ETB-Eintrag ihrer Meldung). Fehlt bei allem anderen.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub played_by: Option<String>,
    /// Aufträge, die AUS diesem Eintrag erteilt wurden (LFH-636) — die Vorwärtsrichtung zu
    /// `auftrag.quell_etb_eintrag_id` (LFH-112), nicht zu verwechseln mit `auftrag_id` oben
    /// (Eintrag wurde VON einem Auftrag erzeugt). Aufsteigend nach `lfd_nr`, leer statt
    /// fehlend. Nicht Teil des SELECT: `repo::laden`/`repo::abfrage` füllen die Liste je
    /// Seite mit einer gebündelten Abfrage nach.
    #[sqlx(skip)]
    pub folgeauftraege: Vec<FolgeauftragVerweis>,
    /// Die Dateien, die dieser Eintrag trägt (LFH-117): Metadaten ohne Bytes, aufsteigend nach
    /// `id`, leer statt fehlend. Laden über `GET …/etb/{eintrag_id}/attachments/{aid}`.
    // Nicht Teil des SELECT: `repo::laden`/`repo::abfrage` füllen die Liste je Seite mit einer
    // gebündelten Abfrage nach, wie `folgeauftraege`.
    #[sqlx(skip)]
    pub anhaenge: Vec<crate::anhang::AnhangAnzeige>,
    /// Berichtigungen, die auf DIESEN Eintrag zeigen (LFH-689) — die Rückrichtung zu
    /// `berichtigt_eintrag_id`. Aufsteigend nach `lfd_nr`, leer statt fehlend, unabhängig von
    /// Seite und Listenfilter: die Palette-Vorschau liest einen Eintrag allein und muss trotzdem
    /// sagen, dass er überholt ist. Nicht Teil des SELECT: `repo::laden`/`repo::abfrage` füllen
    /// die Liste je Seite mit einer gebündelten Abfrage nach, wie `folgeauftraege`.
    #[sqlx(skip)]
    pub berichtigt_durch: Vec<BerichtigungVerweis>,
    /// Die Einheiten, die dieser Eintrag festhält (LLH-1266, Spec `etb-vorgaenge`, „Verweis auf
    /// genannte Einheiten“; Tabelle `etb_eintrag_einheit`): die Empfänger eines Auftrags beim
    /// Schreiben (LLH-1175) und die Einheit des Systemeintrags ihrer Auflösung. Nach `id`, leer
    /// statt fehlend; der Name ist der aktuelle der Einheit, auch einer aufgelösten. Nicht Teil
    /// des SELECT: `repo::laden`/`repo::abfrage` füllen die Liste je Seite nach, wie
    /// `folgeauftraege`.
    #[sqlx(skip)]
    pub einheiten: Vec<EinheitVerweis>,
    /// Der Eintrag oder ein Glied seiner Berichtigungs-Kette gehört zu einer Meldung in der Lage
    /// (LLH-2008, [`repo::meldung_in_lage`]): die Mitarbeit berichtigt ihn nicht. Stand beim
    /// Lesen; kommt die Meldung später in die Lage, sperrt der Server weiter mit 403. Fehlt bei
    /// `false`. Nicht Teil des SELECT, wie `folgeauftraege`.
    #[sqlx(skip)]
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    #[schema(required = false)]
    pub meldung_in_lage: bool,
}

/// Verweis eines ETB-Eintrags auf eine Einheit (LLH-1266): `id` für den Deeplink auf ihre
/// Ansicht, `name` für den Verweis „Einheit «Name»“.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct EinheitVerweis {
    pub id: i64,
    pub name: String,
}

/// Verweis auf eine Berichtigung eines ETB-Eintrags (LFH-689): `id` für den Deeplink, `lfd_nr`
/// für den Namen („berichtigt durch Nr. 9“). Anders als beim Auftrag ist die Nummer eines
/// ETB-Eintrags nie leer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct BerichtigungVerweis {
    pub id: i64,
    pub lfd_nr: i64,
}

/// Verweis auf einen Folgeauftrag eines ETB-Eintrags (LFH-636): genug für einen Deeplink
/// (`id`) und einen unterscheidbaren Namen (`lfd_nr`) — die DB-`id` wird nie angezeigt.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct FolgeauftragVerweis {
    pub id: i64,
    /// Laufende Nummer des Auftrags; fehlt nur bei Aufträgen vor LFH-133.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lfd_nr: Option<i64>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn typ_roundtrip() {
        for s in [
            TYP_MELDUNG,
            TYP_ANORDNUNG,
            TYP_LAGE,
            TYP_ENTSCHEIDUNG,
            TYP_SYSTEM,
            TYP_BERICHTIGUNG,
        ] {
            assert_eq!(EtbTyp::parse(s).unwrap().as_str(), s);
        }
        assert!(EtbTyp::parse("unsinn").is_none());
    }

    #[test]
    fn system_ist_nicht_client_erfassbar() {
        assert!(!EtbTyp::System.darf_client_erfassen());
        assert!(EtbTyp::Meldung.darf_client_erfassen());
        assert!(EtbTyp::Berichtigung.darf_client_erfassen());
    }

    #[test]
    fn berichtigung_erkannt() {
        assert!(EtbTyp::Berichtigung.ist_berichtigung());
        assert!(!EtbTyp::Meldung.ist_berichtigung());
    }

    #[test]
    fn meldeweg_roundtrip() {
        for w in [
            MeldeWeg::Funk,
            MeldeWeg::Telefon,
            MeldeWeg::Persoenlich,
            MeldeWeg::Sonstige,
        ] {
            assert_eq!(MeldeWeg::parse(w.as_str()).unwrap(), w);
        }
        assert!(MeldeWeg::parse("brieftaube").is_none());
    }

    #[test]
    fn normalisiere_rfc3339_nach_sqlite() {
        assert_eq!(
            normalisiere_zeit("2026-05-23T10:00:00Z").unwrap(),
            "2026-05-23 10:00:00"
        );
        assert_eq!(
            normalisiere_zeit("2026-05-23T12:00:00+02:00").unwrap(),
            "2026-05-23 10:00:00"
        );
    }

    #[test]
    fn normalisiere_akzeptiert_sqlite_format() {
        assert_eq!(
            normalisiere_zeit("2026-05-23 10:00:00").unwrap(),
            "2026-05-23 10:00:00"
        );
    }

    #[test]
    fn normalisiere_lehnt_unsinn_ab() {
        assert!(matches!(
            normalisiere_zeit("gestern").unwrap_err(),
            AppError::Validation(_)
        ));
    }
}
