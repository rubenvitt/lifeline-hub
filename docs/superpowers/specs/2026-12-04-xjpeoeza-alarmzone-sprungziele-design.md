# Alarmzone: „Öffnen“ landet dort, wo die Handlung geschieht (LLH-2429)

Zunder: https://zunder.rubeen.dev/#/aufgabe/xjpeoezaor2gu0ffrbbr5v6s · Paket LLH-2254
(Bedien-Grundsätze für die ganze App) · Folgeaufgabe F2 aus LLH-2274 · Route `entwurf` (E3: Server
und Frontend; E1: mehrere Wege bei „Dienst zu lang“, „Kopplung läuft ab“ und „In die Lage
übernommen“)

## Warum

LLH-2274 hat die Regel „Ein Hinweis trägt seinen Ausweg“ eingeführt (`frontend/AGENTS.md`,
Bedien-Leitlinie, „Rückwege und Fehler“) und sie an einem Eingang der Alarmzone umgesetzt:
„Rückmeldung überfällig“ öffnet den Seitenblick mit „Rückmeldung erfassen“. Die übrigen Eingänge
blieben ungeprüft (Zeile 10 der Bestandsaufnahme dort). Diese Aufgabe geht jeden Eingang durch und
schärft die Sprünge, die nur ungefähr treffen: eine ganze Modulseite oder ein Datensatz, an dem die
Handlung erst gesucht werden muss.

## Ziele

1. Eine vollständige Tabelle Art → Ziel für jeden Eingang der Alarmzone, mit Urteil.
2. Jede Lücke ist behoben oder bewusst belassen, mit Grund und, wo nötig, Folgeaufgabe.
3. Je geändertem Sprung ein Test.
4. Der Rückfall im Frontend (`ersatzPfad`) führt an dieselbe Stelle wie der Server, soweit die
   Kennung des Eingangs dafür reicht.

**Keine Ziele:** neue Eingänge, andere Titel oder Detailzeilen, die Empfängerregeln, die Alarmzeile
(LLH-2428), die Abschnittskarte (LLH-2430), die übrigen Folgeaufgaben aus LLH-2274 und der
Sammel-Sprung des Eingangsbands (LLH-2462).
**Anti-Ziel:** ein Sprung, der eine Handlung auslöst. „Öffnen“ zeigt die Stelle oder öffnet das
vorbelegte Formular; gespeichert wird erst mit dem Knopf dort.

## Rahmen

- Titel, Detailzeile und Pfad eines Eingangs bildet der Server beim Lesen
  (`src/benachrichtigung/text.rs`, `bilden_markiert`); die Tabelle `benachrichtigung` trägt keinen
  Text. Eine Änderung des Pfads wirkt deshalb sofort auch auf Eingänge, die schon da sind, ohne
  Migration.
- Denselben Pfad nutzen Alarmzone, Toast, Handy-Blatt, Verlauf, Desktop-Meldung, der Service Worker
  (Web Push), der iOS-Push (`ios_push::inhalt::klartext` über `routes::benachrichtigung::anzeige`)
  und das Eingangsband bei genau einem Eingang. Keiner davon baut für den einzelnen Eingang einen
  eigenen Pfad, solange der Text zu holen ist.
- Ausnahme ist der **Sammel-Sprung** des Eingangsbands: Stehen mehrere Eingänge desselben Ziels an,
  baut das Band seinen einen Knopf („Zu Einheiten“) selbst aus dem Bezug (`BEZUG_ZIEL`, `zielPfad`,
  `alarm/useEingangshinweis.tsx`) und landet auf der Modulseite. Er bleibt in dieser Aufgabe, wie
  er ist (siehe „Bewusst belassen“).
- Die Pfade müssen den Buildern in `frontend/src/routing/deeplinks.ts` entsprechen (Kommentar an
  `text::pfad`, Test `pfade_folgen_den_deeplinks`).
- `frontend/src/alarm/hinweisInhalt.ts` liest `?auftrag=` und `?kanal=` aus dem Server-Pfad
  (`zahlAusPfad`). Diese beiden Formen bleiben unverändert.
- Empfänger eines Eingangs hat Leserecht am Modul seines Bezugs (`aufloesung::empfaenger`). Ein
  ausgeblendetes Modul kann deshalb nur dort im Weg stehen, wo der Sprung das Modul des Bezugs
  verlässt.
