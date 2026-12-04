# Funkplan: Lücken springen auf das Feld, Sprechgruppen-Lücken mit Handlung (LLH-2432)

Zunder: https://zunder.rubeen.dev/#/aufgabe/w3usu7610pzps3k7pqazy9zj · Folgeaufgabe F5 aus LLH-2274
(Paket LLH-2254) · Route `entwurf` (E1: Ziel der Sprechgruppen-Lücken, E2: neues Deeplink-Muster
„Feldmarke“ in `frontend/AGENTS.md`)

## Warum

Die Regel „Ein Hinweis trägt seinen Ausweg“ (LLH-2274, `frontend/AGENTS.md`, Bedien-Leitlinie)
verlangt, dass ein Hinweis mit **einem** Klick an die Stelle führt, an der man ihn auflöst. Die
Bestandsaufnahme dort (Zeile 30) urteilt über das Paneel „Lücken“ des Funkplans: Abschnitt und
Einheit führen nur auf den Datensatz, die beiden Sprechgruppen-Lücken haben kein brauchbares Ziel.

Heute, gelesen am Stand `e6910d74` (alpha):

| Lücke | Ziel heute | Was fehlt |
|---|---|---|
| Abschnitte ohne Sprechgruppe | `?abschnitt=<id>` wählt den Abschnitt | Feld „Sprechgruppen“ steht an zehnter Stelle des Details |
| Einheiten ohne Sprechgruppe | Einheit-Detail, oben | Paneel „Funk“ steht unter Besatzung, Zeitachse und Material |
| Einheiten ohne Funkrufname | Einheit-Detail, oben | Feld im Kopf, nicht markiert |
| Einheiten ohne Telefon | Einheit-Detail, oben | Paneel „Telefon und weitere Verbindungen“ steht noch tiefer |
| Verbindungen ohne gemeinsame Sprechgruppe | untere Stelle, Datensatz | wie oben |
| Einsatzlokale Sprechgruppen ohne Zuordnung | Reiter „Sprechgruppen“, ohne Zeile | keine Handlung, die Sprechgruppe hat keine eigene Seite |
| Sprechgruppen mit nur einem Teilnehmer | keins (Text) | alles |
| Eigene Gegenstelle nicht erfasst | Einsatzdaten, oben | Paneel „Führungsstelle“ steht weiter unten |

## Ziele

1. Jede Lücke an Abschnitt oder Einheit führt mit einem Klick auf das Feld, an dem die Angabe
   fehlt: im Bild, hervorgehoben, Fokus auf seinem Auslöser.
2. Die beiden Sprechgruppen-Lücken bieten die Handlung am Hinweis an: einen Dialog, der die
   Sprechgruppe einer Stelle zuordnet.
3. Die Feldmarke ist ein Muster, das andere Hinweise übernehmen können (F4, LLH-2431: Abschnitt
   „ohne Leiter“).

**Keine Ziele:** neue Lücken, andere Zählung (`countLuecken` bleibt), die Titel-Links der
Funkplan-Tabelle, die Lücken im Eigenschaftspaneel der Skizze (dort erfüllt), eine Item-Route für
den Abschnitt, „Lösen“ einer Zuordnung aus dem Dialog, die Folgeaufgaben F1 bis F4 und F6.

**Anti-Ziele:** ein Erklärsatz am Hinweis („hier klicken, um …“); eine Eingabe, die sich beim
Ankommen von selbst öffnet; ein zweiter Schreibweg für Zuordnungen neben den Einzelwegen.

## Ansätze

Abgestimmt mit Ruben am 04.12.2026 (Rückfrage an der Aufgabe).

**Feldsprung**

- **A (gewählt): Feldmarke, hervorheben und Fokus.** Die Seite rollt zum Feld, hebt es hervor und
  setzt den Fokus auf „… eintragen“ bzw. „… bearbeiten“. Ein Enter oder Klick öffnet. Bloßes
  Ankommen meldet anderen kein „bearbeitet gerade“ (Präsenz), und ohne Schreibrecht sieht die
  Ankunft gleich aus.
