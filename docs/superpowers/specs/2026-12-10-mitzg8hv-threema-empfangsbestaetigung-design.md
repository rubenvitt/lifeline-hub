# Threema: Empfangs- und Lesebestätigungen über den Callback des Gateways (LLH-2159)

Zunder: https://zunder.rubeen.dev/#/aufgabe/mitzg8hvdbqneafqkcq96j2e
(Nachzug aus LLH-2096, Design-Doc `docs/superpowers/specs/2026-11-28-gq6qs7tg-ausgang-threema-design.md`,
Nicht-Ziel „Empfangen“; ADR-0112)

Stand: 10.12.2026, Entwurf zur Freigabe.

## Absicht

Ein Threema-Versand endet heute bei `uebergeben` („an Threema übergeben“). Die Einsatzleitung weiß
damit nicht, ob das Telefon des Ansprechpartners die Nachricht bekommen hat. Threema schickt
Zustell- und Lesebestätigungen, aber nur an eine **Callback-URL**, die der Betreiber im
Adminbereich des Gateways einträgt. Diese Aufgabe lässt den Hub diesen Callback annehmen und den
Versand auf `zugestellt` setzen, bei einer Lesebestätigung zusätzlich „gelesen“.

## Was das Gateway schickt (Doku, Stand 10.12.2026)

- `POST` an die eingetragene URL, `application/x-www-form-urlencoded`, Felder `from` (Absender-ID),
  `to` (eigene Gateway-ID), `messageId` (16 Hex), `date` (Unix-Zeit), `nonce` (48 Hex), `box`
  (Hex, höchstens 7812 Bytes), `mac` (64 Hex), optional `nickname`.
- `mac = HMAC-SHA256(from‖to‖messageId‖date‖nonce‖box, API-Secret)`, über die Werte so, wie sie
  gesendet wurden (Hex, ohne URL-Kodierung). Erst die MAC prüfen, dann parsen und entschlüsseln.
- Nur HTTPS mit einem Zertifikat einer anerkannten CA. Nur im E2E-Modus und nur, wenn eingehende
  Nachrichten für die ID freigeschaltet sind.
- Antwort **200** gilt als angenommen; alles andere (oder keine Verbindung) wiederholt das Gateway
  **dreimal im Abstand von 5 Minuten**, danach ist die Nachricht verworfen.
- Die URL setzt der Betreiber im Adminbereich von Threema; eine API dafür gibt es nicht.
- Entschlüsselt (`crypto_box_open` mit dem privaten Schlüssel der Anbindung und dem öffentlichen
  des Absenders, Padding wie beim Senden) ist eine **Zustellbestätigung** Typ `0x80`: ein
  Statusbyte (`0x01` empfangen, `0x02` gelesen, `0x03` Zustimmung, `0x04` Ablehnung), danach eine
  oder mehrere Nachrichten-IDs zu je 8 Bytes. Der erste Plan-Schritt gleicht das Format mit der
  E2E-Doku bzw. dem SDK ab.

## Ziele

1. Ein Threema-Versand, dessen Telefon die Nachricht empfängt, zeigt in der Versandliste
   **„zugestellt“**; liest der Empfänger und hat er Lesebestätigungen an, zusätzlich **„gelesen“**
   mit Uhrzeit.
2. Die Anbindung „Threema Gateway“ zeigt die **Callback-URL** zum Kopieren, mit dem Hinweis, wo sie
   bei Threema einzutragen ist und was sie voraussetzt.
3. **Ohne eingetragene URL bleibt alles wie bisher** (`uebergeben`). Das ist auch der Weg für einen
   Hub ohne öffentliche Adresse: er bekommt nie einen Callback, und nichts fehlt ihm.

## Nicht-Ziele

- **Antworten von Empfängern** (Text, Bilder, Dateien): werden mit 200 angenommen und verworfen,
  nicht gespeichert, nicht geloggt. Ein Eingang für Antworten wäre eine eigene Fähigkeit
  (Eingangskorb, Zuordnung zum Einsatz, Aufbewahrung) und eine eigene Aufgabe, falls gewünscht.
