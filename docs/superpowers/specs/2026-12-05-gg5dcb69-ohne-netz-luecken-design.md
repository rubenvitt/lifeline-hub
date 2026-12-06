# Ohne Netz: Lücken je Modul entscheiden und schließen (LLH-2315)

Zunder: https://zunder.rubeen.dev/#/aufgabe/gg5dcb69bhogaloopvh7nnvh

Stand 05.12.2026. Scope-Map und Lösungsweg hat Ruben am 05.12.2026 freigegeben: Beta-Umfang
A + B + C + Informationstelefon, Geräte mit UHS und Verpflegung, nur die PAT-Nummer, Anrufe
vormerken. Die sieben Einzelfestlegungen der Map hat er ebenfalls abgenickt.

## Warum

„Arbeitet weiter, wenn das Netz ausfällt“ ist das erste Versprechen der Anwendung. Beim
Durcharbeiten der Anwenderdoku hat Ruben in vielen Kapiteln gelesen, was ohne Netz **nicht** geht.
Manche Lücken sind Zufall: Niemand hat den Prefix eingeordnet. Andere widersprechen sich. So
lässt sich eine Ausgabe der Verpflegung vormerken, nach einem Neustart steht aber nichts zum
Zählen da. Und ein gekoppeltes UHS-Tablet landet nach einem Neustart ohne Netz auf „Keine
Verbindung“ und kann gar nichts mehr vormerken. Ziel ist eine Tabelle, in der für jedes Modul
eine Entscheidung mit Grund steht, und dass die für die Beta zugesagten Zeilen geschlossen sind.

## Begriffe

- **Vorhalten:** Der Stand übersteht ein Neuladen oder einen Neustart ohne Netz. Für eine
  angemeldete Person steuert das die Registry `LAGEBILD_OFFLINE`, für ein gekoppeltes Gerät die
  neue Positivliste je Ansicht (Paket C). Die Frist beträgt höchstens 24 h.
- **Vormerken:** Die Eingabe geht in die Warteschlange (`offline/queue.ts`) und wird mit
  `client_id` gesendet, sobald Netz da ist.

## Ziele

1. Die Tabelle unten wird in das Kapitel `ohne-netz` übernommen und dort geführt (Abschnitt
   „Was ohne Netz geht, je Modul“). Sie ersetzt die heutigen Listen „Vorgehalten werden“ und
   „Nicht vorgehalten werden unter anderem“.
2. Paket A, B, C und die Anrufe des Informationstelefons (aus Paket D) sind vor der Beta umgesetzt.
3. Jede neue Datenart auf dem Gerät ist bewusst eingeordnet, mit Kürzung, Frist und Räumweg, und
   steht in `docs/betrieb/endgeraete.md`.

## Nicht-Ziele

- Bearbeiten bestehender Daten vormerken (Personendaten, PAT-Nummer, Kontamination, Termine,
  Skizzen). ADR-0008 bleibt in diesem Punkt unverändert. Einzige Ausnahme sind die Zustandswechsel
  der Erinnerungen in Paket D, mit eigenem Nachtrag.
- Chat, Dokumente, Lageberichte und die Aufträge der Helfer-App offline.
- Ein Lagebild auf Lagemonitoren.

## Was nicht passieren darf

- Was ohne Netz gezeigt wird, darf nicht aktueller aussehen, als es ist. Das gilt besonders für
  Pegel, Wetter und Warnungen.
- Auf einem unbeaufsichtigten Gerät dürfen keine Gesundheitsdaten über die eigene Stelle hinaus
  liegen, und nichts darf länger liegen als die Kopplung gilt.
- Ein nachgereichter Eintrag darf einen neueren Stand nicht still überschreiben.

## Die Tabelle

