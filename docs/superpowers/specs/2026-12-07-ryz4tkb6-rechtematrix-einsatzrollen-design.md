# Rechtematrix und eigene Einsatzrollen (LLH-2282)

Zunder: https://zunder.rubeen.dev/#/aufgabe/ryz4tkb668ol8kli8kmtztpp
Stand: 07.12.2026 · Route `entwurf` (E1, E2, E3) · Paket LLH-2255 („Einarbeitung 12/2026: Zugang,
Rollen und Rechte“)

## Absicht

Ruben am Kapitel „Rechte im Einsatz“ (30.11.2026):

> Für Rechte innerhalb eines Einsatzes möchte ich eine Rechtematrix oder sowas haben und selbst
> Rollen anlegen können. Wir brauchen dann Rechtegruppen, die wie in einer Treeview Rechte mit
> einschließen. Ich kann dann ganze Gruppen auswählen aber einzelne Rechte abwählen usw. – und
> eigene Rollen anlegen – für Einsatzrollen. Orgrollen können von mir aus vordefinierten sein …

Heute gibt es vier feste Einsatzrollen, deren Rechte als Methoden im Code stehen. Eine Organisation
kann keine Rolle schneiden, die zu ihrer Aufbauorganisation passt (etwa „S2 Lage: schreibt
Lagekarte und Lagemeldungen, liest den Rest“ oder „Betreuungsstelle: schreibt Betreuung und
Verpflegung“). Ziel: Der System-Admin legt in der Organisation eigene Einsatzrollen an, indem er in
einem Rechtebaum Gruppen und Einzelrechte an- und abwählt; die Einsatzleitung gibt einer Person im
Einsatz eine dieser Rollen, und der Server setzt genau deren Rechte durch.

## Abgestimmt am Checkpoint (07.12.2026)

| Frage | Entscheidung |
|---|---|
| Wo werden Rollen angelegt? | **Organisation** (System-Admin); im Einsatz wird nur zugewiesen. |
| Wie fein? | **Matrix Modul × Stufe** (Erfassen ⊂ Schreiben; Lesen siehe unten) plus Gruppen für das Führen des Einsatzes. |
| Kopplung | **Rechte reisen mit** der Mitgliedschaft; ein älteres Gegenüber bekommt die nächstniedrigere mitgelieferte Rolle (fail-closed). |
| Schnitt | **Ein PR** mit Entwurf, Plan und Umsetzung. |
| Lesen abwählbar? (nach Builder-Check) | **Vorerst nicht.** Die Matrix hat die Stufen Erfassen und Schreiben; jedes Mitglied liest alle Module wie heute. Abwählbares Lesen wird eine Folgeaufgabe. |
| Ältere Instanz bei weniger Lesen als „Beobachter“ | **Dort kein Mitglied** (fail-closed). Greift erst mit der Folgeaufgabe; hier nur festgehalten. |
| Führungswechsel an eine Instanz ohne Rollen-Rechte | **Sperren**, solange im Einsatz eigene Rollen vergeben sind. |

Ohne Widerspruch mit vorgelegt und damit Teil des Wegs: Die Rollen der Organisation (Führungskraft,
System-Admin) bleiben vordefiniert; die vier heutigen Rollen werden mitgeliefert, sind nicht
änderbar, aber kopierbar; bestehende Mitgliedschaften zeigen 1:1 auf sie; statt „letzte
Einsatzleitung“ gilt „mindestens eine aktive Person mit *Zugriff verwalten*“; gekoppelte Geräte
tragen eine feste Rechtemenge je Ansicht; Rechte stehen im Einsatzkopf und gelten offline.

## Ziele

1. Ein **fester Rechtekatalog** im Code, gegliedert als Baum (Gruppen → Einzelrechte).
2. **Eigene Einsatzrollen** der Organisation: Name, Kurzbeschreibung, Rechtemenge; anlegen,
   kopieren, ändern, löschen durch den System-Admin.