- Über den Hub reist der Anlass, nicht der Pfad (`instanz::spiegel::hinweis`); der Pfad entsteht
  auf der lesenden Seite mit deren Kennungen. `geraet_kopplung` reist nicht.

## Tabelle Art → Ziel

Stand `alpha` vom 04.12.2026, aus dem Code gelesen. Basis jedes Pfads ist `/einsaetze/<einsatz>`.
Urteil: **a** Handlung am Ziel sofort da · **b** ein Klick genau an die Stelle · **c** nur ungefähr ·
**Info** reine Kenntnisnahme · **–** kein Ausweg in der App.

> **Herleitung, Stand 04.12.2026.** Seit LLH-2559 gibt es den Seitenblick der Kräfteübersicht nicht mehr: „Rückmeldung überfällig“ und „Dienst zu lang“ ohne laufende Schicht springen in den Arbeitsplatz der Einheit (`/einheiten/<id>`). Es gilt ADR-0175 (ersetzt ADR-0157).

| Art (Titel)                                                     | Bezug                                      | Pfad heute                                                                         | Urteil                                                                                               | Pfad neu                                                          |
| --------------------------------------------------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `sofortmeldung`, `sofortmeldung_eskaliert`, `meldung` (Eingang) | `meldung`                                  | `/meldungen?meldung=<id>`                                                          | a: Karte hervorgehoben, „Bestätigen“ an der Karte                                                    | bleibt                                                            |
| `meldung` („In die Lage übernommen“)                            | `lage_uebernahme` (Kennung: Meldung)       | `/lagemeldungen`                                                                   | **c**: Zeile muss gesucht werden                                                                     | `/lagemeldungen?meldung=<id>`                                     |
| `auftrag_ueberfaellig`, `auftrag_erteilt`, `auftrag_erledigt`   | `auftrag`                                  | `/auftraege?auftrag=<id>`                                                          | a: Auftrag geöffnet, Quittieren und Vollzug im Detail                                                | bleibt                                                            |
| `auftrag_quittiert`, `auftrag_abgelehnt`                        | `auftrag_empfaenger`                       | `/auftraege?auftrag=<auftrag>` (ohne Zeile `/auftraege`)                           | Info                                                                                                 | bleibt                                                            |
| `befehl`                                                        | `befehl`                                   | `/auftraege/befehle/<id>`                                                          | Info                                                                                                 | bleibt                                                            |
| `lagebericht`                                                   | `lagebericht`                              | `/lageberichte/<id>`                                                               | Info                                                                                                 | bleibt                                                            |
| `erinnerung_faellig`                                            | `erinnerung`                               | `/erinnerungen?erinnerung=<id>`                                                    | a: Karte hervorgehoben, „Erledigt“ an der Karte                                                      | bleibt                                                            |
| `abloesung_faellig`, `abloesung_vorwarnung`                     | `abloesung`                                | `/abloesung?schicht=<id>`                                                          | a: „Ablösung vollziehen“ an der Karte                                                                | bleibt                                                            |
| dieselben, laut Plan fällig; `plan_wechsel_faellig`             | `schichtplan_wechsel` (Kennung: Minute)    | `/abloesung?ansicht=plan&wechsel=<minute>`                                         | a: Wechsel-Leiste mit „Wechsel vollziehen“                                                           | bleibt                                                            |
| `abloesung_planung`                                             | `abloesung`                                | `/abloesung?schicht=<id>`                                                          | b: Schicht hervorgehoben, „Ablösung planen“ im Menü der Karte                                        | bleibt (Entscheidung 6)                                           |
| `abloesung_abloeser`                                            | `abloeser_*` (Kennung: Schicht)            | `/abloesung?schicht=<id>`                                                          | Info                                                                                                 | bleibt                                                            |
| `lagebesprechung_vorher`, `lagebesprechung_faellig`             | `lagebesprechung`                          | `/lagebesprechung`                                                                 | a: Termin und „Lagebesprechung abschließen“ oben                                                     | bleibt                                                            |
| `nachforderung_status`                                          | `nachforderung_angefordert` … `_abgelehnt` | `/nachforderungen`                                                                 | **c**: Karte muss gesucht werden                                                                     | `/nachforderungen?nachforderung=<id>`                             |
| `nachforderung_ueberfaellig`                                    | `nachforderung`                            | `/nachforderungen`                                                                 | **c**                                                                                                | `/nachforderungen?nachforderung=<id>`                             |
| `gefahr`                                                        | `gefahrengebiet`                           | `/lagekarte?gefahrengebiet=<id>`                                                   | Info: Karte fliegt das Gebiet an                                                                     | bleibt                                                            |
| `sichtung_eins`, `vermisstenmeldung`                            | `person`                                   | `/personen/<id>`                                                                   | a: Handlungen im Kopf der Person                                                                     | bleibt                                                            |
| `rueckmeldung_ueberfaellig`                                     | `einheit`                                  | `/kraefteuebersicht?einheit=<id>`; Kräfteübersicht ausgeblendet: `/einheiten/<id>` | a (LLH-2274)                                                                                         | bleibt; Stufe 0: Einheit aufgelöst → `/einheiten/<id>` (LLH-2482) |
| `dienst_zu_lang`                                                | `einheit`                                  | `/einheiten/<id>`                                                                  | **c**: das Detail zeigt „Im Einsatz <Dauer>“, aber weder die Einstufung „zu lang“ noch eine Handlung | siehe Änderung 3 (Stufe 0: Einheit aufgelöst → `/einheiten/<id>`) |
| `wieder_verfuegbar`                                             | `fahrzeug` / `einheit`                     | `/fahrzeuge?fahrzeug=<id>` / `/einheiten/<id>`                                     | Info                                                                                                 | bleibt                                                            |
| `kopplung_laeuft_ab`                                            | `geraet_kopplung`                          | `/einstellungen/geraete`                                                           | **c**: „Verlängern …“ im Menü einer Zeile, die gesucht werden muss                                   | `/einstellungen/geraete?kopplung=<id>`                            |
| `chat_erwaehnung`                                               | `chat_nachricht`                           | `/chat?kanal=<kanal>` (ohne Zeile `/chat`)                                         | b                                                                                                    | bleibt                                                            |
| `speicher_kontingent`                                           | `einsatz`                                  | `/einstellungen/speicher`                                                          | a: Belegung je Ablage, größte Dateien, „Öffnen“ zur Ablage                                           | geschlossen (LLH-2459)                                            |
| `fuehrung_uebernommen`                                          | `einsatz`                                  | Einsatz (Standardmodul)                                                            | a: das Band „Übernahme bestätigen / Widersprechen“ steht auf jeder Seite des Einsatzes               | bleibt                                                            |
| `fuehrung_ungueltig`                                            | `einsatz`                                  | Einsatz (Standardmodul)                                                            | **c**: der Zusammenhang steht im Paneel „Führung“                                                    | `/einsatzdaten?paneel=fuehrung`                                   |
| `fuehrung_angefragt`                                            | `einsatz`                                  | `/einsatzdaten`                                                                    | **c**: „Übergeben / Ablehnen“ liegt im Paneel „Führung“ weit unten                                   | `/einsatzdaten?paneel=fuehrung`                                   |
| `einsatz_neu`, `einsatz_aufnahme`                               | `einsatz`                                  | Einsatz                                                                            | Info                                                                                                 | bleibt                                                            |
| `aufbewahrung_ohne_frist`                                       | `einsatz`                                  | `/einstellungen/aufbewahrung`                                                      | a: Frist-Paneel oben                                                                                 | bleibt                                                            |
| `adapter_eingriff`, `adapter_gestoert`, `adapter_wieder_ok`     | `adapter`                                  | `/admin/einstellungen/anbindungen/adapter/<id>` (`benachrichtigung::adapter`)      | a                                                                                                    | bleibt                                                            |
| `unwetter`                                                      | –                                          | wird nie gemeldet (erkennt der Browser selbst)                                     | –                                                                                                    | –                                                                 |

