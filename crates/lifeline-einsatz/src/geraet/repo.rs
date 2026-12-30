//! Datenzugriff der Gerätekopplung (LFH-892, design.md D1/D3).

use super::{code, Bindungsart, Funktionsansicht, GeraetKontext, Stelle, HOECHSTENS_STUNDEN};
use crate::auth::PASSWORT_HASH_SSO_ONLY;
use crate::error::AppError;
use crate::helfer::anmeldung::HelferEndeGrund;
use crate::wire_enum::wire_enum;
use serde::Serialize;
use sqlx::{SqliteConnection, SqlitePool};
use utoipa::ToSchema;

wire_enum! {
    #[wire(ohne_serde)]
    /// Ereignis der Kopplungsspur. Wire-Werte stehen als CHECK in
    /// `migrations/0147_geraet_kopplung.sql`, die drei der Helfer-App in
    /// `migrations/0377_helfer_app.sql`.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum KopplungEreignis {
        Angelegt => "angelegt",
        CodeAusgestellt => "code_ausgestellt",
        Eingeloest => "eingeloest",
        Verlaengert => "verlaengert",
        Widerrufen => "widerrufen",
        /// Die Leitung hat eine Helfer-Kopplung bestätigt oder ihr Ziel, ihre Person oder ihre
        /// Ortungsrolle geändert.
        Bestaetigt => "bestaetigt",
        /// Die Leitung hat eine Helfer-Anmeldung abgelehnt.
        Abgelehnt => "abgelehnt",
        /// Die Kraft hat sich in der Helfer-App abgemeldet.
        Abgemeldet => "abgemeldet",
    }
}

/// SQL-Bedingung „Benutzer `b` ist kein Gerätekonto“, für jede Liste und Auswahl von Personen
/// (design.md D1). Erwartet den Alias `b` für `benutzer`.
///
/// Auch das Konto eines Helfergeräts (`helfer_geraet.konto_id`, LLH-2444) ist ein Gerätekonto,
/// ebenso das Konto einer gespielten Stelle des Trainingsmodus (`uebung_rolle.konto_id`,
/// LLH-2718), auch wenn sie keine Kopplung hat (Leitstelle), und das der Übungsregie
/// (`uebung.regie_konto_id`, LLH-2717), und das Anbindungskonto eines Adapters, das übernommene
/// FMS-Status setzt (`adapter.konto_id`, LLH-2670).
pub const OHNE_GERAETEKONTEN: &str =
    "NOT EXISTS (SELECT 1 FROM geraet_kopplung gk WHERE gk.benutzer_id = b.id) \
     AND NOT EXISTS (SELECT 1 FROM helfer_geraet hg WHERE hg.konto_id = b.id) \
     AND NOT EXISTS (SELECT 1 FROM uebung_rolle ur WHERE ur.konto_id = b.id) \
     AND NOT EXISTS (SELECT 1 FROM uebung ue WHERE ue.regie_konto_id = b.id) \
     AND NOT EXISTS (SELECT 1 FROM adapter ad WHERE ad.konto_id = b.id)";

/// Zustand einer Kopplung, aus Sicht der Einsatzleitung.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum KopplungStatus {
    /// Angelegt, aber noch kein Code eingelöst.
    Wartend,
    /// Ein Gerät ist gekoppelt.
    Aktiv,
    Abgelaufen,
    Widerrufen,
}

/// Eine Kopplung für die Geräteübersicht der Einsatzleitung.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct KopplungAnzeige {
    pub id: i64,
    pub ansicht: Funktionsansicht,
    /// UHS der UHS-Ansichten (Spiegel von `stelle_id`).
    pub uhs_id: Option<i64>,
    /// Kennung der Stelle, gleich welcher Art; die Art folgt aus der Ansicht.
    pub stelle_id: Option<i64>,
    /// Bezeichnung der Stelle, falls stellengebunden.
    pub stelle: Option<String>,
    pub bezeichnung: String,
    /// Anzeigename des Gerätekontos, so wie er an Einträgen steht.
    pub anzeigename: String,
    pub status: KopplungStatus,
    pub erstellt_at: String,
    pub erstellt_von_name: String,
    pub laeuft_ab_at: String,
    pub gekoppelt_at: Option<String>,
    pub letzter_zugriff_at: Option<String>,
    pub widerrufen_at: Option<String>,
    pub widerrufen_von_name: Option<String>,
}

#[derive(sqlx::FromRow)]
struct KopplungZeile {
    id: i64,
    ansicht: String,
    uhs_id: Option<i64>,
    stelle_id: Option<i64>,
    stelle: Option<String>,
    bezeichnung: String,
    anzeigename: String,
    erstellt_at: String,
    erstellt_von_name: String,
    laeuft_ab_at: String,
    gekoppelt_at: Option<String>,
    letzter_zugriff_at: Option<String>,
    widerrufen_at: Option<String>,
    widerrufen_von_name: Option<String>,
    abgelaufen: bool,
}

impl KopplungZeile {
    fn anzeige(self) -> Result<KopplungAnzeige, AppError> {
        let status = if self.widerrufen_at.is_some() {
            KopplungStatus::Widerrufen
        } else if self.abgelaufen {
            KopplungStatus::Abgelaufen
        } else if self.gekoppelt_at.is_some() {
            KopplungStatus::Aktiv
        } else {
            KopplungStatus::Wartend
        };
        Ok(KopplungAnzeige {
            id: self.id,
            ansicht: Funktionsansicht::parse(&self.ansicht)
                .ok_or_else(|| AppError::Internal(format!("Ansicht {}", self.ansicht)))?,
            uhs_id: self.uhs_id,
            stelle_id: self.stelle_id,
            stelle: self.stelle,
            bezeichnung: self.bezeichnung,
            anzeigename: self.anzeigename,
            status,
            erstellt_at: self.erstellt_at,
            erstellt_von_name: self.erstellt_von_name,
            laeuft_ab_at: self.laeuft_ab_at,
            gekoppelt_at: self.gekoppelt_at,
            letzter_zugriff_at: self.letzter_zugriff_at,
            widerrufen_at: self.widerrufen_at,
            widerrufen_von_name: self.widerrufen_von_name,
        })
    }
}

/// Kennung der Stelle über alle Arten (Alias `k` für `geraet_kopplung`); die Migration erlaubt
/// höchstens eine gesetzte Spalte.
macro_rules! stelle_id {
    () => {
        "COALESCE(k.uhs_id, k.betreuungsstelle_id, k.bereitstellungsraum_id, k.abschnitt_id, \
                  k.verpflegungsstelle_id, k.einheit_id)"
    };
}

