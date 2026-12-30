# Gekoppelte Geräte und Funktionsansichten — Regeln

Gilt für `frontend/src/geraet/` und die Gerätezweige der geteilten Seiten (UHS-Detail, Grundriss,
Aufnahme, Personendetail), Client und Server (`src/geraet/`), ergänzt `frontend/AGENTS.md`. Pfade
relativ zu `frontend/src/` bzw. zur Wurzel. Specs: `geraete-kopplung`, `funktionsansichten`,
`feldgeraet-bedienung`, `lagemonitor` (LFH-892); Herleitung (`design.md`, D1–D11):
`openspec/changes/archive/2026-10-05-lfh-892-funktionsansichten-geraete/`.

- **Die Schranke steht beim Server, die Oberfläche verengt nur.** Je Ansicht eine Routenliste in
  `crates/lifeline-fuehrung/src/geraet/mod.rs` (was fehlt, ist verboten; anderer Einsatz 404), die Stellenbindung in
  `crates/lifeline-einsatz/src/geraet/stelle.rs` (fremde Stelle oder Person 404, Buchung in eine fremde Stelle 403). Im
  Client blendet `geraetDarf`/`useGeraetDarf` (`geraet/geraetSicht.ts`) nur aus, was der Server
  ablehnt. Eine neue Fähigkeit beginnt mit Listeneintrag und Test in `tests/geraet_kopplung.rs`,
  erst dann `geraetDarf`.
- **Stellenbindung je Art** (LFH-1040, LLH-1048, LLH-1579): UHS, Betreuungsstelle,
  Bereitstellungsraum, Einsatzabschnitt, Verpflegungsstelle und Einheit haben je eine Spalte in
  `geraet_kopplung` (Migration 0286, höchstens eine gesetzt); `Funktionsansicht::stellenart` nennt die Art,
  `GeraetKontext.stelle` die Stelle. Die Helfer in `stelle.rs` gelten streng: ein Gerät, das
  nicht an eine Stelle genau dieser Art gebunden ist, sieht keine (`sicht` → `Keine`), Personen
  nur über `sichtbare_personen` / `fordere_person` seiner Art. Wer eine Route mehreren Ansichten
  öffnet, filtert über diese Helfer, nie über `ctx.geraet.is_none()`. Ein aufgelöster Abschnitt
  widerruft seine Kopplungen, ebenso eine aufgelöste oder stornierte Einheit (`aufloesen_tx`,
  vor dem Löschen; die Kopplung ist keine Spur, `ON DELETE SET NULL` leert nur die Bindung); eine
  aufgelöste UHS, ein aufgelöster BR und eine aufgelöste Verpflegungsstelle nicht. **Einzige wahlweise Stelle ist die Verpflegung**
  (`stelle_wahlweise`, LLH-1024 F7, `AnsichtAuswahl.stelle_pflicht = false`): ohne Stelle bleibt
  das Gerät einsatzweit. Ihre Handler fragen `sicht_wahlweise` / `ziel_stelle_wahlweise`, nie die
  strenge `sicht`; eine neue wahlweise Ansicht braucht dieselbe Entscheidung in jedem Handler.
- **Abschnittsansicht** (LFH-1043): der Bereich ist der Teilbaum des gebundenen Abschnitts samt
  seiner Einheiten (`crates/lifeline-fuehrung/src/geraet/abschnitt.rs`, je Anfrage neu berechnet). Seine Einheiten sind, wer
  im Teilbaum steht (LLH-1744): aktive Einheiten mit wirksamem Abschnitt im Teilbaum, also auch eine
  Untereinheit ohne eigenen Abschnitt unter einer Einheit dort; sie gilt für Liste, Stärke, Absender
  und Quittung wie ihre Obereinheit. Die Liste der Startseite ordnet und beschriftet nach dem
  wirksamen Abschnitt und zeigt je Einheit die eigene Stärke. Listen filtern über
  `abschnitt::bereich`, Aufträge im SQL (`AuftragFilter.bereich`, sonst stimmt das Blättern
  nicht); Fremdes ist 404, ein fremder Meldungsabsender 403, ohne Angabe meldet der Abschnitt.
  Quittiert wird nur die eigene Empfängerzeile (`darfQuittierenFuer` an `AuftragKarte`).
  Einsatzbefehle (LLH-1190) liest und quittiert das Gerät über die geteilten Befehlsrouten, aber
  nur die geltende Fassung mit einem eigenen Verteiler-Eintrag (`routes/befehl.rs`,
  `is_sichtbar_im_bereich`); Entwurf, überholte Fassung und fremder Eintrag sind 404. Im Client
  stehen sie unter den Aufträgen (`geraet/GeraetBefehle.tsx`), „Quittieren“ nur an eigenen
  Einträgen.
  Gefahrenzonen zeigt das Gerät einsatzweit, Bezirke und Skizzen nicht. Einsatzweite Zähler
  (`modul_zaehler.rs`) bekommt es nicht. Die Karte kommt ohne gespeicherte Kartenansicht aus,
  die steht in keiner Routenliste.
