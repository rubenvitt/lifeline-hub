// Prototyp „Lebenslinie“. Inhalte: Übungslage „Starkregen Musterstadt“ aus den Demo-Daten der App.
const el = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const S = {
  licht: 'daemmerung', hand: 'maus', geraet: 'wagen', ansicht: 'ueberblick', akte: null,
  frage: null, filter: 'alle', art: 'Meldung', quittung: null, vergleich: false, jetzt: 1858, nr: 194, entwurf: '', von: '', zeit: '1858', schritt: null, neu: null, tot: false,
};

/* ---------- Dinge ---------- */
const EINHEITEN = [
  { id: 'log', z: 'log', name: 'Logistiktrupp', ea: 'Ohne Abschnitt', st: '0/1/0//1', stand: 'Auf Anfahrt', auftrag: 'Stromerzeuger 8 kVA zur UHS Turnhalle verlegen und anschließen', fz: ['93-1'], kr: 'Exempel M.', rm: 'vor 1 h 40 min' },
  { id: 'san', z: 'san', name: 'Sanitätszug Musterstadt', ea: 'Sanitätsdienst', st: '1/0/5//6', stand: 'Am Einsatzort', auftrag: 'Erkundung Kirchberg: Hangbereich oberhalb der Kirchstraße beobachten', fz: ['11-1'], kr: 'Mustermann M., Platzhalter N.', rm: 'vor 45 min' },
  { id: 'rett', z: 'rett', name: 'Rettungsstaffel', ea: 'Sanitätsdienst', ober: 'san', st: '0/0/4//4', stand: 'Am Einsatzort', fz: ['83-1', '83-2'], kr: 'Probe A., Probe P., Vorlage S., Vorlage F.', rm: 'vor 35 min', gelb: 'Desinfektion nötig' },
  { id: 'sg2', z: 'sangr', name: 'Sanitätsgruppe 2', ea: 'Sanitätsdienst', st: '0/0/0//0', stand: 'Ohne Status', fz: [], kr: '', rm: null, rot: 'Keine Rückmeldung' },
  { id: 'uhsg', z: 'sangr', name: 'Sanitätsgruppe UHS', ea: 'Sanitätsdienst', st: '0/1/1//2', stand: 'In der UHS Turnhalle', fz: ['64-1', '85-1', '85-2'], kr: '', rm: 'vor 15 min' },
  { id: 'betr', z: 'betr', name: 'Betreuungsgruppe', ea: 'Betreuung', st: '0/1/0//1', stand: 'Am Einsatzort', fz: ['19-1'], kr: 'Beispiel J.', rm: 'vor 25 min' },
  { id: 'erk', z: 'erk', name: 'Erkundungstrupp Mühlbach', ea: 'Logistik', st: '0/0/2//2', stand: 'Am Einsatzort', fz: [], kr: 'Muster L., Exempel T.', rm: 'vor 45 min' },
  { id: 'rh', z: 'rh', name: 'Rettungshunde\u00adgruppe', ea: 'Personensuche', st: '0/1/6//7', stand: 'Suche läuft', auftrag: 'Flächensuche am Ostufer des Mühlbachs', fz: [], kr: '', rm: 'vor 13 min' },
  { id: 'rh1', z: 'rht', name: 'RH-Trupp Fläche\u00a01', ea: 'Personensuche', ober: 'rh', st: '0/0/2//2', stand: 'Suche Ostufer', fz: [], kr: '', rm: null, rot: 'Keine Rückmeldung' },
  { id: 'rh2', z: 'rht', name: 'RH-Trupp Fläche\u00a02', ea: 'Personensuche', ober: 'rh', st: '0/0/2//2', stand: 'Ruhezeit', fz: [], kr: '', rm: 'vor 45 min' },
  { id: 'rhm', z: 'rht', name: 'RH-Trupp Mantrailing', ea: 'Personensuche', ober: 'rh', st: '0/0/2//2', stand: 'An der Fußgängerbrücke', fz: [], kr: '', rm: 'vor 33 min' },
];
const FZ = {
  '93-1': ['LKW Logistik', 3], '11-1': ['ELW 1', 4], '83-1': ['RTW', 4], '83-2': ['RTW', 7], '64-1': ['GW-San', 4],
  '85-1': ['KTW', 2], '85-2': ['KTW', 6], '19-1': ['MTW', 4],
};
const FMS = { 1: 'Frei auf Funk', 2: 'Frei auf Wache', 3: 'Auf Anfahrt', 4: 'Am Einsatzort', 5: 'Sprechwunsch', 6: 'Nicht einsatzbereit', 7: 'Patient aufgenommen', 8: 'Am Transportziel' };
const PERSONEN = [
  ['R-012', 'Unbekannt, Emil', '~30', 0, '', null, 1856], ['R-011', 'Exempel, Luise', 'w ~27', 3, 'Verstauchung Sprunggelenk', null, 1852],
  ['R-010', 'Beispiel, Moritz', 'm ~9', 2, 'Platzwunde am Kopf, ansprechbar', 'UHS Turnhalle', 1831], ['R-009', 'Muster, Ida', 'w ~41', 1, 'Bewusstlos, Verdacht auf Schädel-Hirn-Trauma', 'UHS Turnhalle', 1816],
  ['R-008', 'Vorlage, Bernd', 'm ~52', 3, 'Prellungen', null, 1745], ['R-007', 'Platzhalter, Paula', 'w ~88', 4, 'Schwerste Unterkühlung', 'UHS Turnhalle', 1726],
  ['R-006', 'Probe, Frieda', 'w ~34', 3, 'Unterkühlt', 'UHS Turnhalle', 1714], ['R-005', 'Exempel, Karl', 'm ~80', 2, 'Sturz auf der Treppe, Verdacht auf Hüftfraktur', 'UHS Turnhalle', 1656],
  ['R-004', 'Normalverbraucher, Otto', 'm ~45', 3, 'Leichte Schürfwunden', null, 1641], ['R-003', 'Musterfrau, Gisela', 'w ~58', 3, 'Schnittwunde am Bein', 'UHS Turnhalle', 1632],
  ['R-002', 'Beispielmann, Hans', 'm ~71', 2, 'Atemnot nach Kälteexposition', 'UHS Turnhalle', 1621], ['R-001', 'Mustermann, Erika', 'w ~64', 3, 'Unterkühlt, Prellung am Unterarm', 'UHS Turnhalle', 1614],
].map(([id, name, wer, sk, befund, ort, zeit]) => ({ id, name, wer, sk, befund, ort, zeit }));
const SK = ['offen', 'SK I', 'SK II', 'SK III', 'SK IV', 'tot'];