const ANZEIGE_SELECT: &str = concat!(
    "SELECT k.id, k.ansicht, k.uhs_id, ",
    stelle_id!(),
    " AS stelle_id, \
        COALESCE(u.bezeichnung, bs.bezeichnung, br.bezeichnung, ea.name, vs.bezeichnung, \
                 ee.name) AS stelle, \
        k.bezeichnung, g.anzeigename, k.erstellt_at, e.anzeigename AS erstellt_von_name, \
        k.laeuft_ab_at, k.gekoppelt_at, k.letzter_zugriff_at, k.widerrufen_at, \
        w.anzeigename AS widerrufen_von_name, (k.laeuft_ab_at <= datetime('now')) AS abgelaufen \
     FROM geraet_kopplung k \
     JOIN benutzer g ON g.id = k.benutzer_id \
     JOIN benutzer e ON e.id = k.erstellt_von \
     LEFT JOIN benutzer w ON w.id = k.widerrufen_von \
     LEFT JOIN uhs u ON u.id = k.uhs_id \
     LEFT JOIN betreuungsstelle bs ON bs.id = k.betreuungsstelle_id \
     LEFT JOIN bereitstellungsraum br ON br.id = k.bereitstellungsraum_id \
     LEFT JOIN einsatzabschnitt ea ON ea.id = k.abschnitt_id \
     LEFT JOIN verpflegungsstelle vs ON vs.id = k.verpflegungsstelle_id \
     LEFT JOIN einsatz_einheit ee ON ee.id = k.einheit_id"
);

/// Alle Kopplungen eines Einsatzes, neueste zuerst, ohne Helfer: die stehen in der
/// Helfer-Übersicht (`crate::helfer::liste`). Ohne die internen Kopplungen gespielter Stellen
/// (LLH-2718): die zeigt die Regie.
pub async fn liste(pool: &SqlitePool, einsatz_id: i64) -> Result<Vec<KopplungAnzeige>, AppError> {
    let zeilen: Vec<KopplungZeile> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "{ANZEIGE_SELECT} WHERE k.einsatz_id = ? AND k.ansicht <> 'helfer' \
         AND k.uebung_rolle_id IS NULL ORDER BY k.id DESC"
    )))
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    zeilen.into_iter().map(KopplungZeile::anzeige).collect()
}

/// Eine Kopplung des Einsatzes; fremde oder unbekannte Kopplung → 404, ebenso die interne
/// Kopplung einer gespielten Stelle (LLH-2718): Verlängern, Code und Widerruf gibt es für sie
/// nicht.
pub async fn laden(
    pool: &SqlitePool,
    einsatz_id: i64,
    kopplung_id: i64,
) -> Result<KopplungAnzeige, AppError> {
    let zeile: Option<KopplungZeile> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "{ANZEIGE_SELECT} WHERE k.einsatz_id = ? AND k.id = ? AND k.uebung_rolle_id IS NULL"
    )))
    .bind(einsatz_id)
    .bind(kopplung_id)
    .fetch_optional(pool)
    .await?;
    zeile.ok_or(AppError::NotFound)?.anzeige()
}

/// Eingabe für eine neue Kopplung, schon geprüft (Handler).
pub struct NeueKopplung<'a> {
    pub einsatz_id: i64,
    pub org_id: i64,
    pub ansicht: Funktionsansicht,
    /// Stelle der stellengebundenen Ansichten, schon gegen den Einsatz geprüft.
    pub stelle: Option<Stelle>,
    /// Bezeichnung der Stelle für den Anzeigenamen des Gerätekontos.
    pub stelle_name: Option<&'a str>,
    pub bezeichnung: &'a str,
    pub laeuft_ab_at: &'a str,
    pub von: i64,
}

/// Anzeigename eines Gerätekontos: „Stelle · Gerät“, ohne Stelle nur das Gerät.
pub fn anzeigename(stelle: Option<&str>, bezeichnung: &str) -> String {
    match stelle {
        Some(s) => format!("{s} · {bezeichnung}"),
        None => bezeichnung.to_string(),
    }
}

/// Legt das Gerätekonto einer Kopplung an: ohne Rolle, ohne Passwortweg.
pub async fn geraetekonto_anlegen(
    conn: &mut SqliteConnection,
    org_id: i64,
    anzeigename: &str,
) -> Result<i64, AppError> {
    let benutzername = format!("geraet-{}", uuid::Uuid::new_v4().simple());
    Ok(sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash, system_rolle, org_rolle) \
         VALUES (?, ?, ?, ?, 'keiner', 'keine') RETURNING id",
    )
    .bind(org_id)
    .bind(anzeigename)
    .bind(&benutzername)
    .bind(PASSWORT_HASH_SSO_ONLY)
    .fetch_one(&mut *conn)
    .await?)
}

/// Legt Gerätekonto und Kopplung an (eine Transaktion des Aufrufers). Liefert die Kopplungs-ID.
pub async fn anlegen(conn: &mut SqliteConnection, neu: NeueKopplung<'_>) -> Result<i64, AppError> {
    let benutzer_id = geraetekonto_anlegen(
        &mut *conn,
        neu.org_id,
        &anzeigename(neu.stelle_name, neu.bezeichnung),
    )
    .await?;
    let spalte = |art: Bindungsart| neu.stelle.filter(|s| s.art == art).map(|s| s.id);
    let kopplung_id: i64 = sqlx::query_scalar(
        "INSERT INTO geraet_kopplung \
           (einsatz_id, benutzer_id, ansicht, uhs_id, betreuungsstelle_id, bereitstellungsraum_id, \
            abschnitt_id, verpflegungsstelle_id, einheit_id, bezeichnung, erstellt_von, \
            laeuft_ab_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
    )
    .bind(neu.einsatz_id)
    .bind(benutzer_id)
    .bind(neu.ansicht.as_str())
    .bind(spalte(Bindungsart::Uhs))
    .bind(spalte(Bindungsart::Betreuungsstelle))
    .bind(spalte(Bindungsart::Bereitstellungsraum))
    .bind(spalte(Bindungsart::Einsatzabschnitt))
    .bind(spalte(Bindungsart::Verpflegungsstelle))
    .bind(spalte(Bindungsart::Einheit))
    .bind(neu.bezeichnung)
    .bind(neu.von)
    .bind(neu.laeuft_ab_at)
    .fetch_one(&mut *conn)
    .await?;
    ereignis(
        &mut *conn,
        kopplung_id,
        KopplungEreignis::Angelegt,
        Some(neu.von),
        None,
    )
    .await?;
    Ok(kopplung_id)
}

