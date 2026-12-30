/**
 * Gefahrenmatrix am Handy im neuen Rahmen (nj8658vv, Aufgabe 7): eine Zeile je Gefahr statt des
 * 13×5-Rasters, die Bewertung im Blatt von unten.
 */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfigProvider } from 'antd';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GefahrBewertung } from '../../api/types';
import { STATUS_MASSE } from '../../components/instrument/Status';
import { HandyRahmen } from '../../test/HandyRahmen';
import { renderMitProviders } from '../../test/utils';
import { setzeViewportBreite } from '../../test/viewport';
import { antdToken, farbenHell } from '../../theme/tokens';
import GefahrenMatrix, { type GefahrenMatrixProps } from './GefahrenMatrix';
import { GEFAHRENTYPEN_ALPHABETISCH } from './gefahrenSchema';

const zelle = (over: Partial<GefahrBewertung>): GefahrBewertung => ({
  id: 1,
  gefahrengebiet_id: 7,
  gefahrentyp: 'brand',
  schutzobjekt: 'menschen',
  warnstufe: 'hoch',
  beschreibung: null,
  gemeldet_von: null,
  aktualisiert_von: 1,
  erstellt_at: '2026-10-12 10:15:00',
  geaendert_at: '2026-10-12 10:15:00',
  ...over,
});

const liste = (over: Partial<GefahrenMatrixProps> = {}) => (
  <HandyRahmen titel="Gefahren">
    <GefahrenMatrix
      matrix={[]}
      darfSchreiben
      laufendeZelle={null}
      onSetzen={() => {}}
      onDetailsSpeichern={async () => {}}
      {...over}
    />
  </HandyRahmen>
);
const zeilen = () =>
  Array.from(document.querySelectorAll<HTMLElement>('[data-lfh="gefahren-zeile"]'));
const zeile = (gefahr: string) => zeilen().find((z) => z.dataset.gefahr === gefahr)!;
const oeffne = async (gefahr: string) => {
  await userEvent.click(zeile(gefahr));
  return within(await screen.findByRole('dialog', { name: /^Bewertung / }));
};

beforeEach(() => setzeViewportBreite(390));

