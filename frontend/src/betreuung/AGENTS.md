# Betreuung und Verpflegung — Regeln

Gilt für `frontend/src/betreuung/`, `frontend/src/verpflegung/`, `pages/BetreuungPage.tsx`,
`pages/EvakuierungPage.tsx`, `pages/VerpflegungPage.tsx` und die Server-Gegenstücke
`src/betreuung/`, `src/routes/betreuung.rs`, `src/routes/evakuierung.rs`, `src/verpflegung/`;
ergänzt `frontend/AGENTS.md`. Pfade relativ zu `frontend/src/`, sofern nicht `src/…` (Server).

- **Zwei Module** (LLH-1034, Spec `betreuung-evakuierung`): `evakuierung` (Räumungsbezirke,
  Stand evakuiert) und `betreuung` (Stellen, Belegung) sind getrennte Module mit eigenem Recht,
  eigener Route (`…/evacuation/districts/…` bzw. `…/care/positions/…`), eigenem Lese-Endpunkt,
  Live-Ereignis, Query-Prefix und Zähler. Fachcode und Tabellen bleiben gemeinsam in
  `src/betreuung/`. Die Lagekennzahl „Evakuiert“, die Bezirksflächen der Lagekarte und jeder
  `?bezirk=`-Sprung hängen an `evakuierung`; `…/betreuung?bezirk=` leitet um (`BetreuungPage`).
  Das Gerät „Betreuungsstelle“ bleibt auf `betreuung` und sieht keine Bezirke. Handlungen an
  Bezirken nur über `useBezirkHandlungen` (eine Wahrheit für Toasts, Offline, Rückweg).
  Vorgemerkte Standmeldungen tragen keine URL; ein Umzug der Route braucht keine Queue-Migration
  (`offline/standReplay.test.tsx`).

- **Detailseite eines Bezirks** (LLH-1076, Spec `betreuung-evakuierung`; gilt auch für
  `pages/EvakuierungsbezirkPage.tsx`): Item-Route `…/evakuierung/:bezirkId`
  (`evakuierungsbezirkPfad`), gegatet über das Segment `evakuierung`. Kein Einzel-GET: gelesen
  wird aus `einsatzKeys.evakuierung`; unbekannt, fremd, storniert oder unlesbar →
  `SeitenNichtGefunden` (LLH-1827, Adresse bleibt), nach dem eigenen Stornieren auf die Übersicht
  (`useBezirkHandlungen`, `nachStorno`).
  `?bezirk=` und der Sprung „Im Fachmodul öffnen“ der Lagekarte landen dort. Räumungsschritte nur
  aus `raeumungSchritte.ts` (`raeumungPlan`), gesendet über `useBezirkHandlungen.setzeRaeumung`
  (gleicht mit dem Live-Stand ab, „aufgehoben“ nur nach Rückfrage). Stammdaten in der Ansicht
  (`BezirkStammdaten.tsx`): PATCH nur dreiseitig (`bezirkPatchDreiseitig`, der Bezirk hat keinen
  CAS), Sitzung je Öffnen frisch montiert. Gebiet (`BezirkGebiet.tsx`): Zonen nur bei Fläche und
  freier Lagekarte abrufen; der Ausschnitt `BezirkKartenbild.tsx` ist nicht bedienbar, baut
  seine Karte im Cleanup ab und ohne Kartengrafik gar nicht (`pages/lagekarte/AGENTS.md`, „Karte
  ohne Grafik“). Die Stufenlinie (`standlinieKern.ts`) teilt die Abfrage mit
  `MeldeVerlauf`, ohne Diagrammpaket und ohne Interpolation; die Darstellung teilt
  `Stufenlinie.tsx` mit der Belegungslinie der Stelle.
- **Gebiet beim Anlegen und am Bezirk** (LLH-1069, Spec `betreuung-lagekarte`): die Gebietswahl
  „Keins“ · „Fläche zeichnen“ steht sichtbar im Anlegedialog (Vorgabe Fläche nur bei freier
  Lagekarte, sonst gesperrt mit Grund); nach dem Anlegen springt `useBezirkHandlungen` erst beim
  Schließen des Dialogs auf `gebietZeichnenPfad`. „Gebiet zeichnen“/„Weitere Teilfläche zeichnen“
  nur aus `betreuung/gebietZeichnen.ts` (Menü, `GebietZeichnenKnopf`), nur mit Schreibrecht. Die
  Zone entsteht auf der Karte (`pages/lagekarte/AGENTS.md`, „Zeichnen per Link“); das Modul legt
  keine Zone an. Ein Radius kommt erst mit dem Kreis der Lagekarte (LLH-1043).
