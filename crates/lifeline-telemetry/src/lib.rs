//! Log und Traces für `lifeline-hub` und `karten-service` (LLH-2522).
//!
//! [`init`] richtet den globalen `tracing`-Subscriber ein:
//!
//! - **Immer** das Log auf die übergebene Ausgabe, als Text (wie bisher) oder als JSON-Zeile
//!   ([`LogFormat`]), gefiltert über `RUST_LOG`.
//! - **Nur mit Endpunkt** ([`Settings::otlp_endpoint`], aus `OTEL_EXPORTER_OTLP_ENDPOINT`) dazu
//!   OpenTelemetry: Spans der eigenen Crates per OTLP HTTP/protobuf an `<endpunkt>/v1/traces`,
//!   Sampler `ParentBased(AlwaysOn)`, Batch-Export, `traceparent` nach W3C. Ohne Endpunkt
//!   entsteht kein Exporter, kein Thread und keine Verbindung; die Helfer hier sind dann ohne
//!   Wirkung.
//!
//! Zu den Spans aus `tracing` kommen zwei schlanke Schichten: [`ErrorLayer`] setzt bei einer
//! ERROR-Zeile den Status des Spans auf `error` und hängt ein `exception`-Ereignis an;
//! [`DbLayer`] macht aus jeder Statement-Zeile von sqlx (`sqlx::query`) einen Kind-Span der
//! Datenbank, nur mit der Kurzform der Anweisung (die ersten Wörter, nie Werte).
//!
//! Felder mit dem Präfix `otel.` (und im Text-Log auch `http.`) steuern nur den Trace; das Log
//! zeigt sie nicht, damit die Textzeilen bleiben, wie sie waren.

use opentelemetry::trace::{
    Span as _, SpanKind, Status, TraceContextExt as _, Tracer as _, TracerProvider as _,
};
use opentelemetry::KeyValue;
use opentelemetry_sdk::propagation::TraceContextPropagator;
use opentelemetry_sdk::trace::{Sampler, SdkTracer, SdkTracerProvider};
use std::fmt;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, SystemTime};
use tracing::field::{Field, Visit};
use tracing::{Event, Level, Subscriber};
use tracing_core::dispatcher::WeakDispatch;
use tracing_core::Dispatch;
use tracing_opentelemetry::OpenTelemetrySpanExt as _;
use tracing_subscriber::field::{MakeVisitor, RecordFields, VisitFmt, VisitOutput};
use tracing_subscriber::filter::{filter_fn, EnvFilter, LevelFilter, Targets};
use tracing_subscriber::fmt::format::{DefaultFields, DefaultVisitor, Writer};
use tracing_subscriber::fmt::{FmtContext, FormatEvent, FormatFields, FormattedFields, MakeWriter};
use tracing_subscriber::layer::{Context, SubscriberExt as _};
use tracing_subscriber::registry::LookupSpan;
use tracing_subscriber::util::SubscriberInitExt as _;
use tracing_subscriber::Layer;

/// Ist OpenTelemetry in diesem Prozess eingerichtet? Nur dann lesen und setzen die Helfer
/// `traceparent`.
static ACTIVE: AtomicBool = AtomicBool::new(false);

/// Form der Logzeilen.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum LogFormat {
    /// Textzeilen wie bisher (Vorgabe).
    #[default]
    Text,
    /// Eine JSON-Zeile je Ereignis, mit `trace_id` und `span_id`, sobald ein Trace läuft.
    Json,
}

impl std::str::FromStr for LogFormat {
    type Err = String;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s.trim().to_ascii_lowercase().as_str() {
            "text" => Ok(LogFormat::Text),
            "json" => Ok(LogFormat::Json),
            other => Err(format!(
                "unbekanntes Log-Format {other:?} (erlaubt: text, json)"
            )),
        }
    }
}

