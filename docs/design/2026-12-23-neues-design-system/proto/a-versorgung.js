// Ablösung, Verpflegung und die Zählfläche der Ausgabe. Verpflegung und Zählfläche rechnen aus denselben Buchungen.
(() => {
  const spaet = (t, m) => { const x = min(t) + m; return Math.floor(x / 60) * 100 + (x % 60); }; // ohne Umbruch: 2553 ist 0153 am nächsten Tag
  const zeigt = (t) => uhr((Math.floor(t / 100) % 24) * 100 + (t % 100));
  const spanne = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`);
  const bis = (t) => min(t) - min(S.jetzt);
  const zeitOk = (v) => /^\d{3,4}$/.test(v) && +v % 100 < 60 && +v < 2400;
  /* Zeitplan, bei dem jedes Wort in seinen Balken passt: q.wort ist eine Reihe vom langen zum kurzen Wort. Die Achse beginnt erst rechts der Namen. */
  const plan = (o) => {
    if (schmal()) return ''; const b = { maus: 16, hand: 18, handschuh: 20 }[handGr()], w = GERAET[S.geraet][0], breit = Math.max(44 * b, w - (S.akte || S.platz ? Math.min(470, Math.max(380, w * 0.31)) : 0) - 2.8 * b) - 12 * b, von = min(o.von), je = breit / (min(o.bis) - von);
    const passt = (q) => { const px = (Math.min(min(q.bis), min(o.bis)) - Math.max(min(q.von), von)) * je - 3; return [q.wort].flat().find((x) => String(x).length * b * 0.5 + 1.2 * b <= px) || ''; };
    return zeitplan({ ...o, bahnen: o.bahnen.map((n) => ({ ...n, balken: n.balken.map((q) => ({ ...q, wort: passt(q) })) })) }).replace('<div class="achse"><span></span>', '<div class="achse"><i></i>');
  };
  const feldvon = (id) => `#${CSS.escape(id)}`;

  /* ---------- Ablösung, Form Plan mit Akte ---------- */
  const HOECHST = 12, WARN = 30;
  /* von: Dienstbeginn, len: Schichtlänge in Stunden, kommt: geplante Ablösung, alt: vollzogene Schichten derselben Bahn */
  let BAHN = [
    { id: 'rett', wer: 'rett', von: 1628, len: 4, kommt: 'sg2', kann: ['sg2', 'uhsg'] },
    { id: 'rh', wer: 'rh', von: 1655, len: 4, kann: [], mit: '3 Trupps' },
    { id: 'uhsg', wer: 'uhsg', von: 1610, len: 6, kann: ['sg2', 'san'] },
    { id: 'betr', wer: 'betr', von: 1620, len: 6, kommt: 'kreis', kann: ['kreis'] },
    { id: 'erk', wer: 'erk', von: 1753, len: 8, kann: ['log'] },
    { id: 'san', wer: 'san', von: 1540, kann: ['sg2'] },
    { id: 'log', wer: 'log', kann: [] },
    { id: 'sg2', wer: 'sg2', kann: [] },
  ].map((b) => ({ alt: [], ...b }));
  const KREIS = { name: 'Betreuungsgruppe Kreis', z: 'betr', ea: 'Betreuung', st: '9 Kräfte' };
  const wer = (id) => (id === 'kreis' ? KREIS : e(id)), nam = (id) => wer(id).name.replace('\u00ad', '');
  const bahn = (id) => BAHN.find((b) => b.id === id);
  const laenge = (b) => (A[`abl.${b.id}.len`] ? parseInt(A[`abl.${b.id}.len`], 10) : b.len);
  const ende = (b) => (b.von && laenge(b) ? spaet(b.von, laenge(b) * 60) : null), grenze = (b) => spaet(b.von, HOECHST * 60);
  /* Was gegen die geplante Ablösung spricht */
  const hakt = (b) => { const k = b.kommt; if (!k) return ''; const doppelt = BAHN.find((x) => x !== b && x.kommt === k); if (doppelt) return `${nam(k)} ist auch für ${nam(doppelt.wer)} geplant`; if (k !== 'kreis' && e(k).gelb) return `${nam(k)} hat sich noch nie gemeldet`; return k === 'log' && !bahn('log')?.von ? 'Logistiktrupp ist noch auf Anfahrt' : ''; };
  const wechsel = () => BAHN.filter(ende).sort((a, b) => min(ende(a)) - min(ende(b)));
  const inZeit = (t) => (bis(t) < 0 ? `seit ${spanne(-bis(t))} fällig` : bis(t) ? `in ${spanne(bis(t))}` : 'jetzt');
  const ton = (b) => (bis(ende(b)) < 0 ? 'rot' : bis(ende(b)) <= WARN || hakt(b) || !b.kommt ? 'gelb' : '');
  const merke = () => { const b = BAHN.map((x) => ({ ...x, alt: [...x.alt] })), a = { ...A }, u = EINHEITEN.map((x) => ({ ...x })); return () => { BAHN = b; Object.keys(A).forEach((k) => delete A[k]); Object.assign(A, a); u.forEach((x, i) => Object.assign(EINHEITEN[i], x)); }; };
  const leere = (...k) => k.forEach((x) => delete W[x]);
  Object.assign(TUN, {
    'abl.plan': (k) => { const b = bahn(S.akte), alt = [b.kommt, b.angeordnet]; delete W['abl.kommt']; if (b.kommt === k) return; b.kommt = k; b.angeordnet = null; melde(`${nam(k)} ist für ${zeigt(ende(b))} geplant`, () => { [b.kommt, b.angeordnet] = alt; }); },
    'abl.anordnen': (id) => { const b = bahn(id); b.angeordnet = S.jetzt; buche('Ablösung angeordnet', ['Anordnung', `Einsatzleitung an ${nam(b.kommt)}`, `${nam(b.kommt)} löst ${nam(b.wer)} um ${zeigt(ende(b))} ab.`], () => { bahn(id).angeordnet = null; }); return '.platz h3'; },
    'abl.vollzug': (id) => {
      const z = String(W['abl.zeit'] ?? S.jetzt); if (!zeitOk(z) || +z > S.jetzt) return feldvon('abl.zeit');
      const zurueck = merke(), b = bahn(id), alt = b.wer, neu = b.kommt, danach = W['abl.danach'] || 'Pause';
      b.alt.push({ wer: alt, von: b.von, bis: +z }); Object.assign(b, { wer: neu, von: +z, len: laenge(b), kommt: null, angeordnet: null, mit: null, kann: [alt] }); delete A[`abl.${id}.len`];
      BAHN = BAHN.filter((x) => x === b || x.wer !== neu || x.von); e(alt).stand = danach; if (neu !== 'kreis') { const n = e(neu); n.gelb = null; n.stand = 'Am Einsatzort'; n.rm = S.jetzt; }
      leere('abl.zeit', 'abl.danach'); buche(`${nam(alt)} abgelöst`, ['Meldung', `${nam(neu)} an Einsatzleitung`, `Ablösung um ${uhr(+z)} vollzogen: ${nam(neu)} übernimmt von ${nam(alt)}.`], zurueck); return '.platz h3';
    },
    'abl.gemeldet': (id) => { const u = e(id), alt = [u.gelb, u.rm, u.stand]; Object.assign(u, { gelb: null, rm: S.jetzt, stand: 'Einsatzbereit' }); buche(`${u.name} hat sich gemeldet`, ['Meldung', `${u.name} an Einsatzleitung`, 'Einsatzbereit, bereit zur Ablösung.'], () => { [u.gelb, u.rm, u.stand] = alt; }); },
    'abl.beginn': (id) => {
      const b = bahn(id), z = String(W['abl.von'] ?? b.von ?? ''), l = +W['abl.len']; if (!zeitOk(z) || +z > S.jetzt) return feldvon('abl.von'); if (!l) return '[data-wahl="abl.len"]';
      const zurueck = merke(); Object.assign(b, { von: +z, len: l }); if (e(id).gelb || e(id).stand === 'Auf Anfahrt') Object.assign(e(id), { gelb: null, stand: 'Am Einsatzort', rm: S.jetzt }); leere('abl.von', 'abl.len');
      buche(`Schicht von ${nam(id)} beginnt ${uhr(+z)}`, ['Meldung', `${nam(id)} an Einsatzleitung`, `Im Dienst seit ${uhr(+z)}, Schicht ${l} h, Ablösung fällig um ${zeigt(ende(b))}.`], zurueck); return '.platz h3';
    },
  });
  const ablTat = (b) => (b.kommt ? (b.angeordnet ? [`${nam(b.wer)} ablösen`, `gehe|abloesung:${b.id}`] : ['Ablösung anordnen', `gehe|abloesung:${b.id}`]) : ['Ablösung planen', `gehe|abloesung:${b.id}`]);
  const kommtSatz = (b) => (b.kommt ? `${nam(b.kommt)} kommt` : 'niemand ist geplant');
  const bahnBild = (b) => {
    const t = `gehe|abloesung:${b.id}`, bk = b.alt.map((x) => ({ von: x.von, bis: x.bis, art: 'war', wort: [nam(x.wer), spanne(min(x.bis) - min(x.von))], tun: t })), f = ende(b);
    if (!b.von) bk.push({ von: S.jetzt, bis: spaet(S.jetzt, 240), art: 'offen', wort: ['Eintreffen nicht bekannt', 'Eintreffen fehlt'], tun: t });
    else {
      if (min(S.jetzt) > min(b.von)) bk.push({ von: b.von, bis: S.jetzt, art: 'war', wort: [vor(b.von), min(S.jetzt) - min(b.von) < 100 ? `${min(S.jetzt) - min(b.von)} min` : ''], tun: t });
      if (!f) bk.push({ von: S.jetzt, bis: grenze(b), art: 'offen', wort: [`ohne Schicht, spätestens ${zeigt(grenze(b))}`, 'ohne Schicht'], tun: t });
      else {
        bk.push({ von: S.jetzt, bis: f, art: bis(f) <= WARN ? 'gelb' : 'soll', wort: [`bis ${zeigt(f)}`, zeigt(f)], tun: t });
        bk.push(b.kommt ? { von: f, bis: spaet(f, laenge(b) * 60), art: (b.angeordnet || b.kommt === 'kreis') && !hakt(b) ? 'soll' : 'offen', wort: [nam(b.kommt), nam(b.kommt).replace('Sanitätsgruppe', 'SanGr').replace('Betreuungsgruppe', 'BtGr')], tun: t } : { von: f, bis: grenze(b), art: 'offen', wort: [`niemand, spätestens ${zeigt(grenze(b))}`, 'niemand'], tun: t });
      }
    }
    return { name: `<span class="wort"${S.akte === b.id ? ' style="background:var(--hoch);box-shadow:0 0 0 6px var(--hoch)"' : ''}>${zeichen(wer(b.wer).z)}${verweis(wer(b.wer).name, t)}</span>`, balken: bk };
  };
  seite('abloesung', {
    bereich: 'Kräfte', name: 'Ablösung', form: 'Plan', heute: 'abloesung', mehr: [['Schichtplan drucken', 'gehe|druck'], ['Personen statt Einheiten'], ['Schichtlängen vorgeben']],
    haupt: () => { const b = wechsel()[0]; return schmal() && b ? ablTat(b) : null; },
    inhalt() {
      const l = wechsel(), [b, ...rest] = l, m = MARKEN.find((q) => q[3] === 'abloesung'); if (m && b) { m[0] = ende(b); m[1] = `Ablösung ${nam(b.wer)}`; }
      const ohne = BAHN.filter((x) => !ende(x)), lang = W['abl.sicht'] !== 'kurz' && !(beruehrt() && S.akte), offen = rest.filter((x) => !x.kommt);
      const kopf = b ? naechst({ ton: ton(b), satz: `<b class="t4">${zeigt(ende(b))}</b>&ensp;${esc(nam(b.wer))} geht, ${esc(kommtSatz(b))}`, dazu: `${inZeit(ende(b))}, dann ${laenge(b)} h im Dienst${b.angeordnet ? `, angeordnet ${uhr(b.angeordnet)}` : ''}${hakt(b) ? `.&ensp;<b style="color:var(--text)">${esc(hakt(b))}</b>` : ''}`, tasten: schmal() || S.akte === b.id ? '' : `${hakt(b) && b.kommt === 'sg2' && e('sg2').gelb ? taste('Sanitätsgruppe 2 hat sich gemeldet', 'abl.gemeldet|sg2') : ''}${taste(...ablTat(b), { haupt: true })}` }) : zustand('leer', `Noch keine Schicht, ${ohne.length} Einheiten im Einsatz`);
      if (schmal()) return `${kopf}${liste([{ titel: 'Danach', zeilen: rest.map((x) => zeile({ links: `<b class="t3">${zeigt(ende(x))}</b>`, titel: esc(nam(x.wer)), stand: x.kommt ? '' : stand('fehlt', 'niemand geplant'), dazu: `${x.kommt ? `${esc(nam(x.kommt))} kommt, ` : ''}${vor(x.von)} im Dienst<span class="spurb" style="margin-top:6px"><i style="width:${Math.min(100, ((min(S.jetzt) - min(x.von)) / laenge(x) / 60) * 100)}%"></i></span>`, tun: `gehe|abloesung:${x.id}` })) }, { titel: 'Ohne Schicht', zeilen: ohne.map((x) => zeile({ links: zeichen(wer(x.wer).z), titel: esc(nam(x.wer)), dazu: x.von ? `${vor(x.von)} im Dienst, spätestens ${zeigt(grenze(x))}` : 'Eintreffen nicht bekannt', tun: `gehe|abloesung:${x.id}` })) }, { titel: 'Vollzogen', zeilen: BAHN.flatMap((x) => x.alt.map((a) => zeile({ links: `<b>${uhr(a.bis)}</b>`, titel: esc(nam(a.wer)), dazu: `${spanne(min(a.bis) - min(a.von))} im Dienst`, tun: `gehe|abloesung:${x.id}` }))) }])}`;
      return `${kopf}<section class="stapel dicht">${beruehrt() ? '' : `<div class="reihe" style="justify-content:space-between"><p>${offen.length ? `<b>Danach ${offen.length === 1 ? 'ein' : ZAHLWORT[offen.length].toLowerCase()} Wechsel ohne Ablösung:</b> ${offen.map((x) => verweis(`${zeigt(ende(x))} ${nam(x.wer)}`, `gehe|abloesung:${x.id}`)).join(', ')}` : 'Jeder weitere Wechsel hat eine Ablösung'}</p>${wahl('abl.sicht', 'Ausschnitt', [['kurz', 'Bis 2400'], ['lang', `Bis Höchstdienst, ${HOECHST} h`]], { wert: 'lang', stumm: true })}</div>`}
      ${plan({ von: 1530, bis: lang ? 3020 : 2410, bahnen: [...l, ...ohne].map(bahnBild) })}</section>`;
    },
    akte(id) {
      const b = bahn(id); if (!b) return null; const u = wer(b.wer), f = ende(b), name = nam(b.wer), h = hakt(b), v = b.alt.length ? `<section class="gruppe"><header><h3>Vollzogen</h3></header>${verlauf([...b.alt].reverse().map((a) => [a.bis, `${esc(nam(a.wer))} abgelöst, ${spanne(min(a.bis) - min(a.von))} im Dienst`]))}</section>` : '';
      const kopf = { z: u.z, titel: name, neben: `${esc(u.ea)}, ${u.st}${b.mit ? `, mit ${b.mit}` : ''}` };
      if (!f) return { ...kopf, inhalt: `${feld('abl.von', b.von ? 'Im Dienst seit' : 'Eingetroffen um', { art: 'zeit', wert: b.von || '', breit: '6em' })}${wahl('abl.len', 'Schichtlänge', [['4', '4 h'], ['6', '6 h'], ['8', '8 h'], ['12', '12 h']])}${W['abl.len'] && zeitOk(String(W['abl.von'] ?? b.von ?? '')) ? `<p>Ablösung fällig um <b>${zeigt(spaet(+(W['abl.von'] ?? b.von), W['abl.len'] * 60))}</b></p>` : ''}`, fuss: taste('Schicht beginnen', `abl.beginn|${id}`, { haupt: true, netz: true }) };
      const vz = b.angeordnet;
      return { ...kopf, inhalt: `<div class="stapel dicht"><p><b class="t4">${zeigt(f)}</b>&ensp;<b class="t3">${inZeit(f)}</b></p>${b.kommt ? spur(['geplant', 'angeordnet', 'abgelöst'], vz ? 1 : 0) : ''}</div>
        ${h ? `<div class="stapel dicht">${naechst({ ton: 'gelb', satz: esc(h) })}${b.kommt === 'sg2' && e('sg2').gelb ? `<div>${taste('Sanitätsgruppe 2 hat sich gemeldet', 'abl.gemeldet|sg2')}</div>` : ''}</div>` : ''}
        ${b.kann.length ? wahl('abl.kommt', 'Es kommt', b.kann.map((k) => [k, nam(k)]), { wert: b.kommt, tun: 'abl.plan' }) : `<div class="stapel dicht"><p class="fett">Keine passende Einheit im Einsatz</p><div>${taste('Ablösung nachfordern', 'gehe|nachforderungen')}</div></div>`}
        ${vz ? `${feld('abl.zeit', 'Abgelöst um', { art: 'zeit', wert: S.jetzt, breit: '6em' })}${wahl('abl.danach', `${name} danach`, ['Pause', 'Einsatzbereit', 'Abmarsch'], { wert: 'Pause' })}` : b.kommt ? `<div>${taste('Schon abgelöst', `abl.vollzug|${id}`, { netz: true })}</div>` : ''}
        ${angaben([['Im Dienst', `seit ${uhr(b.von)}, ${vor(b.von)}`], ['Schichtlänge', `${b.len} h`, `abl.${id}.len`, { auswahl: ['4 h', '6 h', '8 h', '12 h'] }], ['Höchstdienst', `bis ${zeigt(grenze(b))}`], b.kommt === 'kreis' && [nam('kreis'), 'zugesagt, trifft 1945 ein'], vz && ['Angeordnet', uhr(vz)]])}${v}`,
      fuss: b.kommt ? (vz ? taste(`${name} ablösen`, `abl.vollzug|${id}`, { haupt: true, netz: true }) : `${taste(`Ablösung um ${zeigt(f)} anordnen`, `abl.anordnen|${id}`, { haupt: true, netz: true })}`) : '' };
    },
  });

  /* ---------- Verpflegung: eine Buchungsliste für Führung und Zählfläche ---------- */
  const KOST = { voll: 'Vollkost', veg: 'vegetarisch', os: 'ohne Schwein', gf: 'glutenfrei', se: 'ohne Sellerie' };
  const MAHL = [
    { id: 'tee', name: 'Heiße Getränke', von: 1640, bis: 1740, bed: { voll: 57 }, was: 'Tee, Brühe' },
    { id: 'abend', name: 'Abendessen', von: 1800, bis: 2030, bed: { voll: 64, veg: 14, os: 9, gf: 2, se: 1 }, was: 'Linseneintopf mit Mettwurst, Brot', drin: 'Gluten, Sellerie, Senf' },
    { id: 'nacht', name: 'Nachtverpflegung', von: 2230, bis: 2400, bed: { voll: 14, veg: 3, os: 2 }, was: 'Belegte Brote, Tee', drin: 'Gluten, Milch' },
  ];
  const STELLE = {
    gs: { name: 'Feldküche Gesamtschule', kurz: 'Gesamtschule', von: 1745, bis: 2030, ort: 'Gesamtschule, Mensa', leitet: 'J. Beispiel, Betreuungsgruppe', voll: 50, veg: 12, os: 7 },
    th: { name: 'Ausgabe UHS Turnhalle', kurz: 'UHS Turnhalle', von: 1830, bis: 2000, ort: 'UHS Turnhalle, Vorraum', leitet: 'P. Muster, Sanitätsgruppe UHS', voll: 14, veg: 2, os: 2 },
    sn: { name: 'Sporthalle Nord', kurz: 'Sporthalle Nord', von: 1630, bis: 1850, ort: 'Nordring 4', leitet: '', zu: true },
  };
  const EMPF = [{ id: 'gs', name: 'Betreute Gesamtschule', soll: 71, bei: 'gs' }, { id: 'rh', name: 'Rettungshundegruppe', soll: 7, bei: 'th' }, { id: 'san', name: 'Sanitätszug Musterstadt', soll: 6, bei: 'th' }, { id: 'erk', name: 'Erkundungstrupp Mühlbach', soll: 2, bei: 'th' }, { id: 'log', name: 'Logistiktrupp', soll: 1, bei: 'th' }, { id: 'uhsg', name: 'Sanitätsgruppe UHS', soll: 2, bei: 'th' }, { id: 'betr', name: 'Betreuungsgruppe', soll: 1, bei: 'gs' }];
  const OHNE = { id: 'ohne', name: 'Ohne Empfänger' }, emp = (id) => EMPF.find((x) => x.id === id) || OHNE;
  /* n: Portionen, davon veg und os. Gegenbuchung hat negatives n */
  const AUS = [[1806, 'gs', 'gs', 12, 2, 1], [1812, 'gs', 'betr', 1, 0, 0], [1821, 'gs', 'gs', 14, 2, 2], [1839, 'th', 'uhsg', 2, 0, 0], [1847, 'gs', 'gs', 12, 2, 1]].map(([zeit, bei, an, n, veg, os]) => ({ zeit, bei, an, n, veg, os }));
  const V = { neu: 14, kommt: null, meldung: null, mahl: 'abend', morgen: [] };
  const gilt = () => AUS.filter((a) => !a.vor), je = (a, k) => (k === 'voll' ? a.n - a.veg - a.os : a[k] || 0), summe = (o) => Object.keys(KOST).reduce((s, k) => s + (o[k] || 0), 0);
  const aus = (k, bei) => gilt().filter((a) => !bei || a.bei === bei).reduce((s, a) => s + (k ? je(a, k) : a.n), 0), an = (id) => gilt().filter((a) => a.an === id).reduce((s, a) => s + a.n, 0), rest = (x) => Math.max(0, x.soll - an(x.id));
  const uebrig = (k, bei) => ['gs', 'th'].filter((s) => !bei || s === bei).reduce((s, x) => s + Math.max(0, (STELLE[x][k] || 0) - aus(k, x)), 0), uebrigAlle = (bei) => Object.keys(KOST).reduce((s, k) => s + uebrig(k, bei), 0);
  const abend = () => MAHL.find((x) => x.id === 'abend'), bedarf = (m) => summe(m.bed);
  const fehltK = (k) => Math.max(0, (abend().bed[k] || 0) - aus(k) - uebrig(k) - (V.kommt?.[k] || 0)), fehlt = () => Object.keys(KOST).reduce((s, k) => s + fehltK(k), 0);
  const nenne = (o) => Object.keys(KOST).filter((k) => o[k]).map((k) => `${o[k]} ${KOST[k]}`).join(', ');
  const port = (n) => (n === 1 ? '1 Portion' : `${n} Portionen`);
  const abgleich = () => { if (S.netz) AUS.forEach((a) => { a.vor = false; }); };
  Object.assign(TUN, {
    'verpflegung.mahl': (id) => { V.mahl = id; if (S.akte) S.akte = null; },
    'verpflegung.neue': () => { const n = V.neu, alt = bedarf(abend()); abend().bed.voll += n; EMPF[0].soll += n; V.neu = 0; buche(`Bedarf Abendessen ${alt + n} Portionen`, ['Meldung', 'Einsatzleitung', `Bedarf Abendessen von ${alt} auf ${alt + n} Portionen erhöht, ${n} Personen aus der Sporthalle Nord.`], () => { abend().bed.voll -= n; EMPF[0].soll -= n; V.neu = n; }); return '.naechst .taste'; },
    'verpflegung.koche': () => { const o = Object.fromEntries(Object.keys(KOST).map((k) => [k, fehltK(k)])), alt = V.kommt, n = summe(o); V.kommt = Object.fromEntries(Object.keys(KOST).map((k) => [k, o[k] + (alt?.[k] || 0)])); buche(`${port(n)} angeordnet, fertig bis 1945`, ['Anordnung', 'Einsatzleitung an Betreuungsgruppe', `Feldküche Gesamtschule: ${port(n)} für das Abendessen nachkochen bis 1945: ${nenne(o)}.`], () => { V.kommt = alt; }); return '.naechst .taste'; },
    'verpflegung.da': () => { const k = V.kommt, m = V.meldung; Object.keys(KOST).forEach((x) => { STELLE.gs[x] = (STELLE.gs[x] || 0) + k[x]; }); V.kommt = V.meldung = null; melde(`${port(summe(k))} liegen an der Feldküche bereit`, () => { Object.keys(KOST).forEach((x) => { STELLE.gs[x] -= k[x]; }); V.kommt = k; V.meldung = m; }); },
    'verpflegung.gibaus': (id) => {
      const n = +(W['vp.n'] ?? rest(emp(id))), veg = +(W['vp.veg'] || 0), os = +(W['vp.os'] || 0); if (!(n > 0) || veg + os > n) return feldvon('vp.n');
      const a = { zeit: S.jetzt, bei: W['vp.bei'] || emp(id).bei, an: id, n, veg, os, vor: !S.netz }; AUS.push(a); leere('vp.n', 'vp.veg', 'vp.os', 'vp.bei'); S.akte = null; melde(`${port(n)} an ${emp(id).name} ${a.vor ? 'vorgemerkt' : 'eingetragen'}`, () => { AUS.splice(AUS.indexOf(a), 1); }); return '.liste-offen .taste';
    },
    'verpflegung.gegen': (i) => gegen0(+i),
    'verpflegung.plane': () => { const name = W['vp.name'] || 'Frühstück', von = +(W['vp.von'] || 700), b = +(W['vp.bis'] || 900), n = +(W['vp.soll'] || 90), x = { name, von, bis: b, n }; if (!zeitOk(String(von)) || !zeitOk(String(b)) || b <= von) return feldvon('vp.bis'); V.morgen.push(x); leere('vp.name', 'vp.von', 'vp.bis', 'vp.soll'); S.akte = null; buche(`${name} geplant`, ['Meldung', 'Einsatzleitung', `${name} am 24.12. geplant, ${uhr(von)} bis ${uhr(b)}, ${n} Portionen.`], () => { V.morgen.splice(V.morgen.indexOf(x), 1); }); },
    'verpflegung.gelesen': () => { const m = V.meldung; V.meldung = null; melde('Meldung erledigt', () => { V.meldung = m; }); },
  });
  const gegen0 = (i) => { const a = AUS[i]; a.zurueck = true; AUS.push({ zeit: S.jetzt, bei: a.bei, an: a.an, n: -a.n, veg: -a.veg, os: -a.os, gegen: true }); };
  /* Was jetzt dran ist, genau eine Sache */
  const dran = () => {
    if (V.meldung && !V.kommt) return { ton: 'rot', satz: `Ausgabe Gesamtschule meldet: ${port(V.meldung.n)} ${KOST[V.meldung.k]} fehlen`, dazu: `Meldung von ${uhr(V.meldung.zeit)}`, tat: [`${port(V.meldung.n)} nachkochen`, 'verpflegung.kochem'], neben: taste('Erledigt', 'verpflegung.gelesen') };
    if (V.neu) return { ton: 'gelb', satz: `${V.neu} Neue in der Gesamtschule stehen nicht im Bedarf`, dazu: 'Aus der Sporthalle Nord, eingetroffen 1856', tat: [`Bedarf auf ${bedarf(abend()) + V.neu} erhöhen`, 'verpflegung.neue'] };
    if (fehlt()) return { ton: 'gelb', satz: `${port(fehlt())} fehlen für das Abendessen`, dazu: nenne(Object.fromEntries(Object.keys(KOST).map((k) => [k, fehltK(k)]))), tat: [`${port(fehlt())} nachkochen`, 'verpflegung.koche'] };
    const n = EMPF.filter(rest).length; if (V.kommt) return { satz: `${port(summe(V.kommt))} werden nachgekocht`, dazu: `Fertig bis 1945, Feldküche Gesamtschule: ${nenne(V.kommt)}`, tat: ['Als fertig melden', 'verpflegung.da'] };
    return n ? null : { satz: 'Alle haben gegessen', dazu: `Stand ${uhr(S.jetzt)}` };
  };
  TUN['verpflegung.kochem'] = () => { const { n, k } = V.meldung, alt = V.kommt; V.kommt = { ...(alt || {}), [k]: (alt?.[k] || 0) + Math.max(n, fehltK(k)) }; Object.keys(KOST).forEach((x) => { V.kommt[x] ||= 0; }); buche(`${port(n)} angeordnet, fertig bis 1945`, ['Anordnung', 'Einsatzleitung an Betreuungsgruppe', `Feldküche Gesamtschule: ${port(n)} ${KOST[k]} nachkochen bis 1945.`], () => { V.kommt = alt; }); };
  const offenListe = () => { const l = EMPF.filter(rest), fertig = EMPF.filter((x) => !rest(x)); return `<section class="gruppe liste-offen"><header><h3>Noch zu versorgen</h3><span class="neben">${l.reduce((s, x) => s + rest(x), 0)}</span></header><ul>${l.map((x) => zeile({ links: `<b class="t3" style="display:inline-block;min-width:1.6em">${rest(x)}</b>`, titel: esc(x.name), dazu: an(x.id) ? `${an(x.id)} von ${x.soll} haben gegessen` : STELLE[x.bei].kurz, tun: `gehe|verpflegung:${x.id}`, ist: S.akte === x.id, taste: taste('Ausgeben', `gehe|verpflegung:${x.id}`) })).join('')}</ul>${fertig.length ? `<p class="neben" style="padding-top:.6em">Versorgt: ${fertig.map((x) => esc(x.name)).join(', ')}</p>` : ''}</section>`; };
  const stand0 = (m) => {
    const b = bedarf(m), ab = m.id === 'abend', a = ab ? aus() : m.id === 'tee' ? b : 0, vm = AUS.filter((x) => x.vor).reduce((s, x) => s + x.n, 0), u = ab ? uebrigAlle() : 0, k = ab && V.kommt ? summe(V.kommt) : 0, f = ab ? fehlt() : 0;
    const teil = [[a, '', 'ausgegeben'], [u, 'soll', 'bereit'], [k, 'soll', 'werden gekocht'], [f, 'gelb', 'fehlen']].filter((x) => x[0]), max = Math.max(b, teil.reduce((s, x) => s + x[0], 0));
    return `<section class="stapel dicht" style="padding-top:calc(var(--b)*.4)"><div class="titelz"><h3>${esc(m.name)}</h3><span class="neben">${uhr(m.von)} bis ${uhr(m.bis)}, ${esc(m.was)}</span></div>
    ${zahl(m.id === 'nacht' ? b : a, m.id === 'nacht' ? 'Portionen geplant' : `von ${b} Portionen ausgegeben`, { balken: ab ? teil.map(([n, t]) => [n, t]) : [[a, '']], max, unten: ab ? `<p class="reihe" style="gap:2px 1.2em">${teil.slice(1).map(([n, t, w]) => `<span class="${t === 'gelb' ? 'gelbtext fett' : 'neben'}">${n} ${w}</span>`).join('')}${vm ? stand('fehlt', `dazu ${vm} vorgemerkt`) : ''}</p>` : '' })}</section>`;
  };
  const kostTab = (m) => { const ab = m.id === 'abend', l = Object.keys(KOST).filter((k) => m.bed[k]).sort((a, b) => (ab ? !!fehltK(b) - !!fehltK(a) : 0)); return `<section class="stapel dicht">${ab || m.id === 'nacht' ? tabelle(ab ? ['Kost', '>Bedarf', '>Ausgegeben', '>Bereit', ''] : ['Kost', '>Bedarf'], l.map((k) => ({ z: ab ? [`<b>${KOST[k]}</b>`, m.bed[k], aus(k), `${uebrig(k)}${V.kommt?.[k] ? ` + ${V.kommt[k]}` : ''}`, fehltK(k) ? stand('gelb', `${fehltK(k)} fehlen`) : V.kommt?.[k] ? stand('ruhig', 'in Arbeit bis 1945') : ''] : [`<b>${KOST[k]}</b>`, m.bed[k]] }))) : ''}${m.drin ? `<p class="neben">Enthält ${esc(m.drin)}</p>` : ''}</section>`; };
  const kostListe = (m) => `<section class="gruppe"><header><h3>Kost</h3></header><dl class="angaben">${Object.keys(KOST).filter((k) => m.bed[k]).sort((a, b) => (m.id === 'abend' ? !!fehltK(b) - !!fehltK(a) : 0)).map((k) => `<dt>${KOST[k]}</dt><dd style="min-height:2.4em">${m.id === 'abend' ? `${aus(k)} von ${m.bed[k]}${fehltK(k) ? stand('gelb', `${fehltK(k)} fehlen`) : ''}` : m.bed[k]}</dd>`).join('')}</dl>${m.drin ? `<p class="neben">Enthält ${esc(m.drin)}</p>` : ''}</section>`;
  const tagesplan = () => {
    const teile = (o, war, kommt) => (o.von >= S.jetzt ? [{ ...o, art: 'soll', wort: kommt }] : o.bis <= S.jetzt ? [{ ...o, art: 'war', wort: war }] : [{ ...o, bis: S.jetzt, art: 'war', wort: war }, { ...o, von: S.jetzt, art: 'soll', wort: kommt }]);
    const a = abend(), [tee, , nacht] = MAHL, t = (id) => `verpflegung.mahl|${id}`, k = V.kommt ? summe(V.kommt) : 0;
    return plan({ von: 1630, bis: 2410, bahnen: [
      { name: 'Mahlzeiten', balken: [...teile({ ...tee, tun: t('tee') }, [`Getränke, ${bedarf(tee)}`, 'Getränke', 'Tee']), ...teile({ ...a, tun: t('abend') }, ['Abendessen', 'Abend'], [`${aus()} von ${bedarf(a)} ausgegeben`, `${aus()} von ${bedarf(a)}`]), ...teile({ ...nacht, tun: t('nacht') }, '', [`Nachtverpflegung, ${bedarf(nacht)}`, `Nacht, ${bedarf(nacht)}`, 'Nacht'])] },
      ...['gs', 'th'].map((x) => { const s = STELLE[x]; return { name: verweis(s.kurz, `gehe|verpflegung:st-${x}`), balken: teile({ von: s.von, bis: s.bis, tun: `gehe|verpflegung:st-${x}` }, [`${aus(null, x)} ausgegeben`, aus(null, x)], [`${uebrigAlle(x)} bereit${x === 'gs' && k ? `, ${k} kommen 1945` : ''}`, `${uebrigAlle(x)} bereit`, uebrigAlle(x)]) }; }),
    ] });
  };
  const morgen = () => `<section class="gruppe"><header><h3>Morgen, 24.12.</h3></header>${V.morgen.length ? `<ul>${V.morgen.map((x) => zeile({ links: `<b>${uhr(x.von)}</b>`, titel: esc(x.name), dazu: `bis ${uhr(x.bis)}`, rechts: `${x.n} Portionen` })).join('')}</ul>` : zustand('leer', 'Noch keine Mahlzeit geplant', taste('Frühstück planen', 'gehe|verpflegung:plan', { netz: true }))}</section>`;
  const verlaufAus = (bei) => `<ul>${AUS.map((a, i) => [a, i]).filter(([a]) => a.bei === bei).reverse().map(([a, i]) => { const f = `verpflegung.gegen|${i}`, t = `${a.n > 0 ? '' : '−'}${Math.abs(a.n)}`; return S.frage === f ? `<li style="padding:8px 0">${taste('Zurücknehmen', f, { frage: `${port(a.n)} an ${emp(a.an).name} gegenbuchen?`, ja: `${a.n} gegenbuchen` })}</li>` : zeile({ links: `<b class="t3" style="display:inline-block;min-width:1.8em">${t}</b>`, titel: esc(emp(a.an).name), dazu: `${uhr(a.zeit)}${a.gegen ? ', gegengebucht' : a.zurueck ? ', zurückgenommen' : a.veg || a.os ? `, davon ${nenne({ veg: a.veg, os: a.os })}` : ''}`, taste: a.vor ? stand('fehlt', 'vorgemerkt') : a.gegen || a.zurueck ? '' : taste('Zurücknehmen', f, { frage: ' ', still: true }) }); }).join('')}</ul>`;
  seite('verpflegung', {
    bereich: 'Kräfte', name: 'Verpflegung', form: 'Plan', heute: 'verpflegung', mehr: [['Zählfläche der Ausgabe öffnen', 'gehe|ausgabe'], ['Mahlzeit planen', 'gehe|verpflegung:plan'], ['Verpflegungsplan drucken', 'gehe|druck']],
    haupt: () => { const d = dran(); return schmal() && d?.tat ? d.tat : ['Abendessen ausgeben', `gehe|verpflegung:${(EMPF.find(rest) || EMPF[0]).id}`, { vormerk: 'Ausgabe vormerken' }]; },
    inhalt() {
      abgleich(); const d = dran(), m = MAHL.find((x) => x.id === V.mahl), n = d ? naechst({ ton: d.ton, satz: esc(d.satz), dazu: esc(d.dazu), tasten: schmal() ? '' : `${d.neben || ''}${d.tat ? taste(d.tat[0], d.tat[1], { haupt: !!d.ton, netz: true }) : ''}` }) : '';
      if (schmal()) return `${n}${stand0(m)}${offenListe()}${kostListe(m)}<section class="gruppe"><header><h3>Ausgabestellen</h3></header><ul>${Object.entries(STELLE).map(([k, s]) => zeile({ titel: esc(s.name), dazu: s.zu ? `geschlossen ${uhr(s.bis)}` : `${aus(null, k)} ausgegeben, ${uebrigAlle(k)} bereit`, tun: `gehe|verpflegung:st-${k}` })).join('')}</ul></section>${morgen()}`;
      return `${n}${tagesplan()}<div class="zwei gleich"><div class="stapel">${stand0(m)}${kostTab(m)}</div><div class="stapel weit">${m.id === 'abend' ? offenListe() : ''}${morgen()}<p class="neben">Geschlossen seit 1850: ${verweis('Sporthalle Nord', 'gehe|verpflegung:st-sn')}</p></div></div>`;
    },
    akte(id) {
      if (id === 'plan') return { titel: 'Mahlzeit planen', neben: 'Donnerstag, 24.12.', inhalt: `${wahl('vp.name', 'Mahlzeit', ['Frühstück', 'Mittagessen', 'Abendessen', 'Nachtverpflegung'], { wert: 'Frühstück' })}<div class="reihe">${feld('vp.von', 'Von', { art: 'zeit', wert: '0700', breit: '6em' })}${feld('vp.bis', 'Bis', { art: 'zeit', wert: '0900', breit: '6em' })}</div>${feld('vp.soll', 'Portionen', { art: 'zahl', wert: 90 + (14 - V.neu), breit: '6em', hilf: `19 Kräfte und ${85 - V.neu} Betreute` })}`, fuss: taste(`${W['vp.name'] || 'Frühstück'} planen`, 'verpflegung.plane', { haupt: true, netz: true }) };
      if (id.startsWith('st-')) { const k = id.slice(3), s = STELLE[k]; if (!s) return null; return { titel: s.name, neben: s.zu ? `geschlossen ${uhr(s.bis)}` : `geöffnet bis ${uhr(s.bis)}`, inhalt: `${s.zu ? '' : zahl(uebrigAlle(k), 'Portionen bereit', { balken: [[aus(null, k), ''], [uebrigAlle(k), 'soll']], max: aus(null, k) + uebrigAlle(k), unten: `<span class="neben">${nenne(Object.fromEntries(Object.keys(KOST).map((x) => [x, uebrig(x, k)])))}</span>` })}${angaben([['Standort', s.ort, `${id}.ort`], ['Leitung', s.leitet, `${id}.leitet`], !s.zu && ['Geöffnet bis', uhr(s.bis), `${id}.bis`, { art: 'zeit' }], k === 'gs' && ['Tablet', 'gekoppelt, zuletzt 1847']])}${s.zu ? '' : `<section class="gruppe"><header><h3>Ausgaben</h3></header>${verlaufAus(k)}</section>`}`, fuss: k === 'gs' ? taste('Zählfläche öffnen', 'gehe|ausgabe') : '' }; }
      const x = EMPF.find((y) => y.id === id); if (!x) return null; const bei = W['vp.bei'] || x.bei;
      return { z: EINHEITEN.some((u) => u.id === id) ? e(id).z : '', titel: x.name, neben: rest(x) ? `${an(id)} von ${x.soll} versorgt` : 'Alle versorgt', inhalt: `${feld('vp.n', 'Portionen', { art: 'zahl', wert: rest(x) || '', breit: '6em' })}<div class="zwei gleich" style="gap:var(--b);grid-template-columns:repeat(2,minmax(0,1fr))">${feld('vp.veg', 'davon vegetarisch', { art: 'zahl' })}${feld('vp.os', 'ohne Schwein', { art: 'zahl' })}</div>${wahl('vp.bei', 'Ausgabestelle', [['gs', STELLE.gs.kurz], ['th', STELLE.th.kurz]], { wert: x.bei })}<p class="neben">${uebrigAlle(bei)} bereit: ${nenne(Object.fromEntries(Object.keys(KOST).map((k) => [k, uebrig(k, bei)])))}</p>`, fuss: taste(S.netz ? 'Ausgabe eintragen' : 'Ausgabe vormerken', `verpflegung.gibaus|${id}`, { haupt: true }) };
    },
  });

  /* ---------- Ausgabe, Form Zählfläche am gekoppelten Tablet ---------- */
  const RUHE = 3000, Z = { n: 0, veg: 0, os: 0, an: 'gs', seit: 0, t: null };
  const buchen = () => { clearTimeout(Z.t); if (!Z.n) return; AUS.push({ zeit: S.jetzt, bei: 'gs', an: Z.an, n: Z.n, veg: Z.veg, os: Z.os, vor: !S.netz, neu: true }); AUS.forEach((a, i) => { a.neu = i === AUS.length - 1; }); Object.assign(Z, { n: 0, veg: 0, os: 0 }); };
  const laeuft = () => { clearTimeout(Z.t); Z.seit = Date.now(); if (Z.n) Z.t = setTimeout(() => { buchen(); if (S.seite === 'ausgabe') male(); }, RUHE); };
  Object.assign(TUN, {
    'ausgabe.plus': (d) => { Z.n = Math.max(0, Z.n + +d); while (Z.veg + Z.os > Z.n) Z[Z.veg ? 'veg' : 'os']--; navigator.vibrate?.(20); laeuft(); },
    'ausgabe.kost': (k) => { Z.n++; Z[k]++; laeuft(); },
    'ausgabe.an': (id) => { buchen(); Z.an = id; }, 'ausgabe.jetzt': () => { buchen(); return '.zaehl-plus'; },
    'ausgabe.weg': (i) => { AUS.splice(+i, 1); }, 'ausgabe.gegen': (i) => { gegen0(+i); },
    'ausgabe.fehlt': () => { const k = W['aus.k'], n = +(W['aus.n'] ?? 5); if (!k) return '[data-wahl="aus.k"]'; if (!n) return; V.meldung = { k, n, zeit: S.jetzt }; leere('aus.k', 'aus.n'); S.akte = null; buche('Fehlmenge gemeldet', ['Meldung', 'Ausgabe Gesamtschule an Einsatzleitung', `Es fehlen ${port(n)} ${KOST[k]}.`], () => { V.meldung = null; }); },
  });
  const zuletzt0 = () => { const l = AUS.map((a, i) => [a, i]).filter(([a]) => a.bei === 'gs').slice(schmal() ? -1 : -2).reverse(); return l.map(([a, i]) => { const f = `ausgabe.gegen|${i}`; if (S.frage === f) return `<li style="padding:8px 0">${taste('Zurücknehmen', f, { frage: `${port(a.n)} an ${emp(a.an).name} gegenbuchen?`, ja: `${a.n} gegenbuchen` })}</li>`; return zeile({ neu: a.neu && Date.now() - Z.seit < 6000, links: `<b class="t4" style="display:inline-block;min-width:1.9em">${a.n < 0 ? '−' : ''}${Math.abs(a.n)}</b>`, titel: esc(emp(a.an).name), dazu: `${uhr(a.zeit)}${a.gegen ? ', gegengebucht' : a.zurueck ? ', zurückgenommen' : a.vor ? ', vorgemerkt' : ''}`, taste: a.gegen || a.zurueck ? '' : a.vor ? taste('Verwerfen', `ausgabe.weg|${i}`, { still: true }) : taste('Zurücknehmen', f, { frage: ' ', netz: true }) }); }).join(''); };
  seite('ausgabe', {
    bereich: 'Kräfte', name: 'Ausgabe', titel: 'Ausgabe', form: 'Zählfläche', heute: 'ausgabe', rahmen: 'geraet', stelle: 'Ausgabe Gesamtschule', geraet: 'tablet', linie: 'keine', schreib: false, ganz: true,
    inhalt() {
      abgleich(); const x = emp(Z.an), offen = Math.max(0, rest(x) - (Z.an === 'ohne' ? 0 : Z.n)), vm = AUS.filter((a) => a.vor && a.bei === 'gs').reduce((s, a) => s + a.n, 0), ueb = uebrigAlle('gs'), eng = S.akte || schmal(), k3 = 'display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--a)', gr = (w, t, o = {}) => taste(w, t, o).replace('class="taste', 'style="font-size:var(--t3);width:100%" class="taste');
      const links = `<div class="stapel" style="overflow:auto;min-height:0;scrollbar-width:thin;padding-right:6px">
        <section class="stapel dicht"><div class="titelz"><h3>Abendessen bis 2030</h3>${vm ? stand('gelb', `${vm} vorgemerkt`, true) : ''}</div><p><b class="t4">${aus(null, 'gs')}</b> ausgegeben, <b class="${ueb ? '' : 'gelbtext'}">${ueb} bereit</b></p><div class="spurb" aria-hidden="true"><i style="width:${(aus(null, 'gs') / Math.max(1, aus(null, 'gs') + ueb)) * 100}%"></i></div></section>
        <div class="feldg"><span class="et">Für wen</span><div class="wahl" role="group" aria-label="Für wen" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr))">${[...EMPF.filter((q) => q.id === 'gs' || q.id === Z.an || rest(q)).slice(0, schmal() ? 3 : 5), OHNE].map((q) => `<button type="button" data-t="ausgabe.an|${q.id}" aria-pressed="${q.id === Z.an}" style="display:flex;justify-content:space-between;align-items:center;gap:.5em;text-align:left"><span>${esc(q.name.replace(' Gesamtschule', '').replace(' Musterstadt', '').replace(' Mühlbach', '').replace('hundegruppe', schmal() ? 'hunde' : 'hundegruppe'))}</span>${q.soll ? `<b class="t3">${rest(q)}</b>` : ''}</button>`).join('')}</div></div>
        ${schmal() && Z.n ? '' : `<section class="gruppe"><header style="position:static"><h3>Zuletzt</h3>${schmal() ? verweis('Fehlmenge melden', 'gehe|ausgabe:fehlt') : ''}</header><ul>${zuletzt0()}</ul></section>`}</div>`;
      const rechts = `<div style="display:grid;grid-template-rows:minmax(0,1fr) auto auto ${schmal() ? 'calc(var(--ziel)*2.8)' : 'minmax(calc(var(--ziel)*1.6),1fr)'};gap:${schmal() ? '8px' : 'var(--a)'};min-height:0">
        <div style="display:grid;grid-template-columns:auto minmax(0,1fr)${schmal() ? '' : ' auto'};gap:4px calc(var(--b)*1.4);align-items:center;align-content:center"><b style="font-size:calc(var(--b)*${schmal() ? 5 : 7});line-height:.9;min-width:1.15em" aria-live="polite">${Z.n}</b><div class="stapel dicht"><p class="t3 fett">für ${esc(x.name)}</p><p class="neben">${Z.veg || Z.os ? `davon ${nenne({ veg: Z.veg, os: Z.os })}` : offen ? `${offen} noch offen` : Z.an === 'ohne' ? '' : 'alle versorgt'}</p>${Z.n ? `<div class="spurb" style="height:8px"><style>@keyframes ausgabe-ab{to{width:0}}</style><i style="width:100%;animation:ausgabe-ab ${RUHE}ms linear ${Z.seit - Date.now()}ms forwards"></i></div>` : ''}</div>${Z.n ? taste(S.netz ? 'Jetzt buchen' : 'Vormerken', 'ausgabe.jetzt') : S.akte || schmal() ? '' : taste('Fehlmenge melden', 'gehe|ausgabe:fehlt')}</div>
        <div style="${k3}">${taste('+ 1 vegetarisch', 'ausgabe.kost|veg')}${taste('+ 1 ohne Schwein', 'ausgabe.kost|os')}${offen ? gr(`alle ${offen + Z.n}`, `ausgabe.plus|${offen}`) : gr('+ 20', 'ausgabe.plus|20')}</div>
        <div style="${k3}">${gr('− 1', 'ausgabe.plus|-1')}${gr('+ 5', 'ausgabe.plus|5')}${gr('+ 10', 'ausgabe.plus|10')}</div>
        ${taste('+ 1', 'ausgabe.plus|1', { haupt: true }).replace('class="taste', 'style="font-size:calc(var(--b)*4.5);width:100%;height:100%" class="zaehl-plus taste')}</div>`;
      return `<div style="display:grid;grid-template-columns:${eng ? 'minmax(0,1fr)' : 'minmax(0,1fr) minmax(0,1.3fr)'};gap:calc(var(--b)*1.8);padding:calc(var(--b)*.9) calc(var(--b)*1.2);min-height:0;contain:size${schmal() ? ';grid-template-rows:auto minmax(0,1fr);row-gap:8px;padding-top:0' : ''}">${eng && !schmal() ? '' : links}${rechts}</div>`;
    },
    akte: (id) => (id === 'fehlt' ? { titel: 'Fehlmenge melden', neben: 'an die Einsatzleitung', inhalt: `${wahl('aus.k', 'Kost', Object.entries(KOST))}<div class="feldg"><span class="et">Portionen</span>${zaehler('aus.n', 'fehlen', { wert: 5 })}</div>`, fuss: taste(S.netz ? 'Fehlmenge melden' : 'Fehlmenge vormerken', 'ausgabe.fehlt', { haupt: true }) } : null),
  });
})();
