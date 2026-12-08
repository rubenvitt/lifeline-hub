# Dokumenten-Eingang: Mitarbeit legt ab, Externe laden über wechselnden QR-Code hoch (LLH-2292)

Zunder: https://zunder.rubeen.dev/#/aufgabe/m672hah87xvrzk6kr7n9f33n
Route `entwurf` (E1 Zugang ohne Konto mit mehreren Wegen, E3 Backend und Frontend). Lösungsweg
abgestimmt am 07.12.2026: alle Punkte nach Empfehlung, die vier offenen Fragen (Mitarbeit,
QR zeigen, Konto hinter Externen, Verwerfen) ausdrücklich beantwortet. ADR:
`docs/architektur/entscheidungen/ADR-0173-externe-laden-ueber-einen-wechselnden-qr-code-ohne-konto-in-den-dokumenten-eingang.md`.

## Absicht

Ruben am Kapitel „Dokumente“ (30.11.2026): „Wir brauchen eine Inbox für Dokumente und alle
Mitarbeiter sollten hinzufügen können. Über den QR-Code, das ist ein Eingang, lädt z.B. die Pol
ohne Account hoch. Der QR-Code ist immer nur kurz gültig und wird regelmäßig neu generiert, auch
auf dem Bildschirm. Ist nach Neugenerieren 5 Min weiter gültig und wird alle 10 min neu generiert
oder so, während der angezeigt wird.“

Im Einsatz kommen Unterlagen von Leuten, die heute nichts ablegen können: die Mitarbeit (ein Foto
der Lage, ein Formular) und Externe ohne Konto (die Polizei hat ein Foto, eine Liste, einen
Lageplan). Bisher läuft das über Messenger und USB-Stick an der Dokumentation vorbei. Der Eingang
nimmt solche Dateien an, ohne dass sie ungeprüft in der Dokumentenablage landen: die Führung
sichtet und übernimmt oder verwirft.

## Befund, der den Entwurf trägt

- Dokumente ablegen dürfen nur Einsatzleitung und Führungspersonal
  (`EinsatzSchreibzugriff<Dokumente>`, `src/routes/dokument.rs`; Frontend `darfImEinsatzSchreiben`,
  `frontend/src/einsatz/schreibrecht.ts`). Für die Mitarbeit gibt es das Erfassungs-Gate
  (`EinsatzErfassungszugriff`, `src/einsatz/kontext.rs`; ADR-0072, Positivliste
  `ERFASSUNGS_HANDLER` in `tests/einsatz_kontext_guard.rs`).
- Jede Datei braucht ein Konto: `anhang.hochgeladen_von`, `einsatz_dokument.abgelegt_von_id` und
  der Akteur des ETB-Eintrags sind Pflicht-Verweise auf `benutzer`. Der Upload-Stapel
  (`transfer::upload_konto`, ADR-0119) bestimmt das Konto über `CurrentUser` und zählt Plätze je
  Konto.
- Vorbild „Zugang ohne Konto“: der Lagebild-Link (`src/lagebild_extern/`): Schlüssel mit Präfix,
  nur SHA-256 gespeichert, Bearer-Kopf, Fehlversuche je IP in `rate_limit::code`
  (`Weg::LagebildLink`), Drossel je Link, Seite `/extern#<schlüssel>` (Schlüssel im Fragment).
  Vorbild „nur schreibend, TLS“: der Einwurf (ADR-0023, `einwurf_allow_http`).
- Vorbild „sichten, übernehmen, verwerfen“: Meldungsvorschläge (LLH-2112,
  `routes::meldung_vorschlag`, `frontend/src/meldungen/MeldungVorschlaege.tsx`).
- Auf einem Spiegel scheitert jedes Schreiben an `einsatz_ist_spiegel` (409); beantragbar sind nur
  ETB-Einträge und Meldungen (`spiegel/antrag.rs`, `BEANTRAGBAR`).
- Dokumente gehen ohne Netz nicht (nichts vorgemerkt, `DokumentAblegenModal.tsx`, Kapitel
  `dokumente`, „Ohne Netz“).

## Ziele

- Ein Eingang je Einsatz vor der Dokumentenablage. Was dort liegt, ist kein Dokument: es steht
  nicht in der Dokumentliste, nicht in der Einsatzakte und nicht im Modulzähler, bis die Führung
  es übernimmt.
- Die Mitarbeit legt Dateien in den Eingang. Einsatzleitung und Führungspersonal legen wie heute
  direkt in die Dokumente ab.
