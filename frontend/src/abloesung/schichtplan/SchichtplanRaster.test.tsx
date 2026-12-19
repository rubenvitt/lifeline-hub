import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderMitProviders } from '../../test/utils';
import SchichtplanRaster, { type SchichtplanRasterProps, wortPasst } from './SchichtplanRaster';
import type { RasterBlock, RasterZeile } from './raster';

/**
 * Das Raster und die Zeilenschleuse (LLH-1604): eine entfallene Zeile steht gedämpft mit
 * „(entfallen)“ und nimmt nichts an; ein Zug meldet sich beim Aufrufer, damit die Schleuse hält,
 * auch wenn der Zeiger das Raster verlässt. Den Zug selbst prüft die e2e (jsdom misst keine Pixel).
 */

const T0 = Date.UTC(2026, 10, 9, 8, 0);
const STUNDE = 3_600_000;

const ZEILEN: RasterZeile[] = [
  { schluessel: 'einheit:1', titel: 'RTW 1', gruppe: null, entfallen: true },
  { schluessel: 'einheit:2', titel: 'Streife 2', gruppe: null },
  { schluessel: 'pause', titel: 'Pause', gruppe: null, ueberlappungErlaubt: true, alsKopf: true },
];

function zeige(props: Partial<SchichtplanRasterProps> = {}) {
  const onAnlegen = vi.fn();
  const onZug = vi.fn();
  const ui = (p: Partial<SchichtplanRasterProps>) => (
    <SchichtplanRaster
      zeilen={ZEILEN}
      bloecke={[]}
      spanne={{ von: T0, bis: T0 + 8 * STUNDE }}
      darfSchreiben
      zone="Europe/Berlin"
      formatMarke={() => ''}
      formatZeit={() => ''}
      onAnlegen={onAnlegen}
      onAendern={vi.fn()}
      onOeffnen={vi.fn()}
      onZug={onZug}
      beschriftung="Schichtplan"
      {...p}
    />
  );
  const r = renderMitProviders(ui(props));
  return {
    onAnlegen,
    onZug,
    neu: (p: Partial<SchichtplanRasterProps>) => r.rerender(ui({ ...props, ...p })),
  };
}

const zeile = (schluessel: string) =>
  document.querySelector(`[data-lfh="schichtplan-zeile"][data-raster-zeile="${schluessel}"]`)!;
const spur = (schluessel: string) =>
  zeile(schluessel).querySelector('[data-lfh="schichtplan-spur"]')!;

describe('SchichtplanRaster, Zeilenschleuse (LLH-1604)', () => {
  it('eine entfallene Zeile steht mit „(entfallen)“ und ohne Zeichenzeiger', () => {
    zeige();
    expect(zeile('einheit:1')).toHaveAttribute('data-entfallen', 'true');
    expect(zeile('einheit:1')).toHaveTextContent('RTW 1 (entfallen)');
    expect(spur('einheit:1')).not.toHaveStyle({ cursor: 'crosshair' });
    expect(zeile('einheit:2')).not.toHaveAttribute('data-entfallen');
    expect(screen.getByText('Streife 2')).toBeInTheDocument();
  });

  it('in einer entfallenen Zeile beginnt kein Zug', () => {
    const { onZug } = zeige();
    fireEvent.pointerDown(spur('einheit:1'), { pointerType: 'mouse', button: 0, pointerId: 1 });
    expect(onZug).not.toHaveBeenCalledWith(true);
  });

  it('ein Zug meldet Beginn und Ende', () => {
    const { onZug } = zeige();
    fireEvent.pointerDown(spur('einheit:2'), { pointerType: 'mouse', button: 0, pointerId: 1 });
    expect(onZug).toHaveBeenLastCalledWith(true);
    fireEvent.pointerUp(document, { pointerType: 'mouse', pointerId: 1 });
    expect(onZug).toHaveBeenLastCalledWith(false);
  });

  it('ein Loslassen vor dem Render der letzten Bewegung legt an deren Stand an (LLH-2617)', () => {
    const zug = (einRender: boolean) => {
      const { onAnlegen } = zeige();
      const zeiger = { pointerType: 'mouse', pointerId: 1 };
      fireEvent.pointerDown(spur('einheit:2'), { ...zeiger, button: 0, clientX: 400 });
      const bewegenUndLoslassen = () => {
        fireEvent.pointerMove(document, { ...zeiger, clientX: 600 });
        fireEvent.pointerUp(document, { ...zeiger, clientX: 600 });
      };
      // In einem `act` rendert React erst nach beiden Ereignissen: so kommt das Loslassen unter
      // Last vor dem Render der Bewegung an.
      if (einRender) act(bewegenUndLoslassen);
      else bewegenUndLoslassen();
      cleanup();
      return onAnlegen.mock.calls;
    };
    const gerendert = zug(false);
    expect(gerendert).toHaveLength(1);
    expect(zug(true)).toEqual(gerendert);
  });
});