| Modul | lesbar ohne Netz | vormerkbar | Grund | Paket |
|---|---|---|---|---|
| Einsatztagebuch | ja, feste Ansichten (heute) | ja (heute) | — | — |
| Kräfte, Aufträge, Lagekarte, Betreuung, Evakuierung, Lagemeldungen, Rückmeldungen, Kommunikationsplan, Eingänge | ja (heute) | wie heute | — | — |
| Gefahrenmatrix | ja | nein | Sachtext ohne Personenbezug. Eine Bewertung ändert Bestehendes (ADR-0008) | A |
| Pegel, Wetter | ja, mit Mess- bzw. Abrufzeit; eine abgelaufene Warnung erscheint als abgelaufen | nein | externe Daten ohne Personenbezug; beim Hochwasser bleiben Trend und letzter Stand | A |
| Ablösung, Schichtplan | ja; Druckansicht nicht | nein | nur Einheiten und Zeiten. Ein Vollzug verschiebt Kräfte | A |
| Verpflegung (Zeitfenster, Plan) | ja | Ausgabe ja (heute) | Die Ausgabe ist vormerkbar, also muss es auch etwas zum Zählen geben | A |
| Fernmeldeskizze, Sprechgruppen | ja | nein | ohne Namen und Rufnummern. Bearbeiten ist versioniert (409), mehrere arbeiten gemeinsam | A |
| Lagebesprechung (Stand, Verlauf) | ja | nein | Ein vorgemerkter Abschluss ergäbe zwei Abschlüsse von zwei Geräten; beim Termin gewinnt der letzte Schreiber | A |
| Erinnerungen | offene und Kennzahlen ja; abgeschlossene nicht | Erledigt und Erübrigt ja (Paket D, nach der Beta); Anlegen nein | Fristen laufen ohne Netz weiter | A / D |
| Meldungseingang | ja, feste Ansichten: offen je Richtung, Kennzahlen, überfällige Bestätigungen; Seiten der abgeschlossenen und Einzelabruf nicht | Erfassen ja (heute) | Arbeitsliste der Sichter; der Text liegt über den ETB-Eintrag schon auf der Platte | B |
| Eigene Führungsstelle | ja, gekürzt: Bezeichnung, Rufname, Art, Koordinate | nein | eigener Standort auf Karte, Funkplan und Skizze. Verbindungen sind personenbezogen, die Adresse wird geschwärzt (LFH-849) | B |
| Mitglieder samt Führungsfunktionen | ja, ohne Benutzername | nein | „Wer ist S2?“ steht ohne Netz sonst nirgends. Rechte brauchen den Server | B |
| Tiere | als Kartenmarker (Art, Anzahl, Status, Koordinate); Liste nicht | nein | Kartenebene vollständig. Halterkontakt und Kennzeichnung bleiben vom Gerät fern | B |
| Betroffene: PAT-Nummer | ja | nein | Suche über die Patiententasche nach einem Neustart. Ein Pseudonym; Name und Geburtsdatum liegen dort schon | B |
| Betroffene: Fachrichtung, Zustand, Notiz, Adresse, Melder, Fundort | nein | nein | bleibt (LFH-1095): Gesundheitsdaten, Freitext, Wohnort | — |
| Betroffene: Personendaten, PAT-Nummer, Kontamination ändern | — | nein | ADR-0008: keine Änderung bestehender Daten vormerken | — |
| Seite eines Bereitstellungsraums | ja, für einen Raum, der vorher mit Netz offen war; Verlauf, erwartete Kräfte und Stamm-Treffer nicht | Eintreffen ja (heute) | Eintreffen geht damit auch nach einem Neuladen. Lockert LLH-1318 | B |
| Gerät: UHS (Aufnahme, Patienten, Stelle, Kontakte) | ja: Personen, die der Server dem Gerät zeigt (nur die eigene UHS), gekürzt wie bei den Betroffenen; die UHS selbst; die Liste der Bestätiger | ja, auch nach einem Neustart | Ohne Liste weiß der Platz nach einem Neustart nicht, wer liegt | C |
| Gerät: Verpflegung | ja: Zeitfenster der Stelle | ja, auch nach einem Neustart | keine Personendaten | C |
| Gerät: Betreuungsstelle, Bereitstellungsraum, Abschnitt, Einheit | nur die Kopplung selbst, kein Lagebild | ja, auch nach einem Neustart | Heute endet ein Gerät nach einem Kaltstart auf „Keine Verbindung“ | C |
| Gerät: Lagemonitor | nein | — | unbeaufsichtigt, ohne Bildschirmsperre | — |
| Informationstelefon | nur Zähler | Anruf erfassen ja | Das Telefon klingelt weiter. Name und Rückrufnummer der Bürger liegen nur in der Warteschlange auf dem Gerät, die Liste nie (LFH-554 D8) | D (Beta) |
| Schäden | ja (heute) | Anlegen ja | Im Unwetter wird draußen erfasst | D |
| Lageberichte | nein | nein | Freitext mit Namen; den Lagevortrag ohne Netz trägt das ETB | — |
| Dokumente | nein | nein | Dateien laden ohne Netz ohnehin nicht. Upload mit Virenprüfung | — |
| Chat | nein | nein | Freitext, auch mit Patientennamen. Eine verspätete Nachricht platzt in ein fremdes Gespräch | — |
| Helfer-App: Aufträge | nein | nein | ADR-0111. Ein nachgereichter Schritt setzte den Status mit falscher Zeit und überschriebe einen gefunkten. Rückfall ist der Funk | — |

