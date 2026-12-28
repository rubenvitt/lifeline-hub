//! Modulzähler des Einsatz-Navigationsrahmens (LFH-612).
//!
//! Gezählt wird nur, wo die Bedeutung belegt ist: die Gesamtmengen von ETB, Betroffenen,
//! Einheiten, Einsatzabschnitten und Dokumenten (LFH-666), die Handlungsmengen der vier
//! Kommunikationsmodule, die neuen Lagemeldungen (LLH-1206) und die offenen Nachforderungen je
//! Stufe (LLH-1078) samt den überfälligen (LLH-1145). Ein weiteres Modul braucht eine eigene
//! Entscheidung.
//!
//! **Fehlt ≠ 0.** Jedes Feld fehlt, wenn der Benutzer das Modul nicht sehen darf
//! ([`crate::einsatz::berechtigung::erlaubte_module`]); eine 0 wäre eine Auskunft über ein
//! Modul, dessen Liste er mit 403 abgewiesen bekäme.
//!
//! **Die Kommunikationszähler zählen mit denselben Prädikaten wie die Listen** (LFH-935):
//! `ist_offen`, `ist_bestaetigt`, `ist_ueberfaellig`, `ist_faellig` und „ungelesen" stehen je
//! einmal als SQL-Fragment im Repo ihres Moduls; Listen-SELECT und Zählabfrage setzen sich
//! daraus zusammen, ein zweites Prädikat gibt es nicht. Gezählt wird je Modul mit EINER Abfrage
//! ohne Listen zu laden (`meldung::repo::zaehlen`, `auftrag::repo::zaehlen`,
//! `erinnerung::repo::faellige_offene`, `chat::repo::ungelesen_gesamt`,
//! `meldung::repo::count_lage_neu`, `nachforderung::repo::zaehlen`): Meldungen, Aufträge und
//! Nachforderungen gruppiert nach ihren Merkmalen, gezählt mit den reinen Regeln unten.
//!
//! **Eine Heimat je Zahl (LFH-550):** Lage-Dashboard und Führungsüberblick zeigen Aufträge und
//! Meldungen aus diesem Zähler, nicht aus eigener Zählung. Die Zählregeln über den Zeilen stehen
//! als reine Funktionen ([`zaehle_auftraege`], [`zaehle_meldungen`],
//! [`zaehle_nachforderungen`]); das gemeinsame Fixture
//! `tests/fixtures/verdichtung/regeln.json` bindet sie an die Client-Regeln
//! (`tests/verdichtung_fixture.rs` und `frontend/src/lage/verdichtungFixture.test.ts`).

use crate::auftrag::AuftragBearbeitungsstatus;
use crate::auth::Benutzer;
use crate::error::AppError;
use crate::meldung::MeldungStatus;
use crate::nachforderung::NachforderungStatus;
use crate::staerke::{Staerke, StaerkePosition};
use crate::uhs::PlatzTyp;
use serde::Serialize;
use sqlx::SqlitePool;
use std::collections::HashSet;
use utoipa::ToSchema;

/// Eine reine Menge (Gesamtzahl der Datensätze eines Moduls).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct MengenZaehler {
    pub gesamt: i64,
}

