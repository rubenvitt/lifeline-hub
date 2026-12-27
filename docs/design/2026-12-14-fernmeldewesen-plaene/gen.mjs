#!/usr/bin/env node
// Erzeugt die Zeichenflächen des Entwurfs LLH-2309 (Funkplan, Fernmeldeskizze, Kommunikationsplan)
// als .dc.html. Farben aus ../design-system/project/tokens.json (Nacht/Tag). Daten sind die der
// Übungslage Starkregen Musterstadt (crates/lifeline-fachmodule/src/demo/szenario.rs), ergänzt, wo das Bild eine Lücke zeigt.
// Aufruf: node gen.mjs  (schreibt nach project/).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HIER = dirname(fileURLToPath(import.meta.url));
const OUT = join(HIER, 'project');
mkdirSync(OUT, { recursive: true });

const tokens = JSON.parse(readFileSync(join(HIER, '../design-system/project/tokens.json'), 'utf8'));
const rolle = (name, modus) => tokens.color.tokens.find((t) => t.name === `rolle-${name}`).value[modus];
const farben = (m) => ({
  modus: m,
  grund: rolle('grund', m), flaeche: rolle('flaeche', m), flaeche2: rolle('flaeche2', m),
  linie: rolle('linie', m), linieStark: rolle('linie-stark', m), text: rolle('text', m),
  gedaempft: rolle('gedaempft', m), schwach: rolle('schwach', m), bedien: rolle('bedien', m),
  steuer: rolle('steuer-rahmen', m), auswahl: rolle('auswahl-flaeche', m),
  achtung: rolle('achtung', m), luecke: rolle('luecke-zeile', m), achtungFlaeche: rolle('achtung-flaeche', m),
  flaeche3: m === 'nacht' ? '#27292b' : '#dbdcde',
  bedienText: m === 'nacht' ? '#8ec2f0' : '#114577',
  aufBedien: m === 'nacht' ? '#08090b' : '#ffffff',
  normal: m === 'nacht' ? '#7ddc4a' : '#155234',
});
const NACHT = farben('nacht');
const TAG = farben('tag');
const RAHMEN = { grund: '#0c0e11', linie: '#22262b', text: '#e8ebee', gedaempft: '#a0a8b1' };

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
@font-face{font-family:"LFH Archivo";src:url("ds/lifeline-hub/fonts/lfh-archivo-700.woff2") format("woff2");font-weight:700}
@font-face{font-family:"LFH Mono";src:url("ds/lifeline-hub/fonts/lfh-jetbrains-mono-500.woff2") format("woff2");font-weight:500}
@font-face{font-family:"Einsatzzeichen Sans";src:url("ds/lifeline-hub/fonts/einsatzzeichen-sans-500.woff2") format("woff2");font-weight:500}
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

const boards = [];
function board(datei, titel, w, h, inhalt, c = NACHT, notizen = []) {
  const band = notizen.length ? 170 : 0;
  const unten = notizen.length
    ? `<div style="height:${band}px;flex-shrink:0;background:#2a2d31;display:flex;gap:20px;padding:20px 24px;box-sizing:border-box;align-items:flex-start">${notizen.map((t) => notiz(t)).join('')}</div>`
    : '';
  writeFileSync(
    join(OUT, datei),
    `${kopf(titel, c)}<div style="width:${w}px;height:${h + band}px;font-family:'LFH Archivo',system-ui,sans-serif;font-size:14px;color:${c.text};display:flex;flex-direction:column;overflow:hidden">
<div style="width:${w}px;height:${h}px;flex-shrink:0;background:${c.grund};display:flex;flex-direction:column;overflow:hidden;position:relative">
${inhalt}
</div>${unten}
</div>
${fuss}`,
  );
  boards.push({ datei, titel, w, h: h + band });
}

/** Notiz an der Fläche: Erläuterung, nicht Oberfläche. */
function notiz(text) {
  return `<div style="flex:1;padding:10px 12px;background:#fff7d6;color:#3a2f00;border:1px solid #c9a227;font-size:13px;line-height:1.45">${text}</div>`;
}

function knopf(c, label, art = 'sek', extra = '') {
  const st =
    art === 'pri'
      ? `background:${c.bedien};color:${c.aufBedien};border:1px solid ${c.bedien};font-weight:600`
      : art === 'txt'
        ? `background:transparent;color:${c.bedienText};border:1px solid transparent;padding:0 4px`
        : `background:${c.flaeche2};color:${c.text};border:1px solid ${c.steuer};font-weight:600`;
  return `<button type="button" style="height:32px;padding:0 14px;font:inherit;font-size:13px;${st};display:inline-flex;align-items:center;gap:6px;cursor:pointer;box-sizing:border-box;white-space:nowrap;${extra}">${label}</button>`;
}

const mono = (t, extra = '') => `<span class="mono" style="${extra}">${t}</span>`;

/** Lücke am Ort: gestrichelter Rahmen in Achtung, Wort immer dabei, Klick öffnet die Eingabe. */
function luecke(c, wort, extra = '') {
  return `<button type="button" style="display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 8px;background:${c.luecke};border:1px dashed ${c.achtung};color:${c.achtung};font:inherit;font-size:12px;font-weight:600;cursor:pointer;white-space:nowrap;${extra}"><span aria-hidden="true">+</span>${wort}</button>`;
}

/** Langsechseck der Sprechgruppe (BBK TZ J.5): „Betriebsart Bezeichnung“. */
function sechseck(c, text, { luecke: istLuecke = false, breite = 150, zusatz = '' } = {}) {
  const h = 26;
  const s = istLuecke ? c.achtung : c.text;
  const f = istLuecke ? c.luecke : c.flaeche;
  const strich = istLuecke ? 'stroke-dasharray="4 3"' : '';
  return `<div style="display:flex;flex-direction:column;align-items:center;gap:2px"><svg width="${breite}" height="${h}" viewBox="0 0 ${breite} ${h}" aria-label="Sprechgruppe ${text}"><polygon points="10,0.5 ${breite - 10},0.5 ${breite - 0.5},${h / 2} ${breite - 10},${h - 0.5} 10,${h - 0.5} 0.5,${h / 2}" fill="${f}" stroke="${s}" stroke-width="1" ${strich}/><text x="${breite / 2}" y="${h / 2 + 4}" text-anchor="middle" font-family="Einsatzzeichen Sans, LFH Archivo, sans-serif" font-size="12" font-weight="500" fill="${s}">${text}</text></svg>${
    zusatz ? `<span style="font-size:11px;color:${istLuecke ? c.achtung : c.gedaempft}">${zusatz}</span>` : ''
  }</div>`;
}

