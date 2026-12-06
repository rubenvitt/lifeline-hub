import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { abschnitt, daten, einheit, fs, quellen, sg } from '../test/fernmeldenetz';
import { baueFernmeldenetz } from './fernmeldeskizze';
import type { SkizzenAktionen } from './skizzenAktionen';
import { entferneSprechgruppeFolge, entfernenLage, entfernenSatz } from './sprechgruppeEntfernen';
import type { TeilnehmerAngabe } from './sprechgruppenplan';

const DMO505 = sg(5, 'DMO', '505', true);
const ALLE_RECHTE = {
  einsatzabschnitte: true,
  einheiten: true,
  verwaltung: true,
  fernmeldewesen: true,
};
const VOLLSTAENDIG: TeilnehmerAngabe = { art: 'vollstaendig', teilnehmer: [] };

function netz(rechte = ALLE_RECHTE) {
  return baueFernmeldenetz(
    quellen({
      sprechgruppen: daten([DMO505]),
      fuehrungsstelle: fs(),
      abschnitte: daten([abschnitt(1, { name: 'Abschnitt Nord', sprechgruppen: [DMO505] })]),
      einheiten: daten([einheit(10, { name: '2. Zug', sprechgruppen: [DMO505] })]),
      rechte,
    }),
  );
}

describe('entfernenSatz', () => {
  it('nennt Zahl und Namen der Stellen', () => {
    expect(entfernenSatz('DMO 505', ['Abschnitt Nord', '2. Zug'])).toBe(
      'DMO 505 ist 2 Stellen zugeordnet: Abschnitt Nord, 2. Zug. Die Zuordnungen werden gelöst.',
    );
  });

  it('sagt bei einer Stelle „1 Stelle“', () => {
    expect(entfernenSatz('DMO 505', ['2. Zug'])).toBe(
      'DMO 505 ist 1 Stelle zugeordnet: 2. Zug. Die Zuordnungen werden gelöst.',
    );
  });
});

describe('entfernenLage', () => {
  it('nennt Zeichen und Teilnehmer, ohne Sperre bei vollständiger Angabe und Schreibrecht', () => {
    const lage = entfernenLage(netz(), 5, VOLLSTAENDIG)!;
    expect(lage.zeichen).toBe('DMO 505');
    expect(lage.teilnehmer.map((s) => s.bezeichnung)).toEqual(['Abschnitt Nord', '2. Zug']);
    expect(lage.gesperrt).toBeNull();
  });

  it('sperrt bei unvollständiger Teilnehmerliste mit dem fehlenden Teil', () => {
    const lage = entfernenLage(netz(), 5, {
      art: 'unvollstaendig',
      teilnehmer: [],
      fehlend: [{ quelle: 'einheiten', name: 'Einheiten', zustand: 'gesperrt' }],
    })!;
    expect(lage.gesperrt).toMatch(/^Teilnehmer nicht vollständig bekannt: Einheiten/);
  });

  it('sperrt, wenn ein Teilnehmer nicht schreibbar ist, und nennt seine Bezeichnung', () => {
    const lage = entfernenLage(netz({ ...ALLE_RECHTE, einheiten: false }), 5, VOLLSTAENDIG)!;
    expect(lage.gesperrt).toContain('2. Zug');
    expect(lage.gesperrt).toContain('kein Schreibrecht');
  });

  it('nennt für „2. Zug“ den Grund „Einheiten: kein Schreibrecht“', () => {
    const lage = entfernenLage(netz({ ...ALLE_RECHTE, einheiten: false }), 5, VOLLSTAENDIG)!;
    expect(lage.gesperrt).toBe('2. Zug: Einheiten: kein Schreibrecht');
  });

  it('ohne Schreibweg zählt das Recht an der Stelle nicht: der Grund ist der fehlende Weg', () => {
    const n = netz({ ...ALLE_RECHTE, einheiten: false });
    expect(entfernenLage(n, 5, VOLLSTAENDIG, false)!.gesperrt).toBeNull();
    // Die Vollständigkeit der Teilnehmer zählt weiter.
    const lage = entfernenLage(
      n,
      5,
      { art: 'unvollstaendig', teilnehmer: [], fehlend: [] },
      false,
    )!;
    expect(lage.gesperrt).toMatch(/^Teilnehmer nicht vollständig bekannt/);
  });

  it('gibt null, wenn das Netz die Sprechgruppe nicht kennt', () => {
    expect(entfernenLage(netz(), 99, VOLLSTAENDIG)).toBeNull();
  });
});

describe('entferneSprechgruppeFolge', () => {
  const mocks = () => ({
    loese: vi.fn<SkizzenAktionen['loese']>(async () => {}),
    entferne: vi.fn<SkizzenAktionen['entferneSprechgruppe']>(async () => {}),
  });

  it('löst alle Teilnehmer, entfernt dann einmal', async () => {
    const m = mocks();
    const r = await entferneSprechgruppeFolge({
      teilnehmer: ['ab-1', 'eh-10'],
      sprechgruppeId: 5,
      ...m,
    });
    expect(r).toEqual({ geloest: ['ab-1', 'eh-10'], fehler: null });
    expect(m.loese.mock.calls).toEqual([
      ['ab-1', 5],
      ['eh-10', 5],
    ]);
    expect(m.entferne).toHaveBeenCalledTimes(1);
    expect(m.entferne).toHaveBeenCalledWith(5);
  });

  it('hält bei der ersten Ablehnung und entfernt nicht', async () => {
    const m = mocks();
    const ablehnung = new ApiError(403, 'kein Schreibrecht');
    m.loese.mockResolvedValueOnce().mockRejectedValueOnce(ablehnung);
    const r = await entferneSprechgruppeFolge({
      teilnehmer: ['ab-1', 'eh-10'],
      sprechgruppeId: 5,
      ...m,
    });
    expect(r).toEqual({ geloest: ['ab-1'], fehler: ablehnung });
    expect(m.entferne).not.toHaveBeenCalled();
  });

  it('meldet den 409 des Entfernens, wenn zwischenzeitlich neu zugeordnet wurde', async () => {
    const m = mocks();
    const konflikt = new ApiError(409, 'Die Sprechgruppe ist noch Stellen zugeordnet.');
    m.entferne.mockRejectedValue(konflikt);
    const r = await entferneSprechgruppeFolge({ teilnehmer: ['ab-1'], sprechgruppeId: 5, ...m });
    expect(r).toEqual({ geloest: ['ab-1'], fehler: konflikt });
  });

  it('entfernt ohne Teilnehmer sofort', async () => {
    const m = mocks();
    const r = await entferneSprechgruppeFolge({ teilnehmer: [], sprechgruppeId: 5, ...m });
    expect(r.fehler).toBeNull();
    expect(m.loese).not.toHaveBeenCalled();
    expect(m.entferne).toHaveBeenCalledTimes(1);
  });
});
