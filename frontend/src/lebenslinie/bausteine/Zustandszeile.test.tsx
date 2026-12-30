import { describe, expect, test } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Zustandszeile } from './Zustandszeile';

type Zustand = Parameters<typeof Zustandszeile>[0]['zustand'];

const text = (zustand: Zustand) => {
  const { unmount } = render(<Zustandszeile zustand={zustand} text="Fahrzeuge" />);
  const inhalt = screen.getByRole('status').textContent;
  unmount();
  return inhalt;
};

describe('Zustandszeile', () => {
  test('leer, nicht geladen und keine Freigabe sind drei verschiedene Texte', () => {
    expect(text('leer')).toBe('Fahrzeuge: keine');
    expect(text('nichtGeladen')).toBe('Fahrzeuge: nicht geladen');
    expect(text('keineFreigabe')).toBe('Fahrzeuge: keine Freigabe');
  });

  test('auch die übrigen Zustände verwechselt niemand', () => {
    const alle = (
      ['laedt', 'leer', 'gefiltertLeer', 'nichtGeladen', 'keineFreigabe', 'alt'] as const
    ).map(text);
    expect(new Set(alle).size).toBe(6);
  });
});
