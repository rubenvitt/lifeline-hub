# Einsatz-Berechtigung: Ränder schließen (LLH-2198)

Zunder: https://zunder.rubeen.dev/#/aufgabe/z2h8qp4r5yjo0kfp26mgwcjy
Herkunft: Security-Review 29.11.2026 (LLH-2165), Befunde EINS-02, EINS-03, EINS-04.
Abgestimmt am 30.11.2026 (Phase-1-Checkpoint, „passt“ zu den Punkten 1–8).

## Absicht

Die Einsatz-Autorisierung hält, aber an drei Rändern hängt sie an Disziplin statt an Struktur:

- **EINS-02:** Ein Einsatz kann ohne handlungsfähige Einsatzleitung enden (deaktiviertes Konto
  zählt mit; Zählung vor der Schreibtransaktion; Deaktivieren fragt die Einsatzrolle nicht). Dann
  sind Abschließen, Mitglieder, Geräte und Helfer-Widerruf für alle 403, auch für den Admin der
  Org, und die Aufbewahrungsfrist beginnt nie.
- **EINS-03:** Das UHS-Detail liefert unter dem UHS-Marker Personenbezug (`person_id`, `notiz`,
  Reservierung) und Material, ohne die Module `personen`/`material` zu prüfen; die Belegungsroute
  ändert den Aufenthalt einer Person nur mit der UHS-Freigabe.
- **EINS-04:** Der Wächter verlangt kein Schreib-Gate an schreibenden Methoden, die Positivliste
  des Erfassungs-Gates steht nur in einem Design-Doc, `darf_erfassen` ist negativ formuliert, und
  `befehl`/`lagebericht` prüfen noch im Rumpf.

## Ziele

1. Kein Weg über die API lässt einen laufenden Einsatz ohne aktive Einsatzleitung zurück, ohne
   dass ein Mensch es bewusst bestätigt; und für diesen Fall gibt es einen Rückweg.
2. Das UHS-Detail und die Belegungsroute folgen der Modulfreigabe wie die Betreuungsübersicht.
3. Der Wächter fängt eine neue schreibende Route mit Lese-Gate und einen neuen Erfassungs-Handler
   außerhalb der Liste ab; `befehl` und `lagebericht` stehen unter Extraktoren.

## Nicht-Ziele

- Keine neue Rechte-Matrix, keine Änderung an `EinsatzLeitungszugriff` (LFH-1118 bleibt: der
  Admin der Org leitet nicht).
- Keine Änderung an der öffentlichen API v1.
- Keine Migration: alle Änderungen sind Abfragen, Gates und Antwortformen.

## Anti-Ziele (Fehlschlag, auch wenn es technisch läuft)

- Der Admin-Rettungsweg wird zur Hintertür: ein Admin der Org setzt eine Einsatzleitung, obwohl
  eine aktive existiert.
- Ein gekoppeltes Gerät verliert eine Ansicht, die seine Scope-Matrix vorsieht (UHS-Laptop:
  Material und Kräfte seiner UHS; UHS-Tablet: Belegungen mit Person).
- Die Umstellung von `befehl`/`lagebericht` öffnet einen Weg, der heute zu ist (Gerät,
  Mitarbeit, Beobachter, abgeschlossener Einsatz).
- Eine UHS-Seite stürzt ab, weil ein Feld fehlt, das sie bisher als Liste erwartete.

## Ansätze

