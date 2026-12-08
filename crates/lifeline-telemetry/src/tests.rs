use super::*;
use opentelemetry_sdk::trace::{InMemorySpanExporter, SpanData};
use std::io::Write;
use std::sync::Mutex;

/// Tests, die den prozessweiten Schalter [`ACTIVE`] lesen oder setzen, laufen nacheinander.
static SCHALTER: Mutex<()> = Mutex::new(());

/// Fängt die Logzeilen eines Tests.
#[derive(Clone, Default)]
struct Puffer(Arc<Mutex<Vec<u8>>>);

impl Puffer {
    /// Das Log ohne ANSI-Farbcodes.
    fn text(&self) -> String {
        let roh = String::from_utf8(self.0.lock().unwrap().clone()).unwrap();
        let mut aus = String::new();
        let mut zeichen = roh.chars();
        while let Some(c) = zeichen.next() {
            if c == '\x1b' {
                for d in zeichen.by_ref() {
                    if d == 'm' {
                        break;
                    }
                }
            } else {
                aus.push(c);
            }
        }
        aus
    }
}

impl Write for Puffer {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        self.0.lock().unwrap().extend_from_slice(buf);
        Ok(buf.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

impl<'w> MakeWriter<'w> for Puffer {
    type Writer = Puffer;

    fn make_writer(&'w self) -> Self::Writer {
        self.clone()
    }
}

fn settings(format: LogFormat, endpoint: Option<&str>) -> Settings {
    Settings {
        otlp_endpoint: endpoint.map(str::to_owned),
        service_name: "test-dienst".into(),
        log_format: format,
        span_targets: &["lifeline_telemetry"],
    }
}

/// Führt `f` mit Traces in einen Speicher-Exporter aus und liefert die fertigen Spans und das Log.
fn mit_traces(format: LogFormat, f: impl FnOnce()) -> (Vec<SpanData>, String) {
    let exporter = InMemorySpanExporter::default();
    let s = settings(format, Some("http://collector.invalid:4318"));
    let provider = provider_builder(&s)
        .with_simple_exporter(exporter.clone())
        .build();
    let puffer = Puffer::default();
    tracing::subscriber::with_default(subscriber_mit_traces(&s, puffer.clone(), &provider), f);
    provider.force_flush().unwrap();
    (exporter.get_finished_spans().unwrap(), puffer.text())
}

fn span<'a>(spans: &'a [SpanData], name: &str) -> &'a SpanData {
    spans.iter().find(|s| s.name == name).unwrap_or_else(|| {
        panic!(
            "kein Span {name}: {:?}",
            spans.iter().map(|s| &s.name).collect::<Vec<_>>()
        )
    })
}

#[test]
fn ohne_endpunkt_bleibt_opentelemetry_aus() {
    assert_eq!(settings(LogFormat::Text, None).traces_url(), None);
    assert_eq!(settings(LogFormat::Text, Some("")).traces_url(), None);
    assert_eq!(settings(LogFormat::Text, Some("  ")).traces_url(), None);
    assert_eq!(
        settings(LogFormat::Text, Some("http://otel-gateway:4318/")).traces_url(),
        Some("http://otel-gateway:4318/v1/traces".into())
    );
}

#[test]
fn ohne_opentelemetry_kein_traceparent_und_kein_elternkontext() {
    let _g = SCHALTER.lock().unwrap();
    ACTIVE.store(false, Ordering::SeqCst);
    let puffer = Puffer::default();
    let sub = tracing_subscriber::registry().with(log_layer(
        LogFormat::Json,
        puffer.clone(),
        Arc::default(),
    ));
    tracing::subscriber::with_default(sub, || {
        let s = tracing::info_span!("http");
        let mut kopf = http::HeaderMap::new();
        kopf.insert(
            "traceparent",
            "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"
                .parse()
                .unwrap(),
        );
        set_parent_from_headers(&s, &kopf);
        let _e = s.enter();
        assert!(propagation_headers().is_empty());
        tracing::info!("ohne Trace");
    });
    let log = puffer.text();
    assert!(log.contains("\"message\":\"ohne Trace\""), "{log}");
    assert!(!log.contains("trace_id"), "{log}");
}

#[test]
fn log_format_aus_text() {
    assert_eq!("json".parse::<LogFormat>(), Ok(LogFormat::Json));
    assert_eq!(" Text ".parse::<LogFormat>(), Ok(LogFormat::Text));
    assert!("logfmt".parse::<LogFormat>().is_err());
}

