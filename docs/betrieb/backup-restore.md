# Betrieb: Sicherung & Wiederherstellung

SQLite läuft im WAL-Modus. Sicherungen sind ein eingebautes Feature — kein DevOps
nötig.

Eine Sicherung ist eine Kopie der ganzen Einsatz-Datenbank, mit Personen- und
Gesundheitsdaten. **Sobald sie das Gerät verlässt (USB-Stick, Storage Box, Laptop), gehört
sie verschlüsselt** — siehe [Verschlüsselte Sicherungen](#verschlüsselte-sicherungen-lfh-1002).

## Sicherung (Hot-Backup, auch im laufenden Einsatz)

`VACUUM INTO` erzeugt eine **konsistente** Kopie als einzelne `.sqlite`-Datei,
auch während aktiv ins Tagebuch geschrieben wird.

**Variante A — per Weboberfläche (empfohlen, funktioniert lokal & Cloud):**
Als Admin angemeldet die Backup-URL im Browser eintippen, z.B.
`http://192.168.1.10:8080/api/backup` (Server-Adresse entsprechend anpassen). Der Abruf muss
eingetippt sein (oder aus Lifeline Hub selbst kommen): Ein Link von einer anderen Seite oder
einem anderen Port desselben Rechners wird abgelehnt (403), damit niemand die Sicherung per Link
auslösen kann (LLH-2187). `curl` mit Sitzungscookie geht weiter. Ein Link in einer Mail oder
einem Messenger, den das System im Browser öffnet, zählt für den Browser als eingetippt und geht
durch; die Datei landet dann im Download-Ordner des Admins selbst, nicht beim Absender.
Jeder Abruf steht im Zugangsprotokoll unter „Sicherung heruntergeladen“, mit Dateiname; lässt
sich der Eintrag nicht schreiben, liefert der Server nichts aus.
**Trägt die Instanz mehrere Organisationen**, gibt es über die Weboberfläche nur die
verschlüsselte Sicherung (`--backup-empfaenger`); ohne Empfänger lehnt der Server ab, dann
Variante B oder C ([ADR-0116](../architektur/entscheidungen/ADR-0116-instanzweite-admin-routen-legen-ihr-verhalten-bei-mehreren-orgs-fest.md)).
Herunterladen darf nur der **Betreiber** (`--betreiber`, LLH-2222,
[ADR-0135](../architektur/entscheidungen/ADR-0135-instanzweite-routen-verlangen-den-betreiber-den-die-startoption-nennt.md)):
an einer Instanz mit einer Organisation jeder System-Admin, an einer mit mehreren nur die dort
genannten Konten.
Die heruntergeladene Datei `lifeline-backup-<zeitstempel>.sqlite` (verschlüsselt
`…sqlite.age`) z.B. auf einen USB-Stick speichern. Ohne Empfänger ist die Sicherung
**Klartext** mit allen Einsatzdaten: Der Stick muss verschlüsselt sein (BitLocker To Go,
FileVault, LUKS), siehe
[packaging.md](packaging.md#datenträgerverschlüsselung-ist-pflicht-lfh-1004).

Der Server legt dafür eine Kopie in Datenbankgröße **neben der Datenbank** ab
(Verzeichnis `lifeline-download-…`, LFH-926), nicht in `/tmp`, das auf Debian im
Arbeitsspeicher liegt. Neben der Datenbank muss also Platz für eine zweite Kopie frei sein.
Die Kopie verschwindet mit dem Ende des Downloads; Reste eines abgebrochenen Prozesses räumt
der nächste Start weg. Es läuft **höchstens ein Download zugleich**: ein zweiter Abruf
bekommt „Sicherung läuft bereits“ (503). Nimmt der Browser 60 Sekunden lang keine Daten mehr
ab (bei einer Leitung unter etwa 1 KB/s), bricht der Server den Download ab und gibt die
Kopie frei.

**Variante B — per CLI (für Skripte/Cron, Server darf laufen):**

```bash
lifeline-hub --db-path /var/lib/lifeline/lifeline.db backup --out /mnt/usb/lifeline-backup.sqlite
```

Die Zieldatei darf noch nicht existieren. Mit gesetztem Empfänger wird verschlüsselt und
`.age` an den Namen angehängt, falls er nicht schon darauf endet; die Ausgabe nennt den
tatsächlichen Pfad. Eine Klartext-Sicherung gibt es dann nur mit `backup --unverschluesselt`.

**Variante C — automatisch, rotierend (LFH-251/F31):**

Mit einem Zielverzeichnis sichert der Server selbstständig; **ohne die Option passiert
nichts** (bewusst opt-in — jede Sicherung schreibt eine Datei in Datenbankgröße, und die
DB trägt Anhänge als BLOBs):

```bash
lifeline-hub --db-path /var/lib/lifeline/lifeline.db \
             --backup-verzeichnis /mnt/usb/lifeline-backups \
             --backup-intervall-minuten 360 \
             --backup-behalten 7
```

Es bleiben die jüngsten `--backup-behalten` Dateien (`lifeline-auto-<zeitstempel>.sqlite`,
verschlüsselt `….sqlite.age`) liegen, ältere werden rotiert. Beide Endungen zählen zusammen:
nach dem Setzen eines Empfängers rotieren die alten Klartext-Sicherungen also heraus. Dateien ohne dieses Präfix fasst die Rotation nie an — eine
von Hand abgelegte Sicherung im selben Verzeichnis ist also sicher.

**Abschalten** heißt: `--backup-verzeichnis` weglassen. Der Wert `0` bei
`--backup-intervall-minuten` oder `--backup-behalten` (bzw. `LIFELINE_BACKUP_INTERVALL_MINUTEN`,
`LIFELINE_BACKUP_BEHALTEN`) bedeutet nicht „aus“, sondern bricht den Start mit einer
Fehlermeldung ab (LFH-926). Das Intervall reicht bis zu einem Jahr (525600 Minuten).

Jede Sicherung entsteht zuerst als `lifeline-auto-<zeitstempel>.sqlite.part` und bekommt erst
fertig und ohne Anmelde-Tokens ihren Endnamen. Eine `.part`-Datei ist also **keine fertige
Sicherung**: sie kann abgeschnitten sein und noch Anmelde-Tokens enthalten. Nicht einspielen
und nicht weitergeben. Scheitert ein Lauf (Medium voll) oder wird der Server mittendrin
beendet, räumen der nächste Lauf bzw. der nächste Start sie weg, und die vorhandenen
Sicherungen bleiben stehen. Beim Herunterfahren wartet der Server, nachdem die laufenden
Anfragen beendet sind (höchstens 10 Sekunden), noch bis zu 45 Sekunden auf eine laufende
Sicherung; danach bricht er sie ab, und es bleibt eine `.part`-Datei bis zum nächsten Start.

Ein Verzeichnis **auf einem separaten Medium** (USB/Netzlaufwerk) schützt zusätzlich gegen
Plattendefekt; ein Verzeichnis neben der Datenbank nur gegen Bedienfehler.

Die Datenträgerprüfung des Servers prüft das Sicherungsverzeichnis mit: liegt es auf einem
unverschlüsselten Medium, warnt die Verwaltung, auf einem Netzlaufwerk ist das Ergebnis
„unbekannt“ (LFH-1100, [packaging.md](packaging.md#prüfung-im-betrieb-lfh-1100)). Mit
Empfänger (`--backup-empfaenger`) ist die Sicherung selbst verschlüsselt; die Warnung bleibt
trotzdem, denn die Pflicht gilt für jedes Medium mit Einsatzdaten. Die Klartext-Zwischenkopie
liegt neben der Datenbank und zählt zum Ort „Datenbank“.

> Die automatischen Sicherungen sind wie jeder Export session-bereinigt: sie enthalten
> keine Anmelde-Tokens und nichts von iOS-Push (keine Geräteanmeldungen, keinen Zugang zum
> Push-Relais). Nach dem Einspielen meldet sich der Server beim nächsten Versand neu am Relais
> an; die Geräte melden sich nach dem nächsten Login in der App wieder an.

### Dateirechte (LLH-2189)

Datenbank und Sicherungen tragen Passwort-Hashes, TOTP-Secrets, den privaten Instanzschlüssel
und Gesundheitsdaten. Unter Linux und macOS liest sie deshalb nur das Konto, unter dem der
Server läuft:

- Eine neue Datenbank, die Cache-Datei der Nachschlage-Caches (`karten/nachschlage-cache.db`),
  jede Sicherung (automatisch, `backup`, Download), eine per `restore` eingespielte Datenbank
  und das ZIP der Einsatzakte entstehen mit `0600`; SQLite gibt `-wal` und `-shm` dieselben
  Rechte wie der Datenbank.
- Fehlende Ebenen des Sicherungsverzeichnisses und die Zwischenverzeichnisse neben der Datenbank
  (`lifeline-download-…`, `lifeline-zwischen-…`) entstehen mit `0700`. Ein vorhandenes
  Verzeichnis behält seine Rechte.
- Der Server setzt beim Start die umask `077`. Was er sonst anlegt (Kachel-Cache, Karten),
  liest damit auch nur sein Konto.
- Rechte einer **vorhandenen** Datenbank ändert er nicht. Dürfen Gruppe oder andere sie lesen,
  warnt der Start mit Pfad und Modus; dann `chmod 600` auf Datenbank, `-wal` und `-shm`.

Liest ein anderes Konto die Sicherungen mit (ein Sicherungsprogramm, das nicht als root läuft),
sieht es neue Dateien nicht mehr. Dann das Programm unter dem Dienstkonto laufen lassen oder die
Rechte nach jeder Sicherung selbst setzen. Im Container (`nonroot`, eigenes Volume) ändert sich
nichts.

## Verschlüsselte Sicherungen (LFH-1002)

Die App verschlüsselt Sicherungen selbst, mit [age](https://age-encryption.org) an einen
oder mehrere **öffentliche** Schlüssel. Das gilt für alle drei Wege (Download, CLI,
automatisch) und überall gleich: Server, Mini-PC im ELW, Desktop-App. Der Server kennt nur
den öffentlichen Schlüssel; wer ihn übernimmt, kann alte Sicherungen nicht lesen. Der
**private** Schlüssel gehört nicht auf den Server, sondern in den Passwortmanager oder auf
Papier.

**1. Schlüssel erzeugen** (einmal, auf einem eigenen Rechner, nicht auf dem Server):

```bash
age-keygen -pq -o lifeline-sicherung.key
# Public key: age1pq1…   ← diesen Wert braucht der Server
```

Schlüssel sind **quantensicher** (LLH-2638, ADR-0190): `-pq` erzeugt einen hybriden Schlüssel
(ML-KEM-768 und X25519), den auch ein künftiger Quantenrechner nicht bricht. Das braucht age ab
1.3.0 oder rage ab 0.13.0; Debian 13 bringt erst age 1.2.1, dort das Release von
[age](https://github.com/FiloSottile/age/releases) oder rage nehmen. Der öffentliche Schlüssel
ist rund 2000 Zeichen lang. Klassische Schlüssel (`age1…` aus `age-keygen` ohne `-pq`) nimmt der
Server bis 1.0.0 noch an und warnt beim Start; danach liest er mit ihnen nur noch alte
Sicherungen. Beide Sorten zusammen gehen nicht: age verschlüsselt eine Datei nie an pq- und
klassische Schlüssel zugleich, der Start bricht dann ab. Wer umstellt, erzeugt alle Schlüssel neu
mit `-pq` und tauscht die ganze Liste; alte Sicherungen öffnet weiter der alte private Schlüssel.

`lifeline-sicherung.key` (Zeile `AGE-SECRET-KEY-PQ-1…`) in den Passwortmanager übernehmen und die
Datei danach löschen. Wer möchte, schützt sie stattdessen mit einer Passphrase:
`age -p -o lifeline-sicherung.key.age lifeline-sicherung.key`.

**2. Empfänger setzen:**

```bash
lifeline-hub --backup-empfaenger age1pq1…haupt…,age1pq1…notfall… …
# oder
LIFELINE_BACKUP_EMPFAENGER=age1pq1…haupt…,age1pq1…notfall…
```

Mehrere Schlüssel sind erlaubt, etwa ein Haupt- und ein Notfallschlüssel an zwei Orten;
jeder entschlüsselt für sich. Ein ungültiger Wert, ein leerer Eintrag oder ein privater statt
eines öffentlichen Schlüssels bricht den Start ab. Ohne Empfänger bleiben Sicherungen Klartext
wie bisher, und der Server warnt beim Start einmal im Log.

Die Variable gilt auch für das Subkommando `backup`; dort also ebenfalls setzen (oder
`--backup-empfaenger` vor `backup` angeben).

**Wo der Klartext entsteht:** Die Kopie wird zuerst neben der Datenbank geschrieben
(Verzeichnis `lifeline-zwischen-…`, also auf demselben verschlüsselten Volume), von dort als
Strom verschlüsselt und sofort wieder entfernt, auch wenn die Verschlüsselung scheitert. Reste
eines abgebrochenen Prozesses räumt der nächste Start weg. Neben der Datenbank muss deshalb
Platz für eine zweite Kopie frei sein, beim Download kurzzeitig für zwei. Das gilt auch für die
automatische Sicherung auf ein anderes Medium: fehlt der Platz, scheitert nicht nur die
Sicherung, auch die laufende Datenbank kann volllaufen.

**3. Restore aus `.age`:** siehe unten, mit `--identitaet`.

> **Schlüsselverlust heißt: Sicherung verloren.** Ohne den privaten Schlüssel lässt sich eine
> verschlüsselte Sicherung nicht wiederherstellen. Den Schlüssel
> deshalb an zwei Orten aufbewahren oder einen Notfallschlüssel als zweiten Empfänger setzen,
> und den Restore einmal ausprobieren.

## Wiederherstellung

> **Server vorher stoppen.** Restore ersetzt die Datenbankdatei.

**Variante A — per CLI (empfohlen):** validiert die Sicherung, entfernt stale
`-wal`/`-shm`-Seitendateien und hängt die neue Datenbank **atomar** ein (Kopie neben das
Ziel, dann `rename`) — bricht der Vorgang ab, bleibt die alte Datenbank unversehrt:

```bash
# Server stoppen, dann:
lifeline-hub --db-path /var/lib/lifeline/lifeline.db restore --from /mnt/usb/lifeline-backup.sqlite --force
# Server wieder starten.
```

**Verschlüsselte Sicherung (`.age`):** Der Restore erkennt sie am Dateianfang, nicht an der
Endung, und braucht den privaten Schlüssel:

```bash
# Identitätsdatei
lifeline-hub --db-path … restore --from lifeline-auto-….sqlite.age --force \
             --identitaet lifeline-sicherung.key
# Schlüssel direkt aus dem Passwortmanager, ohne Datei auf der Platte
pass show lifeline/sicherung | lifeline-hub --db-path … restore --from … --force --identitaet -
# Mit Passphrase geschützte Identitätsdatei: die Passphrase kommt von stdin
printf '%s\n' "$PASSPHRASE" | lifeline-hub --db-path … restore --from … --force \
             --identitaet lifeline-sicherung.key.age
```

Entschlüsselt wird in ein Verzeichnis neben der Ziel-Datenbank; geprüft und eingehängt wird wie
bei einer Klartext-Sicherung. Ein falscher Schlüssel oder eine beschädigte Datei bricht ab,
bevor die Datenbank angefasst ist, und hinterlässt keinen Klartext. Wird der Restore selbst
hart beendet (Strg+C), bleibt ein Verzeichnis `.restore-entschluesselt-…` neben der Datenbank
liegen; der nächste Serverstart entfernt es. Die Passphrase einer geschützten Identitätsdatei
besser per Pipe übergeben: am Terminal getippt, erscheint sie im Klartext.

### Geheimnisse der Adapter (LLH-2017)

Accesskeys und Passwörter von Anbindungen (Adapter, ADR-0077) liegen in der Datenbank nur
verschlüsselt an den Schlüssel aus `LIFELINE_GEHEIMNIS_SCHLUESSEL`. Eine Sicherung enthält die
Chiffrate, **nie den Schlüssel**. Ihn deshalb getrennt aufbewahren, wie die Identität der
Sicherungen, und beim Wiederherstellen auf einem anderen Rechner wieder setzen:

```bash
age-keygen -pq -o lifeline-geheimnisse.key   # einmal erzeugen, sicher ablegen
LIFELINE_GEHEIMNIS_SCHLUESSEL="$(grep AGE-SECRET-KEY lifeline-geheimnisse.key)" lifeline-hub …
```

Statt des Werts nimmt der Server auch eine Datei (`LIFELINE_GEHEIMNIS_SCHLUESSEL_DATEI`), etwa ein
Docker-Secret oder systemd `LoadCredential=`; die Datei aus `age-keygen -pq -o` passt unverändert. Sie
gehört dem Dienstkonto mit `chmod 600`, sonst warnt der Start.

Startet der Server nach dem Restore ohne Schlüssel oder mit einem anderen, läuft er trotzdem. Die
Verwaltung zeigt unter Anbindungen „Geheimnisspeicher: Schlüssel fehlt“ bzw. „passt nicht“, und
jeder Adapter mit Geheimnis hält mit diesem Grund an, bis ein Admin die Geheimnisse neu setzt.

#### Schlüssel wechseln (LLH-2025)

Etwa nach einem Leck oder wenn jemand den Schlüssel nicht mehr kennen soll:

1. Neuen Schlüssel erzeugen und getrennt sichern:
   `age-keygen -pq -o lifeline-geheimnisse-neu.key`.
2. Den Server mit dem neuen Schlüssel neu starten und den bisherigen zusätzlich mitgeben:
   `LIFELINE_GEHEIMNIS_SCHLUESSEL` (oder `…_DATEI`) = neu, `LIFELINE_GEHEIMNIS_SCHLUESSEL_ALT`
   (oder `…_ALT_DATEI`) = bisher. Der Start schlüsselt alle Geheimnisse in einer Transaktion um;
   das Log meldet „… umgeschlüsselt; LIFELINE_GEHEIMNIS_SCHLUESSEL_ALT kann entfernt werden“.
   Kein Adapter hält an, niemand setzt etwas neu.
3. `…_ALT` entfernen und erneut starten. Die Verwaltung zeigt „bereit“.

So kommt auch ein klassischer Schlüssel (`AGE-SECRET-KEY-1…`, vor LLH-2638) auf einen
quantensicheren: neu mit `-pq` erzeugen, bisherigen als `…_ALT` mitgeben. Bis dahin warnt der
Start; ab 1.0.0 nimmt der Server nur noch pq-Schlüssel.

Ließ sich ein Geheimnis mit dem alten Schlüssel nicht öffnen, sagt das Log es mit Anzahl; es zeigt
in der Verwaltung „unlesbar“ und wird neu gesetzt. Scheitert das Umschlüsseln an der Datenbank,
startet der Server trotzdem und liest mit beiden Schlüsseln, bis ein Neustart es nachholt.

**Sicherungen von vor dem Wechsel enthalten die Geheimnisse am alten Schlüssel.** Wer eine davon
zurückspielen will, braucht den alten Schlüssel (dann wie in Schritt 2 neu starten). Den alten
deshalb aufbewahren, solange es solche Sicherungen gibt. Nach einem Leck heißt das auch: Diese
Sicherungen sind so gefährdet wie der alte Schlüssel.

### Schlüsselspeicher der Matrix-Anbindung (LLH-2094)

Die Anbindung „Matrix“ (Ausgang in Matrix-Räume) legt je Anbindung einen Schlüsselspeicher an:
`<Verzeichnis von --db-path>/matrix/<adapter_id>/` (im Abbild `/data/matrix/`). Darin liegen die
SQLite-Dateien des Matrix-SDK (Geräte- und Raumschlüssel, Werte verschlüsselt mit einer
Passphrase aus dem Geheimnisspeicher) und `geraet.json`. **Dieses Verzeichnis ist nie Teil einer
Sicherung**, weder per Weboberfläche noch automatisch, und gehört auch nicht von Hand in eine:
ein reiner Sender verliert ohne es nur die Verifizierung seines alten Geräts.

Nach einem Restore auf einem anderen Rechner, einem Umzug ohne das Verzeichnis oder nach seinem
Verlust meldet „Verbindung prüfen“ an der Anbindung „Schlüssel passen nicht zum Gerät des
Tokens. Ein neues Access-Token anlegen.“ (`schluessel_passen_nicht`). Abhilfe: im Bot-Konto ein **neues Access-Token** anlegen (neue
Anmeldung, also ein neues Gerät) und an der Anbindung setzen; der Server legt den Speicher neu
an. Ein Token, das aus Element (oder einem anderen Client) kopiert ist, gehört dessen Gerät und
führt zum selben Fehler: der Bot braucht ein eigenes, frisches Token. Empfänger sehen danach ein
neues, nicht verifiziertes Gerät des Bots; alte Sitzungen räumt man im Bot-Konto auf
(Anwenderkapitel „Anbindungen“). Wer das Verzeichnis bei einem Umzug mitnimmt, nimmt es samt
derselben Datenbank und demselben `LIFELINE_GEHEIMNIS_SCHLUESSEL` mit, sonst lässt es sich nicht
öffnen.

### „Auf der Datenbank ist noch eine Verbindung offen"

Liegen `-wal`/`-shm` neben der Ziel-Datenbank, bricht der Restore ab. Diese Dateien
existieren, solange eine Verbindung offen ist — ein Restore über eine **laufende**
Datenbank beschädigt sie.

Nach einem **Absturz** bleiben sie allerdings verwaist liegen, und genau dann will man
wiederherstellen. Diese beiden Fälle sind von außen nicht unterscheidbar, deshalb
entscheidet der Mensch:

```bash
lifeline-hub --db-path … restore --from … --force --server-gestoppt
```

`--server-gestoppt` ist die Zusicherung, dass wirklich kein Prozess mehr auf der Datenbank
arbeitet. Vorher sicherstellen, dass der Dienst beendet ist (`systemctl status …`,
`ps aux | grep lifeline-hub`).

> Warum keine automatische Erkennung? Sie wurde gemessen und verworfen: `flock` interagiert
> nicht mit SQLites POSIX-Locks, und ein `BEGIN EXCLUSIVE` gelingt bei einer offenen, aber
> untätigen Verbindung ebenfalls — ein laufender, gerade nicht schreibender Server wäre
> damit unsichtbar geblieben.

**Variante B — manuell** (nur Klartext; eine `.age`-Sicherung vorher mit
`age -d -i lifeline-sicherung.key -o lifeline-backup.sqlite …age` entschlüsseln):

1. Server stoppen.
2. Aktuelle DB beiseitelegen und WAL-/SHM-Dateien entfernen:
   ```bash
   mv /var/lib/lifeline/lifeline.db /var/lib/lifeline/lifeline.db.alt
   rm -f /var/lib/lifeline/lifeline.db-wal /var/lib/lifeline/lifeline.db-shm
   ```
3. Sicherung an die Stelle der DB kopieren:
   ```bash
   cp /mnt/usb/lifeline-backup.sqlite /var/lib/lifeline/lifeline.db
   ```
4. Server starten.

Das Entfernen der `-wal`/`-shm`-Dateien ist wichtig: Eine alte WAL-Datei würde
sonst mit der zurückgespielten DB vermischt.

**Vorgemerktes auf den Geräten** (LLH-2205,
[ADR-0128](../architektur/entscheidungen/ADR-0128-browserspeicher-ist-an-die-instanz-gebunden.md)):
Die Sicherung enthält die Identität der Instanz (`instanz_identitaet`), und an ihr hängt die
Speicherkennung, mit der Browser ihre Warteschlange, Entwürfe und das Lagebild binden. Nach dem
Zurückspielen derselben Instanz bleibt die Kennung gleich: Tablets senden, was sie offline
vorgemerkt haben, wie gewohnt nach. Eine **Kopie, die als zweite Instanz** neben dem Original
läuft, trägt dagegen dieselbe Kennung (und dieselbe Kopplungsidentität) wie das Original;
Geräte, die beide unter derselben Adresse öffnen, könnten Vorgemerktes an die falsche senden. Eine
solche Kopie braucht eine neue Instanzidentität; einen Befehl dafür gibt es noch nicht, sie ist
deshalb nicht vorgesehen.

### Gekoppelte Instanz zurückspielen (LLH-1708)

Ist die Instanz mit einer anderen gekoppelt (ELW und Hub), gleichen beide die Führungsakten nach
dem Zurückspielen von selbst ab. Ein Eingriff ist nicht nötig, gleich ob die Sicherung über
`restore` oder von Hand eingespielt wurde:

- Einsätze, die die zurückgespielte Instanz danach anlegt oder ändert, erreichen das Gegenüber mit
  den nächsten Meldungen, auch bei mehreren Kopplungen.
- Akten, die ein zurückgespielter Hub mit der Sicherung verloren hat, schickt der ELW mit den
  nächsten Meldungen erneut. Das gilt auch, wenn der ELW während des Ausfalls weitergearbeitet hat.
- Unterschriftsschlüssel und Stammdaten-Zeilen, die ein zurückgespielter Hub mit der Sicherung
  verloren hat, räumt der ELW selbst ab (LLH-1871): Ein solcher Schlüssel gilt dort nach der
  nächsten Meldung als widerrufen, eine solche Zeile wird gelöscht, außer Dienst genommen oder,
  bei Konten, deaktiviert. Die Seite „Instanzkopplung“ am ELW nennt beides als Hinweis. Vergibt
  der Hub die Nummer eines verlorenen Schlüssels oder einer verlorenen Zeile neu, bevor sich der
  ELW meldet, räumt der ELW sie nicht ab: Der neue Inhalt ersetzt den alten mit der nächsten
  Lieferung, und den alten Schlüssel führt der ELW dann als widerrufen (Abschnitt
  „Unterschriftsschlüssel und Stammdaten“ unten).

**Hinweis an der Kopplung.** Nach dem Zurückspielen erscheint auf der Seite „Instanzkopplung“ meist
der Hinweis „… hat schon spätere Führungsakten quittiert, als diese Instanz vergeben hat (aus einer
Sicherung zurückgespielt?)“, an weiteren Kopplungen „Der Zähler der Führungsakten lag unter einer
Quittung …“. Das ist kein Fehler, sondern die Bestätigung, dass die Instanz den Rückstand erkannt
hat und die Akten erneut schickt. Der Hinweis erscheint auch bei richtiger Uhr, weil der Zähler bis
zur ersten Änderung auf dem Stand der Sicherung steht. Er bleibt stehen, bis ein neuerer Hinweis ihn
ersetzt.

**Grenzen:**

- **Die Uhr des Servers muss stimmen.** Der Stand der Führungsakten folgt der Uhr. Geht sie nach und
  vergibt die Instanz vor ihrer ersten Meldung mehr Änderungen, als verloren gingen, erreicht eine
  Akte das Gegenüber erst mit ihrer nächsten Änderung. Bei mehreren Kopplungen kann das in seltenen
  Fällen auch schon früher eintreten.
- **Sicherung von vor der ersten Übernahme.** Stammt die Sicherung eines Hubs aus der Zeit, bevor er
  die erste Akte des ELW übernommen hatte, kommen die verlorenen Akten erst mit ihrer nächsten
  Änderung.
- **Gegenstelle älteren Stands.** Läuft eine Seite mit einer Version vor LLH-1708, wirken die
  Verbesserungen nur teilweise. Beide Seiten zu aktualisieren behebt das.

Herleitung:
`openspec/changes/archive/2026-11-12-xi5ugyt8-fuehrung-stand-nach-restore/design.md` und
`openspec/changes/archive/2026-11-13-n2ge2224-reste-nach-restore-abraeumen/design.md`.

#### Unterschriftsschlüssel und Stammdaten (LLH-1853)

Auch die Unterschriftsschlüssel und die Stammdaten, die ein Hub an seine ELW verteilt, fließen nach
dem Zurückspielen des Hubs ohne Eingriff weiter:

- Schlüssel, die danach registriert, gegengezeichnet oder widerrufen werden, erreichen den ELW mit
  den nächsten Meldungen. Ein Widerruf gilt dort also auch nach dem Zurückspielen.
- Stammdaten, die danach am Hub geändert werden, erreichen den ELW mit den nächsten Meldungen. Dafür
  hebt der Server beim Start den Zähler der Stammdaten-Änderungen auf die Uhrzeit.
- Bekommt ein neuer Schlüssel am Hub dieselbe Nummer wie einer, der mit der Sicherung verloren
  ging, führt der ELW den alten als widerrufen und den neuen als „wartet auf Bestätigung“.
- Kennt der ELW schon Stände, die der zurückgespielte Hub nicht mehr hat, erkennt der Hub den
  Rückstand an der nächsten Meldung und schickt die Schlüssel bzw. die Stammdaten der Org einmal
  ganz. Das geschieht meist auch bei richtiger Uhr, solange am Hub seit dem Zurückspielen nichts
  geändert wurde, und es fängt eine nachgehende Uhr ab. Die Kopplung zeigt dann „… kennt schon
  spätere Stände, als diese Instanz vergeben hat (aus einer Sicherung zurückgespielt?). Erneut an …
  gehen: Unterschriftsschlüssel, Stammdaten.“ Das ist kein Fehler.

**Grenzen:**

- **Verlorene Einträge** räumt der ELW selbst ab, siehe oben (LLH-1871). Die Liste der Stammdaten
  geht erst, wenn der ELW alle Änderungen hat, also meist eine Meldung nach der vollen Lieferung.
- **Die Uhr des Servers muss stimmen.** Geht sie nach und ändert der Hub vor der ersten Meldung
  mindestens so viel, wie verloren ging, kommt eine Änderung erst mit ihrer nächsten. Für
  Stammdaten hilft dann „Erneut abgleichen“ am ELW.
- **VM-Snapshot mit laufendem Server.** Ohne Neustart springt der Zähler der Stammdaten nicht; es
  gilt dasselbe wie bei nachgehender Uhr. Nach einem Snapshot steht die Uhr außerdem oft kurz
  zurück. Stellt sie sich vor der nächsten Meldung des ELW über die verlorenen Stände, und folgt
  noch eine Schlüsselaktion, kommt ein Widerruf aus dieser Zeit am ELW erst über den Bestand der
  Schlüssel an (LLH-1871), ein neuer Schlüssel gar nicht. Server nach einem Snapshot neu starten
  und den ELW sich melden lassen, bevor Schlüssel geändert werden.
- **Mehrere ELW.** Hatte ein zweiter ELW weiter übernommen als der zuerst meldende, kann er einzelne
  der erneut geschickten Änderungen verpassen. Was der Hub nicht mehr führt, räumt aber auch er ab
  (LLH-1871).

Herleitung: `openspec/changes/archive/2026-11-13-cz5332jn-unterschrift-stammdaten-nach-restore/design.md`.

## Kopie als zweite Instanz betreiben (LLH-2378)

Wer eine Sicherung nicht zurückspielt, sondern daraus eine **zweite** Instanz aufsetzt (etwa einen
weiteren ELW mit denselben Stammdaten), muss ihr vor dem ersten Start eine eigene Identität geben.
Sonst trägt die Kopie Kennung und Schlüssel des Originals: Gekoppelte Instanzen hielten sie für das
Original, und Browser unter derselben Adresse (mehrere ELW unter `elw.local`) könnten Vormerkungen
der einen an die andere senden (ADR-0179).

```bash
# Auf dem Rechner der Kopie, Server gestoppt:
lifeline-hub --db-path /var/lib/lifeline/lifeline.db restore --from /mnt/usb/lifeline-backup.sqlite --force
lifeline-hub --db-path /var/lib/lifeline/lifeline.db instanz-identitaet-erneuern --server-gestoppt
# Server starten.
```

Das Kommando

- erzeugt eine neue Kennung und ein neues Schlüsselpaar; der Schlüssel für verteilte Kontogeheimnisse und
  die Schalter der Instanz bleiben,
- beendet alle Sitzungen, auch die gekoppelter Geräte (die Kopie trüge sonst die Anmeldungen des
  Originals),
- schreibt je Organisation „Instanzidentität erneuert“ ins Zugangsprotokoll, mit dem neuen
  Fingerabdruck,
- lässt Kopplungen zu anderen Instanzen stehen und nennt ihre Zahl. Die Gegenstellen kennen nur den
  alten Schlüssel: Kopplung auf der Seite „Instanzkopplung“ widerrufen und neu koppeln.

**Nie am Original ausführen.** Gekoppelte Instanzen erkennen das Original danach nicht mehr, und
alle Anmeldungen sind beendet. Am Original ist nichts zu tun; eine Wiederherstellung derselben
Instanz (`restore` ohne Kopie) behält ihre Identität absichtlich.

## Archiv eines Einsatzes einspielen (LLH-1494)

Ein Archivblock aus der Archivakte (`einsatz-…-block-<n>.sqlite.age`, siehe Anwenderdoku
„Aufbewahrung“) lässt sich an einer Installation wieder ansehen. Der Befehl ersetzt nichts und
darf bei laufendem Server laufen. Er migriert die Datenbank nicht und bricht ab, wenn sie nicht
auf dem Stand seiner Version ist: also mit derselben Version aufrufen, mit der der Server läuft.

```bash
lifeline-hub --db-path /var/lib/lifeline/lifeline.db archiv einspielen \
             --datei einsatz-E-2026-0751-block-1.sqlite.age --identitaet archiv-schluessel.txt
# Schlüssel aus dem Passwortmanager
pass show lifeline/archiv | lifeline-hub --db-path … archiv einspielen --datei … --identitaet -
# In eine andere Organisation als die des Einsatzes
lifeline-hub --db-path … archiv einspielen --datei … --identitaet … --org 2
```

- Der Block wird mit einem privaten Archiv-Schlüssel der Organisation geöffnet, neben der
  Datenbank als Zwischendatei (nur für den Dienst lesbar, danach gelöscht, auch bei Strg+C oder
  SIGTERM) entschlüsselt und auf den Stand dieser Version gebracht. Ein Block einer neueren
  Version lässt sich nur dort einspielen. Nach einem harten Abbruch (`kill -9`, Absturz) löscht
  der laufende Server eine liegen gebliebene Zwischendatei, sobald sie 6 Stunden alt ist (Purge-Lauf
  alle 10 Minuten). Bis dahin liegt sie im Klartext neben der Datenbank; wer nicht warten will,
  löscht `lifeline-zwischen-…-einspielen-…` von Hand.
- Der Einsatz erscheint als eigener Einsatz mit dem Band „Aus dem Archiv · bis …“, nur lesbar,
  für Admins und Führungskräfte der Organisation. Ein Skelett desselben Einsatzes bleibt daneben
  unberührt. Offene Einsatzlisten zeigen ihn erst nach dem Neuladen.
- **Nach 7 Tagen** löscht der Purge-Lauf ihn wieder, früher, wenn eine Frist des Blocks
  (Datenkategorie oder Aufbewahrung) eher endet; die Ausgabe nennt das. Das Löschprotokoll nennt
  ihn als Spiegel mit Gegenstelle „Archiv“. Bricht der Befehl nach der Übernahme ab, ist die
  unvollständige Kopie eine Stunde nach Beginn der Übernahme fällig.
- Personen aus dem Archiv stehen als gesperrte Konten mit ihrem damaligen Namen darin. Sie
  erscheinen in keiner Verwaltung, werden nicht Mitglied und gehen mit dem Einsatz. Fahrzeuge,
  Personal, Material und Status gelten nur als dieselben, wenn es sie hier mit derselben Kennung
  und demselben Namen gibt.
- **Organisation:** Ohne `--org` geht der Einsatz in die Organisation mit seiner Kennung, aber
  nur, wenn sie hier denselben Namen trägt wie im Archiv. Sonst bricht der Befehl ab, und
  `--org` nennt die Ziel-Organisation.
- **Abgelehnt** wird ein Block, dessen Aufbewahrung abgelaufen ist. Stammt er von dieser
  Installation (gleiche Kennung, Nummer und Abschlusszeit), muss er hier noch im Archiv stehen:
  Einen Block, den seine Frist oder ein Löschersuchen gelöscht hat, oder einen endgültig
  gelöschten Einsatz spielt der Befehl nicht ein. Vollzieht ein Löschersuchen, während eine Kopie
  hier eingespielt ist, geht sie mit dem nächsten Purge-Lauf. An einer anderen Installation weiß
  er davon nichts; heruntergeladene Blöcke sind beim Löschersuchen mit zu löschen. Ist seit dem Download die Frist einer Datenkategorie
  abgelaufen, schwärzt der Befehl sie vor dem Einspielen; die Ausgabe nennt sie.
- Die Übernahme läuft in einer Transaktion. Ein großer Block hält währenddessen die Schreiber des
  laufenden Servers auf; während eines laufenden Einsatzes besser nicht einspielen.
- Das Zugangsprotokoll hält jedes Einspielen unter „Archiv eingespielt“ fest, in derselben
  Transaktion wie die Übernahme. Beim Befehl steht als Akteur „Befehl archiv einspielen“, in der
  Verwaltung die Person mit ihrer Adresse.

### Ohne Shell: in der Verwaltung (LLH-1711)

Ein System-Admin spielt einen Block auch ohne Shell ein: Verwaltung → Aufbewahrung → „Archiv
einspielen“. Er lädt den Block und den privaten Archiv-Schlüssel hoch, als Datei oder als
eingefügten Text, bei einer geschützten Schlüsseldatei mit Passphrase. Dahinter liegt derselbe
Ablauf wie beim Befehl, mit denselben Ablehnungen und Hinweisen. Es gibt drei Unterschiede:

- **Nur in die eigene Organisation**, und auch nur, wenn sie im Archiv denselben Namen trägt. Ein
  Gegenstück zu `--org` gibt es nicht; dafür bleibt der Befehl.
- **Nicht an einem Hub.** Meldet sich eine andere Instanz bei dieser (eine Kopplung, angebahnt
  oder aktiv, für irgendeine Organisation), fehlt die Funktion, und der Server lehnt mit 422 ab,
  bevor er Block oder Schlüssel liest. Ein privater Archiv-Schlüssel gehört nicht an eine
  öffentlich erreichbare Installation. Widerrufene Kopplungen sperren nicht, eine Direktkopplung
  vor Ort auch nicht (ADR-0051).
- **Bis 256 MiB.** Ein größerer Block ist 413; ihn spielt der Befehl ein. Das Einspielen zählt zur
  Grenze gleichzeitiger Uploads (vier) und läuft im Request: Entschlüsseln, Migrieren und
  Übernehmen eines großen Blocks dauern. Ein vorgeschalteter Reverse-Proxy braucht dafür einen
  Lese-Timeout von einigen Minuten (nginx `proxy_read_timeout`, Caddy `read_timeout`), sonst
  bricht er ab. Der Server merkt den Abbruch und verwirft das Einspielen wie bei Strg+C.

Offene Einsatzlisten der Organisation zeigen einen so eingespielten Einsatz sofort, ohne
Neuladen. Schlüssel und Passphrase liegen nur für den Aufruf im Speicher des Servers. Sie gehen weder in
die Datenbank noch auf die Platte noch ins Log. Den verschlüsselten Block schreibt der Server
während des Uploads in eine Datei `lifeline-zwischen-archiv-0-hochgeladen-…` neben der
Datenbank; sie verschwindet mit dem Aufruf und nach einem Absturz wie die Zwischendatei des
Befehls nach 6 Stunden. Kurz liegt der Block also zweimal auf der Platte, verschlüsselt und
entschlüsselt.

## Löschersuchen für eine Person im Archiv (LLH-1712)

Ein Löschersuchen für **eine Person** an einem archivierten Einsatz stellt der Admin in der
Archivakte, mit der Kennung der Person (`R-042`, `EK-17`, `IT-5`). Nach 24 Stunden vollzieht es
nicht der Purge-Lauf: Der Server hat nur die öffentlichen Archiv-Schlüssel der Organisation und
kann die Blöcke nicht öffnen. Bis zum Vollzug bleibt der Antrag offen, und die Archivakte zeigt
„wartet auf Befehl mit Archiv-Schlüssel“. Vollzogen wird per Befehl auf dem Server, mit einem
privaten Archiv-Schlüssel und mit der Version, mit der der Server läuft:

```bash
lifeline-hub --db-path /var/lib/lifeline/lifeline.db archiv loeschersuchen \
             --identitaet archiv-schluessel.txt
# nur einen Einsatz (ID aus der Adresse der Archivakte)
lifeline-hub --db-path … archiv loeschersuchen --identitaet - --einsatz 751
# nur die Einsätze einer Organisation (ein Schlüssel öffnet nur die Blöcke seiner Organisation)
lifeline-hub --db-path … archiv loeschersuchen --identitaet … --org 2
```

- Jeder Block des Einsatzes wird entschlüsselt (Zwischendatei neben der Datenbank, wie beim
  Einspielen), auf den Stand dieser Version gebracht und die Person darin so geschwärzt wie bei
  einem Löschersuchen am Einsatz. Danach wird der Block an die **heute geprüften**
  Archiv-Schlüssel der Organisation neu verschlüsselt. Ein inzwischen entfernter Schlüssel
  öffnet ihn danach nicht mehr. Nummer und Frist der Blöcke bleiben, alle übrigen Inhalte auch.
- Ersetzt werden die Blöcke erst, wenn alle gebaut sind, in einer Transaktion zusammen mit dem
  Antrag, einem Eintrag im Einsatztagebuch (Aktenzeichen, Kennung, Zahl der Blöcke) und einem
  Eintrag im Zugangsprotokoll („Person im Archiv geschwärzt“), alle ohne Namen. Passt der
  Schlüssel nicht, hat die Organisation keinen geprüften Schlüssel mehr, hat ein zweiter Aufruf
  den Antrag inzwischen vollzogen oder löscht der Purge-Lauf währenddessen einen abgelaufenen
  Block, bleibt alles, wie es war. Der Befehl nennt das; ein späterer Aufruf baut neu.
- **Alte Blöcke:** Ein vor dem Vollzug heruntergeladener Block lässt sich an dieser Installation
  danach nicht mehr einspielen. Eine hier eingespielte Kopie eines alten Blocks geht mit dem
  nächsten Purge-Lauf. Heruntergeladene Blöcke und Kopien an anderen Installationen erreicht der
  Vollzug nicht; sie sind beim Löschersuchen von Hand mit zu löschen.
- Führt die Installation mehrere Organisationen, gehört `--org` dazu: Ohne sie versucht der
  Befehl auch die Einsätze der anderen, scheitert dort am Schlüssel und endet mit einem Fehler,
  obwohl die eigenen vollzogen sind.
- Strg+C oder SIGTERM während des Neubaus brechen ab: Am gerade bearbeiteten Einsatz ändert sich
  nichts, und die Zwischendateien gehen mit; schon gemeldete Einsätze bleiben vollzogen. Kommt
  das Signal während des Ablegens, läuft diese Transaktion zu Ende, und der Befehl hört danach
  auf.
- Der Befehl hält immer nur einen Block im Arbeitsspeicher, braucht aber Platz auf der Platte:
  für den entschlüsselten Block zweimal (`VACUUM` legt eine Kopie an, im Temp-Verzeichnis und
  als Journal neben der Datei), für alle neu verschlüsselten Blöcke des Einsatzes, und während
  des Ablegens noch einmal so viel im Write-Ahead-Log der Datenbank, dazu die genullten Seiten der
  alten Blöcke. Grob gerechnet: dreimal die Größe des Archivs des Einsatzes frei. Fehlt der Platz,
  scheitert die Ablage und wird zurückgerollt; in der Zeit ist die Platte aber auch für den
  laufenden Server voll.

**Kennung finden.** Am archivierten Einsatz gibt es keine Namen mehr. Die Kennung zu einem Namen
liefert die Suche im gültigen Block des Archivs:

```bash
lifeline-hub --db-path … archiv personen --einsatz 751 --identitaet archiv-schluessel.txt \
             --suche "Mustermann"
```

Sie sucht wie die Personensuche der Archivakte (ganze Wörter des Namens, bei Kräften und Anrufen
auch Rufnummern ab sechs Ziffern) und nennt je Treffer Kennung, Art, Erfassungszeit und Namen,
nur im Terminal. Am Archiv ändert sie nichts. Das Zugangsprotokoll hält jede Suche unter „Archiv
durchsucht“ fest, ohne den Suchtext. Der Suchtext steht aber in der Prozessliste und in der
Shell-History; wer das vermeiden will, schaltet die History für den Aufruf ab.

## Archive umschlüsseln (LLH-2638)

Trägt eine Organisation ihren ersten quantensicheren Archiv-Schlüssel (`age1pq1…`) ein und prüft
ihn, gehen neue Blöcke nur noch an ihre pq-Schlüssel (ADR-0190); die Verwaltung markiert die
klassischen mit „Klassisch · nicht genutzt“. Schon archivierte Blöcke liegen weiter an den
Schlüsseln von damals. Sie bringt ein Befehl auf den Stand, mit einem privaten Schlüssel von
damals und mit der Version, mit der der Server läuft:

```bash
lifeline-hub --db-path /var/lib/lifeline/lifeline.db archiv umschluesseln \
             --identitaet archiv-schluessel-alt.txt
# nur einen Einsatz oder nur eine Organisation, wie beim Löschersuchen
lifeline-hub --db-path … archiv umschluesseln --identitaet - --einsatz 751
lifeline-hub --db-path … archiv umschluesseln --identitaet … --org 2
```

- Erfasst wird jeder Block, dessen Schlüssel nicht den heute geprüften der Organisation
  entsprechen. Er wird entschlüsselt und **unverändert** an die geprüften neu verschlüsselt;
  Nummer, Frist und Inhalt bleiben. Danach öffnet ihn der alte Schlüssel nicht mehr: erst
  entfernen, wenn kein Block mehr an ihm liegt.
- Abgelegt wird je Einsatz in einer Transaktion, mit einem Eintrag „Archiv umgeschlüsselt“ im
  Zugangsprotokoll. Passt der Schlüssel nicht oder hat ein zweiter Aufruf den Einsatz inzwischen
  umgeschlüsselt, bleibt alles, wie es war. Ein zweiter Lauf findet nichts mehr.
- Ein vorher heruntergeladener Block lässt sich an dieser Installation danach nicht mehr
  einspielen; ihn neu herunterladen. Eine hier eingespielte Kopie bleibt.
- `--org`, Abbruch mit Strg+C, Zwischendateien und Platzbedarf wie beim Löschersuchen (oben),
  ohne `VACUUM`: grob zweimal die Größe des Archivs des Einsatzes frei.

## Sicherungen und Schwärzung (LFH-725)

Nach Ablauf von Aufbewahrungsfrist und Karenz schwärzt der Server die Personendaten eines
Einsatzes. In der **laufenden Datenbank** sind die Werte danach auch physisch weg: SQLite
überschreibt freigewordenen Platz (`secure_delete = ON`), und nach jeder Schwärzung wird das
Write-Ahead-Log zurückgeschrieben und geleert.

**Sicherungen von vor der Schwärzung enthalten die Personendaten weiter.** Sie werden nicht
nachträglich geschwärzt:

- **Automatische Sicherungen** (Variante C) rotieren heraus. Wie lange eine Sicherung mit
  Personendaten nach der Schwärzung noch liegt, bestimmen `--backup-behalten` ×
  `--backup-intervall-minuten`, mit den Vorgaben 7 × 360 min ≈ 42 h. Die Zeit zählt nur, solange
  der Server läuft und Sicherungen gelingen: rotiert wird erst nach einer erfolgreichen neuen
  Sicherung, und die erste nach dem Start entsteht erst nach einem Intervall. Ein Notebook,
  das nur stundenweise läuft, oder ein volles Sicherungsmedium hält alte Sicherungen also
  länger. Ein früheres `--backup-verzeichnis` rotiert nach einem Wechsel gar nicht mehr und
  ist von Hand zu leeren. Wer die Werte hochsetzt, verlängert die Zeit ebenfalls.
- **Heruntergeladene Sicherungen und CLI-Sicherungen** (Varianten A und B) sowie Kopien
  davon verwaltet der Betreiber. Sie sind nach der Karenz zu vernichten. Der Server kann sie
  nicht erreichen.
- **Wiederherstellen einer älteren Sicherung:** War ein Einsatz in der Sicherung schon zur
  Löschung vorgemerkt, schwärzt ihn der nächste Purge-Lauf (alle 10 Minuten) erneut. Die
  Vormerkung aus der Sicherung gilt dabei, die Karenz beginnt nicht neu. Stammt die
  Sicherung aus der Zeit **vor** der Vormerkung, merkt der Server den Einsatz mit dem Ablauf
  seiner Frist als Zeitpunkt vor (LFH-906). Liegt der Fristablauf mehr als 30 Tage zurück,
  schwärzt derselbe Lauf ihn sofort; sonst läuft nur die Restkarenz, und bis zu ihrem Ende
  kann der Org-Admin ihn wiederherstellen. Das gilt auch für Sicherungen, die vor diesem
  Update entstanden sind.
- **Stillstand des Servers:** Dasselbe gilt, wenn der Server über den Fristablauf hinaus aus
  war, etwa ein Notebook, das wochenlang nicht lief. Die Karenz rechnet ab dem Ablauf der
  Frist; ein Einsatz, dessen Frist plus Karenz in der Zeit verstrichen ist, wird beim ersten
  Purge-Lauf nach dem Start geschwärzt. Nur eine Frist, die jemand bewusst in die
  Vergangenheit gesetzt hat, behält die volle Karenz ab dem Setzen.
- **Fristen je Datenkategorie** (LFH-1049): Für die Frist einer Datenkategorie (Behandlung,
  Personenauskunft, Anhänge) gilt bei Restore und Stillstand dasselbe. Die Kategorie wird mit
  dem Ablauf ihrer Frist als Zeitpunkt vorgemerkt, und ihre Karenz beginnt nicht neu.
- **Endgültig gelöschte Skelette** (LFH-750, nur mit einer Skelett-Frist der Organisation):
  Eine Sicherung von vor der Löschung bringt das Skelett samt ETB zurück. Der nächste
  Purge-Lauf löscht es erneut, denn die Frist ergibt sich aus Abschluss und Org-Einstellung.
  Hat jemand die Skelett-Frist inzwischen geleert, bleibt das zurückgespielte Skelett erhalten.

**Erster Start nach dem Update auf LFH-725:** Der Server baut die Datenbank einmal per
`VACUUM` neu auf. Dabei verschwinden auch Reste früherer Schwärzungen und gelöschter Anhänge.
Das dauert je nach Größe (Anhänge!) Sekunden bis Minuten und braucht vorübergehend freien
Platz bis zur doppelten Größe der Datenbank (eine temporäre Kopie, meist unter `/var/tmp`,
und das Write-Ahead-Log neben der Datenbank). Das Log meldet Beginn und Ende. Scheitert es, startet der Server trotzdem, meldet den Fehler im
Log („Einmaliger Neuaufbau des Altbestands …“) und versucht es beim nächsten Start erneut.

**Unterhalb von SQLite** kann die Anwendung nichts überschreiben: Gibt das Dateisystem Blöcke
frei, etwa beim Kürzen des Write-Ahead-Logs, beim Schrumpfen der Datenbank oder beim Löschen
rotierter Sicherungen, bleibt ihr Inhalt bis zur Wiederverwendung auf dem Datenträger. Dazu
kommen Journal des Dateisystems, Wear-Leveling von SSD und SD-Karte und Swap. Dagegen hilft
eine Verschlüsselung des Datenträgers, auch des Sicherungsmediums. Sie ist Pflicht
(packaging.md, „Datenträgerverschlüsselung ist Pflicht“). Verschlüsselte Sicherungen
(LFH-1002) schützen zusätzlich den Inhalt auf dem Sicherungsmedium; die Klartext-Zwischenkopie
liegt nur kurz neben der Datenbank.