## Die sechs Änderungen

### 1. Nachforderung: Karte statt Seite

`text::pfad` hängt für `nachforderung` und die fünf Status-Bezüge `?nachforderung=<id>` an. Die
Seite kann das schon (`NachforderungenPage`, `useQueryParamSelektion('nachforderung')`: wählt die
Stufe, klappt „Abgelehnt“ und „Ältere“ auf, hebt die Karte hervor, sonst Hinweisleiste). Nur Server.

### 2. Führung: zum Paneel

`fuehrung_angefragt` und `fuehrung_ungueltig` springen auf `/einsatzdaten?paneel=fuehrung`. Die
Seite rollt dann zum Paneel und räumt den Parameter (`usePaneelSprung`, schon genutzt vom
`SpiegelBand`). Bei der ungültigen Übernahme gibt es keine Handlung in der App (der Server hat sie
verworfen, die eigene Instanz führt weiter); das Paneel zeigt Verlauf und Bruchstelle, also den
Zusammenhang, den der Alarm meint. Die Einsatzdaten sind nie ausgeblendet (`NICHT_AUSBLENDBAR`),
und beide Arten gehen nur an die Einsatzleitung, die das Paneel sieht und bedient. Nur Server.

Bekannte Grenze: Das Paneel steht nur, solange der Einsatz eine Führungsakte hat
(`einsatz.fuehrung`). Fehlt sie bei einem alten Eintrag des Verlaufs, bleibt der Sprung auf den
Einsatzdaten oben stehen und der Parameter in der Adresse; das bleibt so.

