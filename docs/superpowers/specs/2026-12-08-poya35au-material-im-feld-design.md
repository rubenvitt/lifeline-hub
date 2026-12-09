# Material im Feld am Tablet (LLH-2298) — Entwurf

Zunder: https://zunder.rubeen.dev/#/aufgabe/poya35aur641slaatmhlnj2s · Eltern: LLH-2257
Bilder: https://claude.ai/artifact/FowHfJ83N12UcrdUPbSfzm (7 Boards, Tablet 1280 × 800), im Repo unter
`docs/design/2026-12-08-material-im-feld/`

## Warum

Ruben am Kapitel „Material“ (30.11.2026): „Um mit Verbrauchsmaterial zu arbeiten brauchen wir
vermutlich auch eine gute Feld-UIUX fürs Tablet.“ Heute pflegt nur die Führung Material
(Liste, Ort, Ausgeben, Aufteilen). Wer an der UHS die zwanzigste Rettungsdecke herausgibt oder am
Bereitstellungsraum Sandsäcke an eine Einheit abgibt, kann das am gekoppelten Gerät nicht buchen:
UHS-Laptop und BR-Tablet lesen Material nur, das UHS-Tablet sieht es gar nicht. Der Bestand der
Führung stimmt deshalb nur, wenn jemand per Funk nachmeldet.

**Ziel:** Wer Material am eigenen Ort ausgibt, bucht es dort in Sekunden, mit Handschuh und
auch ohne Netz. Die Führung sieht den Rest live und bekommt Nachschub als Meldung.

**Nicht-Ziele:** Lagerverwaltung (Mindestbestände im Stamm, Inventur, Chargen, Verfall),
Erfassen neuer Posten am Gerät, Umlagern zwischen Stellen, Nachforderungen vom Gerät.

**Anti-Ziel:** Ein Feldgerät, das die Materialliste der Führung im Kleinformat nachbaut
(Spalten, Filter, Zeilenmenüs). Das wäre mit Handschuh unbedienbar.

## Ist-Stand (geprüft am Code, alpha `e9d8e125`)

- Posten = Gerät (Stück, fünf Status) oder Verbrauchsgut (Menge, `ausgegeben`, „aufgebraucht“
  folgt aus der Ausgabe); höchstens ein Ort: Einheit, Fahrzeug, UHS, BR
  (`src/material/`, Kapitel `material`).
- Ausgeben schickt `PATCH …/material/{id}` mit dem **absoluten** Wert `ausgegeben` (Stand beim
  Öffnen ± n, `MaterialAusgabeModal.tsx`). Für zwei Geräte am selben Posten und für eine
  Warteschlange ohne Netz taugt das nicht: der Zweite überschreibt den Ersten.
- Geräte: BR-Tablet liest `GET …/material` geschnitten auf den eigenen Raum (LLH-1252),
  UHS-Laptop liest das Material seiner UHS, UHS-Tablet hat keinen Materialweg und keine
  Meldungen. Kein Gerät schreibt Material (`frontend/src/geraet/AGENTS.md`).
- Vorbild Zählen: Verpflegungsausgabe (LLH-1032): Zähltasten, Sammlung auf dem Gerät
  (3 s nach dem letzten Tipp, „Buchen“ sofort), `client_id` beim Abschluss, ohne Netz vorgemerkt.
- Vorbild Mangel: Verpflegung und BR melden eine Fehlmenge als **Meldung** an die
  Einsatzleitung, nie als Nachforderung; die Nachforderung bleibt Führungsentscheidung.

## Wege (betrachtet)

| | Weg | Für | Gegen |
|---|---|---|---|
| **A** | **Reiter „Material“ in den bestehenden Stellenansichten** (UHS-Tablet, UHS-Laptop, BR-Tablet), nur Posten am eigenen Ort | Stellenbindung, Kopplung, Hülle, Offline-Stand gibt es schon; Material liegt ohnehin an diesen Orten | Eine Materialausgabe ohne UHS/BR braucht einen BR als Ort |
| B | Neue Funktionsansicht „Materialausgabe“ mit eigener Stellenart „Materiallager“ | Eigenes Gerät für eine Logistikstelle | Neue Ortsart, Migration, Kopplungsmaske, Routenliste, Stellenprüfung; heute kein Bedarf belegt |
| C | Gemeinsame Ansicht „Material“ ohne Stelle, einsatzweit | schnell gebaut | widerspricht „die Schranke steht beim Server, Stellenbindung je Art“; jedes Gerät sähe alles |

