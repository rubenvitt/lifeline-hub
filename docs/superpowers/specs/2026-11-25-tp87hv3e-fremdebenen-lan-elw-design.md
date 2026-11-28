# LAN-Ziele für Fremdebenen auf vom Hub verwalteten Instanzen — Design

Zunder: https://zunder.rubeen.dev/#/aufgabe/tp87hv3eczgmuhz656kl3w10 (LLH-2131)
Stand: 25.11.2026, Lösungsweg am Checkpoint abgestimmt.

## Absicht

Ein gekoppelter ELW hat oft einen eigenen GIS- oder Drohnen-Server im Einsatz-LAN. Eine Fremdebene
aus URL soll ihn abrufen können. Heute geht das nicht: Der Org-Schalter `fremdebenen_lan_erlaubt`
(LLH-2099, Migration `0379_org_fremdebenen_lan.sql`) liegt in `org_einstellungen`, und deren Zeile
ist auf einer Instanz, der ein Hub die Org-Einstellungen liefert, komplett schreibgeschützt
(Trigger `org_einstellungen_schutz_u`, `0306_stammdaten_verteilung.sql`). Verteilt wird die Spalte
nicht, sie steht also auf dem ELW fest auf 0.

Abgerufen wird eine URL-Ebene nur auf der führenden Seite (`karte_fremdebene::abruf`), am ELW also
im LAN des ELW.

## Ziele

- Ein Admin kann den Schalter auf jeder Instanz setzen, auch auf einer, deren Org-Einstellungen
  vom Hub kommen.
- Der Schalter gilt nur für die Instanz, auf der er gesetzt ist, und wird nie verteilt.
- Jeder Wechsel steht in der Admin-Spur (`fremdebenen_lan_erlaubt` / `…_entzogen`, wie heute).
- Der Schreibschutz für alles, was der Hub liefert, bleibt hart in der Datenbank.

## Nicht-Ziele

- Keine weiteren lokalen Org-Einstellungen; der Mechanismus wird nicht verallgemeinert, bis eine
  zweite Spalte ihn braucht.
- Keine Änderung an Abruf, `check_url` oder der Lese-Funktion `is_fremdebenen_lan_erlaubt`.

## Anti-Ziele

- Ein Hub-Admin darf mit seinem Schalter nie das Netz eines ELW öffnen.
- Ein lokaler Schreibweg darf keine verteilte Spalte am Schutz vorbei ändern.

## Ansätze

1. **Lokal je Instanz (gewählt).** Die Spalte bleibt in `org_einstellungen`, wird nicht verteilt,
   und der Schutz-Trigger bricht nur ab, wenn sich eine verteilte Spalte ändert. Passt zur Lage:
   das LAN des ELW ist ein anderes Netz als das des Hubs; die LAN-Ausnahmen an Adaptern und
   Webhooks gelten ebenso nur für die eigene Instanz.
2. **Über die Hub-Verteilung.** Eine Spalte mehr in `art.rs`. Verworfen: Der Hub-Admin entschiede
   über das Netz jedes ELW, und wer dem Hub-LAN traut, öffnete alle ELW-Netze mit.
3. **Eigene Tabelle für lokale Org-Einstellungen.** Verworfen: Die Spalte hat einen CHECK und lässt
   sich in SQLite nicht ohne Neubau von `org_einstellungen` entfernen; ein Neubau dieser Tabelle
   trägt die Trigger der Verteilung mit und ist für eine Spalte unverhältnismäßig.

## Entscheidungen (abgestimmt)

### 1. Schreibweg

- Neue Route `PUT /api/org-settings/foreign-layers/lan` (Glossar: `foreign-layers`, `lan`),
  `AdminUser`, Body `{ "allowed": bool }` (neuer Typ, englische Wire-Felder), Antwort die
  Org-Einstellungen wie bei `GET /api/org-settings`.
- Sie schreibt nur `fremdebenen_lan_erlaubt`, `geaendert_at`, `geaendert_von`, als UPSERT auf
  `org_id` in einer `BEGIN IMMEDIATE`-Transaktion, die den alten Wert liest (wie heute in
  `speichern`). Fehlt die Zeile, entsteht sie mit Standardwerten.
