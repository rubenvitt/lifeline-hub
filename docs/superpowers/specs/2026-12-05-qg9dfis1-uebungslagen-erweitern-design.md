# Übungslagen erweitern: was den Demo-Daten für Schulung und Übung fehlt (LLH-2316)

Zunder: https://zunder.rubeen.dev/#/aufgabe/qg9dfis19w00skx76ji0rkoe · Paket LLH-2261 (Einarbeitung
12/2026) · Route `entwurf` (E1: Auswahl der Daten, Konten, Stadtfest; E2: Regeln der Demo-Spec und
des Bildlaufs; E3: Backend, Frontend, Bildlauf)

## Warum

Ruben am Kapitel „Demo-Daten“ (29.11.2026): „sollten wir den Demoteil ergänzen?“ Beim Bau des
Einarbeitungs-Leitfadens begannen 74 Übungen mit einem Anlegeschritt. Die meisten davon sind
Lernziel (Tier erfassen, Einheit bilden, Anruf aufnehmen) und bleiben. Ein Teil ist reine
Voraussetzung, weil die Übungslage etwas nicht mitbringt:

| Voraussetzung | Übungen | Heute |
| --- | --- | --- |
| zweites Konto (Führungspersonal mit Funktion, Schreibrecht, Mitarbeit) | 12 | Konto von Hand anlegen und aufnehmen |
| laufendes Zeitfenster mit Verpflegungsstelle | 2 (Geräte) | Stelle und Zeitfenster anlegen |
| Nachforderung bis „Eingetroffen“ | 1 | absetzen, zusagen, Abfahrt, Eintreffen |
| aktiver Bereitstellungsraum | 3 | nur Leitfadentext: Starkregen hat schon einen aktiven Raum |

Dazu haben neun Module der Einsatz-Rail in keiner Lage Daten (Verpflegung, Nachforderungen,
Ablösung, Tiere, Schäden, Wetter & Pegel, Chat, Dokumente, Informationstelefon). Wer die Anwendung
mit den Übungslagen kennenlernt, sieht leere Seiten und hält sie für unfertig.

## Ziele

1. Jedes Modul der Rail hat in mindestens einer Lage Daten, außer den Ausnahmen unten.
2. Die Übungen, deren Anlegeschritt nur Voraussetzung ist, kommen ohne ihn aus.
3. Auf Wunsch legt der Import zwei Übungskonten an, mit denen sich Rechte, Meldungseingang und
   Erwähnungen zu zweit erleben lassen.
4. Das Stadtfest zeigt die Eigenheiten eines Sanitätsdienstes (Lagebild-Reihe „Sanitätsdienst“,
   laufender Schichtplan), bleibt aber als Übung markiert.
5. Die Regeln, die das bisher verboten, sind abgelöst und stehen an einer Stelle (ADR).

**Keine Ziele:** ein festgelegter Pegel (bleibt verboten, s. Entscheidung 2); Daten in Chat,
Dokumenten und Informationstelefon; ein Verpflegungsplan in den Stammdaten; eine dritte Lage; die
Neuerzeugung des Leitfadens (eigene Aufgabe).
**Anti-Ziele:** ein Alarm direkt nach dem Import; ein Übungskonto mit bekanntem oder festem
Passwort; ein Übungskonto, das ohne die Übungslage weiterlebt und sich anmelden kann.

## Entscheidungen mit Ruben (05.12.2026, Rückfrage an der Aufgabe)

1. **Übungskonten:** ja, zwei: „Führung“ und „Mitarbeit“; per Häkchen beim Import.
2. **Pegel:** bleibt verboten. Der Messwert kommt immer live von PEGELONLINE, Musterstadt hat
   keine echte Station, und „Leitpegel festlegen“ ist selbst Lernziel.
3. **Stadtfest:** bleibt Einsatzart Übung, bekommt die Reihe „Sanitätsdienst“ und einen laufenden
   Schichtplan; die Ablösung öffnet auf „Schichtplan“, sobald der Einsatz einen hat.
4. **Schnitt:** eine ADR, vier Teilaufgaben; die Neuerzeugung des Leitfadens ist eine eigene
   Aufgabe.

## Wege, die erwogen wurden

- **Konten:** (a) zwei Konten Führung + Mitarbeit — gewählt, deckt alle 12 Übungen, Beobachter
  entsteht durch Umstellen der Rolle; (b) Mitarbeit + Beobachter — Übungen mit Funktion (S2, S4)
  bräuchten weiter ein eigenes Konto; (c) keine Konten, nur ein Kapitelabschnitt „Testkonto
  anlegen“ — lässt die 12 Voraussetzungsschritte stehen.
