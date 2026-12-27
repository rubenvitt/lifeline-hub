//! Speicher der Unterschriftsschlüssel (`unterschrift_schluessel`, design.md D7, D9).

use super::pruefen::{self, VerifySchluessel};
use super::{
    AufnahmeErklaerung, Gegenzeichnung, LetzterSchluesselHalter, UnterschriftSchluesselAnzeige,
    UnterschriftSchluesselHerkunft, UnterschriftSchluesselLieferung, UnterschriftSchluesselZustand,
    ALG_ES256, TYP_AUFNAHME,
};
use crate::error::AppError;
use crate::instanz::basis32::{fingerabdruck, parse_b64, sha256_b64};
use sqlx::{SqliteConnection, SqlitePool};

/// Eine Zeile, wie sie in der DB steht.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct SchluesselZeile {
    pub id: i64,
    pub org_id: i64,
    pub herkunft: String,
    pub kopplung_org_id: Option<i64>,
    pub fremde_id: Option<i64>,
    pub benutzer_id: Option<i64>,
    pub benutzer_name: String,
    pub credential_id: String,
    pub alg: String,
    pub schluessel: String,
    pub rp_id: String,
    pub origin: String,
    pub bezeichnung: String,
    pub fingerabdruck: String,
    pub zustand: String,
    pub gegenzeichnung: Option<String>,
    pub stand: i64,
    pub erstellt_at: String,
    pub widerrufen_at: Option<String>,
}

/// Höchstzahl gelieferter Unterschriftsschlüssel je Lieferung (`src/AGENTS.md`, Listen von außen):
/// je Grundstock und je Antwort auf eine Meldung, über alle Orgs zusammen. Abgestimmt auf
/// `melden::ANTWORT_MAX` (Test `groesste_antwort_passt_in_die_lesegrenze`). Die Nachlieferung
/// liefert nach `stand` sortiert; was darüber liegt, folgt mit der nächsten Meldung, weil der Stand
/// der Gegenseite mitwandert. Ein Grundstock darüber ist ein 409.
pub const LIEFERUNGEN_MAX: usize = 64;
/// Länge des Inhabernamens an einem Schlüssel; der Anzeigename selbst hat keine Obergrenze, darum
/// wird er beim Registrieren gekürzt.
pub const NAME_MAX: usize = 200;

const SPALTEN: &str = "id, org_id, herkunft, kopplung_org_id, fremde_id, benutzer_id, \
     benutzer_name, credential_id, alg, schluessel, rp_id, origin, bezeichnung, fingerabdruck, \
     zustand, gegenzeichnung, stand, erstellt_at, widerrufen_at";

/// [`SPALTEN`] mit dem Tabellenpräfix `s.`.
const SPALTEN_S: &str = "s.id, s.org_id, s.herkunft, s.kopplung_org_id, s.fremde_id, \
     s.benutzer_id, s.benutzer_name, s.credential_id, s.alg, s.schluessel, s.rp_id, s.origin, \
     s.bezeichnung, s.fingerabdruck, s.zustand, s.gegenzeichnung, s.stand, s.erstellt_at, \
     s.widerrufen_at";

impl SchluesselZeile {
    pub fn zustand(&self) -> UnterschriftSchluesselZustand {
        UnterschriftSchluesselZustand::parse(&self.zustand)
            .unwrap_or(UnterschriftSchluesselZustand::Widerrufen)
    }

    fn gegenzeichnung(&self) -> Option<Gegenzeichnung> {
        self.gegenzeichnung
            .as_deref()
            .and_then(|g| serde_json::from_str(g).ok())
    }

    pub fn lieferung(&self) -> UnterschriftSchluesselLieferung {
        UnterschriftSchluesselLieferung {
            id: self.id,
            benutzer_name: self.benutzer_name.clone(),
            credential_id: self.credential_id.clone(),
            alg: self.alg.clone(),
            schluessel: self.schluessel.clone(),
            rp_id: self.rp_id.clone(),
            origin: self.origin.clone(),
            bezeichnung: self.bezeichnung.clone(),
            zustand: self.zustand(),
            gegenzeichnung: self.gegenzeichnung(),
            stand: self.stand,
            aufnahme_org: None,
        }
    }

    pub fn pruef_schluessel(&self) -> VerifySchluessel<'_> {
        VerifySchluessel {
            credential_id: &self.credential_id,
            schluessel: &self.schluessel,
            rp_id: &self.rp_id,
            origin: &self.origin,
        }
    }
}

/// Nächster `stand` der lokalen Schlüssel einer Org: der größere Wert aus „höchster + 1“ und den
/// Unix-Sekunden jetzt. So liegt nach dem Zurückspielen einer Sicherung jeder neue Stand über dem,
/// was das Gegenüber schon übernommen hat (LLH-1853, design.md D1 der Change
/// `cz5332jn-unterschrift-stammdaten-nach-restore`). Dieselbe Zählung trägt `weiter_stand` der
/// übernommenen Schlüssel, die diese Instanz über eine Direktkopplung weiterreicht (LLH-1678,
/// design.md D6); „höchster“ zählt sie mit.
async fn next_stand(conn: &mut SqliteConnection, org_id: i64) -> Result<i64, AppError> {
    next_stand_um(conn, org_id, chrono::Utc::now().timestamp()).await
}

/// [`next_stand`] mit gesetzter Uhr (Unix-Sekunden).
async fn next_stand_um(
    conn: &mut SqliteConnection,
    org_id: i64,
    jetzt_s: i64,
) -> Result<i64, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT MAX(MAX(COALESCE(MAX(stand), 0) + 1, ?), \
                    (SELECT COALESCE(MAX(weiter_stand), 0) + 1 FROM unterschrift_schluessel \
                     WHERE org_id = ?2)) \
         FROM unterschrift_schluessel WHERE org_id = ?2 AND herkunft = 'lokal'",
    )
    .bind(jetzt_s)
    .bind(org_id)
    .fetch_one(&mut *conn)
    .await?)
}

/// Höchster Stand, den diese Instanz für eine Org je vergeben hat: `stand` der lokalen und
/// `weiter_stand` der weitergereichten Schlüssel (LLH-1678), 0 ohne Schlüssel. Bis dahin gilt die
/// erste Lieferung über eine Direktkopplung als Grundstock, und darüber zeigt ein gemeldeter Stand
/// einen Rückschritt (LLH-1853).
pub async fn load_hoechster_stand(
    conn: &mut SqliteConnection,
    org_id: i64,
) -> Result<i64, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT MAX(COALESCE((SELECT MAX(stand) FROM unterschrift_schluessel \
                               WHERE org_id = ?1 AND herkunft = 'lokal'), 0), \
                      COALESCE((SELECT MAX(weiter_stand) FROM unterschrift_schluessel \
                               WHERE org_id = ?1), 0))",
    )
    .bind(org_id)
    .fetch_one(&mut *conn)
    .await?)
}

