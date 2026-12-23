// Hilfsstellen, Hilfsstelle, Evakuierung, Betreuung und das Gerät am Meldekopf der Sporthalle Nord.
(() => {
  /* ---------- Hilfsstellen, Form Tafel mit Karte ---------- */
  const STELLE = [
    { id: 'turnhalle', name: 'UHS Turnhalle', art: 'Behandlungsplatz', ort: 'Turnhalle an der Schulstraße', st: 'in Betrieb', seit: 1610, x: 24, y: 34, z: 'uhs' },
    { id: 'markt', name: 'Ablage Marktplatz', art: 'Patientenablage', ort: 'Marktplatz, vor dem Rathaus', st: 'in Betrieb', seit: 1640, x: 50, y: 59, z: 'uhs', plaetze: 2, wer: 'Rettungsstaffel, RTW 83-1' },
    { id: 'nord', name: 'UHS Sporthalle Nord', art: 'Unfallhilfsstelle', ort: 'Sporthalle Nord, Geräteraum', st: 'geplant', x: 76, y: 28, z: 'uhs', plaetze: 3, wer: '' },
    { id: 'muehl', name: 'Ablage Mühlbachweg', art: 'Patientenablage', ort: 'Wendeplatz Mühlbachweg', st: 'aufgelöst', seit: 1726, x: 70, y: 82, z: 'uhs', plaetze: 2, wer: '' },
  ];
  const s1 = (id) => STELLE.find((x) => x.id === id), hs = (id) => (id === 'turnhalle' ? 'gehe|hilfsstelle' : `gehe|hilfsstellen:${id}`);
  const ORTE = { 'Feuerwache Süd': [22, 84], 'Gesamtschule': [33, 80], 'Rathaus': [52, 52] };
  Object.assign(TUN, {
    'hilfsstellen.neu': () => {
      const name = (W['hs.name'] || '').trim(), ort = W['hs.ort']; if (!name) return '[id="hs.name"]'; if (!ort) return '[data-wahl="hs.ort"]';
      const x = { id: `n${STELLE.length}`, name, ort, art: W['hs.art'] || 'Patientenablage', plaetze: +(W['hs.pl'] || 0), wer: W['hs.wer'] || '', st: 'in Betrieb', seit: S.jetzt, x: ORTE[ort][0], y: ORTE[ort][1], z: 'uhs', neu: true };
      STELLE.push(x); const alt = Object.fromEntries(Object.entries(W).filter(([k]) => k.startsWith('hs.'))); Object.keys(alt).forEach((k) => delete W[k]); S.akte = x.id;
      buche(`${name} ist eröffnet`, ['Anordnung', `Einsatzleitung an ${x.wer || 'alle'}`, `${name} eröffnet, ${ort}, ${x.plaetze} Plätze.`], () => { STELLE.splice(STELLE.indexOf(x), 1); Object.assign(W, alt); S.akte = 'neu'; }); return '.platz h3';
    },
    'hilfsstellen.auf': (id) => { const x = s1(id), alt = [x.st, x.seit]; x.st = 'in Betrieb'; x.seit = S.jetzt; buche(`${x.name} ist in Betrieb`, ['Anordnung', 'Einsatzleitung', `${x.name} in Betrieb, ${x.plaetze} Plätze.`], () => { [x.st, x.seit] = alt; }); },
    'hilfsstellen.zu': (id) => { const x = s1(id), alt = [x.st, x.seit]; x.st = 'aufgelöst'; x.seit = S.jetzt; buche(`${x.name} ist aufgelöst`, ['Anordnung', 'Einsatzleitung', `${x.name} aufgelöst.`], () => { [x.st, x.seit] = alt; }); },
  });
  const maß = (n, von) => `<div class="stapel dicht"><span><b class="t4">${n}</b> von ${von} Plätzen frei</span><div class="spurb" aria-hidden="true"><i style="width:${((von - n) / von) * 100}%"></i></div></div>`;
  const stelle = (x) => {
    if (x.id === 'turnhalle') {
      const w = wartend(), lang = w.length ? Math.min(...w.map((q) => q.zeit)) : null, sk1 = w.some((q) => q.sk === 1), warn = w.length ? stand(sk1 ? 'rot' : 'gelb', frei() ? 'Warten trotz freier Plätze' : 'Kein Platz frei') : '';
      return `<section class="block" data-t="gehe|hilfsstelle" style="padding:calc(var(--b)*1.2);gap:var(--b)"><div class="kopf">${zeichen('uhs')}<div><h3>${verweis('', 'gehe|hilfsstelle', x.name)}</h3><span class="neben">${x.ort}, seit ${uhr(x.seit)}</span></div><b>${schmal() ? '' : warn}</b></div>${schmal() && warn ? `<div>${warn}</div>` : ''}
      <div style="display:grid;grid-template-columns:repeat(${schmal() ? 1 : 2},minmax(0,1fr));gap:var(--b) calc(var(--b)*2);align-items:end"><div class="stapel dicht"><span><b class="t5">${w.length}</b> <span class="t3">${w.length ? 'warten' : 'wartet niemand'}</span></span><span class="neben">${lang ? `am längsten seit ${vor(lang)}` : `${inUhs().length} auf Plätzen`}</span></div>${maß(frei(), PLAETZE)}</div>
      ${inUhs().length ? sichtband(inUhs()) : ''}</section>`;
    }
    const g = x.st === 'geplant';
    return block({ kommt: g, neu: x.neu, links: zeichen(x.z), titel: esc(x.name), rechts: g ? 'geplant' : 'niemand wartet', tun: hs(x.id), ist: S.akte === x.id, unten: `<div style="display:grid;grid-template-columns:repeat(${schmal() ? 1 : 2},minmax(0,1fr));gap:calc(var(--b)*.6) calc(var(--b)*2);align-items:center"><p class="neben">${esc(x.ort)}${x.wer ? `<br>${esc(x.wer)}` : ''}</p>${g ? `<div class="reihe" style="justify-content:space-between"><span>${x.plaetze} Plätze vorgesehen</span>${taste('In Betrieb nehmen', `hilfsstellen.auf|${x.id}`)}</div>` : maß(x.plaetze, x.plaetze || 1)}</div>` });
  };
  seite('hilfsstellen', {
    bereich: 'Betroffene', name: 'Hilfsstellen', form: 'Tafel', heute: 'hilfsstellen', haupt: () => ['Hilfsstelle eröffnen', 'gehe|hilfsstellen:neu'], mehr: [['Aufgelöste zeigen', 'gehe|hilfsstellen:muehl'], ['Drucken oder als PDF', 'gehe|druck']],
    inhalt() {
      const l = STELLE.filter((x) => x.st !== 'aufgelöst'), weg = STELLE.filter((x) => x.st === 'aufgelöst');
      return `<div class="zwei"><div class="stapel">${l.map(stelle).join('')}<p class="neben">Aufgelöst: ${weg.map((x) => `${verweis(x.name, hs(x.id))}, ${uhr(x.seit)}`).join('; ')}</p></div>
      ${karte({ hoehe: schmal() ? '300px' : 'min(560px,60cqh)', orte: l.map((x) => ({ x: x.x, y: x.y, z: x.z, wort: x.name, tun: hs(x.id), ist: S.akte === x.id, stand: x.id === 'turnhalle' && wartend().length ? stand(wartend()[0].sk === 1 ? 'rot' : 'gelb', `${wartend().length} warten`) : '' })) })}</div>`;
    },
    akte(id) {
      if (id === 'neu') { W['hs.pl'] ??= 4; return { z: 'uhs', titel: 'Hilfsstelle eröffnen', neben: `ab ${uhr(S.jetzt)}`, inhalt: `${feld('hs.name', 'Bezeichnung', { vorschlag: ['UHS Feuerwache', 'Ablage Rathaus'] })}${wahl('hs.ort', 'Standort', Object.keys(ORTE))}${wahl('hs.art', 'Art', ['Patientenablage', 'Unfallhilfsstelle', 'Behandlungsplatz'], { wert: 'Patientenablage' })}<div class="feldg"><span class="et">Plätze gleich anlegen</span>${zaehler('hs.pl', 'Plätze')}</div>${klapp('hs.wer', 'Einheit vor Ort', EINHEITEN.filter((u) => u.ea === 'Sanitätsdienst').map((u) => u.name))}`, fuss: taste('Hilfsstelle eröffnen', 'hilfsstellen.neu', { haupt: true, netz: true }) }; }
      const x = s1(id); if (!x) return null; const auf = x.st === 'in Betrieb';
      return { z: x.z, titel: x.name, neben: `${x.art}, ${x.st}${x.seit ? ` seit ${uhr(x.seit)}` : ''}`, inhalt: `${auf ? maß(x.plaetze, x.plaetze || 1) : ''}${angaben([['Standort', esc(x.ort), `${id}.ort`], ['Plätze', x.plaetze, `${id}.pl`, { art: 'zahl' }], ['Einheit', esc(x.wer), `${id}.wer`], ['Notiz', x.id === 'nord' ? 'Eröffnen, sobald die Betreuungsgruppe Kreis da ist (1945)' : '', `${id}.no`]])}<section class="gruppe"><header><h3>Verlauf</h3></header>${verlauf([x.st === 'aufgelöst' && [x.seit, 'Aufgelöst, niemand mehr vor Ort'], auf && [x.seit, 'In Betrieb genommen'], x.id === 'muehl' && [1658, 'In Betrieb genommen'], x.id === 'nord' && [1853, 'Geplant']].filter(Boolean))}</section>`,
        fuss: auf ? taste('Stelle auflösen', `hilfsstellen.zu|${id}`, { frage: `${x.name} nimmt danach niemanden mehr auf.`, ja: 'Stelle auflösen' }) : taste(x.st === 'geplant' ? 'In Betrieb nehmen' : 'Wieder öffnen', `hilfsstellen.auf|${id}`, { haupt: true }) };
    },
  });

  /* ---------- UHS Turnhalle, Form Tafel. Person antippen, Platz antippen ---------- */
  const PL = { 1: 'Behandlung, Monitor', 2: 'Behandlung, Sauerstoff', 3: 'Behandlung', 4: 'Trage', 5: 'Trage' };
  const liegt = (n) => inUhs().find((x) => x.platz === n), platzname = (x) => (x.platz ? `Platz ${x.platz}` : 'Wartebereich');
  p('R-005').bereit = p('R-002').bereit = 1848;
  p('R-005').per = 'KTW'; p('R-002').per = 'RTW';
  const ZIEL = ['Krankenhaus Musterstadt', 'Kreisklinikum'];
  const faehrt = (k) => PERSONEN.find((x) => x.tr && x.tr.fz === k && x.tr.st < 2);
  const WAGEN = [['83-1', 'am Marktplatz'], ['85-1', 'frei auf Wache'], ['83-2', 'mit Patientin seit 1828'], ['85-2', 'Ausfall']];
  Object.assign(TUN, {
    'hilfsstelle.neu': () => { gehe('erfassen'); W['n.ort'] = 'UHS Turnhalle'; },
    'hilfsstelle.legen': (wo) => { const x = p(S.akte), n = +wo || null, alt = x.platz; delete W['uhs.platz']; if (alt === n) return; x.platz = n; buche(n ? `${x.id} liegt auf Platz ${n}` : `${x.id} ist zurück im Wartebereich`, ['Meldung', 'Einsatzleitung an Sanitätsgruppe UHS', `${x.id} ${n ? `auf Platz ${n} der` : 'zurück in den Wartebereich der'} UHS Turnhalle.`], () => { x.platz = alt; }); },
    'hilfsstelle.transport': (id) => { const x = p(id), k = W[`tr.fz.${id}`], ziel = W[`tr.ziel.${id}`] || ZIEL[0]; if (!k) { S.akte = id; return `[data-wahl="tr.fz.${id}"]`; } const alt = FZ[k][1]; x.tr = { fz: k, ziel, zeit: S.jetzt, st: 0 }; FZ[k][1] = 3; buche(`${FZ[k][0]} ${k} holt ${id}`, ['Anordnung', `Einsatzleitung an ${k === '85-1' ? 'Sanitätsgruppe UHS' : 'Rettungsstaffel'}`, `${id} mit ${FZ[k][0]} ${k} ins ${ziel}, Abholung UHS Turnhalle, ${platzname(x)}.`], () => { FZ[k][1] = alt; x.tr = null; }); return '.platz h3'; },
    'hilfsstelle.ab': (id) => { const x = p(id), alt = [x.platz, x.ort, FZ[x.tr.fz][1]]; x.tr.st = 1; x.tr.ab = S.jetzt; x.platz = 'weg'; /* nicht null: sonst hält alarme() im Rahmen R-009 weiter für wartend */ x.ort = 'Krankenhaus'; FZ[x.tr.fz][1] = 7; buche(`${id} ist abgefahren`, ['Meldung', 'Sanitätsgruppe UHS an Einsatzleitung', `${id} mit ${FZ[x.tr.fz][0]} ${x.tr.fz} abgefahren, Ziel ${x.tr.ziel}.`], () => { [x.platz, x.ort, FZ[x.tr.fz][1]] = alt; x.tr.st = 0; }); },
    'hilfsstelle.da': (id) => { const x = p(id), alt = FZ[x.tr.fz][1]; x.tr.st = 2; FZ[x.tr.fz][1] = 1; buche(`${id} ist übergeben`, ['Meldung', 'Rettungsstaffel an Einsatzleitung', `${id} im ${x.tr.ziel} übergeben, ${FZ[x.tr.fz][0]} ${x.tr.fz} wieder frei.`], () => { x.tr.st = 1; FZ[x.tr.fz][1] = alt; }); },
  });
  const nenn = (x) => `${kennung(x.id)} ${esc(x.name)}`, wahlfrei = () => { const x = p(S.akte); return x && x.ort === 'UHS Turnhalle' && !x.platz ? x : null; };
  const holt = (x) => (x.tr ? `${FZ[x.tr.fz][0]} ${x.tr.fz} kommt` : x.bereit ? 'transportbereit' : '');
  const tafelUhs = () => {
    const w = wartend(), [erst, ...rest] = w, wer = wahlfrei(), tr = PERSONEN.filter((x) => x.tr && x.tr.st < 2), fertig = PERSONEN.filter((x) => x.tr && x.tr.st === 2), bereit = inUhs().filter((x) => x.bereit && !x.tr);
    const lang = w.length ? Math.min(...w.map((x) => x.zeit)) : null, breit = !schmal() && !S.akte;
    const reihe = (l) => l.map(([a, b]) => `<li style="display:flex;justify-content:space-between;align-items:center;gap:0 .8em;flex-wrap:wrap;border-top:1px solid var(--fuge);padding:3px 0">${a}<span class="neben">${b}</span></li>`).join('');
    return tafel([
      { titel: `${w.length} warten`, summe: lang ? `längste ${vor(lang)}` : '', inhalt: erst ? `${naechst({ ton: erst.sk === 1 ? 'rot' : 'gelb', satz: `${sk(erst.sk)} ${verweis('', `gehe|hilfsstelle:${erst.id}`, nenn(erst))}`, dazu: `${esc(erst.befund)}. Wartet seit ${vor(erst.zeit)}` }).replace('</section>', `<div style="grid-column:1/-1">${taste(`${erst.id} Platz geben`, `platzgeben|${erst.id}`, { haupt: true, netz: true, sperr: !frei() && 'kein Platz frei' })}</div></section>`)}<ul>${rest.map((x) => zeile({ links: sk(x.sk), titel: nenn(x), dazu: S.akte && !schmal() ? holt(x) : `${esc(x.befund)}${holt(x) ? `, <b>${holt(x)}</b>` : ''}`, rechts: S.akte && beruehrt() ? '' : `<span>${vor(x.zeit)}</span>`, tun: `gehe|hilfsstelle:${x.id}`, ist: S.akte === x.id })).join('')}</ul>` : zustand('leer', 'Niemand wartet') },
      { titel: 'Auf Platz', summe: `${frei()} von ${PLAETZE} frei`, inhalt: [1, 2, 3, 4, 5].map((n) => { const x = liegt(n), nr = `<b class="t4" style="min-width:1em;display:inline-block">${n}</b>`; return x ? block({ links: nr, titel: `${sk(x.sk)} ${nenn(x)}`, tun: `gehe|hilfsstelle:${x.id}`, ist: S.akte === x.id, dazu: esc(x.befund), unten: `<div>${x.tr ? `<b>${holt(x)}</b>` : taste('Transport anordnen', `hilfsstelle.transport|${x.id}`)}</div>` }) : wer ? block({ links: nr, titel: PL[n], [beruehrt() ? 'unten' : 'rechts']: `<div>${taste(`${wer.id} hierher`, `hilfsstelle.legen|${n}`, { netz: true })}</div>` }).replace('class="block', 'class="block ziel') : `<div style="display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:calc(var(--b)*.6);align-items:center;border:2px dashed var(--rand);padding:calc(var(--b)*.5) calc(var(--b)*.7)">${nr}<span>${PL[n]}</span><span class="neben">frei</span></div>`; }).join('') + `<section style="margin-top:calc(var(--b)*.6)"><h4 style="padding-bottom:6px">Vor Ort</h4><ul>${reihe([[`<span class="wort" style="min-height:1.9em">${zeichen('sangr')}${verweis('Sanitätsgruppe UHS', 'gehe|kraefte:uhsg')}</span>`, e('uhsg').st], [fz('64-1'), 'Notstrom läuft']])}</ul></section>` },
      { titel: 'Zum Transport', summe: tr.length ? `${tr.length} angeordnet` : `${bereit.length} bereit`, inhalt: `${tr.map((x) => block({ links: sk(x.sk), titel: `${kennung(x.id)} mit ${FZ[x.tr.fz][0]} ${kennung(x.tr.fz)}`, tun: `gehe|hilfsstelle:${x.id}`, ist: S.akte === x.id, dazu: x.tr.ziel, unten: `${spur(['angeordnet', 'unterwegs', 'übergeben'], x.tr.st)}<div>${x.tr.st ? taste('Übergabe eintragen', `hilfsstelle.da|${x.id}`) : taste('Abfahrt eintragen', `hilfsstelle.ab|${x.id}`)}</div>` })).join('')}
      ${bereit.map((x) => block({ kommt: true, links: sk(x.sk), titel: kennung(x.id), rechts: platzname(x), dazu: `Bereit seit ${uhr(x.bereit)}, braucht ${x.per}`, unten: `<div>${taste('Transport anordnen', `hilfsstelle.transport|${x.id}`)}</div>` })).join('')}
      ${fertig.length ? `<p class="neben">Übergeben: ${fertig.map((x) => x.id).join(', ')}</p>` : ''}
      <section class="gruppe" style="margin-top:calc(var(--b)*.6)"><h4 style="padding-bottom:6px">Fahrzeuge</h4><ul>${reihe(WAGEN.map(([k, wo]) => [fz(k), faehrt(k) ? `holt ${faehrt(k).id}` : FZ[k][1] === 1 ? 'frei' : wo]))}</ul></section>` },
    ]).replace('class="tafel"', `class="tafel"${breit ? ' style="grid-auto-flow:row;grid-template-columns:minmax(0,1.25fr) minmax(0,1.1fr) minmax(0,1fr)"' : ''}`);
  };
  const chip = (x) => `<button type="button" class="sk sk${x.sk}" data-t="gehe|hilfsstelle:${x.id}" aria-label="${x.id}, ${SKWORT[x.sk]}" style="cursor:pointer;min-width:max(var(--ziel),4.6em);height:var(--ziel);border-radius:7px${S.akte === x.id ? ';outline:4px solid var(--text);outline-offset:2px' : ''}">${x.id}</button>`;
  /* Lageplan: Räume der Turnhalle als Raster, Wände als Rahmen, Türen als Lücken */
  const lageplan = () => {
    const wand = '3px solid var(--rand)', wer = wahlfrei(), eng = schmal();
    const raum = (feld, titel, inhalt, tuer = '', st = '') => `<section style="grid-area:${feld};border:${wand};margin:-1.5px;padding:calc(var(--b)*.8);display:grid;gap:calc(var(--b)*.6);align-content:start;position:relative;${st}"><h4>${titel}</h4>${inhalt}${tuer ? `<i aria-hidden="true" style="position:absolute;background:var(--raum);${tuer}"></i>` : ''}</section>`;
    const bett = (n) => { const x = liegt(n); return `<div style="display:grid;gap:6px;align-content:center;justify-items:center;text-align:center;min-height:calc(var(--b)*${beruehrt() ? 8.2 : 11.5});padding:calc(var(--b)*.5);${x ? 'background:var(--hoch)' : `border:2px dashed var(${wer ? '--text' : '--rand'})`}"><span><b class="t3">${n}</b> <span class="neben">${PL[n].split(', ').pop()}</span></span>${x ? `${chip(x)}<span class="t1">${holt(x) || 'in Behandlung'}</span>` : wer ? taste(`${wer.id} hierher`, `hilfsstelle.legen|${n}`, { netz: true }) : '<span class="neben">frei</span>'}</div>`; };
    const betten = (l) => `<div style="display:grid;grid-template-columns:repeat(${eng ? Math.min(2, l.length) : l.length},minmax(0,1fr));gap:calc(var(--b)*.7)">${l.map(bett).join('')}</div>`;
    const w = wartend(), v = 'width:12px;height:56px;', h = 'height:12px;width:56px;';
    return `${w.length ? `<div class="reihe">${wer ? `<b>${wer.id} ausgewählt</b>${taste('Auswahl aufheben', 'platz.zu')}` : `${frei() ? '<span>Person antippen, dann den Platz</span>' : ''}${taste(`${w[0].id} Platz geben`, `platzgeben|${w[0].id}`, { haupt: true, netz: true, sperr: !frei() && 'kein Platz frei' })}`}</div>` : ''}
    <div style="display:grid;border:${wand};${eng ? `grid-template-columns:minmax(0,1fr) minmax(0,1fr);grid-template-areas:'ein sicht' 'wart wart' 'beh beh' 'trag trag' 'ab ab'` : `grid-template-columns:minmax(0,1fr) minmax(0,1.5fr) minmax(0,1fr);grid-template-areas:'ein beh beh' 'sicht beh beh' 'wart trag ab'`}">
    ${raum('ein', 'Eingang', `<span class="neben">Schulstraße</span>`, `${v}left:-8px;top:34%`)}${raum('sicht', 'Sichtung', `<span class="neben">1 Sichtungsplatz</span>`, eng ? `${v}left:-8px;top:30%` : `${h}top:-8px;left:40%`)}
    ${raum('wart', `Wartebereich, ${w.length}`, `<div class="reihe">${w.map(chip).join('') || '<span class="neben">niemand</span>'}</div>`, `${h}top:-8px;left:40%`)}
    ${raum('beh', 'Behandlung', betten([1, 2, 3]), `${eng ? `${h}top:-8px;left:40%` : `${v}left:-8px;bottom:16%`}`)}${raum('trag', 'Tragen', betten([4, 5]), eng ? `${h}top:-8px;left:40%` : `${v}left:-8px;top:40%`)}
    ${raum('ab', 'Abtransport', `${PERSONEN.filter((x) => x.tr && !x.tr.st).map((x) => `<b>${FZ[x.tr.fz][0]} ${x.tr.fz} für ${x.id}</b>`).join('') || '<span class="neben">Zufahrt Hof, frei</span>'}<span class="neben">Stromerzeuger 8 kVA</span>`, `${v}right:-8px;top:34%`)}</div>`;
  };
  const sicht = () => wahl('uhs.sicht', 'Sicht', [['tafel', 'Tafel'], ['plan', 'Lageplan']], { stumm: true, wert: 'tafel' });
  seite('hilfsstelle', {
    bereich: 'Betroffene', unter: 'hilfsstellen', name: 'UHS Turnhalle', form: 'Akte mit Tafel', heute: 'hilfsstelle', schreib: false, haupt: () => ['Patient aufnehmen', 'hilfsstelle.neu', { vormerk: 'Patient vormerken' }], mehr: [['Alle Hilfsstellen', 'gehe|hilfsstellen'], ['Plätze einrichten'], ['Kräfte und Material', 'gehe|material'], ['Belegung drucken', 'gehe|druck']],
    tun: () => (schmal() || (S.akte && !beruehrt()) ? '' : sicht()),
    inhalt: () => `${schmal() ? sicht() : ''}${W['uhs.sicht'] === 'plan' ? lageplan() : tafelUhs()}`,
    akte(id) {
      const x = p(id); if (!x) return null; const da = x.ort === 'UHS Turnhalle', s = S.offen === `sk.${id}`, n = W[`sk.${id}`], k = W[`tr.fz.${id}`], wagen = WAGEN.filter(([q]) => ['83-1', '85-1'].includes(q) && !faehrt(q));
      return { links: sk(x.sk), titel: `${x.id} ${x.name}`, neben: `${esc(x.wer)}, ${da ? (x.platz ? `auf Platz ${x.platz}` : `wartet seit ${vor(x.zeit)}`) : esc(x.ort || 'Verbleib fehlt')}`, inhalt: `<p class="t3">${esc(x.befund) || 'Noch kein Befund'}</p>
      ${da ? wahl('uhs.platz', 'Platz', [...[1, 2, 3, 4, 5].filter((q) => !liegt(q) || q === x.platz).map((q) => [q, `Platz ${q}`]), ...(x.platz ? [['0', 'Wartebereich']] : [])], { wert: x.platz, tun: 'hilfsstelle.legen' }) : ''}
      ${s ? skwahl(`sk.${id}`) : ''}
      ${x.tr ? `<section class="stapel dicht"><h3>Transport</h3><p>${FZ[x.tr.fz][0]} ${kennung(x.tr.fz)}, ${x.tr.ziel}, angeordnet ${uhr(x.tr.zeit)}</p>${spur(['angeordnet', 'unterwegs', 'übergeben'], x.tr.st)}</section>` : da ? `<section class="stapel"><h3>Transport</h3>${x.per ? `<p class="neben">Bereit seit ${uhr(x.bereit)}, braucht ${x.per}</p>` : ''}${wagen.length ? wahl(`tr.fz.${id}`, 'Fahrzeug', wagen.map(([q, wo]) => [q, `${FZ[q][0]} ${q}, ${wo}`])) : zustand('leer', 'Kein Fahrzeug verfügbar', taste('Nachforderung öffnen', 'gehe|nachforderungen:rtw'))}${k ? wahl(`tr.ziel.${id}`, 'Ziel', ZIEL, { wert: ZIEL[0] }) : ''}</section>` : ''}
      <div class="reihe">${s || !da ? '' : taste('Neu sichten', `p.sichten|${id}`)}${taste('Akte öffnen', `gehe|betroffene:${id}`)}</div>`,
        fuss: s ? `${taste(n ? `${id} auf ${SKWORT[n]} sichten` : 'Sichtung wählen', `p.sk|${id}`, { haupt: !!n })}${taste('Abbrechen', 'frage.nein')}` : x.tr ? (x.tr.st === 0 ? taste('Abfahrt eintragen', `hilfsstelle.ab|${id}`, { haupt: true }) : x.tr.st === 1 ? taste('Übergabe eintragen', `hilfsstelle.da|${id}`, { haupt: true }) : '') : !da ? '' : k ? taste(`${FZ[k][0]} ${k} für ${id} anordnen`, `hilfsstelle.transport|${id}`, { haupt: true, netz: true }) : !x.platz ? taste(`${id} Platz geben`, `platzgeben|${id}`, { haupt: true, netz: true, sperr: !frei() && 'kein Platz frei' }) : '' };
    },
  });

  /* ---------- Unterbringung: gemeinsame Zahlen für Betreuung, Evakuierung und Meldekopf ---------- */
  const da = () => HAUS.schule.n + HAUS.nord.n;
  const setze = (h, n, text) => { const alt = { ...h, kurve: [...h.kurve], verlauf: [...h.verlauf] }; h.n = n; h.zeit = S.jetzt; h.kurve = [...h.kurve.filter((q) => q[0] < S.jetzt), [S.jetzt, n]]; h.verlauf = [[S.jetzt, text], ...h.verlauf]; return () => Object.assign(h, alt); };

  /* ---------- Evakuierung, Form Bestand als Straße. Umrandet = geschätzt, gefüllt = gezählt ---------- */
  const FRAGE = { weigert: ['weigert sich', 'Weigert sich', 'rot'], hilfe: ['braucht Hilfe', 'Braucht Hilfe', 'gelb'], zu: ['niemand öffnet', 'Niemand öffnet', ''], neu: ['noch nicht aufgesucht', 'Noch nicht aufgesucht', ''] };
  const OFFEN = { 7: [2, 'weigert', 'Älteres Ehepaar, will bei den Tieren bleiben. Belehrt.', 1842], 19: [1, 'hilfe', 'Bettlägerig, Tragestuhl und zwei Kräfte nötig', 1829], 28: [3, 'hilfe', 'Rollstuhl, Aufzug steht', 1837], 5: [4, 'zu', 'Licht brennt, zweimal geklingelt', 1833], 22: [2, 'zu', 'Kein Fahrzeug vor dem Haus', 1826], 31: [3, 'zu', 'Rollläden unten, Nachbarn unsicher', 1840], 36: [3, 'neu', 'Zufahrt überflutet', null], 38: [3, 'neu', 'Zufahrt überflutet', null], 40: [3, 'neu', 'Zufahrt überflutet', null] };
  const HAEUSER = Array.from({ length: 40 }, (_, i) => { const nr = i + 1, o = OFFEN[nr]; return o ? { nr, n: o[0], st: o[1], was: o[2], zeit: o[3] } : { nr, n: [3, 4, 2, 5, 3, 1, 4][i % 7], st: 'raus', was: nr === 12 ? 'Hier wohnt das vermisste Mädchen, Suche läuft' : nr === 34 ? 'Eine Person aus dem Keller geborgen, 1706' : '', zeit: 1612 + (i % 4) * 100 + (i % 6) * 7 }; });
  for (let d = 96 - HAEUSER.filter((h) => h.st === 'raus').reduce((s, h) => s + h.n, 0), i = 0; d; i++) { const h = HAEUSER.filter((x) => x.st === 'raus')[(i * 5) % 31]; if (h.n + Math.sign(d) > 0) { h.n += Math.sign(d); d -= Math.sign(d); } }
  const haus = (nr) => HAEUSER.find((h) => h.nr === +nr), offene = () => HAEUSER.filter((h) => h.st !== 'raus');
  Object.assign(TUN, {
    'evakuierung.melden': () => { EV.auf = true; delete W['ev.zahl']; return '[id="ev.zahl"]'; }, 'evakuierung.nein': () => { EV.auf = false; },
    'evakuierung.ja': () => { const n = parseInt(W['ev.zahl'], 10); if (!Number.isFinite(n)) return '[id="ev.zahl"]'; const alt = { ...EV, auf: false }; Object.assign(EV, { raus: n, wie: W['ev.wie'] || 'geschätzt', zeit: S.jetzt, auf: false }); buche(`${n} evakuiert gemeldet`, ['Meldung', 'Einsatzleitung', `Mühlbachweg 1 bis 40: ${n} von etwa ${EV.plan} evakuiert, ${EV.wie}, vorher ${alt.raus}.`], () => Object.assign(EV, alt)); },
    'evakuierung.raus': (nr) => { const h = haus(nr), n = +(W[`ev.n.${nr}`] ?? h.n), a1 = { ...h }, a2 = [EV.raus, EV.zeit, EV.plan]; EV.plan += n - h.n; Object.assign(h, { st: 'raus', n, zeit: S.jetzt, gez: true, amt: null }); EV.raus += n; EV.zeit = S.jetzt; buche(`Nr. ${nr} ist leer, ${n} ${n === 1 ? 'Person' : 'Personen'} raus`, ['Meldung', 'Betreuungsgruppe an Einsatzleitung', `Mühlbachweg ${nr} geräumt, ${n} gezählt. Insgesamt ${EV.raus} von etwa ${EV.plan}.`], () => { Object.assign(h, a1); [EV.raus, EV.zeit, EV.plan] = a2; }); },
    'evakuierung.stand': (st) => { const h = haus(S.akte), alt = { ...h }; delete W['ev.st']; if (st === h.st) return; Object.assign(h, { st, zeit: S.jetzt, amt: null }); buche(`Nr. ${h.nr}: ${FRAGE[st][0]}`, ['Meldung', 'Betreuungsgruppe an Einsatzleitung', `Mühlbachweg ${h.nr}: ${FRAGE[st][0]}, etwa ${h.n} Personen.`], () => Object.assign(h, alt)); },
    'evakuierung.amt': (nr) => { const h = haus(nr); h.amt = S.jetzt; buche(`Ordnungsamt fährt Nr. ${nr} an`, ['Anordnung', 'Einsatzleitung an Stadt Musterstadt', `Ordnungsamt zum Mühlbachweg ${nr}: Haushalt weigert sich, Entscheidung vor Ort.`], () => { h.amt = null; }); },
    'evakuierung.trage': (nr) => { const h = haus(nr); h.amt = S.jetzt; buche(`Betreuungsgruppe holt Nr. ${nr}`, ['Anordnung', 'Einsatzleitung an Betreuungsgruppe', `Mühlbachweg ${nr}: ${h.n === 1 ? 'eine Person' : `${h.n} Personen`} mit Tragehilfe abholen.`], () => { h.amt = null; }); },
    'evakuierung.leer': () => { EV.st = 2; buche('Mühlbachweg ist geräumt', ['Lage', 'Einsatzleitung', `Mühlbachweg 1 bis 40 geräumt, ${EV.raus} Personen.`], () => { EV.st = 1; }); },
  });
  const hTat = (h, haupt) => (h.amt ? '' : h.st === 'weigert' ? taste('Ordnungsamt schicken', `evakuierung.amt|${h.nr}`, { haupt }) : h.st === 'hilfe' ? taste('Abholen lassen', `evakuierung.trage|${h.nr}`) : '');
  const hStand = (h) => (h.st === 'raus' ? 'verlassen' : FRAGE[h.st][2] ? stand(FRAGE[h.st][2], FRAGE[h.st][1], !!h.amt) : h.st === 'neu' ? stand('fehlt', 'nicht aufgesucht') : `<span class="neben">${FRAGE[h.st][0]}</span>`);
  const strasse = () => {
    const f = W['ev.frage'], spalten = schmal() ? 'repeat(auto-fill,minmax(var(--ziel),1fr))' : `repeat(${beruehrt() ? 10 : 20},minmax(0,1fr))`;
    const kachel = (h) => { const o = h.st !== 'raus', ton = o && FRAGE[h.st][2], voll = ton && !h.amt, blass = f && h.st !== f; return `<button type="button" data-t="gehe|evakuierung:${h.nr}" aria-label="Mühlbachweg ${h.nr}, ${o ? FRAGE[h.st][0] : 'verlassen'}, ${h.n} Personen" ${S.akte === String(h.nr) ? 'aria-current="true"' : ''} style="cursor:pointer;border:${o ? (h.st === 'neu' ? '2px dashed var(--rand)' : `2px solid var(--${ton || 'text'})`) : '2px solid transparent'};border-radius:7px;min-height:calc(var(--ziel) + 10px);padding:2px;line-height:1.1;display:grid;align-content:center;justify-items:center;gap:3px;background:${voll ? `var(--${ton})` : o ? 'none' : 'var(--blatt)'};color:var(--${voll ? `auf${ton}` : o ? 'text' : 'neben'});${S.akte === String(h.nr) ? 'outline:3px solid var(--text);outline-offset:2px;' : ''}${blass ? 'filter:saturate(.2);opacity:.6' : ''}"><b class="t3">${h.nr}</b><span class="t1" style="display:flex;gap:3px;align-items:center;font-weight:600">${o ? `${ton ? `<span style="width:.7em;display:grid">${FORM[ton]}</span>` : ''}${h.n}${schmal() || (S.akte && !beruehrt()) ? '' : ' Pers.'}` : `<span style="width:1em;display:grid">${IKON.haken}</span>`}</span></button>`; };
    const zeileH = (l) => `<div style="display:grid;grid-template-columns:${spalten};gap:${beruehrt() ? '8px' : '4px'}">${l.map(kachel).join('')}</div>`;
    return `<section class="stapel dicht" aria-label="Häuser im Mühlbachweg">${zeileH(HAEUSER.filter((h) => h.nr % 2))}<div style="background:var(--strasse);padding:2px 12px" class="t1 fett"><span style="color:var(--text)">Mühlbachweg</span></div>${zeileH(HAEUSER.filter((h) => !(h.nr % 2)))}</section>`;
  };
  seite('evakuierung', {
    bereich: 'Betroffene', name: 'Evakuierung', form: 'Bestand als Straße', heute: 'evakuierung', haupt: () => ['Stand melden', 'evakuierung.melden', { vormerk: 'Stand vormerken' }], mehr: [['Gebiet anlegen'], ['Auf der Karte zeigen', 'gehe|lagekarte'], ['Hausliste drucken', 'gehe|druck']],
    inhalt() {
      const o = offene(), f = W['ev.frage'], n = (k) => o.filter((h) => h.st === k), offenP = Math.max(0, EV.plan - EV.raus), fehlt = EV.raus - da() - EV.bekannt;
      const order = Object.keys(FRAGE), l = o.filter((h) => !f || h.st === f).sort((a, b) => !!a.amt - !!b.amt || order.indexOf(a.st) - order.indexOf(b.st) || a.nr - b.nr);
      return `<div class="titelz"><h3>Mühlbachweg 1 bis 40</h3><span>${o.length ? `${beruehrt() ? `<b>${EV.raus} von etwa ${EV.plan} raus</b>, ` : ''}noch etwa ${offenP} Menschen in ${o.length} ${o.length === 1 ? 'Haus' : 'Häusern'}` : 'alle Häuser leer'}</span><span style="margin-left:auto">${spur(['angeordnet 1552', 'läuft seit 1609', EV.st === 2 ? `geräumt ${uhr(S.jetzt)}` : 'geräumt'], EV.st)}</span></div>
      ${strasse()}
      <div class="zwei"><section class="stapel">${fragen('ev', order.map((k) => [k, n(k).length, FRAGE[k][0], n(k).some((h) => !h.amt) ? FRAGE[k][2] : '']))}
      ${l.length ? `<ul>${l.map((h) => zeile({ links: `<b class="t3" style="display:inline-block;min-width:1.6em">${h.nr}</b>`, titel: `${h.n} ${h.n === 1 ? 'Person' : 'Personen'}`, stand: hStand(h), dazu: `${esc(h.was)}${h.amt ? `<br><b>${h.st === 'weigert' ? 'Ordnungsamt' : 'Betreuungsgruppe'} seit ${uhr(h.amt)} dran</b>` : ''}`, rechts: h.zeit ? `<span class="neben">zuletzt ${uhr(h.zeit)}</span>` : '', taste: hTat(h, h.st === 'weigert' && !EV.auf && !schmal()), tun: `gehe|evakuierung:${h.nr}`, ist: S.akte === String(h.nr) })).join('')}</ul>` : o.length ? zustand('leer', 'Kein Haus passt dazu', taste('Alle zeigen', 'alles.zeigen')) : EV.st === 1 ? naechst({ satz: 'Alle 40 Häuser sind leer', tasten: taste('Mühlbachweg geräumt melden', 'evakuierung.leer', { haupt: true }) }) : zustand('leer', `Geräumt um ${uhr(S.jetzt)}`)}</section>
      <section class="stapel" aria-label="Geschätzt gegen gezählt">
      ${zahl(EV.raus, `von etwa ${EV.plan} aus den Häusern`, { neben: `${EV.wie}, ${uhr(EV.zeit)}`, balken: [[EV.raus, EV.wie === 'gezählt' ? '' : 'soll']], max: EV.plan })}
      ${EV.auf ? `<div class="stapel dicht" style="background:var(--blatt);padding:var(--b)"><div class="reihe" style="align-items:end">${feld('ev.zahl', `Evakuiert, bisher ${EV.raus}`, { art: 'zahl', breit: '7em' })}${wahl('ev.wie', 'Art', ['geschätzt', 'gezählt'], { wert: 'geschätzt', stumm: true })}</div><div class="reihe">${taste('Stand melden', 'evakuierung.ja', { haupt: true })}${taste('Abbrechen', 'evakuierung.nein')}</div></div>` : ''}
      ${zahl(da(), 'angekommen', { neben: 'gezählt', balken: [[HAUS.schule.n, ''], [HAUS.nord.n, '']], max: EV.plan, unten: `<span class="neben">${HAUS.schule.n} ${verweis('Gesamtschule', 'gehe|betreuung:schule')}, ${HAUS.nord.n} ${verweis('Sporthalle Nord', 'gehe|betreuung:nord')}</span>` })}
      <dl class="angaben"><dt>Bei Angehörigen, gemeldet</dt><dd>${EV.bekannt}</dd><dt>${fehlt < 0 ? 'Mehr gezählt als geschätzt' : 'Ungeklärt'}</dt><dd>${Math.abs(fehlt)} ${fehlt > 0 ? taste('Abgleichen', 'gehe|vermisste') : ''}</dd></dl></section></div>`;
    },
    akte(id) {
      const h = haus(id); if (!h) return null; const raus = h.st === 'raus'; W[`ev.n.${id}`] ??= h.n;
      return { links: `<b class="t4">${h.nr}</b>`, titel: `Mühlbachweg ${h.nr}`, neben: `${h.n} ${h.n === 1 ? 'Person' : 'Personen'}, ${h.gez ? 'gezählt' : 'geschätzt'}`, inhalt: `${raus ? `<p class="t3">Verlassen${h.zeit ? ` seit ${uhr(h.zeit)}` : ''}</p>${h.was ? `<p>${esc(h.was)}</p>` : ''}` : `<div class="stapel dicht"><div>${hStand(h)}</div><p class="t3">${esc(h.was)}</p>${h.amt ? `<p><b>${h.st === 'weigert' ? 'Ordnungsamt' : 'Betreuungsgruppe'} seit ${uhr(h.amt)} dran</b></p>` : ''}<div>${hTat(h)}</div></div>
      ${wahl('ev.st', 'Stand am Haus', Object.entries(FRAGE).map(([k, q]) => [k, q[1]]), { wert: h.st, tun: 'evakuierung.stand' })}
      <div class="feldg"><span class="et">An der Tür gezählt</span>${zaehler(`ev.n.${id}`, 'Personen raus')}</div>`}
      ${angaben([['Sammelstelle', 'Wendeplatz Mühlbachweg', `h${id}.sam`], ['Notiz', '', `h${id}.no`]])}<section class="gruppe"><header><h3>Verlauf</h3></header>${verlauf([h.zeit && [h.zeit, raus ? 'Haus leer, Zettel an der Tür' : FRAGE[h.st][1]], [1609, 'Lautsprecherdurchsage']].filter(Boolean))}</section>`,
        fuss: raus ? '' : taste(`Nr. ${h.nr} ist leer`, `evakuierung.raus|${h.nr}`, { haupt: true }) };
    },
  });

  /* ---------- Betreuung, Form Bestand mit Verlauf und Meldezeile ---------- */
  const BED = [{ id: 'essen', satz: 'Abendverpflegung', dazu: () => `für ${da()} Menschen, angefordert 1838`, ton: 'gelb', wort: 'ohne Zusage', tat: ['Verpflegung öffnen', 'gehe|verpflegung'] }, { id: 'betten', satz: 'Feldbetten', dazu: () => `${HAUS.schule.betten} aufgebaut, ${Math.max(0, da() - HAUS.schule.betten)} fehlen für die Nacht`, ton: 'gelb', wort: 'offen', tat: ['Betten nachfordern', 'betreuung.betten'] }, { id: 'kraft', satz: 'Betreuungskräfte Sporthalle Nord', dazu: () => 'Betreuungsgruppe Kreis, 9 Kräfte, trifft 1945 ein', ton: 'ruhig', wort: 'zugesagt', tat: null }];
  Object.assign(TUN, {
    'betreuung.betten': () => { const b = BED[1], alt = { ...b }, n = Math.max(0, da() - HAUS.schule.betten); Object.assign(b, { wort: `angefordert ${uhr(S.jetzt)}`, q: true, tat: null }); buche(`${n} Feldbetten nachgefordert`, ['Meldung', 'Einsatzleitung an Leitstelle Musterstadt', `Nachforderung: ${n} Feldbetten mit Decken für Gesamtschule und Sporthalle Nord.`], () => { b.q = false; Object.assign(b, alt); }); },
    'betreuung.melden': (id) => { const h = HAUS[id], n = parseInt(W[`bt.z.${id}`], 10); if (!Number.isFinite(n)) return `[id="bt.z.${id}"]`; const alt = h.n, z0 = h.wie, z1 = setze(h, n, `${n}, vorher ${alt}`), z = () => { z1(); h.wie = z0; }; h.wie = 'gemeldet'; delete W[`bt.z.${id}`]; buche(`${h.name}: ${n} gemeldet`, ['Meldung', 'Betreuungsgruppe an Einsatzleitung', `${h.name}: ${n} untergebracht, vorher ${alt}, Kapazität ${h.max}.`], z); return '.platz h3'; },
    'betreuung.auf': () => { const h = HAUS[W['bt.wo']], n = +(W['bt.n'] || 0); if (!h) return '[data-wahl="bt.wo"]'; if (!n) return '[data-t="zaehl|bt.n:1"]'; const kost = W['bt.kost'], her = (W['bt.her'] || '').trim(), z = setze(h, h.n + n, `${n} aufgenommen${her ? `, aus ${esc(her)}` : ''}, jetzt ${h.n + n}`); ['bt.her', 'bt.kost'].forEach((k) => delete W[k]); W['bt.n'] = 1; buche(`${n} ${n === 1 ? 'Person' : 'Personen'} in ${h.name} aufgenommen`, ['Meldung', 'Betreuungsgruppe an Einsatzleitung', `${h.name}: ${n} aufgenommen${kost && kost !== 'Normal' ? ', Sonderkost vermerkt' : ''}, jetzt ${h.n} von ${h.max}.`], z); return '[data-wahl="bt.wo"]'; },
    'betreuung.feld': (id) => { gehe(`betreuung:${id}`); return `[id="bt.z.${id}"]`; },
    'betreuung.liste': () => { HAUS.nord.liste = !HAUS.nord.liste; },
  });
  const bKurve = (h) => kurve({ von: 1600, bis: 2100, hoehe: 140, min: 0, max: h.max * 1.18, reihen: [{ punkte: h.kurve.concat(h.kurve[h.kurve.length - 1][0] < S.jetzt ? [[S.jetzt, h.n]] : []) }], marken: [[h.max, `${h.max} Plätze`]] }) + `<div class="t1 neben" aria-hidden="true" style="position:relative;height:1.4em">${[1600, 1700, 1800, 1900, 2000].map((t, i) => `<span style="position:absolute;left:${i * 20}%${i ? ';transform:translateX(-50%)' : ''}">${t}</span>`).join('')}</div>`;
  seite('betreuung', {
    bereich: 'Betroffene', name: 'Betreuung', form: 'Bestand mit Meldezeile', heute: 'betreuung', haupt: () => ['Menschen aufnehmen', 'gehe|betreuung:aufnehmen', { vormerk: 'Aufnahme vormerken' }], mehr: [['Meldekopf Sporthalle Nord zeigen', 'gehe|aufnahme'], ['Betreuungsstelle anlegen'], ['Unterkunft planen'], ['Drucken oder als PDF', 'gehe|druck']],
    inhalt() {
      const such = parseInt(W['bt.platz'], 10) || 0, l = Object.values(HAUS), freiN = l.reduce((s, h) => s + Math.max(0, h.max - h.n), 0);
      const halle = (h) => { const f = h.max - h.n, passt = !such || f >= such; return `<section class="stapel" style="align-content:start"><div style="display:flex;justify-content:space-between;gap:8px 1em;flex-wrap:wrap;align-items:baseline;border-bottom:2px solid var(--fuge);padding-bottom:8px"><h3>${verweis(h.name, `gehe|betreuung:${h.id}`)}</h3><span class="neben">${h.wie} ${uhr(h.zeit)}</span></div>
        <div style="display:grid;grid-template-columns:${schmal() ? 'minmax(0,1fr)' : 'minmax(0,1fr) minmax(0,1.6fr)'};gap:var(--b) calc(var(--b)*1.6);align-items:end">${zahl(h.n, `von ${h.max} Plätzen belegt`, { ton: f < 0 ? 'rot' : '', balken: [[Math.min(h.n, h.max), f < 0 ? 'rot' : f < h.max * 0.1 ? 'gelb' : '']], max: h.max, unten: `<span>${such ? (passt ? `<b>${such} passen hinein</b>, danach ${f - such} frei` : stand('fehlt', `${such - f} Plätze zu wenig`)) : f < 0 ? `<b class="rottext">${-f} mehr als Plätze</b>` : `${f} frei`}</span>` })}
        <div>${bKurve(h)}</div></div><div class="reihe">${taste('Belegung melden', `betreuung.feld|${h.id}`)}${h.id === 'nord' ? taste('Meldekopf zeigen', 'gehe|aufnahme', { still: true }) : ''}</div></section>`; };
      return `<div class="titelz" style="align-items:center"><h3>${da()} Menschen untergebracht, ${freiN} Plätze frei</h3><span class="reihe" style="margin-left:auto;gap:.6em"><label for="bt.platz" class="fett">Platz für</label>${feld('bt.platz', 'Anzahl', { art: 'zahl', breit: '5em', stumm: true }).replace('placeholder="Anzahl"', 'placeholder="30" data-neu="1"')}<span>Personen</span></span></div>
      <div class="zwei gleich"${schmal() || S.akte ? '' : ' style="grid-template-columns:repeat(2,minmax(0,1fr))"'}>${l.map(halle).join('')}</div>
      <section class="gruppe"><header><h3>Für die Nacht</h3></header><ul>${BED.map((b) => zeile({ titel: b.satz, stand: stand(b.ton, b.wort, b.q), dazu: b.dazu(), taste: b.tat ? taste(...b.tat) : '' }).replace('class="zeile"', `class="zeile" style="grid-template-columns:minmax(0,1fr)${schmal() ? '' : ' auto auto'}"`).replace('<div></div>', '')).join('')}</ul></section>`;
    },
    akte(id) {
      if (id === 'aufnehmen') { W['bt.n'] ??= 1; const n = +W['bt.n'], h = HAUS[W['bt.wo']]; return { z: 'betr', titel: 'Menschen aufnehmen', neben: `${da()} untergebracht`, inhalt: `${wahl('bt.wo', 'Wohin', Object.values(HAUS).map((x) => [x.id, `${x.name}, ${x.max - x.n} frei`]))}<div class="feldg"><span class="et">Wie viele</span>${zaehler('bt.n', n === 1 ? 'Person' : 'Personen')}</div>${feld('bt.her', 'Woher', { vorschlag: ['Mühlbachweg 28', 'Mühlbachweg 19', 'Kirchstraße'] })}${wahl('bt.kost', 'Kost', ['Normal', 'Vegetarisch', 'Ohne Schwein', 'Andere'])}${h && h.n + n > h.max ? `<p class="rottext fett">${h.n + n - h.max} mehr als Plätze</p>` : ''}`, fuss: taste(h && n ? `${n} in ${h.name} aufnehmen` : 'Ort wählen', 'betreuung.auf', { haupt: !!(h && n) }) }; }
      const h = HAUS[id]; if (!h) return null; const reg = REG.length;
      return { z: 'betr', titel: h.name, neben: `${h.ort}, seit ${uhr(h.auf)}`, inhalt: `${zahl(h.n, `von ${h.max} Plätzen belegt`, { balken: [[Math.min(h.n, h.max), '']], max: h.max, neben: `${h.wie} ${uhr(h.zeit)}` })}
      ${feld(`bt.z.${id}`, `Belegung jetzt, bisher ${h.n}`, { art: 'zahl', breit: '8em' })}
      ${id === 'nord' ? `<section class="stapel dicht"><h3>${reg} von ${h.n} mit Namen registriert</h3>${h.liste ? `<ul>${REG.map((r) => zeile({ links: kennung(r.h), titel: esc(r.name), dazu: [r.alter && `${r.alter} Jahre`, r.kost].filter(Boolean).join(', ') })).join('')}</ul>` : ''}<div>${taste(h.liste ? 'Liste schließen' : 'Registrierliste öffnen', 'betreuung.liste')}</div></section>` : ''}
      ${angaben([['Leitung', h.leitung, `${id}.lei`], ['Plätze', h.max, `${id}.max`, { art: 'zahl' }], ['Feldbetten', h.betten || 'keine', `${id}.bet`], ['Telefon', '', `${id}.tel`]])}<section class="gruppe"><header><h3>Verlauf</h3></header>${verlauf(h.verlauf)}</section>`, fuss: taste(S.netz ? 'Belegung melden' : 'Belegung vormerken', `betreuung.melden|${id}`, { haupt: true }) };
    },
  });

  /* ---------- Meldekopf Sporthalle Nord, gekoppeltes Tablet: links zählen, rechts registrieren ---------- */
  const REG = [['H-004', 'Platzhalter, Nora', 36, 'Vegetarisch'], ['H-004', 'Platzhalter, Finn', 5, 'Normal'], ['H-003', 'Probe, Walter', 79, 'Diät'], ['H-002', 'Muster, Jana', 41, 'Normal'], ['H-002', 'Muster, Till', 12, 'Normal'], ['H-002', 'Muster, Pia', 9, 'Normal'], ['H-001', 'Beispiel, Rosa', 67, 'Normal'], ['H-001', 'Beispiel, Kurt', 70, 'Ohne Schwein'], ['H-001', 'Beispiel, Anni', 38, 'Normal']].map(([h, name, alter, kost]) => ({ h, name, alter, kost }));
  Object.assign(TUN, {
    'aufnahme.zaehl': (d) => { const h = HAUS.nord, n = +d; if (h.n + n < REG.length) return melde(`${REG.length} sind schon registriert`); const z = setze(h, h.n + n, `${n > 0 ? `${n} gezählt` : 'eine Person zu viel gezählt'}, jetzt ${h.n + n}`); melde(`${n > 0 ? `${n} dazu` : 'Eine weniger'}, jetzt ${h.n}`, z); },
    'aufnahme.melden': () => { const h = HAUS.nord, alt = h.gemeldet; h.gemeldet = h.n; buche(`${h.n} an die Einsatzleitung gemeldet`, ['Meldung', 'Betreuungsgruppe an Einsatzleitung', `Sporthalle Nord: ${h.n} Personen eingetroffen, vorher ${alt}.`], () => { h.gemeldet = alt; }); },
    'aufnahme.reg': () => {
      const h = HAUS.nord, name = (W['au.name'] || '').trim(); if (!name) return '[id="au.name"]';
      const alt = Object.fromEntries(['au.name', 'au.alter', 'au.g', 'au.kost', 'au.haus'].map((k) => [k, W[k]])), nr = W['au.haus'] === 'mit' ? REG[0].h : `H-${String(+REG[0].h.slice(2) + 1).padStart(3, '0')}`;
      REG.unshift({ h: nr, name, alter: W['au.alter'] || '', kost: W['au.kost'] || 'Normal', neu: true }); const mehr = REG.length > h.n, z = mehr ? setze(h, REG.length, `1 registriert, jetzt ${REG.length}`) : null;
      Object.keys(alt).forEach((k) => delete W[k]); melde(`${name} ist registriert, ${nr}`, () => { REG.shift(); z?.(); Object.assign(W, alt); }); return '[id="au.name"]';
    },
  });
  seite('aufnahme', {
    bereich: 'Betroffene', name: 'Aufnahme am Meldekopf', form: 'Erfassung am Gerät', rahmen: 'geraet', stelle: 'Meldekopf Sporthalle Nord', geraet: 'tablet', linie: 'keine', schreib: false,
    inhalt() {
      const h = HAUS.nord, offen = h.n - REG.length, tippt = !!(W['au.name'] || '').trim(), neu = h.n !== h.gemeldet, name = (W['au.name'] || '').split(',')[0].trim();
      const plusT = (n, gross) => `<button type="button" class="taste${gross && !tippt ? ' haupt' : ''}" data-t="aufnahme.zaehl|${n}" style="${gross ? 'grid-column:1/-1;min-height:calc(var(--b)*10);font-size:var(--t5)' : 'font-size:var(--t3)'}" aria-label="${n} ${n === 1 ? 'Person' : 'Personen'} dazu">+${n}</button>`;
      return `<div class="zwei gleich" style="padding-top:calc(var(--b)*.6)${schmal() ? '' : ';grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);gap:calc(var(--b)*2.4)'}"><section class="stapel" aria-label="Zählen">
      <div style="display:flex;align-items:end;justify-content:space-between;gap:1em"><div><b style="font-size:calc(var(--b)*6);line-height:.85;display:block">${h.n}</b></div><div style="text-align:right"><span class="t3 fett">eingetroffen</span><br><span class="${h.n > h.max ? 'rottext fett' : 'neben'}">${h.n > h.max ? `${h.n - h.max} mehr als Plätze` : `${h.max - h.n} von ${h.max} Plätzen frei`}</span></div></div>
      <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:var(--a)">${plusT(1, true)}${[2, 3, 4, 5].map((n) => plusT(n)).join('')}</div>
      <div class="reihe" style="justify-content:space-between">${taste('Eine Person weniger', 'aufnahme.zaehl|-1', { still: true })}${neu ? taste(`${h.n} melden`, 'aufnahme.melden') : `<span class="neben">${h.gemeldet} gemeldet</span>`}</div></section>
      <section class="stapel" aria-label="Registrieren"><div class="titelz"><h3>Registrieren</h3><span class="neben">${offen > 0 ? `${offen} noch ohne Namen` : 'alle mit Namen'}</span></div>
      <div class="feldg"><label for="au.name">Nachname, Vorname</label><input class="feld t3" id="au.name" data-w="au.name" data-neu="1" autocomplete="off" value="${esc(W['au.name'] || '')}"></div>
      <div style="display:grid;grid-template-columns:7em minmax(0,1fr);gap:calc(var(--b)*1.2)">${feld('au.alter', 'Alter', { art: 'zahl' })}${wahl('au.haus', 'Haushalt', [['neu', 'Neuer'], ['mit', `Mit ${REG[0].h}`]], { wert: 'neu' })}</div>
      ${wahl('au.kost', 'Kost', ['Normal', 'Vegetarisch', 'Ohne Schwein', 'Andere'])}
      ${taste(tippt ? `${name} ${S.netz ? 'registrieren' : 'vormerken'}` : S.netz ? 'Registrieren' : 'Vormerken', 'aufnahme.reg', { haupt: tippt })}</section></div>`;
    },
  });
})();