- **Stadtfest:** (a) Übung + Reihe + Schichtplan + Ablösung nach Schichtplan — gewählt;
  (b) nur die Daten, Ablösung bleibt nach Einsatzart — Sanitätsdienst-Eindruck fehlt beim ersten
  Öffnen; (c) Übung als eigenes Kennzeichen neben der Einsatzart — großer Umbau (Marke, PDF,
  öffentliche API), kein Gewinn außerhalb der Demo.
- **Bildlauf:** (a) Specs nutzen die Lage, wo das Bild passt, und füllen nur Fehlendes —
  gewählt (Call); (b) Bildlauf importiert eine eigene, schlanke Lage — zweite Datenwelt, die
  driftet; (c) Specs löschen die neuen Demo-Daten vor dem Bild — Bilder zeigen dann nicht, was
  Anwender sehen.

## Die ADR

Nächste freie Nummer, Titel etwa „Übungslagen dürfen Konten und laufende Fristen tragen“. Sie
löst aus der eingefrorenen Spec `openspec/specs/demo-daten/spec.md` ab:

| Bisher (Spec / LFH-690) | Neu |
| --- | --- |
| „MUST NOT ein Benutzerkonto anlegen“, Szenario „Kein Benutzerkonto“ | Ohne Häkchen unverändert. Mit Häkchen genau zwei Konten je Lage, Regeln unten. Nie eine Zuordnung Personal ↔ Konto (D8 bleibt). |
| „weitere Mitgliedschaften MUST NOT entstehen“, Szenario „Einzige Mitgliedschaft“ | Ohne Häkchen unverändert; mit Häkchen die zwei Übungskonten als Mitglieder. |
| „nichts in der Zukunft außer höchstens einer Erinnerung“ | Fristen und Enden in der Zukunft sind erlaubt. |
| „Beim Import MUST NOT ein Alarm entstehen“ (D10, Szenario „Kein Alarm nach dem Import“) | **Der erste Scheduler-Takt löst nichts aus; in den ersten 30 Minuten entsteht nichts der Stufe Alarm.** Hinweise dürfen nach dem ersten Takt kommen; die Übung soll Vorwarnung und Überfälligkeit erleben (Abschnitt „Zeit und Alarm“). |
| (neu) | Demo-markierte Konten werden nicht an gekoppelte Instanzen verteilt. |
| „Einen maßgeblichen Pegel MUST NOT“ | bleibt |
| Einsatzart `uebung` | bleibt für beide Lagen |

Die ADR bekommt Prüfungen im Stil der übrigen ADRs (`verbiete`/`verlange`), soweit sich etwas
mechanisch prüfen lässt; die Regeln für den Code wandern nach `src/AGENTS.md`, „Backend —
Demo-Daten zur Laufzeit“.

## Was die Lagen zusätzlich tragen

Alle neuen Datensätze entstehen wie bisher im Drehbuch über dieselben Funktionen wie im Betrieb,
innerhalb der einen Import-Transaktion (`…_tx`). Wo es heute nur einen Pool-Weg gibt, wird er
mechanisch geteilt (Muster LFH-690 D5): `nachforderung::repo` (`sage_zu`, `update_status`),
`abloesung::repo::vollzug` (`vollziehen`), `einsatz::lagekennzahl::waehlen`, der Handstatus-Ablauf
aus `routes/einsatz_einheit.rs`, die ETB-Texte von Tier und Schaden (heute im Handler; eine
Textfunktion, die Handler und Import teilen). Alles hängt am Demo-Einsatz und fällt beim Entfernen
über die Kaskade; neue Stammdaten entstehen keine.

### Starkregen

- **Nachforderungen (3):** „RTW“ ×2 angefordert (offen); „Betreuungsgruppe“ zugesagt, Eintreffen
  erwartet in 45 min; „Tauchpumpe“ ×3 eingetroffen, noch nicht übernommen (Ausgangslage der Übung
  „Material übernehmen“).
- **Verpflegung:** eine Stelle „Feldküche Gesamtschule“ in Betrieb; ein abgeschlossenes Zeitfenster
  (Frühstück) und ein laufendes (Beginn vor 30 min, Ende in 90 min) mit der Stelle verknüpft und
  einer Ausgabe. Kein Verpflegungsplan.
