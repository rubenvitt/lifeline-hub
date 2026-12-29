# Lagebild ohne Netz lesen (LFH-723) und schreiben (LFH-705) — Regeln

Gilt für `frontend/src/offline/`, `api/queryKeys.ts`, `api/queryClient.ts` und den
`AuthProvider`, ergänzt `frontend/AGENTS.md`. Der Abschnitt „Schreiben ohne Netz“ gilt
außerdem für jede Mutation, die eine `erfasse…OfflineFaehig`- oder `save…OfflineCapable`-Funktion
ruft, für
`api/client.ts`, für `setzeOnline` in `test/utils.tsx` und für jede Stelle, die beim Erfassen
„jetzt“ nimmt (ETB-Erfassung, Meldungsformular, `anzeige/ZeitpunktEingabe.tsx`). Pfade relativ
zu `frontend/src/`.

**In der iOS-App** trägt nicht der Service Worker den Start ohne Netz, sondern die Hülle
(`ios/AGENTS.md`, „Start ohne Server“, LLH-1980): sie lädt die zuletzt gespeicherte Oberfläche
unter der Origin des Servers. Das Frontend hat dafür nichts Eigenes; alles hier gilt dort
unverändert.

**Was ohne Netz lesbar bleibt, steht in der Registry, nicht im Persister:** `LAGEBILD_OFFLINE`
und `istLagebildOfflineKey` in `api/queryKeys.ts`. Das sind ETB, Kräfteübersicht, Betroffene,
Aufträge und Lagekarte samt Rahmendaten (Einsatzkopf, Modulfreigaben `modulFreigaben` — seit
LFH-669 statt der Overrides —, Einstellungen, Zähler,
Einsatzliste, Kartenkonfiguration, Organisation, Fahrzeugstatus, die PZC-Listen seit LLH-2550)
und die Präferenzen der Person:
ohne den Standard-Rufnamen hielte die Von/An-Pflicht jede Erfassung nach einem Kaltstart auf
(LFH-894). Dazu der Verlauf ihrer Benachrichtigungen (LLH-1422; die Detailzeile trägt nur
Retain-Spalten, keine Freitexte). Seit LLH-2491 (Paket A von LLH-2315) auch Gefahrenmatrix, Pegel,
Wetter, Ablösung samt Schichtplan (nicht seine Druckansicht; die Rufnummern der Helfer kürzt
`lagebildKuerzen` weg), Verpflegung, Sprechgruppen und
Lagebesprechung; Namen darin (Besatzung der Ablösung, Zeichnender der Skizze) ungekürzt
(Entscheidung Ruben 06.12.2026). Von den Meldungen zählen die Rückmeldungen und die festen
Ansichten des Eingangs (unten), vom Fernmeldewesen der Kommunikationsplan (LFH-848; seit LLH-1180
unter dem Prefix des Fernmeldewesens, nicht des Stabs), die Skizze und die geltenden und kommenden
Fassungen (LLH-2606, unten), von den Erinnerungen nur
die offenen und die Kennzahlen (abgeschlossene nicht), vom Informationstelefon nur die Zählung
(LLH-2494; Liste und Anrufe tragen Namen und Rückrufnummern). Gespeichert wird in einer eigenen
IndexedDB `lifeline-lagebild` (`offline/lagebildSpeicher.ts`, genau ein Datensatz je Gerät), nie
über Workbox auf URL-Ebene.
`lagebildOffline.guard.test.ts` vergleicht die Liste mit **jedem** verwalteten Prefix. Ein neuer
Prefix landet also nicht still auf der Platte, er muss aufgenommen oder ausdrücklich
draußen gelassen werden.

**Gekoppelte Geräte halten statt des Lagebilds die Liste ihrer Ansicht** (ADR-0165, LLH-2493):
`GERAET_OFFLINE[ansicht]` neben `LAGEBILD_OFFLINE`, Guard `api/geraetOffline.guard.test.ts` mit
der Liste als Literal. `lagebildSitzung.ts` bindet den QueryClient vor jedem Lesen, Hydrieren und
Speichern an die Kopplung (`lagebildGeraetBinden`); `lagebildStandZulaessig` fragt dann
`istGeraetOfflineKey` statt `istLagebildOfflineKey`. Der Kopf trägt die Kopplung
(`benutzer.geraet`) und ist auch am Gerät die Offline-Identität; `startEntscheidung` lässt ihn nur
bis min(24 h, `laeuft_ab_at` an der Serveruhr) gelten. Ohne Server gilt ein Kopf nur als Gerät,
wenn er selbst die Kopplung trägt. Eine Ansicht mit leerer Liste (Lagemonitor) hält weder Stand
noch Kopf. Konten früherer Kopplungen übernimmt nur ein serverbestätigter Start
(`auth/AuthContext.tsx`, `uebernimm`).

- **Die Personenauswahl liegt neben der Vollliste auf der Platte** (`personenAuswahl`, LFH-940,
  Entscheidung Ruben 06.10.2026): nur Nummer, Name, Status und PAT-Nummer, keine neue Datenart.
  Sie hält Sprungpalette und Auswahlfelder ohne Netz am Leben. `lagebildKuerzen` kürzt auch sie,
  auf die Positivliste `PERSONENAUSWAHL_AUF_DER_PLATTE`.
- **Die PAT-Nummer liegt auf der Platte** (LLH-2492, Entscheidung Ruben 05.12.2026, LLH-2315;
  ersetzt D9 aus Change `y18v58dt-pat-kern`): `behalten` in `PERSON_AUF_DER_PLATTE` und
  `PERSONENAUSWAHL_AUF_DER_PLATTE`. Nach einem Start ohne Netz findet die Palette eine Person über
  die Patiententasche. Die Nummer ist ein Pseudonym; Name und Geburtsdatum liegen ohnehin dort.
  Ändern bleibt online (unten, „Schreiben ohne Netz“). Herleitung:
  `docs/superpowers/specs/2026-12-05-gg5dcb69-ohne-netz-luecken-design.md`.
- **Die Betroffenen liegen ohne Freitexte auf der Platte** (LFH-1095, Entscheidung Ruben
  09.10.2026): `lagebildKuerzen` (`offline/lagebildKuerzung.ts`) kürzt jede Person beim Speichern
  (Live und Vorrat) und vor dem `hydrate` (Bestand von davor) auf die Positivliste
  `PERSON_AUF_DER_PLATTE`. Weg sind Adresse, Melderkontakt, Notiz, Zustand, Fundort samt
  Koordinate, Fachrichtung, PZC (LLH-2550) und Zeit des Transports, Zeit des Anlasses; Sichtung, Verbleib,
  UHS/Platz, Kontamination, PAT-Nummer (oben), der Anlass (Katalogwert, LLH-1566) sowie Priorität
  und Art des Transports bleiben. Verletzungen und Maßnahmen stehen
  nur im Detail und kommen nie auf die Platte. Ein neues Feld der Personenantwort bricht
  den Typcheck, bis es dort eingeordnet ist. Der Live-Cache bleibt voll. Der gekürzte Datensatz
  trägt `nicht_geladen`; jede Anzeige dieser Felder fragt `nichtGeladen(p, feld)` und zeigt
  „nicht geladen“, nie leer, offen oder bearbeitbar (Liste, Lücken, Karten). Wer ein weiteres
  Personenfeld aus der Liste anzeigt, prüft dasselbe. Herleitung:
  `/mnt/project-files/lfh-1095/design.md`, Bedrohungsmodell
  `/mnt/project-files/lfh-1003/bedrohungsmodell.md`, 5 a).