### 3. Dienst zu lang: zur laufenden Schicht

Die Handlung, die „Dienst zu lang“ auflöst, ist die Ablösung der Einheit. Der Server sucht deshalb
die Schicht, die für die Einheit gilt, und springt in dieser Reihenfolge:

0. Einheit aufgelöst → `/einheiten/<id>` (LLH-2482): Die Kräfteübersicht führt eine aufgelöste
   Einheit nicht mehr, und an der Karte ihres Verbands steht sie auch nicht; die Einheitsseite
   zeigt sie mit Verlauf. Dieselbe Stufe 0 gilt für „Rückmeldung überfällig“. Gemeldet werden
   beide nur an nicht aufgelösten Einheiten; die Stufe trifft Eingänge, deren Einheit danach
   aufgelöst wurde;
1. Schicht da und Modul `abloesung` nicht ausgeblendet → `/abloesung?schicht=<schicht>` (Karte
   hervorgehoben, „Ablösung vollziehen“ bzw. „Ablösung planen“ daran);
2. sonst, Modul `kraefteuebersicht` nicht ausgeblendet → `/kraefteuebersicht?einheit=<id>` (der
   Seitenblick zeigt die Dienstdauer mit „zu lang“ und trägt die Statushandlungen der Einheit; so
   springt auch die Alarmzeile);
3. sonst `/einheiten/<id>` wie heute.

> Seit LLH-2559 entfällt Stufe 2: ohne Schicht springt der Hinweis in den Arbeitsplatz der Einheit
> (`/einheiten/<id>`, ADR-0175).

**Welche Schicht gilt** (eigene Festlegung nach dem Gegenlesen): die laufende Schicht der Einheit
selbst (`einsatz_abloesung`, `status = 'laufend'`, je Einheit höchstens eine,
`idx_abloesung_laufend_je_einheit`), sonst die ihres nächsten Vorfahren mit laufender Schicht. Eine
Untereinheit eines Verbands hat nie eine eigene Schicht, sie steht auf der Ablösungsseite an der
Karte des Verbands; den Träger liefert `abloesung::repo::lesen::load_wirksamen_traeger_tx`. Im Pfad
steht dann die Schicht des Trägers.

**Ohne Schichtmodell ist Stufe 2 der Normalfall:** Eine Schicht entsteht beim Eintreffen nur, wenn
Abschnitt oder Einsatz eine Vorgabe haben (`abloesung::repo::beginn`), „Dienst zu lang“ meldet sich
aber überall nach dem Höchstdienst. In Einsätzen ohne Schichten führt jeder dieser Eingänge also in
den Seitenblick. Erwogen und verworfen ist dafür die Ansicht „ohne Schicht“ der Ablösung
(`?ansicht=ohne-schicht`, „Schicht beginnen“ je Einheit): Eine neue Schicht beendet den zu langen
Dienst nicht, und die Ansicht kann die eine Einheit nicht hervorheben.

Die Abfrage liest nur Kennungen, Gliederung und Status der Schicht; ihre Spalten stehen als
Konstante neben der Abfrage und bekommen den Retain-Wächter wie `CHAT_NACHRICHT_SPALTEN`.

### 4. Kopplung läuft ab: „Verlängern …“ direkt

