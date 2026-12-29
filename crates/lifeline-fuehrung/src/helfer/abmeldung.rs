//! Abmelden einer Helfer-Kopplung (LLH-2698): von Logout, „Ich bin raus“, neuem Einlösen und
//! der fernen Kopplung am ELW gemeinsam genutzt.

use crate::error::AppError;
use crate::geraet::repo::{self as geraet_repo};
use crate::helfer::bestaetigung::{self};
use crate::helfer::vermittlung;
use crate::ortung::{self, Ortungsziel};

/// Ergebnis von [`abmelden_tx`]: ETB-Eintrag (nur nach der Bestätigung), Einsatz und Person der
/// abgemeldeten Kopplung.
pub struct Abgemeldet {
    /// Fehlt, wenn die Abmeldung kein ETB schreibt (unbestätigte Kopplung, LLH-2193, oder
    /// [`EtbBeimAbmelden::NurBestaetigt`]).
    pub etb_id: Option<i64>,
    pub einsatz_id: i64,
    pub kopplung_id: i64,
    pub person_id: Option<i64>,
    /// Die mit „Ich bin raus“ entlassene Kraft und was sie außerhalb des Personals trug.
    pub entlassen: Option<(i64, crate::personal::betroffen::Betroffen)>,
    /// Eine vermittelte Kopplung des Hubs (LLH-2392): ihre gemerkte Position fällt.
    pub vermittelt: bool,
}

/// Was eine Abmeldung mit der zugeordneten Kraft macht.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum KraftBeimAbmelden {
    /// Sie bleibt (Abmelden in der App, Logout, neues Einlösen oder Beitreten).
    Bleibt,
    /// „Ich bin raus“ (LLH-2391): eine noch aktive Kraft wird entlassen, Akteur ist das
    /// Gerätekonto. Hat die Leitung sie schon entlassen, bleibt es dabei.
    Entlassen,
}

/// Wann eine Abmeldung einen ETB-Eintrag schreibt.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EtbBeimAbmelden {
    /// Außer für eine unbestätigte Kopplung (Abmelden in der App, Logout, neues Einlösen):
    /// einen unbestätigten Helfer hat noch kein Mensch gesehen (LLH-2193, GER-02).
    AusserUnbestaetigt,
    /// Nur für eine bestätigte Kopplung: eine unbestätigte kennt das ETB noch nicht (zweites
    /// Beitreten desselben Helfergeräts, LLH-2193).
    NurBestaetigt,
}