3. **Vier mitgelieferte Rollen** mit genau den heutigen Rechten; Namen aus LLH-2281.
4. **Alle Einsatz-Gates fragen Rechte**, nie den Rollennamen (neue ADR, präzisiert ADR-0005).
5. Eigene Rolle **zuweisen** im Reiter „Zugriff“; der Server setzt genau ihre Rechte durch, auch
   offline gespiegelt, am Spiegel einer gekoppelten Instanz und in Benachrichtigungen.
6. **Kein Verhaltenswechsel** für bestehende Einsätze und für die vier mitgelieferten Rollen.

## Nicht-Ziele

- Rollen der Organisation (System-Admin, Führungskraft) konfigurierbar machen.
- Eigene Rollen je Einsatz oder je Einsatz-Vorlage.
- Rechte einzelner Personen abweichend von ihrer Rolle (Ausnahmen je Person).
- Konfigurierbare Rechte gekoppelter Geräte oder des Helfergeräts.
- Die Modulstufen `admin` und `fuehrungskraft` (`benoetigte_rolle`) ändern.
- Den Notweg bei Ausfall der Einsatzleitung (LLH-2283) bauen; er baut auf der Invariante hier auf.
- Die Begriffe der vier Stufen festlegen (LLH-2281).

## Anti-Ziele (wäre ein Fehlschlag, auch wenn es technisch läuft)

- Ein Einsatz verliert still jede Person, die den Zugriff verwalten kann.
- Ein Gate entscheidet weiter am Rollennamen, sodass eine eigene Rolle dort falsch wirkt.
- Eine ältere gekoppelte Instanz gewährt einer eigenen Rolle **mehr**, als sie am Führer hat.
- Eine bestehende Person darf nach dem Update etwas anderes als vorher.
- Ein neues Modul taucht in einer eigenen Rolle ungefragt mit Schreibrecht auf.

## Randbedingungen (aus dem Code)

- **~510 Handler** ziehen einen Gate-Extractor aus `src/einsatz/kontext.rs`; jeder trägt einen
  Modul-Marker (`ModulMarker::KEY`, `src/einsatz/modul.rs`). Die Rechteprüfung lässt sich deshalb
  im Extractor ändern, ohne die Handler anzufassen.
- **~40 direkte Rollenprüfungen** außerhalb der Gates (Liste in „Abbildung der heutigen
  Prüfstellen“).
- Die Rolle ist Wire-Wert (`EinsatzAnzeige.meine_rolle`, `MitgliedAnzeige.einsatz_rolle`) und
  Spaltenwert mit CHECK in `einsatz_mitgliedschaft` (Migration 0363). Grenzwerte bleiben
  (Wurzel-`AGENTS.md`, Bezeichner-Sprache).
- `einsatz_mitgliedschaft` wird zum Spiegel repliziert (Trigger 0314, Art `Fuehrung`); Fähigkeiten
  zwischen Instanzen werden beim Melden ausgehandelt (Muster `rolle_mitarbeit`, ADR-0088).
- Die Oberfläche leitet Rechte nur über `frontend/src/einsatz/schreibrecht.ts` ab (Wächter
  `schreibrecht.guard.test.ts`); 93 Dateien rufen es auf.
- Generierte Typen (`scripts/check-typ-codegen.sh`) bei jeder DTO-Änderung mitziehen.

## Ansätze

**A — Rechte an der Mitgliedschaft (gewählt).** Der Katalog steht im Code. Eine eigene Rolle ist
eine Zeile der Organisation mit Rechtemenge. Die **Mitgliedschaft trägt die wirksame Rechtemenge
selbst** (Abzug der Rolle beim Zuweisen, nachgeführt bei jeder Rollenänderung in laufenden
Einsätzen). Die Gates lesen nur die Mitgliedschaft. Vorteile: eine Quelle zur Laufzeit; die Zeile
repliziert mit allen Rechten zum Spiegel; der Einsatzkopf kann sie offline mitliefern; die Org-
Tabelle muss nicht über Organisationsgrenzen reisen.

