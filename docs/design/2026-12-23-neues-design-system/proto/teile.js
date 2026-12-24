// Lebenslinie, Bausteine des Prototyps. Jede Funktion gibt HTML zurück. Wegwerf-Code, keine Vorlage für frontend/.
const el = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const min = (t) => Math.floor(t / 100) * 60 + (t % 100); // 1858 → 1138
const uhr = (t) => String(t).padStart(4, '0');
const plus = (t, m) => { const x = (min(t) + m + 1440) % 1440; return Math.floor(x / 60) * 100 + (x % 60); };
const vor = (t) => { let d = min(S.jetzt) - min(t); if (d < 0) d += 1440; return d < 60 ? `${d} min` : `${Math.floor(d / 60)} h ${d % 60 ? `${d % 60} min` : ''}`.trim(); };
/* Zahlen stehen als Ziffern, auch am Satzanfang: sie werden gesucht, nicht gelesen. */
const ZAHLWORT = Array.from({ length: 100 }, (_, i) => String(i));
const schmal = () => S.geraet === 'handy';
const beruehrt = () => S.geraet !== 'wagen';

/* Zustand. W: Eingaben nach Feld-ID. A: am Ort geänderte Angaben. */
const S = { licht: 'daemmerung', hand: null, geraet: 'wagen', seite: 'ueberblick', akte: null, offen: null, frage: null, menue: null, platz: null, quittung: null, netz: true, alarm: true, vergleich: false, jetzt: 1858, nr: 194, art: 'Meldung', weg: true };
const W = {}; const A = {};

const svg = (d, v = 20) => `<svg viewBox="0 0 ${v} ${v}" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">${d}</svg>`;
const IKON = {
  zu: svg('<path d="M4 4l12 12M16 4L4 16"/>'), zurueck: svg('<path d="M12 4l-6 6 6 6"/>'), weiter: svg('<path d="M8 4l6 6-6 6"/>'), unten: '<svg class="pfeil" viewBox="0 0 10 10" aria-hidden="true"><path d="M1 3l4 4 4-4" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  uhr: svg('<circle cx="10" cy="10" r="7.5"/><path d="M10 5.500V10l3 2"/>'), schloss: svg('<path d="M4 9h12v8H4zM6.500 9V6.500a3.500 3.500 0 017 0V9"/>'), suche: svg('<circle cx="8.500" cy="8.500" r="5.500"/><path d="M12.500 12.500L17 17"/>'),
  netz: svg('<path d="M2 7.500a12 12 0 0116 0M5 11a7.500 7.500 0 0110 0M8 14.500a3 3 0 014 0"/>'), ohnenetz: svg('<path d="M2 7.500a12 12 0 0116 0M5 11a7.500 7.500 0 0110 0M8 14.500a3 3 0 014 0M3 17L17 2"/>'),
  alarm: '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M5 0l5 9.500H0z" fill="currentColor"/></svg>', eingang: svg('<path d="M3 4h14v12H3zM3 11h4l1.500 2h3L13 11h4"/>'),
  licht: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.500" fill="none" stroke="currentColor" stroke-width="2"/><path d="M10 2.500a7.500 7.500 0 010 15z" fill="currentColor"/></svg>',
  mehr: svg('<path d="M4 10h.01M10 10h.01M16 10h.01" stroke-width="3.500" stroke-linecap="round"/>'), haken: svg('<path d="M4 10.500l4 4 8-9"/>'), datei: svg('<path d="M5 2.500h6l4 4v11H5zM11 2.500v4h4"/>'), plus: svg('<path d="M10 4v12M4 10h12"/>'), minus: svg('<path d="M4 10h12"/>'),
  Führung: svg('<path d="M7 3h8v5H7zM2 14h6v5H2zM14 14h6v5h-6zM11 8v3M5 14v-3h12v3"/>', 22), Kräfte: svg('<path d="M2 7h18v11H2zM11 7v11M2 12.500h18"/><circle cx="8" cy="3.500" r="1"/><circle cx="14" cy="3.500" r="1"/>', 22),
  Betroffene: svg('<circle cx="11" cy="7" r="4"/><path d="M3 20c0-5 3.500-7 8-7s8 2 8 7"/>', 22), Lage: svg('<path d="M2 5l6-2 6 2 6-2v14l-6 2-6-2-6 2zM8 3v14M14 5v14"/>', 22), Kommunikation: svg('<path d="M2 4h18v12H9l-5 4v-4H2z"/>', 22),
};
const FORM = { rot: IKON.alarm, gelb: '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M5 0l5 5-5 5-5-5z" fill="currentColor"/></svg>' };