// ---------- Rahmen der App (Fükw), nachgebaut nach der laufenden App ----------
function appRahmen(c, { titel = 'Fernmeldewesen', reiter = 'Kommunikationsplan', aktionen = '', inhalt = '' }) {
  const rail = [
    ['FÜHRUNG', '⌂'], ['KRÄFTE', '⛟'], ['BETROFFENE', '☰'], ['LAGE', '▦'], ['KOMMUNIKATION', '✉'],
  ]
    .map(
      ([w, s]) =>
        `<div style="height:62px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;font-size:10px;letter-spacing:.06em;font-weight:600;color:${w === 'KOMMUNIKATION' ? RAHMEN.text : RAHMEN.gedaempft};${w === 'KOMMUNIKATION' ? `background:#151b24;border-left:3px solid ${NACHT.bedien}` : ''}"><span aria-hidden="true" style="font-size:16px">${s}</span>${w}</div>`,
    )
    .join('');
  const sub = c.modus === 'nacht' ? { g: '#101215', t: RAHMEN.text, d: RAHMEN.gedaempft, a: '#1b1f24' } : { g: '#f2f3f5', t: '#111418', d: '#4a525b', a: '#dfe2e6' };
  const subnav = [
    ['Chat', 'Nachrichten im Einsatz'],
    ['Erinnerungen', 'Termine, Fristen'],
    ['Meldungen', 'Eingang, Ausgang'],
    ['Fernmeldewesen', 'Kommunikationsplan, Funkplan, Skizze'],
    ['Informationstelefon', 'Bürgeranrufe, Rückrufe'],
  ]
    .map(
      ([t, u]) =>
        `<div style="padding:10px 12px 10px 22px;${t === 'Fernmeldewesen' ? `background:${sub.a};border-left:2px solid ${c.bedien}` : ''}"><div style="font-size:14px;color:${sub.t}">${t}</div><div style="font-size:12px;color:${sub.d}">${u}</div></div>`,
    )
    .join('');
  const tabs = ['Kommunikationsplan', 'Funkplan', 'Fernmeldeskizze']
    .map(
      (t) =>
        `<div style="height:30px;padding:0 10px;display:flex;align-items:center;font-size:13px;${t === reiter ? `background:${c.auswahl};border:1px solid ${c.bedien};color:${c.bedienText}` : `color:${c.text};border:1px solid transparent`}">${t}</div>`,
    )
    .join('');
  return `<header style="height:52px;flex-shrink:0;background:${RAHMEN.grund};border-bottom:1px solid ${RAHMEN.linie};display:flex;align-items:center;color:${RAHMEN.text};gap:14px;padding-right:16px">
<div style="width:90px;height:52px;display:flex;align-items:center;justify-content:center;border-right:1px solid ${RAHMEN.linie}"><div aria-hidden="true" style="width:12px;height:12px;background:#a8071a"></div></div>
<span class="mono" style="font-size:13px">E-2026-0001</span><span style="font-size:11px;font-weight:700;background:#6d28d9;color:#fff;padding:1px 5px">ÜBUNG</span>
<strong style="font-size:15px;margin-left:8px">ÜBUNG – Starkregen Musterstadt</strong>
<div style="flex:1"></div><span class="mono" style="font-size:15px">14:32</span>
</header>
<div style="height:22px;flex-shrink:0;background:repeating-linear-gradient(135deg,#5b21b6 0 10px,#6d28d9 10px 20px);color:#fff;font-size:12px;font-weight:700;letter-spacing:.14em;display:flex;align-items:center;justify-content:center">ÜBUNG</div>
<div style="flex:1;display:flex;min-height:0">
<nav style="width:90px;flex-shrink:0;background:${RAHMEN.grund};border-right:1px solid ${RAHMEN.linie}">${rail}</nav>
<nav style="width:207px;flex-shrink:0;background:${sub.g};border-right:1px solid ${c.linie}"><div class="aug" style="padding:14px 12px;color:${sub.d}">Kommunikation</div>${subnav}</nav>
<main style="flex:1;min-width:0;display:flex;flex-direction:column;background:${c.grund}">
<div style="height:44px;flex-shrink:0;display:flex;align-items:center;gap:12px;padding:0 24px;border-bottom:1px solid ${c.linie}">
<span style="font-size:13px;color:${c.gedaempft}">Einsätze › ÜBUNG – Starkregen Musterstadt ›</span><strong style="font-size:16px">${titel}</strong><div style="flex:1"></div>${aktionen}</div>
<div style="display:flex;gap:2px;padding:12px 24px 0">${tabs}</div>
<div style="flex:1;min-height:0;position:relative;padding:12px 24px 0;display:flex;flex-direction:column">${inhalt}</div>
</main></div>`;
}

/** Werkzeugzeile über jedem Plan: Fassung, Stand, Lücken, Ausschnitt. */
function planKopf(c, { ausschnitt = 'Gesamt', nurLuecken = false, luecken = 7 } = {}) {
  return `<div style="display:flex;align-items:center;gap:14px;padding-bottom:10px;border-bottom:1px solid ${c.linie};font-size:13px">
<span><span class="aug">Fassung</span> ${mono('3')} <span style="color:${c.gedaempft}">gültig ab</span> ${mono('14.12. 13:05')}</span>
<span style="color:${c.gedaempft}">seitdem ${mono('2')} Änderungen · Stand ${mono('14:32')}</span>
<div style="flex:1"></div>
<span style="display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 8px;background:${c.achtungFlaeche};border:1px solid ${c.achtung};color:${c.achtung};font-weight:600">${mono(String(luecken))} Lücken <span aria-hidden="true">‹ ›</span></span>
<label style="display:inline-flex;align-items:center;gap:6px"><span style="width:28px;height:16px;border:1px solid ${c.steuer};background:${nurLuecken ? c.bedien : c.flaeche2};position:relative;display:inline-block"><span style="position:absolute;top:1px;${nurLuecken ? 'right:1px' : 'left:1px'};width:12px;height:12px;background:${nurLuecken ? c.aufBedien : c.gedaempft}"></span></span>Nur Lücken</label>
<span style="display:inline-flex;align-items:center;gap:8px;height:28px;padding:0 8px;border:1px solid ${c.steuer};background:${c.flaeche}"><span class="aug">Ausschnitt</span>${ausschnitt} <span aria-hidden="true" style="color:${c.gedaempft}">▾</span></span>
</div>`;
}

