import { screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { DEFAULT_KONVENTIONEN } from '../anzeige/format';
import type { PegelAnzeige } from '../api/types';
import { BreiterRahmen } from '../test/HandyRahmen';
import { renderMitProviders } from '../test/utils';
import PegelPaneel from './PegelPaneel';

const JETZT = Date.parse('2026-12-29T18:00:00Z');
const pegel: PegelAnzeige[] = [
  {
    id: 1,
    station_uuid: '47174d8f-1b8e-4599-8a59-b580dd55bc87',
    name: 'MUSTERSTADT',
    gewaesser: 'MÜHLBACH',
    reihenfolge: 0,
    messung: { wasserstand_cm: 312, zeitpunkt: '2026-12-29T17:50:00Z', trend_cm_pro_h: 4.5 },
  },
];

it('zeigt den Wasserstand im neuen Rahmen in Lesegröße, im bisherigen als große Zahl', () => {
  const paneel = (
    <PegelPaneel
      zustand="daten"
      pegel={pegel}
      verlauf={null}
      jetzt={JETZT}
      konv={DEFAULT_KONVENTIONEN}
      onEinstellungen={() => {}}
      onNeuladen={() => {}}
    />
  );
  const { unmount } = renderMitProviders(<BreiterRahmen>{paneel}</BreiterRahmen>);
  expect(screen.getByRole('heading', { name: 'MUSTERSTADT, MÜHLBACH' })).toBeInTheDocument();
  expect(screen.getByText('3,12')).toHaveStyle({ fontSize: '16px' });
  unmount();
  renderMitProviders(paneel);
  expect(screen.getByRole('heading', { name: 'MUSTERSTADT · MÜHLBACH' })).toBeInTheDocument();
  expect(screen.getByText('3,12')).toHaveStyle({ fontSize: '32px' });
});
