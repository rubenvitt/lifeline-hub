use crate::karte_fremdebene::FremdebeneFehler;
use crate::log_drossel::Sammelzeile;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde_json::json;

/// Zentraler Anwendungsfehler. Wird über `IntoResponse` einheitlich
/// als JSON `{ "error": "<Meldung>" }` mit passendem Statuscode beantwortet.
#[derive(Debug)]
pub enum AppError {
    /// Nicht angemeldet / ungültige Session (401).
    Unauthorized,
    /// Offline-Queue-Eintrag gehört zu einer anderen Benutzer-Session (412). Bewusst KEIN 401: ein
    /// veralteter Tab darf die gültige Session des aktuell angemeldeten Benutzers nicht über den
    /// globalen Logout-Pfad beenden.
    OfflineQueueBenutzerMismatch,
    /// Offline-Queue-Eintrag stammt aus dem Browserspeicher einer anderen Instanz unter derselben
    /// Origin (412, LLH-2205, ADR-0128). Gleicher Weg wie oben: die Zeile bleibt liegen, keine
    /// Abmeldung.
    OfflineQueueInstanzMismatch,
    /// Die Sitzung gehört inzwischen einem anderen Benutzer als dem, den der schreibende Tab
    /// erwartet (412, LFH-387). Aus demselben Grund wie oben kein 401.
    SitzungsBenutzerMismatch,
    /// Angemeldet, aber keine Berechtigung (403).
    Forbidden,
    /// Verweigert mit Begründung (403), wo der Aufrufer wissen muss, welcher Weg stattdessen geht,
    /// etwa „Admins melden sich hier per Passkey an“ (LLH-1493).
    ForbiddenMit(String),
    /// Die Lesesperre eines Einsatzes (403, LLH-1819): `{error, grund}` mit dem Grund aus
    /// [`LeseSperre`], damit der Client den Weg heraus nennt statt „Erneut abrufen“ anzubieten.
    /// Nur `berechtigung::fordere_lesezugriff` und der Org-Floor liefern ihn; jeder andere 403
    /// bleibt [`AppError::Forbidden`] (`src/AGENTS.md`, Statuscode-Konvention).
    KeinLesezugriff(LeseSperre),
    /// Ressource nicht gefunden (404).
    NotFound,
    /// Eingabe ungültig (400) — Meldung wird ausgegeben.
    Validation(String),
    /// Konflikt mit dem aktuellen Zustand (409), z.B. doppelter Benutzername.
    Conflict(String),
    /// Anfrage verstanden, aber der aktuelle Zustand verbietet sie (422),
    /// z.B. ein nicht erlaubter Status-Übergang.
    UnprocessableEntity(String),
    /// Datenbankfehler (500) — Details nur im Log, nicht in der Antwort.
    Database(sqlx::Error),
    /// Sonstiger interner Fehler (500).
    Internal(String),
    /// Feature ist nicht konfiguriert/verfügbar (501), z.B. ein nicht eingerichteter Upstream-Service.
    NotImplemented(String),
    /// Ein angesprochener Upstream-Dienst ist fehlgeschlagen/unerreichbar (502).
    BadGateway(String),
    /// Der Dienst kann die Anfrage vorübergehend nicht bedienen (503), z. B. weil der Virenscanner
    /// fail-closed nicht erreichbar ist. Signalisiert „später erneut versuchen“.
    ServiceUnavailable(String),
    /// 503 mit maschinenlesbarem Grund für die Helfer-App (LLH-2392): `{error, reason}`. Der
    /// Schlüssel heißt wie in `routes::helfer::abgewiesen` englisch `reason`, weil die App ihn
    /// liest; heute nur `relay_backlog` (`helfer::vermittlung::GRUND_AUSGANG_VOLL`).
    ServiceUnavailableGrund {
        meldung: String,
        grund: &'static str,
    },
    /// Zu viele Anfragen (429): die Anmelde-Bremsen je Quelle (`auth::rate_limit`) und je Konto am
    /// zweiten Faktor (`auth::totp::schutz`) sowie die Upload-Plätze je Konto
    /// (`transfer::upload_konto`, LLH-2188). Anders als 503: dieser eine Aufrufer darf gerade
    /// nicht, vorübergehend und selbstheilend.
    TooManyRequests(String),
    /// Body über dem Limit der Route (413, LFH-1074): abgewiesen beim Lesen, vor dem Handler
    /// (`crate::extract::JsonBody`).
    PayloadTooLarge(String),
    /// Das Gegenüber einer Instanzkopplung spricht eine zu alte oder zu neue Protokollversion
    /// (426, LLH-1490, design.md D5): nur Melden geht noch.
    UpgradeRequired(String),
    /// Eine Mengen-Anfrage scheitert an einzelnen Zeilen (422, LLH-1100, Change
    /// `iw7x9980-sammel-disposition` D2): `{error, zeilen: [{art, id, grund}]}`. Additiv zum
    /// Umschlag, damit der Client je Zeile markieren kann; nichts ist geschrieben.
    Zeilen {
        meldung: String,
        zeilen: Vec<ZeilenGrund>,
    },
    /// 422 mit maschinenlesbarem Grund (LLH-2093): `{error, grund}`, additiv zum Umschlag wie
    /// [`AppError::Veraltet`] und [`AppError::NichtInListe`]. Der Client liest `grund` aus jedem
    /// Fehlerkörper (`frontend/src/api/client.ts`); heute nur der Ausgangskorb
    /// (`ausgang::AusgangFehler::as_str`), etwa „Kein Mailserver eingerichtet“.
    UnprocessableGrund {
        meldung: String,
        grund: &'static str,
    },
    /// 409 mit maschinenlesbarem Grund (LLH-2201): `{error, grund}` wie
    /// [`AppError::UnprocessableGrund`]; heute nur der Doppelversand im Ausgangskorb (`doppelt`).
    ConflictGrund {
        meldung: String,
        grund: &'static str,
    },
    /// 429 mit maschinenlesbarem Grund und `Retry-After` in Sekunden (LLH-2201): `{error, grund}`;
    /// heute nur die Sendegrenze des Ausgangskorbs (`sendegrenze`, ADR-0122).
    TooManyRequestsGrund {
        meldung: String,
        grund: &'static str,
        retry_after_s: u64,
    },
    /// Abweisung einer Route der Helfer-App mit maschinenlesbarem Grund (LLH-2398): `{error,
    /// reason}` wie `routes::helfer::abgewiesen`, weil die Apps `reason` lesen (das Web liest
    /// `grund`). Mit `retry_after_s` zusätzlich der Kopf `Retry-After` in Sekunden. Anders als die
    /// fertige `Response` geht sie durch `?` und aus einer Schreibtransaktion heraus.
    HelferAbgewiesen {
        status: StatusCode,
        meldung: String,
        reason: &'static str,
        retry_after_s: Option<u64>,
    },
    /// Die Person steht in keiner Liste dieser Sitzung (404, LLH-1682, Change
    /// `l3vfnpdz-personen-zeilenabgleich` D4): `{error, grund: "nicht_in_liste"}`. Additiv zum
    /// Umschlag wie [`AppError::Zeilen`], damit der Client sie vom 404 einer unbekannten Route
    /// unterscheidet (etwa nach einem Server-Rollback) und nur dann die Zeile herausnimmt.
    NichtInListe,
    /// Sperrkonflikt (409, LLH-1920): der Datensatz hat sich seit dem Basisstand
    /// (`basis_geaendert_at`) geändert. `{error, grund: "veraltet"}`, damit der Client ihn vom
    /// übrigen 409 (Lebenszyklus, doppelte Bezeichnung) trennt und nur hier „Zwischenzeitlich
    /// geändert“ fragt (`src/AGENTS.md`, Statuscode-Konvention).
    Veraltet,
    /// Laufende Einsätze verlören die letzte aktive Person mit „Zugriff verwalten“
    /// (`incident:members`; 409, LLH-2198, seit LLH-2282 nach dem Recht statt der Rolle):
    /// `{error, grund: "letzte_einsatzleitung", incidents: [{id, name}]}`. Name und `grund` sind
    /// Grenzwerte und bleiben. Deaktivieren geht mit Bestätigung weiter, der Client nennt die
    /// Einsätze in der Rückfrage; Rolle ändern, Mitglied entfernen und eine Einsatzrolle
    /// bearbeiten haben keinen Bestätigungsweg.
    LetzteEinsatzleitung(Vec<BetroffenerEinsatz>),
    /// Eine eigene Einsatzrolle ist in laufenden Einsätzen vergeben und lässt sich deshalb nicht
    /// löschen (409, LLH-2528): `{error, grund: "rolle_vergeben", incidents: [{id, name}]}` wie
    /// [`AppError::LetzteEinsatzleitung`]. Der Löschen-Dialog nennt die Einsätze als Verweise.
    RolleVergeben(Vec<BetroffenerEinsatz>),
    /// Eine Fremdebene der Lagekarte ist abgelehnt (LLH-2099): `{error, grund}` mit dem Code aus
    /// [`FremdebeneFehler`], 413 bei `zu_gross`, sonst 400. Der Client zeigt den Text zum Code.
    Fremdebene(FremdebeneFehler),
}