**B — Rechte nur an der Rolle, Mitgliedschaft zeigt per Fremdschlüssel darauf.** Normalisiert,
aber jede Prüfung braucht den Join, und der Spiegel (anderer Organisation, andere Datenbank) kennt
die Rolle nicht: Die Rollen müssten mitrepliziert und auf Spiegelseite abgebildet werden
(Personen-Abbildung `abbildung.rs` zeigt, wie aufwendig das ist).

**C — Rechte als Bitmaske in `einsatz_rolle` kodiert.** Kompakt, aber unlesbar in der Datenbank,
bricht den CHECK und den Wire-Wert und widerspricht „Grenzwerte bleiben“.

Gewählt **A**: Die Kopplungsentscheidung („Rechte reisen mit“) folgt daraus fast von selbst, und die
Gates bleiben eine einfache Mengenabfrage.

## Der Entwurf

### 1. Rechtekatalog und Gruppenbaum

Rechte sind Schlüssel (Wire-Werte, neu und deshalb englisch; Modulschlüssel bleiben, wie sie sind).
Der Katalog lebt in `src/einsatz/recht.rs` (neu) als einzige Quelle und wird als Baum an die
Oberfläche geliefert. Spiegel im Frontend nur für Beschriftungen.

```
Module                                   (Gruppe; je Modul eine Zeile der Matrix)
  <modul>  Erfassen · Schreiben          module:<key>:record | :write
           — Erfassen nur bei meldungen, chat, etb (dort gibt es heute einen Erfassungsweg)
           — 32 ausblendbare Module; einsatzdaten und einsatz-einstellungen haben keine
             Modulrechte (immer lesbar; Schreiben siehe „Einsatz verwalten“)
Einsatz verwalten
  Kopfdaten und Einstellungen            incident:edit
  Module ein- und ausblenden, Stufen     incident:modules
  Zugriff verwalten                      incident:members
  Geräte koppeln                         incident:devices
  Helfer einladen und bestätigen         incident:helpers
  Freigaben nach außen                   incident:sharing
Abschluss und Datenschutz
  Einsatz abschließen und wieder öffnen  incident:close
  Fristen (Aufbewahrung, Nachbereitung)  incident:retention
  Nach Ablauf der Lesefrist lesen        incident:archive_read
  Personendaten-Protokolle und Exporte   incident:privacy
Führung
  Zur Führung gehören                    incident:leadership
  Führung übergeben und übernehmen       incident:command
```

**Bedeutung der Stufen:**

- **Lesen** ist in diesem Schritt **kein Recht**: Jedes Mitglied liest alle Module wie heute;
  Ausblenden und Modulstufe schränken weiter ein (Entscheidung 07.12.2026). Der Katalog hält den
  Platz für `module:<key>:read` frei, damit die Folgeaufgabe „Lesen abwählbar“ ohne Umbau der
  Schlüssel auskommt.
- **Erfassen**: genau das, was die Mitarbeit dort heute darf (`src/AGENTS.md`, Erfassungs-Gate,
  ADR-0072): anlegen ohne Lagemeldung, eigene Einträge berichtigen, eigene Anhänge. Die heutigen
  `ist_mitarbeit`-Zweige werden zu „hat `record`, aber nicht `write` in diesem Modul“.
- **Schreiben**: alles im Modul, wie heute Führungspersonal.
- Der Baum erzwingt **Schreiben ⇒ Erfassen** (bei Modulen ohne Erfassungsweg gibt es nur
  Schreiben); der Server prüft dieselbe Abhängigkeit beim Speichern und lehnt eine
  Menge, die ihr widerspricht, mit 422 ab.

**Was hinter den Einzelrechten steht** (heutige Stellen):

