# Herkunftsprüfung für Browseranfragen (LLH-2190) — Design

Stand: 30.11.2026 · Zunder: https://zunder.rubeen.dev/#/aufgabe/d5bnd6rjkzjzfb1qpx2uxisv ·
Befund: Security-Review LLH-2165, AUTH-03 mit VERW-02 (Bezug FE-01, DATEI-05)

## Absicht

Eine fremde Seite darf über den Browser einer angemeldeten Einsatzkraft nichts am Hub auslösen.
Heute schützt nur `SameSite=Lax`. Das reicht nicht gegen eine Seite auf demselben Host mit
anderem Port oder gegen eine Nachbar-Subdomain (im LAN und im ELW üblich). Ebenso wenig reicht es
gegen GET-Routen, die etwas schreiben: Lax sendet das Cookie auch bei einer Navigation von außen,
und `<img>` aus eigenem Markdown ist same-origin. Folgen wären Massenaussperrung (zweiten Faktor
zurücksetzen, Einmalpasswort setzen, Konto deaktivieren), ein abgeschlossener Einsatz und ein
geflutetes Zugriffsprotokoll.

## Ziele

- Jede schreibende Anfrage (POST, PUT, PATCH, DELETE), die ein Browser im Auftrag einer fremden
  Seite schickt, endet mit 403, bevor ein Handler läuft.
- GET-Routen mit Wirkung laufen nur, wenn die eigene Oberfläche sie abruft oder der Nutzer sie
  selbst öffnet, nicht bei Einbettung (`<img>`, `<script>` …) und nicht bei Aufruf von außen.
- Für Bediener, Hüllen, Helfer-Apps, API-v1-Clients, Skripte und beide Testsuiten ändert sich
  nichts.

## Nicht-Ziele

- Cookie-Präfix `__Host-`: wird eine eigene Aufgabe. Die Helfer-Apps setzen `lifeline_sid` beim
  Namen, die Umbenennung beendet jede Sitzung einmal, und sie wirkt nur unter TLS.
- Weitere Schutzköpfe (CSP, HSTS …): Schwesteraufgabe „Schutzköpfe entscheiden“ unter LLH-2169.
- Kein CORS-Layer, keine Änderung am Frontend, an den Hüllen oder an den Helfer-Apps.

## Anti-Ziele

- Ein Client, der heute schreibt, bekommt danach 403. Das gilt besonders für die Helfer-Apps, die
  OIDC-Rückleitung und `page.request` in e2e.
- Eine Logzeile je abgelehnter Anfrage oberhalb von `debug`: Ein Fremder könnte damit das Log
  fluten (Schwesteraufgabe „Logzeilen drosseln“).

## Rahmen (Befund der Recherche)

- Desktop- (macOS 14 und Windows), iOS- (ab 17.4) und Android-Hülle laden den Server-Ursprung
  direkt im Webview. Deren Anfragen sind same-origin und tragen `Sec-Fetch-Site`.
- Die Helfer-Apps (iOS/Android) schicken das Cookie `lifeline_sid` von Hand, ohne `Origin` und
  ohne `Sec-Fetch-*` (`ios/Helfer/App/Dienste/Serververbindung.swift`,
  `android/helfer/…/dienste/Serververbindung.kt`).
- Rust-Tests (`tests/common/mod.rs`, `anfrage` u. a.) und e2e (`page.request`, `fuelle()` in
  `frontend/e2e/doku-bilder/kern.ts`) schreiben ebenfalls ohne diese Köpfe: rund 600 bzw. 660
  schreibende Aufrufe.
- Der Vite-Proxy (`frontend/vite.config.ts`, `changeOrigin: true`) schreibt `Host` um. `Origin`
  passt dort nicht zu `Host`, `Sec-Fetch-Site: same-origin` kommt unverändert durch.
- API v1 (`Authorization: Machine …`), Einwurf (Schlüssel im Pfad) und Instanzkopplung (signiert)
  benutzen kein Cookie und senden keine Browser-Köpfe.
- Die OIDC-Rückleitung `GET /api/auth/oidc/callback` kommt immer cross-site (Top-Level-GET).
  POST-Rückleitungen (`form_post`) gibt es nicht.
- Downloads von `attachments.zip` und `?fassung=original` laufen über `<a href download>`. Eigene
  Köpfe sind dabei nicht möglich. Personen-Export und -Druck laufen über `fetch` (`apiDatei`).
- Das Frontend ruft `fassung=original` nie als `<img>` ab (`frontend/src/components/AnhangVorschau.tsx`).

## Ansätze

1. **Fetch Metadata mit `Origin` als Rückfall — gewählt.**
   - Der Server liest `Sec-Fetch-Site`; fehlt der Kopf, vergleicht er `Origin` mit dem eigenen
     Ursprung.
   - Anfragen ganz ohne beide Köpfe sind keine Browseranfragen und laufen durch. Ein Browser
     schickt bei schreibenden Methoden immer `Origin` mit, ein Angreifer kann beide Köpfe also
     nicht weglassen.
   - Dasselbe Verfahren nutzt Go seit 1.25 (`net/http.CrossOriginProtection`).
   - Kein Client muss sich ändern.
2. **`X-Erwarteter-Benutzer-Id` als Pflichtkopf** (verworfen).
   - Ein eigener Kopf erzwingt den Preflight, und das Frontend sendet ihn schon.
   - Brechen würden die Helfer-Apps, rund 1.260 Testaufrufe, Skripte und alle `<a download>`-Wege.
   - Mehr Schutz als Ansatz 1 bringt er nicht.
3. **Nur `Origin` gegen `Host`** (verworfen).
   - Bricht im Dev-Betrieb und in e2e hinter dem Vite-Proxy.
   - Behandelt `same-site` nicht besser als Ansatz 1.

