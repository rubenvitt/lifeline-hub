// Öffnungswege der Sprungpalette: Strg/⌘+↵ öffnet das Ziel im anderen Fenster (LLH-2729), → zeigt eine
// Vorschau IN der Palette (Szenarien aus
// `openspec/changes/archive/2026-09-29-lfh-645-palette-vorschau-neuer-tab/specs/sprungpalette/spec.md`).
import { describe, it, expect, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderMitProviders } from '../test/utils';
import { CommandPalette } from './CommandPalette';
import type { Befehl } from './typen';

// Die Vorschau selbst hat ihren eigenen Test (`Vorschau.test.tsx`, `PersonVorschau.test.tsx`).
// Hier zählt allein, DASS und WESSEN Vorschau erscheint — ohne Netz.
vi.mock('./Vorschau', () => ({
  Vorschau: ({ ziel }: { ziel: { art: string; id: number } }) => (
    <div data-testid="vorschau-inhalt">
      {ziel.art} {ziel.id}
    </div>
  ),
}));

const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)';

function person(ausfuehren = vi.fn()): Befehl {
  return {
    id: 'datensatz:personen:11',
    gruppe: 'datensaetze',
    label: 'Florian Mustermann',
    kontext: 'Personen',
    ziel: '/einsaetze/5/personen/11',
    vorschau: { art: 'person', einsatzId: 5, id: 11 },
    ausfuehren,
  };
}
function modul(ausfuehren = vi.fn()): Befehl {
  return {
    id: 'modul:etb',
    gruppe: 'module',
    label: 'ETB',
    ziel: '/einsaetze/5/etb',
    ausfuehren,
  };
}
function speichern(ausfuehren = vi.fn()): Befehl {
  return { id: 'tastatur:speichern', gruppe: 'aktionen', label: 'Speichern', ausfuehren };
}

function palette(befehle: Befehl[], extra: Partial<Parameters<typeof CommandPalette>[0]> = {}) {
  const schliesse = vi.fn();
  renderMitProviders(
    <CommandPalette befehle={befehle} schliesse={schliesse} userAgent={WINDOWS} {...extra} />,
  );
  return { schliesse, feld: screen.getByRole('combobox') as HTMLInputElement };
}

const fuss = () => document.querySelector('[data-lfh="palette-fuss"]') as HTMLElement;
const vorschauRegion = () => screen.queryByRole('region', { name: /^Vorschau/ });
const vorschauZiel = (zeile: string) =>
  screen
    .getByRole('option', { name: zeile })
    .querySelector<HTMLElement>('[data-lfh="palette-vorschau-ziel"]');

