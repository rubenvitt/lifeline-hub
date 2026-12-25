import { act, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import {
  SeiteProvider,
  SeitenAnkunft,
  useAngemeldeteSeite,
  useIsAlteSeite,
  useSeite,
} from './SeiteContext';

function Neu({ titel }: { titel: string }) {
  useSeite({ titel, form: 'tafel' });
  return <p>{titel}</p>;
}

let show: (seite: string) => void;
/** Jeder gezeichnete Stand der Marke „alte Seite“, in der Reihenfolge der Bilder. */
let bilder: boolean[];

function Rahmen() {
  const isAlt = useIsAlteSeite();
  const seite = useAngemeldeteSeite();
  bilder.push(isAlt);
  return <h2>{seite?.titel ?? '–'}</h2>;
}

function Probe({ start, isNeu }: { start: string; isNeu?: boolean }) {
  const [seite, setSeite] = useState(start);
  show = setSeite;
  return (
    <SeiteProvider isNeu={isNeu}>
      <Rahmen />
      {seite === 'gerippe' && <p>lädt</p>}
      {seite.startsWith('neu') && <Neu key={seite} titel={seite} />}
      {seite === 'alt' && <p>alte Seite</p>}
      {seite !== 'gerippe' && <SeitenAnkunft key={`nach-${seite}`} />}
    </SeiteProvider>
  );
}

function renderProbe(start: string, isNeu?: boolean) {
  bilder = [];
  render(<Probe start={start} isNeu={isNeu} />);
}
const last = () => bilder[bilder.length - 1];

describe('Seite im neuen Rahmen', () => {
  it('ohne Anmeldung gilt die Seite als alt', () => {
    renderProbe('alt');
    expect(bilder).not.toContain(false);
    expect(screen.getByRole('heading')).toHaveTextContent('–');
  });

  it('eine angemeldete Seite bringt ihren Titel in den Rahmen', () => {
    renderProbe('neu 1');
    expect(last()).toBe(false);
    expect(screen.getByRole('heading')).toHaveTextContent('neu 1');
  });

  it('von neu zu neu, auch über ein Gerippe, bleibt der Rahmen neu', () => {
    renderProbe('neu 1');
    bilder = [];
    act(() => show('gerippe'));
    act(() => show('neu 2'));
    act(() => show('neu 3'));
    expect(bilder).not.toContain(true);
    expect(screen.getByRole('heading')).toHaveTextContent('neu 3');
  });

  it('erst wenn eine alte Seite dasteht, wird der Rahmen alt', () => {
    renderProbe('neu 1');
    act(() => show('gerippe'));
    expect(last()).toBe(false);
    act(() => show('alt'));
    expect(last()).toBe(true);
  });

  it('nennt die Route eine neue Seite, ist schon das erste Bild neu, auch solange sie lädt', () => {
    renderProbe('gerippe', true);
    act(() => show('neu 1'));
    expect(bilder).not.toContain(true);
  });

  it('steht dort doch eine alte, wird der Rahmen alt', () => {
    renderProbe('alt', true);
    expect(last()).toBe(true);
  });
});
