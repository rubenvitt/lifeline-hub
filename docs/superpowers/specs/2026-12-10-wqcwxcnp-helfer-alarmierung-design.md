# Helfer-App: Alarmierung in den Einsatz (LLH-2379)

Zunder: https://zunder.rubeen.dev/#/aufgabe/wqcwxcnp88fsrih1k6u2ktgu

## Absicht

Die Helfer-App soll Helfende **in** einen Einsatz holen und nicht nur im laufenden Einsatz
Aufträge zustellen. Die Grundlage ist LLH-2313 (ADR-0153): Das eigene Handy ist einmal
an seiner Heimat-Instanz freigeschaltet, und die helfende Person kann sich selbst am Einsatz
anmelden. Ruben hat am 10.12.2026 entschieden, dass es eine **volle Alarmierung** wird, ein
eigener Alarmkanal neben Divera/aPager mit Rückmeldung und Zustellstand. Damit gilt die Grenze
aus LLH-1636 („Alarmierung in den Einsatz nur Divera/aPager“) nicht mehr.

## Entscheidungen von Ruben (10.12.2026)

| Frage | Entscheidung |
| --- | --- |
| Umfang | Volle Alarmierung, eigener Kanal neben Divera/aPager |
| Bauweg | A: eigener Helfer-Alarm im Helfer-Modul (kein Kanal im Ausgangskorb, kein Auftrag) |
| Android | Dauerhafter Vordergrund-Dienst, **Opt-in** durch die helfende Person |
| Empfänger | **Gruppen am Gerät**: Die Leitung der Organisation ordnet Geräte Gruppen zu, ohne Profildaten |
| Auslöser | Nur ein **Mensch im Hub**, auch aus einer Alarmmeldung heraus immer per Klick |
| Rückmeldung | **Komme**, **Komme in X min**, **Komme nicht** |
| Reichweite | Nur Einsätze der **Heimat**, an der die Geräte freigeschaltet sind |

## Ziele

- Die Einsatzleitung alarmiert aus einem laufenden Einsatz eine oder mehrere Gruppen. Die
  Geräte klingeln wie beim Pager (Ton, Vollbild, Erinnerung), auch bei geschlossener App.
- Die helfende Person antwortet mit einem Tipp. „Komme“ und „Komme in X min“ melden das Gerät
  gleich am Einsatz an, unbestätigt wie heute.
- Die Einsatzleitung sieht je Alarm und Gruppe: alarmiert, zugestellt, geantwortet (mit
  Ankunftszeit), ohne Antwort. So weiß sie, bei wem sie auf anderem Weg nachfassen muss.
- Vor dem Auslösen ist sichtbar, wie viele Geräte einer Gruppe überhaupt erreichbar sind.

## Nicht-Ziele

- Kein automatischer Alarm aus einer Alarmmeldung (Divera, BOSWatch, FE2).
- Keine Auswahl nach Qualifikation (ADR-0153 verbietet Profildaten am Server außerhalb einer
  Kopplung).
- Kein Alarm für Einsätze, die eine andere Instanz führt, und keine neue Vermittlungsart.
- Kein Rückfallkanal über SMS oder Anruf, keine Bereitschaftsplanung (verfügbar/nicht verfügbar
  über Zeiträume). Beides kann später als eigene Aufgabe kommen.
- Kein FCM und kein anderer Google-Push (ADR-0111 bleibt in diesem Punkt).

## Anti-Ziele (wäre ein Fehlschlag, auch wenn es technisch läuft)

- Die Oberfläche **verspricht eine Zustellung, die nicht stattfand**. Ein Gerät ohne Verbindung
  oder ohne Push-Anmeldung wird als „nicht erreichbar“ gezeigt, nie als „alarmiert“.
- Ein Alarm geht an mehr Geräte als an die gewählten Gruppen der eigenen Organisation.
- Alarmtexte oder Antworten landen auf der Platte des Geräts, im Log oder im Klartext beim Relais.

## Rahmen

- ADR-0153: Der Geräteschlüssel öffnet nur Routen unter `/api/helper-devices/me`. Neue
  Geräterouten kommen dorthin und in `HELFERGERAET_ROUTEN`.
