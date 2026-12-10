#!/usr/bin/env node
// Erzeugt die Zeichenflächen des Entwurfs LLH-2304 (Taktische Zeichen setzen) als .dc.html.
// Farben aus ../design-system/project/tokens.json (Nacht/Tag), Dichten aus theme/tokens.ts
// (kompakt 30, komfortabel 48, handschuh 72). Die Zeichen sind echte Zeichnungen von
// @einsatzzeichen 7.0.0 über `fachobjektZeichen` (zeichen.json, erzeugt im Frontend mit
// `renderSvg`). Aufruf: node gen.mjs  (schreibt nach project/).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HIER = dirname(fileURLToPath(import.meta.url));
const OUT = join(HIER, 'project');
mkdirSync(OUT, { recursive: true });
const Z = JSON.parse(readFileSync(join(HIER, 'zeichen.json'), 'utf8'));

const tokens = JSON.parse(readFileSync(join(HIER, '../design-system/project/tokens.json'), 'utf8'));
const rolle = (name, modus) => tokens.color.tokens.find((t) => t.name === `rolle-${name}`).value[modus];
const farben = (m) => ({
  grund: rolle('grund', m), flaeche: rolle('flaeche', m), flaeche2: rolle('flaeche2', m),
  linie: rolle('linie', m), linieStark: rolle('linie-stark', m), text: rolle('text', m),
  gedaempft: rolle('gedaempft', m), schwach: rolle('schwach', m), bedien: rolle('bedien', m),
  steuer: rolle('steuer-rahmen', m), auswahl: rolle('auswahl-flaeche', m),
  platte: rolle('zeichen-platte', m),
  flaeche3: m === 'nacht' ? '#27292b' : '#dbdcde',
  bedienText: m === 'nacht' ? '#8ec2f0' : '#114577',
  aufBedien: m === 'nacht' ? '#08090b' : '#ffffff',
  normal: m === 'nacht' ? '#7ddc4a' : '#155234',
});
const NACHT = farben('nacht');
const TAG = farben('tag');
const RAHMEN = { grund: '#0c0e11', linie: '#22262b', text: '#e8ebee', gedaempft: '#a0a8b1' };

// Der Wortkatalog, wie der Entwurf ihn zeigt: Kürzel, voller Name, Kurzbeschreibung, Zeichen.
const K = {
  RTW: ['RTW', 'Rettungswagen', 'Fahrzeug · Sanität · HiOrg', 'RTW'],
  KTW: ['KTW', 'Krankentransportwagen', 'Fahrzeug · Sanität · HiOrg', 'KTW'],
  NEF: ['NEF', 'Notarzteinsatzfahrzeug', 'Fahrzeug · Arzt · HiOrg', 'NEF'],
  RTH: ['RTH', 'Rettungshubschrauber', 'Luftfahrzeug · Sanität', 'RTH'],
  SEG: ['SEG', 'Schnelleinsatzgruppe', 'Gruppe · Sanität · HiOrg', 'SEG'],
  UHS: ['UHS', 'Unfallhilfsstelle', 'Stelle · Sanität', 'UHS'],
  LF: ['LF', 'Löschfahrzeug', 'Fahrzeug · Brandbekämpfung · FW', 'LF'],
  LZ: ['LZ', 'Löschzug', 'Zug · Brandbekämpfung · FW', 'Loeschzug'],
  ELW: ['ELW', 'Einsatzleitwagen', 'Fahrzeug · Führung', 'ELW'],
  EL: ['EL', 'Einsatzleitung', 'Führungsstelle', 'EL'],
  BR: ['BR', 'Bereitstellungsraum', 'Raum', 'BR'],
  BRAND: ['Brand', 'Brand', 'Ereignis · entwickelter Brand', 'Brand-entwickelt'],
  GEFAHR: ['Gefahr', 'Gefahr', 'Gefahr, allgemein', 'Gefahr'],
  BTS: ['BtS', 'Betreuungsstelle', 'Stelle · Betreuung', 'Betreuungsstelle'],
  THW: ['B-Gr', 'Bergungsgruppe THW', 'Gruppe · Bergung · THW', 'THW-Bergung'],
  BOOT: ['Boot', 'Rettungsboot', 'Wasserfahrzeug · Wasserrettung', 'GW-Wasserrettung'],
  PERSON: ['Person', 'Person', 'Person', 'Person'],
  ABSCHNITT: ['EA', 'Einsatzabschnitt', 'Führung · Abschnitt', 'Abschnitt'],
};

/** Ein Zeichen in Kantenlänge `g`; `platte` legt die Zeichenplatte darunter (Paneele nachts). */
function zeichen(id, g, platte) {
  const svg = Z[K[id][3]].replace('<svg ', `<svg width="${g}" height="${g}" `);
  const bg = platte ? `background:${platte};` : '';
  return `<span aria-hidden="true" style="display:inline-flex;width:${g}px;height:${g}px;flex-shrink:0;${bg}">${svg}</span>`;
}

const kopf = (titel, c) => `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<title>${titel}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<style>
@font-face{font-family:"LFH Archivo";src:url("ds/lifeline-hub/fonts/lfh-archivo-400.woff2") format("woff2");font-weight:400}
@font-face{font-family:"LFH Archivo";src:url("ds/lifeline-hub/fonts/lfh-archivo-600.woff2") format("woff2");font-weight:600}
@font-face{font-family:"LFH Mono";src:url("ds/lifeline-hub/fonts/lfh-jetbrains-mono-500.woff2") format("woff2");font-weight:500}
body{margin:0}
.mono{font-family:"LFH Mono",ui-monospace,monospace;font-weight:500;font-variant-numeric:tabular-nums}
.aug{font-size:11px;letter-spacing:.14em;text-transform:uppercase;font-weight:600;color:${c.schwach}}
kbd{font-family:"LFH Mono",ui-monospace,monospace;font-size:11px;border:1px solid ${c.steuer};padding:0 4px}
</style>
</helmet>
`;
const fuss = `</x-dc>
<script type="text/x-dc" data-dc-script>
class Component extends DCLogic {
renderVals() { return {}; }
}
</script>
</body>
</html>
`;

