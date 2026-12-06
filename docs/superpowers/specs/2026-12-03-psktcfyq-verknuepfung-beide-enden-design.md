# LLH-2275 Verknüpfungen an beiden Enden – Design

Stand 03.12.2026, Basis alpha `80a1f5ea`. Regeländerung (Route `entwurf`), gehört zu LLH-2254.
Zunder: https://zunder.rubeen.dev/#/aufgabe/psktcfyqarjf8j2m9bfnjzs3

## Entscheidungen (Ruben, 03.12.2026)

- **Strenge:** änderbar an den Ansichten beider Enden; Leseflächen zeigen und verlinken nur.
- **Anlegen:** leichte Ziele inline (nur der Name), schwere per Sprung in die Erfassung und zurück.
- **Umfang:** Regel, Paket A (Rückverweise) und Paket B (Kräfte anlegen) in LLH-2275; C bis I als
  Unteraufgaben LLH-2410 (C) bis LLH-2416 (I).
- **Stammdaten:** Fahrzeug, Person und Material zeigen ihre Einheiten-Vorlagen mit Link (LLH-2416).
- Alle sechs Einzelentscheidungen des Entwurfs abgenickt (Ort der Regel, Leseflächen, Link plus
  Stift statt Ziel im Wertknopf, Orte des Materials nicht anlegbar, kein Wächter, Fahrzeug/Person
  als Auftragsempfänger nicht hier).

Umsetzung in LLH-2275: `InlineAngabe` bekommt `verweis` (Link plus Stift), das Anlegen in der
Auswahl steht als Hook `components/anlegenInAuswahl.tsx`. Ein Eintrag „… anlegen“ erscheint erst
nach dem Tippen eines Namens, den es nicht gibt, und nennt ihn wörtlich; ein Fehlgriff legt also
nichts an. Das ist der Grund, warum „Einheit bilden“ auf der Einheitenliste weiter einen Dialog
hat (dort ist es ein Knopf), das Feld „Einheit“ aber direkt anlegt.

## Anlass

Ruben am Kapitel „Personal“ (30.11.2026): „wenn ich auf einer Seite (z.B. Fz) eine Einstellung zu
Personal machen kann, sollte ich in Personal die gleiche Verbindung zu Fz. haben – und das AN JEDER
STELLE in der App. … Mindestens Backlinks, aber lieber alles inline steuerbar. So wie das Anlegen
neuer Funkkanäle.“

Befund in einem Satz: Jede der zehn Beziehungen ist von **einer** Seite aus gut bedienbar. Von der
anderen steht sie als Text ohne Link, nur lesend oder gar nicht da. Anlegen an Ort und Stelle gibt
es nur bei der Sprechgruppe (`SprechgruppenPicker`), beim Ad-hoc-Material, bei „Als eigene Einheit
führen …“ und beim Auftrag aus einer Meldung.

## Die Regel (Vorschlag für `frontend/AGENTS.md`, Bedien-Leitlinie, Abschnitt „Aktionen“)

**Eine Verknüpfung steht an beiden Enden** (LLH-2275). Gehört A zu B (Person auf Fahrzeug, Einheit
im Abschnitt, Material am Ort, Nachforderung für einen Bereitstellungsraum …), gilt:

1. **Sichtbar an beiden Enden.** Die Ansicht von A nennt B, die Ansicht von B nennt A (als Feld,
   Liste oder Zahl mit Sprung). Eine Liste zeigt das andere Ende mindestens als Spalte.
2. **Jede Nennung ist ein Rückverweis.** Der Name des anderen Endes führt auf dessen Ansicht
   (Item-Route oder Zeilenmarke aus `routing/deeplinks.ts`), auch dort, wo die Verknüpfung
   bearbeitbar ist: dann steht der Name als Link und „Bearbeiten“ daneben (`bearbeitenDaneben`,
   kein Ziel im Wertknopf, LLH-1426). Ohne eigene Ansicht des anderen Endes (Funktion, frei
   getipptes Ziel) bleibt es Text.
3. **Änderbar an beiden Enden.** Wo ein Ende eine Ansicht mit Bearbeitung hat, lässt sich die
   Verknüpfung dort setzen, ändern und lösen, über dieselben Endpunkte wie am anderen Ende und mit
   denselben Wörtern und Sicherungen („Beenden: Verb, Ort und Sicherung je Art“). Ausgenommen:
   Leseflächen (Seitenblick, Vorschau der Sprungpalette, Organigramm, Funkplan, Druck) – dort
   Sichtbarkeit und Rückverweis; und Verknüpfungen, die ein Fachvorgang festschreibt (Empfänger
   nach der ersten Quittung, Herkunft eines Auftrags aus einer Meldung).
