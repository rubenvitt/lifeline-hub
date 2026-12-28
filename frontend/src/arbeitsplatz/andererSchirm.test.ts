import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ANTWORT_FRIST_MS,
  andererSchirmMoeglich,
  merkmaleAuf,
  oeffneAufAnderemSchirm,
  waehleSchirm,
  type Schirm,
  type SchirmAngaben,
} from './andererSchirm';
import { oeffneWand, WAND_FENSTER } from './wand';
import { oeffneNeuesFenster } from './fensterZiele';

function schirm(left: number, width: number, height: number, avail = 0): Schirm {
  return {
    left,
    top: 0,
    width,
    height,
    availLeft: left,
    availTop: avail,
    availWidth: width,
    availHeight: height - avail,
  };
}

const ARBEIT = schirm(0, 1920, 1080, 25);
const NEBEN = schirm(1920, 1920, 1080);
const FERNSEHER = schirm(3840, 3840, 2160);

describe('waehleSchirm', () => {
  it('nimmt mit zwei Schirmen den anderen, für Nebenfenster und Wand', () => {
    const angaben = { screens: [ARBEIT, NEBEN], currentScreen: ARBEIT };
    expect(waehleSchirm(angaben, 'neben')).toBe(NEBEN);
    expect(waehleSchirm(angaben, 'wand')).toBe(NEBEN);
  });

  it('nimmt nie den eigenen Schirm, auch als gleichwertige Kopie', () => {
    const angaben = { screens: [ARBEIT], currentScreen: { ...ARBEIT } };
    expect(waehleSchirm(angaben, 'neben')).toBeNull();
    expect(waehleSchirm(angaben, 'wand')).toBeNull();
  });

  it('legt mit drei Schirmen die Wand auf den größten und das Nebenfenster daneben', () => {
    const angaben = { screens: [FERNSEHER, ARBEIT, NEBEN], currentScreen: ARBEIT };
    expect(waehleSchirm(angaben, 'wand')).toBe(FERNSEHER);
    expect(waehleSchirm(angaben, 'neben')).toBe(NEBEN);
  });

  it('wählt vom Nebenschirm aus fürs Nebenfenster den Arbeitsschirm, nicht den Fernseher', () => {
    const angaben = { screens: [ARBEIT, NEBEN, FERNSEHER], currentScreen: NEBEN };
    expect(waehleSchirm(angaben, 'neben')).toBe(ARBEIT);
  });

  it('nimmt unter mehreren kleineren Schirmen den nächsten', () => {
    const weit = schirm(-3840, 1920, 1080);
    const nah = schirm(-1920, 1920, 1080);
    const angaben = { screens: [weit, ARBEIT, nah, FERNSEHER], currentScreen: ARBEIT };
    expect(waehleSchirm(angaben, 'neben')).toBe(nah);
  });
});

describe('merkmaleAuf', () => {
  it('legt das Fenster auf die nutzbare Fläche, die Wand mit Vollbild', () => {
    expect(merkmaleAuf(ARBEIT, 'neben')).toBe('popup,left=0,top=25,width=1920,height=1055');
    expect(merkmaleAuf(FERNSEHER, 'wand')).toBe(
      'popup,fullscreen,left=3840,top=0,width=3840,height=2160',
    );
  });
});

type MitSchirmen = Window & { getScreenDetails?: () => Promise<SchirmAngaben> };