// ---------- Kommunikationsplan als Organigramm (FwDV 800, Anlage 1) ----------
const zeile = (c, label, wert) =>
  `<div style="display:flex;gap:8px;align-items:center;min-height:22px"><span style="width:62px;flex-shrink:0;font-size:12px;color:${c.gedaempft}">${label}</span><span style="min-width:0">${wert}</span></div>`;
const trenner = (c) => `<div style="border-top:1px dotted ${c.linieStark};margin:4px 0"></div>`;

function kasten(c, { aug, name, inhalt, breite, hervor = false, extra = '' }) {
  return `<div style="width:${breite}px;box-sizing:border-box;background:${c.flaeche};border:${hervor ? `2px solid ${c.bedien}` : `1px solid ${c.linieStark}`};${extra}">
<div style="padding:6px 10px;border-bottom:1px solid ${c.linie};display:flex;align-items:baseline;gap:8px"><span class="aug">${aug}</span><strong style="font-size:14px">${name}</strong></div>
<div style="padding:6px 10px 8px;font-size:13px">${inhalt}</div></div>`;
}

/** Einheit im Abschnittskasten: Name, Rufname, abweichende Sprechgruppe; Lücken am Ort. */
function einheit(c, name, rufname, { sg = '', aktiv = false } = {}) {
  return `<div style="display:flex;flex-direction:column;gap:2px;padding:4px 6px;margin:0 -6px;${aktiv ? `background:${c.auswahl};outline:2px solid ${c.bedien}` : ''}"><span style="font-size:13px">${name}</span><span style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">${rufname}${sg}</span></div>`;
}
const sgMarke = (c, t) => `<span class="mono" style="font-size:11px;padding:0 4px;border:1px solid ${c.linieStark};color:${c.gedaempft}">${t}</span>`;

function organigramm(c, { aktivLogistik = false } = {}) {
  const B = 250; // Spaltenbreite
  const G = 18; // Fuge
  const leitung = kasten(c, {
    aug: 'Einsatzleitung',
    name: 'Führungsstelle',
    breite: 2 * B + G,
    inhalt: `<div style="display:grid;grid-template-columns:270px 1fr;gap:0 12px">
<div>${zeile(c, 'Leiter', 'Max Mustermann <span style="color:' + c.gedaempft + '">seit 08:15</span>')}${zeile(c, 'Fahrzeug', 'ELW 1')}${zeile(c, 'Rufname', mono('Florian Musterstadt 11-1', 'font-size:13px;white-space:nowrap'))}</div>
<div>${zeile(c, 'Festnetz', mono('0561 123 4567', `color:${c.bedienText}`))}${zeile(c, 'Mobil', luecke(c, 'Mobil'))}${zeile(c, 'E-Mail', mono('el@musterstadt.example', `color:${c.bedienText};font-size:11px`))}</div></div>
${trenner(c)}<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center"><span style="font-size:12px;color:${c.gedaempft};width:62px">Stab</span>${['S1', 'S2', 'S3', 'S4', 'S6'].map((s) => `<span class="mono" style="font-size:12px;padding:0 5px;border:1px solid ${c.linie}">${s}</span>`).join('')}<span style="font-size:12px;color:${c.gedaempft}">S5 Presse: extern ↗</span></div>`,
  });
  const extern = kasten(c, {
    aug: 'Externe Stellen',
    name: '3',
    breite: B + 120,
    extra: `border-style:dashed;margin-bottom:16px;align-self:flex-start`,
    inhalt: `${einheit(c, 'ILS Musterstadt <span style="color:' + c.gedaempft + '">· Leitstelle</span>', `${mono('0561 7000 112', `color:${c.bedienText}`)}<span style="font-size:12px;color:${c.gedaempft}">Lagedienst</span>`)}
${trenner(c)}${einheit(c, 'Ordnungsamt Musterstadt <span style="color:' + c.gedaempft + '">· Behörde</span>', luecke(c, 'Verbindung'))}
${trenner(c)}${einheit(c, 'S5 Presse- und Medienarbeit', mono('presse@musterstadt.example', `color:${c.bedienText};font-size:12px`))}
<div style="margin-top:6px">${knopf(c, '+ Externe Stelle', 'txt')}</div>`,
  });

  const abschnitt = (ea, name, leiterRuf, tel, einheiten, sg) => `<div style="width:${B}px;display:flex;flex-direction:column;align-items:center">
<div style="width:1px;height:16px;background:${c.linieStark}"></div>
${kasten(c, {
  aug: ea,
  name,
  breite: B,
  inhalt: `<div style="min-height:22px;display:flex;align-items:center">${leiterRuf}</div>${zeile(c, 'Mobil', tel)}${trenner(c)}<div class="aug" style="margin:2px 0 2px">Einheiten</div>${einheiten}`,
})}
<div style="width:1px;height:12px;background:${c.linieStark}"></div>${sg}<div style="width:1px;height:14px;border-left:1px dashed ${c.linieStark}"></div></div>`;

  const sp = [
    abschnitt(
      'EA 1',
      'Sanitätsdienst',
      mono('Rotkreuz Musterstadt 1/10-1'),
      mono('0170 555 0101', `color:${c.bedienText}`),
      `${einheit(c, 'Sanitätszug Musterstadt', mono('Musterstadt 64-1'))}${einheit(c, 'Rettungsstaffel', mono('Musterstadt 83-1'))}${einheit(c, 'Sanitätsgruppe UHS <span style="color:' + c.gedaempft + '">· UHS Turnhalle</span>', mono('Rotkreuz Musterstadt 1/11-1'))}`,
      sechseck(c, 'TMO 311_F_SAN', { zusatz: '4 Teilnehmer' }),
    ),
    abschnitt(
      'EA 2',
      'Betreuung',
      mono('Rotkreuz Musterstadt 1/20-1'),
      mono('0170 555 0202', `color:${c.bedienText}`),
      `${einheit(c, 'Betreuungsgruppe', mono('Musterstadt 19-1'))}`,
      sechseck(c, 'TMO 311_F_EL', { zusatz: 'mit der Führungsstelle' }),
    ),
    abschnitt(
      'EA 3',
      'Logistik',
      mono('Rotkreuz Musterstadt 1/30-1'),
      luecke(c, 'Mobil'),
      `${einheit(c, 'Logistiktrupp', aktivLogistik ? mono('Musterstadt 93-', `border-bottom:2px solid ${c.bedien}`) : luecke(c, 'Rufname'), { aktiv: aktivLogistik })}`,
      sechseck(c, 'Sprechgruppe fehlt', { luecke: true, zusatz: '+ zuordnen' }),
    ),
    abschnitt(
      'EA 4',
      'Personensuche',
      mono('Rotkreuz Musterstadt 1/40-1'),
      luecke(c, 'Mobil'),
      `${einheit(c, 'Erkundungstrupp Mühlbach', mono('Rotkreuz Musterstadt 1/41-1'), { sg: sgMarke(c, 'DMO 505') })}${einheit(c, 'Rettungshundegruppe', mono('Rotkreuz Musterstadt 1/42-1'))}`,
      sechseck(c, 'TMO 311_F_EL', { zusatz: 'mit der Führungsstelle' }),
    ),
  ];
  const gesamt = 4 * B + 3 * G;
  return `<div style="position:relative;padding-top:14px;width:${gesamt}px">
<div style="display:flex;align-items:stretch;gap:${G}px"><div style="display:flex;flex-direction:column;align-items:center">${leitung}<div style="width:1px;height:12px;background:${c.linieStark}"></div>${sechseck(c, 'TMO 311_F_EL', { zusatz: 'Führung' })}<div style="width:1px;flex:1;min-height:8px;background:${c.linieStark}"></div></div><div style="flex:1;display:flex;align-items:flex-start;margin-top:46px"><div style="flex:1;border-top:1px dashed ${c.linieStark}"></div></div>${extern}</div>
<div style="height:1px;background:${c.linieStark};margin:0 ${B / 2}px"></div>
<div style="display:flex;gap:${G}px">${sp.join('')}</div>
<div style="display:flex;gap:${G}px;margin-top:4px">${['Sanitätsdienst', 'Betreuung', 'Logistik', 'Personensuche'].map((n) => `<div style="width:${B}px;text-align:center">${knopf(c, `+ Einheit`, 'txt', 'height:24px;font-size:12px')}</div>`).join('')}</div>
</div>`;
}

