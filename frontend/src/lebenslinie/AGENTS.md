# Lebenslinie — Regeln

Gilt für `frontend/src/lebenslinie/`, das neue Design System neben dem alten. Maßgeblich ist die
Spec `docs/superpowers/specs/2026-12-23-lebenslinie-design-system-design.md` (Regeln in Abschnitt 4,
aufgelöste Widersprüche in Abschnitt 6). Wo sie der Gestaltungssprache, der UI-Form oder der
Bedien-Leitlinie in `frontend/AGENTS.md` oder einer der in ADR-0196 genannten ADRs widerspricht,
geht hier die Spec vor; alles andere aus `frontend/AGENTS.md` gilt weiter.

- **Wurzel `ll`:** Eine Fläche trägt `class="ll"`, `data-licht="tag|daemmerung|nacht"` und
  `data-hand="maus|hand|handschuh"` am selben Element. Einen Vorgabewert gibt es nicht. Was außerhalb
  der Wurzel in den Baum kommt (Portal), braucht alle drei selbst.
- **Der Outlet alter Seiten liegt nicht innerhalb von `.ll`:** `.ll` vererbt Farbe und Schrift, und
  eine alte Seite darin sähe anders aus als heute (ADR-0196). Der Rahmen setzt die Wurzel an seine
  eigenen Teile und an neue Seiten.
- **Gewählt wird außerhalb:** `einsatz/EinsatzRahmenWahl.tsx` nimmt den neuen Rahmen, wenn der
  Schalter am Konto an ist und der Einsatz eine Übung; Geräte bleiben beim alten. Die Wahl gilt je
  Benutzer und Einsatz bis zum nächsten Laden der Seite, sonst ginge beim Umschalten ein angefangener
  Text verloren. „Echt“ gilt sofort aus jedem vorgehaltenen Stand (Einsatzliste, Lagebild), „Übung“
  erst aus der Antwort des Servers: Die Art lässt sich ändern, und ein echter Einsatz soll aus einem
  alten Stand nicht in den neuen Rahmen geraten. Antwortet der Server nicht (ohne Netz angehalten,
  erster Fehlversuch mit `istVerbindungsfehler`, oder der Abruf hängt 3 s), gilt die Übung aus dem
  vorgehaltenen Einsatz; ist er inzwischen echt, steht er bis zum nächsten Laden im neuen Rahmen
  (so festgelegt am 24.12.2026). Eine Ablehnung (403, 404, 500) entscheidet nichts. Der
  Ordner kommt nur per `import()` herein, nie ins Startbündel, auch nicht über CSS oder die Schrift
  (Wächter `startbuendel.guard.test.ts`); lädt er nicht oder länger als 10 s, übernimmt für diesen
  Seitenaufruf der alte Rahmen.
- **Ein Kern für beide Rahmen:** Live-Strom, Titel, Zähler und Wächter kommen aus
  `einsatz/useEinsatzRahmen.ts` und `einsatz/EinsatzInhalt.tsx`, je Rahmen genau einmal gerufen.
- **Eine Quelle:** Farben, Schriftstufen und Maße stehen nur in `grund.css`. Ein neuer Farbwert
  gehört in alle drei Lichter, und seine Paarung aus Schrift und Grund in die Tabelle von
  `kontrast.test.ts`.
- **Keine Regel für Kindelemente in `grund.css`:** Alte Teile im neuen Rahmen (Suche, Benutzermenü)
  behalten ihre Größen. Ein Zurücksetzen (`box-sizing`, Schrift in Tasten) steht im CSS des Bausteins.
- **CSS eines Bausteins** liegt neben ihm, Klassen mit dem Präfix `ll-`, ohne eigene Farbe und ohne
  Schriftgröße in px: Farbe über `var(--ll-*)`, Schrift über `var(--ll-t1)` bis `var(--ll-t5)`,
  Kennungen in `var(--ll-schrift-kennung)`.
- **Ein Icon des Satzes trifft CSS über `.lfh-icon`** (`> .lfh-icon`, für Größe und Farbe
  `> .lfh-icon svg`), nie als `> svg`: Es liegt in einer Hülle, und die Regel griffe still nicht
  (Wächter `iconHuelle.guard.test.ts`; ein `<svg>`, das der Baustein selbst zeichnet, steht dort je
  Regel).
- **Ziele haben echte Höhe:** `min-height: var(--ll-ziel)` am bedienbaren Element selbst, nie eine
  überlagerte Fläche (`::after`); sie finge den Druck auf die Nachbarn ab. Zwei Ausnahmen:
  - `Verweis` (und `Zahl` mit Ziel) an der Maus: Er bleibt Text in der Zeile ohne 36er Ziel, weil er
    dort im Satz und in dichten Zeilen steht und der Zeiger genau trifft.
  - Auf der Tafel ist der ganze Block oder Kopf das Ziel, wenn er **genau eine Taste** trägt: Ihr
    `::after` füllt ihn (`Tafel.css`, `EinheitBlock.css`). Eine zweite Taste darin hebt die Fläche
    auf (`:not(:has(.ll-rueckweg))`), dann trägt die erste selbst `min-height: var(--ll-ziel)`.
- **Nur an der Maus stößt aneinander, was zusammengehört** (Regel 7): Punkte einer Liste oder eines
  Menüs, Bereiche, Module, Alarme und Eingänge, die Möglichkeiten einer `Wahl` oder `Fragenleiste`.
  Zwei gerahmte Tasten halten auch dort 8 px. Mit Finger und Handschuh stehen `var(--ll-a)` dazwischen
  (10 und 16 px, Regel 23), auch neben alten Teilen (Suche, Benutzermenü). Ausgenommen ist nur:
  - Übereinander liegende Streifen des Rahmens (Kopf, Alarmzeile und am Handy die Ortszeile oder an
    ihrer Stelle der Kopf der offenen Akte;
    Zeitlinie, Schreibzeile oder „Eintragen“ und Bereiche) stoßen immer an, sonst nähme Festes mehr als
    ein Viertel. Die weichende Ortszeile liegt nur an den Zielen des Kopfs an oder darunter; klebt
    sonst etwas über ihr, meldet es der Kern. Was mitrollt oder in sich rollt, hält den Abstand zu ihnen selbst: die Ortszeile an
    Tablet und Rechner oben, der Fuß einer `Akte` unten.
  - Im Kopf steht der Abstand in `--ll-kopf-luecke` (`Kopf.css`); er ist kleiner, wo sonst der Name
    oder die Marken verschwänden: unter 390 px und mit Handschuh zwischen 1366 und 1440 px. Neben Suche
    und Benutzermenü (`--ll-kopf-luecke-alt`) fehlt er unter 1600 px mit Finger und Handschuh auch, wo
    am niedrigen Rechner „Eintragen“ im Kopf steht, zwischen Suche und „Eintragen“ mit Handschuh immer.
- **Jede neue Seite misst `messeSeite`** (`e2e/lebenslinie-kern.ts`, Aufruf in `e2e/AGENTS.md`), dazu
  `messeStand` mit offener Akte. Es misst nur, was in `.ll` steht. Eine neue Ausnahme von Regel 7 oder
  25 steht hier mit Grund und im Kern, nie nur dort.
- **„Umstände“ hat keinen eigenen Speicher:** Licht, Hand und Helligkeit kommen nur aus
  `rahmen/useUmstaende.ts`, das Darstellung, Dichte und Helligkeit des `ThemeModeProvider` übersetzt;
  altes und neues Menü zeigen so dasselbe. Ein Druck auf das Gewählte schreibt auch, denn die Hand
  kann vom Zeiger kommen und der Speicher in einem anderen Tab gewechselt haben. Neu ist allein
  `lifeline-hub.nacht`: Sie gilt nur neben dem Theme `dark`, und jede Wahl im alten Menü macht sie aus.
- **Auf einer alten Seite höchstens Dämmerung:** `data-licht` des Rahmens kommt aus `lichtImRahmen`.
- **Ein offener Alarm hält die Helligkeit über `useWarnsperre`** (Boden in `theme/helligkeit.ts`),
  nie über die gespeicherte Wahl.
- **Das Blatt „Umstände“ steht immer in der Hand `handschuh`** und neben der Wurzel des Kopfs, nicht
  darin: Unter `[data-hand='maus']` rückten seine Möglichkeiten zusammen. Seinen Knopf bekommt es als
  `knopf`: Esc daran schließt es, und Tab aus beiden hinaus auch (`rahmen/useBlattTasten.ts`).
- **Eine neue Seite meldet sich mit `useSeite` an** (`rahmen/SeiteContext.ts`): Titel, Haupttaste,
  eigene Punkte unter „Mehr“ und ihre Form aus der Spec. Ohne Anmeldung gilt eine Seite als alt: Sie
  bringt Titel und Tasten selbst mit, die Ortszeile zeigt nur die Module. Auch das Gerippe einer
  neuen Seite meldet sich an, sonst fiele das Licht beim Laden von Nacht auf Dämmerung.
- **Eine neue Seite ist ein `Seite`** (`bausteine/Seite.tsx`): Es ruft `useSeite`, trägt die Wurzel
  `ll` und stellt den einen Platz neben dem Inhalt (Regel 19). Gerippe und Rückfall eines `Suspense`
  sind auch ein `Seite` mit denselben Angaben und dem Gerippe als `inhalt`.
- **Neu oder alt entscheidet die Adresse, nicht das Modul:** Ein Modul in `NEUE_MODULE` kann alte
  Ansichten behalten (`isNeueSeite` in `rahmen/navigation.ts`). Welche Seite eine Route zeigt, wählt
  eine Weiche außerhalb des Ordners (`pages/KraefteWeiche.tsx`) nach dem Rahmen, der wirklich steht
  (`NeuerRahmenContext` in `einsatz/neuerRahmen.ts`), nie nach dem Schalter: Der Rahmen bleibt bis zum
  nächsten Laden, eine Seite des anderen darin fände ihren Platz nicht. Das Gerippe einer neuen Seite
  kommt aus demselben Context, denn es braucht den Ordner. Was unter „Mehr“ keine Daten braucht, steht
  schon am Gerippe; käme „Mehr“ nach, rückte die Seite.
