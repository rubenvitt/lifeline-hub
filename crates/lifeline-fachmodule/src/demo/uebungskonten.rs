//! Übungskonten der Demo-Lagen (LLH-2316, ADR-0164): mit Häkchen je Lage „Übung Führung“
//! (Führungspersonal, S2) und „Übung Mitarbeit“, als Mitglieder des Demo-Einsatzes.
//!
//! Dieses Modul sieht **nur Hashes**: die Klartext-Passwörter entstehen in der Route vor der
//! Transaktion und verlassen sie nur in deren Antwort (`routes::demo_daten`). Ein Konto wird nie
//! gelöscht; das Entfernen deaktiviert es und lässt die Marke stehen (`demo::entfernen`), ein
//! späterer Import mit Häkchen nimmt ein so markiertes Konto desselben Namens wieder.

use serde::{Deserialize, Serialize};
use sqlx::SqliteConnection;
use utoipa::ToSchema;

use super::{DemoLage, DemoStammdatenArt};
use crate::auth::konto::{self, NeuesKonto};
use crate::auth::{OrgRolle, SystemRolle};
use crate::einsatz::EinsatzRolle;
use crate::error::AppError;
use crate::fuehrung::{Fuehrungsfunktion, Funktionsangabe};
use crate::wire_enum::wire_enum;

wire_enum! {
    /// Welches der beiden Übungskonten. Wire == `as_str()`.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, ToSchema)]
    pub enum UebungskontoRolle {
        /// Führungspersonal mit Führungsfunktion S2.
        Fuehrung => "fuehrung",
        /// Mitarbeit.
        Mitarbeit => "mitarbeit",
    }
}

/// Ein anzulegendes Übungskonto, mit dem vorab gehashten Einmalpasswort.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UebungskontoVorlage {
    pub rolle: UebungskontoRolle,
    pub passwort_hash: String,
}

/// Ein angelegtes oder wieder genommenes Übungskonto.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UebungskontoErgebnis {
    pub benutzer_id: i64,
    pub benutzername: String,
    pub anzeigename: String,
    pub rolle: UebungskontoRolle,
    /// `true`, wenn ein demo-markiertes Konto desselben Namens wieder genommen wurde.
    pub wieder_genutzt: bool,
    /// Beim Wiedernehmen beendete Sitzungen (`live.melde_sitzung_ende` nach dem Commit).
    pub beendete_sitzungen: Vec<String>,
    /// Beim Wiedernehmen entfernte Passkeys des vorigen Übenden (für die Spur).
    pub passkeys_entfernt: i64,
}

/// Benutzername eines Übungskontos: instanzweit eindeutig über Lage und Organisation.
pub fn benutzername(rolle: UebungskontoRolle, lage: DemoLage, org_id: i64) -> String {
    format!("uebung-{}-{}-{org_id}", rolle.as_str(), lage.as_str())
}

/// Anzeigename eines Übungskontos, z. B. „Übung Führung (Starkregen)“.
pub fn anzeigename(rolle: UebungskontoRolle, lage: DemoLage) -> String {
    let rolle = match rolle {
        UebungskontoRolle::Fuehrung => "Führung",
        UebungskontoRolle::Mitarbeit => "Mitarbeit",
    };
    let lage = match lage {
        DemoLage::Starkregen => "Starkregen",
        DemoLage::Stadtfest => "Stadtfest",
    };
    format!("Übung {rolle} ({lage})")
}

/// Setzt ein wieder genommenes Übungskonto auf Anfang: Rollen und Anzeigename wie neu, TOTP aus
/// samt Sperrzählern und Recovery-Codes, Passkeys weg, neue Oberfläche aus. Sonst käme der vorige
/// Übende per Passkey ohne das neue Einmalpasswort hinein, der nächste scheiterte an fremdem
/// Zweitfaktor oder sähe unerwartet die andere Oberfläche.
/// Liefert die Zahl der entfernten Passkeys.
async fn auf_anfang_tx(
    conn: &mut SqliteConnection,
    benutzer_id: i64,
    anzeigename: &str,
) -> Result<i64, AppError> {
    sqlx::query(
        "UPDATE benutzer SET system_rolle = ?, org_rolle = ?, anzeigename = ?, \
         totp_secret = NULL, totp_aktiviert = 0, totp_letzter_schritt = NULL, \
         totp_fehlversuche = 0, totp_gesperrt_bis = NULL, neue_oberflaeche = 0 WHERE id = ?",
    )
    .bind(SystemRolle::Keiner.as_str())
    .bind(OrgRolle::Keine.as_str())
    .bind(anzeigename)
    .bind(benutzer_id)
    .execute(&mut *conn)
    .await?;
    crate::auth::totp::storage::loesche_recovery_codes(&mut *conn, benutzer_id).await?;
    let passkeys = sqlx::query("DELETE FROM webauthn_credential WHERE benutzer_id = ?")
        .bind(benutzer_id)
        .execute(&mut *conn)
        .await?
        .rows_affected();
    Ok(passkeys as i64)
}