| Punkt | Gewählt | Verworfen |
|---|---|---|
| Atomare Zählung | Zählung nach `BEGIN IMMEDIATE` im selben `write_retry!` wie das Schreiben; eigener 409 | Bedingung im UPDATE/DELETE (ebenso atomar, aber 0 Zeilen sind nicht von 404 zu unterscheiden) |
| Deaktivieren | 409 mit Grund und Einsatzliste, mit Bestätigung durch | hartes Nein (Sackgasse, wenn die Person weg ist); nur Hinweis in der Antwort (kein bewusster Schritt) |
| Rückweg | eigene Route „Einsatzleitung bestimmen“ für den Admin der Einsatz-Org, nur ohne aktive Einsatzleitung, mit Knopf | nur Route ohne Oberfläche; `EinsatzLeitungszugriff` für Admins öffnen (bricht LFH-1118) |
| UHS-Detail | Belegungen bleiben, ohne `person_id`/`notiz`; Reservierung ohne Person; `material` fehlt | Belegungen ganz weglassen (das Bewegungsprotokoll mit Platz und Zeit ginge verloren); Ausnahme per ADR festhalten |
| Wächter | Methode und Gate-Typ je Handler lesen, begründete Ausnahmeliste; feste Liste der Erfassungs-Handler im Wächter | Liste nur im Design-Doc lassen |
| `befehl`/`lagebericht` | in diesem PR auf Extraktoren | eigene Aufgabe |

## Entscheidungen

### D1 Letzte Einsatzleitung zählen und schreiben in einer Transaktion

- `einsatz::repo` bekommt eine Zählung **innerhalb** einer Verbindung
  (`zaehle_aktive_einsatzleitung_tx(conn, einsatz_id)`), die nur Mitgliedschaften mit
  `einsatz_rolle = 'einsatzleitung'` **und** `benutzer.aktiv = 1` zählt (JOIN `benutzer`). Die
  bisherige `zaehle_einsatzleitung(pool, …)` entfällt oder ruft dieselbe Abfrage; es bleibt eine
  Quelle des SQL.
- **Herabstufen** (`mitglied_setzen`, neue Rolle ≠ Einsatzleitung): Die Prüfung „Ziel ist heute
  Einsatzleitung und es gibt ≤ 1 aktive“ wandert in den `write_retry!`-Block von
  `repo::setze_mitgliedschaft`, vor das UPDATE. `setze_mitgliedschaft` bekommt dafür einen
  Parameter oder eine Variante, die den Schutz anfordert; 409 „Die letzte Einsatzleitung kann
  nicht herabgestuft werden“ wie heute.
- **Entfernen** (`mitglied_entfernen`): `repo::entferne` läuft künftig in `write_retry!`; Rolle
  lesen, aktive Einsatzleitungen zählen und DELETE in einem Block; 409 „Die letzte Einsatzleitung
  kann nicht entfernt werden“ wie heute, 404 wie heute, wenn keine Mitgliedschaft besteht.
- Zählregel: Die Ziel-Person zählt selbst mit, solange sie aktiv ist. Ist das Ziel ein
  **deaktiviertes** Konto mit Rolle Einsatzleitung, darf es immer herabgestuft oder entfernt
  werden (es zählt ohnehin nicht). Konkret: Schutz greift, wenn das Ziel aktive Einsatzleitung ist
  und die Zahl aktiver Einsatzleitungen ≤ 1 ist. (*Eigene Festlegung*; heute lehnt
  `mitglied_setzen` ein deaktiviertes Ziel ohnehin mit 409 „Benutzer ist deaktiviert“ ab, das
  bleibt; Entfernen eines deaktivierten Mitglieds bleibt erlaubt.)
- Weitere Aufrufer von `zaehle_einsatzleitung` (falls vorhanden, `grep`) stellen auf die neue
  Zählung um.

### D2 Deaktivieren eines Kontos, das letzte aktive Einsatzleitung ist

- `benutzer::deaktivieren` prüft in seiner Transaktion (heute `pool.begin()`; umstellen auf
  `write_retry!`, damit die Prüfung unter dem Schreib-Lock liegt), ob das Ziel in einem Einsatz
  mit Status **aktiv** die **einzige aktive** Einsatzleitung ist. Gespiegelte Einsätze
  (`einsatz_spiegel`) zählen nicht: ihre Leitung führt die andere Instanz.