- **B: Eingabe gleich öffnen.** Spart einen Klick, meldet aber sofort Präsenz und legt die Auswahl
  der Sprechgruppen über den Kontext, den man gerade erst sieht. Verworfen.
- **C: Sprung auf das Paneel** (wie `?paneel=` der Einsatzdaten, oder ein Anker `#funk`). Zu grob:
  der Abschnitt hat ein Detail ohne Paneele, der Funkrufname steht im Kopf der Einheit, und F4
  braucht Felder. Ein Anker räumt sich nicht und hebt nichts hervor. Verworfen.

**Sprechgruppen-Lücken**

- **A (gewählt): Dialog „zuordnen“ am Treffer.** Handlung am Hinweis, die erste Form der Regel.
  Netz, Rechte je Stelle und Schreibweg (`SkizzenAktionen.ordneZu`) liegen in der Funkplan-Seite
  schon vor.
- **B: hervorgehobene Zeile im Reiter „Sprechgruppen“.** Klein, aber die Kanalbelegung ist
  schreibgeschützt: zugeordnet wird weiter an einer Stelle, die man von dort erst öffnet.
  Verworfen.
- **C: Skizze mit gewählter Schiene.** Zeigt die Lücke im Bild, aber die Schiene ist dort nur
  lesend („Verbinden mit …“ gibt es an der Stelle, nicht an der Schiene), und am schmalen
  Bildschirm bedient die Skizze nichts. Verworfen.

## Feldmarke `?feld=<name>`

Ein **Auftrag** in der Adresse (anwenden, dann räumen, einmal je Verlaufseintrag über
`routing/useLinkAuftrag.ts`), kein Zustand.

**Adressen** (nur über `routing/deeplinks.ts`):

- `einheitDetailPfad(einsatzId, einheitId, { feld })` → `…/einheiten/<id>?feld=<name>`
- `einsatzabschnittePfad(einsatzId, { abschnitt, feld })` → `…/einsatzabschnitte?abschnitt=<id>&feld=<name>`

**Namen** je Seite, als erschöpfender `Record` wie die übrigen Enum-Parameter; ein unbekannter Wert
wird ganz verworfen und geräumt, ohne Hinweis:

| Seite | `sprechgruppen` | `funkrufname` | `telefon` |
|---|---|---|---|
| Einheit | Paneel „Funk“, Feld „Sprechgruppen“ | Kopf, Feld „Funkrufname“ | Paneel „Telefon und weitere Verbindungen“, die Angabe |
| Abschnitt | Detail, Feld „Sprechgruppen“ | nicht vergeben | nicht vergeben |

**Verhalten bei der Ankunft**, sobald der Datensatz geladen ist und das Feld im DOM steht:

1. Das Feld rollt ins Bild, unter den klebenden Rahmen (`--lfh-rahmen-oben`), ohne Bewegung bei
   `prefers-reduced-motion`.
2. Es trägt die Deeplink-Hervorhebung: dieselben Rollen wie die Zeile (`bedienFlaeche`, Linie oben
   und unten in `bedien`, als `box-shadow`, damit nichts wächst). Die Farben stehen als Klasse in
   `index.css` neben `.zeile-hervorgehoben`, nicht inline.
3. Der Fokus geht auf den Auslöser der Angabe im Feld (Knopf „… eintragen“ oder „… bearbeiten“).
   Ohne Schreibrecht gibt es keinen; dann bekommt das Feld selbst den Fokus (`tabIndex -1`), damit
   Tastatur und Vorleser dort weitermachen. Geöffnet wird nichts.
4. Der Parameter verschwindet aus der Adresse (`replace`). Die Hervorhebung bleibt, solange die
   Ansicht steht: bis die Seite verlassen wird, am Abschnitt auch, bis ein anderer Abschnitt gewählt
   wird. Sie ist Zustand der Seite, kein Speicher.

Am Abschnitt trägt der Link zwei Aufträge (`abschnitt`, `feld`). Die Feldmarke wirkt erst, wenn der
Abschnitt gewählt und sein Detail gezeichnet ist; gibt es den Abschnitt nicht (mehr), zeigt die
Seite wie heute den `DeeplinkHinweis`, und die Feldmarke wird still geräumt.