- **Detailseite der Betreuungsstelle** (LLH-1044, Spec `betreuung-evakuierung`,
  `pages/BetreuungsstelleDetailPage.tsx`, Route `betreuung/:stelleId`, Pfad nur über
  `betreuungsstellePfad`): liest die Stelle aus `GET …/care` (`einsatzKeys.betreuung`), es
  gibt keinen Einzel-Endpunkt; unbekannt, fremd, storniert oder unlesbar →
  `betreuung/StelleNichtGefunden.tsx` (LLH-1827, auch „Unterkunft planen“; Adresse bleibt).
  `?stelle=` ist eine Altadresse und leitet in `BetreuungPage` um, vor jedem Abruf. Bearbeiten
  (Datenraster, dreiseitiger PATCH über `stellePatchDreiseitig`) und Status (Handlungen aus
  `betreuung/stelleStatus.ts`, Schließen einer belegten Stelle über `StelleSchliessenDialog` mit
  Leermeldung) stehen **nur** dort, nie wieder als Zeilenmenü der Übersicht. „Belegung in Zahlen“
  ist **ein** Baustein (`betreuung/StelleBelegung.tsx`) für Detailseite und Gerät; `freiePlaetze`
  gibt es nur in `betreuungText.ts`, nie negativ. „Betroffene hier“ fragt die Personenliste mit
  `?betreuungsstelle_id=` (Serverfilter, Key `einsatzKeys.personenDerStelle`) und nur, wenn die
  Übersicht `namentlich` liefert (Personenrecht); sonst steht der Grund als Zeile.
  Belegungsverlauf (LLH-1347): Stufenlinie `StelleBelegungslinie` über dem Meldeverlauf, dieselbe
  Darstellung wie die Bezirkslinie (`Stufenlinie.tsx`, Kern `standlinieKern.ts`) und dieselbe
  Abfrage wie `MeldeVerlauf`; Kapazität gestrichelt nur, wenn bekannt. Ein Verbleib
  „Notunterkunft“ mit Stelle führt über `personen/VerbleibText.tsx` auf die Seite
  (`EinsatzPfade.betreuungsstelle`, am Gerät `null`; gesperrtes Modul: Text ohne Link).
  Leitung und `kontaktweg` (Migrationen 0226/0256, je 200 Zeichen; in der Oberfläche „Kontakt“,
  LLH-1134/LLH-1419) sind personenbezogen: im ETB nur
  „weitere Angaben“, Schwärzung leert sie, der gesicherte Lagestand friert sie nicht ein.
- **Bedarf einer Stelle** (LLH-1082, Spec `nachforderung-betreuungsstelle`): nur als
  Nachforderung mit `nachforderung.betreuungsstelle_id` (Migration 0231, nur die Kennung im DTO),
  nie als Feld der Stelle (Mengenwahrheit, Spec `stab-versorgung`). Paneel `betreuung/StelleBedarf.tsx`
  liest `einsatzKeys.nachforderungen` nur mit Freigabe Nachforderungen; „Bedarf anfordern“ führt
  über `nachforderungenPfad(…, { bezugStelle, stelle })` ins Formular der Nachforderungsseite.
  Prüfkette 403 (vor dem Lesen) → 404 → 409, geschlossen erlaubt; der Storno der Stelle löst den
  Bezug in seiner Transaktion (`stelle_stornieren_tx`). Kein „Bedarf melden“ auf dem Gerät.
