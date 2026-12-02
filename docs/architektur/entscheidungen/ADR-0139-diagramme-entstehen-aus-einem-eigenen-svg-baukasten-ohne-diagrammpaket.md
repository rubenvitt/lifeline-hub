---
id: ADR-0139
titel: Diagramme entstehen aus einem eigenen SVG-Baukasten, ohne Diagrammpaket
status: akzeptiert
datum: 2026-12-02
gilt_fuer:
  - frontend/package.json
  - frontend/src/components/instrument/**
  - frontend/src/wetter/Verlaufslinie.tsx
  - frontend/src/betreuung/Stufenlinie.tsx
  - frontend/src/pages/lage-dashboard/verlauf.ts
herleitung:
  - Zunder LLH-2252 (Recharts geprüft, Entscheidung Ruben 02.12.2026 nach Vergleich zum Ausprobieren)
---

# ADR-0139: Diagramme entstehen aus einem eigenen SVG-Baukasten, ohne Diagrammpaket

## Regeln

- MUST NOT: Das Frontend zieht ein Diagrammpaket (Recharts, Chart.js, ECharts, Nivo, Victory,
  visx, ApexCharts, Plotly, Highcharts, @ant-design/charts oder @ant-design/plots).
- MUST: Ein Diagramm zeichnet eigenes SVG mit Bausteinen aus `components/instrument/`; ein
  Baustein, den zwei Diagramme brauchen (Zeitskala, Achse, Zeiger-Ablesung, Säulen, Linie,
  Spannenbalken), steht dort einmal und nicht je Seite. Die heutige Doppelung in
  `Verlaufslinie`, `Stufenlinie` und dem Lagebild-Verlauf löst LLH-2359 auf.
- MUST: Die Geometrie eines Diagramms rechnet ein reiner Kern ohne React (Muster
  `betreuung/standlinieKern.ts`, `pages/lage-dashboard/verlauf.ts`); Vitest pinnt seine
  Festlegungen.
- MUST: Ein Diagramm folgt dem Dashboard-Baukasten in `frontend/AGENTS.md` (Zahl führt, Wort statt
  Farbe, Farben vom Aufrufer, ein Bild mit Aussage).
- SHOULD: Für Skalen und Ticks reicht eigene Rechnung; `d3-scale` und `d3-shape` sind erlaubt, wenn
  eigene Rechnung nicht mehr trägt.

## Prüfung

```sh
verbiete '"(recharts|chart\.js|react-chartjs-2|echarts|echarts-for-react|@nivo/[a-z-]+|victory|@visx/[a-z-]+|apexcharts|react-apexcharts|plotly\.js|react-plotly\.js|highcharts|@ant-design/(charts|plots))"[[:space:]]*:' 'frontend/package.json'
```

## Kontext

Alle Diagramme des Hubs sind eigenes SVG (Pegelverlauf, Stufenlinie, Verlauf im Lagebild
Sanitätsdienst, Aufgliederung, Schichtplan-Raster). Recharts kostet für Linie und Säulen rund
130 KB gzip samt Redux und immer; Wasserfall und Zeitleiste gibt es dort nur als Rezept mit
Spannenbalken, offene Phasen und Jetzt-Linie nur über eigene Zeichenfunktionen. Ein Vergleich
derselben Diagramme in beiden Bauweisen zeigte gleiche Bedienung (Ablesung, Legende,
Animation, Tastatur) bei wenigen KB.

## Konsequenzen

Neue Diagrammarten (Vorgangs-Wasserfall, Bilanz-Wasserfall, Kräfteverlauf) bauen auf denselben
Bausteinen und halten Großbild, Druck und Offline-Precache klein. Achsen, Ablesung und
Zugänglichkeit schreiben wir einmal selbst und pflegen sie; der Baukasten muss erst entstehen,
bevor die Diagramme darauf umziehen.