describe('Gefahren am Handy: Liste', () => {
  it('eine Zeile je Gefahr, alphabetisch, ohne Raster und ohne Legende', () => {
    renderMitProviders(liste());
    expect(document.querySelector('table')).toBeNull();
    expect(zeilen().map((z) => z.dataset.gefahr)).toEqual(
      GEFAHRENTYPEN_ALPHABETISCH.map((g) => g.wert),
    );
    expect(screen.queryByRole('note', { name: 'Legende der Matrix' })).toBeNull();
    expect(zeile('brand')).toHaveTextContent('Brand');
    expect(zeile('brand')).toHaveTextContent('keine');
  });

  it('nennt die betroffenen Schutzgüter mit Zeichen und Wort, die höchste Stufe zuerst und als Fläche, ohne Balken', () => {
    renderMitProviders(
      liste({
        matrix: [
          zelle({ id: 1, schutzobjekt: 'sachwerte', warnstufe: 'niedrig' }),
          zelle({ id: 2, schutzobjekt: 'menschen', warnstufe: 'mittel' }),
          zelle({ id: 3, schutzobjekt: 'einsatzkraefte', warnstufe: 'akut' }),
          zelle({ id: 4, schutzobjekt: 'tiere', warnstufe: 'keine' }),
          zelle({ id: 5, schutzobjekt: 'umwelt', warnstufe: 'mittel', beschreibung: 'Öl im Bach' }),
        ],
      }),
    );
    const brand = zeile('brand');
    expect(brand).toHaveTextContent('Kraft akut, Mensch mittel, Umwelt mittel, Sache niedrig');
    expect(brand).not.toHaveTextContent('Tier');
    expect(brand).toHaveTextContent('mit Erläuterung');
    expect(brand).toHaveAttribute('data-warnstufe', 'akut');
    const [akut, mittel] = brand.querySelectorAll<HTMLElement>('[data-lfh="status"]');
    expect(akut).toHaveAttribute('data-ton', 'alarm');
    expect(akut).toHaveAttribute('data-form', 'dreieck');
    expect(akut.style.background).toMatch(/rgb/);
    expect(mittel).toHaveAttribute('data-ton', 'achtung');
    expect(mittel.style.background).not.toMatch(/rgb/);
    // Vorgabe des Auftraggebers: kein farbiger Balken am Rand.
    for (const e of [brand, ...brand.querySelectorAll<HTMLElement>('*')])
      expect(`${e.style.borderInlineStart}${e.style.borderLeft}${e.style.boxShadow}`).not.toMatch(
        /[2-9]px/,
      );
    expect(zeile('ertrinken')).toHaveAttribute('data-warnstufe', 'keine');
  });

  it.each([
    ['komfortabel', 48],
    ['handschuh', 72],
  ] as const)('die Zeile ist in %s mindestens %d px hoch', (dichte, boden) => {
    render(
      <ConfigProvider theme={{ token: antdToken(farbenHell, dichte) }}>{liste()}</ConfigProvider>,
    );
    expect(parseFloat(zeile('brand').style.minHeight)).toBeGreaterThanOrEqual(boden);
  });

  it('während des Ladens steht „lädt“, keine Stufe, und die Zeile öffnet nichts', async () => {
    renderMitProviders(liste({ laedt: true }));
    expect(zeile('brand')).toHaveTextContent('lädt');
    expect(zeile('brand')).not.toHaveTextContent('keine');
    expect(zeile('brand')).toBeDisabled();
  });

  it('hält beim Laden den Platz eines Etiketts, damit die Zeile danach nicht wächst', () => {
    renderMitProviders(liste({ laedt: true }));
    expect(screen.getAllByText('lädt')[0].style.minHeight).toBe(`${STATUS_MASSE.normal.hoehe}px`);
  });

  it('eine laufende Speicherung steht an der Zeile', () => {
    renderMitProviders(liste({ laufendeZelle: 'brand×menschen' }));
    expect(zeile('brand')).toHaveTextContent('speichert');
    expect(zeile('ertrinken')).not.toHaveTextContent('speichert');
  });

  it('gedruckt wird die Matrix', () => {
    renderMitProviders(liste());
    act(() => void window.dispatchEvent(new Event('beforeprint')));
    expect(document.querySelector('.gefahren-matrix')).not.toBeNull();
    act(() => void window.dispatchEvent(new Event('afterprint')));
    expect(document.querySelector('.gefahren-matrix')).toBeNull();
  });
});

