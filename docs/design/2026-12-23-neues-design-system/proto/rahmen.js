// Lebenslinie, Rahmen des Prototyps: Kopf, Alarm, Ortszeile, Seitenplatz, Zeitlinie, Schreibzeile, Suche, Menüs.
const SEITEN = {}; const TUN = {};
/** seite('fahrzeuge',{bereich,name,form,heute,linie:'voll|flach|keine',schreib:false,haupt:()=>['Wort','tun',{…}],mehr:[['Wort','tun']],tun:()=>html,inhalt:()=>html,ganz:true,akte:(id)=>({z,titel,neben,inhalt,fuss:html,breit}),rahmen:'app|verwaltung|geraet|ohne'}) */
const seite = (id, o) => { SEITEN[id] = { id, linie: 'flach', rahmen: 'app', mehr: [], ...o }; };
const BEREICHE = {
  Führung: ['ueberblick', 'etb', 'termine', 'auftraege', 'lagebesprechung', 'fuehrungsorganisation', 'dokumente', 'einsatzdaten'],
  Kräfte: ['kraefte', 'fahrzeuge', 'material', 'verpflegung', 'bereitstellung', 'nachforderungen', 'abloesung'],
  Betroffene: ['betroffene', 'hilfsstellen', 'evakuierung', 'betreuung', 'tiere', 'schaeden'],
  Lage: ['lagebild', 'lagekarte', 'lageberichte', 'gefahren', 'wetter'],
  Kommunikation: ['meldungen', 'chat', 'infotelefon', 'fernmeldewesen'],
};
const VERWALTUNG = ['v-stand', 'v-fahrzeuge', 'v-einlesen', 'v-benutzer', 'v-vorgaben', 'v-archiv'];
const zuletzt = {};
const gehe = (z) => { const [s, a] = z.split(':'); if (!SEITEN[s]) return melde('Im Prototyp nicht gebaut'); const von = SEITEN[S.seite]?.geraet, zu = SEITEN[s].geraet; if (zu && !von) S.wunsch = S.geraet; if (von && !zu) S.geraet = S.wunsch || 'wagen'; if (s !== S.seite) { S.schritt = 0; } S.seite = s; S.akte = a || null; S.offen = S.frage = S.menue = S.platz = null; S.halten = false; if (s === 'etb' && !a) S.unten = true; const b = Object.keys(BEREICHE).find((k) => BEREICHE[k].includes(s)); if (b) zuletzt[b] = s; };

