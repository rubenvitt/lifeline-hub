import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { parseEinheitFeld } from './deeplinks';
import { ROLL_FRIST_MS } from './rollGedaechtnis';
import { useFeldmarke, type FeldmarkeLage } from './useFeldmarke';

/** Ein `ResizeObserver`, dessen Rückrufe der Test selbst auslöst. */
const beobachter: (() => void)[] = [];
class ResizeObserverSonde {
  // Ein Beobachter meldet einmal je Durchgang, auch wenn er zwei Elemente beobachtet.
  constructor(private readonly rueckruf: () => void) {
    beobachter.push(rueckruf);
  }
  observe() {}
  unobserve() {}
  disconnect() {
    const i = beobachter.indexOf(this.rueckruf);
    if (i >= 0) beobachter.splice(i, 1);
  }
}
const seiteWaechst = () => act(() => beobachter.slice().forEach((r) => r()));

const rollen = vi.fn();

function Probe({
  lage,
  traeger = 1,
  ausloeser = true,
}: {
  lage: FeldmarkeLage;
  traeger?: number;
  ausloeser?: boolean;
}) {
  const feld = useFeldmarke(parseEinheitFeld, lage, traeger);
  const location = useLocation();
  return (
    <>
      <output data-testid="adresse">{location.search}</output>
      <output data-testid="feld">{feld ?? ''}</output>
      <div data-feldmarke="funkrufname" data-testid="ziel" tabIndex={-1}>
        {ausloeser && (
          <span data-lfh="angabe-anker">
            <button type="button">Funkrufname eintragen</button>
          </span>
        )}
      </div>
    </>
  );
}

function setup(adresse: string, props: Parameters<typeof Probe>[0] = { lage: 'bereit' }) {
  const wurzel = (p: Parameters<typeof Probe>[0]) => (
    <MemoryRouter initialEntries={[adresse]}>
      <Probe {...p} />
    </MemoryRouter>
  );
  const ergebnis = render(wurzel(props));
  return { neu: (p: Parameters<typeof Probe>[0]) => ergebnis.rerender(wurzel(p)) };
}

const adresse = () => screen.getByTestId('adresse').textContent;
const feld = () => screen.getByTestId('feld').textContent;

beforeEach(() => {
  beobachter.length = 0;
  rollen.mockReset();
  vi.stubGlobal('ResizeObserver', ResizeObserverSonde);
  Element.prototype.scrollIntoView = rollen;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('useFeldmarke (LLH-2432)', () => {
  it('rollt zum Feld, hebt es hervor, setzt den Fokus auf den Auslöser und räumt die Marke', async () => {
    setup('/x?feld=funkrufname&ansicht=liste');
    await waitFor(() => expect(adresse()).toBe('?ansicht=liste'));
    expect(rollen).toHaveBeenCalledWith({ block: 'start' });
    expect(rollen.mock.contexts[0]).toBe(screen.getByTestId('ziel'));
    expect(feld()).toBe('funkrufname');
    expect(screen.getByRole('button', { name: 'Funkrufname eintragen' })).toHaveFocus();
  });

  it('ohne Auslöser bekommt das Feld selbst den Fokus', async () => {
    setup('/x?feld=funkrufname', { lage: 'bereit', ausloeser: false });
    await waitFor(() => expect(adresse()).toBe(''));
    expect(screen.getByTestId('ziel')).toHaveFocus();
  });

  it('bleibt im Bild, wenn darüber Inhalt nachwächst', async () => {
    setup('/x?feld=funkrufname');
    await waitFor(() => expect(adresse()).toBe(''));
    const vorher = rollen.mock.calls.length;
    seiteWaechst();
    expect(rollen).toHaveBeenCalledTimes(vorher + 1);
  });

  it('gibt auf, sobald die Person selbst rollt', async () => {
    setup('/x?feld=funkrufname');
    await waitFor(() => expect(adresse()).toBe(''));
    const vorher = rollen.mock.calls.length;
    act(() => {
      window.dispatchEvent(new Event('wheel'));
    });
    seiteWaechst();
    expect(rollen).toHaveBeenCalledTimes(vorher);
  });

  it('gibt nach der Frist auf', () => {
    vi.useFakeTimers();
    setup('/x?feld=funkrufname');
    const vorher = rollen.mock.calls.length;
    expect(vorher).toBeGreaterThan(0);
    act(() => {
      vi.advanceTimersByTime(ROLL_FRIST_MS);
    });
    seiteWaechst();
    expect(rollen).toHaveBeenCalledTimes(vorher);
  });

  it('wartet, bis die Seite bereit ist', async () => {
    const { neu } = setup('/x?feld=funkrufname', { lage: 'warten' });
    expect(rollen).not.toHaveBeenCalled();
    expect(adresse()).toBe('?feld=funkrufname');
    expect(feld()).toBe('');
    neu({ lage: 'bereit' });
    await waitFor(() => expect(adresse()).toBe(''));
    expect(rollen).toHaveBeenCalled();
    expect(feld()).toBe('funkrufname');
  });

  it('ein unbekannter Wert wird still geräumt', async () => {
    setup('/x?feld=quatsch', { lage: 'warten' });
    await waitFor(() => expect(adresse()).toBe(''));
    expect(rollen).not.toHaveBeenCalled();
    expect(feld()).toBe('');
  });

  it('ein Feld, das die Seite nicht zeichnet, wird still geräumt', async () => {
    setup('/x?feld=telefon');
    await waitFor(() => expect(adresse()).toBe(''));
    expect(rollen).not.toHaveBeenCalled();
    expect(feld()).toBe('');
  });

  it('verwirft die Marke, wenn die Seite ihr Ziel nicht hat', async () => {
    setup('/x?feld=funkrufname', { lage: 'verwerfen' });
    await waitFor(() => expect(adresse()).toBe(''));
    expect(rollen).not.toHaveBeenCalled();
    expect(feld()).toBe('');
  });

  it('wirkt einmal je Verlaufseintrag: ein neuer Stand der Seite springt nicht erneut', async () => {
    const { neu } = setup('/x?feld=funkrufname');
    await waitFor(() => expect(adresse()).toBe(''));
    act(() => {
      window.dispatchEvent(new Event('wheel'));
    });
    const vorher = rollen.mock.calls.length;
    neu({ lage: 'warten' });
    neu({ lage: 'bereit' });
    expect(rollen).toHaveBeenCalledTimes(vorher);
    expect(feld()).toBe('funkrufname');
  });

  it('die Hervorhebung endet mit dem Träger und kommt nicht wieder', async () => {
    const { neu } = setup('/x?feld=funkrufname');
    await waitFor(() => expect(feld()).toBe('funkrufname'));
    neu({ lage: 'bereit', traeger: 2 });
    expect(feld()).toBe('');
    neu({ lage: 'bereit', traeger: 1 });
    expect(feld()).toBe('');
  });
});