- Trifft das zu und ist die Anfrage nicht bestätigt: **409** mit Umschlag
  `{error, grund: "letzte_einsatzleitung", incidents: [{id, bezeichnung}]}`; nichts ist
  geschrieben. Neue `AppError`-Variante (`LetzteEinsatzleitung { einsaetze }` o. ä.) nach dem
  Muster von `Zeilen`/`Veraltet`; `grund`-Konstante wie `GRUND_VERALTET`, im Client gespiegelt.
- Bestätigt wird über einen optionalen Body `{ "confirmed": true }` (englisches Wire-Feld, neue
  Request-Form, Wurzel-`AGENTS.md` „Bezeichner-Sprache“). Ein leerer Body bleibt gültig und heißt
  „nicht bestätigt“, damit bestehende Aufrufer weiter funktionieren. Wie der optionale Body
  technisch angenommen wird (eigener Extractor, `Option<JsonBody<…>>` o. ä.), entscheidet der
  Builder im Rahmen des Extractor-Vertrags (`src/AGENTS.md`).
- Bestätigt: deaktivieren wie heute. Das Admin-Audit (`admin_audit::schreibe`) vermerkt, dass das
  Konto letzte Einsatzleitung der genannten Einsätze war (Feld oder Text, Builder).
- Der Schutz des letzten Admins (`verweigere_admin_lockout`) bleibt davor und unverändert.
- **Zweiter Weg zum Deaktivieren:** `PATCH /api/users/{id}` mit `aktiv: false`
  (`benutzer::bearbeiten`) läuft durch dieselbe Prüfung (geteilte Funktion neben
  `verweigere_admin_lockout`) und antwortet im Treffer mit demselben 409; eine Bestätigung gibt es
  dort nicht, bestätigt wird nur über `/deactivate`. Die Oberfläche nutzt den PATCH heute nur zum
  Reaktivieren (`aktiv: true`) und ist nicht betroffen.
- **Ausnahme Stammdaten-Übernahme** (*Eigene Festlegung*): Die Instanzkopplung setzt `aktiv = 0`
  für Konten, die an ihrer Quelle gelöscht wurden (`instanz/stammdaten/uebernehmen.rs`). Dort
  bestätigt kein Mensch, und das Konto ist an seiner Heimat schon weg; sie bleibt unverändert.
  Fällt dadurch die letzte aktive Einsatzleitung weg, greift der Rückweg D3. Ziel 1 gilt damit
  für die Wege, die ein Mensch an dieser Instanz auslöst.

### D3 Rückweg: Admin der Einsatz-Org bestimmt eine Einsatzleitung

- Neue Route `POST /api/incidents/{id}/members/{benutzer_id}/appoint-lead`. Das Segment
  `appoint-lead` kommt ins Glossar `scripts/api-routen-woerter.tsv` („Einsatzleitung bestimmen“);
  Wächter Schritt 14.
- Neuer Gate-Typ **`EinsatzAdminzugriff`** in `src/einsatz/kontext.rs`: Org-Floor → kein Gerät
  (403) → System-Admin **der Einsatz-Org** (sonst 403) → `fordere_aktiv`. Eintrag in
  `SANKTIONIERTE_GATES` (ADR-0005). Kein Modul-Marker; `PFAD_KEY` für den Pfad wie die übrigen
  Mitglieder-Routen.
- Handler `einsatzleitung_bestimmen`: Ziel wie in `mitglied_setzen` prüfen (Konto der Einsatz-Org,
  kein Gerätekonto, kein Stellvertreter, aktiv; sonst 404/409 wie dort). In **einem**
  `write_retry!`: aktive Einsatzleitungen zählen; > 0 → **409** „Der Einsatz hat eine aktive
  Einsatzleitung“; sonst Mitgliedschaft auf Einsatzleitung setzen (INSERT oder UPDATE wie
  `setze_mitgliedschaft`, gleicher Org-Guard im SQL). Antwort: Mitgliederliste wie
  `mitglied_setzen`.
