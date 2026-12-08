# Notweg: weitere Einsatzleitung, wenn die einzige ausfällt (LLH-2283)

Zunder: https://zunder.rubeen.dev/#/aufgabe/hnjmf5crdtgguq6tmigzzjqd
Eltern: LLH-2255 (Einarbeitung 12/2026: Zugang, Rollen und Rechte).
Abgestimmt am 07.12.2026 (Phase-1-Checkpoint in Zunder: alle vier Empfehlungen gewählt).
Freigegeben am 07.12.2026 in Zunder, alle eigenen Festlegungen bestätigt; Grund im ETB: Variante (a).

## Absicht

Ein laufender Einsatz hat genau eine Einsatzleitung. Sie ist aktiv, aber nicht erreichbar: krank,
Akku leer, vom Einsatzort abgezogen. Dann kann niemand den Zugriff verwalten, Geräte koppeln oder
den Einsatz abschließen. Heute bleibt nur, ihr Konto zu deaktivieren, was sie aus jedem Einsatz
nimmt und erst dann den Rückweg von LLH-2198 öffnet. Für eine Beta mit echten Lagen ist das eine
Sackgasse.

Der Notweg gibt dem Einsatz in dieser Lage **ohne Datenbankzugriff** eine weitere
Einsatzleitung, sofort, mit Pflicht-Begründung und nachvollziehbar protokolliert.

## Ist-Stand

- Den Zugriff verwaltet nur die Rolle Einsatzleitung (`EinsatzLeitungszugriff`, LFH-1118: der
  Admin leitet nicht). Die letzte aktive Einsatzleitung lässt sich weder entfernen noch
  herabstufen (`repo::entferne`, `repo::setze_mitgliedschaft`, LLH-2198 D1).
- **Rückweg LLH-2198 D3:** `POST /api/incidents/{id}/members/{benutzer_id}/appoint-lead`, Gate
  `EinsatzAdminzugriff` (System-Admin der Einsatz-Org, kein Gerät, `fordere_aktiv`), Repo
  `bestimme_einsatzleitung`: nur, wenn **keine** aktive Einsatzleitung da ist (sonst 409), ohne
  Begründung. Folgen: ETB-Systemeintrag „Einsatzleitung durch Administration bestimmt: <Name>“,
  Admin-Spur `einsatzleitung_bestimmt` ohne Angaben, Benachrichtigung `einsatz_aufnahme` bei neuer
  Mitgliedschaft, `mitglieder_geaendert`.
- Oberfläche: `pages/einstellungen/EinsatzleitungBestimmen.tsx` (Warnkasten mit Personenauswahl
  aus `GET /api/users`), sichtbar nach `darfEinsatzleitungBestimmen` und nur ohne aktive Leitung.
- LLH-2198 hielt als Anti-Ziel fest: „ein Admin der Org setzt eine Einsatzleitung, obwohl eine
  aktive existiert“. **Dieser Entwurf hebt das bewusst auf**, ersetzt es durch Pflicht-Begründung,
  Protokoll und Hinweis an die bisherige Leitung.

## Ziele

1. Ein System-Admin der Einsatz-Org oder eine Führungskraft der Einsatz-Org kann einem laufenden,
   nicht gespiegelten Einsatz jederzeit eine weitere Einsatzleitung geben, auch sich selbst.
2. Jeder solche Eingriff trägt einen Grund und steht im Einsatztagebuch und in der Admin-Spur
   (Zugangsprotokoll); jede bisherige aktive Einsatzleitung erfährt es.
3. Kapitel `rechte-im-einsatz` beschreibt den Ablauf.

## Nicht-Ziele

- Keine Rechtematrix, keine eigenen Rollen (LLH-2282), keine Umbenennung der Rolle (LLH-2281).
- Die bisherige Einsatzleitung verliert nichts. Herabstufen oder Entfernen macht danach die neue
  Einsatzleitung auf dem normalen Weg.