/* ---------- Kopf ---------- */
const alarme = () => (S.alarm ? [...ALARME, { id: 'platz', satz: `R-009, SK I, wartet seit ${vor(1816)} auf einen Platz`, ziel: 'hilfsstelle' }, { id: 'rh1', satz: 'RH-Trupp Fläche 1: Rückmeldung überfällig', ziel: 'kraefte:rh1' }].filter((a) => (a.id === 'platz' ? !p('R-009').platz && p('R-009').ort === 'UHS Turnhalle' : a.id === 'rh1' ? e('rh1').rot : true)) : []);
const gesehen = new Set();
const EINGAENGE = [[1856, 'Meldung', 'Betreuungsgruppe: 14 Personen aus der Sporthalle eingetroffen', 'meldungen'], [1851, 'Chat', 'S4: Wer holt die Verpflegung ab?', 'chat'], [1849, 'Auftrag', 'Sanitätszug hat Auftrag 5 quittiert', 'auftraege']];
const kopf = () => {
  const pg = SEITEN[S.seite], v = pg.rahmen === 'verwaltung', al = alarme(), neu = al.filter((a) => !gesehen.has(a.id) && !WER[a.id]).length, ohne = al.some((a) => !WER[a.id]), kat = Object.keys(BEREICHE).find((k) => BEREICHE[k].includes(S.seite) || pg.bereich === k), g = S.geraet;
  const mitNav = g === 'wagen';
  return `<div><div class="uebung"></div><header class="kopfz">
  <button class="einsatz" data-t="menue|einsatz" aria-expanded="${S.menue === 'einsatz'}"><span>Starkregen Musterstadt</span>${IKON.unten}</button><span class="ueb">ÜBUNG</span>
  ${mitNav ? `<nav class="haupt-nav" aria-label="${v ? 'Verwaltung' : 'Bereiche'}">${v ? '' : Object.keys(BEREICHE).map((n) => `<button data-t="bereich|${n}" ${n === kat ? 'aria-current="true"' : ''}>${n}</button>`).join('')}</nav>` : '<span style="flex:1" class="weit"></span>'}
  <button class="weit" data-t="suche.auf">${IKON.suche}${mitNav ? '<span>Suchen</span>' : ''}</button>
  ${al.length ? `<button class="alarm${ohne ? '' : ' q'}" data-t="platz|alarme" aria-label="${al.length} Alarme">${IKON.alarm}${schmal() ? '' : 'Alarme '}${al.length}</button>` : ''}
  <button class="weit" data-t="platz|alarme" aria-label="${EINGAENGE.length} Eingänge">${IKON.eingang}${EINGAENGE.length}</button>
  <button class="uhr${S.netz ? '' : ' netzweg'}" data-t="platz|netz">${S.netz ? IKON.netz : IKON.ohnenetz}${S.netz || schmal() ? '' : 'Ohne Netz seit 1851 '}<span>${uhr(S.jetzt)}</span></button>
  <button class="weit" data-t="menue|umstaende" aria-label="Umstände: Licht und Hand">${IKON.licht}</button>
  <button class="weit" data-t="menue|ich">${mitNav ? 'ELW 1, S3' : 'S3'}${IKON.unten}</button></header>
  ${neu && S.seite !== 'ueberblick' ? (() => { const a = al.find((x) => !gesehen.has(x.id) && !WER[x.id]); return `<div class="alarmz" role="alert">${IKON.alarm.replace('viewBox', 'width="16" viewBox')}<span>${esc(a.satz)}</span>${taste('Öffnen', `gehe|${a.ziel}`)}${taste('Gesehen', `gesehen|${a.id}`)}</div>`; })() : ''}</div>`;
};
const hauptTaste = () => { const h = SEITEN[S.seite].haupt?.(); return h ? taste(!S.netz && h[2]?.vormerk ? h[2].vormerk : h[0], h[1], { haupt: true, ...h[2] }) : ''; };
const ZAEHLER = { auftraege: 1, meldungen: 1, betroffene: 4, material: 1, nachforderungen: 1, hilfsstellen: 1 };
const ortszeile = () => {
  const pg = SEITEN[S.seite], v = pg.rahmen === 'verwaltung', l = v ? VERWALTUNG : BEREICHE[pg.bereich] || [], breit = S.geraet === 'wagen' && !(l.length > 6 && (S.platz || (S.akte && pg.akte && platzInhalt())));
  return `<div class="ort"><h2>${l.length ? `<button data-t="menue|module">${esc(pg.kurz && schmal() ? pg.kurz : pg.titel || pg.name)} ${breit ? '' : IKON.unten}</button>` : esc(pg.titel || pg.name)}</h2>
  ${breit && l.length ? `<div class="module" role="navigation" aria-label="Module">${l.filter((m) => SEITEN[m]).map((m) => `<button data-t="gehe|${m}" ${m === S.seite || pg.unter === m ? 'aria-current="true"' : ''}>${esc(SEITEN[m].name)}${ZAEHLER[m] && !v ? `<sup>${ZAEHLER[m]}</sup>` : ''}</button>`).join('')}</div>` : ''}
  <div class="tun">${pg.tun?.() || ''}${pg.mehr.length ? taste('Mehr', 'menue|mehr', { nur: IKON.mehr, still: true }) : ''}${hauptTaste()}</div></div>`;
};
/* ---------- Seitenplatz: genau einer ---------- */
const platzInhalt = () => {
  const pg = SEITEN[S.seite];
  if (S.platz === 'alarme') { const al = alarme(); return { titel: 'Alarme und Eingänge', inhalt: `${al.length ? `<ul>${al.map((a) => zeile({ links: stand('rot', WER[a.id] || 'Niemand', !!WER[a.id]), titel: esc(a.satz), dazu: gesehen.has(a.id) ? 'Hier gesehen' : '', tun: `gehe|${a.ziel}`, taste: WER[a.id] ? '' : taste('Ich übernehme das', `uebernehmen|${a.id}`) })).join('')}</ul>` : zustand('leer', `Kein Alarm offen, Stand ${uhr(S.jetzt)}`)}<section class="gruppe"><header><h3>Eingänge</h3><span class="neben">${EINGAENGE.length} ungelesen</span></header><ul>${EINGAENGE.map(([z, a, t, s]) => zeile({ links: `<b>${uhr(z)}</b>`, titel: esc(t), dazu: a, tun: `gehe|${s}` })).join('')}</ul></section>${wahl('ton', 'Ton bei Alarm', ['An', 'Aus'], { wert: 'An' })}` }; }
  if (S.platz === 'netz') return { titel: S.netz ? 'Verbunden' : 'Ohne Netz seit 1851', inhalt: S.netz ? `<p>Alles ist auf dem Stand von ${uhr(S.jetzt)}. Nichts wartet.</p>` : `<p>Zu sehen ist der Stand von 1851. Neues wird auf diesem Gerät vorgemerkt und gesendet, sobald das Netz wieder da ist. Bestehendes ändern geht erst dann.</p><section class="gruppe"><header><h3>Vorgemerkt</h3><span class="neben">${ETB.filter((x) => x.vor).length}</span></header>${verlauf(ETB.filter((x) => x.vor).map((x) => [x.zeit, esc(x.was)]))}</section>` };
  if (S.akte && pg.akte) return pg.akte(S.akte);
  return null;
};
const platz = () => { const a = platzInhalt(); return a ? `<aside class="platz" aria-label="${esc(a.titel)}"><header${a.links || (a.z && zeichen(a.z)) ? '' : ' class="ohne-z"'}>${a.links || (a.z ? zeichen(a.z) : '')}<div><h3 tabindex="-1">${esc(a.titel)}</h3>${a.neben ? `<span class="neben">${a.neben}</span>` : ''}</div>${taste(schmal() ? 'Zurück' : 'Schließen', 'platz.zu', { nur: schmal() ? IKON.zurueck : IKON.zu, still: true })}</header><div class="innen">${a.inhalt}</div>${a.fuss ? `<footer>${a.fuss}</footer>` : ''}</aside>` : ''; };