/// Dauer einer Helfer-Kopplung im Zustand `unbestaetigt`, in Minuten (Spec Helfer-App, „Dauer“).
pub const HELFER_UNBESTAETIGT_MINUTEN: i64 = 120;

/// Ziel einer Helfer-Kopplung in der Datenbank: genau eine der beiden Spalten.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HelferZielSpalte {
    Einheit(i64),
    Fahrzeug(i64),
}

impl HelferZielSpalte {
    fn spalten(self) -> (Option<i64>, Option<i64>) {
        match self {
            HelferZielSpalte::Einheit(id) => (Some(id), None),
            HelferZielSpalte::Fahrzeug(id) => (None, Some(id)),
        }
    }

    /// Die Spalten `(einheit_id, fahrzeug_id)` eines vielleicht fehlenden Ziels.
    fn spalten_von(ziel: Option<Self>) -> (Option<i64>, Option<i64>) {
        ziel.map_or((None, None), Self::spalten)
    }
}

/// Eingabe für eine neue Helfer-Kopplung, schon geprüft (`routes::helfer::einloesen`,
/// `routes::helfer_geraet::beitreten`).
pub struct NeueHelferKopplung<'a> {
    pub einsatz_id: i64,
    pub org_id: i64,
    /// Die eingelöste Einladung; `None` beim Beitreten eines Helfergeräts.
    pub einladung_id: Option<i64>,
    /// Steht als `erstellt_von` an der Kopplung (NOT NULL): beim Einlösen der Ersteller der
    /// Einladung, beim Beitreten der Admin, der das Helfergerät freigeschaltet hat.
    pub erstellt_von: i64,
    pub anzeigename: &'a str,
    /// Ohne Ziel bleiben `einheit_id` und `fahrzeug_id` leer; die Leitung setzt es beim
    /// Bestätigen, die Kraft vorher über `PUT /api/devices/me`.
    pub ziel: Option<HelferZielSpalte>,
    pub person_gewuenscht: bool,
    /// Profil: Qualifikationen kommagetrennt (`helfer::anmeldung::check_profil`).
    pub qualifikationen: Option<&'a str>,
    pub telefon: Option<&'a str>,
    /// Das Helfergerät, von dem die Anmeldung kommt (Beitreten); `None` beim Einlösen.
    pub helfer_geraet_id: Option<i64>,
    /// Die Kraft will geortet werden („Mich orten lassen“).
    pub ortung_gewuenscht: bool,
    /// Hub: die Instanzkopplung, an die das Beitreten an einem Spiegel vermittelt wird
    /// (LLH-2392); `None` für eine lokale Kopplung.
    pub vermittelt_an: Option<i64>,
    /// Hub: zufällige Kennung der vermittelten Kopplung beim ELW (UUID v4); nur mit
    /// `vermittelt_an`.
    pub ferne_kennung: Option<&'a str>,
}

/// Ergebnis von [`anlegen_helfer`].
pub struct HelferAngelegt {
    pub kopplung_id: i64,
    pub benutzer_id: i64,
    pub laeuft_ab_at: String,
}

/// Legt Gerätekonto und Helfer-Kopplung im Zustand `unbestaetigt` an (eine Transaktion des
/// Aufrufers): Ansicht `helfer`, gekoppelt sofort, Ablauf nach
/// [`HELFER_UNBESTAETIGT_MINUTEN`]. Die Spur trägt die Einlösung ohne handelnde Person.
///
/// Den Namen gibt die Kraft selbst ein; er steht nur in `geraet_kopplung.anzeigename`, das die
/// Schwärzung des Einsatzes leert (`einsatz::schwaerzung_registry`), ebenso Qualifikationen und
/// Telefon. `bezeichnung` und das Gerätekonto, das die Schwärzung nicht erreicht (`benutzer` ist
/// org-weit), heißen nur „Helfer“.
///
/// Das Ereignis heißt auch beim Beitreten über ein Helfergerät (LLH-2391, `einladung_id` leer)
/// `eingeloest`, obwohl dort keine Einladung eingelöst wird: es markiert den Beginn der
/// Kopplung; woher sie kommt, sagen `einladung_id` und `helfer_geraet_id`.
pub async fn anlegen_helfer(
    conn: &mut SqliteConnection,
    neu: NeueHelferKopplung<'_>,
    peer_ip: Option<&str>,
) -> Result<HelferAngelegt, AppError> {
    let benutzer_id =
        geraetekonto_anlegen(&mut *conn, neu.org_id, Funktionsansicht::Helfer.label()).await?;
    let (einheit_id, fahrzeug_id) = HelferZielSpalte::spalten_von(neu.ziel);
    let (kopplung_id, laeuft_ab_at): (i64, String) = sqlx::query_as(
        "INSERT INTO geraet_kopplung \
           (einsatz_id, benutzer_id, ansicht, einheit_id, fahrzeug_id, bezeichnung, anzeigename, \
            erstellt_von, laeuft_ab_at, gekoppelt_at, helfer_zustand, einladung_id, \
            person_gewuenscht, qualifikationen, telefon, helfer_geraet_id, ortung_gewuenscht, \
            vermittelt_an, ferne_kennung) \
         VALUES (?, ?, 'helfer', ?, ?, ?, ?, ?, datetime('now', ?), datetime('now'), \
                 'unbestaetigt', ?, ?, ?, ?, ?, ?, ?, ?) \
         RETURNING id, laeuft_ab_at",
    )
    .bind(neu.einsatz_id)
    .bind(benutzer_id)
    .bind(einheit_id)
    .bind(fahrzeug_id)
    .bind(Funktionsansicht::Helfer.label())
    .bind(neu.anzeigename)
    .bind(neu.erstellt_von)
    .bind(format!("+{HELFER_UNBESTAETIGT_MINUTEN} minutes"))
    .bind(neu.einladung_id)
    .bind(neu.person_gewuenscht)
    .bind(neu.qualifikationen)
    .bind(neu.telefon)
    .bind(neu.helfer_geraet_id)
    .bind(neu.ortung_gewuenscht)
    .bind(neu.vermittelt_an)
    .bind(neu.ferne_kennung)
    .fetch_one(&mut *conn)
    .await?;
    ereignis(
        &mut *conn,
        kopplung_id,
        KopplungEreignis::Eingeloest,
        None,
        peer_ip,
    )
    .await?;
    Ok(HelferAngelegt {
        kopplung_id,
        benutzer_id,
        laeuft_ab_at,
    })
}