/// Netz nach einem Rückschritt (LLH-1853, design.md D2): stempelt die gültigen und widerrufenen
/// lokalen Schlüssel der Org in der Reihenfolge ihres Stands neu auf `gemeldet + 1, + 2, …`, damit
/// die nächste Nachlieferung sie erneut liefert. Wartende bleiben, sie gehen nicht hinaus. Liefert
/// die Zahl der neu gestempelten. Übernommene Schlüssel, die eine Direktkopplung weiterreicht,
/// bekommen ebenso einen neuen `weiter_stand` (LLH-1678, design.md D6).
pub async fn renew_schluessel_stand_ueber(
    conn: &mut SqliteConnection,
    org_id: i64,
    gemeldet: i64,
) -> Result<usize, AppError> {
    let zeilen: Vec<(i64, bool)> = sqlx::query_as(
        "SELECT id, herkunft = 'lokal' FROM unterschrift_schluessel WHERE org_id = ? \
         AND zustand IN ('gueltig', 'widerrufen') \
         AND (herkunft = 'lokal' OR weiter_stand IS NOT NULL) \
         ORDER BY CASE WHEN herkunft = 'lokal' THEN stand ELSE weiter_stand END, id",
    )
    .bind(org_id)
    .fetch_all(&mut *conn)
    .await?;
    for (n, (id, lokal)) in (1i64..).zip(&zeilen) {
        let sql = if *lokal {
            "UPDATE unterschrift_schluessel SET stand = ? WHERE id = ?"
        } else {
            "UPDATE unterschrift_schluessel SET weiter_stand = ? WHERE id = ?"
        };
        sqlx::query(sql)
            .bind(gemeldet + n)
            .bind(id)
            .execute(&mut *conn)
            .await?;
    }
    Ok(zeilen.len())
}

/// Hat die Org eine Kopplung, in der eine andere Instanz ihre Schlüssel bekommt (wir stellen aus,
/// das Gegenüber meldet sich)?
pub async fn is_org_verteilt(conn: &mut SqliteConnection, org_id: i64) -> Result<bool, AppError> {
    let n: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM instanz_kopplung_org o JOIN instanz_kopplung k ON k.id = o.kopplung_id \
         WHERE o.org_id = ? AND o.widerrufen_at IS NULL AND k.richtung = 'wird_gemeldet' \
         AND k.zustand IN ('angebahnt', 'aktiv')",
    )
    .bind(org_id)
    .fetch_one(&mut *conn)
    .await?;
    Ok(n > 0)
}

/// Was beim Registrieren feststeht.
#[derive(Debug, Clone)]
pub struct NeuerSchluessel<'a> {
    pub org_id: i64,
    pub benutzer_id: i64,
    pub benutzer_name: &'a str,
    pub credential_id: &'a str,
    /// SEC1-Punkt, Base64url.
    pub schluessel: &'a str,
    pub rp_id: &'a str,
    pub origin: &'a str,
    pub bezeichnung: &'a str,
}

/// Legt einen lokal registrierten Schlüssel an. Gültig sofort, solange die Org ihre Schlüssel an
/// keine gekoppelte Instanz verteilt; sonst wartet er auf eine Gegenzeichnung (Spec
/// `org-admin-unterschrift`).
pub async fn create_lokal(
    conn: &mut SqliteConnection,
    neu: &NeuerSchluessel<'_>,
) -> Result<i64, AppError> {
    // Alles, was hier gespeichert wird, geht später mit jeder Lieferung hinaus und muss in
    // `melden::ANTWORT_MAX` passen (Test `groesste_antwort_passt_in_die_lesegrenze`).
    if neu.credential_id.len() > super::pruefen::CREDENTIAL_ID_MAX {
        return Err(AppError::Validation(
            "Die Kennung des Passkeys ist zu lang.".into(),
        ));
    }
    let benutzer_name: String = neu.benutzer_name.chars().take(NAME_MAX).collect();
    let zustand = if is_org_verteilt(conn, neu.org_id).await? {
        UnterschriftSchluesselZustand::WartetAufGegenzeichnung
    } else {
        UnterschriftSchluesselZustand::Gueltig
    };
    let stand = next_stand(conn, neu.org_id).await?;
    let fp = parse_b64(neu.schluessel)
        .map(|b| fingerabdruck(&b))
        .ok_or_else(|| AppError::Internal("Schlüssel unlesbar".into()))?;
    Ok(sqlx::query_scalar(
        "INSERT INTO unterschrift_schluessel (org_id, herkunft, benutzer_id, benutzer_name, \
         credential_id, alg, schluessel, rp_id, origin, bezeichnung, fingerabdruck, zustand, stand) \
         VALUES (?, 'lokal', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
    )
    .bind(neu.org_id)
    .bind(neu.benutzer_id)
    .bind(&benutzer_name)
    .bind(neu.credential_id)
    .bind(ALG_ES256)
    .bind(neu.schluessel)
    .bind(neu.rp_id)
    .bind(neu.origin)
    .bind(neu.bezeichnung)
    .bind(fp)
    .bind(zustand.as_str())
    .bind(stand)
    .fetch_one(&mut *conn)
    .await?)
}

/// Ein Schlüssel der Org (beliebiger Herkunft); 404, wenn er nicht zur Org gehört.
pub async fn load(
    conn: &mut SqliteConnection,
    org_id: i64,
    id: i64,
) -> Result<SchluesselZeile, AppError> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {SPALTEN} FROM unterschrift_schluessel WHERE id = ? AND org_id = ?"
    )))
    .bind(id)
    .bind(org_id)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(AppError::NotFound)
}

/// Gültige lokale Schlüssel eines Benutzers.
pub async fn list_gueltige_eigene(
    conn: &mut SqliteConnection,
    benutzer_id: i64,
) -> Result<Vec<SchluesselZeile>, AppError> {
    Ok(sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {SPALTEN} FROM unterschrift_schluessel WHERE benutzer_id = ? \
         AND herkunft = 'lokal' AND zustand = 'gueltig' ORDER BY id"
    )))
    .bind(benutzer_id)
    .fetch_all(&mut *conn)
    .await?)
}

/// Ein gültiger Schlüssel der Org mit dieser Credential-ID, lokal oder vom Gegenüber geliefert
/// und bestätigt: Prüfer einer Notübernahme (LLH-1491). Ein wartender, abgelehnter oder
/// widerrufener zählt nie (`src/AGENTS.md`, „Instanzkopplung“).
pub async fn find_gueltig_der_org(
    conn: &mut SqliteConnection,
    org_id: i64,
    credential_id: &str,
) -> Result<Option<SchluesselZeile>, AppError> {
    Ok(sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {SPALTEN} FROM unterschrift_schluessel WHERE org_id = ? AND credential_id = ? \
         AND zustand = 'gueltig' ORDER BY id LIMIT 1"
    )))
    .bind(org_id)
    .bind(credential_id)
    .fetch_optional(&mut *conn)
    .await?)
}

/// Setzt einen wartenden Schlüssel nach geprüfter Gegenzeichnung auf gültig.
pub async fn save_gegenzeichnung(
    conn: &mut SqliteConnection,
    org_id: i64,
    id: i64,
    gegenzeichnung: &Gegenzeichnung,
) -> Result<(), AppError> {
    let stand = next_stand(conn, org_id).await?;
    let n = sqlx::query(
        "UPDATE unterschrift_schluessel SET zustand = 'gueltig', gegenzeichnung = ?, stand = ? \
         WHERE id = ? AND org_id = ? AND herkunft = 'lokal' AND zustand = 'wartet_auf_gegenzeichnung'",
    )
    .bind(serde_json::to_string(gegenzeichnung).expect("serialisierbar"))
    .bind(stand)
    .bind(id)
    .bind(org_id)
    .execute(&mut *conn)
    .await?
    .rows_affected();
    if n != 1 {
        return Err(AppError::Conflict(
            "Der Schlüssel wartet nicht (mehr) auf eine Gegenzeichnung.".into(),
        ));
    }
    Ok(())
}

