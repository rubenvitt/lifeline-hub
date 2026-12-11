# Helfer-Alarm in den Apps: iOS und Android (LLH-2568, LLH-2569)

Zunder: https://zunder.rubeen.dev/#/aufgabe/bib3khe49hamzgsx6g3fs3bd (iOS),
https://zunder.rubeen.dev/#/aufgabe/m9r8bxyubhiywgcvt8xvsao9 (Android)

Baut auf dem freigegebenen Entwurf `2026-12-10-wqcwxcnp-helfer-alarmierung-design.md` (LLH-2379),
ADR-0176 und dem Server aus LLH-2566 auf. Dieses Dokument hält fest, was die Apps tun, und die
Entscheidungen vom Halt am 10.12.2026 (Scope-Map an LLH-2569, von Ruben freigegeben).

## Absicht

Ein freigeschaltetes Handy klingelt, wenn die Einsatzleitung seine Gruppe alarmiert, auch bei
geschlossener App. Die helfende Person antwortet mit einem Tipp, und „Komme“ meldet sie gleich am
Einsatz an. iOS und Android verhalten sich gleich und zeigen dieselben Texte.

## Ziele

- Schalter „Alarmierung empfangen“ (Vorgabe aus) auf beiden Plattformen.
- Alarm kommt an: iOS über das Relais (Push am Gerät), Android über den Gerätestrom
  `GET /api/helper-devices/me/live` im bestehenden Vordergrund-Dienst.
- Alarmseite mit „Komme“, „Komme in X min“ (5, 10, 15, 30), „Komme nicht“.
- Zustellnachweis (`…/delivered`) auf beiden Plattformen, Probealarm an mich.
- Logik im Kern (`HelferKern`, `helferkern`) mit gemeinsamen Fällen in
  `src-tauri/faelle/helfer-alarm.json`.

## Nicht-Ziele

- Keine Serveränderung. Unter Android fällt `gesehen_at` mit dem Empfang zusammen, weil der Dienst
  den Alarm abrufen muss, um ihn anzuzeigen; die Hub-Übersicht (LLH-2567) zeigt „gesehen“ nicht.
- Keine Critical Alerts (LLH-2158), kein Recht `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`.
- Keine Anwenderdoku (LLH-2570).
- Kein Schalter im Menü: das Menü von Zuhause bleibt bei vier Einträgen.

## Anti-Ziele

- Die App zeigt „Alarmierung an“, obwohl nichts ankommen kann (Mitteilungen aus, keine
  Push-Anmeldung, Strom nie verbunden). Dann steht ein Hinweis auf der Karte.
- Ein Alarm oder eine Antwort landet auf der Platte oder im Log.
- „Komme“ beendet still eine Anmeldung an einem anderen Einsatz.

## Rahmen

- ADR-0176: Push für Alarme hängt am Gerät (`helfer_geraet_push`), endet mit Sperre oder
  Entfernen; der iOS-Mitteilungsdienst macht genau einen Netzaufruf (`delivered`) und blockiert
  die Mitteilung nicht; Android nur über den Vordergrund-Dienst, kein FCM; Selbststart nur bei
  eingeschalteter Alarmierung.
- ADR-0153: Geräteschlüssel nur als `Authorization: Bearer` und nur an `api/helper-devices/…`;
  das Profil bleibt auf dem Handy und geht nur mit `join`.
- ADR-0101: die App spricht nur mit ihrer Heimat bzw. dem Server ihrer Kopplung.
- Paritätsprüfungen: beide Kerne prüfen dieselbe Liste der Testzustände und dieselben Texte.

## Ansätze (am Halt entschieden)

- **Gewählt: Vertrag zuerst, dann beide Apps parallel.** Stufe 0 legt im Hauptstrang die
  gemeinsamen Fälle, die Texte und die Testzustände fest. Danach je ein Plan und ein Agent für
  iOS und Android in eigenen Worktrees. Schnell, und die Parität hängt an den Fällen, nicht an
  Absprachen.
- Verworfen: ein gemeinsamer Plan, Aufgaben nacheinander. Regelkonform, etwa doppelt so lange.
- Verworfen: jede Plattform legt ihre Fälle selbst an. Die Paritätstests würden die jeweils
  andere CI rot machen.