| Recht | Heute | Stellen |
|---|---|---|
| `incident:edit` | Verwaltungszugriff (Schreibrecht oder Admin der Org) | `EinsatzVerwaltungszugriff` (13): Kopfdaten, Einstellungen, Führungsstelle, Programmpunkte, Präsenz, Benachrichtigungs-Vorgabe, Ortssuche, Unterkunft-Richtwerte; `einsatz_personal.rs:769` |
| `incident:modules` | EL oder Admin | Modul-Override setzen (`routes/einsatz.rs:1140`) |
| `incident:members` | EL | Mitglied-Auswahl, setzen, entfernen (`routes/einsatz.rs`), Führungsstelle eines Mitglieds |
| `incident:devices` | EL | `geraet.rs` (4 + Liste `:79`) |
| `incident:helpers` | EL | `helfer.rs` (9), Live-Verbindungsart Leitung (`live.rs:116`) |
| `incident:sharing` | EL | Lagebild-Links (`lagebild_extern.rs`), Maschinenzugänge (`einsatz_anbindungen.rs`, `leitung_freigabe.rs`), Drohne (`drohne.rs`), Originaldatei freigeben (`support.rs:285`) |
| `incident:close` | EL (Admin beim Wiederöffnen) | abschließen, Abschlussprüfung, `EinsatzWiedereroeffnungszugriff` |
| `incident:retention` | EL oder Admin | `routes/einsatz.rs:481, 594, 638, 689` |
| `incident:archive_read` | EL | Lese-Policy nach der Nachlauffrist (`berechtigung.rs:110`) |
| `incident:privacy` | EL | Personen-Lese-Audit und Listenzugriffe, PASS-Liste, UHS-Dateiprotokoll, Lage-Snapshot vernichten, Personen-Abgleich entscheiden |
| `incident:leadership` | EL, FüPers | Führungsfunktion tragen (`routes/einsatz.rs:1253`, `repo.rs:2357`, CHECK 0363), Funktions-Hinweise, Modulstufe „Führung im Einsatz“, ETB-Antrag einer Anbindung (`einsatz_anbindungen.rs:84`) |
| `incident:command` | EL oder Admin | `EinsatzFuehrungszugriff` (11, `fuehrung.rs`) |

Die Org-Achse bleibt unberührt: Wo heute „oder System-Admin der Einsatz-Org“ gilt, gilt es weiter
(ADR-0136, `src/AGENTS.md`, Admin-Schreibwege).

### 2. Mitgelieferte Rollen

Im Code als feste Rechtemengen, **nicht in der Datenbank** (so bekommen sie neue Module mit, wenn
der Katalog wächst). Schlüssel = heutige Wire-Werte, Namen aus `rollenVokabular.ts` (LLH-2281):

| Schlüssel | Rechte |
|---|---|
| `einsatzleitung` | alles |
| `fuehrungspersonal` | alle Module `write`, `incident:edit`, `incident:leadership` |
| `mitarbeit` | `record` bei meldungen, chat, etb |
| `beobachter` | keine (liest nur) |

Ein Äquivalenztest belegt für jede mitgelieferte Rolle, jeden Gate-Typ und jeden Modulschlüssel:
neue Rechteprüfung == alte Rollenprüfung. Er ist der Beweis für Ziel 6 und bleibt danach als
Wächter der mitgelieferten Mengen stehen.

### 3. Eigene Rollen der Organisation

Neue Tabelle `einsatzrolle` (Organisation, Name eindeutig je Org, Kurzbeschreibung, Rechtemenge,
`katalog_stand`, angelegt/geändert von/um). Kopieren einer mitgelieferten oder eigenen Rolle legt
eine eigene an. Anlegen, Ändern, Löschen: System-Admin der Organisation (`AdminUser`), mit Eintrag
im Protokoll der Administration. Lesen: jede Person, die im Reiter „Zugriff“ Rollen zuweist.

**Neue Rechte im Katalog** (etwa ein neues Modul) bekommt eine eigene Rolle **nicht** von selbst
(fail-closed, Anti-Ziel 5). `katalog_stand` hält fest, auf welchem Katalogstand die Rolle zuletzt
gespeichert wurde; ist der Katalog neuer, zeigt die Rollenliste „Neue Rechte seit der letzten
Bearbeitung“ und der Baum markiert sie.

**Ändern** einer Rolle führt die Rechtemenge in allen Mitgliedschaften **laufender** Einsätze nach,
in derselben Transaktion; abgeschlossene Einsätze behalten ihren Abzug (sie sind schreibgeschützt).
Jeder betroffene Einsatz bekommt einen ETB-Systemeintrag „Rolle <Name> geändert“. **Löschen** ist
gesperrt, solange die Rolle in einem laufenden Einsatz vergeben ist (409 mit Einsatzliste).

