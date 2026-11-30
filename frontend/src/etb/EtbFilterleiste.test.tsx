import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { EtbFilterWerte } from '../api/etb';
import { ETB_SUCHE_MAX } from '../api/eingabegrenzen';
import EtbFilterleiste from './EtbFilterleiste';

/**
 * Tippen unter Fake-Timern läuft über `fireEvent`: `userEvent.type` kommt in dieser
 * Kombination nicht voran und endet im Timeout. `fireEvent.change` ist synchron; die
 * Entprellung hängt am `onChange` des Feldes und bleibt unberührt.
 */
function tippe(feld: HTMLElement, text: string) {
  let bisher = '';
  for (const zeichen of text) {
    bisher += zeichen;
    fireEvent.change(feld, { target: { value: bisher } });
  }
}

describe('EtbFilterleiste', () => {
  /** Über `ETB_SUCHE_MAX` lehnt der Server die Suche ab (LLH-2196); das Feld lässt nicht mehr zu. */
  it('begrenzt die Volltextsuche auf ETB_SUCHE_MAX Zeichen', () => {
    render(<EtbFilterleiste onChange={vi.fn()} />);
    expect(screen.getByPlaceholderText('Volltextsuche')).toHaveAttribute(
      'maxLength',
      String(ETB_SUCHE_MAX),
    );
  });

  it('meldet einen Suchbegriff an onChange', async () => {
    const onChange = vi.fn<(w: EtbFilterWerte) => void>();
    render(<EtbFilterleiste onChange={onChange} />);
    await userEvent.type(screen.getByPlaceholderText('Volltextsuche'), 'pumpe');
    await waitFor(() =>
      expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ q: 'pumpe' })),
    );
  });

  /**
   * Entprellung der Volltextsuche: jedes Zeichen erzeugte sonst einen eigenen Query-Key und
   * einen Abruf über den ganzen Tagebuchbestand. Die Zusicherung ist deshalb eine ZAHL.
   */
  it('entprellt die Volltextsuche — 13 Zeichen ergeben höchstens 2 Meldungen', () => {
    vi.useFakeTimers();
    try {
      const onChange = vi.fn<(w: EtbFilterWerte) => void>();
      render(<EtbFilterleiste onChange={onChange} />);
      tippe(screen.getByPlaceholderText('Volltextsuche'), 'brandausbruch');
      // Vor Ablauf der Frist ist nichts hinausgegangen — sonst wäre die Entprellung
      // bloß eine Verzögerung des LETZTEN Zeichens und die Zahl bliebe bei 13.
      expect(onChange).not.toHaveBeenCalled();
      act(() => {
        vi.advanceTimersByTime(400);
      });
      expect(onChange.mock.calls.length).toBeLessThanOrEqual(2);
      expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'brandausbruch' }));
    } finally {
      vi.useRealTimers();
    }
  });

  it('das Eingabefeld bleibt sofort reaktionsfähig, nur die Meldung wartet', () => {
    vi.useFakeTimers();
    try {
      render(<EtbFilterleiste onChange={vi.fn()} />);
      const feld = screen.getByPlaceholderText('Volltextsuche');
      tippe(feld, 'pum');
      // Der sichtbare Text hängt NICHT an der Frist. Hinge er daran, sähe die
      // Bedienung aus wie ein hängendes Feld.
      expect(feld).toHaveValue('pum');
    } finally {
      vi.useRealTimers();
    }
  });

  /**
   * Der Typ gehört nicht dieser Leiste — sie zeigt seine Segmentleiste nur (`vorn`), die Seite
   * führt ihn aus der URL. „Ein Nachläufer der Suchfrist überschreibt den gewählten Typ nicht"
   * lebt deshalb an der Nahtstelle: die Leiste meldet nur IHREN Schlüssel, die Seite führt zusammen
   * (`zeitachseModell.test.ts`, `filterZusammenfuehren`; `EtbPage.test.tsx`, „Segment und Suche …").
   */
  it('meldet nur ihre eigenen Schlüssel — nie einen Typ, auch wenn einer in der URL stand', () => {
    vi.useFakeTimers();
    try {
      const onChange = vi.fn<(w: EtbFilterWerte) => void>();
      render(<EtbFilterleiste onChange={onChange} startWerte={{ typ: 'meldung' }} />);
      tippe(screen.getByPlaceholderText('Volltextsuche'), 'pum');
      act(() => {
        vi.advanceTimersByTime(400);
      });
      const letzte = onChange.mock.calls[onChange.mock.calls.length - 1][0];
      expect(letzte).toEqual({ q: 'pum' });
      // Schärfer als `toEqual` (das `undefined` übergeht): der Schlüssel `typ` fehlt ganz.
      expect(Object.keys(letzte)).not.toContain('typ');
      // Und es gibt keinen Typwähler mehr in der Leiste.
      expect(screen.queryByRole('combobox')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('meldet einen geleerten Suchbegriff als undefined, damit die Seite ihn entfernt', async () => {
    const onChange = vi.fn<(w: EtbFilterWerte) => void>();
    render(<EtbFilterleiste onChange={onChange} startWerte={{ q: 'x' }} />);
    await userEvent.clear(screen.getByPlaceholderText('Volltextsuche'));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    const letzte = onChange.mock.calls[onChange.mock.calls.length - 1][0];
    // Der Schlüssel MUSS drinstehen — fehlte er, behielte die Zusammenführung den alten Wert.
    expect(Object.keys(letzte)).toContain('q');
    expect(letzte.q).toBeUndefined();
  });

  /**
   * Hydrierung aus der URL: die Leiste bleibt unkontrolliert, nimmt ihren Anfangsstand aber aus
   * `startWerte`.
   */
  it('zeigt einen aus der URL geladenen Suchbegriff an', () => {
    render(<EtbFilterleiste onChange={vi.fn()} startWerte={{ q: 'brand', typ: 'meldung' }} />);
    expect(screen.getByPlaceholderText('Volltextsuche')).toHaveValue('brand');
  });

  /*
   * Eine Leiste, zwei Gruppen (LLH-1065): Typ und System vorn, dann Zeitraum und Einheit, der
   * Volltext zuletzt.
   */
  it('ordnet vorn · mitte · Volltext', () => {
    render(
      <EtbFilterleiste
        onChange={vi.fn()}
        vorn={<button type="button">Typ</button>}
        mitte={<button type="button">Zeitraum</button>}
      />,
    );
    const ziele = [
      screen.getByRole('button', { name: 'Typ' }),
      screen.getByRole('button', { name: 'Zeitraum' }),
      screen.getByPlaceholderText('Volltextsuche'),
    ];
    for (let i = 1; i < ziele.length; i += 1) {
      expect(
        ziele[i - 1].compareDocumentPosition(ziele[i]) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
    expect(ziele[0].closest('[data-lfh="etb-filter-typ"]')).not.toBeNull();
  });
});