## Stufe 0: gemeinsamer Vertrag

### `src-tauri/faelle/helfer-alarm.json` (neue Abschnitte; `nutzlast` bleibt)

- `meldung`: Klartext (wie `nutzlast[].klartext`) → `titel`, `text`, `alarm_id`, `einsatz_id`,
  `probe`, `zustellmelden`. Erinnerung (`w` ≥ 1) setzt „Erinnerung · “ vor den Titel. Probealarm
  (`art: probe`): `probe: true`, `zustellmelden: false`. Unbekannte `art` → keine Meldung (Rückfall).
- `antwort`: Wahl → Body und ob danach angemeldet werden soll. `komme` → `{"response":"coming"}`;
  `komme_in` mit 5/10/15/30 → `{"response":"coming_in","minutes":n}`; `komme_nicht` →
  `{"response":"not_coming"}`. Andere Minuten sind ungültig.
- `anmelden`: Antwort und Kopplung des Geräts (`keine`, `dieser_einsatz`, `anderer_einsatz`) →
  `join` ja/nein und Hinweis. `join` genau bei `coming`/`coming_in` und Kopplung `keine`. Besteht
  schon eine Kopplung an diesem Einsatz (etwa nach dem Wechsel `coming` ↔ `coming_in`), kein
  zweites `join` (der Server würde die Kopplung ersetzen). Gekoppelt an einem anderen Einsatz →
  kein `join`, Hinweis `schon_angemeldet`. Scheiterte ein früheres `join`, gibt es also beim
  nächsten Tipp einen neuen Versuch *(meine Entscheidung nach der Gegenlese)*.
- `antwort_folge`: Status und `grund` der Antwort → `fertig` (204), `weg` (404),
  `beendet` (409 `alarm_ended`), `entzogen` (401), `fehler` (422), `wiederholen` (0, 408, 429, 5xx).
- `join_folge`: 201 → `angemeldet`; 409 `reason: enrollment_closed` → `geschlossen` (die Antwort
  gilt, Hinweis `anmeldung_geschlossen`); 401 → `entzogen`; 0, 408, 429, 5xx → `wiederholen`
  (Hinweis `anmelden_fehlgeschlagen` und Knopf `erneut_anmelden`, keine Wiederholung von selbst);
  sonst `fehler` (gleicher Hinweis).
- `sse`: Rahmen des Gerätestroms → Ereignis. `helfer_alarm` mit `{"alarm_id":n}` → Alarm n,
  `alarm_id` 0 → Probealarm; `helfer_alarm_ende` → Ende n; `heartbeat` und Kommentare → nichts.
- `erinnerung`: offener Alarm ohne Antwort, Sekunden seit `triggered_at` → Stufe (0 unter 120 s,
  1 ab 120 s, 2 ab 300 s, nie mehr). Mit Antwort → keine Erinnerung. Nur Android nutzt das; unter
  iOS schickt der Server die Erinnerung.
- `texte`: alle festen Texte der Alarmierung (unten). Beide Kerne halten sie als Konstanten in
  einem eigenen Objekt (`AlarmAnzeige`) und prüfen die Menge in beiden Richtungen gegen diesen
  Abschnitt, nicht gegen `helfer-einrichtung.json`.

### Texte (Wortlaut)