- **Einheitenansicht** (LLH-1579, Konzept LLH-1571 S1): ein Handy für genau eine Einheit. Der
  Bereich ist dieselbe Struktur wie beim Abschnitt (`abschnitt::Abschnittsbereich`, Wurzel
  `Wurzel::Einheit`): `einheiten` = nur die eigene, `abschnitte` leer, deshalb sieht das Gerät
  nur Aufträge mit der Einheit selbst als Empfänger, nie die ihres Abschnitts (F4). Handstatus
  nur der eigenen Einheit (`fordere_einheit`, fremde 404), Löschen 403, mit Fahrzeug 422 wie
  überall (F8). Den eigenen Wechsel nimmt das Gerät mit der Quittung zurück (LLH-1986, Regel
  `kraefte/AGENTS.md`, „Quittung und Rücknahme eines Statuswechsels“), auch wenn das „kein
  Status“ herstellt: es macht den Fehlgriff ungeschehen und entscheidet nichts Neues. Meldungsabsender fest die eigene Einheit; nur dieses Gerät darf einen Ort an jede
  Art Meldung hängen (F9, `routes/meldung.rs`), die Karte zeigt ihn als Kartensprung
  (`MeldungKarte`). Kein `zonen`, keine `abschnitte`, keine `befehle`: Startseite ist
  `GeraetAuftraegePage` (ohne Abschnitte und Befehle), dazu `GeraetStatusPage` (Flächen aus dem
  Org-Katalog, „kein Status“ fehlt) und `GeraetMeldenPage` mit `StandortFeld` (einmal
  `getCurrentPosition`, nie `watchPosition`, F3). Ohne Verbindung sperren Aufträge und Status mit
  letztem Stand (`useOhneVerbindung`, nichts vorgemerkt, F5); Melden merkt vor. Die einzige
  Ausnahme von „Geräte bleiben still“ ist `useAuftragsVibration` (F7): kurze Vibration bei einer
  neuen Auftragskennung in derselben Abfrage wie die Seite, nie beim ersten Stand, nie Ton.
  „Gerät koppeln“ am Einheiten-Detail führt über `einsatzEinstellungenPfad(…, 'geraete', {
einheit })` in die vorbelegte Kopplungsmaske (`?einheit=` verfällt nach dem Öffnen).
  **Kontakte** (LLH-1580, K1–K8): `GeraetKontaktePage` mit `LeichterFallModal` (Stelle
  `art: 'einheit'`), drei Ausgänge über `nebenaktionen` des `ErfassungsFormular` (Entlassen, Zur
  UHS, RTW nötig). Der Server erzwingt die eigene Einheit als versorgende, lehnt Personalien ab
  (403), liefert Personen nur der eigenen Einheit und ohne Personalien (`ohne_personalien`) und
  legt bei `rtw: true` in derselben Transaktion die Sofortmeldung an und setzt
  `rtw_angefordert` (nur dann zeigt die Liste den RTW-Stand; `meldung_id` allein ist auch die
  Herkunftsmeldung aus LLH-1567). Der RTW geht nie über die Warteschlange (Server 422 bei
  Queue-Header, Client ruft `legePersonAn` direkt mit fester `client_id`; ohne Netz oder ohne
  Meldungen „RTW über Funk“ gesperrt). UHS-Ziele über `GET …/persons/uhs` (das Gerät hat kein Modul UHS,
  bekommt also kein `uhs`-Ereignis: beim Öffnen frisch laden).
- **Eine Ansicht wird verfügbar, wenn sie fertig ist:** `Funktionsansicht::ist_verfuegbar` erst
  setzen, wenn Routenliste, Stellenfilter, Server-Test und Hülle stehen. Vorher ist das Koppeln
  422, und die Kopplungsmaske bietet nur, was `GeraeteUebersicht.ansichten` nennt;
  `geraetStartPfad` gibt für sie `null`.
- **Betreuungsstelle** (LFH-1041): Personen sind, wer je mit Verbleib „Notunterkunft“ an der
  eigenen Stelle war. Die Aufnahme bucht diesen Verbleib im selben Schritt (Status `betroffen`,
  keine Sichtung, `geraetDarf('person-sichtung')`); sie ändert die Mengenmeldung nicht, nur
  „davon namentlich“. Eine Notunterkunft nur an der eigenen Stelle (sonst 403). Eigene Pfade
  (`GERAET_BETREUUNG_PFADE`, `geraetBetroffene*Pfad`), Meldungen über `geraet/GeraetMeldungen.tsx`
  wie am UHS-Laptop; der Betreuungszähler fehlt wie Personen- und Meldungszähler.
  Die Registrierliste der eigenen Stelle druckt sie (LLH-1616, `GET …/registrierungen/druck` in
  der Routenliste, fremde Stelle 403 vor dem Protokoll, `geraetDarf('registrierliste-druck')`,
  Seite `geraet/GeraetRegistrierlisteDruckPage.tsx`); die Druckansicht einer Person bleibt draußen.
- **Eigene Hülle** (`geraet/GeraeteLayout.tsx`): keine Modulleiste, kein Benutzermenü, keine
  Sprungpalette (`CommandPaletteProvider` öffnet bei `geraet` nicht), kein Org-Strom (`/api/live`
  steht in keiner Liste), kein `EinsatzAnzeigeProvider` (lädt `/settings`, 403), kein Ton
  und keine Benachrichtigung: beide Hüllen öffnen den Einsatzstrom mit `stumm` (Spec
  `benachrichtigungen`, „Gekoppelte Geräte bleiben still“; Nachweis `geraet/GeraetAbschnitt.test.tsx`,
  `geraet/LagemonitorPage.test.tsx`; einzige Ausnahme die Vibration des Einheitengeräts,
  `geraet/GeraetEinheit.test.tsx`). Der Einsatzstrom ist Pflicht: schließt ihn der Server nach einem Widerruf, endet das Gerät ohne
  Neuladen (Nachweis `e2e/geraet-uhs-tablet.spec.ts`).