/** Kartengrund: helle Online-Karte (folgt dem Kartenthema nie, AGENTS.md Lagekarte). */
function karte(w, h) {
  return `<svg aria-hidden="true" width="${w}" height="${h}" style="position:absolute;inset:0" viewBox="0 0 ${w} ${h}">
<rect width="${w}" height="${h}" fill="#eef0ea"/>
<path d="M0 ${h * 0.62} C ${w * 0.2} ${h * 0.55}, ${w * 0.35} ${h * 0.75}, ${w * 0.55} ${h * 0.68} S ${w * 0.85} ${h * 0.5}, ${w} ${h * 0.58} L ${w} ${h * 0.66} C ${w * 0.85} ${h * 0.6}, ${w * 0.7} ${h * 0.78}, ${w * 0.55} ${h * 0.76} S ${w * 0.2} ${h * 0.63}, 0 ${h * 0.7} Z" fill="#b9d3ea"/>
<g fill="#dfe3d6">${Array.from({ length: 40 }, (_, i) => `<rect x="${(i * 137) % w}" y="${(i * 89) % (h * 0.5)}" width="${40 + (i % 5) * 12}" height="${26 + (i % 3) * 10}"/>`).join('')}</g>
<g stroke="#ffffff" stroke-width="9" fill="none"><path d="M0 ${h * 0.3} L ${w} ${h * 0.24}"/><path d="M${w * 0.42} 0 L ${w * 0.38} ${h}"/><path d="M${w * 0.1} ${h} L ${w * 0.7} 0"/></g>
<g stroke="#f4d58d" stroke-width="12" fill="none"><path d="M0 ${h * 0.86} C ${w * 0.3} ${h * 0.8}, ${w * 0.6} ${h * 0.95}, ${w} ${h * 0.84}"/></g>
<g font-family="system-ui" font-size="12" fill="#6b7280"><text x="${w * 0.46}" y="${h * 0.2}">Bahnhofstraße</text><text x="${w * 0.12}" y="${h * 0.66}">Mühlbach</text><text x="${w * 0.6}" y="${h * 0.9}">B 6</text></g>
</svg>`;
}

/** Ein gesetztes Zeichen auf der Karte, mit Beschriftung darunter. */
function amOrt(id, x, y, g, label, extra = '') {
  return `<div style="position:absolute;left:${x - g / 2}px;top:${y - g / 2}px;display:flex;flex-direction:column;align-items:center;${extra}">${zeichen(id, g)}${
    label ? `<span style="margin-top:2px;font-size:11px;font-weight:600;color:#111418;background:rgba(255,255,255,.85);padding:0 3px">${label}</span>` : ''
  }</div>`;
}

/** Kartenknopf mit Wort (LLH-1751). */
function kartenknopf(c, d, sym, wort, aktiv = false) {
  const g = Math.max(d, 44);
  const st = aktiv
    ? `background:${c.auswahl};border:2px solid ${c.bedien};color:${c.text}`
    : `background:${c.flaeche2};border:1px solid ${c.steuer};color:${c.text}`;
  return `<button type="button" style="width:${g + 20}px;min-height:${g + (wort ? 16 : 0)}px;${st};font:inherit;font-size:11px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;cursor:pointer;padding:4px 0"><span aria-hidden="true" style="font-size:16px">${sym}</span>${wort ? `<span>${wort}</span>` : ''}</button>`;
}

function knopf(c, d, label, art = 'sek', extra = '') {
  const st =
    art === 'pri'
      ? `background:${c.bedien};color:${c.aufBedien};border:1px solid ${c.bedien};font-weight:600`
      : art === 'txt'
        ? `background:transparent;color:${c.bedienText};border:1px solid transparent`
        : `background:${c.flaeche2};color:${c.text};border:1px solid ${c.steuer};font-weight:600`;
  return `<button type="button" style="height:${Math.max(d, 32)}px;padding:0 14px;font:inherit;font-size:${d >= 48 ? 15 : 13}px;${st};display:inline-flex;align-items:center;gap:6px;cursor:pointer;box-sizing:border-box;${extra}">${label}</button>`;
}

function suchfeld(c, d, wert, platzhalter = 'Zeichen suchen: RTW, Brand, EL …', fokus = false) {
  const h = Math.max(d, 32);
  return `<div style="height:${h}px;display:flex;align-items:center;gap:8px;padding:0 10px;background:${c.flaeche};border:${fokus ? 2 : 1}px solid ${fokus ? c.bedien : c.steuer};box-sizing:border-box;font-size:${d >= 48 ? 16 : 14}px">
<span aria-hidden="true" style="color:${c.schwach}">⌕</span>${
    wert ? `<span>${wert}</span><span style="width:1px;height:60%;background:${c.text}"></span>` : `<span style="color:${c.schwach}">${platzhalter}</span>`
  }</div>`;
}