/// Einstellungen für [`init`]; die Programme füllen sie aus ihrer clap-Config.
#[derive(Debug, Clone)]
pub struct Settings {
    /// `OTEL_EXPORTER_OTLP_ENDPOINT`, Basisadresse des Collectors (`http://otel-gateway:4318`).
    /// Fehlt sie oder ist sie leer, bleibt OpenTelemetry aus.
    pub otlp_endpoint: Option<String>,
    /// `OTEL_SERVICE_NAME`, Name des Dienstes im Trace.
    pub service_name: String,
    /// Form der Logzeilen.
    pub log_format: LogFormat,
    /// Targets, deren Spans in den Trace gehen (die eigenen Crates, z. B. `lifeline_hub`).
    /// Abhängigkeiten mit vielen eigenen Spans (matrix-sdk, hyper) bleiben so draußen.
    pub span_targets: &'static [&'static str],
}

impl Settings {
    /// Die Adresse, an die Spans gehen: `<endpunkt>/v1/traces`, oder `None` ohne Endpunkt.
    pub fn traces_url(&self) -> Option<String> {
        let basis = self.otlp_endpoint.as_deref()?.trim();
        if basis.is_empty() {
            return None;
        }
        Some(format!("{}/v1/traces", basis.trim_end_matches('/')))
    }
}

/// Hält den Exporter am Leben; beim Fallenlassen oder über [`Telemetry::shutdown`] werden
/// offene Spans noch geschickt.
#[must_use = "beim Fallenlassen endet der Export"]
pub struct Telemetry {
    provider: Option<SdkTracerProvider>,
}

impl Telemetry {
    /// Ist OpenTelemetry eingerichtet?
    pub fn is_active(&self) -> bool {
        self.provider.is_some()
    }

    /// Schickt offene Spans und beendet den Export (höchstens fünf Sekunden).
    pub fn shutdown(mut self) {
        self.shutdown_inner();
    }

    fn shutdown_inner(&mut self) {
        if let Some(provider) = self.provider.take() {
            ACTIVE.store(false, Ordering::SeqCst);
            if let Err(e) = provider.shutdown_with_timeout(Duration::from_secs(5)) {
                // Das Log läuft noch; ein Collector, der beim Herunterfahren fehlt, ist kein
                // Grund für einen Fehlercode.
                tracing::warn!("Traces beim Beenden nicht vollständig gesendet: {e}");
            }
        }
    }
}

impl Drop for Telemetry {
    fn drop(&mut self) {
        self.shutdown_inner();
    }
}

/// Richtet Log und, mit Endpunkt, OpenTelemetry als globalen Subscriber ein.
///
/// `writer` ist die Ausgabe des Logs (stdout oder der nicht blockierende Puffer des Hubs).
/// Scheitert der Aufbau des Exporters, läuft das Programm mit Log, aber ohne Traces weiter und
/// meldet das einmal.
pub fn init<W>(settings: &Settings, writer: W) -> Telemetry
where
    W: for<'w> MakeWriter<'w> + Send + Sync + 'static,
{
    let (provider, fehler) = match settings.traces_url() {
        None => (None, None),
        Some(url) => match build_provider(settings, &url) {
            Ok(p) => (Some(p), None),
            Err(e) => (None, Some(e)),
        },
    };
    match &provider {
        Some(p) => {
            opentelemetry::global::set_text_map_propagator(TraceContextPropagator::new());
            subscriber_mit_traces(settings, writer, p).init();
            ACTIVE.store(true, Ordering::SeqCst);
            tracing::info!(
                dienst = %settings.service_name,
                "OpenTelemetry an: Traces gehen an den OTLP-Endpunkt"
            );
        }
        None => {
            tracing_subscriber::registry()
                .with(log_layer(settings.log_format, writer, Arc::default()))
                .init();
        }
    }
    if let Some(e) = fehler {
        tracing::warn!("OpenTelemetry aus: Exporter nicht baubar: {e}");
    }
    Telemetry { provider }
}

