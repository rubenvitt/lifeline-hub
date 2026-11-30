# Uploads begrenzen: Dateiname, Plätze je Konto, Speicher (LLH-2188)

Zunder: https://zunder.rubeen.dev/#/aufgabe/nuaecp0s3w3pfa03tar75qns

Befunde DATEI-04 und DATEI-07 aus dem Security-Review vom 29.11.2026 (LLH-2165). Angreifer ist
ein Mitglied mit Erfassungsrecht an einem Einsatz (ab Rolle `mitarbeit`).

## Ziel

Ein einzelnes Konto soll mit Uploads weder das Tagebuch dauerhaft aufblähen noch die Uploads aller
anderen sperren noch den Datenträger des Servers füllen können. Heute geht das an drei Stellen:

1. **Dateiname ohne Grenze.** Der `filename` des Multipart-Felds landet ungekürzt in
   `anhang.dateiname`, nur die Body-Grenze von 26 MiB deckelt ihn. An einem ETB-Eintrag ist das
   append-only: jede ETB-Seite, jeder Offline-Speicher und jede Funkstrecke trägt den Namen für
   immer, und der Download scheitert am übergroßen `Content-Disposition`. Ebenso ohne Grenze sind
   `name` und `ecken` des Kartenhintergrunds.
2. **Vier gemeinsame Upload-Plätze.** Vier Uploads, die je knapp vor Ablauf der 60-s-Leerlauffrist
   ein Byte schicken, belegen alle Plätze von `transfer::UploadGrenze`. Jeder weitere Upload der
   Instanz bekommt 503, auch ETB-Fotos anderer Orgs und das Archiv-Einspielen.
3. **Kein Kontingent, keine Platzschranke.** Dateien je Einsatz sind unbegrenzt (25 MiB je Datei,
   ETB-Anhänge unlöschbar). Ein voller Datenträger stoppt jeden Schreiber aller Orgs, auch die
   Datenbank selbst.

## Bediensicht

- **Zu langer Dateiname:** Die Anwendung lehnt eine Datei mit mehr als 255 Zeichen im Namen schon
  vor dem Senden ab („Dateiname darf höchstens 255 Zeichen lang sein“). Der Server antwortet
  ebenso mit 400, falls ein anderer Client es versucht.
- **Mehrere Uploads zugleich:** Wer schon zwei Dateien hochlädt, bekommt für die dritte sofort
  „Du lädst bereits zwei Dateien hoch – bitte warten, bis eine fertig ist.“ Andere Personen merken
  davon nichts, solange die vier gemeinsamen Plätze nicht von mehreren Konten zugleich belegt sind.
- **Sehr langsame Verbindung:** Ein Upload, der in einer Minute weniger als 64 KiB liefert, bricht
  mit 408 ab („Upload abgebrochen: die Verbindung lieferte zu wenig Daten …“). 64 KiB je Minute
  entsprechen gut 1 KiB/s; eine schwache Funkstrecke schafft das, ein Tröpfeln nicht.
- **Viel Speicher im Einsatz:** Überschreiten die Dateien eines Einsatzes 2 GiB, bekommt die
  Einsatzleitung einmal den Hinweis „Viel Speicher belegt“ (Stufe Eingang). Uploads gehen weiter.
- **Server fast voll:** Bleibt im Datenbankverzeichnis weniger als 1 GiB frei, nimmt der Server
  keinen Upload mehr an: 503 „Auf dem Server ist zu wenig Speicherplatz frei (x MiB frei,
  mindestens 1024 MiB nötig). Bitte die Verwaltung informieren.“ Gespeichert wird nichts.

## Ziele, Nicht-Ziele, Anti-Ziele

**Ziele**

- Alle drei Akzeptanzkriterien der Aufgabe: Dateiname über der Grenze ergibt 400 (Test); fünf
  parallele langsame Uploads einer Person sperren die Uploads anderer nicht (Test); unter dem
  Mindestplatz wird nichts gespeichert, und die Antwort sagt warum (Test).
