# Herkunftsprüfung für Browseranfragen (LLH-2190) — Design

Stand: 02.12.2026 (Entwurf 30.11., abgeglichen mit `alpha` cde18aae) · Zunder:
https://zunder.rubeen.dev/#/aufgabe/d5bnd6rjkzjzfb1qpx2uxisv · Befund: Security-Review LLH-2165,
AUTH-03 mit VERW-02 (Bezug FE-01, DATEI-05)

## Absicht

Eine fremde Seite darf über den Browser einer angemeldeten Einsatzkraft nichts am Hub auslösen.
Heute schützt nur `SameSite=Lax`. Das reicht nicht gegen eine Seite auf demselben Host mit
anderem Port oder gegen eine Nachbar-Subdomain (im LAN und im ELW üblich). Ebenso wenig reicht es
gegen GET-Routen, die etwas schreiben: Lax sendet das Cookie auch bei einer Navigation von außen.
Folgen wären Massenaussperrung (zweiten Faktor zurücksetzen, Einmalpasswort setzen, Konto
deaktivieren), ein abgeschlossener Einsatz und ein geflutetes Zugriffsprotokoll.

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
- Weitere Schutzköpfe: erledigt mit LLH-2191/LLH-2234 (ADR-0127).
- Kein CORS-Layer, keine Änderung am Frontend, an den Hüllen oder an den Helfer-Apps.

## Anti-Ziele

- Ein Client, der heute schreibt, bekommt danach 403. Das gilt besonders für die Helfer-Apps, die
  OIDC-Rückleitung, `page.request` in e2e und die iOS-Hülle (`POST /api/ios-push/unregister`).
- Eine Logzeile je abgelehnter Anfrage oberhalb von `debug`: Ein Fremder könnte damit das Log
  fluten.

## Rahmen (Befund der Recherche, Stand alpha 02.12.)

- **Teilschutz gibt es schon (LLH-2187, ADR-0116).** `SameOriginRequest` in `src/extract.rs:51-79`
  prüft nur `Sec-Fetch-Site` (`same-origin`/`none` durch, fehlt der Kopf: durch, sonst 403
  `ForbiddenMit`). Benutzt nur an `GET /api/backup`. ADR-0116 verlangt ihn an jeder **neuen**
  GET-Route mit Wirkung und überlässt die bestehenden ausdrücklich LLH-2190. Sein Doc-Kommentar
  sagt, LLH-2190 könne ihn übernehmen oder ersetzen.
- Desktop-, iOS- und Android-Hülle laden den Server-Ursprung direkt im Webview. Deren Anfragen
  sind same-origin und tragen `Sec-Fetch-Site`. Die Desktop-Hülle stößt Downloads per `<a download>`
  in der Serverseite an (LLH-2208), ebenfalls same-origin.
- Die iOS-Hülle schickt nativ `POST /api/ios-push/unregister` ohne Cookie und ohne `Origin`.
- Die Helfer-Apps (iOS/Android) schicken das Cookie `lifeline_sid` von Hand, ohne `Origin` und
  ohne `Sec-Fetch-*` (`ios/Helfer/App/Dienste/Serververbindung.swift:94-114`,
  `android/helfer/…/dienste/Serververbindung.kt:54-85`).
- Rust-Tests und e2e (`page.request`, `fuelle()`) schreiben ebenfalls ohne diese Köpfe.
- Der Vite-Proxy (`frontend/vite.config.ts:352`, `changeOrigin: true`) schreibt `Host` um. `Origin`
  passt dort nicht zu `Host`, `Sec-Fetch-Site: same-origin` kommt unverändert durch.
- API v1 (`Authorization: Machine …`), Lagebild-Link (`Bearer llh_lb_…`), Einwurf (Schlüssel im
  Pfad) und Instanzkopplung (signiert) benutzen kein Cookie und senden keine Browser-Köpfe. Der
  Spiegel-Führer führt Anträge intern über den Router aus, ebenfalls ohne Browser-Köpfe.
- Die OIDC-Wege `GET /api/auth/oidc/{start,confirm,callback}` sind Top-Level-GET und kommen
  cross-site. POST-Rückleitungen (`form_post`) gibt es nicht.
- `POST /api/csp-reports` (LLH-2234) sendet der Browser selbst, same-origin.
- Die eigene Oberfläche bettet Anhänge als `<img>` ein (Vorschau-Fassungen, nie `original`,
  `frontend/src/components/AnhangVorschau.tsx`). Markdown erzeugt kein `<img>` aus Nutzertext
  mehr (LLH-2204).
- Eine 403 über `AppError::ForbiddenMit` loggt nichts. Für eine eigene Logzeile gibt es den
  Baustein `SammelzeileJe` (`src/log_drossel.rs`, Muster aus LLH-2192 in `src/extract.rs`).

