import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { ApiError } from '../api/client';
import { listeAbschnitte } from '../api/einsatzabschnitte';
import { listeEinheiten } from '../api/einheiten';
import { listeEinsatzFahrzeuge, listEntlasseneFahrzeuge } from '../api/einsatzFahrzeuge';
import { listEinsatzMaterial, listEntlassenesMaterial } from '../api/einsatzMaterial';
import { listeEinsatzPersonal, listEntlassenesPersonal } from '../api/einsatzPersonal';
import { ladeFuehrungsstelle, ladeMitglieder } from '../api/einsaetze';
import type {
  Einheit,
  EinsatzFahrzeug,
  EinsatzMaterial,
  EinsatzPersonal,
  Einsatzabschnitt,
  MitgliedAnzeige,
} from '../api/types';
import { baueKraeftebild, rendereMeldebildMarkdown } from '../kraefte/kraeftebild';
import {
  buildFuehrungsorganisation,
  renderFuehrungsorganisationMarkdown,
} from '../pages/einsatzabschnitte/fuehrungsorganisation';
import { freigabenFixture } from '../test/fixtures';
import { EIGENE_LAGE_QUELLE } from './eigeneLageUebernahme';
import { rechteFuer } from '../test/rechte';

vi.mock('../api/einsatzabschnitte', () => ({ listeAbschnitte: vi.fn() }));
vi.mock('../api/einheiten', () => ({ listeEinheiten: vi.fn() }));
vi.mock('../api/einsatzPersonal', () => ({
  listeEinsatzPersonal: vi.fn(),
  listEntlassenesPersonal: vi.fn(),
}));
vi.mock('../api/einsatzFahrzeuge', () => ({
  listeEinsatzFahrzeuge: vi.fn(),
  listEntlasseneFahrzeuge: vi.fn(),
}));
vi.mock('../api/einsatzMaterial', () => ({
  listEinsatzMaterial: vi.fn(),
  listEntlassenesMaterial: vi.fn(),
}));
vi.mock('../api/einsaetze', () => ({ ladeFuehrungsstelle: vi.fn(), ladeMitglieder: vi.fn() }));

const ABSCHNITTE = [
  {
    id: 1,
    einsatz_id: 1,
    ueber_abschnitt_id: null,
    name: 'EA Nord',
    sortier: 1,
    sprechgruppen: [],
  },
] as unknown as Einsatzabschnitt[];
const EINHEITEN = [
  {
    id: 10,
    einsatz_id: 1,
    abschnitt_id: 1,
    ueber_einheit_id: null,
    name: '1. Gruppe',
    typ_label: 'Gruppe',
    sortier: 1,
    sprechgruppen: [],
    personal_mitglieder: [],
    fahrzeug_mitglieder: [],
    material_mitglieder: [],
    ist: { fuehrer: 1, unterfuehrer: 0, mannschaft: 1 },
    ist_kumuliert: { fuehrer: 1, unterfuehrer: 0, mannschaft: 1 },
    status: { quelle: 'ohne', verteilung: [] },
  },
] as unknown as Einheit[];
const PERSONAL = [
  {
    id: 1,
    einsatz_id: 1,
    einheit_id: 10,
    name: 'Erika Muster',
    staerke_position: 'fuehrer',
    status_kategorie: 'gebunden',
  },
  {
    id: 2,
    einsatz_id: 1,
    einheit_id: 10,
    name: 'Max Muster',
    staerke_position: 'mannschaft',
    status_kategorie: 'gebunden',
  },
] as unknown as EinsatzPersonal[];
const FAHRZEUGE = [
  {
    id: 5,
    einsatz_id: 1,
    einheit_id: 10,
    funkrufname: 'Florian 1',
    fahrzeugtyp: 'LF',
    status_kategorie: 'verfuegbar',
    status_label: '2',
  },
] as unknown as EinsatzFahrzeug[];
/** Die Führungsfunktionen kommen aus den Mitgliedern (i6k6mzed, D7). */
const MITGLIEDER = [
  {
    benutzer_id: 3,
    anzeigename: 'Lea Leitung',
    benutzername: 'lea',
    einsatz_rolle: 'einsatzleitung',
    rechte: rechteFuer('einsatzleitung'),
    zugewiesen_at: '2026-10-01 10:00:00',
    fuehrungsfunktion: 'el',
  },
  {
    benutzer_id: 4,
    anzeigename: 'Bert Personal',
    benutzername: 'bert',
    einsatz_rolle: 'fuehrungspersonal',
    rechte: rechteFuer('fuehrungspersonal'),
    zugewiesen_at: '2026-10-01 10:00:00',
    fuehrungsfunktion: 's1',
  },
] as MitgliedAnzeige[];