function kommunikationsplanBoard(datei, titel, c, { aktivLogistik = false, notizen = [], extraInhalt = '' } = {}) {
  board(
    datei,
    titel,
    1440,
    900,
    appRahmen(c, {
      aktionen: `${knopf(c, 'Stelle hinzufügen ▾')}${knopf(c, 'Ausgeben …', 'pri')}`,
      inhalt: `${planKopf(c)}<div style="flex:1;min-height:0;overflow:hidden">${organigramm(c, { aktivLogistik })}</div>${extraInhalt}`,
    }),
    c,
    notizen,
  );
}

kommunikationsplanBoard('K1-Kommunikationsplan.dc.html', 'K1 · Kommunikationsplan als Organigramm (FwDV 800, Anl. 1) · Fükw · Nacht', NACHT, {
  notizen: [
    `<b>Kommunikationsplan = Organigramm aller Wege</b> je Führungsebene, wie das Muster der FwDV 800 (Anlage 1): oben Einsatzleitung mit Führungsstelle, rechts gestrichelt die externen Stellen, darunter je Abschnitt ein Kasten mit Leitung, Einheiten und ihrer Sprechgruppe als Langsechseck (BBK TZ J.5). Funk, Telefon und Mail stehen zusammen.`,
    `<b>Lücken am Ort:</b> wo etwas fehlt, steht ein gestricheltes Feld mit Wort („+ Mobil“, „+ Rufname“, „Sprechgruppe fehlt“). Ein Klick öffnet die Eingabe genau dort (Bild K2). Das Paneel „Lücken“ entfällt; Zähler und ‹ › im Kopf springen von Lücke zu Lücke, „Nur Lücken“ blendet Vollständiges aus.`,
  ],
});

kommunikationsplanBoard('K1-Kommunikationsplan-Tag.dc.html', 'K1 · Kommunikationsplan als Organigramm · Fükw · Tag', TAG);

// ---------- K2: Eingabe am Ort ----------
function eingabe(c) {
  const feld = (label, inhalt, fokus = false) =>
    `<div style="display:flex;flex-direction:column;gap:4px"><span style="font-size:12px;color:${c.gedaempft}">${label}</span><div style="height:32px;display:flex;align-items:center;gap:6px;padding:0 8px;background:${c.flaeche};border:${fokus ? 2 : 1}px solid ${fokus ? c.bedien : c.steuer};box-sizing:border-box">${inhalt}</div></div>`;
  const vorschlag = (t, n, aktiv = false) =>
    `<div style="display:flex;justify-content:space-between;padding:5px 8px;${aktiv ? `background:${c.auswahl};border-left:3px solid ${c.bedien}` : 'border-left:3px solid transparent'}">${mono(t)}<span style="font-size:12px;color:${c.gedaempft}">${n}</span></div>`;
  return `<div role="dialog" aria-label="Logistiktrupp" style="width:330px;background:${c.flaeche2};border:1px solid ${c.linieStark};box-shadow:0 8px 24px rgba(0,0,0,.5);padding:12px;display:flex;flex-direction:column;gap:10px">
<div style="display:flex;justify-content:space-between;align-items:baseline"><strong>Logistiktrupp</strong><span style="font-size:12px;color:${c.gedaempft}">EA 3 Logistik</span></div>
${feld('Funkrufname', `${mono('Musterstadt 93-')}<span style="width:1px;height:60%;background:${c.text}"></span>`, true)}
<div style="border:1px solid ${c.linie};background:${c.flaeche};margin-top:-6px">${vorschlag('Musterstadt 93-1', 'LKW Logistik', true)}${vorschlag('Rotkreuz Musterstadt 1/31-1', 'nach EA 3')}</div>
${feld('Sprechgruppe', `${sgMarke(c, 'wie EA 3')}<span style="font-size:12px;color:${c.achtung}">EA 3 hat noch keine</span><div style="flex:1"></div><span style="color:${c.gedaempft}">▾</span>`)}
${feld('Telefon', `<span style="color:${c.schwach}">Mobil oder Festnetz</span>`)}
<div style="display:flex;justify-content:space-between;align-items:center;border-top:1px solid ${c.linie};padding-top:8px"><span style="font-size:12px;color:${c.schwach}"><kbd>Enter</kbd> speichert · <kbd>Esc</kbd></span>${knopf(c, 'Speichern', 'pri')}</div>
</div>`;
}

