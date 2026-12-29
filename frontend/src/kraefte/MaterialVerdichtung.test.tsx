import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { HandyRahmen } from '../test/HandyRahmen';
import { renderMitProviders } from '../test/utils';
import MaterialVerdichtung from './MaterialVerdichtung';
import type { EinsatzMaterial, MaterialStatus } from '../api/types';
import { kraefteuebersichtPfad } from '../routing/deeplinks';

const posten = (status: MaterialStatus, menge = 1) =>
  ({
    status,
    menge,
    art: menge > 1 ? 'verbrauchsgut' : 'geraet',
    ausgegeben: 0,
  }) as EinsatzMaterial;

function setup(material: EinsatzMaterial[] | undefined) {
  return renderMitProviders(
    <MaterialVerdichtung einsatzId={1} material={material} pfad={kraefteuebersichtPfad(1)} />,
  );
}

/** Die Materialaussage über der Liste statt der Personalstärke (LLH-1093, design.md D10). */
describe('MaterialVerdichtung', () => {
  it('zählt Posten gegen die Statusachse: 7 einsatzbereit · 3 im Einsatz · 2 Ausfall', () => {
    setup([
      ...Array.from({ length: 7 }, () => posten('einsatzbereit', 40)),
      ...Array.from({ length: 3 }, () => posten('im_einsatz', 2)),
      posten('defekt'),
      posten('verbraucht', 30),
    ]);
    const zeile = screen.getByTestId('material-verdichtung');
    expect(zeile).toHaveTextContent('7 einsatzbereit');
    expect(zeile).toHaveTextContent('3 im Einsatz');
    expect(zeile).toHaveTextContent('2 Ausfall');
  });

  it('nennt keine Personal- oder Fahrzeugzahl', () => {
    setup([posten('einsatzbereit')]);
    const zeile = screen.getByTestId('material-verdichtung');
    expect(zeile.textContent).not.toMatch(/Stärke|Fzg|verfügbar|\/\//);
  });

  it('tönt Ausfall nur bei mehr als null, das Wort steht immer daneben', () => {
    const { unmount } = setup([posten('einsatzbereit')]);
    const ohne = screen.getByText('0 Ausfall');
    expect(ohne.getAttribute('data-ton')).toBeNull();
    unmount();

    setup([posten('desinfektion_noetig'), posten('defekt')]);
    const mit = screen.getByText('2 Ausfall');
    // Die Textrolle des schwersten Status im Topf: defekt (alarm) vor Desinfektion (achtung).
    expect(mit.getAttribute('data-ton')).toBe('alarm');
    expect(mit.style.color).not.toBe('');
  });

  it('behauptet ohne Daten keine Null, hält aber den Platz (kein Sprung beim Laden)', () => {
    setup(undefined);
    expect(screen.queryByTestId('material-verdichtung')).toBeNull();
    const platz = screen.getByTestId('material-verdichtung-platz');
    // Unsichtbar und für Hilfsmittel verborgen: keine Zahl, kein erreichbarer Link.
    expect(platz).toHaveAttribute('aria-hidden', 'true');
    expect(platz).toHaveStyle({ visibility: 'hidden' });
    expect(platz).not.toBeVisible();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByText(/einsatzbereit/)).not.toBeVisible();
  });

  it('verlinkt auf das Meldebild', () => {
    setup([]);
    expect(screen.getByRole('link', { name: 'Kräfte' })).toHaveAttribute(
      'href',
      '/einsaetze/1/kraefteuebersicht',
    );
  });
});

describe('MaterialVerdichtung am Handy im neuen Rahmen (nj8658vv)', () => {
  const amHandy = (material: EinsatzMaterial[] | undefined) =>
    renderMitProviders(
      <HandyRahmen>
        <MaterialVerdichtung einsatzId={1} material={material} pfad={kraefteuebersichtPfad(1)} />
      </HandyRahmen>,
    );

  it('ist eine rollende Zeile mit dem Ausfall vorn, ohne Ziel und deshalb nur so hoch wie ihr Text', () => {
    amHandy([posten('einsatzbereit'), posten('defekt')]);
    const zeile = screen.getByRole('group', { name: 'Material in Zahlen' });
    expect(zeile).toHaveClass('lfh-zahlenzeile');
    expect([...zeile.querySelectorAll('[data-lfh="kennzahl"]')].map((e) => e.textContent)).toEqual([
      '1 Ausfall',
      '1 einsatzbereit',
      '0 im Einsatz',
    ]);
    expect(zeile.querySelector('[data-ton="alarm"]')).toHaveTextContent('1 Ausfall');
    // Den Sprung trägt dort die Kopfzeile der Seite (`MaterialPage`).
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('hält ohne Daten den Platz, ohne eine Null zu behaupten', () => {
    amHandy(undefined);
    expect(screen.queryByRole('group', { name: 'Material in Zahlen' })).toBeNull();
    expect(screen.getByTestId('material-verdichtung-platz')).toHaveStyle({ visibility: 'hidden' });
  });
});