- **Die Kräftetafel** (`kraefte/`) steht an `/kraefteuebersicht` und, mit offener Akte, an
  `/einheiten/<id>`. Alt bleiben Personen, Verlauf und der Link „Einheit aus Vorlage“. Ein alter Link in die
  Einheit (`reiter`, `feld`, `mittel`) öffnet den Teil ihrer Akte und stellt den Fokus dorthin
  (`useAkteSprung.ts`); er gilt einmal und geht danach aus der Adresse.
  - **Unbekannt ist nie 0 oder „ohne“:** Was lädt, ist „—“; was fehlt, nennt den Grund („Fahrzeuge:
    keine Freigabe“). Eine Frage, deren Daten fehlen, dämpft nichts. Neben „vor Ort“ steht, wie viele
    keine Angabe haben; wo keine Rückmeldung erwartet wird, steht das da.
  - **Rot steht nur, was fällig ist.** Gedämpft wird mit der Farbe `neben`, nie mit Deckkraft.
  - **Ab acht Einheiten je Spalte sind die Blöcke kurz**; was zu tun gibt (`hasHandlungsbedarf`), steht
    immer ganz da, auch am Handy: alles, was die alte Seite rot oder gelb zeigte. Namen der Besatzung
    stehen nur in der Akte und an einem Treffer der Suche.
  - **Die Tafel steht im ersten Bild:** Ihre Oberkante liegt bei 1440×900 mit der Maus höchstens bei
    360 px, bei 1280×800 mit Handschuh bei 540 px (e2e). Darum bekommt über ihr nichts eine eigene
    Zeile, was in einer anderen Platz hat: „N weitere“ steht bei der Überschrift „Offen“ oder bei der
    einen Taste, die Zahlen rechts daneben, die Suche neben den Fragen. Kommt im Kopf etwas dazu
    („Zeigt 1 von 11“, „Änderungen übernehmen“), weichen die Zahlen, wo es eng ist auch „Alle
    zeigen“, nie die Tafel. „Änderungen übernehmen“ ist immer zu sehen und zu treffen.
  - **Am Handy** (Container unter 560 px) stehen im ersten Bild von 390×844 mit der Hand, was zu tun
    ist, und mindestens vier Einheiten oder Abschnittsköpfe (e2e). Dafür gilt dort:
    - **Zuklappen spart Platz, es verschweigt nie etwas:** Was an einem Block zu tun ist, steht mit
      derselben Stufe am Kopf seines Abschnitts. Kopf und Vorgabe lesen es aus einer Quelle
      (`offenJeSpalte`: die Zeilen oben und `blockStaende`); was ein Block neu zeigt, kommt dorthin.
    - **Abschnitte sind Klappen** (`klappen.ts`, `useKlappen.ts`): Offen steht zuerst, wo etwas fällig
      ist, sonst der erste belegte; einmal bestimmt, danach öffnet nur ein Griff: die Klappe selbst, ein
      Link, „Ansehen“, eine Akte oder die Suche (die ihren Abschnitt wieder schließt, wenn sie weiterzieht).
      Stand die Tafel schon, ehe alles geladen war, gilt die Vorgabe einmal neu, solange niemand rollte
      oder klappte. Eine Frage und fremde Änderungen klappen nichts auf. Der Kopf nennt darum auch zu,
      wie viele darin sind, was offen ist, bei gestellter Frage daneben, wie viele passen („0 passen“),
      und zu, wie viele die Suche fand; er bleibt gleich hoch, außer Frage und Suche gelten
      zugleich. Wer zu einem Block führt, öffnet erst seinen Abschnitt (`openZiel`).
    - **Eine Einheit hat zwei Zeilen:** Name und Stärke, darunter Stand und „fällig 1545“ (`kurz` in
      `kraefteText.ts`). Eine weitere bekommt nur, was zu tun ist oder abweicht („1 Fahrzeug auf
      Anfahrt“ bricht um). Der ganze Block ist das
      Ziel, mit Handschuh in jeder Breite: Um den Namen allein stünden sonst 50 px Luft.
    - **Suche und „Filter“ teilen sich eine Reihe;** wer sucht, liest dort das Ergebnis. Die
      gestellte Frage steht darunter. Das Wort „Fragen“ steht nicht in der Oberfläche.
    - Was zu tun ist, steht am Handy, auch quer, und mit Handschuh in einer Zeile, der Rest hinter
      „3 weitere“.
  - **Eine hängende oder gescheiterte Abfrage verbirgt nie die Tafel** (`useTafelSteht`): Sie wartet
    höchstens zwei Sekunden auf das, was neben den Einheiten lädt, die Akte mit ihr. Danach sagt nur die Stelle „lädt“,
    die es betrifft, und Offenes hält den Platz des Gerippes; er schließt sich erst, wenn alles da und
    nichts offen ist. Fehlen die Einheiten selbst, auch beim Neuladen nach einem Fehler, steht das
    Gerippe. „Noch einmal laden“ einer anderen Liste rückt nichts: Ihre Zeile bleibt mit „lädt“ und
    „geladen“ stehen.
  - **Die Zeilen oben und die Fragen zählen dasselbe:** wer passt, kommt aus `werteFragen`
    (`kraefte/tafel/fragen.ts`), nie neu gerechnet. Die Zahl einer Frage sind die passenden Blöcke der
    Tafel (`buildFrageStaende`), nicht Mittel oder Restmengen; die stehen im Text der Zeile („2 Fahrzeuge
    ausgefallen“). Fehlt eine Liste, aus der die Antwort kommt, ist die Frage gesperrt statt 0, und eine
    Zahl daneben heißt „mind. 2“. `!` und Rot trägt nur, was jetzt fällig ist;
    Erwartetes steht ruhig darunter, bis seine Zeit verstrichen ist (`zuerstZeilen.ts`).
  - **Eine Frage dämpft, sie filtert nicht:** Kein Block ändert Platz oder Höhe. Was passt, bekommt die
    Fläche des Spaltenkopfs (`hoch`); der Rahmen gehört der Suche, das Blau (`wahl`) dem Gewählten.
    Am Handy klappt sie einmal auf, wo etwas passt, und zu, wo „0 passen“ steht; der Abschnitt der
    gewählten Einheit bleibt offen. „Alle zeigen“ stellt die Klappen wieder wie vor der Frage
    (`useKlappen`, LLH-2708).
    Was in einer zugeklappten Untereinheit passt, steht als Zahl da („1 passt“). „ohne Auftrag“ gibt es
    nur hier, nicht auf der alten Seite (`useFrageAdresse({ ohneAuftrag: true })`).
  - **Die Suche rahmt und springt, sie blendet nichts aus** und steht nicht in der Adresse
    (`useTafelSuche`). Nur sie klappt Untereinheiten auf. `Strg+F` bleibt dem Browser.
  - **Rückmeldung und Eintreffen sind Formulare im Platz** (`?rueckmeldung=<Einheit>`,
    `?eintreffen=<Nachforderung>`). Zurücknehmen lässt sich beides nicht, darum steht über der Taste,
    was daraus wird (`folge.ts`), am Eintreffen mit `ENDGUELTIG`; ein ETB-Eintrag wird nur zugesagt, wenn
    die Einstellung bekannt ist. Der Wortlaut ist mit „Lage unverändert“ vorbelegt (LLH-2705); `vorschlag`
    am `Feld` wählt ihn beim Hineingehen aus, damit Tippen ihn ersetzt. Unverändert ist er kein Entwurf.
    Beide sind beim Öffnen sendebereit: 400 ms lang tragen sie nichts ein (`isEbenGeoeffnet` aus
    `useFormular`), sonst sendet ein Doppeltipp auf die Taste, die sie öffnet, ungelesen.
    Ohne Netz wird die Rückmeldung vorgemerkt; was sonst schreibt, ist auf der Seite gesperrt, mit Grund an
    jeder Taste, auch unter „Mehr“.
  - **Bilden hat eine Fläche** (`EinheitBilden.tsx`, `?bilden=neu|vorlage|unter-<Einheit>`), mit und ohne
    Vorlage; gerechnet wird in `bildenKern.ts` und `einheit/ausVorlageKern.ts`. Nötig ist nur der Name,
    vorgewählt nur „Kommt mit“, nie eine Person und nie, wer woanders eingesetzt ist. Die Haupttaste nennt,
    was entsteht, und wer als Besatzung mitkommt, zählt mit. Was inzwischen vergeben ist, fällt aus der
    Wahl und wird genannt, nie still weggelassen oder mitgenommen.
    Der Server nimmt eine zweite Einheit gleichen Namens an und kennt keine `client_id`. Darum hält der
    Rahmen eine Bildung ohne Antwort (`useBilden.ts`), auch über Schließen und Seitenwechsel. Steht danach
    eine Einheit dieses Namens da, die vorher nicht da war, bietet das Formular sie an und sendet nicht;
    sonst liest es vor jedem weiteren Senden frisch nach, und ohne neuen Stand sendet es nicht. „Ist eine
    andere“ nimmt nur diese eine aus: Die eigene kann noch kommen, der Vorbehalt bleibt. Sind die
    Einheiten noch nie geladen, ist Bilden gesperrt, denn dann wüsste niemand, welche „vorher nicht da
    war“. Es läuft eine Bildung zur Zeit im Einsatz, gleich an welcher Adresse das Formular steht. Der
    Hinweis bekommt den Fokus: Er steht oben, gedrückt wird unten.
    Wer umhängt, schickt immer mit, bei welcher Einheit und auf welchem Fahrzeug die Kraft dastand, auch
    „bei keiner“ (`null`): Gehört sie inzwischen jemandem, lehnt der Server ab, statt sie ihm zu nehmen.
    Die Auswahl der Vorlage klappt mit der Wahl zu und behält den Fokus, damit Name und „Kommt mit“
    ohne langes Rollen dastehen; was die Vorlage festlegt (Typ, Unterstellt), steht deshalb ganz unten. Eine Ablehnung öffnet die Klappe ihrer Zeile (`Klappe`, `stelle`).
  - **Verschieben hat einen Weg** (`useVerschieben.ts` über `kraefte/tafel/useUmgliedern`), ob aus der Liste
    der Akte, mit einem Tipp auf der Tafel oder gezogen; was wohin geht und warum nicht, sagt nur
    `verschiebeZiele.ts`. Während der Zielwahl steht die Liste im Platz der Akte, daneben sind alle Köpfe
    und Einheiten Ziele; Pfeile bewegen nur den Fokus. Geschickt wird der Platz, den die Person sah
    (gehaltener Stand), damit ein fremder Umzug fragt statt überschrieben zu werden. Gesperrt ist je
    Einheit, nie die ganze Tafel, und ein Schritt räumt nur Frage und Ablehnung der eigenen Einheit. Auch
    ein gesperrtes Ziel nimmt den Zug an und tut nichts; sonst fiele er auf die Spalte darunter. Solange
    an ihr ein Schritt läuft, lässt sich eine Einheit nicht ziehen, und eine offene Zielwahl nimmt nichts
    an.
  - **Der Stand gehört dem Fahrzeug**; einen eigenen hat nur eine Einheit ohne Fahrzeuge
    (`FahrzeugStatus.tsx`). Er gilt mit dem Antippen und schickt bei beiden den gesehenen Stand
    (`erwartet`). „außer Dienst“ steht am Einsatzfahrzeug (`ausser_dienst`): Den Bestand dürfen viele
    nicht lesen.
  - **Jeder Schreibweg der Akte sendet über `senden`** (`useFormular.ts`), mit einem `vorgang` je Sache:
    Ist die Akte oder die Seite schon zu, steht die Ablehnung im Rahmen.
  - **Was sich zurücknehmen lässt, geht über `useRueckwege`**: Quittung und eine Zeile am Eintrag, zehn
    Minuten, nur für die Person, die es tat. Die Akte zeigt sie zuoberst, denn die Quittung wird bei
    offener Akte oft nur angesagt. Den Beleg nennt der Server einmal: Nach einem Neuladen ist er weg.
    Was offen ist (Rückwege, Hinweise, ungewisse Ausgaben), hält der Rahmen (`SchritteProvider`), die
    Seite liest es mit `useSchritte` und legt nichts daneben an: Es übersteht den Wechsel der Seite, auch
    wenn die Antwort erst danach kommt oder ausbleibt, und endet mit dem Verlassen des Einsatzes,
    Abmeldung und Neuladen.
    **Es gibt ihn nur, wo ein einziger Aufruf den ganzen Stand davor herstellt.** Sonst steht vor dem
    Schritt „Lässt sich nicht zurücknehmen.“ (`ENDGUELTIG`, `isFahrzeugEndgueltig` und
    `isPersonEndgueltig` in `zuordnen.ts`), danach nur die Quittung; ein halbes Zurücknehmen gibt es
    nicht. `gilt` hängt an allem, was die Rücknahme mitbewegt (Platz, Besatzung, Führung, Raum): Steht es
    weder jetzt noch auf der Tafel so da, geht der Rückweg samt Quittung, ohne neue Meldung. Ein Schritt
    ohne Rückweg quittiert mit `end` am selben Eintrag und nimmt den Rückweg davor mit: „Zurücknehmen“
    gehört immer zum letzten Schritt. Die Quittung nennt den Ort, den der Server meldet.
    **Einen Rückweg gibt es nur für das Eigene.** Sagt der Server auch Ja, wenn jemand schneller war,
    zählen Person und Zeit aus seiner Antwort (`liste/gesetzt.ts`); nennt sie beides nicht, sieht der
    Schritt vorher frisch nach. War jemand schneller, steht „inzwischen …“ da, mit `end`.
    Ausnahme ist „Ich übernehme das“ an einer Meldung (`useMeldungSchritte.ts`): Erst geht die Übernahme
    zurück, dann der Status; blieb der, sagt es die Quittung.
  - **Ohne Antwort heißt es „ungewiss“**, nie „ausgegeben“, „zurückgenommen“ oder „nicht …“
    (`OhneAntwort`), dazu der Stand, den der Server danach meldet; aus Zahlen folgert die Seite nichts. Ein
    Zurücknehmen gilt nur dann als gelungen, wenn der erste danach geladene Stand `davor` zeigt; bei Mengen
    gibt es kein `davor`. Kann der Server dabei etwas auslassen, sagt `ohneAntwort`, was offenbleibt. Was
    er ausließ oder offenblieb (`Vorbehalt`), steht in der Akte und bei geschlossener Akte am Block, bis es
    jemand schließt oder die Einheit wieder entlassen wird; während einer Zielwahl dort nur als Text, denn
    der Block ist dann das Ziel. „Ungewiss, ob zurückgenommen“ steht am Eintrag, gleich wo jemand drückte.
    Als neu geladen zählt nur ein Abruf, der nach dem Scheitern begann (`useReload(…)(true)`), und von
    wann ein Stand ist, sagt nur `useServerStand` (`api/serverStand.ts`), nie `dataUpdatedAt`: Das hebt
    auch, was die alte Oberfläche am Gerät setzt.
  - **Schritte an derselben Sache laufen nacheinander**, auch das Zurücknehmen, gleich ob am Eintrag oder
    in der Quittung: Jeder läuft in `track` (`useRueckwege`), und was dort schreibt, ist gesperrt, solange
    `isBelegt` gilt. Sonst nähme, was gelingt, auch eine Ablehnung mit, die erst danach kam. Sachen sind
    der Platz einer Einheit, ihr eigener Stand und jedes Fahrzeug; Entlassen belegt alle der Einheit. Die
    Menge hält der Rahmen (`useHoldQuittung`), also gilt sie weiter, wenn jemand die Seite verlässt und
    zurückkommt; Rückmeldung und Eintreffen belegen darin ihre Adresse, Bilden belegt `bilden`. Scheitert ein Schritt, gilt der
    Rückweg davor weiter. Taste und `run` (`useHandlung`) fragen dieselben `sachen` (`laeuftAn`): Keine
    Taste nimmt einen Druck an, den `run` ablehnte. Dazu gehört auch die Einheit, der ein Schritt jemanden
    nimmt, ebenso am Rückweg (`sachen`).
  - **Schreibt ein zweiter Druck noch einmal, geht dieselbe `client_id` mit**, wo der Server sie kennt
    (Materialausgabe). Ungewisses steht je Posten und Person in `UngewisseAusgaben`. Lehnt der Server
    den zweiten Druck ab (409, 422), ist es entschieden (`isAbgelehnt`). Eine neue Kennung gilt erst nach
    dem Erfolg oder wenn jemand das Feld nach einem neu geladenen Stand wieder öffnet und dort liest, dass
    die Ausgabe ungewiss ist.
  - **Die Sperre endet mit der Antwort des Schreibens**, nie mit dem Nachladen: `void reload()`, und nach
    einem Konflikt liest nur `readFrisch` nach, höchstens zwei Sekunden.
  - **Was gelingt, nimmt die Ablehnung davor mit**, in jeder Akte und im Rahmen, gleich über welchen Weg:
    Jeder Schreibweg und jeder Rückweg nennt mit `betrifft`, um wessen Zustand es geht („person-5“). Das
    ist nicht seine Sperre: Status und Ort eines Postens sind zwei. Verschieben räumt selbst (`clear` aus
    `useVerschieben`). Nach Zurücknehmen geht, was an derselben Sache scheiterte (Stand: `onUeberholt`
    und `ueberholt` der `Angabe`), auch sein eigenes Scheitern davor (`onGelungen`), nach Entlassen alles
    an der Einheit. Andere Einheiten und Fahrzeuge behalten ihre.
  - **Verschwindet das Ding eines offenen Formulars, bleibt das Formular** (`useLetzterStand`): aufgelöst,
    von anderen erledigt oder nicht geladen. Es zeigt den letzten Stand mit allem Getippten, und seine
    Taste ist gesperrt, mit Grund. Jedes neue Formular im Platz nimmt diesen Haken und ruft beim Senden
    `begin()`, sonst verlässt ein unverändert vorbelegtes beim Schließen den Baum samt seiner Sperre.
  - **Die Akte der Einheit ist ihr ganzer Arbeitsplatz** (`EinheitAkte.tsx`), je Teil eine Datei
    `Akte<Teil>.tsx`: erst Lage, Besatzung und Untereinheiten, dann Klappen (Material, Funk und Telefon,
    Zeitachse, Angaben, Weiteres). Ein neuer Teil kommt als eigene Datei dazu. Was sie nicht kann, steht
    in „Weiteres“ als Verweis, nur mit Freigabe des Ziels. Aufgelöst zeigt sie dasselbe ohne Tasten.
  - **Jede Liste der Akte entscheidet für sich** (`Freigaben.test.tsx`): Ohne Freigabe der Fahrzeuge
    lassen sich Personen zuordnen, und umgekehrt. Lädt eine oder scheitert sie, steht die Taste gesperrt
    mit Grund da; kein Teil verschwindet wortlos. Ohne Freigabe Personal steht nirgends ein Name, auch
    nicht am Einheitsführer. Wer ausfiel, nennt die Akte, die Tafel nur die Zahl.
  - **Jeder Schreibweg der Akte durchläuft `checkSchreibweg`** (`akteFaelle.tsx`): genaue Anfrage,
    Ablehnung in der Akte, im Rahmen und nach dem Verlassen, Sperre samt zweitem Druck auf die Taste, die
    sendet (`sendeTaste`), Fokus, ohne Netz, ohne Schreibrecht. Der gesehene Wert geht mit, wo der Server ihn prüft; ein Konflikt nennt den neuen
    Stand, und steht schon da, was die Person wollte, ist es keiner.
  - **Verschwindet mit einem eigenen Schritt die Taste unter dem Fokus**, bekommt ihn ein benanntes Ziel
    im selben Teil (`useKeepFocus`), nie `body`. Was andere ändern, holt ihn nicht.
  - **Der Funkrufname steht nur kurz („83-1“), wenn er eine Ziffernform hat und auf der ganzen Tafel
    einmal vorkommt** (`buildKurznamen`), in der Akte immer ganz.
  - **Fremde Änderungen warten, solange jemand auf der Tafel zielt** oder ein Formular zu ihr offen ist
    (`useZuflussSchleuse`, `halteTafel`), und kommen mit „3 Änderungen übernehmen“. Neue
    erwartete Kräfte warten mit. Gezielt wird nur auf der Tafel selbst: Zeiger und Fokus auf Fragen,
    Suche oder Offenem halten nichts an. Die Suche und „Zeigt 1 von 11“ rechnen auf dem, was dasteht
    (`GezeigteTafel`); wer in der Suche tippt, bekommt dabei den Stand von jetzt. Ein Fokus, der nur zeigt, wo man ist (Spalte der Tafel, eben gekommene Einheit), hält nichts
    an; er trägt `data-fokus-frei` (`focusStelle`).
  - **Was jemand selbst bildet oder als eingetroffen meldet, steht sofort da und im Bild**
    (`useNeueEinheit`): auch wenn die Tafel gerade wartet, samt Klappe und Spalte. Der Fokus geht nur mit,
    wenn er sonst auf `body` läge.