/// Wert von `grund` im Umschlag von [`AppError::NichtInListe`]; der Client vergleicht ihn
/// (`frontend/src/api/client.ts`, `GRUND_NICHT_IN_LISTE`).
pub const GRUND_NICHT_IN_LISTE: &str = "nicht_in_liste";

/// Ein Einsatz im Umschlag von `AppError::LetzteEinsatzleitung` und in der Admin-Spur des
/// bestätigten Deaktivierens (LLH-2247, `ZugangsAngaben::einsaetze`).
#[derive(
    Debug,
    Clone,
    PartialEq,
    Eq,
    serde::Serialize,
    serde::Deserialize,
    sqlx::FromRow,
    utoipa::ToSchema,
)]
pub struct BetroffenerEinsatz {
    pub id: i64,
    pub name: String,
}

/// Wert von `grund` im Umschlag von [`AppError::LetzteEinsatzleitung`]; der Client vergleicht
/// ihn (`frontend/src/api/client.ts`, `GRUND_LETZTE_EINSATZLEITUNG`).
pub const GRUND_LETZTE_EINSATZLEITUNG: &str = "letzte_einsatzleitung";

/// Wert von `grund` im Umschlag von [`AppError::RolleVergeben`]; der Client vergleicht ihn
/// (`frontend/src/api/client.ts`, `GRUND_ROLLE_VERGEBEN`).
pub const GRUND_ROLLE_VERGEBEN: &str = "rolle_vergeben";

/// Wert von `grund` im Umschlag von [`AppError::Veraltet`]; der Client vergleicht ihn
/// (`frontend/src/api/client.ts`, `GRUND_VERALTET`).
pub const GRUND_VERALTET: &str = "veraltet";