/// Ist `id` der letzte gültige lokale Schlüssel einer Org, die ihre Schlüssel verteilt?
pub async fn is_letzter_bei_kopplung(
    conn: &mut SqliteConnection,
    org_id: i64,
    id: i64,
) -> Result<bool, AppError> {
    if !is_org_verteilt(conn, org_id).await? {
        return Ok(false);
    }
    let andere: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM unterschrift_schluessel WHERE org_id = ? AND herkunft = 'lokal' \
         AND zustand = 'gueltig' AND id <> ?",
    )
    .bind(org_id)
    .bind(id)
    .fetch_one(&mut *conn)
    .await?;
    Ok(andere == 0)
}

/// Passen `eingabe` und die letzten vier Zeichen des Fingerabdrucks zusammen? Trennzeichen,
/// Leerraum und Groß- und Kleinschreibung zählen nicht (design.md D3).
pub fn is_fingerabdruck_ende(fingerabdruck: &str, eingabe: &str) -> bool {
    let norm = |t: &str| -> String {
        t.chars()
            .filter(char::is_ascii_alphanumeric)
            .map(|c| c.to_ascii_uppercase())
            .collect()
    };
    let eingabe = norm(eingabe);
    eingabe.len() == 4 && norm(fingerabdruck).ends_with(&eingabe)
}

/// Bestätigt einen vom Gegenüber gelieferten, wartenden Schlüssel der Org (LLH-1605); `false`,
/// wenn er nicht (mehr) wartet. Der bedingte `UPDATE` macht einen doppelten Klick wirkungslos.
pub async fn confirm(
    conn: &mut SqliteConnection,
    org_id: i64,
    id: i64,
    benutzer_id: i64,
    jetzt: &str,
) -> Result<bool, AppError> {
    decide(
        conn,
        org_id,
        id,
        UnterschriftSchluesselZustand::Gueltig,
        benutzer_id,
        jetzt,
    )
    .await
}

/// Weist einen vom Gegenüber gelieferten, wartenden Schlüssel der Org zurück; er wird nie gültig.
pub async fn reject(
    conn: &mut SqliteConnection,
    org_id: i64,
    id: i64,
    benutzer_id: i64,
    jetzt: &str,
) -> Result<bool, AppError> {
    decide(
        conn,
        org_id,
        id,
        UnterschriftSchluesselZustand::Abgelehnt,
        benutzer_id,
        jetzt,
    )
    .await
}

async fn decide(
    conn: &mut SqliteConnection,
    org_id: i64,
    id: i64,
    zustand: UnterschriftSchluesselZustand,
    benutzer_id: i64,
    jetzt: &str,
) -> Result<bool, AppError> {
    let weiter = next_stand(conn, org_id).await?;
    let n = sqlx::query(
        "UPDATE unterschrift_schluessel SET zustand = ?, entschieden_at = ?, entschieden_von = ?, \
         weiter_stand = ? WHERE id = ? AND org_id = ? AND herkunft = 'gegenueber' \
         AND zustand = 'wartet_auf_bestaetigung'",
    )
    .bind(zustand.as_str())
    .bind(jetzt)
    .bind(benutzer_id)
    .bind(weiter)
    .bind(id)
    .bind(org_id)
    .execute(&mut *conn)
    .await?
    .rows_affected();
    Ok(n == 1)
}

/// Widerruft jede weitere Zeile der Org mit derselben Credential-ID (LLH-1678, design.md D6; Spec
/// `org-admin-unterschrift`, „Ein Widerruf gilt für den Schlüssel, nicht für die Lieferung“): Ein
/// Schlüssel, den diese Instanz über mehrere Kopplungen kennt, gilt nach seinem Widerruf über
/// keine mehr. Jede Zeile bekommt einen neuen Stand, damit der Widerruf weiterwandert.
async fn widerrufe_credential(
    conn: &mut SqliteConnection,
    org_id: i64,
    credential_id: &str,
    jetzt: &str,
) -> Result<(), AppError> {
    let ids: Vec<(i64, String)> = sqlx::query_as(
        "SELECT id, herkunft FROM unterschrift_schluessel WHERE org_id = ? AND credential_id = ? \
         AND zustand NOT IN ('widerrufen', 'abgelehnt') AND herkunft = 'gegenueber'",
    )
    .bind(org_id)
    .bind(credential_id)
    .fetch_all(&mut *conn)
    .await?;
    for (id, herkunft) in ids {
        let stand = next_stand(conn, org_id).await?;
        let spalte = if herkunft == "lokal" {
            "stand"
        } else {
            "weiter_stand"
        };
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE unterschrift_schluessel SET zustand = 'widerrufen', \
             widerrufen_at = COALESCE(widerrufen_at, ?), {spalte} = ? WHERE id = ?"
        )))
        .bind(jetzt)
        .bind(stand)
        .bind(id)
        .execute(&mut *conn)
        .await?;
    }
    Ok(())
}

/// Widerruft einen lokalen Schlüssel; `false`, wenn er schon widerrufen war.
pub async fn widerrufen(
    conn: &mut SqliteConnection,
    org_id: i64,
    id: i64,
    jetzt: &str,
) -> Result<bool, AppError> {
    let stand = next_stand(conn, org_id).await?;
    let n = sqlx::query(
        "UPDATE unterschrift_schluessel SET zustand = 'widerrufen', widerrufen_at = ?, stand = ? \
         WHERE id = ? AND org_id = ? AND herkunft = 'lokal' AND zustand <> 'widerrufen'",
    )
    .bind(jetzt)
    .bind(stand)
    .bind(id)
    .bind(org_id)
    .execute(&mut *conn)
    .await?
    .rows_affected();
    if n == 1 {
        let credential: String =
            sqlx::query_scalar("SELECT credential_id FROM unterschrift_schluessel WHERE id = ?")
                .bind(id)
                .fetch_one(&mut *conn)
                .await?;
        widerrufe_credential(conn, org_id, &credential, jetzt).await?;
    }
    Ok(n == 1)
}

/// Widerruft alle Schlüssel eines Benutzers (Deaktivieren, Herabstufen; im selben Commit wie die
/// Änderung am Konto). Liefert die widerrufenen Fingerabdrücke.
pub async fn alle_des_benutzers_widerrufen(
    conn: &mut SqliteConnection,
    benutzer_id: i64,
    jetzt: &str,
) -> Result<Vec<String>, AppError> {
    let zeilen: Vec<(i64, i64, String)> = sqlx::query_as(
        "SELECT id, org_id, fingerabdruck FROM unterschrift_schluessel WHERE benutzer_id = ? \
         AND herkunft = 'lokal' AND zustand <> 'widerrufen'",
    )
    .bind(benutzer_id)
    .fetch_all(&mut *conn)
    .await?;
    let mut aus = Vec::with_capacity(zeilen.len());
    for (id, org_id, fp) in zeilen {
        if widerrufen(conn, org_id, id, jetzt).await? {
            aus.push(fp);
        }
    }
    Ok(aus)
}