- ADR-0090: iOS-Push nur über das Relais, Nutzlast Ende-zu-Ende verschlüsselt, nichts im Log.
- ADR-0111: wird durch eine neue ADR ersetzt (siehe unten), weil Push-Anmeldung und
  Android-Empfang nicht mehr nur an einer Kopplung hängen.
- ADR-0101: Die App spricht nur mit ihrer Heimat bzw. dem Server ihrer Kopplung. Der Alarm
  kommt von der Heimat, die Antwort geht an die Heimat.
- ADR-0104 (Ausgangskorb) bleibt unberührt: Ein Alarm ist keine Nachricht an eine Externe
  Stelle.
- Critical Alerts (LLH-2158) warten noch auf Apple. Bis dahin klingelt ein iPhone bei Stumm oder
  Fokus nicht. Die Oberfläche der App sagt das beim Einschalten der Alarmierung.

## Bauwege (abgestimmt)

- **A: eigener Helfer-Alarm (gewählt).** Eigene Tabellen an der Heimat. Die Zustellung läuft
  unter iOS über das Relais mit einer Push-Anmeldung am Gerät, unter Android über eine Live-Route
  am Geräteschlüssel, die der Dauerdienst hält. Ton, Erinnerung und Vollbild kommen vom Pager.
- **B: Kanal im Ausgangskorb (verworfen).** Der Korb sendet je Fassung und Adresse nur einmal,
  ist je Stunde begrenzt (ADR-0122) und kennt keine Rückmeldung.
- **C: Alarm als Auftrag (verworfen).** `auftrag_empfaenger` braucht eine Kopplung, und
  Aufträge im Einsatz würden sich mit Alarmen in den Einsatz vermischen.

## Entwurf

### Gruppen

- Neu `helfer_gruppe` (je Organisation, Name eindeutig) und `helfer_geraet_gruppe`
  (Gerät ↔ Gruppe, viele zu viele). Beide sind instanzlokal wie `helfer_geraet` und werden nicht
  gespiegelt.
- Die Leitung der Organisation verwaltet Gruppen und Zuordnung dort, wo sie Helfergeräte
  freischaltet. Die Zuordnung ist beim Freischalten wählbar und später änderbar.
- Ein Gerät ohne Gruppe wird nie alarmiert. Ein gesperrtes oder nur beantragtes Gerät auch nicht.

### Alarm auslösen (Hub)

- Im laufenden Einsatz der eigenen Instanz löst die Einsatzleitung über „Helfer alarmieren“ aus.
  Sie wählt Gruppen und kann einen kurzen Text ergänzen. Stichwort, Ort und Beginn kommen aus dem
  Einsatz. Der Einstieg aus einer Alarmmeldung führt erst zum Einsatz und dann hierher, es bleibt
  ein Klick eines Menschen.
- Vor dem Absenden zeigt der Dialog je Gruppe, wie viele Geräte **erreichbar** sind: Unter iOS
  heißt das „Push angemeldet“, unter Android „Dauerdienst in den letzten 3 Minuten verbunden“
  (eigene Spalte am Gerät, z. B. `live_verbunden_at`. `zuletzt_gesehen_at` taktet nur je Minute
  und meint jeden Aufruf, `ERREICHBAR_SEKUNDEN` gilt für Instanzen und nicht für Geräte).
- Ein Alarm erzeugt `helfer_alarm` (Einsatz, Text als Schnappschuss, ausgelöst von, ausgelöst um,
  beendet um) und eine Zeile `helfer_alarm_empfaenger` je Gerät, ausgerechnet beim Auslösen.
  Wer danach einer Gruppe beitritt, wird nicht nachträglich alarmiert. Geräte mit einer nicht
  beendeten Kopplung an diesem Einsatz werden übersprungen, weil sie schon dabei sind *(meine
  Entscheidung)*.
- Weitere Gruppen werden über einen weiteren Alarm nachalarmiert. Ein Gerät, das schon einen
  offenen Alarm für denselben Einsatz hat, bekommt keinen zweiten.
- ETB: ein Eintrag beim Auslösen („Helfer alarmiert: Gruppen …, n Geräte, davon m erreichbar“)
  und einer beim Beenden mit den Zählungen der Antworten. Einzelne Antworten kommen nicht ins
  ETB.

### Zustellung