- **Eigene Führungsstelle und Mitglieder liegen gekürzt auf der Platte** (LLH-2492, Entscheidung
  Ruben 05.12.2026, LLH-2315): `EINSATZ_KEYS.fuehrungsstelle` auf die Positivliste
  `FUEHRUNGSSTELLE_AUF_DER_PLATTE` (Bezeichnung, Rufname, Art, Koordinate, Sprechgruppen,
  Fahrzeuge, Einsatzleiter; weg sind Adresse und Verbindungen, LFH-849: personenbezogen, die
  Adresse wird geschwärzt, und die Änderungsvermerke), `EINSATZ_KEYS.mitglieder` auf
  `MITGLIED_AUF_DER_PLATTE` (weg ist nur der Benutzername, die Anmeldekennung). Davon leben
  Karte, Funkplan, Kommunikationsplan, Skizze und Organigramm ohne Netz. `lagebildKuerzen` kürzt
  Listen je Element (`KUERZUNG`) und ein einzelnes Objekt wie die Führungsstelle als Ganzes
  (`KUERZUNG_EINZELN`); `null` bleibt `null`. Die gekürzte Führungsstelle trägt `nicht_geladen`
  nur mit den ausgelassenen Feldern, die Inhalt hatten (Adresse nach `trim` nicht leer,
  Verbindungen, Vermerke), sonst keine Marke; wiederholt gekürzt bleibt eine Marke stehen. Die
  Pflichtliste `verbindungen` steht leer darin: mit Marke heißt das „nicht geladen“, ohne Marke
  „keine“. Eine Stelle, die nur Adresse oder Telefon trug, bleibt so ohne Netz erfasst
  (`fuehrungsstelleErfasst` zählt die Marke für Adresse und Verbindungen). Ein ausgelassenes Feld zeigt `NichtGeladenZelle`
  (`offline/NichtGeladen.tsx`, ein Baustein für Personen, Führungsstelle und Fernmeldewesen) bzw.
  `NICHT_GELADEN`, nie „—“, leer, offen oder bearbeitbar; welche Zellen das im Fernmeldewesen
  sind, regelt `fernmeldewesen/AGENTS.md`. Wer den Benutzernamen anzeigt, kommt ohne ihn aus
  (`chat/erwaehnung.ts`). Herleitung:
  `docs/superpowers/specs/2026-12-05-gg5dcb69-ohne-netz-luecken-design.md`, „Paket B“.
- **Von den Fassungen nur die geltenden und kommenden** (LLH-2606, Entscheidung Ruben 16.12.2026):
  Liste und Dokumente stehen als Unter-Key `[fernmeldewesen, 'fassungen']` in
  `LAGEBILD_OFFLINE`; `fassungenImVorhalt` (`offline/fassungenVorhalt.ts`) lässt beim Speichern
  und vor dem `hydrate` nur Dokumente durch, deren Nummer laut Liste desselben Einsatzes nicht
  `abgeloest` ist (`fassungStatus`, also je Ausschnitt). Ohne Liste fällt jedes Dokument weg.
  Vorgeladen werden sie in `useFassungAmPlan` (`useFassungenVorhalten`), nicht beim Start. Ein
  Dokument wird wie die Live-Führungsstelle gekürzt (`fassungsDokumentKuerzen`), aber mit
  `FUEHRUNGSSTELLE_IN_DER_FASSUNG`: die Verbindungen (Telefon der Führungsstelle) bleiben,
  Adresse und Vermerke fallen weg; die Mitglieder ohne Benutzername. Ein geschwärztes `daten`
  bleibt, wie es ist.
- **Fremdebenen nur im Budget** (LLH-2130, Entscheidung Ruben 25.11.2026): Liste und Daten stehen
  in `LAGEBILD_OFFLINE`, die Daten aber höchstens `FREMDEBENEN_OFFLINE_BUDGET` (16 MiB) je Einsatz
  (`offline/fremdebenenBudget.ts`): nach `data_size` der Liste aufsteigend, Gleichstand neuere
  zuerst; ohne `data_size` zählt der Höchstwert, ohne Listeneintrag fallen die Daten. Angewandt
  auf den **zusammengeführten** Stand (Live + Vorrat) und vor dem `hydrate`, nie auf den Vorrat
  allein: dort fehlt die Liste, sobald der Live-Stand sie überdeckt. Gezählt wird, was im Cache
  liegt; eine ausgeblendete Ebene lädt nie. Die Daten eines gesicherten Stands
  (`lageSnapshotFremdebeneDaten`) bleiben draußen wie das Dokument.
- **Die Bereitstellungsräume als Liste und Seite, ungekürzt** (LLH-1318, Entscheidung Ruben
  01.11.2026; die Seite LLH-2492, Entscheidung Ruben 05.12.2026, LLH-2315): `EINSATZ_KEYS.br`
  trägt Modulseite, Kartenebene und Materialort, `EINSATZ_KEYS.brDetail` die Seite eines Raums,
  der vorher mit Netz offen war; so lässt sich ein Eintreffen auch nach einem Neuladen ohne Netz
  vormerken. Standort und Notiz beschreiben den Raum, nicht eine Person, und bleiben wie bei den
  Betreuungsstellen auf der Platte, ohne Kürzung. Verlauf, erwartete Kräfte und Stamm-Treffer
  bleiben draußen; ein ohne Netz angehaltener Abruf ohne Stand ist dort ein Fehler mit Grund,
  kein Laden (`BrVerlauf.tsx`). Herleitung: `/mnt/project-files/llh-1318/design.md`,
  `docs/superpowers/specs/2026-12-05-gg5dcb69-ohne-netz-luecken-design.md`.
- **Die Lagekarte liest Schäden und Tiere als Marker** (`schadenMarker`, LFH-931, ohne
  Freitexte; `tierMarker`, LLH-2492, Entscheidung Ruben 05.12.2026, LLH-2315). Bei den Schäden
  stehen beide Prefixe in `LAGEBILD_OFFLINE`: die Marker für Karte und Dashboard, die
  Volltextliste für die Schadenseite. Bei den Tieren nur die Marker aus der eigenen Route
  `/api/incidents/{id}/animals/marker` (Projektion `TierMarker`: Nummer, Status, Tierart,
  Rufname, Koordinate; ohne Halter, Kennzeichnung, Notiz und Fundort als Text). Liste und Seite
  eines Tiers tragen Halterkontakt und Kennzeichnung (LLH-1123) und bleiben draußen. Herleitung:
  `docs/superpowers/specs/2026-12-05-gg5dcb69-ohne-netz-luecken-design.md`.
- **Das ETB nur in festen Ansichten** (LFH-939, D4, Entscheidung Ruben 06.10.2026): Ein
  ETB-Key geht nur auf die Platte, wenn sein Filter allein `typ`, `limit`, `ordnung` (LLH-2289) und den Schalter
  `ohne_system` trägt (die Vorgabe-Ansicht blendet Systemeinträge aus, kwc2yszv D6)
  (`istFesteEtbAnsicht`, Positivliste), dazu Zähler und Lesemarke. Ergebnisse freier Eingaben
  (Volltext, Zeitraum, Einheit, Nummernsprung, Bezugssuche, Lageentwicklung) bleiben draußen
  und liegen nur `ETB_FREI_GC_MS` (5 min) im Speicher: `api/queryClient.ts` ergänzt dafür
  `defaultQueryOptions`, weil `setQueryDefaults` nur per Prefix matcht. Ein eigenes `gcTime`
  des Aufrufers gewinnt. Ein neues Filterfeld kommt nur über die Positivliste offline.
- **Der Meldungseingang nur in festen Ansichten** (LLH-2492, Entscheidung Ruben 05.12.2026,
  LLH-2315): von `EINSATZ_KEYS.meldungen` gehen nur Unter-Keys der Positivliste
  `LAGEBILD_OFFLINE.einsatzUnterKeys` auf die Platte: `rueckmeldungen`, `offen` (je Richtung),
  `kennzahlen` und `bestaetigung-ueberfaellig`, die Arbeitsliste der Sichter. Der Text einer
  Meldung liegt über ihren ETB-Eintrag ohnehin dort. Die Seiten der abgeschlossenen, der
  Einzelabruf und die Vollliste bleiben draußen und liegen wie die freien ETB-Ansichten nur
  `ETB_FREI_GC_MS` im Speicher (`api/queryClient.ts`, über `istLagebildOfflineKey`). Herleitung:
  `docs/superpowers/specs/2026-12-05-gg5dcb69-ohne-netz-luecken-design.md`.
