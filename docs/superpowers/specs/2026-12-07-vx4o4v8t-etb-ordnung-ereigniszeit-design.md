# ETB wahlweise nach Ereigniszeit ordnen

Zunder: https://zunder.rubeen.dev/#/aufgabe/vx4o4v8t6dthgsiapwg90s4l (LLH-2289)
Route `entwurf`: E2 (ändert die Funkprotokoll-Ordnung in `frontend/src/etb/AGENTS.md`) und E3
(Backend, Frontend, Anleitungen).

## Absicht

Ruben am Kapitel „Einsatztagebuch“ (30.11.2026): „Sortierbarkeit nach Zeit hinzufügen, nicht nur
laufende Nummer. Manche mögen das lieber, andere das.“ Wer das ETB liest, soll wählen können, ob die
Zeitachse nach laufender Nummer (wie heute) oder nach Ereigniszeit geordnet ist. Der Unterschied
zeigt sich an Nachträgen: Ein nachgetragener Eintrag hat eine hohe Nummer, aber eine frühe Zeit.
Nach Nummer steht er am Ende, nach Zeit dort, wo das Ereignis geschah.

## Ist-Stand

- Der Server liefert `GET /api/incidents/{id}/etb` nach `lfd_nr DESC`, seitenweise mit
  `before_lfd_nr`/`after_lfd_nr` (`src/etb/repo.rs:abfrage`, `src/routes/etb.rs:liste`).
- Die Zeitachse hält höchstens `FENSTER_MAX_SEITEN` (5) Seiten
  (`components/fensterBeideRichtungen.ts`, Cursor `ETB_CURSOR` in `etb/seitenfenster.ts`) und kehrt
  nur die Darstellung um (`funkprotokollFolge`): älteste oben, neueste unten über der Erfassung.
- Stundengruppen rechnen schon heute nach Ereigniszeit (`zeitachseModell.ts:gruppiereNachStunde`).
  Ein Nachtrag öffnet deshalb mitten in der Nummernfolge eine eigene, früher datierte Gruppe.
- Der Index `idx_etb_einsatz_ereigniszeit ON etb_eintrag(einsatz_id, ereigniszeit)` besteht
  (`migrations/0004_etb.sql`).
- Ein Vorbild für eine Gerätewahl ohne Wirkung auf den Druck ist die Zeitdarstellung
  (`anzeige/zeitDarstellungStore.ts`, LLH-1053 E3/E4).

## Ziele

- Die Zeitachse lässt sich zwischen „nach Nr.“ und „nach Zeit“ umschalten. Ohne Wahl gilt „nach Nr.“,
  das heutige Verhalten bleibt also unverändert.
- In beiden Ordnungen bleibt das Bild eines Funkprotokolls: das Älteste oben, das Jüngste unten über
  der Erfassung. Seitenweises Laden in beide Richtungen bleibt korrekt.
- Welche Ordnung gilt, ist auf jeder Breite erkennbar.
- Der Druck ordnet immer nach Nummer.
- `frontend/src/etb/AGENTS.md` und das Kapitel `docs/anwender/kapitel/einsatztagebuch.md` sind
  nachgezogen.

## Nicht-Ziele

- Keine Ordnung „neueste oben“, keine weiteren Sortierschlüssel (Typ, Von, An).
- Lagemeldungen (`pages/LagemeldungenPage.tsx`) bleiben, wie sie sind.
- Das Tagebuch in der Archiv-Akte (`aufbewahrung/ArchivAktePage.tsx`, `src/aufbewahrung/repo.rs:etb`)
  bleibt nach Nummer und liest die Gerätewahl nicht (eigene Entscheidung nach dem Builder-Check: Die
  Akte ist ein Beleg wie der Druck).
- Der Druck (`pages/EtbDruckPage.tsx`, `ladeEtbVollstaendig`) bekommt keine Wahl.
- Zähler (`/etb/counts`, `/etb/count`), Modulzähler und Sprungpalette ändern sich nicht: Die
  Ordnung ist kein Filtermerkmal.
- Öffentliche API v1 und Instanzkopplung bleiben unberührt.
- Keine Einstellung an Person, Einsatz oder Organisation.

## Anti-Ziele

