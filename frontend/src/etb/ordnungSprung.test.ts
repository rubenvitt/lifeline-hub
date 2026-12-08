import { describe, expect, it } from 'vitest';
import { eigeneZeileZiel, sprungAnker } from './ordnungSprung';

describe('sprungAnker', () => {
  it('blättert in der Nummer-Ordnung wie bisher (kein Anker)', () => {
    expect(sprungAnker('nr', 'aelter', 5)).toBeNull();
    expect(sprungAnker('nr', 'fehlt', 5)).toBeNull();
  });

  it('braucht keinen Anker, wenn das Ziel im Fenster liegt', () => {
    expect(sprungAnker('zeit', 'da', 5)).toBeNull();
  });

  it('öffnet das Fenster in der Zeit-Ordnung am Ziel, einschließlich des Ziels', () => {
    expect(sprungAnker('zeit', 'aelter', 5)).toEqual({ aelter: { id: 5, einschliessend: true } });
    expect(sprungAnker('zeit', 'neuer', 5)).toEqual({ aelter: { id: 5, einschliessend: true } });
    expect(sprungAnker('zeit', 'fehlt', 5)).toEqual({ aelter: { id: 5, einschliessend: true } });
  });
});

describe('eigeneZeileZiel', () => {
  const a = { schluessel: 'eintrag-1' };
  const b = { schluessel: 'eintrag-2' };
  const eigen = { schluessel: 'eintrag-3' };

  it('ist „ende“, wenn der eigene Eintrag die letzte gesendete Zeile ist', () => {
    expect(eigeneZeileZiel([a, b, eigen], 'eintrag-3')).toBe('ende');
  });

  it('ist „zeile“, wenn nach dem eigenen Eintrag noch eine Zeile steht', () => {
    expect(eigeneZeileZiel([a, eigen, b], 'eintrag-3')).toBe('zeile');
    expect(eigeneZeileZiel([eigen, a, b], 'eintrag-3')).toBe('zeile');
  });
});