/** Kachel der Schnellwahl: Zeichen und Kürzel darunter, Name im Titel. */
function kachel(c, id, g, { aktiv = false, nummer = null, angeheftet = false } = {}) {
  const [kurz, name] = K[id];
  const rand = aktiv ? `2px solid ${c.bedien}` : `1px solid ${c.steuer}`;
  return `<button type="button" title="${name}" style="position:relative;min-width:${g + 16}px;padding:6px 4px;display:flex;flex-direction:column;align-items:center;gap:4px;background:${aktiv ? c.auswahl : c.flaeche};border:${rand};color:${c.text};font:inherit;font-size:${g >= 56 ? 14 : 12}px;font-weight:600;cursor:pointer">${zeichen(id, g, c.platte)}<span>${kurz}</span>${
    nummer != null ? `<kbd style="position:absolute;top:2px;left:3px;color:${c.schwach}">${nummer}</kbd>` : ''
  }${angeheftet ? `<span aria-label="angeheftet" style="position:absolute;top:2px;right:4px;font-size:10px;color:${c.schwach}">▲</span>` : ''}</button>`;
}

/** Trefferzeile der Wortsuche: Zeichen, Name mit hervorgehobenem Treffer, Beschreibung. */
function treffer(c, id, d, begriff, aktiv = false) {
  const [kurz, name, art] = K[id];
  const g = d >= 48 ? 48 : 36;
  const hl = (s) => s.replace(new RegExp(`(${begriff})`, 'i'), `<mark style="background:transparent;color:${c.bedienText};text-decoration:underline">$1</mark>`);
  return `<div role="option" aria-selected="${aktiv}" style="display:flex;align-items:center;gap:10px;padding:6px 10px;min-height:${Math.max(d, 44)}px;background:${aktiv ? c.auswahl : 'transparent'};border-left:3px solid ${aktiv ? c.bedien : 'transparent'}">${zeichen(id, g, c.platte)}<div style="display:flex;flex-direction:column;gap:2px;flex:1"><span style="font-weight:600">${hl(name)} <span class="mono" style="color:${c.gedaempft};font-weight:500">${hl(kurz)}</span></span><span style="font-size:12px;color:${c.gedaempft}">${art}</span></div>${
    aktiv ? `<kbd style="color:${c.schwach}">Enter</kbd>` : ''
  }</div>`;
}

// ---------- Rahmen der App (Fükw) ----------
function appKopf(h = 48) {
  return `<header style="height:${h}px;flex-shrink:0;background:${RAHMEN.grund};border-bottom:1px solid ${RAHMEN.linie};display:flex;align-items:center;color:${RAHMEN.text}">
<div style="width:56px;height:${h}px;display:flex;align-items:center;justify-content:center;border-right:1px solid ${RAHMEN.linie}"><div aria-hidden="true" style="width:12px;height:12px;background:#a8071a"></div></div>
<div style="flex:1;display:flex;align-items:baseline;gap:10px;padding:0 16px"><strong style="font-size:14px">Übung Starkregen Musterstadt</strong><span style="color:${RAHMEN.gedaempft};font-size:13px">Lagekarte</span></div>
<div style="height:${h}px;display:flex;align-items:center;padding:0 16px;border-left:1px solid ${RAHMEN.linie}"><span class="mono" style="font-size:14px">14:32</span></div>
</header>`;
}

/** Leiste rechts (300 px) mit Segmentleiste und optionalem Modus-Band und Inhalt. */
function leiste(c, d, { modusBand = '', inhalt = '', segment = 'Objekte' } = {}) {
  const seg = ['Ebenen', 'Objekte', 'Auswahl']
    .map((s) => `<div style="flex:1;height:${Math.max(d, 32)}px;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:600;${s === segment ? `background:${c.auswahl};color:${c.text};border-bottom:2px solid ${c.bedien}` : `color:${c.gedaempft}`}">${s}</div>`)
    .join('');
  return `<aside style="width:300px;flex-shrink:0;background:${c.flaeche};border-left:1px solid ${c.linie};display:flex;flex-direction:column">
<div style="display:flex;border-bottom:1px solid ${c.linie}">${seg}</div>${modusBand}<div style="flex:1;overflow:hidden;padding:12px;display:flex;flex-direction:column;gap:10px">${inhalt}</div></aside>`;
}

function knopfspalte(c, d, aktiv) {
  return `<div style="position:absolute;top:12px;right:12px;display:flex;flex-direction:column;gap:6px">
${kartenknopf(c, d, '+', '')}${kartenknopf(c, d, '−', '')}${kartenknopf(c, d, '⌖', 'Position')}${kartenknopf(c, d, '↔', 'Messen')}${kartenknopf(c, d, '✎', 'Zeichnen')}${kartenknopf(c, d, '◩', 'Zeichen', aktiv === 'zeichen')}${kartenknopf(c, d, '▤', 'Leiste')}</div>`;
}

/** Notiz an der Fläche: was gerade gezeigt wird und wie viele Griffe es waren. */
function notiz(c, text, x, y, w = 300) {
  return `<div style="position:absolute;left:${x}px;top:${y}px;width:${w}px;padding:10px 12px;background:#fff7d6;color:#3a2f00;border:1px solid #c9a227;font-size:13px;line-height:1.4;box-shadow:0 2px 8px rgba(0,0,0,.25)">${text}</div>`;
}

const griff = (n) => `<span class="mono" style="display:inline-flex;width:20px;height:20px;align-items:center;justify-content:center;background:#a8071a;color:#fff;font-size:12px;margin-right:4px">${n}</span>`;

const boards = [];
function board(datei, titel, w, h, inhalt, c = NACHT) {
  writeFileSync(
    join(OUT, datei),
    `${kopf(titel, c)}<div style="width:${w}px;height:${h}px;background:${c.grund};font-family:'LFH Archivo',system-ui,sans-serif;font-size:14px;color:${c.text};display:flex;flex-direction:column;overflow:hidden;position:relative">
${inhalt}
</div>
${fuss}`,
  );
  boards.push({ datei, titel, w, h });
}

