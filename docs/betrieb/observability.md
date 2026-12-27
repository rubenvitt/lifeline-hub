# Betrieb: Logs, Request-Kontext und Auth-Audit

## Request-Log

Jeder HTTP-Request läuft in einem `tracing`-Span mit **Methode, Pfad und Request-ID**.
Damit ist jede Logzeile, die während der Bearbeitung entsteht, dem Endpunkt und dem
konkreten Aufruf zuzuordnen — vorher war ein „Datenbankfehler" im Log eine Meldung ohne
Absender.

Der Gewinn steckt genau darin, dass `crates/lifeline-kern/src/error.rs` **nicht** angefasst werden musste: die
dortigen `tracing::error!`-Zeilen erben den Kontext vom Span, in dem sie laufen.

Die Request-ID (`x-request-id`) wird gesetzt, wenn der Client keine mitschickt, und in die
Antwort gespiegelt. Meldet jemand einen Fehler, ist die ID aus seiner Antwort der direkte
Weg zu den passenden Logzeilen.

### Schutz vor Log-Flut (LFH-925)

Methode, Pfad und Request-ID hängen an jeder Logzeile eines Requests, und mehrere Zeilen
entstehen ohne Anmeldung. Ohne Schranken könnte ein Fremder im Netz der Führungsstelle das
Journal fluten; journald verwirft dann für den Rest des Intervalls **alle** Meldungen des
Dienstes, auch Backup-, Purge- und DB-Fehler.

- **Request-ID des Clients:** übernommen wird sie nur mit 1 bis 64 Zeichen aus
  `[A-Za-z0-9-]` (eine UUID passt) und nur einmal gesendet. Jede andere ersetzt der Server
  durch eine eigene UUID, in Log und Antwort.
- **Pfad:** im Span höchstens 256 Zeichen, gekürzt mit `…`.
- **Kein Geheimnis im Pfad (LLH-1654, ADR-0023):** Der Schlüssel eines Einwurf-Zugangs steht in
  der URL. Im Span steht an seiner Stelle `***`: `pfad_fuer_protokoll` (`src/app.rs`) ersetzt
  den Abschnitt nach `/api/v1/intake/` und jeden Abschnitt, der `llh_ew_` enthält, auch
  prozentkodiert
  (`public_api::einwurf::maskiere_pfad`). Die Abfrage steht nie im Span. Der Test
  `app::tests::einwurf_schluessel_steht_in_keiner_logzeile` schneidet das Log eines Einwurfs
  mit und findet weder Schlüssel noch Hash noch Abfrage. Ein Reverse-Proxy davor hat sein
  eigenes Protokoll: `docs/betrieb-tls.md`, „Der Proxy protokolliert unter `/api/v1/intake/`
  nichts“.
- **Kopfgröße:** HTTP/1-Köpfe über 32 KiB weist der Server mit `431` ab, bevor ein Handler
  läuft (`verbindung::HTTP1_MAX_KOPF`). HTTP/2 begrenzt die Kopfliste ohnehin auf 16 KiB.
- **Gesperrte Quelle (LLH-2320):** Fragt eine gesperrte Quelle weiter an, schreibt jeder Weg
  höchstens eine WARN-Zeile je Minute, über alle Quellen zusammen. Die Zeile heißt:
  - bei der Anmeldung „Anmeldeversuch abgewiesen: zu viele Fehlversuche aus dieser Quelle“,
  - beim zweiten Faktor „Zweitfaktor abgewiesen: zu viele Fehlversuche aus dieser Quelle“ (nicht
    zu verwechseln mit „… zu viele falsche Codes für dieses Konto“, der Sperre eines Kontos),
  - am Instanz-Eingang „Instanz-Eingang für gesperrte Quelle abgewiesen“,
  - auf den Maschinenwegen (Signatur und Einwurf zusammen) „Maschinenweg für gesperrte Quelle
    abgewiesen“.

  Ihre Felder:
  - `anzahl`: abgewiesene Anfragen seit der letzten Zeile
  - `seit_s`
  - `quellen`: gerade gesperrte Quellen der Sperrtabelle des Wegs. Anmeldung und Zweitfaktor
    teilen sich die Tabelle aller Anmeldewege und nennen dieselbe Zahl; die der Maschinenwege
    zählt auch Quellen, die beim Einlösen eines Codes gesperrt wurden.
  - `peer_ip`: die Quelle der Anfrage, die die Zeile fällig gemacht hat

  Eine Drossel je Quelle reichte nicht: Wer viele Adressen hat (ein IPv6-/48 sind 65 536 Quellen),
  sperrt jede und schriebe dann je Quelle eine Zeile in der Minute. Die Sperre selbst gilt weiter
  je Quelle (`auth::rate_limit`). Eine Sperre (`429`) schreibt nichts in `auth_audit`; bei
  Anmeldung und Zweitfaktor stehen die Fehlversuche davor dort vollständig. Instanz-Eingang und
  Maschinenwege schreiben keine Audit-Spur.
