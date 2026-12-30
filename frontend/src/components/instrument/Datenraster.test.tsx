import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { loeseStilAuf } from '../../test/randkante';
import { renderMitProviders } from '../../test/utils';
import { farbenHell } from '../../theme/tokens';
import Datenraster, { Datenfeld } from './Datenraster';
import { DATENRASTER_MINDESTBREITE, datenfeldStil, datenrasterStil } from './datenrasterStil';

const token = { paddingSM: 8, padding: 12, marginXXS: 2 };

describe('Datenraster', () => {
  it('ist eine Begriffsliste: Begriff als dt, Wert als dd', () => {
    renderMitProviders(
      <Datenraster beschriftung="Kopfdaten">
        <Datenfeld label="Funkrufname" mono>
          Florian 1/44-1
        </Datenfeld>
        <Datenfeld label="Beschreibung">Keller vollgelaufen</Datenfeld>
      </Datenraster>,
    );
    const liste = screen.getByLabelText('Kopfdaten');
    expect(liste.tagName).toBe('DL');
    expect(screen.getByText('Funkrufname').tagName).toBe('DT');
    expect(screen.getByText('Florian 1/44-1').tagName).toBe('DD');
  });

  it('benennt jedes Feld mit dem Feldetikett, nicht mit der Augenbraue (LLH-2045)', () => {
    renderMitProviders(
      <Datenraster beschriftung="Kopfdaten">
        <Datenfeld label="Stichwort">Brand</Datenfeld>
      </Datenraster>,
    );
    const begriff = screen.getByText('Stichwort');
    expect(begriff).toHaveAttribute('data-lfh', 'feldetikett');
    expect(begriff).not.toHaveClass('lfh-augenbraue');
    expect(begriff.style.textTransform).toBe('');
  });

  it('ein hervorgehobenes Datenfeld trägt die Klasse und keinen eigenen Grund (LLH-2432)', () => {
    renderMitProviders(
      <Datenraster>
        <Datenfeld label="Funkrufname" feldmarke="funkrufname" hervorgehoben>
          —
        </Datenfeld>
        <Datenfeld label="Sprechgruppen" feldmarke="sprechgruppen">
          —
        </Datenfeld>
        <Datenfeld label="Stichwort">Brand</Datenfeld>
      </Datenraster>,
    );
    const feld = (etikett: string) =>
      screen.getByText(etikett).closest<HTMLElement>('[data-lfh="datenfeld"]')!;
    const ziel = feld('Funkrufname');
    expect(ziel).toHaveClass('feld-hervorgehoben');
    expect(ziel.style.background).toBe('');
    expect(ziel).toHaveAttribute('data-feldmarke', 'funkrufname');
    // Fokusziel nur per Sprung, wie `Sprungziel` der Einheit-Gliederung.
    expect(ziel).toHaveAttribute('tabindex', '-1');
    const ruhend = feld('Sprechgruppen');
    expect(ruhend).not.toHaveClass('feld-hervorgehoben');
    expect(ruhend.style.background).not.toBe('');
    expect(ruhend).toHaveAttribute('data-feldmarke', 'sprechgruppen');
    const ohne = feld('Stichwort');
    expect(ohne).not.toHaveAttribute('data-feldmarke');
    expect(ohne).not.toHaveAttribute('tabindex');
    expect(ohne.style.background).not.toBe('');
  });

  it('setzt Mono nur, wo das Feld es verlangt', () => {
    renderMitProviders(
      <Datenraster>
        <Datenfeld label="Nr." mono>
          S-7
        </Datenfeld>
        <Datenfeld label="Ort">Hauptstr.</Datenfeld>
      </Datenraster>,
    );
    expect(screen.getByText('S-7').style.fontFamily).toContain('JetBrains Mono');
    expect(screen.getByText('Hauptstr.').style.fontFamily).toBe('');
  });

  it('Fugenraster auf flaeche, Spalten gedeckelt und mit Mindestbreite', () => {
    const stil = loeseStilAuf(datenrasterStil(farbenHell, 4));
    // LFH-961: eine leere Spur zeigt den Grund — `flaeche`, keine graue Kachel in `linie`.
    expect(stil).toMatchObject({
      gap: 1,
      background: farbenHell.flaeche,
      border: `1px solid ${farbenHell.linie}`,
    });
    expect(stil.background).not.toBe(farbenHell.linie);
    expect(String(stil.gridTemplateColumns)).toContain('calc((100% - 3px) / 4)');
    expect(String(stil.gridTemplateColumns)).toContain(`${DATENRASTER_MINDESTBREITE}px`);
    // Unsinnige Spaltenzahl fällt auf eine Spalte, statt eine kaputte Vorlage zu bauen.
    expect(String(datenrasterStil(farbenHell, 0).gridTemplateColumns)).toContain(
      'calc((100% - 0px) / 1)',
    );
  });

  it('meldet sich als Fugenraster, damit jede Zelle ihre Fuge zeichnet', () => {
    renderMitProviders(
      <Datenraster beschriftung="Raster">
        <Datenfeld label="A">1</Datenfeld>
      </Datenraster>,
    );
    expect(screen.getByLabelText('Raster')).toHaveAttribute('data-fugenraster');
  });

  it('Zelle auf flaeche; breit zieht über alle Spalten', () => {
    expect(loeseStilAuf(datenfeldStil(farbenHell, token, false))).toMatchObject({
      background: farbenHell.flaeche,
      paddingBlock: 8,
      paddingInlineStart: '12px',
      paddingInlineEnd: 12,
    });
    expect(datenfeldStil(farbenHell, token, false).gridColumn).toBeUndefined();
    expect(datenfeldStil(farbenHell, token, true).gridColumn).toBe('1 / -1');
  });
});
