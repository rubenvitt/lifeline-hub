import { describe, expect, it } from 'vitest';
import type { BenutzerAnzeige } from '../api/types';
import type { LagebildDatensatz } from './lagebildSpeicher';
import { HOECHSTLIEGEZEIT_MS, startEntscheidung } from './lagebildStart';

const A = { id: 7, benutzername: 'a' } as BenutzerAnzeige;
const B = { id: 8, benutzername: 'b' } as BenutzerAnzeige;
const JETZT = 1_000_000_000;
const BUSTER = 'v1';

function satz(teil: Partial<LagebildDatensatz> = {}): LagebildDatensatz {
  return {
    benutzer: A,
    bestaetigtAt: JETZT - 60_000,
    buster: BUSTER,
    client: { timestamp: JETZT, buster: BUSTER, clientState: { queries: [], mutations: [] } },
    ...teil,
  };
}

describe('startEntscheidung (design.md D2)', () => {
  it('stellt bei bestätigter gleicher Identität wieder her', () => {
    expect(startEntscheidung({ art: 'ok', benutzer: A }, satz(), JETZT, BUSTER)).toEqual({
      benutzer: A,
      wiederherstellen: true,
      loeschen: false,
    });
  });

  it('löscht bei anderer Identität, veraltetem Stand oder anderem Buster', () => {
    const erwartet = { benutzer: B, wiederherstellen: false, loeschen: true };
    expect(startEntscheidung({ art: 'ok', benutzer: B }, satz(), JETZT, BUSTER)).toEqual(erwartet);
    expect(
      startEntscheidung(
        { art: 'ok', benutzer: A },
        satz({ bestaetigtAt: JETZT - HOECHSTLIEGEZEIT_MS - 1 }),
        JETZT,
        BUSTER,
      ),
    ).toEqual({ ...erwartet, benutzer: A });
    expect(startEntscheidung({ art: 'ok', benutzer: A }, satz(), JETZT, 'v2')).toEqual({
      ...erwartet,
      benutzer: A,
    });
  });

  it('legt ohne Datensatz nichts wieder her und löscht nichts', () => {
    expect(startEntscheidung({ art: 'ok', benutzer: A }, undefined, JETZT, BUSTER)).toEqual({
      benutzer: A,
      wiederherstellen: false,
      loeschen: false,
    });
  });

  it('löscht bei jeder Server-Ablehnung und bleibt anonym', () => {
    expect(startEntscheidung({ art: 'abgelehnt' }, satz(), JETZT, BUSTER)).toEqual({
      benutzer: null,
      wiederherstellen: false,
      loeschen: true,
    });
  });

  it('nimmt bei Netzfehler die gespeicherte Identität, wenn der Stand gültig ist', () => {
    expect(startEntscheidung({ art: 'netzfehler' }, satz(), JETZT, BUSTER)).toEqual({
      benutzer: A,
      wiederherstellen: true,
      loeschen: false,
    });
  });

  it('bleibt bei Netzfehler ohne gültigen Stand anonym wie bisher', () => {
    expect(startEntscheidung({ art: 'netzfehler' }, undefined, JETZT, BUSTER)).toEqual({
      benutzer: null,
      wiederherstellen: false,
      loeschen: false,
    });
    expect(
      startEntscheidung(
        { art: 'netzfehler' },
        satz({ bestaetigtAt: JETZT - HOECHSTLIEGEZEIT_MS - 1 }),
        JETZT,
        BUSTER,
      ),
    ).toEqual({ benutzer: null, wiederherstellen: false, loeschen: true });
    expect(startEntscheidung({ art: 'netzfehler' }, satz(), JETZT, 'v2')).toEqual({
      benutzer: null,
      wiederherstellen: false,
      loeschen: true,
    });
  });

  it('zählt genau 24 h noch als gültig, eine Millisekunde mehr nicht', () => {
    expect(HOECHSTLIEGEZEIT_MS).toBe(24 * 60 * 60 * 1000);
    const grenze = satz({ bestaetigtAt: JETZT - HOECHSTLIEGEZEIT_MS });
    expect(startEntscheidung({ art: 'netzfehler' }, grenze, JETZT, BUSTER).wiederherstellen).toBe(
      true,
    );
    expect(
      startEntscheidung({ art: 'netzfehler' }, grenze, JETZT + 1, BUSTER).wiederherstellen,
    ).toBe(false);
  });

  it('misst die Frist an der Bestätigung, nicht am Speicherzeitpunkt', () => {
    // Frisch gespeichert, aber seit 25 h ohne Server-Antwort: verwerfen.
    const alt = satz({ bestaetigtAt: JETZT - 25 * 60 * 60 * 1000 });
    alt.client.timestamp = JETZT;
    expect(startEntscheidung({ art: 'netzfehler' }, alt, JETZT, BUSTER).wiederherstellen).toBe(
      false,
    );
  });
});

