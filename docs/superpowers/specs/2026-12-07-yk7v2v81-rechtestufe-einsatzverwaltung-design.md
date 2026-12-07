# Rechtestufe „Einsatzverwaltung“ statt „Einsatzleitung“ (LLH-2281)

Zunder: https://zunder.rubeen.dev/#/aufgabe/yk7v2v818j8onxhvn5h6idu8 · Eltern: LLH-2255
(Einarbeitung 12/2026: Zugang, Rollen und Rechte) · Route `entwurf` (E1 Begriff, E2 Regel in
`frontend/AGENTS.md`, E3 Backend, Frontend, Anleitungen).

## Warum

Ruben am Kapitel „Rechte im Einsatz“ (30.11.2026): „‚Einsatzleiter‘ ist ein für den Einsatz
geschützter Begriff. Wir benötigen etwas anderes … Orgrollen können von mir aus vordefiniert
sein, aber nicht Einsatzleiter heißen.“

Heute tragen drei Dinge fast denselben Namen: die oberste **Rechtestufe** im Einsatz
(„Einsatzleitung“), der **Einsatzleiter** an der eigenen Führungsstelle (Einsatzdaten) und die
**Führungsfunktion EL** („Einsatzleitung“). Wer „nur Einsatzleitung“ an einer gesperrten Seite
liest, denkt an die Person, die den Einsatz führt, nicht an ein Recht in der App. Das Recht
bekommt aber zunächst, wer den Einsatz anlegt, und das muss nicht der Einsatzleiter sein.

## Ziel, Nicht-Ziele, Anti-Ziele

- **Ziel:** „Einsatzleiter“ und „Einsatzleitung“ bezeichnen in Oberfläche, Servermeldungen an
  Menschen und Doku nur noch die Person bzw. Funktion, die den Einsatz führt. Die Rechtestufe
  heißt **„Einsatzverwaltung“**.
- **Nicht-Ziel:** Rechte ändern. Wer was darf, bleibt gleich. Die Rechtematrix mit eigenen
  Rollen ist LLH-2282, der Notweg bei Ausfall LLH-2283.
- **Nicht-Ziel:** Die drei übrigen Stufen umbenennen („Führungspersonal“, „Mitarbeit“,
  „Beobachter“ bleiben).
- **Anti-Ziel:** Ein blindes Suchen-und-Ersetzen, das die Funktion EL, den Einsatzleiter, Rufnamen
  oder die Fernmeldeskizze mit umbenennt. Jede Stelle wird nach ihrer Bedeutung entschieden.
- **Anti-Ziel:** Wire-Werte oder gespeicherte Daten anfassen.

## Entscheidungen (am 07.12.2026 abgestimmt)

1. **Name:** die oberste Stufe heißt „Einsatzverwaltung“; Darf-Zeile unverändert („schreibt
   überall, verwaltet Zugriff und Geräte“). Grammatisch wie „Einsatzleitung“ (die …, der …), so
   dass Sätze ihre Form behalten: „Für die Einsatzverwaltung:“, „Gesperrt: letzte
   Einsatzverwaltung“, „nur Einsatzverwaltung und Führungspersonal“, „Zugriff vergibt die
   Einsatzverwaltung dieses Einsatzes.“
2. **Rolle ohne Funktion zählt weiter als EL** (`src/einsatz/funktion.rs`, `ableiten`): Wer die
   Einsatzverwaltung trägt und keine Führungsfunktion hat, steht im Kopf als „Einsatzleitung“,
   schreibt im ETB als „EL“ und bekommt Hinweise an EL. Das bleibt bis zur Rechtematrix
   (LLH-2282). Die Anzeige „Einsatzleitung“ meint dann die Funktion, nicht die Stufe; das
   Kapitel „Rechte im Einsatz“ sagt das offen.
3. **Texte für Helfer und gekoppelte Geräte** behalten „Einsatzleitung“ im Sinn der führenden
   Stelle („Neuen Code gibt die Einsatzleitung.“, „Die Einsatzleitung hat dich noch nicht
   bestätigt“). Helfer und Gerätebediener kennen keine App-Rollen; sie wenden sich an den ELW.
   Das gilt für Gerätehülle, Kopplungs-, Helfer-Weiche-Seiten, Helfer-App (iOS, Android),
   Servertexte an die Helfer-App und die Website.