// ---------- A1: Schnellwahl offen, Suche „rtw“ ----------
function schnellwahlFeld(c, d, { begriff = '', aktiv = 0, breite = 340 } = {}) {
  const liste = begriff
    ? `<div class="aug" style="padding:0 2px">Treffer</div><div role="listbox" style="display:flex;flex-direction:column;border:1px solid ${c.linie}">${['RTW', 'RTH', 'KTW'].map((id, i) => treffer(c, id, d, begriff, i === aktiv)).join('')}</div>`
    : `<div class="aug">Zuletzt</div><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:4px">${['RTW', 'LF', 'EL', 'BRAND'].map((id, i) => kachel(c, id, d >= 48 ? 48 : 36, { nummer: i + 1 })).join('')}</div>
<div class="aug">Angeheftet</div><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:4px">${['UHS', 'BR', 'GEFAHR', 'ELW'].map((id, i) => kachel(c, id, d >= 48 ? 48 : 36, { nummer: i + 5, angeheftet: true })).join('')}</div>`;
  return `<div role="dialog" aria-label="Zeichen setzen" style="width:${breite}px;background:${c.flaeche2};border:1px solid ${c.linieStark};box-shadow:0 8px 24px rgba(0,0,0,.45);padding:12px;display:flex;flex-direction:column;gap:10px">
<div style="display:flex;align-items:center;justify-content:space-between"><strong style="font-size:14px">Zeichen setzen</strong><span style="font-size:12px;color:${c.schwach}"><kbd>Z</kbd> öffnet · <kbd>Esc</kbd> schließt</span></div>
${suchfeld(c, d, begriff, undefined, true)}
${liste}
<div style="border-top:1px solid ${c.linie};padding-top:8px;display:flex;justify-content:space-between;align-items:center">${knopf(c, d, 'Eigenes Zeichen zusammensetzen …', 'txt', 'padding:0')}</div>
</div>`;
}

function fuekw(c, d, { karteInhalt = '', leistenOpts = {}, aktiv = null }) {
  return `${appKopf()}<div style="flex:1;display:flex;min-height:0">
<nav style="width:56px;background:${RAHMEN.grund};border-right:1px solid ${RAHMEN.linie}"></nav>
<main style="flex:1;position:relative;overflow:hidden">${karte(1084, 852)}
${amOrt('EL', 470, 250, 44, 'EL')}${amOrt('BR', 760, 160, 44, 'BR Sportplatz')}${amOrt('LF', 560, 330, 40, 'LF 1')}
${knopfspalte(c, d, aktiv)}${karteInhalt}</main>
${leiste(c, d, leistenOpts)}</div>`;
}

const objekteLeiste = (c) =>
  `${suchfeld(c, 30, '', 'Objekte suchen')}<div class="aug">Einsatzort</div><div style="font-size:13px">Turnhalle Musterstadt, Schulweg 4</div><div class="aug">Freie Zeichen · 3</div>${['EL', 'BR', 'LF']
    .map((id) => `<div style="display:flex;align-items:center;gap:8px;font-size:13px">${zeichen(id, 28, c.platte)}${K[id][1]}</div>`)
    .join('')}`;

board(
  'A1-Schnellwahl.dc.html',
  'A · Suchen und stempeln: Schnellwahl, Wort „rtw“ · Fükw · Nacht',
  1440,
  900,
  fuekw(NACHT, 30, {
    aktiv: 'zeichen',
    leistenOpts: { inhalt: objekteLeiste(NACHT) },
    karteInhalt: `<div style="position:absolute;top:12px;right:96px">${schnellwahlFeld(NACHT, 30, { begriff: 'rtw' })}</div>
${notiz(NACHT, `${griff(1)} Kartenknopf „Zeichen“ (oder Taste <b>Z</b>) öffnet die Schnellwahl, der Cursor steht im Suchfeld.<br>${griff(2)} „rtw“ tippen, <b>Enter</b> nimmt den ersten Treffer. Gesucht wird in Kürzel, Name und Beschreibung des Wortkatalogs, nicht in DV-102-Geometrie.<br>Ohne Begriff stehen „Zuletzt“ und „Angeheftet“ (Bild A4).`, 40, 560, 380)}`,
  }),
);

// ---------- A2: Stempel aktiv ----------
const modusBand = (c, d, id, n) =>
  `<div style="display:flex;align-items:center;gap:8px;padding:8px 12px;background:${c.auswahl};border-bottom:1px solid ${c.bedien};border-left:3px solid ${c.bedien}">${zeichen(id, 28, c.platte)}<div style="flex:1;display:flex;flex-direction:column"><strong style="font-size:13px">Stempel · ${K[id][1]}</strong><span style="font-size:12px;color:${c.gedaempft}">${n} gesetzt · Tipp auf die Karte setzt</span></div>${knopf(c, d, 'Fertig', 'pri')}</div>`;