## Ansätze

Für den Schnitt standen drei Wege offen.

1. **Eine Entscheidung, vier Pakete (gewählt).** Dieses Design-Doc entscheidet alle Zeilen. Gebaut
   wird in vier Paketen, geordnet nach Aufwand und Art des Risikos, jedes in einem eigenen PR.
   Die Pakete gehen unabhängig in die Beta, und jedes trägt seine Kapitelzeilen selbst nach.
2. **Je Modul eine Aufgabe.** Das ergäbe rund 20 kleine PRs, die alle dieselben Dateien berühren
   (`queryKeys.ts`, den Guard, `ohne-netz.md`), mit dauernden Konflikten.
3. **Alles in einem PR.** Der Review wäre unüberschaubar, und Paket C, der Teil mit dem größten
   Risiko, hielte die kleinen Gewinne aus A und B zurück.

Bei den gekoppelten Geräten standen „UHS und Verpflegung halten einen engen Stand“, „nur
Verpflegung“ und „nur die Kopplung“ zur Wahl. Ruben hat das erste gewählt.

## Paket A: Vorhalten ohne Personenbezug

**Was:** Die Prefixe `gefahrenmatrix`, `pegel` (mit `vorhersage` und `verlauf`), `wetter`,
`abloesungen` (ohne Druckansicht), `verpflegung`, `fernmeldewesen/skizze`, `sprechgruppen` und
`lagebesprechung` (mit `verlauf`) kommen nach `LAGEBILD_OFFLINE`. Von `erinnerungen` nur der
Unter-Key `offen` und `kennzahlen`, nach dem Muster `istFesteEtbAnsicht`.

**Regeln:**

- Pegel und Wetter zeigen ohne Netz die Messzeit bzw. die Zeit des Abrufs. Eine Warnung, deren
  `bis` vor `serverJetzt()` liegt, erscheint als abgelaufen. Ob der Pegel-Zustand „veraltet“
  (uxrnx692) das schon leistet, prüft der Plan an der Seite. Fehlt es, ist es Teil von A.
- Der Guard (`lagebildOffline.guard.test.ts`) nimmt die Prefixe aus „draußen“ heraus; jede Zeile
  bekommt einen Kommentar mit LLH-2315 und dem Grund.
- `infotelefon`: nur der `zaehler` kommt hinein (gehört in Paket D, steht hier zur Vollständigkeit).