kommunikationsplanBoard('K2-Eingabe-am-Ort.dc.html', 'K2 · Lücke am Ort schließen: Rufname der Einheit · Fükw · Nacht', NACHT, {
  aktivLogistik: true,
  extraInhalt: `<div style="position:absolute;left:200px;top:318px;z-index:4">${eingabe(NACHT)}</div>`,
  notizen: [
    `<b>Eine Eingabe, ein Datensatz.</b> Was hier steht, gehört der Einheit (Abschnitt, Führungsstelle, externe Stelle) selbst: gespeichert wird über denselben Weg wie in den Kräften. Funkplan, Skizze, Kräfte und Lagekarte zeigen den Rufnamen sofort; es gibt keine Kopie im Plan.<br><br>Vorschläge aus dem Fahrzeug der Einheit und der Rufnamen-Ordnung des Abschnitts (wie heute in der Skizze).`,
    `Dieselbe Eingabe öffnet sich an jeder Lücke, im Organigramm wie in der Funkplan-Tabelle (Bild F1). Umgliedern einer Einheit in einen anderen Abschnitt steht im ⋮ des Kastens und nutzt den Weg der Kräfte (LLH-2541); Ziehen gibt es nicht, am Tablet trifft es zu ungenau.`,
  ],
});

// ---------- F1: Funkplan nach Sprechgruppe (DV 810.3, Anl. 7) ----------
function funkplan(c) {
  const th = (t, w, align = 'left') => `<th style="text-align:${align};padding:8px 10px;width:${w}px;border-bottom:1px solid ${c.linieStark}" class="aug">${t}</th>`;
  const td = (t, extra = '') => `<td style="padding:7px 10px;border-bottom:1px solid ${c.linie};vertical-align:middle;${extra}">${t}</td>`;
  const block = (nr, sg, zweck, bedingung, zeilen) =>
    `<tr><td colspan="6" style="padding:14px 10px 6px;border-bottom:1px solid ${c.linieStark}"><div style="display:flex;align-items:center;gap:12px">${mono(nr, `font-size:15px;color:${c.gedaempft}`)}${sechseck(c, sg, { breite: 140 })}<strong>${zweck}</strong><span style="font-size:12px;color:${c.gedaempft}">${bedingung}</span></div></td></tr>${zeilen}`;
  const z = (lfd, stelle, ruf, rolle, tel, bem = '', luecken = false) =>
    `<tr style="${luecken ? `background:${c.luecke}` : ''}">${td(mono(lfd, `color:${c.gedaempft}`))}${td(stelle)}${td(ruf)}${td(rolle, `color:${rolle === 'leitet' ? c.text : c.gedaempft};font-size:13px`)}${td(tel)}${td(bem, `font-size:13px;color:${c.gedaempft}`)}</tr>`;
  const tel = (t) => mono(t, `color:${c.bedienText}`);
  const mono = (t, extra = '') => `<span class="mono" style="white-space:nowrap;${extra}">${t}</span>`;
  return `<table style="border-collapse:collapse;width:100%;font-size:14px;table-layout:fixed">
<thead><tr>${th('Lfd', 44)}${th('Stelle', 250)}${th('Rufname', 270)}${th('Rolle', 100)}${th('Telefon', 170)}${th('Bemerkung', 'auto')}</tr></thead><tbody>
${block('1', 'TMO 311_F_EL', 'Führung', 'TMO · Gateway', [
  z('a', 'Führungsstelle · ELW 1', mono('Florian Musterstadt 11-1'), 'leitet', tel('0561 123 4567')),
  z('b', 'EA 2 Betreuung', mono('Rotkreuz Musterstadt 1/20-1'), 'Teilnehmer', tel('0170 555 0202')),
  z('c', 'EA 4 Personensuche', mono('Rotkreuz Musterstadt 1/40-1'), 'Teilnehmer', luecke(c, 'Mobil')),
  z('d', 'Betreuungsgruppe', mono('Musterstadt 19-1'), 'Teilnehmer', '—', 'über EA 2'),
].join(''))}
${block('2', 'TMO 311_F_SAN', 'Sanitätsdienst', 'TMO', [
  z('a', 'EA 1 Sanitätsdienst', mono('Rotkreuz Musterstadt 1/10-1'), 'leitet', tel('0170 555 0101'), 'auch in 1'),
  z('b', 'Sanitätszug Musterstadt', mono('Musterstadt 64-1'), 'Teilnehmer', '—'),
  z('c', 'Rettungsstaffel', mono('Musterstadt 83-1'), 'Teilnehmer', '—'),
  z('d', 'Sanitätsgruppe UHS', mono('Rotkreuz Musterstadt 1/11-1'), 'Teilnehmer', '—', 'UHS Turnhalle'),
].join(''))}
${block('3', 'DMO 505', 'Suche Mühlbach', 'DMO · Direktbetrieb', [
  z('a', 'Erkundungstrupp Mühlbach', mono('Rotkreuz Musterstadt 1/41-1'), 'Teilnehmer', '—'),
  `<tr style="background:${c.luecke}">${td('')}${td(luecke(c, 'Teilnehmer: nur einer im Netz'), '')}${td('')}${td('')}${td('')}${td('')}</tr>`,
].join(''))}
<tr><td colspan="6" style="padding:14px 10px 6px;border-bottom:1px solid ${c.linieStark}"><div style="display:flex;align-items:center;gap:12px">${sechseck(c, 'ohne Sprechgruppe', { luecke: true, breite: 160 })}<span style="font-size:13px;color:${c.achtung}">Lücken</span></div></td></tr>
<tr style="background:${c.luecke}">${td('')}${td('EA 3 Logistik')}${td(mono('Rotkreuz Musterstadt 1/30-1'))}${td(luecke(c, 'Sprechgruppe'), '')}${td(luecke(c, 'Mobil'))}${td('')}</tr>
<tr style="background:${c.luecke}">${td('')}${td('Logistiktrupp')}${td(luecke(c, 'Rufname'))}${td('')}${td('—')}${td('über EA 3', `font-size:13px;color:${c.gedaempft}`)}</tr>
</tbody></table>`;
}