### 4. Mitgliedschaft trägt die Rechte

`einsatz_mitgliedschaft` bekommt:

- `rolle_id` (NULL = mitgelieferte Rolle nach `einsatz_rolle`),
- `rolle_name` (Abzug des Namens; auch am Spiegel lesbar),
- `rechte` (Abzug der Rechtemenge; NULL bei mitgelieferter Rolle → Menge aus dem Code).

`einsatz_rolle` bleibt Pflicht und trägt künftig die **Grundstufe**: bei mitgelieferter Rolle deren
Schlüssel, bei eigener die höchste mitgelieferte Rolle, deren Rechte ganz in der eigenen Menge
liegen (mindestens `beobachter`). Die Grundstufe dient nur dem Fallback für ältere Gegenüber und
alten Clients; kein Gate liest sie.

Der CHECK `fuehrungsfunktion IS NULL OR einsatz_rolle IN (…)` (0363) widerspricht einer eigenen
Rolle mit `incident:leadership` unterhalb der Grundstufe Führungspersonal. Er entfällt per
Tabellenumbau (`migrations/AGENTS.md`, Tabellenumbau, Trigger der Spiegelung neu anlegen); der Code
prüft die Regel weiter an derselben Stelle (`routes/einsatz.rs:1253`, `repo.rs:2357`).

**Auflösung zur Laufzeit:** `EinsatzKontext` lädt statt der Rolle eine `Rechte`-Menge (Mitglied:
aus der Zeile; Gerät: aus der Ansicht; ohne Mitgliedschaft: leer). `EinsatzKontext::rolle` bleibt
für Anzeige und Fallback erhalten.

### 5. Gates

Die Extractor-Typen bleiben (ADR-0005, Wächter `einsatz_kontext_guard.rs` unverändert). Ihre Prüfung
wird:

| Gate | Heute | Neu |
|---|---|---|
| `EinsatzLesezugriff<M>` | Mitglied oder Fremdleser (System-Admin, Führungskraft der Einsatz-Org; ADR-0136), Lese-Policy, Modulstufe | unverändert, nur die Lese-Policy nach der Nachlauffrist fragt `incident:archive_read` statt der Rolle |
| `EinsatzErfassungszugriff<M>` / `…freigabe<M>` | `darf_erfassen` | `module:M:record` |
| `EinsatzSchreibzugriff<M>` / `…freigabe<M>` | `darf_schreiben` | `module:M:write` |
| `EinsatzLeitungszugriff<M>` | `ist_einsatzleitung` | das Einzelrecht des Handlers (Typparameter oder je Handler-Gruppe ein eigener Gate-Typ; Builder-Wahl, neuer Typ kommt in `SANKTIONIERTE_GATES`) |
| `EinsatzVerwaltungszugriff` | Schreibrecht oder Admin | `incident:edit` oder Admin |
| `EinsatzFuehrungszugriff` | EL oder Admin | `incident:command` oder Admin |
| `EinsatzWiedereroeffnungszugriff` | EL oder Admin | `incident:close` oder Admin |

Bei `OhneModul` (Kopfdaten, Anhänge) gilt für Lesen das heutige Lese-Gate, für Erfassen/Schreiben „`record`
bzw. `write` in mindestens einem Modul“, für Anhänge zusätzlich die heutige Eigen-Regel.

Die Org-Achse bleibt beim Lesen wie heute: Fremdleser lesen ohne Mitgliedschaft. Schreiben kommt nie
aus der Org-Achse, außer an den heutigen Admin-Schreibwegen.

**Modulstufe `einsatzfuehrung`** wird zu „hat `incident:leadership`“. Sie bleibt als zusätzliche
Schranke je Einsatz (UND), die Stufen `admin` und `fuehrungskraft` bleiben unverändert.

### 6. Invariante „Zugriff verwalten“