- Eine Zeit-Ordnung, die nur das geladene Fenster umsortiert. Das liegt an den Rändern falsch: Ein
  Nachtrag mit hoher Nummer liegt auf einer der neuesten Seiten und landete oben im Fenster, und
  später nachgeladene ältere Einträge kämen darunter.
- Ein Umschalten, das unbemerkt bleibt: Wer ein ETB liest, darf nicht glauben, die Nummernfolge zu
  sehen, während er die Zeitfolge sieht, oder umgekehrt.

## Ansätze

1. **Server ordnet nach (Ereigniszeit, Nr.) mit eigenem Cursor (gewählt, 07.12.2026).** Ein neuer
   Listenparameter wählt die Ordnung, und die Seiten schneidet der Server per Keyset auf dem Paar
   `(ereigniszeit, lfd_nr)`. Das Fenster bleibt in beide Richtungen lückenlos. Backend und Frontend
   ändern sich, eine Migration ist voraussichtlich nicht nötig (Index vorhanden).
2. Nur im Browser umsortieren: billiger, aber an den Fenstergrenzen falsch (Anti-Ziel). Verworfen.
3. In der Zeit-Ordnung alles laden: richtig, aber ein ETB mit Tausenden Einträgen sprengt das
   Fenster (LFH-947), das Gedächtnis gemerkten Renderns und das Lagebild ohne Netz. Verworfen.

## Entscheidungen des Menschen (07.12.2026)

- **D1 Weg:** Server, Keyset-Cursor (Ansatz 1).
- **D2 Gedächtnis:** Die Wahl merkt sich das **Gerät** (`localStorage`), einsatzübergreifend, wie die
  Zeitdarstellung. Sie steht nicht in der Adresse und nicht am Server.
- **D3 Berichtigung:** Eine Berichtigung steht in der Zeit-Ordnung **an ihrer eigenen
  Ereigniszeit**, nicht unter dem Original. Die Verweise „→ Nr. …“ und „berichtigt durch Nr. …“
  bleiben die Verbindung.
- **D4 Ungelesenes:** In der Zeit-Ordnung gibt es keine Trennlinie der Lesemarke. Stattdessen trägt
  **jede ungelesene Zeile eine Marke „neu“** (`lfd_nr` > `gesichtet_lfd_nr`), egal wo sie steht.

## Ohne Rückfrage vorgeschlagen und am 07.12. nicht widersprochen

- **V1 Vorgabe:** Ohne gespeicherte Wahl gilt „nach Nr.“.
- **V2 Nachträge** stehen in der Zeit-Ordnung an ihrer Ereigniszeit und behalten die bestehende
  Nachtrag-Marke (`istNachgetragen`). Bei gleicher Ereigniszeit entscheidet die Nummer (aufsteigend).
- **V3 Gepufferte Zeilen** (noch nicht gesendet oder abgelehnt, ohne Nummer) stehen in beiden
  Ordnungen ganz unten, wie heute. Sie sind noch nicht im Buch.
- **V4 Erkennbarkeit:** ein Umschalter „Nr. | Zeit“ im Seitenkopf (Umsetzung: in der Filterleiste
  brach die Leiste bei 1180 px um) und ein Pfeil an der
  ordnenden Spalte im Spaltenkopf (nach dem Builder-Check: nur wo es ihn gibt, kompakte Dichte ab
  `lg`). Unter `md` steht die Wahl im Menü „Weitere“.
- **V5 Druck** ordnet immer nach Nummer.
- **V6 Bildlauf:** Landet der eigene Eintrag oder ein mit „anzeigen“ freigegebener Zufluss mitten in
  der Liste statt am Ende, rollt die Seite zu dieser Zeile statt ans Ende.
- **V7 Ohne Netz:** Die Zeit-Ordnung ist eine feste ETB-Ansicht und geht wie die Vorgabe ins
  Lagebild ohne Netz.

## Entwurf

### Server

**Wire.** `EtbAbfrageParams` (`src/routes/etb.rs`) bekommt neue Felder. Ihre Sprache folgt dem
bestehenden Typ (`von`, `bis`, `ohne_system`, `AGENTS.md`, „Bezeichner-Sprache“: ein neues Feld
folgt dessen Sprache):

- `ordnung`: `nr` (Vorgabe, auch wenn das Feld fehlt) oder `zeit`. Ein unbekannter Wert ergibt
  400 (`src/AGENTS.md`, Statuscode-Konvention: unbekannter Enum-Wert).
