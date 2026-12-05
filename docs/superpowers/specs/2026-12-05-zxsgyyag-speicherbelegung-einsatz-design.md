# Speicherbelegung des Einsatzes zeigen (LLH-2459)

Zunder: https://zunder.rubeen.dev/#/aufgabe/zxsgyyagb5jxm7mdcj4rmt2e
Route `entwurf` (E1 Ort und Handlung, E3 Backend und Frontend). Lösungsweg abgestimmt am
05.12.2026 (alle vier Punkte nach Empfehlung).

## Absicht

Der Eingang „Viel Speicher belegt“ (`speicher_kontingent`, LLH-2188) hat keinen Ausweg: „Öffnen“
springt in den Einsatz, die App zeigt die Belegung nirgends. Regel „Ein Hinweis trägt seinen
Ausweg“ (`frontend/AGENTS.md`, LLH-2274). Die Einsatzleitung, die den Hinweis bekommt, soll sehen,
wie viel belegt ist, wo die großen Dateien liegen und wo sie Platz freimachen kann, und dorthin
springen.

## Befund, der den Entwurf trägt

Die Belegung (`speicher::einsatz_belegt`) summiert `anhang.groesse`,
`karte_hintergrundbild.groesse`, `length(uhs_plan.daten)`, `length(karte_fremdebene_daten.geojson)`
und `length(karte_fremdebene_stand.geojson)`. Entfernen gibt dabei meist **keinen** Platz frei:

| Ablage | Entfernen | Bytes frei? |
| --- | --- | --- |
| Dokumente (`einsatz_dokument`) | Dokumente-Seite | nein, weich (`geloescht_at`) |
| Personen, Schäden, Tiere, UHS-Dateien (`einsatz_*_anhang`, `uhs_anhang`) | Detailseite, „Dateien“ | nein, weich |
| Chat (`chat_nachricht_anhang`) | Nachricht löschen | nein, Nachricht wird Tombstone |
| ETB (`etb_eintrag_anhang`) | gar nicht | nein, unveränderlich |
| Anlagen von Lagebericht/Befehl | Detailseite, nur im Entwurf | ja |
| Kartenhintergründe | Lagekarte | ja |
| Fremdebenen (aktuelle Daten) | Lagekarte | ja |
| UHS-Pläne | UHS-Detail, Grundriss | ja |
| Lagestände der Fremdebenen | Lage-Snapshots löschen (nur Einsatzleitung) | ja, wenn kein Snapshot mehr verweist |

Weich Entferntes bleibt bis zur Schwärzung (Aufbewahrung) gespeichert. Unzugeordnete Uploads
räumt der Sweep nach 24 h (`anhang::repo::sweep_verwaiste`).

## Ziele

- Eine Stelle zeigt die Belegung des Einsatzes: belegt, Hinweisgrenze, Aufteilung nach Ablage,
  die größten Dateien.
- Jede Zeile sagt ehrlich, ob Entfernen dort Platz freigibt, und springt an den Ort, wo entfernt
  wird.
- „Öffnen“ an „Viel Speicher belegt“ landet dort (Server und Frontend-Rückfall), die Tabelle
  Art → Ziel in `2026-12-04-xjpeoeza-alarmzone-sprungziele-design.md` ist nachgezogen.

## Nicht-Ziele und Anti-Ziele

- **Keine neue Löschlogik.** Die Sektion löscht nichts selbst; Löschregeln, Rechte und
  ETB-Nachweis bleiben an ihrem Ort (Entscheidung 2: Wegweiser).
- **Kein „endgültig löschen“** für weich Entferntes; Revisionssicherheit bleibt unangetastet.
- Die Hinweisgrenze bleibt eine Startoption; sie wird hier nur angezeigt, nicht eingestellt.
- Die Zählung von `einsatz_belegt` ändert sich nicht (Entscheidung 3: weich Entferntes zählt
  weiter).
- **Anti-Ziel:** eine Seite, die zum Aufräumen einlädt und deren Zahl danach nicht sinkt, ohne
  dass sie das vorher sagt.

## Ansätze

1. **Sektion „Speicher“ in den Einsatz-Einstellungen, als Wegweiser** — gewählt. Der Hinweis geht
   an die Einsatzleitung; die Aufbewahrung, das verwandte Thema, liegt in derselben Seite. Keine
   doppelten Löschregeln.
2. Belegung auf der Dokumente-Seite. Verworfen: deckt eine von zwölf Ablagen ab; Kartenbilder,
   Fremdebenen und Chat lägen fachfremd dort.
3. Wegweiser plus Löschen direkt in der Sektion für die hart löschbaren Dinge. Verworfen: dieselben
   Löschregeln (Rechte, Entwurfsstatus, ETB-Nachweis) an zwei Stellen.
4. Neues „endgültig löschen“ für weich Entferntes. Verworfen: umgeht Revisionssicherheit und
   Schwärzung.

## Entscheidungen des Menschen (05.12.2026)

