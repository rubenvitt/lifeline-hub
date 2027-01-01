# ETB — Regeln

Gilt für `frontend/src/etb/`, `pages/EtbPage.tsx`, `pages/EtbDruckPage.tsx`,
`pages/LagemeldungenPage.tsx`, ergänzt `frontend/AGENTS.md`. Pfade relativ zu `frontend/src/`.

**ETB: ein Tagebuch wird gelesen — auf allen Breiten eine Zeitachse** (`etb/EtbZeitachse.tsx`,
Ableitungen in `etb/zeitachseModell.ts`)

- Keine Spaltensortierung, kein Spaltenfilter, keine Spaltenauswahl. Die Ordnung wählt das Gerät
  zwischen „Nr.“ (Vorgabe) und „Zeit“ (LLH-2289, Design
  `docs/superpowers/specs/2026-12-07-vx4o4v8t-etb-ordnung-ereigniszeit-design.md`); geordnet wird
  am Server (`?ordnung=`), Druck und Archiv-Akte ordnen immer nach Nummer. Lagemeldungen
  (`pages/LagemeldungenPage.tsx`, Tagesgrenze in der Anzeigezone, `lagemeldungen/zeitachse.ts`);
  ihre Zeit ist die Ereigniszeit der Quellmeldung (`ereigniszeit`), nicht die Übergabe, die nur
  im Meta steht (LLH-1039).
