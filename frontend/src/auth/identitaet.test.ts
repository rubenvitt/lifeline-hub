import { afterEach, describe, expect, it } from 'vitest';
import {
  besitzerPasst,
  besitzerText,
  gleicheIdentitaet,
  setzeUebergangsKennung,
  wirksameKennung,
} from './identitaet';

describe('Identität im Browserspeicher (LLH-2205, LLH-2378)', () => {
  afterEach(() => setzeUebergangsKennung(undefined));

  it('trennt Konten gleicher ID über die Speicherkennung je Konto', () => {
    expect(
      gleicheIdentitaet(
        { id: 3, speicher_kennung: 'konto-a' },
        { id: 3, speicher_kennung: 'konto-b' },
      ),
    ).toBe(false);
    expect(
      gleicheIdentitaet(
        { id: 3, speicher_kennung: 'konto-a' },
        { id: 3, speicher_kennung: 'konto-a' },
      ),
    ).toBe(true);
    expect(gleicheIdentitaet({ id: 3 }, { id: 3, speicher_kennung: 'konto-a' })).toBe(true);
    expect(gleicheIdentitaet({ id: 3 }, { id: 4 })).toBe(false);
  });

  it('die instanzweite Kennung von vor dem Update zählt wie keine', () => {
    const alt = { id: 3, speicher_kennung: 'instanzweit' };
    const neu = { id: 3, speicher_kennung: 'konto-a' };
    expect(gleicheIdentitaet(alt, neu)).toBe(false);
    setzeUebergangsKennung('instanzweit');
    expect(wirksameKennung('instanzweit')).toBeUndefined();
    expect(wirksameKennung('konto-a')).toBe('konto-a');
    expect(gleicheIdentitaet(alt, neu)).toBe(true);
    expect(gleicheIdentitaet({ id: 4, speicher_kennung: 'instanzweit' }, neu)).toBe(false);
    expect(besitzerPasst(besitzerText(3, 'instanzweit'), 3, 'konto-a')).toBe(true);
    expect(besitzerPasst(besitzerText(3, 'konto-b'), 3, 'konto-a')).toBe(false);
  });
});
