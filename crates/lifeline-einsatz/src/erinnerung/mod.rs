pub mod faelligkeit;
pub mod repo;

use crate::wire_enum::wire_enum;
use futures::FutureExt;
use serde::Serialize;
use std::future::Future;
use std::panic::AssertUnwindSafe;
use utoipa::ToSchema;

/// Öffentliche Darstellung einer Erinnerung. `ist_faellig` wird pro Read aus
/// `faellig_at <= jetzt` berechnet (nicht persistiert) — die Fälligkeit ist
/// damit unabhängig davon korrekt, ob/wann der Scheduler-Tick lief.
#[derive(Debug, Clone, Serialize, sqlx::FromRow, ToSchema)]
pub struct ErinnerungAnzeige {
    pub id: i64,
    pub einsatz_id: i64,
    pub titel: String,
    pub beschreibung: Option<String>,
    pub faellig_at: String,
    pub intervall_minuten: Option<i64>,
    /// Freitext-Empfänger — oder, bei `empfaenger_funktion_code` Führungshilfspersonal/
    /// Fachberater, dessen Bezeichnung (Doppelrolle, LFH-549).
    pub empfaenger_funktion: Option<String>,
    /// Katalogcode des Empfängers (LFH-549); fehlt bei Freitext.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schema(value_type = Option<crate::fuehrung::Fuehrungsfunktion>)]
    pub empfaenger_funktion_code: Option<String>,
    /// Anzeige des Empfängers: Katalogwert mit wirksamem Label („S3 Einsatz“, „Fachberater:
    /// THW“) oder der Freitext. Fehlt ohne Empfänger.
    #[sqlx(skip)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub empfaenger_anzeige: Option<String>,
    /// Aktuelle Besetzung des Sachgebiets zur Lesezeit (nur s1–s6, nur mit Stab-Recht).
    #[sqlx(skip)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub aktuelle_besetzung: Option<crate::fuehrung::aufloesung::AktuelleBesetzung>,
    pub bezug_typ: Option<String>,
    pub bezug_id: Option<i64>,
    /// Laufende Nummer des Bezugs im Einsatz (Meldung, Auftrag, ETB-Eintrag) für den Verweis
    /// (LFH-1146); `bezug_id` bleibt die Selektion des Deeplinks. Fehlt ohne Bezug und bei
    /// Bezügen ohne laufende Nummer (Ablösung).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bezug_lfd_nr: Option<i64>,
    pub quelle: String,
    #[schema(value_type = ErinnerungStatus)]
    pub status: String,
    pub erledigt_at: Option<String>,
    pub erstellt_von_id: i64,
    pub erstellt_at: String,
    /// Abgeleitet: `faellig_at <= jetzt` zum Zeitpunkt der Abfrage.
    pub ist_faellig: bool,
    // Geteilte Kommunikations-Achsen (LFH-84) per LEFT JOIN; Default für Zeilen
    // ohne kommunikation_status-Eintrag: Vollzug 'offen', Quittung NULL.
    pub quittiert_at: Option<String>,
    pub quittiert_von_id: Option<i64>,
    pub vollzug_status: String,
    pub vollzogen_at: Option<String>,
    pub vollzogen_von_id: Option<i64>,
}

impl ErinnerungAnzeige {
    /// Setzt die abgeleiteten Felder `empfaenger_anzeige` und `aktuelle_besetzung` (LFH-549).
    pub fn anreichern(
        &mut self,
        karte: &crate::fuehrung::Labelkarte,
        aufloeser: &crate::fuehrung::aufloesung::Aufloeser,
    ) {
        let angabe = crate::fuehrung::aus_spalten(
            self.empfaenger_funktion_code.as_deref(),
            self.empfaenger_funktion.clone(),
        );
        self.empfaenger_anzeige = match angabe.funktion {
            Some(f) => Some(karte.anzeige(f, angabe.text.as_deref())),
            None => angabe.text,
        };
        self.aktuelle_besetzung = aufloeser.aufloesen(angabe.funktion);
    }
}

/// Reichert Erinnerungen für die Antwort an: Labelkarte der Einsatz-Org, Besetzung aus der
/// Mitgliedschaft, nie für ein gekoppeltes Gerät (`fuehrung::aufloesung`). Einmal je Anfrage
/// geladen.
pub async fn anreichern_alle(
    pool: &sqlx::SqlitePool,
    einsatz_id: i64,
    org_id: i64,
    geraet: Option<&crate::geraet::GeraetKontext>,
    erinnerungen: &mut [ErinnerungAnzeige],
) -> Result<(), crate::error::AppError> {
    let aufloeser =
        crate::fuehrung::aufloesung::Aufloeser::laden_fuer(pool, einsatz_id, geraet).await?;
    let mut conn = pool.acquire().await?;
    let karte = crate::fuehrung::repo::labelkarte(&mut conn, org_id).await?;
    for e in erinnerungen.iter_mut() {
        e.anreichern(&karte, &aufloeser);
    }
    Ok(())
}

