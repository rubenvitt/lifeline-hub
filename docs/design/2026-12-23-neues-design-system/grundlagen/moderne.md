# Modern im Einsatz: Muster, Technik, Vorschläge

Stand der Recherche: 23.12.2026. **(A)** = nur Kurzfassung oder Suchauszug gelesen, nicht die ganze Quelle.
„Prototyp“ = `docs/design/2026-12-23-neues-design-system/`. Kürzel wie PD1 oder NW4 meinen `bedingungen.md`; bei Widerspruch gilt jene Datei.

## Das Ergebnis in sechs Sätzen

1. Modern ist 2026 **Ruhe und Tempo**, nicht Effekt: gedämpfter Rahmen, weniger Linien, Inhalt vorn, Antwort sofort (1, 2).
2. Leitstand, Brücke und Cockpit kommen zum selben Schluss: Farbe nur für das Abweichende. „Farbe gehört der Lage“ ist gut belegt.
3. **Alarm nie sammelweise quittieren, nie verstecken, nie nur optisch.** Das ist der Teil, den Büro-Software nicht kennt (9 bis 11).
4. Direkt bearbeiten ja, **still speichern nein**: ein Beweismittel braucht sichtbare Übernahme und sichtbaren Rückweg (4, 5).
5. Neue Browsertechnik ist da, aber **die eigene iOS-Hülle beginnt bei iOS 17.4** (`ios/project.yml:29`). Vieles ist dort nur Zugabe.
6. Dunkel ist nicht von selbst gut lesbar: im Dunkeln schnitt helle Schrift auf dunklem Grund beim kurzen Hinsehen am schlechtesten ab (13).

## Muster

### Feld 1: Moderne Arbeitswerkzeuge