const STAND = 'STAND';
const dtg = () => STAND;

function erzeuge(freigaben = freigabenFixture()) {
  return EIGENE_LAGE_QUELLE.erzeuge({ qc: new QueryClient(), einsatzId: 1, freigaben, dtg });
}

beforeEach(() => {
  vi.mocked(listeAbschnitte).mockReset().mockResolvedValue(ABSCHNITTE);
  vi.mocked(listeEinheiten).mockReset().mockResolvedValue(EINHEITEN);
  vi.mocked(listeEinsatzPersonal).mockReset().mockResolvedValue(PERSONAL);
  vi.mocked(listEntlassenesPersonal).mockReset().mockResolvedValue([]);
  vi.mocked(listeEinsatzFahrzeuge).mockReset().mockResolvedValue(FAHRZEUGE);
  vi.mocked(listEntlasseneFahrzeuge).mockReset().mockResolvedValue([]);
  vi.mocked(listEinsatzMaterial).mockReset().mockResolvedValue([]);
  vi.mocked(listEntlassenesMaterial).mockReset().mockResolvedValue([]);
  vi.mocked(ladeMitglieder).mockReset().mockResolvedValue(MITGLIEDER);
  vi.mocked(ladeFuehrungsstelle)
    .mockReset()
    .mockResolvedValue({ art: 'mobil', sprechgruppen: [], verbindungen: [], fahrzeug_ids: [] });
});

const MELDEBILD = () =>
  rendereMeldebildMarkdown(baueKraeftebild(ABSCHNITTE, EINHEITEN, PERSONAL, FAHRZEUGE, []), STAND, {
    personal: [],
    fahrzeuge: [],
    material: [],
    dtg,
  });
const ORG = (
  opts: Partial<Parameters<typeof renderFuehrungsorganisationMarkdown>[1]> = {},
  einheiten: Einheit[] | null = EINHEITEN,
) =>
  renderFuehrungsorganisationMarkdown(buildFuehrungsorganisation(ABSCHNITTE, einheiten), {
    stand: STAND,
    fuehrungsfunktionen: [
      { funktion: 'el', kuerzel: 'EL', namen: 'Lea Leitung' },
      { funktion: 's1', kuerzel: 'S1', namen: 'Bert Personal' },
    ],
    einheitenZustand: 'daten',
    einsatzleiter: { art: 'nicht-erfasst' },
    dtg,
    ...opts,
  });

