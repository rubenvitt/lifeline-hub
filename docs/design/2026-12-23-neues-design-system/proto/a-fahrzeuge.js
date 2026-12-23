// Fahrzeuge mit FMS-Tableau, Material, Nachforderungen, Bereitstellung. Eine Hülle, weil Eintreffen alle vier berührt.
(() => {
  const RAUM = 'Parkplatz Stadion Nord', KATALOG = [1, 2, 3, 4, 5, 6, 7, 8];
  /* ---------- Daten ---------- */
  /* Fahrzeug: soll und ist = Köpfe an Bord (null = nicht erfasst), v = Statuswechsel, neuester zuerst */
  const FI = {
    '11-1': { soll: 3, ist: 2, wer: 'Mustermann M., Platzhalter N.', ort: 'Marktplatz', lad: '4 Handfunkgeräte, Lagekarte', v: [[1540, 4], [1531, 3]] },
    '64-1': { soll: 6, ist: 1, wer: '', ort: 'UHS Turnhalle', lad: 'Zelt SG 30, Sanitätsmaterial', v: [[1604, 4], [1546, 3]] },
    '85-1': { soll: 2, ist: null, wer: '', ort: 'Wache Musterstadt', lad: 'Trage, Tragestuhl', v: [[1749, 2], [1731, 8], [1712, 7]] },
    '85-2': { soll: 2, ist: null, wer: '', ort: 'UHS Turnhalle', lad: 'Trage, Tragestuhl', v: [[1757, 6], [1640, 4]] },
    '83-1': { soll: 2, ist: 2, wer: 'Probe A., Probe P.', ort: 'Marktplatz', lad: 'Sanitätsrucksack fehlt', v: [[1822, 4], [1811, 3], [1758, 1]] },
    '83-2': { soll: 2, ist: 2, wer: 'Vorlage S., Vorlage F.', ort: 'auf dem Weg ins Krankenhaus', lad: 'vollständig', v: [[1828, 7], [1748, 4]] },
    '19-1': { soll: 8, ist: 1, wer: 'Beispiel J.', ort: 'Gesamtschule', lad: '20 Decken', v: [[1621, 4], [1602, 3]] },
    '93-1': { soll: 2, ist: 1, wer: 'Exempel M.', ort: 'Zufahrt UHS Turnhalle', lad: 'Stromerzeuger 8 kVA', v: [[1718, 3], [1705, 2]] },
  };
  A['fz.85-2.grund'] = 'Anlasser defekt';
  const STAMM = { '85-3': ['KTW', 'Wache Musterstadt, frei', 2], '83-3': ['RTW', 'Wache Musterstadt, frei', 2], '19-2': ['MTW', 'Wache Musterstadt, frei', 8], '74-1': ['GW-L', 'Unterkunft Unterstadt, frei', 3] };
  /* Material: da = Menge insgesamt. AUS = Ausgaben, die noch draußen oder verbraucht sind */
  const MAT = [
    { id: 'waerme', name: 'Wärmepackungen', ort: 'UHS Turnhalle', da: 40, ver: true }, { id: 'bett', name: 'Feldbetten', ort: 'Gesamtschule', da: 60, soll: 25 },
    { id: 'o2', name: 'Sauerstoffflaschen 2 l', ort: 'UHS Turnhalle', da: 6, ver: true }, { id: 'ruck', name: 'Sanitätsrucksack', ort: 'Rettungsstaffel', da: 1, mangel: 'Desinfektion nötig', mn: 1 },
    { id: 'decke', name: 'Decken', ort: 'Gesamtschule', da: 160 }, { id: 'hyg', name: 'Hygienesets', ort: 'Gesamtschule', da: 100, ver: true }, { id: 'verb', name: 'Verbandpäckchen', ort: 'UHS Turnhalle', da: 50, ver: true },
    { id: 'hfg', name: 'Handfunkgeräte', ort: 'ELW 1', da: 12 }, { id: 'strom', name: 'Stromerzeuger 8 kVA', ort: 'LKW Logistik 93-1', da: 2 },
  ];
  const AUS = [['bett', 60, 'Betreuungsgruppe', 1823], ['waerme', 40, 'Sanitätsgruppe UHS', 1752], ['decke', 104, 'Betreuungsgruppe', 1746], ['hfg', 6, 'Rettungshundegruppe', 1742], ['strom', 1, 'Logistiktrupp', 1718], ['o2', 5, 'Sanitätsgruppe UHS', 1656], ['hyg', 64, 'Betreuungsgruppe', 1650], ['hfg', 2, 'Erkundungstrupp Mühlbach', 1636], ['verb', 20, 'Sanitätsgruppe UHS', 1623]].map(([m, n, an, zeit], i) => ({ id: `a${i}`, m, n, an, zeit }));
  const ZUR = [['hfg', 2, 'Rettungsstaffel', 1735]].map(([m, n, an, zeit]) => ({ m, n, an, zeit }));
  /* Nachforderung: zeit je Schritt, st = letzter erreichter Schritt, wo = Ort des Eintreffens */
  const SCHRITT = ['Beantragt', 'Zugesagt', 'Unterwegs', 'Da'];
  const NF = [
    { id: 'rtw', n: 2, was: 'RTW', art: 'fz', z: 'ktw', bei: 'Leitstelle Musterstadt', nach: 'UHS Turnhalle', eil: 'dringend', zeit: [1804], st: 0, grund: 'Transport für die UHS Turnhalle, KTW 85-2 ist ausgefallen' },
    { id: 'betr', n: 1, was: 'Betreuungsgruppe', art: 'einheit', z: 'betr', bei: 'Kreisverband Musterstadt', nach: 'Gesamtschule', eil: 'normal', zeit: [1703, 1712], st: 1, soll: 1945, wo: RAUM, wer: 'Betreuungsgruppe Kreis', staerke: '0/1/8//9', grund: 'Notunterkunft Gesamtschule, weitere Evakuierte erwartet' },
    { id: 'pumpe', n: 3, was: 'Tauchpumpen', art: 'mat', z: '', bei: 'THW Musterstadt', nach: 'Unterstadt', eil: 'dringend', zeit: [1604, 1608, 1632, 1710], st: 3, wo: 'Unterstadt', wer: 'THW Musterstadt', grund: 'Keller in der Unterstadt auspumpen' },
    { id: 'sand', n: 400, was: 'Sandsäcke', art: 'mat', z: '', bei: 'Bauhof Musterstadt', nach: 'Mühlbachweg', eil: 'dringend', zeit: [1548, 1552, 1610, 1631], st: 3, fertig: true, wo: 'Mühlbachweg', wer: 'Bauhof', grund: 'Schutz der Häuser am Mühlbachweg' },
    { id: 'boot', n: 1, was: 'Bootstrupp', art: 'einheit', z: '', bei: 'DLRG Musterstadt', nach: 'Mühlbach', eil: 'normal', zeit: [1650], st: 0, ab: 1702, grund: 'Absuche der Ufer vom Wasser aus' },
  ];
  /* Kräfte im Bereitstellungsraum. lage: da | ab (abgerufen) | weg (ausgerückt) */
  const RK = [
    { id: 'thw', name: 'THW Fachgruppe Wasserschaden', staerke: '0/2/7//9', fz: 'GKW, LKW mit Pumpe', raum: RAUM, lage: 'da', zeit: 1652, tel: 'Muster K.' }, { id: 'lf', name: 'Löschgruppe Nachbarstadt', z: 'kfz', staerke: '0/1/8//9', fz: 'LF 20', raum: RAUM, lage: 'da', zeit: 1836, tel: 'Beispiel T.' },
    { id: 'vtr', name: 'Verpflegungstrupp Kreis', z: 'log', staerke: '0/1/2//3', fz: 'GW-L mit Feldküche', raum: RAUM, lage: 'ab', zeit: 1721, ab: 1851, nach: 'Gesamtschule', auftrag: 'Abendessen für 71 Personen ausgeben' },
    { id: 'boot', name: 'Bootstrupp Nachbarstadt', staerke: '0/1/3//4', fz: 'MTW mit Boot', raum: RAUM, lage: 'weg', zeit: 1640, weg: 1734, nach: 'Mühlbach, Wehr' },
  ];
  const RAEUME = { [RAUM]: { ort: 'Stadionstraße, Parkplatz Nord', auf: 1612 }, Festplatz: { ort: 'Am Festplatz 1', auf: null } };
  const LANGE = 120; let raum = RAUM;

  /* ---------- Gemeinsames ---------- */
  const bz = (z) => (z ? zeichen(z) : '');
  const klein = (s) => s.replace('\u00ad', ''), ohne = (v) => Object.keys(W).filter((k) => k.startsWith(v)).forEach((k) => delete W[k]);
  const zeitOk = (t) => /^\d{3,4}$/.test(String(t)) && +t % 100 < 60 && +t < 2400;
  const dauer = (t) => min(S.jetzt) - min(t), her = (t) => (dauer(t) ? vor(t) : 'eben');
  const weit = () => !S.akte && !schmal();
  /** Stand aller vier Seiten merken, Rückgabe stellt ihn wieder her */
  const merke = () => { const l = [FI, FZ, RAEUME, MAT, AUS, ZUR, NF, RK].map((o) => [o, JSON.stringify(o)]); return () => { l.forEach(([o, t]) => { const n = JSON.parse(t); if (Array.isArray(o)) o.splice(0, o.length, ...n); else { Object.keys(o).forEach((k) => delete o[k]); Object.assign(o, n); } }); marken(); }; };
  /* Zugesagtes steht auf der Zeitlinie */
  const meine = new Set(MARKEN.filter((m) => m[1] === 'Betreuungsgruppe trifft ein'));
  const marken = () => { MARKEN.splice(0, MARKEN.length, ...MARKEN.filter((m) => !meine.has(m))); meine.clear(); NF.filter((n) => [1, 2].includes(n.st) && n.soll).forEach((n) => { const m = [n.soll, `${n.n > 1 ? `${n.n} ${n.was} treffen` : `${n.was} trifft`} ein`, 'fern', n.wo === RAUM ? 'bereitstellung' : 'nachforderungen']; meine.add(m); MARKEN.push(m); }); MARKEN.sort((a, b) => a[0] - b[0]); };
  marken(); KOMMT.betr = () => NF.find((n) => n.id === 'betr').st < 3;
  const fehltZusage = (n) => n.st === 0 && !n.ab;
  Object.defineProperty(ZAEHLER, 'nachforderungen', { get: () => NF.filter(fehltZusage).length, enumerable: true });
  Object.defineProperty(ZAEHLER, 'material', { get: () => MAT.filter((m) => m.mangel).length, enumerable: true });
  const hrtw = HANDELN.find((h) => h.id === 'rtw'), rtw = () => NF.find((n) => n.id === 'rtw');
  if (hrtw) { hrtw.da = () => fehltZusage(rtw()); hrtw.satz = () => (rtw().n === 1 ? 'Ein RTW fehlt noch, die Leitstelle hat nur einen zugesagt' : 'Zwei RTW nachgefordert, die Leitstelle hat nicht geantwortet'); }
  /** Menge mit − Feld +. max begrenzt */
  const menge = (id, etikett, max = 999, dazu = '', wert = 1) => `<div class="feldg"><label for="${id}">${esc(etikett)}</label><div class="reihe">${taste('Einer weniger', `menge|${id}:-1:${max}:${wert}`, { nur: IKON.minus })}<input class="feld t3 fett" id="${id}" data-w="${id}" data-neu="1" inputmode="numeric" autocomplete="off" style="width:4.2em;text-align:center" value="${esc(W[id] ?? wert)}">${taste('Einer mehr', `menge|${id}:1:${max}:${wert}`, { nur: IKON.plus })}${dazu}</div></div>`;
  TUN.menge = (x) => { const [id, d, max, wert] = x.split(':'); W[id] = Math.max(1, Math.min(+max, (+(W[id] ?? wert) || 0) + +d)); };
  TUN.setze = (x) => { const i = x.indexOf(':'); W[x.slice(0, i)] = x.slice(i + 1); };
  /** Was fehlt noch? Taste ohne Licht, führt ins Feld */
  const fehlt = (wort, id) => taste(wort, `hin|${id}`);
  TUN.hin = (id) => `#${CSS.escape(id)}`;

  /* ---------- Fahrzeuge ---------- */
  const einh = (k) => EINHEITEN.find((u) => u.fz.includes(k)), bord = (k) => { const v = A[`fz.${k}.bord`]; return v === undefined || v === '' ? FI[k].ist : +v; };
  const seit = (k) => FI[k].v[0][0], knapp = (k) => bord(k) !== null && bord(k) < FI[k].soll;
  const FG = [['', (s) => s === 5 || s === 6], ['Frei', (s) => s < 3], ['Gebunden', (s) => s === 3 || s === 4 || s > 6]];
  const FF = { frei: (k) => FZ[k][1] < 3, geb: (k) => FG[2][1](FZ[k][1]), aus: (k) => FZ[k][1] === 6, ruft: (k) => FZ[k][1] === 5, unter: knapp };
  const REIHE = () => Object.keys(FZ).sort((a, b) => { const o = (k) => ABSCHNITTE.indexOf(einh(k)?.ea ?? 'Ohne Abschnitt') * 100 + EINHEITEN.indexOf(einh(k)); return o(a) - o(b) || a.localeCompare(b); });
  const FARBE = { 5: ['rot', 'aufrot'], 6: ['gelb', 'aufgelb'] }; // wie fz() im Baukasten
  const ziffer = (s, gross) => `<span style="display:grid;place-items:center;font-weight:700;line-height:1;${gross ? 'width:2em;height:2em;font-size:var(--t4)' : 'width:1.7em;height:1.7em;font-size:var(--t3)'};background:var(--${(FARBE[s] || ['hoch'])[0]});color:var(--${(FARBE[s] || [0, 'text'])[1]})">${s}</span>`;
  const tafelSicht = () => W['fz.sicht'] === 'tableau';
  const pad = (k) => `<div class="feldg"><span class="et">Status setzen</span><div class="wahl" role="group" aria-label="Status setzen" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr))">${KATALOG.map((n) => `<button type="button" data-t="fahrzeuge.status|${k}:${n}" aria-pressed="${FZ[k][1] === n}" style="display:flex;align-items:center;gap:.5em;text-align:left;padding-inline:.6em;min-height:max(50px,var(--ziel))"><b class="t4" style="flex:none;width:.8em">${n}</b><span class="${handGr() === 'handschuh' ? 'eng t1' : ''}">${FMS[n]}</span></button>`).join('')}</div></div>`;
  TUN['fahrzeuge.status'] = (x) => {
    const [k, s] = x.split(':'), n = +s, alt = FZ[k][1]; if (alt === n) return;
    const weg = merke(); FZ[k][1] = n; FI[k].v.unshift([S.jetzt, n]); W['fz.neu'] = k;
    buche(`${k}: ${n} ${FMS[n]}`, ['Meldung', `${einh(k) ? klein(einh(k).name) : `${FZ[k][0]} ${k}`} an Einsatzleitung`, `${FZ[k][0]} ${k}: Status ${n} ${FMS[n]}, vorher ${alt}.`], weg);
  };
  TUN['fahrzeuge.sicht'] = (s) => { W['fz.sicht'] = s || (tafelSicht() ? 'liste' : 'tableau'); };
  TUN['fahrzeuge.dazu'] = (k) => { const l = W['fh.wahl'] || []; W['fh.wahl'] = l.includes(k) ? l.filter((x) => x !== k) : [...l, k]; };
  TUN['fahrzeuge.holen'] = () => {
    const l = W['fh.wahl'] || [], u = EINHEITEN.find((x) => klein(x.name) === W['fh.einheit']); if (!l.length) return; const weg = merke(), alt = u && [...u.fz];
    const st = Object.fromEntries(l.map((k) => [k, STAMM[k]]));
    l.forEach((k) => { FZ[k] = [STAMM[k][0], 3]; FI[k] = { soll: STAMM[k][2], ist: null, wer: '', ort: 'auf Anfahrt', lad: 'laut Stamm', v: [[S.jetzt, 3]] }; delete STAMM[k]; }); if (u) u.fz.push(...l);
    ohne('fh.'); S.akte = l.length === 1 ? l[0] : null; const w = l.map((k) => `${FZ[k][0]} ${k}`).join(', ');
    buche(`${w} auf Anfahrt`, ['Anordnung', `Einsatzleitung an ${u ? klein(u.name) : 'Leitstelle Musterstadt'}`, `${w} zum Einsatz geholt.`], () => { weg(); Object.assign(STAMM, st); if (u) u.fz = alt; S.akte = null; });
  };
  TUN['fahrzeuge.ersatz'] = (k) => TUN['nachforderungen.neu'](`${FZ[k][0]}:1:${/UHS/.test(FI[k].ort) ? 'UHS Turnhalle' : 'Gesamtschule'}:Ersatz für ${FZ[k][0]} ${k}`);
  addEventListener('keydown', (ev) => { // Ziffer 1 bis 8 setzt den Status des offenen oder angewählten Fahrzeugs
    if (S.seite !== 'fahrzeuge' || ev.ctrlKey || ev.metaKey || ev.altKey || !/^[1-8]$/.test(ev.key) || /INPUT|TEXTAREA|SELECT/.test(ev.target.tagName) || !ev.target.closest?.('#app')) return;
    const k = ev.target.closest('[data-fz]')?.dataset.fz || (FZ[S.akte] ? S.akte : ev.target.closest('.zeile')?.dataset.t.split(':')[1]); if (FZ[k]) { ev.preventDefault(); rufe(`fahrzeuge.status|${k}:${ev.key}`); }
  });
  const spalte = (html, em) => `<span style="width:${em}em;text-align:left">${html}</span>`;
  const fzZeile = (k) => { const s = FZ[k][1], u = einh(k), b = bord(k), be = b === null ? 'Besatzung offen' : `${b} von ${FI[k].soll} an Bord`, name = u ? klein(u.name) : 'Ohne Einheit', w = weit() && S.geraet === 'wagen';
    return zeile({ links: ziffer(s), titel: `${kennung(k)} ${esc(FZ[k][0])}`, stand: s === 6 ? stand('gelb', 'Ausfall') : s === 5 ? stand('rot', 'Sprechwunsch') : '', dazu: w ? '' : `${s === 5 || s === 6 ? '' : `${FMS[s]}, `}${esc(name)}${schmal() ? `, seit ${uhr(seit(k))}` : ''}`, neu: W['fz.neu'] === k && !!S.quittung,
      rechts: w ? `${spalte(s === 5 || s === 6 ? esc(A[`fz.${k}.grund`] || '') : FMS[s], 10)}<span class="neben" style="display:contents">${spalte(`<span class="neben">${esc(name)}</span>`, 11.5)}${spalte(`<span class="neben">${be}</span>`, 8)}</span>${spalte(`seit ${uhr(seit(k))}`, 4.8)}` : schmal() ? '' : `<span class="neben">seit ${uhr(seit(k))}</span>`, tun: `gehe|fahrzeuge:${k}`, ist: S.akte === k }); };
  const kommt = () => NF.filter((n) => !n.ab && n.st < 3 && n.art !== 'mat');
  const tableau = (l) => {
    if (schmal()) return `<div class="stapel">${l.map((k) => `<section class="stapel dicht" data-fz="${k}"><div class="titelz">${verweis('', `gehe|fahrzeuge:${k}`, `${kennung(k)} ${esc(FZ[k][0])}`)}<span class="neben">${FMS[FZ[k][1]]}, seit ${uhr(seit(k))}</span></div><div class="wahl" style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px">${KATALOG.map((n) => ziff(k, n)).join('')}</div></section>`).join('')}</div>`;
    const eng = S.akte && S.geraet !== 'wagen', gr = `display:grid;grid-template-columns:${eng ? '5.4em' : 'minmax(10em,1.5fr)'} repeat(8,minmax(var(--ziel),1fr))${eng ? '' : ' 6em'};gap:var(--a);align-items:center`;
    return `<div style="display:grid">${S.netz ? '' : zustand('ohnenetz', 'Status setzen geht erst mit Netz')}${eng ? '' : `<div class="neben t1" style="${gr};align-items:end;padding-bottom:calc(var(--b)*.5);line-height:1.2"><span></span>${KATALOG.map((n) => `<span style="text-align:center;hyphens:auto;overflow-wrap:anywhere">${FMS[n].replace('einsatzbereit', 'einsatz\u00adbereit').replace('aufgenommen', 'auf\u00adgenommen').replace('Sprechwunsch', 'Sprech\u00adwunsch').replace('Transportziel', 'Transport\u00adziel').replace('Einsatzort', 'Einsatz\u00adort')}</span>`).join('')}<span></span></div>`}
    ${l.map((k) => { const s = FZ[k][1]; return `<div data-fz="${k}" style="${gr};border-top:1px solid var(--fuge);padding:calc(var(--b)*.42) 0;${S.akte === k ? 'background:var(--hoch)' : ''}"><div>${verweis('', `gehe|fahrzeuge:${k}`, `<span class="t3">${kennung(k)}</span> ${esc(FZ[k][0])}`)}${eng ? '' : `<div class="neben t1">${esc(einh(k) ? klein(einh(k).name) : 'Ohne Einheit')}</div>`}</div>${KATALOG.map((n) => ziff(k, n)).join('')}${eng ? '' : `<div style="text-align:right"><b>${uhr(seit(k))}</b><div class="neben t1">${her(seit(k))}</div></div>`}</div>`; }).join('')}</div>`;
  };
  const ziff = (k, n) => { const ist = FZ[k][1] === n, f = FARBE[n] || ['hoch', 'text']; return `<button type="button" data-t="fahrzeuge.status|${k}:${n}" aria-pressed="${ist}" aria-label="${k} auf Status ${n}, ${FMS[n]}" class="${ist ? 't3' : ''}" style="font:inherit;border:0;cursor:pointer;border-radius:7px;min-height:max(${schmal() ? '48px' : '40px'},var(--ziel));padding:0;${ist ? `font-size:var(--t4);font-weight:700;background:var(--${f[0]});color:var(--${f[1]});box-shadow:0 4px 0 var(--text)` : 'background:none;color:var(--neben);box-shadow:0 2px 0 var(--fuge)'}">${n}</button>`; };
  seite('fahrzeuge', {
    bereich: 'Kräfte', name: 'Fahrzeuge', form: 'Bestand mit Akte', heute: 'fahrzeuge', haupt: () => ['Fahrzeuge holen', 'gehe|fahrzeuge:holen', { netz: true }],
    tun() { // fahrzeuge:tableau führt gleich in die dichte Sicht
      if (S.akte === 'tableau' || S.akte === 'liste') { W['fz.sicht'] = S.akte; S.akte = null; }
      return schmal() ? '' : wahl('fz.sicht', 'Sicht', [['liste', 'Liste'], ['tableau', 'Tableau']], { wert: 'liste', stumm: true, tun: 'fahrzeuge.sicht' });
    },
    inhalt() {
      const f = FF[W['fz.frage']], l = REIHE().filter((k) => (!f || f(k)) && gesucht('fz', k, FZ[k][0], einh(k)?.name || '', FI[k].ort)), n = (q) => Object.keys(FZ).filter(q).length;
      const fr = fragen('fz', [['frei', n(FF.frei), 'frei'], ['geb', n(FF.geb), 'gebunden'], ['aus', n(FF.aus), 'Ausfall', 'gelb'], ...(n(FF.ruft) ? [['ruft', n(FF.ruft), 'Sprechwunsch', 'rot']] : []), ['unter', n(FF.unter), 'unterbesetzt']], { suche: 'Kennung, Typ, Einheit' });
      if (tafelSicht()) return fr + (l.length ? tableau(l) : zustand('leer', 'Kein Fahrzeug passt dazu', taste('Alle zeigen', 'alles.zeigen')));
      const li = liste(FG.map(([t, q]) => ({ titel: t, zeilen: l.filter((k) => q(FZ[k][1])).map(fzZeile) })));
      if (S.akte || schmal()) return `${fr}<div>${li}</div>` + (S.akte ? '' : `<section class="gruppe"><header><h3>Kommt</h3></header><ul>${kommt().map(kommtZ).join('')}</ul></section>`);
      return `${fr}<div class="zwei" style="grid-template-columns:minmax(0,2.5fr) minmax(0,1fr)"><div>${li}</div><div class="stapel weit"><section class="gruppe"><header><h3>Kommt</h3></header><ul>${kommt().map(kommtZ).join('') || zustand('leer', 'Nichts angekündigt')}</ul></section>
        <section class="gruppe"><header><h3>Letzte Wechsel</h3></header>${verlauf(Object.keys(FI).filter((k) => FZ[k]).flatMap((k) => FI[k].v.map(([t, s]) => [t, `${kennung(k)} ${FMS[s]}`, `<b>${s}</b>`])).sort((a, b) => b[0] - a[0]).slice(0, 6))}</section></div></div>`;
    },
    akte(id) {
      if (id === 'holen') {
        const w = W['fh.wahl'] || [], l = Object.entries(STAMM);
        return { titel: 'Fahrzeuge holen', neben: `${l.length} frei im Stamm`, inhalt: `<div class="feldg"><span class="et">Welche?</span><div class="wahl" style="display:grid">${l.map(([k, [t, o]]) => `<button type="button" data-t="fahrzeuge.dazu|${k}" aria-pressed="${w.includes(k)}" style="display:grid;grid-template-columns:1.4em minmax(0,1fr);gap:.6em;align-items:center;text-align:left;min-height:max(52px,var(--ziel))"><span style="width:1.3em;height:1.3em;display:grid;place-items:center">${w.includes(k) ? IKON.haken : IKON.plus}</span><span>${kennung(k)} ${t}<span class="neben" style="display:block;font-weight:400">${o}</span></span></button>`).join('') || zustand('leer', 'Kein Fahrzeug mehr frei')}</div></div>${klapp('fh.einheit', 'Für welche Einheit', EINHEITEN.map((u) => klein(u.name)))}<div>${taste('Fremdes Fahrzeug eintragen', 'nichts|Fremdes Fahrzeug', { still: true })}</div>`,
          fuss: w.length ? taste(w.length === 1 ? `${STAMM[w[0]][0]} ${w[0]} holen` : `${w.length} Fahrzeuge holen`, 'fahrzeuge.holen', { haupt: true, netz: true }) : '<span class="neben" style="align-self:center">Noch kein Fahrzeug gewählt</span>' };
      }
      const f = FZ[id]; if (!f) return null; const i = FI[id], u = einh(id), s = f[1], b = bord(id), vorher = i.v.find((x) => x[1] !== 5);
      /* Der nächste Schritt steht unter den Statustasten: die bleiben so immer an derselben Stelle */
      const los = s === 6 ? taste('Ersatz nachfordern', `fahrzeuge.ersatz|${id}`) : s === 5 && vorher ? taste(`Gesprochen, zurück auf ${vorher[1]}`, `fahrzeuge.status|${id}:${vorher[1]}`) : '', hs = handGr() === 'handschuh';
      const schritt = !los ? '' : `<div class="stapel dicht">${naechst({ ton: s === 6 ? 'gelb' : 'rot', satz: s === 5 ? 'Will sprechen' : esc(A[`fz.${id}.grund`] || 'Der Grund fehlt noch'), dazu: s === 5 ? `seit ${uhr(seit(id))}` : dauer(seit(id)) ? `fällt aus seit ${vor(seit(id))}` : 'gerade gemeldet', tasten: hs ? '' : los })}${hs ? `<div>${los}</div>` : ''}</div>`;
      return { links: ziffer(s, true), titel: `${f[0]} ${id}`, neben: `${FMS[s]} seit ${uhr(seit(id))}, ${her(seit(id))}`, inhalt: `${S.netz ? pad(id) : taste('Status setzen', '', { sperr: 'geht erst mit Netz' })}${schritt}
      ${angaben([s === 6 && ['Grund', '', `fz.${id}.grund`], ['Einheit', u ? ding('einheit', u.id) : '<span class="neben">keine</span>'], ['An Bord', b === null ? '' : String(b), `fz.${id}.bord`, { art: 'zahl', dazu: `<span class="neben">${b === null ? '' : `von ${i.soll}`}${knapp(id) ? ', unterbesetzt' : ''}</span>` }], i.wer && ['Besatzung', esc(i.wer)], ['Standort', esc(i.ort), `fz.${id}.ort`], ['Beladung', esc(i.lad), `fz.${id}.lad`], ['Bemerkung', '', `fz.${id}.bem`]])}
      <section class="gruppe"><header><h3>Verlauf</h3></header>${verlauf(i.v.map(([t, n]) => [t, FMS[n], `<b>${n}</b>`]))}</section><div>${taste('Aus dem Einsatz entlassen', 'nichts|Entlassen', { still: true })}</div>` };
    },
  });
  Object.defineProperty(SEITEN.fahrzeuge, 'mehr', { get: () => [[tafelSicht() ? 'Als Liste zeigen' : 'Als FMS-Tableau zeigen', 'fahrzeuge.sicht|'], ['Auf der Karte zeigen', 'gehe|lagekarte'], ['Liste drucken oder als PDF', 'gehe|druck']] });
  const kommtZ = (n) => zeile({ links: n.z ? zeichen(n.z) : '', titel: esc(n.art === 'einheit' && n.wer ? n.wer : name(n)), dazu: fehltZusage(n) ? `beantragt ${uhr(n.zeit[0])}` : `${n.st === 2 ? 'unterwegs' : 'zugesagt'}, ${esc(n.wo || n.nach)}`, rechts: n.soll ? `<b>${uhr(n.soll)}</b>` : stand('gelb', 'Ohne Antwort', !!n.gefragt), tun: n.wo === RAUM ? `gehe|bereitstellung:nf-${n.id}` : `gehe|nachforderungen:${n.id}` });

  /* ---------- Material ---------- */
  const m = (id) => MAT.find((x) => x.id === id), raus = (id) => AUS.filter((a) => a.m === id).reduce((s, a) => s + a.n, 0), rest = (x) => x.da - raus(x.id) - (x.mn || 0), /* mn = Stück mit Mangel */ wenig = (x) => rest(x) > 0 && x.da > 2 && rest(x) / x.da <= 0.2;
  const balken = (x) => `<div class="spurb" aria-hidden="true"><i class="${wenig(x) ? 'gelb' : ''}" style="width:${(rest(x) / x.da) * 100}%"></i></div>`;
  const mStand = (x) => (x.mangel ? stand('gelb', x.da > 1 ? `${x.mn} ${x.mangel}` : x.mangel) : !rest(x) ? (x.ver ? stand('ruhig', 'aufgebraucht') : x.da > 2 ? stand('gelb', 'Alle ausgegeben') : stand('ruhig', 'ausgegeben')) : wenig(x) ? stand('gelb', 'Knapp') : '');
  const MF = { knapp: (x) => wenig(x) || (!rest(x) && (x.ver || x.da > 2)), aus: (x) => !x.ver && raus(x.id), mangel: (x) => !!x.mangel };
  const mZeile = (x) => { const w = weit() && S.geraet === 'wagen'; return zeile({ links: `<b class="t4" style="display:block;width:2.1em;text-align:right">${rest(x)}</b>`, titel: esc(x.name), stand: mStand(x), dazu: w ? '' : `von ${x.da}, ${esc(x.ort)}`, rechts: w ? `${spalte(`<span class="neben">${esc(x.ort)}</span>`, 10)}<div style="width:10em">${balken(x)}</div><span class="neben" style="width:3.6em">von ${x.da}</span>` : schmal() ? '' : `<div style="width:6em">${balken(x)}</div>`, tun: `gehe|material:${x.id}`, ist: S.akte === x.id, neu: W['mat.neu'] === x.id && !!S.quittung }); };
  TUN['material.ausgeben'] = (id) => {
    const x = m(id), n = +(W[`ma.${id}.n`] ?? 1), an = W[`ma.${id}.an`]; if (!n || n > rest(x) || !an) return; const weg = merke();
    AUS.unshift({ id: `a${Date.now()}`, m: id, n, an, zeit: S.jetzt }); W['mat.neu'] = id; ohne(`ma.${id}.`);
    buche(`${n} ${x.name} ausgegeben, ${rest(x)} übrig`, ['Meldung', `Einsatzleitung an ${an}`, `${n} ${x.name} an ${an} ausgegeben, ${rest(x)} von ${x.da} übrig.`], weg);
  };
  TUN['material.rueck'] = (aid) => { const a = AUS.find((y) => y.id === aid); if (S.akte !== a.m) gehe(`material:${a.m}`); S.offen = `rueck.${aid}`; W['mr.n'] = a.n; W['mr.zustand'] = 'In Ordnung'; return '#mr\\.n'; };
  TUN['material.zurueck'] = (aid) => {
    const a = AUS.find((y) => y.id === aid), x = m(a.m), n = Math.min(+W['mr.n'] || 0, a.n), zu = W['mr.zustand'] || 'In Ordnung'; if (!n) return; const weg = merke();
    a.n -= n; if (!a.n) AUS.splice(AUS.indexOf(a), 1); ZUR.unshift({ m: x.id, n, an: a.an, zeit: S.jetzt, zu }); if (zu !== 'In Ordnung') { x.mangel = zu; x.mn = (x.mn || 0) + n; } S.offen = null; W['mat.neu'] = x.id;
    buche(`${n} ${x.name} zurück, ${rest(x)} von ${x.da} da`, ['Meldung', `${a.an} an Einsatzleitung`, `${n} ${x.name} zurückgegeben${zu === 'In Ordnung' ? '' : `, ${zu}`}.`], weg);
  };
  TUN['material.bereit'] = (id) => { const x = m(id), weg = merke(), alt = x.mangel; delete x.mangel; delete x.mn; buche(`${x.name} wieder einsatzbereit`, ['Meldung', 'Einsatzleitung', `${x.name} wieder einsatzbereit, vorher ${alt}.`], weg); };
  TUN['material.nachschub'] = (id) => { const x = m(id); return TUN['nachforderungen.neu'](`${x.name}:${x.soll || x.da}:${x.ort}:Vorrat ${rest(x)} von ${x.da}`); };
  TUN['material.holen'] = () => { const nm = (W['mh.name'] || '').trim(), n = +(W['mh.n'] ?? 1), o = W['mh.ort']; if (!nm || !n || !o) return; const weg = merke(), id = `n${Date.now()}`; MAT.unshift({ id, name: nm, ort: o, da: n, ver: W['mh.art'] === 'Verbrauchsgut' }); ohne('mh.'); S.akte = null; W['mat.neu'] = id; buche(`${n} ${nm} in ${o}`, ['Meldung', 'Einsatzleitung', `${n} ${nm} zum Einsatz geholt, Ort ${o}.`], weg); };
  const STELLE = () => EINHEITEN.map((u) => klein(u.name)), rueckForm = (a) => `<div class="stapel" style="background:var(--hoch);padding:calc(var(--b)*.9);border-radius:7px">${menge('mr.n', `Wie viele von ${a.n} kommen zurück?`, a.n)}${wahl('mr.zustand', 'Zustand', ['In Ordnung', 'Desinfektion nötig', 'defekt'])}<div class="reihe">${taste(`${Math.min(+W['mr.n'] || 0, a.n) || ''} zurücknehmen`.trim(), `material.zurueck|${a.id}`, { haupt: true })}${taste('Abbrechen', 'angabe.nein', { still: true })}</div></div>`;
  seite('material', {
    bereich: 'Kräfte', name: 'Material', form: 'Bestand mit Akte', heute: 'material', haupt: () => ['Material holen', 'gehe|material:holen', { netz: true }], mehr: [['Nach Ort ordnen', 'material.ort'], ['Bestand drucken oder als PDF', 'gehe|druck']],
    inhalt() {
      const f = MF[W['mat.frage']], l = MAT.filter((x) => (!f || f(x)) && gesucht('mat', x.name, x.ort, ...AUS.filter((a) => a.m === x.id).map((a) => a.an))), n = (q) => MAT.filter(q).length, achtet = (x) => x.mangel || MF.knapp(x);
      const g = W['mat.nachort'] ? [...new Set(l.map((x) => x.ort))].map((o) => ({ titel: o, zeilen: l.filter((x) => x.ort === o).map(mZeile) })) : [{ titel: 'Geht aus oder fehlt', zeilen: l.filter(achtet).map(mZeile) }, { titel: 'Vorrat', zeilen: l.filter((x) => !achtet(x)).map(mZeile) }];
      const dr = AUS.filter((a) => !m(a.m).ver).sort((a, b) => b.zeit - a.zeit);
      const fr = fragen('mat', [['knapp', n(MF.knapp), 'knapp oder aufgebraucht', 'gelb'], ['mangel', n(MF.mangel), 'nicht einsatzbereit', 'gelb'], ['aus', n(MF.aus), 'ausgegeben']], { suche: 'Material, Ort, Einheit' });
      const zu = `<section class="gruppe"><header><h3>Kommt noch zurück</h3><span class="neben">${dr.length} Ausgaben</span></header><ul>${dr.map((a) => zeile({ links: `<b class="t3" style="display:block;width:1.9em;text-align:right">${a.n}</b>`, titel: esc(m(a.m).name), dazu: `${esc(a.an)}, seit ${uhr(a.zeit)}`, tun: `gehe|material:${a.m}`, taste: taste('Rückgabe', `material.rueck|${a.id}`) })).join('') || zustand('leer', 'Alles ist zurück')}</ul></section>`;
      return S.geraet === 'wagen' && !S.akte ? `${fr}<div class="zwei" style="grid-template-columns:minmax(0,2fr) minmax(0,1fr)"><div>${liste(g)}</div>${zu}</div>` : `${fr}<div>${liste(g)}</div>${S.akte ? '' : zu}`;
    },
    akte(id) {
      if (id === 'holen') { const ok = (W['mh.name'] || '').trim() && +(W['mh.n'] ?? 1) && W['mh.ort']; return { titel: 'Material holen', neben: 'aus dem Stamm oder neu', inhalt: `<div class="feldg"><label for="mh.name">Was?</label><input class="feld" id="mh.name" data-w="mh.name" data-neu="1" autocomplete="off" list="mh-l" value="${esc(W['mh.name'] || '')}"><datalist id="mh-l">${['Tragen', 'Zelt SG 30', 'Heizgerät', 'Feldbetten', 'Trinkwasser 1,5 l'].map((x) => `<option>${x}</option>`).join('')}</datalist></div>${menge('mh.n', 'Menge')}${wahl('mh.ort', 'Wohin', ['UHS Turnhalle', 'Gesamtschule', 'ELW 1', RAUM])}${wahl('mh.art', 'Art', ['Gerät, kommt zurück', 'Verbrauchsgut'], { wert: 'Gerät, kommt zurück' })}`, fuss: ok ? taste(`${W['mh.n'] ?? 1} ${W['mh.name']} holen`, 'material.holen', { haupt: true, netz: true }) : fehlt((W['mh.name'] || '').trim() ? (+(W['mh.n'] ?? 1) ? 'Ort wählen' : 'Menge eintragen') : 'Material eintragen', +(W['mh.n'] ?? 1) || !(W['mh.name'] || '').trim() ? 'mh.name' : 'mh.n') }; }
      const x = m(id); if (!x) return null; const r = rest(x), n = +(W[`ma.${id}.n`] ?? 1) || 0, an = W[`ma.${id}.an`], auf = AUS.filter((a) => a.m === id).sort((a, b) => b.zeit - a.zeit), offen = auf.find((a) => S.offen === `rueck.${a.id}`), kann = r > 0;
      const beweg = [...auf.map((a) => [a.zeit, `${a.n} an ${esc(a.an)}`]), ...ZUR.filter((a) => a.m === id).map((a) => [a.zeit, `${a.n} zurück von ${esc(a.an)}`])].sort((a, b) => b[0] - a[0]);
      return { titel: x.name, neben: esc(x.ort), inhalt: `${zahl(r, `von ${x.da} da`, { balken: [[r, wenig(x) ? 'gelb' : '']], max: x.da, unten: mStand(x) ? `<div class="reihe" style="justify-content:space-between">${mStand(x)}${x.mangel ? taste('Einsatzbereit melden', `material.bereit|${id}`) : MF.knapp(x) ? taste('Nachfordern', `material.nachschub|${id}`) : ''}</div>` : '' })}
      ${offen ? '' : kann ? `<div class="stapel">${menge(`ma.${id}.n`, 'Wie viele ausgeben?', r, r >= 5 ? wahl(`ma.${id}.n`, 'Menge', [5, 10, 20].filter((q) => q <= r).map(String), { stumm: true }) : '')}${klapp(`ma.${id}.an`, 'An wen', STELLE(), { neu: true })}</div>` : ''}
      ${auf.length ? `<section class="gruppe"><header><h3>${x.ver ? 'Ausgegeben' : 'Kommt noch zurück'}</h3></header><ul>${auf.map((a) => (offen === a ? `<li style="padding:var(--a) 0"><p class="fett" style="margin-bottom:.5em">${esc(a.an)}</p>${rueckForm(a)}</li>` : zeile({ links: `<b class="t3" style="display:block;min-width:1.7em;text-align:right">${a.n}</b>`, titel: esc(a.an), dazu: `seit ${uhr(a.zeit)}`, taste: taste('Rückgabe', `material.rueck|${a.id}`) }))).join('')}</ul></section>` : ''}
      ${angaben([['Ort', esc(x.ort), `mat.${id}.ort`], ['Art', x.ver ? 'Verbrauchsgut' : 'Gerät, kommt zurück'], ['Bemerkung', '', `mat.${id}.bem`]])}<section class="gruppe"><header><h3>Verlauf</h3></header>${verlauf(beweg)}</section>`,
        fuss: offen ? '' : !kann ? '' : n > r ? taste(`Nur ${r} da, ${r} nehmen`, `setze|ma.${id}.n:${r}`) : an && n ? taste(`${n} an ${an} ausgeben`, `material.ausgeben|${id}`, { haupt: true, netz: true }) : fehlt(n ? 'Empfänger wählen' : 'Menge eintragen', `ma.${id}.${n ? 'an' : 'n'}`) };
    },
  });
  TUN['material.ort'] = () => { W['mat.nachort'] = !W['mat.nachort']; };

  /* ---------- Nachforderungen ---------- */
  const nf = (id) => NF.find((n) => n.id === id), name = (n) => `${n.n > 1 || n.art !== 'einheit' ? `${n.n} ` : ''}${n.was}`;
  /** Spur mit Zeiten: gefüllt = geschehen, gestrichelt = der Schritt, der jetzt fehlt */
  const zeitspur = (n) => `<ol style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px">${SCHRITT.map((w, i) => { const war = i <= n.st, ab = n.ab && i === 1, next = !war && !n.ab && (n.st === 0 ? i === 1 : true), fern = n.fertig || n.ab, t = n.zeit[i], unten = ab ? uhr(n.ab) : war ? (t ? uhr(t) : 'nicht gemeldet') : i === 3 && n.soll ? `um ${uhr(n.soll)}` : ''; return `<li style="display:grid;gap:4px;align-content:start"${i === n.st ? ' aria-current="step"' : ''}><i style="height:12px;${war ? `background:var(--${fern ? 'rand' : 'text'})` : `border:2px ${next ? 'dashed var(--text)' : 'solid var(--rand);opacity:.5'}`}"></i><span class="${war || ab ? 'fett' : 'neben'}" style="line-height:1.2">${ab ? 'Abgelehnt' : w}</span><span class="${war || i === 3 ? 'fett' : 'neben'}" style="line-height:1.2">${unten}</span></li>`; }).join('')}</ol>`;
  const NG = [['Zusage fehlt', fehltZusage], ['Eintreffen fehlt', (n) => n.st === 1 || n.st === 2], ['Noch nicht übernommen', (n) => n.st === 3 && !n.fertig], ['Erledigt', (n) => n.fertig || !!n.ab]];
  const naechste = (n) => (fehltZusage(n) ? 'Zusage eintragen' : n.st < 3 && !n.ab ? 'Eintreffen eintragen' : n.st === 3 && !n.fertig ? 'Übernehmen' : '');
  const nStand = (n) => (fehltZusage(n) ? (n.gefragt ? stand('gelb', `Nachgefragt ${uhr(n.gefragt)}`, true) : dauer(n.zeit[0]) > 20 ? stand('gelb', `Seit ${vor(n.zeit[0])} ohne Antwort`) : stand('ruhig', 'gerade beantragt')) : '');
  const nZeile = (n) => { const w = weit(), t = naechste(n); return `<li data-t="gehe|nachforderungen:${n.id}"${S.akte === n.id ? ' aria-current="true"' : ''} class="zeile" style="${w ? 'grid-template-columns:minmax(0,1fr) minmax(0,1.35fr) 12.5em' : 'grid-template-columns:minmax(0,1fr)'};gap:calc(var(--b)*.7) calc(var(--b)*2);padding-block:calc(var(--b)*.85)">
    <div><div class="haupts" style="align-items:center"><span class="t3">${verweis('', `gehe|nachforderungen:${n.id}`, esc(name(n)))}</span>${nStand(n)}</div><div class="dazu">nach ${esc(n.nach)}, ${esc(n.wer && n.st ? n.wer : n.bei)}${n.eil === 'dringend' && !n.fertig ? ', <b style="color:var(--text)">dringend</b>' : ''}</div></div>${zeitspur(n)}<div style="${w ? 'text-align:right' : S.akte || !t ? 'display:none' : 'display:grid'}">${t ? taste(t, `gehe|nachforderungen:${n.id}`) : ''}</div></li>`; };
  TUN['nachforderungen.neu'] = (x) => { const [was, n, nach, grund] = x.split(':'); gehe('nachforderungen:neu'); ohne('nn.'); W['nn.was'] = was; W['nn.n'] = n || 1; W['nn.nach'] = nach; W['nn.grund'] = grund || ''; return '.platz h3'; };
  const BEI = ['Leitstelle Musterstadt', 'Kreisverband Musterstadt', 'THW Musterstadt', 'Stadt Musterstadt'], ARTEN = { RTW: 'fz', KTW: 'fz', Sanitätsgruppe: 'einheit', Betreuungsgruppe: 'einheit', Feldbetten: 'mat', Stromerzeuger: 'mat' };
  TUN['nachforderungen.senden'] = () => {
    const was = (W['nn.was'] || '').trim(), n = +(W['nn.n'] ?? 1) || 1, bei = W['nn.bei'], nach = W['nn.nach'], weg = merke(), id = `n${Date.now()}`, art = ARTEN[was] || 'mat'; if (!was || !bei || !nach) return;
    NF.unshift({ id, n, was, art, z: { RTW: 'ktw', KTW: 'ktw', Sanitätsgruppe: 'sangr', Betreuungsgruppe: 'betr' }[was] || '', bei, nach, eil: W['nn.eil'] || 'normal', zeit: [S.jetzt], st: 0, grund: W['nn.grund'] || '' }); ohne('nn.'); S.akte = null;
    buche(`${n} ${was} nachgefordert`, ['Meldung', `Einsatzleitung an ${bei}`, `Nachforderung: ${n} ${was} nach ${nach}.`], weg); return `[data-t="gehe|nachforderungen:${id}"] .taste`;
  };
  TUN['nachforderungen.zusage'] = (id) => {
    const n = nf(id), w = (k) => W[`nz.${id}.${k}`], z = +(w('n') || n.n), um = +w('um'), wer = (w('wer') || '').trim(); if (!zeitOk(w('um'))) return TUN.hin(`nz.${id}.um`); const weg = merke(), r = n.n - z;
    const ja = r > 0 ? { ...n, id: `${id}-${z}`, n: z, zeit: [...n.zeit] } : n; if (r > 0) { n.n = r; NF.splice(NF.indexOf(n) + 1, 0, ja); }
    Object.assign(ja, { st: 1, soll: um, wer: wer || n.bei, wo: w('wo') || n.nach }); ja.zeit[1] = S.jetzt; marken(); S.akte = ja.id; ohne('nz.');
    buche(`${z} ${n.was} zugesagt, ${ja.soll} erwartet`, ['Meldung', `${n.bei} an Einsatzleitung`, `Zusage: ${z} ${n.was}, Eintreffen ${uhr(um)}${r > 0 ? `, ${r} weiter offen` : ''}.`], () => { weg(); S.akte = id; }); return '.platz h3';
  };
  TUN['nachforderungen.gefragt'] = (id) => { const n = nf(id), weg = merke(); n.gefragt = S.jetzt; buche(`Bei ${n.bei} nachgefragt`, ['Meldung', `Einsatzleitung an ${n.bei}`, `Nachfrage zu ${name(n)} von ${uhr(n.zeit[0])}.`], weg); };
  TUN['nachforderungen.abgelehnt'] = (id) => { const n = nf(id), weg = merke(); n.ab = S.jetzt; buche(`${name(n)}: abgelehnt`, ['Meldung', `${n.bei} an Einsatzleitung`, `Nachforderung ${name(n)} abgelehnt.`], weg); };
  TUN['nachforderungen.abfahrt'] = (id) => { const n = nf(id), weg = merke(); n.st = 2; n.zeit[2] = S.jetzt; buche(`${name(n)}: unterwegs`, ['Meldung', `${n.wer} an Einsatzleitung`, `${name(n)} abgefahren, Eintreffen ${uhr(n.soll)}.`], weg); };
  TUN['nachforderungen.zeit'] = (id) => { const n = nf(id); if (!zeitOk(W['nz.neu'])) return TUN.hin('nz.neu'); const weg = merke(), alt = n.soll; n.soll = +W['nz.neu']; marken(); S.offen = null; buche(`${name(n)} ${n.n > 1 ? 'kommen' : 'kommt'} um ${uhr(n.soll)}`, ['Meldung', `${n.wer} an Einsatzleitung`, `${name(n)}: Eintreffen ${uhr(n.soll)}, vorher ${uhr(alt)}.`], weg); };
  TUN['nachforderungen.zeitauf'] = (id) => { S.offen = 'nz.neu'; W['nz.neu'] = nf(id).soll; return TUN.hin('nz.neu'); };
  /** Eintreffen, von beiden Seiten aus: Nachforderung geht auf „Da“, im Raum entsteht eine Kraft, ein Fahrzeug kommt in die Liste */
  TUN['nachforderungen.da'] = (id) => {
    const n = nf(id), w = (k) => W[`nz.${id}.${k}`], um = +(w('da') || S.jetzt), wo = w('wo') || n.wo; if (!zeitOk(um) || um > S.jetzt) return TUN.hin(`nz.${id}.da`); const weg = merke(), alt = S.akte, seiteAlt = S.seite, st = w('st') || n.staerke;
    Object.assign(n, { st: 3, wo, fertig: n.art !== 'mat', staerke: st }); n.zeit[3] = um; marken();
    if (n.art === 'fz') { const k = (n.wer.match(/\d+-\d+/g) || []); let j = 4; while (k.length < n.n) { const q = `${n.was === 'RTW' ? 83 : 85}-${j++}`; if (!FZ[q] && !k.includes(q)) k.push(q); } k.slice(0, n.n).forEach((q) => { FZ[q] = [n.was, wo === RAUM ? 1 : 4]; FI[q] = { soll: 2, ist: null, wer: '', ort: wo, lad: 'laut Leitstelle', v: [[um, wo === RAUM ? 1 : 4]] }; }); }
    if (wo === RAUM && n.art !== 'mat') { RK.push({ id: `k-${id}`, name: n.art === 'fz' ? name(n) : n.wer, z: n.z, staerke: st || `0/0/${2 * n.n}//${2 * n.n}`, fz: n.art === 'fz' ? `${n.n} ${n.was}` : '2 MTW, GW-Bt', raum: RAUM, lage: 'da', zeit: um, ziel: n.nach, neu: true }); }
    ohne('nz.'); if (S.seite === 'bereitstellung') S.akte = null;
    buche(`${n.art === 'einheit' ? n.wer : name(n)} ${n.n > 1 ? 'sind' : 'ist'} da`, ['Meldung', `${n.wer} an Einsatzleitung`, `${name(n)} um ${uhr(um)} eingetroffen, ${wo}.`], () => { weg(); S.seite = seiteAlt; S.akte = alt; });
  };
  TUN['nachforderungen.nehmen'] = (id) => { const n = nf(id), weg = merke(); n.fertig = true; MAT.unshift({ id: `m-${id}`, name: n.was, ort: n.nach, da: n.n }); W['mat.neu'] = `m-${id}`; buche(`${name(n)} stehen im Material`, ['Meldung', 'Einsatzleitung', `${name(n)} von ${n.wer} ins Material übernommen, Ort ${n.nach}.`], weg); };
  const ankunftForm = (n) => `<div class="stapel">${feld(`nz.${n.id}.da`, 'Eingetroffen um', { art: 'zeit', wert: S.jetzt, breit: '6em' })}${n.art === 'einheit' ? feld(`nz.${n.id}.st`, 'Stärke', { wert: n.staerke || '', breit: '9em' }) : ''}${wahl(`nz.${n.id}.wo`, 'Wo', [...new Set([n.nach, RAUM])], { wert: n.wo })}</div>`;
  seite('nachforderungen', {
    bereich: 'Kräfte', name: 'Nachforderungen', form: 'Bestand nach fehlendem Schritt', heute: 'nachforderungen', haupt: () => ['Nachfordern', 'gehe|nachforderungen:neu', { netz: true }], mehr: [['Drucken oder als PDF', 'gehe|druck'], ['Per E-Mail weitergeben']],
    inhalt() {
      const g = NG.map(([t, q], i) => [t, q, `s${i}`]), l = NF.filter((n) => gesucht('nf', name(n), n.bei, n.nach, n.wer || '')), fr = W['nf.frage'];
      return `${fragen('nf', g.map(([t, q, k], i) => [k, NF.filter(q).length, ['ohne Zusage', 'kommen noch', 'zu übernehmen', 'erledigt'][i], i ? '' : 'gelb']), { suche: 'Mittel, Ziel, Stelle' })}<div>${liste(g.filter(([, , k]) => !fr || fr === k).map(([t, q]) => ({ titel: t, zeilen: l.filter(q).map(nZeile) })))}</div>`;
    },
    akte(id) {
      if (id === 'neu') {
        const was = (W['nn.was'] || '').trim(), bei = W['nn.bei'], nach = W['nn.nach'], fe = !was ? ['Mittel wählen', 'nn.was'] : !nach ? ['Ziel wählen', 'nn.was'] : !bei ? ['Stelle wählen', 'nn.grund'] : null;
        return { titel: 'Nachfordern', inhalt: `<div class="stapel dicht">${wahl('nn.was', 'Was fehlt?', Object.keys(ARTEN))}<input class="feld" id="nn.was" data-w="nn.was" data-neu="1" aria-label="Anderes Mittel" placeholder="Anderes Mittel" autocomplete="off" value="${esc(W['nn.was'] || '')}"></div>${menge('nn.n', 'Wie viele?')}${wahl('nn.nach', 'Wohin', ['UHS Turnhalle', 'Gesamtschule', 'Mühlbachweg', RAUM])}${wahl('nn.bei', 'Bei wem', BEI)}${wahl('nn.eil', 'Wie eilig', ['sofort', 'dringend', 'normal'], { wert: 'normal' })}${feld('nn.grund', 'Wofür', { art: 'lang' })}`,
          fuss: fe ? fehlt(...fe) : taste(`${W['nn.n'] || 1} ${was} nachfordern`, 'nachforderungen.senden', { haupt: true, netz: true }) };
      }
      const n = nf(id); if (!n) return null; const z = +(W[`nz.${id}.n`] || n.n), umZ = W[`nz.${id}.um`], kopfn = `${esc(n.bei)}, ${n.eil}`;
      const v = [...n.zeit.map((t, i) => t && [t, `${SCHRITT[i]}${i === 1 && n.wer ? `, ${esc(n.wer)}` : ''}`]), n.gefragt && [n.gefragt, `Bei ${esc(n.bei)} nachgefragt`], n.ab && [n.ab, 'Abgelehnt']].filter(Boolean).reverse();
      const rest2 = `${angaben([['Wofür', esc(n.grund), `nf.${id}.grund`], ['Nach', esc(n.nach)], n.st > 0 && ['Wer', esc(n.wer)], n.soll && n.st < 3 && ['Erwartet', `${uhr(n.soll)}, in ${min(n.soll) - min(S.jetzt)} min`]])}<section class="gruppe"><header><h3>Verlauf</h3></header>${verlauf(v)}</section>`, kopf0 = { z: n.z, titel: name(n), neben: kopfn };
      if (fehltZusage(n)) return { ...kopf0, inhalt: `<div class="titelz">${nStand(n)}${n.gefragt ? '' : verweis('Nachgefragt', `nachforderungen.gefragt|${id}`)}</div>${n.n > 1 && n.n < 7 ? `<div class="stapel dicht">${wahl(`nz.${id}.n`, 'Zugesagt', Array.from({ length: n.n }, (_, i) => [i + 1, `${i + 1} von ${n.n}`]), { wert: n.n })}${z < n.n ? `<p class="neben">${n.n - z} ${esc(n.was)} bleibt offen.</p>` : ''}</div>` : ''}
        <div class="stapel dicht">${wahl(`nz.${id}.um`, 'Trifft ein um', [plus(S.jetzt, 12), plus(S.jetzt, 22), plus(S.jetzt, 32), plus(S.jetzt, 47)].map(String))}<input class="feld" id="nz.${id}.um" data-w="nz.${id}.um" data-neu="1" inputmode="numeric" maxlength="4" autocomplete="off" aria-label="Andere Uhrzeit" placeholder="Andere Zeit" style="width:9em" value="${esc(umZ || '')}"></div>${wahl(`nz.${id}.wo`, 'Wohin', [...new Set([n.nach, RAUM])], { wert: n.nach })}${feld(`nz.${id}.wer`, 'Rufname, wenn genannt')}${rest2}`,
        fuss: `${zeitOk(umZ) ? taste(`Zusage für ${z} ${n.was} eintragen`, `nachforderungen.zusage|${id}`, { haupt: true, netz: true }) : fehlt('Uhrzeit wählen', `nz.${id}.um`)}${taste('Abgelehnt', `nachforderungen.abgelehnt|${id}`)}` };
      if (n.st < 3 && !n.ab) return { ...kopf0, inhalt: `${zeitspur(n)}${S.offen === 'nz.neu' ? `<div class="stapel" style="background:var(--hoch);padding:calc(var(--b)*.9);border-radius:7px">${feld('nz.neu', 'Kommt jetzt um', { art: 'zeit', breit: '6em' })}<div class="reihe">${taste('Neue Zeit eintragen', `nachforderungen.zeit|${id}`, { haupt: true })}${taste('Abbrechen', 'angabe.nein', { still: true })}</div></div>` : `<div class="reihe">${n.st === 1 ? taste('Abfahrt eintragen', `nachforderungen.abfahrt|${id}`) : ''}${taste('Neue Zeit', `nachforderungen.zeitauf|${id}`)}</div>`}${ankunftForm(n)}${rest2}`, fuss: S.offen === 'nz.neu' ? '' : taste('Eintreffen eintragen', `nachforderungen.da|${id}`, { haupt: true, netz: true }) };
      return { ...kopf0, inhalt: `${zeitspur(n)}${rest2}${n.fertig && n.wo === RAUM ? `<div>${taste('Im Bereitstellungsraum ansehen', 'gehe|bereitstellung')}</div>` : ''}${n.ab ? `<div>${taste('Woanders nachfordern', `nachforderungen.neu|${n.was}:${n.n}:${n.nach}:${n.grund}`)}</div>` : ''}`, fuss: n.st === 3 && !n.fertig ? taste('Ins Material übernehmen', `nachforderungen.nehmen|${id}`, { haupt: true, netz: true }) : '' };
    },
  });

  /* ---------- Bereitstellung ---------- */
  const rk = (id) => RK.find((k) => k.id === id), imRaum = (l) => RK.filter((k) => k.raum === raum && k.lage === l), kommtR = () => NF.filter((n) => [1, 2].includes(n.st) && n.wo === raum && n.art !== 'mat').sort((a, b) => a.soll - b.soll);
  const summe = (l) => { const s = l.reduce((a, k) => k.staerke.split(/\/+/).map((x, i) => +x + (a[i] || 0)), [0, 0, 0, 0]); return `${s[0]}/${s[1]}/${s[2]}//${s[3]}`; }, koepfe = (l) => +summe(l).split('//')[1];
  const zielwahl = (k) => wahl(`br.${k.id}.nach`, 'Wohin', [...new Set([k.ziel, 'UHS Turnhalle', 'Gesamtschule', 'Unterstadt', 'Mühlbachweg'].filter(Boolean))]);
  TUN['bereitstellung.raum'] = (r) => { raum = r; S.akte = null; };
  TUN['bereitstellung.auf'] = () => { const weg = merke(), r = raum; RAEUME[r].auf = S.jetzt; buche(`${r} ist in Betrieb`, ['Anordnung', 'Einsatzleitung', `Bereitstellungsraum ${r} in Betrieb genommen.`], weg); };
  TUN['bereitstellung.ab'] = (id) => { const k = rk(id), nach = W[`br.${id}.nach`], weg = merke(); if (!nach) return; Object.assign(k, { lage: 'ab', ab: S.jetzt, nach, auftrag: (W[`br.${id}.auf`] || '').trim() }); ohne(`br.${id}.`); S.akte = null; buche(`${k.name} nach ${nach} abgerufen`, ['Anordnung', `Einsatzleitung an ${k.name}`, `Abruf nach ${nach}${k.auftrag ? `: ${k.auftrag}` : ''}.`], weg); };
  TUN['bereitstellung.weg'] = (id) => { const k = rk(id), weg = merke(); k.lage = 'weg'; k.weg = S.jetzt; S.akte = null; buche(`${k.name} ist ausgerückt`, ['Meldung', `${k.name} an Einsatzleitung`, `Um ${uhr(S.jetzt)} aus ${k.raum} nach ${k.nach} ausgerückt.`], weg); };
  TUN['bereitstellung.doch'] = (id) => { const k = rk(id), weg = merke(); k.lage = 'da'; delete k.ab; buche(`${k.name} steht wieder bereit`, ['Anordnung', `Einsatzleitung an ${k.name}`, `Abruf nach ${k.nach} zurückgenommen.`], weg); };
  TUN['bereitstellung.fremd'] = () => { const nm = (W['bf.name'] || '').trim(), n = +(W['bf.n'] ?? 1) || 0; if (!nm || !n) return; const weg = merke(); RK.push({ id: `f${Date.now()}`, name: nm, staerke: `0/1/${n - 1}//${n}`, fz: W['bf.fz'] || '', raum, lage: 'da', zeit: S.jetzt, fremd: true, neu: true }); ohne('bf.'); S.akte = null; buche(`${nm} ist da`, ['Meldung', `${nm} an Einsatzleitung`, `Mit ${n} Kräften in ${raum} eingetroffen, nicht angemeldet.`], weg); };
  const wartet = (k) => { const d = dauer(k.zeit), l = d >= LANGE; return `<div class="stapel" style="gap:5px"><div class="reihe" style="justify-content:space-between"><span>da seit ${uhr(k.zeit)}</span>${l ? stand('gelb', `Wartet ${vor(k.zeit)}`) : `<b>${her(k.zeit)}</b>`}</div><div class="spurb" style="height:6px" aria-hidden="true"><i class="${l ? 'gelb' : ''}" style="width:${Math.min(100, (d / LANGE) * 100)}%"></i></div></div>`; };
  const rBlock = (k) => block({ links: bz(k.z), titel: esc(k.name), rechts: k.staerke, tun: `gehe|bereitstellung:${k.id}`, ist: S.akte === k.id, neu: k.neu && k.zeit === S.jetzt && !!S.quittung, stand: k.fremd ? stand('ruhig', 'nicht angemeldet') : '', dazu: k.lage === 'ab' ? `<span style="color:var(--text)">nach ${esc(k.nach)}</span>${k.auftrag ? `<br>${esc(k.auftrag)}` : ''}` : esc(k.fz), unten: k.lage === 'ab' ? `<div class="reihe" style="justify-content:space-between"><span>abgerufen ${uhr(k.ab)}${dauer(k.ab) ? `, vor ${vor(k.ab)}` : ''}</span>${taste('Ausrücken eintragen', `bereitstellung.weg|${k.id}`)}</div>` : `${wartet(k)}${S.akte ? '' : `<div>${taste('Abrufen', `gehe|bereitstellung:${k.id}`)}</div>`}` });
  const kBlock = (n) => block({ kommt: true, links: bz(n.z), titel: esc(n.art === 'fz' ? name(n) : n.wer), rechts: `<span class="t3">${uhr(n.soll)}</span>`, tun: `gehe|bereitstellung:nf-${n.id}`, ist: S.akte === `nf-${n.id}`, dazu: `${n.st === 2 ? `unterwegs seit ${uhr(n.zeit[2])}` : 'zugesagt'}, in ${min(n.soll) - min(S.jetzt)} min${n.staerke ? `, ${n.staerke}` : ''}`, unten: `<div>${taste('Eintreffen eintragen', `gehe|bereitstellung:nf-${n.id}`)}</div>` });
  const nichts = (t) => `<p class="neben" style="padding:calc(var(--b)*.5) 0">${t}</p>`;
  seite('bereitstellung', {
    bereich: 'Kräfte', name: 'Bereitstellung', titel: 'Bereitstellung', form: 'Tafel mit Akte', heute: 'bereitstellung', mehr: [['Raum anlegen'], ['Auf der Karte zeigen', 'gehe|lagekarte'], ['Drucken oder als PDF', 'gehe|druck']],
    haupt: () => (RAEUME[raum].auf ? ['Eintreffen eintragen', 'gehe|bereitstellung:ankunft', { vormerk: 'Eintreffen vormerken' }] : ['In Betrieb nehmen', 'bereitstellung.auf', { netz: true }]),
    inhalt() {
      const r = RAEUME[raum], da = imRaum('da').sort((a, b) => a.zeit - b.zeit), ab = imRaum('ab'), ko = kommtR(), weg = imRaum('weg').sort((a, b) => b.weg - a.weg);
      const oben = `<div class="reihe" style="gap:calc(var(--b)*.8) calc(var(--b)*2);align-items:flex-end">${wahl('br.raum', 'Raum', Object.keys(RAEUME), { wert: raum, stumm: true, tun: 'bereitstellung.raum' })}<span class="neben" style="align-self:center">${esc(r.ort)}, ${r.auf ? `in Betrieb seit ${uhr(r.auf)}` : 'geplant'}</span></div>`;
      if (!r.auf) return `${oben}<div class="stapel" style="max-width:36em;padding-top:var(--b)"><p class="t3 fett">Noch nicht in Betrieb</p>${angaben([['Zufahrt', 'von Norden über die Ringstraße', 'br.fp.zu'], ['Platz für', 'etwa 20 Fahrzeuge', 'br.fp.platz'], ['Leitung', '', 'br.fp.leit']])}</div>`;
      return `${oben}<div class="reihe" style="gap:calc(var(--b)*.6) calc(var(--b)*2.6);align-items:baseline"><div class="titelz"><span class="t5 fett">${koepfe(da)}</span><span class="t3">Kräfte abrufbar</span><span class="neben">${summe(da)}</span></div></div>
      ${tafel([{ titel: 'Kommt', summe: ko.length || '', inhalt: `${ko.map(kBlock).join('') || nichts('Nichts angekündigt')}` }, { titel: 'Da', summe: da.length || '', inhalt: da.map(rBlock).join('') || nichts('Niemand wartet hier') }, { titel: 'Abgerufen', summe: ab.length || '', inhalt: `${ab.map(rBlock).join('') || nichts('Kein Abruf offen')}${weg.length ? `<div style="margin-top:var(--b)"><h4 class="neben" style="margin-bottom:.3em">Ausgerückt</h4>${verlauf(weg.map((k) => [k.weg, `${esc(k.name)}<span class="neben" style="display:block">nach ${esc(k.nach)}</span>`, `<span class="neben">${k.staerke}</span>`]))}</div>` : ''}` }])}`;
    },
    akte(id) {
      if (id === 'ankunft') {
        const ko = kommtR(), nm = (W['bf.name'] || '').trim(), n = +(W['bf.n'] ?? 1) || 0;
        return { titel: 'Wer ist da?', neben: esc(raum), inhalt: `${ko.length ? `<section class="gruppe"><header><h3>Angekündigt</h3></header><ul>${ko.map((x) => zeile({ links: x.z ? zeichen(x.z) : '', titel: esc(x.art === 'fz' ? name(x) : x.wer), dazu: `in ${min(x.soll) - min(S.jetzt)} min`, tun: `gehe|bereitstellung:nf-${x.id}`, rechts: `<b>${uhr(x.soll)}</b>` })).join('')}</ul></section>` : ''}
        <section class="stapel"><h3>Nicht angekündigt</h3><div class="feldg"><label for="bf.name">Rufname oder Einheit</label><input class="feld" id="bf.name" data-w="bf.name" data-neu="1" autocomplete="off" value="${esc(W['bf.name'] || '')}"></div>${menge('bf.n', 'Wie viele Kräfte?')}${feld('bf.fz', 'Fahrzeuge')}</section>`,
          fuss: nm && n ? taste(`${nm} ist da`, 'bereitstellung.fremd', { haupt: true, vormerk: true }) : fehlt(nm ? 'Anzahl eintragen' : 'Rufname eintragen', nm ? 'bf.n' : 'bf.name') };
      }
      if (id.startsWith('nf-')) { const n = nf(id.slice(3)); if (!n || n.st > 2 || !n.st) return null; return { z: n.z, titel: n.art === 'fz' ? name(n) : n.wer, neben: `erwartet ${uhr(n.soll)}, in ${min(n.soll) - min(S.jetzt)} min`, inhalt: `${ankunftForm(n)}${angaben([['Danach', esc(n.nach)], ['Wofür', esc(n.grund)], ['Zugesagt', `${uhr(n.zeit[1])}, ${esc(n.bei)}`]])}<div>${taste('Nachforderung öffnen', `gehe|nachforderungen:${n.id}`, { still: true })}</div>`, fuss: taste('Eintreffen eintragen', `nachforderungen.da|${n.id}`, { haupt: true, netz: true }) }; }
      const k = rk(id); if (!k) return null; const nach = W[`br.${id}.nach`];
      const an = `${angaben([['Stärke', k.staerke, `rk.${id}.st`], ['Fahrzeuge', esc(k.fz), `rk.${id}.fz`], ['Leitung', esc(k.tel || ''), `rk.${id}.tel`], ['Raum', esc(k.raum)]])}<section class="gruppe"><header><h3>Verlauf</h3></header>${verlauf([k.weg && [k.weg, `Ausgerückt nach ${esc(k.nach)}`], k.ab && [k.ab, `Abgerufen nach ${esc(k.nach)}`], [k.zeit, 'Eingetroffen']].filter(Boolean))}</section>`, kopf0 = { z: k.z, titel: k.name, neben: k.staerke };
      if (k.lage === 'da') return { ...kopf0, inhalt: `${wartet(k)}${zielwahl(k)}${feld(`br.${id}.auf`, 'Auftrag', { art: 'lang' })}${an}`, fuss: nach ? taste(`Nach ${nach} abrufen`, `bereitstellung.ab|${id}`, { haupt: true, netz: true }) : '<span class="neben" style="align-self:center">Zum Abrufen das Ziel wählen</span>' };
      if (k.lage === 'ab') return { ...kopf0, inhalt: `<div class="stapel dicht"><p class="t3 fett">Nach ${esc(k.nach)}, abgerufen ${uhr(k.ab)}</p>${k.auftrag ? `<p>${esc(k.auftrag)}</p>` : ''}</div>${an}`, fuss: `${taste('Ausrücken eintragen', `bereitstellung.weg|${id}`, { haupt: true, netz: true })}${taste('Abruf zurücknehmen', `bereitstellung.doch|${id}`)}` };
      return { ...kopf0, inhalt: an };
    },
  });
  /* Ohne Netz ändert sich hier nichts, nur ein Eintreffen ohne Ankündigung lässt sich vormerken */
  Object.keys(TUN).filter((k) => /^(fahrzeuge\.(status|holen)|material\.(ausgeben|zurueck|bereit|holen)|nachforderungen\.(senden|zusage|gefragt|abgelehnt|abfahrt|zeit|da|nehmen)|bereitstellung\.(auf|ab|weg|doch))$/.test(k)).forEach((k) => { const f = TUN[k]; TUN[k] = (...x) => (S.netz ? f(...x) : melde('Das geht erst mit Netz')); });
})();