- **Gedrosselt wird vor dem Dehydrieren** (LFH-939, D1): `abonnieren` hört nur auf den
  Query-Cache und übergibt dem Persister einen Erzeuger (`vormerken`); erst dessen Durchlauf
  dehydriert. Der Persister ist Single-Flight: höchstens ein laufender Schreibvorgang und ein
  wartender Erzeuger, keine `.then`-Kette. Der Vorrat schrumpft bei jeder Speicherung auf das,
  was zulässig und nicht live überdeckt ist (D3).
- **Kopf und Stand liegen getrennt** (D2): `kopf` (Identität, `bestaetigtAt`, `buster`) und
  `client`, im v1-Store; den Altdatensatz `aktuell` nehmen Anlegen und Löschen mit.
  Bestätigung und Identitätsprüfung lesen nur den Kopf, in derselben Transaktion wie das
  Schreiben (Mehrtab-Schutz). Herleitung:
  `openspec/changes/archive/2026-10-06-lfh-939-941-offline-speicher-begrenzen/design.md`.
- **Offline-Identität nur bei einem Leitungsfehler.** Scheitert `/api/auth/me` an einem
  Netzfehler oder an einer Gateway-Antwort 502/503/504, gilt der zuletzt bestätigte Benutzer
  aus dem Datensatz. Jede Antwort des Servers selbst, auch eine 500, löscht. Die Frist beträgt
  **24 h ab der letzten Serverbestätigung** (`bestaetigtAt`, bewegt nur von Fetch-Erfolgen,
  nie von `setQueryData` oder `hydrate`), nicht ab dem letzten Speichern.
- **Serverbestätigt wird nichts hydriert.** Der Stand bleibt als Vorrat und wird bei jeder
  Speicherung mit dem Live-Stand zusammengeführt (Live gewinnt, Filter bei jeder Speicherung).
  Gemessen in der CI: Ein hydrierter älterer Stand ließ die ETB-Deeplink-Logik `?eintrag=`
  räumen, bevor der neue Eintrag geladen war (`e2e/lagebild-offline-deeplink.spec.ts`).
  Hydriert wird nur ohne Serverbestätigung. `benutzer` und `laedt` wechseln serverbestätigt im
  selben Takt wie vorher: Ein Takt später färbte elf, zwei getrennte Takte sieben
  Bestandstests rot.
- **Ein Fehler mit Daten ist ein Stand.** Fällt der Server im Tab weg, behalten die Queries
  auf `error` ihren letzten Stand. Nur `success` zu schreiben nähme ihn von der Platte.
  Ebenso nach einem Neuladen ohne Server: Der Browser hält sich für verbunden, jeder Abruf
  scheitert nach rund 3 s, statt anzuhalten. Deshalb tritt ein Ladefehler nur nach
  `isNichtGeladen` (`api/abrufZustand.ts`) an die Stelle des Inhalts, nie nach `isError`: ohne
  Daten immer, mit Daten nur nach einer Ablehnung (401, 403, 404, `istAblehnung`). Ein
  Verbindungsfehler und ein gestörter Server (500, eigene 503 bei Überlast, 429 …) lassen den Stand
  stehen (LLH-2673, Entscheidung Ruben 28.12.2026). Kindseiten im Einsatzrahmen prüfen nur `!einsatzQuery.data`, alles
  andere fängt der Rahmen (`einsatz/einsatzStand.guard.test.ts`). Ein Hinweis „Stand womöglich
  veraltet“ ÜBER den Daten darf an `isError` hängen. Auch eine leere Liste ist ein Stand: Sie
  bleibt nach einem Verbindungsfehler „keine“ mit Stand und „offline“, nie „konnten nicht geladen
  werden“ (LLH-2674, Wächter `api/nichtGeladen.guard.test.ts`).
- **Alter Stand bleibt lesbar, täuscht aber nie Ruhe oder Aktualität vor.** Die Alarmzeile zeigt
  seine Einträge weiter und führt die Quelle zugleich als fehlend (`isStandVeraltet`, gescheitert wie
  angehalten), auch am Lagemonitor. Zähler, Warnmarke und Helligkeitssperre lesen ihn gemeinsam über
  `geladeneDaten`, nie über `isSuccess`. „Stand womöglich veraltet“ zeigt `EinsatzSeite` für jede
  Seite eines Einsatzes im Kopf (`components/standHinweis.ts`). Hat der Server geantwortet, aber
  nicht mit den Daten, sagt der Kopf stattdessen „Server antwortet nicht richtig · Stand 1731“
  (ältester betroffener Stand): Der Datenstand sagt dort kein „offline“, der Server ist erreichbar
  (LLH-2673). Seiten der Organisation
  (Einsatzliste, Planungen, Verwaltung) zählt er nicht mit: Sie setzen bei `isError` mit Daten
  selbst `SeitenStandVeraltet`. Eine Seite des Einsatzes baut ihn nur selbst ein, wenn er näher an
  ihre Liste soll, und nennt in `deckt` die Schlüssel genau der Abfragen, für die er spricht: Der
  Kopf schweigt nur für diese. Bleibt eine Fläche verborgen montiert (Reiter), steht sie in
  `HinweisFlaeche` (`components/standHinweis.ts`): Ein Hinweis, den niemand sieht, deckt nichts.
  Was nur der Einsatzrahmen abfragt, trägt `FRAME_QUERY` (`api/frameQuery.ts`) und zählt erst nach
  dem zweiten vergeblichen Versuch in Folge, sonst blitzte der Hinweis auf jeder Seite auf; eine
  Abfrage der Seite zählt sofort. Wächter: `einsatz/frameQuery.guard.test.tsx`. Der Datenstand
  eines Kopfs mit mehreren Quellen ist `gemeinsamerDatenstand`.
- **Öffnet der Live-Strom erst nach einem Fehlversuch** oder nach der Schonfrist von 8 s, gleicht
  er voll ab, samt Freigaben und Einstellungen (`live/useEinsatzLiveStream.ts`): Die Abrufe des
  Kaltstarts sind dann mit gescheitert oder schon älter, und kein Ereignis holte sie nach.
- **Erholung nach einem Verbindungsfehler** (`live/erholung.ts`): Die Nachlieferung des Stroms bringt
  nur, was sich geändert hat; ein gescheiterter Abruf bliebe still alt. Deshalb lädt jedes `open`,
  jedes Ereignis des Stroms (auch der Herzschlag) und jeder gelungene Abruf die beobachteten Abfragen
  des Einsatzes nach, die an einem `istVerbindungsfehler` stehen, samt Freigaben und Einstellungen,
  gebündelt in einem Fenster. Ein Scheitern löst nie einen Abruf aus, vergebliche Versuche wachsen
  auf 60 s Abstand, 403, 404, 500 und die eigene 503 sind nie dabei.
- **Ohne Live-Strom keine Ruhe:** Ist er unterbrochen (`useLiveUnterbrochen`, dieselbe Schwelle wie
  OFFLINE, GETRENNT und VERBINDE im Kopf), führt die Alarmzeile „Live-Verbindung“ als fehlend, auch
  wenn jeder Abruf glückte; der Lagemonitor nicht, er lädt im eigenen Takt. Ein Aufbau, der nach
  8 s weder geöffnet hat noch gescheitert ist, zählt ebenso, auch der erste.
- **Ein Aufbau ohne jedes Zeichen wird neu versucht** (`live/liveVerbindung.ts`, LLH-2677): Kommt
  nach dem Anlegen oder dem letzten Fehler 20 s lang weder `open` noch `error`, schließt die Leitung
  den Versuch und geht den Weg eines aufgegebenen Stroms (Sitzungsprobe, Rückzug, Vorzug durch einen
  Beleg). Die Anzeige bleibt „wird aufgebaut“. Gegen die Schleife auf einer langsamen Leitung
  verdoppelt sich die Frist je Hänger in Folge bis 120 s und ist nie kürzer als das Doppelte des
  längsten Aufbaus, der auf der Seite schon glückte. Ein Browser, der immer wieder `error` meldet,
  verbindet sich selbst neu und hängt nicht.
