{
  const root = document.documentElement, body = document.body, dunkel = matchMedia('(prefers-color-scheme:dark)');
  const thema = () => { const t = root.dataset.theme || (dunkel.matches ? 'dark' : 'light'); body.classList.toggle('l-tag', t === 'light'); body.classList.toggle('l-daemmerung', t === 'dark'); teile(t === 'light'); };
  const mal = (s, f) => { const alt = S.licht; S.licht = s; const r = f(); S.licht = alt; return r; };

  el('befunde').innerHTML = [
    ['<div class="bild" style="padding:0;grid-template-columns:1fr 1fr;align-content:stretch;gap:3px;background:#444"><span style="background:url(bilder/heute-uhs.png) 0 0/290px no-repeat #0a0b0d" role="img" aria-label="Seite der Unfallhilfsstelle: grüne Plätze, alle frei"></span><span style="background:url(bilder/heute-monitor.png) 0 50%/290px no-repeat #151719" role="img" aria-label="Lagemonitor: 8 auf 5, überbelegt, in Rot"></span></div>', 'Dieselbe Lage, zwei Aussagen', 'Die UHS Turnhalle hat fünf freie Plätze. Der Lagemonitor meldet dieselbe Stelle rot als überbelegt, 8 auf 5, weil er die acht Wartenden als belegt zählt. Das ist ein echter Rechenfehler.'],
    ['<div class="bild" style="padding:0"><img src="bilder/heute-handschuh.png" alt="Betroffene mit Handschuh-Modus: Spaltenkopf Sichtung steht Buchstabe für Buchstabe senkrecht" style="position:absolute;height:100%;max-width:none;left:-20px;top:0"></div>', 'Handschuh sprengt die Seite', 'Größere Tasten treffen auf ein Layout, das nicht mitwächst. „Sichtung“ steht senkrecht, der Zustand ist abgeschnitten. Die erste betroffene Person beginnt am Tablet bei 763 von 800 px.'],
    ['<div class="bild" style="padding:0"><img src="bilder/heute-fms.png" alt="FMS-Tableau heute: zwei Rettungswagen heißen beide „Musterstadt 83…“" style="position:absolute;width:210%;max-width:none;left:0;top:-108px"></div>', 'Der Name ist abgeschnitten', 'Zwei Rettungswagen heißen im FMS-Tableau beide „Musterstadt 83…“. Es fehlt genau die Ziffer, die sie unterscheidet. Links stehen derweil 298 px Navigation.'],
    ['<div class="bild" style="font-family:Archivo,Arial,sans-serif;gap:10px"><span style="font:600 11px/1 Archivo,Arial,sans-serif;letter-spacing:.1em;color:#9199a2">OFFENE VORGÄNGE</span><span style="font:600 16px/1 Archivo,Arial,sans-serif">Überblick</span><span style="font-size:13.500px">Kellerabgang Mühlbachweg 34: eine schwer verletzte Person geborgen</span></div>', 'Alles ist gleich wichtig', 'Der Seitentitel ist nur 1,19-mal so groß wie die Grundschrift. Die Überschrift eines Paneels ist kleiner und blasser als sein Inhalt. 99 % der Textstellen liegen zwischen 11 und 16 px.'],
    ['<div class="bild" style="grid-template-columns:1fr 1fr;gap:12px;background:#151719;font:12px Archivo,Arial,sans-serif"><span style="background:#1c0a0d;color:#ff6b6b;padding:12px">Ausfall</span><span style="background:#1c1705;color:#e8cc3a;padding:12px">angespannt</span><span style="background:#0d1a0a;color:#7ddc4a;padding:12px">planmäßig</span><span style="background:#0d1620;color:#8ec2f0;padding:12px">reserviert</span></div>', 'Alarm hebt sich nicht ab', 'Nachts hat die Fläche eines Status höchstens 1,06 : 1 Kontrast zu ihrer Umgebung. Die Wächtertests prüfen nur den Text auf der Fläche, nicht die Fläche selbst.'],
    [`<div class="bild" style="padding:0;grid-template-columns:repeat(9,1fr);align-content:stretch">${['#ff6b6b', '#a8071a', '#d41b25', '#cf1322', '#f5222d', '#e88a87', '#d46b08', '#fa8c00', '#e8cc3a', '#fadb14', '#52c41a', '#7ddc4a', '#135200', '#13c2c2', '#4d94d6', '#8ec2f0', '#7db3e8', '#1677ff', '#003eb3', '#154e84', '#722ed1', '#6d28d9', '#a78bfa', '#5b21b6', '#22c55e', '#3b82f6', '#0ea5e9'].map((c) => `<i style="background:${c}"></i>`).join('')}</div>`, 'Farbe bedeutet alles', '53 Farbbedeutungen in 10 Paletten, darunter acht Rottöne. Oben stehen 27 davon. Blau ist Bedienung, Verweis, Auswahl, Meldung und SK IV. Wer Rot sieht, muss erst lesen, welches gemeint ist.'],
    ['<div class="bild" style="padding:0"><img src="bilder/heute-kraefte.png" alt="Kräfteseite heute mit umrandeten Kästen" style="position:absolute;width:250%;max-width:none;left:-52%;top:-112px"></div>', 'Kästen in Kästen', 'Nachts haben Paneel und Grund denselben Farbwert. Also trägt eine Haarlinie jede Grenze, und jede Information sieht aus wie ein Knopf. Die Kräfteseite wurde deshalb immer wieder umgebaut.'],
    ['<div class="bild" style="grid-template-columns:298fr 1142fr;grid-template-rows:123fr 174fr 603fr;padding:0;gap:3px;color:#c9ced4;font-size:13px"><span style="grid-column:1/-1;background:#5b2bb0;display:grid;place-items:center;color:#fff">Kopf und Band 123</span><span style="grid-row:2/4;background:#2a2d31;display:grid;place-items:center">298</span><span style="background:#3a3e44;display:grid;place-items:center">Seitenkopf und Fragen bis 297</span><span style="background:#e9edf2;display:grid;place-items:center;color:#111">Kräfte</span></div>', 'Der Rahmen frisst den Schirm', 'Im Führungswagen beginnt die erste Einheit erst bei 297 von 900 px. Rechts daneben fehlt etwas: Der Abschnitt Personensuche mit sieben Kräften liegt außerhalb des Bildes.'],
    ['<div class="bild"><span style="font-weight:700;font-size:64px;line-height:1">3.501</span><span>Stile von Hand in 636 Dateien</span></div>', 'Regeln ersetzen Bausteine', 'Für eine neue Seite gelten 240 KB Regeltext. Trotzdem entsteht jedes Layout von Hand, weil zwischen Baustein und ganzer Seite nichts vorgegeben ist.'],
  ].map(([b, h, t]) => `<article>${b}<div><h3>${h}</h3><p>${t}</p></div></article>`).join('');

  el('stufen').innerHTML = [[14, 't1', 'Zugesagt vom Kreisverband'], [16, 't2', 'Westufer bis zum Wehr abgesucht, ohne Befund'], [18, 't3 fett', 'Sanitätsgruppe 2 hat sich noch nicht gemeldet'], [22, 't4 fett', 'Betroffene'], [28, 't5 fett', '3 h 28 min']].map(([n, c, t]) => `<div style="--b:16px;--t1:14px;--t2:16px;--t3:18px;--t4:22px;--t5:28px"><span>${n} px</span><span class="${c}">${t}</span></div>`).join('');

  /* Kontraste rechnet die Seite aus den Werten, die sie zeigt. */
  const lum = (c) => { const v = c.match(/[\d.]+/g).slice(0, 3).map((n) => { n /= 255; return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const k = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  el('lichter').innerHTML = [['tag', 'Tag'], ['daemmerung', 'Dämmerung'], ['nacht', 'Nacht']].map(([l, n]) => `<div class="l-${l}"><h3>${n}</h3><div class="felder">${['raum', 'blatt', 'hoch', 'tief', 'text', 'taste', 'rotf', 'gelb'].map((f) => `<i data-f="${f}" style="background:var(--${f})"></i>`).join('')}</div><div class="reihe" style="gap:8px;--b:16px;--ziel:44px;--a:8px"><button class="taste haupt" tabindex="-1">Quittieren</button><button class="taste" tabindex="-1">Zurückstellen</button></div><div class="reihe" style="gap:8px">${stand('rot', 'Handeln')}${stand('rot', 'Quittiert', true)}${stand('gelb', 'Beachten')}</div><dl></dl></div>`).join('');
  el('lichter').querySelectorAll(':scope>div').forEach((d) => {
    const probe = document.createElement('i'); d.append(probe); const f = (n) => { probe.style.color = `var(--${n})`; return getComputedStyle(probe).color; };
    const z = (a, b) => k(f(a), f(b)).toFixed(1).replace('.', ',') + ' : 1';
    d.querySelector('dl').innerHTML = [['Text auf Blatt', 'text', 'blatt'], ['Nebentext auf Blatt', 'neben', 'blatt'], ['Rahmen zu Blatt', 'rand', 'blatt'], ['Blau zu Blatt', 'bedien', 'blatt'], ['Rote Schrift auf Blatt', 'rottext', 'blatt'], ['Schrift auf Rot', 'aufrot', 'rotf'], ['Schrift auf Haupttaste', 'auftaste', 'taste']].map(([n, a, b]) => `<dt>${n}</dt><dd>${z(a, b)}</dd>`).join(''); probe.remove();
  });
  el('kontrast').textContent = 'Reihenfolge der Felder: Raum, Blatt, Erhöht, Eingabe, Text, Taste, Rot, Gelb. Die Kontraste rechnet diese Seite aus genau den Farben, die sie zeigt.';


  const FORMEN = [['Handlung', 'Was ist jetzt zu tun?', 'ueberblick'], ['Bestand', 'Was haben wir, wo ist es?', 'fahrzeuge'], ['Akte', 'Was ist mit diesem einen Ding?', 'einsatzdaten'], ['Tafel', 'Wer ist wo?', 'kraefte'], ['Strom', 'Was ist geschehen?', 'etb'], ['Plan', 'Was kommt wann?', 'abloesung'], ['Karte', 'Wo ist es?', 'lagekarte'], ['Dokument', 'Lesen, schreiben, freigeben', 'lageberichte'], ['Erfassung', 'Etwas Neues festhalten', 'erfassen'], ['Schritte', 'Selten und groß, in fester Folge', 'v-einlesen'], ['Zählfläche', 'Dieselbe Handlung hundertmal', 'ausgabe'], ['Anzeige', 'Aus fünf Metern lesen', 'lagemonitor'], ['Einrichtung', 'Selten, in Ruhe', 'v-vorgaben'], ['Zugang', 'Wer ist da, was ist das für ein Gerät?', 'koppeln']];
  const zu = (id, wort) => SEITEN[id] ? `<button class="verweis" data-zu="${id}">${esc(wort || SEITEN[id].name)}</button>` : '';
  el('formen').innerHTML = FORMEN.map(([f, q, id]) => `<div><h3>${f}</h3><p>${q}</p>${zu(id)}</div>`).join('');
  const VERZ = { ...BEREICHE, 'Verwaltung': ['einsaetze', ...VERWALTUNG, 'einrichtung', 'profil'], 'Geräte und Zugang': ['ausgabe', 'aufnahme', 'lagemonitor', 'koppeln', 'anmelden'], 'Einzelne Wege': ['erfassen', 'hilfsstelle', 'vermisste', 'uebergabe', 'druck'] };
  el('verz').innerHTML = Object.entries(VERZ).map(([b, l]) => `<div><h3>${b}</h3><ul>${l.filter((x) => SEITEN[x]).map((x) => `<li>${zu(x)}<span>${esc(SEITEN[x].form || '')}</span></li>`).join('')}</ul></div>`).join('');

  function teile(hell) {
    mal(hell ? 'tag' : 'daemmerung', () => {
      const r = e('rett'), sg = S.geraet; S.geraet = 'wagen'; const a = SEITEN.kraefte.akte('rett');
      el('groessen').innerHTML = `<div><section><h3>Wort</h3><p style="margin:0">Material desinfizieren bei der ${ding('einheit', 'rett')}, vor der Ablösung 2028.</p></section><section><h3>Zeile</h3><ul style="list-style:none;margin:0;padding:0">${zeile({ links: zeichen(r.z), titel: esc(r.name), dazu: `${esc(r.ea)}, ${esc(r.stand)}`, rechts: `<b>${r.st}</b>`, tun: 'gehe|kraefte:rett' })}</ul></section></div><section><h3>Block auf der Tafel</h3>${uBlock(r, true)}</section><section><h3>Akte</h3><div class="platz still"><header>${zeichen(a.z)}<div style="grid-column:2"><h3>${esc(a.titel)}</h3><span class="neben">${a.neben}</span></div></header><div class="innen">${a.inhalt.split('<section class="gruppe"><header><h3>Verlauf')[0]}</div></div></section>`.replace(/ id="[^"]*"/g, '');
      S.geraet = sg; el('groessen').inert = true;
      el('regeln').innerHTML = [
        ['Farbe gehört der Lage', 'Rot heißt: Warten schadet, und niemand kümmert sich. Gelb heißt: beachten, noch ist Zeit. Blau heißt bedienbar oder ausgewählt. Sonst ist nichts farbig, auch nicht „in Ordnung“. Sichtung und taktische Zeichen behalten ihre Fachfarben.', `${stand('rot', 'Überfällig')}${stand('gelb', 'Ohne Antwort')}${sk(3)}${zeichen('rett')}`],
        ['Bedienbar ist, was einen Rahmen hat oder blau ist', 'Tasten und Felder haben einen Rahmen, Verweise sind blau. Höchstens eine Taste ist gefüllt, und sie sagt genau, was geschieht.', `${taste('Platz geben', 'x', { haupt: true })}${taste('Verschieben', 'x')}${verweis('Akte', 'x')}`],
        ['Zeit läuft auf einer Linie', 'Links liegt, was war, rechts, was kommt. Die Balken zeigen, wie viele Einträge in fünf Minuten kamen.', '<div class="linie flach" id="mini" style="width:100%;align-self:center"></div>'],
        ['Erst die Handlung, dann die Lage', 'Jeder Hinweis trägt seinen Ausweg als Taste. Ins Tagebuch kommt nur, was ein Mensch ausgelöst hat, und jeder Eintrag lässt sich mit einem zweiten zurücknehmen.', `<span class="fett">R-008 ohne Verbleib</span>${taste('Verbleib eintragen', 'x')}`],
        ['Gefüllt heißt: niemand kümmert sich', 'Umrandet heißt: jemand hat es. So bleibt die Lage sichtbar, ohne weiter zu rufen. Das Wort steht immer dabei. Für Sichtung gilt das nicht.', `${stand('rot', 'Überfällig')}${stand('rot', 'S3, 1858', true)}`],
        ['Schrift, Ziel und Abstand wachsen zusammen', 'Maus, Finger, Handschuh: 36, 48 und 72 px hohe Ziele, 16, 18 und 20 px Schrift, 8, 10 und 16 px Abstand.', [[36, 16], [48, 18], [72, 20]].map(([z, b]) => `<button class="taste" tabindex="-1" style="--ziel:${z}px;--b:${b}px;font-size:${b}px">${z}</button>`).join('')],
      ].map(([h, t, p], i) => `<li><div class="probe"${i === 2 ? ' style="background:var(--rahmen);padding:0"' : ''}>${p}</div><div><h3>${h}</h3><p>${t}</p></div></li>`).join('');
      el('regeln').querySelectorAll('.probe').forEach((x) => (x.inert = true)); mini();
    });
  }
  const mini = () => { const m = el('mini'); if (m) { m.innerHTML = linie(m.clientWidth, m.clientHeight, true); m.querySelectorAll('button').forEach((b) => b.remove()); } };

  /* Steuerung über dem Prototyp und Vergleich mit heute */
  const ALT = { ueberblick: 1, etb: 1, kraefte: 1, betroffene: 1 };
  const bild = () => { const h = SEITEN[S.seite].heute; if (!h || S.akte) return null; if (ALT[h]) { const v = S.geraet === 'tablet' ? '-tablet' : S.geraet === 'handy' ? '-handy' : S.licht === 'tag' ? '-tag' : ''; return `bilder/heute-${h}${v}.png`; } return S.geraet === 'wagen' ? `bilder/h-${h}.webp` : null; };
  const stelle = () => {
    const h = bild(), v = el('vorher'), pg = SEITEN[S.seite]; if (!h) S.vergleich = false;
    v.hidden = !S.vergleich; if (S.vergleich) { if (v.getAttribute('src') !== h) v.src = h; v.alt = `${pg.name} in der heutigen App`; }
    document.querySelectorAll('[data-steuer]').forEach((b) => { const [k, w] = b.dataset.steuer.split(':'); b.setAttribute('aria-pressed', k === 'netz' ? !S.netz : k === 'vergleich' ? S.vergleich : String(S[k]) === w); if (k === 'vergleich') { b.disabled = !h; b.textContent = S.vergleich ? 'Neu zeigen' : 'Heute zeigen'; } });
    el('wo').textContent = `${pg.name}, Seitenform ${pg.form}. Übungsdaten „Starkregen Musterstadt“ aus der Demo der App.${h ? '' : ' Für diese Ansicht gibt es auf diesem Gerät kein Vergleichsbild.'}`;
  };
  document.addEventListener('gemalt', stelle);
  document.addEventListener('click', (ev) => {
    let b = ev.target.closest('[data-zu]'); if (b) { S.vergleich = false; gehe(b.dataset.zu); male(); document.querySelector('.steuer').scrollIntoView(); return; }
    b = ev.target.closest('[data-steuer]'); if (!b) return; const [k, w] = b.dataset.steuer.split(':');
    if (k === 'netz') S.netz = !S.netz; else if (k === 'vergleich') S.vergleich = !S.vergleich; else if (k === 'licht') S.licht = w;
    else if (w === 'wand') gehe('lagemonitor'); else { if (SEITEN[S.seite].geraet) gehe('ueberblick'); S.geraet = w; S.hand = null; }
    male();
  });

  const breit = el('buehne').parentElement.clientWidth; S.geraet = breit < 640 ? 'handy' : breit < 1000 ? 'tablet' : 'wagen';
  thema(); male(); new MutationObserver(thema).observe(root, { attributes: true, attributeFilter: ['data-theme'] }); dunkel.addEventListener('change', thema);
  let alt = innerWidth; addEventListener('resize', () => { if (innerWidth === alt) return; alt = innerWidth; male(); mini(); });
  document.fonts?.ready.then(() => { male(); mini(); });
}