| Schlüssel | Text |
| --- | --- |
| `karte_titel` | Alarmierung |
| `schalter` | Alarmierung empfangen |
| `erklaerung` | Die Einsatzleitung kann dich über dieses Handy in einen Einsatz rufen. |
| `hinweis_mitteilungen_aus` | Mitteilungen sind aus. So kommt kein Alarm an. |
| `hinweis_kritisch_fehlt` | Bei Stumm oder Fokus klingelt der Alarm noch nicht. Dafür fehlt eine Freigabe von Apple. |
| `hinweis_akku` | Die Akku-Optimierung kann den Empfang beenden. Nimm die App davon aus. |
| `hinweis_vollbild` | Alarme dürfen nicht als Vollbild erscheinen. Du siehst sie nur als Mitteilung. |
| `hinweis_neustart` | Nach einem Neustart kommt ein Alarm erst an, wenn du das Handy einmal entsperrt hast. |
| `hinweis_nicht_verbunden` | Gerade keine Verbindung zur Einrichtung. Alarme kommen an, sobald sie wieder steht. |
| `probealarm` | Probealarm an mich |
| `probealarm_unterwegs` | Probealarm ist unterwegs. |
| `probealarm_warten` | Ein Probealarm geht nur einmal je Minute. |
| `probealarm_titel` | Probealarm |
| `probealarm_text` | So klingt ein Alarm. Antworten musst du nicht. |
| `offener_alarm` | Offener Alarm |
| `komme` | Komme |
| `komme_in` | Komme in … |
| `komme_in_minuten` | Komme in %d min |
| `komme_nicht` | Komme nicht |
| `deine_antwort` | Deine Antwort |
| `alarm_beendet` | Der Alarm ist beendet. |
| `schon_angemeldet` | Antwort gesendet. Du bist noch an einem anderen Einsatz angemeldet. |
| `anmeldung_geschlossen` | Antwort gesendet. Anmelden geht an diesem Einsatz gerade nicht. |
| `angemeldet` | Antwort gesendet. Du bist am Einsatz angemeldet. |
| `sperrbild_titel` | Alarm |
| `sperrbild_ansehen` | Ansehen |
| `rueckfall_text` | Öffnen, um den Alarm zu sehen. |
| `antwort_fehler` | Antwort nicht gesendet. Versuch es noch einmal. |
| `anmelden_fehlgeschlagen` | Antwort gesendet. Anmelden hat nicht geklappt. |
| `erneut_anmelden` | Erneut anmelden |
| `einstellungen_oeffnen` | Einstellungen öffnen |
| `hinweis_push_fehlt` | Anmeldung für Alarme hat nicht geklappt. Schalte die Alarmierung aus und wieder ein. |
| `dienst_bereit` | Alarmierung empfangsbereit |
| `dienst_verbindet` | Verbindung zur Einrichtung wird aufgebaut |

Folgen der Antwort auf der Seite: `fertig` → „Deine Antwort“ zeigt sie; `weg` und `beendet` →
`alarm_beendet`; `fehler` und `wiederholen` → `antwort_fehler`; `entzogen` → der bestehende Weg
„Freischaltung entzogen“ der App (vorhandener Text aus `Anzeige`).

### Testzustände (neu, in beiden Kernen gleich, am Ende der Liste in dieser Reihenfolge)

- `alarmierung`: Zuhause mit Karte „Alarmierung“, Schalter an, ohne Hinweis.
- `alarmierung-hinweis`: Karte mit Schalter an und dem wichtigsten Hinweis der Plattform
  (iOS: Critical Alerts fehlen; Android: Akku-Optimierung).
- `alarm`: Alarmseite eines offenen Alarms ohne Antwort.
- `alarm-beantwortet`: Alarmseite mit Antwort „Komme in 10 min“.

## Beide Apps

- **Nur eigene Handys:** Geteilte Geräte (`Nutzung.geteilt`, ohne Profil) bekommen keine
  Alarmierung. Der Wechsel auf „geteilt“ oder das Löschen des Profils schaltet sie aus (iOS
  `DELETE me/push`, Android Strom zu) *(meine Entscheidung nach der Gegenlese)*.
- **Karte „Alarmierung“** auf Zuhause, nur bei freigeschaltetem Handy mit gespeichertem Profil.
  Darin der Schalter, die Erklärung, Hinweise (von der Plattform entschieden, im Kern) und
  „Probealarm an mich“ (nur bei Schalter an). Der Schalterstand liegt in den einfachen
  Einstellungen der App (kein Geheimnis).
- **Band „Offener Alarm“** auf Zuhause, solange `GET me/alarms` etwas liefert; Tippen öffnet die
  Alarmseite. Die App ruft `GET me/alarms` beim Öffnen, im 30-s-Takt von Zuhause und nach einem
  Push bzw. Ereignis.
- **Alarmseite** über jeder Phase: Stichwort, Ort, Text, Zeit, drei Knöpfe; „Komme in …“ zeigt
  5/10/15/30. Nach einer Antwort steht sie oben als „Deine Antwort“, änderbar, solange der Alarm
  offen ist. Beendet → „Der Alarm ist beendet.“, Knöpfe weg.