- **Neu verbinden nach einem geschlossenen Strom** (`live/liveVerbindung.ts`): Der erste gelungene
  Abruf nach dem Ausfall zieht den Versuch vor, statt bis zu 45 s zu warten, einmal je Ausfall. Den
  Ausfall meldet ein gescheiterter Abruf oder die Sitzungsprobe der Leitung (Netzfehler, 502, 503,
  504, auch die eigene 503). Der Mindestabstand zum letzten Versuch (5 s) verdoppelt sich mit jedem
  Vorzug bis 20 s: Ein schwankender Server wird nicht überrannt, und kommt er zurück, steht der Strom
  bald wieder. Von vorn beginnt er nach dem ersten Herzschlag eines Stroms oder wenn der Server 30 s
  lang nicht antwortete.
- **Was nur die Person auslöst, lädt nie von selbst:** Schreibt der Server einen Abruf ins
  Zugriffsprotokoll oder ist die Antwort ein Druckbeleg, steht der Key in `MANUAL_ONLY_KEYS`
  (`api/queryKeys.ts`). Der Client setzt ihm `meta.manualOnly`, ohne Retry, Fokus- und
  Netzwechsel-Neuladen; Erholung und Vollabgleich lassen ihn aus. Den alten Stand kennzeichnet der
  Hinweis, neu lädt nur „Erneut abrufen“. Eine neue protokollierte GET-Route kommt in denselben
  Zug in `tests/zugriffsprotokoll_guard.rs` und `api/manualOnly.guard.test.ts`.
- **Gelöscht wird Speicher und Platte** bei Abmelden, 401 (über `logout()`) und
  Benutzerwechsel (`offline/lagebildSitzung.ts`). Eine **401 im Betrieb** (LLH-1770,
  `auth/AGENTS.md`, „Sitzung beendet im Betrieb“) löscht sofort nur die Platte
  (`lagebildUnterbrechen`, Speichern ruht); der Speicher geht erst mit dem vollen Ausgang nach
  Frist oder „Abmelden“. Die Offline-Queue bleibt, sie ist
  Beweissicherung. Beim **Start** löscht ein Verwerfen nur die Platte: Ein `clear()` dort
  räumte die Abfragen einer schon eingehängten Seite ab (130 rote Tests).
- **Rechteentzug im Fehler-Seam** (`api/queryClient.ts`): 403/404 auf den Einsatzkopf räumt
  den ganzen Einsatz, 403 auf einen anderen Key dessen Prefix im Einsatz. Die Trennlinie
  verläuft zwischen **beobachtet und unbeobachtet**: Beobachtete Queries verlieren nur ihre
  Daten und stehen auf `error` (`setState`), unbeobachtete werden entfernt. Entfernte beobachtete Geschwister (ETB-
  Liste und -Zähler) stießen sich sonst gegenseitig neu an, eine Abrufschleife.
  `resetQueries` scheidet aus demselben Grund aus. Eine Sperrmarke je Bereich hält die
  geleerten Queries bis zum nächsten Erfolg von der Platte, aus dem Vorrat und von der
  Offline-Wiederherstellung fern. Die läuft als eigener Schritt (Filter unmittelbar vor
  `hydrate`), nicht über `persistQueryClientRestore`.
- **Keine Mutationen, kein Einzelstand über 24 h** (`lagebildDehydrierOptionen`): Pausierte
  Mutationen trügen sonst ihre `variables` (Chat, Personen) auf die Platte.
- **„· offline“ entscheidet `Datenstand` selbst** (`useOhneVerbindung`,
  `offline/verbindung.ts`). Es gilt, wenn der Browser offline ist **oder** Abrufe an der Leitung
  scheitern. `navigator.onLine` allein trägt nicht: Chromium meldet nach einem Neuladen unter
  Playwrights Offline-Schalter `true` (gemessen), im Feld steht oft das WLAN ohne Server.
  Eine 502/503/504 **mit** dem `{error}`-Umschlag des eigenen Servers
  (`ApiError.vomAnwendungsserver`) ist keine Unerreichbarkeit, sonst setzte eine gescheiterte
  Pegel-Vorhersage die ganze App auf „offline“.
- **Die erste Speicherung erfolgt beim Abonnieren.** Das Abonnement sieht nur künftige
  Änderungen. Hatte die Seite ihre Abfragen schon fertig, blieb der Stand sonst leer
  (gemessen an der Lagekarte).
- **Testfallen:** `gcTime: 0` des Testclients räumt wiederhergestellte Einträge sofort. Wer
  sie prüft, nimmt einen eigenen `QueryClient`. Das Test-Setup räumt die Lagebild-DB ohne
  `await`, ein wartendes `afterEach` verschob den Takt zwischen Tests. Eine Mutationsprobe
  am Prod-Bundle baut mit `vite build`, nicht mit `pnpm build`: Dessen `tsc -b` bricht an
  einem ungenutzten Import ab, und `dist` bleibt still der alte Stand.
- Herleitung und Prüfspur: `openspec/changes/archive/2026-09-30-lfh-723-lagebild-offline-lesen/design.md`,
  Prüfliste `docs/superpowers/specs/2026-09-28-lfh-723-pruefliste.md`. Die übrigen Gerätedaten
  regelt der nächste Abschnitt.

## Räumen nach einer Schwärzung (LFH-996)

- **Erkannt wird an Antworten, nicht an Ereignissen:** Einsatzkopf und Einsatzliste tragen
  `teilschwaerzungen` (fehlt = 0, wächst nur). `offline/schwaerzungsWaechter.ts` hängt an jedem
  QueryClient aus `erzeugeQueryClient`, auch an gekoppelten Geräten. Ein höherer Stand setzt die
  **Räummarke** des Einsatzes (`lagebildRaeummarkeSetzen`, Geräteuhr = Zeitpunkt der Antwort),
  entfernt unbeobachtete Queries des Einsatzes und ruft beobachtete neu ab, auch Detail-Keys.
  Kein `resetQueries`. Erstes Sehen (Abruf, `hydrate`, Vorrat) merkt nur den Stand.
- **Ausnahme `meta.manualOnly` (LLH-2675):** Eine beobachtete Query aus `MANUAL_ONLY_KEYS`
  (Personendetail, Druckansichten) lädt nicht neu, ihr Abruf schriebe einen Zugriff ins
  Protokoll, den niemand getan hat. Sie verliert sofort ihre Daten (laufender Abruf still
  abgebrochen) und steht im Fehlerzustand mit `NachSchwaerzungGeleert`
  (`offline/nachSchwaerzungGeleert.ts`). `SeitenFehler` zeigt dafür `SeitenGeleert` („Stand nach
  einer Schwärzung geleert“, `info`, „Erneut abrufen“); Ansichten mit eigenem Fehler-`Alert`
  prüfen `istNachSchwaerzungGeleert` davor. Eine neue Ansicht eines solchen Keys braucht
  denselben Zweig.
- **Die Marke gilt in `lagebildStandZulaessig`:** ein Stand vor ihr kommt nicht auf die Platte,
  nicht aus dem Vorrat und nicht ins `hydrate`. `abonnieren` belegt den Wächter aus dem Vorrat
  vor, sonst fiele eine Schwärzung zwischen zwei Sitzungen nicht auf.
- **Ein Einsatz, den die vorige Liste kannte und die neue nicht, wird geräumt wie beim 404 auf
  den Kopf** (Sperrmarke, unbeobachtete weg, der beobachtete Kopf lädt neu). Ohne vorige Liste
  wird nichts geräumt; `clear()` vergisst sie.
- Die Offline-Queue und die ETB-Entwürfe bleiben (eigene Eingaben, Beweissicherung).
- Herleitung: `openspec/changes/archive/2026-10-05-lfh-996-schwaerzung-clients-raeumen/design.md`.