4. **Code-Bezeichner bleiben** (`EinsatzRolle::Einsatzleitung`, `ist_einsatzleitung`,
   `istEinsatzLeitung`, `darfEinsatzLeiten`, `EinsatzleitungBestimmen.tsx`, `NUR_LEITUNG*`,
   `LETZTE_EINSATZLEITUNG_TEXT`, Bildname ausgenommen, s. u.). LLH-2282 baut genau diese Stellen
   um; ein Umbenennen hier brächte nur Konflikte. Die Bezeichner-Regel (Wurzel-`AGENTS.md`)
   betrifft die Sprache, nicht die Bedeutung, und verlangt das nicht.
5. **Rollen der Organisation sind nicht betroffen** (geprüft): `OrgRolle` = keine,
   fuehrungskraft; `SystemRolle` = keiner, admin; Modulstufen = admin, fuehrungskraft,
   einsatzfuehrung. Keine heißt Einsatzleiter oder Einsatzleitung.
6. **Der Name ist im Bestand schon einmal vergeben** (Fund der Gegenlese): Die Fernmeldeskizze
   nennt am Kasten der Führungsstelle „Einsatzverwaltung: kein Schreibrecht“
   (`frontend/src/fernmeldewesen/skizze/bedienung.ts`, `RECHT_WORT.verwaltung`). Gemeint ist dort
   ein anderes Recht, das Einsatzdaten zu ändern (`darfEinsatzVerwalten`, Server
   `EinsatzVerwaltungszugriff`: oberste Stufe, Führungspersonal, System-Admin der Organisation).
   Der Text heißt künftig „Einsatzdaten: kein Schreibrecht“, passend zum Ziel des Kastens
   (`einsatzdatenPfad`). Danach steht „Einsatzverwaltung“ als sichtbarer Text nur noch für die
   Stufe. Die Code-Bezeichner `darfEinsatzVerwalten` und `EinsatzVerwaltungszugriff` meinen
   weiter das Recht an den Einsatzdaten und bleiben (Entscheidung 4); ihr Kommentar nennt den
   Unterschied. „Verwaltungsangaben“ (was ein System-Admin ohne Rolle ändern darf) bleibt als
   Wort für Daten, nicht für eine Rolle.
7. **Keine neue ADR** (eigene Entscheidung): `docs/architektur/AGENTS.md` verlangt bei E1 eine
   ADR. Ein Anzeigename ist keine Architekturentscheidung (auch das Rollen-Vokabular, LLH-1818,
   hat keine); die Regel trägt `frontend/AGENTS.md`, „Begriffe“, das Glossar (Kapitel 12) nimmt
   den Begriff auf.

## Ansätze

- **a) Nur die oberste Stufe umbenennen, „Einsatzverwaltung“** — gewählt. Kleinster Eingriff, der
  das Problem löst; Sätze behalten ihre Form; die Darf-Zeile trägt schon „verwaltet“.
- **b) „Einsatz-Admin“** — verworfen: parallel zu „System-Admin“, aber die Admin-Namensfamilie
  wurde mit LLH-1818 gerade aufgeräumt („Org-Admin“ abgeschafft); „System-Admin der
  Organisation“ und „Einsatz-Admin“ lägen zu dicht beieinander.
- **c) Alle vier nach dem Recht („Verwalten“, „Schreiben“, „Erfassen“, „Lesen“)** — verworfen:
  einheitlich, aber vierfacher Umbau ohne Not, holprige Sätze („nur Verwalten und Schreiben“),
  und „Führungspersonal“ trägt eine Bedeutung (nur es trägt Führungsfunktionen), die ein
  Verb verliert. Die Rechtematrix (LLH-2282) kann Namen ohnehin zu Daten machen.

## Grenze: was sich ändert, was bleibt

**Bleibt (Grenzwerte, Wurzel-`AGENTS.md`):** Wire-Wert `einsatzleitung` (Enum, Requests,
Responses, generierte Typen), DB-Spalten und CHECK-Constraints, Audit-Schlüssel
`einsatzleitung_bestimmt`, Fehler-`grund` `letzte_einsatzleitung`, Schema-Namen
(`LetzteEinsatzleitung`), schon geschriebene ETB-Einträge, ADRs (Geschichte, auch in
Dateinamen), Kommentare im Code, die die Rolle beim Wire-Namen nennen.

**Ändert sich, wo die Rolle gemeint ist:**