- **Vorhandene Flächen statt eigener Seiten.** Seiten, die die Hülle einbindet, führen ihre Wege
  über `useEinsatzPfade()` (`routing/EinsatzPfade.tsx`), nie direkt über `personDetailPfad`,
  `uhsDetailPfad` oder `personenAufnahmePfad`. Sprünge in fremde Module (Brotkrumen, Lagekarte,
  Tiere, Schäden) stehen hinter `darf('fremde-module')`.
- **Adressen** unter `/geraet/:id/…` (`geraet*Pfad` in `routing/deeplinks.ts`). `RequireAuth`
  hält ein Gerät dort; `GeraetEinsatzRahmen`, `GeraetUhs` und `GeraetAufnahme` führen fremde
  Einsatz- oder UHS-Kennungen auf die Startseite. Ein 401 führt über die Marke
  `geraet/geraetMarke.ts` (in `GERAETESPEICHER`) auf „Kopplung beendet“, nie auf die Anmeldung.
- **Bediener am Gerät** (LFH-1046, Spec `geraete-kopplung`): Sichtung, Erst-Sichtung, Verbleib,
  Transport, Maßnahme und Verletzung nehmen am UHS-Gerät optional `bestaetigt_personal_id` aus dem
  Einsatzpersonal an (`crates/lifeline-einsatz/src/geraet/bestaetigung.rs`; Aufheben nicht). Die Angabe ist ein
  Datenfeld, keine Anmeldung: keine Sitzung, keine Rechte über die Ansicht hinaus; eine Person
  schickt sie nie (422). Geprüft wird zur Erfassungszeit des Eintrags (Change
  `y18v58dt-pat-kern`, D7): eine danach entlassene Kraft bestätigt einen vorgemerkten Eintrag
  weiter, ohne bestimmbare Einsatzzeit gilt „aktiv jetzt“. Ein vorgemerkter Eintrag nimmt die
  Angabe in der Warteschlange mit. Im Client nur über `geraet/BestaetigtVonFeld.tsx`, ohne
  Vorauswahl; die Hülle hält die Liste beobachtet (`useKeepBestaetigerLoaded`), sonst wäre sie
  ohne Netz leer, sobald der Cache sie nach dem letzten Paneel geräumt hat (nur im Speicher des
  Tabs). ETB-Text und Verlauf nennen „bestätigt: Name“, Erfasser bleibt das Gerät.
- **Ein enger Stand auf der Platte** (ADR-0165, LLH-2493; löst D8 der LFH-892 ab): ein Gerät
  hält nur die Positivliste seiner Ansicht (`GERAET_OFFLINE[ansicht]` in `api/queryKeys.ts`, im
  Einsatz der Kopplung, ein Stellendetail nur für die eigene Stelle, gekürzt wie bei einer
  Person), nie das Detail einer Person; der Lagemonitor hält nichts. Ohne Netz startet es aus
  seinem Kopf in die Ansicht, höchstens bis min(24 h, `laeuft_ab_at`). Was die Liste nicht hält,
  ersetzt die Ansicht durch die Bindung, wo das Schreiben sonst hinge (Kontakte und Melden ohne
  Einheitenliste: `stelle_id` der Kopplung). Keine gemerkte UHS; die
  Schreib-Warteschlange bleibt an (`useOfflineSync` in der Hülle). Ohne Netz merkt das UHS-Gerät
  Aufnahme, Nachsichtung, Verbleib, Notiz, Transport, Maßnahme und Verletzung einer schon
  geladenen Person vor (Spec `feldgeraet-bedienung`). Die Warteschlange hält dafür deren
  Eingaben samt Notiztexten auf dem Gerät, bis sie übertragen oder verworfen sind, wie beim
  Anlegen; auch ein Ende der Kopplung räumt sie nicht (Beweissicherung, Fristen in
  `frontend/src/offline/AGENTS.md`, „Gerätedaten beim Abmelden“). Was nicht im Speicher des Tabs
  geladen ist, geht ohne Netz nicht.
- **Vorgemerktes überdauert die Kopplung** (LLH-1331, Spec `feldgeraet-bedienung`,
  `offline/fruehereKopplung.ts`): jede Kopplung ist ein eigenes Gerätekonto, die Warteschlange
  hängt an der `benutzer_id`. Der Browser merkt sich seine Gerätekonten
  (`lifeline-hub.geraet-konten`, nur Kennungen), geschrieben allein über `uebernimm` im
  `AuthProvider`. Eine bestätigte Gerätesitzung mit gleichem Einsatz, gleicher Ansicht und gleicher
  Stelle bindet die Zeilen früherer Konten in einer Transaktion um (`rebindQueueKonten`), der
  Abgleich sendet, der Server prüft mit den Rechten des neuen Kontos; Erfasser ist das neue Konto.
  Die Übernahme läuft ohne Knopf (Entscheidung Ruben 01.11.2026). Was nicht passt, zeigt nur die
  Gerätehülle als „Aus früherer Kopplung“ (Anzahl, Verwerfen mit Rückfrage), „Kopplung beendet“
  nur als Anzahl; Zeilen von Personen fasst der Weg nie an. Gemerkte Konten werden nie vergessen:
  ein Tab der beendeten Kopplung kann noch einreihen, die Gerätehülle übernimmt solche Nachzügler
  (`adoptFruehereKopplung`, auch vor dem Verwerfen). Kein Serverweg: die
  `client_id`-Wiedergabe ist je Einsatz eindeutig, nicht je Benutzer.