/// Meldungen: offen (Status ≠ erledigt), davon noch nicht gesichtet (Status „neu"), und die
/// Meldungen mit überfälliger Bestätigungspflicht.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct MeldungsZaehler {
    pub offen: i64,
    pub ungesehen: i64,
    /// Pflichtig, unbestätigt und Frist abgelaufen oder eskaliert — über ALLE Meldungen, nicht
    /// nur die offenen (LFH-397). Speist die Warnsperre des Helligkeitsreglers im Frontend.
    pub bestaetigung_ueberfaellig: i64,
    /// Offene, unbestätigte Sofortmeldungen (Art oder Priorität, [`crate::meldung::ist_sofort`]),
    /// ab Eingang (LLH-1743, Alarmzeile). Dieselbe Zahl zeigt der Lagemonitor.
    pub sofort_offen: i64,
    /// Ungesichtete (Status „neu“), unbestätigte Meldungen mit Priorität „dringend“, die keine
    /// Sofortmeldungen sind: „Sichten“ nimmt eine Meldung heraus (LLH-2471).
    pub dringend_offen: i64,
    /// Sofortalarm der ältesten offenen, unbestätigten Sofortmeldung (UTC, SQLite-Format): bei
    /// einer heraufgestuften Meldung `sofortalarm_at`, sonst ihr Eingang; fehlt ohne eine solche.
    /// Die reine Zählregel kennt keine Zeiten; `meldung::repo::zaehlen` setzt es.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sofort_aelteste_at: Option<String>,
    /// Offene, nicht abgelaufene Meldungsvorschläge maschineller Zugänge (`meldung_vorschlag`):
    /// noch keine Meldungen, deshalb nicht in „offen“, aber sichtbar, damit sie nicht übersehen
    /// werden. Die reine Zählregel kennt sie nicht (0); `meldung::repo::zaehlen` setzt sie.
    pub vorschlaege_offen: i64,
}

/// Aufträge: offen (offen/in Arbeit), davon in Arbeit, davon überfällig.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct AuftragsZaehler {
    pub offen: i64,
    /// Davon mit Bearbeitungsstatus „in Arbeit" (LFH-550, „davon in Arbeit" im Überblick).
    pub in_arbeit: i64,
    /// Davon überfällig — nur unter den offenen: ein vollzogener Auftrag mit Quittungslücke
    /// zählt nicht (LFH-550).
    pub ueberfaellig: i64,
}

/// Nachforderungen (LLH-1078): offen (angefordert, zugesagt, unterwegs), davon je Stufe und davon
/// überfällig (LLH-1145). Eingetroffen und abgelehnt zählt der Zähler nicht: „eingetroffen in den
/// letzten 12 h“ hinge an der Uhr, und dieser Abruf läuft nur bei Live-Ereignissen. „Überfällig“
/// hängt ebenso an der Uhr wie bei den Aufträgen: der Stand des letzten Abrufs.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct NachforderungsZaehler {
    pub offen: i64,
    /// Davon im Status „angefordert“ (noch keine Zusage).
    pub angefordert: i64,
    /// Davon „zugesagt“.
    pub zugesagt: i64,
    /// Davon „unterwegs“.
    pub unterwegs: i64,
    /// Davon überfällig (LLH-1145): zugesagt oder unterwegs, erwartetes Eintreffen verstrichen —
    /// dieselbe Regel wie das Board (`istUeberfaellig` in
    /// `frontend/src/nachforderungen/nachforderungStufen.ts`).
    pub ueberfaellig: i64,
}

/// Was an einer Nachforderung gezählt wird. Das Flag kommt aus dem SQL-Fragment
/// `nachforderung::repo::ist_ueberfaellig_sql`; gezählt wird darüber in
/// [`zaehle_nachforderungen`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct NachforderungsMerkmale {
    pub status: NachforderungStatus,
    pub ist_ueberfaellig: bool,
}

/// Was an einem Auftrag gezählt wird. Die Flags kommen aus denselben SQL-Fragmenten wie in der
/// Liste (`auftrag::repo`); gezählt wird darüber in [`zaehle_auftraege`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AuftragsMerkmale {
    pub bearbeitungsstatus: AuftragBearbeitungsstatus,
    pub ist_ueberfaellig: bool,
}

/// Was an einer Meldung gezählt wird. Die Flags kommen aus denselben SQL-Fragmenten wie in der
/// Liste (`meldung::repo`); gezählt wird darüber in [`zaehle_meldungen`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MeldungsMerkmale {
    pub status: MeldungStatus,
    pub ist_offen: bool,
    pub bestaetigung_pflicht: bool,
    pub ist_bestaetigt: bool,
    pub ist_ueberfaellig: bool,
    pub eskaliert: bool,
    /// Löst den Sofortalarm aus ([`crate::meldung::ist_sofort`]).
    pub ist_sofort: bool,
    /// Priorität „dringend“.
    pub ist_dringend: bool,
}