const BLOCK: RasterBlock = {
  id: 7,
  zeile: 'einheit:2',
  von: T0 + STUNDE,
  bis: T0 + 3 * STUNDE,
  text: 'Anna, Ben',
  ampel: 'besetzt',
  ampelWort: 'besetzt',
};

const EINTRAEGE = [
  { key: 'bearbeiten', label: 'Bearbeiten' },
  { key: 'loeschen', label: 'Block löschen …', gefahr: true as const },
];

const blockKnopf = () => document.querySelector<HTMLElement>('[data-lfh="schichtplan-block"]')!;
const offenesMenue = () =>
  document.querySelector<HTMLElement>(
    '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"][aria-label^="Aktionen zu"]',
  );

describe('SchichtplanRaster, Pause als eigener Kopf (LLH-2403)', () => {
  const titelZelle = (schluessel: string) => zeile(schluessel).firstElementChild as HTMLElement;

  it('die Pause steht in Schrift und Fläche eines Gruppenkopfs, ein Posten nicht', () => {
    zeige({
      zeilen: [{ schluessel: 'einheit:2', titel: 'Streife 2', gruppe: 'Nord' }, ZEILEN[2]],
    });
    const kopf = document.querySelector<HTMLElement>('[data-lfh="schichtplan-gruppe"]')!;
    expect(kopf).toHaveTextContent('Nord');
    expect(titelZelle('pause')).toHaveTextContent('Pause');
    expect(titelZelle('pause').style.fontWeight).toBe(kopf.style.fontWeight);
    expect(titelZelle('pause').style.background).toBe(kopf.style.background);
    expect(titelZelle('einheit:2').style.fontWeight).not.toBe(kopf.style.fontWeight);
    expect(titelZelle('einheit:2').style.background).not.toBe(kopf.style.background);
  });
});

