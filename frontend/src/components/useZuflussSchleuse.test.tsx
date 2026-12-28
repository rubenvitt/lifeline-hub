import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { flachZufluss, useZuflussSchleuse, useZuflussSteuerung } from './useZuflussSchleuse';

interface Zeile {
  id: number;
  name: string;
}

const schluessel = (z: Zeile) => z.id;

/** Kleinster Abnehmer: eine flache Liste mit Schleuse, wie `ListeDetail` sie trägt. */
function Liste({
  zeilen,
  mitMenue = false,
  mitFreiraum = false,
}: {
  zeilen: Zeile[];
  mitMenue?: boolean;
  mitFreiraum?: boolean;
}) {
  const wurzel = useRef<HTMLUListElement>(null);
  const steuerung = useZuflussSteuerung<Zeile>();
  const bereich = useZuflussSchleuse(steuerung, {
    zeilen,
    schluessel,
    aktiv: true,
    mitGerippe: false,
    wurzel,
  });
  const gefroren = steuerung.stand.art === 'gefroren' ? steuerung.stand.folge : null;
  const { gezeigt, banner } = useMemo(() => {
    if (!gefroren) return { gezeigt: zeilen, banner: null };
    const flach = flachZufluss(gefroren, zeilen, schluessel);
    return { gezeigt: flach.zeilen, banner: flach.banner };
  }, [gefroren, zeilen]);
  return (
    <>
      {banner != null && (
        <button type="button" onClick={steuerung.nachBenutzeraktion}>
          {banner}
        </button>
      )}
      <ul ref={wurzel} aria-label="Liste" {...bereich}>
        {mitFreiraum && (
          <li data-zufluss-frei="">
            <input aria-label="Erfassungszeile" />
          </li>
        )}
        {gezeigt.map((z) => (
          <li key={z.id} tabIndex={-1} data-fokus-frei="">
            <button type="button">{z.name}</button>
          </li>
        ))}
      </ul>
      {mitMenue &&
        createPortal(
          <div className="ant-dropdown">
            <button type="button">Menüeintrag</button>
          </div>,
          document.body,
        )}
      {mitMenue &&
        createPortal(
          <div className="ant-popover">
            <button type="button">Speichern im Popover</button>
          </div>,
          document.body,
        )}
    </>
  );
}

const A = { id: 1, name: 'Alpha' };
const B = { id: 2, name: 'Bravo' };
const C = { id: 3, name: 'Charlie' };

function namen() {
  return screen
    .getAllByRole('listitem')
    .filter((li) => !li.hasAttribute('data-zufluss-frei'))
    .map((li) => li.textContent)
    .join(',');
}

