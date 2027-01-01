import { describe, expect, it } from 'vitest';
import type { Person } from '../../api/types';
import { gesichtet, kuerzeFuerPlatte, person } from './personFixture';
import { buildPersonAngaben, buildPersonText } from './zeilenText';

const text = (teil: Partial<Person>, mehr: Partial<Parameters<typeof buildPersonText>[1]> = {}) =>
  buildPersonText(person(12, teil), {
    uhsName: (id) => (id === 1 ? 'Turnhalle' : undefined),
    zeit: (utc) => utc.slice(11, 16).replace(':', ''),
    hasGeschwaerztes: false,
    ...mehr,
  });

describe('buildPersonText', () => {
  it('nennt Name, Nummer, Geschlecht und Alter', () => {
    expect(
      text({ name: 'Muster', vorname: 'Ida', geschlecht: 'weiblich', alter_geschaetzt: 41 }),
    ).toMatchObject({ name: 'Muster, Ida', angaben: 'R-012, w ~41' });
    expect(text({ geschlecht: 'unbekannt', alter_geschaetzt: 30 }).angaben).toBe('R-012, ? ~30');
    expect(text({ geburtsdatum: '1990-03-12' }).angaben).toBe('R-012, 12.03.1990');
  });

  it('nennt ohne Namen „Unbekannt“', () => {
    expect(text({})).toMatchObject({ name: 'Unbekannt', angaben: 'R-012' });
    expect(text({ vorname: 'Ida' }).name).toBe('Ida');
  });

  it('unterscheidet kein Zustand, nicht geladen und geschwärzt', () => {
    expect(text({ zustand: 'Atemnot' })).toMatchObject({
      zustand: 'Atemnot',
      isOhneZustand: false,
    });
    expect(text({})).toMatchObject({ zustand: 'kein Zustand eingetragen', isOhneZustand: true });
    expect(
      buildPersonText(kuerzeFuerPlatte(person(1, { zustand: 'Atemnot' })), {
        uhsName: () => undefined,
        zeit: () => '',
        hasGeschwaerztes: false,
      }).zustand,
    ).toBe('Zustand nicht geladen');
    expect(text({ zustand: '[geschwärzt]', name: '[geschwärzt]' })).toMatchObject({
      name: 'geschwärzt',
      zustand: 'Zustand geschwärzt',
    });
  });

  it('behauptet in einem Einsatz mit Schwärzung nicht, es sei nichts bekannt', () => {
    expect(text({}, { hasGeschwaerztes: true })).toMatchObject({
      name: 'Unbekannt oder geschwärzt',
      zustand: 'Zustand fehlt oder geschwärzt',
      ort: 'Fundort fehlt oder geschwärzt',
    });
    expect(text({ name: 'Muster' }, { hasGeschwaerztes: true }).name).toBe('Muster');
  });

  it.each<[Partial<Person>, string, boolean]>([
    [{ aktuelle_uhs_id: 1 }, 'Turnhalle', false],
    [{ aktuelle_uhs_id: 2 }, 'Hilfsstelle', false],
    [{ antreff_ort: 'Gleis 3' }, 'Fundort Gleis 3', true],
    [{ antreff_lat: 52, antreff_lon: 9 }, 'Fundort auf der Karte', true],
    [{}, 'Fundort fehlt', true],
    [
      { aktuelle_verbleib_art: 'transport', aktuelles_verbleib_ziel: 'Klinikum' },
      'Transport nach Klinikum',
      false,
    ],
    [
      {
        aktuelle_verbleib_art: 'transport',
        aktueller_verbleib_status: 'angemeldet',
        aktuelles_verbleib_ziel: 'Klinikum',
      },
      'Transport nach Klinikum angemeldet',
      false,
    ],
    [
      { versorgung: 'unterwegs', aktuelles_verbleib_ziel: 'Klinikum' },
      'unterwegs nach Klinikum',
      false,
    ],
    [
      { aktuelle_verbleib_art: 'notunterkunft', aktuelles_verbleib_ziel: 'Schule' },
      'Notunterkunft Schule',
      false,
    ],
    [{ aktuelle_verbleib_art: 'entlassung' }, 'entlassen', false],
    [{ status: 'vermisst' }, '', false],
    [{ status: 'vermisst', antreff_ort: 'Markt' }, 'Fundort Markt', false],
  ])('nennt zu %j den Ort „%s“', (teil, ort, isVerbleibOffen) => {
    expect(text(teil)).toMatchObject({ ort, isVerbleibOffen });
  });

  it('sagt, seit wann', () => {
    expect(text(gesichtet('sk1', '18:16')).seit).toBe('gesichtet 1816');
    expect(text({}).seit).toBe('erfasst 1800');
    expect(text({ status: 'vermisst', vermisst_seit: '2026-12-31 14:32:00' }).seit).toBe(
      'seit 1432',
    );
    expect(text({ status: 'vermisst' }).seit).toBe('gemeldet 1800');
  });
});
it('sagt „kontaminiert“ nur, wo es festgestellt ist', () => {
  expect(text({ kontamination: true }).isKontaminiert).toBe(true);
  expect(text({ kontamination: false }).isKontaminiert).toBe(false);
  expect(text({ kontamination: null }).isKontaminiert).toBe(false);
});

describe('buildPersonAngaben', () => {
  const umfeld = { uhsName: () => undefined, zeit: () => '', hasGeschwaerztes: false };
  const angaben = (p: Person, mehr = {}) =>
    Object.fromEntries(
      buildPersonAngaben(p, { ...umfeld, ...mehr }).map(({ name, wert }) => [name, wert]),
    );

  it('nennt leere Angaben „—“ und nie „nicht kontaminiert“, wenn es niemand weiß', () => {
    expect(angaben(person(1))).toEqual({
      Zustand: '—',
      Fundort: '—',
      Verbleib: 'offen',
      Transportziel: '—',
      Anlass: '—',
      Kontamination: '—',
    });
    expect(angaben(person(1, { kontamination: false })).Kontamination).toBe('nicht kontaminiert');
  });

  it('sagt von der Platte „nicht geladen“ und mit Geschwärztem, dass es das sein kann', () => {
    const voll = person(1, { zustand: 'Atemnot', antreff_ort: 'Kai 4' });
    expect(angaben(kuerzeFuerPlatte(voll)).Zustand).toBe('nicht geladen');
    expect(angaben(person(1), { hasGeschwaerztes: true }).Zustand).toBe('leer oder geschwärzt');
  });

  // Adresse, Melder und Notiz liest man nur in der Akte, und dort wird es protokolliert.
  it('nennt Adresse, Melder und Notiz nicht einmal als Feld', () => {
    const p = person(1, {
      adresse: 'Hafenstraße 12',
      melder_name: 'Melderin',
      notiz: 'vertraulich',
    } as Partial<Person>);
    expect(JSON.stringify(buildPersonAngaben(p, umfeld))).not.toMatch(
      /Hafenstraße|Melder|vertraulich/,
    );
  });
});