- Einsatzleitung und Führungspersonal sichten den Eingang: übernehmen (wird ein Dokument mit Titel,
  Kategorie, Bezug) oder verwerfen.
- Einsatzleitung und Führungspersonal zeigen einen QR-Code für Externe. Er wechselt alle
  10 Minuten, solange die Anzeige offen ist; ein Code gilt nach seinem Nachfolger noch 5 Minuten.
- Ein Externer lädt mit dem Handy ohne Konto ein Foto hoch; es erscheint im Eingang.
- Ein abgelaufener, gesperrter oder fremder Code nimmt nichts an.

## Nicht-Ziele und Anti-Ziele

- **Kein Lesen über den Code.** Der Code öffnet nichts außer dem Hochladen in den Eingang; die
  Antwort trägt keine Einsatzdaten (wie ADR-0023).
- **Kein QR-Code auf gekoppelten Geräten** (Lagemonitor). Eigene Aufgabe, falls gewollt.
- **Keine eingestellte äußere Adresse.** Der QR-Code trägt die Adresse, unter der die Anzeige
  geöffnet ist (`window.location.origin`, wie die übrigen QR-Codes). Ist das eine Adresse im
  ELW-Netz, muss das Handy dort hinein (abgestimmt am 07.12.2026, Punkt 5); eine eigene
  Einstellung für eine äußere Adresse ist ein Nachzug.
- **Keine Benachrichtigung** („Neues im Dokumenten-Eingang“) über die Eingänge-Glocke. Sichtbar
  sind neue Eingänge live auf der Dokumente-Seite und in der offenen QR-Anzeige; eine Glocke ist
  ein Nachzug, wenn sich zeigt, dass Eingänge liegen bleiben.
- **Kein Hochladen ohne Netz**, keine Vormerkung, kein Antrag vom Spiegel.
- **Kein Ändern eines Eingangs.** Titel, Kategorie und Bezug bekommt er erst bei der Übernahme.
- **Anti-Ziel:** ein offener Briefkasten. Wer einen Code abfotografiert und weiterschickt, kann
  höchstens 15 Minuten lang höchstens 20 Dateien in einen Eingang legen, den ein Mensch sichtet.
- **Anti-Ziel:** Ungeprüftes von Externen, das alle im Einsatz sehen.

## Ansätze

### Ablage des Eingangs

1. **Eigene Tabelle `dokument_eingang`** — gewählt. Bei der Übernahme entsteht ein normales
   `einsatz_dokument` auf demselben `anhang`. Dokumentliste, Einsatzakte, Zähler, Lagebild und
   Rechte der Dokumente bleiben unberührt.
2. Status-Spalte an `einsatz_dokument` („im Eingang“) — verworfen: jeder heutige Leser der
   Dokumente müsste filtern, ein vergessener Filter zeigt Ungesichtetes.

### Mechanik des wechselnden Codes

1. **Gespeicherte Codes** (Zufall, nur SHA-256 am Server, je Code ein Ablauf) — gewählt. Jeder
   Code lässt sich sperren, zählen und protokollieren, wie Lagebild-Link und Einwurf.
2. Zustandsloser, signierter Code (HMAC über Einsatz und Zeitfenster) — verworfen: kein Sperren
   einzelner Anzeigen, keine Obergrenze je Code, kein Nachweis, wer ihn gezeigt hat.

### Konto hinter dem Upload eines Externen

1. **Wer den Code gezeigt hat** — gewählt (Ruben, 07.12.2026). `anhang.hochgeladen_von`,
   `dokument_eingang.abgelegt_von_id` und der ETB-Akteur sind die Person, die die Anzeige geöffnet
   hat; Name und Stelle des Absenders stehen am Eingang. Kein Tabellenumbau.
2. Systemkonto „Extern“ je Org — verworfen: ein Konto, das sich nie anmeldet, aber in Rechten,
   Stammdaten-Lieferung und Löschung mitgedacht werden muss.
3. `hochgeladen_von` nullable — verworfen: Tabellenumbau von `anhang` (Spiegel-Trigger, Schwärzung).

### Verwerfen

1. **Datei bleibt bis zur Schwärzung** (weich entfernt) — gewählt (Ruben, 07.12.2026), wie
   entfernte Dokumente; revisionssicher.
2. Datei sofort löschen — verworfen.

## Entwurf

### Rollen und Orte