- **Überlast als Sammelzeile:** Lastabwurf („Zulassungsgrenze erreicht“), erschöpfter
  Verbindungspool, Schreibkonflikt und 503-Antworten im `TraceLayer` schreiben höchstens eine
  WARN-Zeile je Minute. Die erste kommt sofort, die nächste trägt `anzahl` (Ereignisse seit der
  letzten Zeile) und `seit_s`. Ebbt die Last ab, steht der Rest der Zählung erst in der Zeile
  des nächsten Ereignisses.
- **Absturz im Browser:** fängt die Oberfläche einen Fehler beim Zeichnen einer Seite, meldet sie
  ihn an `POST /api/client-errors` (`src/routes/client_fehler.rs`). Im Log steht höchstens eine
  WARN-Zeile je Minute („Absturz im Client gemeldet“) mit Routenmuster ohne Kennungen, Version,
  Meldung (nur die Fehlerart, etwa `TypeError`, nie der Text), Stack-Anfang, `anzahl` und
  `seit_s`; Benutzer und Organisation stehen nicht darin.
- **Abgelehnte Anfragen ohne Wert (LLH-2192):** Ein formal ungültiger JSON-Body („JSON-Body
  abgelehnt“) und ein unlesbarer Pfad-Parameter („Pfad-Parameter abgelehnt“) schreiben höchstens
  eine WARN-Zeile je Minute und Routenmuster (`route`), mit `anzahl` und `seit_s`. Ihre Felder
  nennen nur Feldpfad, fehlendes Pflichtfeld, Zeile und Spalte bzw. Parameter und erwarteten Typ,
  nie den Wert: serdes Meldung zitierte ihn, ein doppelt kodierter Login-Body brachte so das
  Passwort ins Log, ein `%0A` im Pfad eine gefälschte Zeile. Ein Schlüssel aus dem Body, der nicht
  wie ein Feldname aussieht (`[a-z0-9_]`, höchstens 64 Zeichen), erscheint im Feldpfad als `*`.
  Der Span der Anfrage trägt weiter den Pfad wie oben (prozentkodiert, gekürzt, maskiert). Ebenso gedrosselt: „Health-Check: DB-Abfrage fehlgeschlagen“, „Overpass nicht
  erreichbar“ und „Anfrage eines Fremdsystems abgelehnt“ (je Zugang).
- **Abgelehnte Anfragen einer Instanz (LLH-2232):** „Anfrage einer Instanz abgelehnt“ steht
  höchstens einmal je Minute im Log: ohne gefundene Kopplung je Grund („ohne Token“,
  „unbekannte Instanz“ …), mit gefundener Kopplung je Kopplung („Wiederholung“ …; „Signatur
  ungültig“ und fremdes Ziel zusätzlich je Grund), jeweils mit `anzahl` und `seit_s`. Eine `kid` ohne Kopplung wählt der Absender frei; im Log stehen nur ihre ersten
  acht Zeichen und ihre Länge. Die Sperre je Quelle nach zehn Fehlversuchen bleibt davon
  unberührt.