/// Grundstock beim Koppeln: alle gültigen lokalen Schlüssel der Org und der höchste Stand. Mehr
/// als [`LIEFERUNGEN_MAX`] sind ein 409 statt eines abgeschnittenen Grundstocks: was danach mit der
/// Nachlieferung käme, bräuchte eine Gegenzeichnung, die ein Schlüssel aus der Zeit vor der
/// Kopplung nicht hat, und ginge still verloren. Über eine Direktkopplung (`weiter`) gehören die
/// gültigen übernommenen Schlüssel dazu, ohne die der Zuordnung `weiter` selbst (LLH-1678,
/// design.md D6).
pub async fn grundstock(
    conn: &mut SqliteConnection,
    org_id: i64,
    weiter: Weiter,
) -> Result<(Vec<UnterschriftSchluesselLieferung>, i64), AppError> {
    let zeilen = list_lieferbar(conn, org_id, 0, LIEFERUNGEN_MAX + 1, weiter, true).await?;
    if zeilen.len() > LIEFERUNGEN_MAX {
        return Err(AppError::Conflict(format!(
            "Die Organisation hat mehr als {LIEFERUNGEN_MAX} gültige Unterschriftsschlüssel. \
             Bitte vor dem Koppeln die überzähligen widerrufen."
        )));
    }
    let stand = next_stand(conn, org_id).await? - 1;
    Ok((zeilen, stand))
}

/// Nachlieferung beim Melden: was sich an gültigen oder widerrufenen lokalen Schlüsseln der Org
/// seit `seit` geändert hat, höchstens `hoechstens` (gedeckelt auf [`LIEFERUNGEN_MAX`]). Wartende
/// gehen nie hinaus. Über eine Direktkopplung (`weiter`) auch die übernommenen Schlüssel, deren
/// `weiter_stand` über `seit` liegt (LLH-1678, design.md D6).
pub async fn nachlieferung(
    conn: &mut SqliteConnection,
    org_id: i64,
    seit: i64,
    hoechstens: usize,
    weiter: Weiter,
) -> Result<Vec<UnterschriftSchluesselLieferung>, AppError> {
    list_lieferbar(
        conn,
        org_id,
        seit,
        hoechstens.min(LIEFERUNGEN_MAX),
        weiter,
        false,
    )
    .await
}

/// Ob eine Lieferung übernommene Schlüssel weiterreicht (LLH-1678, design.md D6).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Weiter {
    /// Standardkopplung: nur hier registrierte Schlüssel.
    NurLokal,
    /// Direktkopplung: auch übernommene, außer denen, die über diese Org-Zuordnung kamen.
    AusserZuordnung(i64),
}

/// Lieferbare Schlüssel nach ihrem Stand in der Zählung dieser Instanz (`stand` der lokalen,
/// `weiter_stand` der übernommenen). `nur_gueltig` für den Grundstock, sonst auch widerrufene.
async fn list_lieferbar(
    conn: &mut SqliteConnection,
    org_id: i64,
    seit: i64,
    limit: usize,
    weiter: Weiter,
    nur_gueltig: bool,
) -> Result<Vec<UnterschriftSchluesselLieferung>, AppError> {
    let zustaende = if nur_gueltig {
        "('gueltig')"
    } else {
        "('gueltig', 'widerrufen')"
    };
    let ausser = match weiter {
        Weiter::NurLokal => None,
        Weiter::AusserZuordnung(ko) => Some(ko),
    };
    let zeilen: Vec<(SchluesselZeile, i64, Option<String>)> = {
        let rows: Vec<WeiterZeile> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT {SPALTEN_S}, \
                    CASE WHEN s.herkunft = 'lokal' THEN s.stand ELSE s.weiter_stand END \
                        AS lieferstand, \
                    CASE WHEN s.herkunft = 'lokal' THEN NULL ELSE o.fremde_org_kennung END \
                        AS aufnahme_org \
             FROM unterschrift_schluessel s \
             LEFT JOIN instanz_kopplung_org o ON o.id = s.kopplung_org_id \
             LEFT JOIN instanz_kopplung k ON k.id = o.kopplung_id \
             WHERE s.org_id = ?1 AND s.zustand IN {zustaende} \
               AND (s.herkunft = 'lokal' \
                    OR (?2 IS NOT NULL AND s.herkunft = 'gegenueber' \
                        AND s.weiter_stand IS NOT NULL AND s.kopplung_org_id <> ?2 \
                        AND NOT (k.richtung = 'wird_gemeldet' AND k.art = 'standard'))) \
               AND CASE WHEN s.herkunft = 'lokal' THEN s.stand ELSE s.weiter_stand END > ?3 \
             ORDER BY lieferstand, s.id LIMIT ?4"
        )))
        .bind(org_id)
        .bind(ausser)
        .bind(seit)
        .bind(limit as i64)
        .fetch_all(&mut *conn)
        .await?;
        rows.into_iter()
            .map(|r| (r.zeile, r.lieferstand, r.aufnahme_org))
            .collect()
    };
    Ok(zeilen
        .into_iter()
        .map(|(z, stand, aufnahme_org)| {
            let mut l = z.lieferung();
            l.stand = stand;
            l.aufnahme_org = aufnahme_org;
            l
        })
        .collect())
}

/// Eine lieferbare Zeile samt ihrem Stand in der Zählung dieser Instanz.
#[derive(sqlx::FromRow)]
struct WeiterZeile {
    #[sqlx(flatten)]
    zeile: SchluesselZeile,
    lieferstand: i64,
    aufnahme_org: Option<String>,
}

/// Höchstzahl ids im Bestand je Org (`src/AGENTS.md`, Listen von außen); darüber geht keiner.
pub const BESTAND_MAX: usize = 1024;

/// Bestand beim Melden (LLH-1871, design.md D1 der Change
/// `n2ge2224-reste-nach-restore-abraeumen`): die ids der gültigen Schlüssel der Org, die hier
/// lieferbar sind, aufsteigend: die lokalen und über eine Direktkopplung (`weiter`) auch die
/// weitergereichten, mit demselben Filter wie [`nachlieferung`] (LLH-1678). Sonst widerriefe die
/// Gegenseite jeden weitergereichten Schlüssel als „nicht mehr geführt“. Was die Gegenseite von
/// hier gültig hat und hier fehlt, gilt dort nicht mehr. `None` über [`BESTAND_MAX`].
pub async fn load_bestand(
    conn: &mut SqliteConnection,
    org_id: i64,
    weiter: Weiter,
) -> Result<Option<Vec<i64>>, AppError> {
    let ausser = match weiter {
        Weiter::NurLokal => None,
        Weiter::AusserZuordnung(ko) => Some(ko),
    };
    let ids: Vec<i64> = sqlx::query_scalar(
        "SELECT s.id FROM unterschrift_schluessel s \
         LEFT JOIN instanz_kopplung_org o ON o.id = s.kopplung_org_id \
         LEFT JOIN instanz_kopplung k ON k.id = o.kopplung_id \
         WHERE s.org_id = ?1 AND s.zustand = 'gueltig' \
           AND (s.herkunft = 'lokal' \
                OR (?2 IS NOT NULL AND s.herkunft = 'gegenueber' \
                    AND s.weiter_stand IS NOT NULL AND s.kopplung_org_id <> ?2 \
                    AND NOT (k.richtung = 'wird_gemeldet' AND k.art = 'standard'))) \
         ORDER BY s.id LIMIT ?3",
    )
    .bind(org_id)
    .bind(ausser)
    .bind(BESTAND_MAX as i64 + 1)
    .fetch_all(&mut *conn)
    .await?;
    if ids.len() > BESTAND_MAX {
        tracing::warn!(
            org_id,
            "Mehr gültige Unterschriftsschlüssel, als der Bestand trägt"
        );
        return Ok(None);
    }
    Ok(Some(ids))
}