- **Ablauf einer Antwort:** `POST …/response`, Folge nach `antwort_folge`; dann, wenn `anmelden`
  ja sagt, `join` mit `alarm_id`, ohne Ziel, Profil vom Handy (Entscheidung „Sofort anmelden“);
  Folge nach `join_folge`, danach wie heute `uebernimmKopplung`/`koppeln`.
  **Ortung:** Die Gegenlese hat gezeigt, dass sich die Ortung nach `join` nicht nachträglich
  einschalten lässt (`ortung_gewuenscht` steht nur beim Anlegen). Deshalb `track: true` genau dann,
  wenn die App das Ortungsrecht schon hat; die Alarmseite fragt es nie ab, damit „Komme“ ein Tipp
  bleibt. Ohne Recht `track: false`; wer dann geortet werden will, meldet sich über „Ich bin
  dabei“ neu an *(meine Entscheidung nach der Gegenlese, statt „Ortung aus, später
  einschaltbar“)*.
- **Probealarm:** `POST me/test-alarm`; 202 → „Probealarm ist unterwegs.“; 429 → „Ein Probealarm
  geht nur einmal je Minute.“ Der Probealarm hat keine Antwort, kein `delivered`, keine Seite mit
  Knöpfen: Tippen zeigt nur Titel und Text des Probealarms.
- **Nichts auf die Platte:** Alarme nur im Speicher.

## iOS (LLH-2569)

- **Geräteschlüssel teilen:** Schlüssel und Heimat-Adresse kommen zusammen in einen Eintrag der
  geteilten Schlüsselbundgruppe (App Group, schon Gruppe beider Ziele, keine Entitlement-Änderung),
  `…AfterFirstUnlockThisDeviceOnly`. Beim Start umziehen: alten Eintrag lesen, in der Gruppe neu
  anlegen, erst dann den alten löschen; nicht lesbar (vor dem ersten Entsperren) → nichts tun. Der
  Code liegt in einer Datei, die nur App und Mitteilungsdienst der Helfer-App einbinden, nicht in
  `ios/Gemeinsam/Schluesselbund.swift` (die nutzt auch die Hülle).
- **Push am Gerät:** eigene Kennung und eigener Schlüssel, getrennt von der Kopplung (andere
  Lebensdauer). Schalter an → Mitteilungsrecht mit `.criticalAlert`, dann
  `PUT /api/helper-devices/me/push` mit `critical_alerts`; neu bei neuem Token und bei geänderter
  Critical-Einstellung. `DELETE` bei Schalter aus, vor einem Heimatwechsel an die alte Heimat und
  nach 401 (dann Kennung und Schlüssel weg).
- **Mitteilungsdienst:** der Kern liest `art: alarm` und `probe` (`meldung`). Bei einem Alarm:
  Zustellmeldung `POST <heimat>/api/helper-devices/me/alarms/{t}/delivered` mit Bearer starten,
  eigene ephemere Sitzung ohne Weiterleitungen, kurzer Timeout, dann **sofort** ausliefern
  (Entscheidung „Sofort zeigen“: ADR-0176 wörtlich). Ob die Meldung ankommt, wenn iOS den Dienst
  danach beendet, wird am Gerät geprüft und im PR berichtet. Kommt sie nicht an, bleibt es in
  diesem Paket dabei: unter iOS fehlt dann `zugestellt`, bis die App geöffnet wird; eine Wartezeit
  wäre eine neue Entscheidung zur ADR (eigene Aufgabe). Kein `delivered` beim Probealarm,
  kein anderer Netzaufruf. Ziel nur die Heimat aus dem Schlüsselbund, nie aus der Nutzlast.
  Pagerton und kritische Stufe wie beim Auftrag. `alarm_id` in `userInfo`.
- **Tippen** auf eine Alarm-Mitteilung öffnet die Alarmseite (ohne Kopplung).
- **Hinweise:** Mitteilungen aus → `hinweis_mitteilungen_aus`; Push-Anmeldung gescheitert →
  `hinweis_push_fehlt`; Critical Alerts nicht erlaubt → `hinweis_kritisch_fehlt`.
- Bilder: `HelferUITests` für die vier Testzustände; Entschlüsseln der Alarm-Vektoren in
  `HelferTests`.