fn build_provider(settings: &Settings, url: &str) -> Result<SdkTracerProvider, String> {
    use opentelemetry_otlp::WithExportConfig as _;
    let exporter = opentelemetry_otlp::SpanExporter::builder()
        .with_http()
        .with_protocol(opentelemetry_otlp::Protocol::HttpBinary)
        .with_endpoint(url)
        .with_timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| e.to_string())?;
    Ok(provider_builder(settings)
        .with_batch_exporter(exporter)
        .build())
}

/// Sampler und Ressource, gemeinsam für den echten Exporter und die Tests.
fn provider_builder(settings: &Settings) -> opentelemetry_sdk::trace::TracerProviderBuilder {
    SdkTracerProvider::builder()
        .with_sampler(Sampler::ParentBased(Box::new(Sampler::AlwaysOn)))
        .with_resource(
            opentelemetry_sdk::Resource::builder_empty()
                .with_service_name(settings.service_name.clone())
                .build(),
        )
}

/// Der Subscriber mit Traces; eigene Funktion, damit Tests ihn mit einem Speicher-Exporter
/// lokal setzen können.
fn subscriber_mit_traces<W>(
    settings: &Settings,
    writer: W,
    provider: &SdkTracerProvider,
) -> impl Subscriber + Send + Sync + for<'a> LookupSpan<'a>
where
    W: for<'w> MakeWriter<'w> + Send + Sync + 'static,
{
    let tracer = provider.tracer(settings.service_name.clone());
    let dispatch: Arc<OnceLock<WeakDispatch>> = Arc::default();
    let mut ziele = Targets::new();
    for ziel in settings.span_targets {
        ziele = ziele.with_target(*ziel, LevelFilter::INFO);
    }
    tracing_subscriber::registry()
        .with(log_layer(settings.log_format, writer, dispatch.clone()))
        .with(
            tracing_opentelemetry::layer()
                .with_tracer(tracer.clone())
                .with_level(true)
                .with_filter(ziele),
        )
        .with(
            ErrorLayer {
                dispatch: dispatch.clone(),
            }
            .with_filter(filter_fn(|m| {
                span_sichtbar(m) || *m.level() == Level::ERROR
            })),
        )
        .with(DbLayer { dispatch, tracer }.with_filter(filter_fn(|m| {
            span_sichtbar(m) || m.target() == "sqlx::query"
        })))
}

/// Die beiden eigenen Schichten müssen die Spans sehen, in denen ein Ereignis liegt (ein Filter
/// pro Schicht blendet sonst auch den Span aus). INFO und höher, wie das Log: die vielen
/// DEBUG-Spans der Abhängigkeiten (hyper, h2) entstehen so weiter nicht.
fn span_sichtbar(m: &tracing::Metadata<'_>) -> bool {
    m.is_span() && *m.level() <= Level::INFO
}

type BoxedLayer = Box<dyn Layer<tracing_subscriber::Registry> + Send + Sync>;

/// Die Log-Schicht, gefiltert über `RUST_LOG` (Vorgabe `info`).
fn log_layer<W>(format: LogFormat, writer: W, dispatch: Arc<OnceLock<WeakDispatch>>) -> BoxedLayer
where
    W: for<'w> MakeWriter<'w> + Send + Sync + 'static,
{
    let filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info"));
    match format {
        LogFormat::Text => tracing_subscriber::fmt::layer()
            .with_writer(writer)
            .fmt_fields(TextFields)
            .with_filter(filter)
            .boxed(),
        LogFormat::Json => tracing_subscriber::fmt::layer()
            .with_writer(writer)
            .fmt_fields(JsonFields)
            .event_format(JsonFormat { dispatch })
            .with_filter(filter)
            .boxed(),
    }
}

// ===== Trace-Kontext über HTTP =====