- Danach dieselben Folgen wie `mitglied_setzen`: `mitglieder_geaendert`, Benachrichtigung
  „Aufnahme“ nur bei neuer Mitgliedschaft, dazu ein ETB-Systemeintrag „Einsatzleitung durch
  Administration bestimmt: <Name>“ (Nachvollziehbarkeit eines Eingriffs von außerhalb des
  Einsatzes) und ein Admin-Audit-Eintrag (*Eigene Festlegung*: beides, weil es ein Eingriff in die
  Führung ist).
- Der Admin darf sich selbst bestimmen.
- **`MitgliedAnzeige` bekommt `aktiv: bool`** (= `benutzer.aktiv`; Feldsprache des bestehenden
  Typs), Codegen läuft mit. Der Client zählt in `istLetzteLeitung` (`pages/MitgliederAbschnitt.tsx`)
  dann nur aktive Einsatzleitungen, gleich wie der Server, und zeigt ein Mitglied mit
  `aktiv: false` mit dem Etikett „inaktiv“ (*Eigene Festlegung*: neutral, weil auch die
  Stellvertreter-Konten gespiegelter Einsätze `aktiv = 0` tragen, `instanz/spiegel/abbildung.rs`).
  Am Spiegel gibt es weder Hinweis noch Rückweg (Bedingung „kein Spiegel“; Schreiben sperrt dort
  ohnehin der Trigger). Nach einer Rückholung (ADR-0043) kann ein Einsatz nur Stellvertreter als
  Leitung haben; dann greifen Hinweis und Rückweg bewusst: genau dafür ist er da.
- **Oberfläche Rückweg:** `pages/einstellungen/EinsatzZugriff.tsx` zeigt heute Nicht-Leitungen den
  `RechteHinweis` „nur Leitung“. Neu: Ist der Nutzer Admin der Einsatz-Org
  (`istAdmin(benutzer)` aus `einsatz/schreibrecht.ts`, Org gleich), der Einsatz aktiv und kein
  Spiegel, und hat die Mitgliederliste **keine aktive Einsatzleitung**, steht dort ein Hinweis
  „Dieser Einsatz hat keine aktive Einsatzleitung“ mit der Aktion „Einsatzleitung bestimmen“
  (Personenauswahl aus `ladeMitgliedAuswahl`, wie beim Hinzufügen). Erfolg setzt die
  Mitgliederliste per `setQueryData` wie `setzeMitglied`. `darfEinsatzLeiten` bleibt unverändert
  (LFH-1118). Der Admin der Einsatz-Org liest die Mitgliederliste schon heute
  (`GET …/members` mit `EinsatzLesezugriff`, Fremdleser `darf_fremdeinsatz_lesen`); sie ist die
  eine Quelle für „keine aktive Einsatzleitung“.
- **Oberfläche Deaktivieren** (`pages/BenutzerPage.tsx`, Mutation `deaktivieren`): Beim 409 mit
  `grund === 'letzte_einsatzleitung'` (Muster `istTrackerTaken` in
  `pages/einstellungen/EinsatzHelfer.tsx`, `ApiError.grund`/`details` aus `api/client.ts`) öffnet
  ein Modal: „<Name> ist die letzte aktive Einsatzleitung von: <Einsätze>. Danach hat dieser
  Einsatz keine Leitung mehr; ein Admin kann dort eine neue Einsatzleitung bestimmen.“ mit
  „Trotzdem deaktivieren“ (sendet mit `confirmed: true`) und „Abbrechen“. Die übrigen Fehler
  bleiben in `SeitenHinweise`.

### D4 UHS-Detail nach Modulrecht

`GET /api/incidents/{id}/uhs/{uid}` (`routes::einsatz_uhs::detail`):

- **Recht ermitteln** wie in `betreuung::uebersicht`: `ctx.fordere_modul_zugriff(pool, key)`,
  403 → nicht erlaubt, jeder andere Fehler bleibt Fehler. **Für ein Gerät** gilt zusätzlich die
  Ansicht: erlaubt nur, wenn `geraet.ansicht.lese_module()` den Key enthält (der UHS-Laptop hat
  `personen` und `material`, das Tablet `personen`, der Lagemonitor keins von beiden).
  Hilfsfunktion an `EinsatzKontext` (z. B. `darf_modul(pool, key) -> Result<bool>`), die beides
  vereint und auch von `betreuung::uebersicht` genutzt werden kann (dort bleibt das Verhalten
  gleich).