- **Unterkunftsrechner** (LLH-1520, Spec `unterkunftsrechner`, `pages/UnterkunftPlanenPage.tsx`,
  `betreuung/unterkunft/`): die Oberfläche rechnet nur im Browser (`rechnerKern.ts`), für
  Fremdsysteme rechnet der Server (`crates/lifeline-fachmodule/src/unterkunft/rechner.rs`, LLH-1524, s. u.). **Eine
  Fallsammlung** `tests/fixtures/unterkunft/faelle.json` prüft beide Kerne; wer eine Seite ändert,
  ändert die andere und die Fallsammlung mit. **Eine Basis** `crates/lifeline-fachmodule/src/unterkunft/richtwerte_basis.json` (Wert, Grenzen,
  Herkunft `belegt`/`annahme`, Quelle), Rust per `include_str!`, die Oberfläche per Import;
  `richtwerte.guard.test.ts` hält Kern und Basis deckungsgleich. Wirksam ist Einsatz vor
  Organisation vor Basis (`org_unterkunft_richtwert`, `einsatz_unterkunft_richtwert`, `null`
  erbt); der Einsatz-Key liegt unter den Einstellungen und damit im Lagebild ohne Netz. Bedarf
  `ceil`, Plätze `floor` je Raum und Zelt, über `glatt` gegen Gleitkomma-Reste. Der Rechner
  ändert nur die Kapazität der Stelle und legt Nachforderungen über den bestehenden Schreibweg an
  (je Posten eine, mit `betreuungsstelle_id`); Belegung und „in Betreuung“ bleiben unberührt.
  Quellenangaben nennen Vorschriften und Werke, nie Personen; ohne Quelle „Ausgangstabellen“.
- **Rechner-API Unterkunft** (LLH-1524, Spec `rechner-api-unterkunft`, Herleitung
  `openspec/changes/archive/2026-11-12-p4h3v7q9-rechner-api-unterkunft/design.md`; `crates/lifeline-fachmodule/src/public_api/rechner.rs`,
  Regeln der Routen in `src/AGENTS.md`, „Öffentliche API v1“): `POST /api/v1/calculators/accommodation`
  und `GET …/reference-values` mit Scope `rechner:use`. **Die Anfrage hat die Form der `eingabe` der
  Fallsammlung, die Antwort die von `erwartet`**; der Paritätstest
  (`crates/lifeline-fachmodule/src/public_api/rechner/tests.rs`) schickt jeden Fall durch Einlesen, Prüfung, Rechnung und
  Serialisierung. Ein neues Feld der Rechnung kommt also in beide Kerne, die Fallsammlung und die
  v1-Schemas (nur additiv, `docs/api/public-v1.json`). **Die API prüft streng, die Maske
  nachsichtig**: erst jedes Feld (400, der Text nennt es, auch bei falschem Typ; doppelte Schlüssel
  und Listen statt Objekten sind 400), dann der Zusammenhang (422; `maenner` und `frauen` kommen
  als Paar, eine leere Gruppe heißt 0); Grenzen in `crates/lifeline-fachmodule/src/unterkunft/rechner.rs`, so gewählt, dass
  die größte übliche Anfrage in 64 KiB passt, Personen über `betreuung::MAX_PERSONEN`. Die Antwort
  trägt keine negative Null. Wirksam ist Anfrage vor Einsatz vor Organisation des Zugangs vor
  Basis; **den Einsatz nur über die Freigabe** (LLH-1856, Change
  `q9b4qq0o-rechner-einsatz-richtwerte`): `einsatz_id` im Body bzw. `?einsatz_id` wählt nur unter
  den Einsätzen, die die Einsatzleitung für den Zugang freigegeben hat
  (`public_api::freigabe::is_lesbar`, ADR-0113), jeder andere ist dieselbe 404; geprüft wird erst
  die Anfrage (400/422), dann der Einsatz. Die Rangfolge der Ebenen kommt aus
  `unterkunft::zusammenfuehren`, die Anfrage liegt darüber; eine neue Ebene kommt dort hinein,
  nicht in `rechner.rs`. Jeder Schlüssel der Basis wird in beiden Kernen gelesen
  (`richtwerte.guard.test.ts`, `der_kern_liest_jeden_schluessel_der_basis`).