- „Zustimmung“/„Ablehnung“ (`0x03`/`0x04`, Daumen hoch/runter): angenommen und ignoriert.
- Ein öffentlicher Zugang für einen Hub ohne öffentliche Adresse (Relais, Tunnel).
- Ein eigener Konfigurationswert für die öffentliche Adresse des Hubs: die Oberfläche baut die
  URL aus der Adresse, unter der der Admin den Hub gerade öffnet.
- Ein ETB-Eintrag für „zugestellt“ oder „gelesen“ (siehe Entscheidung 4).
- Bestätigungen für Teile eines Versands, der nicht `uebergeben` bzw. `zugestellt` ist (wartet auf
  Wiederholung, teilweise zugestellt, fehlgeschlagen).

## Anti-Ziele

- Ein Callback ohne gültige MAC ändert irgendetwas, oder eine ungültige Anfrage wird entschlüsselt.
- Eine Bestätigung von Threema-ID A ändert einen Versand an Threema-ID B (Absender muss die
  Adresse des Versands sein).
- Eine Bestätigung einer Org ändert einen Versand einer anderen Org.
- Secret, privater Schlüssel, Inhalt einer Antwort, `box` oder `nickname` stehen in Log,
  Fehlertext, Antwort, ETB oder Admin-Spur.
- Der Callback ruft selbst ein Netz auf (etwa `pubkeys`): er bleibt rein lokal und schnell.
- Ein Versand springt zurück (`zugestellt` → `uebergeben`) oder „gelesen“ verschwindet.

## Ansätze

**Gewählt: eigene öffentliche Route je Anbindung, die MAC prüft, entschlüsselt und den Versand
direkt fortschreibt; bei noch unbekannter Nachrichten-ID ein Nicht-200, damit das Gateway in 5
Minuten wiederholt.**

Verworfen:
- **Rohdaten des Callbacks in eine Warteschlange, der Lauf prüft und verarbeitet** (das Geheimnis
  bliebe wie heute nur im Lauf). Eine öffentliche Route ohne Anmeldung, die ungeprüfte Daten in
  eine Tabelle schreibt, braucht Deckel und Aufräumen, und jede Bestätigung käme erst mit dem
  nächsten Durchgang an. Die Regel „Geheimnis nur im Lauf“ bekommt stattdessen genau eine
  benannte Ausnahme.
- **Eine Route für alle Orgs, Zuordnung über `to` (Gateway-ID).** Mehrere Orgs könnten dieselbe
  Gateway-ID tragen; die Route müsste mehrere Secrets durchprobieren. Mit der Anbindungs-ID im Pfad
  gibt es genau ein Secret, und die Org steht fest.
- **Unbekannte Bestätigungen zwischenspeichern und später zuordnen.** Der Fall (Bestätigung kommt,
  bevor der Lauf die Nachrichten-IDs geschrieben hat) ist selten und kurz; die Wiederholung des
  Gateways nach 5 Minuten deckt ihn ohne eigene Tabelle.
- **Lesen als eigener Zustand `gelesen`.** Bräuchte einen Tabellenumbau für den CHECK auf
  `ausgang.zustand`; eine Spalte `gelesen_at` reicht, „gelesen“ ist eine Angabe am zugestellten
  Versand.

## Entwurf

### 1. Route

- `POST /api/integrations/{anbindung_id}/threema-callback` (englisch nach ADR-0097; Wörter ins
  Glossar `scripts/api-routen-woerter.tsv`, falls nötig). Ohne Sitzung, ohne Cookie.
  Die Herkunftsprüfung lässt sie durch (das Gateway schickt weder `Origin` noch
  `Sec-Fetch-Site`); sie bekommt keine Ausnahme davon.
- Eigenes `DefaultBodyLimit` (32 KiB; `box` ist höchstens 15 624 Hex-Zeichen). Zulassung wie
  die anderen öffentlichen POST-Routen (`csp_reports`, `client_fehler`); ob sie in
  `zulassung::OHNE_ZULASSUNGSGRENZE` gehört, entscheidet der Plan am Code.
