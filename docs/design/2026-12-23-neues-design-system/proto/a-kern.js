// Überblick, Tagebuch, Kräfte, Betroffene, Person erfassen. Zugleich das Muster für alle übrigen Ansichten.

/* ---------- Überblick, Form Handlung ---------- */
/* Jede Handlung: Grund, Alter, eine Taste. wer = jemand hat es übernommen (dann umrandet) */
const HANDELN = [
  { id: 'platz', ton: 'rot', wort: 'Wartet', z: 'uhs', satz: () => `R-009, SK I, ohne Platz seit ${vor(1816)}`, dazu: () => `UHS Turnhalle, ${frei()} von ${PLAETZE} Plätzen frei`, tat: ['R-009 Platz geben', 'platzgeben|R-009'], da: () => !p('R-009').platz && p('R-009').ort === 'UHS Turnhalle' },
  { id: 'rh1', ton: 'rot', wort: 'Überfällig', z: 'rht', satz: () => 'RH-Trupp Fläche 1, Rückmeldung fehlt', dazu: () => 'Suche am Ostufer, Auftrag 6 von 1836', tat: ['Rückmeldung eintragen', 'gehe|kraefte:rh1'], da: () => !!e('rh1').rot },
  { id: 'sofort', ton: 'rot', wort: 'Sofortmeldung', z: 'rett', satz: () => 'Meldung 166 ohne Auftrag: schwer verletzte Person geborgen', dazu: () => 'Rettungsstaffel 1706, Empfang bestätigt', tat: ['Auftrag erteilen', 'gehe|auftraege:neu'], da: () => !S.sofortWeg },
  { id: 'rtw', ton: 'gelb', wort: 'Ohne Antwort', z: 'rett', satz: () => '2 RTW nachgefordert, keine Antwort der Leitstelle', dazu: () => `beantragt 1804, vor ${vor(1804)}`, tat: ['Zusage eintragen', 'gehe|nachforderungen:rtw'], da: () => true },
  { id: 'ktw', ton: 'gelb', wort: 'Ausfall', z: 'ktw', satz: () => 'KTW 85-2, Status 6', dazu: () => 'Sanitätsgruppe UHS, seit 1757', tat: ['Fahrzeug öffnen', 'gehe|fahrzeuge:85-2'], da: () => FZ['85-2'][1] === 6 },
  { id: 'verbleib', ton: '', wort: '', z: '', satz: () => `${PERSONEN.filter((x) => !x.ort).length} Betroffene ohne Verbleib`, dazu: () => PERSONEN.filter((x) => !x.ort).map((x) => x.id).reverse().join(', '), tat: ['Verbleib eintragen', 'verbleib'], da: () => PERSONEN.some((x) => !x.ort) },
];
const WER = {}; const SPAETER = new Set();
Object.assign(TUN, {
  platzgeben: (id) => { const x = p(id), n = [1, 2, 3, 4, 5].find((k) => !PERSONEN.some((y) => y.platz === k)); if (!n) return void melde(`Alle ${PLAETZE} Plätze sind belegt`); x.platz = n; buche(`${id} liegt auf Platz ${n}`, ['Meldung', 'Einsatzleitung an Sanitätsgruppe UHS', `${id} auf Platz ${n} der UHS Turnhalle.`], () => { x.platz = null; }); },
  uebernehmen: (id) => { WER[id] = `S3, ${uhr(S.jetzt)}`; melde('Übernommen von S3', () => { delete WER[id]; }); }, spaeter: (id) => { SPAETER.add(id); melde(`Zurückgestellt bis ${uhr(plus(S.jetzt, 30))}`, () => SPAETER.delete(id)); }, holen: () => SPAETER.clear(),
  verbleib: () => { gehe('betroffene'); W['pers.frage'] = 'offen'; }, wegzu: () => { S.weg = false; },
});
const hTasten = (h, gross) => `${taste(h.tat[0], h.tat[1], { haupt: gross })}${WER[h.id] ? '' : taste('Ich übernehme das', `uebernehmen|${h.id}`)}${taste('30 Minuten zurückstellen', `spaeter|${h.id}`, { nur: IKON.uhr, still: true })}`;
seite('ueberblick', {
  bereich: 'Führung', name: 'Überblick', form: 'Handlung', heute: 'ueberblick', linie: 'voll',
  inhalt() {
    const o = HANDELN.filter((h) => h.da() && !SPAETER.has(h.id)), sp = HANDELN.filter((h) => SPAETER.has(h.id)), offen = o.filter((h) => !WER[h.id]), bei = o.filter((h) => WER[h.id]);
    const z = (h, i) => zeile({ links: h.z ? zeichen(h.z) : '<span class="z"></span>', titel: esc(h.satz()), stand: h.wort ? stand(h.ton, h.wort, !!WER[h.id]) : '', dazu: `${WER[h.id] ? `${WER[h.id]}. ` : ''}${esc(h.dazu())}`, taste: `<div class="reihe" style="flex-wrap:nowrap">${taste(h.tat[0], h.tat[1], { haupt: !i })}${WER[h.id] ? '' : taste('Ich übernehme das', `uebernehmen|${h.id}`, { nur: IKON.haken })}${WER[h.id] ? '' : taste('30 Minuten zurückstellen', `spaeter|${h.id}`, { nur: IKON.uhr })}</div>` });
    return `${S.weg ? `<div class="weg"><b>Seit 1824</b><span>2 Alarme, 1 Entscheidung, 7 Einträge</span>${verweis('Ansehen', 'gehe|etb')}${taste('Gelesen', 'wegzu')}</div>` : ''}<div class="zwei"><div class="stapel">
    <section class="gruppe"><header><h3>Offen</h3><span class="neben">${offen.length}</span>${sp.length ? `<span class="neben">${sp.length} zurückgestellt bis ${uhr(plus(S.jetzt, 30))}</span>${verweis('Wieder zeigen', 'holen')}` : ''}</header>${offen.length ? `<ul>${offen.map(z).join('')}</ul>` : zustand('leer', `Nichts offen, Stand ${uhr(S.jetzt)}`)}</section>
    ${bei.length ? `<section class="gruppe"><header><h3>In Arbeit</h3><span class="neben">${bei.length}</span></header><ul>${bei.map((h) => z(h, 1)).join('')}</ul></section>` : ''}
    <section class="gruppe"><header><h3>Nächste Termine</h3></header>${verlauf(MARKEN.filter((q) => q[0] > S.jetzt).map((q) => [q[0], verweis(q[1], `gehe|${q[3]}`)]))}</section></div>
    <section class="lage">${zahl(wartend().length, 'warten in der UHS Turnhalle', { tun: 'gehe|hilfsstelle', balken: [[PLAETZE - frei(), '']], max: PLAETZE, unten: `<span class="neben">${frei()} von ${PLAETZE} Plätzen frei</span>` })}
    ${zahl(PERSONEN.length, 'Betroffene', { tun: 'gehe|betroffene', unten: sichtband(PERSONEN) })}
    ${zahl(kraefteZahl(), `Kräfte in ${EINHEITEN.filter((u) => !u.entl).length} Einheiten`, { tun: 'gehe|kraefte', neben: staerke(), unten: `<div class="reihe" style="gap:2px 14px">${Object.keys(FZ).map(fz).join('')}</div>` })}
    ${zahl(EV.raus, `von ${EV.plan} evakuiert, ${EV.wie}`, { tun: 'gehe|evakuierung', balken: [[EV.raus, '']], max: EV.plan })}</section></div>`;
  },
});