Neuer Auftrag `?kopplung=<id>` an der Geräteliste (`EinsatzGeraete`), gebaut über
`einsatzEinstellungenPfad(einsatz, 'geraete', { kopplung })`, gelesen über
`useQueryParamSelektion('kopplung', …)` (apply-then-clean; `kopplung` kommt in `ZIEL_PARAMETER`):

- Kopplung da, nicht beendet, Person darf koppeln → der Dialog „Verlängern — <Gerät>“ öffnet sich
  (`setVerlaengernFuer`), die Zeile ist hervorgehoben und im Bild.
- Kopplung da, aber beendet oder widerrufen, oder die Person darf nicht koppeln (Spiegel) → nur die
  hervorgehobene Zeile, kein Dialog.
- Kopplung nicht in der Liste → Hinweisleiste „Kopplung #<id> gibt es nicht (mehr)“
  (`DeeplinkHinweis`).
- Ohne Einsatzleitung lädt die Sektion nichts und nennt ihren Grund wie heute; der Parameter wird
  still geräumt. Der Eingang geht ohnehin nur an die Einsatzleitung.

Der bestehende Auftrag `?einheit=` („Gerät koppeln“ vorbelegt) bleibt, wie er ist.

### 5. In die Lage übernommen: zur Zeile der Meldung

Neuer Sprung `?meldung=<id>` an den Lagemeldungen, gebaut über
`lagemeldungenPfad(einsatz, { meldung })`, gelesen über `useQueryParamSelektion('meldung', …)`
(`meldung` steht schon in `ZIEL_PARAMETER`; die Seite trägt keinen Filter dieses Namens). Die
Kennung ist die der Meldung, weil der Bezug `lage_uebernahme` sie trägt und die Zeile sie als
`meldung_id` führt:

- Zeile da → zur Zeile rollen und sie hervorheben. „Als gesehen markieren“ steht an ihr, solange
  sie neu ist. Die Liste hat keine Seiten und kein Fenster; `Zeitachseneintrag` reicht `id`,
  `data-*` und `className` durch, eine fertige Hervorhebung hat er nicht.
- Filter (Ort, Herkunft, Suche, Zeitraum) stehen nur in der Adresse, und der Sprung des Servers
  trägt allein `?meldung=`: nach „Öffnen“ verbirgt also kein Filter die Zeile. Nur eine von Hand
  gebaute Adresse kann beides tragen; dann setzt der Sprung die Filter zurück, die die Zeile
  verbergen (wie die Meldungen den Richtungsfilter).
- Zeile nicht da (Übernahme zurückgenommen) → Hinweisleiste „Lagemeldung #<id> gibt es nicht
  (mehr)“.

### 6. Rückfall im Frontend folgt dem Server

`ersatzPfad` (`frontend/src/alarm/benachrichtigungKatalog.ts`) greift nur, wenn der Text nicht zu
holen war. Er baut künftig je Bezug denselben Pfad wie der Server, soweit Art, Bezug und Kennung
des Ereignisses reichen:

| Bezug / Art                                   | heute                       | neu                                                    |
| --------------------------------------------- | --------------------------- | ------------------------------------------------------ |
| `auftrag`                                     | `/auftraege`                | `auftraegePfad(e, { auftrag })`                        |
| `befehl`                                      | `/auftraege?reiter=befehle` | `befehlDetailPfad`                                     |
| `lagebericht`                                 | `/lageberichte`             | `lageberichtDetailPfad`                                |
| `gefahrengebiet`                              | `/lagekarte`                | `lagekartePfad(e, { gefahrengebiet })`                 |
| `person`                                      | `/personen`                 | `personDetailPfad`                                     |
| `einheit` (außer Rückmeldung, Dienst zu lang) | `/einheiten`                | `einheitDetailPfad`                                    |
| `fahrzeug`                                    | `/fahrzeuge`                | `fahrzeugePfad(e, { fahrzeug })`                       |
| `nachforderung*`                              | `/nachforderungen`          | `nachforderungenPfad(e, { nachforderung })`            |
| `lage_uebernahme`                             | `/lagemeldungen`            | `lagemeldungenPfad(e, { meldung })`                    |
| `geraet_kopplung`                             | `/einstellungen/geraete`    | `einsatzEinstellungenPfad(e, 'geraete', { kopplung })` |
| `fuehrung_angefragt`, `fuehrung_ungueltig`    | Einsatz                     | `einsatzdatenPfad(e, { paneel: 'fuehrung' })`          |
| `dienst_zu_lang`                              | `/einheiten`                | `kraefteuebersichtPfad(e, { einheit })`                |