- **Die Akte einer Meldung** (`meldungen/`):
  - **Unten der nächste Schritt** (`naechsterSchritt.ts`): am Handy und mit Handschuh höchstens zwei
    Tasten, sonst drei in einer Reihe. Bei jemand anderem in Arbeit steht „Erledigt“ neben „Von S2
    übernehmen“.
  - **Jede Folge steht einmal**, offen im Inhalt (`MeldungTeile.tsx`): Über „Mehr“ kostete jede einen
    Griff mehr. „Mehr“ nennt nur die Schritte, die unten keinen Platz haben, und fehlt, wenn es keine
    gibt. „Auftrag erteilen“ steht nicht im Inhalt, solange es unten steht.
  - **„In Arbeit“ heißt: jemand hat sie oder den Auftrag daraus** (`isVergeben` in
    `meldungen/meldungKennzahlen.ts`), in Gruppe, Frage, Zahl und Zeichen. Der Auftrag zählt, bis er
    aufgehoben oder gelöst ist; nach dem Vollzug bleibt sie dort, bis jemand „Erledigt“ drückt. An wen er
    ging, kommt aus einer Liste für alle Zeilen (`useAuftragStand`), nur mit Freigabe der Aufträge.
  - **Was daraus wurde**, nennt `Daraus.tsx` mit Verweis, wie sie in der Lage steht `LageAkteTeil.tsx`;
    zurücknehmen lässt sich nur das Verknüpfen und das Lösen eines Auftrags. „Aus der Lage nehmen“ fragt
    und ist endgültig.
  - **Der Server prüft beim Berichtigen und bei „In die Lage“ keinen gesehenen Stand:** Vor jedem
    solchen Schreiben liest `useMeldungFolgen.ts` die Meldung frisch und hält an, wenn dieselbe Angabe
    inzwischen anders ist (`AngabeKonflikt`, `LageKonflikt`, `LageGeaendert`). Neue Schreibwege gehen denselben Weg.
  - **Nach „Auftrag erteilen“ geht der Status nur vorwärts** (`useInArbeit.ts`, gesetzt vom Formular der
    Aufträge): auf `in_bearbeitung`, wenn die Antwort des Servers weder `in_bearbeitung` noch `erledigt`
    nennt. Scheitert das, ist der Auftrag erteilt, und die Ablehnung im Rahmen sagt, was fehlt.
  - **Was auf Sofort hochstuft, steht nie in einer Wahl**, die mit dem Antippen gilt, sondern als
    `Rueckfrage`, die den Alarm nennt.
  - **Eine ruhende Abfrage ist keine Quelle** (`useMeldungen.ts`, `useLage.ts`): Sie hält ihre Daten,
    erfährt aber keine Änderung mehr. Ihre Liste ist dann leer, und die offene Meldung kommt einzeln.
    Kennen sie mehrere, gilt der jüngste Stand; bis der neue da ist, hält die Akte, was sie zeigt.
  - **Angefangenes hängt an der Meldung, nie an der Adresse der Akte** (`inDieLageZiel` und
    `lageAendernZiel` in `teilLage.ts`): In der Adresse stehen Frage und Eingrenzung, und ein Wechsel
    schlösse die Akte über dem Getippten. Auch die Adresse einer Ablehnung (`adresseVon`) trägt keine
    Filter.
  - **Patient und Verknüpfen öffnen die Fenster von heute** (`MeldungDialoge.tsx`, erst beim
    Öffnen geladen); danach steht der Fokus wieder in der Akte.
- **Einträge von alt nach neu sind ein `Strom`** (`bausteine/Strom.tsx`, Bildlauf in
  `useStromLauf.ts`): Er beginnt am Ende und läuft nur dort mit.
  - **Neues wartet**, solange jemand weiter oben liest, der Fokus in einer Zeile steht oder ein Eintrag
    offen ist; dann steht unten „3 neue zeigen“ (quer am Handy im Seitenkopf). Der eigene Eintrag
    (`isEigen`) steht sofort da und wird angesteuert, Fremdes wartet dabei weiter. Als gelesen gilt
    nichts von selbst: „Neu seit …“ rückt nur, wenn die Seite `ungelesenAb` ändert.
  - **`keyVon` ist vorgemerkt und gesendet dieselbe** (`client_id`), sonst gälte das Gesendete als neu.
    `keyVon`, `kopfVon`, `zeile`, `offen` und `isEigen` bleiben von Zeichnung zu Zeichnung dieselben,
    sonst zeichnet jede Änderung alle Zeilen neu.
  - **`useStromLauf` hält die gelesene Zeile selbst**, auch wenn die Seite dabei kürzer wird und der
    Browser den Rollstand an ihr neues Ende zieht. Keine zweite Ankerung daneben.
  - **Was aufgeht, kommt mit `zeigeEintrag` ins Bild** (`bausteine/zeigeEintrag.ts`): bis zur letzten
    Taste, höchstens bis der Kopf oben anliegt, nie weich. Nicht mit `scrollIntoView`: Der Browser
    rechnet quer die Ortszeile mit, die dabei weicht, und mit dem Fokus im Rahmen die Leiste nicht. Eine
    Meldung nach einem Druck nimmt `useInsBild`: Wer inzwischen rollt oder woanders weitermacht, dem
    rückt nichts weg.
  - **Was der Rahmen unten zusätzlich deckt** (Blatt, wachsender Text, Bildschirmtastatur), misst
    `rahmen/useUntenVerdeckt.ts`. Bekommt der Rahmen unten eine neue Fläche, die sich über die Seite
    legt, kommt sie dort dazu.
- **Das Tagebuch** (`etb/`, Adresse `/etb`, Weiche `pages/EtbWeiche.tsx`; `/etb/druck` bleibt die
  bisherige Druckseite). Liste, Fenster, Zählung, Sprung, Lesemarke und Nachträge sind die Hooks aus
  `src/etb/`, dieselben wie auf der alten Seite: Eine neue Regel gehört dorthin.
  - **Suche und Filter kleben über dem Strom** (`EtbLeiste.tsx`): Er beginnt am Ende, eine Leiste an
    seinem Anfang sähe niemand. Der erste Eintrag steht am Handy höchstens bei 300 px, auch bei 360x800
    ohne Netz. Darum stehen dort höchstens zwei Hinweise mit Taste, neben einem Satz oder mit
    Handschuh einer weniger; der Rest steht in der Fläche. Mit Handschuh reicht das für 330 px. Quer am
    Handy steht die Leiste in der Ortszeile, alle Hinweise in der Fläche.
  - **Mit Handschuh liegt die Auswahl auf jedem Schirm hinter „Filter“,** darüber steht ein Hinweis: Sonst
    blieben bei 1280x800 zwei Einträge im Bild, so sind es fünf. Ab dem Tablet stehen die Hinweise neben
    der Suche, solange alle ohne Umbruch dorthin passen, und der gesetzte Filter ist immer genannt.
  - **Die Fläche liegt über dem Strom und schiebt ihn nicht.** Solange sie offen ist, ist er `inert`:
    Ein Druck daneben schließt sie und trifft keine Zeile.
  - **Ein Sprung (`?eintrag=`) auf einen Eintrag außerhalb des Filters hebt den Filter auf**, sagt es und
    bietet „Filter wieder setzen“ an. Behauptet wird es nur, wenn der Server gesucht hat
    (`onAusserhalb` in `etb/useEtbSprung.ts`), nie nach einer Störung. Ohne Netz, ohne geladene Liste und
    solange sie überholt sein kann, bleibt der Auftrag in der Adresse und gilt nach der nächsten Antwort.
  - **Die Lesemarke rückt nur mit „Als gelesen merken“.** Fehlt die Linie im Strom (Filter, nach Zeit,
    Marke vor dem Geladenen), steht dasselbe darüber, mit „Zur Stelle“. Beim Öffnen wartet der Strom auf
    die Marke, einen Versuch lang: Käme sie danach, rückte alles. Sie rückt höchstens bis vor das Erste,
    das noch hinter „3 neue zeigen“ wartet; ist sonst nichts neu, fehlt die Taste (`findMerkbarBis`).
  - **Was offen ist, merkt sich die Seite je Verlaufseintrag:** Zurück aus einem Auftrag steht dieselbe
    Zeile an derselben Stelle offen, auch gefiltert, nach Zeit und in einer Folge von Systemeinträgen, ebenso nach „Zur Stelle“ und „Ansehen“
    auf der Seite selbst. Dort beginnt der Strom dafür neu (`besuch` in `useOffen.ts`).
    Ein geöffneter Systemeintrag geht danach in keinem Bündel auf (`useOffen.ts`); was nach ihm kommt,
    bündelt weiter.
  - **Die Tasten am offenen Eintrag stehen in `schritteRecht.ts`:** Was der Server ablehnte, fehlt; im
    gesperrten Einsatz sagt ein Satz, warum. Hell ist nur die erste. Die Fristen der Erinnerung bleiben
    nach dem Druck stehen, sonst träfe der zweite eines Doppeldrucks die nächste Zeile.
  - **Abgelehntes trägt seine Tasten an der geschlossenen Zeile** (`darunter` am `Strom`; zählt nicht als
    offen, der Strom läuft weiter). Erneut gesendet wird mit neuer Kennung, und dass es läuft, steht auf
    Modulebene (`etb/entwuerfe/unterwegs.ts`). Tasten, die eben erschienen oder nachrückten, nehmen einen
    Augenblick lang nichts an.
    Es heißt nie nach seiner `client_id`: Die kann im Buch einem anderen Wortlaut gehören.
  - **`?neu=1` verlässt die Adresse sofort** (`useNeuAuftrag.ts`) und wartet auf das Recht; eine
    Filteränderung baut die Adresse neu und nähme ihn sonst mit.
  - **Gegliedert stehen nur freigegebene Lageberichte und Befehle** (`isGegliedert`), geschlossen derselbe
    Text ohne Zeichen (`MarkdownText`). Jeder andere Eintrag steht Zeichen für Zeichen da.
  - **Wer einen Eintrag angenommen bekommt, bestätigt ihn mit `useEintragQuittung`**
    (`rahmen/etbSicht.ts`): Es fragt das offene Tagebuch, ob er dort zu sehen ist, sonst führt „Ansehen“
    hin. Ob er zum Filter passt, entscheidet nur der Server; ohne Antwort behauptet niemand etwas.
  - **Zeit, Nummer, Art, Von und An brechen um und enden nie mit „…“.** Gekürzt wird nur der Text, auf
    drei Zeilen, und geöffnet steht er ganz da.
- **Die Liste der Meldungen rutscht niemandem weg** (`liste/GehalteneZeilen.tsx`,
  `liste/zielen.ts`):
  - **Solange jemand zielt, wartet Neues:** Zeiger in Bewegung über der Liste, Finger auf dem Schirm,
    Fokus der Tastatur in ihr oder Rollen in den letzten 2 s. Eine Maus, die 10 s ruht, zielt nicht mehr
    (`MAUS_RUHE_MS`), erst ihre nächste Bewegung wieder. Nur „Zuerst“ wächst weiter. Zeilen, die
    wegfallen oder die Gruppe wechseln, bleiben an ihrer Stelle und zeigen ihren Stand von jetzt; Zahlen
    sind immer die von jetzt.
  - **Was über dem Finger dazukommt, gleicht `liste/ListenAnker.tsx` aus.** Jede neue Liste nimmt
    `GehalteneZeilen` statt `Zeilen`, wenn von selbst etwas dazukommt.
  - **Wartendes steht nie nur in der Liste von später:** Die Zeile am unteren Rand nennt es, quer am
    Handy die Taste im Seitenkopf (`useHinweisOrt`), wo sie nichts zudeckt; ein Druck darauf, ein
    Filterwechsel und das Ende des Zielens zeigen es. Ein Schritt für alles, was dasteht
    („Alle … verwerfen“, „Bis hier eingearbeitet“), lässt es aus (`unten` als Funktion).
  - **Was man selbst erfasst hat, ist nichts Neues:** Es steht sofort da und zählt dort nicht mit, erkannt
    an der Person (`erfasst_von_id`, `erstellt_von_id`), auch vom anderen Gerät aus.
  - **Vorgelesen wird höchstens alle 30 s einmal**, wie viele es sind (`liste/useRuhigeAnsage.ts`).
  - **Der Anker hört am Baum** (`ListenAnker.tsx`, `observeRahmen`): Eine Zeile des Rahmens, die über der
    Seite kommt oder geht („Offline“, Alarm), gleicht er noch vor dem nächsten Bild aus; ein Bild später
    läge die Maus schon neben der Liste. Nur was umbricht, meldet erst die Höhe der Seite. Was die
    Person selbst über der Liste aufklappt, gleicht er nicht aus.