- Die drei neuen Prüfungen am Upload stehen an **einer** Stelle (`transfer::upload_grenze`), damit
  jede heutige und künftige Upload-Route sie bekommt, ohne dass ihr Handler etwas tut.

**Nicht-Ziele**

- Bestehende Anhänge mit überlangem Namen umbenennen oder kürzen. Keine Migration der Daten;
  betroffene Downloads bleiben, wie sie sind.
- Ein hartes Kontingent je Einsatz, Person oder Org. Die harte Schranke ist allein der freie Platz.
- Mehr gemeinsame Upload-Plätze. Die vier bleiben (Speicher des Pi: bis zu vier Kopien je Datei).
- Zwei Angreifer mit eigenen Konten, die je zwei Plätze füllen. Das bleibt möglich; die
  Durchsatzschranke begrenzt, wie lange sie das zu welchen Kosten können.

**Anti-Ziele** (wäre ein Fehlschlag, auch wenn es technisch läuft)

- Ein Upload über eine schwache, aber lebende Funkstrecke bricht ab.
- Der Hinweis erreicht die Einsatzleitung bei jedem Upload neu.
- Eine Störung der Platz- oder Kontingentprüfung verhindert Uploads, wo genug Platz ist.

## Ansätze

Je Punkt am Checkpoint am 30.11.2026 mit Ruben abgestimmt; jeweils der erste gewählt.

1. **Dateiname:** abweisen mit 400 (gewählt), statt still auf 255 zu kürzen. Kürzen verfälscht ein
   Beweisstück unbemerkt und widerspricht `src/AGENTS.md`, „Eingabegrenzen“.
2. **Plätze je Konto:** zwei (gewählt) statt einem. Einer würde zwei Tabs oder die
   Offline-Nachsendung neben einer Erfassung stören.
3. **Langsame Uploads:** Mindestdurchsatz je Minute (gewählt) statt fester Gesamtdauer. 30 Minuten
   Gesamtdauer kappten 25 MiB auf einer Leitung unter etwa 115 kbit/s; genau dafür hat LFH-938 das
   60-s-Zeitbudget für Uploads aufgegeben.
4. **Hinweis zum Kontingent:** neue Benachrichtigungsart (gewählt) statt System-Eintrag im ETB. Der
   ETB-Eintrag stünde für immer im Tagebuch und erreichte niemanden aktiv.
5. **Platz knapp:** 503 mit Grund (gewählt) statt eines neuen Fehlers 507. 503 kennt das Frontend
   schon und zeigt die Meldung; ein 507 bräuchte eine neue `AppError`-Variante und Frontend-Zweige.

Dazu meine Entscheidung (nicht abgestimmt, vom Builder zu prüfen): **Platzschranke und Kontingent
in der Middleware** statt in `anhang::pruefe_vor_persist`. Neun Handler und das Archiv-Einspielen
persistieren auf eigenen Wegen; nicht alle rufen `pruefe_vor_persist` (Kartenhintergrund,
Fremdebene, UHS-Plan, Archiv). Die Middleware sitzt schon auf jeder Route mit einer Body-Grenze
über 4 MiB (`tests/zulassung_guard.rs` erzwingt das) und prüft den Platz, bevor ein Byte gelesen
wird. Routen mit kleiner Body-Grenze (Organisationslogo bis gut 1 MiB, nur Admin; Importe von
Schichtplan und Stammdaten) bleiben bewusst draußen: sie füllen keinen Datenträger, und die neue
Regel in `src/AGENTS.md` sagt das ausdrücklich (meine Entscheidung). Den Abstand zwischen Prüfung und Speichern (höchstens vier gleichzeitige Uploads zu je
26 MiB) trägt die Reserve von 1 GiB.

## Entwurf

### 1 Dateiname (DATEI-04)