- **Ohne `personen`:**
  - `belegungen` bleiben (Platz, Art, Zeit, UHS), aber **`person_id` und `notiz` fehlen** im JSON.
    `BelegungAnzeige.person_id` wird `Option<i64>` mit `skip_serializing_if`, `notiz` bekommt
    `skip_serializing_if` (ist schon `Option`). Andere Antworten mit `BelegungAnzeige` (Belegungs-
    route) liefern weiter beides; das Weglassen passiert nur im Detail-Handler.
  - `plaetze[].reserviert_fuer_person_id` fehlt (gleiches Muster).
- **Ohne `material`:** das Feld `material` fehlt (`Option<Vec<…>>` mit `skip_serializing_if`).
  Das gilt auch für das Tablet (seine Ansicht führt `material` nicht); es liest das Feld nicht
  (`geraet/GeraetPatientenPage.tsx`). `kraefte` bleibt Pflichtfeld, beim Tablet wie heute leer.
- **`kraefte` bleibt unter dem UHS-Modul** (Abweichung von Punkt 5 der Abstimmung, siehe
  „Abweichung“ unten).
- **Platz-Routen:** Die Reservierung `POST …/uhs/{uid}/seats/{pid}/availability`
  (`platz_verfuegbarkeit`) verlangt `personen`, sobald sie eine Person einträgt
  (`reserviert_fuer_person_id` gesetzt), vor dem Laden der Person; ohne Person (frei, gesperrt,
  Reservierung lösen) bleibt es beim UHS-Schreibrecht. Die Antworten von `platz_anlegen`,
  `platz_aktualisieren` und `platz_verfuegbarkeit` lassen `reserviert_fuer_person_id` ohne
  `personen` weg wie das Detail (gemeinsamer Helfer).
- **Belegungsroute** `POST …/persons/{pid}/uhs-occupancy` (und die Rücknahme
  `…/uhs-occupancy/{belegung_id}/undo`): zusätzlich `ctx.fordere_zielmodul::<Personen>()` vor dem
  ersten Lesen der Person (403 ohne Recht). Für Geräte bleibt es bei der Scope-Matrix; UHS-Tablet
  und -Laptop haben `personen`.
- Schema/Codegen: `scripts/check-typ-codegen.sh`, beide generierten Dateien committen; Frontend
  an den Verwendungsstellen auf fehlende Felder umstellen (siehe „Frontend-Fundstellen“).

### D5 Wächter `tests/einsatz_kontext_guard.rs`

- `handler_refs` liefert zusätzlich die **HTTP-Methode** je Handler (das `get(`/`post(`/`put(`/
  `patch(`/`delete(` vor der Referenz; Ketten wie `post(…).get(…)` beachten), `gate_analyse` den
  **Gate-Typ**.
- Neue Regel: Eine Nicht-GET-Route unter `/api/incidents/{id}` mit `EinsatzLesezugriff` bricht
  den Test, außer sie steht in **`LESE_GATE_SCHREIBT`** mit Begründung. Startbestand, je mit
  Grund:
  - `benachrichtigung::gelesen`, `etb::lesemarke_setzen`, `chat::kanal_gelesen_markieren`: eigener
    Lesestand, ändert keine Lage.
  - `einsatz_anbindungen::freigeben`, `einsatz_anbindungen::freigabe_beenden`,
    `lagebild_extern::anlegen`, `lagebild_extern::widerrufen`, `instanz::antrag_verwerfen`: Rolle
    oder Recht prüft der Rumpf bzw. ein eigenes Recht (Builder trägt die Begründung je Zeile aus
    dem Handler-Kommentar nach).
  - Ein Eintrag, der nicht mehr gebraucht wird (Route weg oder Gate geändert), bricht ebenfalls
    (veraltete Ausnahmen bleiben nicht stehen).
