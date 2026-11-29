# Helfer-App: Auftrag annehmen, ablehnen, erledigt melden — Design

Zunder: https://zunder.rubeen.dev/#/aufgabe/fxopkzabfyoi8yysiu45o17o (LLH-2154)
Stand: 27.11.2026, abgestimmt mit Ruben im Projekt-Thread (Antworten 1–5 vom 27.11., 16:25).
Vorgänger: Stufe 2 (LLH-2111, `2026-11-25-c19brpvf-helfer-pager-design.md`), die „Ausgeführt
melden, Rückmeldungen, Status (FMS) aus der Helfer-App“ ausgeklammert hatte.

## Ziel

Ein Helfer mit der Helfer-App (iOS, Android) soll einen Auftrag nicht nur quittieren, sondern
annehmen oder ablehnen und am Ende erledigt melden, damit die Leitung sieht, dass er wieder frei
ist. Der Status seiner Einheit, seines Fahrzeugs oder seiner Person folgt dem Auftrag. Die App
zeigt alle Angaben des Auftrags. **Leitlinie (Ruben): Einfachheit für den Helfer am Smartphone
geht immer vor.**

## Entscheidungen (Ruben, 27.11.2026)

| # | Frage | Entscheidung |
|---|---|---|
| 1 | Annehmen schließt die Quittung ein? | Ja, ein Tipp. |
| 2 | Einheit mit Fahrzeugen | Die Fahrzeuge übernehmen den Status; so gebaut, dass es sich wieder zurückbauen lässt. |
| 3 | Person als Empfänger | Solange die Person auf Streife ist (Auftrag angenommen), ist sie „im Einsatz“. |
| 4 | „Frei“ ohne Auftrag | Offen (Ruben unsicher) → nicht in diesem Schnitt, Folgeaufgabe. |
| 5 | Je Empfänger | Ja: Annehmen, Ablehnen, Erledigt je Empfängerzeile. |

## Ablauf in der App

Je Auftrag steht nur der nächste Schritt als großer Knopf, keine erklärenden Texte.

| Eigene Zeile | Knöpfe | Server |
|---|---|---|
| neu | **Annehmen** · Ablehnen | Annehmen: Quittung (falls offen) + `angenommen_at`; erste Annahme setzt den Auftrag auf „in Bearbeitung“; Status „gebunden“ |
| angenommen | **Erledigt** | `erledigt_at`; Status „frei“; letzte offene Zeile → Auftrag erledigt |
| abgelehnt | — (Stand) | — |
| erledigt | — (Stand) | — |
| Auftrag aufgehoben / von der Leitung erledigt | — (Stand) | — |

