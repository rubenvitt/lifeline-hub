/**
 * LLH-2322: Ab 24 h vor der Höchstdauer steht im Kopf, wann die Anmeldung endet, mit dem Weg zum
 * Erneuern. Die Stufe folgt der Serveruhr im Minutentakt, auch nach einem Uhrsprung (verdeckter Tab).
 */
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SitzungsBenutzer } from './identitaet';
import type { SitzungsUnterbrechung } from './AuthContext';
import { erneuernSchliessen, leseErneuernOffen } from './anmeldungEndet';
import AnmeldungEndetHinweis from './AnmeldungEndetHinweis';

const STUNDE = 3_600_000;
/** UTC-Wire-Zeitpunkt wie `/me` ihn liefert (`2026-12-07 14:30:00`). */
function wire(ms: number): string {
  return new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
}

let benutzer: SitzungsBenutzer;
let unterbrechung: SitzungsUnterbrechung | null;

vi.mock('./AuthContext', async (echt) => ({
  ...(await echt<typeof import('./AuthContext')>()),
  useAuth: () => ({ benutzer, unterbrechung }),
}));

function person(endet: string | undefined): SitzungsBenutzer {
  return {
    id: 1,
    anzeigename: 'Anna Admin',
    benutzername: 'anna',
    sitzung_endet_spaetestens: endet,
  } as SitzungsBenutzer;
}

beforeEach(() => {
  unterbrechung = null;
});

afterEach(() => {
  erneuernSchliessen();
  vi.useRealTimers();
});

describe('AnmeldungEndetHinweis (LLH-2322)', () => {
  it('weit vor der Höchstdauer zeigt der Kopf nichts', () => {
    benutzer = person(wire(Date.now() + 25 * STUNDE));
    const { container } = render(<AnmeldungEndetHinweis kompakt={false} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('ab 24 h steht das Ende im Kopf, ein Klick öffnet das Erneuern', async () => {
    benutzer = person(wire(Date.now() + 5 * STUNDE));
    render(<AnmeldungEndetHinweis kompakt={false} />);
    const knopf = screen.getByRole('button', { name: /Anmeldung endet .+ erneuern/i });
    expect(knopf).toHaveTextContent(/ANMELDUNG ENDET/);
    expect(knopf).toHaveAttribute('data-stufe', 'bald');
    await userEvent.click(knopf);
    expect(leseErneuernOffen()).toBe(true);
  });

  it('schmal nur das Symbol, mit demselben zugänglichen Namen', () => {
    benutzer = person(wire(Date.now() + 5 * STUNDE));
    render(<AnmeldungEndetHinweis kompakt />);
    const knopf = screen.getByRole('button', { name: /Anmeldung endet .+ erneuern/i });
    expect(knopf).not.toHaveTextContent(/ANMELDUNG/);
  });

  it('ein gekoppeltes Gerät und eine unterbrochene Sitzung zeigen nichts', () => {
    benutzer = {
      ...person(wire(Date.now() + STUNDE)),
      geraet: { id: 9 },
    } as unknown as SitzungsBenutzer;
    const geraet = render(<AnmeldungEndetHinweis kompakt={false} />);
    expect(geraet.container).toBeEmptyDOMElement();
    geraet.unmount();
    benutzer = person(wire(Date.now() + STUNDE));
    unterbrechung = { bisher: benutzer, seit: Date.now() };
    const unterbrochen = render(<AnmeldungEndetHinweis kompakt={false} />);
    expect(unterbrochen.container).toBeEmptyDOMElement();
  });

  it('springt die Uhr (verdeckter Tab), gilt beim nächsten Minutentakt die neue Stufe', () => {
    vi.useFakeTimers({
      toFake: ['Date', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'],
    });
    const start = Date.UTC(2026, 11, 7, 10, 0, 30);
    vi.setSystemTime(start);
    benutzer = person(wire(start + 2 * STUNDE));
    render(<AnmeldungEndetHinweis kompakt={false} />);
    expect(screen.getByRole('button')).toHaveAttribute('data-stufe', 'bald');
    vi.setSystemTime(start + 90 * 60_000);
    act(() => vi.advanceTimersByTime(60_000));
    expect(screen.getByRole('button')).toHaveAttribute('data-stufe', 'gleich');
  });
});