## Ansätze

1. **Fetch Metadata mit `Origin` als Rückfall — gewählt.**
   - Der Server liest `Sec-Fetch-Site`; fehlt der Kopf, vergleicht er `Origin` mit dem eigenen
     Ursprung.
   - Anfragen ganz ohne beide Köpfe sind keine Browseranfragen und laufen durch. Ein Browser
     schickt bei schreibenden Methoden immer `Origin` mit, ein Angreifer kann beide Köpfe also
     nicht weglassen.
   - Dasselbe Verfahren nutzt Go seit 1.25 (`net/http.CrossOriginProtection`).
   - Kein Client muss sich ändern.
2. **`X-Erwarteter-Benutzer-Id` als Pflichtkopf** (verworfen). Bräche Helfer-Apps, rund 1.260
   Testaufrufe, Skripte und alle `<a download>`-Wege; mehr Schutz als Ansatz 1 bringt er nicht.
3. **Nur `Origin` gegen `Host`** (verworfen). Bricht im Dev-Betrieb und in e2e hinter dem
   Vite-Proxy und behandelt `same-site` nicht besser als Ansatz 1.

Weg abgestimmt mit Ruben am 30.11.2026 (Punkte 1a bis 6a). Neu am 02.12.: Entscheidungen 3, 5
und 7 bauen auf `SameOriginRequest` aus LLH-2187 auf, statt einen zweiten Weg daneben zu stellen.

## Entscheidungen

1. **Schreibende Methoden: Schicht vor dem Routing, für alle Pfade.** Die Schicht greift auch ohne
   Cookie, damit auch die Anmeldung geschützt ist (Login-CSRF). Ablauf:
   - `Sec-Fetch-Site` vorhanden: `same-origin` und `none` laufen durch, jeder andere Wert ist 403
     (`same-site`, `cross-site`, Unbekanntes).
   - Kein `Sec-Fetch-Site`, aber `Origin` vorhanden: läuft durch, wenn der Host-Teil (Host und
     Port) von `Origin` gleich dem `Host`-Kopf ist, sonst 403. Das Schema wird nicht verglichen.
     `Origin: null` und ein unlesbarer Wert sind 403.
   - Keiner der beiden Köpfe: läuft durch.
   - Sichere Methoden (GET, HEAD, OPTIONS) prüft diese Schicht nicht.
   - Platz in `src/app.rs`: innerhalb von Request-ID und `nosniff` (damit die 403 beides trägt),
     außerhalb von `zulassung` und `spiegel::antrag::schicht` (die eine Schreibanfrage sonst schon
     als Antrag verbucht). Zwischen `api_no_store` und `TraceLayer` passt.
2. **Eigener Ursprung = `Host`-Kopf.** Keine neue Konfigurationsoption. Der Rückfall betrifft nur
   Browser ohne Fetch Metadata.
3. **GET-Routen mit Wirkung ziehen `SameOriginRequest`, und der prüft künftig auch
   `Sec-Fetch-Dest`.** Damit bleibt es bei einem Baustein, und ADR-0116 gilt unverändert weiter:
   - `Sec-Fetch-Site` vorhanden und weder `same-origin` noch `none`: 403 (wie heute).
   - `Sec-Fetch-Dest` vorhanden und weder `empty` noch `document`: 403 (neu).
   - Fehlen beide Köpfe, läuft die Anfrage durch (Android-Download-Weg, Skripte, Admin per curl).
   - Für Routen, die die eigene Oberfläche legitim als `<img>` lädt, gibt es eine Variante nur mit
     der Site-Prüfung (siehe 4).
4. **Markierte Routen (vollständige Liste, geprüft gegen alpha 02.12.):**

   | Route | Wirkung | Prüfung |
   |---|---|---|
   | `GET /api/backup` | Vollkopie, Admin-Spur | Site + Dest (hat Site schon) |
   | `GET /api/incidents/{id}/persons/export` | Zugriffsprotokoll je Person | Site + Dest |
   | `GET /api/incidents/{id}/persons/print` | Zugriffsprotokoll | Site + Dest |
   | `GET /api/incidents/{id}/persons/{pid}` | Zugriffsprotokoll `detail` | Site + Dest |
   | `GET /api/incidents/{id}/persons/{pid}/print` (neu in der Liste) | Zugriffsprotokoll `druck` | Site + Dest |
   | `GET /api/incidents/{id}/care/positions/{sid}/registrations/print` (neu) | Zugriffsprotokoll je Person | Site + Dest |
   | `GET /api/incidents/{id}/case-file/attachments.zip` | Bauplatz, Protokoll | Site + Dest |
   | `GET /api/retention/incidents/{id}/archive` (neu) | Admin-Spur `ArchivHeruntergeladen` | Site + Dest |
   | Anhang-Downloads `anhang`, `dokument`, `etb`, `tier_anhang`, `schaden_anhang` | ETB-Vermerk nur bei `fassung=original` | Site + Dest, nur bei `original` |
   | `person_anhang::datei`, `uhs_anhang::datei` | Lese-Audit bei **jeder** Fassung, ETB-Vermerk bei `original` | bei `original` Site + Dest; sonst nur Site |

   Die Vorschau-Fassungen von Personen- und UHS-Anhängen lädt die eigene Oberfläche als `<img>`,
   deshalb dort keine Dest-Prüfung. Die Site-Prüfung hält Einbettung von einer fremden oder
   Nachbar-Seite ab; eine `<img>`-Einbettung von der eigenen Origin gibt es seit LLH-2204 nicht
   mehr.

   Bewusst nicht markiert: die OIDC-Wege (cross-site nötig), `GET /api/external/v1/situation-picture`
   (Bearer statt Cookie).
