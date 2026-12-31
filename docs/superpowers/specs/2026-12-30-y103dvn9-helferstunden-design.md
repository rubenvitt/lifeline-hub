# LLH-2115 Helferstunden nach dem Einsatz zurückbuchen: Entwurf

Stand 30.12.2026, freigegeben am 30.12.2026 (Ziel über die iuk-suite, Pausen zählen mit, Beginn ab
Alarmierung, Teil 1 zuerst; die übrigen Entscheidungen ohne Änderung). Unter LLH-1191
(Schnittstellen-Ausbau), abgespalten aus LLH-1194.

## Absicht

Nach einem Einsatz trägt heute jemand die Stunden jeder Helferin und jedes Helfers von Hand in
HiOrg-Server nach, obwohl Lifeline Hub die Zeiten schon kennt (Kräfte-Zeitachse: Alarmierung,
Eintreffen, Ablösung, Entlassung). Künftig legt Lifeline nach dem Abschluss eine Stundenliste vor.
Ein Mensch prüft sie, wählt Zeilen ab und gibt frei. Danach landen die Stunden mit Anlass in
HiOrg. Ein zweiter Versuch bucht nichts doppelt.

## Was die HiOrg-API heute kann (geprüft 30.12.2026)

Quelle: OpenAPI-Spec „HiOrg-Server API (v1)“ in https://api.hiorg-server.de/ und
https://api.hiorg-server.de/.well-known/openid-configuration. Die Spec hat weder Datum noch Changelog.

- `POST /core/v1/helferstunden` (Scope `helferstunden:add`) ist **weiterhin DRAFT**: „Die API
  befindet sich derzeit noch in der Entwicklung. Daher kann es sein, dass sich die Spezifikation noch
  ändert.“ Die Route besteht (ohne Token 401, nicht 404).
- Der Eintrag hat `von` (Pflicht), `bis`, `stunden` und `anfahrt_km`. Verweise gehen auf `user`
  (HiOrg-user-ID, 32 Hex-Zeichen), `anlass` und `typ`. Ein Bemerkungsfeld gibt es nicht.
- Anlässe legt man eigens an (`POST /helferstunden/anlass`, DRAFT), ändern geht mit `PATCH` und
  löschen mit `DELETE /helferstunden/{id}`.
- **Keine Idempotenz, keine externe Kennung.** Gegen Doppelbuchung muss die Seite schützen, die
  bucht.
- Anmeldung nur über OAuth mit Authorization Code und Refresh Token, kein Client-Credentials-Zugang.
  Den Client vergibt der HiOrg-Support per Mail (Name, Redirect-URI, Zweck, optional OV-Kürzel).
  Die Helferstunden-Scopes stehen in der Spec, aber nicht in `scopes_supported`.
- `423` heißt: Funktion abgeschaltet oder nicht in der Lizenz. Welche Version nötig ist, steht
  nirgends.
- EFS-API `sethelferstunden`: laut PDF 2.0 von 2017 „noch nicht implementiert!“, seitdem keine
  neuere Fassung. Scheidet aus.
- Die `hiorg_ek_id` der EFS-API (Zahl) passt nicht zum Format der user-ID der Core-API. Das
  Personal aus LLH-1634 hilft beim Buchen also nicht.

**Folge:** Zum Buchen braucht man die HiOrg-user-ID der Person und ein OAuth-Konto mit
`helferstunden:add`. Beides hat heute nur die iuk-suite: Das Helfer-Modul hält je Helfer `quellId`
(die HiOrg-ID) und ein verschlüsseltes Refresh-Token. Lifeline kennt bewusst nur die eigene ID der
Suite (LLH-1194, Entscheidung 2 und Anti-Ziel „HiOrg-Kennung verlässt die Suite nicht“).

## Varianten für das Ziel (Frage 1)

**A — über die iuk-suite (Empfehlung).** Lifeline schickt die freigegebenen Zeilen mit der
Suite-ID an einen neuen Endpunkt im Helfer-Modul. Die Suite übersetzt in die HiOrg-ID, legt je
Einsatz einen Anlass an, bucht und meldet je Zeile zurück: gebucht, nicht buchbar oder Fehler.
- Dafür spricht: Es bleibt bei einer HiOrg-Anbindung mit einer Client-Registrierung. Lifeline sieht
  nie eine HiOrg-ID. OAuth, Tresor und der Kontostatus-Filter sind schon da.
- Dagegen: Arbeit in zwei Repos, und es geht nur für Orgs mit Suite. Das Konto der Suite muss den
  Scope `helferstunden:add` neu bekommen, also einmal neu verbinden, vermutlich mit einem Konto mit
  Schreibrecht für Helferstunden.

