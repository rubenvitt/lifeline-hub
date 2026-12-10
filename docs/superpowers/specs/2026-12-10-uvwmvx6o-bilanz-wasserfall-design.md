# Bilanz-Wasserfall: Bestand an Betroffenen und Kräften aus Zu- und Abgängen (LLH-2361)

Zunder: https://zunder.rubeen.dev/#/aufgabe/uvwmvx6offsp02xm9jvywoy2 · Grundlage: ADR-0139
(Diagramm-Baukasten), Skizze B aus LLH-2252, Kräfteverlauf LLH-2297.

## Abgestimmt (Rückfrage 10.12.2026)

1. **Bestand Betroffene** = Kachel „In Versorgung“ (`inVersorgung`, `pages/lage-dashboard/lagebild.ts`).
2. **Zeitraum:** ganzer Einsatz, Start bei 0.
3. **Platz:** Lagebild, ein Paneel „Bilanz“ mit beiden Brücken.
4. **Druck:** Einsatzbericht im selben PR.

## Was ich im Code gefunden habe

- Der vorhandene `Wasserfall` (LLH-2360) ist ein Zeitstrahl je Vorgang, keine Bilanz. Die Säulen
  (`saeulen.ts`) stapeln nur ab der Grundlinie; schwebende Schritte gibt es nicht.
- Eine Verbleib-Art „verlegt“ gibt es nicht; der Abgang in die Klinik heißt „übergeben“ (Transport
  mit Übergabe). Stornierte Personen liefert der Server nicht; sie kommen in keiner Brücke vor.
- **Kräfte: Kachel und Zeitachse zählen Verschiedenes.** Die Kachel „Kräfte“ zählt aktive Personen
  der Disposition (`einsatz_personal` ohne `beendet_at`, je Person 1). Die Stärke-Linie des
  Kräfteverlaufs (LLH-2297) zählt offene **Perioden** der Zeitachse. Eine abgelöste Person ist
  weiter disponiert (zählt in der Kachel), ihre Periode ist aber geschlossen; eine disponierte
  Person ohne Alarmierung hat gar keine Periode; wer zweimal kommt, hat zwei Perioden. Eine
  Brücke aus den Perioden ginge deshalb nicht auf die Kachel auf.
- Der Druck kennt als Inhalt nur Zeilen, Tabelle, Vermerk und Markdown. Die Zeile „Stärke“ des
  Berichts ist die Einheiten-Stärke (`summiereStaerke`), nicht die Zahl der Personen.

## Die zwei Brücken

Jede Säule trägt über sich die Zahl (im SVG) und unter sich das Wort (Text im Raster der Säulen,
damit lange Worte am Handy umbrechen), dazu eine Zeile mit den Teilen der Endsäule; alles druckt,
anders als die Ablesung. Zugänge und Bestand stehen auf der Grundlinie, Abgänge schweben vom
vorigen Stand nach unten. Eine Abgangssäule mit 0 bleibt stehen (Wort und „0“), damit „keiner
entlassen“ nicht wie „nicht erhoben“ aussieht.

**Betroffene** über die angetroffenen Personen (`istAngetroffen`):

| Schritt | Regel |
|---|---|
| erfasst | alle angetroffenen Personen |
| − entlassen | abgeschlossen, Verbleib-Art `entlassung` |
| − übergeben | abgeschlossen, Verbleib-Art `transport` (Übergabe quittiert oder Fremdtransport) |
| − Notunterkunft | abgeschlossen, Verbleib-Art `notunterkunft` |
| − verstorben | abgeschlossen, Verbleib-Art `verstorben` |
| − sonst abgeschlossen | abgeschlossen ohne eine der Arten; erscheint nur, wenn > 0 |
| = in Versorgung | angetroffen und nicht abgeschlossen, genau `inVersorgung().gesamt` |

Die Endsäule ist gestapelt: in UHS · unterwegs · übrige (Wort und Zahl in der Ablesung und im
Druck). Angemeldete Transporte und Eigentransporte ohne Übergabe bleiben in Versorgung, wie der
Server `versorgung` ableitet. Unter dem Bild ein Satz: „Nicht in der Bilanz: 2 vermisst,
1 abgemeldet.“ (nur, was > 0 ist).

**Kräfte** über die Disposition, damit die Endsäule die Kachel trifft:

| Schritt | Regel |
|---|---|
| geführt | aktive und entlassene Personen (nie stornierte), wie der Bericht „geführt“ zählt |
| − entlassen | `beendet_als = 'entlassen'` (Liste `?entlassene=1`) |
| = im Einsatz | aktive Personen, genau `baueKraeftebild().staerke.gesamt` |