/// Ein Schlüssel vom Gegenüber, den [`revoke_fehlende`] widerrufen hat.
#[derive(Debug, Clone, PartialEq, Eq, sqlx::FromRow)]
pub struct NichtGefuehrt {
    pub benutzer_name: String,
    pub fingerabdruck: String,
}

/// Widerruft jeden gültigen oder wartenden Schlüssel der Zuordnung, dessen id im Bestand des
/// Gegenübers fehlt: Das Gegenüber führt ihn nicht mehr, etwa nach dem Zurückspielen einer
/// Sicherung (LLH-1871, design.md D2). Ein abgelehnter bleibt es; der Stand bleibt.
pub async fn revoke_fehlende(
    conn: &mut SqliteConnection,
    kopplung_org_id: i64,
    bestand: &[i64],
    jetzt: &str,
) -> Result<Vec<NichtGefuehrt>, AppError> {
    let liste = serde_json::to_string(bestand)
        .map_err(|e| AppError::Internal(format!("Bestand nicht lesbar: {e}")))?;
    Ok(sqlx::query_as(
        "UPDATE unterschrift_schluessel SET zustand = 'widerrufen', \
         widerrufen_at = COALESCE(widerrufen_at, ?) \
         WHERE kopplung_org_id = ? AND herkunft = 'gegenueber' \
         AND zustand IN ('gueltig', 'wartet_auf_bestaetigung') \
         AND fremde_id NOT IN (SELECT value FROM json_each(?)) \
         RETURNING benutzer_name, fingerabdruck",
    )
    .bind(jetzt)
    .bind(kopplung_org_id)
    .bind(liste)
    .fetch_all(&mut *conn)
    .await?)
}

/// Ein vom Gegenüber gelieferter Schlüssel, den diese Instanz verworfen hat.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Abgelehnt {
    pub fingerabdruck: String,
    pub benutzer_name: String,
    pub grund: String,
}

/// Grenzen der Felder eines gelieferten Schlüssels (Review vor dem PR): Was hier gespeichert wird,
/// geht über eine Direktkopplung weiter und muss in jede Lieferung passen
/// (`melden::tests::groesste_anfrage_passt_in_die_grenze`). Dieselben Grenzen wie beim
/// Registrieren und Gegenzeichnen.
fn check_felder(l: &UnterschriftSchluesselLieferung) -> Result<(), String> {
    use super::pruefen::{
        AUTHENTICATOR_DATA_MAX, CLIENT_DATA_JSON_MAX, CREDENTIAL_ID_MAX, SIGNATUR_MAX,
    };
    let zeichen = |t: &str| t.chars().count();
    let ok = l.credential_id.len() <= CREDENTIAL_ID_MAX
        && zeichen(&l.benutzer_name) <= NAME_MAX
        && zeichen(&l.bezeichnung) <= crate::auth::unterschrift::BEZEICHNUNG_MAX
        && l.schluessel.len() <= SCHLUESSEL_MAX
        && l.rp_id.len() <= RP_ID_MAX
        && l.origin.len() <= ORIGIN_MAX
        && l.aufnahme_org
            .as_deref()
            .is_none_or(|o| o.len() <= ORG_KENNUNG_MAX)
        && l.gegenzeichnung.as_ref().is_none_or(|g| {
            g.erklaerung.len() <= ERKLAERUNG_MAX
                && g.unterzeichner_credential_id.len() <= CREDENTIAL_ID_MAX
                && g.assertion.credential_id.len() <= CREDENTIAL_ID_MAX
                && g.assertion.authenticator_data.len() <= AUTHENTICATOR_DATA_MAX
                && g.assertion.client_data_json.len() <= CLIENT_DATA_JSON_MAX
                && g.assertion.signatur.len() <= SIGNATUR_MAX
        });
    if ok {
        Ok(())
    } else {
        Err("Felder über den Grenzen".into())
    }
}

/// Grenzen gelieferter Felder ([`check_felder`]): SEC1-Punkt P-256 unkomprimiert in Base64url (87),
/// RP-ID als DNS-Name (253), Origin mit Schema und Port, Org-Kennung `<instanz>/<id>`, Erklärung
/// der Aufnahme.
const SCHLUESSEL_MAX: usize = 128;
const RP_ID_MAX: usize = 253;
const ORIGIN_MAX: usize = 300;
const ORG_KENNUNG_MAX: usize = 128;
const ERKLAERUNG_MAX: usize = 4096;

/// Wohin gelieferte Schlüssel gehören: welche Org-Zuordnung, welche lokale Org, welche Org dort.
#[derive(Debug, Clone, Copy)]
pub struct Ziel<'a> {
    pub kopplung_org_id: i64,
    pub org_id: i64,
    pub fremde_org_kennung: &'a str,
    /// Direktkopplung: gelieferte Schlüssel dürfen weitergereicht sein (`aufnahme_org`, LLH-1678).
    pub vor_ort: bool,
}

/// Warum eine Gegenzeichnung nicht trägt.
enum Unbelegt {
    /// Endgültig: der Schlüssel wird verworfen und als abgelehnt gemeldet.
    Verwerfen(String),
    /// Echt unterschrieben von einem hier bekannten Schlüssel, der noch auf Bestätigung wartet:
    /// der Schlüssel kommt mit der nächsten Meldung wieder und trägt, sobald der Unterzeichner
    /// hier bestätigt ist. Ein wartender zählt dabei nie als Gegenzeichnung.
    Zurueckstellen,
}