const ETB = [
  [1706, 166, 'Meldung', 'Rettungsstaffel an Einsatzleitung', 'Schwer verletzte Person aus dem Keller Mühlbachweg 34 geborgen, Transport in die UHS Turnhalle.', 'Sofortmeldung'],
  [1804, 181, 'Meldung', 'System an Leitstelle Musterstadt', 'Nachforderung: 2× RTW', 'Nachforderung'],
  [1808, 182, 'Anordnung', 'Einsatzleitung an Sanitätszug Musterstadt', 'Erkundung Kirchberg: Hangbereich oberhalb der Kirchstraße beobachten und Veränderungen sofort melden.', 'Auftrag 5'],
  [1813, 183, 'Meldung', 'RH-Trupp Fläche 2 an Einsatzleitung', 'Westufer bis zum Wehr abgesucht, ohne Befund. Hund in Ruhezeit.', ''],
  [1818, 184, 'Meldung', 'Erkundungstrupp Mühlbach an Einsatzleitung', 'Logistik EA 3 übernommen, Stromerzeuger an der UHS Turnhalle läuft.', ''],
  [1823, 185, 'Meldung', 'Betreuungsstelle Gesamtschule', '71 untergebracht, vorher 38, Kapazität 150.', ''],
  [1825, 186, 'Meldung', 'RH-Trupp Mantrailing an Einsatzleitung', 'Spur vom Wohnhaus bis zum Mühlbachufer verfolgt, sie endet an der Fußgängerbrücke.', ''],
  [1828, 187, 'Meldung', 'Rettungsstaffel an Einsatzleitung', 'RTW Musterstadt 83-2 mit Patientin auf dem Weg ins Krankenhaus, RTW 83-1 am Marktplatz.', ''],
  [1833, 188, 'Entscheidung', 'Einsatzleitung', 'Weitere Sanitätsgruppe über die Leitstelle nachgefordert. Die Betreuung richtet zusätzliche Plätze in der Gesamtschule ein.', ''],
  [1836, 189, 'Anordnung', 'Einsatzleitung an RH-Trupp Fläche 1', 'Flächensuche am Ostufer des Mühlbachs zwischen Fußgängerbrücke und Wehr, Befund sofort melden.', 'Auftrag 6'],
  [1838, 190, 'Meldung', 'Betreuungsgruppe an Einsatzleitung', 'Gesamtschule: 71 Personen in Betreuung, Verpflegung für den Abend angefordert.', ''],
  [1845, 191, 'Meldung', 'Rettungshundegruppe an Einsatzleitung', 'Fläche 1 sucht am Ostufer, Fläche 2 in Ruhezeit, Mantrailing an der Fußgängerbrücke.', ''],
  [1848, 192, 'Meldung', 'Sanitätsgruppe UHS an Einsatzleitung', 'UHS Turnhalle: acht Patienten in Behandlung, zwei zum Transport bereit.', ''],
  [1853, 193, 'Lage', 'Einsatzleitung', 'Regen lässt nach, Pegel Mühlbach stagniert. Nächste Lagebesprechung ist angesetzt.', ''],
].map(([zeit, nr, art, wer, was, folge]) => ({ zeit, nr, art, wer, was, folge }));

const HANDELN = [
  { id: 'h0', ton: 'rot', z: 'rht', wort: 'Keine Rückmeldung', satz: 'RH-Trupp Fläche\u00a01 meldet sich nicht', dazu: 'Suche am Ostufer, Auftrag 6 von 1836', tat: 'Rückmeldung erfassen', ding: 'rh1' },
  { id: 'h1', ton: 'rot', z: 'uhs', wort: 'Überbelegt', satz: 'UHS Turnhalle: 8 Patienten auf 5 Plätzen', dazu: 'zwei zum Transport bereit, gemeldet 1848', tat: 'Transport zuweisen', schritt: true },
  { id: 'h2', ton: 'rot', z: 'rett', wort: 'Sofort', satz: 'Schwer verletzte Person aus dem Keller Mühlbachweg 34 geborgen', dazu: 'Rettungsstaffel, 1706, Transport in die UHS Turnhalle', tat: 'Quittieren', quittieren: true, fertig: 'Sofortmeldung quittiert', etb: ['Meldung', 'Einsatzleitung an Rettungsstaffel', 'Sofortmeldung Nr. 166 quittiert.'] },
  { id: 'h3', ton: 'rot', z: 'sangr', wort: 'Rückmeldung fehlt', satz: 'Sanitätsgruppe 2 hat sich noch nicht gemeldet', dazu: 'Ablösung der Rettungsstaffel ab 2028 geplant', tat: 'Rückmeldung erfassen', ding: 'sg2' },
  { id: 'h4', ton: 'rot', z: 'ktw', wort: 'Ausfall', satz: 'KTW 85-2 ist nicht einsatzbereit', dazu: 'Status 6, Sanitätsgruppe UHS', tat: 'Einheit öffnen', ding: 'uhsg' },
  { id: 'h5', ton: 'gelb', z: 'rett', wort: 'Material', satz: 'Rettungsstaffel: Sanitätsrucksack desinfizieren', dazu: 'vor der Ablösung 2028', tat: 'Ist desinfiziert', fertig: 'Desinfektion eingetragen', etb: ['Meldung', 'Einsatzleitung', 'Rettungsstaffel: Sanitätsrucksack ist desinfiziert.'], tu: (an) => (EINHEITEN[2].gelb = an ? 'Desinfektion nötig' : null) },
  { id: 'h6', ton: 'gelb', z: 'uhs', wort: 'Lücke', satz: 'Bei vier Betroffenen ist der Verbleib offen', dazu: 'R-004, R-008, R-011, R-012', tat: 'Verbleib klären', geh: 'betroffene', frage: 'verbleib' },
];
const TICKS = [1532, 1538, 1549, 1552, 1553, 1601, 1614, 1617, 1621, 1623, 1632, 1636, 1640, 1641, 1642, 1656, 1658, 1704, 1706, 1707, 1709, 1714, 1717, 1726, 1728, 1733, 1735, 1745, 1748, 1757, 1758, 1803];
const MARKEN = [
  [1706, 'Sofortmeldung', 'rot'], [1833, 'Entscheidung', 'fern'], [1918, 'Lagebesprechung', ''], [1945, 'Betreuungsgruppe trifft ein', 'fern'], [2028, 'Ablösung Rettungsstaffel', 'fern'],
];

/* ---------- kleine Teile ---------- */
const nacht = () => S.licht !== 'tag';
const zeichen = (k) => `<span class="z" aria-hidden="true">${ZEICHEN[k][nacht() ? 'n' : 't']}</span>`;
const FORM = { rot: '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M5 0l5 9.5H0z" fill="currentColor"/></svg>', gelb: '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M5 0l5 5-5 5-5-5z" fill="currentColor"/></svg>' };
const stand = (ton, wort, q) => `<span class="stand ${ton}${q ? ' q' : ''}">${FORM[ton] || ''}${esc(wort)}</span>`;
const sk = (n) => `<span class="sk sk${n}">${SK[n]}</span>`;
const fzTeil = (k) => { const [typ, s] = FZ[k]; return `<i class="${s === 6 ? 'rot' : ''}">${s}</i><b>${typ.replace(' Logistik', '')} ${k}</b>`; };
const fz = (k) => `<span class="fz info" title="Status ${FZ[k][1]}: ${FMS[FZ[k][1]]}">${fzTeil(k)}</span>`;
const fzTaste = (k) => `<button class="fz" data-nichts="${k}">${fzTeil(k)}</button>`;
const min = (t) => Math.floor(t / 100) * 60 + (t % 100);
const uhr = (t) => String(t).padStart(4, '0');
const e = (id) => EINHEITEN.find((x) => x.id === id);