- Keine Rückfrage an die Einsatzleitung mit Wartefrist (abgestimmt: sofort, mit Grund).
- Kein Notweg am Spiegel einer gekoppelten Instanz (siehe D7).
- Die Führungskraft der Org bekommt **kein** weiteres Schreibrecht; sie liest wie bisher und kann
  nur den Notweg gehen.

## Anti-Ziele (Fehlschlag, auch wenn es technisch läuft)

- Der Notweg wird zum stillen Normalweg: ein Eingriff ohne Grund, ohne ETB-Eintrag, ohne
  Admin-Spur oder ohne Hinweis an die bisherige Leitung.
- Ein gekoppeltes Gerät, eine Person ohne Org-Rolle, Mitarbeit, Beobachter oder ein Admin/eine
  Führungskraft einer **fremden** Org erreicht den Notweg.
- Am Spiegel entsteht eine zweite Leitung, die die führende Instanz nicht kennt.
- Ein abgeschlossener Einsatz wird darüber beschreibbar.

## Ansätze

| Punkt | Gewählt (abgestimmt 07.12.) | Verworfen |
|---|---|---|
| Wer | System-Admin **und** Führungskraft der Einsatz-Org | nur System-Admin (im Einsatz oft nicht greifbar) |
| Wirkung | weitere Einsatzleitung **hinzufügen**, bisherige bleibt | ersetzen (bisherige → Führungspersonal); ein Fehlgriff nähme einer erreichbaren Leitung das Recht |
| Bedingung | **sofort**, mit Pflicht-Begründung | Anfrage an die Leitung + Frist (langsam in der Lage, deutlich mehr Bau: Zustand, Zeitgeber, Antwortweg) |
| Grund-Pflicht | **immer**, auch ohne aktive Leitung | nur bei aktiver Leitung (zwei Regeln für einen Weg) |
| Bau | **Rückweg von LLH-2198 erweitern** (eine Route, ein Repo-Vorgang, eine Oberfläche) | zweite Route „Notweg“ daneben (zwei Wege mit fast gleichen Folgen, zwei Gates, doppelte Tests) |

## Entscheidungen

### D1 Gate: `EinsatzNotwegzugriff` statt `EinsatzAdminzugriff`

- `EinsatzAdminzugriff` in `src/einsatz/kontext.rs` wird zu **`EinsatzNotwegzugriff`**
  (Umbenennung als eigener `refactor`-Commit, Wurzel-`AGENTS.md` „Bestand beim Anfassen
  umstellen“; `SANKTIONIERTE_GATES` in `tests/einsatz_kontext_guard.rs` mitziehen). Einziger
  Nutzer heute: `routes::einsatz::einsatzleitung_bestimmen`.
- Reihenfolge: Org-Floor (wie bisher über `EinsatzKontext`) → kein Gerät (403) →
  `benutzer.darf_notweg_einsatzleitung()` **und** `benutzer.org_id == einsatz.org_id` (sonst 403)
  → **Spiegel** (409) → `fordere_aktiv` (409 am abgeschlossenen Einsatz).
- **Spiegel ausdrücklich im Gate** (Befund der Gegenlesung): `fordere_aktiv` prüft nur den
  Status (`src/einsatz/berechtigung.rs:239`); am Spiegel schützen sonst erst die Trigger der
  gespiegelten Tabelle `einsatz_mitgliedschaft` beim Schreiben. Das reicht für das POST nicht als
  verständliche Antwort und gar nicht für das GET aus D8. Das Gate prüft darum wie
  `routes::einsatz::wiedereroeffnen` `einsatz.fuehrung.fuehrung_fremd || einsatz.spiegel.spiegel_ist`
  und antwortet **409** „Dieser Einsatz ist ein Spiegel; eine Einsatzleitung bestimmt nur die
  führende Instanz.“ *Eigene Festlegung.*