describe('startEntscheidung an die Instanz gebunden (LLH-2205)', () => {
  const EIGEN = 'a'.repeat(32);
  const FREMD = 'f'.repeat(32);
  const aHier = { ...A, speicher_kennung: EIGEN };

  it('verwirft den Stand derselben ID von einer anderen Instanz', () => {
    expect(
      startEntscheidung(
        { art: 'ok', benutzer: aHier },
        satz({ benutzer: { ...A, speicher_kennung: FREMD } }),
        JETZT,
        BUSTER,
      ),
    ).toEqual({ benutzer: aHier, wiederherstellen: false, loeschen: true });
  });

  it('ein Kopf ohne Kennung gilt einmalig als eigener', () => {
    expect(startEntscheidung({ art: 'ok', benutzer: aHier }, satz(), JETZT, BUSTER)).toEqual({
      benutzer: aHier,
      wiederherstellen: true,
      loeschen: false,
    });
  });

  it('ohne Server bleibt ein Kopf ohne Kennung die Offline-Identität', () => {
    expect(startEntscheidung({ art: 'netzfehler' }, satz(), JETZT, BUSTER)).toEqual({
      benutzer: A,
      wiederherstellen: true,
      loeschen: false,
    });
  });
});

describe('startEntscheidung für ein gekoppeltes Gerät (LLH-2493, ADR-0165)', () => {
  const ENDE = '2026-12-07T10:00:00Z';
  const ENDE_MS = Date.parse(ENDE);
  const G = {
    id: 9,
    benutzername: 'geraet-3',
    geraet: {
      kopplung_id: 3,
      einsatz_id: 5,
      ansicht: 'uhs-tablet',
      bezeichnung: 'Tablet 1',
      laeuft_ab_at: ENDE,
      stelle_id: 2,
      uhs_id: 2,
    },
  } as unknown as BenutzerAnzeige;
  const geraetSatz = () => satz({ benutzer: G });

  it('stellt ohne Netz wieder her, solange die Kopplung läuft', () => {
    expect(
      startEntscheidung({ art: 'netzfehler' }, geraetSatz(), JETZT, BUSTER, ENDE_MS - 1),
    ).toEqual({ benutzer: G, wiederherstellen: true, loeschen: false });
  });

  it('löscht ohne Netz, sobald die Kopplung abgelaufen ist', () => {
    expect(startEntscheidung({ art: 'netzfehler' }, geraetSatz(), JETZT, BUSTER, ENDE_MS)).toEqual({
      benutzer: null,
      wiederherstellen: false,
      loeschen: true,
    });
  });

  it('verwirft auch mit Server den Stand einer abgelaufenen Kopplung', () => {
    expect(
      startEntscheidung({ art: 'ok', benutzer: G }, geraetSatz(), JETZT, BUSTER, ENDE_MS + 1),
    ).toEqual({ benutzer: G, wiederherstellen: false, loeschen: true });
  });
});