`feld` kommt in `ZIEL_PARAMETER` (`routing/rollGedaechtnis.ts`), damit die Rollwiederherstellung
beim Zurück nicht gegen den Sprung arbeitet.

**Ziele der Lücken im Paneel** (nur außerhalb der Skizze; in der Skizze wählt ein Treffer weiter
sein Element):

| Lücke | Ziel |
|---|---|
| Abschnitte ohne Sprechgruppe | Abschnitt, `feld=sprechgruppen` |
| Einheiten ohne Sprechgruppe | Einheit, `feld=sprechgruppen` |
| Einheiten ohne Funkrufname | Einheit, `feld=funkrufname` |
| Einheiten ohne Telefon | Einheit, `feld=telefon` |
| Verbindungen ohne gemeinsame Sprechgruppe | untere Stelle (Abschnitt oder Einheit), `feld=sprechgruppen` |
| Eigene Gegenstelle | `einsatzdatenPfad(einsatzId, { paneel: 'fuehrungsstelle' })`, den Auftrag gibt es schon |

„Leitstelle: keine Verbindung erfasst“ bleibt, wie es ist (Bestandsaufnahme: erfüllt).

## Dialog „Sprechgruppe zuordnen“

Für „Einsatzlokale Sprechgruppen ohne Zuordnung“ und „Sprechgruppen mit nur einem Teilnehmer“, in
den Darstellungen „Funkplan“ und „Sprechgruppen“. In der Skizze bleibt die Wahl des Elements.

```
┌ DMO 505 zuordnen ──────────────────────────┐
│ Teilnehmer   EA Nord · Florian HM 1        │   ← Link auf den Datensatz; ohne: „keine“
│ Stelle       [ Stelle wählen            ▾] │
│                         [Abbrechen] [Zuordnen] │
└────────────────────────────────────────────┘
```

- **Auslöser:** der Name des Treffers, als Knopf in der Optik der übrigen Lücken-Verweise (wie der
  `WahlKnopf` der Skizze). Sein zugänglicher Name nennt die Handlung („DMO 505 zuordnen“).
- **Titel:** Zeichen der Sprechgruppe (Betriebsart und Bezeichnung, wie in der Skizze) und
  „zuordnen“.
- **Teilnehmer:** die heutigen Teilnehmer aus dem Netz, je mit Link auf ihren Datensatz (wie im
  Eigenschaftspaneel der Schiene). So bleibt bei „nur ein Teilnehmer“ auch der andere Ausweg
  erreichbar: die einzelne Zuordnung an ihrer Stelle lösen.
- **Feld „Stelle“** (Pflicht, durchsuchbar): alle Stellen des Netzes, die die Sprechgruppe noch
  nicht tragen, gruppiert in der Folge der Kanalbelegung (Führungsstelle, Abschnitte, Einheiten,
  externe Stellen, Komponenten), zweite Zeile der Rufname. Eine Stelle ohne Schreibrecht an ihrem
  Datensatz steht gesperrt da, mit dem Kurzgrund aus `rechtGrund` („Einheiten: kein Schreibrecht“),
  nicht weggelassen.
- **Speichern:** `aktionen.ordneZu(<Stellenschlüssel>, <Sprechgruppen-ID>)`, derselbe Einzelweg wie
  in der Skizze; er lädt den Datensatz nach, die Lücke verschwindet von selbst. Eine externe Stelle
  wird als „bestehend“ zugeordnet; „geplant“ setzt man weiter im Kommunikationsplan oder in der
  Skizze. Kein ETB-Eintrag über das hinaus, was der Einzelweg ohnehin schreibt.
- **Fehler:** die Ablehnung steht im Dialog (`SpeicherFehler`), der Dialog bleibt offen; kein Toast.
- **Ohne Aktionen** (kein Schreibrecht im Einsatz, oder ohne Netz): die Treffer stehen als
  gesperrte Knöpfe da, und die Zeile der Lücke nennt den Grund **einmal** sichtbar („Kein
  Schreibrecht im Einsatz“ bzw. der Wortlaut für „ohne Netz“ aus `offline/`), nicht je Treffer und
  nie nur im Tooltip.
