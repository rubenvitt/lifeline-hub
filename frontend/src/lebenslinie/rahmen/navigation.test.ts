import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it } from 'vitest';
import { einsatzKeys } from '../../api/queryKeys';
import { saveKategorieModul } from '../../einsatz/kategorieModul';
import { modulRegistry } from '../../einsatz/modulRegistry';
import { freigabenFixture } from '../../test/fixtures';
import { bereichVon, buildBereiche, currentPunkt, kurzeZahl, isNeueSeite } from './navigation';

const build = (mehr: Partial<Parameters<typeof buildBereiche>[0]> = {}) =>
  buildBereiche({
    einsatzId: 7,
    benutzerId: 1,
    freigaben: freigabenFixture(),
    zaehler: {},
    vorrat: null,
    ...mehr,
  });
const punkt = (bereiche: ReturnType<typeof build>, key: string) =>
  bereiche.flatMap((b) => b.punkte).find((p) => p.key === key);

beforeEach(() => localStorage.clear());

describe('Bereiche und Module', () => {
  it('fünf Bereiche, Einstellungen gehören zur Führung', () => {
    expect(build().map((b) => b.text)).toEqual([
      'Führung',
      'Kräfte',
      'Betroffene',
      'Lage',
      'Kommunikation',
    ]);
    expect(bereichVon('einstellungen')).toBe('fuehrung');
    expect(bereichVon('lage')).toBe('lage');
    expect(punkt(build(), 'einsatz-einstellungen')).toBeUndefined();
  });

  it('eine Zahl steht nur, wenn etwas zu tun ist, Bestandszahlen fehlen', () => {
    const zahl = (wert: number) => ({ wert, beschreibung: `${wert} offen` });
    const bereiche = build({
      zaehler: { auftraege: zahl(3), etb: zahl(167), personen: zahl(12), meldungen: zahl(0) },
    });
    expect(punkt(bereiche, 'auftraege')?.zahl).toEqual(zahl(3));
    for (const key of ['etb', 'personen', 'meldungen'])
      expect(punkt(bereiche, key)?.zahl).toBeUndefined();
    // Noch nicht geladen: „—“ statt einer falschen Null.
    expect(punkt(bereiche, 'chat')?.zahl).toBeNull();
    expect([kurzeZahl(99), kurzeZahl(100)]).toEqual(['99', '99+']);
  });

  it('gesperrt nennt den Grund, ausgeblendet fehlt, ohne Freigaben bleibt alles stehen', () => {
    const bereiche = build({
      freigaben: freigabenFixture({
        tiere: { zugriff: false },
        schaeden: { sichtbar: false, zugriff: false },
      }),
    });
    expect(punkt(bereiche, 'tiere')?.gesperrt).toBe('Keine Berechtigung');
    expect(punkt(bereiche, 'schaeden')).toBeUndefined();
    expect(punkt(build({ freigaben: undefined }), 'schaeden')).toBeDefined();
    expect(punkt(build({ freigaben: undefined }), 'meldungen')?.zahl).toBeNull();
  });

  it('ein Bereich führt in das zuletzt benutzte Modul, ohne freies Modul nirgendwohin', () => {
    expect(build()[1].pfad).toBe('/einsaetze/7/kraefteuebersicht');
    saveKategorieModul(
      1,
      7,
      modulRegistry.find((m) => m.key === 'material')!,
    );
    expect(build()[1].pfad).toBe('/einsaetze/7/material');
    const zu = Object.fromEntries(
      modulRegistry.filter((m) => m.kategorie === 'lage').map((m) => [m.key, { zugriff: false }]),
    );
    expect(build({ freigaben: freigabenFixture(zu) })[3].pfad).toBeNull();
  });

  it('solange die Rechte laden, ist kein Bereich gesperrt', () => {
    const laedt = () => build({ freigaben: undefined }).map((b) => b.pfad);
    expect(laedt()).not.toContain(null);
    expect(laedt()[1]).toBe('/einsaetze/7/kraefteuebersicht');
    saveKategorieModul(
      1,
      7,
      modulRegistry.find((m) => m.key === 'material')!,
    );
    expect(laedt()[1]).toBe('/einsaetze/7/material');
  });

  it('ohne Netz sagt ein Modul, dass es nichts vorzuzeigen hat', () => {
    const vorrat = new QueryClient();
    vorrat.setQueryData(einsatzKeys.auftraege(7), []);
    const bereiche = build({ vorrat });
    expect(punkt(bereiche, 'auftraege')?.isNichtGeladen).toBe(false);
    expect(punkt(bereiche, 'material')?.isNichtGeladen).toBe(true);
    expect(punkt(build(), 'material')?.isNichtGeladen).toBe(false);
  });
});

