// Kommunikation: Meldungen, Chat, Informationstelefon, Fernmeldewesen.
(() => {
  const rein = (s) => s.replace('\u00ad', ''), feldId = (id) => `#${CSS.escape(id)}`, SPALTEN = 'minmax(0,1fr)';
  /* Am Handy sitzt die helle Taste unten, sonst dort, wo gearbeitet wird. */
  const hell = (w, tun, o) => (schmal() ? '' : taste(w, tun, { haupt: true, ...o }));
  const merke = (o) => { const alt = { ...o }; return () => { Object.keys(o).forEach((k) => delete o[k]); Object.assign(o, alt); }; };
  const klemme = (n, s) => `<span style="display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:${n};overflow:hidden">${s}</span>`;
  const eingangWeg = (art) => { const i = EINGAENGE.findIndex((x) => x[1] === art), x = i >= 0 && EINGAENGE.splice(i, 1)[0]; return () => { if (x) EINGAENGE.splice(i, 0, x); }; };

  /* ================= Meldungen, Form Handlung mit Akte ================= */
  /* Was im Tagebuch steht, kommt aus ETB. M ergänzt, wer die Meldung hatte. gel, best, erl: [Zeit, Wer]. wer: 'S2, 1801' */
  const M = {
    129: { gel: [1534, 'S2'], erl: [1612, 'S3'], weg: 'Telefon', lage: { text: 'Keller in der Unterstadt vollgelaufen, Anwohner im Mühlbachweg brauchen Hilfe.', ort: 'Mühlbachweg', ein: [1550, 'S2'] }, folge: [['Evakuierung Mühlbachweg', 'gehe|evakuierung']] },
    166: { eil: 'sofort', best: [1707, 'S3'] },
    172: { gel: [1734, 'S3'], erl: [1741, 'S3'], weg: 'Telefon', lage: { text: 'Mädchen, 8 Jahre, vermisst, zuletzt am Wohnhaus gesehen.', ort: 'Mühlbachweg 12', ein: [1741, 'S2'] }, folge: [['Vermisstmeldung V-001', 'gehe|vermisste:V-001']] },
    178: { gel: [1759, 'S2'], wer: 'S2, 1801', weg: 'Telefon', lage: { text: 'Unwetterwarnung bis in die Abendstunden verlängert.', ort: '' } },
    183: { gel: [1814, 'S3'], erl: [1815, 'S3'] }, 184: { gel: [1820, 'S3'], folge: [['Auftrag 4', 'gehe|auftraege:4']] },
    185: { gel: [1824, 'S3'], lage: { text: '71 untergebracht, vorher 38, Kapazität 150.', ort: 'Gesamtschule' } },
    186: { ort: 'Fußgängerbrücke' }, 187: {}, 191: {},
    190: { auftrag: ['log', 'Verpflegung für den Abend an die Gesamtschule liefern.'] },
    192: { eil: 'dringend', frist: 1903, auftrag: ['uhsg', 'Zwei Personen aus der UHS Turnhalle ins Krankenhaus transportieren.'] },
  };
  const FRUEH = [[1532, 129, 'Mehrere Notrufe aus der Unterstadt: Keller vollgelaufen, Anwohner im Mühlbachweg bitten um Hilfe beim Verlassen der Häuser.'], [1733, 172, 'Angehörige melden ein Mädchen, 8 Jahre, als vermisst, zuletzt am Wohnhaus Mühlbachweg 12 gesehen.'], [1757, 178, 'Wetterdienst: Unwetterwarnung für Musterstadt bis in die Abendstunden verlängert.']].map(([zeit, nr, was]) => ({ zeit, nr, was, wer: 'Leitstelle Musterstadt an Einsatzleitung', frueh: true }));
  /* Kommt vom gekoppelten Gerät und steht erst nach der Prüfung im Tagebuch */
  const PRUEFEN = [{ id: 'p1', zeit: 1856, wer: 'Betreuungsgruppe an Einsatzleitung', was: 'Sporthalle Nord: 14 Personen eingetroffen, gezählt am Meldekopf.', quelle: 'Tablet am Meldekopf Sporthalle Nord' }];
  const BESETZT = [['S2', 'S2 Lage'], ['S3', 'S3 Einsatz'], ['S4', 'S4 Versorgung'], ['S6', 'S6 IuK']];
  const post = () => [...FRUEH, ...ETB.filter((x) => x.nr && x.art === 'Meldung' && (M[x.nr] || x.eingang))].map((x) => { M[x.nr] ||= {}; return x; });
  const von = (x) => x.wer.replace(' an Einsatzleitung', ''), zVon = (x) => EINHEITEN.find((u) => rein(u.name) === rein(von(x)))?.z || '';
  const bei = (x) => (x.nr === 166 ? WER.sofort : null) || M[x.nr].wer;
  const standVon = (x) => { const m = M[x.nr]; return m.erl ? 'fertig' : bei(x) ? 'arbeit' : m.frist && !m.best || m.eil === 'sofort' ? 'zuerst' : m.gel || m.best ? 'gelesen' : 'neu'; };
  const meldung = (id) => PRUEFEN.find((x) => x.id === id) || post().find((x) => x.nr === +id);
  const offene = () => { const l = post(); return [...l.filter((x) => standVon(x) === 'zuerst'), ...l.filter((x) => standVon(x) === 'neu')]; };
  Object.defineProperty(ZAEHLER, 'meldungen', { get: () => PRUEFEN.length + offene().length });
  let zuletztGedrueckt = 0; // Doppelter Tipp mit Handschuh hakt keine zweite Meldung ab
  const doppelt = () => { const t = performance.now(), d = t - zuletztGedrueckt < 450; zuletztGedrueckt = t; return d; };
  const weiter = () => { const n = offene().find((x) => String(x.nr) !== S.akte) || PRUEFEN[0]; S.akte = n ? String(n.nr || n.id) : null; };
  const sicherung = (nr) => { const m = merke(M[nr]), w = WER.sofort, s = S.sofortWeg, a = S.akte; return () => { m(); if (nr === 166) { if (w) WER.sofort = w; else delete WER.sofort; S.sofortWeg = s; } if (S.seite === 'meldungen') S.akte = a; }; };
  const beiSetzen = (nr, wer) => { if (nr === 166) WER.sofort = wer; else M[nr].wer = wer; };
  Object.assign(TUN, {
    'meldungen.best': (nr) => { if (doppelt()) return; const z = sicherung(+nr); M[nr].best = [S.jetzt, 'S3']; melde(`Nr. ${nr}: Empfang bestätigt`, z); return '.platz footer .haupt'; },
    'meldungen.gelesen': (nr) => { if (doppelt()) return; const z = sicherung(+nr); M[nr].gel = [S.jetzt, 'S3']; weiter(); melde(`Nr. ${nr} gelesen`, z); return '.platz footer .haupt'; },
    'meldungen.meins': (nr) => { if (doppelt()) return; const z = sicherung(+nr); beiSetzen(+nr, `S3, ${uhr(S.jetzt)}`); melde(`S3 kümmert sich um Nr. ${nr}`, z); return '.platz footer .haupt'; },
    'meldungen.erledigt': (nr) => { if (doppelt()) return; const z = sicherung(+nr); M[nr].erl = [S.jetzt, 'S3']; if (+nr === 166) S.sofortWeg = true; weiter(); melde(`Nr. ${nr} erledigt`, z); return '.platz footer .haupt'; },
    'meldungen.wieder': (nr) => { const z = sicherung(+nr); delete M[nr].erl; if (+nr === 166 && !M[166].auf) S.sofortWeg = false; melde(`Nr. ${nr} ist wieder offen`, z); },
    'meldungen.an': (s) => { const nr = +S.akte, z = sicherung(nr); delete W['md.an']; beiSetzen(nr, `${s}, ${uhr(S.jetzt)}`); melde(`Nr. ${nr} liegt jetzt bei ${s}`, z); },
    'meldungen.lage': (nr) => { const z = sicherung(+nr), x = meldung(nr); M[nr].lage = { text: x.was, ort: M[nr].ort || '' }; melde(`Nr. ${nr} liegt bei den Lagemeldungen`, z); },
    'meldungen.ein': (nr) => { if (doppelt()) return; const z = sicherung(+nr), m = M[nr]; m.lage = { text: (W[`lt.${nr}`] ?? m.lage.text).trim(), ort: (W[`lo.${nr}`] ?? m.lage.ort).trim(), ein: [S.jetzt, 'S3'] }; if (W['md.frage'] === 'lage') { const n = post().find((x) => M[x.nr].lage && !M[x.nr].lage.ein); S.akte = n ? String(n.nr) : S.akte; } melde(`Nr. ${nr} ist in die Lage eingearbeitet`, z); },
    'meldungen.nehmen': (id) => { const x = PRUEFEN.find((q) => q.id === id), i = PRUEFEN.indexOf(x), t = (W[`pt.${id}`] ?? x.was).trim(); if (!t) return feldId(`pt.${id}`); PRUEFEN.splice(i, 1); const zurueckE = eingangWeg('Meldung'), n = trage('Meldung', x.wer, t, x.zeit), nr = S.nr - 1; ETB[ETB.length - 1].eingang = true; M[nr] = { gel: [S.jetzt, 'S3'], weg: 'Gerät', lage: { text: t.replace('Sporthalle Nord: ', ''), ort: 'Sporthalle Nord' } }; S.akte = String(nr); melde(`Als Meldung übernommen. ${n}.`, () => { PRUEFEN.splice(i, 0, x); zurueckE(); ETB.find((q) => q.nr === nr).eingang = false; delete M[nr]; trage('Meldung', 'Einsatzleitung', `Rücknahme zu Nr. ${nr}: ${t}`); S.akte = id; }); return '.platz footer .haupt'; },
    'meldungen.verwerfen': (id) => { const i = PRUEFEN.findIndex((q) => q.id === id), x = PRUEFEN.splice(i, 1)[0], z = eingangWeg('Meldung'); weiter(); melde('Eingang verworfen, er steht in keinem Tagebuch', () => { PRUEFEN.splice(i, 0, x); z(); }); },
    'meldungen.auftrag': (nr) => { const m = M[nr]; gehe('auftraege'); TUN['auftraege.aus']?.(nr); if (m.auftrag) { W['na.add'] = m.auftrag[0]; W['na.was'] = m.auftrag[1]; } vorherSeite = 'auftraege'; return '.platz h3'; },
    'meldungen.fertig': () => { W['md.frage'] = 'fertig'; S.akte = null; },
    'meldungen.lesen': () => { weiter(); return '.platz h3'; },
  });
  /* Wird aus einer Meldung ein Auftrag, gilt sie als übernommen und nennt ihn. */
  const erteilen = TUN['auftraege.erteilen'];
  if (erteilen) TUN['auftraege.erteilen'] = (w, n) => {
    const q = el('app').querySelector('.platz header .neben')?.textContent.match(/aus .*Nr\. (\d+)/)?.[1], vorher = S.nr, z = q && M[q] && sicherung(+q), r = erteilen(w, n); if (!z || S.nr === vorher) return r;
    const a = ETB[ETB.length - 1].folge; beiSetzen(+q, `S3, ${uhr(S.jetzt)}`); M[q].auf = true; M[q].folge = [...(M[q].folge || []), [a, `gehe|auftraege:${a.replace('Auftrag ', '')}`]]; const alt = S.quittung.zurueck; S.quittung.zurueck = () => { alt(); z(); }; return r;
  };
  /* Was über die Schreibzeile als Meldung kommt, liegt sofort im Eingang. */
  let laenge = 0; document.addEventListener('submit', () => { laenge = ETB.length; }, true);
  document.addEventListener('submit', (ev) => { const x = ETB[ETB.length - 1]; if (ev.target.dataset.form !== 'schreib' || ETB.length === laenge || x.art !== 'Meldung') return; x.eingang = true; if (S.seite === 'meldungen') male(); });

  const marke = (x) => { const m = M[x.nr], w = !!bei(x) || !!m.erl; return m.erl ? '' : m.eil === 'sofort' ? stand('rot', 'Sofortmeldung', w) : m.frist && !m.best ? stand('gelb', `bestätigen bis ${uhr(m.frist)}`) : m.eil === 'dringend' ? stand('gelb', 'Dringend', w) : ''; };
  /* Eine Zeile je Meldung: Zeit, Absender, Wortlaut. Ungelesenes trägt den Balken. */
  const mZeile = (x) => {
    const pr = !x.nr, m = pr ? {} : M[x.nr], lage = W['md.frage'] === 'lage' && !!m.lage, s = pr ? 'pruefen' : standVon(x), id = pr ? x.id : String(x.nr), frisch = s === 'neu' || s === 'zuerst' || pr, text = esc(lage ? m.lage.text : x.was);
    const rechts = lage ? (m.lage.ein ? `<span class="neben">eingearbeitet ${uhr(m.lage.ein[0])}</span>` : stand('fehlt', 'einarbeiten')) : pr ? stand('fehlt', 'nicht geprüft') : s === 'arbeit' ? `${marke(x)}<span>${esc(bei(x).split(',')[0])}</span>` : s === 'fertig' ? `<span class="neben">${uhr(m.erl[0])}</span>` : marke(x);
    if (schmal()) return zeile({ links: `<b>${uhr(x.zeit)}</b>`, titel: esc(lage && m.lage.ort ? m.lage.ort : von(x)), stand: rechts, dazu: text, tun: `gehe|meldungen:${id}`, ist: S.akte === id });
    return `<li class="zeile${x.neu ? ' neu' : ''}" data-t="gehe|meldungen:${id}"${S.akte === id ? ' aria-current="true"' : ''} style="grid-template-columns:3em 2.2em minmax(0,${S.akte ? '10.5em' : '13em'}) minmax(0,1fr) auto;min-height:calc(var(--ziel) + 10px);padding-block:calc(var(--b)*.3)${frisch && !lage ? ';box-shadow:inset 4px 0 var(--text)' : ''}"><b>${uhr(x.zeit)}</b>${zVon(x) ? zeichen(zVon(x)) : '<span></span>'}<div style="line-height:1.2">${verweis(rein(von(x)).replace(' Musterstadt', ''), `gehe|meldungen:${id}`).replace('class="verweis"', `class="verweis" style="font-weight:${frisch ? 700 : 400}"`)}</div><div style="line-height:1.3"${s === 'fertig' ? ' class="neben"' : ''}>${klemme(2, `${lage && m.lage.ort ? `<b>${esc(m.lage.ort)}:</b> ` : ''}${text}`)}</div><div class="rechts">${rechts}</div></li>`;
  };
  const mFuss = (x) => {
    const m = M[x.nr], s = standVon(x), nr = x.nr, n = { netz: true }, erl = taste('Erledigt', `meldungen.erledigt|${nr}`, n), auftrag = taste('Auftrag daraus erteilen', `meldungen.auftrag|${nr}`, n), t = (w, tun) => taste(w, `${tun}|${nr}`, { haupt: true, netz: true });
    if (!S.netz) return taste(m.frist && !m.best ? 'Empfang bestätigen' : 'Bearbeiten', '', { sperr: m.frist && !m.best ? 'ohne Netz über Funk bestätigen' : 'Ohne Netz nicht möglich' });
    if (W['md.frage'] === 'lage' && m.lage && !m.lage.ein) return t('In die Lage eingearbeitet', 'meldungen.ein');
    if (s === 'fertig') return taste('Wieder öffnen', `meldungen.wieder|${nr}`, n);
    if (m.frist && !m.best) return t('Empfang bestätigen', 'meldungen.best');
    if (s === 'neu') return `${t('Gelesen, nächste', 'meldungen.gelesen')}${erl}`;
    if (s === 'arbeit') return !bei(x).startsWith('S3') ? taste(`Von ${bei(x).split(',')[0]} übernehmen`, `meldungen.meins|${nr}`, n) : m.eil === 'sofort' && !m.auf ? `${t('Auftrag daraus erteilen', 'meldungen.auftrag')}${erl}` : `${t(`Nr. ${nr} erledigt`, 'meldungen.erledigt')}`;
    return `${t('Ich übernehme das', 'meldungen.meins')}${m.eil === 'sofort' ? auftrag : erl}`;
  };
  seite('meldungen', {
    bereich: 'Kommunikation', name: 'Meldungen', form: 'Handlung mit Akte', heute: 'meldungen', mehr: [['Erledigte zeigen', 'meldungen.fertig'], ['Als Vordruck drucken', 'gehe|druck'], ['Alles im Tagebuch zeigen', 'gehe|etb']],
    haupt: () => (schmal() && offene().length ? [standVon(offene()[0]) === 'zuerst' ? `Nr. ${offene()[0].nr} öffnen` : 'Neue lesen', 'meldungen.lesen'] : null),
    inhalt() {
      const l = post(), q = W['md.frage'], n = (s) => l.filter((x) => standVon(x) === s).length, passt = (x) => gesucht('md', x.was, x.wer, `Nr. ${x.nr || ''}`, x.nr ? bei(x) || '' : ''), g = (s) => l.filter((x) => standVon(x) === s && passt(x)).sort((a, b) => !!M[b.nr].eil - !!M[a.nr].eil || a.zeit - b.zeit).map(mZeile), lage = l.filter((x) => M[x.nr].lage), pr = PRUEFEN.filter(passt).map(mZeile);
      const G = { zuerst: ['Zuerst', g('zuerst')], pruefen: ['Nicht geprüft', pr], neu: ['Neu', g('neu')], gelesen: ['Gelesen, niemand kümmert sich', g('gelesen')], arbeit: ['In Arbeit', g('arbeit')], fertig: ['Erledigt', g('fertig').reverse()] };
      const zeig = q === 'lage' ? [['Noch einarbeiten', lage.filter((x) => !M[x.nr].lage.ein && passt(x)).map(mZeile)], ['In der Lage', lage.filter((x) => M[x.nr].lage.ein && passt(x)).map(mZeile)]] : q ? [G[q]] : ['zuerst', 'pruefen', 'neu', 'gelesen', 'arbeit'].map((k) => G[k]);
      const leer = !q && !W['md.suche'] && !offene().length && !PRUEFEN.length;
      return `${fragen('md', [['neu', n('neu'), 'neu'], ['gelesen', n('gelesen'), 'ohne Bearbeiter'], ['arbeit', n('arbeit'), 'in Arbeit'], ['lage', lage.length, schmal() ? 'Lage' : 'Lagemeldungen'], ['fertig', n('fertig'), 'erledigt']].filter(([k]) => !schmal() || ['neu', 'arbeit', 'lage'].includes(k)), { suche: 'Absender, Text, Nummer' })}
      <div>${leer ? zustand('leer', `Alles gelesen, Stand ${uhr(S.jetzt)}`) : ''}${leer && !zeig.some((z) => z[1].length) ? '' : liste(zeig.map(([titel, zeilen]) => ({ titel, zeilen })))}</div>`;
    },
    akte(id) {
      const x = meldung(id); if (!x) return null;
      if (!x.nr) return { z: zVon(x), titel: von(x), neben: `${uhr(x.zeit)}, nicht geprüft`, inhalt: `${feld(`pt.${id}`, 'Wortlaut', { art: 'lang', wert: x.was })}${angaben([['Kommt von', esc(x.quelle)], ['Verfällt', '0656']])}`, fuss: `${taste('Als Meldung übernehmen', `meldungen.nehmen|${id}`, { haupt: true, netz: true })}${taste('Verwerfen', `meldungen.verwerfen|${id}`, { netz: true })}` };
      const m = M[id], s = standVon(x), b = bei(x), lage = W['md.frage'] === 'lage' && m.lage, ohne = s !== 'fertig' && !b;
      const wegL = [m.erl && [m.erl[0], `Erledigt, ${m.erl[1]}`], b && [+b.split(', ')[1], `${b.split(',')[0]} hat übernommen`], m.lage?.ein && [m.lage.ein[0], `In die Lage eingearbeitet, ${m.lage.ein[1]}`], m.gel && [m.gel[0], `Gelesen, ${m.gel[1]}`], m.best && [m.best[0], `Empfang bestätigt, ${m.best[1]}`], [x.zeit, `Eingegangen über ${m.weg || 'Funk'}`]].filter(Boolean).sort((p, q) => q[0] - p[0]);
      const lagefeld = m.lage ? (m.lage.ein ? angaben([['In der Lage', `${esc(m.lage.text)}${m.lage.ort ? `<span class="neben">${esc(m.lage.ort)}</span>` : ''}`]]) : `<section class="stapel dicht">${feld(`lt.${id}`, 'Text für die Lage', { art: 'lang', wert: m.lage.text })}${feld(`lo.${id}`, 'Ort', { wert: m.lage.ort })}${lage ? '' : `<div>${taste('In die Lage eingearbeitet', `meldungen.ein|${id}`, { netz: true })}</div>`}</section>`) : '';
      const folgen = m.folge?.length ? `<div class="reihe"><span class="neben">Daraus wurde</span>${m.folge.map(([w, t]) => verweis(w, t)).join('')}</div>` : '';
      return { z: zVon(x), titel: von(x), neben: `Nr. ${x.nr}, ${uhr(x.zeit)}`, inhalt: `<div class="stapel dicht"><p class="t3" style="line-height:1.38">${esc(x.was)}</p>${marke(x) || ohne ? `<p class="reihe" style="gap:.5em .8em">${marke(x)}${ohne && (m.best || m.gel) ? `<span>${m.best ? `bestätigt ${uhr(m.best[0])}, ` : ''}noch niemand kümmert sich</span>` : ''}</p>` : ''}${folgen}</div>
      ${lage ? lagefeld : ''}
      ${s === 'fertig' ? '' : `${wahl('md.an', b ? 'Liegt bei' : 'Weitergeben an', BESETZT.filter(([k]) => k !== 'S3' || b?.startsWith('S3')), { wert: b?.split(',')[0], tun: 'meldungen.an' })}<div class="reihe">${ohne && m.eil === 'sofort' || m.eil === 'sofort' && b?.startsWith('S3') && !m.auf ? '' : taste('Auftrag daraus erteilen', `meldungen.auftrag|${id}`, { netz: true })}${m.lage ? '' : taste('Für die Lage', `meldungen.lage|${id}`, { netz: true })}${taste('Berichtigen', `berichtigen|${id}`)}</div>`}
      ${lage ? '' : lagefeld}
      <section class="gruppe"><header><h3>Wer hatte sie</h3></header>${verlauf(wegL)}</section>`, fuss: mFuss(x) };
    },
  });
  /* Der Eingang öffnet neben der Liste gleich die dringendste Meldung. Am Handy bleibt es bei der Liste. */
  Object.defineProperty(SEITEN.meldungen, 'geraet', { get() { if (S.seite === 'meldungen' && vorherSeite !== 'meldungen' && !S.akte && !schmal()) { delete W['md.frage']; const x = offene()[0]; if (x) S.akte = String(x.nr); } return undefined; } });

  /* ================= Chat, Form Strom ================= */
  /* n: [Zeit, Stelle, Text]. ab: ab hier ungelesen */
  const NAME = { S2: 'E. Muster', S3: 'S. Beispiel', S4: 'P. Probe', S6: 'T. Beispiel', EL: 'M. Mustermann', UHS: 'S. Muster', Betreuung: 'J. Beispiel', Suche: 'K. Vorlage' };
  const RAUM = [
    { id: 'fue', name: 'Führungsstelle', wer: 'Einsatzleitung, S2, S3, S4, S6', ab: 5, n: [[1741, 'S4', 'Zweiter Stromerzeuger steht an der Gesamtschule bereit, der Diesel reicht bis etwa 0100.'], [1742, 'S4', 'Danach brauche ich 60 Liter.'], [1752, 'S2', 'Pegel lese ich jede halbe Stunde ab und trage ihn selbst ein.'], [1809, 'S6', 'DMO 415 trägt am Ostufer nur bis zum Wehr. Dahinter bitte Telefon.'], [1822, 'S3', 'Bin am Mühlbach draußen, Telefon ist an.'], [1831, 'S2', 'Regen lässt nach, der Pegel steht bei 412 cm.'], [1842, 'EL', '@S3 Bitte für 1918 den Stand der Suche vorbereiten.'], [1851, 'S4', 'Wer holt die Verpflegung ab? Für die Nacht fehlt noch ein Fahrzeug.']].map(([zeit, von_, text]) => ({ zeit, von: von_, text })) },
    { id: 'uhs', name: 'UHS Turnhalle', wer: 'UHS, S3, S4', ab: null, n: [[1812, 'UHS', 'Decken gehen zur Neige, noch acht Stück.'], [1814, 'S4', 'Zwanzig liegen im GW-San, Fach 3.'], [1816, 'UHS', 'Gefunden, danke.']].map(([zeit, von_, text]) => ({ zeit, von: von_, text })) },
    { id: 'suche', name: 'Personensuche', wer: 'Suche, S2, S3', ab: 2, n: [[1826, 'Suche', 'Spur endet an der Fußgängerbrücke, der Hund braucht Pause.'], [1828, 'S2', 'Ich zeichne die Spur in die Karte.'], [1847, 'Suche', 'Fläche 1 erreiche ich seit zehn Minuten nicht über Funk.']].map(([zeit, von_, text]) => ({ zeit, von: von_, text })) },
    { id: 'vers', name: 'Versorgung', wer: 'S3, S4, Betreuung', ab: null, n: [] },
  ];
  const C = { raum: 'fue', auf: null, etb: false, stelle: null }, raum = () => RAUM.find((r) => r.id === C.raum), neuIn = (r) => (r.ab == null ? 0 : r.n.length - r.ab);
  Object.defineProperty(ZAEHLER, 'chat', { enumerable: true, get: () => RAUM.reduce((s, r) => s + neuIn(r), 0) });
  const zu = () => { C.auf = null; C.etb = false; };
  Object.assign(TUN, {
    'chat.raum': (id) => { raum().ab = null; C.raum = id; zu(); C.stelle = null; if (id !== 'fue') eingangWeg('Chat'); return '#chat-text'; },
    'chat.auf': (i) => { const g = C.auf === +i; zu(); if (!g) C.auf = +i; return `[data-t="chat.auf|${i}"]`; },
    'chat.antwort': (i) => { W['chat-text'] = `@${raum().n[i].von} `; zu(); C.stelle = null; return '#chat-text'; },
    'chat.senden': () => { const t = (W['chat-text'] || '').trim(), r = raum(); if (!t) return '#chat-text'; if (!S.netz) { melde('Senden geht erst mit Netz, der Text bleibt stehen'); return '#chat-text'; } const m = { zeit: S.jetzt, von: 'S3', text: t }; r.n.push(m); r.ab = null; if (r.id === 'fue') eingangWeg('Chat'); W['chat-text'] = ''; zu(); C.stelle = null;
      if (r.id === 'fue' && !r.antwort) { r.antwort = true; setTimeout(() => { if (!r.n.includes(m)) return; r.n.push({ zeit: S.jetzt, von: 'S4', text: 'Verstanden, danke.' }); if (S.seite !== 'chat' || C.raum !== 'fue') r.ab = r.n.length - 1; male(); }, 1800); }
      return '#chat-text'; },
    'chat.weg': (i) => { const r = raum(), m = r.n.splice(+i, 1)[0]; zu(); melde('Nachricht gelöscht', () => r.n.splice(+i, 0, m)); return '#chat-text'; },
    'chat.etb': (i) => { C.etb = true; W['chat.was'] = raum().n[i].text.replace(/^@\S+ /, ''); W['chat.art'] = 'Meldung'; return '#chat\\.was'; },
    'chat.lassen': () => { C.etb = false; },
    'chat.eintragen': (i) => { const m = raum().n[i], t = (W['chat.was'] || '').trim(), art = W['chat.art'] || 'Meldung', allein = art === 'Entscheidung' || art === 'Lage'; if (!t) return '#chat\\.was'; const n = trage(art, allein ? 'Einsatzleitung' : `${m.von === 'EL' ? 'Einsatzleitung' : m.von} an Einsatzleitung`, t, m.zeit), nr = S.nr - 1; m.nr = nr; C.etb = false; melde(`Übernommen mit Zeit ${uhr(m.zeit)}. ${n}.`, () => { delete m.nr; trage('Meldung', 'Einsatzleitung', `Rücknahme zu Nr. ${nr}: ${t}`); }); },
    'chat.auftrag': (i) => { const t = raum().n[i].text.replace(/^@\S+ /, ''); gehe('auftraege'); W['na.was'] = ''; TUN['auftraege.neu']?.(); W['na.was'] = t; return '.platz h3'; },
    'chat.anlegen': () => { S.offen = 'raum'; return '#raum\\.name'; },
    'chat.neu': () => { const n = (W['raum.name'] || '').trim(); if (!n) return '#raum\\.name'; const r = { id: `r${RAUM.length}`, name: n, ab: null, n: [] }, alt = C.raum; RAUM.push(r); C.raum = r.id; W['raum.name'] = ''; S.offen = null; zu(); melde(`Raum ${n} angelegt`, () => { RAUM.splice(RAUM.indexOf(r), 1); C.raum = alt; }); return '#chat-text'; },
  });
  const mitAn = (t) => esc(t).replace(/@(\w+)/g, '<b>@$1</b>');
  const nachricht = (r, m, i) => {
    const v = r.n[i - 1], kopf = !v || v.von !== m.von || min(m.zeit) - min(v.zeit) > 5 || r.ab === i, ich = m.von === 'S3', an = /@S3/.test(m.text), auf = C.auf === i;
    return `${r.ab === i ? `<div style="display:flex;align-items:center;gap:1em;padding:calc(var(--b)*.9) 0 0" class="fett"><span>Neu, ${neuIn(r)}</span><i style="flex:1;height:2px;background:var(--rand)"></i></div>` : ''}<article style="padding:${auf ? 'calc(var(--b)*.5) calc(var(--b)*.7)' : `${kopf ? 'calc(var(--b)*.7)' : '2px'} calc(var(--b)*.7) 0`};margin-inline:calc(var(--b)*-.7)${auf ? ';background:var(--blatt);margin-top:calc(var(--b)*.4)' : ''}${an ? ';box-shadow:inset 5px 0 var(--text)' : ''}">
    <button type="button" data-t="chat.auf|${i}" aria-expanded="${auf}" style="display:grid;grid-template-columns:3.6em minmax(0,1fr);gap:0 .6em;width:100%;text-align:left;background:none;border:0;padding:3px 0;cursor:pointer;border-radius:7px">${kopf ? `<span class="neben">${uhr(m.zeit)}</span><span><b>${m.von === 'EL' ? 'Einsatzleitung' : m.von}</b> <span class="neben">${esc(NAME[m.von] || '')}${ich ? ', dieser Platz' : ''}</span></span>` : ''}<span style="grid-column:2;max-width:66ch;font-size:calc(var(--b)*1.1)">${mitAn(m.text)}</span></button>
    ${m.nr && !auf ? `<div style="padding-left:4.2em">${verweis(`Nr. ${m.nr} im Tagebuch`, `gehe|etb:${m.nr}`)}</div>` : ''}
    ${auf ? `<div class="stapel dicht" style="padding:calc(var(--b)*.5) 0 0 ${schmal() ? 0 : '4.2em'};max-width:46em">${C.etb ? `${wahl('chat.art', 'Art', ['Meldung', 'Anordnung', 'Entscheidung', 'Lage'], { stumm: true })}${feld('chat.was', `Wortlaut, Zeit ${uhr(m.zeit)}`, { art: 'lang' })}<div class="reihe">${taste('Ins Tagebuch eintragen', `chat.eintragen|${i}`, { haupt: true, netz: true })}${taste('Abbrechen', 'chat.lassen')}</div>` : `<div class="reihe">${ich ? '' : taste('Antworten', `chat.antwort|${i}`)}${m.nr ? verweis(`Nr. ${m.nr} im Tagebuch`, `gehe|etb:${m.nr}`) : taste('Ins Tagebuch', `chat.etb|${i}`)}${taste('Auftrag daraus erteilen', `chat.auftrag|${i}`)}${ich ? taste('Löschen', `chat.weg|${i}`, { still: true }) : ''}</div>`}</div>` : ''}</article>`;
  };
  seite('chat', {
    bereich: 'Kommunikation', name: 'Chat', form: 'Strom', heute: 'chat', schreib: false, ganz: true,
    inhalt() {
      const r = raum(), breit = !schmal(), voll = !!(W['chat-text'] || '').trim() && !C.etb;
      const raeume = breit ? `<nav aria-label="Räume" style="overflow:auto;padding:0 calc(var(--b)*.4) var(--b) calc(var(--b)*1.4);border-right:1px solid var(--fuge)"><ul style="padding-inline:calc(var(--b)*.6)">${RAUM.map((x) => { const l = x.n[x.n.length - 1], n = x === r && x.ab == null ? 0 : neuIn(x); return zeile({ titel: esc(x.name), dazu: l ? klemme(1, `${l.von === 'EL' ? 'Einsatzleitung' : l.von}: ${esc(l.text)}`) : 'noch leer', rechts: n ? `<b aria-label="${n} neu" style="font-size:var(--t2);background:var(--text);color:var(--raum);min-width:1.7em;text-align:center;line-height:1.7">${n}</b>` : '', tun: `chat.raum|${x.id}`, ist: x === r }).replace('style="', 'style="').replace('<li class="zeile"', '<li class="zeile" style="grid-template-columns:0 minmax(0,1fr) auto 0;gap:2px 6px"'); }).join('')}</ul>${S.offen === 'raum' ? `<form data-form="chat.neu" class="stapel dicht" style="padding:var(--b) 0">${feld('raum.name', 'Name des Raums')}<div class="reihe">${taste('Raum anlegen', 'chat.neu')}${taste('Abbrechen', 'angabe.nein', { still: true })}</div></form>` : `<div style="padding-top:calc(var(--b)*.8)">${taste('Raum anlegen', 'chat.anlegen', { still: true })}</div>`}</nav>` : `<div style="padding:0 16px 8px;overflow-x:auto"><div class="wahl" role="group" aria-label="Räume" style="flex-wrap:nowrap;width:max-content">${RAUM.map((x) => `<button type="button" data-t="chat.raum|${x.id}" aria-pressed="${x === r}" style="white-space:nowrap">${esc(x.name)}${x !== r && neuIn(x) ? ` <b>${neuIn(x)}</b>` : ''}</button>`).join('')}</div></div>`;
      return `<div style="height:0;min-height:100%;display:grid;grid-template-columns:${breit ? `calc(var(--b)*18) ${SPALTEN}` : SPALTEN};grid-template-rows:${breit ? SPALTEN : `auto ${SPALTEN}`}">${raeume}
      <div style="display:grid;grid-template-rows:${beruehrt() ? '' : 'auto '}minmax(0,1fr) auto;min-height:0">${beruehrt() ? '' : `<div class="titelz" style="padding:calc(var(--b)*.5) calc(var(--b)*2);border-bottom:1px solid var(--fuge)"><h3>${esc(r.name)}</h3><span class="neben">${esc(r.wer || 'S3')}</span></div>`}<div id="chat-strom" tabindex="-1" style="overflow:auto;padding:0 calc(var(--b)*${breit ? 2 : 1.2});scrollbar-width:thin;display:grid;align-content:end;min-height:0"><div style="padding-bottom:var(--b)">${r.n.length ? r.n.map((m, i) => nachricht(r, m, i)).join('') : zustand('leer', 'Noch nichts geschrieben')}</div></div>
      <form data-form="chat.senden" style="padding:calc(var(--b)*.6) calc(var(--b)*${breit ? 2 : 0.9}) calc(var(--b)*.9);border-top:1px solid var(--fuge);display:grid;gap:6px"><label for="chat-text" class="neben">An ${esc(r.name)}, nicht ins Tagebuch</label><div style="display:flex;gap:var(--a)"><input class="feld" id="chat-text" data-w="chat-text" autocomplete="off" placeholder="Nachricht" value="${esc(W['chat-text'] || '')}">${breit ? taste('Datei anhängen', 'nichts|Datei', { nur: IKON.datei, still: true }) : ''}${taste('Senden', 'chat.senden', { haupt: voll })}</div></form></div></div>`;
    },
  });
  document.addEventListener('input', (ev) => { if (ev.target.id === 'chat-text' && !C.etb) ev.target.closest('form').querySelector('[data-t="chat.senden"]').classList.toggle('haupt', !!ev.target.value.trim()); });
  document.addEventListener('scroll', (ev) => { if (ev.target.id === 'chat-strom') { const n = ev.target; C.stelle = n.scrollHeight - n.clientHeight - n.scrollTop < 8 ? null : n.scrollTop; } }, true);
  document.addEventListener('gemalt', () => { const n = el('chat-strom'); if (n) n.scrollTop = C.stelle ?? 1e6; });

  /* ================= Informationstelefon, Form Erfassung mit Mitlesen ================= */
  const ANLIEGEN = ['Auskunft', 'Vermisst', 'Hinweis', 'Hilfeangebot', 'Beschwerde', 'Presse', 'Sonstiges'];
  const ANRUF = [
    { zeit: 1704, art: 'Vermisst', text: 'Sucht ihre Mutter, 88 Jahre, Mühlbachweg 30.', folge: ['V-002 gefunden', 'gehe|vermisste:V-002'], rueck: 1731 },
    { zeit: 1742, art: 'Auskunft', text: 'Fragt, ob der Mühlbachweg wieder befahrbar ist.' },
    { zeit: 1751, art: 'Hinweis', text: 'Baum liegt quer über der Bachstraße, kein Durchkommen.' },
    { zeit: 1810, art: 'Auskunft', text: 'Will wissen, ob ihr Mann in der Gesamtschule ist.', name: 'Frau Beispiel', nr: '0170 0000102', rueck: true },
    { zeit: 1833, art: 'Hilfeangebot', text: 'Bietet zwei Notstromgeräte an, Abholung in der Kirchstraße.' },
    { zeit: 1846, art: 'Presse', text: 'Tageblatt fragt nach der Zahl der Evakuierten.', name: 'Herr Muster', nr: '0170 0000103', rueck: true },
    { zeit: 1851, art: 'Auskunft', text: 'Fragt nach einer Unterkunft, an die Gesamtschule verwiesen.' },
  ].map((x, i) => ({ id: `a${i}`, ...x }));
  /* Telefon 2 schreibt mit, hier wird mitgelesen. Der Text wächst, solange das Gespräch läuft. */
  const LIVE = { zeit: 1854, wer: 'R. Platzhalter', platz: 'Telefon 2', wort: 25, text: 'Busfahrer der Linie 4: gegen 1715 stieg an der Fußgängerbrücke ein Mädchen ein, etwa acht Jahre, allein. Es wirkte durchnässt und wollte zur Sporthalle Nord. Es trug gelbe Gummistiefel und eine rote Regenjacke. An der Haltestelle Nordring ist es ausgestiegen, eine Frau hat es mitgenommen.'.split(' ') };
  /* Merkmale der Vermisstmeldung V-001. Zwei Treffer genügen für den Hinweis, den Schluss zieht ein Mensch. */
  const MERKMAL = [[/\b(mädchen|enkelin|tochter)\b/i, 'Mädchen'], [/\b(etwa |ungefähr |ca\. )?(acht|8)( jahre| ?j\b)/i, 'etwa 8 Jahre'], [/\bzöpfe\w*/i, 'Zöpfe'], [/\bgelbe\w* (gummi)?stiefel\w*/i, 'gelbe Stiefel'], [/\brote\w* (regen)?jacke/i, 'rote Jacke'], [/\b(fußgängerbrücke|mühlbachweg)\b/i, 'Ende der Spur']];
  const treffer1 = (t) => MERKMAL.filter(([r]) => r.test(t)).map((x) => x[1]), liveText = () => LIVE.text.slice(0, LIVE.wort).join(' ');
  const hebe = (t) => MERKMAL.reduce((s, [r]) => s.replace(r, (w) => `<b style="background:var(--hoch);padding:.05em .15em">${w}</b>`), esc(t));
  const formText = () => (W['it.text'] || '').trim(), offenR = () => ANRUF.filter((a) => a.rueck === true);
  setInterval(() => { if (S.seite !== 'infotelefon' || LIVE.wort >= LIVE.text.length) return; const alt = treffer1(liveText()).length; LIVE.wort++; const n = el('it-live'); if (n) n.innerHTML = hebe(liveText()); if (treffer1(liveText()).length !== alt) male(); }, 420);
  let itAlt = ''; document.addEventListener('input', (ev) => { if (ev.target.id !== 'it.text') return; const s = `${!!formText()}${treffer1(formText()).length > 1}`; if (s !== itAlt) { itAlt = s; male(); } });
  const leere = () => { ['art', 'text', 'name', 'nr', 'rueck'].forEach((k) => delete W[`it.${k}`]); itAlt = ''; };
  Object.assign(TUN, {
    'infotelefon.fest': () => { const t = formText(), art = W['it.art']; if (!t) return '#it\\.text'; if (!art) { melde('Es fehlt das Anliegen'); return '[data-wahl="it.art"]'; } const merk = Object.fromEntries(['art', 'text', 'name', 'nr', 'rueck'].map((k) => [`it.${k}`, W[`it.${k}`]])), a = { id: `a${ANRUF.length}`, zeit: S.jetzt, art, text: t, name: W['it.name'] || '', nr: W['it.nr'] || '', rueck: W['it.rueck'] === 'ja', neu: true, v1: treffer1(t).length > 1 }; ANRUF.forEach((x) => (x.neu = false)); ANRUF.push(a); leere(); melde(`Anruf festgehalten${a.rueck ? ', Rückruf steht offen' : ''}`, () => { ANRUF.splice(ANRUF.indexOf(a), 1); Object.assign(W, merk); }); return '[data-wahl="it.art"]'; },
    'infotelefon.rueck': (id) => { const a = ANRUF.find((x) => x.id === id); a.rueck = S.jetzt; melde(`Rückruf an ${a.name || a.nr || 'den Anrufer'} erledigt`, () => { a.rueck = true; }); },
    'infotelefon.waehlen': (nr) => melde(`${nr} kopiert`),
    'infotelefon.suche': (id) => { const live = id === 'live', a = live ? LIVE : ANRUF.find((x) => x.id === id), t = live ? 'Mädchen, etwa acht Jahre, durchnässt, gegen 1715 an der Fußgängerbrücke allein in den Bus zur Sporthalle Nord gestiegen.' : a.text; buche('Hinweis zu V-001 liegt bei der Suche', ['Meldung', 'Informationstelefon an Personensuche', `Hinweis zu V-001: ${t}`], () => { a.geg = null; }); a.geg = [S.jetzt, S.nr - 1]; },
    'infotelefon.nein': () => { LIVE.nein = true; melde('Kein Bezug zu V-001', () => { LIVE.nein = false; }); },
    'infotelefon.meldung': (id) => { const a = ANRUF.find((x) => x.id === id); const n = trage('Meldung', 'Informationstelefon an Einsatzleitung', a.text), nr = S.nr - 1; ETB[ETB.length - 1].eingang = true; M[nr] = { weg: 'Telefon' }; a.folge = [`Meldung Nr. ${nr}`, `gehe|meldungen:${nr}`]; melde(`Als Meldung weitergegeben, ohne Namen. ${n}.`, () => { a.folge = null; ETB.find((q) => q.nr === nr).eingang = false; delete M[nr]; trage('Meldung', 'Einsatzleitung', `Rücknahme zu Nr. ${nr}: ${a.text}`); }); },
    'infotelefon.vermisst': (id) => { const a = ANRUF.find((x) => x.id === id); W['vn.aussehen'] = a.text; if (/\d{1,2}(?= Jahre)/.test(a.text)) W['vn.alter'] = a.text.match(/\d{1,2}(?= Jahre)/)[0]; gehe('vermisste:neu'); },
  });
  /* Hinweis auf V-001: woran es liegt, dann der eine Schritt */
  const bezug = (id, t, geg) => { const m = treffer1(t); if (geg) return `<div class="reihe" style="gap:.4em 1em"><b>${geg[0]} an die Suche gegeben</b>${verweis('Abgleich öffnen', 'gehe|vermisste:V-001')}</div>`; return m.length < 2 ? '' : naechst({ ton: 'gelb', satz: 'Passt zu V-001, Mädchen, 8 Jahre', wort: `${m.length} Merkmale`, dazu: esc(m.join(', ')), tasten: id ? `${taste('Hinweis an die Suche geben', `infotelefon.suche|${id}`, { haupt: !schmal() && !formText(), netz: true })}${taste('Passt nicht', 'infotelefon.nein')}` : '' }).replace('class="naechst gelb"', `class="naechst gelb" style="grid-template-columns:${SPALTEN}"`).replace('class="tun"', 'class="tun" style="justify-content:flex-start"'); };
  const schritt = (a) => (a.geg ? verweis(`${a.geg[0]} an die Suche`, 'gehe|vermisste:V-001') : a.folge ? verweis(...a.folge) : a.v1 ? taste('An die Suche geben', `infotelefon.suche|${a.id}`, { netz: true }) : a.art === 'Hinweis' ? taste('Als Meldung weitergeben', `infotelefon.meldung|${a.id}`, { netz: true }) : a.art === 'Vermisst' ? taste('Vermisst melden', `infotelefon.vermisst|${a.id}`) : '');
  seite('infotelefon', {
    bereich: 'Kommunikation', name: 'Informationstelefon', kurz: 'Infotelefon', form: 'Erfassung', heute: 'infotelefon', schreib: false, mehr: [['Vermisste und Abgleich', 'gehe|vermisste']],
    haupt: () => (schmal() ? ['Anruf festhalten', 'infotelefon.fest'] : null),
    inhalt() {
      const t = formText(), q = W['it.frage'], l = ANRUF.filter((a) => (!q || a.art === q) && gesucht('it', a.text, a.name || '', a.nr || '', a.art)).slice().reverse(), r = offenR(), m = treffer1(t).length > 1, liveM = !LIVE.nein && treffer1(liveText()).length > 1;
      const erfassen = `<section class="stapel" style="gap:calc(var(--b)*.9)"><div class="titelz"><h3>Neuer Anruf</h3><span class="neben">${uhr(S.jetzt)}, Telefon 1</span></div>
      ${wahl('it.art', 'Anliegen', ANLIEGEN, { stumm: true })}
      ${feld('it.text', 'Worum geht es?', { art: 'lang' })}
      ${m ? bezug('', t) : ''}
      <div style="display:grid;grid-template-columns:${schmal() ? SPALTEN : 'repeat(2,minmax(0,1fr))'};gap:calc(var(--b)*.8)">${feld('it.name', 'Name')}${feld('it.nr', 'Nummer', { art: 'zahl' })}</div>
      <div class="reihe" style="justify-content:space-between">${wahl('it.rueck', 'Rückruf', [['ja', 'Möchte zurückgerufen werden']], { stumm: true })}${schmal() && !S.quittung ? '' : taste('Anruf festhalten', 'infotelefon.fest', { haupt: !!t })}</div></section>`;
      const mit = `<section class="stapel dicht"><div class="titelz"><h3>${LIVE.platz} schreibt mit</h3><span class="neben">${LIVE.wer}, seit ${vor(LIVE.zeit)}</span></div><p id="it-live" class="t3" style="line-height:1.45;background:var(--tief);padding:calc(var(--b)*.8)${S.licht === 'tag' ? ';box-shadow:inset 0 0 0 1px var(--fuge)' : ''}">${hebe(liveText())}</p>${LIVE.geg ? bezug('live', '', LIVE.geg) : liveM ? bezug('live', liveText()) : ''}</section>`;
      const rueck = `<section class="gruppe"><header><h3>${r.length ? `Rückrufe offen, ${r.length}` : 'Kein Rückruf offen'}</h3></header><ul>${r.map((a) => zeile({ links: `<b>${vor(a.zeit)}</b>`, titel: `${esc(a.name || 'ohne Namen')}`, dazu: `${a.nr ? `${verweis(a.nr, `infotelefon.waehlen|${a.nr}`)}, ` : ''}${esc(a.art)}`, taste: taste('Rückruf erledigt', `infotelefon.rueck|${a.id}`, { netz: true }) })).join('')}</ul></section>`;
      return `<div class="zwei gleich">${erfassen}<div class="stapel" style="gap:calc(var(--b)*1.3)">${mit}${rueck}</div></div>
      <section class="stapel dicht">${fragen('it', ANLIEGEN.map((a) => [a, ANRUF.filter((x) => x.art === a).length, a]).filter((x) => x[1]), { suche: 'Anruf' })}<div>${liste([{ zeilen: l.map((a) => zeile({ neu: a.neu, links: `<b>${uhr(a.zeit)}</b>`, titel: esc(a.art), dazu: `${esc(a.text)}${a.name ? ` ${esc(a.name)}` : ''}`, rechts: a.rueck === true ? stand('ruhig', 'Rückruf offen') : a.rueck ? `<span class="neben">zurückgerufen ${uhr(a.rueck)}</span>` : '', taste: schritt(a) })) }])}</div></section>`;
    },
  });

  /* ================= Fernmeldewesen, Form Tabelle mit Akte ================= */
  const NETZE = [['TMO 311_F', 'Leitstelle'], ['DMO 412', 'Führung und Sanitätsdienst'], ['DMO 413', 'Betreuung'], ['DMO 414', 'Logistik'], ['DMO 415', 'Personensuche']], RK = 'Rotkreuz Musterstadt ';
  /* ea: gehört zu. mit: weitere Netze, 'l' leitet, 't' spricht mit, 'h' hört mit. Abschnitte teilen sich Rufname und Sprechgruppe mit der Führungsorganisation (A['fo.…']). */
  const ST = [
    { id: 'fue', z: 'elw', name: 'Führungsstelle', key: { ruf: 'ed.ruf' }, ruf: '', tmo: 'DMO 412', rolle: 'l', mit: { 'TMO 311_F': 't', 'DMO 413': 'h', 'DMO 415': 'h' }, tel: '0170 0000101', ersatz: 'Melder' },
    { id: 'leit', name: 'Leitstelle Musterstadt', aussen: true, ruf: 'Leitstelle Musterstadt', tmo: 'TMO 311_F', rolle: 'l', tel: '0170 0000100', ersatz: 'Telefon', takt: 'stündlich, nächste 1903', gehoert: 1804 },
    { id: 'sani', z: 'san', name: 'Sanitätsdienst', ab: 'EA 1', ruf: `${RK}1/10-1`, tmo: 'DMO 412', tel: '0170 0000104', ersatz: 'Telefon', takt: 'alle 30 min', u: 'san' },
    { id: 'uhs', z: 'uhs', name: 'UHS Turnhalle', ab: 'EA 1.1', ea: 'sani', ruf: `${RK}1/64-1`, tmo: 'DMO 412', tel: '0170 0000111', ersatz: 'Telefon', takt: 'bei jeder Änderung', u: 'uhsg' },
    { id: 'san', ea: 'sani', ruf: `${RK}1/12-1`, tmo: 'DMO 412', tel: '0170 0000112' }, { id: 'rett', ea: 'sani', ruf: `${RK}1/83-1`, tmo: 'DMO 412', tel: '' }, { id: 'sg2', ea: 'sani', ruf: '', tmo: '', tel: '' },
    { id: 'betreu', z: 'betr', name: 'Betreuung', ab: 'EA 2', ruf: `${RK}1/20-1`, tmo: 'DMO 413', rolle: 'l', tel: '0170 0000120', ersatz: 'Telefon', takt: 'stündlich', u: 'betr' }, { id: 'betr', ea: 'betreu', ruf: `${RK}1/19-1`, tmo: 'DMO 413', tel: '0170 0000119' },
    { id: 'logi', z: 'log', name: 'Logistik', ab: 'EA 3', ruf: `${RK}1/30-1`, tmo: '', rolle: 'l', tel: '', ersatz: '', takt: '', u: 'erk' }, { id: 'erk', ea: 'logi', ruf: '', tmo: '', tel: '0170 0000130' }, { id: 'log', ea: 'logi', ruf: `${RK}1/93-1`, tmo: '', tel: '0170 0000193' },
    { id: 'suche', z: 'rh', name: 'Personensuche', ab: 'EA 4', ruf: `${RK}1/40-1`, tmo: 'DMO 415', rolle: 'l', tel: '0170 0000140', ersatz: 'Melder zur Fußgängerbrücke', takt: 'alle 15 min', u: 'rh' }, { id: 'rh', ea: 'suche', ruf: `${RK}1/41-1`, tmo: 'DMO 415', tel: '0170 0000141' }, { id: 'rh1', ea: 'suche', ruf: `${RK}1/41-2`, tmo: 'DMO 415', tel: '' }, { id: 'rh2', ea: 'suche', ruf: `${RK}1/41-3`, tmo: 'DMO 415', tel: '' }, { id: 'rhm', ea: 'suche', ruf: `${RK}1/41-4`, tmo: 'DMO 415', tel: '0170 0000144' },
    { id: 'stadt', name: 'Stadt Musterstadt', nurTel: true, aussen: true, tel: '0170 0000160', ersatz: 'E-Mail', takt: 'zur Lagebesprechung' }, { id: 'kh', name: 'Krankenhaus Musterstadt', nurTel: true, aussen: true, tel: '0170 0000170', ersatz: 'über die Leitstelle', takt: 'vor jedem Transport', gehoert: 1828 },
  ].map((s) => { const u = !s.name && e(s.id); return { ...s, name: s.name || rein(u.name), z: s.z || u?.z || '' }; });
  const st = (id) => ST.find((s) => s.id === id), key = (s, k) => s.key?.[k] || `${s.ab ? 'fo' : 'fm'}.${s.id}.${k}`, w = (s, k) => A[key(s, k)] ?? s[k] ?? '';
  const FUNK = ST.filter((s) => !s.nurTel), PFLICHT = ['tmo', 'ruf', 'tel'], fehlt = (s) => (s.nurTel ? [] : PFLICHT.filter((k) => !w(s, k))), luecken = () => FUNK.reduce((n, s) => n + fehlt(s).length, 0);
  const rolle = (s, n) => (w(s, 'tmo') === n ? s.rolle || 't' : s.mit?.[n] || ''), ROLLE = { l: 'leitet', t: 'spricht mit', h: 'hört mit' }, EAWORT = (s) => s.ab || (s.ea ? `${st(s.ea).ab} ${st(s.ea).name}` : s.aussen ? 'Externe Stelle' : 'Einsatzleitung'), kurzR = (r) => r.replace(RK, '');
  const FASS = { nr: 2, seit: 1720, neu: [[1755, 'Erkundungstrupp Mühlbach aufgenommen'], [1733, 'UHS Turnhalle auf DMO 412']] };
  const ohneNetz = () => FUNK.filter((s) => !w(s, 'tmo')), stumm = () => FUNK.filter((s) => !w(s, 'tmo') && !w(s, 'tel'));
  /** Sprechgruppe vergeben, ein Eintrag für alle Stellen zusammen */
  const vergib = (ids, g) => { const l = ids.map(st), alt = l.map((s) => A[key(s, 'tmo')]), fn = [...FASS.neu], an = l.length === 1 ? l[0].name : `${l[0].name}, ${l.slice(1).map((s) => s.name).join(', ')}`; l.forEach((s) => (A[key(s, 'tmo')] = g)); FASS.neu.unshift([S.jetzt, `${an} auf ${g}`]); buche(`${g} an ${l.length === 1 ? an : `${ZAHLWORT[l.length].toLowerCase()} Stellen`} vergeben`, ['Anordnung', `Einsatzleitung an ${an}`, `Ab sofort Sprechgruppe ${g}.`], () => { l.forEach((s, i) => { if (alt[i] === undefined) delete A[key(s, 'tmo')]; else A[key(s, 'tmo')] = alt[i]; }); FASS.neu = fn; }); };
  Object.assign(TUN, {
    'fernmeldewesen.alle': (x) => { const [g, ids] = x.split(':'); vergib(ids.split(','), g); return '.inhalt .naechst .taste'; },
    'fernmeldewesen.gruppe': (g) => { delete W['fm.tmo']; if (w(st(S.akte), 'tmo') !== g) vergib([S.akte], g); },
    'fernmeldewesen.naechste': (id) => { S.akte = id; S.offen = null; return '.platz .angaben .verweis'; },
    'fernmeldewesen.aus': () => { const alt = { ...FASS }, ab = W['fm.ab'] || uhr(S.jetzt); Object.assign(FASS, { nr: FASS.nr + 1, seit: +ab, neu: [] }); S.akte = null; buche(`Fassung ${FASS.nr} ausgegeben`, ['Anordnung', 'Einsatzleitung an alle Stellen', `Fernmeldeplan Fassung ${FASS.nr} gilt ab ${ab}.${ohneNetz().length ? ` Ohne Sprechgruppe: ${ohneNetz().map((s) => s.name).join(', ')}.` : ''}`], () => Object.assign(FASS, alt)); return '.ort h2 button'; },
  });
  /* Der Funkplan als Netzbild: jede Sprechgruppe ist ein Strang, der die Stellen verbindet, die darauf sprechen. */
  const knoten = (r) => `<i aria-hidden="true" style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);border-radius:50%;box-sizing:border-box;${{ l: 'width:22px;height:22px;background:var(--text);box-shadow:0 0 0 4px var(--raum),0 0 0 6px var(--text)', t: 'width:16px;height:16px;background:var(--text)', h: 'width:16px;height:16px;background:var(--raum);border:3px solid var(--rand)' }[r]}"></i>`;
  const netzbild = (l) => {
    const sp = NETZE.map(([n]) => { const i = l.map((s, k) => (rolle(s, n) ? k : -1)).filter((k) => k >= 0); return [i[0], i[i.length - 1]]; }), mitTel = !S.akte;
    const zelle = (s, k, j) => { const n = NETZE[j][0], r = rolle(s, n), [a, b] = sp[j]; return `<td style="position:relative;padding:0"${r ? ` title="${n}: ${ROLLE[r]}"` : ''}>${a !== b && k >= a && k <= b ? `<i aria-hidden="true" style="position:absolute;left:calc(50% - 1.5px);width:3px;background:var(--rand);top:${k === a ? '50%' : '-1px'};bottom:${k === b ? '50%' : 0}"></i>` : ''}${r ? knoten(r).replace('aria-hidden="true"', `role="img" aria-label="${n}: ${ROLLE[r]}"`) : ''}</td>`; };
    return `<table class="tab" style="table-layout:fixed"><colgroup><col style="width:${mitTel ? '27%' : '33%'}"><col style="width:${mitTel ? 11 : 13}%">${NETZE.map(() => '<col>').join('')}${mitTel ? '<col style="width:13%">' : ''}</colgroup><thead><tr><th>Stelle</th><th>Rufname</th>${NETZE.map(([n, was]) => `<th style="text-align:center;padding:0 4px 8px;line-height:1.15"><span style="color:var(--text)">${n}</span><br><span class="t1 eng" style="font-weight:400">${was}</span></th>`).join('')}${mitTel ? '<th style="padding-left:1em">Telefon</th>' : ''}</tr></thead><tbody>${l.map((s, k) => { const ohne = !w(s, 'tmo'); return `<tr data-t="gehe|fernmeldewesen:${s.id}"${S.akte === s.id ? ' aria-current="true"' : ''}><td style="padding-block:calc(var(--b)*.25);vertical-align:middle"><span style="display:flex;align-items:center;gap:.55em;min-height:calc(var(--ziel) - 4px);line-height:1.15;padding-left:${s.ea ? '1.5em' : 0}">${s.z ? zeichen(s.z).replace('class="z"', 'class="z" style="width:1.6em;height:1.6em"') : ''}${verweis(s.name, `gehe|fernmeldewesen:${s.id}`).replace('class="verweis"', `class="verweis" style="font-weight:${s.ea && !s.ab ? 400 : 700}"`)}</span></td><td style="padding-block:0;vertical-align:middle">${w(s, 'ruf') ? kennung(s.id === 'leit' ? 'Leitstelle' : kurzR(w(s, 'ruf'))) : '<span class="neben">fehlt</span>'}</td>${NETZE.map((_, j) => (ohne && !j ? zelle(s, k, j).replace(/<\/td>$/, `<span style="position:absolute;z-index:1;top:0;bottom:0;left:0;width:${NETZE.length * 100}%;display:grid;place-items:center"><span style="background:var(--raum);display:flex">${stand(w(s, 'tel') ? 'fehlt' : 'gelb', w(s, 'tel') ? 'Sprechgruppe fehlt' : 'weder Funk noch Telefon')}</span></span></td>`) : zelle(s, k, j))).join('')}${mitTel ? `<td style="padding:0 0 0 1em;vertical-align:middle">${w(s, 'tel') ? esc(w(s, 'tel')) : '<span class="neben">fehlt</span>'}</td>` : ''}</tr>`; }).join('')}</tbody></table>
    <div class="reihe neben" style="gap:.4em 1.6em">${['l', 't', 'h'].map((r) => `<span style="display:inline-flex;align-items:center;gap:.7em"><span style="position:relative;width:26px;height:26px">${knoten(r)}</span>${ROLLE[r]}</span>`).join('')}</div>`;
  };
  const planListe = (l) => `<ul>${l.map((s) => zeile({ links: s.z ? zeichen(s.z) : '', titel: esc(s.name), dazu: [w(s, 'ruf') ? kennung(kurzR(w(s, 'ruf'))) : 'Rufname fehlt', w(s, 'tmo') || '', w(s, 'tel') || ''].filter(Boolean).join(', '), stand: w(s, 'tmo') ? '' : stand(w(s, 'tel') ? 'fehlt' : 'gelb', w(s, 'tel') ? 'Sprechgruppe fehlt' : 'weder Funk noch Telefon'), tun: `gehe|fernmeldewesen:${s.id}`, ist: S.akte === s.id })).join('')}</ul>`;
  /* Kommunikationsplan: welcher Weg zuerst, welcher danach, wann gemeldet wird */
  const wege = (l) => {
    const zuerst = (s) => (s.nurTel ? 'Telefon' : w(s, 'tmo') || ''), dann = (s) => { const x = A[`fm.${s.id}.ersatz`] ?? s.ersatz; return x === 'Telefon' && !w(s, 'tel') ? '' : x; }, da = (s) => (s.u ? Math.max(e(s.u).rm || 0, ...EINHEITEN.filter((u) => u.ober === s.u).map((u) => u.rm || 0)) : s.gehoert), f = stand('fehlt', 'fehlt');
    const kern = l.filter((s) => s.id !== 'fue' && (s.ab || s.aussen));
    if (schmal()) return `<ul>${kern.map((s) => zeile({ links: s.z ? zeichen(s.z) : '', titel: esc(s.name), dazu: `${zuerst(s) || 'Sprechgruppe fehlt'}, sonst ${esc(dann(s)) || 'kein Ersatz'}<br>${esc(s.takt) || 'keine Meldezeit'}${da(s) ? `, zuletzt vor ${vor(da(s))}` : ''}`, tun: `gehe|fernmeldewesen:${s.id}`, ist: S.akte === s.id })).join('')}</ul>`;
    const gr = [['Abschnitte', kern.filter((s) => !s.aussen)], ['Nach außen', kern.filter((s) => s.aussen)]];
    return tabelle(['Stelle', 'Zuerst', 'Wenn das ausfällt', 'Meldet sich', 'Zuletzt gehört'], gr.flatMap(([, x]) => x.map((s) => ({ tun: `gehe|fernmeldewesen:${s.id}`, ist: S.akte === s.id, z: [`<span class="wort">${s.z ? zeichen(s.z) : '<span class="z"></span>'}${verweis(s.name, `gehe|fernmeldewesen:${s.id}`)}</span>`, zuerst(s) ? `<b>${zuerst(s)}</b>${s.nurTel ? ` <span class="neben">${w(s, 'tel')}</span>` : ''}` : f, dann(s) ? `${esc(dann(s))}${dann(s) === 'Telefon' ? ` <span class="neben">${w(s, 'tel')}</span>` : ''}` : f, esc(s.takt) || f, da(s) ? `vor ${vor(da(s))}` : '<span class="neben">noch nie</span>'] }))));
  };
  /* Fernmeldeskizze: durchgezogen Funk, gepunktet Telefon, gestrichelt fehlt */
  const skizze = () => {
    const ab4 = ['sani', 'betreu', 'logi', 'suche'].map(st), klein = (s) => `<li>${verweis(s.name, `gehe|fernmeldewesen:${s.id}`)}</li>`, netz = (s) => w(s, 'tmo'), schild = (s) => (netz(s) ? `<b class="t1" style="background:var(--text);color:var(--raum);padding:3px 8px;white-space:nowrap">${netz(s)}</b>` : `<span style="background:var(--karte)">${stand('fehlt', 'Sprechgruppe fehlt')}</span>`);
    if (schmal()) return `<div style="display:grid;gap:0">${['leit', 'stadt', 'kh'].map(st).map((s) => `<div style="display:flex;justify-content:space-between;gap:1em;padding:8px 0;border-top:1px solid var(--fuge)">${verweis(s.name, `gehe|fernmeldewesen:${s.id}`)}<b class="t1">${s.nurTel ? 'Telefon' : netz(s)}</b></div>`).join('')}<div class="wort" style="background:var(--hoch);padding:12px;margin-top:10px">${zeichen('elw')}<b class="t3">Führungsstelle</b></div>${ab4.map((s) => `<div style="margin-left:26px;border-left:4px ${netz(s) ? 'solid var(--text)' : 'dashed var(--rand)'};padding:16px 0 4px 18px;display:grid;gap:8px;justify-items:start">${schild(s)}<div class="wort">${zeichen(s.z)}<span class="t3 fett">${verweis(s.name, `gehe|fernmeldewesen:${s.id}`)}</span></div><ul style="display:grid;gap:12px;padding:4px 0 8px">${ST.filter((x) => x.ea === s.id).map(klein).join('')}</ul></div>`).join('')}</div>`;
    const X = [13, 38, 63, 88], aussen = [['leit', 20], ['stadt', 50], ['kh', 80]], strich = (x1, y1, x2, y2, art) => `<path d="M${x1} ${y1}L${x2} ${y2}" fill="none" stroke="var(--${art === 'fehlt' ? 'rand' : 'text'})" stroke-width="${art === 'funk' ? 4 : 3}" ${art === 'tel' ? 'stroke-dasharray="1 9" stroke-linecap="round"' : art === 'fehlt' ? 'stroke-dasharray="10 9"' : ''} vector-effect="non-scaling-stroke"/>`;
    const mitte = (x, y, h) => `<div style="position:absolute;left:${x}%;top:${y}%;transform:translate(-50%,-50%);z-index:1">${h}</div>`;
    return `<div class="karte" style="height:calc(var(--b)*${beruehrt() ? 28 : 34});min-height:0"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${aussen.map(([id, x]) => strich(50, 34, x, 9, st(id).nurTel ? 'tel' : 'funk')).join('')}${ab4.map((s, i) => strich(50, 34, X[i], 62, netz(s) ? 'funk' : 'fehlt')).join('')}</svg>
    ${aussen.map(([id, x]) => mitte(x, 8, `<button type="button" class="taste" data-t="gehe|fernmeldewesen:${id}">${esc(st(id).name)}</button>`)).join('')}${mitte(35, 21.5, schild(st('leit')))}${mitte(50, 21.5, '<span class="t1" style="background:var(--karte);padding:3px 6px">Telefon</span>')}${mitte(65, 21.5, '<span class="t1" style="background:var(--karte);padding:3px 6px">Telefon</span>')}
    ${mitte(50, 35, `<button type="button" class="taste" data-t="gehe|fernmeldewesen:fue" style="font-size:var(--t3);padding:.4em .8em">${zeichen('elw')}Führungsstelle</button>`)}
    ${ab4.map((s, i) => mitte(50 + (X[i] - 50) * 0.56, 34 + 28 * 0.56, schild(s))).join('')}
    ${ab4.map((s, i) => `<div style="position:absolute;left:${X[i]}%;top:58%;transform:translateX(-50%);display:grid;justify-items:center;gap:.5em;width:${S.akte ? 25 : 23}%"><button type="button" class="taste" data-t="gehe|fernmeldewesen:${s.id}"${S.akte === s.id ? ' style="outline:3px solid var(--text)"' : ''}>${zeichen(s.z).replace('class="z"', 'class="z" style="width:1.8em;height:1.8em"')}${esc(s.name)}</button><ul style="display:grid;gap:${beruehrt() ? '.7em' : '.25em'};text-align:center;justify-items:center" class="${beruehrt() ? 't1' : ''}">${ST.filter((x) => x.ea === s.id).map(klein).join('')}</ul></div>`).join('')}</div>`;
  };
  seite('fernmeldewesen', {
    bereich: 'Kommunikation', name: 'Fernmeldewesen', form: 'Tabelle mit Akte', heute: 'fernmeldewesen',
    tun: () => (schmal() ? '' : `<span class="neben" style="align-self:center">Fassung ${FASS.nr} gilt seit ${uhr(FASS.seit)}${FASS.neu.length ? `, seitdem ${FASS.neu.length} ${FASS.neu.length === 1 ? 'Änderung' : 'Änderungen'}` : ''}</span>`),
    haupt: () => (FASS.neu.length ? [`Fassung ${FASS.nr + 1} ausgeben`, 'gehe|fernmeldewesen:fassung', { netz: true }] : null), mehr: [['Drucken oder als PDF', 'gehe|druck'], ['In den Lagebericht übernehmen', 'gehe|lageberichte'], ['Externe Stelle eintragen'], ['Frühere Fassungen']],
    inhalt() {
      const sicht = W['fm.sicht'] || 'funk', q = W['fm.frage'], such = (W['fm.suche'] || '').trim(), alle = sicht === 'wege' ? ST : FUNK, l = alle.filter((s) => (!q || !w(s, q) && !s.nurTel) && gesucht('fm', s.name, w(s, 'ruf'), w(s, 'tmo'), w(s, 'tel'), EAWORT(s))), n = (k) => FUNK.filter((s) => !w(s, k)).length, treff = such && ST.find((s) => gesucht('fm', s.name, w(s, 'ruf'), EAWORT(s), w(s, 'tel')));
      const logi = ohneNetz().filter((s) => s.id === 'logi' || s.ea === 'logi'), taub = stumm().find((s) => s.id !== 'logi'), T = (wort, tun) => (schmal() ? taste(wort, tun, { netz: true }) : hell(wort, tun, { netz: true }));
      const schritt1 = treff ? `<section class="naechst"><div><p class="neben">${esc(treff.name)}${treff.ab ? `, ${treff.ab}` : ''}</p><p class="t4 fett">${esc(w(treff, 'ruf')) || (treff.nurTel ? esc(w(treff, 'tel')) : 'Rufname fehlt')}</p><p class="t3">${treff.nurTel ? 'nur Telefon' : `${w(treff, 'tmo') || 'Sprechgruppe fehlt'}, ${w(treff, 'tel') || 'Telefon fehlt'}`}</p></div>${w(treff, 'tel') ? `<div class="tun">${taste('Anrufen', `infotelefon.waehlen|${w(treff, 'tel')}`)}</div>` : ''}</section>`
        : logi.length > 1 ? naechst({ ton: 'gelb', wort: 'Kein Funk', satz: 'Logistik hat keine Sprechgruppe', dazu: `${logi.map((s) => esc(s.name)).join(', ')}. DMO 414 ist frei.`, tasten: T(`DMO 414 an ${ZAHLWORT[logi.length].toLowerCase()} Stellen geben`, `fernmeldewesen.alle|DMO 414:${logi.map((s) => s.id).join(',')}`) })
          : taub ? naechst({ ton: 'gelb', wort: 'Nicht erreichbar', satz: `${esc(taub.name)} hat weder Funk noch Telefon`, dazu: `${esc(EAWORT(taub))} spricht auf DMO 412`, tasten: T('DMO 412 geben', `fernmeldewesen.alle|DMO 412:${taub.id}`) }) : '';
      const kopfz = `<div class="reihe" style="justify-content:space-between;gap:var(--a) calc(var(--b)*2)">${wahl('fm.sicht', 'Darstellung', [['funk', 'Funkplan'], ['wege', schmal() ? 'Meldewege' : 'Kommunikationsplan'], ['skizze', schmal() ? 'Skizze' : 'Fernmeldeskizze']], { stumm: true, wert: 'funk' })}${sicht === 'skizze' ? '' : fragen('fm', [['tmo', n('tmo'), 'ohne Sprechgruppe', stumm().length ? 'gelb' : ''], ['ruf', n('ruf'), 'ohne Rufname'], ['tel', n('tel'), 'ohne Telefon']].filter(() => !beruehrt()), { suche: 'Wen' }).replaceAll('Wen suchen', 'Wen erreichen?')}</div>`;
      return `${kopfz}${sicht === 'skizze' ? '' : schritt1}${sicht === 'skizze' ? skizze() : l.length ? (sicht === 'wege' ? wege(l) : schmal() ? planListe(l) : netzbild(l)) : zustand('leer', 'Keine Stelle passt dazu', taste('Alle zeigen', 'alles.zeigen'))}`;
    },
    akte(id) {
      if (id === 'fassung') { const ln = FUNK.filter((s) => fehlt(s).length); return { titel: `Fassung ${FASS.nr + 1} ausgeben`, neben: `Fassung ${FASS.nr} gilt seit ${uhr(FASS.seit)}`, inhalt: `${wahl('fm.ab', 'Gilt ab', [uhr(S.jetzt), '1930', '2000'], { wert: uhr(S.jetzt) })}<section class="gruppe"><header><h3>Neu gegenüber Fassung ${FASS.nr}</h3></header>${verlauf(FASS.neu.map(([z, t]) => [z, esc(t)]))}</section><section class="gruppe"><header><h3>Noch offen</h3><span class="neben">${luecken()} Angaben</span></header><ul>${ln.map((s) => zeile({ links: s.z ? zeichen(s.z) : '', titel: esc(s.name), dazu: `${fehlt(s).map((k) => ({ tmo: 'Sprechgruppe', ruf: 'Rufname', tel: 'Telefon' })[k]).join(', ')} fehlt`, tun: `gehe|fernmeldewesen:${s.id}` })).join('')}</ul></section>`, fuss: taste(`Fassung ${FASS.nr + 1} ausgeben`, 'fernmeldewesen.aus', { haupt: true, netz: true }) }; }
      const s = st(id); if (!s) return null; const g = w(s, 'tmo'), mitS = g ? FUNK.filter((x) => x !== s && w(x, 'tmo') === g) : [], u = !s.ab && !s.aussen && e(s.id), naechste = FUNK.find((x) => x !== s && fehlt(x).includes('tmo')) || FUNK.find((x) => x !== s && fehlt(x).length);
      return { z: s.z, titel: s.name, neben: esc(EAWORT(s)), inhalt: `${s.nurTel ? '' : `<p class="t4 fett" style="line-height:1.2">${esc(w(s, 'ruf')) || stand('fehlt', 'Rufname fehlt')}</p>`}
      ${s.aussen ? '' : wahl('fm.tmo', 'Sprechgruppe', NETZE.slice(1).map((x) => x[0]), { wert: g, tun: 'fernmeldewesen.gruppe' })}
      ${angaben([s.nurTel ? null : ['Rufname', esc(w(s, 'ruf')), key(s, 'ruf')], ['Telefon', esc(w(s, 'tel')), key(s, 'tel')], s.ab || s.aussen ? ['Ersatzweg', esc(s.ersatz), `fm.${s.id}.ersatz`, { auswahl: ['Telefon', 'Melder', 'E-Mail'] }] : null, s.takt ? ['Meldet sich', esc(s.takt)] : null])}
      ${w(s, 'tel') ? `<div>${taste(`${w(s, 'tel')} anrufen`, `infotelefon.waehlen|${w(s, 'tel')}`)}</div>` : ''}
      ${mitS.length ? `<section class="gruppe"><header><h3>Auch auf ${g}</h3></header><ul>${mitS.map((x) => zeile({ links: x.z ? zeichen(x.z) : '', titel: esc(x.name), dazu: ROLLE[rolle(x, g)], rechts: w(x, 'ruf') ? kennung(kurzR(w(x, 'ruf'))) : '', tun: `gehe|fernmeldewesen:${x.id}` })).join('')}</ul></section>` : ''}`, fuss: `${naechste && !s.aussen ? taste(`Weiter mit ${naechste.name}`, `fernmeldewesen.naechste|${naechste.id}`, { haupt: !!g && S.offen === null }) : ''}${u ? taste('Einheit öffnen', `gehe|kraefte:${s.id}`, { still: true }) : ''}` };
    },
  });
})();
