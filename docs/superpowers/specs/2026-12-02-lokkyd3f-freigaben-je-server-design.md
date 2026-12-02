# Mobile Hüllen: Kamera, Standort und Mitteilungen je Server freigeben (LLH-2207, HUEL-03)

Zunder: https://zunder.rubeen.dev/#/aufgabe/lokkyd3f4sbkvjmcmxacuhnt

Herkunft: Security-Review 29.11.2026 (LLH-2165), Befund HUEL-03, Teil von LLH-2172. Variante am
02.12.2026 mit Ruben abgestimmt (Scope-Map Punkt 2, „Hybrid“: „passt“). HUEL-02 (iOS-Push) läuft
als eigener PR davor.

## Absicht

Die Hüllen geben Seitenrechte heute je **App**: Android reicht Kamera (`getUserMedia`) und
Standort jeder Seite des aktiven Servers durch, sobald die App das Systemrecht hat (Kamera
entsteht schon beim QR-Scan im Onboarding); iOS liefert den Standort über die Brücke nach dem
app-weiten „Beim Verwenden“ und gibt mit `push_register` Geräte-Token und Schlüssel ohne Geste
heraus. Ein später hinzugefügter Server liest so still Kamera (Android) und Standort, im Browser
fragte jede Origin einzeln. ADR-0093 („Die Apps stehen beim Standort dem Browser gleich“) stimmt
bei mehreren Servern nicht. Mehrere Server sind der dokumentierte Normalfall (ELW und Hub,
typisch 1 bis 3).

## Ziele

- Jeder Server braucht je Recht eine eigene Freigabe, bevor eine seiner Seiten Kamera
  (Android), Standort (iOS und Android) oder die Push-Anmeldung (iOS) bekommt.
- **Hybrid:** Solange die Serverliste genau einen Eintrag hat, gilt dieser als freigegeben; die
  Freigabe wird dabei am Eintrag festgehalten, damit sie bleibt, wenn ein zweiter Server
  dazukommt. Jeder weitere Server fragt beim ersten Bedarf einmal je Recht.
- Die Entscheidung (erlaubt oder abgelehnt) liegt am Serverlisten-Eintrag und verschwindet mit
  ihm.
- Die Regel steht einmal als gemeinsame Fälle für iOS- und Android-Kern.

## Nicht-Ziele

- iOS-Kamera: Die Hülle hat keinen `requestMediaCapturePermission`-Delegate, WebKit fragt schon
  je Origin. Bleibt so.
- Der native QR-Scanner im Onboarding ist kein Seitenzugriff und bleibt unberührt.
- Android-Push: Es gibt dort keinen Brückenbefehl, der Schlüssel ohne Geste herausgibt; nicht
  Teil dieser Änderung.

## Anti-Ziele

- Die Hülle mit einem Server darf keinen zusätzlichen Dialog zeigen.
- Der stille Push-Abgleich (`frontend/src/alarm/iosPush.ts`, `abgleichen()`) darf für bestehende
  Anmeldungen nicht abbrechen.

## Ansätze

1. **Hybrid: einziger Server gilt als freigegeben, jeder weitere fragt einmal** (gewählt).
   Keine Reibung im Normalfall, Akzeptanz erfüllt (zweiter Server bekommt nichts ohne eigene
   Zustimmung).
2. Immer je Server fragen: schließt die Lücke ebenso, bringt aber jedem Ein-Server-Nutzer einen
   Dialog mehr. Verworfen.
3. Nur dokumentieren (ADR-0093 nachschärfen): billig, lässt die Lücke offen. Verworfen.

## Entwurf

### Kern (reine Regel, beide Plattformen)

- Rechte: `kamera`, `standort`, `mitteilungen`. Zustand je Eintrag und Recht: `erlaubt`,
  `abgelehnt` oder offen.
- Entscheidung `freigabe(recht, eintrag, anzahlServer)`:
  - Eintrag hat `erlaubt` → erlaubt; `abgelehnt` → abgelehnt;
  - offen und `anzahlServer == 1` → erlaubt **und festhalten**;
  - offen und `anzahlServer > 1` → fragen.