/// Eingabe für eine ferne Helfer-Kopplung am ELW (LLH-2392): Der Hub hat ein Helfergerät für einen
/// Einsatz angemeldet, den diese Instanz führt. Profil schon geprüft
/// (`helfer::anmeldung::check_profil`), Ziel schon in die eigene Zeile übersetzt.
pub struct NeueFerneKopplung<'a> {
    pub einsatz_id: i64,
    /// Die Instanzkopplung zum Hub, der die Kopplung vermittelt.
    pub instanz_kopplung_id: i64,
    /// Kennung der Kopplung beim Hub (UUID v4).
    pub ferne_kennung: &'a str,
    pub anzeigename: &'a str,
    /// Kommagetrennt wie [`NeueHelferKopplung::qualifikationen`].
    pub qualifikationen: Option<&'a str>,
    pub telefon: Option<&'a str>,
    pub ziel: Option<HelferZielSpalte>,
    pub ortung_gewuenscht: bool,
    pub person_gewuenscht: bool,
    /// Ablauf wie am Hub (`zeit::FORMAT`, UTC): Der Hub meldet das Ablaufen einer unbestätigten
    /// Kopplung nicht, der eigene Ablauf beendet sie hier.
    pub laeuft_ab_at: &'a str,
    /// Die Selbstanmeldung ist hier geschlossen: gleich `abgelehnt` (und beendet) anlegen.
    pub abgelehnt: bool,
}

/// Legt eine ferne Helfer-Kopplung am ELW an (eine Transaktion des Aufrufers, LLH-2392): ein
/// Stellvertreter-Gerätekonto wie bei jeder Helfer-Kopplung, aber keine Sitzung und kein Code.
/// Die App spricht nur mit dem Hub; ihre Schritte führt `helfer::vermittlung::fern` über die
/// eigenen Routen aus. `erstellt_von` ist das Konto selbst, weil kein Mensch dieser Instanz die
/// Anmeldung ausgelöst hat. Mit `abgelehnt` endet sie sofort wie ein Ablehnen
/// ([`helfer_ablehnen`], handelnd das Konto selbst), ohne ETB. Liefert die Kopplungs-ID.
pub async fn anlegen_ferne(
    conn: &mut SqliteConnection,
    n: NeueFerneKopplung<'_>,
) -> Result<i64, AppError> {
    let org_id: i64 = sqlx::query_scalar("SELECT org_id FROM einsatz WHERE id = ?")
        .bind(n.einsatz_id)
        .fetch_optional(&mut *conn)
        .await?
        .ok_or(AppError::NotFound)?;
    let benutzer_id =
        geraetekonto_anlegen(&mut *conn, org_id, Funktionsansicht::Helfer.label()).await?;
    let (einheit_id, fahrzeug_id) = HelferZielSpalte::spalten_von(n.ziel);
    let kopplung_id: i64 = sqlx::query_scalar(
        "INSERT INTO geraet_kopplung \
           (einsatz_id, benutzer_id, ansicht, einheit_id, fahrzeug_id, bezeichnung, anzeigename, \
            erstellt_von, laeuft_ab_at, gekoppelt_at, helfer_zustand, person_gewuenscht, \
            qualifikationen, telefon, ortung_gewuenscht, instanz_kopplung_id, ferne_kennung) \
         VALUES (?, ?, 'helfer', ?, ?, ?, ?, ?, ?, datetime('now'), 'unbestaetigt', ?, ?, ?, ?, \
                 ?, ?) \
         RETURNING id",
    )
    .bind(n.einsatz_id)
    .bind(benutzer_id)
    .bind(einheit_id)
    .bind(fahrzeug_id)
    .bind(Funktionsansicht::Helfer.label())
    .bind(n.anzeigename)
    .bind(benutzer_id)
    .bind(n.laeuft_ab_at)
    .bind(n.person_gewuenscht)
    .bind(n.qualifikationen)
    .bind(n.telefon)
    .bind(n.ortung_gewuenscht)
    .bind(n.instanz_kopplung_id)
    .bind(n.ferne_kennung)
    .fetch_one(&mut *conn)
    .await?;
    ereignis(
        &mut *conn,
        kopplung_id,
        KopplungEreignis::Eingeloest,
        None,
        None,
    )
    .await?;
    if n.abgelehnt && !helfer_ablehnen(&mut *conn, kopplung_id, benutzer_id).await? {
        // Nur bei einem Ablauf in der Vergangenheit; der Aufrufer legt solche nicht an.
        return Err(AppError::UnprocessableEntity(
            "Die ferne Kopplung ist schon abgelaufen".into(),
        ));
    }
    Ok(kopplung_id)
}

/// Setzt das Ziel einer Helfer-Kopplung, nur im Zustand `unbestaetigt` (sonst 409: danach setzt
/// es nur die Leitung). Das Ziel ist schon gegen den Einsatz geprüft.
pub async fn helfer_ziel_setzen(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    ziel: HelferZielSpalte,
) -> Result<(), AppError> {
    let (einheit_id, fahrzeug_id) = ziel.spalten();
    let geaendert = sqlx::query(
        "UPDATE geraet_kopplung SET einheit_id = ?, fahrzeug_id = ? \
         WHERE id = ? AND ansicht = 'helfer' AND helfer_zustand = 'unbestaetigt'",
    )
    .bind(einheit_id)
    .bind(fahrzeug_id)
    .bind(kopplung_id)
    .execute(&mut *conn)
    .await?
    .rows_affected();
    if geaendert == 1 {
        Ok(())
    } else {
        Err(AppError::Conflict(
            "Nach der Bestätigung setzt nur die Einsatzverwaltung ein neues Ziel".into(),
        ))
    }
}

/// Schreibt ein Ereignis in die Kopplungsspur.
pub async fn ereignis(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    art: KopplungEreignis,
    von: Option<i64>,
    peer_ip: Option<&str>,
) -> Result<(), AppError> {
    sqlx::query(
        "INSERT INTO geraet_kopplung_ereignis (kopplung_id, ereignis, von, peer_ip) VALUES (?, ?, ?, ?)",
    )
    .bind(kopplung_id)
    .bind(art.as_str())
    .bind(von)
    .bind(peer_ip)
    .execute(conn)
    .await?;
    Ok(())
}