- **Jede Liste mit Fragen und Suche** (`Fragenleiste`, `Zeilen`):
  - **Quer am Handy stehen Suche und „Filter“ im Kopf der Seite**, ab 768 px samt der gestellten Frage; nur
    was „Filter“ aufklappt, steht über der Liste. Was so aufgeht, holt `useShowFlaeche` ins Bild: Die Taste
    klebt oben, und wer gerollt hat, sähe sonst nichts davon.
  - **Was den Ort wechselt, zieht als derselbe Knoten um** (`rahmen/Umzug.tsx`), nie als Portal mit neuem
    Behälter: Das baut neu, und Fokus, Rollstand, halber Druck und Bildschirmtastatur sind weg.
  - **Die Taste einer Zeile steht ab 32em Fläche daneben, darunter unter ihr** (`Zeilen.css`, Container
    Query): Gezählt wird der Platz, nie das Fenster oder die Hand.
- **Erfassen steht im Platz der Seite** (`ErfassenAkte.tsx`, `?erfassen=`), mit dem Formular von heute.
  `?neu=1` öffnet es einmal, sobald das Recht feststeht, und wird immer geräumt. Zeigt der Filter die
  neue Meldung nicht, geht nur der Teil weg, an dem es liegt (`useErfasste.ts`). Was der Server noch nicht
  hat, steht als „Nicht gesendet“ oder „Beantragt“ über der Liste (`Ausstehend.tsx`), gleich was sie zeigt
  und ob sie da ist, in „Lage“ nur die Lagemeldungen; es zählt nirgends. Der Fuß des Formulars
  klebt unten im Platz; quer am Handy steht er unter den Feldern, denn dort nähme er den halben Platz.
  - **Was der Server ablehnt, hält der Rahmen** (`useEntwurf`, `meldungen/toFormWerte.ts`): Die Antwort kommt oft
    erst, wenn das Formular zu oder die Seite verlassen ist. Es beginnt dann damit, nie als
    `vorbelegung`: Die käme nach dem Erfassen wieder. Ein neues Feld im Formular kommt auch in
    `toFormWerte`. Was noch nicht abgeschickt ist, hält nur die Seite.
  - **`begin()` hängt an `onInput` und `onClick`, nie am Einfangen** (`…Capture`): Der Browser zeichnet
    zwischen Einfangen und Feld neu, und der erste Buchstabe wäre weg. jsdom zeigt das nicht.
- **Kürzel ohne Zusatztaste** (`liste/useTasten.ts`) gelten nur mit Fokus in Liste oder Akte, nie in Feldern,
  Menüs und Fenstern, und nicht, solange dort eine Rückfrage offen ist. Die Eingabetaste gehört dem, was
  sie selbst drückt oder aufklappt. Vor „Empfang bestätigen“ führen sie nur zu dieser Taste. Jedes steht in
  `hilfe/tastenkuerzel.ts`.
- **Die Sicht „Lage“** (`/lagemeldungen`, dieselbe Seite; `lageSicht.ts`, `LageListe.tsx`):
  - **„Eingearbeitet“ ist nicht „gelesen“:** Es hängt an der Lagemeldung und am Recht in den
    Lagemeldungen, „Gelesen“ an der Meldung und am Recht dort. Keins setzt das andere. In dieser Sicht
    führt nur „Eingearbeitet“ zur nächsten.
  - **Es gilt für alle und hat keinen Rückweg.** In der offenen Meldung ist es ein Druck, „Bis hier
    eingearbeitet“ fragt und schickt genau die Kennungen, die beim Fragen dastanden, höchstens
    `LAGE_GESEHEN_MAX`.
  - **Wer die Meldungen nicht lesen darf, bekommt `LageAkte.tsx`**: Die Seite fragt für ihn nichts ab, was
    zu den Meldungen gehört, auch keine Eingänge. Die übrigen Fragen sind gesperrt und sagen warum.
  - **Nachträge fehlen nicht still:** Unter „Seit letzter Lagebesprechung“ steht, was davor geschah und erst
    danach in die Lage kam.
- **Aufträge und Befehle stehen in einer Liste** (`auftraege/`), geordnet nach dem Schritt, der fehlt
  (`schritt.ts`, `gruppen.ts`), nie nach Art oder Frist; was eine Art nicht kennt, bleibt an ihr leer.
  Gemischt wird erst dort, nie im Cache.
  - **Ab 76em stehen die Schritte in Spalten** (`spalten.ts`, `data-spalten`), und die Taste sitzt in der
    Spalte des Schritts, den sie tut. Darunter und neben der offenen Akte sagt ein Satz, was fehlt: nie
    beides zugleich.
  - **Die Zeile schreibt nur, was eindeutig ist:** eine einzige fehlende Quittung oder die Abnahme. Fehlen
    mehrere Quittungen oder braucht der Schritt Text, führt sie in die Akte.
  - **Rot und Gelb rechnet die Serveruhr**, ohne Frist Gelb nach 15 Minuten, bei „sofort“ nach 5.
  - **Rücken Tasten nach oder heißen anders, ruhen sie kurz und zeigen es** (`liste/useRuhe.ts`): im Fuß,
    bei Empfängern und Verteiler, im Verlauf und an der Zeile. Was sie verschiebt, gehört in `stelle`.
  - **„Auftrag erteilen“ an Tagebucheintrag und Meldung ist ein Sprung** ins Formular dieser Seite
    (`useErteilenSprung.ts`; `?erteilen=<Meldung>` oder `?erteilen=etb-<Eintrag>`, gelesen nur über
    `parseErteilen`). Was dort gilt, hängt an der Herkunft: Route, Status, Entwurf und die Suche nach
    einem Auftrag, dessen Antwort verloren ging. Ein zweites Formular entsteht nirgends.
- **Der Überblick** (`ueberblick/`) sagt, was jetzt jemand tun muss, und ob sich schon jemand kümmert:
  - **Jede Sache steht einmal** (`sachen.ts`, rein). Was den Alarm trägt, entscheidet `buildAlarmZeile`;
    Farben wie `ALARM_ROLLE`, nur ein Ausfall ist gelb. Nennt der Zähler mehr als die Liste, steht der
    Rest als Zeile da: Kein Alarm fehlt, weil eine Liste fehlt. In „Meine Stelle“ bleibt Rotes stehen, das
    an keine Stelle geht. Eine gelesene Meldung bleibt, bis sich jemand kümmert.
  - **Rot steht immer ganz da.** Eingeklappt wird nur Gelbes und Farbloses, ab der achten Zeile.
  - **Beim Laden rückt nichts nach:** Die Seite wartet höchstens eine Sekunde auf alles. Danach steht
    Rotes allein da, später Kommendes darunter; der Rest kommt zusammen. Die bloße Zahl einer Liste, die
    noch lädt, fehlt so lange (sie steht an der Glocke).
  - **„Nichts wartet“ nur mit `ruhe.isRuhig`:** jede erlaubte Quelle geladen und aktuell, auch die
    Übernahmen. Sonst nennt die Seite, was fehlt; Gesperrtes wird nie gefragt und am Ende genannt.
  - **Eine Taste steht nur da, wenn sie mehr tut als der Druck auf die Zeile** (`useSacheTasten.tsx`). Sie
    läuft über die Schritte der Modulseiten; eigene gibt es nur für Übernahmen und Erinnerungen. Was
    jemand anders hat, nimmt ihm von hier niemand ab.
  - **Er lädt nie eine einzelne Person** und nennt von Betroffenen nur die Registriernummer. Der Weg führt
    in den Seitenblick, nie in die Akte (`ziel.ts`).
- **Die Liste der Betroffenen** (`betroffene/`) ersetzt nur die Liste: Aufnahme, Akte, Drucke, Karte und
  Anmeldung sind die Seiten von heute (`personen/betroffeneWeiche.ts`), ebenso mit `?liste=bisher`, das nur
  „Mehr“ setzt, für Abgleich, Export und Listenzugriffe.
  - **Sie lädt nie eine einzelne Person, auch nicht vorab:** Jeder Abruf schreibt eine Zeile ins Protokoll
    der Zugriffe. Was die Zeile zeigt, steht in der Liste (`zeilenText.ts`).
  - **Kein Name und keine Suche in Adresse, Titel oder Browserspeicher.** Das Gerät merkt sich nur die
    Gliederung (`gliederungStore.ts`).
  - **Die Leiste zählt nur Angetroffene**, unabhängig von der Suche und davon, was ein Link eingrenzt; eine
    Wahl in ihr hebt das auf. „offen“ heißt nur der Verbleib, ohne Sichtung heißt „nicht gesichtet“.
  - **Ein leeres Feld behauptet nichts:** „nicht geladen“, wenn die Platte es nicht trägt; „fehlt oder
    geschwärzt“, sobald im Einsatz etwas geschwärzt ist, denn wer, sagt der Server nicht.
  - **Ein Tipp öffnet den Seitenblick** (`?blick=`, `Seitenblick.tsx`), ganz aus der Liste. Auch er lädt die
    Person nie, nicht nach 409 und nicht nach dem Schreiben (`usePersonSchritte.ts`). In die Akte führt er
    nur über eine Taste, an der „wird protokolliert“ steht, und mit der Eingabetaste, solange keine
    Handlung offen ist; von der Karte geht es in ihn zurück (`?zurueck=blick`).
  - **Ihren letzten Stand hält er nur neben einer geladenen Liste**, in der sie fehlt (storniert). Nach 403
    zeigt er nichts von ihr und sagt, warum.
  - **Gesichtet wird mit Fläche und Taste** (`Sichten.tsx`), nichts ist vorgewählt. Die Wahl gilt für diese
    eine Person bis zum Schließen und kommt nicht wieder; nur die Begründung bleibt an ihr. Einen Rückweg
    gibt es nicht, nur eine neue Sichtung. Trägt „verstorben“ auch aus einer Hilfsstelle oder
    Betreuungsstelle aus, steht das an der Taste, wie beim Verbleib.
  - **Eine Handlung (Verbleib, Übergabe, Hilfsstelle) tritt an die Stelle der Sichtung** und bekommt den
    Fuß; „Zurück zum Sichten“ führt zurück, die Wahl dort bleibt. Der Zustand ändert sich am Wort, die
    Notiz hat ihr Feld gleich da. Jede sagt, ob sie ins Tagebuch kommt (`blickHandlung.ts`).
  - **Entwürfe liegen je Einsatz, Person und Handlung** (`handlungZiel`), nie an Filter oder Adresse, und
    stehen an der Zeile („Verbleib angefangen“). Nur ein begonnener Zustand hält den Seitenblick über das
    Schließen hinaus; er beginnt dann trotzdem mit der Sichtung, ohne Wahl.
  - **Ablehnungen aller Handlungen stehen in dem einen Fuß**, auch nach „Zurück zum Sichten“ und wenn der
    Dialog des Abgleichs inzwischen weg ist.
  - **Ohne Netz gehen nur die Arten aus `PERSON_EINTRAG_ARTEN`.** Zustand, Hilfsstelle, Karte und Abgleich
    sperrt `direktSperre` mit ihrem Grund; die Hilfsstelle braucht dazu ihr eigenes Modul (`uhsSperre`).
  - **Zurücknehmen lässt sich nur das Austragen**, und nur, bis jemand die Person wieder aufnimmt.
  - **Nach jedem Schritt öffnet ein Tipp auf die Liste kurz niemanden:** Die Person wechselt die Gruppe, und
    an ihrer Stelle steht eine andere.
- **Eine Sichtung zeigt nur `Sichtung`**, immer mit Ziffer oder Wort. Ihre Farben sind in jedem Licht
  dieselben und stehen in `theme/rollen.css`; `grund.css` verweist nur darauf.
- **Ungeprüfte Eingänge** (`meldungen/`, am Server „Vorschläge“, am Schirm „Eingänge“):
  - **Sie sehen nie aus wie eine Meldung:** eigene Gruppe „Nicht geprüft“, jede Zeile sagt es selbst, nie
    fett, ohne Nummer, der fremde Name als Zitat und gekürzt. Keine Zahl und keine Frage der Seite zählt
    sie; nur der Modulzähler des Servers tut es.
  - **Eine Flut verdrängt nichts Neues:** Höchstens drei Eingänge stehen vor „Neu“ (`cutFlut`), dazu der
    geöffnete; der Rest steht hinter einer Taste, die ihn zählt. Die Suche zeigt jeden Treffer.
  - **Was mit einem geschah, wird nachgesehen, nicht vermutet** (`findVerbleib`): Der Server sagt bei 409
    nur, dass er nicht mehr offen ist. „Schon übernommen“ steht nur da, wenn Quelle, Zeit und Wortlaut
    einer Meldung passen; sonst heißt es, sie kann daraus entstanden sein. Findet sich keine, steht nur
    das da, nie, es sei keine daraus geworden; fehlen ältere erledigte, auch, wo gesucht wurde.
  - **Aus einem Eingang wird nur eine Meldung:** Je geöffneter Akte gilt eine `client_id`, beim
    Neuerfassen eine auf jedem Gerät gleiche (`toErsatzClientId`), und davor wird frisch nachgesehen.
  - **„Alle … verwerfen“ schickt die Kennungen, die beim Fragen dastanden**, einzeln. Der Sammelweg des
    Servers nähme mit, was seither kam.
- **Der Rahmen um die Akte steht nur bei Tastatur** (`data-mit-tasten` an `html`, `ausloeser.ts`): Den
  Fokus bekommt sie immer, für das Vorleseprogramm.
- **Eine `Tafel`, in die nicht alles passt, zeigt nur ganze Spalten**, auch wo alle leer sind
  (`tafelPlan.ts`), und nennt am Rand, was noch kommt. Sie rollt von Halt zu Halt; wer zu einer Spalte
  oder einem Block darin führt, ruft `showSpalte`, nie nur `scrollIntoView`: Das endet zwischen zwei
  Halten.
- **Daneben oder statt des Inhalts entscheidet nur die Container Query** in `Seite.css`: daneben, wenn
  dem Inhalt 580 px bleiben. Der ersetzte Inhalt bleibt im Baum, verborgen und `inert`; `Seite.tsx`
  liest das an `visibility` ab. Kein `useViewport` für diese Frage, kein eigener Rückweg: Die `Akte`
  zeigt „‹ zurück“ selbst.