/* ---------- Zeitlinie: Ausschlag = Einträge je fünf Minuten ---------- */
function linie(breite, hoehe, flach) {
  const eng = breite < 700, t0 = min(eng ? 1645 : 1530), t1 = min(eng ? 2005 : 2145), x = (t) => ((min(t) - t0) / (t1 - t0)) * breite, y = hoehe * (flach ? 0.68 : 0.62), jetzt = x(S.jetzt), f = parseFloat(getComputedStyle(el('app')).getPropertyValue('--b')) / 16;
  const fach = {}; [...TICKS, ...ETB.map((q) => q.zeit)].forEach((t) => { const k = Math.floor(min(t) / 5) * 5; fach[k] = (fach[k] || 0) + 1; });
  const rand = jetzt - 34 * f - 8; let d = `M0 ${y}`;
  for (let m = Math.ceil(t0 / 5) * 5; m <= min(S.jetzt); m += 5) { const n = fach[m]; if (!n) continue; let px = ((m + 2.5 - t0) / (t1 - t0)) * breite; const h = Math.min((flach ? 4 : 5) + n * (flach ? 4 : 6), hoehe * 0.42), w = Math.min(breite / 260, 6); if (m + 5 > min(S.jetzt)) px = rand; else if (px > rand - 3 * w) continue; d += `L${px - 1.6 * w} ${y}L${px - 0.5 * w} ${y - h}L${px + 0.5 * w} ${y + h * 0.42}L${px + 1.3 * w} ${y}`; }
  d += `L${jetzt} ${y}`;
  const std = []; for (let h = Math.ceil(t0 / 60); h * 60 < t1; h++) std.push(h);
  const M = MARKEN.filter((q) => min(q[0]) > t0 && min(q[0]) < t1), naechste = M.find((q) => q[0] > S.jetzt);
  let ende = 0, ende2 = 0;
  const wort = M.map((q) => { if (flach && q !== naechste && q[2] !== 'rot') return ''; let l = Math.max(x(q[0]) - 6, 4); const br = (q[1].length + 6) * 7.4 * f, rechts = l + br > breite; if (rechts) l = breite - br - 6; const tief = l < ende; if (tief && (flach || l < ende2)) return ''; if (tief) ende2 = l + br; else ende = l + br; return `<button type="button" class="m ${q[2] === 'rot' ? 'rot' : ''}" style="${rechts ? 'right:6px' : `left:${l}px`};${tief ? 'bottom:3px' : 'top:3px'}" data-t="gehe|${q[3]}"><b>${uhr(q[0])}</b> ${esc(q[1])}</button>`; }).join('');
  return `<svg aria-hidden="true"><path d="${d}" fill="none" stroke="var(--text)" stroke-width="2.500" stroke-linejoin="round"/><path d="M${jetzt} ${y}H${breite}" stroke="var(--rand)" stroke-width="2.500" stroke-dasharray="2 9" stroke-linecap="round"/>${std.map((h) => `<path d="M${((h * 60 - t0) / (t1 - t0)) * breite} ${y - 5}v10" stroke="var(--rand)" stroke-width="2"/>`).join('')}${M.map((q) => `<circle cx="${x(q[0])}" cy="${y}" r="5.500" fill="${q[0] > S.jetzt ? 'var(--rahmen)' : 'var(--text)'}" stroke="var(--text)" stroke-width="2.500"/>`).join('')}</svg>${wort}${flach ? '' : std.filter((h) => !M.some((q) => q[0] > S.jetzt && min(q[0]) - h * 60 > (-260 / breite) * (t1 - t0) && min(q[0]) - h * 60 < 40)).map((h) => `<span class="std" style="left:${((h * 60 - t0) / (t1 - t0)) * breite}px">${uhr(h * 100)}</span>`).join('')}<span class="jetzt" style="left:${jetzt}px"><b style="${flach ? 'font-size:var(--t2);padding:5px 8px' : ''}">${uhr(S.jetzt)}</b></span>`;
}
const quittung = () => `<div class="quittung" role="status"><span>${IKON.haken.replace('viewBox', 'width="20" viewBox')}${esc(S.quittung.text)}</span>${S.quittung.zurueck ? taste('Zurücknehmen', 'zurueck') : ''}</div>`;
const STELLEN = () => [...EINHEITEN.map((u) => u.name.replace('\u00ad', '')), 'Leitstelle Musterstadt', 'Stadt Musterstadt'];
const schreibzeile = () => { const anordnung = S.art === 'Anordnung', allein = S.art === 'Entscheidung' || S.art === 'Lage'; return `<form class="schreib${W.satz ? ' voll' : ''}" data-form="schreib"><input class="feld" id="zeit" data-w="zeit" inputmode="numeric" maxlength="4" aria-label="Uhrzeit des Ereignisses" value="${esc(W.zeit ?? S.jetzt)}">${klapp('art', 'Art', ['Meldung', 'Anordnung', 'Entscheidung', 'Lage'], { stumm: true, wert: S.art, neu: true }).replace('<option value="">Art</option>', '')}${allein ? '' : klapp('von', anordnung ? 'An' : 'Von', STELLEN(), { stumm: true })}<input class="feld" id="satz" data-w="satz" autocomplete="off" aria-label="Neuer Eintrag ins Einsatztagebuch" placeholder="Was ist geschehen?" value="${esc(W.satz || '')}">${beruehrt() ? taste('Schließen', 'schreib.zu') : ''}<button class="taste haupt">${S.netz ? 'Eintragen' : 'Vormerken'}</button></form>`; };
const dock = () => {
  const pg = SEITEN[S.seite]; if (pg.rahmen === 'verwaltung' || pg.linie === 'keine') return S.quittung ? `<div class="dock">${quittung()}</div>` : '';
  if (S.geraet === 'wagen') return `<div class="dock"><div class="linie${pg.linie === 'voll' ? '' : ' flach'}"></div>${S.quittung ? quittung() : pg.schreib === false ? '' : schreibzeile()}</div>`;
  const n = MARKEN.find((q) => q[0] > S.jetzt), haupt = schmal() && !S.akte && !S.platz ? hauptTaste() : '';
  const unten = `<nav class="unten-nav" aria-label="Bereiche">${schmal() && handGr() === 'handschuh' ? `<button data-t="gehe|ueberblick" ${S.seite === 'ueberblick' ? 'aria-current="true"' : ''}>${IKON.Führung}Überblick</button><button data-t="menue|module">${IKON.mehr}Bereiche</button>` : Object.keys(BEREICHE).map((k) => `<button data-t="bereich|${k}" ${pg.bereich === k ? 'aria-current="true"' : ''}>${IKON[k]}${k === 'Kommunikation' && schmal() ? 'Kommunik.' : k}</button>`).join('')}</nav>`;
  if (S.schreibt) return `<div class="dock">${schreibzeile()}</div>`;
  if (!schmal()) return `<div class="dock">${S.quittung ? quittung() : handGr() === 'handschuh' ? '' : `<div class="linie${pg.linie === 'voll' ? '' : ' flach'}"></div>`}${pg.schreib === false ? unten : unten.replace('</nav>', `${taste('Eintragen', 'schreib.auf')}</nav>`)}</div>`;
  const mitte = `<div class="schmalz">${haupt || `<button class="next" data-t="gehe|${n[3]}"><span class="t1 neben">Als Nächstes</span><b>${uhr(n[0])} ${esc(n[1])}</b></button>`}${pg.schreib === false ? '' : taste('Eintragen', 'schreib.auf')}</div>`;
  return `<div class="dock">${S.quittung ? quittung() : ''}${S.akte || S.platz ? '' : mitte}${unten}</div>`;
};
const handGr = () => S.hand || GERAET[S.geraet][2];