| Bereich | Stellen (Stand Scan 07.12.2026) |
| --- | --- |
| Vokabular | `frontend/src/einsatz/rollenVokabular.ts`: `EINSATZ_ROLLE.einsatzleitung.name`; `MODUL_STUFE.einsatzfuehrung.darf` aus den Namen zusammensetzen statt Literal |
| Frontend-Texte | rund 30 feste Literale, u. a. `stammdaten/rechteText.ts`, `zugangsprotokoll/zugangsprotokollText.ts` (Ereignis „Einsatzleitung bestimmt“, „Letzte Einsatzleitung in: …“), `pages/einstellungen/EinsatzleitungBestimmen.tsx` (5), `EinsatzGeraete.tsx`, `EinsatzHelfer.tsx` (Einstellungsseite, liest die Führung), `MitgliederKlappteil.tsx` (3), `EinsaetzePage.tsx`, `BenutzerPage.tsx` (3), `einsatz/ModulGesperrt.tsx` (2), `einsatz/sackgasse.ts` (2). Wo ein Literal den Rollennamen nennt, setzt es ihn aus `EINSATZ_ROLLE.einsatzleitung.name` zusammen |
| Servermeldungen | `src/error.rs` (409), `src/einsatz/repo.rs` (3), `src/routes/einsatz.rs` (Hinweis beim Anlegen; ETB-Text „Einsatzverwaltung durch Administration bestimmt: …“), `src/geraet/repo.rs`, `src/routes/support.rs`, `src/routes/anbindungen.rs` (ETB), `src/helfer/review_zugang.rs` (ETB, liest die Führung) |
| Öffentliche API | Beschreibungen in `src/public_api/{rechner,lage,einsaetze,meldung_vorschlag}.rs`, `src/public_api/description.md`; `docs/api/public-v1.json` neu erzeugen (Drift-Test `tests/public_api_spec_aktuell.rs`); `docs/api/maschinenzugang.md` |
| Anwenderdoku | rund 450 Zeilen in fast allen Kapiteln unter `docs/anwender/kapitel/`, `README.md` (Rollentabelle), `docs/anwender/AGENTS.md` (zwei Beispielsätze) |
| Bilder | Kapitel, deren Bilder den Rollennamen zeigen, neu erzeugen (mindestens `rechte-im-einsatz`, `einsatz-oberflaeche`; weitere, wo „Nur Ansicht · nur Einsatzleitung …“ oder „Eigene Rolle: …“ im Bild steht). `bilder/rechte-im-einsatz/einsatzleitung-bestimmen*.png` heißt künftig `einsatzverwaltung-bestimmen*.png` |
| Architekturdoku | lebende arc42-Kapitel `docs/architektur/` 01, 03, 04, 05, 06, 08, 11, 12 (Glossar: neuer Eintrag „Einsatzverwaltung“, Abgrenzung zu EL und Einsatzleiter) |
| Skizzen | SVG-Quellen unter `docs/anwender/skizzen/` (u. a. `externe-lagemonitore/spiegel.svg`, `instanzkopplung/spiegel.svg`, `lagebild-extern/elw-hub.svg`), wo die Stufe gemeint ist; ihre PNGs neu erzeugen. `helfer-anmelden/vermittlung.svg` folgt Entscheidung 3 |
| Weitere Doku | `docs/datenschutz/` (u. a. DSFA-Vorlage Ortung), `docs/betrieb/`, `docs/betrieb-oidc.md`, `docs/konzepte/`: Stellen, die die Stufe meinen. Inhaltlich ändert sich nichts; eine schon ausgefüllte DSFA bleibt richtig, nur der Name in der App ist neu |
| Bereichs-`AGENTS.md` | nur Sätze, die einen sichtbaren Text zitieren (etwa einen Grund „nur Einsatzleitung …“); Sätze, die die Rolle technisch beim Wire-Namen nennen, bleiben |
| Regel | `frontend/AGENTS.md`, „Begriffe“, Punkt „Rollen-Vokabular“: ein Satz zur Abgrenzung und zum Wächter |
| Fernmeldeskizze | „Einsatzverwaltung: kein Schreibrecht“ → „Einsatzdaten: kein Schreibrecht“ (Entscheidung 6) |
| Tests | rund 51 Unit-Tests, rund 20 e2e-Stellen, die den Rollennamen erwarten; `e2e/laufzeiten.json` folgt geänderten Testtiteln; Rust: `tests/einsatz_leitung_schutz.rs`, `tests/anhang_metadaten.rs` |

**Bleibt, weil die Funktion oder Person gemeint ist:** Führungsfunktion EL (`src/fuehrung/mod.rs`),
ETB „Einsatzleitung übernommen“, „Übergabe der Einsatzleitung …“, Einsatzleiter-Angabe,
Organigramm, Fernmeldeskizze, Funk- und Kommunikationsplan, Einsatzbericht, Meldungsempfänger
„Einsatzleitung“, „Meldung an die Einsatzleitung“ am Gerät, Rufnamen und Demo-Daten, Website,
Helfer-App, sowie alle Texte aus Entscheidung 3.

## Regel für Zweifelsfälle (für die Doku und die Servertexte)

Je Satz fragen: **Nennt er, wer in der App etwas darf?**