- **Am Handy füllt die offene Akte den Schirm** (`isAmHandy` und statt des Inhalts, `isHandy` in
  `platzLage.ts`): Ortszeile, Zeitlinie, „Eintragen“ und Bereiche weichen, Übungsband, Kopf mit Uhr und
  Alarme nie. Ein Blatt, das schon offen ist („Eintragen“), bleibt.
  - Oben steht eine Zeile (zurück, Name, „Mehr“) und darunter höchstens zwei mit der Lage, bei 390×844
    mit der Hand zusammen höchstens 104 px. Was dort nicht hinpasst, steht ungekürzt zuoberst im Inhalt.
  - Unten stehen höchstens zwei Tasten nebeneinander; die weiteren gibt die Seite der `Akte` als `mehr`.
    Dieselbe Handlung steht nicht oben und unten. Quer liegt der Fuß als Spalte rechts, damit dem Inhalt
    mindestens 40 % der Höhe bleiben. Fragt dort eine Taste, steht die Frage links neben den Tasten:
    Untereinander wäre mit Handschuh „Behalten“ nicht zu erreichen.
  - `ersetztHaupt` an der `Akte` nimmt die Haupttaste der Ortszeile weg, wenn das Formular dieselbe ist
    („Einheit bilden“), in jeder Breite.
  - `isUnten` an der Haupttaste einer neuen Seite stellt sie am Handy in die Reihe von „Als Nächstes“, das
    ihr weicht; gesperrt steht sie wie jede andere mit Grund unter „Mehr“.
- **Der Fuß eines Formulars nimmt höchstens ein Drittel der Akte**, auch nach einer Ablehnung und mit
  Handschuh (`FormularFuss.tsx`, e2e in `lebenslinie-handy.spec.ts`): eine Zeile Meldung, die Folge, die
  Haupttaste und, wenn es etwas zu zeigen gibt, „Ansehen“. **Die Meldung verdrängt die Folge nie:** Solange
  die Taste sendet, steht dort mindestens „Lässt sich nicht zurücknehmen“ (`ENDGUELTIG`), am Handy und mit
  Handschuh neben einer Meldung nur das, mit Maus und Tablet die ganze Folge. Was der Fuß neben einer
  Meldung kürzt oder von sich aus nicht fasst, steht als Teil im Formular (`FormularFolgen`).
  Quer über der Bildschirmtastatur kürzt `Akte.css` sie auch ohne Meldung, bis die Tastatur zugeht.
- **Die Meldungszeile weicht nur dem Grund, den sie selbst nennt** (`grundImFuss` am `Feld`): mit Handschuh,
  bei `eng` und nur, solange dieses Feld den Fokus hat. „Nicht eingetragen“ und „2 Gründe“ bleiben stehen.
- **Die Meldung folgt den Gründen, die noch offen sind**, nicht der letzten Ablehnung: Wer einen behebt,
  liest einen weniger. Der ganze Satz steht zuoberst im Formular (`FormularMeldung`), jeder Grund an seiner
  Stelle (`aria-invalid` oder `data-fehler`); „Ansehen“ geht sie der Reihe nach durch, dann den Satz,
  zuletzt die Folgen, und öffnet Klappen.
- **Die Bildschirmtastatur verkleinert am Handy den Platz, nicht die Seite** (`rahmen/usePlatzTastatur.ts`):
  Er endet über ihr, mit Feld, Grund und Haupttaste. iOS legt sie darüber, dann rückt der Platz um einen
  Versatz; verkleinert das System das Fenster selbst (Android), ist er von sich aus kürzer. Beides gilt
  gleich und beginnt nur mit dem Fokus in einem Textfeld: **Ein niedriges Fenster allein ist nie eine
  Tastatur** (geteilter Bildschirm, 360×400). Ohne Fokus im Textfeld zählt nur, was iOS wirklich verdeckt,
  und wächst die sichtbare Höhe um 100 px, ist sie zu, auch mit Fokus im Feld. Gemessen wird erst, wenn der
  Finger los und der Klick durch ist, sonst rückte die Taste unter ihm weg; größer wird der Versatz nur,
  solange ein Textfeld den Fokus hat, kleiner immer. `data-tastatur` lässt die Lage im Kopf der Akte
  weichen, mit dem Wert `eng` (unter 380 px sichtbarer Höhe: quer, oder mit Handschuh und Alarm) ihren
  ganzen Kopf. Ins Bild geholt wird das Feld nur, wenn es wechselt oder die Höhe der Tastatur, nie, weil
  jemand rollt. Am Tablet gilt das nicht.
- **Fragt der Inhalt einer Akte (`Rueckfrage`) oder ist eine `Angabe` offen, weicht ihr Fuß**, und die
  Folge rückt ins Bild: Mit Handschuh stünde sonst nur „Behalten“ oder eine Reihe der Auswahl da. Trägt
  der Fuß selbst eine Meldung (`role="alert"`), bleibt er. Kommt die Folge erst vom Server, sperrt `jaGesperrt` das
  Ausführen, und jede neue Folge beginnt wieder mit 400 ms. Eine Frage, die über „Mehr“ gestellt wird,
  bekommt mit `auftrag` je Griff ein neues Objekt; „Behalten“ steht danach ganz im Bild.
- **Eine `Rueckfrage` rollt beim Aufklappen auch ihre Bestätigung ins Bild** (`rueckfrageBild.ts`), nur so
  weit wie nötig, ohne Animation und ohne ihr den Fokus zu geben; quer steht sie neben ihrem Satz. Nie liegt
  sie danach dort, wo der Finger gerade drückte, und ein zweites Tippen an derselben Stelle trifft 400 ms
  lang nichts. Im Browser: `pruefeRueckfrage` (`e2e/lebenslinie-kern.ts`).
- **Mit Finger und Handschuh sagt jedes Ziel der Zielwahl, wer schon dort ist** (`zielAngaben.ts`:
  Abschnitt mit Stärke, Zahl der Einheiten und Lage, Einheit mit Abschnitt, Stärke und Stand). Es geht als
  `zusatz` in die Option der `Wahl`: sichtbar in der Taste, vorgelesen als Beschreibung, nicht im Namen.
  Ziele sind so breit wie die Akte, das heutige ist gewählt, gesperrt und nennt den Grund. Quer sind
  mindestens zwei ganz zu sehen. Was für alle Möglichkeiten gilt, steht als `folge` vor ihnen, nie danach.
- **`platz` ist eine `Akte` mit dem `key` ihres Dings.** Wurde in ihr etwas eingegeben, bleibt sie nach
  dem Schließen verborgen (`Activity`) und steht beim nächsten Öffnen wieder so da, solange die Seite
  steht. **Ein ganzes Formular (Rückmeldung, Eintreffen, „Einheit bilden“) hält seine Eingaben in
  `useEntwurf`** (`kraefte/useEntwurf.ts`), je Person und Adresse im Rahmen: Sie stehen auch nach dem Weg
  über eine andere Seite oder „Öffnen“ an einem Alarm noch da, mit dem Grund einer Ablehnung und der
  Kennung, unter der sie hinausgingen. Der Entwurf endet mit dem Senden, mit „Verwerfen“ (steht mit
  „Angefangen 1420“ nur da, wo er schon beim Öffnen dastand), Einsatzwechsel, Abmelden und Neuladen;
  gespeichert wird er nie. Solange einer dasteht oder in einer Akte etwas begonnen ist, folgt das Fenster
  keinem Einsatzwechsel eines anderen (`useOffeneEingabeMelden`, `arbeitsplatz/AGENTS.md`). Was unterwegs ist, steht gesperrt da, und mit dem Gelingen geht das Formular
  zu. Der nächste Entwurf bekommt eine neue Kennung. Was eine Person betrifft, hält die Akte offen (Regel 15); das ist Sache der Seite. `zeile`
  nennt die `id`, zu der der Fokus geht, wenn niemand auf der Seite gedrückt hat (Zurück, Neuladen,
  Link).
- **Zurück aus einer Akte an Stelle des Inhalts steht die Zeile, wo sie im Bild stand**, auch wenn über
  ihr inzwischen etwas dazukam (`Seite.tsx`, `readAnker`). War sie nicht im Bild oder ist sie weg, gilt
  der alte Rollstand. Gemerkt wird er, bevor am Handy die untere Leiste weicht: Danach ist die Seite
  kürzer, und wer ganz unten stand, ist schon verschoben.
- **Wer in einer Akte speichert oder verwirft, ruft danach `verwerfen()`** aus `useAkteEntwurf`
  (`bausteine/akteEntwurf.ts`); erst dann verlässt sie den Baum, und „Neu“ beginnt leer. Eine
  `Angabe` räumt sich selbst auf. Der Haken braucht ein eigenes Bauteil als `platz`, das die `Akte`
  zeichnet. Wie es danach weitergeht:
  - `verwerfen()` schließt.
  - `verwerfen(() => open(pfad))` öffnet eine andere Akte; steht danach dasselbe Ding im Platz,
    beginnt es leer („Speichern und noch eine“).
  - `verwerfen(() => open(pfad, { ersetzt: true }))` stellt die andere an ihre Stelle: Zurück führt zur
    Liste, nicht in ein Formular, das erledigt ist (nach „Einheit bilden“).
  - `verwerfen(() => undefined)` lässt die Akte mit ihrem Inhalt offen („Speichern und bleiben“).
- **Ist im Platz ein Formular offen, tritt die Haupttaste der Seite zurück** (`haupt.ruhig` in
  `SeiteContext.ts`): Gefüllt ist nur die Taste des Formulars.
- **Eine getippte Zeit steht vor dem Senden so da, wie sie gelesen wurde:** heute nur die Uhrzeit, sonst
  mit Tag, „gestern 0600“ oder ganz mit Monat und Jahr (`zeitMitTagwort`). Ein anderes Jahr ist
  ungewöhnlich und fragt einmal nach wie die Zukunft (`anderesJahrGrund`, „Trotzdem …“); der Tag davor
  fragt auch an Neujahr nicht.
- **Solange gespeichert wird, sind Felder und Speichertasten gesperrt** (`isPending` der `useMutation`):
  `laeuft` an `Feld`, `Haekchen`, `Angabe`, `Wahl` und jeder `Taste`, die speichert. Der Baustein kennt das
  Gesendete nicht: Was bis zur Antwort dazukommt, nähme `verwerfen()` mit, und ein zweiter Druck
  sendete noch einmal. Der Grund steht einmal sichtbar da, an der Haupttaste mit
  `laeuftText="Wird gespeichert"`, der seinen Platz immer freihält; die Eingaben nennen ihn nur beim
  Vorlesen. So rückt nichts unter dem Finger; wechselt der
  Text einer Taste mit der Auswahl, hält `platzText` den Platz für den längsten. `gesperrt` mit sichtbarem Grund ist für alles, was
  länger dauert („Ohne Verbindung“). Schließen bleibt frei; wieder geöffnet gilt die Sperre weiter,
  nach einem Fehler ist sie weg. Ein neuer Baustein mit eigener Eingabe nimmt auch `laeuft` (Wächter
  `eingabeSperre.guard.test.ts`). Vorbild: `Einheit` in `e2e/lebenslinie-seite-probe.tsx`.
- **Zwischen der Antwort und dem neuen Bild sperrt die `Seite`** (`refuse` in `Seite.tsx`): `isPending`
  ist da schon vorbei, die Akte steht noch. Die Seite tut nichts dafür. Wartet dabei eine
  Verlassen-Rückfrage, gehen Klick und Taste, damit sie auch als Zeile in der Akte zu beantworten ist.
- **Grenzen beim Speichern in einer Akte:**
  - Eine begonnene `Angabe` sendet nur ihr eigenes „Übernehmen“, `verwerfen()` nimmt sie mit. Eine
    Akte, die nach dem Speichern schließt oder leert, nimmt deshalb `Feld` und `Wahl`, keine `Angabe`.
  - `isPending` gilt erst mit dem nächsten Bild. Was in den Millisekunden zwischen Druck und Bild
    getippt wird, ist nicht gesendet und geht mit `verwerfen()`.
  - Nach „Bleiben“ in einer Verlassen-Rückfrage gilt das Gespeicherte als erledigt, bis jemand etwas
    ändert: Der nächste Filter leert die Akte, auch wenn ein zweites Speichern desselben Textes
    scheiterte, samt der Fehlermeldung.
  - Kommt die Antwort auf „Speichern und noch eine“ in eine offene Rückfrage, verschwindet diese, die
    Akte beginnt leer, und der gewählte Wechsel entfällt.
  - „Noch eine“ an einer eigenen Adresse ohne Nummer (`/neu`) behält den neuen Filter nur, wenn sie
    dieselbe Akte wieder öffnet; eine andere Adresse ohne Nummer nimmt mit `await mutateAsync` den alten.
- **`verwerfen` nie in den Optionen von `mutate` oder `mutateAsync`:** Schließt jemand vor der Antwort,
  ruft TanStack die Rückrufe des einzelnen Aufrufs nicht, das Gespeicherte steht beim nächsten „Neu“
  wieder da und geht ein zweites Mal hinaus. Es geht `useMutation({ onSuccess: () => verwerfen() })`
  oder `await mutateAsync(…)` und danach `verwerfen()` (Wächter `verwerfen.guard.test.ts`).
- **Eine Antwort gilt der Akte, aus der sie kommt**, vom Öffnen bis zum `verwerfen`, nicht ihrem
  `key`: Steht dort inzwischen eine andere Akte oder schon die nächste Erfassung, oder ist die Seite
  verlassen (auch wenn die nächste noch nicht gezeichnet ist oder eine Verlassen-Rückfrage offen steht),
  bewegt sie nichts und räumt nur den Entwurf auf. Das entscheidet `Seite.tsx`; die Seite fragt nicht
  selbst, was offen ist.
- **Eine Antwort schließt nichts, was davor steht:** Schritte aus `verwerfen` hat niemand gedrückt
  (`goOhneDruck` in `routing/platzAdresse.ts`). Die Alarme bleiben samt Fokus stehen, bis jemand
  drückt. Wer nach einer Antwort öffnet oder schließt, tut das deshalb in `verwerfen`, sofort und
  nicht nach einem weiteren `await`.
- **Ein fester Wert im Formular ist eine gesperrte `Angabe`** mit Grund („Kommt aus der Vorlage“), kein
  gesperrtes `Feld`: Das ist nur für Getipptes, das gerade nicht geändert werden kann.
- **Dass etwas eingegeben wurde, melden die Bausteine:** `Feld`, `Haekchen` und `Wahl` beim ersten Mal, `Angabe`,
  solange etwas offen ist. Ein neuer Baustein mit eigener Eingabe nimmt `useBegin`, Fremdes in der
  Akte `begin()` aus `useAkteEntwurf`; ohne das geht seine Eingabe beim Schließen still verloren.
  Eine `Wahl`, die nur die Ansicht umschaltet oder sofort speichert, trägt `ohneEntwurf`.