crate::wire_enum::wire_enum! {
    /// Warum ein Einsatz nicht lesbar ist (LLH-1819), als `grund` im 403 von
    /// [`AppError::KeinLesezugriff`]. Der Client vergleicht die Werte
    /// (`frontend/src/api/client.ts`, `GRUND_KEIN_MITGLIED` u. a.). Reihenfolge der Prüfung und
    /// warum ein Fremder nur `kein_mitglied` sieht: `einsatz::berechtigung::lese_sperre`.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, utoipa::ToSchema)]
    pub enum LeseSperre {
        /// Weder Mitglied noch höhere Berechtigung mit Fremdeinsatz-Lesezugriff.
        KeinMitglied => "kein_mitglied",
        /// Mitglied ohne Einsatzleitung; der Einsatz ist abgeschlossen und die Nachlauffrist vorbei.
        NachlaufAbgelaufen => "nachlauf_abgelaufen",
        /// Löschvermerk (`geloescht_at`) oder abgelaufene Aufbewahrungsfrist (`retention_bis`).
        NichtMehrLesbar => "nicht_mehr_lesbar",
    }
}

crate::wire_enum::wire_enum! {
    /// Wovon die ID einer abgelehnten Zeile spricht: IDs von Personal und Fahrzeugen können
    /// kollidieren (LLH-1100, D2). Beim Disponieren sind es Stamm-IDs, in einer Mengen-Anfrage im
    /// Einsatz die der Disposition (LLH-1073). Wire == `as_str()`.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, utoipa::ToSchema)]
    pub enum ZeilenArt {
        /// Person (`personal.id`, im Einsatz `einsatz_personal.id`).
        Personal => "personal",
        /// Fahrzeug (`fahrzeug.id`, im Einsatz `einsatz_fahrzeug.id`).
        Fahrzeug => "fahrzeug",
        /// Material-Position einer Einheiten-Vorlage (`einheit_vorlage_material.id`, LLH-1261).
        Material => "material",
        /// Schicht eines Schichtplans (Zeitraum, der Index der erzeugten Schicht, LLH-1552).
        Planschicht => "planschicht",
        /// Zeile einer eingelesenen Datei (Zeilennummer wie in der Tabelle, 0 = die ganze
        /// Datei, LLH-1556).
        Dateizeile => "dateizeile",
    }
    try_from = |s| format!("Ungültige Zeilenart: {s}");
}

/// Grund, warum eine Zeile einer Mengen-Anfrage abgelehnt ist (LLH-1100, D2).
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, utoipa::ToSchema)]
pub struct ZeilenGrund {
    pub art: ZeilenArt,
    /// Die ID, wie die Anfrage sie nannte (Stamm-ID beim Disponieren, sonst die der Disposition).
    pub id: i64,
    /// Kurzgrund zum Anzeigen an der Zeile, etwa „außer Dienst“.
    pub grund: String,
}

/// Antwort einer an einzelnen Zeilen abgelehnten Mengen-Anfrage (422, LLH-1100): der Umschlag
/// `{error}` und je abgelehnter Zeile ein [`ZeilenGrund`].
#[derive(Debug, Clone, serde::Serialize, utoipa::ToSchema)]
pub struct ZeilenFehler {
    pub error: String,
    pub zeilen: Vec<ZeilenGrund>,
}

impl std::fmt::Display for AppError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            AppError::Unauthorized => write!(f, "Nicht angemeldet"),
            AppError::OfflineQueueBenutzerMismatch => {
                write!(f, "Offline-Eintrag gehört zu einem anderen Benutzer")
            }
            AppError::OfflineQueueInstanzMismatch => {
                write!(f, "Offline-Eintrag gehört zu einer anderen Instanz")
            }
            AppError::SitzungsBenutzerMismatch => {
                write!(f, "Die Sitzung gehört inzwischen einem anderen Benutzer")
            }
            AppError::Forbidden | AppError::KeinLesezugriff(_) => write!(f, "Keine Berechtigung"),
            AppError::ForbiddenMit(m) => write!(f, "{m}"),
            AppError::NotFound | AppError::NichtInListe => write!(f, "Nicht gefunden"),
            AppError::Validation(m) => write!(f, "{m}"),
            AppError::Conflict(m) => write!(f, "{m}"),
            AppError::Veraltet => write!(
                f,
                "Der Datensatz wurde zwischenzeitlich geändert. Bitte neu laden."
            ),
            AppError::UnprocessableEntity(m) => write!(f, "{m}"),
            AppError::UnprocessableGrund { meldung, .. }
            | AppError::ConflictGrund { meldung, .. }
            | AppError::TooManyRequestsGrund { meldung, .. }
            | AppError::ServiceUnavailableGrund { meldung, .. }
            | AppError::HelferAbgewiesen { meldung, .. } => write!(f, "{meldung}"),
            AppError::Database(e) => write!(f, "Datenbankfehler: {e}"),
            AppError::Internal(m) => write!(f, "{m}"),
            AppError::NotImplemented(m) => write!(f, "{m}"),
            AppError::BadGateway(m) => write!(f, "{m}"),
            AppError::ServiceUnavailable(m) => write!(f, "{m}"),
            AppError::TooManyRequests(m) => write!(f, "{m}"),
            AppError::PayloadTooLarge(m) => write!(f, "{m}"),
            AppError::UpgradeRequired(m) => write!(f, "{m}"),
            AppError::Zeilen { meldung, .. } => write!(f, "{meldung}"),
            AppError::Fremdebene(fehler) => write!(f, "{}", fehler.meldung()),
            AppError::LetzteEinsatzleitung(_) => write!(
                f,
                "Danach verwaltet in laufenden Einsätzen niemand mehr den Zugriff"
            ),
            AppError::RolleVergeben(_) => {
                write!(f, "Die Rolle ist in laufenden Einsätzen vergeben")
            }
        }
    }
}

impl std::error::Error for AppError {}

impl From<FremdebeneFehler> for AppError {
    fn from(fehler: FremdebeneFehler) -> Self {
        AppError::Fremdebene(fehler)
    }
}

