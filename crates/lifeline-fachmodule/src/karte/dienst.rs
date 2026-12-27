//! Aufrufe an den Kartendienst (LLH-2698): für die Routen und den Wächter der Automatik.

use crate::app_zustand::AppState;
use crate::error::AppError;

/// Schickt eine Anfrage an den karten-service in einem Client-Span und reicht den Trace weiter
/// (`traceparent`, LLH-2522): Hub und karten-service stehen so in einem Trace. Ohne
/// OpenTelemetry geht die Anfrage unverändert hinaus. `name` ist Methode und fester Pfad des
/// Dienstes, nie die URL samt Host.
pub async fn karten_service_senden(
    name: &str,
    anfrage: reqwest::RequestBuilder,
) -> reqwest::Result<reqwest::Response> {
    use tracing::Instrument as _;
    let span = tracing::info_span!(
        "karten_service",
        otel.name = name,
        otel.kind = "client",
        http.response.status_code = tracing::field::Empty,
        otel.status_code = tracing::field::Empty,
    );
    let kopf = span.in_scope(lifeline_telemetry::propagation_headers);
    let antwort = anfrage.headers(kopf).send().instrument(span.clone()).await;
    match &antwort {
        Ok(r) => lifeline_telemetry::record_http_status(&span, r.status().as_u16()),
        Err(_) => {
            span.record("otel.status_code", "error");
        }
    }
    antwort
}

/// Gemeinsamer Helfer für die beiden reinen Lese-Proxies unten: `GET {url}{pfad}` mit Bearer-Token
/// über den dedizierten `KARTEN_SERVICE_CLIENT` (s.o., NICHT `download_client`). Fehlt die
/// Service-Konfiguration (URL/Token), ist das Feature schlicht aus — anders als bei `offline_bauen`
/// (dort `501`, weil ein Trigger ohne Ziel ein Fehler ist) antworten die Listen-Endpunkte hier mit
/// einer leeren Liste (`200`), damit das Admin-UI ohne konfigurierten Service einfach nichts
/// anzeigt statt einen Fehlerzustand rendern zu müssen.
///
/// LFH-323: Die Antwort wird jetzt TYPISIERT deserialisiert (`Vec<T>`, T aus dem geteilten Crate
/// `karten-katalog`) statt roh als `serde_json::Value` durchgereicht — der Cross-Service-Vertrag
/// läuft damit durch den Typ-Codegen. Die Wire-Form ist byte-identisch (Deserialisieren →
/// Re-Serialisieren derselben Felder), die Admin-UI-Konsumenten bleiben unverändert.
pub async fn service_get_liste<T: serde::de::DeserializeOwned>(
    st: &AppState,
    pfad: &str,
) -> Result<Vec<T>, AppError> {
    let (Some(url), Some(token)) = (
        st.karten_service_url.as_deref(),
        st.karten_service_token.as_deref(),
    ) else {
        return Ok(Vec::new());
    };
    let resp = karten_service_senden(
        &format!("GET {pfad}"),
        KARTEN_SERVICE_CLIENT
            .get(format!("{}{}", url.trim_end_matches('/'), pfad))
            .bearer_auth(token),
    )
    .await
    .map_err(|e| {
        AppError::BadGateway(format!("karten-service unerreichbar: {}", e.without_url()))
    })?;
    if !resp.status().is_success() {
        return Err(AppError::BadGateway(format!(
            "karten-service {}",
            resp.status()
        )));
    }
    service_antwort::<Vec<T>>(resp)
        .await
        .map_err(|e| AppError::BadGateway(format!("karten-service-Antwort: {e}")))
}

/// Dedizierter, schlichter Client für den Call an den zentralen karten-service (LFH-203) —
/// bewusst NICHT `state.download_client`: dessen `SichererResolver` (SSRF-Schutz, s.o.) blockt
/// Loopback/interne Adressen, weil Download-URLs dort UNVERTRAUTE, admin-eingegebene Ziele sind.
/// Der karten-service ist dagegen ein vom Betreiber KONFIGURIERTER, vertrauenswürdiger Endpunkt —
/// der SSRF-Block würde sowohl den 127.0.0.1-Mock in Tests als auch legitime LAN-/Nicht-Internet-
/// Deployments verhindern, in denen der Service ohne öffentliche Internet-Route erreichbar ist.
/// Prozessweit mit kurzem Timeout (der Aufruf startet nur einen Build, wartet nicht auf ihn).
pub static KARTEN_SERVICE_CLIENT: std::sync::LazyLock<reqwest::Client> =
    std::sync::LazyLock::new(|| {
        crate::ausgehend::client_builder(crate::ausgehend::Zweck::KartenService)
            .timeout(std::time::Duration::from_secs(10))
            .build()
            .expect("karten-service-Client baubar")
    });

/// Liest eine Antwort des karten-service gedeckelt (LLH-2202): Der Client entpackt gzip, eine
/// gepackte Bombe endet am Deckel statt im OOM-Kill des Servers.
pub async fn service_antwort<T: serde::de::DeserializeOwned>(
    resp: reqwest::Response,
) -> Result<T, crate::http_begrenzt::LeseFehler> {
    crate::http_begrenzt::lies_json_begrenzt(resp, crate::http_begrenzt::DECKEL_KARTEN_SERVICE)
        .await
}