- **Tiere (2):** Katze, aufgenommen, Halter ist eine Demo-Person; Hund, vermisst.
- **Schäden (2):** „Keller unter Wasser, Heizöl“ offen, verortet, mit Gefahr; „Straße unterspült“
  übergeben (Freitext-Empfänger, kein Verweis auf eine Organisation).
- **Einheit ohne Fahrzeug:** „Erkundungstrupp Mühlbach“ aus zwei Demo-Kräften, mit Status von Hand.
  Braucht ggf. einen weiteren Eintrag im Katalogbedarf (`katalog_bedarf_einsatz`).
- **Ablösung:** laufende Schichten an zwei Einheiten; eine vollzogene Ablösung vor etwa 60 min
  (die Zeitachse zeigt Ablöser und Abgelöste). Die Fälligkeit setzt das Drehbuch **fest relativ zum
  Import** (eine in etwa 90 min, eine in einigen Stunden), nicht aus den Wechselzeiten des
  Schichtmodells: „12-h-Schicht Hochwasser“ wechselt um 06:00 und 18:00, eine daraus berechnete
  Fälligkeit hinge an der Uhrzeit des Imports (bei 17:50 käme die Vorwarnung sofort). Für die bald
  fällige Schicht ist ein Ablöser eingeplant, damit der Planungshinweis (Vorlauf 120 min) nicht
  schon beim Import fällig ist. Übernimmt der Einsatz die Vorgabe der Organisation statt des
  Szenario-Modells, gelten deren Vorwarnzeiten; die Fälligkeit bleibt die des Drehbuchs.
- **Einsatzort** (Call): ein fiktiver Ort in Musterstadt mit Koordinate, passend zur Lagekarte.
  Damit zeigt „Wetter & Pegel“ das Wetter am Ort (live, wie im Betrieb); ein Pegel bleibt aus.

### Stadtfest

- **Lagebild-Reihe „Sanitätsdienst“** gewählt (wie `vorbelegen_tx` es bei der Anlage eines
  Sanitätsdienstes täte).
- **Laufender Schichtplan im Einsatz:** Blöcke über `create_bloecke_tx::<Einsatzplan>` (Muster:
  `demo/planung.rs` mit `Vorplanung`), mit Demo-Kräften des Stadtfests; ein Block läuft, der
  nächste beginnt nach der 30-Minuten-Grenze. **Nur der Plan**, keine laufenden Schichten im Modul
  Ablösung (das Stadtfest hat kein Schichtmodell). Die Vorplanung am Samstag bleibt unverändert.
- **Handstatus** an „Streife 1“ (Einheit ohne Fahrzeug, Ausgangslage der Geräte-Übung „Auftrag an
  die Einheit“).

### Zeit und Alarm

Fachliche Zeiten weiter relativ zum Import (Szenariouhr). Die Regel hat zwei Teile und gilt für
die ganze Lage, Bestand und Neues:

- **Der erste Scheduler-Takt löst nichts aus** (wie bisher, D10): keine Erinnerung, keine
  Benachrichtigung, gleich welcher Stufe.
- **In den ersten 30 Minuten entsteht nichts der Stufe Alarm** (`BenachrichtigungArt::stufe`).
  Hinweise (Rückmeldung überfällig, „nächste Lagebesprechung“, Vorwarnung, überfällige
  Nachforderung, „Wechsel fällig“) dürfen nach dem ersten Takt kommen, wie heute schon bei
  Import + 20 bzw. 25 min. Der Bestand muss dafür nicht verschoben werden.

Prüfung: Takt zum Importzeitpunkt löst nichts aus; Takte bis Import + 29 min erzeugen keine
Benachrichtigung der Stufe Alarm. Die Zeiten des Drehbuchs sind fest; sie werden nicht aus
Fristeinstellungen der Organisation gerechnet (wie bisher, D10).

## Übungskonten

- **Wahl beim Import:** Häkchen „Übungskonten anlegen“ im Paneel der Lage, beim Importieren und
  beim Neu-Importieren. Nur sichtbar, wenn die Anmeldung mit Passwort aktiv ist
  (`passwort_provider_aktiv`); sonst steht dort, warum nicht.
- **Je Lage zwei Konten**, Org-Rolle keine, Systemrolle keine:
  - „Übung Führung“: Mitglied mit Rolle Führungspersonal, besetzt eine Führungsfunktion (S2).
  - „Übung Mitarbeit“: Mitglied mit Rolle Mitarbeit.
  Benutzernamen sind instanzweit eindeutig; der Name enthält Lage und Organisation (Form ist Call
  des Baus). Jedes Konto trägt die Demo-Marke (`demo_herkunft`, neuer Tabellenwert per Migration).
