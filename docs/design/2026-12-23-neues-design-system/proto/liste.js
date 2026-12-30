// Reihenfolge der Dateien. Fehlende Bereiche werden übersprungen.
['zeichen', 'teile', 'daten', 'rahmen', 'a-kern', 'a-termine', 'a-fuehrung', 'a-fahrzeuge', 'a-versorgung', 'a-hilfe', 'a-schaeden', 'a-karte', 'a-berichte', 'a-funk', 'a-verwaltung', 'start'].forEach((n) => document.write(`<script src="${location.pathname.includes('/proto/') ? '' : 'proto/'}${n}.js"><\/script>`));