/* ---------- Auskunft ---------- */
/** Taktisches Zeichen. k aus ZEICHEN. */
const zeichen = (k) => (ZEICHEN[k] ? `<span class="z" aria-hidden="true">${ZEICHEN[k][S.licht === 'tag' ? 't' : 'n']}</span>` : '');
/** Kennung zum Vorlesen: R-012, 83-1. Feste Breite. */
const kennung = (s) => `<span class="kn">${esc(s)}</span>`;
/** ton: 'rot' | 'gelb' | 'ruhig' | 'fehlt'. q = jemand kümmert sich (umrandet). */
const stand = (ton, wort, q) => `<span class="stand ${ton}${q ? ' q' : ''}">${FORM[ton] || ''}${esc(wort)}</span>`;
const SKWORT = ['nicht gesichtet', 'SK I', 'SK II', 'SK III', 'SK IV', 'tot', 'unverletzt'];
const sk = (n) => `<span class="sk sk${n}">${n === 0 ? 'offen' : SKWORT[n]}</span>`;
/** Fahrzeug mit Status als Wort im Satz. */
const fz = (k) => { const f = FZ[k]; return `<span class="fz" title="Status ${f[1]}: ${FMS[f[1]]}"><i class="${{ 5: 'rot', 6: 'gelb' }[f[1]] || ''}">${f[1]}</i>${esc(f[0])} ${kennung(k)}</span>`; };
/** Zahl mit Maßstab. zahl(8,'warten',{von:5,ton,tun,balken:[[wert,ton]],max}) */
const zahl = (wert, wort, o = {}) => `<section class="zahl"><div class="zz"><span class="t5 ${o.ton ? o.ton + 'text' : ''}">${esc(wert)}</span>${o.tun ? verweis(wort, o.tun).replace('class="', 'class="t3 ') : `<span class="t3">${esc(wort)}</span>`}${o.neben ? `<span class="neben">${esc(o.neben)}</span>` : ''}</div>${o.balken ? `<div class="spurb" aria-hidden="true">${o.balken.map(([w, t]) => `<i class="${t || ''}" style="width:${(w / o.max) * 100}%"></i>`).join('')}</div>` : ''}${o.unten || ''}</section>`;
/** Sichtungsband. liste: Personen mit sk. */
const sichtband = (l) => { const n = [1, 2, 3, 4, 5, 6, 0].map((k) => [k, l.filter((p) => p.sk === k).length]).filter((x) => x[1]); return `<div class="sicht">${n.map(([k, c]) => `<div style="flex:${c} 1 0"><span class="sk sk${k}">${c}</span><span class="t1 neben">${k ? SKWORT[k] : 'offen'}</span></div>`).join('')}</div>`; };
/** Spur: wie weit ist die Sache? spur(['gemeldet','zugesagt','da'],1) */
const spur = (l, ist) => `<ol class="spur">${l.map((x, i) => `<li class="${i < ist ? 'war' : i === ist ? 'ist' : ''}"${i === ist ? ' aria-current="step"' : ''}>${esc(x)}</li>`).join('')}</ol>`;
/** Verlauf: [[zeit, text, rechts?]] neueste zuerst */
const verlauf = (l) => (l.length ? `<ol class="verlauf">${l.map(([z, t, r]) => `<li><b>${uhr(z)}</b><span>${t}</span>${r ? `<span>${r}</span>` : ''}</li>`).join('')}</ol>` : zustand('leer', 'Noch kein Eintrag'));
/** Zustandszeile. art: 'leer' | 'laedt' | 'gesperrt' | 'ohnenetz' | 'ausfall' */
const zustand = (art, satz, taste = '') => (art === 'laedt' ? `<div class="stapel dicht" role="status" aria-label="${esc(satz)}"><span class="lade"></span><span class="lade" style="--w:80%"></span><span class="lade" style="--w:45%"></span></div>` : `<div class="zustand">${{ gesperrt: IKON.schloss, ohnenetz: IKON.ohnenetz, ausfall: IKON.alarm }[art] || ''}<span>${esc(satz)}</span>${taste}</div>`);