- Neue Methode `Benutzer::darf_notweg_einsatzleitung()` in `src/auth/mod.rs`:
  `ist_admin() || org_rolle == OrgRolle::Fuehrungskraft`. *Eigene Festlegung:* eine eigene
  Methode statt `darf_einsatz_anlegen()` wiederzuverwenden, obwohl der Ausdruck heute gleich ist;
  die beiden Rechte sollen sich getrennt ändern lassen (LLH-2282).
- Ein Mitglied mit Rolle Einsatzleitung darf den Notweg nicht gehen müssen; es darf ihn aber,
  wenn es zugleich Admin oder Führungskraft ist (der Server unterscheidet nicht, die Oberfläche
  bietet ihn der Einsatzleitung nicht an, sie hat den normalen Weg).

### D2 Route und Body

- Route bleibt `POST /api/incidents/{id}/members/{benutzer_id}/appoint-lead`.
- **Neuer Pflicht-Body** `{ "reason": "<Text>" }` (neue Request-Form, englisches Wire-Feld,
  Rust-Feld = Wire-Feld; Wurzel-`AGENTS.md` „Bezeichner-Sprache“). Typ z. B.
  `EinsatzleitungBestimmen { reason: Option<String> }` mit `#[serde(default)]`, geprüft mit
  `support::pflicht_max(…, "Grund", GRUND_MAX)` wie beim Wiederöffnen.
- `GRUND_MAX = 500` Zeichen. *Eigene Festlegung:* der Grund geht ins ETB (D4) und
  in die Admin-Spur; 500 reichen für „nicht erreichbar seit 14:20, Funk und Handy ohne
  Antwort“ und halten die Spur lesbar.
- Fehlt der Grund oder ist er leer/zu lang: **400** (Statuscode-Konvention). Der bisherige Aufruf
  ohne Body ist damit ungültig; einziger Aufrufer ist die eigene Oberfläche, die im selben PR
  umgestellt wird. Die öffentliche API v1 kennt die Route nicht.

### D3 Repo-Vorgang `bestimme_einsatzleitung`

In **einer** `write_retry!`-Transaktion wie heute:

1. `fordere_aktiv_in_tx`.
2. Ziel prüfen wie heute (Konto der Einsatz-Org, kein Gerätekonto, kein Stellvertreter, aktiv;
   404 bzw. 409 „Benutzer ist deaktiviert“).
3. **Neu:** Ist das Ziel schon aktive Einsatzleitung → **409** „Die Person ist bereits
   Einsatzleitung“ (kein leerer Eintrag in ETB und Spur).
4. **Entfällt:** der 409 „Der Einsatz hat eine aktive Einsatzleitung“.
5. **Neu:** die Namen der bisherigen aktiven Einsatzleitungen lesen (vor dem Schreiben, dieselbe
   Zählregel wie `zaehle_aktive_einsatzleitung_tx`: Rolle Einsatzleitung, `benutzer.aktiv = 1`),
   mit ihren ids für die Benachrichtigung.
6. Mitgliedschaft auf Einsatzleitung setzen (INSERT oder UPDATE, gleicher Org-Guard im SQL wie
   heute). Eine bestehende Führungsstelle bleibt.
7. ETB-Systemeintrag (D4) in derselben Transaktion.

Rückgabe: ob neu aufgenommen, ETB-id, die bisherigen aktiven Einsatzleitungen (id, Name).

### D4 Einsatztagebuch

Ein Systemeintrag (`etb::system_audit_tx`, Urheber ist die handelnde Person), Text:

- mit bisheriger Leitung: „Einsatzleitung im Notweg bestimmt: <Name>. Bisherige Einsatzleitung:
  <Name, Name>. Grund: <Grund>“
- ohne aktive Leitung: „Einsatzleitung im Notweg bestimmt: <Name>. Bisher keine aktive
  Einsatzleitung. Grund: <Grund>“

