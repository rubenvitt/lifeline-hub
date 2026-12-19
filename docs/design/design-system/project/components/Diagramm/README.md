# Diagramm-Baukasten (Säulen, Stufe, Spannenbalken, Ablesung)

**Diagramm-Baukasten**: jedes Diagramm ist eigenes SVG aus
`components/instrument/diagramm/`, kein Diagrammpaket. Die Geometrie rechnen reine Kerne
(`zeitskala`, `wertskala`, `pfade`, `saeulen`, `spannen`, `ablesung`), Vitest pinnt sie; ein
Diagramm setzt nur seine fachlichen Regeln als Optionen (festes Fenster statt Dehnen, Achse ab 0,
Mindestspanne, Bezugsgröße). Gezeichnet wird in `Diagramm`, in Pixeln der gemessenen Breite:
EIN Bild mit Aussage (`role="img"`, Zeichnung `aria-hidden`), EIN Tab-Stopp, Ablesung als
schwebende Box per Zeiger, Finger und Pfeiltasten, die Tastatur-Ablesung über `aria-live`.
Farben vom Aufrufer; eine Reihe ohne Legende trägt die Textfarbe, eine offene Spanne ist
gestrichelt bis jetzt. Keine Bewegung beim Zeichnen (Entscheidung Ruben 02.12.2026); die
Box druckt nicht. Ein Baustein, den zwei Diagramme brauchen, kommt hierher, nicht in die Seite.
Jede Legende ist der Baustein `Legende` (ein Kästchen 12 × 10, Füllung und Kante vom Aufrufer, offene Spanne gestrichelt). Phasen eines Vorgangs (Wasserfall, Kräfteverlauf) bekommen
sie fest, ohne `onSchalte`: eine Phase auszublenden zerrisse den Balken.
Mehrere unabhängige Reihen bekommen sie als Schalter (`aria-pressed`): ausgeblendet heißt
durchgestrichen und leeres Kästchen, die letzte sichtbare Reihe bleibt an, der Zustand bleibt lokal
im Paneel; Skala, Ablesung und Aussage rechnen nur Sichtbares, die Aussage nennt das Ausgeblendete
(`legendeKern`, im Lagebild-Verlauf `ohneToene`).
Wo ein Vorgang hängt (eine Zeile je Vorgang, Spanne je Phase), zeigt `Wasserfall`:
Phasen aus Zeitstempeln über `phasenNachStand` (`wasserfallKern`), Farben je Phase aus
`vorgangsPhaseFarbe` (ordinal Blau, kein Rot), „offen“ als Wort ohne Statusfarbe.
Woraus ein Bestand entsteht (Start − Abgänge = Ende), zeigt `Bilanz`: Brücke aus
Säulen mit Sockel (`bilanzKern`), Wort und Zahl je Säule, Teile der Endsäule als Zeile darunter,
Farben aus `bilanzFarbe`; `bilanzFehler` prüft, dass die Schritte aufgehen.

Quelle: `frontend/src/components/instrument/diagramm/Diagramm.tsx` im Repo `rubenvitt/lifeline-hub`. Die Vorschau ist aus
dem echten Baustein gerendert (der Zustand nach einer Bedienung im jsdom), mit dem antd-Theme der App, Nacht und Tag, Dichte `kompakt`.