describe('CommandPalette · Strg/⌘+↵ anderes Fenster (LFH-645, LLH-2729)', () => {
  it('öffnet eine Zeile mit Ziel im anderen Fenster und schliesst', () => {
    const aus = vi.fn();
    const { schliesse, feld } = palette([person(aus)]);
    fireEvent.keyDown(feld, { key: 'Enter', ctrlKey: true });
    expect(aus).toHaveBeenCalledWith('anderesFenster');
    expect(schliesse).toHaveBeenCalledTimes(1);
  });

  it('nimmt unter macOS ⌘ statt Strg', () => {
    const aus = vi.fn();
    const { feld } = palette([person(aus)], { userAgent: MAC });
    fireEvent.keyDown(feld, { key: 'Enter', metaKey: true });
    expect(aus).toHaveBeenCalledWith('anderesFenster');
  });

  it('bleibt auf einer Zeile OHNE Ziel wirkungslos — kein Rückfall auf ↵', () => {
    const aus = vi.fn();
    const { schliesse, feld } = palette([speichern(aus)]);
    // Dass die Seite UNTER der Palette dabei nicht speichert, belegt der Provider-Test — dort
    // sitzt der Riegel (`CommandPaletteProvider.oeffnung.test.tsx`).
    fireEvent.keyDown(feld, { key: 'Enter', ctrlKey: true });
    expect(aus).not.toHaveBeenCalled();
    expect(schliesse).not.toHaveBeenCalled();
  });

  it('blankes ↵ öffnet weiter im aktuellen Tab', () => {
    const aus = vi.fn();
    const { feld } = palette([person(aus)]);
    fireEvent.keyDown(feld, { key: 'Enter' });
    expect(aus).toHaveBeenCalledTimes(1);
    expect(aus).not.toHaveBeenCalledWith('anderesFenster');
  });

  it('tut während einer IME-Komposition nichts', () => {
    const aus = vi.fn();
    const { schliesse, feld } = palette([person(aus)]);
    fireEvent.keyDown(feld, { key: 'Enter', ctrlKey: true, isComposing: true });
    expect(aus).not.toHaveBeenCalled();
    expect(schliesse).not.toHaveBeenCalled();
  });

  it('Strg/⌘+Klick auf eine Zeile öffnet ebenfalls im anderen Fenster', () => {
    const aus = vi.fn();
    palette([person(aus)]);
    fireEvent.click(screen.getByRole('option', { name: 'Florian Mustermann' }), { ctrlKey: true });
    expect(aus).toHaveBeenCalledWith('anderesFenster');
  });

  it('ein gewöhnlicher Klick öffnet im aktuellen Tab', () => {
    const aus = vi.fn();
    palette([person(aus)]);
    fireEvent.click(screen.getByRole('option', { name: 'Florian Mustermann' }));
    expect(aus).toHaveBeenCalledTimes(1);
    expect(aus).not.toHaveBeenCalledWith('anderesFenster');
  });
});