Ersetzt „letzte Einsatzleitung“ (LLH-2198): Ein laufender Einsatz hat immer **mindestens eine aktive
Person mit `incident:members`**. Geprüft unter Schreib-Lock an allen Stellen, die sie brechen können:
Rolle einer Person ändern, Mitglied entfernen, Konto deaktivieren (`AppError::LetzteEinsatzleitung`
bleibt als Wire-Fehler, Text neu), **eine eigene Einsatzrolle bearbeiten** (würde sie einem Einsatz
die letzte verwaltende Person nehmen → 409 mit Einsatzliste). Der Rückweg „Admin bestimmt, wenn keine
aktive mehr da ist“ vergibt die volle mitgelieferte Rolle. LLH-2283 erweitert ihn.

*Eigene Entscheidung (Builder-Check):* Die Invariante ist so streng wie heute, nicht strenger. Das
Deaktivieren eines Kontos lässt sich weiter mit Bestätigung durchsetzen (`confirmed`,
`routes/benutzer.rs:311-335`); danach greift der Rückweg über `EinsatzAdminzugriff`. Ohne
Bestätigungsweg bleiben Rolle ändern, Mitglied entfernen und eine Einsatzrolle bearbeiten.

### 7. Instanzkopplung

- Neue Fähigkeit `rollen_rechte`, ausgehandelt beim Melden wie `rolle_mitarbeit`
  (`melden.rs`, Spalte an `instanz_kopplung`).
- Mit der Fähigkeit reisen `rolle_id` (nur informativ), `rolle_name` und `rechte` mit der Zeile; der
  Spiegel prüft mit denselben Gates gegen diese Menge.
- Ohne die Fähigkeit liefert der Führer die Zeile ohne die neuen Spalten mit der **Grundstufe** als
  `einsatz_rolle` (fail-closed: die Grundstufe hat nie mehr Rechte als die eigene Rolle; für
  `mitarbeit` gilt die bestehende Herabstufung zu `beobachter`). Am älteren Spiegel greift
  `strip_funktion` wie heute; am neuen Spiegel entscheidet sie nach `incident:leadership` statt nach
  `einsatz_rolle` (`uebernehmen.rs:1111`), wie alle übrigen Rollenprüfungen der Übernahme.
- Das Nachführen einer geänderten Einsatzrolle (Abschnitt 3) fasst nur Mitgliedschaften von
  Einsätzen an, die diese Instanz führt; Spiegel-Zeilen bekommen den neuen Abzug über die
  Replikation (sonst bricht der Spiegelschutz-Trigger die Transaktion ab). `rolle_id` ist am
  Spiegel kein Fremdschlüssel.
- **Führungswechsel gesperrt** (Entscheidung 07.12.2026): Übergabe, Anfrage und Übernahme der
  Führung (`fuehrung.rs`, ADR-0044) an ein Gegenüber ohne `rollen_rechte` lehnt der
  Server mit Grund ab („Eigene Rollen vergeben; die andere Installation kennt sie nicht“), solange
  im Einsatz eine Mitgliedschaft mit `rolle_id` besteht. Mitgelieferte Rollen allein sperren nicht.
  Die Oberfläche der Führungsübergabe nennt den Grund.
  Nicht gesperrt (Nachtrag 08.12.2026, Review): Wege, auf denen die Führung zu dieser Instanz
  wandert, und das Bestätigen einer bereits vollzogenen Notübernahme durch das ältere Gegenüber;
  dort hält der Verlauf der Führung (nie das ETB) fest, dass eigene Rollen an der anderen
  Installation als Grundstufe gelten.
- Anträge am Spiegel prüft der Führer weiter unter den eigenen Rechten des Antragstellers; der
  Spiegel blendet nur nach seinem Abzug ein.
- Die Rolle einer Organisation reist nicht; der Spiegel kann sie nicht zuweisen (er ist ohnehin
  schreibgeschützt).

### 8. Gekoppelte Geräte und Helfergerät

