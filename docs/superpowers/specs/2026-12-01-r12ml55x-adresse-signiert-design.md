# Adresse der Standardkopplung: signiert von der Gegenstelle

Zunder: https://zunder.rubeen.dev/#/aufgabe/r12ml55xyknflfp2vc9vmz9x (LLH-2233, Nachzug aus LLH-2181,
Security-Review LLH-2165, INST-02). Route `entwurf` (E1 mehrere Wege, E2 neue ADR, E3 Backend und
Frontend). Lösungsweg am 01.12.2026 abgestimmt („passt“ zu den Empfehlungen 1a, 2a, 3a, 4, 5).

## Warum

Die Adresse, unter der eine Instanz ihre Gegenstelle erreicht, ist nicht signiert: Prüfwert und
Signatur binden Kennung und Schlüssel, `htu` nur den Pfad. LLH-2181 (ADR-0123) verhindert, dass
sich die Adresse einer bestehenden Kopplung still ändert. Offen bleibt das **erste** Einlösen eines
Standardcodes: Gibt jemand dem einlösenden Admin eine Adresse, hinter der ein TLS-terminierender
Proxy mit öffentlich gültigem Zertifikat sitzt, reicht der Proxy alles unverändert durch. Signaturen
und Prüfwert stimmen, die Kopplung entsteht, und der Proxy liest danach jeden Verkehr mit
(Stammdaten, Einsatzdaten, Anhänge). Eine Direktkopplung vor Ort ist davor geschützt, weil die
Gegenstelle ihr Zertifikat signiert beglaubigt und die einlösende Seite es pinnt (ADR-0029).

## Ziele

1. Die ausstellende Instanz sagt beim Einlösen signiert, unter welcher Adresse sie erreicht werden
   will. Löst die andere Seite über eine andere Adresse ein, scheitert das Einlösen.
2. Ein ehrlicher Fehler (falsche oder abweichend geschriebene Adresse) scheitert, **bevor** der Code
   verbraucht ist, mit einem Text, der die richtige Adresse nennt.
3. Kein Schritt im Betrieb: Die Adresse kommt aus dem Code-Dialog, den der Admin ohnehin bedient.

**Nicht-Ziele:** Kein Schutz gegen einen Angreifer, der unter der **echten** Adresse sitzt (DNS
übernommen und ein Zertifikat für den echten Namen erschlichen); das ist die Grenze der
Betriebssystem-Vertrauenskette, die Standardkopplungen nach ADR-0029 bewusst nutzen. Keine Prüfung
der Adresse in jeder signierten Anfrage. Keine Änderung an der Direktkopplung vor Ort. Kein
Protokollsprung.

**Anti-Ziele:** Eine Kopplung zwischen zwei Instanzen auf neuem Stand darf keinen zusätzlichen
Handgriff außer dem Bestätigen der vorbelegten Adresse brauchen. Ein Tippfehler darf keinen Code
verbrauchen.

## Ansätze

| Punkt | Gewählt | Verworfen |
| --- | --- | --- |
| 1 Wo die Adresse signiert wird | **a)** Der Code wird beim Ausstellen an eine Adresse gebunden; die signierte Einlöse-Antwort nennt sie, die einlösende Seite vergleicht. Dazu nennt die Anfrage die benutzte Adresse als (unsignierten) Hinweis, damit die ausstellende Seite einen ehrlichen Fehler vor dem Verbrauch abweist. | b) `htu` mit Host in jeder signierten Anfrage: braucht dieselbe bekannte Adresse, scheitert an Reverse-Proxys, die `Host` umschreiben, ändert jede Signatur (Protokollsprung). Ohne Mehrgewinn, weil sich die Adresse einer Kopplung nach ADR-0123 nur über einen neuen Code ändert. |
| 2 Woher die ausstellende Seite ihre Adresse kennt | **a)** Der Code-Dialog zeigt heute schon `window.location.origin` als Adresse zum Weitergeben. Die Oberfläche fragt sie vor dem Ausstellen in einem vorbelegten Feld ab und schickt sie mit. | b) Aus der Konfiguration (`--webauthn-rp-origin` oder neue Option): kein Feld, aber eine Instanz mit interner und öffentlicher Adresse bräuchte eine Liste, und ein Betreiber müsste sie pflegen. |
| 3 Gegenstelle mit älterem Stand (Antwort ohne `adresse`) | **a)** Einlösen scheitert mit klarem Text („dort aktualisieren“). Die Antwort ist signiert; niemand kann das Feld unterwegs entfernen. Kopplungen sind selten, wir sind in der Alpha. | b) Kopplung entsteht, Warnung im Ergebnis und in der Spur: eine Warnung, die jemand wegklickt, schützt nicht. |
| 4 Direktkopplung vor Ort | **Keine Adressbindung**: das Zertifikat ist per signierter Aussage gepinnt (ADR-0029), die IP wechselt, das Neuauflösen zieht die Adresse um (ADR-0123). | Adresse auch hier binden: bräche das Neuauflösen und brächte nichts gegen einen Angreifer, der am Pin scheitert. |