/// Antwort, wenn eine Anfrage zu lange gebraucht hat: das Zeitbudget der Zulassung
/// (`crate::zulassung`) oder die Lesefrist einer Datenbankanweisung (`crate::db::LESE_FRIST`,
/// LLH-2226). Ein Retry hilft hier meist nicht.
pub(crate) const ZEIT_UEBERSCHRITTEN: &str =
    "Die Anfrage hat das Zeitbudget des Servers überschritten.";

impl From<sqlx::Error> for AppError {
    fn from(err: sqlx::Error) -> Self {
        AppError::Database(err)
    }
}

impl AppError {
    /// Statuscode für diese Fehlerart.
    pub fn status(&self) -> StatusCode {
        match self {
            AppError::Unauthorized => StatusCode::UNAUTHORIZED,
            AppError::OfflineQueueBenutzerMismatch => StatusCode::PRECONDITION_FAILED,
            AppError::OfflineQueueInstanzMismatch => StatusCode::PRECONDITION_FAILED,
            AppError::SitzungsBenutzerMismatch => StatusCode::PRECONDITION_FAILED,
            AppError::Forbidden | AppError::ForbiddenMit(_) | AppError::KeinLesezugriff(_) => {
                StatusCode::FORBIDDEN
            }
            AppError::NotFound | AppError::NichtInListe => StatusCode::NOT_FOUND,
            AppError::Validation(_) => StatusCode::BAD_REQUEST,
            AppError::Conflict(_)
            | AppError::Veraltet
            | AppError::ConflictGrund { .. }
            | AppError::LetzteEinsatzleitung(_)
            | AppError::RolleVergeben(_) => StatusCode::CONFLICT,
            AppError::UnprocessableEntity(_) | AppError::UnprocessableGrund { .. } => {
                StatusCode::UNPROCESSABLE_ENTITY
            }
            // Sicherheitsnetz: nicht vorab abgefangene Constraint-Verletzungen bekommen einen
            // fachlichen
            // Statuscode statt 500.
            AppError::Database(e) => {
                if crate::db::is_fristabbruch(e) {
                    // Die Lesefrist hat die Anweisung abgebrochen (LLH-2226): wie das Zeitbudget
                    // der Zulassung, nicht als Defekt.
                    StatusCode::SERVICE_UNAVAILABLE
                } else if Self::ist_ueberlast(e) {
                    // Überlast, kein Defekt → fachlich „später erneut versuchen" statt
                    // undurchsichtigem 500. Zwei Quellen, siehe [`AppError::ist_ueberlast`].
                    StatusCode::SERVICE_UNAVAILABLE
                } else {
                    self.constraint_violation()
                        .map(|(status, _)| status)
                        .unwrap_or(StatusCode::INTERNAL_SERVER_ERROR)
                }
            }
            AppError::Internal(_) => StatusCode::INTERNAL_SERVER_ERROR,
            AppError::NotImplemented(_) => StatusCode::NOT_IMPLEMENTED,
            AppError::BadGateway(_) => StatusCode::BAD_GATEWAY,
            AppError::ServiceUnavailable(_) | AppError::ServiceUnavailableGrund { .. } => {
                StatusCode::SERVICE_UNAVAILABLE
            }
            AppError::TooManyRequests(_) | AppError::TooManyRequestsGrund { .. } => {
                StatusCode::TOO_MANY_REQUESTS
            }
            AppError::HelferAbgewiesen { status, .. } => *status,
            AppError::PayloadTooLarge(_) => StatusCode::PAYLOAD_TOO_LARGE,
            AppError::UpgradeRequired(_) => StatusCode::UPGRADE_REQUIRED,
            AppError::Zeilen { .. } => StatusCode::UNPROCESSABLE_ENTITY,
            AppError::Fremdebene(FremdebeneFehler::ZuGross) => StatusCode::PAYLOAD_TOO_LARGE,
            AppError::Fremdebene(_) => StatusCode::BAD_REQUEST,
        }
    }

    /// `true`, wenn der DB-Fehler eine *transiente Überlast* ist (→ 503 statt 500):
    ///
    /// - **Erschöpfte Busy-Retries**: `write_retry!` hat nach `MAX_VERSUCHE` aufgegeben.
    /// - **Pool-Timeout**: alle Verbindungen belegt, `acquire_timeout` (`db.rs`) abgelaufen. Sonst
    ///   sähe Backpressure aus wie ein Serverdefekt.
    ///
    /// Exakte Varianten-Prüfung, weil der Zweig auf dem `?`-Pfad aller Handler sitzt und keine
    /// andere Fehlerklasse mitreißen darf.
    fn ist_ueberlast(e: &sqlx::Error) -> bool {
        crate::tx::ist_busy(e) || matches!(e, sqlx::Error::PoolTimedOut)
    }

    /// Sicherheitsnetz für DB-Constraint-Verletzungen (LFH-245): UNIQUE/FK → 409, CHECK → 422, mit
    /// generischer Meldung; der konkrete Constraint steht nur im Log. Per-Handler-Prechecks bleiben
    /// für präzise Meldungen zuständig, das Netz fängt Vergessenes und Races.
    fn constraint_violation(&self) -> Option<(StatusCode, &'static str)> {
        let AppError::Database(sqlx::Error::Database(db)) = self else {
            return None;
        };
        // Schreibschutz übernommener Stammdaten (LLH-1493, `migrations/0306`): der Trigger
        // bricht mit dieser Nachricht ab.
        if db
            .message()
            .contains(crate::instanz::stammdaten::SCHUTZ_NACHRICHT)
        {
            return Some((StatusCode::CONFLICT, "Wird am Hub gepflegt."));
        }
        // Schreibschutz eines Spiegels (LLH-1492, `migrations/0314`, design.md D10).
        if db
            .message()
            .contains(crate::instanz::spiegel::SCHUTZ_NACHRICHT)
        {
            return Some((
                StatusCode::CONFLICT,
                "Dieser Einsatz ist ein Spiegel; ändern geht nur als Antrag an die führende Instanz.",
            ));
        }
        if db.is_unique_violation() {
            Some((
                StatusCode::CONFLICT,
                "Ein Eintrag mit diesen Werten existiert bereits.",
            ))
        } else if db.is_foreign_key_violation() {
            Some((
                StatusCode::CONFLICT,
                "Der Vorgang steht in Konflikt mit verknüpften Datensätzen.",
            ))
        } else if db.is_check_violation() {
            Some((
                StatusCode::UNPROCESSABLE_ENTITY,
                "Die Eingabe verletzt eine Konsistenzregel.",
            ))
        } else {
            None
        }
    }
}

