import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guard (LLH-2481): **keine veralteten antd-Eigenschaften, die zur Laufzeit warnen.**
 *
 * antd schreibt für veraltete Eigenschaften eine Warnung in die Konsole
 * (`[antd: Modal] maskClosable is deprecated`). Der Skill `verify` wertet jede solche Meldung als
 * Fehler, und die Rauchprobe der Seite wird rot, obwohl die Änderung nichts damit zu tun hat.
 * Typprüfung und Suite bleiben grün, deshalb dieser Scan.
 *
 * Testdateien sind ausgenommen (`*.test.*`): Dieser Guard trägt die Namen selbst.
 */

const SRC = (() => {
  for (const kandidat of ['src', 'frontend/src']) {
    const pfad = resolve(process.cwd(), kandidat);
    if (existsSync(join(pfad, 'components'))) return pfad;
  }
  throw new Error(`antd-Guard findet frontend/src nicht (cwd: ${process.cwd()})`);
})();

/** Veraltete Eigenschaft → heutige Form in antd 6. */
const VERALTET: Record<string, string> = {
  maskClosable: 'mask={{ closable: … }}',
};

function dateien(ordner: string): string[] {
  return readdirSync(ordner, { withFileTypes: true }).flatMap((eintrag) => {
    const pfad = join(ordner, eintrag.name);
    if (eintrag.isDirectory()) return dateien(pfad);
    return /\.(ts|tsx)$/.test(eintrag.name) && !/\.test\./.test(eintrag.name) ? [pfad] : [];
  });
}

describe('antd: keine veralteten Eigenschaften', () => {
  const alle = dateien(SRC);

  it('scannt den Quellbaum', () => {
    expect(alle.length).toBeGreaterThan(100);
  });

  it.each(Object.entries(VERALTET))('%s kommt nicht vor (stattdessen %s)', (name) => {
    const marke = new RegExp(`\\b${name}\\b`);
    const treffer = alle
      .filter((pfad) => marke.test(readFileSync(pfad, 'utf8')))
      .map((pfad) => relative(SRC, pfad));
    expect(treffer).toEqual([]);
  });
});