describe('Eigene Lage aus Meldebild und Führungsorganisation (LFH-870)', () => {
  it('setzt beide Teile wörtlich wie die Einzelübernahme zusammen, Meldebild zuerst', async () => {
    const text = await erzeuge();
    expect(text).toBe(`${MELDEBILD()}\n${ORG()}`);
    // Freigegeben „mit Namen“ (Checkpoint LFH-870): die Kräftegliederung führt das Personal.
    expect(text).toContain('Erika Muster');
    expect(text).toContain('**Stand:** STAND');
  });

  it('führt Entlassene als Block „Entlassen“ unter dem Meldebild (LLH-1079)', async () => {
    const weg = [
      {
        id: 3,
        einsatz_id: 1,
        einheit_id: null,
        name: 'Bert Weg',
        funktion: 'Sanitäter',
        staerke_position: 'mannschaft',
        status_kategorie: 'verfuegbar',
        beendet_at: '2026-10-13 10:00:00',
        beendet_als: 'entlassen',
      },
    ] as unknown as EinsatzPersonal[];
    vi.mocked(listEntlassenesPersonal).mockResolvedValue(weg);
    const text = await erzeuge();
    expect(text).toContain('## Entlassen\n\n- Person Bert Weg (Sanitäter) — STAND\n');
    expect(text.indexOf('## Entlassen')).toBeLessThan(text.indexOf('# Führungsorganisation'));
  });

  it('sagt „nicht geladen“, wenn die Entlassenen scheitern, und lässt das Meldebild stehen', async () => {
    vi.mocked(listEntlassenesPersonal).mockRejectedValue(new Error('500'));
    const text = await erzeuge();
    expect(text).toContain('Erika Muster');
    expect(text).toContain('## Entlassen\n\n- Person — nicht geladen\n');
  });

  it('führt entlassene Fahrzeuge und herausgenommenes Material mit Zeitpunkt, stornierte nicht (LLH-1235)', async () => {
    const zeit = (iso: string) => `DTG ${iso.slice(11, 16)}`;
    vi.mocked(listEntlasseneFahrzeuge).mockResolvedValue([
      {
        id: 6,
        einsatz_id: 1,
        einheit_id: null,
        funkrufname: 'Florian 2',
        fahrzeugtyp: 'RTW',
        status_kategorie: 'verfuegbar',
        beendet_at: '2026-10-13 11:00:00',
        beendet_als: 'entlassen',
      },
      {
        id: 7,
        einsatz_id: 1,
        einheit_id: null,
        funkrufname: 'Florian 3',
        fahrzeugtyp: 'KTW',
        status_kategorie: 'verfuegbar',
        beendet_at: '2026-10-13 11:05:00',
        beendet_als: 'storniert',
      },
    ] as unknown as EinsatzFahrzeug[]);
    vi.mocked(listEntlassenesMaterial).mockResolvedValue([
      {
        id: 8,
        einsatz_id: 1,
        bezeichnung: 'Trage',
        menge: 2,
        beendet_at: '2026-10-13 12:00:00',
        beendet_als: 'entlassen',
      },
    ] as unknown as EinsatzMaterial[]);
    const text = await EIGENE_LAGE_QUELLE.erzeuge({
      qc: new QueryClient(),
      einsatzId: 1,
      freigaben: freigabenFixture(),
      dtg: zeit,
    });
    expect(text).toContain('## Entlassen\n\n- Fahrzeug Florian 2 (RTW) — DTG 11:00\n');
    expect(text).toContain('## Aus dem Einsatz genommen\n\n- Material Trage ×2 — DTG 12:00\n');
    expect(text).not.toContain('Florian 3');
    expect(text.indexOf('## Aus dem Einsatz genommen')).toBeLessThan(
      text.indexOf('# Führungsorganisation'),
    );
  });

  it('sagt „nicht geladen“, wenn Fahrzeug- und Materialnachweis scheitern (LLH-1235)', async () => {
    vi.mocked(listEntlasseneFahrzeuge).mockRejectedValue(new Error('500'));
    vi.mocked(listEntlassenesMaterial).mockRejectedValue(new Error('500'));
    const text = await erzeuge();
    expect(text).toContain('## Entlassen\n\n- Fahrzeug — nicht geladen\n');
    expect(text).toContain('## Aus dem Einsatz genommen\n\n— nicht geladen\n');
  });

  it('führt ein Kräftemeldebild ohne Personal-Freigabe als „—“ mit Grund, nie als 0', async () => {
    const text = await erzeuge(freigabenFixture({ personal: { zugriff: false } }));
    expect(listeEinsatzPersonal).not.toHaveBeenCalled();
    expect(listEntlassenesPersonal).not.toHaveBeenCalled();
    expect(text).toBe(`# Kräfteübersicht\n\n— nicht freigegeben (Personal)\n\n${ORG()}`);
  });

  it('nennt eine Liste, die beim Klick scheitert, mit ihrem Grund', async () => {
    vi.mocked(listEinsatzMaterial).mockRejectedValue(new Error('500'));
    vi.mocked(listeEinsatzFahrzeuge).mockRejectedValue(new ApiError(403, 'verboten'));
    const text = await erzeuge();
    expect(
      text.startsWith(
        '# Kräfteübersicht\n\n— nicht freigegeben (Fahrzeuge); nicht geladen (Material)\n',
      ),
    ).toBe(true);
  });

  it('macht beide Teile zu „—“, wenn die Abschnitte nicht laden', async () => {
    vi.mocked(listeAbschnitte).mockRejectedValue(new Error('500'));
    const text = await erzeuge();
    expect(text).toBe(
      '# Kräfteübersicht\n\n— nicht geladen (Abschnitte)\n\n' +
        '# Führungsorganisation\n\n— nicht geladen (Abschnitte)\n',
    );
  });

  it('nennt den Einsatzleiter der Führungsstelle (LFH-1199)', async () => {
    vi.mocked(ladeFuehrungsstelle).mockResolvedValue({
      art: 'mobil',
      sprechgruppen: [],
      verbindungen: [],
      fahrzeug_ids: [],
      einsatzleiter: {
        art: 'personal',
        name: 'Anna Schulz',
        personal_id: 3,
        personal_noch_disponiert: true,
        seit: '2026-10-11 12:30:00',
      },
    });
    const text = await erzeuge();
    expect(text).toContain('## Einsatzleitung\n\n- Einsatzleiter: Anna Schulz (seit STAND)\n');
    expect(text).not.toContain('Leitung nicht erfasst');
  });

  it('nennt eine Führungsstelle, die nicht lädt, mit Grund statt „nicht erfasst“', async () => {
    vi.mocked(ladeFuehrungsstelle).mockRejectedValue(new Error('500'));
    const text = await erzeuge();
    expect(text).toContain('- Einsatzleiter: nicht geladen\n');
    expect(text).not.toContain('Leitung nicht erfasst');
  });

  // Design D7 (i6k6mzed): die Zeile heißt „Führungsfunktionen“ und kommt aus den Mitgliedern.
  it('nennt die Führungsfunktionen aus den Mitgliedern', async () => {
    const text = await erzeuge(freigabenFixture());
    expect(text).toBe(`${MELDEBILD()}\n${ORG()}`);
    expect(text).toContain('- Führungsfunktionen: EL Lea Leitung · S1 Bert Personal\n');
    expect(text).not.toContain('Stab:');
  });

  it('nennt nicht geladene Mitglieder mit Grund', async () => {
    vi.mocked(ladeMitglieder).mockRejectedValue(new Error('500'));
    const text = await erzeuge();
    expect(text).toContain('- Führungsfunktionen: Mitglieder nicht geladen\n');
  });

  it('nennt die erfasste Führungsstelle wie die Einzelübernahme; gescheitert bleibt sie weg (LFH-1181)', async () => {
    vi.mocked(ladeFuehrungsstelle).mockResolvedValue({
      art: 'mobil',
      bezeichnung: 'ELW 2 Musterstadt',
      rufname: 'Florian 10/1',
      sprechgruppen: [],
      verbindungen: [],
      fahrzeug_ids: [],
    });
    const text = await erzeuge();
    expect(text).toBe(
      `${MELDEBILD()}\n${ORG({ fuehrungsstelle: { bezeichnung: 'ELW 2 Musterstadt', rufname: 'Florian 10/1' } })}`,
    );
    expect(text).toContain('- Führungsstelle ELW 2 Musterstadt · Rufname Florian 10/1\n');

    // Gescheitert: keine Zeile der Führungsstelle, die Leitung nennt den Grund (LFH-1199).
    vi.mocked(ladeFuehrungsstelle).mockRejectedValue(new Error('500'));
    expect(await erzeuge()).toBe(
      `${MELDEBILD()}\n${ORG({ einsatzleiter: { art: 'zustand', grund: 'nicht geladen' } })}`,
    );
  });

  it('überlässt fehlende Einheiten dem Renderer der Führungsorganisation', async () => {
    const text = await erzeuge(freigabenFixture({ einheiten: { zugriff: false } }));
    expect(listeEinheiten).not.toHaveBeenCalled();
    expect(text).toContain(ORG({ einheitenZustand: 'gesperrt' }, null));
    expect(text).toContain('— nicht freigegeben (Einheiten)');
  });

  describe('verfuegbar', () => {
    it('ist frei, sobald ein Teil frei ist', () => {
      expect(
        EIGENE_LAGE_QUELLE.verfuegbar(freigabenFixture({ personal: { zugriff: false } })),
      ).toEqual({ frei: true });
    });

    it('nennt die fehlenden Freigaben, wenn kein Teil frei ist', () => {
      expect(
        EIGENE_LAGE_QUELLE.verfuegbar(
          freigabenFixture({
            einsatzabschnitte: { zugriff: false },
            material: { sichtbar: false },
          }),
        ),
      ).toEqual({
        frei: false,
        grund:
          'Kräfteübersicht nicht freigegeben (Abschnitte, Material), ' +
          'Führungsorganisation nicht freigegeben (Abschnitte)',
      });
    });
  });
});
