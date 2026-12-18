# LLH-2488 · Bruchstelle am Hub nach der Verwahrung

Zunder: https://zunder.rubeen.dev/#/aufgabe/z13bvxtn1v61blvnibkyxhmy
Herkunft: LLH-2314; ADR-0024.
Freigegeben von Ruben am 18.12.2026 in Zunder: Weg A „Sichtbar lassen“.

## Ist-Verhalten (Test `lebensende::tests::bruchstelle_am_hub_nach_der_verwahrung`)

Lage: Der Hub ist Spiegel (Notübernahme durch den ELW bestätigt oder nach Widerspruch zurück) und hat
offene Erfassungen in der Bruchstelle. Nach der Nachbereitung übergibt der ELW den Einsatz zur Verwahrung.

| Was | Vor der Verwahrung | Nach der Verwahrung |
|---|---|---|
| Verwahrung | – | wird angenommen, die Bruchstelle hält nichts auf |
| Hinweisband | „n Änderungen nicht übernommen“, Liste aufklappbar | **fehlt** (kein Spiegel mehr), mit ihm Zähler und Liste |
| Zähler im Kopf | n | wird weiter berechnet, aber nicht ausgeliefert |
| `einsatz_bruchstelle` | n Zeilen | bleibt unverändert stehen |
| GET …/breaks | Liste | liefert die Liste weiter, nur ruft sie in der App niemand mehr auf |
| Als Antrag stellen | geht (bis Abschluss) | 409 „Der Abgleich dieses Spiegels ist beendet“ |
| Verwerfen | geht | geht (aber ohne Oberfläche) |
| Kette einer nachgereichten Person | stellt Einträge | Einträge lösen sich mit „Führung gewechselt; bitte neu erfassen.“ und werden **zusätzliche** offene Erfassungen, ebenfalls unsichtbar |
| Ende | – | Daten gehen erst mit Schwärzung/Löschung des Einsatzes (`nach_schwaerzung_tx`) |

Kurz: Die Erfassungen sind **verwaist**. Sie liegen weiter am Hub, niemand sieht sie, niemand kann
sie erledigen, und die Anwenderdoku verspricht etwas anderes („Ist der Abgleich beendet oder der
Einsatz abgeschlossen, bleibt die Liste lesbar und Verwerfen möglich“).

Wichtig für die Wahl: Verwahrt wird erst nach Abschluss und Nachbereitung. Ein abgeschlossener
Einsatz nimmt keine Anträge mehr an („Einsatz ist abgeschlossen und schreibgeschützt“).
Nachreichen ist zu diesem Zeitpunkt also schon nicht mehr möglich, egal welcher Weg.

## Wege

**A – Sichtbar lassen (Empfehlung).** Die Verwahrung läuft wie heute. Am verwahrten Einsatz steht,
solange etwas offen ist, ein Band „n Änderungen nicht übernommen“ mit derselben Liste wie am
Spiegel: lesen, verwerfen, kein „Als Antrag stellen“ (geht am abgeschlossenen Einsatz ohnehin
nicht). Bei der Verwahrung schreibt der Hub zusätzlich in den Systemeintrag „Zur Verwahrung
übernommen von …“ die Zahl: „…, 3 Änderungen nicht übernommen“. Die Daten bleiben bis zur
Schwärzung/Löschung wie heute. Klein: ein Zähler im Einsatzkopf auch ohne Spiegel, das Band zeigt
den Teil „nicht übernommen“ auch am verwahrten Einsatz; keine Migration.

**B – Verwahrung wartet (wie LLH-2486 am ELW).** Der Hub quittiert `wartet` „n Änderungen nicht
übernommen“, bis alles verworfen ist; einmal Hinweis an die Einsatzleitung. Nachteil: Nachreichen
geht nach dem Abschluss nicht mehr, es bleibt nur Verwerfen. Der ELW hält seinen Einsatz dann nur
wegen einer Formalität über die Nachbereitung hinaus; die Daten liegen ohnehin schon am Hub.

**C – In den eigenen Einsatz übernehmen.** Der Hub führt jetzt selbst; die offenen Erfassungen
werden als Nachtrag in seinen Einsatz geschrieben (wie offene Anträge eines Spiegels, der Führer
wird, LLH-1641 E5). Nachteil: Schreiben in einen abgeschlossenen Einsatz nach der Nachbereitung,
an allen Schreibsperren vorbei; ETB-Einträge mit Zeiten von damals nach dem Abschluss. Groß und
heikel für die Nachvollziehbarkeit.

**D – Bei der Verwahrung ablegen.** Alles Offene wird beim Umwandeln als „verworfen“ markiert, der
Systemeintrag nennt die Zahl. Am wenigsten Arbeit, aber niemand sieht mehr, was es war.

## Offene Kleinigkeit (bei A)

Der Grund an gelösten Ketteneinträgen lautet heute „Führung gewechselt; bitte neu erfassen.“
Am verwahrten, abgeschlossenen Einsatz lässt sich nichts neu erfassen. Vorschlag: dort
„Einsatz verwahrt; nicht übernommen.“

## Entscheidung

Ruben wählte am 18.12.2026 Weg A „Sichtbar lassen“, samt dem Grund „Einsatz verwahrt; nicht
übernommen.“ für gelöste Ketteneinträge am verwahrten Einsatz.

## Umsetzung

- Server: `EinsatzAnzeige.bruchstelle_offen` (aus `SpiegelSpalten::bruchstelle_ohne_spiegel`)
  nennt die offenen Erfassungen an einem Einsatz ohne Spiegel, in Liste und Detail; fehlt bei 0
  und am Spiegel. Das gilt auch, wenn die Instanz wieder selbst führt.
- `lebensende::umwandeln` zählt vorher (`bruchstelle::offene`) und hängt „, n Änderungen nicht
  übernommen“ an den Systemeintrag der Verwahrung.
- `bruchstelle::ketten_fortsetzen` löst wartende Einträge am verwahrten Einsatz mit
  `EINSATZ_VERWAHRT`, sonst wie bisher mit `FUEHRUNG_GEWECHSELT`.
- Oberfläche: `SpiegelBand` zeigt ohne Spiegel ein Band „n Änderungen nicht übernommen“ mit
  „Nicht übernommen“ und derselben Liste; `BruchstelleListe` bietet ohne Spiegel kein „Als Antrag
  stellen“. `?nicht_uebernommen=1` klappt sie auf.
- Keine Migration, die Daten bleiben bis zur Schwärzung oder Löschung wie bisher.