- **iOS:** neue Push-Anmeldung am Gerät (`helfer_geraet_push`, Felder wie
  `helfer_push_anmeldung` einschließlich `kritisch`). Die App meldet sie an, sobald die
  Alarmierung eingeschaltet ist. Die Anmeldung endet mit Sperre oder Entfernen des Geräts. Die
  Nutzlast ist verschlüsselt wie in ADR-0090, Stufe `kritisch` nur bei Freigabe, sonst `alarm`.
- **Android:** neue Live-Route `GET /api/helper-devices/me/live` (SSE, Geräteschlüssel) mit dem
  Ereignis `helfer_alarm`. Der Dauerdienst hält sie, solange die Alarmierung eingeschaltet ist.
- **Erinnerung** wie beim Pager: ohne Antwort nach 2 und 5 Minuten erneut, danach nicht mehr.
  Die Aufteilung bleibt wie beim Pager: Unter iOS schickt der Server die Erinnerung
  (`ERINNERUNG_NACH_S`), unter Android entscheidet die App (`erinnerungFaellig`) am offenen
  Alarm.
- **Zustellstand je Empfänger:** `uebergeben_at` (Relais hat angenommen bzw. Ereignis auf offene
  Verbindung geschrieben), `gesehen_at` (App hat den Alarm geöffnet oder abgerufen), Antwort.
  Dazu `zugestellt_at` aus dem Gerät selbst (siehe Zustellnachweis).
- **Abruf:** `GET /api/helper-devices/me/alarms` liefert offene Alarme des Geräts. Die App ruft
  das beim Öffnen und nach einem Push ab, so wie Aufträge heute.

### Antwort

- `POST /api/helper-devices/me/alarms/{id}/response` mit `coming`, `coming_in` (Minuten 5, 10,
  15, 30) oder `not_coming` (Wire englisch nach ADR-0097; die Oberfläche sagt „Komme“, „Komme in
  X min“, „Komme nicht“).
- Bei `coming` und `coming_in` ruft die App danach selbst die bestehende Selbstanmeldung
  (`…/me/incidents/{id}/join`) mit dem Profil vom Handy auf, mit dem Verweis auf den Alarm.
  Der Server merkt sich die entstandene Kopplung an der Empfängerzeile. Das Profil bleibt so
  nur auf dem Handy und geht nur bei der Anmeldung mit (ADR-0153), und es braucht keinen zweiten
  Anmeldeweg *(meine Entscheidung)*. Die Anmeldung bleibt unbestätigt. Ist die Selbstanmeldung
  am Einsatz geschlossen, gilt die Antwort trotzdem und die Einsatzleitung sieht sie. Angemeldet
  wird dann nicht.
- Die Antwort ist änderbar, solange der Alarm offen ist, und die letzte zählt. Bei einem Wechsel
  auf `not_coming` beendet der Server eine noch unbestätigte Kopplung aus diesem Alarm. Eine
  bestätigte bleibt stehen, und die Einsatzleitung sieht den Widerspruch.
- Eine vierte Antwort gibt es nicht. „Komme später“ ist „Komme in X min“. Wer Bedingungen hat,
  ruft an.

### Ende

- Die Einsatzleitung beendet einen Alarm. Endet der Einsatz, enden seine offenen Alarme mit.
  Dasselbe gilt, wenn die Instanz den Einsatz nicht mehr führt (Übernahme durch ein ELW): Die
  Alarme enden, die bisherigen Antworten bleiben sichtbar *(meine Entscheidung)*. Danach
  verschwinden sie auf den Geräten, laufende Erinnerungen hören auf, und weitere Antworten
  werden abgelehnt.

### Apps

- Schalter „Alarmierung empfangen“ in der Helfer-App (aus als Vorgabe).
  - **iOS:** Mitteilungsrecht (mit `.criticalAlert`) erfragen, Push am Gerät anmelden. Hinweis,
    solange Critical Alerts fehlen.
  - **Android:** Es bleibt **ein** Dienst mit einer Mitteilung. Der bestehende Dienst für Ortung
    und Empfang hält zusätzlich die Verbindung zur Heimat *(meine Entscheidung)*. Der Dauerdienst
    startet aus dem Vordergrund. Er kommt nach Neustart und
    App-Update wieder (`BOOT_COMPLETED`, `MY_PACKAGE_REPLACED`), **nur** bei eingeschaltetem
    Schalter. Das ist die bewusste Abkehr von „kein Selbstneustart“. Er bekommt eine eigene
    ruhige Dauer-Mitteilung und einen eigenen Kanal „Alarmierung“ mit `USAGE_ALARM`,
    Full-Screen-Intent und `FLAG_INSISTENT` wie der Pager. Hinweis auf
    Akku-Optimierung, wenn sie aktiv ist.