- `anhang::DATEINAME_MAX: usize = 255`, gezählt in Unicode-Skalarwerten (`chars().count()`) **ohne**
  Trimmen: der Dateiname ist kein Freitext, Leerzeichen am Rand gehören zu ihm.
- Geprüft in `anhang::ermittle_mime_aus`, **vor** `mime_guess`. Damit gilt die Grenze überall, wo
  heute die Endung geprüft wird: `hochladen_multipart` (generisch, ETB), `support::genau_eine_datei`
  (Schaden, Tier, UHS-Anhang, Person, UHS-Plan), Dokumentenablage, Dokument-Anlagen und erneut in
  `pruefe_vor_persist`. Meldung 400: „Dateiname darf höchstens 255 Zeichen lang sein“ (Wortlaut
  wie `pflicht_max`).
- Spiegel `DATEINAME_MAX = 255` in `frontend/src/api/eingabegrenzen.ts`, Eintrag in
  `tests/eingabegrenzen_spiegel.rs`.
- Frontend: der gemeinsame Upload-Helfer (`frontend/src/api/upload.ts` bzw. die Stelle, an der
  alle Datei-Uploads ihr `FormData` bauen) weist eine zu lange Datei vor dem Senden mit derselben
  Meldung ab. Welche Stelle das ist, klärt der Builder; gibt es keine gemeinsame, genügt der
  Serverschutz plus die Prüfung in den Dateiwahlen von ETB und Erfassung.

### 2 Kartenhintergrund (DATEI-04)

- `karte_hintergrundbild::NAME_MAX: usize = 200`, geprüft über `routes::support::optional_max`
  bzw. `hoechstens` (getrimmt, 400) für das Feld `name`. Kommt der Name aus dem Dateinamen der
  Datei (kein Feld `name`), hat ihn niemand getippt: er wird wie bei der Fremdebene
  (`routes::karte_fremdebene`, `chars().take(NAME_MAX)`) still auf `NAME_MAX` gekürzt, nach
  `src/AGENTS.md`, „Eingabegrenzen“ (meine Entscheidung; der Dateiname wird hier nicht als
  Dateiname gespeichert). Spiegel `KARTE_BILD_NAME_MAX`.
- `ecken`: höchstens `ECKEN_JSON_MAX = 2048` Bytes Rohtext (400 „Ecken sind zu lang“), dann wie
  heute genau vier Paare `[f64; 2]`, zusätzlich jede Zahl endlich (400). Gespeichert wird **nicht
  mehr der Rohtext**, sondern `serde_json::to_string(&Vec<[f64; 2]>)`. `pruefe_ecken` wird dafür zu
  `normalisiere_ecken(&str) -> Result<String, AppError>`.
- Beides gilt an **jedem** Schreibweg: Upload (`routes::karte_hintergrundbild::hochladen`) und
  `PATCH` (`repo::BildPatch`, schreibt `name` und `ecken_json`). Bestehende Zeilen bleiben.

### 3 Plätze je Konto (DATEI-07)

- `transfer::MAX_UPLOADS_JE_KONTO: usize = 2`. `MAX_GLEICHZEITIGE_UPLOADS` bleibt 4.
- Die Middleware `upload_grenze` bekommt als Zustand die `AppState` dazu (eigener Zustandstyp, etwa
  `UploadWaechter { app: AppState, grenze: UploadGrenze }`), weil sie das Konto kennen muss.
- Ablauf in der Middleware, in dieser Reihenfolge:
  1. **Konto bestimmen** über denselben Extractor, den die Handler nutzen (`CurrentUser`). Ohne
     gültige Sitzung antwortet sie mit dessen Fehler (401), ohne einen Platz zu belegen. Der
     Handler hätte ebenso 401 geantwortet, bevor er den Body liest.
  2. **Platz prüfen** (Abschnitt 5).
  3. **Platz des Kontos:** Zähler je `benutzer_id` in `UploadGrenze` (`Arc<Mutex<HashMap<i64,
     usize>>>`), ohne Warten belegt. Ist er voll: **429** mit `Retry-After: 5`, Meldung „Du lädst
     bereits zwei Dateien hoch – bitte warten, bis eine fertig ist.“ Ein Wächterobjekt gibt den
     Platz beim `Drop` zurück und entfernt den Eintrag bei 0 (keine wachsende Map).
  4. **Gemeinsamer Platz** wie heute (503).
