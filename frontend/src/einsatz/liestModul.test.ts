import { describe, expect, it } from 'vitest';
import { liestModul, type BenutzerLesekontext } from './schreibrecht';

const person: NonNullable<BenutzerLesekontext> = {
  org_id: 1,
  system_rolle: 'keiner',
  org_rolle: 'keine',
};

describe('liestModul (LLH-2526, Spiegel von EinsatzKontext::liest_modul)', () => {
  const mitglied = {
    org_id: 1,
    meine_rechte: ['module:etb:read', 'module:chat:record'],
  };

  it('ein Mitglied liest nur, was seine Rechte lesen, erfassen oder schreiben', () => {
    expect(liestModul(mitglied, person, 'etb')).toBe(true);
    expect(liestModul(mitglied, person, 'chat')).toBe(true);
    expect(liestModul(mitglied, person, 'personal')).toBe(false);
  });

  it('ohne Mitgliedschaft liest nur die Org-Achse', () => {
    expect(liestModul({ org_id: 1, meine_rechte: [] }, person, 'personal')).toBe(false);
    expect(
      liestModul({ org_id: 1, meine_rechte: [] }, { ...person, system_rolle: 'admin' }, 'personal'),
    ).toBe(true);
  });

  it('ohne meine_rechte (älterer Einsatzkopf) entscheidet der Server', () => {
    expect(liestModul({ org_id: 1 }, person, 'personal')).toBe(true);
  });

  it('die Org-Achse geht vor: Admin oder Führungskraft der Einsatz-Org', () => {
    expect(liestModul(mitglied, { ...person, org_rolle: 'fuehrungskraft' }, 'personal')).toBe(true);
    expect(liestModul(mitglied, { ...person, system_rolle: 'admin' }, 'personal')).toBe(true);
    expect(
      liestModul(mitglied, { ...person, org_id: 2, org_rolle: 'fuehrungskraft' }, 'personal'),
    ).toBe(false);
  });
});