/// Prüft eine Gegenzeichnung gegen die schon bekannten Schlüssel dieser Org-Zuordnung. Tragen
/// kann nur ein gültiger Unterzeichner.
fn check_gegenzeichnung(
    l: &UnterschriftSchluesselLieferung,
    ziel: &Ziel<'_>,
    bekannte: &[SchluesselZeile],
) -> Result<(), Unbelegt> {
    let verwerfen = |grund: &str| Unbelegt::Verwerfen(grund.to_string());
    let g = l
        .gegenzeichnung
        .as_ref()
        .ok_or_else(|| verwerfen("ohne Gegenzeichnung"))?;
    let e: AufnahmeErklaerung =
        serde_json::from_str(&g.erklaerung).map_err(|_| verwerfen("Erklärung unlesbar"))?;
    let schluessel_bytes =
        parse_b64(&l.schluessel).ok_or_else(|| verwerfen("Schlüssel unlesbar"))?;
    // Weitergereicht über eine Direktkopplung: die Erklärung nennt die Org, unter der die
    // weiterreichende Instanz den Schlüssel bekam (LLH-1678, design.md D6).
    let org = match (&l.aufnahme_org, ziel.vor_ort) {
        (Some(o), true) => o.as_str(),
        _ => ziel.fremde_org_kennung,
    };
    if e.typ != TYP_AUFNAHME
        || e.org != org
        || e.credential_id != l.credential_id
        || e.schluessel_hash != sha256_b64(&schluessel_bytes)
        || e.rp_id != l.rp_id
        || e.origin != l.origin
        || e.alg != l.alg
    {
        return Err(verwerfen("Erklärung passt nicht zum Schlüssel"));
    }
    let mit_credential = |zustand: UnterschriftSchluesselZustand| {
        bekannte
            .iter()
            .find(|b| b.credential_id == g.unterzeichner_credential_id && b.zustand() == zustand)
    };
    let (unterzeichner, wartet) = match (
        mit_credential(UnterschriftSchluesselZustand::Gueltig),
        mit_credential(UnterschriftSchluesselZustand::WartetAufBestaetigung),
    ) {
        (Some(u), _) => (u, false),
        (None, Some(u)) => (u, true),
        (None, None) => return Err(verwerfen("gegengezeichnet von einem unbekannten Schlüssel")),
    };
    pruefen::verify(
        &g.erklaerung,
        &g.assertion,
        &unterzeichner.pruef_schluessel(),
    )
    .map_err(|f| Unbelegt::Verwerfen(format!("Gegenzeichnung ungültig: {f}")))?;
    if wartet {
        return Err(Unbelegt::Zurueckstellen);
    }
    Ok(())
}

/// Übernimmt gelieferte Schlüssel (design.md D7). `grundstock = true` nur beim Koppeln: dann
/// gilt, was der durch den Code gebundene Aussteller liefert. Sonst braucht ein neuer Schlüssel die
/// Gegenzeichnung eines bekannten; ein Widerruf gilt ohne. Liefert die verworfenen Schlüssel.
pub async fn accept_lieferungen(
    conn: &mut SqliteConnection,
    ziel: &Ziel<'_>,
    lieferungen: &[UnterschriftSchluesselLieferung],
    grundstock: bool,
    jetzt: &str,
) -> Result<Vec<Abgelehnt>, AppError> {
    let bis = grundstock.then_some(i64::MAX);
    accept_lieferungen_bis(
        conn,
        ziel,
        lieferungen,
        bis,
        GegenzeichnungPflicht::Pflicht,
        jetzt,
    )
    .await
}

/// Ob ein nachgelieferter Schlüssel eine Gegenzeichnung braucht (LLH-1678, design.md D6).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GegenzeichnungPflicht {
    /// Wie bisher: nur mit Gegenzeichnung eines hier gültigen Schlüssels dieser Zuordnung.
    Pflicht,
    /// Schlüssel der meldenden Seite einer Standardkopplung (der ELW am Hub): Der ELW zeichnet
    /// seine Schlüssel nicht gegen, also wartet jeder ohne Prüfung auf die Bestätigung eines
    /// Admins hier. Sie dienen nur der Prüfung einer Notübernahme zwischen zwei ELW.
    NurBestaetigung,
}