4. **Fehlt das Ziel, lässt es sich in der Auswahl anlegen.** Findet die Auswahl den getippten Namen
   nicht, bietet sie „‹Name› als ‹Sache› anlegen“ an; angelegt werden nur die Pflichtangaben, das
   Neue ist danach gewählt, der Rest wird an seiner eigenen Seite ergänzt. Vorbild
   `components/SprechgruppenPicker.tsx` (Sprechgruppe in den Einsatzdaten). Nur mit dem Recht zum
   Anlegen; ohne Recht kein Eintrag. Verlangt das Ziel eine echte Erfassung (Patient mit Sichtung,
   UHS mit Standort), führt der Eintrag in die Erfassung und nach dem Speichern zurück
   (Vorbild: „Patient aufnehmen“ an der UHS, `?uhs=`).
5. **Auch in den Stammdaten.** Eine Einheiten-Vorlage, die Fahrzeug, Personal und Material bindet,
   ist an Fahrzeug, Person und Material sichtbar und verlinkt.

Wächter: keiner im ersten Schritt (die Regel ist inhaltlich, kein Muster im Code). Die Prüfliste
Einsatztauglichkeit bekommt keine 16. Zeile; die Regel steht bei „Aktionen“ und wird beim Umbau
einer Seite mitgeprüft.

## Bestandsaufnahme

Legende: ✓ ja · ◐ teilweise · – nein · n/a gibt es nicht. Spalten: **S** sichtbar, **R** Rückverweis,
**Ä** änderbar, **A** anlegbar. Belege mit Datei:Zeile in `frontend/src/`.

### 1. Person ↔ Fahrzeug (Besatzung)

| Ende | S | R | Ä | A | Beleg |
|---|---|---|---|---|---|
| Stamm › Fahrzeug, Stamm › Personal | – | – | – | – | `stammdaten/FahrzeugDetailPage.tsx`, `PersonalDetailPage.tsx` |
| Stamm › Einheiten-Vorlage › Stammbesetzung | ✓ | ◐ Person ja, Fahrzeug nein | ✓ | – | `stammdaten/EinheitVorlageSections.tsx:348-384` |
| Einsatz › Fahrzeuge, Aufklapper „Besatzung“ | ✓ | **–** | ✓ | **–** keine Ad-hoc-Person | `pages/FahrzeugePage.tsx:263-373` |
| Einsatz › Personal, Spalte „Fahrzeug“ | ✓ | **–** | ✓ | – | `kraefte/FahrzeugAngabe.tsx` |
| Einsatz › Personenansicht, „Fahrzeug“ | ✓ | **–** | ✓ | – | `pages/EinsatzkraftPage.tsx:631-640` |
| Einsatz › Einheit-Ansicht, „Fahrzeuge und Besatzung“ | ✓ | ✓ | ✓ | ◐ nur aus dem Stamm | `pages/einheit/FahrzeugeBesatzung.tsx:486-506` |
| Kräfteübersicht › Seitenblick | ✓ | ✓ | – (Lesefläche) | – | `kraefte/meldebild/EinheitSeitenblick.tsx:331-360` |

### 2. Person ↔ Einheit

| Ende | S | R | Ä | A | Beleg |
|---|---|---|---|---|---|
| Stamm › Personal | – | – | – | – | `stammdaten/PersonalDetailPage.tsx` |
| Stamm › Einheiten-Vorlage | ✓ | ✓ | ✓ | **–** | `EinheitVorlageSections.tsx:358-396` |
| Einsatz › Personal, Spalte „Einheit“ | ✓ | **–** | ✓ | **–** | `kraefte/EinheitAngabe.tsx` |
| Einsatz › Personenansicht, „Einheit“ | ✓ | ✓ | ✓ | – | `EinsatzkraftPage.tsx:620-628` |
| Einsatz › Einheit-Ansicht | ✓ | ✓ | ✓ | ◐ keine Ad-hoc-Person | `pages/einheit/ZuordnenAuswahl.tsx` |
| Einsatz › Einheiten-Liste | ◐ nur Einheitsführer, Stärke | – | – | – | `pages/EinheitenPage.tsx:89-95` |