1. Ort: Einstellungen › Speicher.
2. Handlung: Wegweiser (Sprung je Ablage und je Datei).
3. Weich Entferntes zählt weiter und steht als eigene Zeile mit Erklärung.
4. Dateinamen in der Liste der größten Dateien nur, wo man das Modul lesen darf; sonst nur
   Ablage, Größe, Datum.
5. Am Spiegel: lokale Zahlen mit Hinweis auf die führende Instanz (Freigabe des Entwurfs,
   05.12.2026, samt meiner Grenzfall-Entscheidungen).

## Bediensicht

Route `/einsaetze/{id}/einstellungen/speicher`. Der Tab „Speicher“ steht **vor „Anzeige“**: die
erste Sektion bleibt Redirect-Ziel (`EINSTELLUNGEN_SEKTIONEN`), die gerätebezogene „Anzeige“
bleibt zuletzt.

```
Speicher
  Belegt 2,3 GiB · Hinweis ab 2,0 GiB           [██████████████▌    ] über der Grenze
  Dateien liegen auf dem Server dieses Einsatzes. Entfernen gibt nur dort Platz frei,
  wo es dabeisteht.

  Ablage                 Größe     Dateien   Entfernen                      
  Dokumente              820 MiB   41        bleibt gespeichert             [Öffnen]
  Kartenhintergründe     610 MiB    3        gibt Platz frei                [Öffnen]
  ETB                    300 MiB   17        nicht möglich                  [Öffnen]
  …
  Entfernt, noch gespeichert  410 MiB  12    bleibt bis zur Schwärzung      –
  Noch nicht zugeordnet   12 MiB    2        wird nach 24 h verworfen        –

  Größte Dateien
  lageplan-gesamt.tif    Kartenhintergründe   380 MiB   05.12. 14:02      [Öffnen]
  Datei an einer Person  Personen             120 MiB   05.12. 13:10      [Öffnen]  (ohne Leserecht: kein Name, kein Sprung)
  …
```

- Zeilen mit 0 Bytes entfallen; ist alles leer, ein Leerzustand „Noch keine Dateien“.
- „Öffnen“ je Ablage springt zur Modulseite, je Datei zum Besitzer (Dokument, Person, Schaden,
  Tier, UHS mit Bereich „Dateien“, ETB-Eintrag, Lagebericht, Befehl, Lagekarte, Chat). Ohne
  Leserecht am Modul kein Knopf (die Ablagezeile bleibt mit Zahlen).
- Die Sektion ist lesend: jede Rolle mit Lesezugriff am Einsatz sieht sie; Löschen entscheidet
  das Zielmodul. Abgeschlossener Einsatz: Zahlen bleiben, der Hinweis „abgeschlossen“ des Layouts
  genügt.
- Wortlaut „Entfernen“-Spalte je Ablage fest im Frontend (eine Tabelle, getestet).

## Server

- **Route** `GET /api/incidents/{id}/storage` (Glossar: `storage`), Extractor
  `EinsatzLesezugriff` ohne Modul (ADR-0005), Eintrag in `PFAD_KEY` als modul-los.
- **Antwort** (neuer Typ, englische Wire-Felder, ADR-0006 für die Ablage als `wire_enum!`):

  ```
  IncidentStorage {
    used_bytes: i64,              // == speicher::einsatz_belegt
    notice_threshold_bytes: Option<i64>,  // state.speicher.einsatz_hinweis_ab; am Spiegel None
    mirror_of: Option<String>,    // Name der führenden Instanz, nur am Spiegel
    areas: [ { area: StorageArea, bytes: i64, files: i64 } ],
    largest_files: [ { area: StorageArea, name: Option<String>, bytes: i64,
                       created_at: Option<String>, owner_id: Option<i64> } ]  // höchstens 10
  }
  StorageArea = documents | chat | etb | persons | damages | animals | uhs_files | uhs_plans
              | report_attachments | order_attachments | map_backgrounds | foreign_layers
              | layer_snapshots | removed | unassigned
  ```

- **Aufteilung ohne Lücke und ohne Doppelzählung:** Jede `anhang`-Zeile des Einsatzes fällt in
  genau eine Ablage: lebender Modul-Linker (höchstens einer, `anhang_id UNIQUE`) → dessen Ablage;
  sonst lebende Chat-Nachricht → `chat`; sonst irgendein Linker (weich entfernt oder Tombstone)
  → `removed`; sonst → `unassigned`. Die übrigen Tabellen sind je eine Ablage. Invariante, als
  Test: Summe der `areas` = `used_bytes` = `einsatz_belegt`.
- `layer_snapshots` = Bytes in `karte_fremdebene_stand`; `foreign_layers` = `_daten`.
- **Grenzfälle der Aufteilung** (meine Entscheidung, aus der Gegenlese): Eine Datei, die die
  Schwärzung zur Entfernung vorgesehen hat (`zur_entfernung_vorgesehen_sql`), zählt zu `removed`;
  das Modul zeigt sie nicht mehr, ein Sprung liefe ins Leere. Dateien und UHS-Pläne eines
  stornierten Besitzers (Person, Tier, Schaden, UHS) bleiben in ihrer Ablage; das Entfernen dort
  lehnt der Server mit 409 ab, der Wortlaut der Ablage nennt das („gibt Platz frei, außer bei
  stornierten Einträgen“), die Liste der größten Dateien zeigt sie ohne Sprung.