- Das Konto-Limit wird **vor** dem gemeinsamen Platz geprüft, damit ein Konto mit zwei laufenden
  Uploads für einen dritten keinen gemeinsamen Platz belegt.
- Die Plätze leben wie heute bis zur Antwort des Handlers.

### 4 Mindestdurchsatz (DATEI-07)

- `LeerlaufBody` wird zum Durchsatz-Body: `transfer::DURCHSATZ_FENSTER = 60 s` und
  `transfer::MINDEST_BYTES_JE_FENSTER = 64 * 1024`. `LEERLAUF_FRIST` entfällt; die bisherige
  Leerlauf-Regel ist der Sonderfall „0 Bytes im Fenster“.
- **Gemessen wird nur Wartezeit auf den Client.** Liest der Handler gerade nicht (etwa während des
  Virenscans des ersten Felds in `hochladen_multipart`), zählt diese Zeit nicht: Kehrt `poll_frame`
  nach einem gelieferten Stück zurück, schiebt der nächste Aufruf den Fensterbeginn um die Pause
  zwischen beiden Aufrufen nach hinten. Zeit nach einem `Pending` bis zum Wecken zählt voll.
- Läuft das Fenster ab, während der Body auf Daten wartet (`Pending`): mindestens 64 KiB
  angekommen → neues Fenster ab jetzt; sonst Fehler wie heute, die Middleware ersetzt die Antwort
  durch **408** mit der neuen Meldung „Upload abgebrochen: die Verbindung lieferte zu wenig Daten
  (unter 64 KiB pro Minute).“ Ein abgelaufenes Fenster bei `Ready` bricht nicht ab (die Daten waren
  schon da), es beginnt nur ein neues, sobald genug angekommen ist.
- Die Download-Seite (`GebundenerBody`) bleibt unverändert bei ihrer Leerlauf-Frist; sie bekommt
  eine eigene Konstante, wenn `LEERLAUF_FRIST` dort noch gebraucht wird.
- `transfer::LEERLAUF_FRIST` wird außerdem in `frontend/src/api/archivEinspielen.ts` (Kommentar)
  und in der Rustdoc von `src/zulassung.rs` (Intra-Doc-Link) genannt; die Verweise ziehen mit.
- Das Frontend bricht eigene Uploads heute schon nach 120 s ab (`UPLOAD_TIMEOUT_MS` in
  `frontend/src/api/upload.ts`). Das ist strenger als der neue Mindestdurchsatz und gehört nicht zu
  dieser Aufgabe; Nachzug LLH-2221.

### 5 Mindestplatz (DATEI-07, hart)

- Neue Startoption `--upload-mindestplatz-mib` (env `LIFELINE_UPLOAD_MINDESTPLATZ_MIB`,
  Vorgabe 1024). Gemessen wird `fs4::available_space` des Verzeichnisses von `--db-path`
  (Elternverzeichnis, leer → `.`).
- Neues Feld in `AppState`: `speicher: transfer::Speichergrenzen` mit der Platzquelle, dem
  Mindestplatz und der Hinweisgrenze (Abschnitt 6). Die Platzquelle ist austauschbar:
  `Platzquelle::Verzeichnis(PathBuf)` im Betrieb, `Platzquelle::Fest(u64)` in Tests. `Default`
  ist „keine Schranke“ (Mindestplatz 0, Fest(u64::MAX)), damit die 16 Inline-Konstruktionen von
  `AppState` mit `..Default`-freien Feldern nur ein `speicher: Default::default()` brauchen.