impl AppError {
    /// Der Text, den der Client sieht. Server-Fehler werden hier geloggt und generisch
    /// beantwortet, damit keine internen Details (SQL, Pfade) nach außen gelangen. Auch die
    /// öffentliche API (`crate::public_api::ApiError`) nimmt ihren Text von hier.
    pub(crate) fn public_message(&self) -> String {
        match self {
            AppError::Database(e) => {
                if crate::db::is_fristabbruch(e) {
                    // Gedrosselt wie die Überlast unten: eine teure Abfrage kann je Anfrage
                    // wiederkommen. Häufen sich die Zeilen, gehört die Abfrage angesehen.
                    static FRIST_ABBRUCH: Sammelzeile = Sammelzeile::neu();
                    if let Some(f) = FRIST_ABBRUCH.zaehlen() {
                        tracing::warn!(
                            anzahl = f.anzahl,
                            seit_s = f.seit_s,
                            "Leseanweisung nach Frist abgebrochen (503), Sammelzeile: {e}"
                        );
                    }
                    ZEIT_UEBERSCHRITTEN.to_string()
                } else if Self::ist_ueberlast(e) {
                    // Transiente Überlast: 503, dieselbe Klassifikation wie in `status()`. Nur die
                    // Log-Zeile
                    // unterscheidet die zwei Quellen, weil sie verschiedene Gegenmaßnahmen
                    // nahelegen.
                    //
                    // Gedrosselt (LFH-925): unter Überlast entsteht der Zweig je Anfrage, auch auf
                    // Pfaden ohne Anmeldung.
                    static POOL_ERSCHOEPFT: Sammelzeile = Sammelzeile::neu();
                    static SCHREIBKONFLIKT: Sammelzeile = Sammelzeile::neu();
                    if matches!(e, sqlx::Error::PoolTimedOut) {
                        // Alle Pool-Slots belegt, `acquire_timeout` abgelaufen.
                        if let Some(f) = POOL_ERSCHOEPFT.zaehlen() {
                            tracing::warn!(
                                anzahl = f.anzahl,
                                seit_s = f.seit_s,
                                "Verbindungspool erschöpft (503), Sammelzeile: {e}"
                            );
                        }
                    } else if let Some(f) = SCHREIBKONFLIKT.zaehlen() {
                        tracing::warn!(
                            anzahl = f.anzahl,
                            seit_s = f.seit_s,
                            "Schreibkonflikt nach Busy-Retries (503), Sammelzeile: {e}"
                        );
                    }
                    "Dienst vorübergehend ausgelastet — bitte erneut versuchen.".to_string()
                } else if let Some((_, generic)) = self.constraint_violation() {
                    // Constraint-Verletzung: fachlich beantworten, das SQL-Detail
                    // (Constraint-Name, Werte) bleibt im Log.
                    tracing::warn!("Constraint-Verletzung (Sicherheitsnetz): {e}");
                    generic.to_string()
                } else {
                    tracing::error!("Datenbankfehler: {e}");
                    "Interner Serverfehler".to_string()
                }
            }
            AppError::Internal(m) => {
                tracing::error!("Interner Fehler: {m}");
                "Interner Serverfehler".to_string()
            }
            other => other.to_string(),
        }
    }
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        let status = self.status();
        if let AppError::Zeilen { meldung, zeilen } = self {
            return (
                status,
                Json(ZeilenFehler {
                    error: meldung,
                    zeilen,
                }),
            )
                .into_response();
        }
        if let AppError::UnprocessableGrund { meldung, grund }
        | AppError::ConflictGrund { meldung, grund } = self
        {
            return (status, Json(json!({ "error": meldung, "grund": grund }))).into_response();
        }
        if let AppError::HelferAbgewiesen {
            meldung,
            reason,
            retry_after_s,
            ..
        } = self
        {
            let body = Json(json!({ "error": meldung, "reason": reason }));
            return match retry_after_s {
                Some(s) => (
                    status,
                    [(axum::http::header::RETRY_AFTER, s.to_string())],
                    body,
                )
                    .into_response(),
                None => (status, body).into_response(),
            };
        }
        if let AppError::ServiceUnavailableGrund { meldung, grund } = self {
            return (status, Json(json!({ "error": meldung, "reason": grund }))).into_response();
        }
        if let AppError::TooManyRequestsGrund {
            meldung,
            grund,
            retry_after_s,
        } = self
        {
            return (
                status,
                [(axum::http::header::RETRY_AFTER, retry_after_s.to_string())],
                Json(json!({ "error": meldung, "grund": grund })),
            )
                .into_response();
        }
        if let AppError::Veraltet = self {
            let message = self.public_message();
            return (
                status,
                Json(json!({ "error": message, "grund": GRUND_VERALTET })),
            )
                .into_response();
        }
        if let AppError::LetzteEinsatzleitung(einsaetze) | AppError::RolleVergeben(einsaetze) =
            &self
        {
            let grund = if matches!(self, AppError::RolleVergeben(_)) {
                GRUND_ROLLE_VERGEBEN
            } else {
                GRUND_LETZTE_EINSATZLEITUNG
            };
            let message = self.public_message();
            return (
                status,
                Json(json!({
                    "error": message,
                    "grund": grund,
                    "incidents": einsaetze,
                })),
            )
                .into_response();
        }
        if let AppError::KeinLesezugriff(sperre) = self {
            let message = self.public_message();
            return (
                status,
                Json(json!({ "error": message, "grund": sperre.as_str() })),
            )
                .into_response();
        }
        if let AppError::Fremdebene(fehler) = self {
            return (
                status,
                Json(json!({ "error": fehler.meldung(), "grund": fehler.as_str() })),
            )
                .into_response();
        }
        if let AppError::NichtInListe = self {
            let message = self.public_message();
            return (
                status,
                Json(json!({ "error": message, "grund": GRUND_NICHT_IN_LISTE })),
            )
                .into_response();
        }
        let message = self.public_message();
        (status, Json(json!({ "error": message }))).into_response()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::to_bytes;