board(
  'A2-Stempel.dc.html',
  'A · Stempel aktiv: zwei RTW gesetzt, der dritte folgt dem Zeiger · Fükw · Nacht',
  1440,
  900,
  fuekw(NACHT, 30, {
    leistenOpts: { modusBand: modusBand(NACHT, 30, 'RTW', 2), inhalt: objekteLeiste(NACHT) },
    karteInhalt: `${amOrt('RTW', 330, 420, 40, 'RTW')}${amOrt('RTW', 400, 470, 40, 'RTW')}
<div style="position:absolute;left:520px;top:470px;opacity:.6">${zeichen('RTW', 40)}</div>
<div aria-hidden="true" style="position:absolute;left:540px;top:470px;width:1px;height:40px;background:#111418"></div><div aria-hidden="true" style="position:absolute;left:520px;top:490px;width:40px;height:1px;background:#111418"></div>
<div role="status" style="position:absolute;left:50%;bottom:24px;transform:translateX(-50%);display:flex;align-items:center;gap:12px;padding:8px 12px;background:${NACHT.flaeche2};border:1px solid ${NACHT.linieStark};color:${NACHT.text}"><span style="color:${NACHT.normal}">✓</span>RTW gesetzt${knopf(NACHT, 30, 'Rückgängig', 'txt')}<span style="font-size:12px;color:${NACHT.schwach}"><kbd>Esc</kbd> beendet den Stempel</span></div>
${notiz(NACHT, `${griff(3)} Tipp auf die Karte setzt das Zeichen sofort, ohne Dialog. Der Stempel bleibt, bis „Fertig“ oder <b>Esc</b>; jedes weitere RTW kostet einen Griff.<br>Halbdurchsichtig: das nächste Zeichen am Zeiger. Ein Tipp zu viel nimmt „Rückgängig“ zurück.<br><b>RTW aus „Zuletzt“: Knopf · Kachel · Karte = 3 Griffe.</b>`, 40, 560, 380)}`,
  }),
);

// ---------- A3: danach Eigenschaften in „Auswahl“ ----------
function segReihe(d, werte, gewaehlt) {
  return `<div style="display:flex;flex-wrap:wrap;gap:4px">${werte
    .map((w) => `<button type="button" style="height:${Math.max(d, 30)}px;padding:0 10px;font:inherit;font-size:12px;${w === gewaehlt ? `background:${NACHT.auswahl};border:2px solid ${NACHT.bedien};color:${NACHT.text}` : `background:${NACHT.flaeche};border:1px solid ${NACHT.steuer};color:${NACHT.text}`}">${w}</button>`)
    .join('')}</div>`;
}
const feld = (c, label, wert) =>
  `<label style="display:flex;flex-direction:column;gap:4px"><span class="aug">${label}</span><div style="height:30px;display:flex;align-items:center;padding:0 8px;background:${c.flaeche};border:1px solid ${c.steuer};font-size:13px">${wert}</div></label>`;

board(
  'A3-Eigenschaften.dc.html',
  'A · Danach: Eigenschaften des gesetzten RTW in „Auswahl“ · Fükw · Nacht',
  1440,
  900,
  fuekw(NACHT, 30, {
    leistenOpts: {
      segment: 'Auswahl',
      inhalt: `<div style="display:flex;gap:10px;align-items:center">${zeichen('RTW', 56, NACHT.platte)}<div style="display:flex;flex-direction:column;gap:2px"><strong>RTW 83-1</strong><span style="font-size:12px;color:${NACHT.gedaempft}">Rettungswagen · gesetzt 14:31</span></div></div>
${feld(NACHT, 'Bezeichnung', 'RTW 83-1')}
<div class="aug">Organisation</div>${segReihe(30, ['Feuerwehr', 'HiOrg', 'THW', 'Polizei', 'keine'], 'HiOrg')}
<div class="aug">Zeichen</div><div style="display:flex;gap:6px;flex-wrap:wrap">${knopf(NACHT, 30, 'Zeichen tauschen …')}${knopf(NACHT, 30, 'Anheften')}</div>
<div style="font-size:12px;color:${NACHT.gedaempft}">Weitere Merkmale (Stärke, Farbe, Zustand) unter „Zeichen tauschen“ im Baukasten (Bild K1).</div>
<div style="flex:1"></div><div style="display:flex;gap:6px">${knopf(NACHT, 30, 'Löschen')}</div>`,
    },
    karteInhalt: `${amOrt('RTW', 330, 420, 40, 'RTW 83-1', `outline:2px solid ${NACHT.bedien};outline-offset:2px`)}${amOrt('RTW', 400, 470, 40, 'RTW')}
${notiz(NACHT, `Erst setzen, dann beschreiben: ein Tipp auf das gesetzte Zeichen öffnet „Auswahl“. Bezeichnung und Organisation sind die zwei Felder, die fast jeder ändert; sie stehen offen, nicht hinter „Details“.`, 40, 600, 360)}`,
  }),
);

// ---------- A4: Schnellwahl ohne Begriff, Tag ----------
board(
  'A4-SchnellwahlTag.dc.html',
  'A · Schnellwahl ohne Begriff: „Zuletzt“ und „Angeheftet“ · Fükw · Tag',
  1440,
  900,
  fuekw(TAG, 30, {
    aktiv: 'zeichen',
    leistenOpts: { inhalt: objekteLeiste(TAG) },
    karteInhalt: `<div style="position:absolute;top:12px;right:96px">${schnellwahlFeld(TAG, 30, {})}</div>
${notiz(TAG, `${griff(2)} Ohne Tippen: die Kachel ist der zweite Griff. Ziffern <b>1</b>–<b>8</b> wählen am Fükw ohne Maus.<br>„Zuletzt“ füllt sich beim Setzen (heute schon so, <code>zuletztVerwendet.ts</code>); „Angeheftet“ setzt der Mensch über „Anheften“ in „Auswahl“. Später ergänzt die Organisation eigene Begriffe in den Stammdaten.`, 40, 560, 380)}`,
  }),
  TAG,
);