- **Registrierstelle** (LLH-1612, Spec `betreuung-registrierung`, ADR-0017, Change
  `hitr91ob-registrierstelle-betreuung`; Server `crates/lifeline-fachmodule/src/betreuung/registrierung.rs`,
  `src/routes/betreuung_registrierung.rs`, Oberfläche `betreuung/registrierung/`): Registrierte
  sind Betroffene (`einsatz_person`, Status `betroffen`, Verbleib „Notunterkunft“ an der Stelle),
  kein eigenes Register. Ein Vorgang registriert einen Haushalt (`haushalt`, „H-n“, erste Person
  ist Bezugsperson) in EINEM `POST …/positions/{sid}/registrations` mit EINEM ETB-Eintrag ohne
  Namen, Kostform und Unverträglichkeiten; Abmelden ist der Verbleib „entlassen“
  (`…/abmeldungen`, Haushalt oder Personen). Prüfkette 403 (Module Betreuung UND Personen, Gerät
  nur eigene Stelle, fremd 403) → Replay über `client_id` (Personen `<cid>#<n>`, Verbleib
  `<cid>#<person_id>`) → 400 → 404 → 409 → 422. **Kostform** genau eine aus `normal` und den
  fünf Sonderkost-Schlüsseln (Guard `kostform_deckt_die_sonderkost`), Unverträglichkeiten ≤ 200
  Zeichen, Kategorie Behandlung, nie im ETB, ohne Netz nicht auf der Platte
  (`offline/lagebildKuerzung.ts`). **Belegungsart** je Stelle `gezaehlt` | `namentlich`: an einer
  namentlich geführten Stelle meldet nur der Server (`betreuung::repo::belegung_nachfuehren_tx`,
  Herkunft `registrierung`, nicht zurücknehmbar), Handmeldung 409; jeder Verbleibwechsel und
  der Storno einer Person führen nach (ADR-0017). „in Betreuung“ bleibt EINE Wahrheit, die
  Meldereihe. Die **Maske** ist kompakt ohne Einklappen (Ruben, 09.11.2026): Adresse und Kontakt
  einmal je Haushalt, je Person eine Zeile mit allen Feldern, sichtbare Beschriftungen,
  Tab-Folge Haushalt → Person, Kostform als Radiogruppe; das Feldbudget von „Betroffene
  erfassen“ gilt hier nicht. Kostformen ohne Personenbezug liest `GET …/care/diets`
  (nur Modul Betreuung); daraus belegt die Verpflegung die Sonderkost beim Anlegen eines
  Zeitfensters vor (`useBedarfsvorschlag`, Stand jetzt, nie als 0 ohne Registrierte).
  **Haushalte umbauen** (LLH-1615, Change `lm62ud0b-haushalt-umbauen`): `PUT
…/positions/{sid}/households/{hid}/contact-person` und `PUT …/positions/{sid}/persons/{pid}/household`
  (`haushalt_id` oder `neuer_haushalt`), nur Personen, die jetzt an `{sid}` registriert sind, Ziel
  nur ein Haushalt mit jemandem an `{sid}`. Je Vorgang EIN ETB-Eintrag ohne Namen, ohne
  `client_id`, ohne Netz gesperrt (nie vorgemerkt). Die Bezugsperson rückt nach
  (`registrierung::bezugsperson_nachruecken_tx`: Notunterkunft vor Registriernummer), wenn sie
  den Haushalt verlässt oder storniert wird, nie beim Abmelden; wer in einen Haushalt ohne gültige
  Bezugsperson kommt, wird sie. In der Liste bleibt „Abmelden“ der Knopf, der Rest steht im ⋮.
  **Registrierliste drucken** (LLH-1616): nur über den je Person protokollierten Druckabruf,
  Gesundheitsangaben nur auf Wunsch; Regel in `druck/AGENTS.md`, „Registrierliste einer
  Betreuungsstelle“.
- **Übersicht als Lagebild** (LLH-1050, Spec `betreuung-evakuierung`, „Übersicht der
  Betreuung“): das Band „Unterbringung in Zahlen“ (`betreuung/UnterbringungKennzahlen.tsx`) rechnet
  nur über `betreuung/unterbringungKennzahl.ts`, und die nur mit `inBetreuung`, `freiePlaetze` und
  `volleStellen` aus `betreuungText.ts`; Abwesenheit statt 0 wie `evakuierungKennzahl.ts`.
  „Ohne Meldung“ zählt nur Stellen in Betrieb (dieselbe Menge wie die Kopfzahl, LFH-679),
  Kapazität und Frei nur nicht geschlossene Stellen. **„in Betreuung“ ist eine Wahrheit:** Band,
  Detailseite und Verpflegung lesen dieselbe Belegung — die Verpflegung über die Kopfzahl
  `…/care/occupancy`, die an `juengste_meldung!` hängt wie der Zeiger der Übersicht. Keine
  zweite Summe im Backend, keine Summe im Blockkopf von `StellenBlock`. Ohne Stelle stehen statt
  Band und Tabelle `SeitenLeer` mit „Betreuungsstelle anlegen“ (ohne Schreibrecht gesperrt mit
  Grund).