- **Alarmseite:** Stichwort, Ort, Text, drei Knöpfe. Wie beim Pager entscheidet die Logik der
  Kern (`HelferKern`, `helferkern`) mit gemeinsamen Fällen unter `src-tauri/faelle/`.
- **Probealarm an mich:** Die App lässt sich von der Heimat einen Testalarm schicken. Er hat
  keinen Einsatz und keine Antwort und landet nicht im ETB. So prüft jemand nach dem Einschalten,
  ob es klingelt. Das ist meine Ergänzung, weil gerade der Android-Weg sonst unprüfbar ist.
- Alarme kommen nie auf die Platte, wie Aufträge.

### Rechte

- Auslösen und Beenden darf, wer am Einsatz Helfer verwaltet (`HelferVerwalten`,
  `incident:helpers`), also wer heute Helfer-Anmeldungen bestätigt. Wer Helfer bestätigt,
  holt sie auch *(meine Entscheidung)*.
- Gruppen verwaltet, wer Helfergeräte freischalten darf.

## Architektur-Entscheidung

Eine neue ADR (nächste freie Nummer, derzeit ADR-0176) **ersetzt ADR-0111**. Sie übernimmt deren
Regeln für Aufträge und ändert drei Punkte:

1. Eine Push-Anmeldung gehört entweder einer Kopplung (Aufträge) oder einem freigeschalteten
   Gerät (Alarme). Die zweite endet mit Sperre oder Entfernen.
2. Unter Android empfängt die App über die Verbindung zum Server ihrer Kopplung **oder** zu
   ihrer Heimat (Alarme), immer im sichtbaren Vordergrund-Dienst und weiter ohne FCM.
3. Der Dienst darf nach Neustart oder Update von selbst starten, aber nur, solange die
   helfende Person die Alarmierung eingeschaltet hat.

Dazu als neue Regeln: Ein Alarm geht nur an freigeschaltete Geräte der gewählten Gruppen der
Organisation, deren Einsatz die Instanz selbst führt. Er wird nur von einem Menschen über eine
Sitzung ausgelöst, nie durch einen Einwurf, einen Webhook oder einen Lauf.

## Für den Umsetzer offen

- Zuschnitt in Teilaufgaben und Reihenfolge. Mein Vorschlag: Server (Gruppen, Alarm,
  Gerätepush, Live-Route, Antwort) → Hub-Oberfläche → Android → iOS → Anwenderdoku.
- Namen von Tabellen, Typen und Routen im Rahmen von `AGENTS.md` (Wire englisch, ADR-0097).
- Genaue Gestalt der Rückmeldeübersicht im Einsatz, nach `frontend/AGENTS.md`.

## Zustellnachweis auf dem iPhone (Ruben, 10.12.2026: ja)

Ohne Öffnen der App wüsste der Server nur, dass Apple den Push angenommen hat. Deshalb meldet der
Mitteilungsdienst der Helfer-App nach dem Entschlüsseln eines Alarms einmal
`POST /api/helper-devices/me/alarms/{id}/delivered` an die Heimat und setzt damit `zugestellt_at`.
Das ist sein einziger Netzaufruf. Er geht nur an die Heimat, nur für Alarme und nicht für
Aufträge, und blockiert die Mitteilung nicht (ein Fehlschlag zeigt den Alarm trotzdem). Der
Geräteschlüssel kommt dafür in eine Keychain-Zugriffsgruppe, die App und Mitteilungsdienst
teilen, weiter `…ThisDeviceOnly`. Unter Android setzt der Dienst `zugestellt_at` über denselben
Aufruf, sobald er das Ereignis erhalten hat. Das ist die vierte Änderung in der ADR:

4. Der Mitteilungsdienst der iOS-Helfer-App darf genau diesen einen Aufruf an die Heimat machen.

Noch zu prüfen beim Bauen: ob Android 15 den Start eines `remoteMessaging`-Dienstes nach
`BOOT_COMPLETED` erlaubt. Falls nicht, startet der Dienst erst beim nächsten Öffnen, und die App
zeigt das an.
