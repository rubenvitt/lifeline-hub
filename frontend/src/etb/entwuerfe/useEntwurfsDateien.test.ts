import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useEigeneEntwurfsDateien } from './useEntwurfsDateien';

const datei = (name: string) => new File(['a'], name);

/** Was dem Entwurf fehlt, wenn er sich `gemerkt` hat. */
function render() {
  const { result } = renderHook(() => useEigeneEntwurfsDateien());
  return {
    fehlt: (gemerkt: string[], id = 'e') => result.current.findVermisste(id, gemerkt),
    setzen: (namen: string[], vermisst?: string[]) =>
      act(() => result.current.setzen('e', namen.map(datei), vermisst)),
    umhaengen: () => act(() => result.current.umhaengen('e', 'f')),
    verwerfen: () => act(() => result.current.verwerfen('e')),
  };
}

describe('Fehlende Dateien eines Entwurfs', () => {
  it('nach dem Neuladen fehlt jede, die er sich gemerkt hat, bis sie wieder gewählt ist', () => {
    const d = render();
    expect(d.fehlt(['a.jpg', 'b.jpg'])).toEqual(['a.jpg', 'b.jpg']);
    // Aus dem ETB gewählt, das den Rest nicht kennt.
    d.setzen(['b.jpg']);
    expect(d.fehlt(['a.jpg', 'b.jpg'])).toEqual(['a.jpg']);
  });

  it('was im ETB entfernt wird, fehlt danach nicht', () => {
    const d = render();
    d.setzen(['a.jpg'], []);
    d.setzen([]);
    expect(d.fehlt(['a.jpg'])).toEqual([]);
  });

  it('im ETB neu gewählt, fehlt sie nicht mehr; eine andere ändert daran nichts', () => {
    const d = render();
    d.setzen([], ['a.jpg']);
    d.setzen(['b.jpg']);
    expect(d.fehlt(['a.jpg'])).toEqual(['a.jpg']);
    d.setzen(['b.jpg', 'a.jpg']);
    expect(d.fehlt(['a.jpg'])).toEqual([]);
    // Eine schon gewählte zählt nicht noch einmal.
    d.setzen(['b.jpg'], ['b.jpg']);
    d.setzen(['b.jpg', 'c.jpg']);
    expect(d.fehlt([])).toEqual(['b.jpg']);
  });

  it('zieht mit der neuen id um und geht mit dem Entwurf', () => {
    const d = render();
    d.setzen([], ['a.jpg']);
    d.umhaengen();
    expect(d.fehlt([], 'f')).toEqual(['a.jpg']);
    expect(d.fehlt([], 'e')).toEqual([]);
    d.setzen([], ['a.jpg']);
    d.verwerfen();
    expect(d.fehlt([])).toEqual([]);
  });
});
