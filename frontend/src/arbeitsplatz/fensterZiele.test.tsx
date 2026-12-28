import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { Link, MemoryRouter, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { lagekartePfad } from '../routing/deeplinks';
import { ArbeitsplatzProvider } from './ArbeitsplatzProvider';
import {
  anderesFenster,
  kartenfensterNebenan,
  useAndereFenster,
  useFensterAuftraege,
  zeigeAuftrag,
  zeigeZiel,
} from './fensterZiele';
import type { FensterStand } from './kanal';
import { useOrtWahlFuerAndere, useOrtWahlNebenan } from './ortWahl';

/**
 * Zeigen und Öffnen im anderen Fenster (LLH-2729). Zwei „Fenster“ in einem Prozess wie in
 * `arbeitsplatz.test.tsx`: je ein Router und ein Provider mit eigener Kennung.
 */

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const stand = (pfad: string, bedientAm: number, sichtbar = true): FensterStand => ({
  pfad,
  einsatzId: null,
  bedientAm,
  sichtbar,
});

describe('Ziele im Arbeitsplatz (LLH-2729)', () => {
  it('erkennt „Auf Karte zeigen“ nur an zeigenden Parametern der Lagekarte', () => {
    expect(zeigeAuftrag(lagekartePfad(5, { zentrum: { lat: 52.1, lon: 9.2 } }))).toEqual({
      einsatzId: 5,
    });
    expect(zeigeAuftrag(lagekartePfad(5, { gefahrengebiet: 3 }))).toEqual({ einsatzId: 5 });
    expect(zeigeAuftrag(lagekartePfad(5, { evakuierungsbezirk: 3 }))).toEqual({ einsatzId: 5 });
    expect(zeigeAuftrag(lagekartePfad(5, { abschnitt: 3 }))).toEqual({ einsatzId: 5 });
    expect(zeigeAuftrag(lagekartePfad(5, { ort: 'Hauptstraße 1' }))).toEqual({ einsatzId: 5 });
    // Setzen bleibt im eigenen Fenster, ebenso die bloße Karte und fremde Seiten.
    expect(
      zeigeAuftrag(lagekartePfad(5, { platzieren: { typ: 'schaden', id: 2, zurueck: true } })),
    ).toBeNull();
    expect(zeigeAuftrag(lagekartePfad(5, { zeichnen: { typ: 'gefahrengebiet' } }))).toBeNull();
    expect(zeigeAuftrag(lagekartePfad(5))).toBeNull();
    expect(zeigeAuftrag('/einsaetze/5/meldungen?zentrum=1,2')).toBeNull();
    expect(zeigeAuftrag('//fremd.example/einsaetze/5/lagekarte?zentrum=1,2')).toBeNull();
  });

  it('behält die eigenen Parameter der Karte nebenan und ersetzt die zeigenden', () => {
    expect(
      zeigeZiel('/einsaetze/5/lagekarte?zentrum=52.1,9.2', {
        pathname: '/einsaetze/5/lagekarte',
        search: '?snapshot=3&abschnitt=4',
      }),
    ).toEqual({ pathname: '/einsaetze/5/lagekarte', search: '?snapshot=3&zentrum=52.1%2C9.2' });
    expect(
      zeigeZiel('/einsaetze/5/lagekarte?abschnitt=4', { pathname: '/einsaetze/5/etb', search: '' }),
    ).toEqual({ pathname: '/einsaetze/5/lagekarte', search: '?abschnitt=4' });
  });

  it('wählt das zuletzt bediente sichtbare Fenster; ein verdeckter Tab ist kein Ziel', () => {
    const andere = new Map([
      ['alt', stand('/einsaetze/5/lagekarte', 1)],
      ['neu', stand('/einsaetze/5/lagekarte', 5)],
      ['verdeckt', stand('/einsaetze/5/lagekarte', 9, false)],
      ['fremd', stand('/einsaetze/6/lagekarte', 7)],
      ['liste', stand('/einsaetze/5/etb', 8)],
    ]);
    expect(kartenfensterNebenan(andere, 5)).toBe('neu');
    expect(kartenfensterNebenan(andere, 7)).toBeNull();
    expect(anderesFenster(andere)).toBe('liste');
    expect(anderesFenster(new Map([['verdeckt', stand('/x', 1, false)]]))).toBeNull();
    // Die Wand (LLH-2730) ist nie Ziel, auch zuletzt bedient.
    expect(anderesFenster(new Map([...andere, ['wand', stand('/einsaetze/5/wand', 99)]]))).toBe(
      'liste',
    );
  });
});

const zeige = lagekartePfad(5, { zentrum: { lat: 52.1, lon: 9.2 } });
const oeffnen = new Map<string, (pfad: string) => void>();

function Innen({ id }: { id: string }) {
  useFensterAuftraege();
  const { pathname, search } = useLocation();
  const { imAnderenFenster } = useAndereFenster();
  useEffect(() => {
    oeffnen.set(id, imAnderenFenster);
  }, [id, imAnderenFenster]);
  return (
    <>
      <output data-testid={`ort-${id}`}>{pathname + search}</output>
      <Link to={zeige}>Auf Karte zeigen {id}</Link>
    </>
  );
}

function Fenster({ id, start }: { id: string; start: string }) {
  return (
    <MemoryRouter initialEntries={[start]}>
      <ArbeitsplatzProvider benutzerId={7} fensterId={id}>
        <Innen id={id} />
      </ArbeitsplatzProvider>
    </MemoryRouter>
  );
}

const ort = (id: string) => screen.getByTestId(`ort-${id}`).textContent;
const ruhe = () => act(() => new Promise((r) => setTimeout(r, 50)));

/** Wartet, bis jedes Fenster das andere kennt (die Kanalnachrichten laufen über Node). */
async function bereit() {
  await ruhe();
  await ruhe();
}

describe('Auf Karte zeigen im Fenster nebenan (LLH-2729)', () => {
  it('lässt links die Seite stehen und zentriert rechts die Karte', async () => {
    render(<Fenster id="links" start="/einsaetze/5/meldungen" />);
    render(<Fenster id="rechts" start="/einsaetze/5/lagekarte?snapshot=3" />);
    await bereit();

    fireEvent.click(screen.getByRole('link', { name: 'Auf Karte zeigen links' }));
    await waitFor(() =>
      expect(ort('rechts')).toBe('/einsaetze/5/lagekarte?snapshot=3&zentrum=52.1%2C9.2'),
    );
    expect(ort('links')).toBe('/einsaetze/5/meldungen');
  });

  it('ohne Karte nebenan wie heute: das eigene Fenster geht auf die Karte', async () => {
    render(<Fenster id="links" start="/einsaetze/5/meldungen" />);
    render(<Fenster id="rechts" start="/einsaetze/5/etb" />);
    await bereit();

    fireEvent.click(screen.getByRole('link', { name: 'Auf Karte zeigen links' }));
    await waitFor(() => expect(ort('links')).toBe(zeige));
    await ruhe();
    expect(ort('rechts')).toBe('/einsaetze/5/etb');
  });

  it('Strg-Klick bleibt beim Browser (neuer Tab), die Karte nebenan springt nicht', async () => {
    render(<Fenster id="links" start="/einsaetze/5/meldungen" />);
    render(<Fenster id="rechts" start="/einsaetze/5/lagekarte" />);
    await bereit();

    fireEvent.click(screen.getByRole('link', { name: 'Auf Karte zeigen links' }), {
      ctrlKey: true,
    });
    await ruhe();
    expect(ort('rechts')).toBe('/einsaetze/5/lagekarte');
  });
});

describe('Im anderen Fenster öffnen (LLH-2729)', () => {
  it('öffnet im anderen Fenster, das eigene bleibt stehen', async () => {
    const neu = vi.spyOn(window, 'open').mockReturnValue(null);
    render(<Fenster id="links" start="/einsaetze/5/meldungen" />);
    render(<Fenster id="rechts" start="/einsaetze/5/lagekarte" />);
    await bereit();

    act(() => oeffnen.get('links')!('/einsaetze/5/meldungen/12'));
    await waitFor(() => expect(ort('rechts')).toBe('/einsaetze/5/meldungen/12'));
    expect(ort('links')).toBe('/einsaetze/5/meldungen');
    expect(neu).not.toHaveBeenCalled();
  });

  it('ohne zweites Fenster entsteht eins (Fenster statt Tab)', async () => {
    const neu = vi.spyOn(window, 'open').mockReturnValue(null);
    render(<Fenster id="allein" start="/einsaetze/5/meldungen" />);
    await bereit();

    act(() => oeffnen.get('allein')!('/einsaetze/5/meldungen/12'));
    expect(neu).toHaveBeenCalledWith(
      '/einsaetze/5/meldungen/12',
      '_blank',
      expect.stringMatching(/^popup,noopener/),
    );
    expect(ort('allein')).toBe('/einsaetze/5/meldungen');
  });
});

const punkte: { lat: number; lon: number }[] = [];

function Ortsfeld() {
  const wahl = useOrtWahlNebenan(5, (p) => punkte.push(p));
  return (
    <>
      <output data-testid="feld">{`${wahl.verfuegbar ? 'nebenan' : 'dialog'}/${wahl.laeuft ? 'laeuft' : 'ruht'}`}</output>
      <button onClick={() => wahl.starte()}>Auf Karte wählen</button>
      <button onClick={wahl.abbrechen}>Feld abbrechen</button>
    </>
  );
}

function Karte() {
  const wahl = useOrtWahlFuerAndere(5);
  return (
    <>
      <output data-testid="karte">{wahl.aktiv ? 'wartet' : 'frei'}</output>
      <button onClick={() => wahl.waehle({ lat: 52.5, lon: 9.7 })}>Tipp in die Karte</button>
      <button onClick={wahl.abbrechen}>Karte abbrechen</button>
    </>
  );
}

function FeldFenster({ mitFeld = true }: { mitFeld?: boolean }) {
  return (
    <MemoryRouter initialEntries={['/einsaetze/5/meldungen']}>
      <ArbeitsplatzProvider benutzerId={7} fensterId="feld">
        {mitFeld && <Ortsfeld />}
      </ArbeitsplatzProvider>
    </MemoryRouter>
  );
}

function KartenFenster() {
  return (
    <MemoryRouter initialEntries={['/einsaetze/5/lagekarte']}>
      <ArbeitsplatzProvider benutzerId={7} fensterId="karte">
        <Karte />
      </ArbeitsplatzProvider>
    </MemoryRouter>
  );
}

const feld = () => screen.getByTestId('feld').textContent;
const karte = () => screen.getByTestId('karte').textContent;

describe('Ort auf der Karte nebenan wählen (LLH-2729)', () => {
  afterEach(() => {
    punkte.length = 0;
  });

  it('ein Tipp in die Karte rechts füllt das Ortsfeld links', async () => {
    render(<FeldFenster />);
    render(<KartenFenster />);
    await waitFor(() => expect(feld()).toBe('nebenan/ruht'));

    fireEvent.click(screen.getByRole('button', { name: 'Auf Karte wählen' }));
    await waitFor(() => expect(karte()).toBe('wartet'));
    expect(feld()).toBe('nebenan/laeuft');

    fireEvent.click(screen.getByRole('button', { name: 'Tipp in die Karte' }));
    await waitFor(() => expect(punkte).toEqual([{ lat: 52.5, lon: 9.7 }]));
    expect(feld()).toBe('nebenan/ruht');
    expect(karte()).toBe('frei');
  });

  it('Abbrechen auf einer Seite beendet das Wählen auf beiden', async () => {
    render(<FeldFenster />);
    render(<KartenFenster />);
    await waitFor(() => expect(feld()).toBe('nebenan/ruht'));

    fireEvent.click(screen.getByRole('button', { name: 'Auf Karte wählen' }));
    await waitFor(() => expect(karte()).toBe('wartet'));
    fireEvent.click(screen.getByRole('button', { name: 'Karte abbrechen' }));
    await waitFor(() => expect(feld()).toBe('nebenan/ruht'));

    fireEvent.click(screen.getByRole('button', { name: 'Auf Karte wählen' }));
    await waitFor(() => expect(karte()).toBe('wartet'));
    fireEvent.click(screen.getByRole('button', { name: 'Feld abbrechen' }));
    await waitFor(() => expect(karte()).toBe('frei'));
    expect(punkte).toEqual([]);
  });

  it('schließt das Formular, wartet die Karte nicht weiter', async () => {
    const links = render(<FeldFenster />);
    render(<KartenFenster />);
    await waitFor(() => expect(feld()).toBe('nebenan/ruht'));
    fireEvent.click(screen.getByRole('button', { name: 'Auf Karte wählen' }));
    await waitFor(() => expect(karte()).toBe('wartet'));

    links.rerender(<FeldFenster mitFeld={false} />);
    await waitFor(() => expect(karte()).toBe('frei'));
  });

  it('ohne Karte nebenan bleibt es beim Dialog', async () => {
    render(<FeldFenster />);
    await ruhe();
    expect(feld()).toBe('dialog/ruht');
  });
});