board(
  'F1-Funkplan.dc.html',
  'F1 · Funkplan je Sprechgruppe (DV 810.3, Anl. 7) · Fükw · Nacht',
  1440,
  900,
  appRahmen(NACHT, {
    reiter: 'Funkplan',
    aktionen: knopf(NACHT, 'Ausgeben …', 'pri'),
    inhalt: `${planKopf(NACHT)}<div style="flex:1;min-height:0;overflow:hidden">${funkplan(NACHT)}</div>`,
  }),
  NACHT,
  [
    `<b>Funkplan = Tabelle für den Sprechfunker</b>, gegliedert wie das Muster der DV 810.3 (Anlage 7) nach Sprechgruppe bzw. Verkehrskreis: je Gruppe Nummer, Langsechseck, Zweck und Bedingung, darunter die Teilnehmer mit laufendem Buchstaben, wer leitet, Rufname und Telefon.<br><br>Er ersetzt den heutigen Reiter „Sprechgruppen“ (das war schon diese Sicht) und den Baum nach Stelle; der Baum lebt im Organigramm weiter.`,
    `Stellen ohne Sprechgruppe stehen am Ende als eigener Block, Lücken am Ort mit derselben Eingabe wie im Organigramm. Kein Sortieren, kein Filter: die Reihenfolge ist die der Fassung, damit Ausdruck und Schirm gleich zählen.`,
  ],
);

// ---------- V1: Ausgeben (Fassung, Ausschnitt) ----------
function ausgeben(c) {
  const radio = (t, an) =>
    `<label style="display:flex;align-items:center;gap:8px;min-height:28px"><span style="width:14px;height:14px;border:1px solid ${an ? c.bedien : c.steuer};display:inline-flex;align-items:center;justify-content:center">${an ? `<span style="width:8px;height:8px;background:${c.bedien}"></span>` : ''}</span>${t}</label>`;
  const check = (t, an) =>
    `<label style="display:flex;align-items:center;gap:8px;min-height:28px"><span style="width:14px;height:14px;border:1px solid ${an ? c.bedien : c.steuer};background:${an ? c.bedien : 'transparent'};color:${c.aufBedien};font-size:11px;display:inline-flex;align-items:center;justify-content:center">${an ? '✓' : ''}</span>${t}</label>`;
  const aend = (zeichen, t) => `<div style="display:flex;gap:8px;padding:3px 0">${mono(zeichen, `color:${c.gedaempft};width:12px`)}<span>${t}</span></div>`;
  return `<div role="dialog" aria-label="Ausgeben" style="width:640px;background:${c.flaeche2};border:1px solid ${c.linieStark};box-shadow:0 12px 32px rgba(0,0,0,.55)">
<div style="padding:14px 18px;border-bottom:1px solid ${c.linie};display:flex;justify-content:space-between;align-items:baseline"><strong style="font-size:16px">Ausgeben</strong><span style="font-size:13px;color:${c.gedaempft}">wird Fassung ${mono('4')}</span></div>
<div style="padding:14px 18px;display:grid;grid-template-columns:150px 1fr;gap:14px 16px;font-size:14px">
<span class="aug" style="padding-top:6px">Pläne</span><div>${check('Kommunikationsplan', true)}${check('Funkplan', true)}${check('Fernmeldeskizze', false)}</div>
<span class="aug" style="padding-top:6px">Ausschnitt</span><div>${radio('Gesamt', true)}<div style="display:flex;align-items:center;gap:8px">${radio('Abschnitt', false)}<span style="display:inline-flex;align-items:center;gap:8px;height:28px;padding:0 8px;border:1px solid ${c.steuer};background:${c.flaeche}">EA 1 Sanitätsdienst <span style="color:${c.gedaempft}">▾</span></span></div><div style="font-size:12px;color:${c.gedaempft};margin-top:4px">mit Führungsstelle und den Sprechgruppen des Abschnitts</div></div>
<span class="aug" style="padding-top:6px">Gültig ab</span><div><span style="display:inline-flex;align-items:center;height:30px;padding:0 10px;border:1px solid ${c.steuer};background:${c.flaeche}">${mono('14.12.2026 14:45')}</span></div>
<span class="aug" style="padding-top:4px">Seit Fassung 3</span><div style="font-size:13px;border:1px solid ${c.linie};background:${c.flaeche};padding:6px 10px">${aend('+', 'Logistiktrupp · Rufname ' + mono('Musterstadt 93-1'))}${aend('~', 'EA 4 Personensuche · Sprechgruppe ' + mono('DMO 505') + ' → ' + mono('TMO 311_F_EL'))}</div>
<span class="aug" style="padding-top:4px">Lücken</span><div style="font-size:13px;color:${c.achtung}">${mono('7')} offen, darunter EA 3 ohne Sprechgruppe. Sie stehen gestrichelt im Ausdruck.</div>
</div>
<div style="padding:10px 18px;border-top:1px solid ${c.linie};display:flex;justify-content:space-between;align-items:center"><span style="font-size:12px;color:${c.schwach}">Fassung und Änderungen gehen ins ETB</span><div style="display:flex;gap:8px">${knopf(c, 'Abbrechen')}${knopf(c, 'Als PDF')}${knopf(c, 'Ausgeben und drucken', 'pri')}</div></div>
</div>`;
}
function fassungen(c) {
  const f = (nr, zeit, was, aktuell = false) =>
    `<div style="display:flex;align-items:center;gap:12px;padding:8px 10px;border-bottom:1px solid ${c.linie}">${mono(nr, 'width:16px')}<span style="width:100px;flex-shrink:0;white-space:nowrap">${mono(zeit)}</span><span style="flex:1;font-size:13px;color:${c.gedaempft}">${was}</span>${aktuell ? '<span style="font-size:12px">gilt</span>' : knopf(c, 'Ansehen', 'txt', 'height:24px')}</div>`;
  return `<div style="width:420px;background:${c.flaeche};border:1px solid ${c.linieStark}">
<div style="padding:8px 10px;border-bottom:1px solid ${c.linieStark}" class="aug">Fassungen</div>
${f('3', '14.12. 13:05', 'Gesamt · Kommunikationsplan, Funkplan', true)}${f('2', '14.12. 10:40', 'EA 1 Sanitätsdienst · Funkplan')}${f('1', '14.12. 08:30', 'Gesamt · alle drei')}</div>`;
}

