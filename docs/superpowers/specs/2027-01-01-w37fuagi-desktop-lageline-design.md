# Desktop-App heißt Lageline: Entwurf

Aufgabe: https://zunder.rubeen.dev/#/aufgabe/w37fuagibt5qg4oajrxchx3e
Stand: 01.01.2027, zur Freigabe

## Was sich ändert

- Programmname, Menü, Fenstertitel, Verbinden-Maske, Hinweisseiten und Update-Dialoge sagen „Lageline“.
- Wer Beta 3 hat und aktualisiert, hat danach genau eine App namens Lageline. Server, Fenster und
  Anmeldung bleiben.
- Gleich bleiben: Bundle-ID `dev.rubeen.lifeline.desktop`, Schema `lifeline://`, Dateinamen am
  Release, `latest.json`, Programmdatei `lifeline-desktop`, alle Adressen auf lifeline-hub.de.

„Lifeline-Hub-Server“ in der Verbinden-Maske wird „Lageline-Server“.

## Windows

Der Installer leitet Ordner, Verknüpfungen und den Eintrag unter „Installierte Apps“ vom
Programmnamen ab. Ohne Vorkehrung stünden Lifeline Hub und Lageline nebeneinander. Dazu kommt: Bei
einem Update aus der App heraus legt der Installer keine Verknüpfungen an.

Ein Zusatz zum Installer (`src-tauri/nsis/umbenennung.nsh`) räumt deshalb auf:

1. Vor dem Kopieren: läuft das alte Programm noch, wird es wie bei jedem Update beendet.
2. Erst wenn Lageline vollständig installiert ist: den alten Ordner aus der Registry lesen, den
   alten Deinstaller still laufen lassen, seine Reste und den alten Registry-Eintrag entfernen.
   Scheitert die Installation vorher, bleibt Lifeline Hub unberührt.
3. Verknüpfung im Startmenü neu anlegen, auf dem Desktop nur, wenn dort vorher eine lag. Ein Pin in
   der Taskleiste zeigt danach auf Lageline.
4. Die Daten liegen unter der Bundle-ID. Der Zusatz fasst sie nicht an.

Einen Autostart legt die App nicht an. Es gibt dort nichts umzuziehen.

## macOS

Der Updater tauscht den Inhalt am alten Ort. Die Datei heißt danach weiter `Lifeline Hub.app`.
Gemessen am 01.01.2027 auf einem Runner mit macOS 26.7.3, mit der veröffentlichten Beta 3 und einem
echten Dock-Symbol:

| | A: nur der Anzeigename wechselt | B: App benennt ihre Datei um |
|---|---|---|
| Menüleiste | Lageline | Lageline |
| vom System gemeldeter Name (Finder) | Lageline | Lageline |
| Datei auf der Platte | `Lifeline Hub.app` | `Lageline.app` |
| festes Dock-Symbol | funktioniert, Beschriftung bleibt „Lifeline Hub“ | führt ins Leere, daneben erscheint ein zweites Symbol |
| zusätzlicher Neustart | nein | ja, einmal |

**Empfehlung: A.** Das Dock-Symbol bleibt heil, und die App muss sich nicht selbst verschieben. Der
alte Name bleibt nur im Dateinamen und in der Dock-Beschriftung sichtbar. Wer das Symbol löst und
neu anheftet, sieht auch dort Lageline. Neue Installationen heißen auch als Datei `Lageline.app`.

Technisch: `LSHasLocalizedDisplayName` in `Info.plist` und `InfoPlist.strings` für Deutsch und
Englisch im Bündel.

**Installation aus dem Disk-Image:** Wer Lageline von Hand in „Programme“ zieht, hat Lifeline Hub
noch daneben. Lageline legt die alte App dann beim Start in den Papierkorb, wenn alles zutrifft:
gleicher Ordner, Name `Lifeline Hub.app`, gleiche Bundle-ID, läuft nicht. Gelingt es nicht, steht
das im Protokoll, und Lageline startet normal.

## Updater

Der Bau benennt die Pakete unabhängig vom Programmnamen. Beta 3 findet das neue Release deshalb wie
bisher. Der Text in `latest.json` nennt künftig Lageline.

## Prüfung

Auf echten Runnern, mit dem veröffentlichten Beta-3-Paket und einem kleinen Testserver, der eine
Anmeldung per Cookie setzt:

- **Windows:** Beta 3 installieren, verbinden, anmelden, Verknüpfungen und Pin anlegen. Dann den
  neuen Installer mit genau den Argumenten des Updaters starten, in einem zweiten Lauf von Hand.
  Danach: ein Eintrag, ein Ordner, richtige Verknüpfungen, Server und Cookie erhalten, `lifeline://`
  öffnet Lageline.
- **macOS:** dasselbe mit dem Tausch des Updaters und mit dem Weg über das Disk-Image.
- **Updater:** Ein Testbau auf dem Code von Beta 3 mit Testschlüssel lädt das neue Paket über
  `latest.json` und installiert es. Mit dem veröffentlichten Beta-3-Paket geht dieser Schritt erst
  beim echten Release, weil es nur Pakete mit dem echten Schlüssel annimmt.

Die Prüfläufe sind Wegwerf und kommen nicht ins Repo. Ihr Ergebnis steht im PR. In
`src-tauri/AGENTS.md` kommt eine Regel: Wer den Programmnamen ändert, muss die alte Installation
aufräumen.

## Reihenfolge

Nach dem Merge tragen schon die nächsten Alpha-Pakete den neuen Namen, auch wenn der Hub selbst noch
„Lifeline Hub“ zeigt (LLH-2802). Die Beta folgt erst, wenn der ganze Umzug fertig ist. Ein Rückweg
zum alten Namen bräuchte dasselbe Aufräumen noch einmal.