Drei Abweichungen bleiben, weil dem Ereignis die Kennung fehlt: `auftrag_empfaenger` (Auftrag
unbekannt → `/auftraege`), `chat_nachricht` (Kanal unbekannt → `/chat`) und `dienst_zu_lang` (Schicht
unbekannt → Seitenblick, Stufe 2 des Servers). Ausgeblendete Module prüft der Rückfall nicht (siehe
Ansätze).

## Ausgeblendete Module

Zwei Sprünge verlassen das Modul ihres Bezugs: „Rückmeldung überfällig“ (Bezug `einheiten`, Ziel
`kraefteuebersicht`) und „Dienst zu lang“ (Bezug `einheiten`, Ziel `abloesung`, dann
`kraefteuebersicht`). Für beide prüft der Server `load_ausgeblendete_module` und nimmt das nächste
Ziel der Reihe; die Einzelfunktion `rueckmeldung_pfad` aus LLH-2274 geht in einem gemeinsamen Helfer
auf, der die ausgeblendeten Module je Aufruf einmal lädt. Alle anderen Sprünge bleiben im Modul des
Bezugs oder zielen auf Einsatzdaten bzw. Einstellungen, die nicht ausblendbar sind.

Bei „Dienst zu lang“ hängt schon der Empfängerkreis an der Ablösung (`ModulLeser("abloesung")`). Ist
sie beim Melden ausgeblendet, erreicht der Eingang nur System-Admins der Org; die Stufen 2 und 3
„wegen ausgeblendet“ treffen also Admins und Eingänge von vor dem Ausblenden. Der häufige Grund für
Stufe 2 ist die fehlende Schicht.

Nicht geprüft wird wie in LLH-2274 der Zugriff der einzelnen Person auf das Zielmodul (Freigabe je
Rolle): `text::bilden_*` kennt die lesende Person nicht. Fehlt er, landet sie in der Modul-Sperre
des Rahmens, die den Grund nennt.

## Bewusst belassen

- **Keine ablösende Einheit geplant:** Sprung auf die hervorgehobene Schicht; „Ablösung planen“
  liegt im Menü der Karte (Entscheidung 6 der Scope-Map).
- **Viel Speicher belegt:** Sprung in die Sektion „Speicher“ der Einsatz-Einstellungen
  (LLH-2459): Belegung je Ablage, die größten Dateien und je Ablage der Weg zum Aufräumen. Bis
  dahin sprang der Hinweis in den Einsatz, weil die App die Belegung nirgends zeigte.
- **Sammel-Sprung des Eingangsbands** bei mehreren Eingängen desselben Ziels: bleibt auf der
  Modulseite. Er ist ein eigenes Bedienelement mit eigenen Zielen und Knopftexten und überschneidet
  sich mit der Alarmzeile (LLH-2428) und den Bändern (LLH-2433); ihn schärft LLH-2462. Der
  einzelne Eingang im Band, in der Alarmzone und im Verlauf springt geschärft.
- **Rückfall im Service Worker** (`alarm-sw.js`, wenn der Text nicht zu holen ist): Einsatz bzw.
  Anbindungen; er hat keinen Zugriff auf die Builder.

## Ansätze

- **A: Server bildet den Pfad, Seiten bekommen fehlende Zielparameter (gewählt).** Der Pfad bleibt
  an der einen Stelle, die alle Kanäle lesen; neu sind zwei Parameter (`?kopplung=`, `?meldung=` an
  den Lagemeldungen) nach dem Deeplink-Muster. Freigegeben am 04.12.2026 mit allen neun
  Entscheidungen der Scope-Map.
- **B: Der Client bildet den Pfad aus Art und Bezug, der Server liefert nur Text.** Der Client
  kennt Modulsperren und Rechte der Person genauer. Verworfen: Service Worker und iOS-Push haben
  keinen Katalog, drei Arten brauchen Wissen des Servers (Auftrag der Empfängerzeile, Kanal der
  Nachricht, Schicht der Einheit), und es entstünden zwei Wahrheiten.