/* ein Ding, vier Größen */
const wort = (u) => `<button class="verweis wort" data-ding="${u.id}">${zeichen(u.z)}${esc(u.name)}</button>`;
const zeile = (u) => `<div class="reihe" style="flex-wrap:nowrap">${zeichen(u.z)}<span style="flex:1"><b>${esc(u.name)}</b> <span class="neben">${esc(u.stand)}</span></span>${u.rot ? stand('rot', u.rot, u.q) : u.gelb ? stand('gelb', u.gelb) : ''}<b>${u.st}</b></div>`;
const karte = (u) => `<article class="karte${u.ober ? ' unter' : ''}" data-ding="${u.id}" aria-current="${S.akte === u.id}" style="${u.ober ? 'width:auto' : ''}">
  <div class="kopf">${zeichen(u.z)}<h4><button class="verweis" data-ding="${u.id}">${esc(u.name)}</button></h4><b>${u.st}</b></div>
  ${u.rot ? `<div>${stand('rot', u.rot, u.q)}</div>` : ''}${u.gelb ? `<div>${stand('gelb', u.gelb)}</div>` : ''}
  <p class="neben">${esc(u.stand)}${u.auftrag ? `<br><span style="color:var(--text)">${esc(u.auftrag)}</span>` : ''}</p>
  ${u.fz.length ? `<div class="reihe" style="gap:6px">${u.fz.map(fz).join('')}</div>` : ''}</article>`;
const akteEinheit = (u) => `<div class="kopf">${zeichen(u.z)}<div><h3 tabindex="-1">${esc(u.name)}</h3><span class="neben">${esc(u.ea)}</span></div><button class="taste nur" data-zu aria-label="Akte schließen">${IKON.zu}</button></div>
  ${u.rot && !u.q ? `<div class="reihe">${stand('rot', u.rot)}</div>` : ''}
  <div style="display:grid;gap:8px"><b>Rückmeldung ${u.rm ? `<span class="neben" style="font-weight:400">${esc(u.rm)}</span>` : ''}</b><form class="kurz" data-rmform="${u.id}"><input class="feld" id="rmtext" autocomplete="off" aria-label="Wortlaut der Rückmeldung" placeholder="Wortlaut"><button class="taste haupt">Eintragen</button></form></div>
  <div style="display:grid;gap:8px"><b>Stand</b><div class="wahl">${['Auf Anfahrt', 'Am Einsatzort', 'Pause', 'Einsatzbereit'].map((x) => `<button data-setz="${x}" aria-pressed="${u.stand === x}">${x}</button>`).join('')}</div></div>
  <dl><dt>Stärke</dt><dd>${u.st}</dd><dt>Abschnitt</dt><dd><button class="verweis" data-nichts>${esc(u.ea)}</button></dd>${u.kr ? `<dt>Kräfte</dt><dd>${esc(u.kr)}</dd>` : ''}<dt>Auftrag</dt><dd>${u.auftrag ? esc(u.auftrag) : '<button class="verweis" data-nichts>Auftrag erteilen</button>'}</dd></dl>
  ${u.fz.length ? `<div style="display:grid;gap:8px"><b>Fahrzeuge</b>${u.fz.map((k) => `<div class="reihe">${fzTaste(k)}<span class="neben">${FMS[FZ[k][1]]}</span></div>`).join('')}</div>` : ''}
  <div style="display:grid;gap:8px"><b>Aus dem Tagebuch</b><ol>${ETB.filter((x) => x.wer.includes(u.name)).slice(-3).reverse().map((x) => `<li><b>${uhr(x.zeit)}</b><span>${esc(x.was)}</span></li>`).join('') || '<li><span class="neben" style="grid-column:1/-1">Noch kein Eintrag</span></li>'}</ol></div>`;
const skTasten = (ist) => S.tot ? `<div class="reihe"><span>Als tot kennzeichnen?</span><button class="taste haupt" data-sk="5">Ja, tot</button><button class="taste" data-totnein>Abbrechen</button></div>` : `<div class="sicht-wahl">${[1, 2, 3, 4, 5].map((n) => `<button class="sk sk${n}" data-sk="${n}" aria-pressed="${ist === n}">${SK[n]}</button>`).join('')}</div>`;
const wahl = (feld, ist, l) => `<div class="wahl">${l.map((x) => `<button type="button" data-neu="${feld}:${x}" aria-pressed="${ist === x}">${x}</button>`).join('')}</div>`;
const akteNeu = (n) => `<div class="kopf" style="grid-template-columns:1fr auto"><h3 tabindex="-1">Person erfassen</h3><button class="taste nur" data-zu aria-label="Erfassung schließen">${IKON.zu}</button></div>
  <div class="block"><b>Sichtung</b>${skTasten(n.sk)}</div>
  <div class="block"><label for="nname"><b>Name</b></label><input class="feld" id="nname" autocomplete="off" placeholder="Unbekannt" value="${esc(n.name)}"></div>
  <div class="block"><b>Geschlecht</b>${wahl('g', n.g, ['w', 'm', 'd'])}</div>
  <div class="block"><label for="nalter"><b>Alter</b></label><div class="reihe" style="flex-wrap:nowrap"><input class="feld" id="nalter" inputmode="numeric" maxlength="3" autocomplete="off" style="width:5em" value="${esc(n.alter)}">${wahl('art', n.art, ['geschätzt', 'genau'])}</div></div>
  <div class="block"><b>Verbleib</b>${wahl('ort', n.ort, ['UHS Turnhalle', 'Gesamtschule', 'Krankenhaus'])}</div>
  <button class="taste haupt" data-erfassen>Erfassen</button>`;
const aktePerson = (p) => `<div class="kopf">${sk(p.sk)}<div><h3 tabindex="-1">${esc(p.name)}</h3><span class="neben">${p.id}, ${esc(p.wer)}</span></div><button class="taste nur" data-zu aria-label="Akte schließen">${IKON.zu}</button></div>
  <div style="display:grid;gap:8px"><b>Sichtung</b>${skTasten(p.sk)}</div>
  <dl><dt>Befund</dt><dd>${p.befund ? esc(p.befund) : '<button class="verweis" data-nichts>Befund erfassen</button>'}</dd><dt>Erfasst</dt><dd>${uhr(p.zeit)}</dd></dl>
  <div style="display:grid;gap:8px"><b>Verbleib</b><div class="wahl">${['UHS Turnhalle', 'Gesamtschule', 'Krankenhaus', 'Entlassen'].map((x) => `<button data-ort="${x}" aria-pressed="${p.ort === x}">${x}</button>`).join('')}</div></div>`;