impl MeldungsMerkmale {
    /// Offen und unbestätigt: was in der Alarmzeile als Sofort- oder dringende Meldung steht.
    fn ist_offen_unbestaetigt(&self) -> bool {
        self.ist_offen && !self.ist_bestaetigt
    }

    /// Zählt als offene Sofortmeldung (`sofort_offen`).
    pub fn ist_sofort_offen(&self) -> bool {
        self.ist_sofort && self.ist_offen_unbestaetigt()
    }

    /// Zählt als offene dringende Meldung (`dringend_offen`): keine Sofortmeldung und noch
    /// ungesichtet (Status „neu“, LLH-2471). Der erste Griff an der Karte, „Sichten“, löst den
    /// Eintrag der Alarmzeile wie „Bestätigen“ den einer Sofortmeldung.
    pub fn ist_dringend_offen(&self) -> bool {
        self.ist_dringend
            && !self.ist_sofort
            && self.status == MeldungStatus::Neu
            && self.ist_offen_unbestaetigt()
    }
}

/// Zählregel der Aufträge: offen = `ist_offen()` der Phase; davon in Arbeit; davon überfällig.
pub fn zaehle_auftraege(auftraege: &[AuftragsMerkmale]) -> AuftragsZaehler {
    zaehle_auftraege_gewichtet(auftraege.iter().map(|a| (*a, 1)))
}

/// [`zaehle_auftraege`] über Gruppen gleicher Merkmale mit ihrer Anzahl (LFH-935): der Server
/// zählt per `GROUP BY` über die Merkmale (`auftrag::repo::zaehlen`), die Regel bleibt diese.
pub fn zaehle_auftraege_gewichtet(
    gruppen: impl IntoIterator<Item = (AuftragsMerkmale, i64)>,
) -> AuftragsZaehler {
    let mut z = AuftragsZaehler {
        offen: 0,
        in_arbeit: 0,
        ueberfaellig: 0,
    };
    for (a, n) in gruppen {
        if !a.bearbeitungsstatus.ist_offen() {
            continue;
        }
        z.offen += n;
        if a.bearbeitungsstatus == AuftragBearbeitungsstatus::InArbeit {
            z.in_arbeit += n;
        }
        if a.ist_ueberfaellig {
            z.ueberfaellig += n;
        }
    }
    z
}

/// Zählregel der Meldungen: offen, davon ungesehen (Status „neu"), die überfällige
/// Bestätigungspflicht über ALLE Meldungen (LFH-397), die offenen, unbestätigten Sofortmeldungen
/// und die ungesichteten dringenden Meldungen (LLH-1743, LLH-2471). Die letzte Regel kennt auch der Client
/// (`istAlarmiert` in `frontend/src/meldungen/meldungKennzahlen.ts`); das gemeinsame Fixture
/// hält beide gleich.
pub fn zaehle_meldungen(meldungen: &[MeldungsMerkmale]) -> MeldungsZaehler {
    zaehle_meldungen_gewichtet(meldungen.iter().map(|m| (*m, 1)))
}