/* ---------- Tagebuch, Form Strom ---------- */
TUN['etb.auf'] = (nr) => { S.etb = S.etb === nr ? null : nr; };
TUN.berichtigen = (nr) => { W.satz = `Berichtigung zu Nr. ${nr}: `; S.schreibt = true; return '#satz'; };
seite('etb', {
  bereich: 'Führung', name: 'ETB', titel: 'Einsatztagebuch', kurz: 'ETB', form: 'Strom', heute: 'etb', mehr: [['Drucken oder als PDF', 'gehe|druck'], ['Systemeinträge zeigen, 41'], ['Nach Ereigniszeit ordnen']],
  inhalt() {
    if (S.akte) { S.etb = S.akte; S.akte = null; }
    const art = { m: 'Meldung', a: 'Anordnung', e: 'Entscheidung', l: 'Lage' }, l = ETB.filter((x) => (!W['etb.frage'] || x.art === art[W['etb.frage']]) && gesucht('etb', x.was, x.wer));
    return `${fragen('etb', Object.entries(art).map(([k, a]) => [k, ETB.filter((x) => x.art === a).length, { Meldung: 'Meldungen', Anordnung: 'Anordnungen', Entscheidung: 'Entscheidungen', Lage: 'Lage' }[a]]), { suche: 'Im Tagebuch' })}
    <div class="strom"><div class="ein kopfr" aria-hidden="true"><span>Zeit</span><span>Nr.</span><span>Art</span><span>Von und an</span><span>Inhalt</span><span>Vermerk</span></div>${l.map((x, i) => { const auf = String(S.etb) === String(x.nr) && x.nr; return `${i && x.nr === 181 && !W['etb.frage'] ? `<div class="falte">${verweis('14 Einträge von 1706 bis 1803 zeigen', 'nichts|Ältere Einträge')}</div>` : ''}<div class="ein ${x.art === 'Entscheidung' || x.art === 'Anordnung' ? 'wichtig' : ''}${x.neu ? ' zeile-neu' : ''}${x.vor ? ' vor' : ''}" ${x.nr ? `data-t="etb.auf|${x.nr}"` : ''}><b>${uhr(x.zeit)}</b><span>${x.nr ? verweis(String(x.nr), `etb.auf|${x.nr}`) : ''}</span><b>${x.art}</b><span class="neben">${esc(x.wer)}</span><span>${esc(x.was)}</span><span>${x.vor ? stand('fehlt', 'vorgemerkt') : x.folge ? verweis(x.folge, `etb.auf|${x.nr}`) : ''}</span>${auf ? `<div class="auf stapel"><p class="neben">Eingetragen ${uhr(plus(x.zeit, 1))} von S. Beispiel, ELW 1. Meldeweg Funk.</p><div class="reihe">${taste('Auftrag erteilen', 'gehe|auftraege:neu')}${taste(`Nr. ${x.nr} berichtigen`, `berichtigen|${x.nr}`)}${taste('Datei anhängen', 'nichts|Datei', { still: true })}</div></div>` : ''}</div>`; }).join('') || zustand('leer', 'Kein Eintrag passt dazu', taste('Alle zeigen', 'alles.zeigen'))}</div>`;
  },
});