/// Legt die Übungskonten des Imports an oder nimmt demo-markierte Konten desselben Namens wieder
/// (aktiv, neuer Hash, Änderungszwang, Sitzungen enden, auf Anfang gesetzt), markiert sie am Kopf `import_id` und
/// nimmt sie in den Demo-Einsatz auf. Ein nicht markiertes Konto desselben Namens (in jeder
/// Schreibung) oder eines anderer Org bricht mit `Conflict` ab und nennt den Namen.
pub(super) async fn anlegen_tx(
    conn: &mut SqliteConnection,
    org_id: i64,
    import_id: i64,
    einsatz_id: i64,
    lage: DemoLage,
    vorlagen: &[UebungskontoVorlage],
) -> Result<Vec<UebungskontoErgebnis>, AppError> {
    let mut ergebnisse = Vec::with_capacity(vorlagen.len());
    for vorlage in vorlagen {
        let name = benutzername(vorlage.rolle, lage, org_id);
        let anzeige = anzeigename(vorlage.rolle, lage);
        let (benutzer_id, wieder_genutzt, beendete_sitzungen, passkeys_entfernt) =
            match konto::nach_namen_tx(conn, &name).await? {
                None => {
                    let id = konto::anlegen_tx(
                        conn,
                        &NeuesKonto {
                            org_id,
                            anzeigename: &anzeige,
                            benutzername: &name,
                            passwort_hash: &vorlage.passwort_hash,
                            system_rolle: SystemRolle::Keiner,
                            org_rolle: OrgRolle::Keine,
                        },
                    )
                    .await?;
                    (id, false, Vec::new(), 0)
                }
                Some((id, konto_org)) if konto_org == org_id && ist_markiert(conn, id).await? => {
                    let beendet = konto::reaktivieren_tx(conn, id, &vorlage.passwort_hash).await?;
                    let passkeys = auf_anfang_tx(conn, id, &anzeige).await?;
                    (id, true, beendet, passkeys)
                }
                Some(_) => {
                    return Err(AppError::Conflict(format!(
                        "Benutzername „{name}“ ist vergeben und gehört nicht zur Übungslage"
                    )))
                }
            };
        markieren(conn, import_id, benutzer_id).await?;
        let (rolle, funktion) = match vorlage.rolle {
            UebungskontoRolle::Fuehrung => (
                EinsatzRolle::Fuehrungspersonal,
                Some(Funktionsangabe {
                    funktion: Some(Fuehrungsfunktion::S2),
                    text: None,
                }),
            ),
            UebungskontoRolle::Mitarbeit => (EinsatzRolle::Mitarbeit, None),
        };
        let aufgenommen = crate::einsatz::repo::mitglied_aufnehmen_tx(
            conn,
            einsatz_id,
            benutzer_id,
            &rolle.into(),
            funktion.as_ref(),
        )
        .await?;
        if !aufgenommen {
            return Err(AppError::Internal(format!(
                "Demo-Import: Übungskonto {name} nicht in Einsatz {einsatz_id} aufgenommen"
            )));
        }
        ergebnisse.push(UebungskontoErgebnis {
            benutzer_id,
            benutzername: name,
            anzeigename: anzeige,
            rolle: vorlage.rolle,
            wieder_genutzt,
            beendete_sitzungen,
            passkeys_entfernt,
        });
    }
    Ok(ergebnisse)
}

/// Trägt das Konto die Demo-Marke (gleich von welchem Kopf)?
async fn ist_markiert(conn: &mut SqliteConnection, benutzer_id: i64) -> Result<bool, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM demo_herkunft WHERE tabelle = ? AND datensatz_id = ?)",
    )
    .bind(DemoStammdatenArt::Konto.as_str())
    .bind(benutzer_id)
    .fetch_one(&mut *conn)
    .await?)
}

/// Markiert das Konto am Kopf `import_id`. Eine Marke von einem früheren Kopf zieht mit: die
/// Marke überlebt das Entfernen, der Schlüssel `(tabelle, datensatz_id)` ist eindeutig.
async fn markieren(
    conn: &mut SqliteConnection,
    import_id: i64,
    benutzer_id: i64,
) -> Result<(), AppError> {
    sqlx::query(
        "INSERT INTO demo_herkunft (import_id, tabelle, datensatz_id) VALUES (?, ?, ?) \
         ON CONFLICT (tabelle, datensatz_id) DO UPDATE SET import_id = excluded.import_id",
    )
    .bind(import_id)
    .bind(DemoStammdatenArt::Konto.as_str())
    .bind(benutzer_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}