- **Kopfzeile und Navigation** (`geraet/GeraeteKopf.tsx`): Stelle, Gerät, Verbindung und
  Kopplungsende stehen immer, unter einer Stunde mit Wort und Farbe; ohne Netz der jüngste
  Datenstand. Den Namen der Stelle liest `useStellenName` (`geraet/stellenName.ts`) aus der live
  geführten Abfrage der Stelle (Verpflegungsstelle aus `GET …/catering`), `geraet.stelle` aus `/me` nur als Rückfall: die Sitzung lädt nach
  einer Umbenennung nicht neu (LLH-1155). Auch Seitenkopf und Meldungsabsender lesen dort. Die Navigation sitzt am unteren Rand in Daumenreichweite, Ziele mindestens
  `Math.max(56, controlHeight)`. Die Hülle rollt nur in `main`, die Navigation steht direkt
  darunter: eine Inline-Erfassung klebt dort ihren Fuß über ihr (`ErfassungsFormular` mit
  `fussKlebt="seite"`; Aufnahme und Melden), sonst lag „Erfassen“ unter dem Rand, wo die Reiter
  beginnen (LLH-1760). `main` nennt dafür sein Polster in `--lfh-fuss-kante`
  (`seitenfussKante`), sonst rollten Felder in der Lücke darunter durch. Nach „Erfassen“ mit Seitenwechsel
  nennt ein Toast die Quittung, die stehende Quittung geht mit der Seite. Die Dichte folgt dem Gerät (`theme/dichte.ts`), die
  Handschuh-Stufe wählt das Gerätemenü. Eine Übung zeigt das Übungsband direkt unter dem Kopf, im
  Fluss und nicht klebend, der Lagemonitor die Marke in der Statusleiste (Regel: `frontend/AGENTS.md`,
  Rahmen, „Übung“). Fehlt der Einsatzkopf, laden beide ihn alle 30 s nach und nennen nach einem
  Fehler „Einsatzart nicht geladen“.