const IKON = {
  zu: '<svg width="16" height="16" viewBox="0 0 16 16"><path d="M2 2l12 12M14 2L2 14" stroke="currentColor" stroke-width="2.4"/></svg>',
  uhr: '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2"><circle cx="9" cy="9" r="7.5"/><path d="M9 4.5V9l3 2"/></svg>',
  puls: '<svg width="34" height="22" viewBox="0 0 34 22" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"><path d="M0 12h9l4-9 6 17 4-8h11"/></svg>',
  Führung: '<svg viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 3h8v5H7zM2 14h6v5H2zM14 14h6v5h-6zM11 8v3M5 14v-3h12v3"/></svg>',
  Kräfte: '<svg viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 7h18v11H2zM11 7v11M2 12.500h18"/><circle cx="8" cy="3.500" r="1"/><circle cx="14" cy="3.500" r="1"/></svg>',
  Betroffene: '<svg viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="7" r="4"/><path d="M3 20c0-5 3.500-7 8-7s8 2 8 7"/></svg>',
  Lage: '<svg viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 5l6-2 6 2 6-2v14l-6 2-6-2-6 2zM8 3v14M14 5v14"/></svg>',
  Kommunikation: '<svg viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 4h18v12H9l-5 4v-4H2z"/></svg>',
};

/* ---------- Zahlen mit Maßstab ---------- */
const zahlSichtung = () => { const n = [1, 2, 3, 4, 5, 0].map((k) => [k, PERSONEN.filter((p) => p.sk === k).length]).filter((x) => x[1]); return `<section class="mass"><div class="zz"><span class="t5">${PERSONEN.length}</span><span class="t3">Betroffene</span></div><div class="spur sicht">${n.map(([k, c]) => `<span class="sk sk${k}" style="flex:${c} 1 0" title="${SK[k]}">${c}</span>`).join('')}</div><div class="legende t1 neben">${n.map(([k, c]) => `<span style="flex:${c} 1 0;text-align:center">${k ? SK[k] : 'offen'}</span>`).join('')}</div></section>`; };
const inUhs = () => PERSONEN.filter((p) => p.ort === 'UHS Turnhalle');
const zahlUhs = () => { const v = inUhs().length; return `<section class="mass"><div class="zz"><span class="t5${v > 5 ? ' rottext' : ''}">${v}</span><span class="t3">Patienten auf 5 Plätzen, UHS Turnhalle</span></div><div class="spur"><i style="width:${(Math.min(v, 5) / 9) * 100}%"></i><i class="rot" style="width:${(Math.max(v - 5, 0) / 9) * 100}%"></i><u style="left:${(5 / 9) * 100}%"></u></div></section>`; };
const zahlEvak = () => `<section class="mass"><div class="zz"><span class="t5">96</span><span class="t3">von 120 evakuiert, geschätzt</span></div><div class="spur"><i style="width:80%"></i></div></section>`;
const zahlKraefte = () => `<section class="mass"><div class="zz"><span class="t5">19</span><button class="verweis t3" data-geh="kraefte">Kräfte in 11 Einheiten</button><span class="neben">1/4/14//19</span></div><div class="reihe" style="gap:4px">${Object.keys(FZ).map(fz).join('')}</div></section>`;