- **Offen und zu steht in der Adresse**, über `usePlatzAdresse` (`routing/platzAdresse.ts`) mit einer
  Kennung, nie einem Namen; die `Seite` bekommt es als `adresse`. `open('?einheit=6')` behält die
  Filter der Seite; eine volle Adresse gilt wörtlich, nur die Filter ersetzt `open` durch die neuen,
  wenn sie während des Speicherns gewechselt haben. Auf der Seite öffnet nur `open`: Ein
  Link daneben rollt sie nach oben und lässt Alarme davor stehen. Neu geladen kommt der Rollstand der
  Liste trotz `?einheit=` wieder, auch nach einem Filter neben der offenen Akte; dafür schreibt ihn
  die Seite über `routing/useAdressWert.ts` (oder `useAdressAenderung`), nie mit eigenem
  `setSearchParams`, das nähme dem Eintrag den `state`. Liegt die Akte an einer eigenen Route, muss
  sie zum selben Modul gehören wie die Liste, sonst hängt `ModulWechselGerippe` die Seite aus, mit
  Rollstand und Eingaben.
- **Öffnet eine andere Seite den Platz, schließt er zu ihr zurück:** Der Sprung trägt
  `platzStandVonAussen` als `state`. Was `open` mit `ersetzt` an die Stelle setzt, behält den Rückweg,
  was jemand danach aus der Liste öffnet, nicht.
- **Der Rahmen belegt denselben Platz mit `RahmenPlatz`** (Alarme und Eingänge). Es gehört ins `main`
  des Rahmens: Auf einer neuen Seite geht es in deren Platz, die Akte bleibt dahinter; auf einer alten
  liegt es an derselben Stelle über dem Inhalt. Öffnet jemand daneben eine Akte (`open`), weicht es;
  kommt eine mit den Daten von selbst, bleibt es samt Fokus. Führt ein Alarm zu einer Akte der
  offenen Seite, öffnet er sie über `useOpenAkte` (`akteAuf` in `routing/platzAdresse.ts`: dieselbe
  Adresse mit einer Angabe oder einer Nummer dahinter), damit Filter und Rollstand bleiben. Es ist kein
  Schritt im Verlauf und steht nicht in der Adresse: Zurück führte sonst in ein Blatt, das längst zu ist.
- **Aufbau des Rahmens** (`rahmen/Rahmen.tsx`), von oben: Übungsband, Kopf mit Alarmzeile, alte Bänder,
  Ortszeile, Seite, Zeitlinie, Schreibzeile, unter 1366 px die Bereiche. Nur Kopf, Alarmzeile und
  alles ab der Zeitlinie kleben, die ersten beiden im Rahmenstapel (`RAHMEN_RANG.kopfUnterBand`); in der letzten
  Viertelstunde klebt dort auch „Anmeldung endet“. Festes nimmt mit Handschuh ohne Alarm höchstens ein
  Viertel der Höhe, mit Alarm am Tablet
  höchstens ein Drittel (Regel 25, am Handy unter der Hälfte). Am Handy quer (bis 500 px hoch) geht
  das nicht auf: Übungsband, Kopf und Bereiche brauchen bei 390 px Höhe schon 126 px, mit Handschuh
  162, die Alarmzeile macht daraus 184 und 234. Dort gilt stattdessen, dass keiner dieser Streifen höher
  ist als sein Ziel oder die Bereiche mit 60 px; kleinere Ziele oder ein wegrollender Alarm wären
  schlechter. Deshalb ist das Übungsband hier
  `flach` (24 px, am Handy, auch quer, 18 px), Alarmzeile, Bereiche und bis 760 px Höhe auch der Kopf sind mit Handschuh genau
  72 px hoch, und ihre Linien liegen als `::after` über den Tasten, die so die ganze Höhe treffen. Die
  Kopfhöhe steht in `Kopf.css` und `Blatt.css`. Im Blatt der Alarme steht der erste samt Tasten bei
  1280×720 ungerollt im Bild: Es hat keinen Fuß. Fokus in
  Kopf oder Bereichen rollt die Seite nicht (`scroll-padding` in `index.css`).
- **Am Handy weicht die Ortszeile** (`rahmen/useWeichen.ts`): ein Streifen unter dem Kopf, höchstens
  56 px hoch oder so hoch wie das Ziel, mit Seitenname, „Mehr“ und Haupttaste. Sie geht so weit hinter
  den Kopf, wie die Seite nach unten rollt, und kommt um denselben Weg nach oben wieder; ihr Platz im
  Fluss bleibt, der Inhalt springt nicht. Hält jemand auf halbem Weg an, bleibt sie dort stehen,
  angeschnitten: Von selbst läuft nichts. Verschiebt der Browser den Rollstand, weil oben etwas wächst,
  bleibt sie, wie sie ist. Mit Tastaturfokus darin und mit einem Hinweis der Seite (`useHinweisOrt`)
  steht sie ganz da.
  - **Das Viertel für Festes zählt sie nicht mit** (`measureFestes`), denn sie weicht. Solange sie
    dasteht, nimmt Festes mit ihr bei 390×844 27 % (Hand) und 28 % (Handschuh). Was dem Inhalt
    mindestens bleibt, hält `FUER_DEN_INHALT` (`e2e/lebenslinie-rahmen.spec.ts`), am Anfang, gerollt und
    gerollt mit Alarm: 390 Hand 72, 78, 67 %, Handschuh 71, 80, 61 %; 360 Hand 68, 76, 62 %; quer Hand
    54, 67, 52 %, Handschuh 40, 58, 40 %. Übungsband, Alarme und Uhr weichen nie.
  - Eine gesperrte Haupttaste steht am Handy samt Grund oben unter „Mehr“, der Grund bräuchte eine
    zweite Zeile.
  - Was auf einer Seite selbst an der Kopfhöhe klebt, rechnet `--ll-ort-sicht` dazu, ein Fokusabstand
    `--ll-ort-weg` (`Rahmen.css`, `index.css`). Beide ändern sich nur, wenn sie ganz weg ist oder
    wieder vorkommt: Je Rollschritt rechnete eine lange Tabelle den Stil der ganzen Seite neu. Auf
    halbem Weg klebt darunter alles unter ihrer ganzen Höhe; der Seitenkopf deckt die
    Luft dazwischen zu.
- **Was unten klebt, steht über Zeitlinie und Bereichen:** `bottom` ist `RAHMEN_UNTEN`
  (`components/rahmenUnten.ts`), auch auf alten Seiten; im alten Rahmen ist der Wert 0.
- **Die Zeitlinie** (`rahmen/Zeitlinie.tsx`, gerechnet in `zeitlinieKern.ts`) steht auf jeder Seite des
  Einsatzes, außer auf Druckansichten, Einstellungen und Zählflächen (`hasZeitlinie`), und nur, wo Festes
  mit ihr höchstens ein Viertel der Höhe nimmt, mit Alarm ein Drittel, am Handy unter der Hälfte
  (`minHoehe`; mit Handschuh nur am Rechner, und dort mit der Schreibzeile darunter erst ab
  `RECHNER_AB`). Eine neue Druckroute oder Zählfläche gehört in `OHNE_ZEITLINIE`. Steht sie nicht da, fragt sie nichts ab.
  - **Nie ein freier Text:** Texte von Aufträgen, Erinnerungen und Meldungen können einen
    Personennamen tragen. Eine neue Art von Marke bekommt ein Wort in `WORT`.
  - **Unbekannt ist nicht leer:** „Noch nichts eingetragen“ und „Nichts Weiteres vorgemerkt“ stehen
    nur, wenn jede Quelle geantwortet hat; sonst nennt der Satz, was fehlt. Ohne Netz oder Live-Strom
    endet, was war, bei „Stand 1432“; ob ein Stand alt ist, sagt `isAlt` aus `useAlarmeImRahmen`. Reicht
    der Platz nicht für „Stand“ und den Satz links, steht „Stand“ da.
  - **Wort und Farbe einer Marke meinen dieselbe Sache** (`wortText`): In einer Sammelmarke steht
    zuerst Rotes, dann Fälliges, erst dann der nächste Termin; der Rest ist „+2“ und steht im Blatt.
  - **Dass rechts etwas fehlt, steht immer da:** Sein Platz geht vor Überfälligem und wird mit dem Wort
    des nächsten Termins zusammen gesucht; reicht er nicht für den Satz, steht „unvollständig“ da. Am
    Handy steht es mit dem Überfälligen unter dem Termin, und dort kürzt sich nur dessen Wort.
  - **Ein Ziel wird nie schmaler als seine Hand braucht** (36, 48, 72 px): Marken, die näher stehen als
    `abstand` in `MASSE` (36, 58, 88 px), werden eine mit Zahl.
  - **Ihr Ausschnitt wechselt nur zur vollen Stunde**, die Zählung fragt immer dieselben 24 h. Hinge
    ihr Schlüssel an „jetzt“ oder an der nächsten Marke, fragte jeder offene Einsatz jede Minute neu.
    Ohne Netz zeigt die neue Stunde die vorige Zählung, so lange wie jedes Lagebild
    (`HOECHSTLIEGEZEIT_MS`); mit eigener Antwort räumt sie alle anderen weg (`useRaeumeAlte`). Wer den
    Einsatz verlässt, behält sie noch `ETB_FREI_GC_MS` (`useRaeumeVerlassene`, im Rahmen).
  - **Ein Alarm, der eine Frist der Linie meint, ist keine zweite Marke:** Eine neue Art mit eigenem
    Alarm steht in `ALARM_BEZUG`, verglichen über die Sache (`Alarm.bezuege`), nie über die Zeit. Eine neue Quelle der Marken steht auch in `naechsteMarkenKeys`, sonst
    bleibt sie nach einer Unterbrechung „nicht aktuell“.
  - Was sie zeichnet, liest niemand vor: Jede neue Angabe steht auch in `describeZeitlinie`.
