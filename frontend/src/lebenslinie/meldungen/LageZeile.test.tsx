import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { LageMeldung } from '../../api/types';
import { LageZeile } from './LageZeile';
import { meldung } from './meldungFixture';
import { EINGEARBEITET, lageVon } from './meldungenUmgebung';

const zeige = (teil: Partial<LageMeldung> = {}) => {
  const eintrag = lageVon(meldung(1), { text: 'Deich hält', ...teil });
  const { container } = render(<LageZeile eintrag={eintrag} zeit={(utc) => utc.slice(11, 16)} />);
  const lies = (teil: string) => container.querySelector(`.ll-meldung-${teil}`)?.textContent;
  return [lies('zeit'), lies('von'), lies('text'), lies('stand')];
};

describe('LageZeile', () => {
  it('zeigt Text für die Lage und Ort, nicht den Wortlaut', () => {
    expect(zeige({ ort: 'Mühlbachweg' })).toEqual([
      '10:00',
      'Mühlbachweg',
      'Deich hält',
      'gemeldet von Trupp 1',
    ]);
  });

  it('nennt ohne Ort, wer sie gemeldet hat, und sonst nichts', () => {
    expect(zeige()).toEqual(['10:00', 'Trupp 1', 'Deich hält', undefined]);
    expect(zeige({ ort: '  ' })[1]).toBe('Trupp 1');
  });

  it.each([
    [{ prioritaet: 'sofort' }, 'Sofortmeldung'],
    [{ richtung: 'extern', is_von_geraet: true }, 'von außen, von einem Gerät'],
    [{ etb_berichtigung_id: 9 }, 'im Tagebuch berichtigt'],
    [EINGEARBEITET, 'eingearbeitet 11:50'],
    [{ is_neu: false }, 'eingearbeitet'],
  ] as const)('sagt, was abweicht: %o', (teil, text) => {
    expect(zeige(teil)[3]).toBe(text);
  });

  it('sagt nicht, ob sie gelesen ist: Gelesen ist nicht eingearbeitet', () => {
    expect(zeige({ meldung_status: 'gesichtet' })).toEqual(zeige({ meldung_status: 'neu' }));
    expect(zeige({ meldung_status: 'erledigt' })[3]).toBeUndefined();
  });
});