describe('Öffnen auf anderem Schirm', () => {
  let open: ReturnType<typeof vi.spyOn>;
  let abfrage: ReturnType<typeof vi.fn>;
  const fenster = { focus: vi.fn() } as unknown as Window;

  function mitSchirmen(
    angaben: SchirmAngaben | Promise<SchirmAngaben>,
    stand: PermissionState | Error,
    erweitert = true,
  ) {
    (window as MitSchirmen).getScreenDetails = vi.fn(() => Promise.resolve(angaben));
    Object.defineProperty(window.screen, 'isExtended', { value: erweitert, configurable: true });
    abfrage = vi.fn(() =>
      stand instanceof Error ? Promise.reject(stand) : Promise.resolve({ state: stand }),
    );
    Object.defineProperty(navigator, 'permissions', {
      value: { query: abfrage },
      configurable: true,
    });
  }

  beforeEach(() => {
    open = vi.spyOn(window, 'open').mockReturnValue(fenster);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete (window as MitSchirmen).getScreenDetails;
    delete (window.screen as { isExtended?: boolean }).isExtended;
    delete (window as { __LIFELINE_HUELLE__?: unknown }).__LIFELINE_HUELLE__;
  });

  it('öffnet ohne Schnittstelle (Safari, Firefox) sofort wie heute', () => {
    expect(andererSchirmMoeglich()).toBe(false);
    oeffneWand(7);
    expect(open).toHaveBeenCalledWith('/einsaetze/7/wand', WAND_FENSTER, undefined);
    oeffneNeuesFenster('/fahrzeuge/2');
    expect(open).toHaveBeenLastCalledWith(
      '/fahrzeuge/2',
      '_blank',
      expect.stringMatching(/^popup,noopener/),
    );
  });

  it('fragt mit einem Schirm nichts und öffnet sofort wie heute', () => {
    mitSchirmen({ screens: [ARBEIT], currentScreen: ARBEIT }, 'granted', false);
    oeffneNeuesFenster('/fahrzeuge/2');
    expect(open).toHaveBeenCalledTimes(1);
    expect((window as MitSchirmen).getScreenDetails).not.toHaveBeenCalled();
    expect(abfrage).not.toHaveBeenCalled();
  });

  it('lässt in der Desktop-App die Hülle das Fenster legen', () => {
    mitSchirmen({ screens: [ARBEIT, NEBEN], currentScreen: ARBEIT }, 'granted');
    (window as { __LIFELINE_HUELLE__?: unknown }).__LIFELINE_HUELLE__ = {};
    expect(andererSchirmMoeglich()).toBe(false);
    oeffneWand(7);
    expect(open).toHaveBeenCalledWith('/einsaetze/7/wand', WAND_FENSTER, undefined);
  });

  it('öffnet mit Freigabe die Wand auf dem anderen Schirm und holt sie nach vorn', async () => {
    mitSchirmen({ screens: [ARBEIT, FERNSEHER], currentScreen: ARBEIT }, 'granted');
    oeffneWand(7);
    expect(open).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(fenster.focus).toHaveBeenCalled());
    expect(open).toHaveBeenCalledWith(
      '/einsaetze/7/wand',
      WAND_FENSTER,
      'popup,fullscreen,left=3840,top=0,width=3840,height=2160',
    );
  });

  it('öffnet mit Freigabe ein Nebenfenster dort, ohne Verbindung zu diesem', async () => {
    mitSchirmen({ screens: [ARBEIT, NEBEN], currentScreen: ARBEIT }, 'granted');
    oeffneNeuesFenster('/fahrzeuge/2');
    await vi.waitFor(() => expect(open).toHaveBeenCalled());
    expect(open).toHaveBeenCalledWith(
      '/fahrzeuge/2',
      '_blank',
      'popup,left=1920,top=0,width=1920,height=1080,noopener',
    );
  });

  it('öffnet mit verweigerter Freigabe wie heute, ohne erneut zu fragen', async () => {
    mitSchirmen({ screens: [ARBEIT, NEBEN], currentScreen: ARBEIT }, 'denied');
    await oeffneAufAnderemSchirm('/einsaetze/7/wand', WAND_FENSTER, 'wand', undefined);
    expect(open).toHaveBeenCalledWith('/einsaetze/7/wand', WAND_FENSTER, undefined);
    expect((window as MitSchirmen).getScreenDetails).not.toHaveBeenCalled();
  });

  it('fragt eine offene Freigabe ab und nimmt die Antwort, wenn sie rechtzeitig kommt', async () => {
    mitSchirmen({ screens: [ARBEIT, NEBEN], currentScreen: ARBEIT }, 'prompt');
    const offen = await oeffneAufAnderemSchirm('/x', '_blank', 'neben', 'popup');
    expect(offen).toBe(fenster);
    expect(open).toHaveBeenCalledWith(
      '/x',
      '_blank',
      'popup,left=1920,top=0,width=1920,height=1080',
    );
  });

  it('öffnet nach der Frist wie heute, wenn die Person noch nicht geantwortet hat', async () => {
    vi.useFakeTimers();
    mitSchirmen(new Promise<SchirmAngaben>(() => undefined), 'prompt');
    const offen = oeffneAufAnderemSchirm('/x', '_blank', 'neben', 'popup,noopener');
    await vi.advanceTimersByTimeAsync(ANTWORT_FRIST_MS - 1);
    expect(open).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await offen;
    expect(open).toHaveBeenCalledWith('/x', '_blank', 'popup,noopener');
  });

  it('öffnet wie heute, wenn der Browser die Schirmangaben verweigert', async () => {
    mitSchirmen({ screens: [], currentScreen: ARBEIT }, 'prompt');
    (window as MitSchirmen).getScreenDetails = vi.fn(() =>
      Promise.reject(new DOMException('nein')),
    );
    await oeffneAufAnderemSchirm('/x', '_blank', 'neben', 'popup');
    expect(open).toHaveBeenCalledWith('/x', '_blank', 'popup');
  });

  it('kommt ohne bekannte Freigabe-Abfrage aus (der Browser fragt selbst)', async () => {
    mitSchirmen({ screens: [ARBEIT, NEBEN], currentScreen: ARBEIT }, new TypeError('unbekannt'));
    await oeffneAufAnderemSchirm('/x', '_blank', 'neben', 'popup');
    expect(open).toHaveBeenCalledWith(
      '/x',
      '_blank',
      'popup,left=1920,top=0,width=1920,height=1080',
    );
  });
});