- `before_eintrag` / `after_eintrag`: Cursor der Zeit-Ordnung, die **Kennung** (`id`) des
  Randeintrags. Der Server löst sie im selben Einsatz zu `(ereigniszeit, lfd_nr)` auf. So braucht
  der Client keinen zusammengesetzten Wert und keinen Zeitstempel in der Adresse.
- `bis_eintrag`: Anker für einen Sprung (s. „Sprung“): die Seite, die mit diesem Eintrag als
  jüngstem **einschließlich** endet, absteigend.

**Regeln der Kombination** (`src/AGENTS.md`, Statuscode-Konvention): `before_eintrag`,
`after_eintrag` und `bis_eintrag` gelten nur mit `ordnung=zeit`, `before_lfd_nr`/`after_lfd_nr` nur
mit `ordnung=nr`. Je Abfrage höchstens ein Cursor. Ein Verstoß ergibt 422. Eine Cursor-Kennung,
die es im Einsatz nicht gibt, ergibt 422 mit eigenem Text. Die Seite beim Fehlen leer zu liefern,
täuschte ein Ende der Liste vor.

**Abfrage** (`repo::abfrage`): `ordnung` wird ein Enum in `repo::EtbFilter`, kein Filtermerkmal.
`filter_merkmale`, `filter_bedingung`, `anzahl` und `zaehle` sehen es nicht. In der Zeit-Ordnung:

- ohne Cursor: `ORDER BY e.ereigniszeit DESC, e.lfd_nr DESC LIMIT n`
- `before_eintrag = k`: `AND (e.ereigniszeit, e.lfd_nr) < (SELECT ereigniszeit, lfd_nr FROM
  etb_eintrag WHERE id = k AND einsatz_id = ?)`, absteigend
- `after_eintrag = k`: `> (…)`, aufsteigend gelesen und dann umgedreht, wie heute bei
  `after_lfd_nr`
- `bis_eintrag = k`: `<= (…)`, absteigend

Jede Seite liefert dieselbe Ordnung wie heute: **neueste zuerst**, nur dass „neueste“ in der
Zeit-Ordnung die späteste Ereigniszeit meint. Das Nachladen (Folgeaufträge, Anhänge, Berichtigungen,
Einheiten, Meldung in Lage) bleibt gleich.

**Index.** `EXPLAIN QUERY PLAN` für beide Richtungen prüfen. Trägt `idx_etb_einsatz_ereigniszeit`
die Abfrage nicht ohne Sortierschritt, kommt eine Migration für `(einsatz_id, ereigniszeit, lfd_nr)`
hinzu (`migrations/AGENTS.md`). Entscheidet der Builder am Messwert.

**Zeitformat.** Der Keyset-Vergleich ist ein Textvergleich auf `ereigniszeit`. Der Builder prüft,
dass jeder Schreibweg die Spalte im SQLite-Format `YYYY-MM-DD HH:MM:SS` (UTC) speichert, also
Erfassung, Puffer-Nachlauf, Systemeinträge, Instanz-Spiegel und Demo-Import. Weicht einer ab, ist
das ein Befund für den Menschen, bevor gebaut wird.

**Tests** (Rust): Beide Richtungen in der Zeit-Ordnung; Gleichstand der Zeit, entschieden nach
Nummer; Nachtrag mitten in der Zeitfolge; Lückenlosigkeit (alle Seiten nach unten = alle Seiten nach
oben = eine volle Abfrage); Kombination mit jedem Filtermerkmal; jede 422-Kombination; fremde
Cursor-Kennung aus einem anderen Einsatz ergibt 422 (Org- und Einsatz-Isolation); `ordnung` ändert
weder `count` noch `counts`. Wo `src/AGENTS.md` Property-Tests verlangt, die Lückenlosigkeit als
Eigenschaft.

### Client: Daten

- `api/etb.ts`: `EtbAbfrage` bekommt `ordnung?: 'nr' | 'zeit'` und die drei Cursorfelder.
  `listeEtb` schreibt sie. `zaehleEtb`/Zähler lassen `ordnung` weg.
