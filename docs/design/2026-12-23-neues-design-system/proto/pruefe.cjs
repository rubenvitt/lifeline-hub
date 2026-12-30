// Prüfstand: node pruefe.cjs <Ausgabeordner> seite[:akte] … Misst Fehler, Überlauf, helle Tasten, Größe der Tasten, abgeschnittenen Text, Kontrast und legt Bilder ab.
const { chromium } = require('playwright'); const path = require('path'); const fs = require('fs');
const [, , aus, ...ziele] = process.argv; fs.mkdirSync(aus, { recursive: true });
const BLICK = [['wagen', 'daemmerung', 1440, 900], ['tablet', 'nacht', 1280, 800], ['handy', 'tag', 390, 844]];
(async () => {
  const b = await chromium.launch(); let schlecht = 0;
  await Promise.all(BLICK.map(async ([g, l, w, h]) => {
    const p = await b.newPage({ viewport: { width: w, height: h } }); const fehler = []; p.on('pageerror', (e) => fehler.push(e.message));
    await p.goto(`file://${path.join(__dirname, 'leer.html')}`); await p.waitForTimeout(500);
    for (const z of ziele) {
      const r = await p.evaluate(([z, g, l]) => {
        S.licht = l; S.geraet = g; S.quittung = null; S.schreibt = false; gehe(z); if (S.seite !== z.split(':')[0]) return ['Seite fehlt']; if (SEITEN[S.seite].geraet && SEITEN[S.seite].geraet !== g) return null; male();
        const a = el('app'), o = [], hell = getComputedStyle(a).getPropertyValue('--taste').trim(); const rgb = (c) => (c.match(/[\d.]+/g) || []).map(Number);
        const ls = (c) => { const f = c.slice(0, 3).map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
        const ar = a.getBoundingClientRect(), sicht = (n) => { const r = n.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
        a.querySelectorAll('.inhalt,.platz>.innen,.ort,.kopfz,.dock,.menue').forEach((n) => { if (n.scrollWidth > n.clientWidth + 1) o.push(`rollt quer: ${n.className} ${n.scrollWidth}>${n.clientWidth}`); });
        const prb = document.createElement('i'); prb.style.color = hell; a.append(prb); const tf = getComputedStyle(prb).color; prb.remove(); const hl = [...a.querySelectorAll('.taste.haupt')].filter((n) => sicht(n) && getComputedStyle(n).backgroundColor === tf); const hb = new Set(hl.map((n) => getComputedStyle(n).backgroundColor)); if (hl.length > 1) o.push(`${hl.length} helle Tasten: ${hl.map((n) => n.textContent.trim()).join(' | ')}`);
        const m = { maus: 36, hand: 48, handschuh: 72 }[handGr()]; a.querySelectorAll('button.taste,.wahl button,.fragen button,input.feld,select.feld').forEach((n) => { const r = n.getBoundingClientRect(); if (sicht(n) && (r.height < m - 1 || r.width < m - 1)) o.push(`klein: „${n.textContent.trim().slice(0, 30) || n.id}“ ${Math.round(r.width)}×${Math.round(r.height)}, soll ${m}`); });
        const w = document.createTreeWalker(a, 4); let n; const schon = new Set();
        while ((n = w.nextNode())) { const t = n.textContent.trim(), e = n.parentElement; if (!t || schon.has(e) || !sicht(e) || e.closest('svg,option,.sk,.zeile-neu,.wand')) continue; schon.add(e); const c = getComputedStyle(e); if (+c.opacity < 0.05) continue; const fs = parseFloat(c.fontSize); if (fs < 14) o.push(`Schrift ${fs}px: „${t.slice(0, 30)}“`); if (e.scrollWidth > e.clientWidth + 2 && c.overflow === 'hidden' && c.display !== 'inline') o.push(`abgeschnitten: „${t.slice(0, 40)}“`); let q = e, bg; while (q && !(bg = rgb(getComputedStyle(q).backgroundColor), bg.length === 3 || bg[3] > 0.9)) q = q.parentElement; if (q) { const x = ls(rgb(c.color)), y = ls(bg), k = (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05), s = e.closest('.sperre') ? 4.5 : l === 'nacht' ? 5 : 7; if (k < s - 0.05) o.push(`Kontrast ${k.toFixed(1)}: „${t.slice(0, 30)}“`); } }
        a.querySelectorAll('[data-t]').forEach((x) => { const i = x.dataset.t.split('|')[0], y = i === 'frage' ? x.dataset.t.split('|')[1] : i; if (!TUN[y]) o.push(`Handlung fehlt: ${y}`); const z2 = x.dataset.t.match(/^gehe\|([^:]+)/); if (z2 && !SEITEN[z2[1]]) o.push(`Ziel fehlt: ${z2[1]}`); });
        const t = a.innerText.match(/ — | · |→|\bDu\b|\bSie\b|undefined|NaN|\[object/g); if (t) o.push(`Text: ${[...new Set(t)].join(' ')}`);
        const ro = a.querySelector('.rolle'); if (ro && g !== 'handy') { const re = 1 - ro.clientHeight / a.clientHeight; if (re > (a.querySelector('.alarmz') ? 0.36 : 0.27)) o.push(`Rahmen nimmt ${Math.round(re * 100)} % der Höhe`); }
        return [...new Set(o)];
      }, [z, g, l]).catch((e) => [e.message.split('\n')[0]]);
      if (!r) continue; await p.waitForTimeout(250); await p.screenshot({ path: path.join(aus, `${z.replace(/[:/]/g, '_')}-${g}.png`) }); const alle = [...r, ...fehler.splice(0)]; schlecht += alle.length; console.log(`${z} ${g}: ${alle.length ? '\n  ' + alle.slice(0, 14).join('\n  ') : 'ok'}`);
    }
  }));
  await b.close(); console.log(schlecht ? `${schlecht} Befunde` : 'Alles ok');
})();