## Gerätedaten beim Abmelden (LFH-767)

- **Jeder Speicherort steht in `GERAETESPEICHER`** (`offline/geraetRaeumung.ts`) mit
  Entscheidung und Grund. `geraetRaeumung.guard.test.ts` findet jede Datei, die `openDB`
  aufruft oder in `localStorage`/`sessionStorage` schreibt (auch über `sicherSchreiben`), und
  wird ohne Eintrag rot. Ein Ort `jeder-ausgang` nennt seinen Räumschritt (`schritt`) in genau
  einer der Mengen `PLATTE` (IndexedDB, `localStorage`) oder `TAB` (`sessionStorage`), sonst
  bliebe er bei einer unterbrochenen Sitzung liegen (LLH-2012, derselbe Guard).
- **Grundsatz:** Was der Server wieder liefern kann, geht bei jedem Ausgang (Quittungen,
  Ortscache, Erfassungswerte). Was nur auf dem Gerät liegt (ETB-Entwürfe) oder
  bei einem Ausfall fehlte (gemerkte Unwetterwarnungen, `clearWarnungen`), überlebt ein
  Sitzungsende, gebunden an `benutzer_id` und ohne angemeldeten Besitzer höchstens 24 h. Die
  Offline-Queue bleibt bei jedem Ausgang. Geräte-Einstellungen ohne Personenbezug bleiben.
- **Zeilen eines früheren Gerätekontos** übernimmt nur eine neue Gerätesitzung derselben Stelle
  (LLH-1331, `offline/fruehereKopplung.ts`, Regel in `frontend/src/geraet/AGENTS.md`,
  „Vorgemerktes überdauert die Kopplung“); gezählt per Index-`count()`, nie über Payloads.
- **Abgelehnte Queue-Einträge sind befristet** (LFH-1093): 30 Tage ab `abgelehnt_at`, geräumt
  beim Öffnen von `lifeline-offline` ohne Versionssprung, für jeden Benutzer und den Altbestand
  ohne Bindung, an der Geräteuhr wie `abgelehnt_at` selbst. Ausstehende Einträge haben keine
  Frist. Der Einsatzabschluss ist bewusst kein Anlass: offline unbekannt, und die Nachbereitung
  braucht den Beleg. Spec `geraetedaten-raeumung`, „Abgelehnte Queue-Einträge sind befristet“.
- **Ein Weg hinaus:** `abmeldenLokal(anlass)` im `AuthProvider` ruft nach `lagebildLoeschen`
  `geraetRaeumen(anlass)`. `logout()` übergibt `'abmelden'`, die beiden 401-Wege
  `'sitzungsende'`; eine 401 schon beim Start räumt mit demselben Anlass. Eine 401 im Betrieb
  räumt zunächst nur die Platte (`geraetPlatteRaeumen`: IndexedDB und `localStorage`), der
  Speicher des Tabs (`sessionStorage`, Arbeitsspeicher) bleibt bis zur Frist (LLH-1770). Nach Start und jeder Anmeldung räumt `geraetFuerBenutzerRaeumen` fremde und
  abgelaufene Daten. Beide werfen nie, jeder Ort wird einzeln versucht, und **keiner wird abgewartet**: Ein Tab mit altem Bundle hält eine DB im alten Schema offen, dann hinge das Upgrade und mit ihm der Login (`auth/geraetRaeumung.haengt.test.tsx`). Die Kanalmeldung `abgemeldet` trägt den Anlass, damit andere Tabs beim Abmelden auch die Entwürfe räumen.
- **Während der Sitzung begrenzt** (LFH-941): Die Personen-Erfassungsquittung trägt nur
  `person_id` und `registrier_nr` (Bestand wird beim Öffnen und beim Lesen gekürzt); die
  Personenseite holt die Person aus dem Cache. Der Ortscache (`{ name, at }`) löscht
  beim Öffnen, was älter als 30 Tage ist, und hält höchstens 5 000 Einträge. Leere Entwürfe:
  `etb/AGENTS.md`. Der Queue-Zähler liest seit LLH-2205 die Zeilen (die Speicherkennung hat keinen
  Index), gibt aber nur Zahlen heraus, auch für „nicht zugeordnet“; der Hook lädt
  höchstens einmal je `ZAEHLER_DROSSEL_MS` (LFH-939, D5). Bis die Queue antwortet, beginnt der
  Hook über alle Einsätze mit dem zuletzt gelesenen Stand der Person (`offline/queueZaehlerMerker.ts`,
  ein Platz, LLH-1910), sonst stünde „WARTET n“ erst nach dem ersten Bild; jeder Ausgang räumt ihn, das erste Laden
  nach einer Anmeldung und ein Gerät ohne Browserspeicher kennen die Zahl also noch nicht. Herleitung: `openspec/changes/archive/2026-10-06-lfh-939-941-offline-speicher-begrenzen/design.md`.
- **Kein IndexedDB-Versionssprung ohne Not** (LFH-941, D9): Ein Tab mit altem Bundle hält die
  alte Version offen, das Upgrade im neuen Tab hinge, mit ihm Anmeldung, Queue oder
  Ortsvorschau. Neuer Inhalt geht in die bestehenden Stores, der Bestand wird beim Öffnen
  umgeschrieben und beim Lesen toleriert. `lifeline-lagebild`, `lifeline-offline` und
  `lifeline-ortcache` tragen einen `blocking`-Handler (Verbindung schließen und vergessen), damit
  ein künftiges Upgrade nicht auf sie wartet; Nachweis je DB ein Test, der aus einem zweiten
  Öffner hochstuft.
- **Testfalle:** Ein Räumtest liest die Platte über `test/rohIdb.ts` (eigene Verbindung), nicht
  über die Modulfunktionen — ein Index blendet fremde Zeilen nur aus.
- Herleitung: `openspec/changes/archive/2026-10-02-lfh-767-geraet-raeumung-abmelden/design.md`.

## Instanzbindung (LLH-2205, LLH-2378, ADR-0179)

- **Identität = (Benutzer-ID, Speicherkennung).** `benutzer.id` ist nur je Datenbank eindeutig
  und wird dort wiedervergeben (gelöschtes Konto, ältere Sicherung); Instanzen unter derselben
  Origin teilen den Browserspeicher. Die Speicherkennung ist seit LLH-2378 je Konto (Instanz und
  feste Konto-Kennung) und trennt auch Konten gleicher ID. Sie kommt aus `/me`, der Tab hält sie
  in `auth/identitaet.ts` (`aktuelleSpeicherKennung`). Vergleiche über `gleicheIdentitaet`, nie
  über die ID allein.
- **Übergang (LLH-2378):** Die instanzweite Kennung von vor dem Update (`/me` →
  `speicher_kennung_instanz`, gemerkt über `setzeUebergangsKennung`) zählt wie keine Kennung.
  Wer eine Kennung als „ohne“ prüft, nimmt `wirksameKennung`, nicht `!instanz`. Altbestand, der
  vor der Anlage des Kontos entstand (`vorDemKonto` mit `erstellt_at` aus `/me`), gehört einem
  gelöschten Konto gleicher ID: nicht übernehmen, nicht anzeigen.
- **Jeder neue Speicher mit Benutzerbezug trägt die Kennung** (Feld `instanz`, Merker
  `<id>@<kennung>`), ohne Index und **ohne Versionssprung**; gefiltert wird im Code. Zeilen ohne
  Kennung sind Altbestand von vor LLH-2205.
- **Warteschlange:** Lesen liefert nur Zeilen der Kennung des Tabs; Zeilen einer anderen Kennung
  zählen als „nicht zugeordnet“ und bleiben, bis jemand verwirft. Jede Queue-Anfrage trägt
  `X-Offline-Queue-Instanz` (`queueSendOptionen`). Zeilen und Entwürfe ohne Kennung übernehmen
  `queueAltbestandUebernehmen` und `entwuerfeAltbestandUebernehmen` nach **jeder** online
  bestätigten Prüfung (`AuthProvider`), nie beim Start ohne Netz: ein Tab mit altem Bundle oder
  ohne bekannte Kennung schreibt weiter ohne sie.
