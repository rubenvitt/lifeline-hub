import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { freigabenFixture } from '../../test/fixtures';
import { neuerQueryClient } from '../../test/utils';
import { setzeViewportBreite, setzeViewportHoehe } from '../../test/viewport';
import { buildBereiche } from './navigation';
import { Ortszeile } from './Ortszeile';
import { SeiteProvider, useSeite, type SeitenAngaben } from './SeiteContext';

const onNavigate = vi.fn();
const onBlatt = vi.fn();
beforeEach(() => {
  localStorage.clear();
  onNavigate.mockClear();
  onBlatt.mockClear();
});
afterEach(() => vi.restoreAllMocks());

/** Die Messreihe ist 900 px breit, „Mehr“ 100, die Haupttaste 200, die Zeile wie angegeben. */
function mockBreite(zeile: number) {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this.matches('.ll-ort')) return zeile;
    if (this.matches('.ll-ort-mehr')) return 100;
    if (this.matches('.ll-ort-messung > div')) return 900;
    return this.matches('.ll-ort-haupt') ? 200 : 0;
  });
}

function NeueSeite(seite: SeitenAngaben) {
  useSeite(seite);
  return null;
}

function renderOrtszeile({
  seite,
  ...mehr
}: Partial<Parameters<typeof Ortszeile>[0]> & { seite?: SeitenAngaben } = {}) {
  render(
    <SeiteProvider>
      <Ortszeile
        licht="tag"
        hand="maus"
        bereiche={buildBereiche({
          einsatzId: 7,
          benutzerId: 1,
          freigaben: freigabenFixture({ dokumente: { zugriff: false } }),
          zaehler: { auftraege: { wert: 120, beschreibung: '120 offen' } },
          vorrat: null,
        })}
        aktuell="fuehrung"
        modul={{ key: 'etb', text: 'ETB' }}
        isBlattOffen={false}
        onBlatt={onBlatt}
        onNavigate={onNavigate}
        einrichtung="/einsaetze/7/einstellungen/allgemein"
        {...mehr}
      />
      {seite && <NeueSeite {...seite} />}
    </SeiteProvider>,
  );
}
const module = () => screen.queryByRole('navigation', { name: 'Module' });