- Neue Regel: Ein Handler unter `src/routes/` mit `EinsatzErfassungszugriff` oder
  `EinsatzErfassungsfreigabe` in der Signatur muss in **`ERFASSUNGS_HANDLER`** stehen, und jeder
  Eintrag muss so einen Handler treffen. Startbestand = D3 des Mitarbeit-Entwurfs: `meldung::anlegen`,
  `meldung_korrektur::korrigieren`, `chat::nachricht_erfassen`, `chat::nachricht_bearbeiten`,
  `chat::nachricht_loeschen`, `etb::erfassen`, `etb::anhang_hochladen`, `anhang::hochladen`,
  `anhang::loeschen`. Die Prüfung liest alle Dateien unter `src/routes/`, nicht nur die Routen
  unter `/api/incidents/{id}`.
- ADR-0072: Regel 1 verweist künftig auf `ERFASSUNGS_HANDLER` als Ort der Positivliste (das
  Design-Doc bleibt Herleitung); Prüfung bekommt `verlange 'ERFASSUNGS_HANDLER'
  tests/einsatz_kontext_guard.rs`. ADR-0005 bekommt eine Regel zur Ausnahmeliste
  `LESE_GATE_SCHREIBT` und eine Prüfzeile. ADR-Änderungen nach `docs/architektur/AGENTS.md`.

### D6 `darf_erfassen` positiv

`matches!(self, Einsatzleitung | Fuehrungspersonal | Mitarbeit)`; ein Unit-Test über alle
Varianten hält fest, dass Beobachter `false` ist. Eine künftige Rolle ist damit zu, bis jemand sie
bewusst aufnimmt.

### D7 `befehl` und `lagebericht` auf Extraktoren

- Neuer Marker `Lageberichte => "lageberichte"` in `modul_marker!`; `PFAD_KEY`-Einträge
  `/api/incidents/{id}/orders` → `auftraege` und `/api/incidents/{id}/situation-reports` →
  `lageberichte`, falls nicht vorhanden.
- Lesende Handler (`liste`, `detail`, `anlagen`, `anlage_datei` beider Module) ziehen
  `EinsatzLesezugriff<M>`, schreibende (`anlegen`, `aktualisieren`, `freigeben`, `fortschreiben`,
  `anlage_ablegen`, `anlage_entfernen`, `create_deliveries`) `EinsatzSchreibzugriff<M>`. Die
  Befehl-Handler, die heute schon einen Kontext ziehen (Liste, Detail, Quittung), bleiben.
- Der Kern `routes::vorlagendokument` verliert `fordere_lesen`/`fordere_schreiben` aus den
  Handlerwegen; die Funktionen nehmen den Kontext (oder Einsatz + Benutzer) statt `CurrentUser`.
  `create_deliveries` braucht den geladenen Einsatz weiter (Org für den Ausgangskorb) und nimmt
  ihn aus `ctx.einsatz`.
- Verhalten bleibt gleich: Reihenfolge Org-Floor → Lese-/Schreibrecht → Modul → aktiv ist
  dieselbe wie im Rumpf heute. Geräte erreichen die übrigen Routen weiter nicht: die
  Routen-Allowlist `geraet::darf_route` lässt nur Liste, Detail und Quittung der Befehle durch.
- `DEFERRED_MODULE` wird leer; die Konstante bleibt mit Kommentar oder entfällt samt Prüfung
  (*Builder*; leer und bleibend ist mir lieber, damit ein künftiger Eintrag bewusst ist).
- Bestehende Tests für Befehle und Lageberichte (403/404/409-Fälle) müssen unverändert grün
  bleiben; das ist der Nachweis „kein Weg öffnet sich“.

## Abweichung von der Abstimmung (Punkt 5)