/// Ob die Kopplung noch nutzbar ist: nicht widerrufen, nicht abgelaufen, Einsatz aktiv.
async fn fordere_offen(conn: &mut SqliteConnection, kopplung_id: i64) -> Result<(), AppError> {
    let offen: bool = sqlx::query_scalar(
        "SELECT k.widerrufen_at IS NULL AND k.laeuft_ab_at > datetime('now') \
         FROM geraet_kopplung k WHERE k.id = ?",
    )
    .bind(kopplung_id)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(AppError::NotFound)?;
    if offen {
        Ok(())
    } else {
        Err(AppError::Conflict(
            "Die Kopplung ist widerrufen oder abgelaufen".into(),
        ))
    }
}

/// Stellt einen neuen Kopplungscode aus (ersetzt einen alten). Liefert den Klartext-Code und
/// sein Ablaufdatum. Abgelaufene oder widerrufene Kopplung → 409.
pub async fn code_ausstellen(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    von: i64,
) -> Result<(String, String), AppError> {
    fordere_offen(&mut *conn, kopplung_id).await?;
    let code = code::neu();
    let laeuft_ab_at: String = sqlx::query_scalar(
        "INSERT INTO geraet_kopplungscode (kopplung_id, code_hash, laeuft_ab_at) \
         VALUES (?, ?, datetime('now', ?)) \
         ON CONFLICT (kopplung_id) DO UPDATE SET code_hash = excluded.code_hash, \
             laeuft_ab_at = excluded.laeuft_ab_at, eingeloest_at = NULL \
         RETURNING laeuft_ab_at",
    )
    .bind(kopplung_id)
    .bind(code::hash(&code))
    .bind(format!("+{} minutes", super::CODE_MINUTEN))
    .fetch_one(&mut *conn)
    .await?;
    ereignis(
        &mut *conn,
        kopplung_id,
        KopplungEreignis::CodeAusgestellt,
        Some(von),
        None,
    )
    .await?;
    Ok((code, laeuft_ab_at))
}

/// Ergebnis einer erfolgreichen Einlösung.
pub struct Eingeloest {
    pub kopplung_id: i64,
    pub einsatz_id: i64,
    pub benutzer_id: i64,
    /// Sitzungen, die diese Einlösung beendet hat (Gerätetausch). Der Aufrufer meldet die
    /// Kopplung dann an den Live-Kanal, damit offene Ströme des alten Geräts enden.
    pub alte_sitzungen: u64,
    pub laeuft_ab_at: String,
}

/// Löst einen (normalisierten) Code ein: Code gültig und unverbraucht, Kopplung offen, Einsatz
/// aktiv. Beendet alle bisherigen Sitzungen der Kopplung (ein Gerät je Kopplung). Jeder
/// Fehlschlag ist [`AppError::Unauthorized`], damit der Statuscode nichts verrät.
pub async fn einloesen(
    conn: &mut SqliteConnection,
    code: &str,
    peer_ip: Option<&str>,
) -> Result<Eingeloest, AppError> {
    let treffer: Option<(i64, i64, i64, String)> = sqlx::query_as(
        "SELECT k.id, k.einsatz_id, k.benutzer_id, k.laeuft_ab_at \
         FROM geraet_kopplungscode c \
         JOIN geraet_kopplung k ON k.id = c.kopplung_id \
         JOIN einsatz e ON e.id = k.einsatz_id \
         WHERE c.code_hash = ? AND c.eingeloest_at IS NULL AND c.laeuft_ab_at > datetime('now') \
           AND k.widerrufen_at IS NULL AND k.laeuft_ab_at > datetime('now') \
           AND e.status = 'aktiv' AND e.geloescht_at IS NULL",
    )
    .bind(code::hash(code))
    .fetch_optional(&mut *conn)
    .await?;
    let (kopplung_id, einsatz_id, benutzer_id, laeuft_ab_at) =
        treffer.ok_or(AppError::Unauthorized)?;

    // Bedingtes UPDATE: zwei gleichzeitige Einlösungen desselben Codes, nur eine gewinnt.
    let verbraucht = sqlx::query(
        "UPDATE geraet_kopplungscode SET eingeloest_at = datetime('now') \
         WHERE kopplung_id = ? AND eingeloest_at IS NULL",
    )
    .bind(kopplung_id)
    .execute(&mut *conn)
    .await?;
    if verbraucht.rows_affected() != 1 {
        return Err(AppError::Unauthorized);
    }
    let alte_sitzungen = sqlx::query("DELETE FROM session WHERE kopplung_id = ?")
        .bind(kopplung_id)
        .execute(&mut *conn)
        .await?
        .rows_affected();
    sqlx::query("UPDATE geraet_kopplung SET gekoppelt_at = datetime('now') WHERE id = ?")
        .bind(kopplung_id)
        .execute(&mut *conn)
        .await?;
    ereignis(
        &mut *conn,
        kopplung_id,
        KopplungEreignis::Eingeloest,
        None,
        peer_ip,
    )
    .await?;
    Ok(Eingeloest {
        kopplung_id,
        einsatz_id,
        benutzer_id,
        alte_sitzungen,
        laeuft_ab_at,
    })
}

/// Setzt ein neues Ende der Kopplung (höchstens [`HOECHSTENS_STUNDEN`] ab jetzt; prüft der
/// Handler). Offene Gerätesitzungen bekommen dasselbe Ende.
pub async fn verlaengern(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    laeuft_ab_at: &str,
    von: i64,
) -> Result<(), AppError> {
    verlaengern_durch(conn, kopplung_id, laeuft_ab_at, Some(von)).await
}

/// [`verlaengern`] mit vielleicht fehlender handelnder Person: am Hub übernimmt eine vermittelte
/// Kopplung das Ende, das die Leitung am ELW gesetzt hat (LLH-2392).
pub async fn verlaengern_durch(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    laeuft_ab_at: &str,
    von: Option<i64>,
) -> Result<(), AppError> {
    fordere_offen(&mut *conn, kopplung_id).await?;
    sqlx::query("UPDATE geraet_kopplung SET laeuft_ab_at = ? WHERE id = ?")
        .bind(laeuft_ab_at)
        .bind(kopplung_id)
        .execute(&mut *conn)
        .await?;
    sqlx::query("UPDATE session SET expires_at = ? WHERE kopplung_id = ?")
        .bind(laeuft_ab_at)
        .bind(kopplung_id)
        .execute(&mut *conn)
        .await?;
    ereignis(
        &mut *conn,
        kopplung_id,
        KopplungEreignis::Verlaengert,
        von,
        None,
    )
    .await
}