describe('CommandPalette · → Vorschau (LFH-645)', () => {
  it('zeigt am Textende die Vorschau der markierten Zeile anstelle der Treffer', async () => {
    const u = userEvent.setup();
    const { feld } = palette([person(), modul()]);
    await u.type(feld, 'flor');
    await u.keyboard('{ArrowRight}');
    expect(vorschauRegion()).toHaveAccessibleName('Vorschau: Florian Mustermann');
    expect(screen.getByTestId('vorschau-inhalt')).toHaveTextContent('person 11');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(feld).toHaveFocus();
    expect(feld).toHaveAttribute('aria-expanded', 'false');
    expect(feld).not.toHaveAttribute('aria-activedescendant');
  });

  it('bewegt mitten im Wort den Cursor und öffnet keine Vorschau', async () => {
    const u = userEvent.setup();
    const { feld } = palette([person()]);
    await u.type(feld, 'flor');
    await u.keyboard('{ArrowLeft}{ArrowRight}');
    expect(vorschauRegion()).toBeNull();
    expect(feld.selectionStart).toBe(4);
  });

  it('bleibt bei einer Zeile ohne Vorschau in der Trefferliste', async () => {
    const u = userEvent.setup();
    palette([modul()]);
    await u.keyboard('{ArrowRight}');
    expect(vorschauRegion()).toBeNull();
    expect(screen.getByRole('listbox')).toBeInTheDocument();
  });

  it('Esc führt zurück — Begriff und Markierung bleiben, die Palette bleibt offen', async () => {
    const u = userEvent.setup();
    // Startansicht: `aktionen` steht vor `datensaetze`, die Person ist die ZWEITE Zeile; die Rückkehr
    // muss genau sie wieder markieren.
    const { schliesse, feld } = palette([speichern(), person()]);
    await u.keyboard('{ArrowDown}{ArrowRight}');
    expect(vorschauRegion()).not.toBeNull();

    const nichtVerhindert = fireEvent.keyDown(feld, { key: 'Escape' });
    // Ohne `preventDefault` schlösse der globale `verwerfen` die Palette gleich mit.
    expect(nichtVerhindert).toBe(false);
    expect(vorschauRegion()).toBeNull();
    expect(screen.getByRole('option', { name: 'Florian Mustermann' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(schliesse).not.toHaveBeenCalled();
  });

  it('der Suchbegriff überlebt den Weg in die Vorschau und zurück', async () => {
    const u = userEvent.setup();
    const { feld } = palette([person()]);
    await u.type(feld, 'flor');
    await u.keyboard('{ArrowRight}');
    expect(vorschauRegion()).not.toBeNull();
    fireEvent.keyDown(feld, { key: 'Escape' });
    expect(feld).toHaveValue('flor');
    expect(screen.getByRole('option', { name: 'Florian Mustermann' })).toBeInTheDocument();
  });

  it('Esc führt auch zurück, wenn der Fokus auf „Zurück" steht (Review-Befund)', async () => {
    const u = userEvent.setup();
    const { schliesse } = palette([person()]);
    await u.keyboard('{ArrowRight}');
    await u.tab();
    const zurueck = screen.getByRole('button', { name: /Zurück/ });
    expect(zurueck).toHaveFocus();
    // Ohne Riegel an der Palettenwurzel sähe NUR der globale Dispatcher diese Taste — und
    // schlösse die ganze Palette, statt eine Ebene zurückzugehen.
    const nichtVerhindert = fireEvent.keyDown(zurueck, { key: 'Escape' });
    expect(nichtVerhindert).toBe(false);
    expect(vorschauRegion()).toBeNull();
    expect(screen.getByRole('combobox')).toHaveFocus();
    expect(schliesse).not.toHaveBeenCalled();
  });

  it('scrollt die markierte Zeile nach der Rückkehr wieder in den Blick (Review-Befund)', async () => {
    // Die Liste kommt aus der Vorschau mit `scrollTop` 0 zurück, `aktiv` ändert sich nicht. jsdom
    // rechnet kein Layout; geprüft wird der Aufruf am richtigen Knoten.
    const u = userEvent.setup();
    const original = Element.prototype.scrollIntoView;
    const scrolle = vi.fn();
    Element.prototype.scrollIntoView = scrolle;
    try {
      palette([speichern(), person()]);
      await u.keyboard('{ArrowDown}{ArrowRight}');
      // Beide Übergänge abwarten, bevor gezählt wird: unter CI-Last wäre sonst nicht zu unterscheiden,
      // ob das Einscrollen fehlt oder die Vorschau noch gar nicht offen bzw. verlassen war.
      await waitFor(() => expect(vorschauRegion()).not.toBeNull());
      scrolle.mockClear();
      await u.keyboard('{Escape}');
      await waitFor(() => expect(vorschauRegion()).toBeNull());
      // `waitFor`: das Einscrollen läuft im Effekt nach dem Rückweg, unter Last erst nach dem
      // `keyboard`-Await.
      await waitFor(() => {
        expect(scrolle).toHaveBeenCalled();
        expect(scrolle.mock.contexts[scrolle.mock.contexts.length - 1]).toBe(
          screen.getByRole('option', { name: 'Florian Mustermann' }),
        );
      });
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it('← führt ebenfalls zurück', async () => {
    const u = userEvent.setup();
    palette([person()]);
    await u.keyboard('{ArrowRight}');
    expect(vorschauRegion()).not.toBeNull();
    await u.keyboard('{ArrowLeft}');
    expect(vorschauRegion()).toBeNull();
  });

  it('der Knopf „Zurück" führt zurück und gibt den Fokus ans Suchfeld', async () => {
    const u = userEvent.setup();
    const { feld } = palette([person()]);
    await u.keyboard('{ArrowRight}');
    await u.click(screen.getByRole('button', { name: /Zurück/ }));
    expect(vorschauRegion()).toBeNull();
    expect(feld).toHaveFocus();
  });

  it('↵ öffnet den gezeigten Datensatz', async () => {
    const u = userEvent.setup();
    const aus = vi.fn();
    const { schliesse } = palette([person(aus)]);
    await u.keyboard('{ArrowRight}');
    expect(vorschauRegion()).not.toBeNull();
    await u.keyboard('{Enter}');
    expect(aus).toHaveBeenCalledTimes(1);
    expect(aus).not.toHaveBeenCalledWith('anderesFenster');
    expect(schliesse).toHaveBeenCalledTimes(1);
  });

  it('Strg+↵ öffnet den gezeigten Datensatz im anderen Fenster', async () => {
    const u = userEvent.setup();
    const aus = vi.fn();
    const { feld } = palette([person(aus)]);
    await u.keyboard('{ArrowRight}');
    fireEvent.keyDown(feld, { key: 'Enter', ctrlKey: true });
    expect(aus).toHaveBeenCalledWith('anderesFenster');
  });

  it('Weitertippen verlässt die Vorschau und zeigt die Treffer zum neuen Begriff', async () => {
    const u = userEvent.setup();
    const { feld } = palette([person(), modul()]);
    await u.keyboard('{ArrowRight}');
    expect(vorschauRegion()).not.toBeNull();
    await u.type(feld, 'etb');
    expect(vorschauRegion()).toBeNull();
    expect(screen.getByRole('option', { name: 'ETB' })).toBeInTheDocument();
  });

  it('Pfeil hoch/runter verschieben in der Vorschau keine unsichtbare Markierung', async () => {
    const u = userEvent.setup();
    const { feld } = palette([person(), modul()]);
    await u.keyboard('{ArrowRight}{ArrowDown}');
    fireEvent.keyDown(feld, { key: 'Escape' });
    expect(screen.getByRole('option', { name: 'Florian Mustermann' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });
});

describe('CommandPalette · Fußzeile und Zeilenmarke (LFH-645)', () => {
  it('nennt das andere Fenster mit dem Kürzel der Plattform', () => {
    palette([modul()]);
    expect(fuss()).toHaveTextContent('anderes Fenster');
    expect(screen.getByText('Strg ↵', { selector: 'kbd' })).toBeInTheDocument();
  });

  it('nimmt unter macOS das ⌘-Zeichen', () => {
    palette([modul()], { userAgent: MAC });
    expect(screen.getByText('⌘ ↵', { selector: 'kbd' })).toBeInTheDocument();
    expect(screen.queryByText('Strg ↵', { selector: 'kbd' })).not.toBeInTheDocument();
  });

  it('nennt die Vorschau nur, wo es sie geben kann', () => {
    palette([modul()], { vorschauVerfuegbar: true });
    expect(fuss()).toHaveTextContent('Vorschau');
  });

  it('ohne Einsatz kein Vorschauhinweis — und nie ein ⇧↵', () => {
    palette([modul()]);
    expect(fuss()).not.toHaveTextContent('Vorschau');
    expect(fuss()).not.toHaveTextContent('⇧');
    expect(fuss()).not.toHaveTextContent('Panel');
  });

  /**
   * Die Vorschau-Marke ist das TIPPZIEL selbst, an JEDER Zeile mit Vorschau (Touch kennt kein
   * Hover).
   */
  it('jede Zeile mit Vorschau trägt das Vorschau-Ziel, eine Modulzeile nicht', async () => {
    const u = userEvent.setup();
    // Startansicht: `datensaetze` vor `module`, die Person ist die erste, markierte Zeile.
    palette([person(), modul()]);
    expect(vorschauZiel('Florian Mustermann')).not.toBeNull();
    expect(vorschauZiel('ETB')).toBeNull();
    await u.keyboard('{ArrowDown}');
    expect(screen.getByRole('option', { name: 'ETB' })).toHaveAttribute('aria-selected', 'true');
    // Auch nicht markiert bleibt das Ziel stehen.
    expect(vorschauZiel('Florian Mustermann')).not.toBeNull();
    expect(vorschauZiel('ETB')).toBeNull();
  });

  it('keine Zeile trägt daneben noch eine →-Marke — kein zweiter Pfeil', () => {
    palette([person(), modul()]);
    const pfeile = screen
      .getAllByRole('option')
      .flatMap((o) => Array.from(o.querySelectorAll('kbd')))
      .filter((k) => k.textContent === '→');
    expect(pfeile).toHaveLength(0);
  });

  it('nennt in der Vorschau die dort gültigen Wege', async () => {
    const u = userEvent.setup();
    palette([person()], { vorschauVerfuegbar: true });
    await u.keyboard('{ArrowRight}');
    expect(fuss()).toHaveTextContent('öffnen');
    expect(fuss()).toHaveTextContent('anderes Fenster');
    expect(fuss()).toHaveTextContent('zurück');
    // Die Präfixlegende gilt in der Vorschau nicht — sie hat dort keine Liste zu filtern.
    expect(fuss()).not.toHaveTextContent('Personen & Kräfte');
  });
});

/**
 * Das Tippziel als PAAR: ein Tipp aufs Ziel öffnet die Vorschau, ein Tipp auf die übrige Zeile den
 * Datensatz. Die eine Hälfte allein wäre auch grün, wenn das Ziel die Zeile verdrängte.
 */
describe('CommandPalette · Tippziel für die Vorschau (LFH-665)', () => {
  it('ein Klick aufs Ziel öffnet die Vorschau statt des Datensatzes', () => {
    const aus = vi.fn();
    const { schliesse, feld } = palette([person(aus), modul()]);
    fireEvent.click(vorschauZiel('Florian Mustermann')!);
    expect(vorschauRegion()).toHaveAccessibleName('Vorschau: Florian Mustermann');
    expect(screen.getByTestId('vorschau-inhalt')).toHaveTextContent('person 11');
    // Der Klick schlägt NICHT zur Zeile durch.
    expect(aus).not.toHaveBeenCalled();
    expect(schliesse).not.toHaveBeenCalled();
    // Nur die Gegenprobe: ein synthetischer Klick verschiebt in jsdom nie den Fokus. Die
    // Fokus-Zusicherung tragen der `mousedown`-Test unten und `palette-oeffnung.spec.ts`.
    expect(feld).toHaveFocus();
  });

  it('ein Klick auf die übrige Zeile öffnet weiter den Datensatz', () => {
    const aus = vi.fn();
    const { schliesse } = palette([person(aus)]);
    fireEvent.click(screen.getByText('Florian Mustermann'));
    expect(aus).toHaveBeenCalledTimes(1);
    expect(schliesse).toHaveBeenCalledTimes(1);
    expect(vorschauRegion()).toBeNull();
  });

  it('öffnet die Vorschau auch an einer NICHT markierten Zeile', async () => {
    const u = userEvent.setup();
    const aus = vi.fn();
    const zweite: Befehl = {
      ...person(aus),
      id: 'datensatz:personen:12',
      label: 'Erika Musterfrau',
      vorschau: { art: 'person', einsatzId: 5, id: 12 },
    };
    palette([person(), zweite]);
    // Die erste Person ist markiert; getippt wird auf die zweite, ohne vorher zu zeigen.
    expect(screen.getByRole('option', { name: 'Florian Mustermann' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await u.click(vorschauZiel('Erika Musterfrau')!);
    expect(vorschauRegion()).toHaveAccessibleName('Vorschau: Erika Musterfrau');
    expect(aus).not.toHaveBeenCalled();
  });

  it('ein Strg/⌘-Klick aufs Ziel bleibt die Vorschau, kein anderes Fenster', () => {
    const aus = vi.fn();
    palette([person(aus)]);
    fireEvent.click(vorschauZiel('Florian Mustermann')!, { ctrlKey: true });
    expect(vorschauRegion()).not.toBeNull();
    expect(aus).not.toHaveBeenCalled();
  });

  /**
   * Der Fokus bleibt im Suchfeld (`mousedown` abgefangen); sonst gingen ↵ und Esc nach dem Tipp
   * ins Leere.
   */
  it('nimmt dem Suchfeld beim Drücken nicht den Fokus', () => {
    palette([person()]);
    const ereignis = fireEvent.mouseDown(vorschauZiel('Florian Mustermann')!);
    // `fireEvent` liefert `false`, wenn `preventDefault` gerufen wurde.
    expect(ereignis).toBe(false);
  });

  it('der zugängliche Name der Zeile bleibt ihr Label', () => {
    palette([person()]);
    // Das Ziel ist `aria-hidden`: der zugängliche Weg bleibt →, und die Option bekommt keinen
    // zweiten Namensteil.
    expect(vorschauZiel('Florian Mustermann')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByRole('option', { name: 'Florian Mustermann' })).toBeInTheDocument();
  });
});