// ---------- B1: Ort zuerst, Tablet Handschuh ----------
function tablet(c, d, inhalt) {
  return `${appKopf(72)}<div style="flex:1;position:relative;overflow:hidden">${karte(1280, 728)}${amOrt('EL', 380, 200, 56, 'EL')}${amOrt('LF', 520, 280, 52, 'LF 1')}${amOrt('BR', 980, 140, 56, 'BR Sportplatz')}
<div style="position:absolute;top:12px;right:12px;display:flex;flex-direction:column;gap:8px">${kartenknopf(c, d, '+', '')}${kartenknopf(c, d, '−', '')}${kartenknopf(c, d, '✎', 'Zeichnen')}${kartenknopf(c, d, '◩', 'Zeichen')}${kartenknopf(c, d, '▤', 'Leiste')}</div>${inhalt}</div>`;
}
board(
  'B1-OrtZuerst.dc.html',
  'B · Ort zuerst: langer Druck, Schnellwahl am Punkt · Tablet · Handschuh',
  1280,
  800,
  tablet(
    NACHT,
    72,
    `<div aria-hidden="true" style="position:absolute;left:620px;top:420px;width:56px;height:56px;margin:-28px 0 0 -28px;border:3px solid ${NACHT.bedien};border-radius:50%;background:rgba(77,148,214,.15)"></div>
<div role="dialog" aria-label="Hier Zeichen setzen" style="position:absolute;left:660px;top:230px;width:420px;background:${NACHT.flaeche2};border:1px solid ${NACHT.linieStark};box-shadow:0 8px 24px rgba(0,0,0,.45);padding:12px;display:flex;flex-direction:column;gap:10px">
<div style="display:flex;justify-content:space-between;align-items:center"><strong style="font-size:16px">Hier setzen</strong><span class="mono" style="font-size:12px;color:${NACHT.schwach}">52,3741 N · 9,7382 E</span></div>
<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px">${['RTW', 'LF', 'EL', 'BRAND', 'UHS', 'BR', 'GEFAHR', 'ELW'].map((id) => kachel(NACHT, id, 56)).join('')}</div>
${suchfeld(NACHT, 72, '', 'Anderes Zeichen suchen …')}
<div style="display:flex;justify-content:space-between">${knopf(NACHT, 72, 'Eigenes Zeichen …', 'txt')}${knopf(NACHT, 72, 'Abbrechen')}</div></div>
${notiz(NACHT, `${griff(1)} Langer Druck (Finger) oder Rechtsklick auf die Karte öffnet die Schnellwahl am Punkt, Kacheln in Handschuhgröße (72 px).<br>${griff(2)} Tipp auf eine Kachel setzt das Zeichen genau dort. <b>2 Griffe.</b><br>Das Suchfeld öffnet die Bildschirmtastatur erst beim Tipp hinein, nicht von selbst.<br>Ersetzt den heutigen Dialog „Hier Zeichen setzen“.`, 40, 440, 400)}`,
  ),
);

// ---------- B2: Handy, Blatt von unten ----------
board(
  'B2-Handy.dc.html',
  'B · Handy 390 × 844: Schnellwahl als Blatt von unten · komfortabel · Nacht',
  390,
  844,
  `${appKopf(48)}<div style="flex:1;position:relative;overflow:hidden">${karte(390, 796)}${amOrt('EL', 120, 140, 40, 'EL')}
<div aria-hidden="true" style="position:absolute;left:200px;top:250px;width:44px;height:44px;margin:-22px 0 0 -22px;border:3px solid ${NACHT.bedien};border-radius:50%;background:rgba(77,148,214,.15)"></div>
<div role="dialog" aria-label="Hier Zeichen setzen" style="position:absolute;left:0;right:0;bottom:0;height:430px;background:${NACHT.flaeche2};border-top:1px solid ${NACHT.linieStark};padding:8px 16px 16px;display:flex;flex-direction:column;gap:12px">
<div aria-hidden="true" style="align-self:center;width:40px;height:4px;background:${NACHT.steuer}"></div>
<div style="display:flex;justify-content:space-between;align-items:center"><strong style="font-size:16px">Hier setzen</strong>${knopf(NACHT, 48, '✕', 'txt')}</div>
${suchfeld(NACHT, 48, '', 'Zeichen suchen …')}
<div class="aug">Zuletzt · Angeheftet</div>
<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px">${['RTW', 'LF', 'EL', 'BRAND', 'UHS', 'BR', 'GEFAHR', 'ELW'].map((id) => kachel(NACHT, id, 44)).join('')}</div>
${knopf(NACHT, 48, 'Eigenes Zeichen zusammensetzen …', 'txt', 'padding:0')}
</div></div>`,
);

// ---------- C1: Stempelleiste ----------
board(
  'C1-Stempelleiste.dc.html',
  'C · Stempelleiste am Kartenrand, RTW gewählt · Tablet · Handschuh',
  1280,
  800,
  tablet(
    NACHT,
    72,
    `<div role="toolbar" aria-label="Stempelleiste" aria-orientation="vertical" style="position:absolute;left:12px;top:12px;bottom:12px;width:96px;background:${NACHT.flaeche2};border:1px solid ${NACHT.linieStark};padding:6px;display:flex;flex-direction:column;gap:6px">
${['RTW', 'LF', 'EL', 'BRAND', 'UHS', 'BR', 'GEFAHR'].map((id, i) => kachel(NACHT, id, 48, { aktiv: i === 0 })).join('')}
<button type="button" aria-label="Weitere Zeichen" style="min-height:56px;background:${NACHT.flaeche};border:1px dashed ${NACHT.steuer};color:${NACHT.text};font:inherit;font-size:20px">＋</button></div>
${amOrt('RTW', 300, 470, 52, 'RTW')}
<div style="position:absolute;left:420px;top:500px;opacity:.6">${zeichen('RTW', 52)}</div>
<div role="status" style="position:absolute;left:50%;bottom:24px;transform:translateX(-50%);display:flex;align-items:center;gap:12px;padding:8px 12px;background:${NACHT.flaeche2};border:1px solid ${NACHT.linieStark}">Stempel · Rettungswagen · 1 gesetzt${knopf(NACHT, 72, 'Fertig', 'pri')}</div>
${notiz(NACHT, `${griff(1)} Kachel in der Leiste ${griff(2)} Tipp auf die Karte. <b>2 Griffe</b>, auch ohne Menü.<br>Preis: eine dauerhafte Fläche von 96 px links auf der Karte, die ohnehin voll ist; am Handy nicht unterzubringen. „＋“ öffnet die Schnellwahl aus A.<br>Alternative: Leiste nur im Modus „Zeichen“ sichtbar, dann ist es A mit festem Platz.`, 720, 230, 400)}`,
  ),
);