- **C: Eigene Bezugstypen je Ziel** (wie im Entwurf zu LLH-2274 für `einheit_rueckmeldung` erwogen).
  Verworfen: ein Bezugstyp je Sprungziel zieht Wire-Enum, Hub-Zuordnung (`hinweis::bezug_tabelle`)
  und Client-Katalog nach und ändert nichts an Eingängen, die schon da sind. LLH-2274 hat am Ende
  ebenfalls nach Art und Bezug entschieden.

Für die Einzelpunkte verworfen (Entscheidungen der Scope-Map):

- „Dienst zu lang“ immer in den Seitenblick: zeigt den Befund, bietet aber keine Handlung.
- „Kopplung läuft ab“ nur mit hervorgehobener Zeile: ein Klick ins Menü mehr; die Regel nennt das
  vorbelegte Formular ausdrücklich als Ziel.
- „In die Lage übernommen“ belassen: „Alle als gesehen markieren“ steht zwar oben, nimmt aber auch
  Zeilen mit, die niemand gelesen hat.
- „Keine ablösende Einheit geplant“ mit direkt geöffnetem Planen-Dialog: der Sprung trifft die
  Karte, das Menü liegt an ihr.
- Rückfall mit Modulprüfung im Client (`useSprungSperre` am Aufrufer): verworfen, der Rückfall ist
  der Ausnahmefall ohne Netz oder mit Serverfehler; die Modul-Sperre des Rahmens fängt den Rest.

## Tests

Je Abweichung der Tabelle ein Test, der den Pfad am gelesenen Eingang prüft (nicht nur an
`text::pfad`):

| Änderung                 | Test                                                                                                                                                                                                                                                                                                  |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nachforderung Status     | bestehende Asserts in `tests/benachrichtigung_nachforderung.rs` (`nachforderung_eingetroffen_…`, `absetzen_meldet_s4`) und `src/benachrichtigung/tests.rs` (`nachforderung_titel_…`) auf `?nachforderung=`                                                                                            |
| Nachforderung überfällig | neuer Assert am Test der Überfälligkeit (`tests/benachrichtigung_stille_grenzen.rs` oder dort, wo sie heute gemeldet wird)                                                                                                                                                                            |
| Lage-Übernahme           | `tests/benachrichtigung_meldung.rs`, `uebernahme_in_die_lage_erreicht_s2_und_einsatzleitung` auf `?meldung=`                                                                                                                                                                                          |
| Kopplung                 | `tests/benachrichtigung_stille_grenzen.rs`, `kopplung_laeuft_ab_einmal_je_ablaufzeit` auf `?kopplung=`                                                                                                                                                                                                |
| Führung angefragt        | `tests/instanz_vor_ort.rs`, `eine_neue_anfrage_nach_der_ablehnung_…` auf `?paneel=fuehrung`                                                                                                                                                                                                           |
| Ungültige Übernahme      | neuer Assert an einem Test, der den Alarm auslöst (`tests/instanz_fuehrung.rs` oder `instanz_vor_ort.rs`)                                                                                                                                                                                             |
| Dienst zu lang           | neu: mit laufender Schicht → Ablösung; Untereinheit eines Verbands mit Schicht → Schicht des Verbands; ohne Schicht → Seitenblick; Ablösung ausgeblendet → Seitenblick; beide ausgeblendet → Einheit (Modul ausblenden wie in `tests/benachrichtigung_rueckmeldung.rs` über `einsatz_modul_override`) |
| Rückmeldung              | bestehende zwei Tests bleiben grün (gemeinsamer Helfer)                                                                                                                                                                                                                                               |
| `text::pfad`             | `pfade_folgen_den_deeplinks` nennt die neuen Formen ausdrücklich; Retain-Wächter für die Spalten der Schicht-Abfrage                                                                                                                                                                                  |
| `ersatzPfad`             | Vitest: eine erschöpfende Tabelle `Record<BenachrichtigungBezugTyp, string>` plus die Art-Sonderfälle; der bestehende Fall „Auftrag → `/auftraege`“ wird zu `?auftrag=`                                                                                                                               |
| Builder                  | `deeplinks.test.ts` für `lagemeldungenPfad({ meldung })` und `einsatzEinstellungenPfad(…, { kopplung })`                                                                                                                                                                                              |
| Geräteliste              | Vitest: `?kopplung=` öffnet „Verlängern“ für das Gerät; beendete Kopplung ohne Dialog; unbekannte Kennung zeigt die Hinweisleiste; Parameter geräumt                                                                                                                                                  |
| Lagemeldungen            | Vitest: `?meldung=` hebt die Zeile hervor; mit verbergendem Filter in derselben Adresse (`?meldung=3&ort=mit`) setzt der Sprung ihn zurück; unbekannte Kennung zeigt die Hinweisleiste                                                                                                                |