- **Passwort:** je Konto ein Einmalpasswort aus `erzeuge_einmalpasswort`, Änderungszwang beim
  ersten Login wie bei „Einmalpasswort vergeben“. Gehasht wird vor der Transaktion (der Hash ist
  async und gedrosselt). Die Passwörter stehen **nur** in der Antwort des Imports
  (`Cache-Control: no-store`) und einmal im Dialog; nie im Bericht am Import-Kopf, in einer Spur
  oder im Log. Der Admin-Audit nennt die angelegten Konten ohne Passwort.
- **Entfernen deaktiviert, löscht nicht.** Die Anwendung hat keinen Löschweg für Konten, und
  Zugangsprotokoll, Audit und Sitzungen verweisen auf sie. „Entfernen“ der Lage deaktiviert die
  beiden Konten (Sitzungen enden) und lässt die Marke stehen. Ein späterer Import mit Häkchen nimmt
  ein deaktiviertes Demo-Konto desselben Namens wieder (aktivieren, neues Einmalpasswort); ein
  aktives oder ein **nicht** markiertes Konto desselben Namens bricht den Import mit 409 ab und
  nennt den Namen.
- **Wiederaufnahme statt 409 bei eigenen Konten:** Hat ein Admin ein Übungskonto nach dem
  Entfernen von Hand wieder aktiviert, nimmt der nächste Import mit Häkchen es trotzdem wieder
  (neues Einmalpasswort, Sitzungen enden). 409 gibt es nur bei einem **nicht** markierten Konto
  desselben Namens. Die Benutzerverwaltung zeigt Übungskonten mit der Demo-Marke, sperrt aber
  nichts.
- **Nicht an gekoppelte Instanzen.** Konten sind eine verteilte Stammdatenart
  (`instanz/stammdaten`, mit Passwort-Hash). Ein Übungskonto am ELW wäre dort anmeldbar und bliebe
  aktiv, solange das ELW nichts vom Entfernen erfährt — genau das Anti-Ziel. Deshalb filtern
  Lieferung und Bestand demo-markierte Konten heraus. Die übrigen Demo-Stammdaten (Fahrzeuge,
  Kräfte) werden weiter verteilt wie heute; das ist nicht Teil dieser Aufgabe.
- **„DB wie vorher“** (D12) bekommt die Ausnahme: deaktivierte Demo-Konten bleiben.
- **Der Bericht** zählt Konten als eigene Art (angelegt / wieder genutzt bzw. deaktiviert).

## Stadtfest: Ablösung öffnet auf Schichtplan

Heute: `AbloesungPage` wählt „plan“ nur bei Einsatzart Sanitätsdienst. Neu: „plan“, wenn die
Einsatzart Sanitätsdienst ist **oder** der Einsatz einen Schichtplan hat; sonst „laufend“. Das gilt
für jeden Einsatz, nicht nur die Demo. Woher die Seite „hat einen Schichtplan“ weiß, ist Call des
Baus (vorhandene Abfrage des Plans oder ein Feld am Einsatz).

## Bildlauf und Doku

- **Regel** in `docs/anwender/AGENTS.md`, „Daten:“: die Liste nennt, was die Lagen jetzt tragen;
  statt „das Demo-Szenario wird dafür nicht erweitert“ gilt: Bilder-Specs nutzen die Daten der
  Lage, wo das Bild sie zeigen soll, füllen nur Fehlendes über die API und bauen nie auf eine leere
  Liste oder eine feste Gesamtzahl. Erweitert wird die Lage für Anwender, nicht für ein Bild.
- **Specs, die brechen oder einfacher werden:** `tiere`, `schaeden` (füllen heute nur bei leerer
  Liste — würden mit Demo-Daten still nichts anlegen), `nachforderung`, `verpflegung`,
  `geraet-verpflegung`, `geraet-einheit`, `abloesung` (feste Kartenzahlen), `geraete-koppeln`,
  `ueberblick`/`lagebild` (Offene Vorgänge zählen Nachforderungen und Ablösung mit). Der Bildlauf
  importiert Starkregen **ohne** Übungskonten; die Konten-Kapitel (`benutzer`,
  `rechte-im-einsatz`, `chat`) bleiben deshalb unverändert. Betroffene Kapitel bekommen neue Bilder.