// ---------- K1: Baukasten „Eigenes Zeichen“ ----------
function chip(c, text, an = false) {
  return `<button type="button" style="height:30px;padding:0 10px;font:inherit;font-size:12px;${an ? `background:${c.auswahl};border:2px solid ${c.bedien}` : `background:${c.flaeche};border:1px solid ${c.steuer}`};color:${c.text}">${text}</button>`;
}
function schritt(c, n, titel, inhalt, offen = true) {
  return `<section style="display:flex;flex-direction:column;gap:8px;padding:10px 0;border-top:1px solid ${c.linie}"><div style="display:flex;gap:8px;align-items:baseline"><span class="mono" style="color:${c.bedienText}">${n}</span><strong>${titel}</strong></div>${offen ? inhalt : ''}</section>`;
}
board(
  'K1-Baukasten.dc.html',
  'Allen gemeinsam · „Eigenes Zeichen zusammensetzen …“: Baukasten in Fachsprache · Fükw · Nacht',
  1440,
  900,
  `${appKopf()}<div style="flex:1;position:relative;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center">
<div role="dialog" aria-label="Eigenes Zeichen" style="width:820px;background:${NACHT.flaeche2};border:1px solid ${NACHT.linieStark};display:flex;flex-direction:column">
<div style="display:flex;justify-content:space-between;align-items:center;padding:12px 16px;border-bottom:1px solid ${NACHT.linie}"><strong style="font-size:16px">Eigenes Zeichen</strong><span style="font-size:12px;color:${NACHT.schwach}">Vorlage: Schnelleinsatzgruppe (SEG)</span></div>
<div style="display:flex">
<div style="width:220px;padding:16px;border-right:1px solid ${NACHT.linie};display:flex;flex-direction:column;align-items:center;gap:8px">${zeichen('SEG', 140, NACHT.platte)}<span style="font-size:13px;text-align:center">Gruppe · Sanität · Hilfsorganisation</span><span style="font-size:12px;color:${NACHT.gedaempft};text-align:center">Die Vorschau zeichnet bei jedem Griff neu; was nicht zeichnet, wird nicht angeboten.</span></div>
<div style="flex:1;padding:0 16px 8px">
${schritt(NACHT, '1', 'Was ist es?', `<div style="display:flex;flex-wrap:wrap;gap:4px">${['Einheit', 'Fahrzeug', 'Stelle', 'Person', 'Führung', 'Gefahr', 'Ereignis', 'Maßnahme', 'Gebäude', 'nur Symbol'].map((t) => chip(NACHT, t, t === 'Einheit')).join('')}</div>`)}
${schritt(NACHT, '2', 'Aufgabe', `${suchfeld(NACHT, 30, '', 'Aufgabe suchen: Sanität, Bergung, Betreuung …')}<div style="display:flex;flex-wrap:wrap;gap:4px">${['Sanität', 'Arzt', 'Betreuung', 'Brandbekämpfung', 'Bergung', 'Wasserrettung', 'Führung', 'Logistik', 'ABC', 'Pumpen'].map((t) => chip(NACHT, t, t === 'Sanität')).join('')}</div>`)}
${schritt(NACHT, '3', 'Organisation', `<div style="display:flex;flex-wrap:wrap;gap:4px">${['Feuerwehr', 'HiOrg', 'THW', 'Polizei', 'Führung', 'keine'].map((t) => chip(NACHT, t, t === 'HiOrg')).join('')}</div>`)}
${schritt(NACHT, '4', 'Stärke', `<div style="display:flex;flex-wrap:wrap;gap:4px">${['Trupp', 'Staffel', 'Gruppe', 'Zug', 'Verband'].map((t) => chip(NACHT, t, t === 'Gruppe')).join('')}</div>`)}
${schritt(NACHT, '+', 'Mehr: Zustand, Farbe, freies Symbol', '', false)}
</div></div>
<div style="display:flex;justify-content:space-between;align-items:center;padding:12px 16px;border-top:1px solid ${NACHT.linie}"><label style="display:flex;gap:6px;align-items:center;font-size:13px"><input type="checkbox" checked> in der Schnellwahl anheften</label><div style="display:flex;gap:8px">${knopf(NACHT, 30, 'Abbrechen')}${knopf(NACHT, 30, 'Stempeln', 'pri')}</div></div>
</div>
${notiz(NACHT, `Der heutige Picker fragt in DV-102-Geometrie (20 Grundzeichen, 40 Symbole, Details zugeklappt). Der Baukasten fragt in der Reihenfolge, in der eine Führungskraft denkt, mit Wörtern statt Formen, und startet bei einer Vorlage aus dem Wortkatalog. Er ist der seltene Weg; der häufige ist die Schnellwahl.`, 40, 640, 240)}
</div>`,
);

// ---------- V: Griffe im Vergleich ----------
const zeile = (c, cells, kopf = false) =>
  `<tr>${cells.map((x, i) => `<${kopf ? 'th' : 'td'} style="text-align:${i === 0 ? 'left' : 'center'};padding:10px 14px;border-bottom:1px solid ${c.linie};${kopf ? `font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:${c.schwach}` : ''}">${x}</${kopf ? 'th' : 'td'}>`).join('')}</tr>`;