/* ---------- Ansichten ---------- */
const offen = () => HANDELN.filter((h) => !h.erledigt && !h.spaeter && !h.q);
const schritt = () => `<form class="schritt" data-schritt><select class="feld" id="twer" aria-label="Wer"><option value="">Wer</option>${inUhs().slice().sort((a, b) => (a.sk || 9) - (b.sk || 9)).map((p) => `<option value="${p.id}">${SK[p.sk]} ${esc(p.name)}</option>`).join('')}</select><select class="feld" id="tmit" aria-label="Womit"><option value="">Womit</option>${Object.keys(FZ).filter((k) => FZ[k][1] < 3).map((k) => `<option>${FZ[k][0]} ${k}</option>`).join('')}</select><input class="feld" id="tziel" autocomplete="off" aria-label="Wohin" placeholder="Wohin"><button class="taste haupt">Transport anordnen</button></form>`;
const handeln = (liste, wand) => `<ul class="handeln">${liste.map((h) => `<li>${zeichen(h.z)}<div><p class="satz">${esc(h.satz)}</p><p class="dazu">${stand(h.ton, h.wort, h.q)}<span>${esc(h.dazu)}</span></p></div>${wand ? '' : `<div class="weg">${h.q ? (h.weiter ? `<button class="taste erst" data-weiter="${h.id}">${esc(h.weiter)}</button>` : `<button class="taste erst" data-marke="1706">Eintrag öffnen</button>`) : `<button class="taste erst" data-tat="${h.id}"${h.schritt ? ` aria-expanded="${S.schritt === h.id}"` : ''}>${esc(h.tat)}</button><button class="taste nur still" data-spaeter="${h.id}" aria-label="30 Minuten zurückstellen" title="30 Minuten zurückstellen">${IKON.uhr}</button>`}</div>`}${S.schritt === h.id && !wand ? schritt() : ''}</li>`).join('')}</ul>`;
const ANSICHT = {
  ueberblick() {
    const o = offen(), sp = HANDELN.filter((h) => h.spaeter && !h.erledigt), l = HANDELN.filter((h) => h.q && !h.erledigt);
    return `<div class="zwei"><section><div class="titelz"><h3>${o.length ? (o.length === 1 ? 'Eine Sache braucht' : `${['', '', 'Zwei', 'Drei', 'Vier', 'Fünf', 'Sechs', 'Sieben'][o.length]} Dinge brauchen`) + ' eine Handlung' : 'Nichts offen'}</h3>${sp.length ? `<span class="neben">Bis 1928 zurückgestellt: ${sp.map((h) => h.wort).join(', ')}</span><button class="verweis" data-holen>Wieder zeigen</button>` : ''}</div>${o.length ? handeln(o) : '<p class="t3 neben" style="margin:0">Nächster Termin: Lagebesprechung 1918</p>'}${l.length ? `<h3 style="margin:calc(var(--a)*2) 0 var(--a)">Läuft</h3>${handeln(l)}` : ''}</section>
    <section class="lage">${zahlUhs()}${zahlSichtung()}${zahlKraefte()}${zahlEvak()}</section></div>`;
  },
  etb() {
    const l = ETB.filter((x) => S.filter === 'alle' || x.art === S.filter);
    return `<table class="etb"><tbody>${l.map((x, i) => `${i && x.nr === 181 && S.filter === 'alle' ? '<tr class="falte"><td></td><td colspan="5"><button class="verweis" data-nichts>14 Einträge von 1706 bis 1803 zeigen</button></td></tr>' : ''}<tr data-nr="${x.nr}" class="${x.art === 'Entscheidung' || x.art === 'Anordnung' ? 'wichtig' : ''}${x.neu ? ' neu' : ''}"><td>${uhr(x.zeit)}</td><td class="nr t1">${x.nr}</td><td class="art">${x.art}</td><td class="wer">${esc(x.wer)}</td><td class="was">${esc(x.was)}</td><td class="folge">${x.folge ? `<button class="verweis" data-nichts>${esc(x.folge)}</button>` : x.nr > 193 ? `<button class="verweis" data-berichtigen="${x.nr}">Berichtigen</button>` : ''}</td></tr>`).join('')}</tbody></table>`;
  },
  kraefte() {
    const F = [['da', '19', 'gesamt', () => true], ['frei', '1', 'frei', (u) => u.fz.some((k) => FZ[k][1] === 2)], ['rm', EINHEITEN.filter((u) => u.rot).length, 'ohne Rückmeldung', (u) => u.rot, 1], ['aus', '1', 'Ausfall', (u) => u.fz.includes('85-2'), 1], ['kein', EINHEITEN.filter((u) => !u.auftrag).length, 'ohne Auftrag', (u) => !u.auftrag], ['kommt', '1', 'kommt 1945', () => false]];
    const f = F.find((x) => x[0] === S.frage);
    const ea = ['Sanitätsdienst', 'Personensuche', 'Betreuung', 'Logistik', 'Ohne Abschnitt'];
    return `<div class="fragen" role="group" aria-label="Fragen an die Kräfte">${F.map((x) => `<button data-frage="${x[0]}" aria-pressed="${S.frage === x[0]}"><b class="${x[4] && x[1] > 0 ? 'rottext' : ''}">${x[1]}</b>${x[2]}</button>`).join('')}</div>
    <div class="tafel">${ea.map((a) => { const l = EINHEITEN.filter((u) => u.ea === a && (!f || f[3](u))), kommt = a === 'Betreuung' && (!f || f[0] === 'kommt'); if (f && !l.length && !kommt) return ''; return `<section><header><h3>${a}</h3></header>${l.map((u) => karte(f ? { ...u, ober: null } : u)).join('')}${kommt ? `<div class="karte erwartet"><div class="kopf">${zeichen('betr')}<h4>Betreuungsgruppe</h4><b>1945</b></div><p class="neben">Zugesagt vom Kreisverband</p><div><button class="taste" data-nichts>Eintreffen buchen</button></div></div>` : ''}</section>`; }).join('')}</div>`;
  },
  betroffene() {
    const l = PERSONEN.filter((p) => S.frage !== 'verbleib' || !p.ort);
    return `<table class="pers"><thead><tr><th>Sichtung</th><th>Person</th><th>Befund</th><th>Verbleib</th><th>Erfasst</th></tr></thead><tbody>${l.map((p) => `<tr data-person="${p.id}" aria-current="${S.akte === p.id}"><td class="sicht">${sk(p.sk)}</td><td class="r"><button class="verweis name" data-person="${p.id}">${esc(p.name)}</button> <span class="neben">${esc(p.wer)}, ${p.id}</span></td><td class="r">${esc(p.befund) || '<span class="neben">noch kein Befund</span>'}</td><td class="r">${p.ort ? esc(p.ort) : stand('gelb', 'Verbleib offen')}</td><td class="zeit">${uhr(p.zeit)}</td></tr>`).join('')}</tbody></table>`;
  },
};
const ORTE = {
  ueberblick: ['Führung', 'Überblick', ['ETB', 'Abschnitte', 'Aufträge', 'Besprechung', 'Dokumente'], ''],
  etb: ['Führung', 'ETB', ['Überblick', 'Abschnitte', 'Aufträge', 'Besprechung', 'Dokumente'], () => `<div class="wahl" role="group" aria-label="Einträge filtern">${['alle', 'Meldung', 'Anordnung', 'Entscheidung', 'Lage'].map((a) => `<button data-filter="${a}" aria-pressed="${S.filter === a}">${a === 'alle' ? 'Alle' : a}</button>`).join('')}</div>`],
  kraefte: ['Kräfte', 'Kräfte', ['Fahrzeuge', 'Material', 'Verpflegung', 'Nachforderung', 'Ablösung'], () => `<button class="taste${S.akte ? '' : ' haupt'}" data-nichts>Einheit bilden</button>`],
  betroffene: ['Betroffene', 'Betroffene', ['Hilfsstellen', 'Evakuierung', 'Betreuung', 'Tiere', 'Schäden'], () => `<div class="wahl"><button data-frage="" aria-pressed="${S.frage !== 'verbleib'}">Alle ${PERSONEN.length}</button><button data-frage="verbleib" aria-pressed="${S.frage === 'verbleib'}">Verbleib offen ${PERSONEN.filter((p) => !p.ort).length}</button></div><button class="taste${S.akte ? '' : ' haupt'}" data-person-neu>Person erfassen</button>`],
};
const NAV = [['Führung', 'ueberblick'], ['Kräfte', 'kraefte'], ['Betroffene', 'betroffene'], ['Lage', null], ['Kommunikation', null]];

