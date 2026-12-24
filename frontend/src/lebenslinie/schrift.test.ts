import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SCHRIFTSCHNITTE } from '../theme/schriften';

const hier = dirname(fileURLToPath(import.meta.url));

/** `FontFace` und `document.fonts` gestubbt; `laden` entscheidet, wie `load()` ausgeht. */
function stubSchrift(laden: () => Promise<unknown> = () => Promise.resolve()) {
  const angemeldet: { family: string; source: string; descriptors: FontFaceDescriptors }[] = [];
  const erzeugt = vi.fn();
  class Schnitt {
    constructor(
      readonly family: string,
      readonly source: string,
      readonly descriptors: FontFaceDescriptors,
    ) {
      erzeugt();
    }
    load = () => laden().then(() => this);
  }
  vi.stubGlobal('FontFace', Schnitt);
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: { add: (s: Schnitt) => angemeldet.push(s) },
  });
  return { angemeldet, erzeugt };
}

describe('DINish der Lebenslinie', () => {
  let load: () => Promise<void>;

  beforeEach(async () => {
    // Das Modul merkt sich die Anmeldung je Dokument: jeder Test braucht ein frisches.
    vi.resetModules();
    ({ loadLebenslinieSchrift: load } = await import('./schrift'));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(document, 'fonts');
  });

  it('meldet DINish mit beiden Achsen an', async () => {
    const { angemeldet } = stubSchrift();
    await load();
    expect(angemeldet.map((s) => [s.family, s.descriptors])).toEqual([
      ['DINish', { weight: '400 700', stretch: '75% 100%', style: 'normal', display: 'swap' }],
    ]);
    expect(angemeldet[0].source).toMatch(/^url\(".*dinish.*\.woff2"\) format\('woff2'\)$/);
  });

  it('lädt nur einmal', async () => {
    const { angemeldet, erzeugt } = stubSchrift();
    const erster = load();
    const zweiter = load();
    await Promise.all([erster, zweiter]);
    await load();
    expect(erzeugt).toHaveBeenCalledTimes(1);
    expect(angemeldet).toHaveLength(1);
  });

  it('erfüllt sich erst, wenn die Schrift geladen ist', async () => {
    let fertig!: () => void;
    stubSchrift(() => new Promise<void>((r) => (fertig = r)));
    let erfuellt = false;
    const bereit = load().then(() => (erfuellt = true));
    await new Promise((r) => setTimeout(r));
    expect(erfuellt).toBe(false);
    fertig();
    await bereit;
    expect(erfuellt).toBe(true);
  });

  it('scheitert still', async () => {
    stubSchrift(() => Promise.reject(new Error('404')));
    await expect(load()).resolves.toBeUndefined();
    // Die Ersatzschrift steht in der Kette von `grund.css`.
    expect(readFileSync(join(hier, 'grund.css'), 'utf8')).toContain(
      '--ll-schrift: DINish, var(--lfh-schrift-text);',
    );
  });

  it('scheitert auch ohne FontFace-API still', async () => {
    vi.stubGlobal('FontFace', undefined);
    await expect(load()).resolves.toBeUndefined();
  });

  it('Startbündel meldet DINish nicht an', () => {
    expect(SCHRIFTSCHNITTE.filter((s) => /dinish/i.test(`${s.familie} ${s.datei}`))).toEqual([]);
  });
});