board(
  'V-Griffe.dc.html',
  'Vergleich: Griffe bis zum gesetzten Zeichen',
  1440,
  900,
  `<div style="padding:40px;display:flex;flex-direction:column;gap:20px">
<h1 style="margin:0;font-size:22px">Griffe bis zum gesetzten Zeichen</h1>
<p style="margin:0;color:${NACHT.gedaempft};max-width:900px">Ein Griff ist ein Klick, Tipp oder Druck auf eine Taste; Tippen eines Worts zählt als ein Griff. Akzeptanzkriterium LLH-2304: das häufigste Zeichen in höchstens drei Griffen.</p>
<table style="border-collapse:collapse;font-size:15px;max-width:1200px"><thead>${zeile(NACHT, ['Fall', 'Heute', 'A · Suchen und stempeln', 'B · Ort zuerst', 'C · Stempelleiste'], true)}</thead><tbody>
${zeile(NACHT, [`${zeichen('RTW', 28, NACHT.platte)} RTW, erstes Mal`, '<b style="color:#ff6b6b">10</b><br><span style="font-size:12px">Zeichnen · Weitere · Landfahrzeug · Details · Fachaufgabe ×2 · Organisation ×2 · Platzieren · Karte</span>', '<b>4</b><br><span style="font-size:12px">Zeichen · „rtw“ · Enter · Karte</span>', '<b>4</b><br><span style="font-size:12px">Druck · Suchfeld · „rtw“ · Treffer</span>', '<b>5</b><br><span style="font-size:12px">+ · „rtw“ · Treffer · Karte</span>'])}
${zeile(NACHT, [`${zeichen('RTW', 28, NACHT.platte)} RTW, schon einmal gesetzt`, '<b>3</b><br><span style="font-size:12px">Zeichnen · „Zuletzt“-Kachel · Karte</span>', '<b>3</b><br><span style="font-size:12px">Zeichen · Kachel · Karte</span>', '<b>2</b><br><span style="font-size:12px">langer Druck · Kachel</span>', '<b>2</b><br><span style="font-size:12px">Kachel · Karte</span>'])}
${zeile(NACHT, [`${zeichen('RTW', 28, NACHT.platte)} fünf RTW hintereinander`, '<b style="color:#ff6b6b">22</b><br><span style="font-size:12px">10 + 4 × 3 über „Zuletzt“</span>', '<b>8</b><br><span style="font-size:12px">4 + 4 weitere Tipps</span>', '<b>12</b><br><span style="font-size:12px">4 + 4 × 2</span>', '<b>9</b><br><span style="font-size:12px">5 + 4 weitere Tipps</span>'])}
${zeile(NACHT, [`${zeichen('BOOT', 28, NACHT.platte)} Zeichen ohne Katalogwort<br><span style="font-size:12px">Wasserrettungstrupp HiOrg</span>`, '<b>11</b>', '<b>8</b><br><span style="font-size:12px">Zeichen · Eigenes … · Was · Aufgabe · Org · Stärke · Stempeln · Karte</span>', '<b>7</b><br><span style="font-size:12px">ohne Karte, der Punkt steht</span>', '<b>8</b>'])}
${zeile(NACHT, ['Neue Dauerfläche auf der Karte', '—', 'nein (ein Kartenknopf)', 'nein', '<b>ja</b>, 96 px am Rand'])}
${zeile(NACHT, ['Maus · Finger · Handschuh', 'mäßig · schlecht · schlecht', 'gut · gut · gut', 'mäßig · gut · gut', 'gut · gut · gut'])}
</tbody></table>
<p style="margin:0;color:${NACHT.gedaempft};max-width:900px">Empfehlung aus Phase 1: A als Hauptweg, B als zweite Tür in dieselbe Schnellwahl; C nur, wenn sich an der Übungslage zeigt, dass der Kartenknopf zu weit weg ist.</p>
</div>`,
);

// ---------- canvas.json ----------
const reihen = [
  ['A1-Schnellwahl.dc.html', 'A2-Stempel.dc.html'],
  ['A3-Eigenschaften.dc.html', 'A4-SchnellwahlTag.dc.html'],
  ['B1-OrtZuerst.dc.html', 'B2-Handy.dc.html'],
  ['C1-Stempelleiste.dc.html', 'K1-Baukasten.dc.html'],
  ['V-Griffe.dc.html'],
];
const canvas = {
  v: 3,
  createdOnFiles: { v: 1, at: '2026-12-10T14:00:00Z' },
  title: 'Taktische Zeichen setzen (LLH-2304)',
  launch: { view: 'canvas' },
  pages: [],
  boards: {},
  order: [],
  notes: {
    titel: { x: 0, y: -300, text: 'Taktische Zeichen setzen: drei Abläufe, ein Wortkatalog, Stempel bis „Fertig“', kind: 'title1', maxW: 2960 },
  },
  designSystems: [
    { title: 'Lifeline Hub', namespace: 'lifeline-hub', artifact: 'https://claude.ai/artifact/DKJZJmJyX8CkE4dBJAPyF5', version: null, copiedAt: '2026-12-10T14:00:00Z' },
  ],
};
let y = 0;
for (const reihe of reihen) {
  let x = 0;
  let hoehe = 0;
  for (const datei of reihe) {
    const b = boards.find((b) => b.datei === datei);
    canvas.boards[datei] = { x, y, w: b.w, h: b.h, title: b.titel };
    canvas.order.push(datei);
    x += b.w + 80;
    hoehe = Math.max(hoehe, b.h);
  }
  y += hoehe + 120;
}
writeFileSync(join(OUT, 'canvas.json'), JSON.stringify(canvas, null, 2) + '\n');
console.log(boards.map((b) => b.datei).join('\n'));