/* ---------- Menüs und Suche ---------- */
const punkt = (wort, tun, o = {}) => `<button type="button" class="punkt-t" data-t="${esc(tun)}" ${o.ist ? 'aria-current="true"' : ''}>${esc(wort)}${o.r ? `<span class="r">${o.r}</span>` : ''}</button>`;
const menue = () => {
  const pg = SEITEN[S.seite], oben = 'top:calc(var(--ziel) + 32px);'; let st = '', h = '';
  if (S.menue === 'module') { st = `${oben}left:12px;right:12px`; h = `<div class="module-b">${pg.rahmen === 'verwaltung' ? `<div>${VERWALTUNG.map((m) => punkt(SEITEN[m]?.name || m, `gehe|${m}`, { ist: m === S.seite })).join('')}</div>` : Object.entries(BEREICHE).filter(([k]) => !schmal() || k === (pg.bereich || 'Führung') || S.alleB).map(([k, l]) => `<div><h4>${k}</h4>${l.filter((m) => SEITEN[m]).map((m) => punkt(SEITEN[m].name, `gehe|${m}`, { ist: m === S.seite, r: ZAEHLER[m] })).join('')}</div>`).join('')}${schmal() ? `<div class="reihe">${S.alleB ? '' : taste('Alle Bereiche', 'alleb')}${taste('Suchen', 'suche.auf')}${taste('Umstände', 'menue|umstaende')}${taste('ELW 1, S3', 'menue|ich')}</div>` : ''}</div>`; }
  if (S.menue === 'umstaende') { st = `${oben}right:12px;width:26em`; h = `${wahl('licht', 'Licht', [['tag', 'Tag'], ['daemmerung', 'Dämmerung'], ['nacht', 'Nacht']], { wert: S.licht, tun: 'licht' })}${wahl('hand', 'Hand', [['maus', 'Maus'], ['hand', 'Finger'], ['handschuh', 'Handschuh']], { wert: handGr(), tun: 'hand' })}<p class="neben t1">Gilt für dieses Gerät, auch wenn sich jemand anderes anmeldet.</p>`; }
  if (S.menue === 'einsatz') { st = `${oben}left:12px;width:24em`; h = `<div><h4>Starkregen Musterstadt</h4><p class="neben">Übung, seit 1530, Einsatzleitung führt</p></div><div>${punkt('Einsatzdaten', 'gehe|einsatzdaten')}${punkt('Zugang und Einrichtung', 'gehe|einrichtung')}${punkt('Alle Einsätze', 'gehe|einsaetze')}${punkt('Verwaltung', 'gehe|v-stand')}</div>`; }
  if (S.menue === 'ich') { st = `${oben}right:12px;width:20em`; h = `<div><h4>S. Beispiel</h4><p class="neben">ELW 1, S3 Einsatz, seit 1540</p></div><div>${punkt('S3 übergeben', 'gehe|uebergabe')}${punkt('Profil und Hinweise', 'gehe|profil')}${punkt('Hilfe zu dieser Seite', 'nichts|Hilfe')}${punkt('Abmelden', 'gehe|anmelden')}</div>`; }
  if (S.menue === 'mehr') { st = `${oben}right:12px;margin-top:60px;width:20em`; h = `<div>${pg.mehr.map(([w, t]) => punkt(w, t || `nichts|${w}`)).join('')}</div>`; }
  if (S.menue === 'suche') return `<div class="menue" style="top:9%;left:50%;margin-left:-22em;width:44em;align-content:start" role="dialog" aria-label="Suchen"><input class="feld t3" id="suchfeld" data-w="suchfeld" data-neu="1" autocomplete="off" aria-label="Suchen" placeholder="Einheit, Person, Eintrag, Seite" value="${esc(W.suchfeld || '')}"><div id="treffer">${treffer()}</div></div>`;
  return h ? `<div class="menue" style="${st}">${h}</div>` : '';
};
const treffer = () => {
  const q = (W.suchfeld || '').trim().toLowerCase(), pas = (s) => s.toLowerCase().replace('\u00ad', '').includes(q), g = [];
  const orte = Object.values(SEITEN).filter((s) => s.rahmen !== 'ohne' && pas(s.name));
  if (!q) g.push(['Passt hierher', [['Meldung eintragen', 'suche.schreib', 'Schreibzeile'], ['Person erfassen', 'gehe|erfassen', 'Betroffene'], ['Einheit alarmieren', 'nichts|Alarmieren', 'Kräfte']]]);
  else {
    g.push(['Finden', [...EINHEITEN.filter((u) => pas(u.name)).map((u) => [u.name, `gehe|kraefte:${u.id}`, u.stand, u.z]), ...Object.keys(FZ).filter((k) => pas(FZ[k][0] + ' ' + k)).map((k) => [`${FZ[k][0]} ${k}`, SEITEN.fahrzeuge ? `gehe|fahrzeuge:${k}` : 'gehe|kraefte', FMS[FZ[k][1]], '']), ...PERSONEN.filter((x) => pas(x.name + ' ' + x.id)).map((x) => [`${x.id} ${x.name}`, `gehe|betroffene:${x.id}`, SKWORT[x.sk]]), ...ETB.filter((x) => pas(x.was)).slice(-3).reverse().map((x) => [x.was, `gehe|etb:${x.nr}`, `ETB Nr. ${x.nr}`])].slice(0, 7)]);
    g.push(['Tun', [[`„${W.suchfeld}“ ins Tagebuch schreiben`, 'suche.schreib', 'wird noch nicht eingetragen']]]);
  }
  g.push(['Gehen', orte.slice(0, q ? 5 : 6).map((s) => [s.name, `gehe|${s.id}`, s.bereich || 'Verwaltung'])]);
  return g.filter((x) => x[1].length).map(([t, l]) => `<h4 class="neben" style="padding:.7em .6em .2em">${t}</h4>${l.map(([w, tun, r, z]) => `<button type="button" class="punkt-t" data-t="${esc(tun)}">${z ? zeichen(z) : ''}<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(w)}</span><span class="r" style="flex:none">${esc(r || '')}</span></button>`).join('')}`).join('');
};