**1. Rahmen tritt zurück, Inhalt führt.** Urteil: **übernehmen**. Quelle: [Linear, Design-Refresh 2026](https://linear.app/now/behind-the-latest-design-refresh)
- Bringt: Kopf und Navigation gedämpfter als die Lage, Trennlinien nur, wo sonst zwei Dinge verschmelzen; Dichte bleibt.
- Gefahr: Bei Sonne verschwindet, was nur „gefühlt“ da ist. Bedienkanten bleiben ≥ 3:1; gedämpft wird nur, was nicht bedienbar ist.

**2. Antwort unter 0,1 s, sichtbar an der Stelle des Fingers.** Urteil: **übernehmen, mit Messwert**. Quelle: [NN/g, drei Zeitgrenzen](https://www.nngroup.com/articles/response-times-3-important-limits/), [web.dev, INP](https://web.dev/articles/inp)
- Bringt: Mit Handschuh spürt man den Treffer nicht; nur das Bild sagt, dass er ankam. Ziel INP ≤ 200 ms (75. Perzentil), Druckbild sofort.
- Gefahr: „Schon gedrückt“ darf nicht wie „schon gespeichert“ aussehen. Drei Zustände: gedrückt, wird übertragen, übernommen.

**3. Vorläufig anzeigen, dann abgleichen (optimistisch).** Urteil: **angepasst**. Quelle: [Web Interface Guidelines](https://vercel.com/design/guidelines) (A)
- Bringt: Status, Zuordnung und Quittung wirken ohne Warten, auch bei zähem Netz.
- Gefahr: Ein ETB-Eintrag ist erst wahr, wenn der Server die Nummer vergibt; bis dahin „vorgemerkt“, ohne Nummer (NW3). Nie über einen fremden Wert hinweg (MP1). Bestehendes ändern ist ohne Netz gesperrt (NW4). Eine Ablehnung bleibt am Ort stehen.

**4. An der Sache bearbeiten statt im Dialog.** Urteil: **angepasst**. Quelle: [NN/g, Datentabellen](https://www.nngroup.com/articles/data-tables)
- Bringt: Nachbarzeilen bleiben lesbar; NN/g rät bei Tabellen vom Dialog ab, weil er genau diese verdeckt.
- Gefahr: Bei Regen und Handschuh entstehen Fehltipper. Deshalb: Feld öffnen, ändern, **übernehmen**; kein Speichern beim bloßen Verlassen. Am Handy ganze Fläche statt Zelle. Ohne Netz gesperrt, mit Grund (NW4).

**5. Rückweg statt „Sind Sie sicher?“.** Urteil: **übernehmen (gilt schon, `frontend/AGENTS.md`, „Rückwege und Fehler“)**. Quelle: [NN/g, Bestätigungsdialog](https://www.nngroup.com/articles/confirmation-dialog/)
- Bringt: Rückfragen im Alltag werden weggeklickt und schützen dann nicht mehr.
- Gefahr: Nur ehrlich, wenn der Server zurück kann. Für Unumkehrbares und SK 5/Tod bleibt die Rückfrage. Der Rückweg darf nicht nach Sekunden verschwinden, sondern steht am Eintrag.

**6. Befehlszeile als Mitte, die Taste daneben.** Urteil: **übernehmen**. Quelle: [Superhuman, Command Palette](https://blog.superhuman.com/how-to-build-a-remarkable-command-palette/)
- Bringt: Eine Taste, überall gleich; jeder Befehl darin; jeder Knopf zeigt seine Taste und lehrt sie so. Heute gibt es die Sprungpalette (`command-palette/AGENTS.md`), im Prototyp ist sie nicht gebaut (`app.js:270`).
- Gefahr: Unscharfe Suche trifft unter Stress das Falsche; das Haus lehnt Fuzzy zu Recht ab (`fuzzy.ts`-Regel). Nie der einzige Weg: am Handschirm fehlt die Tastatur.

**7. Liste und Akte nebeneinander, ohne Verdeckung.** Urteil: **angepasst**. Quelle: [NN/g, Datentabellen](https://www.nngroup.com/articles/data-tables)
- Bringt: Weiter mit ↑/↓, während rechts das Gewählte folgt. Das ist die Form „Bestand“.
- Gefahr: **Bei Personen darf Wandern das Detail nicht laden**, jeder Abruf ist eine Protokollzeile (PD1). Rechts steht dort nur, was die Liste schon hat; die Akte öffnet die Eingabetaste. Fehlt Platz, ersetzt die Akte die Liste, mit festem Rückweg.

**8. Sicht steht in der Adresse.** Urteil: **übernehmen**. Quelle: [Web Interface Guidelines](https://vercel.com/design/guidelines) (A)
- Bringt: Filter, Auswahl und Zeitpunkt überleben Neuladen, Zurück und das Weitergeben („sieh dir das an“).
- Gefahr: Keine Namen, keine Diagnosen, keine Personensuche in der Adresse (PD2). Ein Neueinstieg beginnt ungefiltert (SF14).

### Feld 2: Leitstand, Brücke, Cockpit, Klinik

**9. Unquittiert und quittiert sind zwei klar verschiedene Bilder.** Urteil: **angepasst**. Quelle: [IMO MSC.302(87), 7.3](https://wwwcdn.imo.org/localresources/en/KnowledgeCentre/IndexofIMOResolutions/MSCResolutions/MSC.302(87).pdf)
- Bringt: Bestätigt Regel 5 des Prototyps. Die Schiffsnorm lässt Unquittiertes blinken und tönen, Quittiertes ruhig stehen, und meldet einen unquittierten Alarm nach 30 s erneut.
- Gefahr: Text blinkt hier nie (LL9). Wir nehmen Füllung + Zeichen + Wort, höchstens das Zeichen leuchtet einmal auf. **Der Ton bleibt nötig** (11). Die Sichtung darf dabei nicht nach „quittiert“ aussehen.

**10. Alarme einzeln quittieren; Sammlung nur zum Lesen.** Urteil: **übernehmen**. Quelle: [IMO MSC.302(87), 9.8 bis 9.17](https://wwwcdn.imo.org/localresources/en/KnowledgeCentre/IndexofIMOResolutions/MSCResolutions/MSC.302(87).pdf)
- Bringt: Die Norm sagt: eine Handlung je Alarm, nur einzeln, Bündel nur bei gleicher Stufe und nicht quittierbar; passt nicht alles ins Bild, muss das dastehen; Rückkehr zum Dringendsten mit einem Griff.
- Gefahr: „Alle erledigt“ ist im Büro bequem, hier vernichtet es den Nachweis, wer was gesehen hat.

**11. Rot, Gelb und zwei Sinne.** Urteil: **übernehmen**. Quelle: [14 CFR § 25.1322](https://www.law.cornell.edu/cfr/text/14/25.1322)
- Bringt: In der Luftfahrt ist Rot der Warnung, Gelb der Vorsicht vorbehalten; andere Nutzung nur, wenn sie das Warnen nicht stört. Beide müssen über **zwei Sinne** kommen und nach Quittung verstummen.
- Gefahr: SK-Rot und Handlungs-Rot treffen sich auf derselben Seite. Sichtung braucht immer ihre eigene Form (Ziffer im Feld), nie eine rote Fläche ohne „SK“.

**12. Alarmlast als Budget.** Urteil: **angepasst**. Quelle: [Chemical Engineering zu EEMUA 191/ISA-18.2](https://www.chemengonline.com/alarm-management-numbers/)
- Bringt: Richtwerte: im Mittel höchstens rund 12 je Stunde, über 10 neue in 10 Minuten gilt als Flut, Verteilung etwa 80/15/5. Vorschlag: „Handlung“ zeigt so viel Rot, wie jemand abarbeiten kann; der Rest ist gezählt sichtbar.
- Gefahr: Die Zahlen gelten für Prozessanlagen, nicht für Einsätze. Nichts unterdrücken, nur ordnen und bündeln.

**13. Mehrere Lichter statt hell/dunkel.** Urteil: **übernehmen, Nacht nachbessern**. Quelle: [OpenBridge, Bausteine](https://github.com/Ocean-Industries-Concept-Lab/openbridge-webcomponents/blob/develop/packages/openbridge-webcomponents/README.md), [Dobres u. a. 2017](https://pubmed.ncbi.nlm.nih.gov/28166901/) (A)
- Bringt: Schiffsbrücken kennen vier Paletten (bright, day, dusk, night) und getrennt davon Bedienstufen. Das stützt „drei Lichter × drei Größen“.
- Gefahr: Bei kurzem Hinsehen war helle Schrift auf Dunkel in dunkler Umgebung am schlechtesten lesbar. Deshalb in Nacht Schrift nicht dünner und nicht kleiner als am Tag. „Tag“ muss mit einem Griff erreichbar sein, nicht im Profil.

**14. Wert gegen seinen Normalbereich, mit Verlauf.** Urteil: **übernehmen**. Quelle: [ISA, The High Performance HMI](https://www.isa.org/web/acom/article/the-high-performance-hmi)
- Bringt: Pegel, Belegung, Stärke, Einsatzdauer: kleiner Verlauf und Grenze stehen fest daneben; das Problem wird sichtbar, bevor es Alarm ist. „Verlauf auf Abruf“ wird laut Quelle kaum genutzt.
- Gefahr: Eine Grenze, die niemand festgelegt hat, ist erfunden. Ohne Grenzwert nur Verlauf, kein Band.

**15. Vier Tiefen: Überblick, Arbeit, Ding, Beleg.** Urteil: **angepasst**. Quelle: [ISA, The High Performance HMI](https://www.isa.org/web/acom/article/the-high-performance-hmi)
- Bringt: Ordnet die Seitenformen: Anzeige/Handlung → Tafel/Bestand/Strom → Akte → ETB-Beleg. Höchstens ein Schritt je Tiefe.
- Gefahr: Die Quelle trennt Überblick und Bedienung streng. Unser Überblick **soll** handeln lassen; nur der Lagemonitor bleibt reine Anzeige.

**16. Wer ist das? Immer sichtbar.** Urteil: **angepasst**. Quelle: [Studie 2020, JAMA Netw Open](https://pubmed.ncbi.nlm.nih.gov/33175173/) (A)
- Bringt: Ein ruhiges Foto im Patientenkopf ging mit weniger Verordnungen am falschen Patienten einher (Odds Ratio 0,72; bereinigt 0,57). Ein Kopf, der nie verdeckt wird, wirkt, ohne zu unterbrechen.
- Gefahr: Fotos Betroffener sind hier Datenschutz und Zumutung. Statt Foto: PAT-Nummer, Name, Alter, SK und Ort fest am Kopf **und an der Haupttaste** („Transport für R-014 anordnen“).

**17. Übergabe mit fester Gliederung.** Urteil: **übernehmen**. Quelle: [Starmer u. a. 2014](https://pubmed.ncbi.nlm.nih.gov/25372088/) (A)
- Bringt: Strukturierte klinische Übergabe: 23 % weniger Fehler, 30 % weniger vermeidbare Schäden, ohne längere Übergabe. Im Prototyp steht sie unter „Noch nicht entworfen“.
- Gefahr: Die Studie änderte auch Schulung und Ablauf, nicht nur ein Formular. Automatisches füllt vor, der Mensch bestätigt.

**18. Änderung zeigen, aber nicht als zweites Protokoll.** Urteil: **angepasst**. Quelle: [CHEX-Studie 2016](https://link.springer.com/article/10.1186/s41235-016-0033-4) (A)
- Bringt: Änderungen werden am Schirm übersehen. „Neu seit 14:32“ gehört an das geänderte Ding.
- Gefahr: Eine Änderungstabelle **neben** der Aufgabe machte Menschen unter Mehrfachlast schlechter und belasteter. Also Marke am Ding und Sammlung nur auf Wunsch beim Wiederkommen, kein Dauer-Ticker.

**19. Stand der Übertragung am Ding, ruhig.** Urteil: **übernehmen**. Quelle: [Atlassian, Sync-Zeichen](https://www.atlassian.com/engineering/sync-indicators), [Google, Offline in der Gesundheit](https://developers.google.com/open-health-stack/design/offline-sync-guideline)
- Bringt: Wartet, überträgt, fertig (Zeichen weg). Dazu das Alter der Daten, wo es die Entscheidung ändert (Lage, Belegung).
- Gefahr: Ohne Netz ist kein Fehler: kein rotes Band. Überall Zeichen erzeugt Rauschen, nirgends Zeichen falsche Sicherheit. Rot erst, wenn eine Eingabe verloren gehen kann.

**20. Zurück in der Zeit, unverwechselbar.** Urteil: **angepasst**. Quelle: [Autodesk Tandem, Zeitnavigation](https://help.autodesk.com/view/TANDEM/ENU/?guid=time-navigation)
- Bringt: Lage zu einem früheren Zeitpunkt für Lagebesprechung und Nachbereitung.
- Gefahr: Die gefährlichste Verwechslung überhaupt: alte Lage für jetzt halten. In der Quelle zeigt es ein kleiner Punkt; uns reicht das nicht: Rahmen und Grund deutlich anders (Zeichen und SK-Farben bleiben, FS1, FS4), Band „Stand 14:32, nicht jetzt“, alle Tasten außer „Zurück zu jetzt“ weg.

**21. Wer arbeitet gerade woran.** Urteil: **angepasst**. Quelle: [Liveblocks, Formulare](https://liveblocks.io/docs/use-cases/forms.md)
- Bringt: Ein ruhiges „wird von S2 bearbeitet“ verhindert Doppelarbeit am selben Feld oder Alarm. Präsenz gibt es schon, gemeldet nur über `InlineAngabe` (`frontend/AGENTS.md:2281-2283`).
- Gefahr: Eine harte Sperre hält den Einsatz auf, wenn ein Tablet ausgeht. Kein Sperren, kein lebender Mauszeiger; Funktion statt Farbe.

**22. Ziehen nur als zweiter Weg.** Urteil: **angepasst**. Quelle: [WCAG 2.2, 2.5.7](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html)
- Bringt: Kraft auf Abschnitt ziehen ist am Tisch schnell. Jede Zieh-Handlung muss auch durch Tippen gehen (Ding wählen, Ziel wählen).
- Gefahr: Mit Handschuh, Regen und im fahrenden Wagen landet es im falschen Abschnitt. Bei Berührung ist Tippen-Tippen der erste Weg.

**23. Text aus KI oder Sprache.** Urteil: **nicht in den Kern**. Quelle: [AHRQ zu KI und Diagnose](https://www.ahrq.gov/diagnostic-safety/resources/issue-briefs/dxsafety-ai-wave5.html) (A), [US-DOT, Funkerkennung](https://rosap.ntl.bts.gov/view/dot/92708/dot_92708_DS1.pdf) (A)
- Bringt: Entwurf eines Lageberichts oder Diktat eines Eintrags spart Tippen.
- Gefahr: Wer den Vorschlag zuerst sieht, folgt ihm eher; Funkerkennung ist bei kurzen, lauten Sprüchen am schwächsten (lange Sprüche: rund ein Drittel falsche Wörter). Braucht oft Netz und fremde Dienste. Höchstens Entwurf, als solcher gekennzeichnet (BE13), mit Beleg je Satz, nie selbst ins ETB.

**24. Mattglas, schwebende Leisten, Gesten ohne Knopf.** Urteil: **nicht**. Quelle: [Linear, Mobile-App 2025](https://linear.app/changelog/2025-10-16-mobile-app-redesign) (A)
- Bringt: Wirkt aktuell (Linear führt es mobil).
- Gefahr: Kontrast hängt am zufälligen Hintergrund, bei Sonne unlesbar; verborgene Gesten findet unter Stress niemand.

**25. Prüfen am Menschen, nicht am Bild.** Urteil: **übernehmen**. Quelle: [IEC 62366-1](https://webstore.iec.ch/en/publication/67220), [ISO 9241-110](https://www.iso.org/standard/75258.html) (A)
- Bringt: Gebrauchsfehler sind Teil normaler Nutzung. Fünf gefährliche Handlungen festlegen (Quittieren, Sichtung, Verbleib, Transport, Berichtigung) und mit 5 Leuten in einer Übung messen: Zeit, Fehlgriff, Rückweg gefunden?
- Gefahr: Kein Ersatz für Zulassung; Lifeline Hub wird hier nicht als Medizinprodukt bewertet. ISO 9241-110 nennt sicherheitskritische Systeme ausdrücklich nicht im Einzelnen.

## Browsertechnik: was trägt

Quelle: Datensatz [web-features 3.51.0](https://www.npmjs.com/package/web-features) (18.12.2026), je Merkmal über webstatus.dev.
„Breit“ = seit 30 Monaten überall, „neu“ = in allen aktuellen Browsern. Untergrenzen im Haus: iOS-Hülle **17.4**, Bau ohne
eigenes Ziel (Vite-Vorgabe u. a. Safari 16.4, Chrome 111). Android-Webview und Firefox-ESR auf Dienstrechnern: nicht geprüft.

| Technik | Stand (Chrome / Firefox / Safari) | iOS 17.4 | Einsatz hier |
| --- | --- | --- | --- |
| [Container Queries](https://webstatus.dev/features/container-queries) | breit seit 8/2025 (105 / 110 / 16) | ja | **Grundlage.** Baustein richtet sich nach seinem Platz. Heute in 6 Dateien |
| [Subgrid](https://webstatus.dev/features/subgrid) | breit seit 3/2026 (117 / 71 / 16) | ja | **Grundlage.** Spalten fluchten über Zeilen, ohne feste px |
| [:has()](https://webstatus.dev/features/has) | breit seit 6/2026 (105 / 121 / 15.4) | ja | **Ja**, sparsam: Zustand der Hülle aus dem Inhalt |
| `inert`, `dialog` | breit (102 / 112 / 15.5; 37 / 98 / 15.4) | ja | **Ja**: Hintergrund wirklich stilllegen, Fokus zurück |
| [Popover](https://webstatus.dev/features/popover) | neu seit 1/2025 (116 / 125 / 17, iOS erst 18.3) | nur mit Vorbehalt | **Angepasst**: hinter eigenem Baustein, Schließen durch Tippen daneben auf iOS 17 selbst prüfen |
| `content-visibility` | neu seit 9/2025 (108 / 130 / 26) | nein, harmlos | **Ja** für lange Ströme; ohne Stütze nur langsamer |
| [View Transitions](https://webstatus.dev/features/view-transitions) | neu seit 10/2025 (111 / 144 / 18) | nein, harmlos | **Angepasst**, siehe unten |
| [Scroll-driven](https://webstatus.dev/features/scroll-driven-animations) | neu seit 10/2026 (115 / 159 / 26) | nein, harmlos | **Fast nie.** Höchstens Schatten am Rand als Zeichen „es geht weiter“ |
| [Anchor Positioning](https://webstatus.dev/features/anchor-positioning) | neu seit 8.12.2026 (157 / 162 / 27) | nein, **bricht** | **Noch nicht**: ohne Stütze steht das Menü falsch. Bis dahin rechnet die Bibliothek |
| Container-Scroll-State, `interpolate-size`, stilisierbares `select` | nicht überall | nein | **Nicht** einplanen |
| `light-dark()` | breit seit 11/2026 (123 / 120 / 17.5) | nein, **bricht** | **Nicht**: wir haben drei Lichter, nicht zwei. Rollen als CSS-Variablen |
| Wake Lock | neu seit 3/2025 (84 / 126 / 16.4, iOS 18.4) | nicht sicher | Schon da (`useBildschirmWach.ts:9`), mit benanntem Rückfall |

**View Transitions sind im Einsatz nicht harmlos.** Während die neue Ansicht entsteht, steht das Bild, und Tippen trifft nur das
Dokument, nicht den Knopf; in der Bewegung nehmen die erfassten Teile keine Treffer an
([W3C, 4.2 und 7.1.1](https://www.w3.org/TR/css-view-transitions-1/)). Regeln daraus: höchstens 150 ms; nie um einen Netzabruf herum;
nie bei Schnellerfassung, Alarm oder +1; aus bei `prefers-reduced-motion`. Im Produktcode kommt `startViewTransition` nicht vor (Suche in `frontend/src`).

## Zehn Vorschläge über den Prototyp hinaus

Keiner ist gebaut oder erprobt.

1. **Ablösung in 60 Sekunden** (17). Seite „Übergabe“: Lage in einem Satz, offene Handlungen, Zurückgestelltes mit Uhrzeit, was als Nächstes kommt, was schiefgehen kann. Vorbefüllt aus dem Bestand; der Übernehmende bestätigt jeden Punkt einzeln. Ins ETB geht die Übergabe ohne Namen Betroffener und ohne Medizinisches (PD2, PD12).
2. **„Seit du weg warst“** (18). Wer nach mehr als etwa 5 Minuten wiederkommt, bekommt **einmal** oben eine Zeile: „Seit 14:32: 2 Alarme, 1 Verlegung, 9 Einträge“. Aufklappen springt an die Dinge. Danach nur Marken am Ding.
3. **Die Zeitlinie als Regler** (20). Auf der Lebenslinie zurückgehen stellt Tafel, Karte und Belegung auf diesen Zeitpunkt, unverwechselbar gerahmt und ohne Tasten. Vorwärts zeigt sie Fälliges. Erst klären, welche Daten eine lückenlose Vergangenheit haben (nicht geprüft); wo sie fehlt, steht „unbekannt“. Gelöschte Personendaten kommen nicht zurück (PD10).
4. **Eine Zeile für alles** (6). Schnellerfassung und Suche werden eine Eingabe: „RTW 83-1 an UHS“ erkennt Ding und Handlung, zeigt sie als lesbaren Satz, die Eingabetaste führt aus. Nie raten: zwei Treffer heißt wählen. **Nicht Erkanntes wird nie von selbst ETB-Text** (BE5); die Zeile fragt, und Von/An bleiben Pflicht (BE2).
5. **Listen wie ein Werkzeug bedienen** (7). In jedem Bestand gleich: ↑/↓ wandert, rechts folgt der Listenstand, die Eingabetaste öffnet die Akte (PD1), eine feste Taste je Haupthandlung, Taste steht am Knopf. Mehrfachauswahl nur für Umkehrbares, nie für Alarme und Sichtung (10).
6. **„Ich übernehme das“** (21). Neben Quittieren eine zweite Handlung an jeder offenen Sache: die Funktion steht dann daran („S4 kümmert sich, seit 14:36“). Trennt gesehen von übernommen. Kommt nichts, tritt die Sache nach einer eingestellten Frist wieder vor.
7. **Haupttaste sagt, was geschieht** (16). Nie „Speichern“, sondern Verb, Ding, Ziel: „R-014 nach Klinikum Nord verlegen“. Darunter der ETB-Satz, der entsteht. So wird vor dem Druck geprüft, ohne Rückfrage.
8. **Ein Schalter „Umstände“ statt drei Einstellungen** (13). Im Kopf, ein Griff: Führungsraum, Dunkel, Sonne, Handschuh. Setzt Licht und Größe zusammen, einzeln überschreibbar, je Gerät gemerkt. Ein Hinweis nach Tageszeit ist möglich, von selbst umgeschaltet wird nie (HH5).
9. **Netz weg ist ein Zustand, kein Fehler** (19). Ein ruhiges Wort im Kopf („Ohne Netz seit 14:32, 3 Einträge warten“), Zeichen nur an den wartenden Dingen, Alter an Lage und Belegung. Was ohne Netz nicht geht, sagt es am Knopf vorher (NW4).
10. **Tempo und Last als Abnahme** (2, 12, 25). Drei Zahlen je umgezogener Seite: sichtbare Wirkung ≤ 100 ms (SF9) und INP ≤ 200 ms auf dem langsamsten Tablet, Griffe bis zur Haupthandlung, Zahl roter Dinge im Demo-Einsatz. Dazu die fünf gefährlichen Handlungen in einer Übung mit Handschuh, im Dunkeln und ohne Netz.

**Reihenfolge:** 7, 9 und 5 gehören in die Bausteine und wirken auf jeder Seite; danach 1, 2 und 6 als neue Führungsarbeit; 3 und 4 zuletzt, sie brauchen eigene Klärung.

## Was offen bleibt

- Zielgröße mit Handschuh: kein belastbarer Millimeterwert gefunden. Eine Militärstudie hatte nur 6 Personen, 18 mm stammen aus einer Studie zu motorischen Einschränkungen
  ([CHI 2017](https://faculty.washington.edu/leahkf/pubs/CHI2017-TouchscreenAccess.pdf), A). 72 px bleibt eine Hausregel; auf den echten Geräten nachmessen.
- Volltexte von EEMUA 191, ISA-101, IEC 62366-1 und ISO 9241 sind kostenpflichtig und wurden nicht gelesen.
- Rundgang-Bilder wurden für diese Datei nicht angesehen; sie trägt Muster, keine Bewertung einzelner Ansichten.