/// [`zaehle_meldungen`] über Gruppen gleicher Merkmale mit ihrer Anzahl (LFH-935): der Server
/// zählt per `GROUP BY` über die Merkmale (`meldung::repo::zaehlen`), die Regel bleibt diese.
pub fn zaehle_meldungen_gewichtet(
    gruppen: impl IntoIterator<Item = (MeldungsMerkmale, i64)>,
) -> MeldungsZaehler {
    let mut z = MeldungsZaehler {
        offen: 0,
        ungesehen: 0,
        bestaetigung_ueberfaellig: 0,
        sofort_offen: 0,
        dringend_offen: 0,
        sofort_aelteste_at: None,
        vorschlaege_offen: 0,
    };
    for (m, n) in gruppen {
        if m.ist_sofort_offen() {
            z.sofort_offen += n;
        }
        if m.ist_dringend_offen() {
            z.dringend_offen += n;
        }
        if m.ist_offen {
            z.offen += n;
            if m.status == MeldungStatus::Neu {
                z.ungesehen += n;
            }
        }
        if m.bestaetigung_pflicht && !m.ist_bestaetigt && (m.ist_ueberfaellig || m.eskaliert) {
            z.bestaetigung_ueberfaellig += n;
        }
    }
    z
}

/// Zählregel der Nachforderungen: offen nach [`NachforderungStatus::ist_offen`], davon je Stufe
/// und davon überfällig (nur unter den offenen, wie bei den Aufträgen). Dieselbe Regel kennt das
/// Board im Browser (`zaehleNachforderungen` in
/// `frontend/src/nachforderungen/nachforderungStufen.ts`); das Fixture hält beide gleich.
pub fn zaehle_nachforderungen(nachforderungen: &[NachforderungsMerkmale]) -> NachforderungsZaehler {
    zaehle_nachforderungen_gewichtet(nachforderungen.iter().map(|m| (*m, 1)))
}

/// [`zaehle_nachforderungen`] über Gruppen gleicher Merkmale mit ihrer Anzahl
/// (`nachforderung::repo::zaehlen`, `GROUP BY` Status und Fragment).
pub fn zaehle_nachforderungen_gewichtet(
    gruppen: impl IntoIterator<Item = (NachforderungsMerkmale, i64)>,
) -> NachforderungsZaehler {
    let mut z = NachforderungsZaehler {
        offen: 0,
        angefordert: 0,
        zugesagt: 0,
        unterwegs: 0,
        ueberfaellig: 0,
    };
    for (m, n) in gruppen {
        let s = m.status;
        if !s.ist_offen() {
            continue;
        }
        z.offen += n;
        if m.ist_ueberfaellig {
            z.ueberfaellig += n;
        }
        match s {
            NachforderungStatus::Angefordert => z.angefordert += n,
            NachforderungStatus::Zugesagt => z.zugesagt += n,
            NachforderungStatus::Unterwegs => z.unterwegs += n,
            NachforderungStatus::Eingetroffen
            | NachforderungStatus::Abgelehnt
            | NachforderungStatus::Zurueckgezogen => {}
        }
    }
    z
}

/// Was an einer Dispositionszeile Personal gezählt wird (LLH-1079, design.md D9): die
/// aufgelöste Stärkeposition (Dispo-Override vor Stamm-Default) und ob die Kraft beendet ist.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct KraftMerkmale {
    pub staerke_position: Option<StaerkePosition>,
    /// Entlassen oder storniert (`beendet_at` gesetzt).
    pub beendet: bool,
}

/// Personal in Zahlen: aktive Kräfte und ihre Stärke.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct KraefteZaehler {
    pub personal: i64,
    pub staerke: Staerke,
}

/// Zählregel der Kräfte (Fixture `regeln.json`, Abschnitt `kraefte`): nur aktive Kräfte zählen,
/// im Personal und in der Stärke jede; eine Kraft ohne Position zählt als Mannschaft (LLH-1234).
/// Die Leser filtern beendete schon in SQL; die Regel lässt sie trotzdem aus, damit ein
/// ungefilterter Aufrufer richtig zählt.
pub fn count_kraefte(kraefte: &[KraftMerkmale]) -> KraefteZaehler {
    let aktiv = || kraefte.iter().filter(|k| !k.beendet);
    KraefteZaehler {
        personal: aktiv().count() as i64,
        staerke: Staerke::from_positions(aktiv().map(|k| k.staerke_position)),
    }
}