- **Ablauf:**
  1. Anbindung laden; fehlt sie oder ist sie keine Threema-Anbindung → 404.
  2. Formular lesen; fehlt ein Pflichtfeld oder ist eines kein gültiges Hex der erwarteten Länge
     → 400.
  3. Secret der Anbindung lesen (neue Funktion neben `adapter::lauf::zugang_fuer_versand`, siehe
     Abschnitt 5) und die MAC in konstanter Zeit prüfen (`hmac::Mac::verify_slice`). Falsch →
     **401**, keine weitere Arbeit. `to` muss die Gateway-ID der Anbindung sein, sonst 401.
  4. Öffentlichen Schlüssel des Absenders aus `org_threema_schluessel` (gemerkt beim ersten
     Versand an ihn). **Kein Eintrag** → 404 (Wiederholung durch das Gateway; deckt den Fall,
     dass der Lauf den Schlüssel noch nicht geschrieben hat; ein Fremder bekommt so nie eine
     Netzabfrage ausgelöst).
  5. Entschlüsseln (`adapter::threema::krypto`, Umkehr des Sendens: `crypto_box_open`, Padding
     entfernen). Scheitert es → 400.
  6. Typ `0x80` mit Status `0x01` oder `0x02`: Nachrichten-IDs zuordnen (Abschnitt 2). Jeder
     andere Typ oder Status → 200, nichts weiter.
- Eine wiederholte, schon verarbeitete Bestätigung ändert nichts und antwortet 200 (idempotent).
  Ein Mitschnitt, der erneut abgespielt wird, kann deshalb nichts anrichten; einen eigenen
  Wiederholungsschutz über `date` gibt es nicht.
- Log: höchstens eine Zeile je Ablehnung ohne Wert aus der Anfrage (Muster `log_drossel`), nie
  `from`, `box`, `nickname`.

### 2. Zuordnen und Fortschreiben (`ausgang::repo`)

- Eine Nachrichten-ID (16 Hex, kleingeschrieben wie `send_e2e` sie liefert) gehört zu einem Versand,
  wenn `ausgang_teil.event_id` sie trägt und der Versand in der Org der Anbindung liegt, Kanal
  `threema` hat und seine `adresse` gleich `from` ist.
- In **einer** Transaktion je Callback:
  - Status `0x01` (empfangen): `uebergeben` → `zugestellt`, `zugestellt_at` = Zeitpunkt des
    Eingangs (nicht `date` des Absenders, dessen Uhr nicht unsere ist).
  - Status `0x02` (gelesen): `gelesen_at` setzen, falls leer; ist der Versand noch `uebergeben`,
    wird er dabei auch `zugestellt` (gelesen heißt empfangen).
  - Andere Zustände bleiben unberührt.
- Ein Versand mit mehreren Teilen (geteilter Text, Anlagen) wird mit der ersten Bestätigung
  irgendeines seiner Teile `zugestellt` bzw. „gelesen“. *(Eigene Wahl: die Teile gehen in einem
  Zug an dasselbe Telefon; eine Einzelanzeige je Teil hilft der Einsatzleitung nicht.)*
- **Antwort:** Mindestens eine ID gehört zu einem Versand der Org → 200. **Keine** gehört dazu →
  404, damit das Gateway in 5 Minuten wiederholt (der Lauf schreibt die IDs erst nach dem letzten
  Teil). Nach drei Wiederholungen verwirft das Gateway; eine Bestätigung für eine Nachricht, die
  nicht vom Hub stammt oder deren Versand gelöscht ist, kostet so höchstens vier Anfragen.
- Nach dem Commit `live.publiziere` wie der Lauf, damit die Versandliste ohne Neuladen umspringt.
  Kein ETB-Eintrag (Entscheidung 4).

### 3. Migration (nächste freie Nummer)

- `ALTER TABLE ausgang ADD COLUMN gelesen_at TEXT` (nur Threema setzt sie).
- `CREATE INDEX … ON ausgang_teil(event_id)` für die Zuordnung.
- Kein Tabellenumbau; `ausgang` bleibt in `instanz::spiegel::art::AUSGENOMMEN`. „Erneut senden“
  leert `gelesen_at` wie `zugestellt_at`.