- **Lagemonitor (Großbild):** feste Kachelung ohne Bildlauf bei 1920 × 1080, Kacheln und Karte
  ohne Bedienung; Kennzahlen mindestens 72 px, jeder Text mindestens 28 px; keine Namen und keine
  Personenkennungen, auch nicht in der Serverantwort (der Einsatzkopf kommt ohne Sachverhalt,
  meldende Stelle und Ortsangabe, `routes/einsatz.rs` `detail`); Datenstand älter als 2 Minuten
  hervorgehoben; Gerätemenü nur nach 3 s Drücken, zu nach 30 s ohne Eingabe. Wirft eine Kachel, fällt nur sie
  aus (`KachelGrenze` in Form `gross`, ohne Knopf, neuer Versuch mit dem nächsten Datenstand;
  Regel in `frontend/AGENTS.md`, „Jede Kachel einer Lagefläche hat ihre eigene Fehlergrenze“).
  Neben `situation-monitor` (unten) hat er genau eine zweite Quelle (LLH-2109): das Livebild der Drohne aus
  dem Video-Proxy `GET …/drone/video/{key}/hls/{*file}`, die einzige Medienroute in seiner Liste.
  Welche Videos es gibt, erfährt er nur aus dem Block `drohne` (`videos`, `stand_at`) derselben
  Antwort; der Block steht nur, wenn die Einsatzleitung an der zugeschalteten Drohnenquelle den
  Schalter „Livebild auf dem Lagemonitor“ eingeschaltet hat (Vorgabe aus, Ein- und Ausschalten
  im ETB) und die Lagekarte im Einsatz sichtbar ist, und nur dann lässt der Proxy ein Gerät
  durch (`routes/drohne.rs::video`). Auf dem Bild können Personen zu sehen sein; deshalb der
  eigene Schalter, und keine andere Ansicht erreicht den Proxy. Die Kachel „Livebild“
  (`geraet/LagemonitorLivebild.tsx`) ist stumm und ohne Bedienung, nennt den Datenstand und
  zeigt ohne Strom „Kein Livebild“ ohne Alarm; mit ihr steht unter der Karte eine Zeile aus
  Livebild und Meldungen über dem nächsten Programmpunkt, der Rest als „+n weitere“ (Entwurf
  `docs/design/2026-11-25-lagemonitor-livebild/`).
  Seine Zahlen kommen nur aus `GET /api/incidents/{id}/situation-monitor` (`crates/lifeline-fachmodule/src/lagemonitor.rs`,
  von den Geräten nur für diese Ansicht; dazu die Wand einer Person, LLH-2730, `arbeitsplatz/AGENTS.md`), auch Gefahrenzonen (Typ und Geometrie, bei einem Gefahrengebiet dazu
  `gebiet`: Bezeichnung, höchste Warnstufe und Bestätigung des Gebiets, LLH-1746) und
  Abschnittsflächen (Bezeichnung und Fläche) für die Karte (LLH-1153), die taktischen Zeichen
  der Lagekarte (LLH-2383, Block `zeichen`: Ort und Zeichenbeschreibung, nie die Beschriftung;
  ohne Zeichen einer eigenen Kartenansicht; nur bei sichtbarer Lagekarte; gezeichnet über
  `geraet/monitorZeichen.ts` wie auf der Lagekarte, doppelt so groß, die Marken weichen ihnen
  aus; das Lagebild für Externe liest sie aus `kind: "zeichen"` seiner `karte`) und die offenen
  Sofortmeldungen nur als Zahl (`sofortmeldungen_offen`, D12 der Change
  `kcjecn9e-benachrichtigungskonzept`); `/zones`, `/sectors` und `/hazard-areas` bleiben ihm
  gesperrt, sie tragen Notizen, Leiternamen und den Namen dessen, der beurteilt hat. Beschriftung
  und Notiz einer Zone erreichen ihn nie. Die Karte beschriftet Gefahrenzonen mit Marken in
  Großbild-Schrift (`geraet/lagemonitorFlaechen.ts`, `zonenMarkenTeile`: Name und Stufe getrennt,
  die Stufe im Wort der Lagekarte, `stufenWort`; ein langer Name bricht um, nie gekürzt) und färbt
  Gefahrengebiete wie die Lagekarte (`gefahrengebietStil`); das Lagebild für Externe nutzt dieselbe
  Karte ohne Zonenmarken (`zonenBeschriften={false}`); eine überbelegte UHS (`istUeberbelegt`: mehr Personen
  auf Plätzen als Plätze) steht in Kachel und Kartenmarke in der Alarmrolle; Wartende zählen nie als
  belegt und stehen als „n wartend“ daneben (`belegungText`, `wartendText`, LLH-2660). Die nächsten drei
  Programmpunkte (LLH-1570, `programm`: Bezeichnung und Zeitpunkt) kommen ebenfalls von dort,
  `/agenda-items` bleibt ihm gesperrt; die Kachel „Ablauf“ filtert verstrichene Punkte mit der
  Monitoruhr und fehlt, wenn keiner ansteht, ohne Alarm und Hervorhebung. Die Alarmzeile
  (LLH-1743, Spec `lagemonitor`, „Alarmzeile ohne Personenbezug“) liest den Block `alarm` derselben
  Antwort: Zahlen aus den Zählfunktionen des Modulzählers, überfällige Rückmeldungen nur mit dem
  Namen der Einheit, kritische Abschnitte nur mit ihrer Bezeichnung, nie Meldungs-, Auftrags- oder
  Erinnerungstexte; den Ausfall nur mit den Namen der Einheiten (`einsatz::ausfall`, LLH-1929;
  Bindung an den Browser: `frontend/AGENTS.md`, „Eine Heimat je Zahl“). Quellen aus Modulen, die
  im Einsatz ausgeblendet sind (wirksame Sichtbarkeit, keine Rollenschranke), liest der Server
  nicht; er nennt sie in `alarm.ausgeblendet`, und `alarmAusMonitor` meldet sie als `gesperrt`,
  damit Monitor und Überblick dasselbe zeigen (LLH-1964, Zuordnung in `AlarmQuelle`). Nur der
  Handler `lagebild` füllt ihn, `verdichte` (Lagebild für Externe, API v1) nicht. Dasselbe gilt
  für die Kacheln (LLH-2072): ist ihr Modul ausgeblendet, fehlt die Kachel ganz, ohne „—“ und
  ohne 0 (Betroffene bzw. Hilfeleistungen ← `personen`, Meldungen ← `meldungen`, Kräfte ←
  `personal` oder `einheiten` wie `kraefteZustand` im Lagebild, Belegung samt Zusatz „an UHS“
  und UHS-Marken ← `unfallhilfsstellen`; „Ablauf“ nie). Der Server liest sie nicht und nennt sie
  in `ausgeblendet` (`LagemonitorKachel`, `load_anzeige`), nur im Handler `lagebild`. Eine
  Sofortmeldung erreicht den Monitor im Live-Kanal als `sofortmeldung` mit leerer Nutzlast
  (`LiveNachricht::fuer_verbindung`), ohne das Modul Meldungen; alle anderen Meldungsereignisse
  bleiben ihm fern. Steigt diese Zahl
  oder SK I gegenüber dem letzten Stand, hebt `useAnstieg` sie 60 s mit Farbe und Wort hervor,
  ohne Ton und Blinken. Personen-Ereignisse erreichen ihn nicht, deshalb holt
  `geraet/LagemonitorPage.tsx` zusätzlich im Takt (design.md D11). Keine Kachel schneidet ihren
  Inhalt ab (Nachweis `e2e/geraet-lagemonitor.spec.ts`). Ohne Kartengrafik steht in der Kachel
  „Lagekarte“ nur der Zustand, der Rest des Monitors läuft weiter (LLH-1377, Regel in
  `pages/lagekarte/AGENTS.md`, „Karte ohne Grafik“).