/* ---------- Bild ---------- */
const GERAET = { wagen: [1440, 900, 'maus'], tablet: [1280, 800, 'handschuh'], handy: [390, 844, 'hand'], wand: [1920, 1080, 'maus'] };
const rahmen = () => {
  const pg = SEITEN[S.seite];
  if (pg.rahmen === 'ohne') { const t = pg.inhalt(); return `<div style="grid-row:1/-1;min-height:0">${t}</div>${S.quittung && !pg.wand && !t.includes('class="quittung"') ? `<div class="dock" style="position:absolute;left:0;right:0;bottom:0">${quittung()}</div>` : ''}`; }
  const pl = platz(), a = S.akte && pg.akte ? platzInhalt() : null;
  return `${pg.rahmen === 'geraet' ? kopfGeraet(pg) : kopf()}<div class="leib${pl ? ' mit' : ''}${a?.breit ? ' breit' : ''}${pg.ganz ? ' karte-m' : ''}"><div class="rolle">${pg.rahmen === 'geraet' ? '<span></span>' : ortszeile()}<div class="inhalt${pg.ganz ? ' ganz' : ''}">${pg.inhalt()}</div></div>${pl}</div>${pg.rahmen === 'geraet' ? `<div>${S.quittung ? `<div class="dock">${quittung()}</div>` : pg.haupt ? `<div class="fussleiste">${hauptTaste()}</div>` : ''}</div>` : dock()}${menue()}`;
};
/* Gekoppeltes Gerät: Stelle statt Person, keine Bereiche */
const kopfGeraet = (pg) => `<div><div class="uebung"></div><header class="kopfz"><b>${esc(pg.stelle)}</b><span class="ueb">ÜBUNG</span><span class="neben weit">Starkregen Musterstadt</span><span style="flex:1"></span><button class="uhr${S.netz ? '' : ' netzweg'}" data-t="nichts|Verbindung">${S.netz ? IKON.netz : IKON.ohnenetz}${S.netz || schmal() ? '' : 'Ohne Netz seit 1851 '}<span>${uhr(S.jetzt)}</span></button><button data-t="menue|umstaende" aria-label="Umstände: Licht und Hand">${IKON.licht}</button></header></div>`;