    #[tokio::test]
    async fn nicht_in_liste_ist_404_mit_grund() {
        let resp = AppError::NichtInListe.into_response();
        assert_eq!(resp.status(), StatusCode::NOT_FOUND);
        let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(json["error"], "Nicht gefunden");
        assert_eq!(json["grund"], GRUND_NICHT_IN_LISTE);
    }

    /// LLH-1819: die Lesesperre eines Einsatzes nennt ihren Grund, damit der Client den Weg
    /// heraus beschreiben kann statt „Erneut abrufen“ anzubieten.
    #[tokio::test]
    async fn kein_lesezugriff_ist_403_mit_grund() {
        let resp = AppError::KeinLesezugriff(LeseSperre::NachlaufAbgelaufen).into_response();
        assert_eq!(resp.status(), StatusCode::FORBIDDEN);
        let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(json["error"], "Keine Berechtigung");
        assert_eq!(json["grund"], "nachlauf_abgelaufen");
    }

    /// LLH-1920: der Sperrkonflikt (CAS) trägt `grund: "veraltet"`, damit der Client ihn vom
    /// übrigen 409 (Lebenszyklus, doppelte Bezeichnung) unterscheidet.
    #[tokio::test]
    async fn veraltet_ist_409_mit_grund() {
        let resp = AppError::Veraltet.into_response();
        assert_eq!(resp.status(), StatusCode::CONFLICT);
        let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(
            json["error"],
            "Der Datensatz wurde zwischenzeitlich geändert. Bitte neu laden."
        );
        assert_eq!(json["grund"], GRUND_VERALTET);
    }

    /// LLH-2099: eine abgelehnte Fremdebene nennt ihren Code als `grund`; eine zu große Datei
    /// ist 413, alles andere 400.
    #[tokio::test]
    async fn fremdebene_ist_400_mit_grund_und_413_bei_zu_gross() {
        let resp = AppError::Fremdebene(FremdebeneFehler::Koordinaten).into_response();
        assert_eq!(resp.status(), StatusCode::BAD_REQUEST);
        let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(
            json["error"],
            "Die Koordinaten liegen außerhalb der Erde. Ist die Datei in WGS84?"
        );
        assert_eq!(json["grund"], "koordinaten");

        let resp = AppError::Fremdebene(FremdebeneFehler::ZuGross).into_response();
        assert_eq!(resp.status(), StatusCode::PAYLOAD_TOO_LARGE);
        let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(json["error"], "Die Datei ist zu groß (höchstens 10 MB).");
        assert_eq!(json["grund"], "zu_gross");
    }

    #[tokio::test]
    async fn unprocessable_grund_ist_422_mit_grund() {
        let resp = AppError::UnprocessableGrund {
            meldung: "Kein Mailserver eingerichtet".into(),
            grund: "anbindung_fehlt",
        }
        .into_response();
        assert_eq!(resp.status(), StatusCode::UNPROCESSABLE_ENTITY);
        let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(json["error"], "Kein Mailserver eingerichtet");
        assert_eq!(json["grund"], "anbindung_fehlt");
    }

    #[tokio::test]
    async fn conflict_grund_ist_409_mit_grund() {
        let resp = AppError::ConflictGrund {
            meldung: "Schon gesendet".into(),
            grund: "doppelt",
        }
        .into_response();
        assert_eq!(resp.status(), StatusCode::CONFLICT);
        let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(json["error"], "Schon gesendet");
        assert_eq!(json["grund"], "doppelt");
    }

    #[tokio::test]
    async fn too_many_requests_grund_ist_429_mit_retry_after() {
        let resp = AppError::TooManyRequestsGrund {
            meldung: "Sendegrenze erreicht".into(),
            grund: "sendegrenze",
            retry_after_s: 125,
        }
        .into_response();
        assert_eq!(resp.status(), StatusCode::TOO_MANY_REQUESTS);
        assert_eq!(
            resp.headers().get(axum::http::header::RETRY_AFTER).unwrap(),
            "125"
        );
        let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(json["grund"], "sendegrenze");
    }