*Eigene Festlegung:* ein Wort „Notweg“ für beide Fälle, weil es derselbe Weg ist; der alte Text
„durch Administration bestimmt“ passt nicht mehr, seit auch die Führungskraft ihn geht. Alte
Einträge bleiben, wie sie sind.

**Grund im Einsatztagebuch (entschieden bei der Freigabe: Variante a):** Das ETB lesen alle
Mitglieder, auch Mitarbeit und Beobachter, und kein Eintrag lässt sich löschen. Ein Grund wie
„krank“ ist eine Gesundheitsangabe über eine benannte Person.

- **(a) Gewählt:** Der Grund steht im ETB. Das Grund-Feld sagt darunter: „Steht im
  Einsatztagebuch und ist für alle Mitglieder sichtbar. Keine Angaben zur Gesundheit, etwa
  ‚nicht erreichbar seit 14:20‘.“ Das ETB ist der Ort, an dem der Einsatz nachvollzogen wird,
  und eine Führungskraft liest die Admin-Spur nicht.
- (b) Verworfen: Das ETB nennt nur „Einsatzleitung im Notweg bestimmt: <Name>. Bisherige Einsatzleitung:
  <Namen>. Grund im Zugangsprotokoll.“; der Grund steht nur in der Admin-Spur (nur
  System-Admins lesen sie).

### D5 Admin-Spur (Zugangsprotokoll)

- Aktion bleibt `einsatzleitung_bestimmt` (keine Migration der CHECK-Liste), Ziel bleibt das
  bestimmte Konto, Akteur ist die handelnde Person (auch eine Führungskraft).
- **Neu:** `ZugangsAngaben` mit `grund` (Feld existiert) und `einsaetze: [{id, name}]` mit genau
  diesem Einsatz (Feld existiert seit LLH-2247). Doku-Kommentar an `ZugangsAngaben` ergänzen.
- Frontend `zugangsprotokoll/zugangsprotokollText.ts`: `einsatzleitungText` beschriftet heute
  „Letzte Einsatzleitung in: …“ (für `benutzer_deaktiviert`). Für `einsatzleitung_bestimmt`
  braucht es „Einsatz: #12 Hochwasser“; die Funktion bekommt dafür die Aktion. `grund` zeigt
  `instanzText` schon als „Grund: …“. *Builder:* ob die Aufteilung in `instanzText` bleibt oder
  der Grund in einen eigenen Teil wandert.
- Der Akteurtext der Spur zeigt heute Admins; eine Führungskraft als Akteur muss dort lesbar
  sein (Builder prüft die Anzeige, `AdminEintrag.akteur` ist ein beliebiges Konto).

### D6 Benachrichtigung an die bisherige Einsatzleitung

- **Neue Org-Art `einsatzleitung_notweg`** in `BenachrichtigungArt`, Stufe **Eingang**
  (`hinweis`), über den Org-Kanal wie `einsatz_aufnahme`: die Empfänger haben den Einsatz oft
  nicht offen. *Eigene Festlegung:* Eingang statt Alarm, weil Alarm Lebensgefahr und Fristen
  vorbehalten ist (Katalog LLH-1142 E1).
- Empfänger: jede **bisherige aktive** Einsatzleitung aus D3, ohne die handelnde Person und ohne
  das Ziel. Auslöser: die handelnde Person. Bezug: der Einsatz.
- **Ohne Namen der neuen Leitung und ohne Grund** (Befund der Gegenlesung, *eigene
  Festlegung*): Eine Benachrichtigung speichert nur Art, Bezug und Auslöser; den Text baut
  `benachrichtigung/text.rs` beim Lesen aus dem Bezug. Bezug ist der Einsatz, Auslöser die
  handelnde Person. Titel „Weitere Einsatzleitung im Notweg bestimmt“, Text „<Auslöser> hat im
  Notweg eine weitere Einsatzleitung bestimmt. Einzelheiten im Einsatztagebuch.“ Kein Freitext in
  der Tabelle, im Push (LLH-2040) oder im Anlass zum Hub (ADR-0027). Verworfen: neuer Bezugstyp
  auf den ETB-Eintrag (ETB-Sichtbarkeit und Sprungpfad für eine Org-Art), Freitext-Spalte
  (bricht „nur Kennungen“). Der Sprung führt in den Einsatz.