- Prüfung in der Middleware (Schritt 2 oben): benötigt = `Content-Length` des Requests, ohne
  Angabe `UPLOAD_BODY_MAX`. Ist `frei < mindestplatz + benötigt` → **503** mit der Meldung aus der
  Bediensicht, mit den gemessenen Zahlen in MiB, **ohne** `Retry-After` (Warten hilft nicht).
- Lässt sich der Platz nicht messen (Fehler von `fs4`): Warnung ins Log und Upload zulassen
  (Anti-Ziel: keine Sperre durch eine kaputte Messung).
- Gezählt wird nicht der Speicher einer Org: die Schranke schützt den Rechner, nicht die Fairness.

### 6 Kontingent je Einsatz (DATEI-07, weich)

- Neue Startoption `--einsatz-speicher-hinweis-mib` (env `LIFELINE_EINSATZ_SPEICHER_HINWEIS_MIB`,
  Vorgabe 2048), im selben `Speichergrenzen`.
- **Wann:** in der Middleware nach einer erfolgreichen Antwort (2xx) einer Route mit Einsatz im
  Pfad (`/api/incidents/{id}/…`; den Parameter liest sie aus den Pfadparametern). Das
  Archiv-Einspielen hat keinen Einsatz im Pfad und zählt nicht.
- **Was:** Summe der Bytes des Einsatzes über alle Tabellen mit Datei-Bytes:
  `anhang.groesse`, `karte_hintergrundbild.groesse`, `uhs_plan.groesse` (eigene `einsatz_id`),
  `length(karte_fremdebene_daten.geojson)` und die GeoJSON-Bytes in `karte_fremdebene_stand` (über
  die Ebenen des Einsatzes). Nicht gezählt wird `einsatz_archiv`: das Archiv entsteht beim
  Abschluss, nicht durch Uploads (meine Entscheidung). Eine Funktion
  `transfer::einsatz_belegt(pool, einsatz_id)` bzw. im passenden Modul.
- **Einmal je Einsatz:** Liegt die Summe auf oder über der Grenze und gibt es für den Einsatz noch
  keine Zeile `benachrichtigung` der Art `speicher_kontingent`, meldet sie über
  `benachrichtigung::melden` einen `Anlass` mit Art `SpeicherKontingent`, Bezug
  `BenachrichtigungBezugTyp::Einsatz` (Kennung des Einsatzes), **ohne Auslöser** (auch die
  hochladende Einsatzleitung soll ihn bekommen) und Adressat `Adressat::Einsatzleitung`. Hat der
  Einsatz gerade keine Einsatzleitung, entsteht keine Zeile, und der nächste Upload prüft erneut.
- **Wiederholung (abgestimmt am 30.11.2026):** `benachrichtigung::repo::aufraeumen` löscht
  Zeilen nach 24 h. Liegt der Einsatz weiter über der Grenze und wird weiter hochgeladen, kommt der
  Hinweis deshalb höchstens etwa einmal am Tag erneut. Das ist gewollt (Erinnerung); eine
  dauerhafte Marke am Einsatz gibt es nicht.
- Zwei Uploads, die die Grenze im selben Augenblick überschreiten, können zwei Hinweise erzeugen;
  das nehme ich hin (meine Entscheidung), statt eine Sperre zu bauen.
- Ein Fehler der Prüfung oder des Meldens geht ins Log und ändert die Antwort des Uploads nicht.
- **Neue Art** nach `src/AGENTS.md`, „Benachrichtigungen“: Variante `SpeicherKontingent` =>
  `"speicher_kontingent"`, Stufe `Hinweis` (damit am Einsatz still stellbar), keine Org-Art, Titel
  „Viel Speicher belegt“, Detailzeile die des Bezugs `Einsatz` (Einsatzbezeichnung, nur
  Retain-Spalten, ohne Zahl; beim Planen festgelegt). Sprungpfad: der Einsatz. In der Bediensicht heißt „einmal“
  daher „einmal, bei weiteren Uploads höchstens täglich erneut“. Migration für den CHECK der Tabelle
  (Muster `0398_benachrichtigung_auftrag_abgelehnt.sql`, Nummer nach `migrations/AGENTS.md`),
  Eintrag in den Spiegel-Listen (`src/instanz/spiegel/schema.rs`, soweit dort die Arten stehen),
  Codegen, Frontend-Katalog `frontend/src/alarm/benachrichtigungKatalog.ts`.

