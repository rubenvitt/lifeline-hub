/**
 * Pfad und Tag des Vorlauf-Skripts (LLH-2191, ADR-0116) für das Vite-Plugin `vorlaufSkript()` in
 * `vite.config.ts`. Liegt außerhalb von `src/`, damit `tsc -b` neben `vite.config.ts` nichts in
 * `src/` schreibt; geprüft in `src/vorlauf/vorlaufEinsetzen.test.ts`.
 */

/**
 * Ausgabepfad im Build: gehasht unter `assets/`, damit `/api/shell` es der iOS-Hülle nennt.
 * @param {string} hashHex
 */
export function vorlaufAssetPfad(hashHex) {
  return `assets/vorlauf-${hashHex.slice(0, 8)}.js`;
}

/**
 * Setzt das Vorlauf-Skript als klassisches, synchrones Skript direkt hinter `</title>`: vor
 * Stylesheets und Modul-Einstieg, damit es ohne Wartezeit vor dem ersten Bild läuft.
 * @param {string} html
 * @param {string} src
 */
export function vorlaufEinsetzen(html, src) {
  const ende = '</title>';
  const stelle = html.indexOf(ende);
  if (stelle === -1) throw new Error(`index.html ohne ${ende}: Vorlauf-Skript hat keinen Platz`);
  const nach = stelle + ende.length;
  return `${html.slice(0, nach)}\n    <script src="${src}"></script>${html.slice(nach)}`;
}