#[test]
fn fehlerzeile_setzt_status_und_exception_und_json_traegt_die_trace_id() {
    let (spans, log) = mit_traces(LogFormat::Json, || {
        let s = tracing::info_span!("lauf", otel.name = "Lauf Test", aufgabe = "probe");
        let _e = s.enter();
        tracing::error!(anzahl = 2, "Speichern fehlgeschlagen");
    });
    let lauf = span(&spans, "Lauf Test");
    assert!(
        matches!(lauf.status, Status::Error { .. }),
        "{:?}",
        lauf.status
    );
    let ausnahme = lauf
        .events
        .events
        .iter()
        .find(|e| e.name == "exception")
        .expect("exception-Ereignis");
    assert!(ausnahme
        .attributes
        .iter()
        .any(|kv| kv.key.as_str() == "exception.message"
            && kv.value.as_str().contains("Speichern fehlgeschlagen")));

    let trace_id = lauf.span_context.trace_id().to_string();
    assert_eq!(trace_id.len(), 32);
    let zeile = log.lines().find(|l| l.contains("Speichern")).expect(&log);
    assert!(
        zeile.contains(&format!("\"trace_id\":\"{trace_id}\"")),
        "{zeile}"
    );
    assert!(
        zeile.contains("\"span\":{\"aufgabe\":\"probe\"}"),
        "{zeile}"
    );
    assert!(!zeile.contains("otel."), "{zeile}");
}

#[test]
fn http_5xx_setzt_status_error() {
    let (spans, _) = mit_traces(LogFormat::Text, || {
        let s = tracing::info_span!(
            "http",
            otel.name = "GET /x",
            otel.kind = "server",
            http.response.status_code = tracing::field::Empty,
            otel.status_code = tracing::field::Empty,
        );
        record_http_status(&s, 503);
    });
    let s = span(&spans, "GET /x");
    assert!(matches!(s.status, Status::Error { .. }), "{:?}", s.status);
    assert_eq!(s.span_kind, SpanKind::Server);
}

#[test]
fn sqlx_zeile_wird_kind_span_ohne_anweisung() {
    let (spans, _) = mit_traces(LogFormat::Text, || {
        let s = tracing::info_span!("lauf");
        let _e = s.enter();
        tracing::event!(
            target: "sqlx::query",
            Level::DEBUG,
            summary = "select id, name from …",
            db.statement = "\n\nselect id, name from einsatz where id = ?\n",
            rows_affected = 0u64,
            rows_returned = 3u64,
            elapsed_secs = 0.002,
        );
    });
    let eltern = span(&spans, "lauf");
    let db = span(&spans, "sqlite SELECT");
    assert_eq!(db.parent_span_id, eltern.span_context.span_id());
    assert_eq!(db.span_kind, SpanKind::Client);
    let attr = |k: &str| {
        db.attributes
            .iter()
            .find(|kv| kv.key.as_str() == k)
            .map(|kv| kv.value.to_string())
    };
    assert_eq!(
        attr("db.query.summary").as_deref(),
        Some("select id, name from")
    );
    assert_eq!(attr("db.response.returned_rows").as_deref(), Some("3"));
    assert!(db
        .attributes
        .iter()
        .all(|kv| !kv.value.as_str().contains("where")));
}

#[test]
fn traceparent_hin_und_zurueck() {
    let _g = SCHALTER.lock().unwrap();
    ACTIVE.store(true, Ordering::SeqCst);
    let fremd = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01";
    let mut weiter = http::HeaderMap::new();
    let (spans, _) = mit_traces(LogFormat::Text, || {
        let mut kopf = http::HeaderMap::new();
        kopf.insert("traceparent", fremd.parse().unwrap());
        let s = tracing::info_span!("eingang");
        set_parent_from_headers(&s, &kopf);
        let _e = s.enter();
        weiter = propagation_headers();
    });
    ACTIVE.store(false, Ordering::SeqCst);
    let eingang = span(&spans, "eingang");
    assert_eq!(
        eingang.span_context.trace_id().to_string(),
        "4bf92f3577b34da6a3ce929d0e0e4736"
    );
    assert_eq!(eingang.parent_span_id.to_string(), "00f067aa0ba902b7");
    let tp = weiter["traceparent"].to_str().unwrap();
    assert_eq!(
        tp,
        format!(
            "00-4bf92f3577b34da6a3ce929d0e0e4736-{}-01",
            eingang.span_context.span_id()
        )
    );
}

#[test]
fn text_log_zeigt_keine_trace_felder() {
    let (_, log) = mit_traces(LogFormat::Text, || {
        let s = tracing::info_span!(
            "http",
            methode = "GET",
            otel.name = "GET /x",
            http.response.status_code = tracing::field::Empty,
            otel.status_code = tracing::field::Empty,
        );
        let _e = s.enter();
        tracing::info!("vorher");
        record_http_status(&s, 200);
        tracing::info!("nachher");
    });
    for zeile in log.lines() {
        assert!(!zeile.contains("otel."), "{zeile}");
        assert!(!zeile.contains("http."), "{zeile}");
    }
    let nachher = log.lines().find(|l| l.contains("nachher")).expect(&log);
    assert!(nachher.contains("http{methode=\"GET\"}"), "{nachher}");
}