- Folgearbeiten nach Muster LLH-2277/0419: Migration mit Neubau der Tabelle (CHECK-Liste,
  `migrations/AGENTS.md`), `ALLE`, `stufe()`, Org-Art-Liste, Enum-Wire-Kontrakt, Typ-Codegen,
  Frontend-Katalog `alarm/benachrichtigungKatalog.ts`, Schalter in
  `pages/BenachrichtigungenPage.tsx` (und `pages/einstellungen/EinsatzBenachrichtigungen.tsx`,
  falls Org-Arten dort stehen), Kopfkommentar der Org-Arten in `alarm/OrgBenachrichtigungen.tsx`.
  Weitere Tabellen mit Art-CHECK prüft der Builder.
- Die neu bestimmte Person bekommt wie heute `einsatz_aufnahme`, wenn sie neu Mitglied wird.

### D7 Spiegel einer gekoppelten Instanz

- Am Spiegel gibt es keinen Notweg: das Gate antwortet 409 (D1), für POST und GET, die
  Oberfläche bietet ihn nicht an (`istSpiegel`). Die Leitung führt die führende Instanz; dort gehen ihr Admin oder ihre
  Führungskraft den Notweg.
- Ist die führende Instanz selbst nicht erreichbar, gilt die bestehende **Notübernahme der
  Führung** (LLH-1491, Kapitel `instanzkopplung`). Danach führt die eigene Instanz; hat der
  Einsatz dann nur Stellvertreter als Leitung (ADR-0043), greift der Notweg hier.
- Der Hinweis am Spiegel bleibt der heutige („nur Einsatzleitung“ mit der führenden
  Installation); das Kapitel nennt den Weg über Notübernahme.

### D8 Personenauswahl

- **Neue Route** `GET /api/incidents/{id}/members/lead-candidates`, Gate `EinsatzNotwegzugriff`,
  Antwort `Vec<MitgliedAuswahl>` (`benutzer_id`, `anzeigename`): die Grundmenge `auswahl_sql`
  (aktive Personenkonten ohne Geräte-, Stellvertreter- und Archivkonten) der Einsatz-Org,
  **ohne die aktiven Einsatzleitungen**, **mit** der anfragenden Person und mit Mitgliedern
  anderer Rollen. Glossar `scripts/api-routen-woerter.tsv`: `lead-candidates` „Kandidaten für die
  Einsatzleitung“ (Wächter Schritt 14).
- Warum nicht die bestehenden Listen: `…/members/selection` ist der Einsatzleitung vorbehalten
  und zeigt nur Nicht-Mitglieder; `GET /api/users` ist admin-only (die Führungskraft bekäme 403);
  `/api/incidents/member-selection` lässt die anfragende Person weg. *Eigene Festlegung.*
- Gerät: die Routen-Allowlist `geraet::darf_route` lässt die Route nicht durch (nichts zu tun,
  Test sichert es).

### D9 Oberfläche

Pfade relativ zu `frontend/src/`.

- `einsatz/schreibrecht.ts`: `darfEinsatzleitungBestimmen` gilt für Admin **oder** Führungskraft
  der Einsatz-Org, aktiv, kein Spiegel (Spiegel des Servers, ADR-0005 SHOULD).
  `BenutzerOrgKontext` (`einsatz/schreibrecht.ts`, heute `Pick<…, 'system_rolle' | 'org_id'>`)
  bekommt `org_rolle` dazu; die Aufrufer reichen `BenutzerAnzeige` durch, das ihn trägt.