- `ios/Helfer/AGENTS.md`: Abschnitt zu Alarmen (Gerätepush, geteilter Schlüssel, Netzaufruf des
  Mitteilungsdienstes).

## Android (LLH-2568)

- **Ein Dienst, eine Mitteilung:** `OrtungsDienst` hält bei Schalter an zusätzlich den Gerätestrom
  zur Heimat, auch ohne Kopplung. Die Dauer-Mitteilung bleibt ruhig (Kanal `ortung`) und zeigt ohne
  Kopplung `dienst_bereit` bzw. `dienst_verbindet`. Das Ende einer Kopplung (auch
  401/403/404 der Kopplung) beendet den Strom nicht; der Dienst endet erst, wenn weder Kopplung
  noch Schalter ihn braucht. `START_STICKY`, solange der Schalter an ist.
- **Gerätestrom:** eigene Verbindung neben der Kopplung, Bearer nur an `api/helper-devices/…`.
  Nach jedem (Neu-)Verbinden `GET me/alarms` (der Strom wiederholt nichts). Backoff wie heute.
  401 → Freischaltung entzogen: Schalter aus, Strom zu.
- **Empfang:** Ereignis `helfer_alarm` → `GET me/alarms`, Mitteilung, `delivered` (nicht bei 0).
  `helfer_alarm_ende` → Mitteilung weg, Erinnerung aus.
- **Kanal „Alarmierung“** (eigene Kennung): `USAGE_ALARM`, Pagerton, Full-Screen-Intent,
  `FLAG_INSISTENT`, `VISIBILITY_PRIVATE`. Vollbild über dem Sperrbildschirm **wie der Pager, ohne
  Inhalt** („Alarm“, „Ansehen“ entsperrt und öffnet die Alarmseite). Erinnerung in der App nach
  `erinnerung`, Prüfung wie beim Pager alle 15 s.
- **Selbststart:** neuer Empfänger für `BOOT_COMPLETED` (Recht `RECEIVE_BOOT_COMPLETED`) und der
  bestehende für `MY_PACKAGE_REPLACED` starten den Dienst nur bei eingeschaltetem Schalter und
  freigeschaltetem Gerät, und nur mit Typ `remoteMessaging` (Android 15 verbietet `location` aus
  einem Empfänger). Das Manifest behält `location|remoteMessaging` (ADR-Prüfungen). Ortung startet
  wie heute nur aus dem Vordergrund.
- **Hinweise:** Mitteilungen aus; Akku-Optimierung aktiv (`isIgnoringBatteryOptimizations`, mit
  Sprung in die Einstellungen, kein Recht dafür); Vollbild nicht erlaubt; nach dem Einschalten
  einmal `hinweis_neustart`; Strom nicht verbunden.
- **Updater** bleibt unverändert: `MY_PACKAGE_REPLACED` startet den Dienst nach dem Update neu.
- **Probealarm** nur, solange der Strom verbunden ist, sonst `hinweis_nicht_verbunden`.
- Bilder: `BilderTest` über die neuen Testzustände; Vollbild nach `PagerBilderTest`.
- `android/helfer/AGENTS.md`: Stellen nachziehen, die ADR-0176 widersprechen (kein Selbstneustart,
  Dienst nur mit Kopplung), Abschnitt zu Alarmen.

## Dem Umsetzer überlassen

- Namen von Typen und Dateien im Rahmen der Kern-Konventionen (deutsch, wie `Auftraege`).
- Genaue Gestalt von Karte, Band und Alarmseite nach den bestehenden Bausteinen der App.
- Aufteilung der Tests auf Kern und App.

## Prüfung

- Kern: `swift test` (iOS-Kern), `gradlew -p android/helferkern test`.
- App: `scripts/ios/simulator-pruefung.sh`; Android `:helfer:testDebugUnitTest :helfer:assembleDebug`
  (SDK über `scripts/android/sdk-installieren.sh`).
- `./scripts/check-all.sh --geaendert --ohne-e2e`.
- Am Gerät: iPhone bekommt Alarm bei geschlossener App und meldet „zugestellt“; Android klingelt
  nach Neustart (nach dem Entsperren) und nach einem Update.