**Prüfung:** je Modul ein Test, dass der Stand ein `hydrate` ohne Server übersteht. Ein e2e-Lauf
(Neuladen unter Offline) für Verpflegung und Ablösung.

## Paket B: Vorhalten mit Kürzung

- **Meldungseingang:** `meldungenPhase(…, 'offen', richtung)`, `meldungKennzahlen` und
  `meldungenBestaetigungUeberfaellig` kommen auf die Platte, über eine Positivliste der Unter-Keys
  (`istFesteMeldungsAnsicht`). Die Seiten der abgeschlossenen, `einzeln` und die Vollliste
  `meldungen` bleiben draußen und bekommen ein kurzes `gcTime` wie die freien ETB-Ansichten.
- **Eigene Führungsstelle:** `fuehrungsstelle` gekürzt auf `FUEHRUNGSSTELLE_AUF_DER_PLATTE`
  (Bezeichnung, Rufname, Art, Koordinate; ohne `verbindungen` und `standort_adresse`), in
  `offline/lagebildKuerzung.ts` nach dem Muster der Personen, mit `nicht_geladen`. Die Anzeige der
  gekürzten Felder fragt `nichtGeladen`.
- **Mitglieder:** `mitglieder` ohne `benutzername` (Positivliste). Die Besetzung in Kommunikationsplan,
  Organigramm und Skizze lebt davon.
- **Tiere:** Eine neue schmale Route `GET /api/incidents/{einsatz_id}/animals/markers` (Muster
  `schaeden/marker`, Projektion `TierKarte` aus `src/tier/repo.rs`, ohne Halter, Kennzeichnung,
  Notiz) und ein eigener Prefix `tierMarker` in `LAGEBILD_OFFLINE`. Rechte wie bei den
  Schadenmarkern: dasselbe Gate wie die Tierliste (`EinsatzLesezugriff` des Tier-Moduls). Die Lagekarte liest die Ebene
  daraus. `tiere` (Liste) bleibt draußen. Einen Ortstext liefert die Route nicht; der Marker hat
  nur seine Koordinate.
- **PAT-Nummer:** `pat_nummer` in `PERSON_AUF_DER_PLATTE` und `PERSONENAUSWAHL_AUF_DER_PLATTE` auf
  `behalten`. Die Sprungpalette findet die Person nach einem Neustart über die PAT-Nummer. Der Kommentar
  „verknüpft die Person mit der Papiertasche“ wird durch die neue Entscheidung ersetzt.
- **Seite eines Bereitstellungsraums:** `brDetail` kommt nach `LAGEBILD_OFFLINE`, ungekürzt wie die
  Liste (Standort und Notiz beschreiben den Raum). `brVerlauf`, `brErwartet` und `brStammTreffer`
  bleiben draußen.

**Prüfung:** Kürzungstests je Liste (ein neues Feld der Antwort bricht den Typcheck, bis es
eingeordnet ist), Guard und Kapitel.

## Paket C: Gekoppelte Geräte halten einen engen Stand

**Neue ADR** (nächste freie Nummer auf `alpha`), sie ersetzt D8 aus LFH-892 („Ein Gerät persistiert
kein Lagebild“) und die Zeile in Kapitel 9:

- MUST: Ein gekoppeltes Gerät hält nur, was die Positivliste seiner Ansicht nennt
  (`GERAET_OFFLINE[ansicht]`, neben `LAGEBILD_OFFLINE` in `api/queryKeys.ts`), gekürzt wie bei
  einer Person.
- MUST: Die Frist ist das Frühere von 24 h ab der letzten Serverbestätigung und `laeuft_ab_at` der
  Kopplung.
- MUST: Widerruf über den Strom, 401 und „Kopplung beendet“ löschen die Platte. Der
  Schwärzungswächter gilt wie heute.
- MUST NOT: kein Stand auf dem Lagemonitor.

**Positivliste je Ansicht:**

