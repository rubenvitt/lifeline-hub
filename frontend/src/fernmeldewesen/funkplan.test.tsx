import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import Markdown from '../components/Markdown';
import type { Fuehrungsstelle } from '../api/types';
import {
  funkplanLuecken,
  gegenstelleHinweis,
  rendereFunkplanMarkdown,
  type FunkplanQuellen,
} from './funkplan';
import {
  baueFunkplanTabelle,
  type FunkplanTabelle,
  type FunkplanTabellenQuellen,
} from './funkplanTabelle';
import { md } from '../lib/markdown';
import type { KommunikationsStelleMitKanaelen } from '../api/fernmeldeskizzeVertrag';
import { baueFernmeldenetz } from './fernmeldeskizze';
import { fuehrungsstelleErfasst } from '../einsatz/fuehrungsstelle';
import type { SkizzenQuelle } from './luecken';
import type { Quelle } from '../api/abrufZustand';
import { einsatzKeys } from '../api/queryKeys';
import { lagebildKuerzen } from '../offline/lagebildKuerzung';
import { abschnitt, daten, einheit, fahrzeug, fs, LEER_SKIZZE, sg } from '../test/fernmeldenetz';

/** Namen, die remark-gfm ohne Schutz als Link läse (LFH-868). */
const AUTOLINKS = {
  www: 'www.thw-nord.de',
  gross: 'WWW.Nord.de/fz',
  http: 'https://thw.de/ov?a=1',
  spitz: '<https://x.de>',
  mail: 'ops@thw-nord.de',
} as const;

/** Text, wie ihn ein Mensch sieht: ohne das unsichtbare Wortverbindungszeichen (U+2060). */
const sichtbar = (text: string | null) => (text ?? '').replace(/⁠/g, '');

function quellen(p: Partial<FunkplanQuellen> = {}): FunkplanQuellen {
  return {
    abschnitte: daten([]),
    einheiten: daten([]),
    fahrzeuge: daten([]),
    sprechgruppen: daten([]),
    fuehrungsstelle: { zustand: 'daten', daten: null },
    ...p,
  };
}

/** Externe Stellen und Skizze für die Tabelle; ohne Angabe leer und geladen. */
type NetzZusatz = Partial<Pick<FunkplanTabellenQuellen, 'stellen' | 'skizze'>>;

function tabelle(q: FunkplanQuellen, zusatz: NetzZusatz = {}): FunkplanTabelle {
  return baueFunkplanTabelle(
    {
      stellen: daten([]),
      skizze: { zustand: 'daten', daten: LEER_SKIZZE },
      ...q,
      ...zusatz,
    },
    1,
  );
}

/** Der Funkplan im Lagebericht, aus derselben Tabelle wie die Seite. */
const bericht = (q: FunkplanQuellen, stand = 'X') =>
  rendereFunkplanMarkdown(tabelle(q), stand, funkplanLuecken(q), q);

/** Alle Zeilen der Tabelle als Netzschlüssel, Block für Block. */
const alleStellen = (t: FunkplanTabelle) => t.bloecke.flatMap((b) => b.zeilen.map((z) => z.stelle));

/** Die Zeile `fs` (die erste, an der die Führungsstelle steht). */
const fsZeile = (t: FunkplanTabelle) =>
  t.bloecke.flatMap((b) => b.zeilen).find((z) => z.stelle === 'fs');

/** Der Teil ab `## Sprechgruppen` bis zur nächsten Überschrift zweiter Ebene. */
function sprechgruppenTeil(text: string): string {
  const ab = text.indexOf('## Sprechgruppen');
  const bis = text.indexOf('\n## ', ab + 1);
  return text.slice(ab, bis < 0 ? undefined : bis);
}