**Empfehlung A.** B erst, wenn eine Übung zeigt, dass eine Materialausgabe ohne BR/UHS
gebraucht wird (dann eigenes Ticket). C scheidet an der Stellenbindung.

## Entwurf

### Wer bucht was

| Gerät | Sieht | Darf |
|---|---|---|
| UHS-Tablet | Posten an der eigenen UHS (neu) | Entnehmen, Zurücklegen, Status eines Geräts, Nachschub melden |
| UHS-Laptop | wie heute, jetzt bedienbar | wie Tablet |
| BR-Tablet | Posten im eigenen Raum (wie heute) | wie Tablet, dazu **Weitergeben an eine Einheit im Raum** |
| Einheitenhandy, Betreuungsstelle, Abschnitt, Verpflegung | unverändert | — (Betreuungsstelle ist kein Materialort; eigenes Ticket, falls gewünscht) |

Zuordnen, Erfassen, Menge/Art ändern, Aufteilen ohne Ziel, Lösen, Stornieren, aus dem Einsatz
nehmen und Nachforderungen bleiben der Führung.

### Bedienung (Boards)

1. **Liste** (Board „UHS-Tablet · Reiter Material“): neuer Reiter „Material“ in der unteren
   Navigation. Zwei Gruppen „Verbrauchsgut“ und „Gerät“, feste Reihenfolge (Kategorie,
   Bezeichnung), damit nichts unter dem Finger springt. Je Zeile Bezeichnung, Kategorie, Rest
   groß in Mono („38 von 50“), Restbalken, Marke „knapp“ oder „aufgebraucht“ und **ein** Knopf:
   „Entnehmen“ bzw. beim Gerät die Statusfläche. Kein Zeilenmenü. Kopf: Zählung wie in der
   Materialliste (Posten · knapp · Ausfall), rechts „Nachschub melden“.
2. **Entnehmen zählen** (Boards „Entnehmen zählen“, Nacht und Tag, Handschuh): Seite je Posten.
   Oben Bestand · Entnommen · Rest danach (Fugenraster, Mono 40 px), Restbalken mit der laufenden
   Sammlung in Blau. Segmentleiste „Entnehmen | Zurücklegen“. Unten die Zählleiste der
   Verpflegung: „−1“, „Menge …“, „+5“, „+10“, „n gezählt“ mit ablaufender Leiste, „Buchen“ und
   „+1“ (≥ 72 px, hier 136 × 104). Rechts „Letzte Buchungen“ mit Zeit, Menge und Gerät.
   Sammelregel wie Verpflegung: 3 s nach dem letzten Tipp, spätestens 15 s, sofort mit „Buchen“,
   beim Verlassen in die Warteschlange.
3. **Gerät** (Board „Gerät: Status setzen“): die Statusflächen als große Wahl (112 px hoch), die
   Quittung „Absaugpumpe: einsatzbereit → defekt · Rückgängig“ steht unten **stehend** (nicht
   als verschwindender Hinweis, vgl. LLH-2325) für die zehn Minuten der Rücknahme. „Ausfall
   melden“ öffnet die Meldung vorbelegt. „Bemerkung hinzufügen“ wie in der Liste.
4. **Ohne Netz** (Board „Ohne Netz“, Handschuh): Entnehmen und Zurücklegen merken vor; die Zeile
   zeigt „−3 ausstehend“, der Kopf „Offline vorgemerkt · 1 Buchung“; Rest und Zählung rechnen
   Vorgemerktes nicht ein (Regel „Was vorgemerkt ist, kennt der Server noch nicht“). Status eines
   Geräts und Weitergeben sind gesperrt mit „Ohne Verbindung nicht änderbar“. Nachschub melden
   merkt vor wie jede Gerätemeldung.
5. **Weitergeben am BR** (Board „BR-Tablet: an Einheit weitergeben“): Menge (Feld mit ±1/±10 und
   Schnellwerten bis „alle“), Ziel aus den Einheiten im Raum, Vorschau „Danach: im Raum 150 · bei
   Bergungsgruppe 2 50“, „Weitergeben“. Technisch Aufteilen mit Ort = Einheit (ganze Menge =
   Ortswechsel). Nur Einheiten, die im eigenen Raum gebucht sind.