- **Material im Feld** (LLH-2536, Entwurf LLH-2298 Weg A, `material-feld`): UHS-Tablet,
  UHS-Laptop und seit LLH-2555 der Bereitstellungsraum buchen Material am eigenen Ort im Reiter
  „Material“ (`geraet/material/`, Pfade `geraetMaterialPfad`, `geraetMaterialPostenPfad`; die
  Route hängt außerhalb von `GeraetUhsRahmen`, `GeraetMaterialRahmen` verlangt eine gebundene
  Stelle). Der Server ist die Schranke: Liste, `…/material/{id}/movements` (POST und GET),
  Status-PATCH und `…/status/undo` stehen in `UHS_TABLET`, `UHS_LAPTOP` und
  `BEREITSTELLUNGSRAUM`; `material::ort::fordere_ort_des_geraets` lässt nur Posten an der
  eigenen Stelle der Bindungsart zu (anderswo oder ohne Ort 404, auch beim Lesen der Bewegungen).
  Der PATCH nimmt am Gerät nur `status` und `bemerkung` (sonst 403); Zuordnen, Erfassen,
  Aufteilen, Menge und Art ändern, Lösen, Stornieren, Entlassen und Nachforderungen bleiben der
  Führung. Ein Posten am BR ist für ein UHS-Gerät 404 und umgekehrt (`geraet_sieht_ort` je
  Ortsart). Bedienung: Liste mit zwei Gruppen in fester Folge und EINEM Knopf je Zeile, Zählseite
  mit der Zählleiste der Verpflegung (`useMaterialSammlung`, Sammelregel 3 s / 15 s, „Buchen“
  sofort, beim Verlassen und Verbergen vormerken), Gerätestatus als große Flächen mit stehender
  Quittung für die zehn Minuten der Rücknahme (`stehendeQuittung.ts`, nicht als Toast). Ohne Netz
  merken Entnehmen und Zurücklegen vor (Aktion `materialbewegung`, `recorded_at`, Ablehnung
  „Nicht gebucht: 3 × Rettungsdecke“); der Status ist gesperrt („Ohne Verbindung nicht änderbar“),
  ein später nachgereichter Wechsel überschriebe, was die Führung inzwischen weiß. Die Liste liegt
  im Stand des Geräts (`GERAET_OFFLINE`, `einsatz-material`), die letzten Bewegungen nicht (sie
  nennen, wer gebucht hat). „knapp“ ist fest: Rest ≤ 20 % der Menge (`istKnapp`). Den Platz rechts
  im Kopf (`kopfAktion` an `GeraetMaterialPage` und `MaterialPostenPage`) füllen „Nachschub
  melden“ und „Ausfall melden“ (LLH-2538). Der Bereich „UHS“ des Laptops zeigt das Material weiter
  nur lesend; bedient wird im Reiter.