- **Benutzername ohne Steuerzeichen:** Ein Name mit Zeilenumbruch oder anderem Steuerzeichen endet
  am Login mit 400, bevor Sperre, Audit oder Log ihn sehen. Log-Felder nehmen ihn über
  `benutzername::fuer_protokoll`, das Steuerzeichen durch „�“ ersetzt.
- **503 ist kein ERROR mehr:** der `TraceLayer` schreibt einen 503 als WARN-Sammelzeile; jeder
  andere 5xx bleibt eine ERROR-Zeile („response failed“).
- **Nicht blockierend:** ein eigener Thread schreibt das Log auf stdout. Staut journald, fallen
  Zeilen aus dem Puffer (16 Ki Zeilen) weg, statt dass ein Tokio-Worker hängt.

Wer eine neue Logzeile auf einem Weg ohne Anmeldung einführt, die je Anfrage entstehen kann,
drosselt sie mit `log_drossel::Sammelzeile` und schreibt Werte von außen per `?` (Debug), gekürzt
oder gar nicht.

Log-Level steuern (Standard `info`):

```bash
RUST_LOG=debug ./lifeline-hub …
RUST_LOG=lifeline_hub=debug,tower_http=debug ./lifeline-hub …
```

> Der `TraceLayer` liegt **außerhalb** des CatchPanic-Layers und sieht deshalb auch die
> abgefederten Panik-500er.

## Traces und JSON-Log (LLH-2522)

Hub und karten-service senden Traces per OpenTelemetry, **nur wenn ein Collector eingetragen
ist**. Ohne die Variable entsteht kein Exporter, keine Verbindung und kein `traceparent`; das
Log bleibt, wie es war. Eingerichtet wird beides in `crates/lifeline-telemetry`
([ADR-0169](../architektur/entscheidungen/ADR-0169-traces-gehen-nur-mit-gesetztem-otlp-endpunkt-hinaus.md)).

| Variable | Dienst | Vorgabe | Wirkung |
|---|---|---|---|
| `OTEL_EXPORTER_OTLP_ENDPOINT` | beide | – | Basisadresse des Collectors, OTLP über HTTP/protobuf, z. B. `http://otel-gateway:4318`; Spans gehen an `<adresse>/v1/traces`. Leer oder fehlend: aus. |
| `OTEL_SERVICE_NAME` | beide | `lifeline-hub` bzw. `lifeline-karten-service` | Name des Dienstes im Trace. |
| `LIFELINE_LOG_FORMAT` | Hub | `text` | `json`: eine JSON-Zeile je Ereignis. |
| `KS_LOG_FORMAT` | karten-service | `text` | wie oben. |

**Was gesendet wird.** Sampler `ParentBased(AlwaysOn)`, Batch-Export in einem eigenen Thread, beim
Beenden höchstens fünf Sekunden Nachlauf. Gesendet werden nur Spans der eigenen Crates:

- je Anfrage ein Server-Span `GET /api/incidents/{einsatz_id}/…` (Methode und Route-Muster in
  `http.route`, dazu die Felder des Request-Logs: Pfad wie im Log maskiert, Request-ID), mit dem
  Elternkontext aus `traceparent` (Traefik); ab Status 500 gilt der Span als Fehler;
- je Aufruf des karten-service ein Client-Span, der `traceparent` mitschickt: der Span der Anfrage
  im karten-service hängt darunter, Hub und karten-service stehen in einem Trace. Fremddienste
  (Geocoder, Fachebenen, Adapter, Webhooks) bekommen kein `traceparent`;
- je Datenbankanweisung innerhalb eines Spans ein Kind-Span `sqlite SELECT` mit den ersten vier
  Wörtern der Anweisung (`db.query.summary`) und den Zeilenzahlen, nie Werte (sqlx bindet sie);
- je Lauf mit echter Arbeit ein eigener Trace `lauf`: Sicherung, Aufbewahrung, KRITIS-Import,
  Adapter-Abruf, Zustellung im Ausgang, Webhook-Zustellung; im karten-service Cron-Lauf und Bau;
- die Logzeilen innerhalb eines Spans als Span-Ereignisse. Eine ERROR-Zeile setzt den Span auf
  Fehler und hängt ein Ereignis `exception` mit der Meldung an.