    /// LLH-2398: die Abweisung der Helfer-App trägt `reason` (nicht `grund`), ihren Status und
    /// nur mit `retry_after_s` den Kopf `Retry-After`.
    #[tokio::test]
    async fn helfer_abgewiesen_traegt_reason_und_status() {
        let resp = AppError::HelferAbgewiesen {
            status: StatusCode::UNPROCESSABLE_ENTITY,
            meldung: "Zu viele".into(),
            reason: "requests_limit",
            retry_after_s: None,
        }
        .into_response();
        assert_eq!(resp.status(), StatusCode::UNPROCESSABLE_ENTITY);
        assert!(resp
            .headers()
            .get(axum::http::header::RETRY_AFTER)
            .is_none());
        let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(json["error"], "Zu viele");
        assert_eq!(json["reason"], "requests_limit");
        assert!(json.get("grund").is_none());

        let resp = AppError::HelferAbgewiesen {
            status: StatusCode::TOO_MANY_REQUESTS,
            meldung: "Später".into(),
            reason: "join_limit",
            retry_after_s: Some(42),
        }
        .into_response();
        assert_eq!(resp.status(), StatusCode::TOO_MANY_REQUESTS);
        assert_eq!(
            resp.headers().get(axum::http::header::RETRY_AFTER).unwrap(),
            "42"
        );
    }

    #[tokio::test]
    async fn zu_grosser_body_ist_413_mit_meldung() {
        let resp = AppError::PayloadTooLarge("Anfrage ist zu groß.".into()).into_response();
        assert_eq!(resp.status(), StatusCode::PAYLOAD_TOO_LARGE);
        let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(json["error"], "Anfrage ist zu groß.");
    }

    #[test]
    fn offline_queue_benutzerwechsel_ist_412_ohne_auth_401_umzudeuten() {
        assert_eq!(
            AppError::OfflineQueueBenutzerMismatch.status(),
            StatusCode::PRECONDITION_FAILED
        );
        assert_eq!(AppError::Unauthorized.status(), StatusCode::UNAUTHORIZED);
    }

    /// LLH-2205: eine vorgemerkte Zeile einer anderen Instanz (gleiche Origin) nimmt denselben
    /// Weg wie der Benutzer-Konflikt (412, Zeile bleibt liegen, keine Abmeldung), mit eigener
    /// Meldung.
    #[test]
    fn offline_queue_instanzwechsel_ist_412_mit_eigener_meldung() {
        assert_eq!(
            AppError::OfflineQueueInstanzMismatch.status(),
            StatusCode::PRECONDITION_FAILED
        );
        assert_ne!(
            AppError::OfflineQueueInstanzMismatch.to_string(),
            AppError::OfflineQueueBenutzerMismatch.to_string()
        );
    }

    /// LFH-387: ein veralteter Tab schreibt unter einer inzwischen fremden Sitzung. Wie der
    /// Queue-Fall 412 und nie 401 — sonst meldete die Sitzungswache die gültige Sitzung ab —,
    /// aber mit eigener Meldung, damit Log und Fehlertext die beiden Fälle trennen.
    #[test]
    fn sitzungs_benutzerwechsel_ist_412_mit_eigener_meldung() {
        assert_eq!(
            AppError::SitzungsBenutzerMismatch.status(),
            StatusCode::PRECONDITION_FAILED
        );
        assert_ne!(
            AppError::SitzungsBenutzerMismatch.to_string(),
            AppError::OfflineQueueBenutzerMismatch.to_string()
        );
    }

    /// 1-Verbindungs-In-Memory-Pool mit aktivierten Foreign Keys, damit echte
    /// Constraint-Verletzungen (UNIQUE/FK/CHECK) für das Sicherheitsnetz reproduzierbar sind.
    async fn mem_pool() -> sqlx::SqlitePool {
        use std::str::FromStr;
        let opts = sqlx::sqlite::SqliteConnectOptions::from_str("sqlite::memory:")
            .unwrap()
            .foreign_keys(true);
        sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(opts)
            .await
            .unwrap()
    }

    #[tokio::test]
    async fn unique_violation_maps_to_409() {
        let pool = mem_pool().await;
        sqlx::query("CREATE TABLE t (k TEXT UNIQUE)")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("INSERT INTO t (k) VALUES ('a')")
            .execute(&pool)
            .await
            .unwrap();
        let err = sqlx::query("INSERT INTO t (k) VALUES ('a')")
            .execute(&pool)
            .await
            .unwrap_err();
        let app: AppError = err.into();
        assert_eq!(app.status(), StatusCode::CONFLICT);
    }

    #[tokio::test]
    async fn foreign_key_violation_maps_to_409() {
        let pool = mem_pool().await;
        sqlx::query("CREATE TABLE parent (id INTEGER PRIMARY KEY)")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("CREATE TABLE child (p INTEGER REFERENCES parent(id))")
            .execute(&pool)
            .await
            .unwrap();
        let err = sqlx::query("INSERT INTO child (p) VALUES (999)")
            .execute(&pool)
            .await
            .unwrap_err();
        let app: AppError = err.into();
        assert_eq!(app.status(), StatusCode::CONFLICT);
    }

    #[tokio::test]
    async fn check_violation_maps_to_422() {
        let pool = mem_pool().await;
        sqlx::query("CREATE TABLE t (n INTEGER CHECK (n > 0))")
            .execute(&pool)
            .await
            .unwrap();
        let err = sqlx::query("INSERT INTO t (n) VALUES (-1)")
            .execute(&pool)
            .await
            .unwrap_err();
        let app: AppError = err.into();
        assert_eq!(app.status(), StatusCode::UNPROCESSABLE_ENTITY);
    }

    #[tokio::test]
    async fn constraint_violation_response_is_generic_not_internal_error() {
        let pool = mem_pool().await;
        sqlx::query("CREATE TABLE t (k TEXT UNIQUE)")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("INSERT INTO t (k) VALUES ('a')")
            .execute(&pool)
            .await
            .unwrap();
        let err = sqlx::query("INSERT INTO t (k) VALUES ('a')")
            .execute(&pool)
            .await
            .unwrap_err();
        let resp = AppError::from(err).into_response();
        assert_eq!(resp.status(), StatusCode::CONFLICT);

        let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        // Fachlich beantwortet, aber generisch: kein nackter 500-Text und kein SQL-Leak.
        assert_ne!(json["error"], "Interner Serverfehler");
        let msg = json["error"].as_str().unwrap();
        assert!(
            !msg.contains("UNIQUE"),
            "Meldung darf kein SQL-Detail leaken: {msg}"
        );
    }