Warum der Hinweis in der Anfrage unsigniert genügt: Er dient nur der freundlichen Abweisung vor dem
Verbrauch. Ein Proxy, der ihn auf die echte Adresse umschreibt, kommt an der ausstellenden Seite
vorbei, scheitert aber an der einlösenden, die die signierte Adresse der Antwort mit der eigenen
vergleicht. Ein Proxy, der ihn weglässt, ebenso. Die Sicherheit trägt allein die Antwort.

## Entwurf

### Speicher — Migration

- Neue Spalte `instanz_kopplungscode.adresse TEXT` (NULL erlaubt). Ein Standardcode trägt immer eine
  Adresse, ein Code „vor Ort“ nie. Kein Backfill: offene Codes leben höchstens 15 Minuten; ein Code
  ohne Adresse, der beim Update offen war, lässt sich von einer Gegenstelle auf neuem Stand nicht
  mehr einlösen (Abschnitt „Einlösende Seite“, älterer Stand), was hinnehmbar ist.
- Nummer und Form nach `migrations/AGENTS.md`.

### Ausstellen — `POST /api/admin/instance/codes` (`src/routes/instanz.rs`, `src/instanz/repo.rs`)

- `CodeAusstellenBody` bekommt `adresse: Option<String>` (Wire-Feld deutsch wie das bestehende
  `art`, Bezeichner-Regel „neues Feld in bestehendem Typ folgt dessen Sprache“).
- Art `standard`: `adresse` ist Pflicht und wird mit `melden::normalize_adresse` geprüft und
  normalisiert (dieselbe Funktion, mit der die einlösende Seite ihre Eingabe normalisiert, damit der
  Vergleich Zeichen für Zeichen gilt). Fehlt sie, ist sie leer oder ungültig: 400 (`Validation`,
  Statuscode-Konvention in `src/AGENTS.md`: das Feld für sich) mit Text („Bitte die Adresse angeben,
  unter der die andere Instanz diese erreicht.“ bzw. der Text von `normalize_adresse`). Ein leerer
  Body heißt weiter `standard` und scheitert damit am fehlenden Feld.
- Art `vor_ort`: `adresse` wird ignoriert und nicht gespeichert.
- `repo::code_ausstellen` speichert die Adresse; `OffenerCode` trägt `adresse: Option<String>`.
- `KopplungscodeAntwort` bekommt `adresse: Option<String>` (die gebundene, normalisierte Adresse;
  `None` bei „vor Ort“). Typ-Codegen und beide generierten Dateien laufen mit (`src/AGENTS.md`,
  LFH-120).
- Die Spur `InstanzCodeAusgestellt` nennt die Adresse, wenn das ohne neues Feld der Angaben geht
  (etwa im Ziel-Text); sonst bleibt die Spur, wie sie ist (dem Bauenden überlassen).

### Ausstellende Seite beim Einlösen — `POST /api/instance/pair`

- `KoppelnAnfrage` bekommt `adresse: Option<String>` (`#[serde(default, skip_serializing_if =
  "Option::is_none")]`), die Adresse, über die die einlösende Seite einlöst. Nicht im Transkript.
- In `check_art` (klare Abweisungen nach gültigem Prüfwert, Code unverbraucht) eine weitere
  Prüfung: nach den Prüfungen von Art und Org-Platz, aber **vor** der Abweisung `nur_vor_ort`
  (Entscheidung beim Bauer-Check: Wer eine IP oder einen internen Namen eintippt, für den das
  Zertifikat nicht gilt, landet im zweiten Versuch mit `nur_vor_ort`; er soll den Text mit der
  richtigen Adresse sehen, nicht den Zertifikatstext). Trägt der Code eine Adresse **und** nennt die
  Anfrage eine, und weicht die normalisierte Anfrage-Adresse ab (oder lässt sich nicht
  normalisieren), endet das Einlösen mit 422 (`UnprocessableEntity`, ein Zusammenhang, nach der
  Statuscode-Konvention; die übrigen Abweisungen in `check_art` behalten ihren Status): „Dieser Code
  gilt für die Adresse `<code.adresse>`, eingelöst wurde über `<anfrage.adresse>`. Bitte mit der
  Adresse aus dem Code-Dialog einlösen.“ Der Code bleibt offen. Fehlt die Adresse in der Anfrage
  (einlösende Seite auf älterem Stand), keine Prüfung hier.