describe('SchichtplanRaster, Kontextmenü eines Blocks (LLH-1600)', () => {
  function mitMenue(extra: Partial<SchichtplanRasterProps> = {}) {
    const onWahl = vi.fn();
    const onOeffnen = vi.fn();
    const onMenue = vi.fn();
    const props: Partial<SchichtplanRasterProps> = {
      bloecke: [BLOCK],
      formatZeit: (ms) => `${new Date(ms).getUTCHours()}:00`,
      onOeffnen,
      onMenue,
      blockMenue: { eintraege: () => EINTRAEGE, onWahl },
      ...extra,
    };
    const r = zeige(props);
    return { ...r, onWahl, onOeffnen, onMenue };
  }

  it('Rechtsklick öffnet das Menü am Block; die Wahl löst nur sie aus, nicht den Blockdialog', async () => {
    const { onWahl, onOeffnen } = mitMenue();
    expect(fireEvent.contextMenu(blockKnopf(), { clientX: 300, clientY: 80, button: 2 })).toBe(
      false,
    );
    const menue = await waitFor(() => offenesMenue()!);
    expect(menue).toHaveAttribute('aria-label', 'Aktionen zu Streife 2 9:00–11:00');
    expect(
      within(menue)
        .getAllByRole('menuitem')
        .map((e) => e.textContent),
    ).toEqual(['Bearbeiten', 'Block löschen …']);
    expect(menue.querySelectorAll('.ant-dropdown-menu-item-divider')).toHaveLength(1);
    await userEvent.click(within(menue).getByRole('menuitem', { name: 'Block löschen …' }));
    expect(onWahl).toHaveBeenCalledTimes(1);
    expect(onWahl).toHaveBeenCalledWith(7, 'loeschen');
    expect(onOeffnen).not.toHaveBeenCalled();
  });

  it('die Kontextmenü-Taste öffnet das Menü am fokussierten Block', async () => {
    mitMenue();
    blockKnopf().focus();
    fireEvent.keyDown(blockKnopf(), { key: 'ContextMenu' });
    await waitFor(() => expect(offenesMenue()).not.toBeNull());
  });

  it('ohne Menü (kein Schreibrecht) bleibt das Browsermenü', () => {
    mitMenue({ blockMenue: undefined, darfSchreiben: false });
    expect(fireEvent.contextMenu(blockKnopf(), { button: 2 })).toBe(true);
    expect(offenesMenue()).toBeNull();
  });

  it('ohne Einträge bleibt das Browsermenü', () => {
    mitMenue({ blockMenue: { eintraege: () => [], onWahl: vi.fn() } });
    expect(fireEvent.contextMenu(blockKnopf(), { button: 2 })).toBe(true);
    expect(offenesMenue()).toBeNull();
  });

  it('das offene Menü meldet sich (die Schleuse hält) und schließt, wenn der Block verschwindet', async () => {
    const { onMenue, neu } = mitMenue();
    fireEvent.contextMenu(blockKnopf(), { button: 2 });
    await waitFor(() => expect(offenesMenue()).not.toBeNull());
    expect(onMenue).toHaveBeenLastCalledWith(true);
    neu({ bloecke: [] });
    await waitFor(() => expect(offenesMenue()).toBeNull());
    expect(onMenue).toHaveBeenLastCalledWith(false);
  });

  it('ein Druck, der noch kein Zug ist, endet mit dem Menü (Strg-Klick am Mac)', async () => {
    const { onZug } = mitMenue();
    fireEvent.pointerDown(blockKnopf(), {
      pointerType: 'mouse',
      button: 0,
      ctrlKey: true,
      pointerId: 1,
    });
    expect(onZug).toHaveBeenLastCalledWith(true);
    fireEvent.contextMenu(blockKnopf(), { button: 0, ctrlKey: true });
    await waitFor(() => expect(offenesMenue()).not.toBeNull());
    expect(onZug).toHaveBeenLastCalledWith(false);
  });
});

describe('SchichtplanRaster, kurze Blöcke (LLH-2418, A5)', () => {
  it('unter der Mindestbreite nur Beginn und Zahl der Personen, der Rest im Namen', () => {
    zeige({
      bloecke: [
        { ...BLOCK, id: 8, bis: T0 + 2 * STUNDE, anzahl: 2 },
        { ...BLOCK, id: 9, von: T0 + 4 * STUNDE, bis: T0 + 7 * STUNDE, anzahl: 2 },
      ],
      formatZeit: (ms) => `${new Date(ms).getUTCHours()}:00`,
    });
    const [kurz, lang] = document.querySelectorAll<HTMLElement>('[data-lfh="schichtplan-block"]');
    expect(kurz.querySelector('[data-lfh="schichtplan-block-kurz"]')).toHaveTextContent(
      /^9:00 · 2$/,
    );
    // Die Ampel nie nur als Farbe: ihr Wort steht darunter, wenn es ganz hineinpasst.
    expect(kurz.querySelector('[data-lfh="schichtplan-block-ampel"]')).toHaveTextContent(
      /^besetzt$/,
    );
    expect(kurz).toHaveAccessibleName('Streife 2 9:00–10:00, Anna, Ben, besetzt');
    expect(lang).toHaveTextContent('12:00–15:00 · besetzt');
    expect(lang).toHaveTextContent('Anna, Ben');
  });
});