describe('„Einheiten“ neben „Kräfte“', () => {
  const einheiten = { key: 'einheiten', label: 'Einheiten' };

  it('fehlt, denn beide führen auf dieselbe Seite; „Kräfte“ ist dort das Modul, auf dem man steht', () => {
    for (const freigaben of [freigabenFixture(), undefined]) {
      const bereiche = build({ freigaben });
      expect(punkt(bereiche, 'einheiten')).toBeUndefined();
      expect(currentPunkt(bereiche, einheiten)).toEqual({
        key: 'kraefteuebersicht',
        text: 'Kräfte',
      });
    }
  });

  // `{ sichtbar: false, zugriff: true }` meldet der Server für ein ausgeblendetes oder nicht
  // lesbares „Kräfte“, wenn „Einheiten“ offen ist (LLH-2689): „Einheiten“ führt dann auf die Tafel.
  it.each([
    { zugriff: false },
    { sichtbar: false, zugriff: false },
    { sichtbar: false, zugriff: true },
  ])('bleibt, wo „Kräfte“ nicht offen steht: %o', (kraefteuebersicht) => {
    const bereiche = build({ freigaben: freigabenFixture({ kraefteuebersicht }) });
    expect(punkt(bereiche, 'einheiten')).toMatchObject({
      text: 'Einheiten',
      pfad: '/einsaetze/7/einheiten',
      gesperrt: undefined,
    });
    expect(currentPunkt(bereiche, einheiten)).toEqual({ key: 'einheiten', text: 'Einheiten' });
    // Auf der Tafel steht man dann bei „Einheiten“, wo „Kräfte“ fehlt.
    expect(currentPunkt(bereiche, { key: 'kraefteuebersicht', label: 'Kräfte' })).toEqual(
      kraefteuebersicht.sichtbar === false
        ? { key: 'einheiten', text: 'Einheiten' }
        : { key: 'kraefteuebersicht', text: 'Kräfte' },
    );
  });

  it('jedes andere Modul bleibt es selbst', () => {
    expect(currentPunkt(build(), { key: 'material', label: 'Material' })).toEqual({
      key: 'material',
      text: 'Material',
    });
    expect(currentPunkt(build(), null)).toBeNull();
  });
});

describe('isNeueSeite', () => {
  it.each([
    ['/einsaetze/7/kraefteuebersicht', '', true],
    ['/einsaetze/7/einheiten/6', '', true],
    ['/einsaetze/7/kraefteuebersicht', '?ansicht=personen', false],
    ['/einsaetze/7/einheiten/6', '?reiter=material', true],
    ['/einsaetze/7/etb', '?typ=meldung', true],
    ['/einsaetze/7/etb/druck', '', false],
    ['/einsaetze/7/material', '', false],
    ['/einsaetze/7/auftraege', '?reiter=befehle', true],
    ['/einsaetze/7/auftraege/befehle/4', '', false],
    ['/einsaetze/7/auftraege/4/druck', '', false],
    ['/einsaetze/7/personen', '', true],
    ['/einsaetze/7/personen', '?ansicht=raster&filter=alle', true],
    ['/einsaetze/7/personen', '?filter=vermisst', true],
    ['/einsaetze/7/personen', '?ansicht=karte', false],
    ['/einsaetze/7/personen', '?ansicht=anmeldung', false],
    ['/einsaetze/7/personen/aufnahme', '', false],
    ['/einsaetze/7/personen/4', '', false],
    ['/einsaetze/7/personen/druck', '', false],
    ['/einsaetze', '', false],
  ])('%s%s: %s', (pathname, search, isNeu) => {
    expect(isNeueSeite({ pathname, search })).toBe(isNeu);
  });
});