/* ---------- Lebenslinie: Ausschlag = Einträge je fünf Minuten ---------- */
function linie(breite, hoehe, schmal) {
  const t0 = min(schmal ? 1645 : 1530), t1 = min(schmal ? 2005 : 2145), x = (t) => ((min(t) - t0) / (t1 - t0)) * breite, y = hoehe * 0.62, jetzt = x(S.jetzt);
  const alle = [...TICKS, ...ETB.map((q) => q.zeit)], fach = {};
  alle.forEach((t) => { const k = Math.floor(min(t) / 5) * 5; fach[k] = (fach[k] || 0) + 1; });
  const rand = jetzt - hoehe * 0.46; let d = `M0 ${y}`;
  for (let m = Math.ceil(t0 / 5) * 5; m <= min(S.jetzt); m += 5) { const n = fach[m]; if (!n) continue; let px = ((m + 2.5 - t0) / (t1 - t0)) * breite, h = Math.min(5 + n * 6, hoehe * 0.42), w = Math.min(breite / 260, 6); if (m + 5 > min(S.jetzt)) px = rand; else if (px > rand - 3 * w) continue; d += `L${px - 1.6 * w} ${y}L${px - 0.5 * w} ${y - h}L${px + 0.5 * w} ${y + h * 0.42}L${px + 1.3 * w} ${y}`; }
  d += `L${jetzt} ${y}`;
  let ende = 0, ende2 = 0; const stunden = []; for (let h = Math.ceil(t0 / 60); h * 60 < t1; h++) stunden.push(h);
  return `<svg aria-hidden="true"><path d="${d}" fill="none" stroke="var(--linie)" stroke-width="2.500" stroke-linejoin="round"/><path d="M${jetzt} ${y}H${breite}" stroke="var(--rahmenneben)" stroke-width="2.500" stroke-dasharray="2 9" stroke-linecap="round"/>
  ${stunden.map((h) => `<path d="M${((h * 60 - t0) / (t1 - t0)) * breite} ${y - 5}v10" stroke="var(--rahmenneben)" stroke-width="2"/>`).join('')}
  ${MARKEN.filter((q) => min(q[0]) > t0 && min(q[0]) < t1).map((q) => `<circle cx="${x(q[0])}" cy="${y}" r="5.500" fill="${q[2] === 'rot' ? (HANDELN[1].erledigt ? 'var(--rahmen)' : 'var(--rot)') : q[0] > S.jetzt ? 'var(--rahmen)' : 'var(--linie)'}" stroke="${q[2] === 'rot' ? 'var(--rot)' : 'var(--linie)'}" stroke-width="2.500"/>`).join('')}</svg>
  ${MARKEN.filter((q) => min(q[0]) > t0 && min(q[0]) < t1).map((q) => { let l = Math.max(x(q[0]) - 6, 4); const br = (q[1].length + 6) * (schmal ? 7 : 7.4) * (hoehe / 83); const rechts = l + br > breite; if (rechts) l = breite - br - 6; const tief = l < ende; if (tief && l < ende2) return ''; if (tief) ende2 = l + br; else ende = l + br; const tag = S.geraet === 'wagen' ? 'button' : 'span'; return `<${tag} class="m ${q[2]}${tief ? ' tief' : ''}" style="${rechts ? 'right:6px' : `left:${l}px`};top:3px" data-marke="${q[0]}"><b>${uhr(q[0])} ${esc(q[1])}</b></${tag}>`; }).join('')}
  ${stunden.filter((h) => !MARKEN.some((q) => q[0] > S.jetzt && min(q[0]) - h * 60 > -260 / breite * (t1 - t0) && min(q[0]) - h * 60 < 40)).map((h) => `<span class="std" style="left:${((h * 60 - t0) / (t1 - t0)) * breite}px">${h} Uhr</span>`).join('')}
  <span class="jetzt" style="left:${jetzt}px"><b>${uhr(S.jetzt)}</b></span>${S.geraet === 'tablet' || S.geraet === 'handy' ? '<button class="flaeche" data-geh="etb" aria-label="Tagebuch öffnen"></button>' : ''}`;
}
const klapp = () => (S.geraet === 'tablet' || S.geraet === 'handy') && !S.schreibt;
const dock = () => { const zu = klapp(), ge = { Meldung: 'Von', Anordnung: 'An' }[S.art]; return `<div class="dock${zu ? ' zu' : ''}">${S.quittung ? `<div class="quittung" role="status"><span>${esc(S.quittung.text)}</span>${S.quittung.zurueck ? '<button data-zurueck>Zurücknehmen</button>' : ''}</div>` : ''}<div class="linie"></div>${zu ? '<button class="taste auf-schreib" data-schreib>Eintragen</button>' : ''}
  <form class="schreib${S.entwurf ? ' voll' : ''}"${zu ? ' hidden' : ''}><input class="feld" id="zeit" inputmode="numeric" maxlength="4" aria-label="Uhrzeit des Ereignisses" value="${S.zeit}"><select class="feld" id="art" aria-label="Art des Eintrags">${['Meldung', 'Anordnung', 'Entscheidung', 'Lage'].map((a) => `<option${S.art === a ? ' selected' : ''}>${a}</option>`).join('')}</select>${ge ? `<select class="feld" id="von" aria-label="${ge}"><option value="">${ge}</option>${EINHEITEN.map((u) => `<option${S.von === u.name ? ' selected' : ''}>${esc(u.name)}</option>`).join('')}</select>` : ''}<input class="feld" id="satz" autocomplete="off" aria-label="Neuer Eintrag" placeholder="Was ist passiert?" value="${esc(S.entwurf)}"><button class="taste">Eintragen</button></form></div>`; };

/* ---------- Bild ---------- */
const GERAET = { wagen: [1440, 900, 'maus'], tablet: [1280, 800, 'handschuh'], handy: [390, 844, 'hand'], wand: [1920, 1080, 'maus'] };
function rahmen() {
  const [kat, titel, module, tun] = ORTE[S.ansicht];
  const akte = S.akte && (S.akte === 'neu' ? akteNeu(S.neu) : e(S.akte) ? akteEinheit(e(S.akte)) : aktePerson(PERSONEN.find((p) => p.id === S.akte)));
  return `<div><div class="uebung"></div><header class="kopfz"><div class="einsatz">${IKON.puls}<span>Starkregen Musterstadt</span><span class="ueb">ÜBUNG</span></div>
  <nav class="haupt-nav" aria-label="Bereiche">${NAV.map(([n, a]) => `<button data-geh="${a || ''}" aria-current="${n === kat}">${IKON[n]}${n}</button>`).join('')}</nav>
  <div class="rechts"><button class="taste" data-nichts>Suchen <span class="suche-t neben">Strg K</span></button><span class="datum">Mi 23.12.</span><span class="wer-t">Einsatzleitung</span></div></header></div>
  <div class="mitte" style="grid-row:2/4"><div class="ort"><h2>${titel}</h2><div class="module">${module.map((m) => `<button data-geh="${{ ETB: 'etb', Überblick: 'ueberblick' }[m] || ''}">${m}</button>`).join('')}</div><div class="tun">${typeof tun === 'function' ? tun() : tun}</div></div>
  <div class="inhalt${akte ? ' mit' : ''}"><div class="rolle">${ANSICHT[S.ansicht]()}</div>${akte ? `<aside class="akte" aria-label="Akte">${akte}</aside>` : ''}</div></div>${dock()}`;
}
const wandbild = () => `<div class="uebung" style="height:16px"></div><div class="oben"><section><h2 style="font-size:76px;line-height:1;margin:0 0 24px;display:flex;gap:28px;align-items:center">Starkregen Musterstadt <span class="ueb">ÜBUNG</span></h2>${handeln(offen().filter((h) => h.ton === 'rot').slice(0, 3), true)}</section><section class="lage">${zahlUhs()}${zahlSichtung()}${zahlEvak()}</section></div><div class="dock"><div class="linie"></div></div>`;