/// Zahlen der Erinnerungsseite (LFH-940): die Abgeschlossenen kommen nur noch seitenweise.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, ToSchema)]
pub struct ErinnerungKennzahlen {
    pub offen: i64,
    /// Erledigt oder quittiert.
    pub abgeschlossen: i64,
}

pub const STATUS_OFFEN: &str = ErinnerungStatus::Offen.as_str();
pub const STATUS_ERLEDIGT: &str = ErinnerungStatus::Erledigt.as_str();
pub const STATUS_QUITTIERT: &str = ErinnerungStatus::Quittiert.as_str();

wire_enum! {
    /// LFH-120: Schema-Anker für die `status`-Union (geschlossenes Code-Vokabular, s. STATUS_*).
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum ErinnerungStatus {
        Offen => "offen",
        Erledigt => "erledigt",
        Quittiert => "quittiert",
    }
}

/// Obergrenze für das Wiederholintervall: 7 Tage (LFH-924). Ein Einsatz dauert Stunden bis
/// wenige Wochen; der längste Rhythmus der Stabsarbeit ist der Tag, ein Wochenrhythmus deckt
/// lange Lagen mit ab. Was darüber liegt, wiederholt sich im Einsatz praktisch nie und ist
/// ein Tippfehler.
pub const INTERVALL_MAX_MINUTEN: i64 = 7 * 24 * 60;

pub const QUELLE_MANUELL: &str = "manuell";
pub const QUELLE_AUTO_FRIST: &str = "auto_frist";

/// Eine automatische Frist, die ihr Bezug selbst trägt (LLH-1908, `src/AGENTS.md`,
/// „Automatische Fristen stehen am Bezug“).
#[derive(Debug, PartialEq, Eq)]
pub struct AmBezug {
    /// `bezug_typ` der Frist.
    pub typ: &'static str,
    /// Modul, in dem die Frist schon steht.
    pub modul: &'static str,
    /// SQL-Bedingung über die Erinnerung `e`, die gilt, solange der Bezug in den Listen offener
    /// Vorgänge steht; ohne Platzhalter.
    pub offen_sql: &'static str,
}

/// Die automatischen Fristen, die ihr Bezug trägt. Gegenstück zu `AM_BEZUG_GETRAGEN` in
/// `frontend/src/erinnerung/amBezug.ts`; eine neue Auto-Frist-Art zieht beide nach. Der
/// Planungshinweis der Ablösung fehlt bewusst: ihn zeigt sonst nichts. Ablösungsfristen brauchen
/// keine Bedingung: die Ablösung schließt sie, wenn sie endet (`close_fristen_tx`).
pub const AM_BEZUG_GETRAGEN: &[AmBezug] = &[
    AmBezug {
        typ: crate::kommunikation::OBJEKT_MELDUNG,
        modul: "meldungen",
        offen_sql: crate::meldung::repo::BEZUG_OFFEN_SQL,
    },
    AmBezug {
        typ: crate::kommunikation::OBJEKT_AUFTRAG,
        modul: "auftraege",
        offen_sql: crate::auftrag::repo::BEZUG_OFFEN_SQL,
    },
    // Erledigungsfrist (LLH-2743): steht am selben Auftrag, offen wie er.
    AmBezug {
        typ: crate::kommunikation::OBJEKT_AUFTRAG_ERLEDIGUNG,
        modul: "auftraege",
        offen_sql: crate::auftrag::repo::BEZUG_OFFEN_SQL,
    },
    AmBezug {
        typ: crate::kommunikation::OBJEKT_ABLOESUNG,
        modul: "abloesung",
        offen_sql: "1",
    },
    AmBezug {
        typ: crate::kommunikation::OBJEKT_ABLOESUNG_VORWARNUNG,
        modul: "abloesung",
        offen_sql: "1",
    },
];

/// Die Einträge aus [`AM_BEZUG_GETRAGEN`], deren Modul die Person sieht (`frei`): Ihre
/// automatischen Fristen zählen am offenen Bezug, nicht als fällige Erinnerung
/// ([`repo::faellige_offene`]).
pub fn am_bezug_getragen(frei: impl Fn(&str) -> bool) -> Vec<&'static AmBezug> {
    AM_BEZUG_GETRAGEN.iter().filter(|b| frei(b.modul)).collect()
}

/// Führt `fut` aus und fängt eine Panic darin ab (LFH-924): sie erscheint als
/// `tracing::error!`, und der Aufrufer bekommt `None`, statt mit dem Planer-Task zu sterben.
pub async fn isoliert<F: Future>(wofuer: &str, fut: F) -> Option<F::Output> {
    match AssertUnwindSafe(fut).catch_unwind().await {
        Ok(v) => Some(v),
        Err(panik) => {
            let grund = panik
                .downcast_ref::<&str>()
                .copied()
                .or_else(|| panik.downcast_ref::<String>().map(String::as_str))
                .unwrap_or("unbekannt");
            tracing::error!("Erinnerungs-Planer: Panic bei {wofuer}: {grund}");
            None
        }
    }
}