/* ---------- Bedienung. tun ist immer 'name' oder 'name|wert' und ruft TUN.name(wert, element) ---------- */
/** taste('Fahrzeuge holen','fz.holen',{haupt,still,nur:IKON.x,sperr:'Grund',frage:'Folge',ja:'Endgültig …',netz:true,kbd:'N'}) */
const taste = (wort, tun, o = {}) => {
  const sperr = o.sperr || (o.netz && !S.netz && 'Ohne Netz nicht möglich');
  if (sperr) return `<span class="sperre" tabindex="0">${IKON.schloss}<span>${esc(wort)}: ${esc(sperr)}</span></span>`;
  if (o.frage && S.frage === tun) return `<div class="rueck" role="group"><p>${esc(o.frage)}</p><div class="reihe">${taste(o.nein || 'Behalten', 'frage.nein')}${taste(o.ja || wort, tun)}</div></div>`;
  const t = o.frage ? `frage|${tun}` : tun;
  return `<button type="button" class="taste${o.haupt ? ' haupt' : ''}${o.still ? ' still' : ''}${o.nur ? ' nur' : ''}" data-t="${esc(t)}"${o.nur ? ` aria-label="${esc(wort)}" title="${esc(wort)}"` : ''}>${o.nur || esc(wort)}${o.kbd && !beruehrt() ? ` <kbd>${o.kbd}</kbd>` : ''}</button>`;
};
const verweis = (wort, tun, html) => `<button type="button" class="verweis" data-t="${esc(tun)}">${html || esc(wort)}</button>`;
/** Ein Ding als Wort im Satz, führt zur Akte: ding('einheit','rett') */
const ding = (art, id) => { const d = DINGE[art](id); return `<span class="wort">${d.z ? zeichen(d.z) : ''}${verweis(d.name, `gehe|${d.seite}:${id}`)}</span>`; };
/** feld('fz.name','Bezeichnung',{art:'text|zahl|zeit|lang|suche',wert,hilf,breit,vorschlag:[…]}) Wert steht in W[id] */
const feld = (id, etikett, o = {}) => {
  const v = W[id] ?? o.wert ?? '';
  const i = o.art === 'lang' ? `<textarea class="feld" id="${id}" data-w="${id}" rows="3">${esc(v)}</textarea>` : `<input class="feld" id="${id}" data-w="${id}" value="${esc(v)}" autocomplete="off"${o.art === 'zahl' || o.art === 'zeit' ? ' inputmode="numeric"' : ''}${o.art === 'geheim' ? ' type="password"' : ''}${o.breit ? ` style="width:${o.breit}"` : ''}${o.vorschlag ? ` list="${id}-l"` : ''}${o.stumm ? ` aria-label="${esc(etikett)}" placeholder="${esc(etikett)}"` : ''}>${o.vorschlag ? `<datalist id="${id}-l">${o.vorschlag.map((x) => `<option>${esc(x)}</option>`).join('')}</datalist>` : ''}`;
  return o.stumm ? i : `<div class="feldg"><label for="${id}">${esc(etikett)}</label>${i}${o.hilf ? `<span class="hilf">${esc(o.hilf)}</span>` : ''}</div>`;
};
/** Klappliste, ab etwa sieben Möglichkeiten. optionen: ['a'] oder [['wert','Wort']] */
const klapp = (id, etikett, optionen, o = {}) => { const v = W[id] ?? o.wert ?? ''; const s = `<select class="feld" id="${id}" data-w="${id}"${o.neu ? ' data-neu="1"' : ''}${o.stumm ? ` aria-label="${esc(etikett)}"` : ''}><option value="">${o.stumm ? esc(etikett) : 'wählen'}</option>${optionen.map((x) => (Array.isArray(x) ? x : [x, x])).map(([w, t]) => `<option value="${esc(w)}"${String(v) === String(w) ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`; return o.stumm ? s : `<div class="feldg"><label for="${id}">${esc(etikett)}</label>${s}</div>`; };
/** Wahl aus sichtbaren Möglichkeiten. Wert steht in W[id]. o.tun ruft zusätzlich TUN[tun](wert). o.flaechen = gleich große Flächen */
const wahl = (id, etikett, optionen, o = {}) => { const v = W[id] ?? o.wert; const w = `<div class="wahl${o.flaechen ? ' flaechen' : ''}" role="group" aria-label="${esc(etikett)}">${optionen.map((x) => (Array.isArray(x) ? x : [x, x])).map(([k, t]) => `<button type="button" data-wahl="${id}" data-k="${esc(k)}"${o.tun ? ` data-tun="${o.tun}"` : ''} aria-pressed="${String(v) === String(k)}">${esc(t)}</button>`).join('')}</div>`; return o.stumm ? w : `<div class="feldg"><span class="et">${esc(etikett)}</span>${w}</div>`; };
/** Sichtung auf sechs Flächen, nie vorbelegt. Wert (1–6) steht in W[id] */
const skwahl = (id) => `<div class="feldg"><span class="et">Sichtung</span><div class="skwahl">${[1, 2, 3, 4, 6, 5].map((n) => `<button type="button" class="sk sk${n}" data-wahl="${id}" data-k="${n}" aria-pressed="${String(W[id]) === String(n)}">${SKWORT[n]}</button>`).join('')}</div></div>`;
/** Fragenleiste: Fragen mit Zahl, ein Druck filtert. fragen('fz',[['frei',2,'frei'],['aus',1,'Ausfall','rot']],{suche:'Fahrzeug'}); aktiv steht in W['fz.frage'], Suchtext in W['fz.suche'] */
const fragen = (id, l, o = {}) => `<div class="fragen" role="group" aria-label="Fragen">${l.map(([k, n, wort, ton]) => `<button type="button" data-frage="${id}" data-k="${k}" aria-pressed="${W[`${id}.frage`] === k}"><b class="${ton && n ? ton + 'text' : ''}">${n}</b>${esc(wort)}</button>`).join('')}${o.suche ? `<input class="feld" id="${id}.suche" data-w="${id}.suche" data-neu="1" value="${esc(W[`${id}.suche`] || '')}" placeholder="${esc(o.suche)} suchen" aria-label="${esc(o.suche)} suchen" autocomplete="off">` : ''}</div>`;
const gefragt = (id, k) => W[`${id}.frage`] === k;
const gesucht = (id, ...t) => { const s = (W[`${id}.suche`] || '').toLowerCase(); return !s || t.join(' ').toLowerCase().includes(s); };
/** Angaben einer Akte. [[etikett, wert, id?, {auswahl:[…], art, fehlt, tun}]] Mit id ist der Wert am Ort änderbar, gespeichert in A[id]. */
const angaben = (l) => `<dl class="angaben">${l.filter(Boolean).map(([et, w, id, o = {}]) => {
  const v = id && A[id] !== undefined ? esc(A[id]) : w;
  if (id && S.offen === id) return `<div class="offen">${o.auswahl ? wahl(`an.${id}`, et, o.auswahl, { wert: A[id] ?? w, tun: 'angabe.wahl' }) : feld(`an.${id}`, et, { wert: A[id] ?? w, art: o.art })}<div class="reihe">${o.auswahl ? '' : taste('Übernehmen', `angabe.ja|${id}`, { haupt: true })}${taste('Abbrechen', 'angabe.nein')}</div></div>`;
  const leer = v === '' || v == null;
  return `<dt>${esc(et)}</dt><dd>${id && S.netz ? verweis(leer ? 'eintragen' : '', `angabe.auf|${id}`, leer ? null : v) : id ? `${leer ? '—' : v} <span class="neben t1">ohne Netz gesperrt</span>` : leer ? '—' : v}${o.dazu || ''}</dd>`;
}).join('')}</dl>`;
/** Nächster Schritt. naechst({ton,satz,dazu,wort,q,tasten:html,gross}) */
const naechst = (o) => `<section class="naechst ${o.ton || ''}${o.gross ? ' gross' : ''}"><div><p class="satz">${o.satz}</p>${o.dazu || o.wort ? `<p class="dazu">${o.wort ? stand(o.ton || 'ruhig', o.wort, o.q) : ''}${o.dazu ? `<span>${o.dazu}</span>` : ''}</p>` : ''}</div>${o.tasten ? `<div class="tun">${o.tasten}</div>` : ''}</section>`;
/** Zeile einer Liste. zeile({links,titel,dazu,stand,rechts,taste,tun,ist,neu}) */
const zeile = (o) => `<li class="zeile${o.neu ? ' neu' : ''}"${o.tun ? ` data-t="${esc(o.tun)}"` : ''}${o.ist ? ' aria-current="true"' : ''}><div class="z1">${o.links || ''}</div><div class="stell"><div class="haupts">${o.tun ? verweis('', o.tun, o.titel) : `<span>${o.titel}</span>`}</div>${o.dazu ? `<div class="dazu">${o.dazu}</div>` : ''}${o.stand ? `<div class="sta">${o.stand}</div>` : ''}</div><div class="rechts">${o.rechts || ''}</div><div class="tat">${o.taste || ''}</div></li>`;
/** Spaltenköpfe über einer breiten Liste: spalten(['Sichtung','Person','Befund','Stand','Verbleib','']) */
const spalten = (k) => `<li class="zeile kopfr" aria-hidden="true"><div class="z1">${esc(k[0] || '')}</div><div class="stell"><div class="haupts">${esc(k[1] || '')}</div><div class="dazu">${esc(k[2] || '')}</div><div class="sta">${esc(k[3] || '')}</div></div><div class="rechts">${esc(k[4] || '')}</div><div class="tat">${esc(k[5] || '')}</div></li>`;
/** Liste in Gruppen: [{titel,summe,zeilen:[html]}] */
const liste = (g) => g.filter((x) => x.zeilen.length).map((x) => `<section class="gruppe">${x.titel ? `<header><h3>${esc(x.titel)}</h3><span class="neben">${x.summe ?? x.zeilen.length}</span></header>` : ''}<ul>${x.kopf ? spalten(x.kopf) : ''}${x.zeilen.join('')}</ul></section>`).join('') || zustand('leer', 'Nichts gefunden. ', taste('Alle zeigen', 'alles.zeigen'));
/** Tabelle nur zum Vergleichen. kopf:[…], zeilen:[{tun,ist,z:[…]}] */
const tabelle = (kopf, zeilen) => `<table class="tab"><thead><tr>${kopf.map((k) => `<th${k.startsWith('>') ? ' class="r"' : ''}>${esc(k.replace('>', ''))}</th>`).join('')}</tr></thead><tbody>${zeilen.map((r) => `<tr${r.tun ? ` data-t="${esc(r.tun)}"` : ''}${r.ist ? ' aria-current="true"' : ''}>${r.z.map((c, i) => `<td${kopf[i]?.startsWith('>') ? ' class="r"' : ''}>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
/** Tafel: [{titel,summe,inhalt}] und Block darin */
const tafel = (sp) => `<div class="tafel">${sp.map((s) => `<section><header><h3>${esc(s.titel)}</h3><span class="neben">${s.summe ?? ''}</span></header>${s.inhalt}</section>`).join('')}</div>`;
const block = (o) => `<article class="block${o.unter ? ' unter' : ''}${o.kommt ? ' kommt' : ''}${o.neu ? ' neu' : ''}"${o.tun ? ` data-t="${esc(o.tun)}"` : ''}${o.ist ? ' aria-current="true"' : ''}><div class="kopf"><div>${o.links || ''}</div><h4>${o.tun ? verweis('', o.tun, o.titel) : o.titel}</h4><b>${o.rechts || ''}</b></div>${o.stand ? `<div>${o.stand}</div>` : ''}${o.dazu ? `<p class="neben">${o.dazu}</p>` : ''}${o.unten || ''}</article>`;
/** Zeitplan. zeitplan({von:1800,bis:2400,bahnen:[{name,balken:[{von,bis,art:'ist|soll|offen|rot|gelb',wort,tun}],punkte:[{zeit,wort,art:'war|rot|gelb'}]}]}) Zeiten als HHMM, über Mitternacht 2430 für 0030. Am Handy wird daraus eine Liste. */
const zeitplan = (o) => {
  const a = min(o.von), b = min(o.bis), x = (t) => Math.max(0, Math.min(100, ((min(t) - a) / (b - a)) * 100)), zt = (t) => uhr(Math.floor(t / 100) % 24 * 100 + (t % 100));
  if (schmal()) { const l = o.bahnen.flatMap((n) => [...(n.balken || []).map((q) => [q.von, q.bis, n.name, q]), ...(n.punkte || []).map((q) => [q.zeit, null, n.name, q])]).sort((p, q) => min(p[0]) - min(q[0])); const k = l.findIndex((q) => min(q[0]) > min(S.jetzt)); return `<ul>${l.map(([v, bis, name, q], i) => `${i === k ? `<li class="zustand"><b style="background:var(--text);color:var(--raum);padding:3px 8px">Jetzt ${uhr(S.jetzt)}</b></li>` : ''}${zeile({ links: `<b>${zt(v)}</b>`, titel: name, dazu: `${esc(q.wort || '')}${bis ? `, bis ${zt(bis)}` : ''}`, tun: q.tun })}`).join('')}</ul>`; }
  const st = []; for (let h = Math.ceil(a / 60); h * 60 <= b; h += b - a > 900 ? 3 : b - a > 480 ? 2 : 1) st.push(h);
  return `<div class="plan"><div class="innen"><div class="achse"><i></i><div>${st.map((h) => `<span style="left:${((h * 60 - a) / (b - a)) * 100}%">${uhr((h % 24) * 100)}</span>`).join('')}</div></div>${o.bahnen.map((n) => `<div class="bahn"><div class="name">${n.name}</div><div class="gleis">${(n.balken || []).map((q) => { const tag = q.tun ? 'button' : 'div'; return `<${tag} class="balken ${q.art || 'ist'}"${q.tun ? ` data-t="${esc(q.tun)}"` : ''} title="${esc([q.wort].flat()[0] || '')} ${zt(q.von)} bis ${zt(q.bis)}" style="left:${x(q.von)}%;width:calc(${x(q.bis) - x(q.von)}% - 3px)">${esc(q.wort || '')}</${tag}>`; }).join('')}${(n.punkte || []).map((q) => `<span class="punkt ${q.art || ''}" style="left:${x(q.zeit)}%">${esc(q.wort || '')}</span>`).join('')}</div></div>`).join('')}<div style="position:absolute;top:0;bottom:0;left:calc(var(--b)*12);right:0;pointer-events:none"><div class="jetztstrich" style="left:${x(S.jetzt)}%"><b>${uhr(S.jetzt)}</b></div></div></div></div>`;
};
/** Kurve über der Zeit. kurve({von,bis,hoehe,min,max,einheit,reihen:[{punkte:[[zeit,wert]],art:'war|soll',wort}],marken:[[wert,wort,ton]]}) */
const kurve = (o) => {
  const B = 1000, H = o.hoehe || 180, a = min(o.von), b = min(o.bis), x = (t) => ((min(t) - a) / (b - a)) * B, y = (v) => H - 6 - ((v - o.min) / (o.max - o.min)) * (H - 16);
  return `<div style="position:relative;height:${H}px"><svg viewBox="0 0 ${B} ${H}" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%" aria-hidden="true">${(o.marken || []).map(([v, , t]) => `<path d="M0 ${y(v)}H${B}" stroke="var(--${t || 'rand'})" stroke-width="2" stroke-dasharray="10 7" vector-effect="non-scaling-stroke"/>`).join('')}${o.reihen.map((r) => `<path d="M${r.punkte.map(([t, v]) => `${x(t)} ${y(v)}`).join('L')}" fill="none" stroke="var(--text)" stroke-width="${r.art === 'soll' ? 2.5 : 4}" ${r.art === 'soll' ? 'stroke-dasharray="3 9" stroke-linecap="round"' : ''} vector-effect="non-scaling-stroke"/>`).join('')}<path d="M${x(S.jetzt)} 0V${H}" stroke="var(--text)" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>${(o.marken || []).map(([v, w]) => `<span class="t1 fett" style="position:absolute;left:0;top:${y(v) - 22}px">${esc(w)}</span>`).join('')}<b style="position:absolute;top:0;left:${x(S.jetzt) / 10}%;transform:translateX(-50%);background:var(--text);color:var(--raum);padding:3px 7px;line-height:1.1" class="t1">${uhr(S.jetzt)}</b>${o.reihen.filter((r) => r.wort).map((r) => { const [t, v] = r.punkte[r.punkte.length - 1]; return `<span class="t1 fett" style="position:absolute;right:${Math.max(0, 100 - x(t) / 10)}%;top:${Math.min(H - 20, y(v) + 6)}px;background:var(--raum)">${esc(r.wort)}</span>`; }).join('')}</div>`;
};
/** Schritte: schritte(['Lage','Aufträge','Abschluss'],1,'Noch nichts geändert') */
const schritte = (l, ist, satz) => `<div class="stapel dicht">${schmal() ? `<p class="fett">Schritt ${ist + 1} von ${l.length}: ${esc(l[ist])}</p>` : `<ol class="leiste">${l.map((x, i) => `<li class="${i < ist ? 'war' : ''}"${i === ist ? ' aria-current="step"' : ''}><i>${i < ist ? '✓' : i + 1}</i>${esc(x)}</li>`).join('')}</ol>`}${satz ? `<p class="neben">${esc(satz)}</p>` : ''}</div>`;
/** Gegenüberstellung: gegen(['','Gemeldet','Aufgenommen'],[['Alter','71','~70',true]]) true = abweichend */
const gegen = (kopf, z) => `<div class="gegen">${kopf.map((k) => `<div class="kopfz2">${esc(k)}</div>`).join('')}${z.map(([a, b, c, d]) => `<div class="neben">${esc(a)}</div><div class="${d ? 'anders' : ''}">${b}</div><div class="${d ? 'anders' : ''}">${c}</div>`).join('')}</div>`;
/** QR-Code als Bild (nicht lesbar, nur zum Zeigen) */
const code = (g = 200) => { let s = 7, p = ''; const n = 25; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { s = (s * 1103515245 + 12345) & 0x7fffffff; const e = (a, b) => x >= a && x < a + 7 && y >= b && y < b + 7; const E = (a, b) => { const i = x - a, j = y - b; return i === 0 || i === 6 || j === 0 || j === 6 || (i > 1 && i < 5 && j > 1 && j < 5); }; const an = e(0, 0) ? E(0, 0) : e(18, 0) ? E(18, 0) : e(0, 18) ? E(0, 18) : s % 5 < 2; if (an) p += `M${x} ${y}h1v1h-1z`; } return `<svg viewBox="-2 -2 29 29" width="${g}" height="${g}" role="img" aria-label="QR-Code, Beispiel" style="background:#fff"><path d="${p}" fill="#000"/></svg>`; };
/** Zähler − Zahl + */
const zaehler = (id, wort, o = {}) => `<div class="reihe" role="group" aria-label="${esc(wort)}">${taste('Einer weniger', `zaehl|${id}:-1`, { nur: IKON.minus })}<b class="t4" style="min-width:2.2em;text-align:center">${W[id] ?? o.wert ?? 0}</b>${taste('Einer mehr', `zaehl|${id}:1`, { nur: IKON.plus })}<span>${esc(wort)}</span></div>`;

/* ---------- Karte von Musterstadt, schematisch. Orte in Prozent der Fläche ---------- */
/** karte({orte:[{x,y,z,wort,tun,ist,stand}],flaechen:html-svg,oben:html,zoom:true,klein}) */
const karte = (o = {}) => `<div class="karte" style="${o.hoehe ? `height:${o.hoehe}` : ''}"><svg viewBox="0 0 1000 640" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
<rect width="1000" height="640" fill="var(--karte)"/><path d="M0 0H430L400 130 250 230 90 260 0 240z" fill="var(--land)"/>
<g fill="var(--land)">${[[300, 270], [390, 250], [480, 280], [330, 350], [430, 360], [540, 350], [260, 440], [370, 450], [480, 450], [590, 270], [610, 440], [700, 330], [780, 250], [810, 360], [720, 440], [850, 470], [560, 170], [660, 180], [770, 150]].map(([x, y], i) => `<rect x="${x}" y="${y}" width="${62 + (i % 3) * 12}" height="${48 + (i % 4) * 9}" transform="rotate(${-8 + (i % 5) * 3} ${x} ${y})"/>`).join('')}</g>
<g fill="none" stroke="var(--strasse)" stroke-linecap="round"><path d="M0 420C200 410 340 420 520 415S820 330 1000 320" stroke-width="13"/><path d="M470 640C480 520 500 400 540 300S600 100 620 0" stroke-width="11"/><path d="M230 640C250 540 240 460 260 400S330 260 420 230 640 240 760 210 900 130 1000 110M700 640C690 560 700 470 740 380S830 240 840 0M0 560C160 540 330 530 480 520S800 560 1000 520" stroke-width="6"/></g>
<path d="M640 0C610 110 690 170 660 270S560 380 590 470 680 560 660 640" fill="none" stroke="var(--wasser)" stroke-width="26"/>
${o.flaechen || ''}</svg>${o.beschriftung === false ? '' : `<span class="t1 neben" style="position:absolute;left:12%;top:14%">Kirchberg</span><span class="t1 neben" style="position:absolute;left:68%;top:62%">Mühlbach</span>`}
${(o.orte || []).map((q) => `<button type="button" class="ort-z" style="left:${q.x}%;top:${q.y}%" ${q.tun ? `data-t="${esc(q.tun)}"` : 'tabindex="-1"'} aria-pressed="${!!q.ist}">${q.z ? zeichen(q.z) : q.bild || ''}<span class="n">${esc(q.wort)}</span>${q.stand || ''}</button>`).join('')}
${o.oben ? `<div class="oben-l">${o.oben}</div>` : ''}${o.zoom ? `<div class="zoom">${taste('Näher', 'nichts|Zoom', { nur: IKON.plus })}${taste('Weiter weg', 'nichts|Zoom', { nur: IKON.minus })}</div>` : ''}</div>`;