| Ansicht | Keys |
|---|---|
| UHS (Aufnahme, Patienten, Stelle, Kontakte) | `einsatz`, `modulFreigaben`, `personen` (der Server liefert dem Gerät nur die eigene UHS, `geraet::stelle::sichtbare_personen`), `personenUhs`, `uhsDetail` der eigenen UHS, `personenBestaetiger`, `einheiten`, `abschnitte` |
| Verpflegung | `einsatz`, `modulFreigaben`, `verpflegung` |
| Betreuungsstelle, Bereitstellungsraum, Abschnitt, Einheit | `einsatz`, `modulFreigaben` (nur damit die Hülle steht) |
| Lagemonitor | — |

Ob eine Ansicht weitere Keys braucht, damit sie überhaupt zeichnet (etwa `betreuung` für die
Betreuungsstelle oder `befehle` für die Einheit), entscheidet der Plan am Code. Die Grenze dabei:
keine Personen außerhalb der UHS-Ansichten. *(Festlegung Claude nach dem Gegenlesen.)* Braucht
ein Formular eine Personenliste, die draußen bleibt (Registrierliste der Betreuungsstelle,
erwartete Kräfte und Stamm-Treffer am Bereitstellungsraum), zeigt es ohne Netz „nicht geladen“.
Was ohne die Liste geht, bleibt vormerkbar: Belegung, eine neue Registrierung, ein Eintreffen
mit frei eingegebener Kraft. Die Kapitelzeile nennt genau das. Die Grenze wird nicht
aufgeweicht, damit die Ansicht voll wird.

**Offline-Identität des Geräts:** `lagebildStarten` und `lagebildAnmelden` überspringen ein Gerät
nicht mehr. Sie schreiben einen Kopf mit `kopplung_id`, `ansicht`, `stelle_id`, `einsatz_id` und
`laeuft_ab_at` (aus `GeraetAnzeige`). Scheitert `/api/auth/me` an der Leitung, gilt das Gerät mit
diesem Kopf weiter, solange die Frist läuft. `RequireAuth` leitet dann nicht auf
`KopplungBeendetPage` um. Die Gerätehülle zeigt die Ansicht mit „Stand HH:MM · offline“, und die
Warteschlange nimmt Erfassungen an. Ist die Frist abgelaufen, bleibt es bei „Kopplung beendet“, wie
heute. Die Personensitzung bleibt unberührt; ein Browser ist entweder Person oder Gerät.

**Datenschutz:**

- `docs/betrieb/endgeraete.md`: Inhalte um den Gerätestand ergänzen. Die Aussage „Gekoppelte Geräte
  halten kein Lagebild“ wird ersetzt. Für ein UHS-Tablet wird die Bildschirmsperre Pflicht; die
  Ausnahme bleibt allein der Lagemonitor. *(Festlegung Claude:)* Die Pflicht steht in der Doku
  und als einzeiliger Hinweis im Koppeln-Dialog einer UHS-Ansicht. Erzwingen lässt sie sich aus
  dem Browser nicht, also keine Abfrage und keine Sperre. Bei Verlust bleibt der Stand ohne Netz bis zum
  Fristende auf dem Gerät, das gilt dann auch nach Art. 33.
- `GERAETESPEICHER`: Der Datensatz des Geräts geht bei jedem Ausgang. Die Kapitel `ohne-netz`,
  `geraet-uhs`, `geraet-verpflegung` und `geraet-verloren` sowie `geraet/AGENTS.md` („Nichts auf
  der Platte“) werden nachgezogen.

**Prüfung:** Startet ein Gerät ohne Netz, landet es in seiner Ansicht und merkt vor (Komponententest
und e2e). Nach `laeuft_ab_at` startet es auf „Kopplung beendet“. Ein Widerruf räumt die Platte.
Ein UHS-Gerät sieht ohne Netz keine Person einer anderen UHS (die Liste kommt ohnehin gefiltert
vom Server; der Test hält das fest).