Kein neuer e2e-Fall: die Pfade hält der Server-Test am gelesenen Eingang fest, die Seiten ihre
Vitest-Fälle; die Form der Parameter sichert `pfade_folgen_den_deeplinks` gegen die Builder.

## Mitänderungen

- **Neue ADR** (`docs/architektur/entscheidungen/`, Mitänderungsregel der Architekturdoku für eine
  Entscheidung auf Route `entwurf`): „Das Sprungziel eines Hinweises bildet der Server beim Lesen“.
  `gilt_fuer`: `src/benachrichtigung/text.rs`, `src/benachrichtigung/adapter.rs`,
  `frontend/src/alarm/benachrichtigungKatalog.ts`. Regeln: Den Pfad eines Eingangs bildet nur
  `benachrichtigung::text` bzw. `benachrichtigung::adapter`; er entspricht einem Builder aus
  `routing/deeplinks.ts` und folgt „Ein Hinweis trägt seinen Ausweg“; ein Sprung über das Modul des
  Bezugs hinaus prüft ausgeblendete Module und hat ein Ziel im Modul des Bezugs als letzte Stufe;
  der Rückfall im Client folgt dem Server, soweit die Kennung reicht; kein Bezugstyp nur für ein
  Sprungziel. Herleitung: dieses Dokument. Nummer und Prüfblock nach `docs/architektur/AGENTS.md`.
- `src/AGENTS.md`, „Benachrichtigungen“: am Satz „ein neuer Bezug [braucht] sein Modul und seinen
  Pfad“ ein Verweis auf die ADR und die Tabelle in diesem Dokument (die Regel steht einmal, in der
  ADR).
- `frontend/AGENTS.md`, „Deeplink-Muster“: `?kopplung=` (Auftrag an der Geräteliste) und `?meldung=`
  an den Lagemeldungen in der Liste der Parameter.
- `docs/superpowers/specs/2026-12-03-n46a8sqr-hinweis-mit-ausweg-design.md`: an F2 ein Verweis auf
  dieses Dokument.
- Anwenderdoku (Mitänderungsregel, Punkt 1), je ein Satz zum Sprung: `geraete-koppeln.md`
  („Kopplung läuft ab“), `nachforderung.md` („Nachforderung überfällig“), `meldungen.md` und
  `lagemeldungen.md` („In die Lage übernommen“), `abloesung.md` und `meldebild.md` („Dienst zu
  lang“: mit Schicht zur Schicht, sonst in den Seitenblick), `instanzkopplung.md` („Ungültige
  Übernahme der Führung“). Bilder nur neu, wenn die
  Bilder-Spec eines Kapitels eine geänderte Ansicht zeigt (die Hervorhebung erscheint nur nach
  einem Sprung).

## Umfang dieses PRs

- Server: `src/benachrichtigung/text.rs` (Pfade, Helfer für ausgeblendete Module, Schicht-Abfrage),
  Tests wie oben.
- Frontend: `routing/deeplinks.ts`, `routing/rollGedaechtnis.ts`, `alarm/benachrichtigungKatalog.ts`,
  `pages/einstellungen/EinsatzGeraete.tsx`, `pages/LagemeldungenPage.tsx`, Tests wie oben.
- ADR, Regeln und Doku wie unter „Mitänderungen“.
- Keine Migration, kein neuer Wire-Typ, keine neue Route der API.

## Dem Bauenden überlassen

- Name und Schnitt des Helfers für ausgeblendete Module in `text.rs`.
- Wie Geräteliste und Lagemeldungen hervorheben und ins Bild rollen: nach dem Baustein, den die
  Nachbarseiten nutzen (Spec `deeplink-hervorhebung`; Vorbilder `ErinnerungenPage`, `AbloesungPage`).
- Wortlaut der Sache in der Hinweisleiste („Kopplung“ oder „Gerät“), passend zur Sprache der Seite.
- An welchem bestehenden Test der Assert für „Ungültige Übernahme“ und „Nachforderung überfällig“
  hängt.
