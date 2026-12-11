import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import Bilanz from './Bilanz';
import type { Bilanzschritt } from './bilanzKern';

type K = 'zugang' | 'ab' | 'uhs' | 'unterwegs';

const SCHRITTE: Bilanzschritt<K>[] = [
  { art: 'start', schluessel: 'zugang', wort: 'erfasst', wert: 10 },
  { art: 'ab', schluessel: 'ab', wort: 'entlassen', wert: 7 },
  { art: 'ab', schluessel: 'ab', wort: 'verstorben', wert: 0 },
  {
    art: 'ende',
    schluessel: 'zugang',
    wort: 'in Versorgung',
    wert: 3,
    teile: [
      { schluessel: 'uhs', wort: 'in UHS', wert: 2 },
      { schluessel: 'unterwegs', wort: 'unterwegs', wert: 1 },
    ],
  },
];

function zeige() {
  return render(<Bilanz titel="Betroffene" schritte={SCHRITTE} farbe={() => '#84b9f3'} />);
}

describe('<Bilanz>', () => {
  it('ist EIN Bild; die Aussage nennt jeden Schritt mit Wort und Zahl', () => {
    zeige();
    expect(
      screen.getByRole('img', {
        name: 'Betroffene: erfasst 10, entlassen 7, verstorben 0, ergibt in Versorgung 3.',
      }),
    ).toBeInTheDocument();
  });

  it('jede Säule trägt ihre Zahl im Bild und ihr Wort darunter, auch ein Abgang 0', () => {
    zeige();
    const zahlen = [...document.querySelectorAll('[data-lfh="bilanz-zahl"]')];
    expect(zahlen.map((z) => z.textContent)).toEqual(['10', '−7', '0', '3']);
    const worte = [...document.querySelectorAll('[data-lfh="bilanz-wort"]')];
    expect(worte.map((w) => w.textContent)).toEqual([
      'erfasst',
      'entlassen',
      'verstorben',
      'in Versorgung',
    ]);
    // Der Abgang 0 ist eine Haarlinie auf seinem Stand, keine leere Stelle.
    expect(document.querySelectorAll('[data-lfh="bilanz-null"]')).toHaveLength(1);
  });

  it('nennt die Teile der Endsäule mit Wort und Zahl auch ohne Ablesung (Druck)', () => {
    zeige();
    expect(document.querySelector('[data-lfh="bilanz-teile"]')).toHaveTextContent(
      'in Versorgung:in UHS 2unterwegs 1',
    );
  });

  it('Verbindungslinien zwischen den Stufen', () => {
    zeige();
    expect(document.querySelectorAll('[data-lfh="bilanz-verbinder"]')).toHaveLength(3);
  });

  it('liest per Tastatur je Säule ab, die Endsäule mit ihren Teilen', () => {
    zeige();
    const bild = screen.getByRole('img');
    fireEvent.keyDown(bild, { key: 'ArrowRight' });
    fireEvent.keyDown(bild, { key: 'ArrowRight' });
    expect(document.querySelector('[aria-live="polite"]')!.textContent).toBe('entlassen: −7');
    fireEvent.keyDown(bild, { key: 'End' });
    expect(document.querySelector('[aria-live="polite"]')!.textContent).toBe(
      'in Versorgung: 3 · in UHS 2 · unterwegs 1',
    );
  });
});