- **Verbleib → Betreuungsstelle** (LFH-674,
  `openspec/changes/archive/2026-09-29-lfh-674-verbleib-notunterkunft-betreuungsstelle/design.md`): nur die Kennung
  (`person_verbleib.betreuungsstelle_id`, Cache
  `einsatz_person.aktuelle_verbleib_betreuungsstelle_id`), den Namen belegt der Client vor; der Server kopiert
  keinen Stellennamen (Ziel, Kurzform, ETB). Prüfkette 422 → 403 (vor jedem Lesen) → 404 → 409.
  „davon namentlich n" rechnet `…/care`, nicht `repo::stellen`; ohne Personenrecht fehlt
  es. Live über `EINSATZ_STREAM_EVENTS.person → betreuung`. `betreuungsstelle` ist kein Leaf
  (Rebuild braucht den FK-Schalter).
- **Meldeverlauf** (LFH-676, `openspec/changes/archive/2026-09-29-lfh-676-betreuung-meldeverlauf/design.md`):
  Reihenfolge `juengste_meldung!`/`meldereihenfolge!` (`crates/lifeline-fachmodule/src/betreuung/repo.rs`); `aktuell` nur aus
  dem Zeiger am Objekt; fremdes Objekt 404 vor dem Lesen; nachgetragen ≥ 60 s
  (`istNachgetragen`); Rücknahme unumkehrbar mit Rückfrage (`betreuung/MeldeVerlauf.tsx`);
  Aufklappen über `Datensicht.aufklappen`, seit LFH-697 der einzige Aufklappweg.
- **Meldungen offline** (LFH-675, `openspec/changes/archive/2026-09-29-lfh-675-betreuung-meldungen-offline/design.md`):
  `offline/schreiben.ts` (`stand`/`belegung`) mit `client_id`; Replay-Lookup nach dem Lese-Gate,
  aber **vor** jeder Zustandsprüfung (auch nach Einsatzende, `EinsatzSchreibfreigabe`, LFH-769); Erfassungszeit nur an der vorgemerkten Kopie, online die Serveruhr.
  Zeitpunkt der vorgemerkten Kopie: LFH-705, Regel in `offline/AGENTS.md`, „Schreiben ohne Netz“.
