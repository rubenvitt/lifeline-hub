# Neue Passwörter gegen bekannte Datenlecks prüfen (LLH-2284)

Zunder: https://zunder.rubeen.dev/#/aufgabe/gyuovtmwfcjsijiy04d30ch1

## Absicht

Ruben am Kapitel „Anmelden und Abmelden“ (30.11.2026): „pws gegen pw-datenbank haveibeenpwned
oder was auch immer vergleichen und unsichere ablehnen – falls verfügbar. sonst annehmen“.

Wer sich selbst ein Passwort wählt, soll keines nehmen können, das aus einem bekannten Datenleck
stammt oder zu den häufigsten Passwörtern gehört. Die Prüfung darf die Anmeldung nie aufhalten:
ist der Dienst nicht erreichbar, gilt das Passwort als angenommen. Das Passwort und sein voller
Hash verlassen den Server nie.

## Ziele

- Ein selbst gewähltes neues Passwort wird abgelehnt, wenn es in der eingebetteten Liste häufiger
  Passwörter steht (immer) oder der Leckdienst es kennt (nur mit Startschalter, nur wenn
  erreichbar).
- Eine klare Meldung, die sagt, warum, und die gleich ist, egal welche Quelle getroffen hat.
- Die Online-Abfrage ist eine ausgehende Verbindung wie die übrigen: eigener Zweck in
  `src/ausgehend.rs`, gedeckelte Antwort über `src/http_begrenzt.rs`, Startschalter in der
  Vorgabe aus, Eintrag in `docs/betrieb/env-registry.md`.

## Nicht-Ziele

- Keine Prüfung des Startpassworts, das ein Admin beim Anlegen vergibt (`POST /api/users`), und
  keine des Bootstrap-Admins (`LIFELINE_ADMIN_PASSWORD`): Ersteres steht unter Änderungszwang
  (LFH-1121), Letzteres entsteht beim Start. Beide prüfen weiter nur die Länge.
- Keine einstellbare Adresse des Leckdienstes, kein eigener Spiegel.
- Keine Stärkemessung (zxcvbn o. ä.), keine Regeln zu Zeichenklassen.
- Keine Frontend-Vorprüfung gegen Liste oder Dienst; der Server entscheidet.
- Mindestlänge in Zeichen: schon erledigt (AUTH-08, `pruefe_passwort_laenge` zählt `chars()`).

## Anti-Ziele

- Ein Ausfall oder eine langsame Antwort des Leckdienstes, die einen Passwortwechsel oder die
  Erstanmeldung blockiert.
- Ein Log, eine Spur oder ein Fehlertext, der Passwort, Hash, Hash-Präfix oder -Suffix enthält.
- Eine Meldung, die verrät, ob die Online-Prüfung eingeschaltet ist.

## Ansätze

1. **Eingebettete Liste immer, Online-Prüfung per Schalter, feste Adresse** — gewählt (Ruben,
   07.12.2026). Ohne Netz schützt die Liste vor den häufigsten Passwörtern; mit Netz deckt der
   Leckdienst die Breite ab. Ein Schalter, eine Adresse, wenig Betrieb.
2. **Nur Online-Prüfung** — verworfen: im Feldbetrieb ohne Internet (Pi im ELW) gäbe es dann
   gar keinen Schutz.
3. **Online-Prüfung mit einstellbarer Adresse (eigener Spiegel)** — verworfen: ein Spiegel der
   Range-API braucht über 30 GB und lohnt für keinen bekannten Betreiber; ein zweiter Schalter
   wäre Pflege ohne Nutzen. Nachrüstbar, wenn jemand ihn braucht.

## Entscheidungen

### Wo geprüft wird

Nur bei selbst gewählten Passwörtern:

- `POST /api/auth/password` — Wechsel im Profil (`passwort_aendern`, `src/routes/auth.rs`).
- `POST /api/auth/password/set` — der Festlegen-Schritt nach Einmalpasswort und Erstanmeldung
  (`passwort_festlegen`, `src/routes/auth.rs`).

### Eine Prüfstelle

Ein neues Modul `src/auth/passwort_pruefung.rs` trägt die Prüfung eines selbst gewählten
Passworts. Es hat zwei Stufen:

- **sofort** (synchron, ohne Netz): Länge (`pruefe_passwort_laenge`, unverändert in
  `src/routes/benutzer.rs`) und eingebettete Liste. Läuft am Anfang des Handlers, wo heute die
  Längenprüfung steht.
- **online** (asynchron, nur mit Schalter): Abfrage beim Leckdienst. Läuft erst, nachdem der
  Handler die Person geprüft hat (altes Passwort richtig bzw. gültiger Festlegen-Schlüssel) und
  unmittelbar bevor der neue Hash geschrieben wird. So fragt kein falscher Versuch den Dienst ab,
  und die Anmelde-Bremse bleibt vor der Abfrage.

Neue Regel in `src/AGENTS.md` (neuer Abschnitt oder Ergänzung von „Benutzername und KDF“): Jedes
selbst gewählte neue Passwort geht durch `passwort_pruefung`; Admin-Anlage und Bootstrap prüfen
nur die Länge.

### Eingebettete Liste

- Quelle: SecLists `Passwords/Common-Credentials/10-million-password-list-top-10000.txt`
  (MIT-Lizenz), gefiltert auf Einträge mit 8 bis 128 Zeichen (kürzere lehnt die Länge ohnehin
  ab), kleingeschrieben, ohne Doppelte. Erwartet: einige Tausend Einträge, unter 60 KB.