### Regeln und Doku

- Neuer Abschnitt in `src/AGENTS.md`, „Backend — Upload-Grenzen (LLH-2188)“: Dateiname nur über
  `ermittle_mime_aus`; eine neue Upload-Route bekommt Plätze, Durchsatz und Platzschranke allein
  über `upload_grenze`; eine neue Tabelle mit Datei-Bytes eines Einsatzes kommt in
  `einsatz_belegt`. Die Grenzwerte stehen als Konstanten in `transfer`.
- `docs/architektur/05-bausteinsicht.md`, Zeile `src/transfer.rs`: Plätze je Konto (429),
  Mindestdurchsatz (408), Platzschranke (503 mit Grund), Hinweis zum Speicher.
- Anwenderdoku: nur, wenn ein Kapitel die Hinweisarten oder Upload-Fehler aufzählt (Builder prüft
  nach `docs/anwender/AGENTS.md`).

### Tests

- **Dateiname:** 256 Zeichen → 400 mit Meldung am generischen Upload und an einer Erfassungs-Ablage;
  255 → 201. Unit-Test in `anhang` für die Zählung in Zeichen (Umlaute).
- **Kartenhintergrund:** Name 201 Zeichen → 400; Ecken mit Leerraum gespeichert → beim Lesen in
  Normalform; Ecken > 2048 Bytes → 400; gleiches über `PATCH`.
- **Plätze je Konto (Akzeptanz):** Konto A startet fünf Uploads, deren Body nie endet (Stream über
  einen Kanal); zwei laufen, drei bekommen 429. Konto B lädt währenddessen erfolgreich hoch (201).
- **Bestehender Test anpassen:** `eine_upload_grenze_ueber_alle_upload_routen`
  (`tests/transfer_grenzen.rs`) füllt die vier gemeinsamen Plätze mit einem Konto; künftig mit
  zwei Konten zu je zwei Uploads.
- **Durchsatz:** Unit-Tests mit pausierter Tokio-Uhr: 0 Bytes in 60 s → Fehler; 64 KiB je Minute
  → kein Fehler; eine Pause des Lesers von 5 min zählt nicht. Neu ein Integrationstest für 408
  (bisher gibt es nur den Unit-Test).
- **Platz (Akzeptanz):** `Platzquelle::Fest(100 MiB)`, Mindestplatz 1024 MiB → 503, Meldung nennt
  beide Zahlen, die Zahl der `anhang`-Zeilen ist unverändert.
- **Kontingent:** Hinweisgrenze 1 KiB; erster Upload über der Grenze → genau eine Benachrichtigung
  an die Einsatzleitung, auch wenn sie selbst hochlädt; zweiter Upload → keine weitere; eine
  Mitarbeit bekommt keine.
- Spiegeltest, Codegen-Prüfung, `zulassung_guard` unverändert grün.

## Dem Builder überlassen

- Name und Ort von `Speichergrenzen`, `Platzquelle`, `einsatz_belegt` (in `transfer` oder einem
  kleinen eigenen Modul).
- Wie die Middleware Konto und Einsatz-Kennung liest (`CurrentUser::from_request_parts` und
  `RawPathParams` oder gleichwertig), solange die Reihenfolge aus Abschnitt 3 gilt.
- Wie die Tests den nie endenden Body bauen.
- Wortlaut der Meldungen im Rahmen der Bediensicht.
