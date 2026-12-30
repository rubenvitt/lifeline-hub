import { describe, expect, test } from 'vitest';
import { screen } from '@testing-library/react';
import { renderMitProviders } from '../../test/utils';
import { Zahl } from './Zahl';

describe('Zahl', () => {
  test('unbekannt ist „—“, nie 0', () => {
    const { container } = renderMitProviders(<Zahl wert={null} einheit="Einheiten" />);
    expect(container).toHaveTextContent(/^— Einheiten$/);
    expect(screen.getByRole('img', { name: 'unbekannt' })).toHaveTextContent('—');
  });

  test('0 ist bekannt und steht als 0', () => {
    const { container } = renderMitProviders(<Zahl wert={0} einheit="Einheiten" />);
    expect(container).toHaveTextContent(/^0 Einheiten$/);
  });

  test.each([
    [11, '11 von 19 Einheiten'],
    [0, '0 von 19 Einheiten'],
    [null, '— von 19 Einheiten'],
  ])('mit Nenner: %s wird „%s“', (wert, text) => {
    const { container } = renderMitProviders(<Zahl wert={wert} von={19} einheit="Einheiten" />);
    expect(container.textContent).toBe(text);
  });

  test('große Zahlen tragen den Tausenderpunkt', () => {
    const { container } = renderMitProviders(<Zahl wert={1200} einheit="Kräfte" />);
    expect(container).toHaveTextContent('1.200 Kräfte');
  });

  test('führt zu ihren Gezählten, wenn es ein Ziel gibt', () => {
    renderMitProviders(
      <>
        <Zahl wert={11} von={19} einheit="Einheiten" ziel="/kraefte?frage=im-einsatz" />
        <Zahl wert={3} einheit="Fahrzeuge" />
      </>,
    );
    expect(screen.getByRole('link', { name: '11 von 19 Einheiten' })).toHaveAttribute(
      'href',
      '/kraefte?frage=im-einsatz',
    );
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });
});