describe('useZuflussSchleuse', () => {
  it('Fokus in der Liste hält die Folge, der Banner nennt den Neuen', () => {
    const { rerender } = render(<Liste zeilen={[A, B]} />);
    fireEvent.focus(screen.getByRole('button', { name: 'Alpha' }));
    rerender(<Liste zeilen={[C, A, B]} />);
    expect(namen()).toBe('Alpha,Bravo');
    expect(screen.getByRole('button', { name: '1 neuer Eintrag — anzeigen' })).toBeInTheDocument();
  });

  it('Der Banner fügt ein und friert die neue Folge ein', () => {
    const { rerender } = render(<Liste zeilen={[A, B]} />);
    fireEvent.focus(screen.getByRole('button', { name: 'Alpha' }));
    rerender(<Liste zeilen={[C, A, B]} />);
    fireEvent.click(screen.getByRole('button', { name: /neuer Eintrag/ }));
    expect(namen()).toBe('Charlie,Alpha,Bravo');
    expect(screen.queryByRole('button', { name: /neuer Eintrag/ })).toBeNull();
  });

  it('Eine Mausbewegung hält, Verlassen gibt frei', () => {
    const { rerender } = render(<Liste zeilen={[A, B]} />);
    const liste = screen.getByRole('list', { name: 'Liste' });
    fireEvent.pointerMove(liste, { pointerType: 'mouse' });
    rerender(<Liste zeilen={[C, A, B]} />);
    expect(namen()).toBe('Alpha,Bravo');
    fireEvent.pointerLeave(liste, { pointerType: 'mouse' });
    expect(namen()).toBe('Charlie,Alpha,Bravo');
  });

  it('Touch hält nicht', () => {
    const { rerender } = render(<Liste zeilen={[A, B]} />);
    fireEvent.pointerMove(screen.getByRole('list', { name: 'Liste' }), { pointerType: 'touch' });
    rerender(<Liste zeilen={[C, A, B]} />);
    expect(namen()).toBe('Charlie,Alpha,Bravo');
  });

  it('Entfallenes verschwindet sofort, auch bei gehaltener Folge', () => {
    const { rerender } = render(<Liste zeilen={[A, B]} />);
    fireEvent.focus(screen.getByRole('button', { name: 'Alpha' }));
    rerender(<Liste zeilen={[B]} />);
    expect(namen()).toBe('Bravo');
  });

  it('Fokus, der in ein Portal-Menü wandert, hält weiter', () => {
    const { rerender } = render(<Liste zeilen={[A, B]} mitMenue />);
    const alpha = screen.getByRole('button', { name: 'Alpha' });
    fireEvent.focus(alpha);
    fireEvent.blur(alpha, { relatedTarget: screen.getByRole('button', { name: 'Menüeintrag' }) });
    rerender(<Liste zeilen={[C, A, B]} mitMenue />);
    expect(namen()).toBe('Alpha,Bravo');
  });

  // LLH-1795: die schwebende Bearbeitung einer Tabellenzelle liegt in einem `Popover` im Portal.
  it('Fokus, der in die schwebende Bearbeitung (Popover) wandert, hält weiter', () => {
    const { rerender } = render(<Liste zeilen={[A, B]} mitMenue />);
    const alpha = screen.getByRole('button', { name: 'Alpha' });
    fireEvent.focus(alpha);
    fireEvent.blur(alpha, {
      relatedTarget: screen.getByRole('button', { name: 'Speichern im Popover' }),
    });
    rerender(<Liste zeilen={[C, A, B]} mitMenue />);
    expect(namen()).toBe('Alpha,Bravo');
  });

  it('Fokus, der die Liste verlässt, gibt frei', () => {
    const { rerender } = render(<Liste zeilen={[A, B]} />);
    const alpha = screen.getByRole('button', { name: 'Alpha' });
    fireEvent.focus(alpha);
    fireEvent.blur(alpha, { relatedTarget: document.body });
    rerender(<Liste zeilen={[C, A, B]} />);
    expect(namen()).toBe('Charlie,Alpha,Bravo');
  });

  // Der Browser meldet das Entfernen eines fokussierten Ziels nicht als `blur`.
  it('Verschwindet das Ziel unter dem Fokus, gibt die Liste frei', () => {
    const { rerender } = render(<Liste zeilen={[A, B]} />);
    screen.getByRole('button', { name: 'Alpha' }).focus();
    rerender(<Liste zeilen={[B, C]} />);
    expect(namen()).toBe('Bravo,Charlie');
    rerender(<Liste zeilen={[A, B, C]} />);
    expect(namen()).toBe('Alpha,Bravo,Charlie');
  });

  it('Verschwindet das Ziel unter dem Fokus, hält der Zeiger über der Liste weiter', () => {
    const { rerender } = render(<Liste zeilen={[A, B]} />);
    const liste = screen.getByRole('list', { name: 'Liste' });
    fireEvent.pointerMove(liste, { pointerType: 'mouse' });
    screen.getByRole('button', { name: 'Alpha' }).focus();
    rerender(<Liste zeilen={[B, C]} />);
    expect(namen()).toBe('Bravo');
    fireEvent.pointerLeave(liste, { pointerType: 'mouse' });
    expect(namen()).toBe('Bravo,Charlie');
  });

  // LLH-2420: die Kurzeingabe der Betroffenen steht im Rahmen der Liste; wer dort erfasst, soll die
  // neue Zeile sehen, nicht den Sammelbanner.
  it('Fokus und Zeiger im Freiraum (`data-zufluss-frei`) halten nicht', () => {
    const { rerender } = render(<Liste zeilen={[A, B]} mitFreiraum />);
    const feld = screen.getByRole('textbox', { name: 'Erfassungszeile' });
    fireEvent.focus(feld);
    fireEvent.pointerMove(feld, { pointerType: 'mouse' });
    rerender(<Liste zeilen={[C, A, B]} mitFreiraum />);
    expect(namen()).toBe('Charlie,Alpha,Bravo');
  });

  it('Fokus, der aus einer Zeile in den Freiraum wandert, gibt frei', () => {
    const { rerender } = render(<Liste zeilen={[A, B]} mitFreiraum />);
    const alpha = screen.getByRole('button', { name: 'Alpha' });
    fireEvent.focus(alpha);
    const feld = screen.getByRole('textbox', { name: 'Erfassungszeile' });
    fireEvent.blur(alpha, { relatedTarget: feld });
    fireEvent.focus(feld);
    rerender(<Liste zeilen={[C, A, B]} mitFreiraum />);
    expect(namen()).toBe('Charlie,Alpha,Bravo');
  });

  it('Fokus auf einer bloßen Stelle (`data-fokus-frei`) hält nicht, auf einem Ziel darin schon', () => {
    const { rerender } = render(<Liste zeilen={[A, B]} />);
    const alpha = screen.getByRole('button', { name: 'Alpha' });
    const stelle = alpha.closest('li')!;
    fireEvent.focus(alpha);
    fireEvent.blur(alpha, { relatedTarget: stelle });
    fireEvent.focus(stelle);
    rerender(<Liste zeilen={[C, A, B]} />);
    expect(namen()).toBe('Charlie,Alpha,Bravo');
    fireEvent.blur(stelle, { relatedTarget: alpha });
    fireEvent.focus(alpha);
    rerender(<Liste zeilen={[A, B, C, { id: 4, name: 'Delta' }]} />);
    expect(namen()).toBe('Charlie,Alpha,Bravo');
  });
});