board(
  'V1-Ausgeben.dc.html',
  'V1 · Ausgeben: Fassung mit „gültig ab“, Ausschnitt je Abschnitt · Fükw · Nacht',
  1440,
  900,
  appRahmen(NACHT, {
    aktionen: knopf(NACHT, 'Ausgeben …', 'pri'),
    inhalt: `${planKopf(NACHT)}<div style="flex:1;min-height:0;overflow:hidden;opacity:.35">${organigramm(NACHT)}</div>
<div style="position:absolute;inset:0;background:rgba(0,0,0,.35)"></div>
<div style="position:absolute;left:40px;top:60px;z-index:3">${ausgeben(NACHT)}</div>
<div style="position:absolute;left:700px;top:60px;z-index:3">${fassungen(NACHT)}</div>`,
  }),
  NACHT,
  [
    `<b>Ein lebender Plan, Fassungen beim Ausgeben.</b> Am Schirm gilt immer der aktuelle Stand. Wer ausdruckt oder als PDF weitergibt, gibt eine <b>Fassung</b> aus: Nummer, „gültig ab“, Ausschnitt (gesamt oder ein Abschnitt), Liste der Änderungen seit der letzten. Das entspricht „Stand (Datum/Uhrzeit)“ der FwDV 800 und „Gültig ab“ der DV 810.3.`,
    `Lücken halten das Ausgeben nicht auf (im Einsatz zählt der Plan mit Lücke mehr als keiner); sie stehen im Ausdruck gestrichelt. Eine ausgegebene Fassung bleibt lesbar unter „Fassungen“ (Ansehen), ändert sich aber nie.`,
  ],
);

// ---------- Ü: drei Pläne, ein Datensatz ----------
function karte(c, titel, form, quelle, wer, bild, betont = false) {
  return `<div style="width:400px;background:${c.flaeche};border:${betont ? `2px solid ${c.bedien}` : `1px solid ${c.linieStark}`};display:flex;flex-direction:column">
<div style="height:200px;border-bottom:1px solid ${c.linie};display:flex;align-items:center;justify-content:center;background:${c.flaeche2}">${bild}</div>
<div style="padding:14px 16px;display:flex;flex-direction:column;gap:8px"><div style="display:flex;justify-content:space-between;align-items:baseline"><strong style="font-size:18px">${titel}</strong><span class="aug">${form}</span></div>
<div style="font-size:13px;color:${c.gedaempft}">${quelle}</div><div style="font-size:14px;line-height:1.45">${wer}</div></div></div>`;
}
const miniOrg = (c) => `<svg width="300" height="160" viewBox="0 0 300 160" fill="none" stroke="${c.text}" stroke-width="1">
<rect x="100" y="8" width="100" height="30"/><rect x="230" y="8" width="62" height="30" stroke-dasharray="4 3"/><path d="M200 23 H230" stroke-dasharray="4 3"/>
<path d="M150 38 V52"/><polygon points="132,52 168,52 174,60 168,68 132,68 126,60"/><path d="M150 68 V78 M30 78 H270 M30 78 V90 M110 78 V90 M190 78 V90 M270 78 V90"/>
${[0, 1, 2, 3].map((i) => `<rect x="${8 + i * 80}" y="90" width="64" height="44"/><polygon points="${22 + i * 80},142 ${58 + i * 80},142 ${62 + i * 80},148 ${58 + i * 80},154 ${22 + i * 80},154 ${18 + i * 80},148"/>`).join('')}
<rect x="88" y="104" width="64" height="12" fill="${c.luecke}" stroke="${c.achtung}" stroke-dasharray="3 2"/></svg>`;
const miniTabelle = (c) => `<svg width="300" height="160" viewBox="0 0 300 160" fill="none" stroke="${c.text}" stroke-width="1">
${[0, 1].map((b) => `<polygon points="${14},${12 + b * 76} ${64},${12 + b * 76} ${70},${20 + b * 76} ${64},${28 + b * 76} ${14},${28 + b * 76} ${8},${20 + b * 76}"/><path d="M80 ${20 + b * 76} H160" stroke-width="3"/>${[0, 1, 2].map((r) => `<path d="M8 ${40 + b * 76 + r * 12} H292" stroke="${c.linieStark}"/><path d="M14 ${36 + b * 76 + r * 12} H40 M60 ${36 + b * 76 + r * 12} H150 M170 ${36 + b * 76 + r * 12} H240"/>`).join('')}`).join('')}</svg>`;
const miniSkizze = (c) => `<svg width="300" height="160" viewBox="0 0 300 160" fill="none" stroke="${c.text}" stroke-width="1">
<path d="M20 50 H280" stroke-width="3"/><polygon points="120,36 180,36 186,44 180,52 120,52 114,44" fill="${c.flaeche2}"/><path d="M20 120 H200" stroke-width="3"/>
<rect x="30" y="10" width="40" height="26"/><path d="M50 36 V50"/>${[60, 140, 220].map((x) => `<rect x="${x}" y="66" width="40" height="26"/><path d="M${x + 20} 66 V50"/>`).join('')}
${[40, 120].map((x) => `<rect x="${x}" y="134" width="40" height="20"/><path d="M${x + 20} 134 V120"/>`).join('')}<path d="M80 92 V120"/></svg>`;

board(
  'U0-Ueberblick.dc.html',
  'Ü · Drei Pläne, ein Datensatz',
  1440,
  640,
  `<div style="padding:40px 48px;display:flex;flex-direction:column;gap:24px">
<div><div class="aug">LLH-2309 · Entwurf</div><h1 style="margin:6px 0 0;font-size:26px">Drei Pläne, drei Formen, ein Datensatz</h1>
<p style="margin:8px 0 0;color:${NACHT.gedaempft};max-width:980px;font-size:15px;line-height:1.5">Kommunikationsplan, Funkplan und Fernmeldeskizze zeigen dieselben Angaben für verschiedene Leser. Bearbeitet wird am Ort, an dem man liest; gespeichert wird immer im Datensatz der Stelle. So bleibt nichts doppelt, und jede Lücke wird dort geschlossen, wo sie auffällt.</p></div>
<div style="display:flex;gap:28px">
${karte(NACHT, 'Kommunikationsplan', 'Organigramm', 'FwDV 800, Anlage 1 · DV 100 Anl. 6 Punkt 5', 'Alle Wege je Führungsebene: Funk, Telefon, Mail, externe Stellen. <b>Hauptort zum Bearbeiten</b> und erster Reiter. Für S6 und Einsatzleitung.', miniOrg(NACHT), true)}
${karte(NACHT, 'Funkplan', 'Tabelle', 'FwDV 100 Anl. 5 · DV 810.3 Anl. 7', 'Je Sprechgruppe die Teilnehmer, wer leitet, Rufname, Telefon. Für Sprechfunker und Abschnittsleitungen; ersetzt den Reiter „Sprechgruppen“.', miniTabelle(NACHT))}
${karte(NACHT, 'Fernmeldeskizze', 'Schaubild', 'BBK Taktische Zeichen, Anhang J.5', 'Bild der Funkwege mit Sammelschienen. Für den Überblick und als Anlage zu Lagebericht und Befehl. Bleibt, wie sie ist; Lücken auch hier am Element.', miniSkizze(NACHT))}
</div>
<div style="display:flex;align-items:center;gap:16px;border:1px solid ${NACHT.linieStark};background:${NACHT.flaeche};padding:14px 18px;width:1256px;box-sizing:border-box">
<span class="aug" style="width:120px">Ein Datensatz</span>
${['Führungsstelle', 'Abschnitte', 'Einheiten', 'Externe Stellen', 'Sprechgruppen'].map((t) => `<span style="padding:4px 10px;border:1px solid ${NACHT.linie}">${t}</span>`).join('')}
<div style="flex:1"></div><span style="font-size:13px;color:${NACHT.gedaempft}">gemeinsam: Fassung mit „gültig ab“, Ausschnitt je Abschnitt, Lücken am Ort</span></div>
</div>`,
);


