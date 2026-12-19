# LLH-2531 „Teilen → Lifeline Helfer“ für Bilder mit QR-Code — Entwurf

Zunder: https://zunder.rubeen.dev/#/aufgabe/c2pn89lnq30rpjg5i9o11alm
Folge aus LLH-2530 (Entscheidung 6, freigegeben 08.12.2026). Route `entwurf` (E1: auf iOS gibt es
mehr als einen vertretbaren Weg, die App aus der Erweiterung zu erreichen).

## Ziel

Wer den Org-QR oder einen Einsatz-QR als Bild hat (Foto, Bildschirmfoto, Bild aus dem Messenger),
teilt es aus Fotos oder der Screenshot-Vorschau direkt an „Lifeline Helfer“, statt die App zu
öffnen und dort „Bild wählen“ zu tippen. Danach gilt derselbe Weg wie heute.

## Heute

- In der App: „Bild wählen“ an der Seite „Heimat“ und am Einsatz-QR-Scanner (LLH-2530). Kern:
  `qrAusBild` wählt unter den QR-Texten eines Bilds den passenden.
- Von außen: Deeplinks `lifeline-helfer://anmelden?server=…#CODE` und
  `lifeline-helfer://heimat?server=…#CODE` (Weichen `/helfer`, `/helfer-org`) landen in
  `HelferModell.oeffne`, das je Phase entscheidet (`folgeAufOrgLink`: merken, beantragen, nichts,
  Rückfrage; Einsatz-QR: anmelden bzw. Rückfrage „Neue Einladung“).
- Im Teilen-Menü des Systems taucht die App nicht auf.

## Vorschlag

### 1. Kern (beide Plattformen, gemeinsame Fälle)

Neue Funktion `geteiltesBild(texte)` in `helferkern` und `HelferKern`, Ergebnis:

| Ergebnis | Wann |
|---|---|
| `oeffnen(text)` | ein QR-Text ist ein Org-QR oder eine Helfer-Einladung (erster solcher, wie `qrAusBild`) |
| `keinQr` | kein QR-Code im Bild oder Bild nicht lesbar → „Im Bild ist kein QR-Code.“ |
| `keineEinladung` | nur fremde QR-Codes (WLAN, Webseite …) → „Das ist kein QR-Code einer Helfer-Einladung.“ |

Fälle `geteilt` in `src-tauri/faelle/helfer-einrichtung.json`. Keine neuen Texte: beide Meldungen
gibt es schon (`kein_qr_im_bild`, `keine_einladung`).

### 2. Android

- `MainActivity` bekommt einen Intent-Filter `ACTION_SEND` mit `image/*` (genau ein Bild; kein
  `SEND_MULTIPLE`, keine Texte). Im Teilen-Menü steht „Lifeline Helfer“ mit dem App-Symbol.
- `oeffne(intent)` liest bei `ACTION_SEND` das Bild aus `EXTRA_STREAM` mit demselben Leser wie
  „Bild wählen“ (`liesQr` aus `seiten/Bildwahl.kt`, ML Kit, auf dem Handy, nichts gespeichert),
  dann `modell.geteilt(texte)`: `oeffnen` → `oeffne(link)` wie ein Deeplink, sonst die Meldung auf
  der Seite, auf der die App gerade steht. Das Intent gilt einmal (wie heute die Extras).
- Keine neuen Rechte: das teilende Programm gibt das Leserecht für genau dieses Bild mit.

### 3. iOS

- Neue Erweiterung **`HelferTeilen`** (Share Extension, `dev.rubeen.lifeline.helfer.teilen`,
  eingebettet in `LifelineHelfer`), Aktivierung nur bei genau einem Bild
  (`NSExtensionActivationSupportsImageWithMaxCount: 1`). Kleines Blatt im Aussehen der App
  (Kopf mit Marke, Tokens aus `Thema`).
- Im Blatt: Bild laden (`NSItemProvider`, `public.image`), QR-Codes mit Vision lesen (die
  Datenfunktion aus `Bildwahl.swift` zieht nach `Helfer/Gemeinsam`), `geteiltesBild`:
  - `oeffnen`: zeigt, was erkannt ist („Zugang der Organisation“ bzw. „Einladung zum Einsatz“
    mit der Adresse in Mono), legt den QR-Text zur Übergabe ab (Punkt 4) und bietet
    **„In Lifeline Helfer öffnen“**.
  - `keinQr`, `keineEinladung`: die Meldung und „Schließen“; die App öffnet nicht.
- Die App holt eine abgelegte Übergabe ab, sobald sie aktiv wird oder `lifeline-helfer://geteilt`
  bekommt, löscht sie und geht damit in `oeffne` wie ein Deeplink.
