# Gespielte Leitstelle als Gegenstelle für Nachforderungen (Trainingsmodus 7/11)

Zunder: LLH-2721, Teil 7 von 11 des Epics LLH-2714. Baut auf Übungsuhr (LLH-2715), Drehbuch
(LLH-2716), Regie (LLH-2717) und Spieler-Rahmen (LLH-2718, #2432) auf. Läuft gleichzeitig mit
UHS (LLH-2719) und Einheiten (LLH-2720); der Schnitt ist mit beiden abgestimmt (unten).

## Wozu

Stellen die Übenden eine Nachforderung („2 RTW an Meldeort Festplatz“), antwortet heute niemand,
außer die Übungsleitung spielt die Leitstelle am Funk oder Telefon. Im Selbstlauf und in kleinen
Übungen fehlt damit die Gegenstelle: Nichts wird zugesagt, nichts trifft ein, die gespielte UHS
(LLH-2719) wartet ewig auf ihr Rettungsmittel. Die gespielte Leitstelle nimmt Nachforderungen an,
sagt zu oder lehnt ab, meldet „unterwegs“ und nach der Fahrzeit „eingetroffen“, so wie eine
Leitstelle, die das Drehbuch knapp oder großzügig ausstattet.

## Ziele

- Jede offene Nachforderung des Übungseinsatzes bekommt nach einer Bearbeitungszeit eine Antwort:
  Zusage (mit erfundenem Rufnamen und voraussichtlichem Eintreffen) oder Ablehnung mit Grund.
- Zugesagtes geht nach der Ausrückzeit auf „Unterwegs“ und nach der Fahrzeit auf „Eingetroffen“.
- Das Drehbuch steuert, wie die Leitstelle spielt: Zeiten, Ablehnquote, Kontingent je Art
  (etwa nur ein RTW, „RTW bleibt aus“).
- Die Leitstelle reagiert auf die Übenden: was diese an der Nachforderung selbst ändern
  (zurückziehen, Zusage von Hand, Eintreffen am Raum), übernimmt sie und rechnet von dort weiter.
- Sie darf nur den Stand einer Nachforderung setzen, sonst nichts (ADR-0205).

## Nichtziele

- Rückfragen an die Leitstelle beantworten, Funkverkehr formulieren (Sprachmodell-Teil).
- Einheiten aus dem Eingetroffenen anlegen: das bleibt bei den Übenden („Als Einheiten
  übernehmen“ geht auch nach „Eingetroffen“). Solche Einheiten spielen nicht mit (LLH-2720).
- Eigene Einsätze, Alarmierungen oder Meldungen der Leitstelle.
- Neue Oberfläche: die Regie zeigt den Zustandstext schon (LLH-2718).

## Antiziele

- Die gespielte Leitstelle kann etwas anderes schreiben als den Stand einer Nachforderung.
- Eine Zusage der gespielten Leitstelle ist von einer echten nicht zu unterscheiden.
- Der Ablauf hängt davon ab, wann der Takt läuft.
- Die Leitstelle erscheint als Gerät in der Geräteliste oder als Person in einer Auswahl.

## Ansätze für den Schreibweg

Die Leitstelle hat keine Geräteansicht und keine Stelle im Einsatz (LLH-2718 legt für sie nur das
Konto an). Ohne Kopplung lehnt der Rahmen jede Handlung mit 403 ab.

1. **Eigene interne Funktionsansicht „leitstelle“ (empfohlen).** Wie UHS und Einheit eine interne
   Gerätekopplung, aber mit einer Ansicht, die nur der Trainingsmodus anlegt: nie in der
   Kopplungsmaske, nie per Code oder Einladung, nie in der Geräteliste. Routenliste genau die fünf
   Routen des Nachforderungsstands, Rechte nur `module:nachforderungen:write` (statt der Rechte
   von „Führungspersonal“). Damit prüft der echte Router alles wie bei jedem Gerät, und „nur der
   Stand“ steht in Routenliste und Rechten, nicht in einer Sonderprüfung. Kosten: `geraet_kopplung`
   hat einen CHECK auf die Ansicht, also ein Tabellenumbau in Migration 0498 (Muster 0377).
2. **Leitstelle ohne Kopplung, fester Kontext im Akteur.** `SpielerAkteur` trüge statt der
   Kopplung die Rolle, und `CurrentUser` bräuchte einen dritten Kontext neben Sitzung und Gerät,
   den jedes Gate kennen muss. Keine Migration, aber eine zweite Rechteprüfung neben der der
   Geräte, genau das, was ADR-0205 vermeiden will. Verworfen.
3. **Konto als Einsatzmitglied mit eigener Einsatzrolle (LLH-2282).** Rechte über die
   Rechtematrix, ohne Kopplung. Das Konto stünde aber in der Mitgliederliste und in Auswahlen
   (Antiziel), und die Routen wären nicht begrenzt. Verworfen.

## Entwurf

### Ansicht „leitstelle“ (nur intern)

- `Funktionsansicht::Leitstelle` (`leitstelle`), Anzeigename „Leitstelle (gespielt)“. Keine Stelle
  (`stellenart` = keine), nicht verfügbar für die Maske (`ist_verfuegbar` falsch), neue Abfrage
  `nur_intern` (nur der Trainingsmodus legt sie an; Einlösen, Einladen und Maske lehnen ab).
- Routen über `ALLE_ANSICHTEN` hinaus:
  - `GET /api/incidents/{id}/resource-requests` (die eigene Sicht)
  - `POST …/resource-requests/{nid}/commitment` (zusagen)
  - `POST …/resource-requests/{nid}/decline` (ablehnen)
  - `POST …/resource-requests/{nid}/status` (unterwegs)
  - `POST …/resource-requests/{nid}/arrival` mit `als: "melden"` (eingetroffen)
- Rechte: nur Lesen und Schreiben im Modul Nachforderungen, kein `incident:leadership`, kein
  `incident:exercise`. `arrival` mit `als: "einheiten"` oder `"material"` scheitert damit am
  Zielmodul (403), auch wenn ein Modell es versuchte.
- Live-Ereignisse und Zähler: nur `nachforderungen`.
- `konto::kopplung_der_rolle` legt für Rollen der Art `leitstelle` diese Kopplung an (ohne
  Stelle), widerrufen wird sie wie die anderen mit dem Ende der Übung.

### Ablaufmodell „Leitstelle“ (`uebung/spieler/leitstelle.rs`)

Je Schritt (10 s Übungszeit) liest die Leitstelle die Nachforderungen des Einsatzes und
entscheidet im nächsten Schritt aus dem Gelesenen. Sie merkt sich je offener Nachforderung nur,
was sie geplant hat (Kennung, Stand, fällig ab Übungszeit, Entscheidung); erledigte vergisst sie.

Für jede offene Nachforderung, deren Adressat sie spielt (Vorgabe: alle Adressaten, Leitstelle,
Nachbar-EA, übergeordnete Stelle, andere BOS; per Parameter einschränkbar):

1. **Angefordert:** beim ersten Sehen zieht sie eine Bearbeitungszeit und entscheidet über den
   Zufall der Stelle: Zusage oder Ablehnung (Ablehnquote). Ist ein Kontingent für die Art gesetzt
   und erschöpft, lehnt sie ab („Keine weiteren RTW verfügbar“); reicht es nur zum Teil, sagt sie
   den Teil zu (die Nachforderung teilt den Rest ab, der wieder als angefordert erscheint und dann
   abgelehnt wird). Nach der Bearbeitungszeit: `commitment` mit Anzahl, erfundenen Rufnamen
   („Muster RTW 1“, „Muster RTW 2“) und `eintreffen_erwartet_at` = jetzt + Ausrück- + Fahrzeit,
   oder `decline` mit Grund aus dem Textbaustein. Priorität „sofort“ halbiert die Bearbeitungszeit.
2. **Zugesagt:** nach der Ausrückzeit `status: unterwegs`.
3. **Unterwegs:** nach der Fahrzeit `arrival` mit `als: "melden"`.
4. **Eingetroffen, abgelehnt, zurückgezogen:** vergessen.

Was die Übenden ändern, übernimmt sie beim nächsten Lesen: Eine von Hand zugesagte Nachforderung
plant sie ab „zugesagt“, eine zurückgezogene vergisst sie, eine am Bereitstellungsraum
eingetroffene ebenso. Eine abgewiesene Handlung (etwa weil die Übenden gerade dasselbe taten)
steht im Lauf der Stelle und wird beim nächsten Lesen neu geplant.

Zufall nur über den Rahmen (Startwert, `Zufall`), Zeiten in Übungszeit; „jetzt“ nur für das
voraussichtliche Eintreffen (Feld der Anfrage, keine Entscheidung). Wiederholbar wie verlangt.

**Zustandstext für die Regie:** „3 in Bearbeitung · 1 unterwegs“ bzw. „Keine offenen
Nachforderungen“.

### Parameter im Drehbuch (`cast[].model` der Leitstelle)

| Schlüssel | Bedeutung | Vorgabe |
|---|---|---|
| `bearbeitung_s` | Bearbeitungszeit bis zur Antwort, `[von, bis]` Sekunden | `[60, 180]` |
| `ausruecken_s` | Zusage bis unterwegs | `[30, 120]` |
| `fahrzeit_s` | unterwegs bis eingetroffen | `[300, 900]` |
| `ablehnen` | Anteil abgelehnter Nachforderungen, 0 bis 1 | `0` |
| `kontingent` | höchstens so viele zugesagt je Art, etwa `{"RTW": 1}` (Art ohne Groß/Klein) | ohne Grenze |
| `adressaten` | welche Adressaten sie spielt | alle vier |
| `eintreffen` | ob sie „eingetroffen“ selbst meldet | `true` |

Unbrauchbare Werte fallen still auf die Vorgabe zurück (das Drehbuch prüft `model` nur auf
Größe). Die Beispiel-Drehbücher (Starkregen, Stadtfest) bekommen die Leitstelle mit Vorgaben;
das Stadtfest mit `{"RTW": 2}`, damit der dritte RTW ausbleibt.

### Textbausteine (in `leitstelle.rs`, Schnitt mit 2719/2720)

- `leitstelle_kein_kontingent`: „{stelle}: Keine weiteren {art} verfügbar.“
- `leitstelle_abgelehnt`: „{stelle}: Anforderung derzeit nicht möglich, keine Kräfte frei.“

### Marke „gespielt“

Zusage, Ablehnung, Unterwegs und Eintreffen schreiben ihren ETB-Eintrag mit dem Konto der
Leitstelle als Verfasser; die ETB-Zeile trägt damit „GESPIELT · Leitstelle“ (LLH-2718), auch am
Hub. Die Nachforderungskarte bekommt keine eigene Marke: Sie zeigt den Stand, nicht wer ihn setzte,
für echte Zusagen genauso.

### Schnitt mit LLH-2719 und LLH-2720 (abgestimmt 29.12.)

- Jedes Modell in eigener Datei (`uhs.rs`, `einheit.rs`, `leitstelle.rs`) mit eigenen
  `BAUSTEINE`; Registrierung in `modell.rs` über `Standardmodelle` (je Rollenart eine Zeile),
  `takt` nimmt `Standardmodelle`. Wer zuerst merged, legt `Standardmodelle` und die Suche über
  alle Bausteinlisten in `text.rs` an.
- Die UHS meldet Transportbedarf, die Übenden fordern das Rettungsmittel an (Nachforderung mit
  Person); die Leitstelle behandelt sie wie jede andere, die UHS übergibt bei „Eingetroffen“.
- Aus Nachforderungen übernommene Einheiten spielen nicht mit (keine Rolle in der Besetzung).

### Ablage (Migration 0498)

- Umbau `geraet_kopplung` (Muster 0377, `-- no-transaction`, ids bleiben): CHECK auf `ansicht`
  um `leitstelle` erweitert. Alle Spalten bis 0495 1:1.
- Abweichung bei der Umsetzung: kein `CHECK (ansicht <> 'leitstelle' OR uebung_rolle_id IS NOT
  NULL)`. `uebung_rolle_id` steht auf `ON DELETE SET NULL`, der CHECK bräche das Löschen einer
  Rolle. Dass es eine Leitstellen-Kopplung nur im Trainingsmodus gibt, sichert der Code
  (`Funktionsansicht::nur_intern`, angelegt allein in `uebung::spieler::konto`).
- Keine neue Tabelle, kein Spiegel (Kopplungen sind nicht gespiegelt).

### ADR

ADR-0205 deckt es ab („eine gespielte Leitstelle nur den Stand einer Nachforderung“). Ergänzt
wird die Prüfung: Ansicht `leitstelle` nur aus `uebung/spieler/konto.rs` angelegt, und ihre
Rechte sind genau Nachforderungen.

## Tests (Akzeptanz)

- **Modell (Einheit, ohne Datenbank):** angefordert → zusage nach Bearbeitungszeit; Ablehnquote
  1 → Ablehnung; Kontingent 1 bei Anzahl 2 → Teilzusage 1, Rest abgelehnt; zugesagt → unterwegs
  → eingetroffen nach den Zeiten; zurückgezogen vergessen; von Hand zugesagt → weiter ab da;
  Adressaten-Filter; unbrauchbare Parameter → Vorgaben; gleicher Startwert gleiche Handlungen.
- **Rahmen mit Router:** laufende Übung, Nachforderung der Übenden, Takt über die Übungszeit →
  Stand zugesagt, unterwegs, eingetroffen; ETB-Einträge mit `played_by = Leitstelle`.
- **Rechte:** Leitstellen-Kopplung erreicht keine andere Route (403), `arrival als einheiten` 403,
  Leitstelle besetzt → nichts geschrieben, Einsatzart geändert → nichts geschrieben.
- **Ansicht:** nicht in der Geräteliste, nicht über die Maske anlegbar, Migration 0498
  (`db::tests`), Routen-Wächter.
- **Wiederholbar:** zwei Läufe mit gleichem Startwert und gleichen Eingaben → gleiche Folge.
- **Bilder:** Nachforderungen mit Zusage der gespielten Leitstelle, ETB mit Marke, Regie › Stellen
  mit Zustandstext.

## Dem Umsetzenden überlassen

Genaue Rufnamenform, Rundung des voraussichtlichen Eintreffens, Aufteilung der Tests, wie oft
die Leitstelle nach einem 403 (Modul aus) erneut liest.