- `etb/seitenfenster.ts`: ein zweiter Cursor-Adapter `ETB_CURSOR_ZEIT` (Cursor = `id` des
  Randeintrags) neben `ETB_CURSOR`, und `etbSeitenAbfrage` nach Ordnung. Der Adapter verlangt
  `einschliessendAelter`/`einschliessendNeuer`. Mit einer Kennung als Cursor gibt es kein `n ± 1`.
  Der Builder löst das über `bis_eintrag` (einschließlich) oder eine Erweiterung des Adapters, ohne
  das Verhalten für Chat und Infotelefon zu ändern.
- **Query-Key:** Die Ordnung steht im Filterobjekt des Keys `etbListe`, aber nur als
  `ordnung: 'zeit'`. Fehlt sie, bleibt der Key der Vorgabe unverändert, und bestehende Caches und
  Lagebilder gelten weiter. `ETB_FESTE_FILTERFELDER` nimmt `ordnung` auf (V7).
- **Gerätewahl** (D2): `etb/ordnungStore.ts` nach dem Muster von `anzeige/zeitDarstellungStore.ts`:
  reaktiv über `useSyncExternalStore`, Zugriff nur über `lib/sichererSpeicher` (`frontend/AGENTS.md`,
  Browserspeicher), Schlüssel `lifeline.etb.ordnung`. Versagt der Speicher, trägt das Modul die Wahl
  bis zum Neuladen. Der Ort kommt in `GERAETESPEICHER` (`offline/geraetRaeumung.ts`).
- **Druck** (V5): `EtbDruckPage` und `ladeEtbVollstaendig` lesen die Gerätewahl nie. Ein Test hält
  das fest.

### Client: Zeitachse

- `funkprotokollFolge`, Stundengruppen und Bündel bleiben. In der Zeit-Ordnung steigen die
  Stundengruppen von selbst auf, und ein Nachtrag öffnet keine zweite Gruppe derselben Stunde mehr.
- **Gepufferte Zeilen** bleiben in beiden Ordnungen unten (V3).
- **Lesemarke** (D4): In der Zeit-Ordnung entfällt die Trennlinie (`lesemarkeImFenster` liefert dann
  `false`). Die Marke „neu“ trägt **genau, was die Zahl der Lesemarke zählt**
  (`src/etb/lesemarke.rs:laden`), damit Banner und Marken nicht auseinanderlaufen (eigene
  Entscheidung nach dem Builder-Check):
  - gesendete Zeile mit `lfd_nr > gesichtet_lfd_nr`,
  - nicht vom eigenen Konto (`erfasser_id` ≠ eigene Benutzer-ID; „wer ihn schrieb, hat ihn gesehen“),
  - ist die Lesemarke ohne Systemeinträge geladen (`etbLesemarke(id, true)`), kein Systemeintrag.
  - **Ohne gesetzte Marke** (`gesichtet_lfd_nr` fehlt) trägt keine Zeile „neu“: Sonst stünde die
    Marke an jeder fremden Zeile. Das Banner bleibt wie heute.
  - **Unter einem Filter** gilt die Marke weiter. Sie hängt an der Zeile, nicht an ihrer Lage, und
    braucht deshalb nicht wie die Trennlinie das ungefilterte Fenster.
  - Ein mit „neu“ markierter Systemeintrag **bricht ein Bündel**, wie heute die Lesemarke
    (`brichtNach`).

  Die Marke selbst ist die bestehende der Lagemeldungen („Neu“, LLH-1206) oder ihre gemeinsame
  Grundlage, kein neues Bauteil. Das Banner („Zur Marke springen“, „alle als gesichtet markieren“)
  bleibt. „Zur Marke springen“ führt in der Zeit-Ordnung zur ersten ungelesenen Zeile in Lesefolge im
  Fenster, sonst wie heute zum Eintrag der Marke.
- **Zufluss** (`teileZufluss`, `einfrieren`): Die Wassermarke rechnet weiter nach `lfd_nr`. Ein neuer
  Eintrag ist an der höheren Nummer erkennbar, egal wo er in der Zeitfolge steht. Keine Änderung.
- **„anzeigen“ und eigener Eintrag** (V6): Steht die jüngste freigegebene oder eigene Zeile nicht am
  unteren Ende der Zeitachse, rollt die Seite zu ihr und hebt sie hervor (`scrolleZurZeile`, wie
  `?eintrag=`), statt ans Ende. Liegt ein eigener Nachtrag älter als das geladene Fenster, gilt der
  Sprung unten.