- Wechselt der Wert, schreibt sie den Admin-Eintrag (`Ziel::Org("fremdebenen_lan")`); der Code
  zieht aus `routes::org_einstellungen::setzen` hierher um.
- Das Feld `fremdebenen_lan_erlaubt` fällt aus dem Request des allgemeinen PUT, und `speichern`
  lässt die Spalte im UPSERT unberührt. Es gibt genau einen Schreibweg für den Schalter. Der
  Response-Typ behält das Feld (Lesen bleibt gleich).

### 2. Schutz-Trigger

Neue Migration (Nummer nach `migrations/AGENTS.md`): `org_einstellungen_schutz_u` wird neu
angelegt mit zusätzlicher Bedingung, dass mindestens eine **verteilte** Spalte sich ändert
(`OLD.x IS NOT NEW.x OR …` über genau die Spalten von `art.rs` für `OrgEinstellungen`).
Lokale Spalten (`fremdebenen_lan_erlaubt`, `ortung_bestaetigt_von`, `geaendert_at`,
`geaendert_von`) passieren. `schutz_d` und die Log-Trigger bleiben. Ein Log-Eintrag nach einer
rein lokalen Änderung liefert schlimmstenfalls eine unveränderte Zeile weiter; das ist harmlos.

### 3. Wächter

- In `art.rs` eine Konstante der lokalen Spalten von `org_einstellungen`. Test: jede Spalte der
  Tabelle (`pragma_table_info`) ist genau eins von `org_id`, verteilt oder lokal; und der
  Trigger-Text von `org_einstellungen_schutz_u` nennt jede verteilte Spalte als `OLD.<s> IS NOT
  NEW.<s>`. Eine neue Spalte ohne Einordnung oder ein verteilter Wert ohne Schutz fällt so auf.
- Integrationstest: Org-Einstellungen vom Hub übernommen → allgemeiner PUT gibt 409, die neue
  Route setzt den Schalter, Admin-Spur trägt ihn, eine erneute Übernahme vom Hub lässt ihn stehen,
  ein direkter `UPDATE` einer verteilten Spalte bricht weiter mit `stammdaten_vom_hub` ab.
- Test: der allgemeine PUT ändert den Schalter nicht mehr.

### 4. Regel

ADR-0102, Regel „Ziele im LAN sind nur mit dem Org-Schalter erreichbar, den Admins setzen“
ergänzt: „Der Schalter gilt je Instanz und wird nie verteilt.“ Dazu eine Prüfzeile im
ADR-Block, falls sie sich als `verbiete`/`verlange` fassen lässt (etwa: `fremdebenen_lan_erlaubt`
nicht in `src/instanz/stammdaten/art.rs` außerhalb der Lokal-Liste); sonst trägt es der Test.

### 5. Oberfläche

`AnzeigeEinstellungen` behält eine Speichern-Leiste für die ganze Seite (`frontend/AGENTS.md`,
„Formularseiten“, LFH-979; Entscheidung Ruben 28.11.2026, Variante a). Der Schalter
„Fremdebenen“ ist für Admins auch bei `vomHub` bedienbar, die übrigen Felder bleiben dann
gesperrt. „Speichern“ schickt den allgemeinen PUT (entfällt bei `vomHub`) und, nur wenn der
Schalter geändert wurde, den eigenen Weg. Der Seitenhinweis lautet bei `vomHub` „Wird am Hub
gepflegt · außer Fremdebenen“ statt „Nur Ansicht“. Hilfetext am Feld ergänzt um „Gilt nur für
diese Instanz.“ Anwenderdoku
`docs/anwender/kapitel/verwaltung.md`, Abschnitt „Fremdebenen im eigenen Netz“, entsprechend.

## Dem Umsetzer überlassen

- Name des Request-Typs und der Handler-Funktion (nach `AGENTS.md`, Bezeichner-Sprache).
- Ob der Typ-Codegen (`scripts/check-typ-codegen.sh`) einen neuen Request-Typ ausgibt; die
  generierten Dateien gehen mit.