/// Wie [`accept_lieferungen`], aber als Grundstock gilt nur, was bis `grundstock_bis` reicht: die
/// erste Lieferung der meldenden Seite einer Direktkopplung (LLH-1678, design.md D6).
pub async fn accept_lieferungen_bis(
    conn: &mut SqliteConnection,
    ziel: &Ziel<'_>,
    lieferungen: &[UnterschriftSchluesselLieferung],
    grundstock_bis: Option<i64>,
    gegenzeichnung: GegenzeichnungPflicht,
    jetzt: &str,
) -> Result<Vec<Abgelehnt>, AppError> {
    if lieferungen.len() > LIEFERUNGEN_MAX {
        return Err(AppError::Validation(format!(
            "Eine Lieferung darf höchstens {LIEFERUNGEN_MAX} Unterschriftsschlüssel je Org enthalten."
        )));
    }
    // Nicht entdoppelt: jede Zeile wird über ihre id nachgeschlagen, eine doppelte ändert nichts,
    // und ein späterer Widerruf derselben id soll greifen. Die Grenze deckelt die Arbeit.
    let mut abgelehnt = Vec::new();
    // Kleinster Stand eines zurückgestellten Schlüssels: bis davor gilt die Lieferung als bekannt,
    // ab dort liefert das Gegenüber erneut.
    let mut zurueckgestellt: Option<i64> = None;
    for l in lieferungen {
        let grundstock = grundstock_bis.is_some_and(|bis| l.stand <= bis);
        let fp = parse_b64(&l.schluessel)
            .map(|b| fingerabdruck(&b))
            .unwrap_or_default();
        let bekannt: Option<(i64, String, String, String)> = sqlx::query_as(
            "SELECT id, zustand, credential_id, schluessel FROM unterschrift_schluessel \
             WHERE kopplung_org_id = ? AND fremde_id = ?",
        )
        .bind(ziel.kopplung_org_id)
        .bind(l.id)
        .fetch_optional(&mut *conn)
        .await?;
        let vorhanden = match bekannt {
            // Ein anderer Schlüssel unter bekannter id: Das Gegenüber hat die id neu vergeben,
            // etwa nach dem Zurückspielen einer Sicherung, und kennt den alten nicht mehr. Er gilt
            // als widerrufen (ein zurückgewiesener bleibt es) und gibt die id frei; die negative
            // eigene id vergibt kein Gegenüber (LLH-1853, design.md D5 der Change
            // `cz5332jn-unterschrift-stammdaten-nach-restore`).
            Some((id, _, credential_id, schluessel))
                if credential_id != l.credential_id || schluessel != l.schluessel =>
            {
                // Galt er hier, reicht eine Direktkopplung den Widerruf mit einem neuen
                // `weiter_stand` weiter (LLH-1678, design.md D6).
                let weiter = next_stand(conn, ziel.org_id).await?;
                sqlx::query(
                    "UPDATE unterschrift_schluessel SET fremde_id = -id, \
                     weiter_stand = CASE WHEN zustand = 'gueltig' THEN ? ELSE weiter_stand END, \
                     widerrufen_at = CASE WHEN zustand = 'abgelehnt' THEN widerrufen_at \
                     ELSE COALESCE(widerrufen_at, ?) END, \
                     zustand = CASE WHEN zustand = 'abgelehnt' THEN zustand ELSE 'widerrufen' END \
                     WHERE id = ?",
                )
                .bind(weiter)
                .bind(jetzt)
                .bind(id)
                .execute(&mut *conn)
                .await?;
                None
            }
            andere => andere.map(|(id, zustand, credential, _)| (id, zustand, credential)),
        };
        match (l.zustand, vorhanden) {
            // Ein hier zurückgewiesener bleibt es: die Entscheidung eines Menschen hier geht vor.
            (UnterschriftSchluesselZustand::Widerrufen, Some((_, z, _))) if z == "abgelehnt" => {}
            (UnterschriftSchluesselZustand::Widerrufen, Some((id, zustand, credential))) => {
                let weiter = next_stand(conn, ziel.org_id).await?;
                sqlx::query(
                    "UPDATE unterschrift_schluessel SET zustand = 'widerrufen', \
                     widerrufen_at = COALESCE(widerrufen_at, ?), stand = ?, \
                     weiter_stand = CASE WHEN zustand = 'gueltig' THEN ? ELSE weiter_stand END \
                     WHERE id = ?",
                )
                .bind(jetzt)
                .bind(l.stand)
                .bind(weiter)
                .bind(id)
                .execute(&mut *conn)
                .await?;
                // Weiter wirkt nur der Widerruf eines Schlüssels, der hier über diese Zuordnung
                // galt, und zwar mit dessen gespeicherter Credential-ID, nie mit der aus der
                // Lieferung (Review vor dem PR): Sonst widerriefe ein Gegenüber mit einer
                // beliebigen eigenen Zeile fremde Schlüssel.
                if zustand == "gueltig" {
                    widerrufe_credential(conn, ziel.org_id, &credential, jetzt).await?;
                }
            }
            // Ein unbekannter widerrufener oder ein noch wartender Schlüssel ändert nichts; ein
            // hier schon bekannter gültiger auch nicht, gleich ob er hier gilt, wartet oder
            // abgelehnt ist. Ein widerrufener oder abgelehnter lebt nie wieder auf. Die Zustände
            // der Bestätigung gibt es nur hier, ein Gegenüber liefert sie nicht.
            (UnterschriftSchluesselZustand::Widerrufen, None)
            | (UnterschriftSchluesselZustand::WartetAufGegenzeichnung, _)
            | (UnterschriftSchluesselZustand::WartetAufBestaetigung, _)
            | (UnterschriftSchluesselZustand::Abgelehnt, _)
            | (UnterschriftSchluesselZustand::Gueltig, Some(_)) => {}
            (UnterschriftSchluesselZustand::Gueltig, None) => {
                if let Err(grund) = check_felder(l) {
                    abgelehnt.push(Abgelehnt {
                        fingerabdruck: fp,
                        benutzer_name: crate::auth::truncate_anzeigename(&l.benutzer_name),
                        grund,
                    });
                    continue;
                }
                // Derselbe Schlüssel unter anderer id: ein widerrufener lebt nie wieder auf, ein
                // gültiger steht schon da.
                // Widerrufen oder hier zurückgewiesen gilt org-weit, gleich über welche
                // Kopplung der Schlüssel kam (LLH-1678, design.md D6).
                // Nicht gezählt werden Zeilen, die nur mit ihrer Zuordnung endeten
                // (`zuordnung_beendet`): Das betrifft die Zuordnung, nicht den Schlüssel
                // (design.md D6, Nachtrag). Eine Zurückweisung durch einen Menschen gilt immer.
                let schon: Option<String> = sqlx::query_scalar(
                    "SELECT zustand FROM unterschrift_schluessel \
                     WHERE (kopplung_org_id = ?1 \
                            OR (org_id = ?2 AND (zustand = 'abgelehnt' \
                                OR (zustand = 'widerrufen' AND zuordnung_beendet = 0)))) \
                     AND (credential_id = ?3 OR schluessel = ?4) \
                     ORDER BY zustand IN ('widerrufen', 'abgelehnt') DESC LIMIT 1",
                )
                .bind(ziel.kopplung_org_id)
                .bind(ziel.org_id)
                .bind(&l.credential_id)
                .bind(&l.schluessel)
                .fetch_optional(&mut *conn)
                .await?;
                match schon.as_deref() {
                    Some(z @ ("widerrufen" | "abgelehnt")) => {
                        abgelehnt.push(Abgelehnt {
                            fingerabdruck: fp,
                            benutzer_name: l.benutzer_name.clone(),
                            grund: if z == "widerrufen" {
                                "Schlüssel war widerrufen".into()
                            } else {
                                "Schlüssel war zurückgewiesen".into()
                            },
                        });
                        continue;
                    }
                    Some(_) => continue,
                    None => {}
                }
                // Eine Credential-ID, die hier schon für einen anderen Schlüssel steht, nimmt
                // keine Lieferung an (Review vor dem PR): Sonst gäbe sich ein Gegenüber für den
                // Schlüssel eines Admins aus und widerriefe ihn später.
                let fremd_belegt: bool = sqlx::query_scalar(
                    "SELECT EXISTS (SELECT 1 FROM unterschrift_schluessel WHERE org_id = ? \
                     AND credential_id = ? AND schluessel <> ?)",
                )
                .bind(ziel.org_id)
                .bind(&l.credential_id)
                .bind(&l.schluessel)
                .fetch_one(&mut *conn)
                .await?;
                if fremd_belegt {
                    abgelehnt.push(Abgelehnt {
                        fingerabdruck: fp,
                        benutzer_name: l.benutzer_name.clone(),
                        grund: "Credential-ID steht hier für einen anderen Schlüssel".into(),
                    });
                    continue;
                }
                if l.alg != ALG_ES256 {
                    abgelehnt.push(Abgelehnt {
                        fingerabdruck: fp,
                        benutzer_name: l.benutzer_name.clone(),
                        grund: format!("Algorithmus {} nicht unterstützt", l.alg),
                    });
                    continue;
                }
                if !grundstock && gegenzeichnung == GegenzeichnungPflicht::Pflicht {
                    let bekannte: Vec<SchluesselZeile> =
                        sqlx::query_as(sqlx::AssertSqlSafe(format!(
                        "SELECT {SPALTEN} FROM unterschrift_schluessel WHERE kopplung_org_id = ? \
                         AND zustand IN ('gueltig', 'wartet_auf_bestaetigung')"
                    )))
                        .bind(ziel.kopplung_org_id)
                        .fetch_all(&mut *conn)
                        .await?;
                    match check_gegenzeichnung(l, ziel, &bekannte) {
                        Ok(()) => {}
                        Err(Unbelegt::Zurueckstellen) => {
                            zurueckgestellt =
                                Some(zurueckgestellt.map_or(l.stand, |z: i64| z.min(l.stand)));
                            continue;
                        }
                        Err(Unbelegt::Verwerfen(grund)) => {
                            abgelehnt.push(Abgelehnt {
                                fingerabdruck: fp,
                                benutzer_name: l.benutzer_name.clone(),
                                grund,
                            });
                            continue;
                        }
                    }
                }
                sqlx::query(
                    "INSERT INTO unterschrift_schluessel (org_id, herkunft, kopplung_org_id, \
                     fremde_id, benutzer_name, credential_id, alg, schluessel, rp_id, origin, \
                     bezeichnung, fingerabdruck, zustand, gegenzeichnung, stand, weiter_stand) \
                     VALUES (?, 'gegenueber', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                )
                .bind(ziel.org_id)
                .bind(ziel.kopplung_org_id)
                .bind(l.id)
                .bind(&l.benutzer_name)
                .bind(&l.credential_id)
                .bind(&l.alg)
                .bind(&l.schluessel)
                .bind(&l.rp_id)
                .bind(&l.origin)
                .bind(&l.bezeichnung)
                .bind(&fp)
                // Der Grundstock gilt sofort, das Koppeln ist der Anker; was danach kommt,
                // wartet auf die Bestätigung eines Admins hier (design.md D2, R24).
                .bind(if grundstock {
                    UnterschriftSchluesselZustand::Gueltig.as_str()
                } else {
                    UnterschriftSchluesselZustand::WartetAufBestaetigung.as_str()
                })
                .bind(
                    l.gegenzeichnung
                        .as_ref()
                        .map(|g| serde_json::to_string(g).expect("serialisierbar")),
                )
                .bind(l.stand)
                // Ein sofort gültiger (Grundstock) geht über eine Direktkopplung weiter.
                .bind(if grundstock {
                    Some(next_stand(conn, ziel.org_id).await?)
                } else {
                    None
                })
                .execute(&mut *conn)
                .await?;
            }
        }
    }
    let hoechster = match zurueckgestellt {
        Some(z) => z - 1,
        None => lieferungen.iter().map(|l| l.stand).max().unwrap_or(0),
    };
    sqlx::query(
        "UPDATE instanz_kopplung_org SET unterschrift_stand = MAX(unterschrift_stand, ?) WHERE id = ?",
    )
    .bind(hoechster)
    .bind(ziel.kopplung_org_id)
    .execute(&mut *conn)
    .await?;
    Ok(abgelehnt)
}

/// Widerruft die vom Gegenüber übernommenen Schlüssel einer Org-Zuordnung (deren Widerruf).
pub async fn fremde_der_zuordnung_widerrufen(
    conn: &mut SqliteConnection,
    kopplung_org_id: i64,
    jetzt: &str,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE unterschrift_schluessel SET zustand = 'widerrufen', zuordnung_beendet = 1, \
         widerrufen_at = COALESCE(widerrufen_at, ?) WHERE kopplung_org_id = ? \
         AND zustand NOT IN ('widerrufen', 'abgelehnt')",
    )
    .bind(jetzt)
    .bind(kopplung_org_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Alle Schlüssel einer Org für die Admin-Seite: lokale und die gekoppelter Instanzen.
pub async fn list_fuer_org(
    pool: &SqlitePool,
    org_id: i64,
    benutzer_id: i64,
) -> Result<Vec<UnterschriftSchluesselAnzeige>, AppError> {
    let zeilen: Vec<(SchluesselZeile, Option<String>)> = {
        let roh: Vec<SchluesselZeile> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT {SPALTEN} FROM unterschrift_schluessel WHERE org_id = ? \
             ORDER BY herkunft DESC, zustand = 'widerrufen', id"
        )))
        .bind(org_id)
        .fetch_all(pool)
        .await?;
        let mut aus = Vec::with_capacity(roh.len());
        for z in roh {
            let fremd: Option<String> = match z.kopplung_org_id {
                Some(ko) => {
                    sqlx::query_scalar(
                        "SELECT fremde_org_name FROM instanz_kopplung_org WHERE id = ?",
                    )
                    .bind(ko)
                    .fetch_optional(pool)
                    .await?
                }
                None => None,
            };
            aus.push((z, fremd));
        }
        aus
    };
    let mut aus = Vec::with_capacity(zeilen.len());
    for (z, fremde_org_name) in &zeilen {
        let (gegengezeichnet_von, unterzeichner_fingerabdruck, erklaert_at) =
            match z.gegenzeichnung() {
                Some(g) => {
                    // Der Unterzeichner stammt aus derselben Org-Zuordnung wie der Schlüssel
                    // (bei einem lokalen: lokal); erst danach irgendeine Zeile der Org.
                    let unterzeichner: Option<(String, String)> = sqlx::query_as(
                        "SELECT benutzer_name, fingerabdruck FROM unterschrift_schluessel \
                         WHERE credential_id = ? AND org_id = ? \
                         ORDER BY kopplung_org_id IS ? DESC, id DESC LIMIT 1",
                    )
                    .bind(&g.unterzeichner_credential_id)
                    .bind(org_id)
                    .bind(z.kopplung_org_id)
                    .fetch_optional(pool)
                    .await?;
                    let erklaert_at = serde_json::from_str::<AufnahmeErklaerung>(&g.erklaerung)
                        .ok()
                        .map(|e| e.zeitpunkt);
                    let (name, fp) = unterzeichner.unzip();
                    (name, fp, erklaert_at)
                }
                None => (None, None, None),
            };
        aus.push(UnterschriftSchluesselAnzeige {
            id: z.id,
            benutzer_name: z.benutzer_name.clone(),
            bezeichnung: z.bezeichnung.clone(),
            fingerabdruck: z.fingerabdruck.clone(),
            zustand: z.zustand(),
            herkunft: UnterschriftSchluesselHerkunft::parse(&z.herkunft)
                .unwrap_or(UnterschriftSchluesselHerkunft::Lokal),
            eigen: z.benutzer_id == Some(benutzer_id),
            erstellt_at: z.erstellt_at.clone(),
            widerrufen_at: z.widerrufen_at.clone(),
            fremde_org_name: fremde_org_name.clone(),
            gegengezeichnet_von,
            unterzeichner_fingerabdruck,
            erklaert_at,
        });
    }
    Ok(aus)
}

