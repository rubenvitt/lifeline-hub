# Desktop-App heißt Lageline: Entwurf

Aufgabe: https://zunder.rubeen.dev/#/aufgabe/w37fuagibt5qg4oajrxchx3e
Stand: 01.01.2027. macOS-Variante A hat der Koordinator des Projekts gewählt.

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
2. Erst wenn Lageline vollständig installiert ist, geht es an die alte Installation. Scheitert die
   Installation vorher, bleibt Lifeline Hub unberührt.
3. Jede Verknüpfung auf das alte Programm in Startmenü, Desktop, Autostart-Ordner und Taskleiste
   zeigt danach auf Lageline. Die vom Installer angelegte heißt „Lageline“, eine selbst benannte
   behält ihren Namen.
4. Altes Programm, alter Deinstaller, Ordner und Registry-Einträge werden entfernt. Fremde Dateien
   im Ordner bleiben liegen. Der alte Deinstaller läuft dabei nicht: Er löst angeheftete Symbole aus
   der Taskleiste.
5. Die Daten liegen unter der Bundle-ID. Der Zusatz fasst sie nicht an.

Entfernt wird nur, was sicher das alte Programm ist (Befunde aus dem Review):

- Ist das neue Programm nicht angekommen (gesperrter Ordner, Virenschutz), bleibt alles Alte stehen.
- War Lifeline Hub schon deinstalliert, bleibt der alte Ordner unberührt. Dort kann inzwischen ein
  anderes Programm liegen.
- Derselbe Ordner unter anderem Pfad (Netzlaufwerk, Junction) wird erkannt.
- Verknüpfungen werden geändert, nicht neu angelegt. Argumente, Tastenkürzel, Fenstermodus und ein
  eigenes Symbol bleiben.

Ein selbst gewählter Ordner gilt nur bis zu diesem Update: Lageline installiert sich dabei in den
Standardordner des Kontos. Wer es anders will, startet den Installer von Hand und wählt den Ordner.

Einen Autostart legt die App selbst nicht an.

## macOS

Der Updater tauscht den Inhalt am alten Ort. Die Datei heißt danach weiter `Lifeline Hub.app`.
Gemessen am 01.01.2027 auf einem Runner mit macOS 26.7.3, mit der veröffentlichten Beta 3 und einem
echten Dock-Symbol:

| | A: nur der Anzeigename wechselt | B: App benennt ihre Datei um |
|---|---|---|
| Menüleiste | Lageline | Lageline |
| vom System gemeldeter Name (Finder) | Lageline | Lageline |
| Datei auf der Platte | `Lifeline Hub.app` | `Lageline.app` |
| festes Dock-Symbol | funktioniert, heißt nach dem ersten Klick „Lageline“ | führt ins Leere, daneben erscheint ein zweites Symbol |
| zusätzlicher Neustart | nein | ja, einmal |

**Empfehlung: A.** Das Dock-Symbol bleibt heil, und die App muss sich nicht selbst verschieben. Der
alte Name bleibt nur im Dateinamen sichtbar. Neue Installationen heißen auch als Datei
`Lageline.app`.

Nach einem Update im laufenden Betrieb zeigt das Dock neben dem festen Symbol ein zweites unter
„zuletzt benutzt“. Das liegt nicht am Namen: Die Kontrolle ohne Namenswechsel zeigt es genauso
(gemessen 01.01.2027).

Technisch: `LSHasLocalizedDisplayName` in `Info.plist` und `InfoPlist.strings` für Deutsch und
Englisch im Bündel. macOS nimmt den lokalisierten Namen nur, wenn `CFBundleDisplayName` in
`Info.plist` dem Dateinamen gleicht (gemessen). Dort bleibt deshalb „Lifeline Hub“ stehen.

**Installation aus dem Disk-Image:** Wer Lageline von Hand in „Programme“ zieht, hat Lifeline Hub
noch daneben. Lageline legt die alte App dann beim Start in den Papierkorb, wenn alles zutrifft:
gleicher Ordner, Name `Lifeline Hub.app`, gleiche Bundle-ID, nicht das eigene Bündel. Gelingt es nicht, steht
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