6. **Nachschub melden** (Board „Nachschub melden“): öffnet die Gerätemeldung mit Inhalt aus den
   angekreuzten Posten (vorgeschlagen: alle „knapp“ und „aufgebraucht“), Priorität vorbelegt
   „dringend“, Art „Meldung“. Die Führung macht daraus bei Bedarf eine Nachforderung.

### Dichte

Alle Boards folgen den Stufen aus `theme/tokens.ts`: komfortabel 48 px, Handschuh 72 px je
Steuerelement, „+1“ in jeder Stufe ≥ 72 px (`zaehltasteStil`). Kein `size="small"`. Ein Knopf je
Zeile, keine Wischgesten, keine Menüs als einziger Weg.

### Server (Skizze für die Umsetzungsaufgaben)

- **Neue Route für Bewegungen**, angehängt statt absolut:
  `POST /api/incidents/{id}/material/{material_id}/movements` mit `{kind: "issue"|"return",
  quantity, client_id, recorded_at}`. Der Server rechnet `ausgegeben ± quantity` in einer
  Transaktion, lehnt „mehr als der Rest“ bzw. „mehr zurück als ausgegeben“ mit 409 ab, spielt
  `client_id` idempotent wieder ab und schreibt den ETB-Eintrag wie heute („Ausgabe 12 → 15
  (Rest 35 von 50)“), Erfasser das Gerät. Der Desktop-Dialog „Ausgeben“ zieht auf dieselbe
  Route um (beseitigt das Überschreiben bei zwei Arbeitsplätzen).
- **Routenliste** (`src/geraet/mod.rs`): UHS-Tablet bekommt `GET …/material` (geschnitten auf
  `uhs_id` = eigene UHS wie beim BR); UHS-Tablet, UHS-Laptop und BR bekommen `movements`, den
  Status-PATCH nur mit `status` und `bemerkung`, BR zusätzlich Aufteilen/Ort mit Ziel Einheit im
  Raum. Stellenprüfung auf Quelle (Posten liegt am eigenen Ort, sonst 404) und Ziel (Einheit im
  eigenen Raum, sonst 403). Nachweis zuerst in `tests/geraet_kopplung.rs`.
- **UHS-Tablet und Meldungen:** Das Tablet bekommt den Meldungsweg (heute nur Laptop), aber nur
  über „Nachschub melden“ und „Ausfall melden“, ohne eigenen Reiter „Melden“.
- **Offline:** `GERAET_OFFLINE` für UHS-Tablet, UHS-Laptop und BR um den Material-Key des eigenen
  Orts erweitern (Material trägt keine Personendaten). Neue Aktionsart in `offline/schreiben.ts`
  (`erfasseMaterialbewegungOfflineFaehig`), Ablehnung im Wiederherstellungsbereich mit Bezeichnung
  („Nicht gebucht: 3 Rettungsdecken“).
- **„knapp“:** Rest ≤ 20 % der Menge, fest, ohne Einstellung. Ein Mindestbestand im Stamm wäre
  ein eigenes Ticket.

### Umsetzung in Aufgaben (Vorschlag)

1. Server: Route `movements` mit Replay, ETB, Tests; Desktop-Dialog umstellen.
2. UHS-Tablet und UHS-Laptop: Reiter „Material“, Zählseite, Gerätestatus mit stehender
   Quittung, Offline-Vormerken, `GERAET_OFFLINE`.
3. BR-Tablet: Material bedienbar, „Weitergeben“ an Einheit im Raum.
4. „Nachschub melden“ / „Ausfall melden“ mit Vorbelegung, Meldungsweg fürs UHS-Tablet.
5. Kapitel `geraet-uhs`, `geraet-bereitstellungsraum`, `material` und Bilder nachziehen.

Optional später: Einheitenhandy bucht Material der eigenen Einheit; Betreuungsstelle als
Materialort; eigene Ansicht „Materialausgabe“ (Weg B); Mindestbestand im Stamm.

### Dem Bauenden überlassen

Feinmaße innerhalb der Stufen, Reihenfolge der Kategorien, Wortlaut der Ablehnungen nach dem
Muster der Verpflegung, ob „Letzte Buchungen“ beim Zählen einer zweiten Stelle einrückt wie in
der Verpflegung („1 neu“).