| Wer | Darf |
| --- | --- |
| Mitarbeit | in den Eingang legen (Erfassungs-Gate), die eigenen Eingänge und ihren Stand sehen |
| Einsatzleitung, Führungspersonal | ganzen Eingang sehen, übernehmen, verwerfen, QR-Anzeige öffnen und sperren; selbst weiter direkt in die Dokumente ablegen |
| Beobachter | nichts am Eingang |
| Externer mit gültigem Code | eine Datei je Anfrage in den Eingang legen, sonst nichts |

Alles Schreibende nur bei aktivem Einsatz an der führenden Instanz. Auf einem Spiegel ist der
Eingang lesbar (gespiegelt), alle Knöpfe sind gesperrt mit dem üblichen Grund.

### Daten

- **`dokument_eingang`** (gespiegelt, Kategorie `Anhaenge`, in `speicher::einsatz_belegt` über
  `anhang` schon gezählt, eigene Zeile in `speicher_belegung`): `id`, `einsatz_id`, `anhang_id`
  (UNIQUE, FK `anhang`, nullable: leer nach der Übernahme, s. u.), `herkunft`
  (`mitarbeit` | `extern`, `wire_enum!`), `abgelegt_von_id` (FK `benutzer`), bei `extern`
  `absender_name` und `absender_stelle` (Pflicht, je höchstens 80 Zeichen) und
  `eingang_anzeige_id` (ohne FK, weil die Anzeige nicht gespiegelt wird), optional `hinweis`
  (höchstens 500 Zeichen), `eingegangen_at`, `etb_eintrag_id`, `status` (`offen` | `uebernommen` |
  `verworfen`), `erledigt_at`, `erledigt_von_id`, `dokument_id` (FK `einsatz_dokument`, bei
  `uebernommen`), `erledigt_etb_eintrag_id`. Verworfen ist der weiche Zustand; die Datei bleibt.
- **`dokument_eingang_anzeige`** (nicht gespiegelt, `AUSGENOMMEN` mit Grund „instanzlokaler
  Zugang wie `lagebild_freigabe`“, dazu in der Schwärzungs-Registry): `id`, `einsatz_id`,
  `geoeffnet_von_id`, `geoeffnet_at`, `etb_eintrag_id` (Öffnen), `beendet_at`, `beendet_von_id`,
  `gesperrt` (bool: beendet mit Sperren der Codes).
- **`dokument_eingang_code`** (nicht gespiegelt, ebenso registriert): `id`, `anzeige_id` (FK), `hash` (UNIQUE,
  SHA-256), `erzeugt_at`, `gueltig_bis` (= `erzeugt_at` + 15 Minuten), `uploads` (Zähler).
- `anhang`: neuer Eintrag in `MODUL_LINKER` für `dokument_eingang`. **Eine Datei hat immer genau
  einen Modul-Linker** (`src/anhang/repo.rs`, `ModulLinker`; `speicher_belegung`, Sweep und
  Schwärzung bauen darauf). Die Übernahme **zieht den Link um**, in einer Transaktion: der Eingang
  gibt `anhang_id` ab (NULL) und trägt `dokument_id`, das neue `einsatz_dokument` bindet denselben
  Anhang. Keine Kopie der Bytes. `dokument::repo` bekommt dafür eine Ablage auf einen bestehenden
  Anhang neben `ablegen` (das heute immer aus Bytes neu anlegt). Ein verworfener Eingang behält
  seinen Anhang bis zur Schwärzung.
- Schwärzung: `dokument_eingang` in `schwaerzung_registry` als `ZeileLoeschen`, Kategorie
  `Anhaenge`; `absender_name`, `absender_stelle`, `hinweis` sind personenbezogen klassifiziert und
  stehen deshalb nie im ETB-Text (`src/AGENTS.md`, Aufbewahrung; LFH-752).
  Anzeige und Codes werden mit dem Einsatz gelöscht; Codes, deren Ablauf vorbei ist, darf ein
  Sweep schon vorher löschen (die Nachweise stehen im ETB).
- Einsatzakte (`einsatzakte::sammeln`): übernommene Eingänge erscheinen als Dokument (schon
  vorhanden); der Eingang selbst steht nicht in der Akte. Die ETB-Einträge zum Eingang schon.

### Gültigkeit eines Codes

Ein Code nimmt an, solange alles gilt: sein `gueltig_bis` liegt in der Zukunft, seine Anzeige ist
nicht gesperrt, sein Einsatz ist aktiv, die Instanz führt den Einsatz (kein Spiegel), `uploads` ist
unter 20. Geprüft wird beim Beginn der Anfrage; ein Upload, der vor dem Ablauf begann, wird
fertig angenommen. Abschluss des Einsatzes, Wiederöffnen und Übergang zum Spiegel sperren alle
offenen Anzeigen (wie `lagebild_extern::widerrufe_offene_tx`).