/// Widerruft eine Kopplung: Sitzungen und Code weg, Gerätekonto inaktiv. Idempotent; ein
/// zweiter Widerruf ändert nichts und schreibt kein Ereignis. Liefert, ob widerrufen wurde.
pub async fn widerrufen(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    von: i64,
) -> Result<bool, AppError> {
    widerrufen_durch(conn, kopplung_id, Some(von)).await
}

/// Lehnt eine Helfer-Anmeldung ab (Spec Helfer-App, „Bestätigen“): Zustand `abgelehnt`, dann wie
/// ein Widerruf Sitzungen weg und Gerätekonto inaktiv, Ereignis `abgelehnt`. Nur eine offene
/// Kopplung im Zustand `unbestaetigt`; liefert, ob abgelehnt wurde.
pub async fn helfer_ablehnen(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    von: i64,
) -> Result<bool, AppError> {
    helfer_ablehnen_durch(conn, kopplung_id, Some(von)).await
}

/// [`helfer_ablehnen`] mit vielleicht fehlender handelnder Person: am Hub übernimmt eine
/// vermittelte Kopplung die Ablehnung der Leitung am ELW (LLH-2392).
pub async fn helfer_ablehnen_durch(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    von: Option<i64>,
) -> Result<bool, AppError> {
    let geaendert = sqlx::query(
        "UPDATE geraet_kopplung SET helfer_zustand = 'abgelehnt' \
         WHERE id = ? AND ansicht = 'helfer' AND helfer_zustand = 'unbestaetigt' \
           AND widerrufen_at IS NULL AND laeuft_ab_at > datetime('now')",
    )
    .bind(kopplung_id)
    .execute(&mut *conn)
    .await?
    .rows_affected();
    if geaendert == 0 {
        return Ok(false);
    }
    beenden(conn, kopplung_id, von, KopplungEreignis::Abgelehnt).await
}

/// Hub (LLH-2392): übernimmt an einer vermittelten, offenen Helfer-Kopplung, was die Leitung am
/// ELW bestätigt hat: Zustand `aktiv`, Ziel und zugeordnete Person (beide schon in die
/// Spiegelzeile übersetzt) und Ortungsrolle, ohne handelnde Person und ohne Kraft oder ETB (die
/// führt das ELW). `person` ist nur der Verweis, damit Aufträge an die Person die App erreichen.
/// Ereignis `bestaetigt` nur bei einer Änderung; liefert die Kopplungen, deren Stand sich
/// geändert hat.
///
/// Wird sie Ortungsgerät, verliert ein anderer vermittelter Halter desselben Ziels die Rolle hier
/// vorher: Am ELW hat ihn derselbe Wechsel schon abgelöst, und sein eigener Entscheid kann
/// später kommen (Ziel noch nicht übersetzbar, Paket voll). Sonst hielte der Teilindex
/// `ux_helfer_ortung_*` den Entscheid auf.
pub async fn helfer_vermittelt_bestaetigen(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    ziel: Option<HelferZielSpalte>,
    person: Option<i64>,
    ortungsgeraet: bool,
) -> Result<Vec<i64>, AppError> {
    let (einheit_id, fahrzeug_id) = HelferZielSpalte::spalten_von(ziel);
    let ortungsgeraet = ortungsgeraet && ziel.is_some();
    let mut geaendert: Vec<i64> = Vec::new();
    if ortungsgeraet {
        geaendert = sqlx::query_scalar(
            "UPDATE geraet_kopplung SET ortungsgeraet = 0 \
             WHERE ansicht = 'helfer' AND ortungsgeraet = 1 AND widerrufen_at IS NULL \
               AND vermittelt_an IS NOT NULL AND id <> ? \
               AND einsatz_id = (SELECT einsatz_id FROM geraet_kopplung WHERE id = ?) \
               AND (einheit_id = ? OR fahrzeug_id = ?) \
             RETURNING id",
        )
        .bind(kopplung_id)
        .bind(kopplung_id)
        .bind(einheit_id)
        .bind(fahrzeug_id)
        .fetch_all(&mut *conn)
        .await?;
    }
    let neu = sqlx::query(
        "UPDATE geraet_kopplung SET helfer_zustand = 'aktiv', einheit_id = ?, fahrzeug_id = ?, \
                person_id = ?, ortungsgeraet = ?, \
                bestaetigt_at = COALESCE(bestaetigt_at, datetime('now')) \
         WHERE id = ? AND ansicht = 'helfer' AND vermittelt_an IS NOT NULL \
           AND widerrufen_at IS NULL AND helfer_zustand IN ('unbestaetigt', 'aktiv') \
           AND NOT (helfer_zustand = 'aktiv' AND einheit_id IS ? AND fahrzeug_id IS ? \
                    AND person_id IS ? AND ortungsgeraet = ?)",
    )
    .bind(einheit_id)
    .bind(fahrzeug_id)
    .bind(person)
    .bind(ortungsgeraet)
    .bind(kopplung_id)
    .bind(einheit_id)
    .bind(fahrzeug_id)
    .bind(person)
    .bind(ortungsgeraet)
    .execute(&mut *conn)
    .await?
    .rows_affected()
        == 1;
    if neu {
        ereignis(
            &mut *conn,
            kopplung_id,
            KopplungEreignis::Bestaetigt,
            None,
            None,
        )
        .await?;
        geaendert.push(kopplung_id);
    }
    Ok(geaendert)
}