describe('Ortszeile', () => {
  it('passt der breiteste Bereich, stehen alle Module da, das eigene ist markiert', async () => {
    mockBreite(1000);
    renderOrtszeile();
    const links = within(module()!).getAllByRole('link');
    expect(links.length).toBeGreaterThan(5);
    expect(within(module()!).getByRole('link', { name: /ETB/ })).toHaveAttribute(
      'aria-current',
      'page',
    );
    // Eine alte Seite trägt ihren Titel selbst.
    expect(screen.queryByRole('heading')).toBeNull();
    await userEvent.click(within(module()!).getByRole('link', { name: /Einsatzdaten/ }));
    expect(onNavigate).toHaveBeenCalledWith('/einsaetze/7/einsatzdaten', 'einsatzdaten');
  });

  it('einen Punkt zu schmal: kein Modul, der Titel öffnet das Blatt', async () => {
    mockBreite(999);
    renderOrtszeile();
    expect(module()).toBeNull();
    const titel = screen.getByRole('button', { name: 'ETB' });
    await userEvent.click(titel);
    expect(onBlatt).toHaveBeenCalledWith(titel);
  });

  it.each([
    ['fuehrung', 1000, true],
    ['lage', 1000, true],
    ['fuehrung', 999, false],
    ['lage', 999, false],
  ] as const)('„Mehr“ zählt in jedem Bereich mit: %s bei %i px', (aktuell, breite, passt) => {
    mockBreite(breite);
    renderOrtszeile({ aktuell });
    expect(module() !== null).toBe(passt);
  });

  it('die Haupttaste einer neuen Seite zählt dazu', () => {
    mockBreite(1199);
    const seite = {
      titel: 'Gefahren',
      form: 'bestand',
      haupt: { text: 'Gefahr eintragen', onClick: vi.fn() },
    } as const;
    renderOrtszeile({ aktuell: 'lage', seite });
    expect(module()).toBeNull();
  });

  it('ohne Netz bleibt „nicht geladen“ auch neben einer Zahl in der Beschreibung', () => {
    const bereiche = buildBereiche({
      einsatzId: 7,
      benutzerId: 1,
      freigaben: freigabenFixture(),
      zaehler: { auftraege: { wert: 3, beschreibung: '3 offen' } },
      vorrat: neuerQueryClient(),
    });
    renderOrtszeile({ bereiche });
    expect(within(module()!).getByRole('link', { name: /Aufträge/ })).toHaveAccessibleDescription(
      '3 offen, nicht geladen',
    );
  });

  it('ab 100 steht „99+“, die volle Zahl trägt die Beschreibung', () => {
    renderOrtszeile();
    const auftraege = within(module()!).getByRole('link', { name: /Aufträge/ });
    expect(auftraege).toHaveTextContent('99+');
    expect(auftraege).toHaveAccessibleDescription('120 offen');
  });

  it('ein gesperrtes Modul nennt den Grund und öffnet das Blatt', async () => {
    renderOrtszeile();
    const dokumente = within(module()!).getByRole('button', { name: 'Dokumente' });
    expect(dokumente).toHaveAccessibleDescription('Keine Berechtigung');
    await userEvent.click(dokumente);
    expect(onBlatt).toHaveBeenCalledWith(dokumente);
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('die Module sind ein Halt für Tab', async () => {
    renderOrtszeile();
    await userEvent.tab();
    expect(within(module()!).getByRole('link', { name: 'ETB' })).toHaveFocus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(within(module()!).getByRole('link', { name: 'Überblick' })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Mehr' })).toHaveFocus();
  });

  it('„Zugang und Einrichtung“ liegt unter „Mehr“, nur im Bereich Führung', async () => {
    renderOrtszeile();
    await userEvent.click(screen.getByRole('button', { name: 'Mehr' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Zugang und Einrichtung' }));
    expect(onNavigate).toHaveBeenCalledWith('/einsaetze/7/einstellungen/allgemein');
  });

  it('in anderen Bereichen fehlt „Mehr“, solange die Seite nichts meldet', () => {
    renderOrtszeile({ aktuell: 'lage' });
    expect(screen.queryByRole('button', { name: 'Mehr' })).toBeNull();
  });

  it('eine neue Seite bringt Titel, Haupttaste und eigene Punkte unter „Mehr“', async () => {
    const onClick = vi.fn();
    renderOrtszeile({
      aktuell: 'lage',
      seite: {
        titel: 'Gefahren',
        form: 'bestand',
        haupt: { text: 'Gefahr eintragen', onClick },
        mehr: [{ text: 'Drucken', onWahl: vi.fn() }],
      },
    });
    expect(screen.getByRole('heading', { name: 'Gefahren', level: 2 })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Gefahr eintragen' }));
    expect(onClick).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole('button', { name: 'Mehr' }));
    expect(screen.getByRole('menuitem', { name: 'Drucken' })).toBeInTheDocument();
  });

  it('füllt die Haupttaste nicht, solange im Platz ein Formular offen ist', () => {
    renderOrtszeile({
      aktuell: 'lage',
      seite: {
        titel: 'Kräfte',
        form: 'bestand',
        haupt: { text: 'Einheit bilden', onClick: vi.fn(), ruhig: true },
      },
    });
    const taste = screen.getByRole('button', { name: 'Einheit bilden' });
    expect(taste).not.toHaveClass('ll-taste-haupt');
    expect(taste).not.toHaveAttribute('aria-disabled');
  });

  describe('am Handy', () => {
    const seite = {
      titel: 'Kräfte',
      form: 'tafel',
      haupt: { text: 'Einheit bilden', onClick: vi.fn() },
      mehr: [{ text: 'Personal holen', onWahl: vi.fn() }],
    } as const;
    beforeEach(() => mockBreite(390));

    it.each([
      ['hoch', 390, 844, true],
      ['quer', 844, 390, true],
      ['Tablet', 1280, 800, false],
    ])('%s: klebt und weicht nur dort', (_, breite, hoehe, klebt) => {
      setzeViewportBreite(breite);
      setzeViewportHoehe(hoehe);
      renderOrtszeile({ seite });
      const zeile = document.querySelector<HTMLElement>('.ll-ort')!;
      expect(zeile.hasAttribute('data-klebt')).toBe(klebt);
      expect(zeile.style.top !== '').toBe(klebt);
    });

    it('eine gesperrte Haupttaste steht samt Grund oben unter „Mehr“, die Zeile bleibt eine', async () => {
      setzeViewportBreite(390);
      setzeViewportHoehe(844);
      renderOrtszeile({ seite: { ...seite, haupt: { ...seite.haupt, gesperrt: 'Ohne Netz' } } });
      expect(screen.queryByRole('button', { name: 'Einheit bilden' })).toBeNull();
      await userEvent.click(screen.getByRole('button', { name: 'Mehr' }));
      const punkte = screen.getAllByRole('menuitem');
      expect(punkte.map((p) => p.textContent)).toEqual([
        'Einheit bildenOhne Netz',
        'Personal holen',
        'Zugang und Einrichtung',
      ]);
      expect(punkte[0]).toHaveAttribute('aria-disabled', 'true');
    });
  });
});