- Das Systemrecht der App kommt **nach** der Serverfreigabe: erst „darf dieser Server?“, dann
  wie heute die Systemabfrage, falls die App das Recht noch nicht hat.
- Gemeinsame Fälle: neue Datei `src-tauri/faelle/freigaben.json` mit
  `{beschreibung, anzahl_server, zustand, recht, erwartet}`. Nur iOS und Android lesen sie;
  Ausnahme in `scripts/bereiche.sh` (wie `helfer.json`) samt Fall in `bereiche.test.sh` und
  Eintrag in `src-tauri/AGENTS.md`.

### Speicher

- iOS `ServerEintrag` (`ios/LifelineKern/Sources/LifelineKern/Serverliste.swift`) und Android
  `ServerEintrag` (`Serverablage.kt`/`Serverliste.kt`) bekommen `freigaben: [Recht: Zustand]`,
  beim Lesen alter Dateien leer (iOS: eigenes `init(from:)` mit `decodeIfPresent`; Android:
  Vorgabewert, Downgrade-Folge `server.defekt.json` hinnehmen und in `android/AGENTS.md` nennen).
- **Übergang beim Update:** Hat die Liste einen Eintrag, greift die Regel von selbst. Hat sie
  mehrere, sind Kamera und Standort zunächst offen (jeder Server fragt einmal); auf iOS zählen
  Einträge mit vorhandener Push-Kennung in `push.json` als `mitteilungen: erlaubt`, damit der
  stille Abgleich weiterläuft.

### Abfrage

- Android: in `HuellenChromeClient.onPermissionRequest` und `onGeolocationPermissionsShowPrompt`
  vor dem Systemrecht die Kernregel; bei „fragen“ nativer Dialog im Muster `zeigeSeitendialog`
  (`Seitendialog.Art.Rueckfrage`), danach `Serverliste.setze(id, recht, zustand)` und speichern.
  Die vorhandene Prüfung „Server inzwischen gewechselt?“ im Rückruf bleibt.
- iOS: `Huellendienste` um Freigabe lesen/anfragen erweitern; `isStandortErlaubt` (Standort
  aktuell und beobachten) und `.pushRegister` fragen die Kernregel; Dialog als
  `confirmationDialog` wie `wechselRueckfrage` (`RootView.swift`).
- Text des Dialogs: Titel „<Servername>“, Frage „Standort nutzen?“ / „Kamera nutzen?“ /
  „Mitteilungen senden?“, Knöpfe „Erlauben“ und „Nicht erlauben“. Kein Erklärsatz
  (Projektregel UI-Text).
- Zurücksetzen: In der Serverliste je Eintrag eine Aktion „Freigaben zurücksetzen“ (setzt alle
  Rechte auf offen). Entfernen des Servers löscht sie ohnehin.

### Doku und Regel

- **ADR-0129** (neu, reserviert): „Die Apps geben Kamera, Standort und Mitteilungen je Server
  frei“; nimmt Bezug auf ADR-0093 (akzeptiert, Status nach `docs/architektur/AGENTS.md`
  behandeln, z. B. „ersetzt durch“ nur, wenn die Regeln das erlauben).
- `ios/AGENTS.md`, `android/AGENTS.md`, `docs/betrieb/ios-app.md`, `docs/betrieb/android-app.md`
  (~Z. 390 „fragt nicht erneut“ wird falsch), `docs/anwender/kapitel/einsatz-oberflaeche.md`
  (~Z. 308, falls dort beschrieben).

## Prüfung

- Kern-Tests in `LifelineKern` (`swift test`, CI-Container) und `android/kern` (JVM) über die
  gemeinsamen Fälle; `BrueckenbefehlTests` (Attrappe) für Standort/Push mit zwei Servern;
  `SeitenzugriffeTest` (Robolectric) für Android.
- Bilder: Dialog auf iOS-Simulator und Android-Emulator (Rubens Mac oder CI-Bildlauf).

## Dem Bau überlassen

- Namen der Typen und Funktionen, genaue Ablage der Fälle, Ort der Aktion „Freigaben
  zurücksetzen“ in der Serverliste.