- Die Erweiterung hat kein Netz, keine Ortung, keine Kamera; eigene `PrivacyInfo.xcprivacy`.

**Weggabelung: wie kommt man vom Blatt in die App?** iOS erlaubt einer Share Extension offiziell
nicht, ihre App zu öffnen.

- **a) Nur Übergabe:** Das Blatt legt ab und schließt mit „Fertig“; man wechselt selbst in die
  App, die die Übergabe dann übernimmt. Offizieller Weg, aber ein Schritt mehr, und das Blatt
  dürfte nicht erklären, was zu tun ist (Regel „UI-Texte erklären nie Bedienung“).
- **b) Übergabe plus Knopf (Empfehlung):** wie a), dazu öffnet „In Lifeline Helfer öffnen“ die App
  über die Responder-Kette (`UIApplication.open` aus der Kette, nur auf Tippen). Gängig, aber
  inoffiziell: Apple kann es in der Prüfung ablehnen, und es brach zeitweise (Xcode 26.0, behoben
  mit 26.1). Scheitert das Öffnen, bleibt die Übergabe liegen, und das Blatt zeigt „Lifeline Helfer
  konnte nicht geöffnet werden.“ Lehnt Apple ab, fällt der Knopf weg, und es bleibt a).
- **c) Keine Erweiterung auf iOS:** nur Android teilt. iOS hat „Bild wählen“ und erkennt
  QR-Codes in Fotos selbst (Live Text → Weiche → „In Lifeline Helfer öffnen“), das aber nur, wenn
  der Browser den Server erreicht und seinem Zertifikat traut (am ELW oft nicht).

### 4. Übergabe (nur iOS)

- Abgelegt wird nur der QR-Text, nie das Bild, im Schlüsselbund der Gruppe
  (`LifelineSchluesselbundGruppe`, eigener Dienst `dev.rubeen.lifeline.helfer.geteilt`,
  `AfterFirstUnlockThisDeviceOnly`), mit Zeitpunkt. Nicht in `UserDefaults` der App Group: der
  Code ist ein Zugang, und `UserDefaults` landen in der Gerätesicherung.
- Gültig **10 Minuten**, einmal: die App löscht beim Abholen, eine ältere Übergabe verwirft sie
  ohne Meldung. Eine neue Übergabe ersetzt die alte. Frist im Kern (`HelferKern`, Test).

### 5. Signatur, Store, CI

- `-allowProvisioningUpdates` legt App-ID und Profil der neuen Erweiterung an, wie bei
  `…aktivitaet` und `…dienst`; die Vorprüfung in `ios-helfer.yml` fragt `…teilen` mit ab. Die
  Schlüsselbundgruppe hängt an der App Group, die die App schon hat.
- Store: keine neuen Daten, Datenschutzangaben bleiben.

### 6. Doku und Regeln

- `docs/anwender/kapitel/helfer-anmelden.md`: Einrichtung und Einsatz-Weg nennen „Teilen →
  Lifeline Helfer“ neben „Bild wählen“.
- `docs/betrieb/helfer-app.md`: Erweiterung und Übergabe.
- **ADR-0187** „Die Helfer-App nimmt geteilte Bilder mit QR-Code an“ (Weg je Plattform, Übergabe
  im Schlüsselbund, Öffnen über die Responder-Kette als zurücknehmbarer Zusatz).
- `ios/Helfer/AGENTS.md`, `android/helfer/AGENTS.md`: je eine Regel (was die Erweiterung darf, wie
  die Übergabe lebt; Android: nur `ACTION_SEND` mit einem Bild).

## Tests und Bilder

- Kern: Fälle `geteilt` in Kotlin und Swift (Swift unter Linux per Docker), Frist der Übergabe in
  Swift.
- Android (Robolectric): `MainActivity` mit `ACTION_SEND`, der Leser per Naht ersetzt (ML Kit läuft
  unter Robolectric nicht): Org-QR → Antrag, Einsatz-QR während Anmeldung → Rückfrage, kein QR →
  Meldung, Neubau der Activity wertet nicht erneut aus.
- iOS: Modelltest (Übergabe abholen, verfallen, ersetzen); die Erweiterung baut in der CI
  (`ios-pruefung.yml`), Ausprobieren auf einem echten Gerät per TestFlight-Label.
- Bilder: Android-Seiten nach dem Teilen (Roborazzi, hell/dunkel); das iOS-Blatt aus dem
  Simulator auf Rubens Mac, wenn erreichbar, sonst aus einer Vorschau-Ansicht im UI-Test.

## Nicht in diesem Schritt

- Links oder Text teilen (ein Link öffnet ohnehin die Weiche), mehrere Bilder, PDF.
- Code aus der Zwischenablage (offen aus LLH-2530).