- **Lagebild-Kopf, Entwürfe, Gerätekonten:** ein Kopf oder Entwurf mit anderer Kennung ist fremd
  wie ein anderer Benutzer; ohne Kennung gilt er als eigen und bekommt sie. Lernt der Tab die
  Kennung erst nach der Anmeldung, setzt `lagebildKennungNachtragen` die Vorhaltung mit ihr neu
  auf. Speichern überschreibt die Kennung eines Entwurfs nie. Gerätekonten übernehmen nur Konten
  gleicher Kennung oder ohne Kennung, und je Konto nur passende Zeilen: ein Konto mit Kennung
  die seiner Kennung und ohne, ein Altkonto nur die ohne. Zählen und Verwerfen („frühere
  Kopplung“) treffen je Konto nur Zeilen seiner Kennung bzw. ohne Kennung, nie Zeilen einer
  Person dieser Instanz mit derselben ID.
- **Grenzen:** Ein Tab mit altem Bundle sendet ohne `X-Offline-Queue-Instanz`; der Server lässt
  den fehlenden Kopf absichtlich durch (Abwärtskompatibilität), Restrisiko bis alle Tabs neu
  geladen sind. Kennt ein Tab die Kennung nicht (Start ohne Netz aus einem Altkopf), gelten
  Zeilen und Entwürfe ohne Kennung als eigen; eine fremde Instanz antwortet ohnehin mit 401,
  weil die Sitzung an die Datenbank gebunden ist. ADR-0179 (ersetzt ADR-0128).

## Schreiben ohne Netz (LFH-705)

- **Mutationen pausieren nie** (LLH-1950): `erzeugeQueryClient` (`api/queryClient.ts`) legt
  `networkMode: 'always'` unter die Mutations-Vorgaben, für Produktion und jeden Testclient.
  Ohne Netz scheitert eine Mutation sofort mit `NetzFehler`; die Erfassungshülle zeigt den Grund
  im Dialog, Abbrechen bleibt möglich, und nach der Rückkehr des Netzes geht nichts still hinaus.
  Was ohne Netz gelten soll, geht über die Offline-Queue (`offline/schreiben.ts`), nie über den
  Mutations-Cache. Wer `'online'` ausdrücklich an eine Mutation setzt, begründet es dort. Herleitung:
  `docs/superpowers/specs/2026-11-22-guuku50j-mutationen-ohne-netz-design.md`.
- **Eine Mutation, die eine `erfasse…OfflineFaehig`-Funktion aus `offline/schreiben.ts` ruft,
  läuft mit `networkMode: 'always'`.** Die Funktion entscheidet selbst, ob sie sendet oder
  vormerkt. TanStacks Vorgabe `'online'` hielte die Mutation ohne Netz an: Dann erschiene
  nie „Offline vorgemerkt“, und nach der Rückkehr des Netzes ginge die Erfassung online
  hinaus. Bis LFH-705 galt das für alle fünf solchen Mutationen.
- **Die medizinischen Einträge einer Person gehen über EINE Aktionsart je POST**
  (LLH-1138, Change `y18v58dt-pat-kern`, D8): Sichtung, Anlass, Verbleib, Notiz, Transport,
  Maßnahme und Verletzung als `PersonEintragAktion` (`offline/personEintrag.ts`, `sendPersonEintrag` exhaustiv,
  auch im Abgleich), vorgemerkt über `savePersonEintragOfflineCapable` und damit über
  `mitErfassungszeitOfflineFaehig`: Erfassungszeit nach der Serveruhr, `client_id` für das
  Replay, „Bestätigt von“ reist mit. Die Aktion trägt `person_id` und die Registriernummer als
  `bezeichnung` (Quittung, Wiederherstellungsbereich: „Abgelehnte Sichtung: R-012“). Was sich ohne
  Netz vormerken lässt, ist genau diese Liste (`PERSON_EINTRAG_ARTEN`): Aufheben einer Maßnahme
  oder Verletzung bleibt online und ist ohne Netz mit Grund gesperrt, weil seine Route weder
  `client_id` noch Erfassungszeit trägt (ein Replay endete in 409); PAT-Nummer und Kontamination
  (PATCH) ebenso. Vorgemerktes einer Person zeigt `useVorgemerktePersonEintraege` am Ort.
- **Personendaten und „Zustand / Verdacht“ sind ohne Netz gesperrt, nie vorgemerkt** (LLH-1103,
  Spec `personendaten-bearbeiten`, „Ohne Netz gesperrt“): es gibt keinen PATCH-Weg in die Queue,
  und der Grund steht da, bevor jemand tippt. Bis LLH-1950 hätte eine pausierte Änderung nach der
  Rückkehr still einen Wert überschrieben, den niemand gesehen hat.
  Gefragt wird `useOhneVerbindung`. Ein Wortlaut für jeden dieser Gründe:
  `OHNE_VERBINDUNG_NICHT_AENDERBAR` (`offline/verbindung.ts`). Wo der Grund der Personendaten
  steht: `frontend/src/personen/AGENTS.md`, „Personendaten nur feldweise“. „Zustand / Verdacht“
  (Patientenkopf und Betroffenenliste, `ZustandSchreiben`) trägt ihn am Feld; ein getippter
  Entwurf bleibt stehen und geht erst mit Verbindung hinaus.
- **Ein gesammelter Schreibvorgang setzt die `client_id` beim Abschluss, nicht beim ersten
  Tipp** (LLH-1032, Sammelbuchung der Verpflegung, `verpflegung/useAusgabeSammlung.ts`). Ein
  Abschluss ohne Ort für Erfolg oder Ablehnung (Unmount, Routenwechsel, `pagehide`,
  `visibilitychange=hidden`) schreibt ohne Sendeversuch in die Queue
  (`merkeVerpflegungsausgabeVor`), kein `sendBeacon` und kein `fetch(keepalive)`: die umgingen
  `apiSend` samt CSRF, Serveruhr-Versatz und Antwort. Der Sync sendet und legt Ablehnungen in den
  Wiederherstellungsbereich. Ein Bündel, das an Ort und Stelle gesendet wird, ist keine Mutation
  (nichts zu pausieren); `networkMode` stellt sich dort nicht.
- **Was vorgemerkt ist, kennt der Server noch nicht** (LLH-1075 Teil III, Eintreffen am
  Bereitstellungsraum, `erfasseEintreffenOfflineFaehig`): Eine Fachseite zeigt ihre vorgemerkten
  Schreibaktionen über `useVorgemerkteSchreibaktionen(benutzer, einsatz, art)` als „Vorgemerkt“
  bzw. „ausstehend“, getrennt von den Serverdaten und nicht in deren Kennzahlen. Ein Dialog, der
  Treffer aus dem Cache anbietet, nimmt die vorgemerkten derselben Art dazu: eine schon
  vorgemerkte Kraft steht gesperrt mit „vorgemerkt …“ und ist kein Ziel für „Diese buchen“, eine
  vorgemerkte Neuanlage gleichen Namens heißt „Schon vorgemerkt“. Fehlen die Daten für eine
  Prüfung (nicht geladen), meldet der Client nichts, der Server prüft beim Senden. Der Abgleich
  lädt die Fachansicht neu (`await invalidateQueries`), bevor er die Zeile entfernt, wie bei der
  Ausgabe. Ablehnungen nennen im Wiederherstellungsbereich das Objekt (`bezeichnung`, beim
  Eintreffen dazu `name`, bei einer Ausgabe an einer Stelle deren Namen aus `stellen[]` der
  Verpflegung, LLH-1298), nie nur Kennungen.