- **Bereitstellungsraum** (LFH-1042): Startseite ist der eigene Raum, die geteilte
  `BrDetailPage` unter `/geraet/:id/br/:brId` (`GeraetBr` hält die Kennung beim eigenen); ohne
  `br-verwalten` kein Umschalter, kein Auflösen und Stornieren, kein gemerkter Raum. Den Verlauf
  des eigenen Raums liest das Gerät mit (`…/staging-areas/{bid}/history`, Spec
  `funktionsansichten`, LLH-1095), erst beim Aufklappen (`pages/bereitstellungsraum/BrVerlauf.tsx`);
  ein Wechsel nennt den anderen Raum mit Bezeichnung, dessen Detail und Verlauf bleiben 404.
  Material des eigenen Raums (LLH-1252, `br-material`): `GET …/material` steht in der
  Routenliste, der Handler schneidet für jedes Gerät auf `br_id` = eigener Raum (`stelle::sicht`);
  die Sektion „Material“ der Raumseite steht ohne Bedienung außer „Weitergeben“. Gebucht wird im
  Reiter „Material“ wie am UHS-Gerät (LLH-2555, „Material im Feld“; Navigation „Raum“, „Material“,
  „Melden“), ohne Netz vorgemerkt, die Liste im Stand des Geräts (`GERAET_OFFLINE`).
  **Weitergeben** (LLH-2537, Entwurf LLH-2298, `br-material-weitergeben`) an eine Einheit, die gerade im eigenen Raum steht
  (`einsatz_einheit.aktueller_br_id`, auch abgerufen): eigene Route `POST …/material/{em_id}/pass-on`
  (`material/weitergabe.rs`), fachlich Aufteilen mit Ort = Einheit, die ganze Menge ohne Ausgabe
  wechselt nur den Ort, ein Gerät nur ganz. Quelle außerhalb des eigenen Raums 404, Ziel außerhalb
  403 (für eine Person 422 mit Grund). Seite `geraet/material/MaterialWeitergebenSeite.tsx` unter
  `/geraet/:id/material/:emId/weitergeben`; ohne Verbindung gesperrt, nicht vorgemerkt (ein
  Ortswechsel von gestern wäre falsch). Einstiege: die Materialzeile der Raum-Seite und der Kopf
  von Zählseite und Gerätestatus im Reiter (`WeitergebenKnopf`, LLH-2555; die Liste des Reiters
  behält ihren einen Knopf je Zeile). Der Rückweg folgt der Herkunft (Zustand des Verlaufseintrags,
  `AUS_DEM_REITER`; `VerlaufMerken` hängt nicht in der Gerätehülle): „Raum“ oder „Material“. Zuordnen, Lösen, Aufteilen ohne Ziel und Erfassen bleiben
  der Führungsstelle.
  `br-eintreffen` (LLH-1075, design.md D14, nur Ansicht `bereitstellungsraum`) öffnet
  „Eintreffen buchen“ (`pages/bereitstellungsraum/EintreffenDialog.tsx`, am Gerät vollflächig) und
  ist die einzige Stelle, an der ein Gerät Einheiten und Fahrzeuge anlegt („Unangemeldet buchen“, „Aus den Stammdaten“);
  Übernehmen und Abweisen bleiben der Führung und erscheinen am Gerät nie. Den Stammdaten-Katalog
  liest das Gerät nie; Einheiten-Vorlagen findet es nur über die Projektion
  `…/staging-areas/{bid}/master-data-matches` (LLH-1300, ab drei Zeichen, höchstens zehn, nur Namen
  und Funkrufnamen), und „Eintreffen“ an einem solchen Treffer bildet die Einheit mit ihren freien
  Stamm-Fahrzeugen, ohne Besatzung und Material (`crates/lifeline-fachmodule/src/bereitstellungsraum/stamm_treffer.rs`).
  Erwartete Kräfte aus Nachforderungen mit Ziel = eigener Raum (LLH-1387, Gruppe „Aus
  Nachforderungen“) liest das Gerät nur über `…/staging-areas/{bid}/expected` (Projektion `nachforderung::erwartet`, von den Freitexten
  nur Art und Rufnamen); `GET …/resource-requests` und `nachforderungen` in den Lese-Modulen bleiben
  gesperrt. Beim Buchen trägt `nachforderung_id` den Verweis an die Einheit (ein einheitenloses
  Fahrzeug wird dabei serverseitig zur Einheit, LLH-1444); eine Stufe schaltet das Gerät nie. Ohne Netz merkt der Dialog vor (Teil III; Regeln in
  `frontend/src/offline/AGENTS.md`, „Schreiben ohne Netz“). Abrufen ist eine Führungsentscheidung
  (LLH-1085): `br-abrufen` ist an keinem Gerät wahr, „Abrufen“, „Abrufen und austragen“ und „Abruf
  zurücknehmen“ fehlen dort. Ebenso das Verlegen in einen anderen Raum (LLH-1315, `br-verlegen`):
  „In anderen BR verlegen …“ fehlt am Gerät, ein Wechsel hinaus wäre dort ohnehin 404. Das Gerät sieht abgerufene Kräfte live unter „Abgerufen“ (ohne Ton,
  Entscheidung 15.10.2026) und bucht „Ausrücken buchen“ als Austritt über `…/belegung`; „Austragen“
  steht an Desktop und Gerät im Aktionsmenü der Zeile. Meldungen an
  die Einsatzleitung baut nur `geraet/GeraetMeldungen.tsx` (UHS-Laptop, Abschnitt, Bereitstellungsraum,
  Verpflegung, Einheit, UHS-Tablet); das Navigationsziel heißt bei Abschnitt, Einheit, Bereitstellungsraum und
  Verpflegung „Melden“. **Nachschub und Ausfall** (LLH-2538, Entwurf LLH-2298): UHS-Tablet,
  UHS-Laptop und Bereitstellungsraum (`nachschub-melden`) melden über die eigene Seite
  `geraet/material/NachschubMeldenPage.tsx` (`geraetNachschubPfad`, mit `ausfall` für ein Gerät),
  erreichbar nur über `NachschubMeldenKnopf` und `AusfallMeldenKnopf` am Material. Vorbelegt sind
  die angekreuzten Posten (vorgeschlagen: `istKnapp` = Rest ≤ 20 % und aufgebraucht), „dringend“,
  Art „Meldung“; der Inhalt folgt der Auswahl, ein umgeschriebener Wortlaut bleibt
  (`zieheInhaltNach`). Das UHS-Tablet hat dafür `GET`/`POST …/reports` und das Lese-Modul
  `meldungen`, aber keinen Bereich „Melden“. Ein Gerät legt nie eine Nachforderung an.
  Neben der Priorität wählt die `Segmentleiste` „Art“ zwischen Meldung und Lagemeldung (LLH-1031):
  Lagemeldung sendet `meldungsart = 'lagemeldung'` auch mit Priorität sofort, Meldung wie bisher
  (`sofortmeldung` bei sofort, sonst `sonstige`); nach dem Senden steht wieder „Meldung“. Der
  Server macht die Lagemeldung lagerelevant; das Gerät bekommt dafür keine neue Route, keine Liste
  der Lagemeldungen, keine Kenntnisnahme und keinen Zähler (Nachweis `tests/geraet_kopplung.rs`).