Keine Bodies, keine Abfragen, keine Tokens. Was eine Logzeile enthält, steht aber auch im Trace.
Die internen Meldungen des SDK sind aus: ein ausgefallener Collector fällt nur durch fehlende
Traces auf, nicht durch eine Fehlerzeile alle paar Sekunden.

**JSON-Log.** Mit `json` trägt jede Zeile `timestamp`, `level`, `target`, `message` und die Felder
der Zeile oben, die Felder der umgebenden Spans unter `span`, und, sobald ein Trace läuft,
`"trace_id":"<32 hex>"` und `span_id`. Grafana springt darüber von Loki nach Tempo. Vorgabe
bleibt Text, weil journald-Leser bei den Organisationen Textzeilen erwarten; im Container des
Projekts lohnt JSON. Im Text-Log fehlen die Steuerfelder des Traces (`otel.*`, `http.*`).

## Auth-Audit-Spur

Anmelde-Ereignisse landen **zusätzlich zum Log** in der Tabelle `auth_audit` — nur so sind
sie revisionssicher, im Backup enthalten und auswertbar (in der Verwaltung, siehe
„Zugangsprotokoll in der Verwaltung“). Protokolliert werden:

| Ereignis | Wann | Benutzername |
|---|---|---|
| `login_ok` | erfolgreiche Anmeldung **mit Session** | der angemeldete Benutzer |
| `login_fehlgeschlagen` | falsches Passwort, unbekannter Benutzer (eine gesperrte Quelle schreibt nichts, s. „Schutz vor Log-Flut“) | der **versuchte** Name (muss keinem Benutzer entsprechen) |
| `logout` | Abmeldung | — (nur `benutzer_id`) |
| `passwort_geaendert` | Passwort selbst gewechselt (`POST /api/auth/password`), nach dem Speichern | der angemeldete Benutzer (mit `benutzer_id`) |
| `passwort_wechsel_abgewiesen` | Passwortwechsel mit falschem Alt-Passwort | der angemeldete Benutzer (mit `benutzer_id`) |
| `sitzung_beendet` | eine andere eigene Sitzung über die Sitzungsliste beendet, eine Zeile je Sitzung | der angemeldete Benutzer (mit `benutzer_id`) |
| `zweitfaktor_aktiviert` | TOTP im Profil eingerichtet und bestätigt (`POST /api/auth/totp/enroll/finish`), Anmeldeweg `totp` | der angemeldete Benutzer (mit `benutzer_id`) |
| `zweitfaktor_einrichtung_abgewiesen` | TOTP-Einrichtung mit falschem Passwort (`enroll/start`, Anmeldeweg `passwort`) oder falschem Code (`enroll/finish`, Anmeldeweg `totp`) | der angemeldete Benutzer (mit `benutzer_id`) |

Beim Passwortwechsel schreibt nur die Prüfung des Alt-Passworts eine Zeile. Formfehler (`400`),
ein abgeschalteter Passwort-Provider (`403`) und eine gesperrte Quelle (`429`) protokollieren
nichts: dort wurde kein Passwort geprüft (LFH-827). Dasselbe gilt für die TOTP-Einrichtung
(LLH-2175); dort schreibt auch eine abgelaufene oder verworfene Einrichtung nichts, denn es wurde
kein Code geprüft. Eine begonnene Einrichtung gilt 15 Minuten und für höchstens fünf Codes
(`auth::totp::schutz`).

Bei aktivem TOTP gibt es **kein** `login_ok` nach dem Passwort-Schritt: solange der
Zweitfaktor aussteht, ist niemand angemeldet.

Beispielabfragen:

```sql
-- Fehlversuche der letzten Stunde, nach Quelle
SELECT peer_ip, COUNT(*) FROM auth_audit
WHERE ereignis = 'login_fehlgeschlagen' AND zeitpunkt > datetime('now', '-1 hour')
GROUP BY peer_ip ORDER BY COUNT(*) DESC;

-- Wer hat wann von wo das Passwort geändert oder es versucht?
SELECT zeitpunkt, ereignis, benutzername, peer_ip FROM auth_audit
WHERE ereignis IN ('passwort_geaendert', 'passwort_wechsel_abgewiesen')
ORDER BY zeitpunkt DESC;

-- Wer war heute angemeldet?
SELECT zeitpunkt, benutzername, peer_ip FROM auth_audit
WHERE ereignis = 'login_ok' AND zeitpunkt > datetime('now', 'start of day');
```