### 3. Fahrzeug ↔ Einheit

| Ende | S | R | Ä | A | Beleg |
|---|---|---|---|---|---|
| Stamm › Fahrzeug | – | – | – | – | `stammdaten/FahrzeugDetailPage.tsx` |
| Stamm › Einheiten-Vorlage › Fahrzeuge | ✓ | ✓ | ✓ | **–** | `EinheitVorlageSections.tsx:168-262` |
| Einsatz › Fahrzeuge, Spalte „Einheit“ | ✓ | **–** | ✓ | ◐ „Als eigene Einheit führen …“ | `FahrzeugePage.tsx:1076-1096` |
| Einsatz › Einheit-Ansicht | ✓ | ✓ | ✓ | ◐ kein Ad-hoc-Fahrzeug | `FahrzeugeBesatzung.tsx:505` |
| Einsatz › Einheiten-Liste, Spalte „Fahrzeuge“ | ✓ | **–** | – | – | `EinheitenPage.tsx:126-145` |
| Kräfteübersicht, Liste und Seitenblick | ✓ | ◐ nur Seitenblick | – (Lesefläche) | – | `kraefte/meldebild/einheitenSpalten.tsx:142` |

### 4. Einheit ↔ Abschnitt

| Ende | S | R | Ä | A | Beleg |
|---|---|---|---|---|---|
| Einheit-Ansicht, Kopf „Abschnitt“ | ✓ | **–** | ✓ | **–** | `pages/einheit/EinheitKopf.tsx:302-333` |
| Einheiten-Liste, „Einheit bilden“ | ✓ | – | **–** (Dialog ohne Abschnitt) | – | `EinheitenPage.tsx:119-123, 455-470` |
| Fahrzeuge, Personal: Spalte „Abschnitt“ (geerbt) | ✓ | – | – (geerbt) | – | `FahrzeugePage.tsx:1099`, `PersonalPage.tsx:505` |
| Kräfteübersicht (Spalte, Ansicht „Abschnitte“) | ✓ | **–** | – | – | `KraefteuebersichtPage.tsx:998` |
| Einsatzabschnitte › Abschnitt-Detail „Zugeordnete Einheiten“ | ✓ | **–** Name ist Text | ◐ nur Ziehen in anderen Abschnitt; **kein Hinzufügen, kein Lösen** | – | `pages/EinsatzabschnittePage.tsx:724-776` |
| Einsatzabschnitte › Organigramm | ✓ | ✓ | – (Lesefläche) | – | `pages/einsatzabschnitte/Organigramm.tsx:330` |

### 5. Material ↔ Ort (Einheit, Fahrzeug, UHS, BR)

| Ende | S | R | Ä | A | Beleg |
|---|---|---|---|---|---|
| Stamm › Material | ◐ Freitext „Standort“ | – | – | – | `stammdaten/MaterialFormModal.tsx:188` |
| Stamm › Einheiten-Vorlage › Material | ✓ | **–** | ✓ | **–** | `EinheitVorlageSections.tsx:555-619` |
| Einsatz › Material, Spalte „Ort“ | ✓ | ◐ **nur ohne Schreibrecht** | ✓ | – | `kraefte/MaterialOrtAngabe.tsx:230-260` |
| Einheit, Fahrzeug (Beladung), UHS, BR: Block „Material“ | ✓ | **–** Postenname ohne Link | ✓ | ✓ „Material erfassen“ | `kraefte/MaterialAmOrt.tsx` |
| Fahrzeug, BR ohne Freigabe Material | **–** Block fehlt ganz (UHS, Einheit zeigen ihn gesperrt) | – | – | – | `FahrzeugePage.tsx:1479`, `BrDetailPage.tsx:1063` |
| Seitenblick Einheit / Kräftebaum | ✓ | **–** (Personal daneben verlinkt) | – | – | `kraefte/KraeftebaumZelle.tsx:205 vs. 242` |

### 6. Einheit / Abschnitt / Führungsstelle ↔ Sprechgruppe