/// Was an einer Person in einer UHS gezählt wird (LLH-2660): der Typ ihres Platzes und ob sie
/// storniert ist.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct UhsBelegungMerkmale {
    /// `None` = in der Stelle ohne Platz.
    pub platz_typ: Option<PlatzTyp>,
    pub storniert: bool,
}

/// Belegung einer UHS in Zahlen: wer auf einem Platz liegt und wer wartet.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct UhsBelegungZaehler {
    pub belegt: i64,
    pub wartend: i64,
}

/// Zählregel der UHS-Belegung (Fixture `regeln.json`, Abschnitt `uhs_belegung`): belegt ist ein
/// Platz, auf dem eine Person liegt; ohne Platz oder auf einem Platz vom Typ „Wartebereich“ wartet
/// sie. Dieselbe Regel rechnet die Seite der Hilfsstelle (`frontend/src/pages/uhs/uhsLage.ts`).
pub fn count_uhs_belegung<'a>(
    personen: impl IntoIterator<Item = &'a UhsBelegungMerkmale>,
) -> UhsBelegungZaehler {
    let mut z = UhsBelegungZaehler::default();
    for p in personen {
        match p.platz_typ {
            _ if p.storniert => {}
            None | Some(PlatzTyp::Wartebereich) => z.wartend += 1,
            Some(
                PlatzTyp::Behandlungsplatz
                | PlatzTyp::Bett
                | PlatzTyp::Intensivplatz
                | PlatzTyp::Trage
                | PlatzTyp::TransportBereitstellung
                | PlatzTyp::Sonstige,
            ) => z.belegt += 1,
        }
    }
    z
}

/// Erinnerungen: fällig und noch offen.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct ErinnerungsZaehler {
    pub faellig: i64,
}

/// Chat: für den anfragenden Benutzer ungelesene Nachrichten über alle Kanäle.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct ChatZaehler {
    pub ungelesen: i64,
}

/// Lagemeldungen: noch von niemandem als gesehen gekennzeichnet (LLH-1206). Für alle Benutzer
/// gleich, anders als der Chat.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct LagemeldungsZaehler {
    pub neu: i64,
}

/// Antwort von `GET /api/incidents/{id}/module-counts`. Feldnamen = Modul-Keys
/// (`MODUL_KEYS`, Test unten); ein fehlendes Feld heißt „Modul nicht erlaubt".
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, ToSchema)]
pub struct ModulZaehlerAnzeige {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub etb: Option<MengenZaehler>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub personen: Option<MengenZaehler>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub einheiten: Option<MengenZaehler>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub einsatzabschnitte: Option<MengenZaehler>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meldungen: Option<MeldungsZaehler>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub auftraege: Option<AuftragsZaehler>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub erinnerungen: Option<ErinnerungsZaehler>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub chat: Option<ChatZaehler>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dokumente: Option<MengenZaehler>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lagemeldungen: Option<LagemeldungsZaehler>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub nachforderungen: Option<NachforderungsZaehler>,
}

/// Zählt eine Tabelle je Einsatz. `sql` ist ein festes Literal (kein Nutzereingang).
async fn menge(
    pool: &SqlitePool,
    sql: &'static str,
    einsatz_id: i64,
) -> Result<MengenZaehler, AppError> {
    let gesamt: i64 = sqlx::query_scalar(sql)
        .bind(einsatz_id)
        .fetch_one(pool)
        .await?;
    Ok(MengenZaehler { gesamt })
}