// ---------- H1: Handy, Organigramm als Stapel ----------
function handy(c) {
  const zu = (ea, name, ruf, sg, luecken = 0) =>
    `<div style="display:flex;align-items:center;gap:10px;min-height:56px;padding:6px 12px;border-bottom:1px solid ${c.linie};background:${c.flaeche}"><span style="color:${c.gedaempft}">▸</span><div style="flex:1;min-width:0"><div><span class="aug">${ea}</span> <strong>${name}</strong></div><div style="display:flex;gap:6px;align-items:center;margin-top:2px">${mono(ruf, 'font-size:12px')}${sg}</div></div>${luecken ? `<span style="font-size:12px;font-weight:600;color:${c.achtung};border:1px dashed ${c.achtung};padding:0 5px">${luecken}</span>` : ''}</div>`;
  return `<div style="height:48px;flex-shrink:0;background:${RAHMEN.grund};display:flex;align-items:center;gap:10px;padding:0 12px;color:${RAHMEN.text};border-bottom:1px solid ${RAHMEN.linie}"><span style="font-size:18px">‹</span><strong>Kommunikationsplan</strong><div style="flex:1"></div><span class="mono">14:32</span></div>
<div style="display:flex;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid ${c.linie};font-size:12px"><span><span class="aug">Fassung</span> ${mono('3')} · ab ${mono('13:05')}</span><div style="flex:1"></div><span style="font-weight:600;color:${c.achtung};border:1px solid ${c.achtung};background:${c.achtungFlaeche};padding:2px 6px">${mono('7')} Lücken ›</span></div>
<div style="padding:10px 12px;display:flex;flex-direction:column;gap:0">
${kasten(c, { aug: 'Einsatzleitung', name: 'Führungsstelle', breite: 366, inhalt: `${zeile(c, 'Rufname', mono('Florian Musterstadt 11-1', 'font-size:13px'))}${zeile(c, 'Festnetz', mono('0561 123 4567', `color:${c.bedienText}`))}${zeile(c, 'Mobil', luecke(c, 'Mobil'))}` })}
<div style="display:flex;flex-direction:column;align-items:center"><div style="width:1px;height:8px;background:${c.linieStark}"></div>${sechseck(c, 'TMO 311_F_EL')}<div style="width:1px;height:8px;background:${c.linieStark}"></div></div>
<div style="border:1px solid ${c.linieStark}">
${zu('EA 1', 'Sanitätsdienst', 'Rotkreuz Musterstadt 1/10-1', sgMarke(c, 'TMO 311_F_SAN'))}
${zu('EA 2', 'Betreuung', 'Rotkreuz Musterstadt 1/20-1', sgMarke(c, 'TMO 311_F_EL'))}
<div style="background:${c.flaeche};border-bottom:1px solid ${c.linie};padding:8px 12px"><div style="display:flex;align-items:center;gap:10px"><span style="color:${c.gedaempft}">▾</span><span class="aug">EA 3</span> <strong>Logistik</strong></div>
<div style="padding:6px 0 0 22px;font-size:13px">${mono('Rotkreuz Musterstadt 1/30-1', 'font-size:12px')}${zeile(c, 'Mobil', luecke(c, 'Mobil'))}${zeile(c, 'Funk', luecke(c, 'Sprechgruppe'))}<div class="aug" style="margin:6px 0 2px">Einheiten</div>${einheit(c, 'Logistiktrupp', luecke(c, 'Rufname'))}</div></div>
${zu('EA 4', 'Personensuche', 'Rotkreuz Musterstadt 1/40-1', sgMarke(c, 'TMO 311_F_EL'), 1)}
</div>
<div style="margin-top:12px;border:1px dashed ${c.linieStark};background:${c.flaeche}">${zu('Extern', 'Externe Stellen', 'ILS · Ordnungsamt · S5 Presse', '', 1)}</div>
</div>`;
}
board('H1-Handy.dc.html', 'H1 · Kommunikationsplan am Handy: Kästen untereinander · 390 × 844 · Nacht', 390, 844, handy(NACHT));

// ---------- canvas.json ----------
const reihen = [
  ['U0-Ueberblick.dc.html', 'K1-Kommunikationsplan.dc.html'],
  ['K2-Eingabe-am-Ort.dc.html', 'K1-Kommunikationsplan-Tag.dc.html'],
  ['F1-Funkplan.dc.html', 'V1-Ausgeben.dc.html'],
  ['H1-Handy.dc.html'],
];
const canvas = {
  v: 3,
  createdOnFiles: { v: 1, at: '2026-12-14T13:00:00Z' },
  title: 'Fernmeldewesen: drei Pläne (LLH-2309)',
  launch: { view: 'canvas' },
  pages: [],
  boards: {},
  order: [],
  notes: {
    titel: { x: 0, y: -300, text: 'Fernmeldewesen: Kommunikationsplan als Organigramm, Funkplan je Sprechgruppe, Lücken am Ort', kind: 'title1', maxW: 2960 },
  },
  designSystems: [
    { title: 'Lifeline Hub', namespace: 'lifeline-hub', artifact: 'https://claude.ai/artifact/DKJZJmJyX8CkE4dBJAPyF5', version: null, copiedAt: '2026-12-14T13:00:00Z' },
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