/// Übernimmt den Elternkontext aus `traceparent` der eingehenden Anfrage. Ohne OpenTelemetry
/// oder ohne gültigen Kopf ohne Wirkung; der Span wird dann eine eigene Wurzel.
pub fn set_parent_from_headers(span: &tracing::Span, headers: &http::HeaderMap) {
    if !ACTIVE.load(Ordering::Relaxed) {
        return;
    }
    use opentelemetry::propagation::TextMapPropagator as _;
    let cx = TraceContextPropagator::new().extract(&opentelemetry_http::HeaderExtractor(headers));
    if cx.span().span_context().is_valid() {
        let _ = span.set_parent(cx);
    }
}

/// Kopfzeilen (`traceparent`), die den aktuellen Span an einen anderen Dienst weiterreichen.
/// Ohne OpenTelemetry leer: ein Abruf sieht dann aus wie bisher.
pub fn propagation_headers() -> http::HeaderMap {
    let mut kopf = http::HeaderMap::new();
    if ACTIVE.load(Ordering::Relaxed) {
        use opentelemetry::propagation::TextMapPropagator as _;
        TraceContextPropagator::new().inject_context(
            &tracing::Span::current().context(),
            &mut opentelemetry_http::HeaderInjector(&mut kopf),
        );
    }
    kopf
}

/// Vermerkt den HTTP-Status am Span; ab 500 gilt der Span als Fehler. Der Span muss die Felder
/// `http.response.status_code` und `otel.status_code` leer deklarieren.
pub fn record_http_status(span: &tracing::Span, status: u16) {
    span.record("http.response.status_code", status);
    if status >= 500 {
        span.record("otel.status_code", "error");
    }
}

/// Der W3C-Kontext des Spans, nachdem er im OpenTelemetry-Teil angelegt ist.
fn otel_context(
    dispatch: &OnceLock<WeakDispatch>,
    id: &tracing::span::Id,
) -> Option<opentelemetry::Context> {
    let dispatch = dispatch.get()?.upgrade()?;
    tracing_opentelemetry::get_otel_context(id, &dispatch)
}

// ===== Fehler als Status und `exception` =====

/// Eine ERROR-Zeile innerhalb eines Spans setzt dessen Status auf `error` und hängt ein
/// `exception`-Ereignis mit der Meldung an. `tracing-opentelemetry` macht das nur für Zeilen
/// mit einem Feld `error`; der Code hier schreibt Fehler meist als Text.
struct ErrorLayer {
    dispatch: Arc<OnceLock<WeakDispatch>>,
}

impl<S> Layer<S> for ErrorLayer
where
    S: Subscriber + for<'a> LookupSpan<'a>,
{
    fn on_register_dispatch(&self, subscriber: &Dispatch) {
        let _ = self.dispatch.set(subscriber.downgrade());
    }

    fn on_event(&self, event: &Event<'_>, ctx: Context<'_, S>) {
        if *event.metadata().level() != Level::ERROR {
            return;
        }
        let Some(span) = ctx.event_span(event) else {
            return;
        };
        let Some(cx) = otel_context(&self.dispatch, &span.id()) else {
            return;
        };
        let mut meldung = Meldung::default();
        event.record(&mut meldung);
        let text = meldung.text();
        let s = cx.span();
        s.add_event(
            "exception",
            vec![KeyValue::new("exception.message", text.clone())],
        );
        s.set_status(Status::error(text));
    }
}

/// Sammelt Meldung und Felder einer Zeile als einen Text.
#[derive(Default)]
struct Meldung {
    nachricht: String,
    felder: Vec<String>,
}

impl Meldung {
    fn text(self) -> String {
        if self.felder.is_empty() {
            return self.nachricht;
        }
        format!("{} ({})", self.nachricht, self.felder.join(", "))
    }
}

impl Visit for Meldung {
    fn record_debug(&mut self, field: &Field, value: &dyn fmt::Debug) {
        if field.name() == "message" {
            self.nachricht = format!("{value:?}");
        } else if !field.name().starts_with("otel.") {
            self.felder.push(format!("{}={value:?}", field.name()));
        }
    }