/// [`abmelden_tx`] für eine Kopplung nach Kennung, mit der Wahl, wann das ETB schreibt und was
/// mit der zugeordneten Kraft geschieht. Mit [`KraftBeimAbmelden::Entlassen`] entlässt sie eine
/// noch aktive Kraft wie `…/stand-down` (`entlassen_tx`, Zeitachse), und der eine ETB-Eintrag
/// nennt beides.
///
/// Eine vermittelte Kopplung am Hub (LLH-2392) endet hier wie jede andere, aber ohne ETB und ohne
/// Entlassen: der Einsatz ist ein Spiegel, beides geschieht am ELW. Dafür geht eine Meldung in
/// den Ausgang, immer, auch über der Grenze des Ausgangs: `raus` nur für „Ich bin raus“
/// ([`KraftBeimAbmelden::Entlassen`]) an einer `aktiv`en Kopplung, sonst `abgemeldet` (Logout,
/// neues Einlösen oder Beitreten, „Ich bin raus“ vor der Bestätigung).
pub async fn abmelden_kopplung_tx(
    conn: &mut sqlx::SqliteConnection,
    einsatz_id: i64,
    kopplung_id: i64,
    geraetekonto: i64,
    etb: EtbBeimAbmelden,
    kraft: KraftBeimAbmelden,
) -> Result<Option<Abgemeldet>, AppError> {
    use crate::personal::disposition_repo;
    let stand = bestaetigung::stand(conn, einsatz_id, kopplung_id).await?;
    if vermittlung::hub::load_vermittelt_an(conn, kopplung_id)
        .await?
        .is_some()
    {
        if !geraet_repo::abmelden(conn, kopplung_id, geraetekonto).await? {
            return Ok(None);
        }
        // Nur „Ich bin raus“ entlässt; Logout, neues Einlösen oder Beitreten nicht (Spec).
        let art = if kraft == KraftBeimAbmelden::Entlassen && stand.ist_aktiv() {
            vermittlung::MeldungArt::Raus
        } else {
            vermittlung::MeldungArt::Abgemeldet
        };
        vermittlung::ausgang::einreihen(conn, kopplung_id, art, serde_json::json!({})).await?;
        return Ok(Some(Abgemeldet {
            etb_id: None,
            einsatz_id,
            kopplung_id,
            person_id: stand.person_id,
            entlassen: None,
            vermittelt: true,
        }));
    }
    let mit_etb = match etb {
        EtbBeimAbmelden::AusserUnbestaetigt => !stand.has_unbestaetigt_zustand(),
        EtbBeimAbmelden::NurBestaetigt => stand.ist_aktiv(),
    };
    // Vor dem Ende gefragt: nur eine bestätigte Kopplung trägt eine Kraft, und nur eine aktive
    // wird entlassen (nach dem Entlassen durch die Leitung kein zweites Mal).
    let zu_entlassen = match (kraft, stand.person_id) {
        (KraftBeimAbmelden::Entlassen, Some(ep_id)) if stand.ist_aktiv() => {
            disposition_repo::lebenszustand_tx(conn, einsatz_id, ep_id)
                .await?
                .is_none()
                .then_some(ep_id)
        }
        _ => None,
    };
    if !geraet_repo::abmelden(conn, kopplung_id, geraetekonto).await? {
        return Ok(None);
    }
    let entlassen = match zu_entlassen {
        Some(ep_id) => {
            let vorher = disposition_repo::load_anzeige_tx(conn, einsatz_id, ep_id, true).await?;
            let betroffen = crate::personal::betroffen::Betroffen::load_entlassen_tx(
                conn,
                einsatz_id,
                ep_id,
                vorher.fahrzeug_id,
            )
            .await?;
            let jetzt = crate::zeit::jetzt();
            disposition_repo::entlassen_tx(conn, einsatz_id, ep_id, geraetekonto, &jetzt).await?;
            Some((ep_id, betroffen))
        }
        None => None,
    };
    let etb_id = if mit_etb {
        let startwert = crate::einsatz::einstellungen::laden_oder_default(&mut *conn, einsatz_id)
            .await?
            .etb_startwert();
        let text = if entlassen.is_some() {
            format!(
                "Helfer „{}“ hat sich abgemeldet und wurde entlassen.",
                stand.anzeigename
            )
        } else {
            format!("Helfer „{}“ hat sich abgemeldet.", stand.anzeigename)
        };
        Some(crate::etb::system_audit_tx(conn, einsatz_id, geraetekonto, startwert, &text).await?)
    } else {
        None
    };
    Ok(Some(Abgemeldet {
        etb_id,
        einsatz_id,
        kopplung_id,
        person_id: stand.person_id,
        entlassen,
        vermittelt: false,
    }))
}

/// [`melde_abgemeldet`] für Wege ohne `AppState` (die ferne Kopplung am ELW, LLH-2392).
pub fn melde_abgemeldet_live(live: &crate::live::LiveHub, a: &Abgemeldet) {
    live.melde_kopplung_ende(a.kopplung_id);
    if let Some(etb_id) = a.etb_id {
        live.publiziere(a.einsatz_id, etb_id);
    }
    live.publiziere_helfer(a.einsatz_id, a.kopplung_id);
    if let Some(pid) = a.person_id {
        ortung::publiziere_live(live, a.einsatz_id, Ortungsziel::Person(pid));
    }
}
