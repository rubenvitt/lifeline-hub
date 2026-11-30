/*
 * Vorlauf-Skript (LLH-2191, ADR-0116): läuft synchron im <head>, vor dem React-Mount, damit
 * Farbschema und Helligkeit schon beim ersten Bild stimmen. Früher Inline in `index.html`; die
 * App-CSP erlaubt Skripte nur vom eigenen Server. Das Vite-Plugin `vorlaufSkript()` gibt die
 * Datei gehasht unter `assets/` aus (Vorrat von Service Worker und iOS-Hülle, ADR-0082).
 * Klassisches Skript: kein Modul, kein Bundling.
 */

/*
 * Theme synchron vor dem React-Mount setzen, sonst blitzt beim Laden das
 * falsche Farbschema auf (FOUC). Logik gespiegelt aus ThemeModeProvider:
 * ohne gespeicherte Wahl gilt der Nachtbetrieb (Neuentwurf, 21.09.2026).
 */
(function () {
  try {
    let m = localStorage.getItem('lifeline-hub.theme');
    if (m !== 'system' && m !== 'light' && m !== 'dark') m = 'dark';
    const dunkel =
      m === 'dark' || (m === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    const theme = dunkel ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
  } catch {
    /* localStorage gesperrt o. Ä. – Nachtbetrieb als Vorgabe, der Provider
       bestätigt das Theme nach dem Mount. */
    document.documentElement.dataset.theme = 'dark';
    document.documentElement.style.colorScheme = 'dark';
  }
})();

/*
 * Helligkeit synchron vor dem React-Mount setzen (LFH-397), sonst blitzt der
 * abgedunkelte Fükw beim Laden auf voller Helligkeit auf. Gespiegelt aus
 * `theme/helligkeit.ts` + ThemeModeProvider (Pin: `helligkeit.test.ts`). Eine
 * Warnsperre kennt dieses Skript nicht — die setzt der Provider nach dem Mount.
 */
(function () {
  try {
    const stufen = ['100', '80', '60', '40', '20'];
    let h = localStorage.getItem('lifeline-hub.helligkeit');
    if (stufen.indexOf(h) === -1) h = '100';
    document.documentElement.dataset.helligkeit = h;
    document.documentElement.style.setProperty(
      '--lfh-abdunkelung',
      String((100 - Number(h)) / 100),
    );
  } catch {
    /* localStorage gesperrt o. Ä. – keine Abdunklung, der Provider übernimmt. */
  }
})();
