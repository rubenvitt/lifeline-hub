import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderMitProviders } from '../../test/utils';
import SchichtplanListe from './SchichtplanListe';
import type { RasterZeile } from './raster';

/**
 * Die Handy-Liste des Schichtplans (LLH-2403): die Pause gehört zu keinem Abschnitt. Ihr Titel
 * steht wie ein Abschnittskopf, nicht wie ein Posten unter dem Kopf darüber.
 */

const ZEILEN: RasterZeile[] = [
  { schluessel: 'einheit:2', titel: 'Streife 2', gruppe: 'Nord' },
  { schluessel: 'pause', titel: 'Pause', gruppe: null, ueberlappungErlaubt: true, alsKopf: true },
];

describe('SchichtplanListe, Pause als eigener Kopf (LLH-2403)', () => {
  it('die Pause steht gedämpft wie ein Abschnittskopf, ein Posten nicht', () => {
    renderMitProviders(
      <SchichtplanListe
        zeilen={ZEILEN}
        bloecke={[]}
        jetzt={0}
        formatZeitraum={() => ''}
        onOeffnen={vi.fn()}
      />,
    );
    const gedaempft = (text: string) =>
      screen
        .getByText(text)
        .closest('.ant-typography')!
        .classList.contains('ant-typography-secondary');
    expect(gedaempft('Nord')).toBe(true);
    expect(gedaempft('Pause')).toBe(true);
    expect(gedaempft('Streife 2')).toBe(false);
  });
});