- Liegt als Textdatei neben dem Modul, eingebettet per `include_str!`, beim ersten Gebrauch in ein
  `HashSet` (`OnceLock`/`LazyLock`).
- Vergleich: das Passwort kleingeschrieben (`to_lowercase`) gegen die Menge; exakter Treffer.
- Herkunft und Lizenzhinweis im Kopf der Datei bzw. dort, wo das Projekt Fremdlizenzen führt.

### Online-Prüfung (k-Anonymität)

- SHA-1 des Passworts (UTF-8-Bytes), Großbuchstaben-Hex. Neue Abhängigkeit: Crate `sha1`
  (RustCrypto, gleiche Familie wie das vorhandene `sha2`).
- `GET https://api.pwnedpasswords.com/range/<erste 5 Zeichen>` mit Kopf `Add-Padding: true`.
  Nur die 5 Zeichen verlassen den Server; das Auffüllen verbirgt die Antwortgröße.
- Client über `ausgehend::client_builder(Zweck::Leckpruefung)` (neuer Zweck, Kennung
  `LifelineHub-Leckpruefung/…`), ohne Redirects, Zeitlimit 3 s für den ganzen Abruf. Einmal
  gebaut, im `AppState` (oder einem `OnceLock` nach dem Vorbild in `env-registry.md`) gehalten;
  ohne Schalter gibt es keinen Client.
- Antwort über `http_begrenzt::lies_text_begrenzt` (o. ä.) mit neuem Deckel
  `DECKEL_LECKPRUEFUNG` = 256 KiB (aufgefüllte Antworten sind rund 30–40 KB).
- Auswertung: Zeilen `SUFFIX:ANZAHL`; Treffer, wenn ein Suffix (ohne Groß/Klein) gleich ist und
  die Anzahl größer als 0 (Füllzeilen tragen 0).
- **Jeder Fehler nimmt an**: Zeitüberschreitung, Netzfehler, Status ≠ 200, zu große oder
  unlesbare Antwort. Dann eine `tracing::warn!`-Zeile ohne Passwortbezug, gedrosselt über
  `log_drossel`.

### Startschalter

`--passwort-leckpruefung` / `LIFELINE_PASSWORT_LECKPRUEFUNG`, `bool`, Vorgabe aus, Env nur
`true`/`false` (wie `--ios-push`). Eintrag in `docs/betrieb/env-registry.md` unter den
Schaltern, die „Verbindungen ins Internet öffnen“: der Dienst erfährt Zeitpunkt, Quell-IP und die
ersten 5 Zeichen eines SHA-1-Hashes, nicht das Passwort.

### Antwort

- Treffer in Liste oder Dienst: **422** (`AppError::UnprocessableEntity`) mit „Dieses Passwort
  ist aus bekannten Datenlecks bekannt und deshalb unsicher. Bitte ein anderes wählen.“ 422,
  weil das Feld für sich gültig ist und die Ablehnung aus Wissen außerhalb der Anfrage folgt
  (`src/AGENTS.md`, Statuscode-Konvention; vgl. „gleicht dem bisherigen“ → 422).
- `passwort_festlegen` legt bei 422 den Schlüssel wieder ein, wie heute bei „gleicht dem
  bisherigen“, damit die Person ohne neuen Login korrigieren kann.
- Die Spur (`auth_audit`) bekommt keinen neuen Eintrag: abgewiesen wird vor dem Schreiben, wie
  bei den übrigen 4xx der Eingabe.

### Frontend und Doku

- Kein Frontend-Code: Profil-Dialog (`SpeicherFehler`) und Festlegen-Schritt
  (`fehlerText`) zeigen die Meldung des Servers schon. Der Doc-Kommentar von `passwortAendern`
  in `frontend/src/api/auth.ts` nennt die neue 422.
- Anwenderkapitel `anmelden-abmelden` und `profil-sicherheit`: je ein Satz, dass häufige und
  geleakte Passwörter abgelehnt werden.
- Architektur: die neue ausgehende Verbindung in der Kontextabgrenzung (Kapitel 3) nachtragen,
  wenn die Mitänderungsregel aus `docs/architektur/AGENTS.md` es verlangt.

## Tests

- Einheit: Hash/Präfix/Suffix-Zerlegung gegen einen bekannten Vektor (`password` →
  `5BAA6…`); Auswertung der Antwort (Treffer, Füllzeile mit 0, kein Treffer, CRLF/LF,
  Kleinschreibung); Liste trifft `password123`-artige Einträge, unabhängig von Groß/Klein, und
  enthält nichts unter 8 Zeichen.
- Integration (Backend-Bündel Auth): Wechsel und Festlegen mit Listen-Passwort → 422, Schlüssel
  bleibt; mit eingeschalteter Prüfung gegen einen lokalen Stub des Dienstes: Treffer → 422,
  kein Treffer → 204/200, Stub antwortet 500 bzw. gar nicht → angenommen. Der Stub braucht eine
  nur für Tests einstellbare Basisadresse (nicht über `Config`).
- Bestehende Tests, deren neue Passwörter zufällig in der Liste stehen, bekommen andere
  Passwörter.

## Dem Bauenden überlassen

- Name und genaue Signatur der Prüfstelle, Transportweg des Clients (`AppState` oder
  `OnceLock`).
- Wie der Stub in den Integrationstests läuft (vorhandene Muster für Fake-Server nutzen).
- Wo der Lizenzhinweis der Liste steht.