- **Fremder Nachtrag außerhalb des Blickfelds** (O1, entschieden 07.12.2026: Hinweis unten):
  Steht die Achse am Ende und ist nicht eingefroren, läuft sie mit der untersten Zeile mit
  (`useFunkprotokollLauf`). In der Zeit-Ordnung landet ein fremder Nachtrag mit früher Zeit aber
  still weiter oben. Nach Nummer stünde er unten im Blick. **Entschieden:** An der Stelle des
  Sammelbanners (unten über der Erfassung) steht dann ein Hinweis „1 Nachtrag weiter oben ·
  zeigen“ bzw. „n Nachträge …“. „zeigen“ rollt zur obersten dieser Zeilen und hebt sie hervor; der
  Hinweis geht weg, sobald sie gezeigt oder gesichtet sind. Erkannt wird der Fall wie der Zufluss an
  der Nummer: eine neue fremde Zeile mit `lfd_nr` über dem bisher gezeigten Höchststand, die nicht
  die unterste ist. Verworfen: kein Hinweis, nur die Marke „neu“ an der Zeile.
- **Eigener Eintrag außerhalb des Filters** (`pruefeAusserhalb`): Die Annahme „ein passender neuer
  Eintrag stünde in der ersten Seite“ gilt nur nach Nummer. In der Zeit-Ordnung fragt die Prüfung
  ohne Cache-Key mit `ordnung=nr` und `limit` klein ab, oder nimmt einen gleichwertigen Weg. Der
  Builder wählt.
- **Sprung `?eintrag=`** (`sprungRichtung`, `EtbPage`): Nach Nummer wie heute. In der Zeit-Ordnung
  lässt sich die Richtung ohne die Zeit des Ziels nicht bestimmen. Liegt das Ziel im Fenster, ist es
  „da“. Sonst ersetzt die Seite das Fenster durch die am Ziel verankerte Seite (`bis_eintrag`),
  ähnlich `zumKopf`. Darüber steht „Neuere laden“, darunter „Ältere laden“. Der Ausweg „Systemeinträge
  einblenden“ bleibt.
- **„Ältere laden“, „Neuere laden“, „Nach oben“** behalten ihre Bedeutung: älter heißt früher in der
  geltenden Ordnung.

### Client: Bedienung und Erkennbarkeit (V4)

- **Ab `md`:** Im Seitenkopf, vor dem Sendestatus, steht eine `Segmentleiste` mit dem
  Namen „Ordnung der Zeitachse“ und den Werten „Nr.“ und „Zeit“, Beschreibung „nach laufender
  Nummer“ bzw. „nach Ereigniszeit“. (Nachtrag aus der Umsetzung, 07.12.2026: geplant war das Ende
  der Filterleiste; dort brach sie bei 1180 px in eine zweite Zeile um und verletzte
  `rahmen-stehen-bleiben.spec.ts`. Die Filterleiste bleibt unverändert.)
- **Spaltenkopf, wo es ihn gibt:** `EtbSpaltenkopf` steht nur in der Zeilenform `spalten` (kompakte
  Dichte ab `lg`, `etb/etbSpalten.ts:etbZeilenform`). Dort trägt die ordnende Spalte („Nr.“ oder
  „Zeit“) einen kleinen Pfeil nach oben (aufsteigend, das Älteste oben) mit zugänglichem Namen
  („geordnet nach …“). (Nachtrag aus der Umsetzung: der Spaltenkopf ist als Ganzes `aria-hidden`,
  also auch der Pfeil; für Vorleser tragen der Umschalter als `radiogroup` und das Merkmal
  „nach Zeit“ die Ordnung.) Der Spaltenkopf schaltet nicht um: Es gibt einen Umschalter, nicht zwei. In
  den anderen Formen gibt es keinen Pfeil. Dort tragen Umschalter und Kopfzeile die Erkennbarkeit.