const griff = (n) => { const d = n && el('app').contains(n) && [...n.attributes].find((x) => x.name.startsWith('data-')); return n?.id && n.id !== 'app' ? `#${n.id}` : d ? `${n.tagName}[${d.name}="${CSS.escape(d.value)}"]` : null; };
function male(fokus) {
  const war = document.activeElement !== document.body && el('app').contains(document.activeElement), alt = griff(document.activeElement);
  const b = el('buehne'), wahl = GERAET[S.geraet], [w, h, hd] = wahl, app = el('app');
  const hand = S.handFest || hd, scroll = app.querySelector('.rolle')?.scrollTop;
  const kl = `l-${S.licht} h-${hand}`;
  app.className = (S.geraet === 'wand' ? 'sys wand ' : 'app ') + kl;
  app.style.cssText = `width:${w}px;height:${h}px`;
  app.innerHTML = S.geraet === 'wand' ? wandbild() : rahmen();
  const k = Math.min(1, b.parentElement.clientWidth / w, S.geraet === 'handy' ? 1 : 9);
  b.style.cssText = `width:${w * k}px;height:${h * k}px`; app.style.transform = k < 1 ? `scale(${k})` : 'none'; app.style.transformOrigin = '0 0';
  const l = app.querySelector('.linie'); l.innerHTML = linie(l.clientWidth, l.clientHeight, S.geraet === 'handy');
  const r = app.querySelector('.rolle'); if (r) r.scrollTop = S.unten ? 1e6 : S.halten ? scroll : 0; S.unten = false; S.halten = false;
  const v = el('vorher'); const bild = { ueberblick: 'heute-ueberblick', etb: 'heute-etb', kraefte: 'heute-kraefte', betroffene: 'heute-betroffene' }[S.ansicht];
  const kann = S.geraet === 'wagen' || (S.licht !== 'tag' && S.geraet !== 'wand'); const zeig = S.vergleich && kann; v.hidden = !zeig; if (zeig) { v.src = `bilder/${bild}${S.geraet !== 'wagen' ? `-${S.geraet}` : S.licht === 'tag' ? '-tag' : ''}.png`; v.alt = `Heutige Ansicht ${ORTE[S.ansicht][1]}`; }
  if (fokus || war) [fokus, alt, '.akte h3', '.handeln .erst', '.haupt-nav [aria-current=true]'].some((s) => { const n = s && app.querySelector(s); n?.focus({ preventScroll: true }); return n; });
  document.querySelectorAll('[data-steuer]').forEach((x) => { const [a, c] = x.dataset.steuer.split(':'); const ist = a === 'hand' ? hand : a === 'vergleich' ? String(S.vergleich) : S[a]; x.setAttribute('aria-pressed', String(ist === c)); if (a === 'vergleich') x.disabled = !kann; });
  window.nachMalen?.();
}
const melde = (text, zurueck) => { S.quittung = { text, zurueck }; clearTimeout(S.t); S.t = setTimeout(() => { S.quittung = null; S.halten = true; if (!el('app').contains(document.activeElement) || document.activeElement.id !== 'satz') male(); else el('app').querySelector('.quittung')?.remove(); }, 10000); };
const trage = (art, wer, was, zeit = S.jetzt) => { ETB.forEach((x) => (x.neu = false)); ETB.push({ zeit, nr: S.nr++, art, wer, was, folge: '', neu: true }); };
/* Ein Eintrag wird nie gelöscht. Zurücknehmen schreibt einen zweiten. */
const buche = (kurz, [art, wer, was], zurueck) => { trage(art, wer, was); const nr = S.nr - 1; melde(`${kurz}. Nr. ${nr} im Tagebuch.`, () => { zurueck(); trage('Meldung', 'Einsatzleitung', `Rücknahme zu Nr. ${nr}: ${was}`); }); };
const lage = () => { const n = PERSONEN.filter((y) => !y.ort), h = HANDELN.find((y) => y.id === 'h6'), u = HANDELN.find((y) => y.id === 'h1'), v = inUhs().length; h.erledigt = !n.length; h.satz = n.length === 1 ? 'Bei einem Betroffenen ist der Verbleib offen' : `Bei ${['', '', 'zwei', 'drei', 'vier', 'fünf', 'sechs'][n.length] || n.length} Betroffenen ist der Verbleib offen`; h.dazu = n.map((y) => y.id).reverse().join(', '); u.erledigt = v <= 5 && !u.q; u.satz = `UHS Turnhalle: ${v} Patienten auf 5 Plätzen`; };