**B — direkt aus Lifeline an HiOrg.** Eine eigene OAuth-Anbindung je Org am Adapter-Rahmen.
- Dagegen: Jede Instanz braucht einen eigenen HiOrg-Client mit eigener Redirect-URI, also eine Mail
  an den Support je Betreiber. Lifeline müsste HiOrg-IDs speichern (bricht LLH-1194) und bräuchte
  einen zweiten Personal-Abgleich. Der Rahmen kennt heute nur Abrufe, kein Schreiben nach außen.

**C — vorerst nur eine Liste.** Lifeline erzeugt nach dem Abschluss die geprüfte Stundenliste als
CSV oder Druck, und jemand trägt von Hand nach.
- Dafür spricht: sofort nutzbar und unabhängig vom DRAFT. Die Server-Rechnung braucht es für A
  ohnehin, die Liste wäre also kein Wegwerfteil.
- Dagegen: Doppelte Eingabe bleibt, nur leichter.

Mein Vorschlag ist A, gebaut so, dass C als erster Schnitt herausfällt (siehe Schnitt).

## Rechenregeln (Lifeline, Server)

Der Server bildet die Perioden schon (`lifeline-einsatz::zeitachse::perioden`). Neu ist nur die
Stundenliste daraus, in Rust statt im Client. Sie ersetzt aber nicht die Rechnung des Einsatzberichts
(`helferMinuten`), damit dort nichts wackelt. Ein Test hält fest, dass beide auf dieselbe Summe
kommen.

- **Je Periode eine Zeile** (von/bis), nicht eine Summe je Person. HiOrg will `von`/`bis`, und eine
  Person mit Ablösung und Rückkehr hat zwei echte Dienste.
- **Beginn (Frage 3):** Anfang der Periode, also die Alarmierung, sonst das Eintreffen, wie in
  Zeitachse und Einsatzbericht. Alternative: erst ab Eintreffen (ohne Anfahrt).
- **Pausen (Frage 2):** zählen mit, denn „Pause ist kein Ausfall“ (LLH-2372) und die Kraft bleibt im
  Einsatz. Alternative: Pausen abziehen. Dann würde eine Periode in Teile zerfallen, weil HiOrg nur
  von/bis kennt.
- **Offene Perioden:** enden am Abschlusszeitpunkt, wie im Einsatzbericht. Die Zeile trägt die Marke
  „bis Abschluss“.
- **Spontankräfte und Personen ohne Kennung** (ohne `personal_id` oder ohne `stammdaten_kennung` der
  gewählten Herkunft): Die Vorschau zeigt sie als „nicht zuordenbar“ mit Zahl und Namen, nur
  Lesen. Sie gehen nicht hinaus.
- Stornierte Personen und gestrichene Ereignisse zählen nicht, wie heute.
- Sekunden genau senden. HiOrg rundet nach seiner eigenen Einstellung (`rundung_minuten`).

## Ablauf in Lifeline

1. Erst **nach dem Abschluss** steht im Einsatzabschluss der Abschnitt „Helferstunden“ mit dem Knopf
   „Stunden prüfen“. Vorher gibt es ihn nicht.
2. Die Vorschau zeigt je Person die Perioden mit Beginn, Ende und Dauer, eine Summe, die Marken
   „bis Abschluss“ und „nicht zuordenbar“, dazu den Anlass (vorbelegt mit dem Einsatznamen und
   änderbar). Jede Zeile lässt sich abwählen.
3. „Freigeben und buchen“ schickt nur die gewählten Zeilen. Danach steht der Stand je Zeile da:
   gebucht, nicht buchbar (mit Grund der Suite, z. B. „nicht aus HiOrg“) oder Fehler (dann erneut
   versuchen).
4. **Nichts doppelt:** Jede Zeile hat einen festen Schlüssel aus Instanz, Einsatz, Person und dem
   Ereignis, mit dem die Periode beginnt. Gebuchte Schlüssel gehen nie wieder hinaus, ein zweiter
   Lauf schickt nur offene und fehlgeschlagene Zeilen.
5. **Nach dem Wiederöffnen** (binnen 24 h) kann sich eine gebuchte Periode ändern. Dann markiert die
   Vorschau sie als „abweichend von der Buchung“ und bucht sie nicht neu. Korrigieren in HiOrg
   (PATCH/DELETE) ist eine Folgeaufgabe.

Recht (meine Entscheidung): wer den Einsatz abschließen darf **und** die Stammdaten der Org
verwalten darf. Am gekoppelten ELW gibt es das nicht (409), gebucht wird am Hub, wie bei den
Adaptern.

## Vertrag Lifeline → Suite (neutral, ohne „iuk“/„HiOrg“ im Lifeline-Code)

`docs/schnittstellen/helferstunden-rueckmeldung.md`. Es ist keine neue Adapterart, sondern ein
zweiter Platz am vorhandenen `stammdaten_abruf`-Adapter: „Adresse für Helferstunden“ (optional)
mit demselben Zugangsschlüssel. Die Herkunft dieses Adapters bestimmt, welche Personen buchbar sind.