- **Ein Anruf am Informationstelefon wird vorgemerkt** (LLH-2494, `erfasseAnrufOfflineFaehig`,
  Art `anruf`): `mitErfassungszeitOfflineFaehig` füllt das Zeitfeld der Route (`zeitFeld`, hier
  `eingang_at`), sonst `zeitpunkt_at`. Die Aktion trägt Name und Rückrufnummer des Anrufers;
  Liste, Wiederherstellungsbereich und Hinweisband nennen nur das Anliegen (Notiz im Band wie bei
  einer Meldung), der Beleg einer Ablehnung alles. Einzelheiten: `infotelefon/AGENTS.md`.
- **„Alle gelesen“ der Eingänge wird vorgemerkt, nicht gesperrt** (LLH-1422,
  `saveEingaengeGelesenOfflineCapable`, Spec `benachrichtigungen`, „Verlauf ohne Netz“): Aktion
  `eingaenge_gelesen` mit `bis_id`, ohne `client_id` und Erfassungszeit, weil der Server nur
  offene Zeilen bis `bis_id` setzt (idempotent, nie ein Wert überschrieben; Ausnahme in ADR-0008).
  Der Lesestand ist ein Zustand der Person, keine Kennzahl: die Zahl fällt sofort
  (`setQueryData`), und bis zum Senden legt `useBenachrichtigungVerlauf` das Vorgemerkte über
  jeden Abruf, sonst spränge sie bei der Rückkehr des Netzes zurück, weil der Rahmen den Verlauf
  vor dem Abgleich abruft. Das Paneel zeigt „Offline vorgemerkt“.
- **Ein einzelner Eingang wird ebenso vorgemerkt** (LLH-1477,
  `saveBenachrichtigungQuittiertOfflineCapable`): Aktion `benachrichtigung_quittiert` mit der
  Kennung, ohne `client_id`, weil der Server nur eine offene Zeile quittiert. Den Ort (Benutzer,
  Einsatz) bindet `useQuittiereNachNutzer(einsatzId)` der Einsatz-Zentrale; Sprung aus dem
  Verlauf, Toast und Eingangsband laufen darüber, ein Klick auf eine Push-Meldung landet bei Toast
  oder Band des Tabs. Die Zahl fällt sofort, die Überlagerung im Verlauf gilt wie oben, und das
  Nachreichen nimmt vorgemerkte Kennungen als quittiert, auch nach einem Neuladen. Kein „Offline
  vorgemerkt“: das Paneel schließt nach dem Sprung. Eine aufgeräumte Benachrichtigung (404) räumt
  der Abgleich ohne Karte ab; eine andere Ablehnung gibt sie im Tab wieder frei und lädt den
  Verlauf neu. Die Org-Zentrale (ohne Einsatz) quittiert nur online: scheitert es,
  zeigt das Nachreichen die Benachrichtigung wieder. Beide Routen prüfen den Kopf des erwarteten
  Benutzers.
- **Ein Schaden wird vorgemerkt wie ein Eintreffen** (LLH-2495, `erfasseSchadenOfflineFaehig`):
  Aktion `schaden` mit `client_id` und Erfassungszeit, `bezeichnung` („Sachschaden · Hauptstr. 3“)
  nur für Quittung und Wiederherstellungsbereich. Der Server liefert für dieselbe `client_id` den
  schon angelegten Schaden, auch nach dem Abschluss des Einsatzes. Die Schadenseite zeigt
  Vorgemerktes als „Nicht gesendet“ über der Liste, nicht in Liste, Kennzahlen und Karte.
  „Geschädigt“ bietet nur Personen und Kräfte aus der Serverliste an, keine vorgemerkten.
  Anhänge, Bearbeiten, Übergeben und Löschen bleiben online.
- **Erledigt und Erübrigt einer Erinnerung werden vorgemerkt** (LLH-2495, ADR-0166,
  `saveErinnerungAbschlussOfflineCapable`): Aktion `erinnerung_abschluss` mit Ziel und
  Erfassungszeit, ohne `client_id`. Der Server schließt mit dieser Zeit ab; steht die Erinnerung
  schon im Ziel, ist das Erfolg, ein anderer Abschluss oder eine Wiederöffnung danach ist 422 mit
  Grund und landet im Wiederherstellungsbereich. Die Karte bleibt unter „Offen“, trägt „Erledigt
  vorgemerkt“ bzw. „Erübrigt vorgemerkt“, und ihre Knöpfe sind gesperrt; ein Rückgängig gibt es
  erst, wenn der Server den Wechsel kennt. Online geht der Wechsel ohne Erfassungszeit wie bisher.
- **Vorgemerkt heißt nicht offline** (LLH-1758): Ein Vormerken trägt seinen Grund
  (`OfflineSchreibErgebnis` 'vorgemerkt' mit `grund`, `vormerkGrund` in `offline/fehler.ts`).
  `serverfehler` gilt genau bei einer Antwort des eigenen Servers (`vomAnwendungsserver`) mit
  408, 429 oder 5xx, alles andere Vormerkbare ist `offline` (dieselbe Grenze wie „· offline“).
  Jede Rückmeldung nimmt ihren Wortlaut aus `vorgemerktText` (`offline/vorgemerktText.ts`):
  „Offline vorgemerkt: …“ bzw. „Server-Fehler – … vorgemerkt, wird erneut gesendet“, der zweite
  länger (`vorgemerktDauer`). „Erfasst: n“ der Erfassungshülle zählt nur Angenommenes,
  Vorgemerktes steht daneben als „nicht gesendet: m“. Der Kopf zeigt ausstehende Aktionen als
  Knopf „n NICHT GESENDET“, die Betriebszeile als „n nicht gesendet“; beide öffnen den
  Wiederherstellungsbereich (`openWiederherstellung`), der oben `NichtGesendetListe` zeigt
  (alle Einsätze, „Jetzt erneut senden“, kein Verwerfen). Vorgemerkte Meldungen und
  Lagemeldungen stehen als „Nicht gesendet“ über ihrer Liste. Herleitung:
  `docs/superpowers/specs/2026-11-20-vr2k8af0-sendestatus-ehrlich-design.md`.
- **Seitentests schalten offline über `setzeOnline` (`test/utils.tsx`)**, nicht nur über
  `navigator.onLine`. Ein Browser führt beim Ereignis `offline` auch TanStacks `onlineManager`
  nach. Der alte Testaufbau blieb gegen den Fehler grün. Geladen wird dabei online, dann fällt
  das Netz weg.
- **Der Erfassungszeitpunkt (`zeitpunkt_at`) einer vorgemerkten Stand- oder
  Belegungsmeldung gilt nach der Serveruhr** (`serverJetzt()` aus `offline/serveruhr.ts`,
  Versatz aus dem `Date`-Header jeder Antwort von `apiGet`, `apiSend` und `apiUpload`). Ohne
  frischen Versatz gilt die Geräteuhr. Herleitung:
  `openspec/changes/archive/2026-10-01-lfh-705-serveruhr-versatz-offline/design.md`.
- **„Jetzt“ beim Erfassen gilt nach der Serveruhr** (LFH-895), online wie offline: die
  vorbelegte Ereigniszeit von ETB-Eintrag (samt `erfasst_lokal_at`) und Meldung, der Vorschlag
  im Zeit-Chip der ETB-Erfassung, der Knopf „Jetzt“ jeder `ZeitpunktEingabe`, die Bausteine
  `{datum}`/`{uhrzeit}` und der Nachtrag der Kräfte-Zeitachse. Alle nehmen `serverJetzt()`, nie
  `dayjs()`, damit „Chip öffnen, OK“ und „Chip weglassen“ dieselbe Zeit ergeben. Eine
  Zukunftsprüfung im Client an einer Zeiteingabe misst an derselben Uhr, sonst fällt „Jetzt“ auf
  einem nachgehenden Gerät durch. Eine eingetragene Zeit geht unverändert hinaus. Der Server
  begrenzt ETB- und Meldungs-Ereigniszeiten bewusst nicht. Herleitung:
  `openspec/changes/archive/2026-10-04-lfh-895-ereigniszeit-serveruhr/design.md`.