- **Dateinamen und Sprungziel** (Entscheidung 4): `name` und `owner_id` nur, wenn
  `EinsatzKontext::darf_modul` für das Modul der Ablage `true` ist (Dokumente `dokumente`, ETB
  `etb`, Personen `personen`, Schäden `schaeden`, Tiere `tiere`, UHS-Dateien und -Pläne
  `unfallhilfsstellen`, Lagebericht-Anlagen `lageberichte`, Befehl-Anlagen `auftraege`,
  Kartenhintergründe und Fremdebenen `lagekarte`). **Chat-Dateien nie mit Namen** (Kanäle haben
  eigene Mitgliedschaft; meine Entscheidung), Sprung nur in den Chat. `removed`, `unassigned`
  und `layer_snapshots` erscheinen nicht in `largest_files` (kein Ort zum Handeln).
- **Kein BLOB laden** (wie `einsatz_belegt`): Größen aus `groesse` bzw. `length()`.
- Typ-Codegen nachziehen (`scripts/check-typ-codegen.sh`).

## Gespiegelter Einsatz (Entscheidung 5)

Hinweise eines geführten Einsatzes reisen zum Hub (LLH-1495) und werden dort auf den Spiegel
abgebildet; „Öffnen“ landet also oft auf dem Spiegel. Dort zählt `einsatz_belegt` die Kopien des
Hubs (Lagestände kommen auf Abruf, laufende Übertragungen liegen in `spiegel_anhang`), die
Hinweisgrenze wäre die des Hubs, und alle Module sind schreibgeschützt.

**Entschieden (05.12.2026, Variante a):** Am Spiegel zeigt die Sektion die Zahlen dieser Instanz unter einem Hinweis „Diesen
Einsatz führt `<Instanz>`. Die Speicherwarnung gilt für den Server dort; aufräumen lässt sich nur
dort. Die Zahlen unten sind die Kopie auf diesem Server.“ Ohne Hinweisgrenze und ohne Balken, die
Spalte „Entfernen“ entfällt; die Sprünge bleiben als Lesewege. Die Antwort trägt dafür
`mirror_of: Option<String>` (Name der führenden Instanz) und `notice_threshold_bytes` als
`Option`. Alternativen: (b) die Zahlen des führenden Servers über die Kopplung mitliefern
(Paketänderung, deutlich größer); (c) am Spiegel nur den Hinweis ohne Zahlen.

## Sprungziel

- `src/benachrichtigung/text.rs`: `SpeicherKontingent` → `/einsaetze/{id}/einstellungen/speicher`,
  im selben Zweig wie `AufbewahrungOhneFrist` (Art-abhängig, nicht über `pfad()`).
- `frontend/src/alarm/benachrichtigungKatalog.ts`, `ersatzPfad`: `speicher_kontingent` →
  `einsatzEinstellungenPfad(einsatz, 'speicher')`.
- Tabelle Art → Ziel in `2026-12-04-xjpeoeza-alarmzone-sprungziele-design.md`: Zeile
  `speicher_kontingent` auf die Sektion „Speicher“, Lücke geschlossen (LLH-2459).
- Tests: Server-Pfad des Texts, Frontend-Rückfall.

## Frontend

- `EinstellungenSektion` um `'speicher'`, Eintrag in `EINSTELLUNGEN_SEKTIONEN` vor `anzeige`,
  Route in `App.tsx`, `deeplinks.test.ts` (gepinnte Liste).
- `pages/einstellungen/EinsatzSpeicher.tsx` mit Test; Größen über `karten/formatGroesse`,
  Zeiten über `anzeige/` (ADR-0012), Query-Key über `api/queryKeys` (`frontend/AGENTS.md`).
- Sprungziele je Ablage über die vorhandenen Deeplink-Funktionen; wo eine einzelne Datei noch
  nicht adressierbar ist (Dokumente, ETB-Eintrag), bekommt die Funktion einen Parameter nach dem
  Muster der übrigen (`useLinkAuftrag`).
- „Öffnen“ je Ablage zeigt das Frontend nach seiner Modulsicht (`modulRegistry`, Sichtbarkeit des
  Moduls); der Server entscheidet nur über Namen und Sprung je Datei.
- Hilfekapitel `docs/anwender/kapitel/einsatz-einstellungen.md` um einen Absatz „Speicher“
  (Mitänderungsregel in `docs/anwender/AGENTS.md`).

## Dem Bauenden überlassen

- Genaue Balkenform und Farbe (Gestaltungssprache in `frontend/AGENTS.md`).
- Ob die Sektion einen Live-Abgleich braucht: nein, Abruf beim Öffnen genügt.
- SQL-Form der Aufteilung (eine Abfrage oder je Ablage eine).