| Ende | S | R | Ä | A | Beleg |
|---|---|---|---|---|---|
| Einheit, Abschnitt, Einsatzdaten: Feld „Sprechgruppen“ | ✓ | – (Sprechgruppe hat keine Ansicht) | ✓ | ✓ **Vorbild** | `components/SprechgruppenPicker.tsx` |
| Fernmeldewesen › Sprechgruppen (Kanalbelegung), „Teilnehmer“ | ✓ | ✓ | **–** schreibgeschützt | – | `pages/FunkplanPage.tsx:273-376` |
| Funkplan-Lücke „Einsatzlokale Sprechgruppen ohne Zuordnung“ | ✓ | **–** `ziel: null` | – | – | `FunkplanPage.tsx:1024` |
| Fernmeldeskizze, Sammelschiene | ✓ | **–** | ◐ Ziehen, „Lösen“ | **–** | `fernmeldewesen/skizze/Eigenschaftspaneel.tsx:488-548` |
| Einsatzlokale Sprechgruppe selbst | – | – | **–** nicht umbenennbar, nicht löschbar (API nur GET/POST) | – | `src/app.rs:2960` |
| Stamm › Sprechgruppen-Katalog, Einheiten-Vorlage | n/a – Org-Modell kennt die Beziehung nicht | | | | |

### 7. Nachforderung ↔ Bereitstellungsraum

| Ende | S | R | Ä | A | Beleg |
|---|---|---|---|---|---|
| Nachforderung, Karte „→ BR Nord“ | ✓ | **–** Text | ✓ „Wohin“, nur offen | **–** unbekannter Name wird still Freitext | `nachforderungen/NachforderungKarte.tsx:700`, `zielVorschlaege.ts:64-98` |
| BR-Detailseite | **–** nur im Dialog „Eintreffen buchen“ | – | – | **–** kein „Nachforderung für diesen BR“ | `pages/bereitstellungsraum/EintreffenDialog.tsx:461-495` |
| BR-Liste | – | – | – | – | `BereitstellungsraeumePage.tsx` |

Vorbild für die BR-Seite: Betreuungsstelle zeigt ihre Nachforderungen mit Link und Sprung
„Nachforderung“ mit Stellenbezug (`betreuung/StelleBedarf.tsx:107-150`).

### 8. Auftrag ↔ Empfänger (Einheit, Abschnitt, Fahrzeug, Person, Funktion)

| Ende | S | R | Ä | A | Beleg |
|---|---|---|---|---|---|
| Auftrag (Karte, Detail) | ✓ | **–** Namen sind Text | ◐ bis zur ersten Quittung | ◐ nur Funktion als Freitext | `auftraege/AuftragTeile.tsx:158-209` |
| Einheit-Ansicht | **–** | – | – | – | `pages/EinheitDetailPage.tsx` |
| Kräfteübersicht, Spalte | ◐ jüngster offener Auftrag | ✓ | – | – | `kraefte/meldebildRaster.ts:321` |
| Seitenblick Einheit | ◐ jüngster offener | **–** | – | – | `EinheitSeitenblick.tsx:261` |
| Abschnitt (Detail, Organigramm) | **–** Aufträge an Abschnitte erscheinen nirgends | – | – | – | `meldebildRaster.ts:326` |
| Fahrzeug, Person | **–** | – | – (im Formular nicht wählbar, Backend nimmt sie an) | – | `src/auftrag/eingabe.rs:173` |

Filter `?empf=` an der Auftragsliste existiert, niemand verlinkt ihn (`auftraege/AuftraegeListe.tsx:122`).

### 9. Meldung ↔ Auftrag

| Ende | S | R | Ä | A | Beleg |
|---|---|---|---|---|---|
| Meldung (Karte, Vorschau) | ✓ | ✓ | ◐ nur neuen Auftrag erteilen, keinen bestehenden verknüpfen | ✓ „Auftrag erteilen“ | `meldungen/MeldungKarte.tsx:266-381` |
| Auftrag | **–** nennt seine Meldung nicht (Backend liefert sie nicht) | – | – | – | `src/meldung/repo.rs:1135` |

### 10. Betroffene ↔ Unfallhilfsstelle

| Ende | S | R | Ä | A | Beleg |
|---|---|---|---|---|---|
| Person, Patientenkopf „Aufenthalt“ | ✓ | **–** UHS-Name ist Text | ✓ aufnehmen, verlegen, austragen, mit Platzwahl (LLH-2414) | ✓ Sprung in die UHS-Erfassung und zurück (LLH-2414) | `personen/Patientenkopf.tsx:315-340`, `personen/ZuweisungsDialoge.tsx` |
| Betroffenenliste, Spalte „Verbleib“ | ✓ | **–** | ✓ Stift an der Zelle, Zeilenmenü aufnehmen, verlegen, austragen (LLH-2414) | ✓ wie im Patientenkopf (LLH-2414) | `personen/personenSpalten.tsx` |
| UHS, Grundriss | ✓ | ✓ | ✓ | ✓ über die Aufnahme (`?uhs=`, Rückkehr) | `pages/uhs/Grundriss.tsx`, `pages/personen/AufnahmePage.tsx` |
| UHS, Bewegungen | ✓ | ✓ | – | – | `pages/uhs/BewegungenTab.tsx:95` |