/// Widerruft jede offene Kopplung eines Spiegels, ohne handelnde Person (LLH-1814, Spec
/// `einsatz-abschluss`, „Kopplung bleibt beendet“): Kopplungen werden nicht gespiegelt, und eine,
/// die eine Führungsübergabe am abgebenden Ende stehen ließ, lebte sonst mit dem Wiederöffnen
/// beim Führer wieder auf. Aufrufer ist die Übernahme (`instanz::spiegel::uebernehmen`), nur
/// solange der Spiegel `abgeschlossen` steht; eine Helfer-Kopplung trägt deshalb den Grund
/// `incident_closed` (am Hub die vermittelte, LLH-2392).
pub async fn widerrufe_am_spiegel(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<(), AppError> {
    let offene: Vec<i64> = sqlx::query_scalar(
        "SELECT id FROM geraet_kopplung WHERE einsatz_id = ? AND widerrufen_at IS NULL",
    )
    .bind(einsatz_id)
    .fetch_all(&mut *conn)
    .await?;
    for id in offene {
        if widerrufen_durch(&mut *conn, id, None).await? {
            set_ende_grund(conn, id, HelferEndeGrund::EinsatzBeendet).await?;
        }
    }
    Ok(())
}

/// Widerruft jede offene Helfer-Kopplung des Einsatzes ohne handelnde Person, damit die
/// Personenposition lokal fällt ([`crate::helfer::ende::beende_alle_im_einsatz`], Führungswechsel).
/// `ende_grund` landet an jeder beendeten in `geraet_kopplung.ende_grund`. Liefert die Kennungen
/// der beendeten Kopplungen.
pub async fn widerrufe_helfer_im_einsatz(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ende_grund: Option<HelferEndeGrund>,
) -> Result<Vec<i64>, AppError> {
    let offene: Vec<i64> = sqlx::query_scalar(
        "SELECT id FROM geraet_kopplung \
         WHERE einsatz_id = ? AND ansicht = 'helfer' AND widerrufen_at IS NULL ORDER BY id",
    )
    .bind(einsatz_id)
    .fetch_all(&mut *conn)
    .await?;
    let mut beendet = Vec::new();
    for id in offene {
        if widerrufen_durch(&mut *conn, id, None).await? {
            if let Some(grund) = ende_grund {
                set_ende_grund(conn, id, grund).await?;
            }
            beendet.push(id);
        }
    }
    Ok(beendet)
}

/// Merkt an einer Helfer-Kopplung, warum sie endete (`geraet_kopplung.ende_grund`, Wire-Wert
/// von [`HelferEndeGrund`], CHECK in Migration 0417); `GET /api/helper-devices/me` nennt ihn
/// (`last_end_reason`). Andere Ansichten bleiben ohne Grund.
pub async fn set_ende_grund(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    grund: HelferEndeGrund,
) -> Result<(), AppError> {
    sqlx::query("UPDATE geraet_kopplung SET ende_grund = ? WHERE id = ? AND ansicht = 'helfer'")
        .bind(grund.as_str())
        .bind(kopplung_id)
        .execute(&mut *conn)
        .await?;
    Ok(())
}

async fn widerrufen_durch(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    von: Option<i64>,
) -> Result<bool, AppError> {
    beenden(conn, kopplung_id, von, KopplungEreignis::Widerrufen).await
}

/// Meldet eine Helfer-Kopplung ab, wenn die Kraft sich in der App abmeldet
/// (`POST /api/auth/logout` mit ihrer Sitzung, Spec Helfer-App, „Enden“): wie ein Widerruf durch
/// das Gerät selbst (`von` = sein Gerätekonto), Ereignis `abgemeldet`. Liefert, ob beendet wurde.
pub async fn abmelden(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    von: i64,
) -> Result<bool, AppError> {
    beenden(conn, kopplung_id, Some(von), KopplungEreignis::Abgemeldet).await
}

/// Beendet eine Kopplung (`widerrufen_at`), löscht Sitzungen und Code, setzt das Gerätekonto
/// inaktiv und schreibt `art` in die Spur. Eine schon beendete bleibt, wie sie ist (`false`).
/// Jeder Widerrufsweg endet hier; deshalb löscht diese Stelle auch die Personenposition einer
/// Helfer-Kopplung ([`crate::helfer::ende::beende_ortung`]) und ihr Telefon (LLH-2453: nur für
/// die Einsatzleitung, solange die Kopplung läuft; Ablauf und Abschluss leert
/// [`crate::helfer::ende::raeume_profil_beendeter`]). Das Live-Ereignis meldet der
/// Aufrufer (`routes::helfer::melde_helfer_ende`).
pub async fn beenden(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    von: Option<i64>,
    art: KopplungEreignis,
) -> Result<bool, AppError> {
    let geaendert = sqlx::query(
        "UPDATE geraet_kopplung SET widerrufen_at = datetime('now'), widerrufen_von = ?, \
                telefon = NULL \
         WHERE id = ? AND widerrufen_at IS NULL",
    )
    .bind(von)
    .bind(kopplung_id)
    .execute(&mut *conn)
    .await?
    .rows_affected();
    if geaendert == 0 {
        return Ok(false);
    }
    sqlx::query("DELETE FROM session WHERE kopplung_id = ?")
        .bind(kopplung_id)
        .execute(&mut *conn)
        .await?;
    sqlx::query("DELETE FROM geraet_kopplungscode WHERE kopplung_id = ?")
        .bind(kopplung_id)
        .execute(&mut *conn)
        .await?;
    sqlx::query(
        "UPDATE benutzer SET aktiv = 0 WHERE id = (SELECT benutzer_id FROM geraet_kopplung WHERE id = ?)",
    )
    .bind(kopplung_id)
    .execute(&mut *conn)
    .await?;
    ereignis(&mut *conn, kopplung_id, art, von, None).await?;
    crate::helfer::ende::beende_ortung(conn, kopplung_id).await?;
    // Helfer-App Stufe 2 (ADR-0111): die Push-Anmeldung endet mit der Kopplung.
    crate::helfer::push::delete_registration(conn, kopplung_id).await?;
    Ok(true)
}

/// Widerruft alle offenen Kopplungen, die an den Abschnitt gebunden sind, bevor er aufgelöst wird
/// (LFH-1040): ein Gerät ohne Stelle hätte nichts mehr zu tun. Liefert Kennung und Anzeigename
/// jeder widerrufenen Kopplung, damit der Aufrufer sie im ETB nennt und dem Live-Kanal meldet.
pub async fn widerrufe_am_abschnitt(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    abschnitt_id: i64,
    von: i64,
) -> Result<Vec<(i64, String)>, AppError> {
    let offene: Vec<(i64, String)> = sqlx::query_as(
        "SELECT k.id, g.anzeigename FROM geraet_kopplung k JOIN benutzer g ON g.id = k.benutzer_id \
         WHERE k.einsatz_id = ? AND k.abschnitt_id = ? AND k.widerrufen_at IS NULL ORDER BY k.id",
    )
    .bind(einsatz_id)
    .bind(abschnitt_id)
    .fetch_all(&mut *conn)
    .await?;
    for (id, _) in &offene {
        widerrufen(&mut *conn, *id, von).await?;
    }
    Ok(offene)
}

/// Widerruft alle offenen Kopplungen, die an die Einheit gebunden sind, bevor sie aufgelöst oder
/// gelöscht wird (LLH-1579): ein Einheitengerät hätte keine Einheit mehr. Liefert Kennung und
/// Anzeigename jeder widerrufenen Kopplung wie [`widerrufe_am_abschnitt`].
pub async fn widerrufe_an_einheit(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    einheit_id: i64,
    von: i64,
) -> Result<Vec<(i64, String)>, AppError> {
    let offene: Vec<(i64, String)> = sqlx::query_as(
        "SELECT k.id, g.anzeigename FROM geraet_kopplung k JOIN benutzer g ON g.id = k.benutzer_id \
         WHERE k.einsatz_id = ? AND k.einheit_id = ? AND k.widerrufen_at IS NULL ORDER BY k.id",
    )
    .bind(einsatz_id)
    .bind(einheit_id)
    .fetch_all(&mut *conn)
    .await?;
    for (id, _) in &offene {
        widerrufen(&mut *conn, *id, von).await?;
    }
    Ok(offene)
}

/// IDs aller nicht widerrufenen Kopplungen eines Einsatzes (für das Ende beim Abschluss).
pub async fn offene_ids(pool: &SqlitePool, einsatz_id: i64) -> Result<Vec<i64>, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT id FROM geraet_kopplung WHERE einsatz_id = ? AND widerrufen_at IS NULL",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?)
}