const griff = (n) => { if (!n || !el('app').contains(n)) return null; if (n.id && n.id !== 'app') return `#${CSS.escape(n.id)}`; if (n.dataset.wahl) return `[data-wahl="${CSS.escape(n.dataset.wahl)}"][data-k="${CSS.escape(n.dataset.k)}"]`; if (n.dataset.frage) return `[data-frage="${n.dataset.frage}"][data-k="${n.dataset.k}"]`; return n.dataset.t ? `[data-t="${CSS.escape(n.dataset.t)}"]` : null; };
let vorherSeite = null, vorherPlatz = null;
function male(fokus) {
  const app = el('app'), b = el('buehne'), akt = document.activeElement, war = app.contains(akt) && akt !== app, alt = griff(akt), pos = war && 'selectionStart' in akt ? akt.selectionStart : null;
  const pg = SEITEN[S.seite]; if (pg.geraet && !S.festGeraet) S.geraet = pg.geraet; const [w, h] = GERAET[S.geraet];
  const oben = app.querySelector('.rolle')?.scrollTop, seit = app.querySelector('.platz>.innen')?.scrollTop, gleich = vorherSeite === S.seite, pk = `${S.akte}|${S.platz}`;
  app.className = `${pg.wand ? 'sys wand' : 'app'} l-${S.licht} h-${handGr()}`; app.style.cssText = `width:${w}px;height:${h}px`;
  const vorAl = app.querySelector('.alarmz>span')?.textContent; app.innerHTML = rahmen(); const nunAl = app.querySelector('.alarmz'); if (nunAl && nunAl.querySelector('span').textContent === vorAl) nunAl.style.animation = 'none';
  const k = Math.min(1, b.parentElement.clientWidth / w); b.style.cssText = `width:${w * k}px;height:${h * k}px`; app.style.transform = k < 1 ? `scale(${k})` : 'none'; app.style.transformOrigin = '0 0';
  app.querySelectorAll('.linie').forEach((l) => (l.innerHTML = linie(l.clientWidth, l.clientHeight, l.classList.contains('flach'))));
  const r = app.querySelector('.rolle'), pi = app.querySelector('.platz>.innen'); if (r) r.scrollTop = S.unten ? 1e6 : gleich ? oben : 0; S.unten = false; if (pi && gleich && pk === vorherPlatz) { pi.scrollTop = seit; pi.parentElement.style.animation = 'none'; }
  vorherSeite = S.seite; vorherPlatz = pk;
  if (fokus || war) for (const s of [fokus, alt, '.platz h3', '.ort h2 button']) { const n = s && app.querySelector(s); if (n) { n.focus({ preventScroll: !fokus }); if (pos !== null && s === alt && n.setSelectionRange) try { n.setSelectionRange(pos, pos); } catch { /* Zahlfeld */ } break; } }
  document.dispatchEvent(new Event('gemalt'));
}
/** Quittung unten, zehn Sekunden. zurueck: Funktion, die den alten Stand herstellt */
const melde = (text, zurueck) => { S.quittung = { text, zurueck }; clearTimeout(S.t); S.t = setTimeout(() => { S.quittung = null; if (document.activeElement?.id !== 'satz') male(); }, 10000); };
/** Eintrag ins Tagebuch. Ohne Netz ohne Nummer. */
const trage = (art, wer, was, zeit = S.jetzt) => { ETB.forEach((x) => (x.neu = false)); const vor = !S.netz; ETB.push({ zeit, nr: vor ? null : S.nr++, art, wer, was, folge: '', neu: true, vor }); return vor ? 'Vorgemerkt' : `Nr. ${S.nr - 1} im Tagebuch`; };
/** Handlung mit Eintrag und Rückweg: buche('Transport angeordnet',['Anordnung','Einsatzleitung an …','Text ohne Namen'],()=>{zurück}) Zurücknehmen schreibt einen zweiten Eintrag. */
const buche = (kurz, [art, wer, was], zurueck) => { const n = trage(art, wer, was), nr = S.nr - 1; melde(`${kurz}. ${n}.`, zurueck && (() => { zurueck(); trage('Meldung', 'Einsatzleitung', `Rücknahme zu Nr. ${nr}: ${was}`); })); };