Am Checkpoint stand: `kraefte` im UHS-Detail an das Modul `personal` binden. Beim Lesen der
Scope-Matrix (`src/geraet/mod.rs`, `lese_module`) zeigte sich: der **UHS-Laptop** führt `personal`
nicht, sieht aber laut LFH-1045 bewusst die Kräfte seiner UHS (`UhsDetail.kraefte`, Kommentar
„der Laptop die seiner UHS“). Eine Bindung an `personal` nähme ihm das. Vorschlag: `kraefte`
bleibt Teil des UHS-Moduls, wie LFH-1045 es festgelegt hat; dieses Design-Doc hält das als
bewusste Entscheidung fest. Alternative: an `personal` binden und Geräte über ihre Ansicht
ausnehmen (zwei Regeln für ein Feld).

## Abweichung beim Bauen: Material im UHS-Detail (Entscheidung 30.11.2026)

Beim Umsetzen zeigte sich: Leser eines Ortes (Einheit, Fahrzeug, UHS, Bereitstellungsraum) sehen
dessen Material bewusst auch ohne Materialrecht (LLH-1182, Spec `material-modell`, „Ortswechsel
live“). Den Wegfall von `material` nur an der UHS (D4, „Ohne `material`“) hat Ruben am
30.11.2026 verworfen (Variante a): **`material` bleibt im UHS-Detail Pflichtfeld wie bisher**,
beim UHS-Tablet leer wie bisher. Ohne Freigabe `personen` fällt weiter nur der Personenbezug weg.

## Weitere Abweichungen beim Bauen (30.11.2026)

- **Admin-Spur beim bestätigten Deaktivieren (D2):** Der Eintrag `benutzer_deaktiviert` nennt die
  betroffenen Einsätze nicht. `ZugangsAngaben` hat kein freies Feld dafür; ein neues Feld wäre
  eine Änderung der Wire-Form der Zugangsspur. Die Einsätze zeigen danach eine inaktive
  Einsatzleitung, und der Rückweg D3 schreibt seinen eigenen Eintrag. Offen als Folgeaufgabe, falls
  gewünscht.
- **Admin-Spur für „Einsatzleitung bestimmen“ (D3):** wie entworfen, als neue Aktion
  `einsatzleitung_bestimmt` (Migration 0400, Ziel ist das bestimmte Konto, ohne Angaben).
- **Regeln im Wächter (D5):** ADR-0005 und ADR-0072 sind akzeptiert und damit unveränderlich
  (`docs/architektur/AGENTS.md`); die Regeln zu `ERFASSUNGS_HANDLER` und `LESE_GATE_SCHREIBT` stehen
  in `src/AGENTS.md`, Abschnitt „Erfassungs-Gate“.
- **409-Umschlag beim Deaktivieren (D2):** `incidents: [{id, name}]` statt `{id, bezeichnung}`,
  weil eine neue Antwortform englische Wire-Felder hat.

## Tests (Akzeptanz)

- Zwei gleichzeitige Herabstufungen bei zwei aktiven Einsatzleitungen: genau eine gelingt, die
  andere 409; danach ≥ 1 aktive Einsatzleitung (Rust-Integrationstest mit `tokio::join!`).
- Eine aktive und eine deaktivierte Einsatzleitung: Herabstufen/Entfernen der aktiven → 409.
- Deaktivieren der letzten aktiven Einsatzleitung eines aktiven Einsatzes: 409 mit `grund` und
  Einsatzliste, nichts geändert; mit `confirmed: true` deaktiviert. Abgeschlossener oder
  gespiegelter Einsatz: kein 409.
- `appoint-lead`: Admin der Einsatz-Org ohne aktive Leitung → 200 und Rolle gesetzt; mit aktiver
  Leitung → 409; Admin fremder Org → 403/404 nach Org-Floor; Einsatzleitung (kein Admin) → 403;
  Gerät → 403; abgeschlossener Einsatz → 409.