/// Kontext einer Gerätesitzung, wenn die Kopplung noch gilt (nicht widerrufen, nicht abgelaufen,
/// Einsatz aktiv und nicht gelöscht). `None` heißt: die Sitzung ist tot.
pub async fn kontext_wenn_gueltig(
    pool: &SqlitePool,
    kopplung_id: i64,
) -> Result<Option<GeraetKontext>, AppError> {
    let zeile: Option<(i64, i64, String, Option<i64>, String, String)> = sqlx::query_as(concat!(
        "SELECT k.id, k.einsatz_id, k.ansicht, ",
        stelle_id!(),
        ", k.bezeichnung, k.laeuft_ab_at \
         FROM geraet_kopplung k JOIN einsatz e ON e.id = k.einsatz_id \
         WHERE k.id = ? AND k.widerrufen_at IS NULL AND k.laeuft_ab_at > datetime('now') \
           AND e.status = 'aktiv' AND e.geloescht_at IS NULL"
    ))
    .bind(kopplung_id)
    .fetch_optional(pool)
    .await?;
    let Some((kopplung_id, einsatz_id, ansicht, stelle_id, bezeichnung, laeuft_ab_at)) = zeile
    else {
        return Ok(None);
    };
    let ansicht = Funktionsansicht::parse(&ansicht)
        .ok_or_else(|| AppError::Internal(format!("Ansicht {ansicht}")))?;
    // Letzter Zugriff, höchstens minütlich: ein Schreibzugriff je Anfrage wäre zu teuer.
    sqlx::query(
        "UPDATE geraet_kopplung SET letzter_zugriff_at = datetime('now') WHERE id = ? \
           AND (letzter_zugriff_at IS NULL OR letzter_zugriff_at < datetime('now', '-60 seconds'))",
    )
    .bind(kopplung_id)
    .execute(pool)
    .await?;
    Ok(Some(GeraetKontext {
        kopplung_id,
        einsatz_id,
        ansicht,
        // Die Art folgt aus der Ansicht; eine Stelle ohne passende Art gibt es nicht.
        stelle: ansicht
            .stellenart()
            .zip(stelle_id)
            .map(|(art, id)| Stelle { art, id }),
        bezeichnung,
        laeuft_ab_at,
    }))
}

/// Ob der Benutzer ein Gerätekonto ist: das einer Kopplung oder eines Helfergeräts (LLH-2444).
pub async fn ist_geraetekonto(pool: &SqlitePool, benutzer_id: i64) -> Result<bool, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM geraet_kopplung WHERE benutzer_id = ?1) \
             OR EXISTS (SELECT 1 FROM helfer_geraet WHERE konto_id = ?1)",
    )
    .bind(benutzer_id)
    .fetch_one(pool)
    .await?)
}

/// Prüft ein gewünschtes Ende gegen [`HOECHSTENS_STUNDEN`] ab jetzt. Erwartet die normalisierte
/// Form `%Y-%m-%d %H:%M:%S` (UTC). Vergangenheit oder zu weit → 400.
pub fn pruefe_ende(
    laeuft_ab_at: &str,
    jetzt: chrono::DateTime<chrono::Utc>,
) -> Result<(), AppError> {
    let ende = crate::zeit::parse_utc(laeuft_ab_at)
        .ok_or_else(|| AppError::Validation("Ungültiges Ende der Kopplung".into()))?;
    if ende <= jetzt {
        return Err(AppError::Validation(
            "Das Ende der Kopplung liegt in der Vergangenheit".into(),
        ));
    }
    if ende > jetzt + chrono::Duration::hours(HOECHSTENS_STUNDEN) {
        return Err(AppError::Validation(format!(
            "Eine Kopplung gilt höchstens {HOECHSTENS_STUNDEN} Stunden"
        )));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    #[test]
    fn ende_wird_begrenzt() {
        let jetzt = chrono::Utc.with_ymd_and_hms(2026, 10, 4, 12, 0, 0).unwrap();
        assert!(pruefe_ende("2026-10-05 12:00:00", jetzt).is_ok());
        assert!(
            pruefe_ende("2026-10-07 12:00:00", jetzt).is_ok(),
            "genau 72 h"
        );
        assert!(matches!(
            pruefe_ende("2026-10-07 12:00:01", jetzt),
            Err(AppError::Validation(_))
        ));
        assert!(matches!(
            pruefe_ende("2026-10-04 11:59:59", jetzt),
            Err(AppError::Validation(_))
        ));
        assert!(matches!(
            pruefe_ende("morgen", jetzt),
            Err(AppError::Validation(_))
        ));
    }

    #[test]
    fn anzeigename_nennt_stelle() {
        assert_eq!(
            anzeigename(Some("UHS Nord"), "Tablet 1"),
            "UHS Nord · Tablet 1"
        );
        assert_eq!(anzeigename(None, "Monitor EL"), "Monitor EL");
    }
}