- **Verpflegung** (LFH-1044): einsatzweit oder an einer Verpflegungsstelle (LLH-1048, s. u.),
  Startseite ist die geteilte
  `VerpflegungPage` unter `/geraet/:id/verpflegung`; ohne `verpflegung-planen` kein Anlegen,
  Bearbeiten, Löschen. Eine Fehlmenge geht als Meldung an die Einsatzleitung (`meldungVorbelegung`,
  `?inhalt=` auf der Meldungsseite), nie als Nachforderung; eine Ausgabe mit `nachforderung_id`
  lehnt der Server für jedes Gerät mit 403 ab. Ohne Stelle steht die Ansicht als Absender.
  Gezählt wird auf der Unterseite `/geraet/:id/verpflegung/:zeitfensterId/ausgabe`
  (`GeraetVerpflegungAusgabe`, LLH-1032); die Startseite bleibt die Liste, das Navigationsziel
  „Verpflegung“ bleibt dort aktiv (`NavLink` ohne `end`). Karte und Ansicht wählen den Pfad über
  `EinsatzPfade` (`verpflegung`, `verpflegungAusgabe`), nie über `useAuth().geraet`; eine neue
  Serverroute gibt es dafür nicht.
  Stellen (LLH-1040 Teil II): das Gerät liest die Verpflegungsstellen (Ansicht „Stellen“) und
  wählt beim Buchen eine (Stellenwahl der Ausgabeansicht, Feld „Stelle“ im Nachtrag), plant sie
  aber nicht: ohne `verpflegung-planen` gibt es weder „Stelle anlegen“ noch Zeilenaktionen, und
  die Ortszeile zur Koordinate fehlt (`fremde-module`). Die Wahl wird am Gerät nicht gemerkt.
  **An einer Stelle** (LLH-1048 Teil I, Server; Spec `funktionsansichten`, „Verpflegungsgerät an
  einer Verpflegungsstelle“): die Kopplung nimmt wahlweise eine geplante oder aktive
  Verpflegungsstelle. Gebunden schneidet `verpflegung::stellensicht` die Lesung nach der
  Deckungsrechnung zu: Zeitfenster der Stelle und einsatzweite, Soll/Ist/Fehlmenge des ganzen
  Zeitfensters, im Einzelnen nur die eigene Stelle (`ausgaben`, `je_stelle`, `stelle_ids`,
  `stellen`), Ausgaben anderswo nur als `verpflegt_anderswo` (Kennung der Einheit und Menge,
  gepinnt in `tests/geraet_kopplung.rs`). Gebucht wird immer an der eigenen Stelle (ohne Angabe
  setzt der Server sie, eine andere 403), ein Zeitfenster nur fremder Stellen und eine fremde
  Ausgabe sind 404; der Replay läuft vor der Zeitfensterprüfung. Absender und Erfasser ist die
  Stelle über den Anzeigenamen des Gerätekontos und `geraet.stelle`. Oberfläche (LLH-1048 Teil
  II): die Kopplungsmaske liest das Feld aus `stellenFeldVon` (`stellenart` und `stelle_pflicht`);
  eine wahlweise Stelle hat die Vorgabe „ohne Stelle (einsatzweit)“ als eigene Option (kein
  Löschkreuz, Handschuh), zur Wahl stehen die Stellen aus `GET …/catering`. Am gebundenen Gerät
  steht die Stelle fest (`verpflegung/stellenKern.ts:eigeneStelle`): keine Stellenwahl in
  Ausgabeansicht und Nachtrag, jedes Bündel trägt sie; „Ohne Ausgabe“ verrechnet
  `verpflegt_anderswo` nur so, wie der Server es liefert. Eine geplante Stelle mit laufender
  Kopplung (wartend oder aktiv) storniert der Server nicht (409 „Gerät gekoppelt“, Feld
  `geraet_gekoppelt` der Stelle, Nachweis `tests/geraet_kopplung.rs`).
  `Funktionsansicht::ohne_personenbezug` (Lagemonitor, Verpflegung) nimmt Bearbeiter- und
  Bestätigernamen aus den Meldungen und die Freitexte aus dem Einsatzkopf. Empfänger einer Ausgabe
  (LLH-1055) liest das Gerät nur aus der Projektion `empfaenger` in `GET …/catering`, **nie**
  `GET …/units` (bleibt 403); Einheitennamen sind keine Namen von Einsatzkräften, Führer- und
  Mitgliedernamen bleiben draußen; Lese-Module und Routenliste `VERPFLEGUNG` unverändert. Ebenso
  Betreuungsstellen als Empfänger (LLH-1295): nur Kennung, Bezeichnung und „geschlossen“ aus
  `empfaenger.betreuungsstellen`, **nie** `GET …/care` (bleibt 403); das Ereignis `betreuung`
  erreicht das Gerät über das Lese-Modul `verpflegung`. Das
  Gerät wählt den Empfänger wie der Stab (Ausgabeansicht und Nachtrag) und zeigt daraus „Ohne
  Ausgabe“; gemerkt wird auch der Empfänger nicht. Den
  Einsatzleiter am Einsatzkopf bekommt keine Gerätesitzung (LLH-1168, `src/routes/einsatz.rs::detail`).
  Einsatzweite Zähler für Meldungen und Personen bekommt kein Gerät, auch ohne Stelle
  (`modul_zaehler.rs`).

**Meldungsmodell (LLH-1027, Entscheidung 21.10.2026) — Zielbild, gilt ab LLH-1066; bis dahin gilt
das Bestehende**

Begriffe und Datenfluss: `docs/design/2026-10-21-meldungsmodell/README.md`. Das Ticket, das einen
Punkt baut, schreibt die Regeln oben fort und streicht ihn hier.

- **Keine Korrektur am Gerät (LLH-1066):** der PATCH einer Meldung steht in keiner Routenliste;
  Art, Priorität, Bezug und Lage-Angaben korrigiert nur die Führung.