- `pages/einstellungen/EinsatzZugriff.tsx`:
  - **Ohne aktive Leitung** (wie heute): der Warnkasten „Dieser Einsatz hat keine aktive
    Einsatzleitung“ mit Personenauswahl, **neu mit Pflichtfeld „Grund“**.
  - **Mit aktiver Leitung** und `darfEinsatzleitungBestimmen` und **nicht** selbst
    Einsatzleitung (`!darfEinsatzLeiten`): unter dem `RechteHinweis` „nur Einsatzleitung“ ein
    Knopf **„Weitere Einsatzleitung bestimmen …“** (nicht primär). Er öffnet einen Dialog:

    ```
    Weitere Einsatzleitung bestimmen
    Nur für den Notfall, wenn die Einsatzleitung nicht erreichbar ist.
    Bisherige Einsatzleitung: Kim Leitung (bleibt Einsatzleitung und wird benachrichtigt)
    Person          [ Person wählen          ▾ ]
    Grund           [ ………………………………………………………… ]
    Einsatztagebuch und Zugangsprotokoll halten Person und Grund fest.
                              [Abbrechen] [Einsatzleitung bestimmen]
    ```

  - Beide Wege laden die Auswahl aus D8 und senden `reason`. Erfolg: `setQueryData` der
    Mitgliederliste wie heute; 409 → Liste neu holen (wie heute).
- `api/einsaetze.ts`: `bestimmeEinsatzleitung(einsatzId, benutzerId, grund)`, neue Ladefunktion
  der Auswahl, Query-Key nach `frontend/AGENTS.md` (Query-Keys).
- Texte: Grund-Feld mit Zeichenzähler bis 500 und dem Hinweis aus D4; Fehlertitel „Einsatzleitung nicht bestimmt“ wie
  heute. Gestaltung nach `frontend/AGENTS.md` (Dialog-, Feld- und Bedienleitlinie).
- Ohne Netz: der Notweg ist eine Online-Aktion, keine Schreib-Warteschlange (*eigene
  Festlegung*: ein Eingriff in die Führung soll nicht später still nachlaufen). Builder prüft
  `offline/AGENTS.md`, wie eine Online-Aktion ohne Netz dort gesperrt wird.
- Sprungpalette: kein Eintrag (seltene Notfallhandlung). Builder prüft
  `command-palette/AGENTS.md`, ob eine Regel das verlangt.

### D10 Regeln und Doku

- **`src/AGENTS.md`**, Abschnitt „Admin-Schreibwege am Einsatz“, neuer Punkt „Notweg zur
  Einsatzleitung (LLH-2283)“: einziger Weg, auf dem jemand ohne Leitungsrolle die Mitgliedschaft
  ändert; nur über `EinsatzNotwegzugriff`; nur Rolle Einsatzleitung hinzufügen, nie entfernen
  oder herabstufen; Pflichtgrund, ETB, Admin-Spur, Hinweis an die bisherige Leitung in einem
  Vorgang; nicht am Spiegel. Verweis auf dieses Design-Doc.
- **Kapitel `rechte-im-einsatz`**: Abschnitt „Eine neue Einsatzleitung bestimmen“ wird zu „Im
  Notfall eine weitere Einsatzleitung bestimmen“ (für System-Admins und Führungskräfte der
  Organisation; beide Fälle; Grund; was protokolliert wird; wer benachrichtigt wird; Spiegel →
  Notübernahme). Hintergrund-Absatz zum Rückweg anpassen, „Ohne Rolle im Einsatz“ um die
  Führungskraft ergänzen. Bild des Dialogs im Bildlauf neu, das bestehende Bild
  `einsatzleitung-bestimmen.png` mit Grund-Feld neu aufnehmen (`docs/anwender/AGENTS.md`).
  `quellen:` um die neuen Dateien ergänzen. Kapitel zu Benachrichtigungen um die neue Art
  ergänzen (Builder sucht die Stelle).
- Keine neue ADR: ADR-0005 bleibt gültig (neuer Gate-Typ in `SANKTIONIERTE_GATES`, MUST erfüllt).