`Funktionsansicht::rolle()` wird zu `Funktionsansicht::rechte()`: genau die Rechte der heute
geliehenen mitgelieferten Rolle, ohne `incident:leadership` (heute `modul_rolle() → None`).
Routenliste, `darf_modul` mit `lese_module` und der Live-Kanal schneiden wie heute; die Gates
schneiden **nicht** zusätzlich mit `lese_module` (*eigene Entscheidung, Builder-Check*: sonst ändert
sich das Verhalten etwa bei `GET …/persons/transport-means` am UHS-Tablet). Verhalten unverändert;
nicht konfigurierbar.
Helfergerät und öffentliche API v1 bleiben bei Scopes; ihre Freigaben hängen künftig an
`incident:helpers` bzw. `incident:sharing`.

### 9. Benachrichtigungen

| Adressat | Heute | Neu |
|---|---|---|
| Funktion (S1–S6, EL) | Träger mit `darf_schreiben` | Träger mit `incident:leadership` |
| Modul-Schreiber | `darf_schreiben` | `module:M:write` |
| „Einsatzleitung“ | `ist_einsatzleitung` | `incident:members` |

### 10. Oberfläche

- **Verwaltung → Stammdaten → „Einsatzrollen“** (neue Sektion neben „Führungsfunktionen“): Liste
  der Rollen (mitgeliefert mit Schloss, eigene), Knöpfe „Neue Rolle“, „Kopieren“, „Löschen“. Rechts
  der Editor: Name, Kurzbeschreibung, darunter die **Matrix** der Module (Zeilen = Module nach
  Kategorie der Navigation, Spalten Erfassen/Schreiben, Kopfzeile je Kategorie und Spalte als
  Gruppen-Häkchen mit Teilzustand) und der **Baum** der übrigen Gruppen (Häkchen mit Teilzustand,
  aufklappbar). Unten eine Zeile „darf“, die der Server aus der Menge zusammenfasst.

  ```
  Einsatzrollen            │ S2 Lage                        [Kopieren] [Löschen]
  ─────────────────────────│ Name  [S2 Lage            ]
  🔒 Einsatzleitung*       │ Kurz  [Lage führen, Rest lesen]
  🔒 Führungspersonal*     │ Module               Erfassen  Schreiben
  🔒 Mitarbeit*            │ ▾ Lage                   –        ◪
  🔒 Beobachter*           │     Lagekarte            –        ☑
  ● S2 Lage                │     Lageberichte         –        ☐
  ○ Betreuungsstelle       │ ▸ Führung                ◪        ☐
  [+ Neue Rolle]           │ Einsatz verwalten  ☐ ▸ · Führung ◪ ▾ ☑ Zur Führung gehören
                           │ darf: schreibt Lagekarte, Lagemeldungen; liest alles …
  (* Namen aus LLH-2281)
  ```

  Die genaue Gestalt entsteht nach `frontend/AGENTS.md`, „Größere UI-Entwürfe über das Design
  System“, als erster Schritt der Umsetzung unter `docs/design/2026-12-…-einsatzrollen/`.
- **Reiter „Zugriff“**: die Rollenauswahl listet mitgelieferte und eigene Rollen mit ihrer
  „darf“-Zeile; die Rollen-Filter und Sortierung der Mitgliederliste arbeiten mit Rollennamen.
- **`schreibrecht.ts`** fragt Rechte (`hatRecht(einsatz, recht)` plus die bestehenden Funktionen,
  jetzt auf Rechte gestützt). *Eigene Entscheidung (Builder-Check):* `darfImEinsatzSchreiben`,
  `darfImEinsatzErfassen` und `darfBeantragen` bekommen den Modulschlüssel, damit eine Rolle, die
  nur ein Modul schreibt, nicht überall Schreibknöpfe sieht; ob jede der ~97 Aufrufstellen ihn
  nennt oder die Seite ihn aus ihrer Route in der Modul-Registry ableitet, entscheidet der Builder; Wächter erweitert: kein Vergleich auf `meine_rolle` oder
  `einsatz_rolle` außerhalb (auch `MitgliederAbschnitt.tsx`). Gründe an „Nur Ansicht“ nennen das
  fehlende Recht statt der Rolle.
