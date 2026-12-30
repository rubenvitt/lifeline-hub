import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { describe, expect, it } from 'vitest';
import { ETB_INHALT_MAX } from '../api/eingabegrenzen';
import { einsatzFixture } from '../test/fixtures';
import { rechteFuer } from '../test/rechte';
import { checkEintrag, isEingangMoeglich } from './eintragPruefung';
import {
  parseZeitBefehl,
  TYP_BEFEHLE,
  TYP_BEFEHLE_MITARBEIT,
  type MetadatenWerte,
} from './schnellerfassungModell';

dayjs.extend(utc);

const JETZT = dayjs.utc('2026-05-29T12:00:00Z');
const BEIDE = { von: 'EA Nord', an: 'ELW 1' };
const check = (
  inhalt: string,
  rest: { wirksam?: MetadatenWerte; zeitGrund?: string | null; typen?: typeof TYP_BEFEHLE } = {},
) =>
  checkEintrag({
    inhalt,
    typen: TYP_BEFEHLE,
    wirksam: BEIDE,
    zeitBefehl: parseZeitBefehl(inhalt, { zone: 'UTC', jetzt: JETZT }),
    zeitGrund: null,
    ...rest,
  });

describe('checkEintrag: was einem Eintrag vor dem Senden fehlt, in fester Folge', () => {
  it('nichts, wenn Text, Von und An dastehen', () => {
    expect(check('Pumpe läuft')).toBeNull();
  });

  it('zuerst der Text', () => {
    expect(check(' \n', { wirksam: {}, zeitGrund: 'x' })).toEqual({ art: 'leer' });
  });

  it('ein lesbares „/zeit“ gilt vor Von und An und nennt den Text ohne es', () => {
    const hinweis = check('Pumpe läuft /zeit 1145', { wirksam: {} });
    expect(hinweis).toMatchObject({ art: 'zeit', rest: 'Pumpe läuft' });
    expect(hinweis?.art === 'zeit' && hinweis.zeitpunkt.utc().format('HHmm')).toBe('1145');
  });

  it('ein Text nur aus einem Befehl, erlaubt ist, was die Rolle schreiben darf', () => {
    expect(check('/anordnung', { wirksam: {} })).toEqual({
      art: 'befehl',
      befehl: { art: 'typ', typ: 'anordnung' },
    });
    expect(check('/anordnung', { typen: TYP_BEFEHLE_MITARBEIT })).toMatchObject({
      befehl: { art: 'unbekannt' },
    });
  });

  it('dann Von und An, dann die Länge, dann eine unlesbare Zeit', () => {
    const lang = `${'x'.repeat(ETB_INHALT_MAX)} /zeit abc `;
    expect(check(lang, { wirksam: {}, zeitGrund: 'Feld' })).toEqual({
      art: 'pflicht',
      seiten: ['von', 'an'],
    });
    expect(check(lang, { zeitGrund: 'Feld' })).toMatchObject({
      art: 'zuLang',
      grund: expect.stringContaining('Inhalt ist zu lang') as string,
    });
    // Im Text vor dem Feld: Dorthin geht der Cursor.
    expect(check('Pumpe /zeit abc läuft', { zeitGrund: 'Feld' })).toMatchObject({
      art: 'zeitUnlesbar',
      angabe: { start: 12, end: 15 },
    });
    expect(check('Pumpe läuft', { zeitGrund: 'Feld' })).toEqual({
      art: 'zeitUnlesbar',
      grund: 'Feld',
      angabe: null,
    });
  });
});

describe('isEingangMoeglich', () => {
  const einsatz = einsatzFixture({ id: 7 });
  const mitarbeit = {
    ...einsatz,
    meine_rolle: 'mitarbeit' as const,
    meine_rechte: rechteFuer('mitarbeit'),
  };
  it.each([
    ['meldung', einsatz, true],
    ['lage', einsatz, true],
    ['anordnung', einsatz, false],
    ['entscheidung', einsatz, false],
    ['meldung', mitarbeit, true],
    ['lage', mitarbeit, false],
  ] as const)('%s', (typ, wer, erwartet) => {
    expect(isEingangMoeglich(typ, wer)).toBe(erwartet);
  });
});