## Verhältnis zur Rechtematrix (LLH-2282) und zu den Rollennamen (LLH-2281)

Der Notweg vergibt die eingebaute Rolle, die den Zugriff verwaltet. Die Rechtematrix soll
„Zugriff verwalten“ als nie abwählbares Recht führen (Beschreibung LLH-2282); der Notweg bleibt
dann der Weg, der dieser Rolle eine weitere Person gibt, und nennt sie mit ihrem dann gültigen
Namen. Beide Aufgaben laufen parallel in anderen Sitzungen: Die Texte dieses Entwurfs nennen die
Rolle „Einsatzleitung“ wie heute; LLH-2281 zieht sie mit (Wächter
`rollenVokabular.guard.test.ts`).

## Tests (Akzeptanz)

Backend (`tests/`, Muster des LLH-2198-Tests zu `appoint-lead`):

- Admin der Einsatz-Org, aktive Leitung vorhanden, mit Grund → 200; Ziel ist Einsatzleitung,
  bisherige bleibt Einsatzleitung; ETB-Text nach D4 mit bisheriger Leitung und Grund;
  Admin-Spur mit `grund` und `einsaetze`; Benachrichtigung `einsatzleitung_notweg` an die
  bisherige Leitung, nicht an Akteur und Ziel; ihr Text ohne Grund.
- Führungskraft der Einsatz-Org → 200 wie oben; Führungskraft bestimmt sich selbst → 200.
- Ohne aktive Leitung, mit Grund → 200, ETB-Text „Bisher keine aktive Einsatzleitung“, keine
  Benachrichtigung `einsatzleitung_notweg`.
- Ohne Body / leerer Grund / Grund > 500 → 400, nichts geschrieben.
- Ziel ist schon aktive Einsatzleitung → 409, kein ETB-Eintrag.
- Abgeschlossener Einsatz → 409; Spiegel → 409 mit dem Spiegel-Text, auch für `lead-candidates`; Admin/Führungskraft fremder Org → 403 (bzw. 404
  nach Org-Floor wie heute); Einsatzleitung ohne Org-Rolle → 403; Führungspersonal, Mitarbeit,
  Beobachter ohne Org-Rolle → 403; Gerät → 403 (`EinsatzNotwegzugriff::check` wie heute).
- `lead-candidates`: enthält Akteur und Nicht-Leitungsmitglieder, nicht aktive Leitungen, keine
  Geräte-/Stellvertreter-/fremden Konten; 403 für alle außer Admin/Führungskraft der Einsatz-Org.
- Wächter: `einsatz_kontext_guard` grün mit dem umbenannten Gate; Enum-Wire-Kontrakt und
  Migrations-CHECK der neuen Art (`jede_art_passiert_den_db_check` o. ä.).

Frontend (vitest):

- `schreibrecht.test.ts`: `darfEinsatzleitungBestimmen` für Admin und Führungskraft der Org,
  nicht für fremde Org, nicht am Spiegel, nicht abgeschlossen.
- `EinsatzZugriff.test.tsx`: Knopf und Dialog bei aktiver Leitung für die Führungskraft; kein
  Knopf für die Einsatzleitung; Grund Pflicht (Knopf gesperrt ohne Grund); Warnkasten ohne Leitung
  mit Grund-Feld; Body enthält `reason`.
- `zugangsprotokollText.test.ts`: „Einsatz: #12 …“ und „Grund: …“ bei `einsatzleitung_bestimmt`.
- Benachrichtigungskatalog: neue Art beschriftet und in den Einstellungen.

## Dem Builder überlassen

- Name des Request-Typs, Struktur der Rückgabe von `bestimme_einsatzleitung`.
- Feinschnitt der Komponenten (eine Komponente mit zwei Erscheinungen oder zwei).
- Wo genau die neue Benachrichtigungsart in Kapitel und Einstellungen steht.
- Aufteilung der Texte in `zugangsprotokollText.ts`.