/// Konten der Org, die alle gültigen lokalen Schlüssel halten, während die Org ihre Schlüssel an
/// eine gekoppelte Instanz verteilt; ihr Deaktivieren oder Herabstufen ließe die Kopplungen ohne
/// gültigen Schlüssel zurück (design.md D5). Höchstens ein Konto, weil „alle“ sonst niemand hält.
pub async fn list_letzte_halter(
    pool: &SqlitePool,
    org_id: i64,
) -> Result<Vec<LetzterSchluesselHalter>, AppError> {
    let halter: Vec<i64> = sqlx::query_scalar(
        "SELECT DISTINCT benutzer_id FROM unterschrift_schluessel WHERE org_id = ? \
         AND herkunft = 'lokal' AND zustand = 'gueltig' AND benutzer_id IS NOT NULL",
    )
    .bind(org_id)
    .fetch_all(pool)
    .await?;
    let [benutzer_id] = halter[..] else {
        return Ok(Vec::new());
    };
    let kopplungen: Vec<String> = sqlx::query_scalar(
        "SELECT DISTINCT k.gegenueber_name FROM instanz_kopplung_org o \
         JOIN instanz_kopplung k ON k.id = o.kopplung_id \
         WHERE o.org_id = ? AND o.widerrufen_at IS NULL AND k.richtung = 'wird_gemeldet' \
         AND k.zustand IN ('angebahnt', 'aktiv') ORDER BY k.gegenueber_name",
    )
    .bind(org_id)
    .fetch_all(pool)
    .await?;
    if kopplungen.is_empty() {
        return Ok(Vec::new());
    }
    Ok(vec![LetzterSchluesselHalter {
        benutzer_id,
        kopplungen,
    }])
}

/// Eine Zeile für die Anzeige.
pub async fn load_anzeige(
    pool: &SqlitePool,
    org_id: i64,
    benutzer_id: i64,
    id: i64,
) -> Result<UnterschriftSchluesselAnzeige, AppError> {
    list_fuer_org(pool, org_id, benutzer_id)
        .await?
        .into_iter()
        .find(|s| s.id == id)
        .ok_or(AppError::NotFound)
}

#[cfg(test)]
mod tests;