/* ---------- Kräfte, Form Tafel mit Akte ---------- */
const uBlock = (u, einzeln) => block({ links: zeichen(u.z), titel: esc(u.name), rechts: u.st, unter: u.ober && !einzeln, tun: `gehe|kraefte:${u.id}`, ist: S.akte === u.id, stand: u.rot ? stand('rot', u.rot) : u.gelb ? stand('gelb', u.gelb) : '', dazu: `${esc(u.stand)}${u.auftrag ? `<br><span style="color:var(--text)">${esc(u.auftrag)}</span>` : ''}`, unten: u.fz.length ? `<div class="reihe" style="gap:4px 14px">${u.fz.map(fz).join('')}</div>` : '' });
TUN.rueckmeldung = (id) => { const u = e(id), t = (W[`rm.${id}`] || '').trim(); if (!t) return `#${CSS.escape(`rm.${id}`)}`; const alt = [u.rm, u.rot, u.gelb]; u.rm = S.jetzt; u.rot = u.gelb = null; W[`rm.${id}`] = ''; buche(`Rückmeldung ${u.name}`, ['Meldung', `${u.name} an Einsatzleitung`, t], () => { [u.rm, u.rot, u.gelb] = alt; }); return '.platz h3'; };
TUN.ustand = (w) => { const u = e(S.akte), alt = u.stand; if (alt === w) return; u.stand = w; delete W.ustand; buche(`${u.name}: ${w}`, ['Meldung', `${u.name} an Einsatzleitung`, `Stand ${w}`], () => { u.stand = alt; }); };
seite('kraefte', {
  bereich: 'Kräfte', name: 'Kräfte', form: 'Tafel mit Akte', heute: 'kraefte', haupt: () => ['Einheit bilden', 'nichts|Einheit bilden', { netz: true }], mehr: [['Personen zeigen'], ['Zeiten zeigen'], ['Kräfteliste drucken', 'gehe|druck']],
  inhalt() {
    const F = { frei: (u) => u.fz.some((k) => FZ[k][1] === 2), rm: (u) => u.rot || u.gelb, aus: (u) => u.fz.some((k) => FZ[k][1] === 6), kein: (u) => !u.auftrag }, f = F[W['kr.frage']], n = (q) => EINHEITEN.filter(q).length;
    const g = (u) => (!f || f(u)) && gesucht('kr', u.name, u.kr, u.fz.join(' '));
    return `${fragen('kr', [['frei', n(F.frei), 'frei'], ['rm', n(F.rm), 'ohne Rückmeldung', n((u) => u.rot) ? 'rot' : 'gelb'], ['aus', n(F.aus), 'mit Ausfall', 'gelb'], ['kein', n(F.kein), 'ohne Auftrag']], { suche: 'Einheit, Person, Fahrzeug' })}
    ${tafel(ABSCHNITTE.map((a) => { const l = EINHEITEN.filter((u) => u.ea === a && g(u)), kommt = a === 'Betreuung' && !f && KOMMT.betr(); return { titel: a, summe: l.length || kommt ? `${l.reduce((s, u) => s + (u.ober ? 0 : +u.st.split('//')[1]), 0)} Kräfte` : '', leer: !l.length && !kommt, inhalt: `${l.map((u) => uBlock(u, f)).join('')}${kommt ? block({ kommt: true, links: zeichen('betr'), titel: 'Betreuungsgruppe Kreis', rechts: '1945', dazu: 'Zugesagt, 9 Kräfte', unten: `<div>${taste('Eintreffen eintragen', 'gehe|bereitstellung:nf-betr')}</div>` }) : ''}` }; }).filter((s) => !s.leer))}`;
  },
  akte(id) {
    const u = e(id); if (!u) return null;
    return { z: u.z, titel: u.name, neben: `${esc(u.ea)}, ${u.st}`, inhalt: `${u.rot || u.gelb ? naechst({ ton: u.rot ? 'rot' : 'gelb', satz: u.rot ? `Keine Rückmeldung seit ${vor(1836)}` : 'Noch keine Rückmeldung', dazu: u.rot ? 'erwartet bis 1851' : '' }) : ''}
    <div class="feldg"><label for="rm.${id}">Rückmeldung${u.rm ? `, zuletzt vor ${vor(u.rm)}` : ''}</label><input class="feld" id="rm.${id}" data-w="rm.${id}" autocomplete="off" value="${esc(W[`rm.${id}`] || '')}"></div>
    ${wahl('ustand', 'Stand', ['Auf Anfahrt', 'Am Einsatzort', 'Pause', 'Einsatzbereit'], { wert: u.stand, tun: 'ustand' })}
    ${angaben([['Auftrag', u.auftrag || '', `${id}.auftrag`], ['Abschnitt', u.ea, `${id}.ea`, { auswahl: ABSCHNITTE }], ['Stärke', u.st, `${id}.st`], u.kr && ['Kräfte', u.kr]])}
    ${u.fz.length ? `<section class="gruppe"><header><h3>Fahrzeuge</h3></header><ul>${u.fz.map((k) => zeile({ links: `<span class="fz"><i class="${{ 5: 'rot', 6: 'gelb' }[FZ[k][1]] || ''}">${FZ[k][1]}</i></span>`, titel: `${FZ[k][0]} ${kennung(k)}`, dazu: FMS[FZ[k][1]], tun: `gehe|fahrzeuge:${k}` })).join('')}</ul></section>` : ''}
    <section class="gruppe"><header><h3>Verlauf</h3></header>${verlauf(ETB.filter((x) => x.wer.includes(u.name.replace('\u00ad', ''))).slice(-4).reverse().map((x) => [x.zeit, esc(x.was)]))}</section>`, fuss: taste(S.netz ? 'Rückmeldung eintragen' : 'Rückmeldung vormerken', `rueckmeldung|${id}`, { haupt: true }) };
  },
});