- **Schmaler Bildschirm:** der Dialog arbeitet auch dort. Die Sperre „Am schmalen Bildschirm nur
  lesen“ gilt der Zeichenfläche, nicht dem Zuordnen.
- **Druck:** die Treffer drucken als Text wie bisher.
- Sprechgruppe und Stelle können sich ändern, während der Dialog offen ist (Live). Der Dialog liest
  das aktuelle Netz; trägt die gewählte Stelle die Sprechgruppe inzwischen, ist `ordneZu` idempotent.

## Regeln, die mitkommen

- `frontend/AGENTS.md`, „Deeplink-Muster“: ein Spiegelstrich **Feldmarke** (`?feld=<name>` als
  Auftrag an Item-Route oder Auswahl, Namen je Seite erschöpfend, Verhalten wie oben, `feld` in
  `ZIEL_PARAMETER`, ein neuer Hinweis auf ein Feld nimmt sie statt eines eigenen Parameters).
- `frontend/AGENTS.md`, „Deeplink-Hervorhebung“: gilt auch für das Feld, dieselben Rollen.
- `frontend/src/fernmeldewesen/AGENTS.md`, Funkplan: jede Zeile des Lücken-Paneels trägt ihren
  Ausweg (Feldmarke oder Dialog), zugeordnet wird aus dem Paneel nur über `SkizzenAktionen.ordneZu`.

Kein Wächter: ob eine Lücke ihr Ziel trägt, pinnen die Tests der Seite.

## Umfang

Nur Frontend, ein PR mit Entwurf, Plan und Umsetzung.

- `routing/deeplinks.ts`, `routing/rollGedaechtnis.ts`
- ein kleiner Baustein für die Feldmarke (Hook und Hülle um ein Feld), die Klasse in `index.css`
- `pages/EinheitDetailPage.tsx`, `pages/einheit/EinheitKopf.tsx`, `pages/einheit/EinheitFunk.tsx`
- `pages/EinsatzabschnittePage.tsx`, `pages/einsatzabschnitte/AbschnittDetail.tsx`
- `pages/FunkplanPage.tsx` (Ziele, Auslöser), der Dialog unter `fernmeldewesen/`
- die drei Regelstellen oben
- Anwenderdoku `docs/anwender/kapitel/funkplan.md` („Den Funkplan lesen und Lücken schließen“,
  „Lücken“), Bild `funkplan/tabelle.png` neu, falls es sich ändert (Mitänderungsregel)
- Design System neu erzeugen (`pnpm -C frontend design-system`), weil `index.css` sich ändert

**Tests:** Vitest für die Pfade (Hin und Zurück, unbekannter Wert), die Feldmarke (rollt, hebt
hervor, Fokus mit und ohne Schreibrecht, räumt, einmal je Verlaufseintrag), die Ziele je Lücke in
`FunkplanPage`, den Dialog (Optionen ohne heutige Teilnehmer, gesperrte Stelle mit Grund,
`ordneZu` mit Schlüssel und ID, Ablehnung im Dialog, gesperrte Treffer ohne Aktionen). e2e: ein
Fall „Lücke ‚Einheiten ohne Funkrufname‘ → Feld im Bild, hervorgehoben, Fokus auf dem Auslöser“,
ein Fall „Sprechgruppe zuordnen schließt die Lücke“, und der Kontrast des hervorgehobenen Felds
(Etikett und Wert, Tag und Nacht) im vorhandenen `deeplink-hervorhebung-kontrast.spec.ts`.

## Dem Bauenden überlassen

Name und Schnitt des Feldmarke-Bausteins (Prop am `Datenfeld`, eigene Hülle oder beides), wie die
Seite „Feld steht im DOM“ erkennt, Name und Ort der Dialogkomponente, Gruppenüberschriften und
Leertext der Stellenauswahl, wo genau der Sperrgrund in der Lücken-Zeile steht, der genaue Wortlaut
der Regelzeilen.