- **Ablehnen:** Rückfrage mit optionalem Feld „Grund“ (≤ 500 Zeichen), Knöpfe „Ablehnen“ und
  „Abbrechen“. Setzt Quittung (falls offen) und `abgelehnt_at`. Kein Statuswechsel. Die Leitung
  bekommt die Benachrichtigung „Auftrag abgelehnt“ (Ersteller des Auftrags) und einen
  ETB-Eintrag (Meldung, „Auftrag #n abgelehnt von <Empfänger>: <Grund>“).
- **Erledigt:** Rückfrage mit optionalem Feld „Rückmeldung“, Knöpfe „Erledigt“ und
  „Abbrechen“. Leer schreibt der Server „Erledigt“ als Text.
- **Ohne Netz:** nichts wird vorgemerkt (ADR-0111). Die Knöpfe sind wie bisher „Übernommen“
  nur während eines laufenden Schritts gesperrt; scheitert ein Schritt, steht „Bitte über Funk
  bestätigen“ an der Zeile, ein 422 nennt den Text des Servers und lädt die Liste neu.
- **Umkehr:** In diesem Schnitt kein „Rückgängig“ in der App. Einen Fehlgriff klärt die Leitung
  über Funk; sie kann den Status über die vorhandene Rücknahme bzw. von Hand korrigieren.

## Mehrere Empfänger (Entscheidung 5)

Die Zeilenachse liegt an `auftrag_empfaenger` (wie die Quittung). Die Auftragsachse
(`kommunikation_status.vollzug_status`) folgt daraus:

- erste angenommene Zeile, Auftrag noch `offen` → `in_arbeit` (vorhandener Weg `set_in_arbeit`).
- eine Zeile erledigt, und keine andere Zeile ist noch angenommen und nicht erledigt, und keine
  ist mehr neu → Auftrag `vollzogen` über `melde_vollzug` (ETB-Meldung, Benachrichtigung
  „erledigt“ wie heute). Die Vollzugsmeldung ist die Rückmeldung der letzten Zeile, bei mehreren
  erledigten Zeilen mit Präfix je Empfänger.
- Eine erledigte Zeile, nach der noch andere offen sind, schreibt nur eine ETB-Meldung
  „Teil erledigt: <Empfänger> – <Rückmeldung>“.
- Abgelehnte Zeilen zählen für den Abschluss nicht. Sind alle Zeilen abgelehnt, bleibt der
  Auftrag offen; die Leitung vergibt neu oder hebt auf.
- Meldet die Leitung (Web) den Vollzug für den ganzen Auftrag, bleiben die Zeilen, wie sie sind;
  die App zeigt dann den Auftragsstand „erledigt“ und keinen Knopf mehr.
- Ein aufgehobener oder vollzogener Auftrag nimmt keinen Zeilenschritt mehr an (422), geprüft in
  der schreibenden Anweisung selbst (Muster LLH-1681).

## Status folgt dem Auftrag (Entscheidungen 2 und 3)

Welcher Status sich ändert, bestimmt die Art der Empfängerzeile, nicht die Kopplung:

| Zeile an | Annehmen | Erledigt |
|---|---|---|
| Fahrzeug | Katalogeintrag FMS 3 am Fahrzeug | FMS 1 am Fahrzeug |
| Einheit ohne Fahrzeuge | Handstatus FMS 3 | Handstatus FMS 1 |
| Einheit mit Fahrzeugen | alle aktiven Fahrzeuge der Einheit FMS 3 | alle FMS 1 |
| Person | Personalstatus „gebunden“: Eintrag „im Einsatz“, sonst der letzte gebundene nach Sortierung | erster „verfügbar“ nach Sortierung |

- FMS-Einträge über `fahrzeug_status.fms_anker`. Fehlt der Eintrag (Katalog der Organisation
  umgebaut), bleibt der Status unverändert und der Auftragsschritt gilt trotzdem.
- Ein Ziel, das den Status schon hat, wird nicht angefasst (kein leerer Zeitachseneintrag).
- Der Wechsel geht über die vorhandenen Statuswege (Zeitachse der Kraft, „Status seit“,
  Benachrichtigung „wieder verfügbar“, Live-Ereignis), mit dem Konto der Helfer-Kopplung als
  setzende Person; damit greift auch die Rücknahme durch dieselbe Person nicht ungewollt,
  weil die App keinen Rückgängig-Knopf hat.
- **Rückbau (Entscheidung 2):** Die ganze Statuskopplung liegt in einem Modul
  `src/helfer/status_folgt.rs` mit genau zwei Aufrufen (Annehmen, Erledigt). Wer sie zurückbaut,
  entfernt Modul und Aufrufe; die Auftragsschritte bleiben.

## Alle Auftragsdaten in der App

`HelperTask` bekommt das Befehlsschema: `situation` (Lage), `intent` (Absicht), `route` (Weg),
`time` (Zeit), `means` (Mittel), `communication` (Verbindung), `safety` (Sicherheit), dazu
`execution` (Auftragsstand: `open`, `in_progress`, `done`, `accepted` = abgenommen) und je eigener
Zeile `accepted_at`, `declined_at`, `decline_reason`, `done_at`. Die Detailseite zeigt in fester
Reihenfolge, leere Felder fehlen: Auftrag, Lage, Absicht, Ort, Weg, Zeit, Mittel, Verbindung,
Sicherheit, Frist, erteilt, Nummer, Priorität. Einen Kartensprung zum Ort hatte die App bisher
nicht; er ist nicht Teil dieses Schnitts. Die Liste bleibt knapp (Nummer, Text, Ort, Priorität,
Frist, eigener Stand) und ordnet: neu, dann angenommen oder nur quittiert, dann die übrigen, dann
aufgehoben, je neueste zuerst (gemeinsame Fälle `ordnung`).

## Schnittstelle (Helfer-Sitzung)

Neben `…/acknowledge` (bleibt für ältere App-Stände):

- `POST /api/devices/me/tasks/{aid}/recipients/{empf}/accept` → `HelperTask`
- `POST /api/devices/me/tasks/{aid}/recipients/{empf}/decline` Body `{ "reason": string? }`
  (≤ 500 Zeichen, getrimmt, leer = ohne Grund)
- `POST /api/devices/me/tasks/{aid}/recipients/{empf}/complete` Body `{ "report": string? }`
  (≤ 2.000 Zeichen, getrimmt, leer = „Erledigt“)

`decline` und `done` verlangen einen JSON-Body (`{}` genügt), `accept` keinen. Die Antwort ist
immer der `HelperTask` mit dem neuen Stand.

Wie `acknowledge`: 403 `not_confirmed` vor der Bestätigung, 404 für eine fremde Zeile, 422 für
einen aufgehobenen oder vollzogenen Auftrag und für einen Schritt aus dem falschen Zustand
(Annehmen nach Ablehnen, Erledigt ohne Annahme). Wiederholung desselben Schritts ist idempotent
(200, gleicher Stand), damit ein Doppeltipp oder eine wiederholte Anfrage nichts verdoppelt.

## Leitung (Web)

`EmpfaengerQuittung` an Auftragskarte und Detail zeigt je Empfänger den Zeilenstand: quittiert,
angenommen, abgelehnt (mit Grund), erledigt, mit Zeit. Die Auftragsanzeige liefert dafür die
neuen Spalten je Empfänger. Neue Benachrichtigungsart `auftrag_abgelehnt` (Stufe hinweis) an den
Ersteller. Die Web-Einheitenansicht bleibt beim heutigen Ablauf.

## Datenmodell

Migration (nächste freie Nummer, additiv per `ADD COLUMN` an `auftrag_empfaenger`):
`angenommen_at`, `angenommen_von_id`, `abgelehnt_at`, `abgelehnt_von_id`, `ablehnungsgrund`,
`erledigt_at`, `erledigt_von_id`, `rueckmeldung`. Kein eigener Speicher (ADR-0111: Quittung über
die Empfängerzeile).

## Ansätze

- **Gewählt:** Zeilenachse an `auftrag_empfaenger`, Auftragsachse daraus abgeleitet, Status aus
  der Zeilenart.
- Verworfen: Annehmen/Erledigt direkt auf die Auftragsachse (ein Helfer erledigt für alle
  Empfänger; Entscheidung 5 dagegen).
- Verworfen: Quittung als eigener erster Schritt (drei Tipps bis zur Arbeit; Entscheidung 1).
- Verworfen: Status über die Kopplung statt über die Zeilenart (eine Kopplung mit Einheit und
  Person müsste raten, welcher Status gemeint ist).

## Nicht in diesem Schnitt

- Knopf „Frei“ ohne Auftrag (Entscheidung 4) → Folgeaufgabe.
- Rückgängig in der App, Ablauf in der Web-Einheitenansicht, Status FMS 4 „am Einsatzort“.
- Push-Zustellung (paralleler Thread) bleibt unberührt.

## Prüfung

- Rust: Zeilenschritte (Zustände, Idempotenz, 404/422/403), Ableitung der Auftragsachse mit
  mehreren Empfängern, Statusfolge je Zeilenart samt fehlendem Katalogeintrag, Benachrichtigung
  „abgelehnt“.
- Frontend (Vitest): `EmpfaengerQuittung` zeigt die Zeilenstände.
- iOS (`HelferKernTests`) und Android (`helferkern`, `AuftragSeiteTest`): Dekodieren der neuen
  Felder, Knopf je Zustand, Rückfragen.
- Bilder: Android über Roborazzi (`BilderTest.kt`), Web über den Bildlauf.