- **Wire:** `EinsatzAnzeige.meine_rechte: string[]` und `meine_rolle_name`, `MitgliedAnzeige.rolle_id`,
  `rolle_name`, `rechte` (neue Felder in bestehenden Typen folgen deren Sprache);
  neue Routen (englisch nach `scripts/api-routen-woerter.tsv`) für Katalog und Rollen der
  Organisation. `meine_rolle` bleibt (Grundstufe) für ältere Clients.
- **Offline:** `meine_rechte` liegt im Einsatzkopf (`LAGEBILD_OFFLINE`); ohne Netz gilt der letzte
  Stand, der Server prüft beim Abgleich wie heute.

### 11. Übergang

- Migration: neue Tabelle `einsatzrolle`, neue Spalten an `einsatz_mitgliedschaft` (Umbau wegen des
  CHECKs), bestehende Zeilen bleiben mit `rolle_id = NULL` → mitgelieferte Rolle nach
  `einsatz_rolle`. Kein Datenumbau, kein Verhaltenswechsel (Äquivalenztest).
- `benoetigte_rolle` bleibt Wert für Wert gleich.
- Anwenderdoku: `rechte-im-einsatz` (Rechtematrix, Invariante), `einsatz-einstellungen`
  (Modulstufe), neues Kapitel oder Abschnitt „Einsatzrollen verwalten“ in der Administration; arc42
  Kapitel 8 (Querschnitt Berechtigung).
- **ADR (nächste freie Nummer):** „Einsatz-Gates prüfen Einzelrechte der Mitgliedschaft, nie den
  Rollennamen“; präzisiert ADR-0005 (deren Regeln bleiben), berührt ADR-0072 (Erfassen = Stufe
  `record`), ADR-0088 (Fallback über die Grundstufe) und ADR-0113 (Freigabe = `incident:sharing`).

### 12. Abbildung der heutigen Prüfstellen

Jede der ~40 direkten Stellen (Bericht der Erhebung vom 07.12.) bekommt ein Recht nach der Tabelle in
Abschnitt 1; `ist_einsatzleitung`, `gehoert_zur_fuehrung`, `darf_schreiben`, `darf_erfassen`,
`ist_mitarbeit` verschwinden aus dem Produktivcode (nur noch im Äquivalenztest). Rollen-Literale in
SQL (`auth/session.rs:814` `PersonalLeser`) prüfen über die Rechtespalte bzw. die Grundstufe:
`PersonalLeser` = Mitglied eines laufenden Einsatzes mit `module:personal:write`.

## Dem Builder überlassen

- Darstellung der Rechtemenge in der Datenbank (JSON-Spalte oder Kindtabelle), solange die
  Mitgliedschaft sie als ein Wert repliziert.
- Ob `EinsatzLeitungszugriff` einen Typparameter für das Recht bekommt oder in mehrere Gate-Typen
  zerfällt.
- Genaue Routen- und DTO-Namen im Rahmen der Projektregeln.
- Aufteilung in Commits und die Reihenfolge der Plan-Aufgaben (sinnvoll: Katalog + Äquivalenztest →
  Gates → direkte Stellen → Datenbank und Rollen-API → Kopplung → Oberfläche → Doku).

## Risiken

- **Umbau einer replizierten Tabelle** (`einsatz_mitgliedschaft`): Trigger der Spiegelung neu
  anlegen; Test mit einem Spiegel älterer Fähigkeit.
- **Breite**: ~510 Handler hängen an wenigen Extractoren; der Äquivalenztest muss jede Kombination
  abdecken, bevor eine direkte Stelle umgestellt wird.
- **Folgeaufgabe:** „Lesen je Modul abwählbar“ (alle zusammenführenden Lesewege, Live-Kanal neu
  prüfen bei Rollenänderung, ältere Instanz: dort kein Mitglied) wird beim Abschluss auf dem Board
  angelegt.
- **Parallele Arbeit** an LLH-2281 (Begriffe, gleiche Dateien `rollenVokabular.ts`, Anwenderdoku):
  vor dem PR `alpha` mergen.