/* ---------- Betroffene, Form Bestand mit Seitenblick ---------- */
TUN['p.sichten'] = (id) => { S.offen = `sk.${id}`; delete W[`sk.${id}`]; }; TUN['p.akte'] = (id) => { S.pauf = id; };
TUN['p.sk'] = (id) => { const x = p(id), n = +W[`sk.${id}`], alt = x.sk; if (!n) return; x.sk = n; S.offen = null; buche(`${id}: ${SKWORT[n]}`, ['Meldung', 'Einsatzleitung', `${id}: Sichtung ${SKWORT[n]}, vorher ${SKWORT[alt]}.`], () => { x.sk = alt; }); };
TUN['p.ort'] = (o) => { const x = p(S.akte), alt = x.ort; x.ort = o; delete W['p.ort']; buche(`${x.id}: ${o}`, ['Meldung', 'Einsatzleitung', `${x.id}: Verbleib ${o}.`], () => { x.ort = alt; }); };
seite('betroffene', {
  bereich: 'Betroffene', name: 'Betroffene', form: 'Bestand mit Seitenblick', heute: 'betroffene', schreib: false, haupt: () => ['Person erfassen', 'gehe|erfassen'], mehr: [['Auf der Karte zeigen'], ['Vermisste und Abgleich', 'gehe|vermisste'], ['12 Personen drucken oder als PDF', 'gehe|druck']],
  inhalt() {
    const q = W['pers.frage'], l = PERSONEN.filter((x) => (q === 'offen' ? !x.ort : q === 'sk0' ? !x.sk : q === 'warten' ? x.ort === 'UHS Turnhalle' && !x.platz : true) && gesucht('pers', x.name, x.id));
    return `${fragen('pers', [['sk0', PERSONEN.filter((x) => !x.sk).length, 'nicht gesichtet', 'gelb'], ['offen', PERSONEN.filter((x) => !x.ort).length, 'ohne Verbleib'], ['warten', wartend().length, 'warten auf einen Platz']], { suche: 'Name oder Nummer' })}
    ${liste([{ kopf: ['Sichtung', 'Person', 'Angaben', '', 'Verbleib und Zeit'], zeilen: l.map((x) => zeile({ links: sk(x.sk), titel: `${kennung(x.id)}&ensp;${esc(x.name)}`, dazu: `${esc(x.wer)}${x.befund ? `, ${esc(x.befund)}` : ''}`, rechts: `<span>${x.ort ? esc(x.ort) : stand('fehlt', 'Verbleib fehlt')}</span><span class="neben">${uhr(x.zeit)}</span>`, tun: `gehe|betroffene:${x.id}`, ist: S.akte === x.id })) }])}`;
  },
  akte(id) {
    const x = p(id); if (!x) return null; const s = S.offen === `sk.${id}`, auf = S.pauf === id, n = W[`sk.${id}`], wartet = x.ort === 'UHS Turnhalle' && !x.platz && !x.tr;
    return { links: sk(x.sk), titel: x.name, neben: `${kennung(x.id)}, ${esc(x.wer)}`, inhalt: `${s ? skwahl(`sk.${id}`) : `<div>${taste(x.sk ? 'Neu sichten' : 'Sichten', `p.sichten|${id}`)}</div>`}
    ${wahl('p.ort', 'Verbleib', ['UHS Turnhalle', 'Gesamtschule', 'Krankenhaus', 'Entlassen'], { wert: x.ort, tun: 'p.ort' })}
    ${auf ? `${angaben([['Befund', x.befund, `${id}.befund`], ['Erfasst', uhr(x.zeit)], ['Fundort', '', `${id}.fundort`], ['Angehörige', '', `${id}.ang`]])}<section class="gruppe"><header><h3>Verlauf</h3></header>${verlauf([[x.zeit, `Erfasst, ${x.sk ? SKWORT[x.sk] : 'Sichtung offen'}`]])}</section>` : `<div class="stapel dicht"><p>${esc(x.befund) || 'Noch kein Befund'}</p><p class="neben">Erfasst ${uhr(x.zeit)}. Vitalwerte, Maßnahmen und Verlauf stehen in der Akte. Das Öffnen wird protokolliert.</p></div>`}`,
      fuss: s ? `${taste(n ? `${id} auf ${SKWORT[n]} sichten` : 'Sichtung wählen', `p.sk|${id}`, { haupt: !!n })}${taste('Abbrechen', 'frage.nein|', {})}` : auf ? '' : `${wartet ? taste('Platz geben', `platzgeben|${id}`, { haupt: true, netz: true }) : ''}${taste('Akte öffnen', `p.akte|${id}`)}` };
  },
});
TUN['frage.nein'] = () => { S.frage = null; if (S.offen?.startsWith('sk.')) S.offen = null; };