describe('SchichtplanRaster, Zeitraum eines Blocks (LLH-2424)', () => {
  it('Kachel, Name, Titel und Menü nehmen den Zeitraum aus `formatZeitraum`', async () => {
    zeige({
      bloecke: [{ ...BLOCK, id: 9, von: T0 + 4 * STUNDE, bis: T0 + 7 * STUNDE }],
      formatZeit: (ms) => `${new Date(ms).getUTCHours()}:00`,
      formatZeitraum: () => '0600–051200',
      blockMenue: { eintraege: () => EINTRAEGE, onWahl: vi.fn() },
    });
    const block = blockKnopf();
    expect(block).toHaveAccessibleName('Streife 2 0600–051200, Anna, Ben, besetzt');
    expect(block).toHaveAttribute('title', '0600–051200 · Anna, Ben · besetzt');
    expect(block).toHaveTextContent('0600–051200 · besetzt');
    fireEvent.contextMenu(block, { clientX: 300, clientY: 80, button: 2 });
    await waitFor(() =>
      expect(offenesMenue()).toHaveAccessibleName('Aktionen zu Streife 2 0600–051200'),
    );
  });
});

describe('SchichtplanRaster, stehende Postenspalte beim Rollen (LLH-2477)', () => {
  // jsdom malt nicht; festgehalten wird die Ebenenordnung, die der Browser beim Rollen anwendet.
  const ebene = (el: Element | null) => Number((el as HTMLElement).style.zIndex || 0);
  const titelZelle = (schluessel: string) => zeile(schluessel).firstElementChild as HTMLElement;

  it('die Postenspalte liegt über Block, Schatten und Jetzt-Linie', () => {
    zeige({ bloecke: [BLOCK], jetzt: T0 + 2 * STUNDE });
    fireEvent.pointerDown(spur('einheit:2'), {
      pointerType: 'mouse',
      button: 0,
      pointerId: 1,
      clientX: 400,
    });
    fireEvent.pointerMove(document, { pointerType: 'mouse', pointerId: 1, clientX: 600 });
    const titel = ebene(titelZelle('einheit:2'));
    const schatten = document.querySelector('[data-lfh="schichtplan-schatten"]');
    expect(schatten).not.toBeNull();
    expect(titel).toBeGreaterThan(ebene(blockKnopf()));
    expect(titel).toBeGreaterThan(ebene(schatten));
    expect(titel).toBeGreaterThan(ebene(document.querySelector('[data-lfh="schichtplan-jetzt"]')));
  });

  it('die Ebenen bleiben im Raster und reichen nicht über Kopf oder Menüs der Seite', () => {
    zeige({ bloecke: [BLOCK] });
    expect(screen.getByRole('region', { name: 'Schichtplan' })).toHaveStyle({
      isolation: 'isolate',
    });
  });

  it('der Abschnittsname einer Gruppenzeile bleibt stehen, die Zeile schneidet ihn nicht ab', () => {
    zeige({ zeilen: [{ schluessel: 'einheit:2', titel: 'Streife 2', gruppe: 'Nord' }] });
    const kopf = document.querySelector<HTMLElement>('[data-lfh="schichtplan-gruppe"]')!;
    // `overflow: hidden` machte die Zeile zum Rollbereich des Namens: `sticky` griff nie.
    expect(kopf.style.overflow).not.toBe('hidden');
    expect(kopf.style.overflow).not.toBe('auto');
    expect(within(kopf).getByText('Nord')).toHaveStyle({ position: 'sticky' });
  });
});

describe('SchichtplanRaster, Beschriftung eines langen Blocks beim Rollen (LLH-2610)', () => {
  // jsdom malt nicht; festgehalten wird, was der Browser zum Stehenbleiben braucht.
  const langerBlock = () =>
    zeige({
      bloecke: [{ ...BLOCK, id: 9, von: T0 + STUNDE, bis: T0 + 7 * STUNDE }],
      formatZeit: (ms) => `${new Date(ms).getUTCHours()}:00`,
    });

  it('Zeitraum, Ampelwort und Besetzung bleiben am Rand der Postenspalte stehen', () => {
    langerBlock();
    const beschriftung = blockKnopf().querySelector<HTMLElement>(
      '[data-lfh="schichtplan-block-beschriftung"]',
    )!;
    expect(beschriftung).toHaveTextContent('9:00–15:00 · besetzt');
    expect(beschriftung).toHaveTextContent('Anna, Ben');
    expect(beschriftung).toHaveStyle({ position: 'sticky' });
    // Sie steht rechts der Postenspalte (168 px), nicht darunter.
    expect(Number.parseFloat(beschriftung.style.left)).toBeGreaterThan(168);
  });

  it('der Block schneidet ab, ohne selbst Rollbereich zu werden', () => {
    langerBlock();
    // `hidden` machte den Block zum Rollbereich der Beschriftung: `sticky` griffe nie.
    expect(blockKnopf().style.overflow).toBe('clip');
  });

  it('ein kurzer Block bleibt ohne stehende Beschriftung', () => {
    zeige({ bloecke: [{ ...BLOCK, id: 8, bis: T0 + 2 * STUNDE }] });
    expect(blockKnopf().querySelector('[data-lfh="schichtplan-block-beschriftung"]')).toBeNull();
  });
});