describe('rendereFunkplanMarkdown', () => {
  const q = quellen({
    abschnitte: daten([
      abschnitt(1, {
        name: 'Abschnitt Nord',
        kurzbezeichnung: 'EA-N',
        rufname: 'Rotkreuz Nord 1/10-1',
        verbindungen: [{ id: 1, mittel: 'mobil', wert: '0171 GEHEIM', hinweis: 'GEHEIM' }],
        sprechgruppen: [sg(1, 'TMO', '311'), sg(2, 'DMO', '505')],
      }),
      abschnitt(2, { name: 'Abschnitt Süd' }),
    ]),
    einheiten: daten([
      einheit(10, {
        name: '1. Zug',
        abschnitt_id: 1,
        funkrufname: 'Zug 1',
        verbindungen: [{ id: 2, mittel: 'festnetz', wert: '0160 GEHEIM', hinweis: null }],
      }),
    ]),
    sprechgruppen: daten([sg(9, 'DMO', 'DMO 999', true)]),
  });
  const text = bericht(q, '301200Sep26');

  it('trägt Überschrift und Stand', () => {
    expect(text.startsWith('# Funkplan\n')).toBe(true);
    expect(text).toContain('**Stand:** 301200Sep26');
  });

  it('gibt je Sprechgruppe einen Block mit Lfd, Rufname, Rolle und Bemerkung wieder', () => {
    expect(text).toContain(
      '### 1 · TMO 311\n\n_TMO_\n\n- a **EA-N Abschnitt Nord** · Rufname Rotkreuz Nord 1/10-1 · leitet · auch in 2\n',
    );
    expect(text).toContain(
      '### 2 · DMO 505\n\n_DMO_\n\n- a **EA-N Abschnitt Nord** · Rufname Rotkreuz Nord 1/10-1 · leitet · auch in 1\n',
    );
    expect(text).toContain('### 3 · DMO 999\n\n_DMO_\n\n_(keine Teilnehmer)_\n');
    expect(text).toContain(
      '### ohne Sprechgruppe\n\n- a **Abschnitt Süd**\n- b **1. Zug** · Rufname Zug 1\n',
    );
  });

  it('nennt Zweck, „geplant“ und „über ‹Abschnitt›“ am Block', () => {
    const san = { ...sg(1, 'TMO', '311'), hinweis: 'Sanitätsdienst' };
    const qz = quellen({
      abschnitte: daten([
        abschnitt(1, {
          kurzbezeichnung: 'EA 1',
          name: 'Sanitätsdienst',
          sprechgruppen: [san],
          verbindungen: [{ id: 1, mittel: 'mobil', wert: '0171 GEHEIM', hinweis: null }],
        }),
      ]),
      einheiten: daten([einheit(5, { abschnitt_id: 1, sprechgruppen: [san] })]),
    });
    const t = rendereFunkplanMarkdown(tabelle(qz), 'X', funkplanLuecken(qz), qz);
    expect(t).toContain('### 1 · TMO 311 — Sanitätsdienst');
    expect(t).toContain('- b **Einheit 5** · über EA 1');
    expect(t).not.toContain('GEHEIM');
  });

  it('setzt die Betriebsart nicht doppelt vor eine Bezeichnung, die sie schon trägt (LFH-884)', () => {
    const qb = quellen({
      abschnitte: daten([
        abschnitt(1, {
          name: 'Nord',
          sprechgruppen: [sg(1, 'TMO', 'TMO 412_F_DRK'), sg(2, 'DMO', 'dmo 505')],
        }),
        abschnitt(2, { name: 'Süd', sprechgruppen: [sg(3, 'TMO', '311')] }),
      ]),
    });
    const t = bericht(qb);
    // Ordnung nach `sortier` der Sprechgruppe, auch wenn sie nur an der Stelle hängt.
    expect(t).toContain('### 1 · TMO 412\\_F\\_DRK\n');
    expect(t).toContain('### 2 · TMO 311\n');
    expect(t).toContain('### 3 · dmo 505\n');
    expect(t).not.toMatch(/TMO TMO|DMO dmo/i);
  });

  it('nennt die Lücken mit Zahl und Namen und die fehlende Gegenstelle', () => {
    expect(text).toContain('## Lücken');
    expect(text).toContain('- Abschnitte ohne Sprechgruppe: 1 (Abschnitt Süd)');
    expect(text).toContain('- Einheiten ohne Sprechgruppe: 1 (1. Zug)');
    expect(text).toContain('- Einheiten ohne Funkrufname: 0');
    expect(text).toContain('- Einheiten ohne Telefon: 0');
    expect(text).toContain('- Einsatzlokale Sprechgruppen ohne Zuordnung: 1 (DMO 999)');
    expect(text).toContain('- Eigene Gegenstelle (Führungsstelle): nicht erfasst');
  });

  it('nennt Verbindungen ohne gemeinsame Sprechgruppe nach den Einheiten ohne Telefon (LFH-625)', () => {
    expect(text).toContain('- Verbindungen ohne gemeinsame Sprechgruppe: 0');
    expect(text.indexOf('- Verbindungen ohne gemeinsame Sprechgruppe')).toBeGreaterThan(
      text.indexOf('- Einheiten ohne Telefon'),
    );
    expect(text.indexOf('- Einheiten ohne Telefon')).toBeGreaterThan(
      text.indexOf('- Einheiten ohne Funkrufname'),
    );
    expect(text.indexOf('- Verbindungen ohne gemeinsame Sprechgruppe')).toBeLessThan(
      text.indexOf('- Einsatzlokale Sprechgruppen ohne Zuordnung'),
    );
    const q4 = quellen({
      abschnitte: daten([
        abschnitt(1, { name: 'EA_Nord', sprechgruppen: [sg(1, 'TMO', 'TMO 311')] }),
      ]),
      einheiten: daten([
        einheit(10, {
          name: '1. Zug',
          abschnitt_id: 1,
          sprechgruppen: [sg(2, 'DMO', 'DMO 505')],
        }),
      ]),
    });
    expect(funkplanLuecken(q4).verbindungenOhneGemeinsameSprechgruppe.treffer).toHaveLength(1);
    expect(bericht(q4)).toContain(
      '- Verbindungen ohne gemeinsame Sprechgruppe: 1 (1. Zug → EA\\_Nord)',
    );
  });

  it('schreibt „—“ mit Grund statt einer Zahl, wenn eine Quelle fehlt', () => {
    const t = bericht(quellen({ einheiten: { zustand: 'gesperrt', daten: [] } }));
    expect(t).toContain('- Einheiten ohne Sprechgruppe: — (nicht freigegeben)');
    expect(t).toContain('- Einsatzlokale Sprechgruppen ohne Zuordnung: — (nicht freigegeben)');
    expect(t).toContain('- Verbindungen ohne gemeinsame Sprechgruppe: — (nicht freigegeben)');
  });

  it('nimmt das Telefon nie mit (personenbezogen)', () => {
    expect(text).not.toContain('GEHEIM');
    // Die Lückenzeile „Einheiten ohne Telefon“ ist erlaubt, die Blöcke kennen kein Telefon.
    expect(sprechgruppenTeil(text)).not.toMatch(/Telefon|Mobil|Festnetz/);
  });

  it('kommt ohne Piktogramme aus', () => {
    expect(text).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it('nennt fehlende Quellen im Bericht, statt sie zu verschweigen', () => {
    const t = bericht(
      quellen({
        abschnitte: { zustand: 'fehler', daten: [] },
        einheiten: { zustand: 'gesperrt', daten: [] },
      }),
    );
    expect(t).toContain('## Quellen');
    expect(t).toContain('- Abschnitte: nicht geladen — diese Angaben fehlen');
    expect(t).toContain('- Einheiten: nicht freigegeben — diese Angaben fehlen');
    // Mit Abschnitten und Einheiten gibt es den Abschnitt nicht; Fahrzeuge trägt die Tabelle nicht.
    const ohneFahrzeuge = quellen({
      abschnitte: daten([abschnitt(1)]),
      fahrzeuge: { zustand: 'gesperrt', daten: [] },
    });
    expect(bericht(ohneFahrzeuge)).not.toContain('## Quellen');
  });

  it('behauptet „keine Kräfte erfasst“ nur, wenn Abschnitte und Einheiten geladen sind', () => {
    const t = bericht(
      quellen({
        abschnitte: { zustand: 'gesperrt', daten: [] },
        einheiten: { zustand: 'gesperrt', daten: [] },
      }),
    );
    expect(t).not.toContain('keine Kräfte erfasst');
    expect(t).toContain('_(keine Zeilen: Quellen fehlen, siehe oben)_');
    const leer = quellen();
    expect(rendereFunkplanMarkdown({ bloecke: [] }, 'X', funkplanLuecken(leer), leer)).toContain(
      '## Sprechgruppen\n\n_(keine Kräfte erfasst)_',
    );
  });

  it('entschärft Markdown-Zeichen in Namen', () => {
    const q2 = quellen({
      abschnitte: daten([abschnitt(1, { name: 'A*B_C', sprechgruppen: [sg(1, 'TMO', '1')] })]),
    });
    expect(bericht(q2)).toContain('**A\\*B\\_C**');
  });

  it('Rundlauf durch den Renderer: Sonderzeichen in allen Feldern bleiben Text (auch ~)', () => {
    const roh = {
      abschnitt: 'A*B_C [x] \\ `code` ~1~',
      rufname: 'Meier~Schulz',
      einheit: 'Zug ~2~ [Reserve]',
      sg: 'TMO 412_F_DRK',
      zweck: 'Lage ~Nord~ *eilig*',
      bezeichnung: 'ELW ~2~',
    };
    const kanal = { ...sg(1, 'TMO', roh.sg), hinweis: roh.zweck };
    const q3 = quellen({
      abschnitte: daten([
        abschnitt(1, { name: roh.abschnitt, rufname: roh.rufname, sprechgruppen: [kanal] }),
      ]),
      einheiten: daten([
        einheit(10, { name: roh.einheit, abschnitt_id: 1, sprechgruppen: [kanal] }),
      ]),
      fuehrungsstelle: fs({ bezeichnung: roh.bezeichnung, sprechgruppen: [kanal] }),
    });
    const { container } = render(<Markdown unterEbene={2}>{bericht(q3)}</Markdown>);
    for (const wert of Object.values(roh)) {
      expect(container.textContent, wert).toContain(wert);
    }
    expect(container.querySelectorAll('del, a, code')).toHaveLength(0);
    // Kursiv steht nur die Bedingung des Blocks, nie ein Name.
    expect([...container.querySelectorAll('em')].map((e) => e.textContent)).toEqual(['TMO']);
  });

  it('Rundlauf: GFM-Autolinks in Namen bleiben Text, ohne <a> (LFH-868)', () => {
    const kanal = { ...sg(1, 'TMO', AUTOLINKS.http), hinweis: AUTOLINKS.gross };
    const q4 = quellen({
      abschnitte: daten([
        abschnitt(1, { name: AUTOLINKS.www, rufname: AUTOLINKS.mail, sprechgruppen: [kanal] }),
      ]),
      einheiten: daten([
        einheit(10, { name: AUTOLINKS.spitz, abschnitt_id: 1, sprechgruppen: [kanal] }),
      ]),
    });
    const { container } = render(<Markdown unterEbene={2}>{bericht(q4)}</Markdown>);
    expect(container.querySelectorAll('a')).toHaveLength(0);
    for (const wert of Object.values(AUTOLINKS)) {
      expect(sichtbar(container.textContent), wert).toContain(wert);
    }
  });
});

describe('md (LFH-868)', () => {
  it('bricht GFM-Autolinks, ohne den sichtbaren Text zu ändern', () => {
    for (const wert of Object.values(AUTOLINKS)) {
      const { container } = render(<Markdown unterEbene={2}>{md(wert)}</Markdown>);
      expect(container.querySelector('a'), wert).toBeNull();
      expect(sichtbar(container.textContent), wert).toBe(wert);
    }
  });

  it('lässt Text ohne Autolink unverändert', () => {
    expect(md('OV Nord, Zug 2 @ Halle 3. www-Team')).toBe('OV Nord, Zug 2 @ Halle 3. www-Team');
  });
});

// ── Eigene Führungsstelle (LFH-849 D4) ─────────────────────────────────────────────────────────

describe('fuehrungsstelleErfasst', () => {
  it('ist ohne Daten und mit leeren Angaben nicht erfasst', () => {
    expect(fuehrungsstelleErfasst(null)).toBe(false);
    expect(
      fuehrungsstelleErfasst({
        art: 'mobil',
        sprechgruppen: [],
        verbindungen: [],
        fahrzeug_ids: [],
      }),
    ).toBe(false);
    expect(
      fuehrungsstelleErfasst({
        art: 'mobil',
        sprechgruppen: [],
        verbindungen: [],
        fahrzeug_ids: [],
        rufname: '  ',
      }),
    ).toBe(false);
  });

  it.each<[string, Fuehrungsstelle]>([
    [
      'Rufname',
      {
        art: 'mobil',
        sprechgruppen: [],
        verbindungen: [],
        fahrzeug_ids: [],
        rufname: 'Florian Stadt 10/1',
      },
    ],
    [
      'Verbindung',
      {
        art: 'mobil',
        sprechgruppen: [],
        verbindungen: [{ id: 1, mittel: 'mobil', wert: '0171 1234567', hinweis: null }],
        fahrzeug_ids: [],
      },
    ],
    [
      'Sprechgruppe',
      { art: 'mobil', sprechgruppen: [sg(1, 'TMO', '311')], verbindungen: [], fahrzeug_ids: [] },
    ],
    ['Fahrzeug', { art: 'mobil', sprechgruppen: [], verbindungen: [], fahrzeug_ids: [41] }],
  ])('ist mit %s allein erfasst', (_, daten) => {
    expect(fuehrungsstelleErfasst(daten)).toBe(true);
  });
});

describe('baueFunkplanTabelle · eigene Führungsstelle', () => {
  const mitFs = quellen({
    abschnitte: daten([
      abschnitt(1, { name: 'Abschnitt Nord', sprechgruppen: [sg(1, 'TMO', '311')] }),
    ]),
    fuehrungsstelle: fs({
      rufname: 'Florian Stadt 10/1',
      sprechgruppen: [sg(1, 'TMO', '311'), sg(2, 'DMO', '505')],
      verbindungen: [{ id: 9, mittel: 'mobil', wert: '0171 GEHEIM', hinweis: null }],
    }),
  });

  it('hat ohne erfasste Führungsstelle keine Zeile', () => {
    for (const fuehrungsstelle of [
      fs(),
      { zustand: 'laden', daten: null },
      { zustand: 'gesperrt', daten: null },
    ] as const) {
      const t = tabelle(
        quellen({
          abschnitte: daten([abschnitt(1, { sprechgruppen: [sg(1, 'TMO', '311')] })]),
          fuehrungsstelle,
        }),
      );
      expect(alleStellen(t)).toEqual(['ab-1']);
    }
  });

  it('steht erfasst als erste Zeile ihrer Sprechgruppen und leitet sie', () => {
    const t = tabelle(mitFs);
    expect(alleStellen(t)).toEqual(['fs', 'ab-1', 'fs']);
    expect(t.bloecke[0].zeilen[0]).toMatchObject({
      key: 'sg-1:fs',
      lfd: 'a',
      art: 'fuehrungsstelle',
      id: null,
      name: 'Führungsstelle',
      zusatz: null,
      rufname: 'Florian Stadt 10/1',
      rolle: 'leitet',
      auchIn: [2],
      telefon: [{ id: 9, mittel: 'mobil', wert: '0171 GEHEIM', hinweis: null }],
    });
    expect(t.bloecke[0].zeilen[1]).toMatchObject({ stelle: 'ab-1', rolle: 'teilnehmer' });
  });

  it('steht ohne Sprechgruppe im Block „ohne Sprechgruppe“ vor den Abschnitten', () => {
    const t = tabelle(
      quellen({
        abschnitte: daten([abschnitt(1)]),
        fuehrungsstelle: fs({ rufname: 'Florian 10/1' }),
      }),
    );
    expect(t.bloecke).toHaveLength(1);
    expect(t.bloecke[0].key).toBe('ohne');
    expect(alleStellen(t)).toEqual(['fs', 'ab-1']);
  });

  it('nennt die Bezeichnung als Zusatz der Stelle, ohne Bezeichnung keinen (LFH-1181)', () => {
    const mit = tabelle(
      quellen({
        abschnitte: daten([abschnitt(1)]),
        fuehrungsstelle: fs({ bezeichnung: 'ELW 2 Musterstadt', rufname: 'Florian 10/1' }),
      }),
    );
    expect(fsZeile(mit)).toMatchObject({ name: 'Führungsstelle', zusatz: 'ELW 2 Musterstadt' });

    const ohne = tabelle(
      quellen({
        abschnitte: daten([abschnitt(1)]),
        fahrzeuge: daten([fahrzeug(100, { fahrzeugtyp: 'ELW 2' })]),
        fuehrungsstelle: fs({ rufname: 'Florian 10/1', fahrzeug_ids: [100] }),
      }),
    );
    expect(fsZeile(ohne)).toMatchObject({ name: 'Führungsstelle', zusatz: null });
  });

  it('trägt die Bezeichnung in den Markdown (LFH-1181)', () => {
    const q = quellen({
      fuehrungsstelle: fs({ bezeichnung: 'TEL Rathaus', rufname: 'Florian 10/1' }),
    });
    expect(bericht(q)).toContain('- a **Führungsstelle** (TEL Rathaus) · Rufname Florian 10/1');
  });

  it('ein Einsatzleiter allein erfasst die Zeile (LFH-1199)', () => {
    const t = tabelle(
      quellen({
        fuehrungsstelle: fs({
          einsatzleiter: {
            art: 'extern',
            name: 'KBM Weber',
            personal_noch_disponiert: false,
            seit: '2026-10-11 12:30:00',
          },
        }),
      }),
    );
    expect(alleStellen(t)).toEqual(['fs']);
    // Der Name steht in keiner Spalte der Tabelle.
    expect(JSON.stringify(t.bloecke[0].zeilen[0])).not.toContain('Weber');
  });

  it('beginnt den ersten Block im Bericht mit der Führungsstelle, ohne ihr Telefon', () => {
    const text = bericht(mitFs);
    const teil = sprechgruppenTeil(text).split('\n');
    expect(teil.slice(2, 7)).toEqual([
      '### 1 · TMO 311',
      '',
      '_TMO_',
      '',
      '- a **Führungsstelle** · Rufname Florian Stadt 10/1 · leitet · auch in 2',
    ]);
    expect(teil[7]).toBe('- b **Abschnitt Nord**');
    expect(text).not.toContain('GEHEIM');
  });

  it('nennt die eigene Gegenstelle nur, solange sie nicht erfasst ist oder nicht vorliegt', () => {
    expect(gegenstelleHinweis(mitFs)).toBeNull();
    expect(gegenstelleHinweis(quellen())).toBe('nicht erfasst');
    expect(
      gegenstelleHinweis(quellen({ fuehrungsstelle: { zustand: 'gesperrt', daten: null } })),
    ).toBe('nicht freigegeben');
    expect(
      gegenstelleHinweis(quellen({ fuehrungsstelle: { zustand: 'fehler', daten: null } })),
    ).toBe('nicht geladen');

    expect(bericht(mitFs)).not.toContain('Eigene Gegenstelle');
    expect(bericht(quellen())).toContain('- Eigene Gegenstelle (Führungsstelle): nicht erfasst');
    expect(bericht(quellen({ fuehrungsstelle: { zustand: 'fehler', daten: null } }))).toContain(
      '- Eigene Gegenstelle (Führungsstelle): — (nicht geladen)',
    );
  });

  it('zählt die Verbindung Führungsstelle → oberster Abschnitt in den Lücken', () => {
    const q = quellen({
      abschnitte: daten([
        abschnitt(1, { name: 'Abschnitt Nord', sprechgruppen: [sg(3, 'TMO', '312')] }),
      ]),
      fuehrungsstelle: fs({ sprechgruppen: [sg(1, 'TMO', '311')] }),
    });
    expect(bericht(q)).toContain(
      '- Verbindungen ohne gemeinsame Sprechgruppe: 1 (Abschnitt Nord → Führungsstelle)',
    );
  });
});

// ── Kommunikationsskizze im Lagebericht (LFH-893 D10) ──────────────────────────────────────────

describe('rendereFunkplanMarkdown · Kommunikationsskizze', () => {
  const BN = sg(1, 'TMO', 'BN_BOS');
  const leitstelle: KommunikationsStelleMitKanaelen = {
    id: 4,
    stellenart: 'leitstelle',
    bezeichnung: 'ILS Musterhausen',
    verbindungen: [{ id: 1, mittel: 'festnetz', wert: '0421 112233' }],
    sprechgruppen: [{ sprechgruppe: BN, status: 'geplant' }],
  };
  const funkQuellen = quellen({
    fuehrungsstelle: fs({ rufname: 'Florian Musterstadt 10/1', sprechgruppen: [BN] }),
    abschnitte: daten([abschnitt(1, { name: 'EA 1', rufname: 'EA_1', sprechgruppen: [BN] })]),
  });
  function skizzenBericht(
    p: {
      stellen?: Quelle<KommunikationsStelleMitKanaelen>;
      skizze?: SkizzenQuelle;
      gueltigAb?: string | null;
      q?: FunkplanQuellen;
    } = {},
  ): string {
    const q = p.q ?? funkQuellen;
    const zusatz = {
      stellen: p.stellen ?? daten([leitstelle]),
      skizze: p.skizze ?? {
        zustand: 'daten' as const,
        daten: {
          ...LEER_SKIZZE,
          verbindungen: [
            {
              id: 1,
              von: { art: 'fuehrungsstelle' as const, id: null },
              nach: { art: 'stelle' as const, id: 4 },
              art: 'daten' as const,
              medium: 'leitung' as const,
              status: 'geplant' as const,
              verkehr: null,
              hinweis: 'Rückruf 0171 999',
            },
          ],
        },
      },
    };
    const netz = baueFernmeldenetz({ ...q, ...zusatz, einsatzId: 1, mitglieder: daten([]) });
    return rendereFunkplanMarkdown(tabelle(q, zusatz), 'X', funkplanLuecken(q), q, {
      netz,
      gueltigAb: p.gueltigAb === undefined ? '041200Okt26' : p.gueltigAb,
    });
  }

  it('steht nach den Sprechgruppen mit „Gültig ab“ und Verbindungen, ohne die Sprechgruppen zu wiederholen', () => {
    const text = skizzenBericht();
    const ab = text.indexOf('## Kommunikationsskizze');
    expect(ab).toBeGreaterThan(text.indexOf('## Sprechgruppen'));
    const teil = text.slice(ab);
    expect(teil).toContain('**Gültig ab:** 041200Okt26');
    expect(teil).toContain('### Verbindungen');
    expect(teil).toContain('- Einsatzleitung – ILS Musterhausen: Daten, leitergebunden, geplant');
    expect(teil).not.toContain('### Sprechgruppen');
    expect(teil).not.toContain('BN\\_BOS');
  });

  it('führt die externe Stelle im Block ihrer Sprechgruppe mit „geplant“', () => {
    expect(sprechgruppenTeil(skizzenBericht())).toContain(
      [
        '### 1 · TMO BN\\_BOS',
        '',
        '_TMO_',
        '',
        '- a **Führungsstelle** · Rufname Florian Musterstadt 10/1 · leitet',
        '- b **EA 1** · Rufname EA\\_1',
        '- c **ILS Musterhausen** · geplant',
      ].join('\n'),
    );
  });

  it('schreibt keine Rufnummer, auch nicht aus dem Hinweis einer Verbindung', () => {
    const text = skizzenBericht();
    expect(text).not.toContain('0421');
    expect(text).not.toContain('0171');
  });

  it('bleibt im Renderer Text: der Name der Sprechgruppe wird nicht zur Auszeichnung', () => {
    const { container } = render(<Markdown unterEbene={2}>{skizzenBericht()}</Markdown>);
    expect(container.textContent).toContain('1 · TMO BN_BOS');
    expect(container.querySelectorAll('del, a, code')).toHaveLength(0);
    expect([...container.querySelectorAll('em')].map((e) => e.textContent)).toEqual(['TMO']);
  });

  it('schreibt „—“ bei fehlendem „Gültig ab“ und nennt leere Verbindungen', () => {
    const text = skizzenBericht({
      gueltigAb: null,
      q: quellen({ sprechgruppen: daten([sg(9, 'DMO', '999', true)]) }),
      stellen: daten([]),
      skizze: { zustand: 'daten', daten: LEER_SKIZZE },
    });
    expect(text).toContain('**Gültig ab:** —');
    expect(text).toContain('### 1 · DMO 999\n\n_DMO_\n\n_(keine Teilnehmer)_');
    expect(text).toContain('### Verbindungen\n\n_(keine)_');
  });

  it('nennt fehlende externe Stellen und Skizzendaten mit Grund', () => {
    const text = skizzenBericht({
      stellen: { zustand: 'fehler', daten: [] },
      skizze: { zustand: 'gesperrt', daten: null },
    });
    const teil = text.slice(text.indexOf('## Kommunikationsskizze'));
    expect(teil).toContain('**Gültig ab:** — (nicht freigegeben)');
    expect(teil).toContain('- Externe Stellen: nicht geladen — diese Angaben fehlen');
    expect(teil).toContain('- Daten der Skizze: nicht freigegeben — diese Angaben fehlen');
    expect(teil).toContain('### Verbindungen\n\n— (nicht freigegeben)');
    // Der Block steht trotzdem, mit den bekannten Teilnehmern.
    expect(sprechgruppenTeil(text)).toContain('- a **Führungsstelle**');
  });

  it('nennt den Grund, wenn ohne Abschnitte keine Skizze entsteht', () => {
    const text = skizzenBericht({ q: quellen({ abschnitte: { zustand: 'gesperrt', daten: [] } }) });
    expect(text).toContain(
      '## Kommunikationsskizze\n\n_(keine Verbindungen: Abschnitte nicht freigegeben)_',
    );
  });

  it('lässt den Abschnitt weg, solange der Aufrufer kein Netz übergibt', () => {
    const q = quellen();
    expect(rendereFunkplanMarkdown({ bloecke: [] }, 'X', funkplanLuecken(q), q)).not.toContain(
      'Kommunikationsskizze',
    );
  });
});

describe('baueFunkplanTabelle · Führungsstelle ohne Netz (LLH-2492)', () => {
  const voll: Fuehrungsstelle = {
    art: 'mobil',
    rufname: 'Florian Stadt 10/1',
    standort_adresse: 'Hauptstr. 1',
    sprechgruppen: [sg(1, 'TMO', '311')],
    verbindungen: [{ id: 9, mittel: 'mobil', wert: '0171 GEHEIM', hinweis: null }],
    fahrzeug_ids: [],
  };
  const gekuerzt = lagebildKuerzen({
    queryKey: einsatzKeys.fuehrungsstelle(1),
    state: { data: voll },
  }).state.data as Fuehrungsstelle;
  const q = quellen({
    abschnitte: daten([abschnitt(1, { sprechgruppen: [sg(1, 'TMO', '311')] })]),
    einheiten: daten([einheit(10, { abschnitt_id: 1, funkrufname: 'Florian 1/10' })]),
    fuehrungsstelle: { zustand: 'daten', daten: gekuerzt },
  });

  it('nennt das Telefon der Zeile fs „nicht geladen“, nicht leer', () => {
    expect(fsZeile(tabelle(q))).toMatchObject({
      key: 'sg-1:fs',
      telefon: [],
      telefonNichtGeladen: true,
    });
    const mitNetz = fsZeile(
      tabelle(quellen({ fuehrungsstelle: { zustand: 'daten', daten: voll } })),
    );
    expect(mitNetz?.telefonNichtGeladen).toBeUndefined();
  });

  it('stellt eine Führungsstelle nur mit Telefon als Zeile, Telefon „nicht geladen“', () => {
    const nurTelefon = lagebildKuerzen({
      queryKey: einsatzKeys.fuehrungsstelle(1),
      state: {
        data: {
          art: 'mobil',
          sprechgruppen: [],
          verbindungen: voll.verbindungen,
          fahrzeug_ids: [],
        } satisfies Fuehrungsstelle,
      },
    }).state.data as Fuehrungsstelle;
    const qn = quellen({ fuehrungsstelle: { zustand: 'daten', daten: nurTelefon } });
    expect(fsZeile(tabelle(qn))).toMatchObject({ key: 'ohne:fs', telefonNichtGeladen: true });
    expect(gegenstelleHinweis(qn)).toBeNull();
  });

  it('zählt das fehlende Telefon der Führungsstelle nicht als Lücke', () => {
    const l = funkplanLuecken(q);
    expect(l.einheitenOhneTelefon).toEqual({ zustand: 'daten', treffer: [expect.anything()] });
    expect(JSON.stringify(l)).not.toContain('Führungsstelle');
    expect(gegenstelleHinweis(q)).toBeNull();
    expect(fsZeile(tabelle(q))?.luecken).toMatchObject({ ohneTelefon: false });
  });
});