/// Berechnet die Zähler aller Module in `erlaubt`; alle anderen Felder bleiben `None`.
/// `sichtbar` sind die Module, die die Person in der Navigation sieht: Nur dort steht eine
/// automatische Frist am Bezug (LLH-1908); ein System-Admin erreicht auch ausgeblendete Module.
pub async fn berechne(
    pool: &SqlitePool,
    einsatz_id: i64,
    benutzer: &Benutzer,
    erlaubt: &HashSet<&'static str>,
    sichtbar: &HashSet<&'static str>,
    jetzt: &str,
) -> Result<ModulZaehlerAnzeige, AppError> {
    let mut z = ModulZaehlerAnzeige::default();

    if erlaubt.contains("etb") {
        z.etb = Some(
            menge(
                pool,
                "SELECT COUNT(*) FROM etb_eintrag WHERE einsatz_id = ?",
                einsatz_id,
            )
            .await?,
        );
    }
    if erlaubt.contains("personen") {
        // Dasselbe Prädikat wie `person::repo::liste`: stornierte zählen nicht.
        z.personen = Some(
            menge(
                pool,
                "SELECT COUNT(*) FROM einsatz_person WHERE einsatz_id = ? AND storniert_at IS NULL",
                einsatz_id,
            )
            .await?,
        );
    }
    if erlaubt.contains("einheiten") {
        z.einheiten = Some(
            menge(
                pool,
                "SELECT COUNT(*) FROM einsatz_einheit \
                 WHERE einsatz_id = ? AND aufgeloest_at IS NULL",
                einsatz_id,
            )
            .await?,
        );
    }
    if erlaubt.contains("einsatzabschnitte") {
        z.einsatzabschnitte = Some(
            menge(
                pool,
                "SELECT COUNT(*) FROM einsatzabschnitt WHERE einsatz_id = ?",
                einsatz_id,
            )
            .await?,
        );
    }
    if erlaubt.contains("meldungen") {
        z.meldungen = Some(crate::meldung::repo::zaehlen(pool, einsatz_id, jetzt).await?);
    }
    if erlaubt.contains("auftraege") {
        z.auftraege = Some(crate::auftrag::repo::zaehlen(pool, einsatz_id, jetzt).await?);
    }
    if erlaubt.contains("erinnerungen") {
        z.erinnerungen = Some(ErinnerungsZaehler {
            // Automatische Fristen zählen am offenen Bezug, wenn die Person dessen Modul sieht
            // (LLH-1908, `src/AGENTS.md`, „Automatische Fristen stehen am Bezug“).
            faellig: crate::erinnerung::repo::faellige_offene(
                pool,
                einsatz_id,
                jetzt,
                &crate::erinnerung::am_bezug_getragen(|m| {
                    erlaubt.contains(m) && sichtbar.contains(m)
                }),
            )
            .await?,
        });
    }
    if erlaubt.contains("chat") {
        // Rein lesend, ohne das Anlegen des Standardkanals: dieser Abruf läuft bei jedem gezählten
        // Live-Ereignis und darf keine Schreibsperre nehmen.
        z.chat = Some(ChatZaehler {
            ungelesen: crate::chat::repo::ungelesen_gesamt(pool, einsatz_id, benutzer.id).await?,
        });
    }
    if erlaubt.contains("dokumente") {
        // Dasselbe Prädikat wie `dokument::repo::liste`: gelöschte zählen nicht. Den Join auf
        // `anhang` braucht die Zahl nicht — `anhang_id` ist NOT NULL mit ON DELETE CASCADE.
        z.dokumente = Some(
            menge(
                pool,
                "SELECT COUNT(*) FROM einsatz_dokument \
                 WHERE einsatz_id = ? AND geloescht_at IS NULL",
                einsatz_id,
            )
            .await?,
        );
    }
    if erlaubt.contains("lagemeldungen") {
        z.lagemeldungen = Some(LagemeldungsZaehler {
            neu: crate::meldung::repo::count_lage_neu(pool, einsatz_id).await?,
        });
    }
    if erlaubt.contains("nachforderungen") {
        z.nachforderungen =
            Some(crate::nachforderung::repo::zaehlen(pool, einsatz_id, jetzt).await?);
    }
    Ok(z)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::einsatz::modul::MODUL_KEYS;

    #[test]
    fn jedes_feld_ist_ein_modul_key() {
        let voll = ModulZaehlerAnzeige {
            etb: Some(MengenZaehler { gesamt: 1 }),
            personen: Some(MengenZaehler { gesamt: 1 }),
            einheiten: Some(MengenZaehler { gesamt: 1 }),
            einsatzabschnitte: Some(MengenZaehler { gesamt: 1 }),
            meldungen: Some(MeldungsZaehler {
                offen: 1,
                ungesehen: 0,
                bestaetigung_ueberfaellig: 0,
                sofort_offen: 0,
                dringend_offen: 0,
                sofort_aelteste_at: None,
                vorschlaege_offen: 0,
            }),
            auftraege: Some(AuftragsZaehler {
                offen: 1,
                in_arbeit: 0,
                ueberfaellig: 0,
            }),
            erinnerungen: Some(ErinnerungsZaehler { faellig: 1 }),
            chat: Some(ChatZaehler { ungelesen: 1 }),
            dokumente: Some(MengenZaehler { gesamt: 1 }),
            lagemeldungen: Some(LagemeldungsZaehler { neu: 1 }),
            nachforderungen: Some(NachforderungsZaehler {
                offen: 1,
                angefordert: 1,
                zugesagt: 0,
                unterwegs: 0,
                ueberfaellig: 0,
            }),
        };
        let v = serde_json::to_value(&voll).unwrap();
        let felder = v.as_object().unwrap();
        assert_eq!(felder.len(), 11, "{v:?}");
        for feld in felder.keys() {
            assert!(
                MODUL_KEYS.contains(&feld.as_str()),
                "kein Modul-Key: {feld}"
            );
        }
    }

    #[test]
    fn nicht_erlaubtes_modul_fehlt_statt_null() {
        let v = serde_json::to_value(ModulZaehlerAnzeige::default()).unwrap();
        assert!(v.as_object().unwrap().is_empty(), "{v:?}");
    }

    /// Der Server zählt über Gruppen gleicher Merkmale (LFH-935): Gewicht n zählt wie n gleiche
    /// Zeilen, quer über alle Merkmalskombinationen beider Regeln.
    #[test]
    fn gewicht_zaehlt_wie_gleiche_zeilen() {
        use AuftragBearbeitungsstatus as A;
        let mut auftraege = vec![];
        for bs in [
            A::Offen,
            A::InArbeit,
            A::Vollzogen,
            A::Abgenommen,
            A::Aufgehoben,
        ] {
            for ist_ueberfaellig in [false, true] {
                auftraege.push(AuftragsMerkmale {
                    bearbeitungsstatus: bs,
                    ist_ueberfaellig,
                });
            }
        }
        let mut meldungen = vec![];
        for status in [
            MeldungStatus::Neu,
            MeldungStatus::Gesichtet,
            MeldungStatus::InBearbeitung,
            MeldungStatus::Erledigt,
        ] {
            for bits in 0u8..64 {
                meldungen.push(MeldungsMerkmale {
                    status,
                    ist_offen: status != MeldungStatus::Erledigt,
                    bestaetigung_pflicht: bits & 1 != 0,
                    ist_bestaetigt: bits & 2 != 0,
                    ist_ueberfaellig: bits & 4 != 0,
                    eskaliert: bits & 8 != 0,
                    ist_sofort: bits & 16 != 0,
                    ist_dringend: bits & 32 != 0,
                });
            }
        }
        // Gewicht je Kombination unterschiedlich, damit eine vertauschte Zuordnung auffällt.
        let gewicht = |i: usize| i64::try_from(i % 5 + 1).unwrap();
        let ausgeschrieben = |n: i64| usize::try_from(n).unwrap();

        let a_zeilen: Vec<_> = auftraege
            .iter()
            .enumerate()
            .flat_map(|(i, a)| std::iter::repeat_n(*a, ausgeschrieben(gewicht(i))))
            .collect();
        let a_gruppen = auftraege.iter().enumerate().map(|(i, a)| (*a, gewicht(i)));
        assert_eq!(
            zaehle_auftraege_gewichtet(a_gruppen),
            zaehle_auftraege(&a_zeilen)
        );

        let m_zeilen: Vec<_> = meldungen
            .iter()
            .enumerate()
            .flat_map(|(i, m)| std::iter::repeat_n(*m, ausgeschrieben(gewicht(i))))
            .collect();
        let m_gruppen = meldungen.iter().enumerate().map(|(i, m)| (*m, gewicht(i)));
        assert_eq!(
            zaehle_meldungen_gewichtet(m_gruppen),
            zaehle_meldungen(&m_zeilen)
        );

        use NachforderungStatus as N;
        let stati = [
            N::Angefordert,
            N::Zugesagt,
            N::Unterwegs,
            N::Eingetroffen,
            N::Abgelehnt,
            N::Zurueckgezogen,
        ];
        let n_merkmale: Vec<_> = stati
            .iter()
            .flat_map(|s| {
                [false, true].map(|ist_ueberfaellig| NachforderungsMerkmale {
                    status: *s,
                    ist_ueberfaellig,
                })
            })
            .collect();
        let n_zeilen: Vec<_> = n_merkmale
            .iter()
            .enumerate()
            .flat_map(|(i, m)| std::iter::repeat_n(*m, ausgeschrieben(gewicht(i))))
            .collect();
        let n_gruppen = n_merkmale.iter().enumerate().map(|(i, m)| (*m, gewicht(i)));
        assert_eq!(
            zaehle_nachforderungen_gewichtet(n_gruppen),
            zaehle_nachforderungen(&n_zeilen)
        );
    }

    #[test]
    fn nachforderungen_offen_ist_die_summe_der_drei_stufen() {
        use NachforderungStatus as N;
        let m = |status| NachforderungsMerkmale {
            status,
            ist_ueberfaellig: false,
        };
        let z = zaehle_nachforderungen(&[
            m(N::Angefordert),
            m(N::Zugesagt),
            m(N::Zugesagt),
            m(N::Unterwegs),
            m(N::Eingetroffen),
            m(N::Abgelehnt),
            m(N::Zurueckgezogen),
        ]);
        assert_eq!(
            z,
            NachforderungsZaehler {
                offen: 4,
                angefordert: 1,
                zugesagt: 2,
                unterwegs: 1,
                ueberfaellig: 0,
            }
        );
    }

    /// LLH-1145: überfällig zählt nur unter den offenen — ein eingetroffener mit verstrichenem
    /// Eintreffen ist erledigt, auch wenn ein Aufrufer das Flag ungefiltert liefert.
    #[test]
    fn nachforderungen_ueberfaellig_nur_unter_den_offenen() {
        use NachforderungStatus as N;
        let m = |status, ist_ueberfaellig| NachforderungsMerkmale {
            status,
            ist_ueberfaellig,
        };
        let z = zaehle_nachforderungen(&[
            m(N::Zugesagt, true),
            m(N::Unterwegs, true),
            m(N::Unterwegs, false),
            m(N::Eingetroffen, true),
            m(N::Abgelehnt, true),
        ]);
        assert_eq!(z.offen, 3);
        assert_eq!(z.ueberfaellig, 2);
    }

    #[test]
    fn auftrag_offen_folgt_den_phasen_des_frontends() {
        // Literal-Paare wie `AUFTRAG_STATUS` in `frontend/src/kommunikation/phase.ts`.
        assert!(AuftragBearbeitungsstatus::Offen.ist_offen());
        assert!(AuftragBearbeitungsstatus::InArbeit.ist_offen());
        assert!(!AuftragBearbeitungsstatus::Vollzogen.ist_offen());
        assert!(!AuftragBearbeitungsstatus::Abgenommen.ist_offen());
        assert!(!AuftragBearbeitungsstatus::Aufgehoben.ist_offen());
    }
}