## Paket D: Neue Vormerkungen

Für jede Art gilt das Muster von Eintreffen (LLH-1075): eine Spalte `client_id` mit eindeutigem
Index (Migration), Replay auf dem Server, ein Eintrag in `spiegel::antrag::BEANTRAGBAR`, eine
Prüfung vor der Warteschlange, die Queue-Art, eine `erfasse…OfflineFaehig`-Funktion und eine
Ablehnungskarte unter „Offline-Aktionen wiederherstellen“.

- **Anruf am Informationstelefon (Beta):** `POST …/infotelefon` mit `client_id`; `eingang_at` ist
  der Zeitpunkt der Erfassung (Serveruhr-Versatz wie bei der Meldung). Der Status des Rückrufs
  bleibt online. *(Festlegung Claude, folgt dem bestehenden Grundsatz der Warteschlange:)* Name
  und Rückrufnummer liegen auf dem Gerät, bis der Anruf gesendet ist. Lehnt der Server ab, bleibt
  der Eintrag als Beleg, bis jemand ihn verwirft, höchstens 30 Tage, wie jeder abgelehnte Eintrag
  (LFH-1093). Abmelden und Kopplungsende räumen ihn nicht. Das ist dieselbe Regel wie bei
  vorgemerkten Personen. Kapitel und `endgeraete.md` nennen es so; eine Ausnahme für Bürgerdaten
  gibt es nicht.
- **Schaden anlegen (nach der Beta):** wie der Anruf. Ein Bezug auf eine Person, die selbst erst
  vorgemerkt ist (R-…), ist ohne Netz nicht wählbar.
- **Erinnerung erledigt oder erübrigt (nach der Beta):** ein Nachtrag zu ADR-0008 als neue ADR, die
  ADR-0008 in diesem einen Punkt ergänzt. Ein Zustandswechsel aus `offen` darf vorgemerkt werden,
  wenn der Server ihn mit Erfassungszeit annimmt und „Ziel schon erreicht“ als Erfolg wertet. Steht
  die Erinnerung inzwischen woanders (wieder geöffnet), lehnt der Server ab, und die Karte nennt den
  Grund.

## Dem Plan überlassen

- Welche Keys eine Geräteansicht zum Zeichnen mindestens braucht (siehe Paket C).
- Ob „veraltet“ bei Pegel und Wetter schon an jeder Stelle steht.
- Die Reihenfolge innerhalb eines Pakets und welche bestehenden e2e-Specs erweitert werden.
- Die genaue Gestalt der Kapiteltabelle (in den Wortlaut der Anwenderdoku übertragen, ohne
  Paketbuchstaben).

## Folgen für Unteraufgaben

- **A** und **B**: Route `klar`. Die Regeln stehen hier, Plan und TDD folgen direkt.
- **C**: Route `klar` mit der neuen ADR als erster Aufgabe des Plans. Größtes Paket. Der Inhalt
  der ADR ist mit diesem Doc freigegeben, sie wird nicht noch einmal vorgelegt. C hängt nicht an
  B; die PAT-Nummer kommt über die gemeinsame Kürzung, wer zuerst landet, bringt sie mit.
- **Je Paket ein eigener Plan** (`writing-plans` beim Start der Unteraufgabe), kein Gesamtplan.
- **D**: Der Anruf am Informationstelefon geht als eigene Unteraufgabe in die Beta. Schaden und
  Erinnerung folgen als weitere Unteraufgabe danach.
- Der PR von LLH-2315 selbst bringt dieses Design-Doc und die Tabelle im Kapitel `ohne-netz`. Sie
  zeigt dort den **Ist-Stand**: heutige Zeilen und die Zeilen „bewusst nicht“ mit Grund.
  Geplantes erscheint im Kapitel nicht (es beschreibt nur, was gilt). Jedes Paket ändert die
  Zeilen, die es schließt, im eigenen PR.