describe('Gefahren am Handy: Blatt', () => {
  it('setzt eine Stufe mit zwei Griffen wie im Raster: Zeile, Stufe', async () => {
    const onSetzen = vi.fn();
    const matrix = [zelle({ warnstufe: 'niedrig', beschreibung: 'Kino', gemeldet_von: 'Trupp 3' })];
    renderMitProviders(liste({ matrix, onSetzen }));
    let griffe = 0;
    const druecke = async (el: HTMLElement) => {
      griffe += 1;
      await userEvent.click(el);
    };
    await druecke(zeile('brand'));
    const blatt = within(await screen.findByRole('dialog', { name: 'Bewertung Brand' }));
    await druecke(
      within(blatt.getByRole('radiogroup', { name: 'Brand × Menschen' })).getByRole('radio', {
        name: 'Hoch',
      }),
    );
    expect(griffe).toBe(2);
    expect(onSetzen).toHaveBeenCalledExactlyOnceWith({
      gefahrentyp: 'brand',
      schutzobjekt: 'menschen',
      warnstufe: 'hoch',
      beschreibung: 'Kino',
      gemeldet_von: 'Trupp 3',
    });
  });

  it('bleibt offen und zeigt den gespeicherten Stand, nicht den vom Öffnen', async () => {
    const onSetzen = vi.fn();
    const { rerender } = renderMitProviders(liste({ onSetzen }));
    const blatt = await oeffne('brand');
    const menschen = () => blatt.getByRole('radiogroup', { name: 'Brand × Menschen' });
    expect(within(menschen()).getByRole('radio', { name: 'Keine' })).toBeChecked();
    rerender(liste({ onSetzen, laufendeZelle: 'brand×menschen' }));
    // Nur das laufende Schutzgut ist gesperrt, der Fokus bleibt auf der Taste.
    await userEvent.click(within(menschen()).getByRole('radio', { name: 'Akut' }));
    expect(onSetzen).not.toHaveBeenCalled();
    expect(menschen().parentElement).toHaveTextContent('speichert');
    rerender(
      liste({ onSetzen, matrix: [zelle({ warnstufe: 'hoch', beschreibung: 'Frisch geladen' })] }),
    );
    expect(within(menschen()).getByRole('radio', { name: 'Hoch' })).toBeChecked();
    await userEvent.click(
      within(blatt.getByRole('radiogroup', { name: 'Brand × Tiere' })).getByRole('radio', {
        name: 'Mittel',
      }),
    );
    expect(onSetzen).toHaveBeenCalledWith(
      expect.objectContaining({ schutzobjekt: 'tiere', warnstufe: 'mittel', beschreibung: null }),
    );
  });

  it('die gewählte Stufe noch einmal zu drücken speichert nichts, Pfeiltasten setzen keine', async () => {
    const onSetzen = vi.fn();
    renderMitProviders(liste({ onSetzen, matrix: [zelle({ warnstufe: 'hoch' })] }));
    const blatt = await oeffne('brand');
    const hoch = within(blatt.getByRole('radiogroup', { name: 'Brand × Menschen' })).getByRole(
      'radio',
      { name: 'Hoch' },
    );
    await userEvent.click(hoch);
    await userEvent.keyboard('{ArrowRight}');
    expect(onSetzen).not.toHaveBeenCalled();
    await userEvent.keyboard('{Enter}');
    expect(onSetzen).toHaveBeenCalledWith(expect.objectContaining({ warnstufe: 'akut' }));
  });

  it('zeigt nur gültige Schutzgüter, je mit allen fünf Stufen', async () => {
    renderMitProviders(liste());
    const blatt = await oeffne('ertrinken');
    const gruppen = blatt.getAllByRole('radiogroup');
    expect(gruppen.length).toBeLessThan(5);
    for (const g of gruppen) expect(within(g).getAllByRole('radio')).toHaveLength(5);
  });

  it('„Erläuterung …“ öffnet den Dialog der Zelle und speichert mit der aktuellen Stufe', async () => {
    const onDetailsSpeichern = vi.fn().mockResolvedValue(undefined);
    renderMitProviders(
      liste({ onDetailsSpeichern, matrix: [zelle({ warnstufe: 'hoch', beschreibung: 'Kino' })] }),
    );
    const blatt = await oeffne('brand');
    expect(blatt.getByText('Kino')).toBeInTheDocument();
    await userEvent.click(blatt.getByRole('button', { name: 'Erläuterung … zu Brand × Menschen' }));
    const dialog = within(
      await screen.findByRole('dialog', { name: 'Erläuterung Brand × Menschen' }),
    );
    const feld = dialog.getByLabelText('Erläuterung');
    await waitFor(() => expect(feld).toHaveValue('Kino'));
    await userEvent.type(feld, ' geräumt');
    await userEvent.click(dialog.getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(onDetailsSpeichern).toHaveBeenCalledWith({
        gefahrentyp: 'brand',
        schutzobjekt: 'menschen',
        warnstufe: 'hoch',
        beschreibung: 'Kino geräumt',
        gemeldet_von: null,
      }),
    );
    // Zurück im Blatt, für das nächste Schutzgut.
    expect(screen.getByRole('dialog', { name: 'Bewertung Brand' })).toBeInTheDocument();
  });
});

describe('Gefahren am Handy ohne Schreibrecht', () => {
  it('die Zeilen sind lesbar, tragen aber keine Taste; die Erläuterung steht darunter', async () => {
    renderMitProviders(
      liste({ darfSchreiben: false, matrix: [zelle({ warnstufe: 'hoch', beschreibung: 'Kino' })] }),
    );
    expect(zeile('brand')).toHaveTextContent('Mensch hoch');
    for (const z of zeilen()) expect(z.tagName).not.toBe('BUTTON');
    expect(screen.getAllByRole('button')).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: /Brand × Menschen/ }));
    expect(zeile('brand')).toHaveAttribute('data-hervorgehoben', 'true');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