- **Die Schreibzeile** (`rahmen/Schreibzeile.tsx`) ist der eine Ort, an dem man im neuen Rahmen
  einträgt, auch auf der Seite des ETB. Sie benutzt Entwurf, Prüfung und Sendeweg des ETB (`useSchreibzeile.ts`) und hat nichts
  davon selbst: eine neue Regel für Einträge gehört nach `etb/` (`etb/eintragPruefung.ts`).
  - **Nach Enter schreibt man sofort weiter** (LLH-2685, Ausnahme von „Solange gespeichert wird …“):
    Die Zeile steht gleich auf einem neuen Entwurf, der gesendete bleibt im Gerätespeicher, bis der
    Server antwortet; das Gesendete kennt sie selbst. Weitere Drücke reihen sich dahinter ein
    (`kette`), doppelt geht nichts hinaus, die Entwurfs-id ist die `client_id`. Abgelehnt und noch
    nichts Neues da, kommt er zurück; sonst steht er als „Vorheriger Eintrag nicht eingetragen“ mit
    „Zeigen“ daneben. Die Schnellerfassung des ETB hält es genauso.
  - **Beiseitelegen statt Reiter** (`SchreibBeiseite.tsx`): Schließen behält den Entwurf, „Neuer
    Eintrag“ legt ihn beiseite, „1 beiseite“ holt ihn zurück; ab zwei steht eine Liste zur Wahl. Jede
    Zeile ist dort eine Taste mit Uhrzeit, Anfang und „Zurückholen“, „Verwerfen“ steht ohne Rahmen
    daneben. Es ist immer nur einer offen. Der Entwurf sagt es selbst (`beiseite`, auch nach
    dem Neuladen): Wen nur etwas anderes unterbrach (`wartet`), der kommt danach von selbst zurück, wer
    von Hand beiseiteliegt, erst auf Druck. Jedes Verwerfen fragt nach.
  - **Eine Berichtigung ist ein eigener Entwurf** (`berichtigt`) und überschreibt den begonnenen Eintrag
    nie. Sie übernimmt Von, An, Weg und den Wortlaut, kennt keine Art, keine Textbausteine, kein „@“ und
    keinen Meldungseingang und geht nur mit Bezug hinaus. Ohne Änderung ist „Eintragen“ gesperrt und
    sagt warum; dann entfällt sie, sobald jemand schließt oder weitergeht, sonst nähme sie den nächsten
    Eintrag auf. Wer berichtigen darf, sagt `darfBerichtigen` (`etb/berichtigen.ts`); sonst fehlt die
    Taste.
  - **Seiten öffnen „Eintragen“ nur über `useEintragen()`** (`eintragenKontext.ts`): `open()` für einen
    Eintrag, `open({ berichtigt })` für eine Berichtigung. `null` heißt, hier trägt niemand ein, und die
    Taste der Seite fehlt.
  - **Was hinausgeht, angenommen oder verworfen ist, gehört keiner Fläche mehr**
    (`etb/entwuerfe/unterwegs.ts`, Regel in `etb/AGENTS.md`), auch wenn der Gerätespeicher es noch kennt
    und die Zeile inzwischen neu aufgebaut ist. Sonst stünde derselbe Eintrag zweimal im Tagebuch.
  - **„Eintragen“ hängt nicht an der Höhe.** Es fehlt nur ohne Schreibrecht, im abgeschlossenen
    Einsatz, am Gerät, auf der Druckseite des ETB und wo `hasZeitlinie` nein sagt. Wo es steht, rechnet
    `planeUnten` (`schreibzeileKern.ts`): am Rechner die Zeile; wird der Schirm niedriger, weicht erst die Zeitlinie,
    dann wird aus der Zeile eine Taste im Kopf; sonst neben „Als Nächstes“ oder bei den Bereichen, wo
    es Festes nicht höher macht. Wer an Kopf, Zeitlinie oder Zeile die Höhe ändert, misst die
    Schwellen neu (`e2e/lebenslinie-schreibzeile.spec.ts`).
  - **Zu auf Seiten mit Angaben zu Personen** (`isZu`: Personen, Chat, Infotelefon): Die Felder gehen
    erst auf Druck auf. Eine neue solche Seite gehört in `ZU`.
  - **Sie nimmt den Fokus nie von selbst**, und Enter trägt nur ein, wenn er in ihr steht. Zwischen Druck
    und Antwort des Servers kann er längst woanders arbeiten: Eine Antwort bewegt ihn nur, wenn er noch
    in der Zeile oder nirgends steht (`isFokusFrei`). Die eigene Prüfung vor dem Senden darf ihn setzen.
  - **Eine Antwort schließt nur das eigene Blatt**, nie eines, das inzwischen aufging.
  - **Eine Ablehnung steht, wo die Zeile zu ist, an der Taste** (Dreieck und Rahmen in
    `rottext`, Name „Entwurf nicht eingetragen“; ein begonnener Entwurf hat den Rahmen in `text`), bis
    der Eintrag sich ändert, auch im ETB, oder die Zeile ihn noch einmal sendet. Die Quittung mit dem
    Grund geht nach zehn Sekunden. Der Rahmen hält sie je Entwurf (`useAblehnungen.ts`), denn auf Seiten
    ohne die Zeile gibt es diese nicht. Grenzen: Eine zweite Ablehnung im ETB ändert den genannten Grund
    nicht; nach Neuladen oder dem Weg über Einsatzliste oder anderen Einsatz steht der Entwurf als
    begonnen da. Nur dass aus ihm schon ein Eintrag im ETB steht (409), trägt er selbst. Kommt die
    Antwort erst dort an, sagt es niemand.
  - **Was der Entwurf nicht speichert, hält der Rahmen**, je Entwurf: gewählte Dateien
    (`EntwurfsDateienContext`, `etb/entwuerfe/useEntwurfsDateien.ts`) und eine unlesbare Zeit. Nach
    einem Neuladen ist beides weg. Der Entwurf merkt sich aber die Namen der Dateien (`datei_namen`) und
    die Nummern der schon hochgeladenen (`hochgeladen`, `etb/AGENTS.md`): Diese sind weiter da. Fehlt eine,
    steht „Nach dem Neuladen fehlt: …“ da, auch zugeklappt, und „Eintragen“ hält an, bis jemand
    sie wieder wählt oder „Weglassen“ drückt. Der Halt (`dateien.halt`) ersetzt den Satz an seiner
    Stelle und wird angesagt; am Text steht er nicht noch einmal.
  - **Ein Eintrag geht nie ohne seine gewählten Dateien hinaus** (`dateiSperre`, `SchreibDateien.tsx`):
    Erst laden sie hoch (`etb/anhaenge.ts`), dann geht der Eintrag mit ihren Nummern. Ohne Netz und am
    Spiegel hält die Zeile an und sagt es; wer ohne sie eintragen will, entfernt sie. Scheitert das
    Hochladen oder wird der Eintrag abgelehnt, bleiben Text und Dateien stehen; nach einem
    Teilausfall lädt der nächste Versuch nur den Rest.
  - **Die Dateiwahl gehört dem Entwurf, der beim Druck offen war** (Regel in `etb/AGENTS.md`), auch wenn
    die Dateien erst ankommen, nachdem er beiseitelag. Solange sie offen ist
    (`isDateiwahlOffen`), schließt eine Antwort das Blatt nicht, und ein abgelehnter Eintrag wartet mit
    „Zeigen“. Ist der Entwurf schon hinaus, sagt die Quittung, dass die Datei nicht angehängt ist.
  - **Die eigene Stelle** (`useEigeneStelle.ts`, unter „Dazu“) ist dieselbe Einstellung wie im ETB, hier
    ein Name für Von und An. Sie kommt erst beim Senden in den Eintrag, nie in den Entwurf. Ohne sie
    fragt die Zeile beide Felder.
  - **Textbausteine, „/“ und „@“** benutzen die Kerne aus `etb/` (`schnellerfassungModell.ts`). Ein
    Baustein kommt an die Schreibstelle und ersetzt nichts Getipptes. Seine Lücken stehen als `[Ort]`
    im Text (`luecken.ts`), Tab führt zur nächsten; mit offener Lücke hält das erste Senden an, die
    Taste heißt dann „Trotzdem eintragen“.
  - **Seltenes steht unter „Dazu“** (`SchreibDazu.tsx`, Regel S39): Meldeweg, Veranlassung,
    Meldungseingang, Textbaustein, Datei, eigene Stelle und „Verwerfen“, in der Zeile und im flachen
    Fenster auch „Neuer Eintrag“. Was gesetzt ist (`getGesetztes`), steht auch
    zugeklappt als Feld da, damit nichts ungesehen mitgeht; ein geleertes Feld bleibt, bis der Fokus es
    verlässt. Ein neues Feld kommt in `DazuFeld`, `getGesetztes` und `SchreibDazu`. Der Meldungseingang
    kennt an, aus und die Vorgabe; eine Wahl von Hand überdauert den Wechsel der Art und endet mit dem
    Senden. Er fehlt, wo die Art keinen hat, und steht ohne Recht oder Modul aus, mit dem Grund. In der
    Zeile liegen die Felder über dem Text auf der Seite, im Blatt darunter, im flachen Fenster steht
    die Taste im Kopf: Die Sendetaste bleibt immer im Bild, und der Rand rückt nicht.
  - **Was über der Zeile aufgeht, deckt die Zeitlinie nicht zu**: „Dazu“, die Liste der beiseitegelegten
    und die Hinweise stehen über ihr (`.ll-schreibfeld-nah`, `--ll-linie` in `Rahmen.css`). Nur ein
    mehrzeiliger Text wächst über sie. „Dazu“ rollt in sich, bevor es unter den Kopf käme.
  - **Eine Liste in „Dazu“ steht im DOM und auf dem Schirm hinter ihrer Taste**, nie per `order`
    verschoben: Tab geht den Weg, den man sieht.
  - **Öffner und Sendetaste heißen nie gleich:** „Eintragen, neuer Eintrag“ klappt auf, „Eintragen“ sendet.
  - **Mit der Bildschirmtastatur** weichen Zeitlinie und Bereiche, die Felder stehen über ihr
    (`Unten.tsx`, `--ll-tastatur`).
  - **Im flachen Fenster** (unter 500 px Höhe: 200 % Zoom, Handy quer) reicht das Blatt vom Kopf bis
    an den Rand. Die Bereiche liegen unsichtbar darunter und behalten ihren Platz (`visibility`, nie
    `display: none`: sonst rückt beim Schließen alles, was auf dem Rand klebt). „Eintragen“ steht im
    Kopf vor „Schließen“ (`isFlach`), Zeit, Art, Von und An teilen sich eine Reihe, der Text bekommt
    den Rest und mindestens zwei Zeilen; mit Handschuh stehen die Namen neben den Feldern. Kein Feld
    steht ohne sichtbaren Namen.
- **Der Platz der Quittung steht auf jeder Seite des Rahmens** (`Unten.tsx`), über den Feldern oder der
  Zeitlinie, so rückt nichts. Wer weiterschreibt oder auf sie drückt, schiebt sie weg. Am Tagebuch gibt
  es kein „Zurücknehmen“, nur „Berichtigen“ (`handlung`), solange sie steht. Es fehlt ohne Nummer
  (vorgemerkt, beantragt) und auf Seiten, auf denen `useEintragen()` nichts öffnet.
  - **In den ersten 400 ms schiebt sie kein Druck weg, und keine ihrer Tasten gilt:** Schließt eine
    Taste ihr Blatt, liegt die Quittung an deren Stelle, und der zweite Tipp träfe sie.
  - Am Handy wächst sie mit ihrem Text nach oben. Steht dort eine Ablehnung, liegt sie über ihr auf der
    Seite, bei offener Akte in eigener Höhe darunter: Deren Tasten deckt sie nie zu.
  - **Wo weder Zeile noch Zeitlinie steht, bekommt sie zehn Sekunden eine eigene Reihe über den
    Bereichen**, auch wenn Festes damit kurz über dem Viertel oder Drittel liegt. Auf den Bereichen läge
    sie dem Weg in ein anderes Modul im Weg. Sie liegt dort auf der Seite, ohne Platz zu nehmen:
    `--lfh-rahmen-unten` bleibt, sonst rückte alles, was eine Seite auf den Rand klebt. Ein Blatt, das vom
    Kopf aus aufgeht, liegt über ihr. Ist das Blatt „Eintragen“ offen, liegt sie auf dessen Feldern, nie
    auf der Taste, die sendet.
  - **Sie verdeckt nie eine Taste, die jemand gerade geöffnet hat:** Das Öffnen der nächsten Akte oder
    eines Formulars beendet sie (`useEndQuittung` in `Seite.tsx`), auch für die Alarme. Mit
    „Zurücknehmen“ bleibt sie stehen, solange sie auf dem Rand liegt; liegt sie auf der Seite, geht sie
    auch dann, denn der Rückweg bleibt am Eintrag. Kommt sie erst, wenn schon eine Akte offen ist, und
    läge sie dort auf der Seite, wird sie nur angesagt, bis die Akte zu ist (`Rahmen.css`).
  - **Eine Ablehnung geht nicht ungelesen verloren, solange der Rahmen des Einsatzes steht**
    (`bausteine/Ablehnung.tsx`): Ist ihr Formular schon zu, steht sie im Rahmen, bis jemand sie schließt,
    das Formular wieder öffnet oder dieselbe Eingabe doch gelingt; keine Frist, keine andere Akte und
    keine andere Quittung beendet sie. „Öffnen“ führt zum Formular mit seinem Entwurf. Weil sie bleibt,
    nimmt sie eigenen Platz über der Zeitlinie. Es steht die neueste, nach „Schließen“ die nächste. Das
    Öffnen räumt nur, was dastand (`openForm`) oder die Akte selbst zeigt; eine zweite desselben
    Formulars rückt nach. Die Schreibzeile hat ihren eigenen Weg.
    - Gelesen ist sie im Formular erst nach einer Sekunde, in der es vorn stand (`useFormular`): Hinter
      den Alarmen und im verdeckten Fenster zählt die Zeit nicht, auch nicht, wenn der Wechsel zu einer
      anderen Seite schon bestellt ist und nur ihr Laden die alte noch im Bild hält (`useBestellterWechsel`).
    - Nie stehen „eingetragen“ und „nicht eingetragen“ für denselben Vorgang nebeneinander: Ein Formular
      ruft `beginSenden` vor jedem Senden und `meldeErfolg` beim Gelingen.
    - Grenze: Beim Wechsel in einen anderen Einsatz und auf dem Weg aus dem Einsatz endet jede Ablehnung
      mit dem Rahmen, auch eine, die noch dasteht. Kommt die Antwort erst danach, sagt es niemand.
  - **Sie ist eine Reihe hoch.** Ein langer Text endet mit „…“ und wird ganz vorgelesen; was länger gilt
    als zehn Sekunden, steht deshalb noch an einem anderen Ort. Am Handy ist die Reihe zu schmal: Dort
    bricht der Text um und wächst nach oben über die Seite, außer er steht schon woanders ganz
    (`isKurz`, die Ablehnung der Schreibzeile). Nur ein gescheitertes Zurücknehmen bleibt stehen, zeigt
    seinen Grund ganz und nimmt dafür eigenen Platz.
- **Der Betrieb der Alarme läuft einmal je Rahmen**, im `AlarmeProvider` (`rahmen/AlarmeContext.tsx`):
  Ton, Meldungen des Betriebssystems, Abgleich, Boden der Helligkeit. Kopf, Zeile und Blatt lesen
  `useAlarmeImRahmen`. Gemeinsam ist der Betrieb (`alarm/useAlarmBetrieb.ts`): Alter und neuer
  Rahmen rufen gleich, und ihre Meldungen des Betriebssystems ersetzen sich über denselben `tag`. Der
  Ton ruft je Tab, in beiden Rahmen.
- **Gesehen ist nicht erledigt** (Regel 22): „Gesehen“ und „Öffnen“ leeren nur die Alarmzeile. Das
  Zeichen im Kopf zählt alle offenen und bleibt gefüllt, bis jeder jemanden hat; dann ist es umrandet.
  Offen bleibt auch, was niemand übernehmen kann, bis seine Ursache weg ist: beim Server
  `erledigt_at` (`ends_when_seen`, `src/AGENTS.md`, „Offene Alarme“), beim Unwetter das Ende der
  Warnung (`wetter/offeneUnwetter.ts`). Wo „Ich übernehme das“ fehlt, sagt das Blatt, wodurch er endet.
- **Die Eingänge im Kopf und im Blatt sind dieselben:** Oben fehlt aus dem Verlauf nur der Alarm, der
  dort offen steht, nicht der Hinweis zur selben Sache; den räumt „Eingänge gelesen“. Ein nie
  gesehener Alarm, der vorbei ist, steht nur im Blatt, unter „Neu“ als „Alarm vorbei“; dieselbe Taste
  räumt ihn, die Zahl im Kopf zählt ihn nicht.
- **Die Alarmzeile sagt ab 768 px, was passiert ist:** Der Text bricht um, bevor er endet, unter
  1366 px neben Wort und Zeit auf bis zu drei Zeilen. Höher als ihre Tasten wird sie ab 768 px nicht.
  Am Handy ist sie eine Zeile aus Wort, Zeit und dem Anfang des Texts, damit ein neuer Alarm beim
  Tippen nur um eine Zeile schiebt (Regel 12); ein Druck zeigt die Alarme im Platz, dort stehen der
  ganze Text, „Öffnen“ und „Gesehen“ (LLH-2708). Titel und Angabe trennt hier ein Komma (`titelMit` mit
  Trenner), im alten Rahmen ein Mittelpunkt.
- **Das Gerät macht keinen Stand jünger:** „Gesehen“, „gelesen“ und jeder eigene Schritt an den
  Kräften ändern geladene Listen nur über `api/replaceDaten.ts`, nie über `setQueryData`: Stand, Fehler
  und „neu abzurufen“ bleiben. Wer danach einen Abruf abbricht, nimmt `cancelAbruf` von dort, sonst steht
  wieder der alte Wert da. Wo ein Schreibweg auch der alten Oberfläche dient, wählt der neue Rahmen
  `STAND_BLEIBT` (`kraefte/datenWeg.ts`); dort bleibt es bei `ALS_GELADEN`. Ein Ruf, den die Liste nicht nennt, bleibt, bis eine
  Antwort auf eine spätere Frage ihn kennt oder für erledigt erklärt. Was zuerst kam, sagt die laufende
  Nummer (`alarm/reihenfolge.ts`), nie die Uhr des Geräts: Sie lässt sich stellen.
- **Je Einsatz ein eigener Rahmen:** `EinsatzRahmenWahl.tsx` gibt ihm die Einsatz-ID als `key`. Was
  darunter gemerkt ist (Rufe, offenes Blatt, Entwurf einer Akte), geht so nie in den nächsten
  Einsatz mit; ein Hook braucht dafür keine eigene Sperre. Nur was außerhalb liegt, trägt seinen
  Einsatz selbst: Einträge der Alarmzone (`einsatzId`) und das Gedächtnis der Unwetter.