- **Verpflegung** (LFH-634, `pages/VerpflegungPage.tsx`, `src/verpflegung/`): eigene Zeitfenster;
  Bedarf wird **erfasst**, Vorschläge ohne Quelle bleiben leer (nicht 0); Sonderkost ist Teilmenge
  der EP; Ausgabe verweist nur per Kennung (`nachforderung_id`, `verpflegungsstelle_id`, Empfänger
  `einheit_id`, `abschnitt_id` oder `betreuungsstelle_id`); Einstufung im Client (`verpflegung/deckung.ts`); ins ETB nur
  Zeitfenster und Bedarf (Zone des Einsatzes vor der Organisation, `zeitdarstellung::zeitstil_laden`,
  LLH-1443), dazu Art und Stellen des Zeitfensters und Inbetriebnahme/Auflösung einer Stelle; kein
  Modulzähler. Ein Zeitfenster wird in seiner Karte
  bearbeitet (LLH-1139, `verpflegung/ZeitfensterBearbeiten.tsx`, `frontend/AGENTS.md`, „Bearbeiten
  in der Ansicht“): „Bedarf bearbeiten“ ohne Modal, dieselben Felder wie beim Anlegen, nur
  geänderte Schlüssel über `zeitfensterPatch` gegen den Stand beim Öffnen, eine offene Karte je
  Seite; `ZeitfensterDialog` legt nur an. Der PATCH hat Zeilen-CAS (LLH-1414): `basis_geaendert_at`
  ist der Stand beim Öffnen (`geaendert_at`, ohne Änderung `angelegt_at`), veraltet → 409 und
  Rückfrage „Zwischenzeitlich geändert“; ohne Basis wird ohne Vergleich geschrieben.
  **Verpflegungsstellen** (LLH-1040, `crates/lifeline-fachmodule/src/verpflegung/stelle.rs`): Status wie BR
  (`geplant → aktiv → aufgeloest`, Storno nur geplant ohne Ausgabe und ohne laufende
  Gerätekopplung, sonst 409 „Gerät gekoppelt“ und „Stornieren“ gesperrt mit Grund, LLH-1048), Zuordnung zum Zeitfenster
  n:m (`stelle_ids`), **Bedarf nur am Zeitfenster**, Ist je Stelle (`je_stelle`) nur vom Server
  (`deckung::rechne`), der Client rechnet nichts nach; keine eigene Leseroute, `stellen[]` kommt
  mit `GET …/catering` (`einsatzKeys.verpflegung`).
  Oberfläche (LLH-1040 Teil II, design.md D13): dritte Ansicht „Stellen“ in derselben
  Segmentleiste (`verpflegung/StellenListe.tsx`, Maske `StelleDialog.tsx`, Kern
  `stellenKern.ts`); schmal tragen „vergangen“ und „Stellen“ keine Zahl (390 px, Handschuh). Das
  Ist je Stelle steht an der Karte als Notiz unter „ausgegeben“ (Text, keine Knöpfe), **nur bei
  nicht leerem `je_stelle`**, und übernimmt die Zahlen unverändert; der Bestand ohne Stelle bleibt
  ohne Aufstellung. `ort` geht nur **ohne**
  gewählte Stelle hinaus und heißt, sobald der Einsatz Stellen hat, „Zuführungsziel“. Die
  Stellenwahl der Ausgabeansicht folgt `?stelle=`, dann der gemerkten Wahl, dann der einzigen
  zugeordneten Stelle (am an eine Stelle gebundenen Gerät keine Wahl: `eigeneStelle`, LLH-1048); gemerkt wird nur am Desktop (`verpflegung/stellenGedaechtnis.ts`,
  Schlüssel `lfh:verpflegung:stelle:<einsatz>`, in `GERAETESPEICHER` und
  `offline/geraetRaeumung.ts`). Ein Stellen- oder Empfängerwechsel schließt das offene Bündel
  beim alten Ziel ab („senden“); das Bündel trägt Stelle und Empfänger seines ersten Tipps.
  **Empfänger** (LLH-1055 D1–D4, `crates/lifeline-fachmodule/src/verpflegung/repo.rs`): Einheit (Abholung) oder Abschnitt
  (Zuführung), **höchstens einer** (beide 422), **nie Personen**; fremd oder unbekannt 404. Die
  Empfängerliste (`empfaenger`) kommt nur als Projektion mit `GET …/catering` (bewusste
  Ausnahme von LFH-634 D4): Name, Funkrufname, Gliederung, Abschnitt, Stärke aus
  `einheit::repo::load_staerken_je_einheit`, Eintreffen; die Feldmenge ist in
  `tests/verpflegung.rs` gepinnt, kein Führer, keine Erreichbarkeit, keine Mitglieder. Live:
  `einheit` und `abschnitt` erreichen Leser der Verpflegung über die Gate-Menge
  (`LiveEvent::modul_keys`), `personal` nicht; der Client lädt dann `einsatzKeys.verpflegung` neu.
  Eine Ausgabe an eine Einheit ist eine Spur (`SPUREN_EINHEIT`): auflösen behält sie, stornieren 422.
  **Betreuungsstelle als Empfänger** (LLH-1295, Ausgabe an Betreute): dritte Kennung
  `betreuungsstelle_id` (Migration 0260), mehr als ein Empfänger 422; fremd, unbekannt oder
  storniert 404, geschlossen nimmt an. In `empfaenger.betreuungsstellen` nur `id`, `bezeichnung`,
  `geschlossen` (Feldmenge in `tests/verpflegung.rs` gepinnt, keine Leitung/Kontakt/Belegung), auch
  ohne Modul `betreuung`; dafür erreicht das Ereignis `betreuung` Leser der Verpflegung. Der Storno
  der Stelle löst den Bezug ihrer Ausgaben (`verpflegung::repo::loese_betreuungsstelle_tx`). Im
  Client keine Stärke-Taste, nie unter „Ohne Ausgabe“, unter „Mit Ausgabe“ je Stelle eine
  Zeile; geschlossene Stellen nur im Nachtrag.
  Oberfläche (LLH-1055 Teil II, Kern `verpflegung/empfaengerKern.ts`): Empfänger nur aus
  `empfaenger`, Vorgabe „ohne Empfänger“ (Zählen bleibt so schnell wie ohne), die Wahl wird nie
  gemerkt. Mengenvorgabe einer Einheit = Ist-Stärke ihres Teilbaums über `summiereStaerke`
  (Taste „+n“ in der Ausgabeansicht, „Menge …“ und Nachtrag vorbelegt, überschreibbar), ohne
  Stärke keine Vorgabe. „Ohne Ausgabe“ rechnet nur der Client (`verpflegungsstand`, er
  allein kennt die vorgemerkten): verpflegt ist, wer selbst oder über eine Über-Einheit eine
  gültige Ausgabe des Zeitfensters hat, am gebundenen Gerät auch über `verpflegt_anderswo` des
  Servers („Ausgabe anderswo · n EP“ unter „Mit Ausgabe“, LLH-1048); ohne Eintreffen steht gesondert (nie raten), nach dem Ende
  eingetroffen fehlt; eine Zuführung an einen Abschnitt verpflegt keine Einheit, „ausstehend“
  nimmt keine aus der Liste. Fläche `verpflegung/EmpfaengerStand.tsx`: an Karte und
  Ausgabeansicht eingeklappt und ohne Knöpfe, der Klappkopf zählt (`standKopf`) und nennt
  Ausgaben ohne Empfänger als „… EP ohne Empfänger“ (LLH-2419 V2). **Die Oberfläche sagt „Ohne
  Ausgabe“/„Mit Ausgabe“, nie „(noch nicht) verpflegt“**: die App kennt Buchungen, nicht, wer
  gegessen hat. **Eine Wahl, ein Ort** (LLH-2419 V4): der Empfänger wird nur in der Auswahl oben
  gewählt, mit `stand` gruppiert („ohne Ausgabe“ zuerst, dann „ohne Eintreffen“, „mit Ausgabe“,
  Zuführung, Betreuungsstelle). Im Nachtrag liegt „Ort“/„Zuführungsziel“ seither
  eingeklappt (Feldbudget: Menge, Empfänger, Stelle, Zeitpunkt). Ein Bündel trägt höchstens einen
  Empfänger für alle seine Portionen.
  **Ausgabe zählen** (LLH-1032, Spec `kraefte-verpflegung`, „Ausgabe zählen“): erfasst wird in
  der Ausgabeansicht je Zeitfenster (`verpflegung/AusgabeAnsicht.tsx`, Route
  `verpflegung/:zeitfensterId/ausgabe` an Stab und Gerät, Pfade über `EinsatzPfade`). Gezählt
  wird in eine Sammlung, die als EINE Ausgabe gebucht wird (`verpflegung/ausgabeSammlung.ts`,
  `useAusgabeSammlung.ts`: 3 s Ruhe, höchstens 15 s, ab 50 Portionen, „Buchen“). Eine
  Sonderkost-Taste zählt die Menge mit (Stapel von Portionen, „−1“ nimmt die oberste); Tasten nur
  für Kostformen mit Bedarf, die übrigen im Menü „Weitere Kostform …“. Die Sammelzeile zeigt den
  Zustand, nicht die Bedienung (LLH-2419 V4): „nichts gezählt“, „n EP gezählt · noch nicht
  gebucht“ mit ablaufender Ruheleiste (`faellig` aus `useAusgabeSammlung`, still bei reduzierter
  Bewegung), „n EP gebucht HHMM“ bis zum nächsten Tipp, „+ n ausstehend“ nur über 0. Begriff
  **„Bedarf“** an Karte, Ansicht und Nachtrag, nie „Soll“ (LLH-2419 V3). „Ausgabe nachtragen“ (das
  Formular mit Zeitpunkt, `useAusgabeNachtragen.ts`) ist an der Karte eine gezählte Aktion und
  in der Ansicht ein Nebenweg; vergangene Zeitfenster werden nur nachgetragen, nicht gezählt.
  **Die Karte ist Lagebild, die Ansicht Werkbank** (LLH-2419, `verpflegung/ZeitfensterKarte.tsx`):
  immer sichtbar nur Kopf, Kennzahlenband (Bedarf/ausgegeben/fehlt, drei Spalten auch bei 390 px),
  die Klappköpfe „Ausgaben · …“ und „Einheiten · …“ und die Aktionszeile; Aufteilung des Bedarfs
  (Gruppen mit 0 entfallen, kein Balken), Ist je Stelle und Sonderkost („davon n …“) stehen als
  Notizen unter den Kennzahlen, eine bei gedeckter Gesamtzahl fehlende Kostform ausdrücklich unter
  „fehlt“. Buchungen samt leisem „Zurücknehmen“ (Textknopf, Zielgröße der Staffel) in der
  eingeklappten Klappe. **Genau ein „Ausgabe öffnen“ je Karte**, ohne Stelle; schmal liegen die
  Nebenaktionen schon ab zwei im ⋮, breit ab drei.
  **Verpflegungsplan und Tag aus Vorlage** (LLH-1058, Spec `kraefte-verpflegung`,
  `crates/lifeline-fachmodule/src/verpflegung/vorlage.rs`): der Plan ist ein Org-Katalog (`/admin/stammdaten/verpflegungsplan`,
  `stammdaten/VerpflegungsplanTab.tsx`, Prefix `verpflegung-vorlagen`, live über `stammdaten`, nicht
  im Lagebild), Uhrzeiten `HH:MM` ohne Datum, kein Löschen. Den Tag legt die eigene Seite
  `verpflegung/TagAusVorlage.tsx` (`verpflegung/aus-vorlage?tag=`, Nebenweg der Verpflegungsseite, nur
  am Stab) an; die Uhrzeiten legt **der Client** in der Anzeigezone auf den Tag, nur über
  `anzeige/uhrzeit.ts` und den reinen Kern `verpflegung/tagAusVorlageKern.ts`, der Server kennt keine
  Zone dafür. Bedarf je Fenster aus `useBedarfsvorschlag` zu seinem Beginn wie beim Einzelanlegen;
  „schon angelegt“ und Fenster in der ausfallenden Stunde gehen nicht hinaus, der Rest übersprungen
  vom Server und in der Quittung genannt. Die Vorschau steht, sobald sie Fenster hat (kein Sprung bei
  Live). Es entsteht keine Serie: ein Zeitfenster kennt seine Vorlage nicht.