5. **Antworten:** Die Schicht antwortet 403 über `AppError::ForbiddenMit` mit „Anfrage einer
   fremden Seite abgelehnt.“ im `{error}`-Vertrag. `SameOriginRequest` behält seine heutige
   Meldung.
6. **Logzeile:** Abgelehnte Anfragen der Schicht zählt eine `SammelzeileJe` je Routenmuster; WARN
   nur, wenn die Sammelzeile fällig ist, ohne Wert aus der Anfrage, sonst höchstens `debug`.
7. **Regel und Begründung:** neuer Abschnitt „Backend — Herkunftsprüfung (LLH-2190)“ in
   `src/AGENTS.md` neben „Backend — Schutzköpfe“. Er legt fest: die Schicht wird nicht umgangen,
   jede GET-Route mit Wirkung zieht `SameOriginRequest`. Dazu eine ADR mit der nächsten freien
   Nummer zum Zeitpunkt des PRs (0140 ist an LLH-2358 vergeben; vorher auf alpha und beim
   Koordinator prüfen). Ihre Prüfung verlangt die Schicht in `src/app.rs` und `SameOriginRequest`
   in jedem Handler der Liste oben. ADR-0116 bekommt einen Verweis, dass LLH-2190 die bestehenden
   Routen nachgezogen hat.
8. **`__Host-`** wird als eigene Aufgabe auf dem Board angelegt (Elternaufgabe LLH-2169).

## Dem Umsetzer überlassen

- Modulname und Ort der Schicht. Vorschlag: `src/origin_check.rs` (Technik heißt englisch). Ein
  neues Modul zieht die Zeile in Kapitel 5 nach.
- Wie die Variante „nur Site“ aussieht (zweiter Extractor oder Aufruf einer Funktion im Handler
  nach dem Lesen der Fassung).
- Tests (`tests/`, über den echten Router):
  - schreibend: `same-site` und `cross-site` ergeben 403, und der Handler schreibt nichts
    (Akzeptanz: rot ohne den Fix);
  - schreibend: `same-origin`, `none`, passender `Origin`, kein Kopf laufen durch;
  - schreibend: `Origin` fremd und `Origin: null` ergeben 403;
  - `POST /api/ios-push/unregister` ohne Köpfe und `POST /api/csp-reports` same-origin laufen;
  - GET: Personen-Export mit `Sec-Fetch-Dest: image` ergibt 403 ohne Audit-Zeile (Akzeptanz);
  - GET: Personen-Export mit `Dest: empty`/`Site: same-origin` und ohne Köpfe läuft;
  - GET: `fassung=original` als `image` ergibt 403, bereinigt als `image` läuft;
  - GET: Personen-Anhang bereinigt mit `Site: same-site` ergibt 403 ohne Audit-Zeile;
  - die OIDC-Rückleitung mit `cross-site` ist nicht betroffen.
- Mitänderung Architektur: Kapitel 5 (Modul), Kapitel 6 (Anmeldeablauf, Satz zur Prüfung),
  Kapitel 8 (8.16 verweist auf den neuen Abschnitt), Kapitel 11 (AUTH-03 behoben, falls dort
  geführt).

## Prüfung der Umsetzung

- `./scripts/check-all.sh --geaendert --ohne-e2e` grün.
- Ein Probelauf mit `verify` zeigt, dass die Oberfläche hinter dem Vite-Proxy unverändert
  schreibt (Anmelden, ein Eintrag, ein Download, eine Anhang-Vorschau).
- Sichtbar ändert sich nichts. Als Bild der Änderung dient ein Nachweis aus dem Probelauf (Anfrage
  mit `Sec-Fetch-Site: same-site` → 403, eigene Oberfläche schreibt weiter).