    fn record_str(&mut self, field: &Field, value: &str) {
        if field.name() == "message" {
            self.nachricht = value.to_owned();
        } else {
            self.record_debug(field, &value);
        }
    }
}

// ===== Datenbank-Spans aus den Zeilen von sqlx =====

/// Macht aus jeder Statement-Zeile von sqlx (Target `sqlx::query`, nur innerhalb eines Spans)
/// einen beendeten Kind-Span `sqlite <OPERATION>`. sqlx schreibt die Zeile, wenn die Anweisung
/// fertig ist, mit ihrer Dauer; Anfang und Ende des Spans ergeben sich daraus. Im Span stehen
/// nur `db.system.name`, `db.query.summary` (die ersten vier Wörter der Anweisung, nie Werte:
/// sqlx bindet Parameter) und die Zeilenzahlen. Anweisungen außerhalb eines Spans (Start,
/// Wartung ohne eigenen Lauf-Span) erzeugen keinen eigenen Trace.
struct DbLayer {
    dispatch: Arc<OnceLock<WeakDispatch>>,
    tracer: SdkTracer,
}

impl<S> Layer<S> for DbLayer
where
    S: Subscriber + for<'a> LookupSpan<'a>,
{
    fn on_event(&self, event: &Event<'_>, ctx: Context<'_, S>) {
        let Some(span) = ctx.event_span(event) else {
            return;
        };
        let Some(eltern) = otel_context(&self.dispatch, &span.id()) else {
            return;
        };
        if !eltern.span().span_context().is_valid() {
            return;
        }
        let mut z = DbZeile::default();
        event.record(&mut z);
        let ende = SystemTime::now();
        let anfang = ende
            .checked_sub(Duration::from_secs_f64(z.elapsed_secs.max(0.0)))
            .unwrap_or(ende);
        let kurz = z.summary.trim_end_matches('…').trim().to_owned();
        let operation = kurz
            .split_whitespace()
            .next()
            .unwrap_or("")
            .to_ascii_uppercase();
        let mut attribute = vec![
            KeyValue::new("db.system.name", "sqlite"),
            KeyValue::new("db.query.summary", kurz),
        ];
        if let Some(n) = z.rows_returned {
            attribute.push(KeyValue::new("db.response.returned_rows", n));
        }
        if let Some(n) = z.rows_affected {
            attribute.push(KeyValue::new("db.response.affected_rows", n));
        }
        let mut db_span = self
            .tracer
            .span_builder(format!("sqlite {operation}").trim_end().to_owned())
            .with_kind(SpanKind::Client)
            .with_start_time(anfang)
            .with_attributes(attribute)
            .start_with_context(&self.tracer, &eltern);
        db_span.end_with_timestamp(ende);
    }
}

#[derive(Default)]
struct DbZeile {
    summary: String,
    elapsed_secs: f64,
    rows_returned: Option<i64>,
    rows_affected: Option<i64>,
}

impl Visit for DbZeile {
    fn record_debug(&mut self, _field: &Field, _value: &dyn fmt::Debug) {}

    fn record_str(&mut self, field: &Field, value: &str) {
        if field.name() == "summary" {
            self.summary = value.to_owned();
        }
    }

    fn record_f64(&mut self, field: &Field, value: f64) {
        if field.name() == "elapsed_secs" {
            self.elapsed_secs = value;
        }
    }

    fn record_u64(&mut self, field: &Field, value: u64) {
        let wert = i64::try_from(value).unwrap_or(i64::MAX);
        match field.name() {
            "rows_returned" => self.rows_returned = Some(wert),
            "rows_affected" => self.rows_affected = Some(wert),
            _ => {}
        }
    }

    fn record_i64(&mut self, field: &Field, value: i64) {
        self.record_u64(field, u64::try_from(value).unwrap_or(0));
    }
}

// ===== Text-Log: wie bisher, ohne die Steuerfelder des Traces =====