- **Dasselbe gilt für jede gesendete Vorbelegung „jetzt“** (LFH-1031): Auftrag „erteilt am“,
  Alarmzeit beim Anlegen eines Einsatzes, Fälligkeit einer Erinnerung, Zeitpunkt, Schnellwahl
  und Terminprüfung beim Abschluss einer Lagebesprechung, Vorgabe und Schnellwahl der
  Wiedervorlage. Tests: `test/vorgehendeUhr.ts`.
- **Laufende Anzeigen ticken nach der Serveruhr** (LLH-2324): `useMinutenTakt`
  (`components/`) und `useUhr`/`useEinstufungsUhr` (`abloesung/useUhr.ts`) liefern Serverzeit
  und lesen neu, sobald sich der Versatz um mehr als 1 s ändert (`useServeruhrVersatz`, Abo
  `abonniereServeruhr`). Die Kopfzeilenuhr zeigt diese Zeit, ab 1 min Abweichung mit der Marke
  „Gerät +5 min“ (`uhrAbweichung`). Ein Zeitstempel der Geräteuhr (`dataUpdatedAt`), der neben
  oder gegen diese Zeit steht, geht durch `aufServeruhr`. Neue Seitenuhren nehmen einen der beiden
  Hooks, kein eigenes `setInterval(() => dayjs())`.
- **Jede Uhr außerhalb der Hooks ist eingeordnet** (LLH-2417): Vergleicht sie mit einem
  Zeitpunkt des Servers (Frist, „überfällig“, „vor n min“, Kalendertag), liest sie
  `serverJetzt()`/`serverJetztMs()`; reine Helfer wie `zeitKurz`, `heuteInZone`,
  `faelligGruppe` tun das schon als Vorgabe für `jetzt`. Ein Datenstand der Geräteuhr in Druck
  oder Bericht geht durch `datenstandAufServeruhr`, gedruckte und gesendete „jetzt“ ebenso nach
  der Serveruhr. Bei der Geräteuhr bleibt nur, was mit einem Zeitstempel desselben Geräts
  verglichen wird (Gesten, lokale Entwürfe, Warteschlange, Cache-Alter, Sitzung): dort kürzt
  sich ein Versatz heraus. Der Wächter `src/serveruhr.guard.test.ts` führt diese Stellen mit
  Grund und wird bei jeder neuen Fundstelle rot.

## Anträge am Spiegel (LLH-1492)

Gilt für `einsatz/spiegel/`, `api/antragEreignis.ts`, `api/spiegelAntraege.ts`,
`offline/antragAlsVormerkung.ts` und jede Stelle, die das Ergebnis einer
`erfasse…OfflineFaehig`/`save…OfflineCapable`-Funktion auswertet. Herleitung:
`openspec/changes/archive/2026-11-10-polrv1lt-spiegel-antraege/design.md`, D9 und D13.

- **Am Spiegel wird beantragt, nicht geschrieben.** Führt eine andere Instanz den Einsatz
  (`EinsatzAnzeige.spiegel` gesetzt), antworten genau die vormerkbaren Erfassungen mit **202** und
  `{ antrag: { id, zustand } }` statt der Ressource. „Eingänge gelesen“ und das Quittieren einer
  Benachrichtigung sind keine Anträge, sie bleiben lokal. Die Funktionen kennen dafür das dritte
  Ergebnis `{ zustand: 'beantragt', antrag }` (`OfflineSchreibErgebnis`); der ETB-Weg
  (`useEtbErfassung.erfassen`) gibt wie beim Vormerken `null` zurück. Ein beantragter Eintrag hat
  keine Zeile, keine Nummer und kein „Rückgängig“; die Seite quittiert „Beantragt: …“.
- **Erst die Warteschlange, dann der Antrag.** Ohne Netz merkt die Funktion auch am Spiegel vor wie
  sonst. Beim Senden (Abgleich, `useOfflineSync`, ETB-Flush) wird daraus ein Antrag: die 202 gilt
  als angenommen, die Zeile verlässt die Warteschlange. Dieselbe `client_id` ergibt beim Server
  denselben Antrag, ein Replay legt keinen zweiten an.
- **Ein Ereignis für jeden Antrag:** `apiSend` meldet jede 202 mit Antrag als `ANTRAG_EREIGNIS`
  (`api/antragEreignis.ts`), gleich ob sie aus der Erfassung oder der Warteschlange kam. Darauf
  gleicht `useSpiegelAntraege` Antragsliste und Einsatzkopf ab (die Zähler stehen im Kopf).
  Übernahme und Ablehnung ändern die Zähler im Kopf; ändern sie sich, lädt das Band die Liste
  neu (es holt den Kopf im Takt, auch ohne `lagged`).
- **Anträge stehen, wo Vorgemerktes steht** (Spec `spiegel-antraege`):
  `useVorgemerkteSchreibaktionen` hängt die offenen Anträge derselben Art aus dem Cache an
  (`antraegeAlsSchreibaktionen`, Kennzeichen `antrag`); das ETB nimmt sie über
  `etbAntraegeAlsAusstehend` als ausstehende Zeilen ohne Nummer. Die Seite schreibt „beantragt“
  statt „vorgemerkt“, getrennt von den Daten und nie in deren Kennzahlen. Abgelehnte stehen mit
  Grund nur im Hinweisband (`SpiegelBand`). Die erfassten Daten tragen die Kennungen der führenden
  Instanz; deren Verweisfelder fallen weg (`VERWEISFELDER`), damit kein Antrag an einer lokalen
  Zeile mit zufällig gleicher Kennung hängt. Geladen werden die Anträge vom Hinweisband im
  Einsatzrahmen; Hooks ohne `QueryClientProvider` lesen eine leere Liste. Wo eine Seite
  Vorgemerktes an einem Body-Verweis erkennt (Abmeldung an Haushalt oder Person), reicht das für
  Anträge nicht: dort sperrt ein offener Antrag derselben Art am selben Ziel weitere Erfassungen
  mit Grund (`RegistrierungPaneel`, „Abmeldung beantragt“).
  Ein beantragter Schaden (LLH-2495) steht auf der Schadenseite unter „Beantragte Schäden“;
  seine Geschädigten-Verweise fallen weg.
- **Der Query-Key `antraege` bleibt draußen** aus `LAGEBILD_OFFLINE`
  (`lagebildOffline.guard.test.ts`): er ist ein Stand des eigenen Servers, ohne Verbindung zu ihm
  trägt die Warteschlange, und ein alter Stand von der Platte zeigte „ausstehend“, was längst
  übernommen oder abgelehnt ist. Live hängt er am Ereignis `einsatz` und damit am Vollabgleich nach
  `lagged`, den der Spiegel je übernommener Lieferung meldet.
- **Schreibrecht:** am Spiegel liefern `darfImEinsatzSchreiben`, `darfLeitungsaktion`,
  `darfZugriffVerwalten`, `darfEinsatzVerwalten` und `darfModuleVerwalten` `false`
  (`einsatz/schreibrecht.ts`); die Erfassungsorte fragen `darfBeantragen(einsatz, modul)`,
  Bearbeiten und Löschen bleiben gesperrt. Den Grund nennt `einsatzRechteGrund(einsatz, modul)`
  („Spiegel von …“). Anhänge am ETB-Eintrag gehen am Spiegel nicht
  (400), der Knopf fehlt dort.
- **Inhalte auf Abruf:** fehlt am Spiegel der Inhalt eines Anhangs, Kartenhintergrunds oder
  UHS-Plans, antwortet der Server 409 mit `ANHANG_WIRD_GEHOLT_TEXT` (`api/anhangAbruf.ts`, kein
  eigener Fehlercode). Vorschau, Download (`useAnhangDownload`), Lagekarte und Grundriss zeigen
  „wird geholt“ statt eines Fehlers und versuchen es nach dem nächsten Abgleich erneut
  (`useSpiegelAusCache`: neuer Stand des Einsatzkopfs).
