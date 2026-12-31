import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { HochgeladeneDatei } from './entwurfModell';
import {
  dropDateien,
  replaceDateien,
  toZustand,
  useEigeneEntwurfsDateien,
  type DateiStand,
} from './useEntwurfsDateien';

const datei = (name: string) => new File(['a'], name, { lastModified: 1 });
const oben = (name: string, anhang_id: number): HochgeladeneDatei => ({
  name,
  size: 1,
  lastModified: 1,
  anhang_id,
});
type Entwurf = Parameters<ReturnType<typeof useEigeneEntwurfsDateien>['getStand']>[0];

function render(entwurf: Entwurf = { id: 'e' }) {
  const { result } = renderHook(() => useEigeneEntwurfsDateien());
  const change = (aendern: (bisher: DateiStand) => DateiStand) => {
    let stand: DateiStand;
    act(() => (stand = result.current.change(entwurf, aendern)));
    return toZustand(stand!);
  };
  return {
    namen: (e = entwurf) => {
      const { dateien, fehlen } = result.current.getStand(e);
      return { da: dateien.map((d) => d.name), fehlen };
    },
    change,
    waehle: (...namen: string[]) => change((bisher) => replaceDateien(bisher, namen.map(datei))),
    umhaengen: () => act(() => result.current.umhaengen('e', 'f')),
    verwerfen: () => act(() => result.current.verwerfen('e')),
  };
}

describe('Dateien eines Entwurfs', () => {
  it('nach dem Neuladen fehlt jede, die nicht oben war, bis sie wieder gewählt ist', () => {
    const d = render({
      id: 'e',
      datei_namen: ['a.jpg', 'b.jpg', 'oben.pdf'],
      hochgeladen: [oben('oben.pdf', 33)],
    });
    expect(d.namen()).toEqual({ da: ['oben.pdf'], fehlen: ['a.jpg', 'b.jpg'] });
    d.change((bisher) => replaceDateien(bisher, [...bisher.dateien, datei('b.jpg')]));
    expect(d.namen()).toEqual({ da: ['oben.pdf', 'b.jpg'], fehlen: ['a.jpg'] });
  });

  it('was entfernt wird, fehlt danach nicht, und der Entwurf vergisst es', () => {
    const d = render({ id: 'e', datei_namen: ['oben.pdf'], hochgeladen: [oben('oben.pdf', 33)] });
    expect(d.waehle('a.jpg')).toEqual({ datei_namen: ['a.jpg'], hochgeladen: [] });
    expect(d.waehle()).toEqual({ datei_namen: [], hochgeladen: [] });
    expect(d.namen()).toEqual({ da: [], fehlen: [] });
  });

  it('eine andere Wahl ändert nichts an dem, was fehlt; eine schon gewählte zählt nicht noch einmal', () => {
    const d = render({ id: 'e', datei_namen: ['a.jpg'] });
    d.waehle('b.jpg');
    expect(d.namen().fehlen).toEqual(['a.jpg']);
    d.waehle('b.jpg', 'a.jpg');
    expect(d.namen().fehlen).toEqual([]);
    d.change((bisher) => ({ ...bisher, fehlen: ['b.jpg'] }));
    d.waehle('b.jpg', 'a.jpg', 'c.jpg');
    expect(d.namen().fehlen).toEqual(['b.jpg']);
  });

  it('nimmt der Server die Nummern nicht mehr, fehlt, wovon nur die Nummer da war', () => {
    const d = render({ id: 'e', datei_namen: ['oben.pdf'], hochgeladen: [oben('oben.pdf', 33)] });
    d.change((bisher) => replaceDateien(bisher, [...bisher.dateien, datei('a.jpg')]));
    const zustand = d.change((bisher) =>
      dropDateien(
        bisher,
        bisher.dateien.filter((x) => x instanceof File),
      ),
    );
    expect(d.namen()).toEqual({ da: ['a.jpg'], fehlen: ['oben.pdf'] });
    expect(zustand).toEqual({ datei_namen: ['a.jpg', 'oben.pdf'], hochgeladen: [] });
  });

  it('zieht mit der neuen id um und geht mit dem Entwurf', () => {
    const d = render();
    d.waehle('a.jpg');
    d.umhaengen();
    expect(d.namen({ id: 'f' }).da).toEqual(['a.jpg']);
    expect(d.namen().da).toEqual([]);
    d.waehle('a.jpg');
    d.verwerfen();
    expect(d.namen().da).toEqual([]);
  });
});