document.addEventListener('click', (ev) => {
  const st = ev.target.closest('[data-steuer]');
  if (st) { const [a, c] = st.dataset.steuer.split(':'); if (a === 'vergleich') S.vergleich = !S.vergleich; else if (a === 'hand') S.handFest = c; else { S[a] = c; if (a === 'geraet') { S.handFest = null; S.akte = null; } } if (a === 'licht') S.lichtFest = true; S.halten = true; return male(); }
  if (!ev.target.closest('#app')) return;
  const q = (n) => ev.target.closest(`[data-${n}]`);
  let x; S.halten = true;
  if (q('schritt')) return;
  if ((x = q('tat'))) {
    const h = HANDELN.find((y) => y.id === x.dataset.tat);
    if (h.ding) { S.akte = h.ding; S.ansicht = 'kraefte'; S.frage = null; return male('#rmtext'); }
    if (h.geh) { S.ansicht = h.geh; S.frage = h.frage; S.akte = null; return male('.pers button'); }
    if (h.schritt) { S.schritt = S.schritt === h.id ? null : h.id; return male(S.schritt ? '#twer' : null); }
    const feld = h.quittieren ? 'q' : 'erledigt'; h[feld] = true; h.tu?.(false); buche(h.fertig, h.etb, () => { h[feld] = false; h.tu?.(true); });
    return male('.handeln .erst');
  }
  if ((x = q('weiter'))) { const h = HANDELN.find((y) => y.id === x.dataset.weiter), t = h.fahrt, p = PERSONEN.find((y) => y.id === t.wer), dazu = h.dazu; h.q = false; p.ort = t.ziel; h.dazu = `${p.id} abgefahren`; lage(); buche('Abfahrt eingetragen', ['Meldung', 'Sanitätsgruppe UHS an Einsatzleitung', `${p.id} mit ${t.mit} abgefahren, Ziel ${t.ziel}.`], () => { h.q = true; h.dazu = dazu; p.ort = 'UHS Turnhalle'; lage(); }); return male('.handeln .erst'); }
  if (q('erfassen')) {
    const n = S.neu, id = `R-0${PERSONEN.length + 1}`, wer = [n.g, n.alter && `${n.art === 'geschätzt' ? '~' : ''}${n.alter}`].filter(Boolean).join(' ') || 'ohne Angabe', name = n.name.trim() || 'Unbekannt';
    PERSONEN.unshift({ id, name, wer, sk: n.sk, befund: '', ort: n.ort, zeit: S.jetzt }); S.akte = null; S.neu = null; S.halten = false; lage();
    trage('Meldung', 'Einsatzleitung', `${id} erfasst: ${name}, ${wer}, ${n.sk ? SK[n.sk] : 'Sichtung offen'}, ${n.ort ? `Verbleib ${n.ort}` : 'Verbleib offen'}.`); melde(`${id} erfasst. Nr. ${S.nr - 1} im Tagebuch.`); return male('.pers button');
  }
  if ((x = q('neu'))) { const [f, w] = x.dataset.neu.split(':'); S.neu[f] = S.neu[f] === w && f !== 'art' ? null : w; return male(); }
  if (q('person-neu')) { S.neu = { name: '', g: null, alter: '', art: 'geschätzt', sk: 0, ort: null }; S.akte = 'neu'; S.tot = false; return male('.akte h3'); }
  if (q('totnein')) { S.tot = false; return male('.akte [data-sk]'); }
  if ((x = q('berichtigen'))) { S.entwurf = `Berichtigung zu Nr. ${x.dataset.berichtigen}: `; S.art = 'Meldung'; S.schreibt = true; return male('#satz'); }
  if ((x = q('spaeter'))) { const h = HANDELN.find((y) => y.id === x.dataset.spaeter); h.spaeter = true; melde('Zurückgestellt bis 1928', () => (h.spaeter = false)); return male('.handeln .erst'); }
  if (q('schreib')) { S.schreibt = true; return male('#satz'); }
  if (q('holen')) { HANDELN.forEach((h) => (h.spaeter = false)); return male(); }
  if (q('zurueck')) { S.quittung?.zurueck(); S.quittung = null; return male(); }
  if (q('zu')) return schliesse();
  if ((x = q('setz'))) { const u = e(S.akte), alt = u.stand; u.stand = x.dataset.setz; if (alt !== u.stand) buche(`${u.name}: ${u.stand}`, ['Meldung', 'Einsatzleitung', `${u.name}: Stand ${u.stand}`], () => (u.stand = alt)); return male(); }
  if ((x = q('ort'))) { const p = PERSONEN.find((y) => y.id === S.akte), alt = p.ort; p.ort = x.dataset.ort; lage(); if (alt !== p.ort) buche(`${p.name}: ${p.ort}`, ['Meldung', 'Einsatzleitung', `${p.id}: Verbleib ${p.ort}`], () => { p.ort = alt; lage(); }); return male(); }
  if ((x = q('sk'))) {
    const n = +x.dataset.sk; if (n === 5 && !S.tot) { S.tot = true; return male('[data-totnein]'); } S.tot = false;
    if (S.akte === 'neu') { S.neu.sk = S.neu.sk === n ? 0 : n; return male(); }
    const p = PERSONEN.find((y) => y.id === S.akte), alt = p.sk; p.sk = n; if (n !== alt) buche(`${p.name}: ${SK[n]}`, ['Meldung', 'Einsatzleitung', `${p.id}: Sichtung ${SK[n]}, vorher ${SK[alt]}`], () => (p.sk = alt)); return male();
  }
  if ((x = q('filter'))) { S.filter = x.dataset.filter; S.unten = true; return male(); }
  if ((x = q('frage'))) { S.frage = S.frage === x.dataset.frage ? null : x.dataset.frage || null; return male(); }
  if ((x = q('person'))) { S.akte = x.dataset.person; S.tot = false; return male('.akte h3'); }
  if ((x = q('ding'))) { S.akte = x.dataset.ding; S.ansicht = 'kraefte'; return male('.akte h3'); }
  if ((x = q('marke'))) { if (+x.dataset.marke < S.jetzt) { S.ansicht = 'etb'; S.akte = null; S.filter = 'alle'; S.halten = false; male('.haupt-nav [aria-current=true]'); const z = [...document.querySelectorAll('.etb tr[data-nr]')].find((n) => ETB.find((y) => y.nr === +n.dataset.nr).zeit === +x.dataset.marke); z?.scrollIntoView({ block: 'nearest' }); z?.classList.add('neu'); return; } else melde(`${x.textContent}: im Prototyp nicht ausgearbeitet`); return male(); }
  if ((x = q('geh')) && x.dataset.geh) { S.ansicht = x.dataset.geh; S.akte = null; S.frage = null; S.schritt = null; S.unten = S.ansicht === 'etb'; return male(); }
  if (q('geh') || q('nichts')) { melde('Im Prototyp nicht ausgearbeitet'); return male(); }
});
const schliesse = () => { const id = S.akte; S.akte = null; S.tot = false; S.halten = true; male(id === 'neu' ? '[data-person-neu]' : `button[data-ding="${id}"],button[data-person="${id}"]`); };
document.addEventListener('keydown', (ev) => {
  if (!ev.target.closest?.('#app')) return;
  if ((ev.ctrlKey || ev.metaKey) && ev.key === 'k') { ev.preventDefault(); melde('Suche: im Prototyp nicht ausgearbeitet'); S.halten = true; return male(); }
  if (ev.key !== 'Escape') return;
  S.halten = true;
  if (S.schreibt) { S.schreibt = false; return male('[data-schreib]'); }
  if (S.schritt) { S.schritt = null; return male('[data-tat=h1]'); }
  if (S.akte) schliesse();
});
document.addEventListener('input', (ev) => {
  const t = ev.target;
  if (t.id === 'satz') { S.entwurf = t.value; t.form.classList.toggle('voll', !!t.value.trim()); }
  if (t.id === 'zeit') S.zeit = t.value;
  if (t.id === 'nname') S.neu.name = t.value;
  if (t.id === 'nalter') S.neu.alter = t.value.replace(/\D/g, '');
});
document.addEventListener('change', (ev) => { if (ev.target.id === 'art') { S.art = ev.target.value; S.halten = true; male('#art'); } if (ev.target.id === 'von') S.von = ev.target.value; });
document.addEventListener('submit', (ev) => {
  const f = ev.target; if (!f.closest('#app')) return; ev.preventDefault(); S.halten = true;
  if (f.dataset.rmform) {
    const u = e(f.dataset.rmform), t = el('rmtext').value.trim(); if (!t) return el('rmtext').focus();
    const alt = [u.rm, u.rot], h = HANDELN.find((y) => y.ding === u.id && u.rot); u.rm = 'gerade eben'; u.rot = null; if (h) h.erledigt = true;
    buche(`Rückmeldung ${u.name}`, ['Meldung', `${u.name} an Einsatzleitung`, t], () => { [u.rm, u.rot] = alt; if (h) h.erledigt = false; }); return male('.akte h3');
  }
  if ('schritt' in f.dataset) {
    const fehlt = ['twer', 'tmit', 'tziel'].map(el).find((n) => !n.value.trim()); if (fehlt) return fehlt.focus();
    const h = HANDELN.find((y) => y.id === 'h1'), p = PERSONEN.find((y) => y.id === el('twer').value), alt = h.dazu; h.fahrt = { wer: p.id, mit: el('tmit').value, ziel: el('tziel').value.trim() };
    h.q = true; h.weiter = 'Abfahrt gemeldet'; h.dazu = `${p.id} mit ${h.fahrt.mit} nach ${h.fahrt.ziel} angeordnet`; S.schritt = null;
    buche('Transport angeordnet', ['Anordnung', 'Einsatzleitung an Sanitätsgruppe UHS', `Transport ${p.id}, ${SK[p.sk]}, mit ${h.fahrt.mit} nach ${h.fahrt.ziel}.`], () => { h.q = false; h.dazu = alt; }); return male('.handeln .erst');
  }
  const t = S.entwurf.trim(); if (!t) return el('satz').focus();
  const zeit = +S.zeit, gut = /^\d{3,4}$/.test(S.zeit) && zeit % 100 < 60 && zeit <= S.jetzt; if (!gut) return el('zeit').focus();
  const wer = S.art === 'Meldung' ? (S.von ? `${S.von} an Einsatzleitung` : 'Einsatzleitung') : S.art === 'Anordnung' && S.von ? `Einsatzleitung an ${S.von}` : 'Einsatzleitung';
  trage(S.art, wer, t + (zeit < S.jetzt ? `, Ereigniszeit ${uhr(zeit)}` : '')); melde(`${S.art} eingetragen, Nr. ${S.nr - 1}`); if (S.ansicht === 'etb') { S.filter = 'alle'; S.unten = true; }
  S.entwurf = ''; S.von = ''; S.zeit = String(S.jetzt); S.schreibt = false; male(klapp() ? '[data-schreib]' : '#satz');
});
