# LLH-2635 Archiv für Tester nutzbar machen – Design

Stand: alpha `30da3573`, 20.12.2026.

## Ausgangslage (aus dem Code gelesen)

- **Die Schlüsselprobe gibt es schon** (LLH-1494): Beim Eintragen verschlüsselt der Server einen
  achtstelligen Code an den neuen Schlüssel; erst wer ihn mit `age -d` öffnet und eingibt, hat einen
  *geprüften* Schlüssel, und nur geprüfte Schlüssel lösen das Archiv aus. Die Probe aus der Aufgabe
  („bevor er wirkt“) ist also da. Sie belegt aber nur, dass der private Schlüssel **am Tag des
  Eintragens** da war.
- **Die Lücke ist die fehlende Karenz.** `archiv::archivieren` legt die Blöcke ab und schwärzt in
  derselben Transaktion (`schwaerze_nach_archiv_tx`: `geloescht_at = geschwaerzt_at = jetzt`). Der
  Kommentar dort sagt es: „ohne Karenz: die Karenz dient dem Wiederherstellen, und das geht jetzt über
  das Archiv“. Ist der private Schlüssel bis dahin weg (Datei gelöscht, Tester-Rechner neu
  aufgesetzt) oder ist ein Block defekt, ist der Einsatz im selben Moment verloren.

## Vorschlag

### 1. Archivieren merkt vor, die Schwärzung kommt nach der Karenz

Am Ende der Nachbereitung legt der Server die Blöcke wie bisher ab, **merkt den Einsatz aber nur zur
Löschung vor** (`geloescht_at`), ohne zu schwärzen. Die Schwärzung macht dann Phase B nach der
normalen Karenz von **30 Tagen** (`KARENZ_TAGE`), wie bei jedem anderen vorgemerkten Einsatz.

- In der Karenz ist der Einsatz gesperrt wie jeder vorgemerkte; es gibt die Archivakte, und das
  Paneel „Archiv“ steht schon dort mit „Herunterladen“.
- Einsatztagebuch: „Nachbereitung abgelaufen; archiviert in n Blöcken an m Archiv-Schlüssel(n).
  Schwärzung nach der Karenz am …“. Die Schwärzung schreibt wie heute ihren Eintrag.
- Der Klartext ist in der Karenz unverändert (der Einsatz ist gesperrt), der Block bleibt also
  deckungsgleich.
- Eine Kategorie-Frist, die in der Karenz abläuft, läuft wie heute; der Block hat sie ohnehin schon
  berücksichtigt.

### 2. Wiederherstellen in der Karenz verwirft das Archiv

„Wiederherstellen“ (gibt es schon für vorgemerkte Einsätze) hebt die Vormerkung auf, setzt die
neue Frist und **löscht die Blöcke** (eine eingespielte Kopie geht mit, wie beim Löschersuchen).
Damit der Einsatz nicht im nächsten Lauf (10 min) wieder archiviert wird, **entfällt die
Nachbereitung** (`nachbereitung_bis = NULL`): Der Einsatz bleibt an der Installation, bis jemand
im Paneel „Nachbereitung“ ein neues Ende setzt. Der Dialog sagt das.

Typischer Weg eines Testers: Schlüssel verloren → neuen Schlüssel eintragen und prüfen, alten
entfernen → Einsatz wiederherstellen → Nachbereitung neu setzen → Archiv entsteht an den neuen
Schlüssel.

### 3. Prüfen in der Karenz

- Die Archivakte nennt im Paneel „Archiv“ „Schwärzung am …“ (Ende der Karenz).
- Die System-Admins der Organisation bekommen einen Eingang **„Einsatz archiviert“** (Org-Art wie
  „Einsatz ohne Aufbewahrungsfrist“), der in die Archivakte springt. Erledigt ist er für alle mit dem
  ersten Download des Blocks.
- Wer prüfen will, lädt herunter und öffnet mit `age -d -i …`; an einer Einzelinstallation geht auch
  „Archiv einspielen“ (die Kopie bekommt eine eigene Kennung `archiv/…`, stört den vorgemerkten
  Einsatz also nicht).
- Keine zweite Probe, keine Bestätigung als Bedingung der Schwärzung.

### 4. Löschersuchen in der Karenz

Der Server hat in der Karenz noch den Klartext, braucht also keinen Archiv-Schlüssel:

- **Einsatz:** schwärzt sofort (wie heute für nicht archivierte) und löscht alle Blöcke.
- **Person:** wird nach 24 h im Klartext geschwärzt wie bei einem nicht archivierten Einsatz; danach
  baut der Server die Blöcke aus dem Klartext neu (gleiche Nummern und Fristen, an die heute
  geprüften Schlüssel). Der Befehl `archiv loeschersuchen` wird erst nach der Karenz nötig.

### 5. Doku und Beta

- Kapitel `aufbewahrung`: „Archiv nach der Nachbereitung“ (Karenz statt „sofort, ohne Karenz“),
  „Der Weg eines Einsatzes“, „Archiv-Schlüssel einrichten“ (Hinweis: Schlüssel in der Karenz prüfen),
  Wiederherstellen und Löschersuchen in der Karenz.
- `docs/betrieb/beta-einweisung.md`: Punkt „Keinen Archiv-Schlüssel eintragen“ wird „Archiv-Schlüssel
  nur mit Probe; nach dem ersten Archiv binnen 30 Tagen herunterladen und öffnen“; Zeile „Archiv“ in
  der Grenzen-Tabelle und die Rückmelde-Mail („kein Archiv-Schlüssel“) anpassen.
- ADR: neue Entscheidung „Archivieren schwärzt erst nach der Karenz“ (ersetzt die Aussage aus
  LLH-1494 D9), Nummer aus der Vergabe.
- Spalten gibt es alle. Abweichung bei der Umsetzung: Die neue Benachrichtigungsart braucht eine
  Migration (`0477_einsatz_archiviert.sql`), weil die Tabelle `benachrichtigung` ihre Arten per
  CHECK prüft (Neubau nach Muster 0472). Rust-Tests für Archivieren, Phase B, Wiederherstellen,
  Löschersuchen; Vitest für Paneel und Dialog; Bilder Archivakte in der Karenz und Wiederherstellen.

## Verworfen (zur Wahl in den Fragen)

- Eigene kürzere Archiv-Karenz (7 Tage), Einsatz lesbar statt gesperrt: neuer Zustand neben
  „vorgemerkt“, mehr Code, und 7 Tage sind für Tester knapp.
- Schwärzung erst nach Bestätigung des Archivs (Code im Block): sicherer gegen defekte Blöcke, aber
  ohne Bestätigung bliebe der Klartext unbegrenzt liegen, und die Bestätigung braucht sqlite3 beim
  Admin.
- Archiv beim Löschersuchen in der Karenz verwerfen: eine Person kostete das ganze Archiv.

## Freigabe

Ruben, Zunder 20.12.2026: freigegeben mit „Vormerken + 30 Tage Karenz“, „Archiv weg,
Nachbereitung entfällt“, Eingang „Einsatz archiviert“, „Klartext + Blöcke neu bauen“; dauerhaft,
kein Beta-Schalter; keine zweite Probe. Entscheidung: ADR-0189.