/// Feld steuert nur den Trace (`otel.name`, `otel.kind`, `otel.status_code`, `http.*`) und steht
/// nicht im Text-Log.
fn nur_fuer_trace(name: &str) -> bool {
    name.starts_with("otel.") || name.starts_with("http.")
}

/// Die Felder wie `DefaultFields` von tracing-subscriber, nur ohne [`nur_fuer_trace`].
struct TextFields;

/// Reicht alle sichtbaren Felder an den `DefaultVisitor` weiter.
struct TextVisitor<'a>(DefaultVisitor<'a>);

impl TextFields {
    fn visitor<'a>(&self, target: Writer<'a>) -> TextVisitor<'a> {
        TextVisitor(DefaultFields::new().make_visitor(target))
    }
}

impl Visit for TextVisitor<'_> {
    fn record_debug(&mut self, field: &Field, value: &dyn fmt::Debug) {
        if !nur_fuer_trace(field.name()) {
            self.0.record_debug(field, value);
        }
    }

    fn record_str(&mut self, field: &Field, value: &str) {
        if !nur_fuer_trace(field.name()) {
            self.0.record_str(field, value);
        }
    }

    fn record_error(&mut self, field: &Field, value: &(dyn std::error::Error + 'static)) {
        if !nur_fuer_trace(field.name()) {
            self.0.record_error(field, value);
        }
    }
}

impl VisitOutput<fmt::Result> for TextVisitor<'_> {
    fn finish(self) -> fmt::Result {
        self.0.finish()
    }
}

impl VisitFmt for TextVisitor<'_> {
    fn writer(&mut self) -> &mut dyn fmt::Write {
        self.0.writer()
    }
}

/// Hat der Datensatz ein Feld, das im Text-Log steht?
#[derive(Default)]
struct Sichtbar(bool);

impl Visit for Sichtbar {
    fn record_debug(&mut self, field: &Field, _value: &dyn fmt::Debug) {
        self.0 |= !nur_fuer_trace(field.name());
    }
}

impl<'w> FormatFields<'w> for TextFields {
    fn format_fields<R: RecordFields>(&self, writer: Writer<'w>, fields: R) -> fmt::Result {
        let mut v = self.visitor(writer);
        fields.record(&mut v);
        v.finish()
    }

    /// Wie die Vorgabe, aber ohne Trennzeichen, wenn nur Trace-Felder nachgetragen werden
    /// (`record_http_status`): sonst bekäme jede spätere Zeile ein Leerzeichen zu viel.
    fn add_fields(
        &self,
        current: &'w mut FormattedFields<Self>,
        fields: &tracing::span::Record<'_>,
    ) -> fmt::Result {
        let mut sichtbar = Sichtbar::default();
        fields.record(&mut sichtbar);
        if !sichtbar.0 {
            return Ok(());
        }
        if !current.fields.is_empty() {
            current.fields.push(' ');
        }
        self.format_fields(current.as_writer(), fields)
    }
}

// ===== JSON-Log =====

/// Felder eines Spans als JSON-Objekt (im Span gespeichert, beim Ereignis zusammengeführt).
struct JsonFields;

#[derive(Default)]
struct JsonVisitor(serde_json::Map<String, serde_json::Value>);

impl JsonVisitor {
    fn put(&mut self, field: &Field, value: serde_json::Value) {
        let name = field.name();
        if name.starts_with("otel.") {
            return;
        }
        self.0
            .insert(name.trim_start_matches("r#").to_owned(), value);
    }
}

impl Visit for JsonVisitor {
    fn record_debug(&mut self, field: &Field, value: &dyn fmt::Debug) {
        self.put(field, format!("{value:?}").into());
    }

    fn record_str(&mut self, field: &Field, value: &str) {
        self.put(field, value.into());
    }

    fn record_i64(&mut self, field: &Field, value: i64) {
        self.put(field, value.into());
    }

    fn record_u64(&mut self, field: &Field, value: u64) {
        self.put(field, value.into());
    }