```
POST <adresse>        Authorization: Bearer <schlüssel>
{ "anlass": { "schluessel": "<instanz>:<einsatz>", "text": "…", "beginn": "…", "ende": "…" },
  "eintraege": [ { "schluessel": "<instanz>:<einsatz>:<person>:<ereignis>",
                   "kennung": "<suite-helfer-id>", "von": "RFC 3339", "bis": "RFC 3339" } ] }
200 { "eintraege": [ { "schluessel": "…", "stand": "gebucht" | "schon_gebucht" | "nicht_buchbar" | "fehler",
                       "grund": "…"? } ] }
```

Höchstens 200 Einträge je Anfrage. Lifeline teilt größere Listen auf.

## iuk-suite (eigene IDA-Aufgabe)

- Endpunkt `POST …/api/helferstunden` im Helfer-Modul, derselbe Zugang wie für den Stammdaten-Abruf.
  Der Zugang braucht dafür einen eigenen Haken „darf Stunden buchen“.
- `HIORG_SCOPE` um `helferstunden:add` erweitern. Fehlt der Scope am Token, ist jede Zeile
  `nicht_buchbar` mit Grund „HiOrg neu verbinden“. `423` ergibt „in der HiOrg-Lizenz nicht
  enthalten“.
- Tabelle `helferstunden_buchung` (Schlüssel eindeutig, HiOrg-ID des Eintrags, Stand, Zeitpunkte):
  Ein bekannter Schlüssel liefert `schon_gebucht`. Damit eine verlorene Antwort nicht doppelt bucht,
  liest die Suite vor dem POST `GET /helferstunden?filter[von]=…` für die Person und sucht dasselbe
  von/bis.
- Je Lifeline-Anlass legt die Suite einmal einen HiOrg-Anlass an und merkt sich dessen ID.
- Nur Helfer mit `herkunft = hiorg` sind buchbar. Demo- und Datei-Helfer sind `nicht_buchbar`.

## Datenschutz

- **Wer verarbeitet:** Verantwortlich bleibt die Organisation. Lifeline (gehostet) und HiOrg sind ihre
  Auftragsverarbeiter, die Suite ist ihr eigenes System. Die Daten gehen also innerhalb desselben
  Verantwortlichen in sein Personalsystem, für einen Zweck, den es dort schon gibt
  (Helferstundennachweis). Eine neue Übermittlung an Dritte entsteht nicht.
- **Datensparsam:** Hinaus gehen nur die Suite-ID, von, bis und der Anlass-Text. Funktion, Einheit,
  Ort, Lage, Patienten und Namen gehen nicht hinaus. Der Anlass-Text ist frei änderbar, falls der
  Einsatzname etwas preisgibt.
- **Nie still:** Nichts geht ohne Freigabe durch einen Menschen hinaus (wie G1 in LLH-1194).
- **Speicher:** Lifeline hält je Zeile Schlüssel, Stand, Zeitpunkt und `benutzer` der Freigabe, ohne
  Namen. Die Zeilen fallen mit dem Einsatz unter die vorhandene Aufbewahrung (Schwärzen und Löschen).
  Nach dem Schwärzen gibt es keine Vorschau mehr. Das Protokoll läuft über `tracing` mit Zählungen,
  ohne Namen.
- **DSFA:** Ich halte keine eigene für nötig: kein neuer Zweck, kein neuer Empfänger, keine sensiblen
  Daten. Nötig sind ein Eintrag im Verarbeitungsverzeichnis-Muster der Doku und ein Absatz in
  `docs/anwender/kapitel/einsatzabschluss.md` und `anbindungen.md`.
- **DRAFT-Risiko:** Ändert HiOrg die Spec, bricht nur die Suite. Lifeline merkt es an `fehler` und
  verliert nichts, weil die Zeilen offen bleiben und wiederholbar sind.

## Schnitt

1. **Lifeline, Teil 1:** Server-Rechnung der Stundenliste, Route `GET /api/incidents/{id}/volunteer-hours`
   (Vorschau), Abschnitt im Einsatzabschluss mit Vorschau und **CSV-Export**. Das ist Variante C und
   für sich nützlich. Keine Migration.
2. **Suite (IDA):** Scope, Endpunkt, Buchungstabelle, Haken am Zugang.
3. **Lifeline, Teil 2:** zweiter Platz am Adapter, Tabelle `helferstunden_buchung` (Migration ab
   0509, gegen alpha prüfen), „Freigeben und buchen“, Stand je Zeile, Doku.

Folgen (nicht jetzt): Korrektur gebuchter Zeilen nach dem Wiederöffnen, Anfahrt-km, Typ/Art aus
den HiOrg-Einstellungen wählen.

## Vor dem ersten echten Lauf (bei Ruben)

- Hat die Bereitschaft bei HiOrg API-Zugang mit Helferstunden (Lizenz, kein 423)?
- Ist der HiOrg-Client der Suite registriert und verbunden? Darf das Konto Helferstunden für andere
  anlegen?