Entschieden mit Ruben am 30.11.2026 (Punkte 1a bis 6a der Abstimmung).

## Entscheidungen

1. **Schreibende Methoden, Schicht vor dem Routing, für alle Pfade.** Die Schicht greift auch ohne
   Cookie, damit auch die Anmeldung geschützt ist (Login-CSRF). Ablauf:
   - `Sec-Fetch-Site` vorhanden: `same-origin` und `none` laufen durch, jeder andere Wert ist 403
     (`same-site`, `cross-site`, Unbekanntes).
   - Kein `Sec-Fetch-Site`, aber `Origin` vorhanden: läuft durch, wenn der Host-Teil (Host und
     Port) von `Origin` gleich dem `Host`-Kopf ist, sonst 403. Das Schema wird nicht verglichen.
     `Origin: null` und ein unlesbarer Wert sind 403.
   - Keiner der beiden Köpfe: läuft durch.
   - Sichere Methoden (GET, HEAD, OPTIONS) prüft diese Schicht nicht.
2. **Eigener Ursprung = `Host`-Kopf.** Keine neue Konfigurationsoption. Der Rückfall betrifft nur
   Browser von vor 2023 ohne Fetch Metadata.
3. **GET-Routen mit Wirkung werden einzeln markiert.** Für sie gilt zusätzlich:
   - `Sec-Fetch-Site` vorhanden und weder `same-origin` noch `none`: 403.
   - `Sec-Fetch-Dest` vorhanden und weder `empty` noch `document`: 403.
   - Fehlen beide Köpfe, läuft die Anfrage durch (Android-Download-Weg, Skripte, Admin per curl).
   - Markiert sind (Startliste):
     - `GET /api/incidents/{id}/persons/export`, `/persons/print`, `/persons/{pid}`
       (Zugriffsprotokoll),
     - `GET /api/incidents/{id}/case-file/attachments.zip` (Bauplatz),
     - `GET /api/backup` (Vollkopie),
     - die Anhang-Downloads mit `?fassung=original` (ETB-Vermerk; Handler in
       `src/routes/{anhang,dokument,etb,person_anhang,schaden_anhang,tier_anhang,uhs_anhang}.rs`).
       Dort greift die Prüfung nur für die Fassung `original`, die bereinigte Fassung bleibt
       als `<img>` einbettbar.
   - Eine Regel für alle GET-Routen geht nicht: Die OIDC-Rückleitung kommt cross-site, und
     Anhänge werden als `<img>` eingebettet.
4. **Antwort:** 403 über `AppError::ForbiddenMit` mit der Meldung „Anfrage einer fremden Seite
   abgelehnt.“ im `{error}`-Vertrag.
5. **Regel und Begründung:** neuer Abschnitt „Backend — Herkunftsprüfung (LLH-2190)“ in
   `src/AGENTS.md`. Er legt fest: jede neue GET-Route mit Wirkung wird markiert, und die
   Schicht wird nicht umgangen. Dazu eine ADR (nächste freie Nummer auf `alpha`, Stand heute
   ADR-0116) mit dem Kontext dieser Entscheidung. Ihre Prüfung verlangt, dass die Schicht in
   `src/app.rs` eingehängt ist.
6. **`__Host-`** wird als eigene Aufgabe auf dem Board angelegt (Elternaufgabe LLH-2169).

## Dem Umsetzer überlassen

- Modulname und Ort. Vorschlag: `src/origin_check.rs` (Technik heißt englisch,
  Wurzel-`AGENTS.md`, „Bezeichner-Sprache“). Ein neues Modul zieht die Zeile in Kapitel 5 nach.
- Platz der Schicht im Stapel von `src/app.rs`. Sie muss vor dem Handler wirken und innerhalb von
  Request-ID und `nosniff`, damit die 403-Antwort beides trägt.
- Wie die GET-Routen markiert werden: `route_layer` an der Route, oder ein Aufruf im Handler bei
  `Fassung::Original`. Die Startliste prüft der Umsetzer gegen den Code (`grep` nach Audit-,
  Vermerk- und Bauplatz-Schreibwegen in GET-Handlern) und vervollständigt sie. Er nimmt nur
  Routen auf, die wirklich schreiben.
- Tests (`tests/`, über den echten Router):
  - schreibend: `same-site` und `cross-site` ergeben 403, und der Handler schreibt nichts
    (Akzeptanz: rot ohne den Fix);
  - schreibend: `same-origin`, `none`, passender `Origin`, kein Kopf laufen durch;
  - schreibend: `Origin` fremd und `Origin: null` ergeben 403;
  - GET: Personen-Export mit `Sec-Fetch-Dest: image` ergibt 403 ohne Audit-Zeile (Akzeptanz);
  - GET: Personen-Export mit `Dest: empty`/`Site: same-origin` und ohne Köpfe läuft;
  - GET: `fassung=original` als `image` ergibt 403, bereinigt als `image` läuft;
  - die OIDC-Rückleitung mit `cross-site` ist nicht betroffen.
- Mitänderung Architektur: Kapitel 5 (Modul), Kapitel 6 (Anmeldeablauf, Satz zur Prüfung),
  Kapitel 8 (8.16 verweist auf den neuen Abschnitt), Kapitel 11 (AUTH-03 behoben, falls dort
  geführt).

## Prüfung der Umsetzung

- `./scripts/check-all.sh --geaendert --ohne-e2e` grün.
- Ein Probelauf mit `verify` zeigt, dass die Oberfläche hinter dem Vite-Proxy unverändert
  schreibt (Anmelden, ein Eintrag, ein Download).
- Keine sichtbare Änderung, deshalb keine Bilder der Änderung.