**Aufbewahrung:** 90 Tage (`auth::audit::AUFBEWAHRUNG_TAGE`). Die Spur enthält
personenbezogene Daten, hängt aber an keinem Einsatz und damit an keiner
Einsatz-Aufbewahrungsfrist — sie braucht deshalb eine eigene. Durchgesetzt wird sie als
Phase C im Purge-Scheduler, der ohnehin läuft.

**Ein Schreibfehler bricht die Anmeldung nicht.** Bewusst so: einen Login im Einsatz zu
verweigern, weil die Audit-Tabelle klemmt, wäre der schlechtere Ausgang. Der Server holt den
Eintrag mit seinem Zeitpunkt nach (LLH-2629, [ADR-0188](../architektur/entscheidungen/ADR-0188-ein-eintrag-der-zugangsspur-wird-nachgeholt-wenn-die-datenbank-beim-schreiben-klemmt.md)),
für die Admin-Spur ebenso. Im Log:

- `WARN` „Zugangsprotokoll-Eintrag konnte nicht geschrieben werden, wird nachgeholt“ beim ersten
  Fehlschlag, `INFO` „Zugangsprotokoll-Eintrag nachgeholt“, sobald er steht.
- `ERROR` „Zugangsprotokoll-Eintrag verloren“, wenn er nicht mehr kommt: Frist von 24 Stunden
  abgelaufen, schon 10.000 Einträge wartend oder Server beendet (nach einem letzten Versuch).
  Die Zeile nennt Spur, Ereignis bzw. Aktion, Zeitpunkt und Konto-ID.

Stürzt der Prozess ab, während Einträge warten, bleibt nur die `WARN`-Zeile.

## Admin-Spur

Was ein Admin am Zugang ändert, steht in der Tabelle `admin_audit` (LFH-1005): Konto angelegt,
deaktiviert, reaktiviert, Rolle geändert, Zweitfaktor zurückgesetzt, Anmeldeweg geschaltet. Jede
Zeile nennt Zeitpunkt, handelnde Person (Benutzername als Schnappschuss), Zielkonto oder
Anmeldeweg, bei Bedarf ein Detail (Rollen alt → neu) und die Quell-IP. Geschrieben wird nach der
Aktion; ein Schreibfehler hält sie nicht auf. **Aufbewahrung:** 365 Tage
(`auth::admin_audit::AUFBEWAHRUNG_TAGE`), Phase C im Purge-Scheduler.

## Zugangsprotokoll in der Verwaltung

Beide Spuren liest der System-Admin unter **Verwaltung → Zugangsprotokoll** (LFH-1097), ohne
Datenbankzugriff: Reiter „Zugangsänderungen“ (Admin-Spur) und „Anmeldungen“ (Anmeldespur), Filter
nach Zeitraum, Konto und Ereignis bzw. Aktion, neueste zuerst. Dahinter stehen
`GET /api/access-log/access-changes` und `GET /api/access-log/logins`
(Parameter `von`, `bis`, `konto`, `aktion` bzw. `ereignis`, `vor_id`, `limit`). Andere Rollen
bekommen `403`. Der Kontofilter vergleicht ohne Groß-/Kleinschreibung und trifft in der Admin-Spur
die handelnde Person und das Zielkonto. Zeilen der Anmeldespur ohne Namen (Abmeldung) zeigen den
Namen des Kontos aus `benutzer_id` und sind so auch filterbar. **Das Lesen schreibt keine Spur.**

**Prüfpunkte für den Betreiber (keine Rechtsberatung).** Die Spuren sind personenbezogen, die
Admin-Spur ist ein Protokoll über Handlungen von Personen mit Admin-Rechten. Vor Inbetriebnahme
klärt der Betreiber mit seinem Datenschutzbeauftragten und gegebenenfalls der Interessenvertretung:

