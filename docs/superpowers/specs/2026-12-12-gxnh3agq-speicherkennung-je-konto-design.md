# LLH-2378 Design: Speicherkennung je Konto und neue Identität für geklonte Instanzen

Stand 12.12.2026, alpha `3d49d334`, freigegeben von Ruben am 12.12. Folge aus LLH-2205 (ADR-0128, #1909). Zunder: https://zunder.rubeen.dev/#/aufgabe/gxnh3agqpyhiwwb8h1m3ukpa

## Befund: Wird `benutzer.id` wiedervergeben?

**Ja.** `benutzer.id` ist `INTEGER PRIMARY KEY` ohne `AUTOINCREMENT` (`migrations/0002_auth.sql`).
SQLite vergibt dann `max(id) + 1`: Wird das Konto mit der höchsten ID gelöscht, bekommt das
nächste neue Konto dieselbe ID. Zwei Wege führen im Betrieb dahin:

1. **Löschen im Betrieb:** `einsatz::archiv::einspielen::konten_aufraeumen` (Purge-Takt) löscht
   die Platzhalter-Konten abgeräumter eingespielter Einsätze per `DELETE FROM benutzer`.
   Die Benutzerverwaltung löscht keine Konten (nur deaktivieren).
2. **Wiederherstellung einer älteren Sicherung:** Konten, die nach der Sicherung angelegt
   wurden, verschwinden; das nächste neue Konto bekommt ihre ID. Die Speicherkennung bleibt bei
   einer Wiederherstellung absichtlich gleich (ADR-0128). Vormerkungen des verschwundenen Kontos
   gingen dann als die des neuen hinaus. `AUTOINCREMENT` allein hilft hier nicht, weil
   `sqlite_sequence` mit zurückgespielt wird.

## Ansätze

- **A (Empfehlung): Konto-UUID in die Speicherkennung einrechnen.** Jedes Konto bekommt eine
  feste, zufällige `benutzer.konto_kennung` (UUID, eindeutig, nie geändert). `/api/auth/me`
  liefert als `speicher_kennung` dann SHA-256(`"lifeline-speicher\0"` ‖ Instanzkennung ‖ `"\0"`
  ‖ Konto-UUID), gekürzt auf 32 Hex. Alle Browserspeicher vergleichen schon heute
  (Benutzer-ID, Speicherkennung) über `gleicheIdentitaet`; sie bleiben unverändert und trennen
  danach auch Konten mit gleicher ID. Die UUID selbst verlässt den Server nie (nur gehasht).
- B: UUID als drittes Feld neben ID und Kennung in jedem Speicher (Warteschlange, Entwürfe,
  Lagebild-Kopf, Gerätekonten, Besitzermerker). Gleiche Wirkung, aber jeder Speicher und jeder
  Vergleich ändert sich; mehr Fläche für Fehler. Verworfen.
- C: Nur `AUTOINCREMENT` (Tabellenumbau). Deckt Weg 2 nicht. Verworfen.

## Umsetzung A

**Server**
- Migration: Spalte `benutzer.konto_kennung TEXT`, Bestand per `randomblob` befüllt,
  `UNIQUE`-Index, `AFTER INSERT`-Trigger setzt sie für jedes neue Konto (kein `INSERT` im Code
  muss sich ändern, auch Archiv-Platzhalter und Hub-Lieferungen nicht).
- `identitaet::speicher_kennung(instanz, konto)` statt `(instanz)`; `/me` rechnet sie je Konto.
  Zusätzlich liefert `/me` für den Übergang `speicher_kennung_instanz` (die bisherige Form).
- Riegel `fordere_offline_queue_benutzer`: Der Kopf `X-Offline-Queue-Instanz` muss die Kennung
  **des angemeldeten Kontos** tragen; die bisherige Instanzkennung gilt im Übergang weiter
  (alte Tabs). Dafür bekommt der Guard das Konto statt nur der ID (27 Aufrufer, mechanisch).
- ADR-0179 ersetzt die Ableitungsregel aus ADR-0128; ADR-0128 und
  `frontend/src/offline/AGENTS.md` „Instanzbindung“ werden nachgezogen.

**Frontend (Übergang)**
- Zeilen, Entwürfe, Lagebild-Kopf und Merker mit der **alten Instanzkennung** und gleicher ID
  übernimmt das Konto nach jeder online bestätigten Prüfung und schreibt die neue Kennung ein,
  wie heute den Altbestand ohne Kennung (`queueAltbestandUebernehmen`,
  `entwuerfeAltbestandUebernehmen`). Sonst stünden nach dem Update alle offenen Vormerkungen als
  „nicht zugeordnet“ da.

**Tests (Akzeptanz)**
- Rust: Konto mit höchster ID löschen, neues Konto bekommt dieselbe ID, aber eine andere
  `speicher_kennung`; eine Queue-Anfrage mit der Kennung des alten Kontos endet mit 412 und
  schreibt nichts.
- Vitest: Zeilen der Kennung des gelöschten Kontos (gleiche ID) übernimmt das neue Konto nicht;
  Zeilen mit alter Instanzkennung übernimmt es.

## Geklonte Datenbank: neue Instanzidentität

Neues Kommando `lifeline-hub instanz-identitaet-erneuern --server-gestoppt`:
- erzeugt neue Kennung und neues Ed25519-Schlüsselpaar in `instanz_identitaet`; Archiv-/
  Geheimnisschlüssel (`age_privat`) und Einstellungen der Zeile bleiben;
- beendet alle Sitzungen (die Kopie trägt sonst die Sitzungs-Tokens des Originals);
- löscht keine Kopplungen zu anderen Instanzen (15 Tabellen hängen per Kaskade daran), nennt
  aber ihre Zahl: Die Partner kennen nur den alten Schlüssel, also neu koppeln;
- schreibt einen Eintrag in die Admin-Spur.
Betriebsdoku `docs/betrieb/backup-restore.md`: Abschnitt „Kopie als zweite Instanz betreiben“
(Restore, dann dieses Kommando, dann Server starten und neu koppeln).

## Bilder

Die Änderung hat keine sichtbare Oberfläche. Statt Screenshots: Terminalausgabe des Kommandos
und der Testlauf als Bild im PR.