Object.assign(TUN, {
  gehe: (z) => gehe(z), nichts: (w) => melde(`${w || 'Das'}: im Prototyp nicht gebaut`), menue: (m) => { S.menue = S.menue === m ? null : m; S.alleB = false; }, alleb: () => (S.alleB = true),
  bereich: (k) => { if (SEITEN[S.seite].bereich === k) S.menue = S.menue === 'module' ? null : 'module'; else gehe(zuletzt[k] || BEREICHE[k][0]); },
  platz: (x) => { S.platz = S.platz === x ? null : x; S.menue = null; return '.platz h3'; }, 'platz.zu': () => { const a = S.akte; S.akte = S.platz = S.offen = S.frage = null; return a ? `[data-t$=":${CSS.escape(a)}"]` : null; },
  gesehen: (id) => { gesehen.add(id); }, frage: (t) => { S.frage = t; return '.rueck button'; }, 'frage.nein': () => { S.frage = null; }, zurueck: () => { S.quittung?.zurueck(); S.quittung = null; },
  'angabe.auf': (id) => { S.offen = id; delete W[`an.${id}`]; return '.offen .feld,.offen [aria-pressed=true]'; }, 'angabe.nein': () => { S.offen = null; }, 'angabe.wahl': (w, n) => TUN['angabe.ja'](n.dataset.wahl.slice(3)), 'angabe.ja': (id) => { const alt = A[id]; if (W[`an.${id}`] !== undefined) A[id] = W[`an.${id}`]; S.offen = null; melde('Übernommen', () => { if (alt === undefined) delete A[id]; else A[id] = alt; }); return `[data-t="angabe.auf|${CSS.escape(id)}"]`; },
  'suche.auf': () => { S.menue = 'suche'; W.suchfeld = ''; return '#suchfeld'; }, 'suche.schreib': () => { S.menue = null; if (W.suchfeld) W.satz = W.suchfeld; S.schreibt = true; return '#satz'; },
  'schreib.auf': () => { S.schreibt = true; return '#satz'; }, 'schreib.zu': () => { S.schreibt = false; }, licht: (l) => { S.licht = l; }, hand: (h) => { S.hand = h; }, zaehl: (x) => { const [id, d] = x.split(':'); W[id] = Math.max(0, +(W[id] ?? 0) + +d); },
  'alles.zeigen': () => { Object.keys(W).filter((k) => /\.(frage|suche)$/.test(k)).forEach((k) => delete W[k]); },
});
const rufe = (t, n) => { const i = t.indexOf('|'), name = i < 0 ? t : t.slice(0, i), wert = i < 0 ? '' : t.slice(i + 1); if (name !== 'frage') S.frage = null; if (!['menue', 'alleb', 'licht', 'hand'].includes(name)) S.menue = null; const f = TUN[name]; male(f ? f(wert, n) : void melde('Im Prototyp nicht gebaut')); };
document.addEventListener('click', (ev) => {
  if (!ev.target.closest('#app')) return;
  let n = ev.target.closest('[data-wahl]'); if (n) { const g = W[n.dataset.wahl] === n.dataset.k && !n.dataset.tun; W[n.dataset.wahl] = g ? undefined : n.dataset.k; if (n.dataset.tun) TUN[n.dataset.tun]?.(n.dataset.k, n); return male(); }
  n = ev.target.closest('[data-frage]'); if (n) { const k = `${n.dataset.frage}.frage`; W[k] = W[k] === n.dataset.k ? undefined : n.dataset.k; return male(); }
  n = ev.target.closest('[data-t]'); if (n) return rufe(n.dataset.t, n);
  if (S.menue && !ev.target.closest('.menue')) { S.menue = null; male(); }
});
document.addEventListener('input', (ev) => { const n = ev.target.closest('#app [data-w]'); if (!n || n.tagName === 'SELECT') return; W[n.dataset.w] = n.value; if (n.id === 'satz') n.form.classList.toggle('voll', !!n.value.trim()); if (n.id === 'suchfeld') el('treffer').innerHTML = treffer(); else if (n.dataset.neu) male(); });
document.addEventListener('change', (ev) => { const n = ev.target.closest('#app select[data-w]'); if (!n) return; W[n.dataset.w] = n.value; if (n.id === 'art') S.art = n.value; if (n.dataset.neu) male(); });
document.addEventListener('submit', (ev) => {
  if (!ev.target.closest('#app')) return; ev.preventDefault(); if (ev.target.dataset.form !== 'schreib') return rufe(ev.target.dataset.form);
  const t = (W.satz || '').trim(), z = String(W.zeit ?? S.jetzt); if (!t) return el('satz').focus(); if (!/^\d{3,4}$/.test(z) || +z % 100 > 59 || +z > S.jetzt) return el('zeit').focus();
  const allein = S.art === 'Entscheidung' || S.art === 'Lage'; if (!allein && !W.von) return el('von').focus();
  const n = trage(S.art, allein ? 'Einsatzleitung' : S.art === 'Anordnung' ? `Einsatzleitung an ${W.von}` : `${W.von} an Einsatzleitung`, t, +z); melde(`${S.art} eingetragen. ${n}.`); W.satz = W.von = ''; delete W.zeit; S.schreibt = false; if (S.seite === 'etb') S.unten = true; male();
});
document.addEventListener('keydown', (ev) => {
  const im = ev.target.closest?.('#app') || ev.target === document.body, tippt = /INPUT|TEXTAREA|SELECT/.test(ev.target.tagName);
  if (im && ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k' || (ev.key === '/' && !tippt && ev.target !== document.body))) { ev.preventDefault(); return rufe('suche.auf'); }
  if (!ev.target.closest?.('#app')) return;
  if (S.menue === 'suche' && (ev.key === 'ArrowDown' || ev.key === 'ArrowUp' || (ev.key === 'Enter' && ev.target.id === 'suchfeld'))) { const l = [...el('app').querySelectorAll('#treffer .punkt-t')]; ev.preventDefault(); if (ev.key === 'Enter') return l[0]?.click(); const i = l.indexOf(document.activeElement); return (l[i + (ev.key === 'ArrowDown' ? 1 : -1)] || el('suchfeld')).focus(); }
  if ((ev.key === 'ArrowDown' || ev.key === 'ArrowUp') && ev.target.closest('.zeile') && !tippt) { const l = [...el('app').querySelectorAll('.inhalt .zeile .haupts .verweis')], i = l.findIndex((n) => ev.target.closest('.zeile').contains(n)); ev.preventDefault(); return l[i + (ev.key === 'ArrowDown' ? 1 : -1)]?.focus(); }
  if (ev.key === 'Enter' && S.offen && ev.target.id === `an.${S.offen}` && ev.target.tagName === 'INPUT' && !ev.target.form) { ev.preventDefault(); return rufe(`angabe.ja|${S.offen}`); }
  if (ev.key !== 'Escape') return;
  if (S.menue) { S.menue = null; return male('.ort h2 button'); } if (S.frage) return rufe('frage.nein'); if (S.offen) return rufe('angabe.nein'); if (S.schreibt) { S.schreibt = false; return male(); } if (S.akte || S.platz) rufe('platz.zu');
});