### 4. Wire und Oberfläche

- Versand bekommt `read_at` (optional) neben `delivered_at`; Typ-Codegen mitziehen.
- **Versandliste:** Threema zeigt „zugestellt“ wie das Fax, dazu „gelesen HH:MM“, wenn
  `read_at` gesetzt ist. Der Text „an Threema übergeben“ bleibt für alle ohne Bestätigung.
- **Anbindung „Threema Gateway“** (bestehendes Paneel): ein Feld „Callback-URL“ zum Kopieren
  (`{window.location.origin}/api/integrations/{id}/threema-callback`) mit dem Hinweis:
  „Im Adminbereich von Threema bei dieser Gateway-ID als Callback eintragen und eingehende
  Nachrichten einschalten. Threema erreicht den Hub nur über HTTPS mit einem öffentlichen
  Zertifikat; ohne das bleiben Versände bei ‚übergeben‘.“ Wortlaut nach `frontend/AGENTS.md`.
- Kein Merker „Callback eingerichtet“: der Hub kann nicht prüfen, was bei Threema eingetragen ist.

### 5. Regeln, Entscheidung, Doku

- **Neue ADR** (nächste freie Nummer, `vorgeschlagen`, präzisiert ADR-0112): Threema-Bestätigungen
  kommen über eine öffentliche Route je Anbindung, nur nach gültiger MAC, ohne Netzabfrage, nur
  für Versände an genau den Absender; Antworten werden verworfen.
- **`src/AGENTS.md`, „Ausgang an Menschen“:** die Regel „Geheimnis nur über
  `zugang_fuer_versand`, und das nur im Lauf“ bekommt die eine Ausnahme: der Threema-Callback liest
  Secret und privaten Schlüssel seiner Anbindung über eine eigene Funktion in `adapter::lauf`
  (etwa `zugang_fuer_callback`). „Zugestellt erst nach Rückfrage (nur Fax)“ wird um Threema
  (per Callback) ergänzt; der Kommentar an `VersandZustand::Zugestellt` ebenso.
- `docs/architektur`: Laufzeitsicht „Versand“ um den Callback, Querschnitt Ausgang.
- `docs/anwender`: Anbindungen (Callback eintragen, Voraussetzungen), Senden (wann „zugestellt“
  und „gelesen“ erscheinen; ohne Callback bleibt „übergeben“).

## Testbarkeit

- **Route:** gültige MAC mit Bestätigung `0x01` → 200, Versand `zugestellt`; `0x02` → `gelesen_at`
  und `zugestellt`; falsche MAC → 401 und nichts geändert; `to` fremd → 401; Pflichtfeld fehlt /
  Hex kaputt → 400; Anbindung einer anderen Org bzw. unbekannt → 404; Absender ohne gemerkten
  Schlüssel → 404; unbekannte Nachrichten-ID → 404; Absender ≠ Adresse des Versands → keine
  Änderung; Textnachricht → 200, nichts gespeichert; zweimal dieselbe Bestätigung → 200, keine
  zweite Änderung; Versand `fehlgeschlagen`/`wartet` bleibt.
- **Krypto:** Entschlüsseln dessen, was `krypto` beim Senden erzeugt (Rundreise), Padding
  entfernen, kaputtes Padding → Fehler; Bestätigung mit mehreren IDs parsen.
- **Kein Geheimnis im Log:** Test wie `kein_fehler_traegt_das_secret`.
- **Frontend:** Versandliste mit `read_at`; Callback-URL im Paneel.
- **Handprobe** mit einer echten Gateway-ID, wenn ein Zugang und ein öffentlich erreichbarer Hub
  zur Verfügung stehen; sonst steht im PR, dass sie fehlt.

## Dem Builder überlassen

- Modulschnitt (`adapter::threema::callback` o. ä.), Funktionsnamen, ob die Route in
  `routes/ausgang.rs` oder einer eigenen Datei liegt.
- Wie die Routen-Wörter ins Glossar kommen.
- Wortlaut von Hinweis und Anzeige.