- `KoppelnAntwort` bekommt `adresse: Option<String>` mit `#[serde(default, skip_serializing_if =
  "Option::is_none")]`: bei Art `standard` die Adresse des Codes, bei „vor Ort“ `None`. Die Antwort
  ist als Ganzes signiert (`signed_antwort`, Body-Hash in `verify_antwort`); das Feld ist damit Teil
  der Aussage der ausstellenden Seite.

### Einlösende Seite — `send_einloesen_mit`

- Die Anfrage setzt `adresse: Some(adresse)` (die normalisierte Eingabe des Admins).
- `send_einloesen_mit` reicht eine 422 der ausstellenden Seite wie heute die 409 durch (als
  `UnprocessableEntity(meldung())`); bisher wird daraus „Antwort 422“ (502, nicht erreichbar). Der
  Text ist für den Admin.
- Nach Prüfwert und Signatur, in der Auswertung der Art:
  - `standard` und `a.adresse == Some(adresse)` (die ausstellende Seite hat normalisiert, die
    einlösende auch; zusätzlich die empfangene Adresse mit `normalize_adresse` normalisieren, damit
    eine fremde Schreibweise nicht scheitert) → weiter wie heute.
  - `standard` mit einer anderen Adresse → Abbruch mit dem Muster `nicht_vertrauenswuerdig`
    (502, `tracing::warn!`), Text: „Die andere Instanz nennt sich erreichbar unter `<a.adresse>`,
    eingelöst wurde über `<adresse>`. Steht zwischen den Instanzen etwas, das die Verbindung
    umleitet? Der Code ist verbraucht: einen neuen ausstellen und über `<a.adresse>` einlösen.“
  - `standard` ohne Adresse → 422 (ein Zusammenhang, Statuscode-Konvention): „Die
    andere Instanz bestätigt ihre Adresse nicht; vermutlich hat sie einen älteren Softwarestand.
    Der Code ist verbraucht: die andere Instanz aktualisieren und einen neuen Code ausstellen.“
  - `vor_ort` → unverändert (Pin), `a.adresse` wird nicht ausgewertet.
- Damit entsteht bei einem Abbruch keine Kopplung auf der einlösenden Seite. Auf der ausstellenden
  bleibt die angebahnte Kopplung mit dem Spureintrag „Code eingelöst“ samt Peer-IP stehen — wie
  heute bei jedem Abbruch nach dem Verbrauch; im Angriffsfall ist das ein willkommener Hinweis.

### Oberfläche — `frontend/src/instanz/InstanzkopplungSeite.tsx`, `frontend/src/api/instanz.ts`

- „Code ausstellen“ öffnet einen kleinen Erfassungsdialog „Kopplungscode ausstellen“ mit einem Feld
  „Adresse dieser Instanz“, vorbelegt mit `window.location.origin`, Pflichtfeld, Hilfetext: „Unter
  dieser Adresse löst die andere Instanz den Code ein. Ein Einlösen über eine andere Adresse
  scheitert.“ Bestätigen stellt den Code aus. Fehler aus dem Server zeigt der Dialog (400),
nicht zusätzlich die Seite.
- „Code vor Ort“ bleibt ein Klick ohne Feld.
- Der Code-Dialog zeigt als Adresse `neuerCode.adresse` (die gebundene) statt
  `window.location.origin`; bei „vor Ort“ wie heute `window.location.origin`.
- `issueKopplungscode` bekommt die Adresse als Argument für die Art `standard`.
- Form und Bauteile nach `frontend/AGENTS.md` (Erfassung, Bedien-Leitlinie); bestehende Muster der
  Seite (`ErfassungsModal`, `Feld`, `pflicht`) nutzen.

### Regeln und Doku