- **Ein unbekannter Stand ist keine Ruhe:** „Kein Alarm“ steht nur bei `zustand === 'aktuell'`. Ohne
  Antwort, ohne Netz und ohne Live-Strom steht „?“ im Kopf, auch hinter einer Zahl, und der Grund im
  Blatt; nach der Rückkehr gilt der Stand erst mit der Antwort auf eine neue Frage (`frageNeu`,
  über den Sammler des Einsatzes). Für die Eingänge gilt dieselbe Weiche
  (`isAlt` aus `useAlarmeImRahmen`). Sind die Übernahmen nicht aktuell, gilt jeder Alarm als einer
  ohne Bearbeiter: gefüllt, „nicht abrufbar, wer es hat“. Übernehmen, Verlängern und Abgeben gehen
  nur mit Netz und sagen das; „Gesehen“ wird vorgemerkt.
- **Der Warnstand entsteht an einer Stelle**, `readWarnstand` (`wetter/warnstand.ts`, Tabellen in
  `warnstand.test.ts` und `useAlarme.test.tsx`): `laedt`, `unbekannt` oder `bekannt`. Ob ein Alarm
  offen ist oder gerade wieder gefragt wird, ändert ihn nicht. Unbekannt ist er, wenn die Quelle
  ausgefallen, der Stand zu alt, der Abruf zum zweiten Mal oder die Modulfreigaben gescheitert sind
  (`useFailures`, nie `isError`: Das setzt TanStack ohne Stand bei jeder Nachfrage zurück); bis zum
  zweiten Mal lädt er. Lädt er, sagen es Name und Blatt; „?“ steht erst bei `unbekannt`, mit
  „Unwetterwarnungen nicht abrufbar“ (`warnstandUnbekannt`). Was der Browser sich gemerkt hat, gilt in
  beiden Fällen als „nicht aktuell“ weiter, bis zu seinem Ende. Ohne Einsatzort oder ohne das Modul
  gibt es keine Warnungen, das ist kein Ausfall. Scheitert der Abruf danach, ist der Stand
  trotzdem unbekannt: Inzwischen kann ein Ort gesetzt sein.
- **Wird der Einsatzort gesetzt oder verlegt, gilt die alte Wetterantwort nicht mehr**
  (`wetter/useOrtsstand.ts`): `ort_seit` der Antwort ist älter als der Vermerk am Einsatzkopf. Der
  Rahmen fragt sofort nach, bis dahin lädt der Warnstand. Mit der Antwort, spätestens nach dem zweiten
  Fehlversuch, vergisst der Browser die Warnungen des alten Orts; ein ungesehener Ruf zählt nur weiter,
  wenn dieselbe Warnung auch am neuen gilt (`leaveAltenOrt`).
- **Unter dem Finger wechselt kein Alarm:** Die Zeile hält den gezeigten, das Blatt seine Reihenfolge,
  solange es offen ist, und klappt keine Gruppe auf oder zu. Rückt trotzdem etwas, auch nur eine Zeile
  wie „nicht aktuell“, nehmen die Tasten 400 ms nichts an
  (`useBestaetigungsRiegel`).
- **Eine umgestellte Seite steht in `NEUE_MODULE`** (`rahmen/navigation.ts`), sonst beginnt sie beim
  ersten Laden nachts in Dämmerung. Wächter: `neueModule.guard.test.ts`.
- **Kein Balken, keine Großbuchstaben** (Regel 10 der Spec): Im neuen Rahmen trägt nichts eine farbige
  Kante an nur einer senkrechten Seite und kein Etikett Großbuchstaben oder Sperrung, auch nicht auf
  alten Seiten, in Dialogen und in Blättern. Groß bleibt nur das Kennzeichen ÜBUNG. Erlaubt sind eine
  neutrale Trennlinie von 1 px, ein Ring ringsum, die Linien von Organigramm und Zeitlinie und
  Diagrammbalken.
  - **Eine Quelle:** `theme/randkante.ts`. Jeder Helfer schreibt den bisherigen Wert als Rückfall einer
    CSS-Variablen; `Rahmen.tsx` setzt `data-lfh-rahmen="neu"` an `<html>`, erst damit gelten die Werte
    in `theme/sprache.css`. Der alte Rahmen, Druck und Gerätehülle bleiben, wie sie sind; Großbild und
    Druckansicht nehmen die Werte mit `BISHERIG` zurück. Regeln in `frontend/AGENTS.md` und
    `etb/AGENTS.md`, die eine Kante verlangen, gelten für den alten Rahmen.
  - **Was die Kante sagte, steht als Zeichen und Wort da:** `Status` oder `stattKante` vor dem Wort,
    Alarm ▲, Achtung ◆ (im alten Rahmen ▮). Alarm steht dazu auf seiner getönten Fläche (`alarmGrund`),
    Achtung nur, wo sie schon eine hat. Gewähltes trägt Auswahlfläche oder Ring. Scheitert das
    Schreiben an einer Zeile, nennt `components/KantenWort.tsx` es dort.
  - **Wächter:** `theme/randkante.guard.test.ts` (Quelltext, Ausnahmen mit Grund) und
    `e2e/lebenslinie-ohne-balken.spec.ts` (berechnete Stile auf jeder Seite, Handy und Rechner).
- **Ruhige Gestalt** (Regel 10 der Spec): Auf jeder Seite im neuen Rahmen, auch einer alten, gilt:
  - **Zahl und Wort lesen sich als Satz:** `Kennzahl` zeigt die Zahl höchstens eine Stufe über der
    Lesegröße. Ein Band sind Mengen und liest sich „13 unbearbeitet“, am Handy als eine Zeile;
    `alsInhalt` sind Angaben zu einer Sache und lesen sich „Kapazität 80“, am Handy untereinander.
    `titel` beginnt groß, `wort` ist seine Form im Satz („offene Rückrufe“). Ein Ziel ist
    unterstrichen, Alarm behält Zeichen, Wort und Fläche. Auch außerhalb von `Kennzahl` steht keine
    Zahl allein über 18 px (`e2e/gestalt-kern.ts`, `riesenzahl`).
  - **Kein Kasten im Kasten:** In einem Paneel hat nichts einen zweiten Rahmen oder Grund
    (`innenRahmen`, `innenGrund` in `theme/randkante.ts`), Rasterzellen haben keine Fugen. Abstand oder
    eine Linie von 1 px trennt. Bedienelemente, Tabellenzellen, `Status` und `Marke` sind kein Kasten,
    ebenso Zeichnung und Karte (Grundriss, Organigramm, Kartenausschnitt).
  - **Keine Mittelpunkte zwischen Angaben:** Komma, Abstand oder eigene Zeile, vorgelesen getrennt. Wer
    eine Kette baut, nimmt `Kette`, `useTrenner`, `KopfKette` („Einheiten: 2 ohne Ausgabe“) oder
    `WortMitZahl` („Mit Ausgabe (3)“) aus `components/instrument/kette.tsx`. Kopf, Paneel
    und Kennzahl setzen eine fertige Kette selbst um. Ein Mittelpunkt in `title` bleibt.
  - **Was ein Mensch geschrieben hat, bleibt Zeichen für Zeichen stehen** (Meldungstext, Tagebuch, Name,
    Ort, Funkrufname), auch ein Mittelpunkt darin: Das Tagebuch hat Beweiswert. `Zeitachseneintrag`,
    `Status` und `AlarmZeile` ändern deshalb nichts; der Aufrufer setzt nur seinen Trenner
    (`useTrenner`). In einer `Kette`, einer Notiz oder am Paneelkopf steht solcher Text in `Wortlaut`,
    in der `meta` der `EinsatzSeite` als Liste der Teile. Wächter: `components/instrument/wortlaut.test.tsx`.
  - **Eine Quelle:** `useRuhigeGestalt()` (`einsatz/neuerRahmen.ts`) schaltet das DOM, der Schalter an
    `<html>` die Fläche. Im alten Rahmen, im Druck, an der Gerätehülle und im Großbild
    (`BisherigContext`) steht beides wie bisher.
  - **Wächter:** `e2e/lebenslinie-ohne-balken.spec.ts` (`findeGestaltbefunde`) auf jeder Seite; was noch
    umzubauen ist, steht dort in `OFFEN` und geht mit dem Umbau.
- **Am Handy** (`isAmHandy`: unter 768 px Breite oder 500 px Höhe) erfahren alte Seiten vom neuen Rahmen nur
  über `useHandyRahmen` (`einsatz/neuerRahmen.ts`):
  - **Der erste Eintrag einer Liste steht höchstens 300 px unter dem oberen Rand** (390 × 844 und
    360 × 800, Hand „hand“, ohne Alarm). Eine benannte Ausnahme: Kräfte als Personen 345.
    Eine Grenze wird nicht gehoben, die Seite wird kürzer. Wächter:
    `e2e/lebenslinie-handy-seiten.spec.ts`; eine neue Listenseite kommt dort dazu.
  - **Die eine Primäraktion steht unten beim Daumen:** `haupt` der `EinsatzSeite`, oder `HauptPlatz`, wo
    die Taste nicht im Kopf steht. `isHauptImKopf` nur, wenn sie mangels Recht oder Modul auf Dauer
    gesperrt ist: Dann steht sie beim Grund, und unten bleibt „Als Nächstes“.
  - **Filter, Sortierung und Ansicht** gehen in `components/FilterBereich.tsx`: Die Suche bleibt
    stehen, alles andere liegt hinter einer Taste (`FilterKnopf`), jede gesetzte Wahl steht als Text mit
    „aufheben“ da. „Filter (n)“ zählt nur, was Einträge verbirgt (`isEinschraenkung`). Verbirgt
    schon die Vorgabe etwas, steht sie als Text ohne „aufheben“ da und zählt nicht („Status: Offen
    (1 von 2)“, `buildVorgabeWahl`), außer der Kopf zählt es auf („1 Entwurf, 1 freigegeben“). Nie zwei
    „Filter“ auf einer Seite: Trägt der Kopf die Taste, bekommt der Bereich `isOffen`.
  - **Zahlen über einer Liste** sind eine Zeile (`.lfh-zahlenzeile`), die in sich rollt. `hasZiele`
    hält ihre Höhe, wo eine Zahl erst mit den Daten zum Ziel wird. Ein `KlappBand` gibt es hier nicht:
    Die Zeile kostet weniger als seine Klappe.
  - **Eine Tabelle ist eine Liste:** `Datensicht` nimmt den Kartenzweig auch bei `form="tabelle"`. Ein
    Blatt von unten bekommt `styles.section.maxHeight: '100dvh'`, sonst steht „Schließen“ über dem Rand.
- **Bereiche und Module** kommen aus `rahmen/navigation.ts` (Registry, Freigaben, Zähler). Es zählt
  nur, was Arbeit ist, kein Bestand. Gesperrt bleibt stehen und nennt den Grund, ausgeblendet fehlt.
  „Einheiten“ fehlt, wo „Kräfte“ offen steht: Beide sind dort eine Seite.
  In der Leiste unten steht das Schloss am Zeichen, nie vor dem Wort: Dort ragte „Kommunik.“ hinaus.
  Die Module der Ortszeile stehen alle da oder keins, gemessen am breitesten Bereich samt
  „Mehr“, auch wo es fehlt, damit sie beim Wechsel des Bereichs nicht kippt.
- **Übung und Kopie** stehen als `EinsatzMarke` neben dem Namen, ungekürzt; zuerst kürzt der Name, in
  der Mitte und immer mit Auslassungszeichen. Reicht der Platz nicht für beide Enden, bleibt der Anfang.
- **Blätter des Rahmens** (Module, Einsatzmenü, Umstände) nehmen `Blatt` und `BlattKnopf`: höchstens
  eines offen (`useBlaetter`), Tab und Esc aus `useBlattTasten`, der Fokus kehrt ohne Bildlauf
  zurück. Eine Weiterleitung schließt keins: Wer ein `<Navigate>` setzt, gibt ihm
  `weiterleitungStand(location.key)` mit (`routing/platzAdresse.ts`, LLH-2712). Ein Blatt beginnt bündig unter dem Kopf oder ganz unter der Ortszeile, nie mitten in ihr.
  Eines, das von unten aufgeht, wird dafür niedriger. Was seine Lage misst, nimmt `useLage`: Es misst
  auch beim Rollen und unter einem neuen Band.
- **DINish lädt erst mit dem neuen Rahmen:** nur über `loadLebenslinieSchrift` (`schrift.ts`), nie
  über `theme/schriften.ts`; Herkunft und Größe in `assets/fonts/LIESMICH.md`.
- **Importgrenze:** `antd` nur in `bausteine/`; `components/`, `pages/` und `theme/tokens` nur, was
  `UEBERGANG` in `grenze.guard.test.ts` mit Begründung nennt, ebenso jede `.tsx` aus `alarm/`,
  `auth/`, `command-palette/`, `einsatz/`, `erinnerung/`, `hilfe/`, `instanz/`; `style=` nur in `bausteine/`; kein
  Baustein nimmt `style`, `className`, `color` oder `size` als Prop.
- **Fremde Änderung an einer `Angabe`:** `onUebernehmen` schickt den gesehenen Wert mit. Bei 409
  `veraltet` liest der Aufrufer den Stand frisch und lehnt mit `AngabeKonflikt` ab; ein anderer
  Fehler geht unverändert weiter.
- **Höchstens eine gefüllte Taste:** Steht eine im Platz, treten die der Ortszeile und des Inhalts zurück
  (`Seite.css`). Steht Text in der offenen Schreibzeile, ist nur ihr „Eintragen“ gefüllt: Der Rahmen
  sagt es allen über `TastenRuheContext` (`bausteine/tastenRuhe.ts`), keine Taste fragt im DOM nach.
  Unter mehreren begonnenen `Angabe`n ist nur die zuletzt getippte
  gefüllt (`letzteEingabe.ts`), und im Fuß der `Akte` tritt die Haupttaste dann zurück. Ein neuer
  Baustein mit eigener Eingabe meldet sich dort an.
- **Esc gehört der innersten Fläche:** `Angabe`, `Rueckfrage` und `Menue` halten es mit
  `stopPropagation` an, sonst schlösse es auch die `Akte`. Eine `Akte` bekommt je Ding einen eigenen
  `key`, damit der Fokus zum richtigen Auslöser zurückkehrt. Der Auslöser ist, was zuletzt gedrückt
  wurde (`ausloeser.ts`), nicht `document.activeElement`: Safari fokussiert eine getippte Taste nicht.
- **Eine `Rueckfrage`** steht in einer umbrechenden Reihe oder einem Block, sonst rückt „Behalten“
  vom alten Platz.