/* ---------- Person erfassen, Form Erfassung ---------- */
TUN['p.neu'] = () => { const id = `R-0${PERSONEN.length + 1}`, n = +W['n.sk'] || 0, wer = [W['n.g'], W['n.alter'] && `~${W['n.alter']}`].filter(Boolean).join(' ') || 'ohne Angabe'; PERSONEN.unshift({ id, name: (W['n.name'] || '').trim() || 'Unbekannt', wer, sk: n, befund: W['n.befund'] || '', ort: W['n.ort'] || null, zeit: S.jetzt, platz: null }); Object.keys(W).filter((k) => k.startsWith('n.')).forEach((k) => delete W[k]); buche(`${id} erfasst, das Formular ist wieder leer`, ['Meldung', 'Einsatzleitung', `${id} erfasst: ${n ? SKWORT[n] : 'Sichtung offen'}.`], () => { PERSONEN.shift(); }); return '[data-wahl="n.sk"]'; };
seite('erfassen', {
  bereich: 'Betroffene', unter: 'betroffene', name: 'Person erfassen', form: 'Erfassung', heute: 'erfassen', schreib: false, haupt: () => ['Erfassen', 'p.neu', { vormerk: 'Vormerken' }],
  inhalt: () => `<div class="zwei gleich"><div class="stapel weit">${skwahl('n.sk')}${wahl('n.g', 'Geschlecht', [['w', 'weiblich'], ['m', 'männlich'], ['d', 'divers']])}${feld('n.alter', 'Alter, geschätzt', { art: 'zahl', breit: '7em' })}</div><div class="stapel weit">${wahl('n.ort', 'Verbleib', ['UHS Turnhalle', 'Gesamtschule', 'Krankenhaus', 'Entlassen'])}${feld('n.name', 'Name, wenn bekannt')}${feld('n.befund', 'Befund', { art: 'lang' })}</div></div>`,
});