    #[tokio::test]
    async fn unauthorized_maps_to_401() {
        let resp = AppError::Unauthorized.into_response();
        assert_eq!(resp.status(), StatusCode::UNAUTHORIZED);
    }

    #[tokio::test]
    async fn validation_maps_to_400_with_message() {
        let resp = AppError::Validation("Passwort zu kurz".into()).into_response();
        assert_eq!(resp.status(), StatusCode::BAD_REQUEST);

        let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(json["error"], "Passwort zu kurz");
    }

    #[tokio::test]
    async fn database_error_is_500_and_generic() {
        let resp = AppError::Database(sqlx::Error::RowNotFound).into_response();
        assert_eq!(resp.status(), StatusCode::INTERNAL_SERVER_ERROR);

        let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(json["error"], "Interner Serverfehler");
    }

    /// Ein echter Abbruch durch die Lesefrist (LLH-2226): kurze Frist, Anweisung, die weit länger
    /// rechnet.
    async fn fristabbruch() -> sqlx::Error {
        let dir = tempfile::tempdir().unwrap();
        let pfad = dir.path().join("frist.db");
        let pool = crate::db::connect_with_frist(
            pfad.to_str().unwrap(),
            std::time::Duration::from_millis(50),
        )
        .await
        .unwrap();
        sqlx::query_scalar::<_, i64>(
            "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c \
             WHERE x < 1000000000) SELECT count(*) FROM c",
        )
        .fetch_one(&pool)
        .await
        .unwrap_err()
    }

    #[tokio::test]
    async fn fristabbruch_ist_503_mit_zeitbudget_meldung() {
        let app = AppError::from(fristabbruch().await);
        assert_eq!(app.status(), StatusCode::SERVICE_UNAVAILABLE);
        assert_eq!(app.public_message(), ZEIT_UEBERSCHRITTEN);
        assert_eq!(
            ZEIT_UEBERSCHRITTEN,
            "Die Anfrage hat das Zeitbudget des Servers überschritten."
        );
    }

    #[tokio::test]
    async fn anderer_datenbankfehler_bleibt_500() {
        let pool = crate::db::test_pool().await;
        let fehler = sqlx::query("SELECT * FROM gibt_es_nicht")
            .execute(&pool)
            .await
            .unwrap_err();
        assert_eq!(
            AppError::from(fehler).status(),
            StatusCode::INTERNAL_SERVER_ERROR
        );
    }

    #[tokio::test]
    async fn pool_timeout_maps_to_503_and_is_generic() {
        // Ein erschöpfter Verbindungspool ist Überlast, kein Defekt → 503.
        let app = AppError::from(sqlx::Error::PoolTimedOut);
        assert_eq!(app.status(), StatusCode::SERVICE_UNAVAILABLE);

        let resp = app.into_response();
        assert_eq!(resp.status(), StatusCode::SERVICE_UNAVAILABLE);

        let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        let msg = json["error"].as_str().unwrap();
        assert_ne!(
            msg, "Interner Serverfehler",
            "Überlast darf nicht als Serverdefekt beantwortet werden"
        );
        // Kein Internal-Detail: die sqlx-Meldung lautet „pool timed out while waiting …“.
        assert!(
            !msg.to_lowercase().contains("pool"),
            "Meldung darf kein internes Detail leaken: {msg}"
        );
    }

    #[test]
    fn andere_sqlx_fehler_bleiben_500() {
        // Der 503-Arm darf ausschließlich `PoolTimedOut` fangen und keine andere sqlx-Fehlerklasse.
        assert_eq!(
            AppError::from(sqlx::Error::RowNotFound).status(),
            StatusCode::INTERNAL_SERVER_ERROR
        );
        assert_eq!(
            AppError::from(sqlx::Error::PoolClosed).status(),
            StatusCode::INTERNAL_SERVER_ERROR
        );
    }

    #[test]
    fn conflict_maps_to_409() {
        assert_eq!(
            AppError::Conflict("x".into()).status(),
            StatusCode::CONFLICT
        );
    }

    #[test]
    fn unprocessable_maps_to_422() {
        assert_eq!(
            AppError::UnprocessableEntity("Übergang nicht erlaubt".into()).status(),
            StatusCode::UNPROCESSABLE_ENTITY
        );
    }

    /// LLH-1100 D2: Ablehnung je Zeile ist 422 mit `zeilen` neben dem Umschlag `{error}`.
    #[tokio::test]
    async fn zeilen_fehler_ist_422_mit_grund_je_zeile() {
        let resp = AppError::Zeilen {
            meldung: "Nicht alle Kräfte lassen sich disponieren".into(),
            zeilen: vec![ZeilenGrund {
                art: ZeilenArt::Personal,
                id: 7,
                grund: "außer Dienst".into(),
            }],
        }
        .into_response();
        assert_eq!(resp.status(), StatusCode::UNPROCESSABLE_ENTITY);
        let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(json["error"], "Nicht alle Kräfte lassen sich disponieren");
        assert_eq!(
            json["zeilen"],
            serde_json::json!([{"art": "personal", "id": 7, "grund": "außer Dienst"}])
        );
    }

    #[test]
    fn service_unavailable_maps_to_503() {
        // Virenscanner nicht erreichbar (fail-closed) → 503.
        assert_eq!(
            AppError::ServiceUnavailable("clamd weg".into()).status(),
            StatusCode::SERVICE_UNAVAILABLE
        );
    }
}