1. **Rechtsgrundlage und Zweck:** Sind die Admins Beschäftigte, gelten der
   Beschäftigtendatenschutz (§ 26 BDSG bzw. Landesrecht) und die Zweckbindung; bei Ehrenamtlichen
   die DSGVO allgemein. Zweck ist der Nachweis von Zugangsänderungen und Anmeldeversuchen, keine
   Leistungs- oder Verhaltenskontrolle.
2. **Speicherdauer:** Ob 365 Tage (Admin-Spur) und 90 Tage (Anmeldespur) verhältnismäßig sind
   (Art. 5 Abs. 1 lit. e DSGVO). Die Begründung der Werte steht an den Konstanten; andere Fristen
   brauchen heute eine Codeänderung.
3. **Mitbestimmung:** Eine technische Einrichtung, die objektiv geeignet ist, Verhalten oder
   Leistung zu überwachen, ist in der Regel mitbestimmungspflichtig (§ 87 Abs. 1 Nr. 6 BetrVG, im
   öffentlichen Dienst die Personalvertretungsgesetze). Das betrifft schon das Aufzeichnen; die
   Ansicht macht die Auswertung nur leichter.
4. **Kreis der Lesenden:** Nur System-Admins lesen; sie sind zugleich die Gruppe, deren Handlungen
   die Admin-Spur festhält. Wer das Lesen selbst protokolliert haben will, braucht eine Änderung.

## Anmelde-Bremse

Nach **10 Fehlversuchen aus derselben Quell-IP innerhalb von 5 Minuten** antwortet
`POST /api/auth/login` mit `429`. Die Sperre läuft von selbst aus; es gibt keine dauerhafte
Blockliste.

Bewusst großzügig: eine ganze Wache kann hinter einer NAT-Adresse hängen, und ein
Aussperren im Einsatz ist ein echter Betriebsschaden. Zwei Sicherungen dagegen:

- Nur **Fehlversuche** zählen.
- Eine **erfolgreiche Anmeldung räumt die Fehlversuche gegen das eigene Konto** — wer
  sich vertippt und dann anmeldet, bringt die Quelle nicht näher an die Sperre.

Versuche gegen **andere** Konten räumt der Erfolg nicht (LFH-793): sonst setzte jemand die
Sperre nach neun fremden Passwörtern mit dem eigenen Konto zurück. Eine Sperre je Konto über
alle Quellen gibt es bewusst nicht; sie sperrte ein Konto für jeden, der seinen Namen kennt.

Der Zähler liegt im Prozessspeicher und ist nach einem Neustart leer. Für den Zweck
(automatisiertes Raten ausbremsen) reicht das; die dauerhafte Spur liegt in `auth_audit`.
Die Tabelle ist begrenzt: ab 1 024 Quellen räumt ein neuer Eintrag die abgelaufenen weg
(höchstens einmal je Sekunde), bei 10 000 verdrängt er die Quellen mit dem ältesten letzten
Versuch auf 9 000. Je Quelle bleiben die ältesten zehn Versuche, damit ein Schwall eigener
Fehlversuche die fremden nicht verdrängt.

Die Quell-IP ist die **Socket-Adresse**. `X-Forwarded-For` wird nur ausgewertet, wenn
die Gegenstelle ein ausdrücklich genannter Proxy ist (`LIFELINE_TRUSTED_PROXIES`, LFH-604; ein
CDN davor in `LIFELINE_CDN_PROXIES`, LLH-2080; Einzelheiten in `docs/betrieb/env-registry.md`): von jeder anderen Gegenstelle ist der
Header frei fälschbar, und ein fälschbares Rate-Limit ist keins. **Hinter einem
Reverse-Proxy muss die Liste gesetzt sein** — sonst sieht der Server nur die Proxy-IP, und
zehn Fehlversuche von beliebiger Seite sperren den Passwort-Login für alle. Dieselbe
Quell-IP gilt für Passwortwechsel, App-Code-Einlösung und `auth_audit`.