Die Endsäule ist nach der Zeitachse gestapelt, damit Ablösung und Eintreffen sichtbar werden:
**vor Ort** (offene Periode, eingetroffen) · **alarmiert** (offene Periode, noch nicht da) ·
**abgelöst** (letzte Periode mit Ablösung beendet, noch disponiert) · **ohne Zeitachse** (keine
Periode). Ohne Freigabe der Zeitachse bleibt die Endsäule ungeteilt.

## Ansätze

- **A (gewählt): Kräfte über die Disposition, Zeitachse teilt die Endsäule.** Geht per Bauart auf
  die Kachel auf; Ablösung steht als Teil des Bestands, nicht als Abgang.
- B: Kräfte über die Perioden (Zugänge − abgelöst − entlassen = in Schicht), wie die Stärke-Linie
  von LLH-2297. Verworfen: endet nicht auf der Kachel (Akzeptanzkriterium), zählt Perioden statt
  Personen.
- C: B mit Ausgleichsschritt „Abweichung zur Disposition“. Verworfen: ein Schritt, der nur eine
  Datenlücke erklärt, ist für die Lage keine Aussage.
- Säulen: **Sockel je Säule in `saeulen.ts`** (gewählt, ein Baustein für beide Diagrammarten,
  ADR-0139) statt einer eigenen Geometrie im Bilanz-Kern.

## Umsetzung

- **Baukasten** (`components/instrument/diagramm/`):
  - `saeulen.ts`: optionaler Sockel je Säule (`sockel?: number[]`); ohne ihn unverändert.
  - `bilanzKern.ts` (rein, Vitest): aus Schritten `{schluessel, wort, wert, art: 'start' | 'ab' |
    'ende', teile?}` die Säulen mit Sockel, Prüfung „Start − Abgänge = Ende“ (sonst Fehler im
    Test, in der Anzeige keine stille Korrektur), Aussage für Vorleser.
  - `Bilanz.tsx`: `Diagramm` mit Säulen, Verbindungslinien zwischen den Stufen, Zahl über, Wort
    unter jeder Säule, Ablesung je Säule (Wort, Zahl, bei der Endsäule die Teile). Farben vom
    Aufrufer: Zugang/Bestand gefüllt, Abgänge in einem gedämpften Ton, Teile der Endsäule gestuft.
- **Fachregeln:** `personen/personenBilanz.ts` → `betroffenenBilanz(personen)`;
  `kraefte/kraefteBilanz.ts` → `kraefteBilanz(aktiv, entlassen, perioden | null, bisMs)`. Tests
  pinnen die Gleichheit mit `inVersorgung` bzw. `baueKraeftebild` an `lage/verdichtungFixture`.
- **Lagebild:** Paneel „Bilanz“ in eigener Reihe unter den Paneelen (`LagePaneele.tsx`), nach dem
  Entwurf die Brücken nebeneinander (2 : 1), am Handy untereinander. Die Seite lädt entlassenes
  Personal und Personal-Perioden selbst, mit den Keys des Kräfteverlaufs (geteilter Cache),
  gebunden an das Modul „personal“; nicht in `LAGEBILD_QUELLEN`, weil der Lagevortrag sie nicht
  braucht. Jede Brücke hängt an ihrer Quelle und nennt sonst den Grund.
- **Einsatzbericht:** neue Inhaltsart `{ art: 'bilanz', … }` in `verdichtung.ts`, gezeichnet in
  `Bloecke.tsx` mit fester Breite. Block „Bilanz“, Abschnitt „Personen“: Betroffenen-Brücke über
  den Zahlen; Block „Kräfte“: Kräfte-Brücke mit Stand `bisMs`, Wort „Personen im Einsatz“, damit
  sie nicht mit der Einheiten-„Stärke“ verwechselt wird. Alle Stellen, die über `Inhalt.art`
  verzweigen, ziehen mit.
- **Design System:** Entwurf `docs/design/2026-12-10-bilanz-wasserfall/`
  (https://claude.ai/artifact/MUy3WsVM78pPxRwhPEt736), Karte für `Bilanz` in `PREVIEWS`, neu
  erzeugt. Farben (`bilanzFarbe`): Zugang grau („übrige“), Abgänge in der Rahmenfarbe, Bestand und
  Teile in der Blau-Reihe der Vorgangsphasen, ohne neue Theme-Werte.
- **Doku:** Kapitel Lagebild und Einsatzbericht je ein Absatz, Bilder per Bildlauf.