- **Neue ADR** (nächste freie Nummer, Prüfungen nach `docs/architektur/AGENTS.md`), Titel etwa „Eine
  Standardkopplung entsteht nur über die Adresse, die die Gegenstelle signiert nennt“. Regeln:
  - MUST: Ein Code der Art `standard` wird nur mit Adresse ausgestellt; die Einlöse-Antwort nennt
    sie signiert.
  - MUST: Die einlösende Seite bricht ab, wenn die signierte Adresse fehlt oder von der benutzten
    abweicht; es entsteht keine Kopplung.
  - MUST: Die ausstellende Seite weist eine abweichende Hinweis-Adresse vor dem Verbrauch ab.
  - MUST NOT: Eine Direktkopplung vor Ort bindet keine Adresse (ADR-0029 trägt sie).
  - Prüfungen per `verlange` an den neuen Stellen. ADR-0123 verweist im Abschnitt „Konsequenzen“
    auf LLH-2233 als offen; dort den Verweis auf die neue ADR setzen (die Prüfungen von ADR-0123
    nicht berühren).
- `src/AGENTS.md`, „Instanzkopplung“: eine Zeile zur Adressbindung mit Verweis auf die ADR.
- `docs/anwender/kapitel/instanzkopplung.md`: Ausstellen mit Adresse beschreiben, die neuen
  Fehlertexte beim Einlösen erklären; Bild des Code-Dialogs nach `docs/anwender/AGENTS.md`
  nachziehen, falls eines existiert.
- arc42 nach der Mitänderungsregel in `docs/architektur/AGENTS.md` (Laufzeitsicht der Kopplung,
  falls sie das Einlösen beschreibt).

## Tests (Akzeptanzkriterien)

- Ausstellen: `standard` ohne oder mit leerer Adresse → 400; mit ungültiger Adresse → 400; mit
  Adresse → 201,
  Antwort nennt die normalisierte Adresse; `vor_ort` ohne Adresse → 201, `adresse` fehlt.
- Einlösen über die gebundene Adresse → gekoppelt. Die Helfer, die Codes ausstellen
  (`tests/instanz_hilfen/mod.rs`, `code(…)` in `tests/instanz_kopplung.rs` und die direkten Aufrufe
  in den übrigen Testdateien), bekommen die Adresse, über die der Test einlöst. **Achtung:** Mehrere
  Tests lösen absichtlich über eine andere Adresse als `hub.adresse` ein
  (`eine_zweite_org_lenkt_die_kopplung_nicht_um`, `allein_aendert_ein_neuer_code_die_adresse_mit_spur`
  und der Fall zweier Orgs dort mit `umgelenkt`; `angreifer_in_der_mitte_faellt_auf` über den Proxy
  `mitte`). Ihr Code wird an genau diese Adresse gebunden, damit sie weiter prüfen, was sie prüfen
  (ADR-0123, Prüfwert, Signatur), und nicht an der neuen Prüfung hängen bleiben.
- Einlösen über eine andere Adresse (Anfrage-Hinweis abweichend) → 422 mit der gebundenen Adresse
  im Text, Code **nicht** verbraucht (danach mit der richtigen Adresse einlösbar). Ein Fall über den
  Proxy `mitte`, unverändert durchgereicht, Code an `hub.adresse` gebunden: genau der Angriff aus
  „Warum“ mit ehrlichem Hinweis.
- Antwort mit abweichender `adresse` (Proxy hat den Hinweis in der Anfrage auf die echte Adresse
  umgeschrieben) → einlösende Seite scheitert mit 502, keine Kopplung an der einlösenden Seite.
  Grundlage ist der Proxy `mitte` in `tests/instanz_kopplung.rs`, erweitert um das Umschreiben des
  Felds `adresse` der Anfrage.
- Antwort ohne `adresse` bei Art `standard` (älterer Stand) → 422, keine Kopplung (etwa per `mitte`,
  der das Feld der Antwort entfernt: dann scheitert schon die Signatur; deshalb besser als Einheit der
  Auswertung ohne Netz — dem Bauenden überlassen).
- Direktkopplung vor Ort: unverändert grün (`tests/instanz_vor_ort.rs`).
- Frontend: Ausstellen öffnet den Dialog mit vorbelegter Adresse und schickt sie mit; der
  Code-Dialog zeigt die gebundene Adresse; e2e `frontend/e2e/instanzkopplung.spec.ts` nachziehen.

## Dem Bauenden überlassen

Namen neuer Funktionen (Bezeichner-Regel), wo genau die Adressprüfung in `send_einloesen_mit`
sitzt, der Testaufbau für den Proxy-Fall, ob die Spur des Ausstellens die Adresse nennt, die genaue
Platzierung des Felds im Dialog.