- **Lagemeldungen sind Meldungen** (LLH-1031, Spec `meldungseingang`): die Seite liest die
  lagerelevanten Meldungen, kein eigenes Lageobjekt; Kennung einer Zeile ist die Meldung
  (`lagemeldung:<meldung-id>`). „Lagemeldung erfassen“ (Seitenkopf, Leerzustand, `?neu=1`) öffnet den
  Erfassungsdialog von `meldungen/MeldungFormular.tsx` (Prop `dialog`, `artVorgabe="lagemeldung"`,
  ohne Serie, schließt nach dem Erfassen; kein zweites Formular, kein Paneel über der Zeitachse,
  LLH-1921). Ohne Schreibrecht im Einsatz oder ohne Modul
  Meldungen fehlt es, der Kopf zeigt „Nur Ansicht · Grund“ (`MODUL_MELDUNGEN_GESPERRT`); die
  Kenntnisnahme hängt am Einsatz-Schreibrecht. Die Zeile trägt Typkante „Lage“ (Typwort bei
  übernommener Meldung anderer Art deren Wort), genau eine Marke „Neu“ (Kenntnisnahme, LLH-1206),
  Priorität nur wenn nicht normal, „Extern“, Gerät am Verfasser („· Gerät“); der
  Bearbeitungsstand der Meldung steht am Sprung („Meldung #12 · In Bearbeitung“) und fehlt,
  solange sie „neu“ ist. „Alle als gesehen markieren“ schickt die Kennungen der angezeigten
  neuen (nach Filter). Das automatische ETB einer Lagemeldung trägt Typ „Lage“.
- **Funkprotokoll-Ordnung** (LLH-1149, Entscheidung Ruben 10.10./17.10.2026, Specs
  `etb-zeitachse-darstellung`, `etb-zeitachse-fenster`, Herleitung
  `openspec/changes/archive/2026-10-17-gonnp1g8-etb-ux-durchgang/design.md` D1–D3): älteste Zeile oben, neueste
  unten direkt über der Erfassung, Stundengruppen aufsteigend, gepufferte ganz unten (abgelehnte
  zuletzt), ihre Hinweise unter der Zeitachse. Gekehrt wird nur in der Darstellung
  (`funkprotokollFolge`, nach dem Zufluss); der Server liefert neueste zuerst, Cursor und Sprung
  folgen der Ordnung. **Zwei Ordnungen** (LLH-2289): „Nr.“ ordnet nach laufender Nummer, „Zeit“
  nach (`ereigniszeit`, `lfd_nr`); gepufferte Zeilen stehen in beiden ganz unten, eine Berichtigung
  und ein Nachtrag an ihrer eigenen Ereigniszeit. Die Wahl ist `etb/ordnungStore.ts`
  (localStorage `lifeline.etb.ordnung`, je Gerät, nicht in Adresse oder Server); den Umschalter
  (`etb/EtbOrdnungWahl.tsx`) trägt ab `md` der Seitenkopf vor dem Sendestatus, darunter das Menü
  „Weitere“; „nach Zeit“ steht als Merkmal im Kopf, die ordnende Spalte trägt ▲. Der Druck liest
  die Wahl nie. **In der Zeit-Ordnung** entfällt die Trennlinie der Lesemarke: jede ungelesene
  fremde Zeile trägt die Marke „Neu“, genau nach der Zählung der Lesemarke und nur bei gesetzter
  Marke, nie in einem Bündel. Am Ende stehend meldet „n Nachträge weiter oben · zeigen“ an der
  Stelle des Sammelbanners Einträge, die oberhalb der sichtbaren Stelle ankommen; der Zufluss hat
  Vorrang (hält er etwas zurück, steht das Sammelbanner und zählt den Nachtrag mit). Der Hinweis
  folgt dem Zufluss, nicht der Marke „Neu“ (M3, entschieden 07.12.2026): fremd heißt nicht auf
  diesem Gerät geschrieben (`hierGeschrieben`), gesichtet nur `lfd_nr <= gesichtet_lfd_nr`, ohne
  Lesemarke filtert nichts. Wassermarke und Höchststand des Hinweises sind der Stand der
  Lesemarke, den die geladenen Seiten kennen (`etb/buchstandDerListe.ts`, LLH-2518): jede Seite
  merkt sich die Lesemarke von vor ihrem Abruf (wartet auf eine eben verworfene), nie die
  jüngste, die einem eben committeten Nachtrag vorauseilen kann. Fokus im Hinweis friert die Achse nicht ein, sonst verschwände er vor
  dem Klick. „zeigen“ und „anzeigen“ rollen zur Zeile statt ans Ende, ebenso nach einem eigenen
  Eintrag mit früher Ereigniszeit (er wird dort hervorgehoben). „Zur Marke springen“ führt zur
  ersten ungelesenen Zeile im Fenster, gibt es keine, wie nach Nummer zum Eintrag der Marke.
  Umschalten lädt vom Kopf neu (ein verankertes Fenster der Zielordnung wird mit Netz verworfen,
  der Lauf beginnt über `start` wieder am Ende) und übernimmt kein Bündel, keine Hervorhebung,
  keinen Einfrierstand; ohne Netz steht nur eine vorher geladene Ordnung. Am Ende hält der Lauf
  nach Zeit die Unterkante auch, wenn ein Nachtrag oben ankommt (`bestand`, die Zahl der
  gezeigten Zeilen). Den Bildlauf am Dokument trägt `components/useFunkprotokollLauf.ts`: Öffnen
  am Ende (außer mit `?eintrag=`), Mitlaufen am Ende an der jüngsten Zeile, Anker beim Nachladen
  oben (`overflow-anchor: none`, eigene Korrektur). „Ende“ ist die Unterkante der
  Zeitachsenspalte über der Erfassung (`ende`), nicht das Dokumentende: darunter stehen die
  Hinweise zu vorgemerkten Einträgen. Eingefroren wird bei Fokus in der Achse ODER
  nicht am Ende; das Sammelbanner steht unten über der Erfassung. Nach dem eigenen Eintrag rollt
  die Seite ans Ende. Die Lesemarke ist eine Trennlinie unter dem zuletzt gesichteten Eintrag,
  wenn er im ungefilterten Fenster steht (`lesemarkeImFenster`), sonst ein Banner mit „Zur Marke
  springen“. „Nach oben“ (`etb/nachOben.ts`) steht erst ab mehr als einer Fensterhöhe Abstand
  zum Anfang, rechts in der Überlagerung der Zeitachse über dem Sammelbanner (gestapelt, nie
  darüber gelegt), und nur, wenn er ganz unter den klebenden Kopf passt (LLH-1386,
  `useNachObenPasst`): macht eine hohe Leiste (Anhangliste, Hinweise) den Platz zu knapp, steht er
  unsichtbar und ist kein Tab-Stopp. Lagemeldungen bleiben neueste zuerst.
  `KARTEN_EIGENBAU` ist leer (`datensicht.guard.test.ts` pinnt 0).
- **Erfassung** hängt auf jeder Breite als `fuss` an der Wurzel von `EinsatzSeite`
  (`.etb-erfassung-sticky`; ≤ 50 % Fensterhöhe, oben voll sichtbar — `e2e/leisten-flaeche.spec.ts`,
  `fokus-verdeckung.spec.ts`). Fokusabstand per `scroll-margin-block-end`
  (`--lfh-etb-fokusabstand`, `components/fokusabstandUnten.ts`), **nicht** `scroll-padding`.
  Unter `md`: Typ-Knopf vor dem Inhalt (auch eingeklappt, das Feld behält beim Aufklappen seinen
  Platz im Baum), Feldzeile darüber gestapelt (Zeit und Weg nebeneinander, Von, An), Fußzeile
  rollt waagerecht, „Erfassen“ steht fest an ihrem Ende, Platzhalter „Inhalt …“.
- **Feldzeile statt Chips** (Change `kwc2yszv-etb-neuentwurf`, design.md D2, Spec
  `etb-schnellerfassung-tastatur`, „Feste Felder der Erfassung“; `etb/EtbFeldzeile.tsx`): Typ
  (`Segmentleiste` „Typ des Eintrags“ mit Punkt und Kante, unter `md` `TypKnopf`), Zeit
  (`ZeitpunktEingabe kurzAnzeige kalenderOhneTabstopp`, leer = „jetzt · HHMM“), Von, An
  (`StammdatenFeld`, Buchstabierhilfe ohne Tab-Stopp) und Weg, Tab in dieser Folge bis in den
  Inhalt; „+ Veranlassung“ holt ein weiteres Feld. Jedes Feld schreibt direkt in `metadaten`, ein
  Wert gilt beim Verlassen; es gibt keinen offenen Editor und damit keine Enter-Ausnahme im Inhalt
  (LLH-1842, LLH-1865). Enter im Feld übernimmt und springt in den Inhalt. Fokus beim Laden und
  nach dem Erfassen im ersten leeren Pflichtfeld (`fokusStart`), sonst im Inhalt; ein Pflicht- oder
  Zeitgrund steht in der Fußzeile, das Feld ist `aria-invalid`, beschreibt sich per
  `aria-describedby` und bekommt den Fokus. Auch was das Feld Zeit selbst zur Eingabe sagt (Grund
  „Zeit: nicht lesbar“ rot, Deutung „Zeit = 221430nov26“ grau, `onHinweis`) steht höflich in der
  Fußzeile, nicht im Feld: dort verdrängte es in Handschuh und am Handschirm die Eingabe (LLH-1917). **Ohne Standard-Rufname** (Abfrage offen, LLH-1764)
  haben die fehlenden Seiten, die beim Typ die eigene Stelle tragen (`hatVorgabe`), EINEN Grund
  („Absender und Empfänger fehlen – Rufname oben eintragen“, `rufnameFehltText`), auf den Feld und
  Abfrage verweisen; Start- und Pflichtfokus gehen in die Abfrage (`data-startfeld="rufname"`),
  nach dem Übernehmen ins nächste leere Pflichtfeld. Das Von einer Meldung bleibt ein Feld von Hand. Eine Ereigniszeit ab einer Minute vor „jetzt“ ist ein
  Nachtrag: Feld `status="warning"`, Fußzeile „Nachtrag · Ereignis vor n min“, Knopf „Erfassen als
  HHMM“. Fußzeile (`fusszeileStil`): links Gründe, „Auch in den Meldungseingang“, „Werte behalten“,
  rechts „+ Veranlassung“, „Anhang“, „+ weiterer Entwurf“, „Eigene Stelle ändern“ und bei Lage der
  Sprung zum Lagebericht. Reiterband erst ab dem zweiten Entwurf, „Vorschau“ nur bei Formatierung
  (`hatFormatierung`). Beim Senden sind alle Felder gesperrt, die Typ-Segmente mit Grund.
- **Erfassung, Tastatur und Fläche** (LFH-955, Specs `etb-schnellerfassung-tastatur`,
  `einsatztauglichkeit-layout`; Herleitung D1–D5, auf die Code-Kommentare verweisen:
  `openspec/changes/archive/2026-10-05-lfh-955-etb-erfassung-beruehrung-handschirm/design.md`):
  - **Enter weicht nach der Zeigerart, nicht nach der Breite** (`useViewport().istBeruehrung`):
    mit grobem Zeiger bricht Return um und sendet nie, gesendet wird über „Erfassen“ oder
    Strg/⌘+Enter; das Feld trägt `enterKeyHint="enter"`. Mit feinem Zeiger gilt LFH-335 (Enter
    sendet einen Einzeiler); blankes Enter im leeren Feld tut nichts, führende Leerzeilen machen
    keinen Mehrzeiler (LLH-1756). Den Vertrag zeigt die Tastenkappe an „Erfassen“, ↵ beim
    Einzeiler, „Strg + ↵“/„⌘ ↵“ beim Mehrzeiler (nur feiner
    Zeiger und ab `lg`, sonst fiele das Feld unter 60 %, LFH-1078); Hinweiszeile und Platzhalter nennen keine Taste und nie „Befehle“. Das ist der
    Enter-Vertrag „mehrzeilig in der Zeile“ (`frontend/AGENTS.md`, „Erfassungs-Norm“, LLH-1766),
    verschärft: nach einem Umbruch sendet auch mit feinem Zeiger nur noch Strg/⌘+Enter.
  - **Feldbreite per Opt-in:** `Schnellerfassungszeile feldFuellt` streckt das Kind der Feldzelle
    (`.lfh-schnellerfassung__feld--fuellt`); das ETB setzt es immer, ab `md` ≥ 60 % der Zeile.
    Keine pauschale Regel: eine Zelle mit mehreren Feldern (Infotelefon) bleibt ungestreckt.
  - **Unter `md` zuerst die Zeitachse:** Druck im Menü „Weitere“ (`MenueAusloeser`; der
    Einsatzabschluss steht auf den Einsatzdaten, LFH-960), Typfilter einzeilig rollend im Kopf,
    Zeitraum, Einheit, Systemeinträge und Volltext hinter „Filter (n)“ (ein Filter von außen
    klappt sie auf). Die Leiste startet
    eingeklappt (`EtbEntwurfsTabs einklappbar`, `Schnellerfassung eingeklappt`): eine Zeile aus
    Typ-Knopf und Inhalt, kein Fokus beim Mount, ohne Reiterband, Feld- und Fußzeile, solange der
    Fokus nicht in ihr liegt und genau ein leerer Entwurf ohne Dateien steht. Popups der Leiste zählen als „in der Leiste“
    (`LEISTEN_SCHWEBE`, `components/fokusInLeiste.ts`, auch für das Informationstelefon). Nachweis: zwei Einträge ganz im Bild auf
    390 × 844, auch ohne Abschließen-Recht (`e2e/leisten-flaeche.spec.ts`).
  - **Typ am Textanfang, Ereigniszeit überall** (LLH-1112/LLH-1088/LLH-1754): die Zeile des
    Inhalts trägt ihren Rahmen samt Fokusring in der Typfarbe, vorn als 2-px-Kante
    (`Schnellerfassungszeile rahmenFarbe`); `/typ ` am Textanfang setzt den Typ
    (`parseTypBefehl`), `/zeit <Angabe>` an jedem Wortanfang die Ereigniszeit (`parseZeitBefehl`,
    gedeutet nur über `deuteZeit` mit `art: 'ereignis'` und `serverJetzt()`), der Rest bleibt
    Inhalt; unlesbar bleibt der Text und die Fußzeile nennt den Grund. Beim Tippen löst `/zeit`
    erst mit dem Leerzeichen hinter der Angabe aus, am Textende ohne Leerzeichen übernimmt
    `absenden` die Zeit und sendet nicht. **Ein Befehl geht nie als Text ins Tagebuch:** ein Text
    nur aus `/wort` (`parseNurBefehl`) setzt Typ oder springt ins Feld wie die Menüwahl, ein
    unbekanntes Wort bleibt stehen („„/xyz“ ist kein Befehl“). Eine
    Ereigniszeit über 60 s nach der Serveruhr sendet nicht (`zukunftsVerstoss`, vor Upload und
    Warteschlange, Grund am Feld Zeit); der Server begrenzt sie nicht. Ebenso wenig sendet eine
    unlesbare Zeit (LLH-1866): ein unlesbares `/zeit` oder eine im Feld Zeit verworfene Eingabe
    (`ZeitpunktEingabe onDiscard`, gemeldet im Ereignis, nicht im Effekt, weil `blur` und
    `click` desselben Klicks aufeinander folgen); Prüfung in `absenden` vor der Zukunft, der
    Cursor geht dorthin, wo der Fehler steht. Der Grund eines `/zeit` wird aus dem Text abgeleitet,
    nie gespeichert; ein lesbares, beim Tippen nicht übernommenes `/zeit` übernimmt der Klick erst
    sichtbar ins Feld (D2a der Change `yxunr5lj`). Andere Formulare senden nach Spec `zeiteingabe`
    den alten Wert. Ein Nachtrag über
    Mitternacht nennt die Erfassung mit Tag (`nachtragText`).
- **Die Prüfung vor dem Senden steht einmal**, in `checkEintrag` (`etb/eintragPruefung.ts`): Text, `/zeit`,
  Befehl, Von und An, Länge, unlesbare Zeit, in dieser Folge. Die Erfassung hier und die Schreibzeile
  des neuen Rahmens (`lebenslinie/rahmen/useSchreibzeile.ts`) fragen beide sie; eine neue Regel für
  Einträge gehört dorthin, die Fläche entscheidet nur, wo der Grund steht.
- **Einträge je fünf Minuten** (`GET …/etb/timeline?from&to`, `etb/repo.rs:timeline`): nach
  `ereigniszeit`, `from <= t < to`, höchstens 24 h (länger oder `to` nicht nach `from`: 422);
  zählt, was die Liste ohne Filter zeigt (auch System und Berichtigungen). Key `etbTimeline` unter dem
  Prefix `etb`, nicht im Lagebild offline.
- **Kopfzahl und Typ-Segmente zählt der Server über DENSELBEN Filter** (LFH-612,
  `GET …/etb/counts`, `etb/repo.rs:filter_bedingung`, Parameter nur über
  `routes/etb.rs:filter_merkmale`; Parität `tests/etb_zaehler.rs`). Ein Bilanz-Paneel gibt es
  nicht mehr (kwc2yszv D7, Spec `etb-zaehler`, Herleitung
  `openspec/changes/archive/2026-11-14-kwc2yszv-etb-neuentwurf/design.md`). Kopf (`kopfMeta`): ohne Filter „112
  Einträge · 300 Systemeinträge ausgeblendet“ (Handeinträge, `handeintraege`; die Zahl der
  ausgeblendeten aus derselben Zählung ohne Ausschluss und ohne Typ), mit Filter „7 Treffer“
  (`gesamt` der gefilterten Zählung); Einzahl bei 1; keine Tagesgrenze. Typ-Segmente
  (`segmentZahl`, `segmentTitel`): `je_typ` der Zählung über den Filter OHNE Typ — ein Segment
  nennt, was ein Wechsel zeigte —, „Alle“ die Handeinträge; die Zahl steht in Mono hinter dem
  Wort (`SegmentOption.zahl`), der Name bleibt das Typwort, Titel und Beschreibung tragen die
  Mehrzahl („Lagefeststellungen: 2“). Ohne Zählung steht **keine** Zahl da, nie die des geladenen
  Fensters. Der Sendestatus des Puffers (`pufferZustand`) steht als EINE Marke im Kopf
  (`etb/EtbSendestatus.tsx`): „alles übertragen“ mit Haken, sonst „n ausstehend“ bzw. „n
  abgelehnt · m ausstehend“ als Knopf, der zur ersten abgelehnten, sonst zur ersten ausstehenden
  Zeile rollt (`etb/vorgemerkteZeile.ts`); ab `md` vor „Drucken / als PDF“, darunter in der Aktionszeile hinter dem Typ (in der Meta-Zeile
  bräche er mit der spät kommenden Zahl um); die Kopfzahl hält bis zur Zählung ihren Platz
  (`metaPlatzhalter`).
  Die Liste „Berichtigungen“ entfällt, der Typfilter „Berichtigung“ ersetzt sie.
- **Eine Filterleiste** (LLH-1065/LLH-1080, Spec `etb-filterleiste`, Herleitung
  `openspec/changes/archive/2026-10-17-gonnp1g8-etb-ux-durchgang/design.md` D4–D5): ab `md` stehen alle Filter in
  `EtbFilterleiste` über der Zeitachse, in zwei Gruppen — Typ-Segmente und Umschaltknopf „System“
  (`SegmentUmschalter`, `aria-pressed`, fester Name „Systemeinträge zeigen“, Zahl als
  Beschreibung), dann Zeitraum (`anzeige/ZeitraumWahl.tsx`, dieselbe Schnellwahl wie die Lagemeldungen, LLH-1322), Einheit, Volltext. Der Seitenkopf trägt ab
  `md` keinen Filter. Die Leiste führt nur `q` (entprellt); Typ, System, Zeitraum und Einheit
  sind Sprungwerte der Seite aus der URL. Der Zeitraum schreibt bei jeder Wahl ABSOLUTE,
  minutengenaue Grenzen (`anzeige/zeitfenster.ts`); „Seit letzter Lagebesprechung“ nur mit
  Freigabe `lagebesprechung` und abgehaltener Besprechung (`lagebesprechung/useLetzteLagebesprechung.ts`).
  **Kleben** (kwc2yszv D8, `etb/etbKopfKleben.ts`): ab `md` kleben Seitenkopf, Filterleiste und
  Spaltenkopf gemeinsam, solange sie mit der Kopfleiste (`useKopfOben`, nicht die Rahmenhöhe, in die
  der Seitenkopf selbst eingeht) höchstens ein Drittel der Fensterhöhe nehmen
  (`KLEBEN_HOECHSTENS`, `components/seitenkopfKleben.ts`): sonst bliebe zwischen ihnen und der
  angepinnten Erfassung kein Platz und ein getabbtes Ziel läge ganz verdeckt
  (`e2e/fokus-verdeckung.spec.ts`, 1366 × 520 Handschuh). Die Seite reicht die Entscheidung als
  `kopfKlebt` an `EinsatzSeite`; der klebende Seitenkopf zählt dann wie auf jeder Seite zu
  `--lfh-rahmen-oben` (zjt7c073 D5, `frontend/AGENTS.md`, Rahmen). Die Filterleiste klebt unter
  `var(--lfh-rahmen-oben)`, der Seitencontainer `[data-lfh="etb-seite"]` trägt
  `--etb-kopf-unterkante` (Rahmen + Filterleiste); dort klebt der Spaltenkopf der Zeitachse
  (`[data-lfh="etb-spaltenkopf"]`). Den Fokusabstand oben trägt `scroll-padding-block-start` am
  Dokument (`index.css`, Marke `etb-kopf-klebt`), ausgesetzt bei Fokus in den Köpfen; „Nach oben“
  rechnet Filterleiste und Spaltenkopf dazu (`useEtbKopfHoehe`). Nachweis
  `e2e/etb-filterleiste.spec.ts` („am Ende der Zeitachse“).
- **Systemeinträge sind in der Vorgabe aus** (LFH-958, kwc2yszv D6, Spec
  `etb-zeitachse-darstellung`, „Systemeinträge zeigen“): am Server ist `ohne_system=true` ein
  Filtermerkmal wie die übrigen, nur über `filter_merkmale`/`filter_bedingung`; Liste, `zaehler`
  und `anzahl` erben ihn zusammen. In der Adresse steht das Gegenteil: ohne Merkmal setzt
  `parseEtbFilter` den Ausschluss, nur `system=an` blendet ein; ein alter Link mit
  `ohne_system=true` gilt wie die Vorgabe, einer ohne Merkmal blendet jetzt ebenfalls aus. Neben
  `typ=system` fällt der Ausschluss weg (sonst 422, `filterZusammenfuehren`). Einen Filter schreibt
  nur `etbFilterPfad` (bzw. `etbDruckPfad`) in eine Adresse; `etbPfad` nimmt kein `ohne_system`
  (Typ `never`), sonst fiele ein `system=an` still heraus. Der Ausschluss ist kein Filter
  (`istGefiltert`): Kopf „Einträge“, kein Filterband (am Handy im neuen Rahmen keine Wahl in der Filterzeile), kein „ohne System“ unter den Merkmalen;
  eingeblendet zählt er in „Filter (n)“. Ein `?eintrag=`, der unter dem Ausschluss ohne Typfilter
  nicht auftaucht, blendet ein und sagt es (auch, wenn es ihn nicht gibt); unter einem Typfilter
  räumt er still. Ohne geladene Liste (ohne Netz, nach einer Störung) bleibt er stehen und gilt danach. e2e öffnet Systemeinträge über `etbMitSystem` (`e2e/AGENTS.md`).
- **Systemeinträge leise und gebündelt** (LLH-1106, Spec `etb-zeitachse-darstellung`): ein
  Systemeintrag steht als `Zeitachseneintrag leise` (Text `gedaempft`, `textKlein`, ungekürzt,
  ohne Tönung); „System → System“ entfällt (`etb/systemKennung.ts` spiegelt
  `etb::SYSTEM_RUFNAME`). Ab drei direkt aufeinanderfolgenden schlichten Systemeinträgen einer
  Stundengruppe steht eine Bündelzeile (`buendleSystemfolgen`, nach `gruppiereNachStunde`);
  berichtigt, nachgetragen, Anhang, Dokument oder Rückverweis brechen die Folge, ebenso die
  Lesemarke. Schlüssel ist der älteste Eintrag (offen bleibt offen); ein Sprung klappt im Render
  auf. Kein Bündel unter `typ=system`, unter `q` und nie im Druck.
- **Modulzähler** (`GET …/module-counts`, `crates/lifeline-fachmodule/src/einsatz/zaehler.rs`): ETB, Betroffene, Einheiten,
  Abschnitte, Dokumente (LFH-666) als Gesamtmenge; Meldungen, Aufträge, Erinnerungen, Chat,
  Lagemeldungen und Nachforderungen (davon überfällig, LLH-1145) als Handlungsmenge. Der Server zählt sie per Aggregat ohne Listen zu laden, über dieselben
  SQL-Fragmente wie die Listen (LFH-935, `tests/modul_zaehler_abfragen.rs`). Ablösung (Uhr), Betreuung und Wetter/Pegel (LFH-663) zählt der Browser
  (`ClientZaehlerQuelle`). Ohne Recht **fehlt** das Modul (`berechtigung::erlaubte_module`). Wer
  eine gezählte Liste invalidiert, invalidiert `modulZaehler` mit (`ZAEHLER_LISTEN_KEYS`,
  `queryKeys.test.ts`).
- **Seitenfenster** (LFH-947, Spec `etb-zeitachse-fenster`, Herleitung
  `openspec/changes/archive/2026-10-06-lfh-947-etb-zeitachse-seitenfenster/design.md`): die Liste
  blättert über `components/fensterBeideRichtungen.ts` wie Chat und Infotelefon (LLH-2036) und hält
  höchstens `FENSTER_MAX_SEITEN` (5) Seiten; Cursor ist je Ordnung ein anderer (`ETB_CURSOR`
  und `ETB_CURSOR_ZEIT`, `etb/seitenfenster.ts`): nach Nr. die laufende Nummer (`{ aelter }` →
  `before_lfd_nr`, `{ neuer }` → `after_lfd_nr` mit einem Eintrag mehr, `etbSeitenAbfrage`),
  nach Zeit die Eintrags-ID (`before_eintrag`/`after_eintrag`, Sprung `bis_eintrag`/`ab_eintrag`),
  nie eine nackte Zahl. Ein Sprung (`?eintrag=`, „Zur Marke springen“) lädt in der Zeit-Ordnung eine
  Ankerseite um den Zieleintrag (`etb/ordnungSprung.ts`); der Schlüssel des Fensters trägt die
  Ordnung (Migration 0434 stützt den Index).
  Eine nicht volle `neuer`-Seite vorn wird zum Kopf (`useKopfAnnehmen`).
  „Ältere laden“ steht über der Zeitachse; fällt der Kopf heraus, steht „Neuere laden“ darunter. Ein `?eintrag=` wählt die
  Richtung aus der Kennung (`sprungRichtung`); kein `resetQueries`, das räumte das Lagebild ohne
  Netz. Nach einem eigenen Eintrag aus tiefem Fenster ersetzt die Seite das Fenster durch die
  neueste Seite (`zumKopf` aus `components/listenFenster.ts`) und rollt ans Ende. Wer die Liste ohne Versand invalidiert, lädt das ganze Fenster neu und bricht ein
  laufendes Nachladen ab (`offline/useEtbErfassung.ts`).
- **Gemerktes Rendern** (LFH-947): `eintraege`, `chronologie`, Zufluss und Gruppen sind
  `useMemo`, die Zeile (`EtbZeitachsenZeile`) und `components/Markdown` sind `memo`, Handler
  laufen über eine Ref, die Gruppe wird über Stunde und Vorkommen geschlüsselt (nie über die
  erste Zeile). Ein neuer Eintrag parst nur seinen Text (`etb/EtbZeitachse.render.test.tsx`).
  Jede Stundengruppe trägt `.etb-stundengruppe` (`content-visibility: auto`, `index.css`).
- Jede Zeile trägt `data-lfh="datensicht-karte"` und die Zeilenklasse (`scrolleZurZeile`,
  `?eintrag=`). Ein neuer `KARTEN_EIGENBAU` wird gegen den Plan-Modus begründet (Titel, Status,
  ≤ 3 Sekundärfelder, eine Primäraktion, optional Menü `weitere`) und setzt Marke/Klasse selbst.
- **Kontextmenü an der Zeile** (LLH-1597, Spec `datensatz-aktionsmenue`, Herleitung
  `openspec/changes/archive/2026-11-09-j161rpsm-kontextmenue-etb/design.md`): ⋮, Knöpfe der abgelehnten Zeile und
  Kontextmenü lesen EINE Liste (`etb/zeilenAktionen.ts`, `zeilenAktionen` + `fuehreZeilenWahlAus`);
  ein Hook und ein `KontextMenue` je Zeitachse, die gemerkte Zeile bekommt nur die stabile Fabrik.
  Vorgemerkte Zeilen, Bündelzeilen und Zeilen ohne Handlungen tragen keine Handler (Browsermenü).
  Das Menü steht in der Wurzel der Zeitachse und friert sie beim Öffnen ein. Im ETB kein langer
  Druck (`langerDruck: false`, Entscheidung Ruben 09.11.2026: Text am Tablet markierbar). Die
  Felder der Erfassung behalten das Browsermenü.
- **Spaltenzeile** (Change `kwc2yszv-etb-neuentwurf`, design.md D1, Spec
  `etb-zeitachse-darstellung`): in kompakter Dichte ab `lg` steht eine Zeile in festen Spalten
  Zeit · Nr. · Typ · Von → An · Inhalt · Vermerk · ⋮ (`etb/EtbSpaltenzeile.tsx`). Spaltenkopf
  (`EtbSpaltenkopf`) und Zeile lesen dieselben Spuren (`ETB_SPALTEN_RASTER`, `etb/etbSpalten.ts`),
  nie gemessen; Von → An und Vermerk hängen an der Breite der Zeitachse (Container
  `etb-zeitachse`, `etb/etbSpaltenzeile.css`: ab 1100 px 210 und 124 px, darunter 13 % und 11 %).
  Komfortabel, Handschuh und kompakt unter `lg` behalten `Zeitachseneintrag` (elf andere Nutzer,
  für das ETB nicht umbauen); unter `md` gilt in jeder Dichte `etb/EtbHandschirmzeile.tsx`
  (Kopfzeile, darunter der Text in voller Breite, Vermerke darunter). Die Form wählt nur
  `etbZeilenform`.
  - Von → An in Textschrift ≥ 13 px, Meldeweg gedämpft dahinter, zu lang mit Auslassung und dem
    vollen Text als Titel; gleiche Seiten als „Vermerk <Stelle>“ (`vonAnAnzeige`, auch im
    `Zeitachseneintrag`). Kein Text einer Zeile unter 12 px.
  - Der Verfasser hat keine Spalte: Titel der Zeile und Zeilenmenü. Verweise und Marken kommen aus
    EINER Liste (`etb/vermerke.ts`) für Spalte, Handschirm-Zeile, Menü und Titel; die Spalte endet
    bei Überlauf mit „+n“, das sie unter dem Text aufklappt (`EtbVermerkSpalte`). ⋮ und
    Kontextmenü zeigen dieselbe Liste (`zeilenMenue`): Handlungen, dann Vermerke (Sprung oder
    Herunterladen, Marken gesperrt), dann „Verfasser: …“. Ob eine Zeile ein Kontextmenü trägt,
    entscheiden nur die Handlungen. „SOFORT“ fehlt: ein Eintrag trägt keine Priorität.
  - Lange Einträge stehen unter der Klemme (`etb/EtbInhalt.tsx`: drei Zeilen, ohne Absatzränder,
    lang ist, was unter ihr herausragt), mit „mehr“/„weniger“; offen bei `?eintrag=` und bei
    einem Treffer der Volltextsuche im Inhalt, im Druck nie (`@media print`).
  - Der Spaltenkopf klebt unter `--etb-kopf-unterkante` (setzt die Seite: Unterkante von
    Rahmen samt Seitenkopf und Filterleiste), ohne sie unter `--lfh-rahmen-oben`.
  - Nachweis: ≤ 36 px und ≥ 14 Einträge zwischen Filter- und Erfassungsleiste bei 1440 × 900
    (`e2e/etb-zeilenhoehe.spec.ts`); ab 1200 px bekommt die Spalte Inhalt ≥ 45 % der
    **Contentbreite** und ist die breiteste Spalte, bei 390 px nutzt der Text ≥ 330 px
    (`e2e/etb-chronologie.spec.ts`).
- **ETB-Entwürfe schreiben nur über `etb/entwuerfe/entwurfStore.ts`** (LFH-521): ein Neuladen
  bricht offene IndexedDB-Transaktionen ab, deshalb steht jeder Auftrag vor dem ersten `await`
  synchron im Vorlauf (`localStorage`, ein Schlüssel `lifeline-etb-entwuerfe-ausstehend:<id>` je
  Entwurf, nie eine gemeinsame Tabelle — Tabs überschrieben sich; Quittung per `stand`);
  `entwuerfeLaden` trägt nach, jüngere Plattenfassung gewinnt.
  Nachweis `e2e/etb-entwurf-tabs.spec.ts`: ausstehend beim Reload und gespeichert getrennt.
- **Zustand am Entwurf wird für sich geschrieben** (`patchZustand`, `ZUSTANDSFELDER` in
  `entwurfModell.ts`): `beiseite`, `datei_namen`, `hochgeladen` ändern in einer Transaktion nur sich an
  der Fassung auf der Platte. Der Wortlaut dort kann aus einem anderen Fenster jünger sein, und ein dort
  gesendeter Entwurf entsteht nicht neu. Umgekehrt lässt `entwurfSpeichern` den Zustand auf der Platte
  stehen. Eigener Vorlauf `lifeline-etb-entwuerfe-zustand:<id>`. Tippen zwei Fenster am selben Entwurf,
  gilt weiter die letzte Fassung.
- **Entfernt wird nur die Fassung, die jemand sah** (`entwurfEntfernen(gesehen)`; `fassung` wechselt
  zufällig mit jeder Änderung an Wortlaut und Angaben, verglichen wird sie mit `geaendert_at` und den
  Dateinamen). Steht auf der Platte oder im Vorlauf eine andere, aus einem zweiten Fenster, bleibt sie
  und erscheint wieder; war die gesehene gesendet, in derselben Transaktion mit neuer id und
  `schon_im_etb`. Im Zweifel ein Entwurf zu viel. Eigener Vorlauf `lifeline-etb-entwuerfe-entfernt:<id>`,
  nachgetragen nach den Fassungen. Nachweis mit zwei Fenstern: `e2e/lebenslinie-schreibzeile.spec.ts`.
- **Der Entwurf ist ein Vertrag mit älteren Versionen:** nur optionale Felder dazu, die Version der
  IndexedDB bleibt; ohne sie verhält er sich wie zuvor. `berichtigt` und `beiseite` kennt nur die
  Schreibzeile (`lebenslinie/AGENTS.md`). Die Reiter zeigen eine Berichtigung nicht (`mitBerichtigungen`
  in `useEtbEntwuerfe`): Sie ginge sonst als gewöhnlicher Eintrag hinaus.
- **Was hinausgeht, zeigt und ändert keine Fläche** (`etb/entwuerfe/unterwegs.ts`, je Tab, über Seiten-
  und Einsatzwechsel): ab dem Druck, also schon beim Hochladen, bis zur Ablehnung. Jede Fläche, die
  Entwürfe zeigt oder sendet, meldet es dort und fragt dort nach.
- **Eine Antwort, die nach dem Abhängen kommt, ordnet nur den gesendeten Entwurf:** Sie wählt keinen
  aktiven und schließt keinen anderen, denn daran schreibt inzwischen eine andere Fläche. Nach dem
  Abmelden schreibt sie nichts mehr (`countRaeumungen`).
- **Nach dem Absenden ruht das Senden kurz, in allen Flächen gemeinsam** (`sendeRiegel` in
  `unterwegs.ts`): Dort steht schon der nächste Entwurf, und der zweite Druck eines Doppeldrucks trüge
  ihn halb fertig ein. Tippen gibt es sofort frei.
- **Dateien eines Entwurfs ändern nur über `change`** (`useEntwurfsDateien.ts`) und stehen danach am
  Entwurf (`toZustand`): alle Namen, von den hochgeladenen auch die Nummer, gesichert, bevor der Eintrag
  hinausgeht. Nach einem Neuladen geht er mit denselben Nummern hinaus, nur so erkennt der Server die
  Wiederholung. Lehnt er sie ab (400/422) oder hängen sie schon am anderen Eintrag (409, nächster
  Punkt), verfallen sie, und die Datei fehlt. Mit einer fehlenden Datei sendet keine Fläche; „Datei
  wählen“ und „Weglassen“ stehen daneben, im schmalen ETB neben einem anderen Grund erst mit dem
  nächsten Druck (halbe Fensterhöhe).
- **Steht aus dem Entwurf schon ein anderer Eintrag im ETB** (409, `kennungKonflikt.ts`; der Text des
  Servers ist der Vertrag), bekommt er eine neue id und das Feld `schon_im_etb`: Beide Flächen sagen es,
  die Taste heißt „Trotzdem …“ und legt einen zweiten an, nie mit dem zweiten Klick eines Doppelklicks.
- **Nach dem Absenden geht es gleich im nächsten Entwurf weiter** (LLH-2685, wie die
  Schreibzeile, `lebenslinie/AGENTS.md`): `EtbEntwurfsTabs` öffnet beim Übergeben an den Server
  einen anderen offenen oder einen neuen Entwurf (Übernahme und Typ schon jetzt), der gesendete
  bleibt ohne Reiter im Speicher (`abgegeben`), bis die Antwort da ist (unter einer offenen Dateiwahl
  kehrt er nicht von selbst zurück). Gesendet wird in Reihe
  (`kette`), doppelt nie (client_id = Entwurfs-id). Abgelehnt kehrt er zurück, solange der
  offene nichts Eigenes trägt (`nichtsEigenes`), sonst steht er als Reiter mit Warnzeichen
  daneben. Während eines Uploads bleibt die Erfassung gesperrt (`readOnly={sendet}`).
- **Die Dateiwahl gehört dem Entwurf, der beim Druck offen war** (`openDateiwahl`, `dateiwahl.ts`, mit
  eigenem Eingabefeld außerhalb der Fläche). Ist er beim Eintreffen der Dateien schon hinaus oder weg,
  sagt die Seite „… nicht angehängt“.
- **ETB-Entwürfe gehören der Person, die sie schreibt** (LFH-767): `benutzer_id` am Entwurf,
  gelesen nur über den Index `by-benutzer-einsatz`, Aktiv-Merker `aktivSchluessel(benutzer,
einsatz)`. Abmelden und die Anmeldung eines anderen löschen sie, ein Sitzungsende (401) nicht
  — ein Entwurf ist das Einzige, was der Server nicht wieder liefert. Ohne angemeldeten Besitzer
  höchstens 24 h ab der letzten Änderung. Ein Entwurf trägt die Speicherkennung der Instanz
  (`instanz`, LLH-2205): mit anderer Kennung ist er fremd, ohne Kennung übernimmt ihn sein
  Benutzer bei der nächsten online bestätigten Prüfung; Speichern überschreibt eine vorhandene
  Kennung nie (`offline/AGENTS.md`, „Instanzbindung“). Regel und Weg hinaus: `offline/AGENTS.md`,
  „Gerätedaten“; Nachweis `auth/geraetRaeumung.integration.test.tsx`,
  `e2e/geraet-raeumung.spec.ts`.
- **Leere Entwürfe räumt `entwuerfeLaden`** (LFH-941, D8): eigene Entwürfe ohne Inhalt, keine
  Berichtigung und ohne gemerkte Datei, die
  länger als 24 h unverändert sind, über alle Einsätze, mit Vorlauf-Disziplin; danach jeder
  eigene Aktiv-Merker eines Einsatzes ohne Entwurf. Entwürfe mit Inhalt bleiben unabhängig vom
  Alter (Entscheidung Ruben, 06.10.2026: keine Frist für ungesendeten Text). Herleitung:
  `openspec/changes/archive/2026-10-06-lfh-939-941-offline-speicher-begrenzen/design.md`.
- **Von und An sind Pflicht für jeden neuen Eintrag** (LFH-894, Spec `etb-absender-empfaenger`):
  der Server lehnt einen Eintrag ohne eine Seite mit 400 ab (`routes/etb.rs::erfassen`), der
  Client sendet ihn gar nicht erst (`fehlendeSeiten`, vor Upload und Warteschlange). Bestehende
  Einträge bleiben, Entwürfe dürfen unvollständig sein. Systemeinträge (`etb::repo::einfuegen`)
  tragen für eine fehlende Seite die feste Kennung `etb::SYSTEM_RUFNAME` („System“).
- **Standard-Rufname je Person** im Präferenz-Fach (`etb_standard_rufname`, JSON `{von, an}`,
  `etb/standardRufname.ts`, `etb/useStandardRufname.ts`); er ist die „eigene Stelle“. Er lebt
  **nie im Entwurf**: `metadaten` hält nur Ausdrückliches, `wirksameMetadaten(metadaten, standard,
typ)` setzt die **Vorgabe nach Typ** erst beim Anzeigen und Absenden ein (Change
  `kwc2yszv-etb-neuentwurf`, D3; Spec `etb-absender-empfaenger`, „Vorbelegung neuer Einträge“):
  Meldung An, Anordnung Von, Entscheidung und Lage beide; eine Berichtigung trägt Von, An und
  Meldeweg des berichtigten Eintrags ausdrücklich und fällt für eine fehlende Seite auf die eigene
  Stelle zurück. Ein Typwechsel ändert deshalb nur die Vorgabe. Ein Feld, das die Vorgabe zeigt,
  trägt `data-vorgabe` und den Titel „Vorgabe: eigene Stelle“; wer es unverändert verlässt, setzt
  nichts. `@` (bei Anordnung An, sonst Von), `/von`, `/an` überschreiben sie für den einen Eintrag. Ohne Standard fragt
  die Erfassung inline (`etb/RufnameAbfrage.tsx`, kein Modal), erst wenn das Fach gelesen ist;
  in der Berichtigung wird nicht gefragt.
- **Von/An schlagen über `components/StammdatenFeld.tsx` vor** (LLH-1144, Spec `stammdaten-feld`):
  die Felder Von und An und die Rufname-Abfrage im Modus `nurText` mit `useFunkrufnamenQuellen`
  (Einsatz, Stammdaten, „Zuletzt verwendet“), **ohne** „In Stammdaten übernehmen“ (Höhenbudget der
  Leiste, LFH-955). Tastatur nach der Spec `stammdaten-feld`; Escape im Feld verwirft nur den
  getippten Text. Das `@`-Menü liest weiter `etb/funkrufnamen.ts` (dieselbe Abbildung).
- **Meldung und Lage gehen in den Meldungseingang** (LLH-1037, Specs `meldungseingang`,
  `etb-schnellerfassung-tastatur`): bei diesen Typen (nicht in der Berichtigung) zeigt
  `Schnellerfassung.tsx` in der Fußzeile den Schalter „Auch in den Meldungseingang“; an legt der
  Server Eintrag und Meldung an (Typ „Lage“ → Art „Lagemeldung“, Typ „Meldung“ → Art „Sonstige“).
  Vorgabe an, außer Von und An sind beide die eigene Stelle (`meldungseingangVorgabe`, Change
  `kwc2yszv-etb-neuentwurf` D4, LLH-1757); die Vorgabe folgt Von und An, solange nicht von Hand
  gesetzt. Die Handwahl lebt im Entwurf als `nur_protokollieren`, dreiwertig gelesen
  (`auchInMeldungseingang`: fehlt = Vorgabe, `true` = aus, `false` = an; kein Versionssprung) und
  springt nach jedem Erfassen auf die Vorgabe zurück, auch mit „Werte behalten“. Er bricht weder
  die Feldbreite (≥ 60 % ab `md`) noch die eingeklappte Handy-Leiste. Ist das Modul Meldungen
  gesperrt (`useSprungSperre`), steht er aus und gesperrt mit dem Grund
  `MODUL_MELDUNGEN_GESPERRT`. Der Client sendet
  `in_meldungseingang` immer ausdrücklich, auch über die Warteschlange
  (`offline/useEtbErfassung.ts` reicht es durch). Eine beim Abspielen abgelehnte Zeile mit
  Kopplung bietet „Nur protokollieren“ an (`EtbZeitachse` → `EtbPage.abgelehntErneutSenden`, mit
  neuer `client_id`, sonst 409). Eine aus dem ETB angelegte Meldung bekommt keinen zweiten
  Eintrag; der Verweis „Meldung #n“ kommt aus `meldung_id`/`meldung_lfd_nr` (LLH-1104).

**Meldungsmodell (LLH-1027, Entscheidung 21.10.2026) — Zielbild, gilt ab dem jeweiligen
Folgeticket; bis dahin gilt das Bestehende**

Das Ticket, das einen Punkt baut, schreibt die Regeln oben und die Specs fort und streicht den
Punkt hier. Begriffe, Datenfluss und Zustände: `docs/design/2026-10-21-meldungsmodell/README.md`;
Entscheidung und Herleitung: `/mnt/project-files/llh-1021/llh-1027/design.md`.

- **Wortlaut:** Die Mehrzahl von „Lage“ bleibt „Lagefeststellungen“; „Lagemeldungen“ ist nur das Modul.