- UHS-Detail ohne `personen`: keine `person_id`, keine `notiz`, kein `reserviert_fuer_person_id`
  (Presence per `contains_key`); ohne `material`: kein `material`; mit beiden Rechten wie heute.
  UHS-Laptop und -Tablet unverändert.
- Belegung ohne `personen` → 403; Reservierung mit Person ohne `personen` → 403, ohne Person → 200.
- `PATCH /api/users/{id}` mit `aktiv: false` an der letzten aktiven Einsatzleitung → 409.
- Wächter: Selbsttest-Fälle der neuen Regeln an konstruierten Quelltextschnipseln (Muster der
  bestehenden Hilfsfunktionen), dazu der Lauf über den echten Bestand.
- Frontend: vitest für die Rückfrage beim Deaktivieren und den Hinweis „keine aktive
  Einsatzleitung“; UHS-Seiten mit fehlenden Feldern.

## Frontend-Fundstellen (Recherche 30.11.2026)

Pfade relativ zu `frontend/src/`.

- **Abruf UHS-Detail:** `api/einsatzUhs.ts` `ladeUhs()`, ein Cache-Key `einsatzKeys.uhsDetail`
  für `pages/uhs/UhsDetailPage.tsx`, `geraet/GeraetPatientenPage.tsx`, `geraet/GeraetStellePage.tsx`,
  `geraet/stellenName.ts`. Offline und Lagemonitor lesen `UhsDetail` nicht.
- **`belegungen[].person_id`:** `pages/uhs/uhsLage.ts` (`unterwegsAus`, `ausgetretenSeit`),
  `pages/uhs/dringlichkeit.ts` (`wartetSeit`) gehen von der Personenliste aus und nutzen die
  Belegungen nur für Zeitpunkte; ohne `person_id` passt kein Vergleich, ohne Personen-Recht gibt es
  die Personenliste aber ohnehin nicht. Kein Umbau nötig außer Typ (`person_id?: number`) und
  Vergleich gegen `undefined` absichern. `pages/uhs/BewegungenTab.tsx` zeigt die Spalte „Person“
  (`personEtikett`) und würde `#undefined` zeigen → ohne `person_id` „—“, Suche und Kartentitel
  ebenso.
- **`belegungen[].notiz`:** nur `BewegungenTab.tsx`, zeigt bei fehlendem Wert „—“; nichts zu tun.
- **`plaetze[].reserviert_fuer_person_id`:** im Frontend nur gesendet, nie gelesen; nichts zu tun.
- **`material`:** `UhsDetailPage.tsx` (`uhs.material.length` hinter `materialFrei`;
  `materialKopfzahl(uhs.material)` ungeschützt), `pages/uhs/MaterialTab.tsx` →
  `kraefte/MaterialAmOrt.tsx`, `geraet/GeraetStellePage.tsx`. Typ wird optional; die Stellen nehmen
  `uhs.material ?? []` bzw. zeigen den Material-Bereich nur, wenn das Feld da ist.
- **Optimistische Updates** (`Grundriss.tsx`, `UhsAngaben.tsx`, `UhsPlanPaneel.tsx`) spreizen den
  alten Stand und bewahren fehlende Felder; nichts zu tun.
- **Tests anpassen/ergänzen:** `pages/uhs/BewegungenTab.test.tsx`, `UhsDetailPage.test.tsx`,
  `MaterialTab.test.tsx`; `pages/MitgliederAbschnitt.test.tsx`,
  `pages/einstellungen/EinsatzZugriff.test.tsx`, `pages/BenutzerPage.test.tsx`.

## Dem Builder überlassen

- Name und Form der neuen `AppError`-Variante und des optionalen Bodys beim Deaktivieren.
- Ob `setze_mitgliedschaft` einen Parameter oder eine eigene Variante für den Schutz bekommt.
- Begründungstexte in `LESE_GATE_SCHREIBT` je Handler.
- Feinschnitt der Frontend-Komponenten (Dialog, Hinweisfläche) nach `frontend/AGENTS.md`.