Wechsel: Die offene Anzeige holt beim Öffnen den ersten Code und danach alle 10 Minuten einen
neuen (Takt am Client, `gueltig_bis` am Server). Jeder Code gilt 15 Minuten ab Erzeugung, also
5 Minuten über seinen Nachfolger hinaus.

Lebenslauf einer Anzeige (Entscheidung des Entwurfs):

- **Öffnen** legt immer eine neue Anzeige an (ETB-Eintrag). Neu laden, ein zweiter Tab oder ein
  anderer Rechner öffnen eine eigene Anzeige; eine Anzeige wird nie wieder aufgenommen.
- **Neue Codes** holt nur, wer die Anzeige geöffnet hat (sonst 403), und nur, solange sie nicht
  beendet ist und ihr jüngster Code noch gilt. So steht hinter jedem Upload die Person, die den
  Code gerade zeigt.
- **Schließen** beendet die Anzeige: kein neuer Code mehr, der zuletzt gezeigte gilt bis zu seinem
  Ablauf weiter (wer gerade tippt, kommt noch durch). ETB-Eintrag mit der Uhrzeit, bis zu der er
  gilt.
- **Sperren** beendet die Anzeige und macht alle ihre Codes sofort ungültig (ETB-Eintrag).
- **Von selbst** endet eine Anzeige, wenn ihr jüngster Code abgelaufen ist (Rechner schläft, Tab
  zu ohne Schließen); das wird beim Lesen berechnet, nicht geschrieben, und schreibt nichts ins
  ETB.

Code: Präfix `llh_de_` und 32 Zufallsbytes base64url; im QR steht
`https://<host>/eingang#<code>` (Code im Fragment, nie im Pfad oder in der Abfrage, also in
keinem Zugriffsprotokoll).

### Schnittstellen

Neue Routenwörter in `scripts/api-routen-woerter.tsv`: `document-inbox` (Dokumenten-Eingang),
`displays` (Anzeigen), `close`, `lock`, soweit noch nicht vorhanden. Statuscodes nach `src/AGENTS.md`, Statuscode-Konvention.

| Route | Gate | Wirkung |
| --- | --- | --- |
| `GET /api/incidents/{id}/document-inbox` | `EinsatzErfassungsfreigabe` (Beobachter 403); Mitarbeit filtert der Handler auf eigene | Liste (offen zuerst, dann erledigt der letzten 24 h) |
| `POST /api/incidents/{id}/document-inbox` | `EinsatzErfassungszugriff`, Upload-Stapel je Konto | multipart `datei`, optional `hinweis`; ETB „Dokument in den Eingang gelegt“ |
| `GET /api/incidents/{id}/document-inbox/{eid}/file` | wie Liste; Mitarbeit nur eigene (sonst 404) | Datei über `anhang_antwort` (bereinigte Fassung); nach der Übernahme 404, die Datei liegt beim Dokument |
| `POST /api/incidents/{id}/document-inbox/{eid}/accept` | Schreib-Gate | Body `titel`, `kategorie`, `bezug`; legt `einsatz_dokument` an; 409, wenn nicht mehr offen |
| `POST /api/incidents/{id}/document-inbox/{eid}/discard` | Schreib-Gate | verwirft; 409, wenn nicht mehr offen |
| `POST /api/incidents/{id}/document-inbox/displays` | Schreib-Gate, führende Instanz, TLS-Bereitschaft | öffnet eine Anzeige, liefert ersten Code und `gueltig_bis`; ETB „QR-Eingang für Externe geöffnet“ |
| `POST /api/incidents/{id}/document-inbox/displays/{aid}/codes` | Schreib-Gate, nur wer geöffnet hat, Anzeige offen | nächster Code |
| `POST /api/incidents/{id}/document-inbox/displays/{aid}/close` | Schreib-Gate | beendet die Anzeige, letzter Code läuft aus; ETB |
| `POST /api/incidents/{id}/document-inbox/displays/{aid}/lock` | Schreib-Gate | beendet die Anzeige und sperrt ihre Codes; ETB |
| `GET /api/external/v1/document-inbox` | Code (Bearer) | 204, wenn er annimmt, sonst 401; keine Daten |
| `POST /api/external/v1/document-inbox` | Code (Bearer), Upload-Stapel je Code | multipart `datei`, `absender_name`, `absender_stelle`, optional `hinweis`; 204 ohne Inhalt |