- Ja, und das Recht hat nur die oberste Stufe → „Einsatzverwaltung“.
- Ja, aber das Recht haben mehrere Stufen (etwa Vorschläge der Maschinenschnittstelle übernehmen,
  was auch Führungspersonal darf) → die Stufen genau nennen („Einsatzverwaltung oder
  Führungspersonal“) oder neutral („die Führung im Einsatz“), nie „Einsatzleitung“. Welche Stufen
  es sind, steht am Code (`src/einsatz/berechtigung.rs`, Extractor der Route).
- Nein, er meint die führende Stelle in der echten Lage (Meldungen gehen an die Einsatzleitung,
  Helfer melden sich bei ihr, Funk) → „Einsatzleitung“ bleibt.
- Hinweise, die die App an Rollen schickt (`Adressat::Einsatzleitung`: Speicherkontingent,
  Kopplung läuft ab, Führungsübergabe gekoppelter Instanzen, Spiegelhinweise) → „Einsatzverwaltung“.
  Hinweise an `Adressat::Funktion(El)` (Meldungen, Befehle, Erinnerungen) → „EL“ bzw.
  „Einsatzleitung“ bleibt.

## Kapitel „Rechte im Einsatz“

Bekommt im Hintergrund einen kurzen Absatz zur Abgrenzung: Die Einsatzverwaltung ist ein Recht in
der App, keine Funktion; wer den Einsatz führt, ist der Einsatzleiter in den Einsatzdaten bzw. die
Führungsfunktion EL. Dazu der offene Satz zu Entscheidung 2: Wer die Einsatzverwaltung trägt und
keine Führungsfunktion hat, gilt bis auf Weiteres als EL (Kopf „Einsatzleitung“, ETB „EL“,
Hinweise an EL).

## Wächter

`frontend/src/einsatz/rollenVokabular.guard.test.ts` wird erweitert:

1. **Frontend:** „Einsatzleitung“ als eigenes Wort (nicht Teil eines Bezeichners wie
   `EinsatzleitungBestimmen` oder `bestimmeEinsatzleitung`) ist im sichtbaren Code (ohne
   Kommentare und Tests, wie bisher) nur in einer benannten Liste von Dateien erlaubt, in denen es
   die Funktion oder Person meint (Führungsfunktionen, Fernmeldeskizze, Funk-/Kommunikationsplan,
   Organigramm und Führungsorganisation, Einsatzleiter-Angabe, Einsatzdaten, Einsatzbericht,
   Gerätemeldungen, Bereitstellungsraum-Eintreffen, Geräte- und Helferseiten aus Entscheidung 3).
   Jeder Eintrag trägt seinen Grund. Ebenso steht „Einsatzverwaltung“ als sichtbarer Text nur
   in `rollenVokabular.ts`; andere Stellen setzen den Namen aus dem Vokabular zusammen.
   Unabhängig von der Liste verbietet er überall die Rollenwendungen „nur Einsatzleitung“, „nur die Einsatzleitung“, „letzte (aktive)
   Einsatzleitung“, „Einsatzleitung und Führungspersonal“, „Einsatzleitung, Führungspersonal“,
   „Einsatzleitung oder “ und „Rolle: Einsatzleitung“. Selbstbeweise wie bisher.
2. **Anwenderdoku:** dieselben Rollenwendungen in `docs/anwender/kapitel/*.md` sind verboten.

Was der Wächter nicht sieht (zusammengesetzte Texte, Servermeldungen, Bilder), bleibt
Review-Sache und steht in seinem Kopf.

## Dem Bauenden überlassen

- Die Einordnung jeder einzelnen Doku-Zeile nach der Regel oben (der Scan vom 07.12.2026 ist ein
  Ausgangspunkt, keine Liste zum Abhaken).
- Die genaue Dateiliste des Wächters und die Form der Muster.
- Welche Kapitelbilder außer `rechte-im-einsatz` und `einsatz-oberflaeche` den Namen zeigen (Kopf
  der Bilder-Specs und Alt-Texte lesen).
- Ob die Servertexte eine gemeinsame Konstante bekommen (Vorgabe: nein, wenige Literale; die
  Rechtematrix macht Namen ohnehin zu Daten).

## Reihenfolge zu LLH-2282 und LLH-2283

Beide laufen gleichzeitig in anderen Sitzungen und berühren dieselben Dateien
(`rollenVokabular.ts`, `rechte-im-einsatz.md`, `EinsatzleitungBestimmen.tsx`). Dieser PR geht
zuerst (Elternauftrag LLH-2255: „Zuerst die Begriffe“); die anderen ziehen den neuen Namen nach.
