import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { armRiegel } from '../../test/riegel';
import { QuittungPlatz, QuittungProvider, useQuittung } from '../bausteine';
import { Unten } from './Unten';

afterEach(() => {
  vi.restoreAllMocks();
});

const zuruecknehmen = vi.fn(() => Promise.resolve());

function Ausloeser() {
  const melde = useQuittung();
  return (
    <button type="button" onClick={() => melde({ text: 'R-001 ausgetragen', zuruecknehmen })}>
      Austragen
    </button>
  );
}

const berichtigen = vi.fn();

function Eintragen() {
  const melde = useQuittung();
  const handlung = { text: 'Berichtigen', onClick: berichtigen };
  return (
    <button type="button" onClick={() => melde({ text: 'Nr. 168 eingetragen', handlung })}>
      Eintragen
    </button>
  );
}

const quittung = () => screen.getByRole('status', { name: 'Quittung' });
const druecke = (name: string) =>
  act(async () => fireEvent.click(screen.getByRole('button', { name })));

describe('Ein Doppeltipp auf die Taste, an deren Stelle danach die Quittung liegt', () => {
  it('schiebt sie nicht ungelesen weg und nimmt nichts zurück, ein Druck danach schon', async () => {
    const warteRiegel = armRiegel();
    render(
      <QuittungProvider>
        <Ausloeser />
        <Unten licht="tag" hand="hand" platz="eigen" onOeffnen={vi.fn()}>
          {null}
        </Unten>
      </QuittungProvider>,
    );
    await druecke('Austragen');
    fireEvent.click(quittung());
    await druecke('Zurücknehmen');
    expect(quittung()).toHaveTextContent('R-001 ausgetragen');
    expect(zuruecknehmen).not.toHaveBeenCalled();

    warteRiegel();
    await druecke('Zurücknehmen');
    expect(zuruecknehmen).toHaveBeenCalledTimes(1);
    fireEvent.click(quittung());
    expect(quittung()).toBeEmptyDOMElement();
  });

  it('löst auch den nächsten Schritt an ihr nicht aus, ein Druck danach schon', async () => {
    const warteRiegel = armRiegel();
    render(
      <QuittungProvider>
        <Eintragen />
        <QuittungPlatz />
      </QuittungProvider>,
    );
    await druecke('Eintragen');
    await druecke('Berichtigen');
    expect(quittung()).toHaveTextContent('Nr. 168 eingetragen');
    expect(berichtigen).not.toHaveBeenCalled();

    warteRiegel();
    await druecke('Berichtigen');
    expect(berichtigen).toHaveBeenCalledTimes(1);
    expect(quittung()).toBeEmptyDOMElement();
  });
});
