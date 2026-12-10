# Versand-Anbindung zeigt die letzte Übergabe (LLH-2160) — Design

Zunder: https://zunder.rubeen.dev/#/aufgabe/w9bbx2zw9xnn2gefduib09fz · Größe: kleine Änderung
(kurzes Design-Doc) · Route `entwurf` (E3: Backend und Frontend). Nachzug aus LLH-2126
(`2026-11-28-x256kbnt-versand-anbindung-ohne-abruf-design.md`, Nicht-Ziele).

## Absicht

Die Seite einer Versand-Anbindung (SMTP, Matrix, Fax) zeigt seit LLH-2126 nur die regelmäßige
Verbindungsprüfung. Ob zuletzt wirklich etwas über die Anbindung hinausging, sieht der Admin dort
nicht. Neu: ein Datenfeld „Letzte Übergabe“ im Paneel „Zustand“ mit Zeitpunkt und Ergebnis des
letzten Zustellversuchs aus dem Ausgang, ohne Inhalt, Betreff und Empfänger.

## Was der Ausgang heute weiß

- Eine Zeile `ausgang` nennt keine Anbindung, nur `org_id` und `kanal`. Je Org gibt es höchstens
  eine Anbindung je Art (`adapter::repo::load_fuer_org`), und `KanalArt::adapter_art` ordnet den
  Kanal der Art zu (`email` → `smtp`, `fax` → `sipgate_fax`, `matrix` → `matrix`). Die Anbindung
  einer Zeile ist damit eindeutig: dieselbe Org, der Kanal der Art.
- `versuche > 0` heißt: der Lauf hat die Zeile beansprucht (`repo::mark_begonnen`), also erst
  nach allen Vorprüfungen (Spiegel, überholte Fassung, Anbindung fehlt/angehalten/unbrauchbar).
  Nur solche Zeilen sind über die Anbindung gegangen.
- **Ein Fehlschlag hat keinen Zeitpunkt.** `uebergeben_at` gibt es nur beim Erfolg,
  `versuch_begonnen_at` wird mit dem Ergebnis geleert, `erster_versuch_at` ist der erste Versuch.

## Entscheidungen

### Backend

- **Migration** (nächste freie Nummer): `ALTER TABLE ausgang ADD COLUMN letzter_versuch_at TEXT`.
  `repo::mark_begonnen` setzt sie mit derselben Marke wie `versuch_begonnen_at`, sie wird nie
  geleert (auch „Erneut senden“ lässt sie stehen). Bestand: `UPDATE … SET letzter_versuch_at =
  uebergeben_at WHERE uebergeben_at IS NOT NULL`; alte Fehlschläge bleiben ohne Zeit und zählen
  nicht (ein geratener Zeitpunkt wäre falsch). Index `(org_id, kanal, letzter_versuch_at)`.
- **Abfrage** `ausgang::repo::load_letzte_uebergabe(conn, org_id, kanal)`: die Zeile mit dem
  jüngsten `letzter_versuch_at` (nicht NULL), die gerade nicht zugestellt wird
  (`versuch_begonnen_at IS NULL`). Gelesen werden nur `letzter_versuch_at`, `zustand`,
  `fehler_art`; nie Adresse, Stelle, Betreff, Inhalt.
- **Wire:** `AdapterAnzeige` bekommt `letzte_uebergabe: Option<AdapterUebergabe>` (Feld im
  bestehenden deutschen Typ, also deutsch). `AdapterUebergabe` ist ein neuer Typ, also englisch
  (`AGENTS.md`, Bezeichner-Sprache): `at`, `channel` (`KanalArt`), `state` (`VersandZustand`),
  `error` (`Option<AusgangFehler>`), wie am `Versand`. Gefüllt nur bei `zweck = versand` und
  bekannter Art mit Kanal; bei Abruf-Arten fehlt das Feld (Abruf-Anbindungen bleiben unverändert).
  Liste und Einzelansicht teilen `anzeige()`, also eine kleine Abfrage je Versand-Anbindung.
  Typ-Codegen und beide generierten Dateien mit.
- Rechte wie die Ansicht (`darf_admin_bereich`), Org aus der Sitzung; keine neue Route.

### Frontend (`frontend/src/pages/einstellungen/AdapterAnsicht.tsx`)

Bei `isVersandArt(art)` ein Datenfeld „Letzte Übergabe“ im Paneel „Zustand“, nach
„Zuletzt geprüft“:

| `state` | Zeile 1 (Status-Wort) | Zeile 2 |
| --- | --- | --- |
| `uebergeben` | „übergeben“ (normal) | Zeit |
| `zugestellt` | „zugestellt“ (normal) | Zeit |
| `wartet` (mit `error`) | „wird wiederholt: <Fehlertext>“ (achtung) | Zeit |
| `fehlgeschlagen` | „fehlgeschlagen: <Fehlertext>“ (achtung) | Zeit |
| kein Wert | „noch keine“ | — |

Fehlertext über `ausgangFehlerText(error, channel)` aus `api/ausgang.ts`: derselbe Wortlaut wie
in der Versandliste, der Kanal kommt vom Server (kein Raten aus dem Art-Code im Client).
Abruf-Arten zeigen das Feld nicht; ein Test hält das fest.

## Bewusst nicht

- Kein Link in den Ausgang oder auf den Einsatz (würde Einsatz-Daten an die Admin-Seite holen).
- Kein Verlauf der Übergaben, nur die letzte.
- Threema bleibt außen vor: die Art ist eine Abruf-Anbindung (`zweck = abruf`), obwohl der
  Ausgang den Kanal kennt.
- Alte Fehlschläge vor der Migration bekommen keinen Zeitpunkt.

## Dem Bauenden überlassen

Schnitt der Hilfsfunktion für das Status-Wort (etwa `letzteUebergabeAnzeige` in
`adapterAnzeige.ts`), Form der Tests.