Die externen Routen sind ADR-0173 unterworfen: nur über TLS (`extract::is_tls_nachgewiesen`,
Ausnahme per neuem Schalter `--dokument-eingang-allow-http`, Env
`LIFELINE_DOKUMENT_EINGANG_ALLOW_HTTP`, Vorbild `einwurf_allow_http`), `Cache-Control: no-store`,
Fehlversuche mit unbekanntem Code je IP in `rate_limit::code` auf neuem `Weg::DokumentEingang`
(ein bekannter, abgelaufener Code zählt nicht), höchstens 2 gleichzeitige Uploads je Code, sonst
429 mit `Retry-After`. Der Code erscheint in keinem Log. Der POST läuft durch `origin_check`; die
Seite ist dieselbe Herkunft.

Gates und bestehende ADRs: Die beiden Erfassungs-Gates an `GET`/`POST …/document-inbox` und
`…/{eid}/file` erweitern die Positivliste von ADR-0072, die Schicht je Code präzisiert ADR-0119
für genau eine Route. Beide ADRs sind akzeptiert und bleiben unverändert; ADR-0173 nennt die
Ausnahmen mit Route und Gate (Weg „präzisieren“, `docs/architektur/AGENTS.md`), und
`ERFASSUNGS_HANDLER` in `tests/einsatz_kontext_guard.rs` bekommt die drei Handler.

Upload-Stapel je Code: `transfer::upload_code` statt `transfer::upload_konto`, sonst wie
ADR-0119 (Mindestplatz 503, gemeinsamer Platz, Mindestdurchsatz 408), danach dieselbe Prüfkette
`anhang::pruefe_vor_persist` mit `ERLAUBTE_MIME_DOKUMENT`, 25 MiB, Virenscan. Der Wächter
`tests/zulassung_guard.rs` kennt beide Formen.

TLS-Bereitschaft: Die App bekommt ein Merkmal, ob die Instanz Uploads von Externen annehmen kann
(TLS nachgewiesen für die Anfrage der Anzeige oder Schalter gesetzt). Ohne sie ist „QR-Code für
Externe“ gesperrt mit Grund („Dieser Server ist nicht über HTTPS erreichbar; Externe könnten ihre
Dateien unverschlüsselt senden.“).

### Einsatztagebuch

Alle Einträge über `etb::system_audit_tx` in derselben Transaktion, nach dem Commit live verteilt.
Weder Dateiname noch Titel noch Name, Stelle oder Hinweis eines Absenders im Text (LFH-752; diese
Werte werden geschwärzt, der ETB-Text nicht). Wer die Datei geschickt hat, steht am Eingang und
nach der Übernahme am Dokument.

- Mitarbeit legt ab: „Dokument in den Eingang gelegt“ (Akteur: die Person).
- Externer lädt hoch: „Dokument von extern in den Eingang gelegt (QR-Anzeige ETB ‹n›)“ (Akteur:
  wer die Anzeige geöffnet hat; ‹n› ist der Eintrag des Öffnens).
- QR-Anzeige: „QR-Eingang für Externe geöffnet“, „… geschlossen, letzter Code gilt bis ‹hh:mm›“,
  „… gesperrt“. Das Auslaufen von selbst schreibt nichts.
- Übernahme: der bestehende Eintrag „Dokument abgelegt (Kategorie)“ mit dem Zusatz „aus dem
  Eingang (ETB ‹n›)“.
- Verwerfen: „Eingang verworfen (ETB ‹n›)“.

### Live

Neues Ereignis `LiveEvent::DokumentEingang` (Modul `dokumente`) bei jedem Eingang, jeder Übernahme
und jedem Verwerfen; eine Übernahme verteilt zusätzlich `LiveEvent::Dokument`. Frontend-Schlüssel
`einsatzKeys.dokumentEingang(einsatzId)`, klassifiziert in `EINSATZ_STREAM_EVENTS`.

### Oberfläche

UI-Entwurf zuerst mit `/design` auf dem Design System (`frontend/AGENTS.md`, „Größere
UI-Entwürfe“), abgelegt unter `docs/design/<datum>-dokumenten-eingang/`; die Skizzen hier sind
der Inhalt, nicht die Form.