describe('wortPasst (LLH-2418, A5)', () => {
  it('das Ampelwort steht nur, wenn es ganz in den Block passt', () => {
    expect(wortPasst('besetzt', 70)).toBe(true);
    expect(wortPasst('besetzt', 60)).toBe(false);
    expect(wortPasst('zu lange im Dienst', 120)).toBe(false);
    expect(wortPasst('zu lange im Dienst', 135)).toBe(false);
    expect(wortPasst('nicht am Posten', 125)).toBe(true);
  });
});

describe('SchichtplanRaster, Zeichnen beim Ziehen (LLH-2474)', () => {
  // Eine Jahresplanung hat tausende Marken und Blöcke: ein Zug zeichnet nur den Schatten neu,
  // nicht die Achse und nicht die Blöcke, die er nicht berührt.
  const VIELE: RasterBlock[] = Array.from({ length: 12 }, (_, i) => ({
    ...BLOCK,
    id: 100 + i,
    zeile: 'einheit:2',
    von: T0 + i * 30 * 60_000,
    bis: T0 + (i * 30 + 20) * 60_000,
  }));

  function zieheAnlegen() {
    fireEvent.pointerDown(spur('einheit:2'), {
      pointerType: 'mouse',
      button: 0,
      pointerId: 1,
      clientX: 400,
    });
    for (const clientX of [420, 460, 500, 540])
      fireEvent.pointerMove(document, { pointerType: 'mouse', pointerId: 1, clientX });
  }

  it('ein Zug beschriftet die Achse nicht neu', () => {
    const formatMarke = vi.fn((ms: number) => String(ms));
    zeige({ formatMarke, bloecke: VIELE });
    const vorher = formatMarke.mock.calls.length;
    expect(vorher).toBeGreaterThan(0);
    zieheAnlegen();
    expect(document.querySelector('[data-lfh="schichtplan-schatten"]')).not.toBeNull();
    expect(formatMarke).toHaveBeenCalledTimes(vorher);
  });

  it('ein Zug zeichnet die übrigen Blöcke nicht neu', () => {
    const formatZeitraum = vi.fn((von: number, bis: number) => `${von}–${bis}`);
    zeige({ formatZeitraum, bloecke: VIELE });
    formatZeitraum.mockClear();
    zieheAnlegen();
    // Nur der Schatten nennt seinen Zeitraum, je Bewegung einmal; kein Block zeichnet sich neu.
    const bloeckeNeu = formatZeitraum.mock.calls.filter(([von, bis]) =>
      VIELE.some((b) => b.von === von && b.bis === bis),
    );
    expect(bloeckeNeu).toHaveLength(0);
  });

  it('eine neue Beschriftung oder ein neuer Rückruf des Aufrufers gilt sofort', () => {
    const onOeffnen = vi.fn();
    const r = zeige({ formatMarke: () => 'alt', bloecke: [BLOCK], onOeffnen: vi.fn() });
    r.neu({ formatMarke: () => 'neu', onOeffnen });
    const achse = document.querySelector('[data-lfh="schichtplan-achse"]')!;
    expect(achse).toHaveTextContent(/^(neu)+$/);
    fireEvent.click(blockKnopf());
    expect(onOeffnen).toHaveBeenCalledWith(BLOCK.id);
  });
});