- **Ausgaben offline** (LFH-688, `openspec/changes/archive/2026-10-01-lfh-688-verpflegung-ausgaben-offline/design.md`):
  `offline/schreiben.ts` (`ausgabe`) mit `client_id`; Replay-Lookup **vor** `fordere_aktiv`
  (`EinsatzSchreibfreigabe`), fremdes Zeitfenster 422, Replay ohne Live; Erfassungszeit nur an der
  vorgemerkten Kopie; vorgemerkte Ausgaben stehen als „ausstehend“ an der Karte
  (`useVorgemerkteAusgaben`) und zählen **nie** in die Deckung; der Sync schreibt das bestätigte
  Zeitfenster vor dem Entfernen der Zeile in den Cache. Stelle (LLH-1040): eine aufgelöste Stelle
  nimmt Ausgaben mit einem Zeitpunkt **vor** der Auflösung an (sonst 409); ebenso eine aufgelöste
  Einheit als Empfänger (LLH-1055), Empfängerprüfung erst nach dem Replay; Stellenprüfung und
  Grenzprüfung (`ort`, `bemerkung`) laufen **nach** dem Replay-Lookup.
  **Bündel** (LLH-1032): ein Bündel ist eine Ausgabe mit einer `client_id`, gesetzt beim
  Abschluss; offene Sammlung und „ausstehend“ zählen nie in „fehlt“ und die Einstufung, sie
  stehen daneben. Beim Wechsel des Zeitfensters, beim Verlassen der Ansicht und beim Verbergen
  der Seite geht das Bündel direkt in die Warteschlange (`merkeVerpflegungsausgabeVor`), ohne
  Hinweis.
- **Versorgung S4** (LFH-553, Entscheidung 30.09.2026,
  `openspec/changes/archive/2026-09-30-lfh-553-versorgung-abgrenzung/design.md`, Spec
  `stab-versorgung`): kein Modul „Versorgung“, keine Tabelle `versorgungsposten`. Träger:
  Verpflegung → Modul Verpflegung, Einsatzmittel/Verbrauchsgüter/Betriebsstoffe → Nachforderung
  mit **freier Art** (keine Liste; `tests/nachforderung.rs`
  `betriebsstoff_ist_eine_nachforderung_mit_freier_art`), Materialerhaltung → Status am Material.
  **Eine Mengenwahrheit:** Beschafftes steht nur als Nachforderung, andere Module verweisen per
  Kennung. **Kräfte-Unterkunft ist eine Lücke, nie eine Betreuungsstelle** — deren Belegung
  speist „in Betreuung“ und damit den Verpflegungsbedarf der Betreuten (Doppelzählung neben der
  Personalstärke). Wiedervorlage nur mit Feldbefund aus einer Langzeitlage (> 1 Einsatztag).