- **Kapitel `demo-daten`** (LLH-2262): was jede Lage trägt (vollständig, je Modul), was bewusst
  fehlt und warum (Pegel, Chat, Dokumente, Informationstelefon), Übungskonten (Häkchen,
  Einmalpasswort, Entfernen deaktiviert), „wird nicht archiviert“, „wird nicht gespiegelt“; der
  Formfehler bei „Patientenkontakte“.
- **Kapitel `abloesung`:** die neue Öffnungsregel.
- **Leitfaden:** `.claude/skills/einarbeitung-leitfaden/briefe/kapitel.md` (Inhalt der Lagen und
  die Regel „nenne als ersten Schritt, was die Lage vermutlich nicht hat“) nachziehen. Neu erzeugt
  wird der Leitfaden in einer eigenen Aufgabe.

## Bewusste Ausnahmen vom Akzeptanzkriterium „jedes Modul hat Daten“

- **Wetter & Pegel:** Wetter ja (über den Einsatzort), Pegel nein (Entscheidung 2).
- **Chat:** benutzerbezogen (Ungelesen-Zähler); mit den Übungskonten zu zweit erlebbar.
- **Dokumente:** nur Uploads, Hochladen ist das Lernziel.
- **Informationstelefon:** Anruf aufnehmen ist das Lernziel.

Das Kapitel `demo-daten` nennt diese Ausnahmen.

## Prüfungen, die sich ändern

- `tests/demo_daten.rs`: Zählungen je Modul, Lagekennzahlen (Starkregen bleibt ohne „pegel“),
  Mitglieder (1 ohne Häkchen, 3 mit), „DB wie vorher“ mit Konten-Ausnahme.
- `src/demo/import_tests.rs`: ETB-Zahl und je Typ, „keine Ablösungsfrist“ wird zur
  30-Minuten-Regel, Benutzerzahl (ohne Häkchen gleich, mit Häkchen +2).
- `src/demo/szenario.rs`: Katalogbedarf, „höchstens eine Erinnerung in der Zukunft“ entfällt.
- `src/demo/stadtfest_tests.rs`: Schichtplan, Reihe, Handstatus.
- Neue Tests: Konten (angelegt, Passwort nur in der Antwort, nicht im Bericht; Entfernen
  deaktiviert; Wiederaufnahme auch eines von Hand aktivierten Kontos; 409 bei fremdem Konto; ohne
  Passwort-Anmeldung abgelehnt; nicht in der Stammdaten-Lieferung an ein ELW);
  Öffnungsregel der Ablösung (Frontend).

## Teilaufgaben

1. **ADR und Starkregen-Daten:** ADR mit Prüfungen, `src/AGENTS.md`, `_tx`-Teilungen, neue
   Vorgänge im Drehbuch, Einsatzort, 30-Minuten-Regel, Tests.
2. **Übungskonten:** Migration der Marke, Import-Option und Antwort, Entfernen und
   Wiederaufnahme, Filter in der Stammdaten-Verteilung, Häkchen und Passwort-Dialog in der
   Verwaltung, Demo-Marke in der Benutzerliste, Tests.
3. **Stadtfest:** Reihe, Schichtplan, Handstatus, Öffnungsregel der Ablösung, Tests.
4. **Bildlauf, Kapitel, Leitfaden-Brief:** Regel in `docs/anwender/AGENTS.md`, Specs umbauen,
   Bilder neu, Kapitel `demo-daten` und `abloesung`, Brief `kapitel.md`.

Reihenfolge 1 → 2 → 3 → 4; 4 zuletzt, weil die Bilder den fertigen Stand zeigen. Je Teilaufgabe
ein PR gegen `alpha` (Entscheidung 4: kein großer PR), nacheinander; der erste trägt Entwurf und
Plan mit seiner Umsetzung, denn ein Plan allein bekommt keinen PR (`AGENTS.md`). Die Teilaufgaben
sind Zunder-Unteraufgaben.

Folgeaufgabe: Leitfaden neu erzeugen (Etappen mit Übungslagen), sobald der PR gemergt ist.

## Dem Bau überlassen

Bezeichnungen, Texte und Zeiten der neuen Datensätze im Rahmen oben; Form der Benutzernamen;
Bezugsquelle für „hat einen Schichtplan“; ob eine Prüfung der ADR mechanisch greift oder nur als
Test besteht; Reihenfolge der neuen Vorgänge im Drehbuch, solange die ETB-Chronologie hält.