    fn record_f64(&mut self, field: &Field, value: f64) {
        self.put(field, value.into());
    }

    fn record_bool(&mut self, field: &Field, value: bool) {
        self.put(field, value.into());
    }

    fn record_error(&mut self, field: &Field, value: &(dyn std::error::Error + 'static)) {
        self.put(field, value.to_string().into());
    }
}

impl<'w> FormatFields<'w> for JsonFields {
    fn format_fields<R: RecordFields>(&self, mut writer: Writer<'w>, fields: R) -> fmt::Result {
        let mut v = JsonVisitor::default();
        fields.record(&mut v);
        let text = serde_json::to_string(&v.0).map_err(|_| fmt::Error)?;
        writer.write_str(&text)
    }

    fn add_fields(
        &self,
        current: &'w mut FormattedFields<Self>,
        fields: &tracing::span::Record<'_>,
    ) -> fmt::Result {
        let mut v = JsonVisitor(serde_json::from_str(&current.fields).unwrap_or_default());
        fields.record(&mut v);
        current.fields = serde_json::to_string(&v.0).map_err(|_| fmt::Error)?;
        Ok(())
    }
}

/// Eine JSON-Zeile je Ereignis: `timestamp`, `level`, `target`, `message` und die Felder der
/// Zeile oben, die Felder der umgebenden Spans unter `span` (innen gewinnt), dazu `trace_id`
/// (32 Hex) und `span_id`, sobald der Span in einem Trace liegt. Grafana verlinkt über
/// `"trace_id":"…"` auf Tempo.
struct JsonFormat {
    dispatch: Arc<OnceLock<WeakDispatch>>,
}

impl<S> FormatEvent<S, JsonFields> for JsonFormat
where
    S: Subscriber + for<'a> LookupSpan<'a>,
{
    fn format_event(
        &self,
        ctx: &FmtContext<'_, S, JsonFields>,
        mut writer: Writer<'_>,
        event: &Event<'_>,
    ) -> fmt::Result {
        use tracing_subscriber::fmt::time::{FormatTime as _, SystemTime as Uhr};
        let mut zeile = serde_json::Map::new();
        let mut zeit = String::new();
        Uhr.format_time(&mut Writer::new(&mut zeit))?;
        let meta = event.metadata();
        zeile.insert("timestamp".into(), zeit.into());
        zeile.insert("level".into(), meta.level().as_str().into());
        zeile.insert("target".into(), meta.target().into());

        let mut felder = JsonVisitor::default();
        event.record(&mut felder);
        for (k, v) in felder.0 {
            zeile.entry(k).or_insert(v);
        }

        let mut span_felder = serde_json::Map::new();
        let mut kontext: Option<opentelemetry::Context> = None;
        if let Some(scope) = ctx.event_scope() {
            let spans: Vec<_> = scope.from_root().collect();
            for span in &spans {
                if let Some(f) = span.extensions().get::<FormattedFields<JsonFields>>() {
                    if let Ok(serde_json::Value::Object(m)) =
                        serde_json::from_str::<serde_json::Value>(f)
                    {
                        span_felder.extend(m);
                    }
                }
            }
            for span in spans.iter().rev() {
                if let Some(cx) = otel_context(&self.dispatch, &span.id()) {
                    if cx.span().span_context().is_valid() {
                        kontext = Some(cx);
                        break;
                    }
                }
            }
        }
        if !span_felder.is_empty() {
            zeile.insert("span".into(), span_felder.into());
        }
        if let Some(cx) = kontext {
            let sc = cx.span().span_context().clone();
            zeile.insert("trace_id".into(), sc.trace_id().to_string().into());
            zeile.insert("span_id".into(), sc.span_id().to_string().into());
        }
        let text = serde_json::to_string(&zeile).map_err(|_| fmt::Error)?;
        writeln!(writer, "{text}")
    }
}

#[cfg(test)]
mod tests;