- **Unter `md`:** Die Wahl steht im Menü „Weitere“ als Auswahl mit zwei Einträgen.
- **Auf jeder Breite:** In der Zeit-Ordnung steht im Kopf neben der Zahl ein eigenes Merkmal „nach
  Zeit“. Es hängt **nicht** an `kopfMeta`, denn das liefert ohne Zählung `undefined` (lädt,
  gescheitert, ohne Netz), und gerade dann darf die Ordnung nicht unsichtbar werden. Das Merkmal
  steht also auch ohne Zählung (eigene Entscheidung nach dem Builder-Check). Damit ist die Ordnung
  auch ohne Spaltenkopf (Handschirm, schmal, komfortable Dichte) zu sehen. In der Vorgabe steht nichts
  zusätzlich.
- Umschalten lädt die Liste in der neuen Ordnung vom Kopf (das Ende über der Erfassung), wie beim
  Öffnen. Ein offenes Bündel, eine Hervorhebung oder ein Einfrierstand wird dabei nicht übernommen.

### Regeln und Doku

- `frontend/src/etb/AGENTS.md`:
  - Der erste Punkt („Keine Sortierung … Ordnung = Zeit (Server)“) wird zu: keine Spaltensortierung
    und kein Spaltenfilter. Die Ordnung wählt das Gerät zwischen Nr. und Zeit, der Server ordnet,
    und der Druck ordnet nach Nr.
  - „Funkprotokoll-Ordnung“: beide Ordnungen, die Lesemarke als Marke „neu“ in der Zeit-Ordnung,
    der Bildlauf zur Zeile (V6).
  - „Seitenfenster“: Cursor je Ordnung, Sprung per Anker.
  - Verweis auf dieses Design-Doc.
- `frontend/src/offline/AGENTS.md`, „Das ETB nur in festen Ansichten“: `ordnung` in der
  Positivliste.
- `docs/anwender/kapitel/einsatztagebuch.md`: Abschnitt zur Zeitachse (Ordnung wählen, was „nach
  Zeit“ mit Nachträgen und Berichtigungen macht, Marke „neu“, Druck nach Nummer), nach den Regeln in
  `docs/anwender/AGENTS.md` (Kapitelform, Bilder, Wächter). Ob ein neues Bild nötig ist, entscheidet
  der Builder dort.
- Der Kommentar in `EtbZeitachse.tsx` („Es gibt keine Sortierung … serverseitig festgelegt“) und der
  Doc-Kommentar an `repo::abfrage` werden angepasst.
- `scripts/adr-fuer.sh` für die berührten Pfade laufen lassen. Ob eine ADR nötig ist, entscheidet
  `docs/architektur/AGENTS.md`.

### Tests im Client

- Einheit: `ordnungStore` (Lesen, Schreiben, versagender Speicher), `etbSeitenAbfrage` je Ordnung,
  `istFesteEtbAnsicht` mit `ordnung`, Marke „neu“ und fehlende Trennlinie in der Zeit-Ordnung, Druck
  ohne Gerätewahl, Ziel von „anzeigen“ und eigenem Eintrag (V6).
- e2e: Umschalten auf „Zeit“; ein Nachtrag steht an seiner Zeit; der Kopf sagt „nach Zeit“; die
  Wahl übersteht ein Neuladen; der Druck bleibt nach Nummer.

## Dem Builder überlassen

- Genaue Gestalt des Cursor-Adapters für Kennungen (s. „Client: Daten“).
- Index-Migration ja oder nein, nach `EXPLAIN QUERY PLAN`.
- Weg der Prüfung „eigener Eintrag außerhalb des Filters“ in der Zeit-Ordnung.
- Ob das Kapitel ein neues Bild braucht.

## Nach dem Builder-Check (07.12.2026)

Eigene Entscheidungen, zum Prüfen beim Lesen:

- Unbekannter Wert von `ordnung` ergibt 400, nicht 422 (Statuscode-Konvention).
- Die Marke „neu“ folgt genau der Zählung der Lesemarke: nicht eigene Einträge, ohne Systemeinträge,
  wenn die Lesemarke so geladen ist, keine Marke ohne gesetzte Lesemarke. Sie gilt auch unter einem
  Filter und bricht ein Bündel.
- Den Pfeil gibt es nur im Spaltenkopf der kompakten Dichte ab `lg`. „nach Zeit“ steht als eigenes
  Merkmal im Kopf, auch ohne Zählung.
- Die Archiv-Akte bleibt nach Nummer.

Freigabe am 07.12.2026 mit allen eigenen Entscheidungen; O1: Hinweis unten.