- **Dokumente-Seite, Mitarbeit:** statt des gesperrten „Dokument ablegen“ der Knopf „In den
  Eingang legen“ (Modal: Datei, Hinweis). Darunter „Meine Eingänge“ mit Stand (offen,
  übernommen, verworfen).
- **Dokumente-Seite, Führung:** über der Liste die Fläche „Eingang (n)“, nur solange offene
  Eingänge liegen (Muster Meldungsvorschläge). Je Eingang: Vorschau bzw. Dateisymbol, Herkunft
  („Anna Muster“ oder „Extern: Max Polizist, PI Musterstadt“), Hinweis, Zeit; „Übernehmen“ öffnet
  den Ablege-Dialog vorbefüllt (Titel aus Dateiname, Hinweis als Vorschlag), „Verwerfen“ mit
  Rückfrage. Daneben in der Kopfzeile der Knopf „QR-Code für Externe“.
- **QR-Anzeige** (groß, für einen Bildschirm, den Externe sehen): Code groß, Zeile „Dateien an
  ‹Einsatz› senden: Handy-Kamera auf den Code richten“, „neuer Code in 7:12“, Liste der seit dem
  Öffnen eingegangenen Dateien (Stelle, Zeit; live), Knöpfe „Sperren“ und „Schließen“. Endet die
  Anzeige von selbst (Rechner schlief), zeigt sie das und bietet „Neu öffnen“. Der Einsatzname steht auf dem eigenen Bildschirm, nicht auf der externen Seite.
- **Seite für Externe** `/eingang` (ohne Anmeldung, eigener Rahmen wie `/extern`): prüft beim
  Öffnen den Code (`GET`), zeigt dann Name, Stelle (Pflicht), Hinweis, „Foto aufnehmen“ /
  „Datei wählen“ (mehrere; je Datei eine Anfrage mit Fortschritt), „Senden“. Danach „Danke,
  angekommen. Weitere Datei senden?“. Abgelaufen: „Dieser Code gilt nicht mehr. Den aktuellen Code
  am Bildschirm zeigen lassen.“ Name und Stelle merkt sich die Seite nicht über das Neuladen hinaus
  (kein Browserspeicher).

### Anwenderdoku und Architektur

- Kapitel `dokumente` (neuer Ablauf „Eingang sichten“, „Wer was darf“, ETB, ohne Netz), neues
  kurzes Kapitel „Dateien von Externen annehmen“ (QR-Anzeige, was Externe sehen, Grenzen, HTTPS),
  `rechte-im-einsatz`. Bilder neu, wo eine fotografierte Ansicht sich ändert.
- Architektur: Kapitel 5 (Baustein `dokument` erweitert, Frontend-Verzeichnis falls neu),
  Kapitel 6 (Ablauf Externer → Code → Eingang → Übernahme), Kapitel 8 (Zugänge ohne Konto),
  Kapitel 12 (Begriff „Dokumenten-Eingang“), ADR-0173. Betriebsdoku: neuer Schalter.

## Entscheidungen beim Schreiben (zum Gegenlesen)

Nach der Abstimmung vom 07.12.2026 beim Ausformulieren getroffen, nicht einzeln abgestimmt:

1. Die Übernahme zieht den Link der Datei vom Eingang zum Dokument um, statt sie zu kopieren
   oder zwei Linker zuzulassen (Regel „ein Modul-Linker je Datei“ im Bestand).
2. Die Stelle des Absenders steht **nicht** im ETB (abweichend vom Vorschlag in Punkt 8): sie ist
   Freitext eines Externen, wird geschwärzt und darf deshalb nicht in den ETB-Text.
3. Eine Anzeige wird nie wieder aufgenommen; neue Codes holt nur, wer sie geöffnet hat.
   „Schließen“ lässt den letzten Code auslaufen, „Sperren“ beendet ihn sofort.
4. ADR-0173 präzisiert ADR-0072 (Mitarbeit an drei Eingangs-Routen) und ADR-0119 (Upload-Stapel
   je Code an einer Route), statt beide zu ersetzen.
5. Der QR trägt die Adresse, unter der die Anzeige offen ist; keine neue Einstellung.

## Dem Bauenden überlassen

- Schnitt der Module (`src/dokument/eingang/` o. ä.), Namen der Funktionen, Aufteilung der
  Migrationen (Spiegel- und Schutztrigger in derselben Migration).
- Ob die Liste erledigte Eingänge länger als 24 h zeigt.
- Zeitstempel-Darstellung, genaue Texte innerhalb der obigen Aussagen.
- Drosselwerte über die genannten Obergrenzen hinaus.