## Pakete

Jede Lücke landet in genau einem Paket; Pakete A und B in LLH-2275, C bis I als Unteraufgaben LLH-2410 bis LLH-2416.

**A · Rückverweise überall (nur Frontend, klein).** Name des anderen Endes wird Link:
Besatzungsnamen (Fahrzeuge), `FahrzeugAngabe`, `EinheitAngabe` (Personal, Fahrzeuge), Abschnitt im
Einheit-Kopf, Einheiten im Abschnitt-Detail, Abschnitt in der Kräfteübersicht, Fahrzeuge in der
Einheiten-Liste, Auftrag im Seitenblick, Material im Seitenblick und in `MaterialAmOrt`, Ort in der
Materialliste auch mit Schreibrecht, Ziel-BR an der Nachforderung, Empfänger am Auftrag, UHS im
Patientenkopf und in der Betroffenenliste, Teilnehmer an der Sammelschiene der Skizze, Funkplan-Lücke
mit Ziel Kanalbelegung.

**B · Kräfte: anlegen an Ort und Stelle.** Ad-hoc-Person aus Besatzung und Einheit-Ansicht,
Ad-hoc-Fahrzeug aus der Einheit-Ansicht, Einheit bilden aus dem Feld „Einheit“ (Personal,
Fahrzeuge). Gemeinsamer Baustein „Auswahl mit Anlegen“ aus dem `SprechgruppenPicker` gezogen.

**C · Einsatzabschnitte (LLH-2410).** Abschnitt-Detail: Einheit hinzufügen und lösen; Abschnitt im Einheit-Kopf
anlegbar; „Einheit bilden“ fragt den Abschnitt; Aufträge an einen Abschnitt am Abschnitt zeigen.

**D · Aufträge (LLH-2411).** Einheit-Ansicht bekommt „Aufträge“ (offen zuerst, Sprung `?empf=einheit:<id>`);
Abschnitt ebenso (mit C abgestimmt); Auftrag nennt seine Meldung (Backend-Feld); Meldung mit
bestehendem Auftrag verknüpfen.

**E · Bereitstellungsraum und Nachforderung (LLH-2412).** BR-Detail zeigt erwartete Nachforderungen mit Link und
„Nachforderung für diesen BR“ (Vorbelegung `ziel`); „Wohin“ bietet für einen unbekannten Namen
„BR anlegen“ an; BR-Liste zählt erwartete Nachforderungen.

**F · Funk (LLH-2413).** Kanalbelegung: Teilnehmer hinzufügen und lösen von der Sprechgruppe aus; einsatzlokale
Sprechgruppe bearbeiten und löschen (Backend PATCH/DELETE); Skizze: „Teilnehmer hinzufügen“ und
neue Sprechgruppe an der Schiene.

**G · Betroffene und UHS (LLH-2414).** Platzwahl in „In UHS aufnehmen“ und „Verlegen“; Verbleib in der
Betroffenenzeile änderbar; UHS anlegen aus der Auswahl führt in die UHS-Erfassung und zurück.

**H · Material (LLH-2415).** Block „Material“ an Fahrzeug und BR ohne Freigabe gesperrt mit Grund statt
ausgeblendet (M16); Ort in der Auswahl nicht anlegbar bleibt bewusst so (Orte sind Einheiten,
Fahrzeuge, UHS, BR – die legt man an ihrer Stelle an).

**I · Stammdaten (LLH-2416).** Fahrzeug, Person und Material zeigen ihre Einheiten-Vorlagen mit Link (neuer
Lese-Endpunkt); in der Vorlage Fahrzeug, Person und Material an Ort und Stelle anlegen. Sprechgruppen
in Vorlagen bleiben außen vor (eigenes Fachthema, Org-Modell fehlt).

**Nicht hier:** Fahrzeug und Person als Auftragsempfänger im Formular wählbar machen (Fachfrage, eigene
Aufgabe, falls gewünscht).
