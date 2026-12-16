import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ApiError, apiSend } from '../api/client';
import {
  entferneKomponente,
  entferneSkizzenLage,
  legeSkizzenVerbindungAn,
  loeseSprechgruppe,
  ordneSprechgruppeZu,
  setzeSchriftfeld,
  setzeSkizzenLage,
  verwerfeSkizzenLage,
} from '../api/fernmeldeskizze';
import { listeAbschnitte, patcheAbschnitt } from '../api/einsatzabschnitte';
import { patcheEinheit } from '../api/einheiten';
import { patcheFuehrungsstelle } from '../api/einsaetze';
import {
  aendereVerbindung,
  entferneKommunikationsStelle,
  entferneVerbindung,
  legeKommunikationsStelleEinzelnAn,
  legeVerbindungAn,
} from '../api/kommunikationsplan';
import type {
  BenutzerAnzeige,
  EinsatzAnzeige,
  Fernmeldeskizze,
  Fuehrungsstelle,
  KommunikationsStelle,
  SkizzenVerbindung,
} from '../api/types';
import { freigabenFixture } from '../test/fixtures';
import { skizzenRechte, useSkizzenAktionen } from './useSkizzenAktionen';
import { HandlungVerfallen } from './skizzenAktionen';
import { VERWORFEN } from '../components/useFeldKonflikt';
import { rechteFuer } from '../test/rechte';

vi.mock('../api/fernmeldeskizze', () => ({
  ladeFernmeldeskizze: vi.fn(),
  setzeSkizzenLage: vi.fn(),
  verwerfeSkizzenLage: vi.fn(),
  entferneSkizzenLage: vi.fn(),
  setzeSchriftfeld: vi.fn(),
  legeKomponenteAn: vi.fn(),
  aendereKomponente: vi.fn(),
  entferneKomponente: vi.fn(),
  legeSkizzenVerbindungAn: vi.fn(),
  aendereSkizzenVerbindung: vi.fn(),
  entferneSkizzenVerbindung: vi.fn(),
  legeBereichAn: vi.fn(),
  aendereBereich: vi.fn(),
  entferneBereich: vi.fn(),
  ordneSprechgruppeZu: vi.fn(),
  loeseSprechgruppe: vi.fn(),
}));
// Nur der Schreibweg ist gemockt: `api/sprechgruppen.ts` läuft echt, der Test sieht Pfad und Body.
vi.mock('../api/client', async (orig) => ({
  ...(await orig<typeof import('../api/client')>()),
  apiSend: vi.fn(),
}));
vi.mock('../api/einsatzabschnitte', () => ({ patcheAbschnitt: vi.fn(), listeAbschnitte: vi.fn() }));
vi.mock('../api/einheiten', () => ({ patcheEinheit: vi.fn(), listeEinheiten: vi.fn() }));
vi.mock('../api/einsaetze', () => ({
  patcheFuehrungsstelle: vi.fn(),
  ladeFuehrungsstelle: vi.fn(),
}));
vi.mock('../api/kommunikationsplan', () => ({
  legeKommunikationsStelleEinzelnAn: vi.fn(),
  entferneKommunikationsStelle: vi.fn(),
  legeVerbindungAn: vi.fn(),
  aendereVerbindung: vi.fn(),
  entferneVerbindung: vi.fn(),
}));

/** Literale statt Factory (Charakterisierung, `frontend/AGENTS.md` Query-Key-Registry). */
const SPRECHGRUPPEN_KEY = ['einsatz-sprechgruppen', 7];
const SKIZZE_KEY = ['einsatz-fernmeldewesen', 7, 'skizze'];
const PLAN_KEY = ['einsatz-fernmeldewesen', 7, 'kommunikationsplan'];
const ABSCHNITTE_KEY = ['einsatz-abschnitte', 7];
const EINHEITEN_KEY = ['einsatz-einheiten', 7];
const FS_KEY = ['einsatz-fuehrungsstelle', 7];

const SKIZZE: Fernmeldeskizze = {
  lage: [{ element: 'ab-3', x: 0, y: 0, breite: null, version: 1 }],
  komponenten: [{ id: 2, art: 'repeater', bezeichnung: null, sprechgruppen: [] }],
  verbindungen: [],
  bereiche: [],
  schriftfeld: {
    herausgeber: null,
    vs_vermerk: 'keiner',
    gueltig_ab: null,
    gez_name: null,
    gez_at: null,
  },
  stand: null,
};

let qc: QueryClient;

function setup(darfSchreiben = true) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>
      {/* Die Rückfrage „Zwischenzeitlich geändert“ braucht den App-Kontext (LLH-1945). */}
      <App>{children}</App>
    </QueryClientProvider>
  );
  return renderHook(() => useSkizzenAktionen(7, darfSchreiben), { wrapper }).result;
}

/** Ein Key gilt als invalidiert, wenn sein Eintrag danach `isInvalidated` trägt. */
function invalidiert(key: unknown[]): boolean {
  return qc.getQueryState(key)?.isInvalidated === true;
}

beforeEach(() => {
  qc = new QueryClient();
  qc.setQueryData(SKIZZE_KEY, SKIZZE);
  for (const k of [PLAN_KEY, ABSCHNITTE_KEY, EINHEITEN_KEY]) qc.setQueryData(k, []);
  qc.setQueryData(FS_KEY, { rufname: null, sprechgruppen: [] });
  vi.clearAllMocks();
});

describe('useSkizzenAktionen — Recht', () => {
  it('gibt ohne Schreibrecht im Einsatz keine Aktionen (Fläche schreibgeschützt, D8)', () => {
    expect(setup(false).current).toBeNull();
    expect(setup(true).current).not.toBeNull();
  });
});

describe('useSkizzenAktionen — Zuordnen und Lösen (D5)', () => {
  it('ordnet am Datensatz der Stelle zu und invalidiert dessen Liste', async () => {
    vi.mocked(ordneSprechgruppeZu).mockResolvedValue(undefined);
    vi.mocked(loeseSprechgruppe).mockResolvedValue(undefined);
    const a = setup().current!;
    await a.ordneZu('ab-3', 31);
    expect(ordneSprechgruppeZu).toHaveBeenLastCalledWith(
      7,
      { art: 'abschnitt', id: 3 },
      31,
      undefined,
    );
    expect(invalidiert(ABSCHNITTE_KEY)).toBe(true);
    expect(invalidiert(EINHEITEN_KEY)).toBe(false);

    await a.loese('eh-10', 31);
    expect(loeseSprechgruppe).toHaveBeenLastCalledWith(7, { art: 'einheit', id: 10 }, 31);
    expect(invalidiert(EINHEITEN_KEY)).toBe(true);

    await a.ordneZu('fs', 31);
    expect(ordneSprechgruppeZu).toHaveBeenLastCalledWith(
      7,
      { art: 'fuehrungsstelle' },
      31,
      undefined,
    );
    expect(invalidiert(FS_KEY)).toBe(true);
  });

  it('gibt einer externen Stelle den Status mit und invalidiert den Kommunikationsplan', async () => {
    vi.mocked(ordneSprechgruppeZu).mockResolvedValue(undefined);
    await setup().current!.ordneZu('ks-5', 31, 'geplant');
    expect(ordneSprechgruppeZu).toHaveBeenLastCalledWith(
      7,
      { art: 'stelle', id: 5 },
      31,
      'geplant',
    );
    expect(invalidiert(PLAN_KEY)).toBe(true);
  });

  it('ordnet eine Komponente zu und invalidiert die Skizzendaten', async () => {
    vi.mocked(ordneSprechgruppeZu).mockResolvedValue(undefined);
    await setup().current!.ordneZu('ko-2', 31);
    expect(ordneSprechgruppeZu).toHaveBeenLastCalledWith(
      7,
      { art: 'komponente', id: 2 },
      31,
      undefined,
    );
    expect(invalidiert(SKIZZE_KEY)).toBe(true);
  });

  it('lehnt einen unbekannten Schlüssel ab, ohne zu senden', async () => {
    await expect(setup().current!.ordneZu('sg-4', 31)).rejects.toThrow();
    expect(ordneSprechgruppeZu).not.toHaveBeenCalled();
  });
});

describe('useSkizzenAktionen — einsatzlokale Sprechgruppe (LLH-2413)', () => {
  const SG = { id: 3, bezeichnung: '312', betriebsart: 'DMO' };

  beforeEach(() => {
    qc.setQueryData(SPRECHGRUPPEN_KEY, []);
  });

  it('legeSprechgruppeAn invalidiert die Sprechgruppenliste', async () => {
    vi.mocked(apiSend).mockResolvedValue(SG);
    const sg = await setup().current!.legeSprechgruppeAn('312', 'DMO');
    expect(apiSend).toHaveBeenCalledWith('/api/incidents/7/talk-groups', 'POST', {
      bezeichnung: '312',
      betriebsart: 'DMO',
    });
    expect(sg).toEqual(SG);
    expect(invalidiert(SPRECHGRUPPEN_KEY)).toBe(true);
  });

  it('aendereSprechgruppe schickt nur gesendete Felder', async () => {
    vi.mocked(apiSend).mockResolvedValue(SG);
    await setup().current!.aendereSprechgruppe(3, { bezeichnung: '312' });
    expect(apiSend).toHaveBeenCalledWith('/api/incidents/7/talk-groups/3', 'PATCH', {
      bezeichnung: '312',
    });
    expect(vi.mocked(apiSend).mock.calls[0]![2]).toEqual({ bezeichnung: '312' });
    expect(JSON.stringify(vi.mocked(apiSend).mock.calls[0]![2])).toBe('{"bezeichnung":"312"}');
    expect(invalidiert(SPRECHGRUPPEN_KEY)).toBe(true);
  });

  it('entferneSprechgruppe invalidiert Liste und Skizze', async () => {
    vi.mocked(apiSend).mockResolvedValue(undefined);
    await setup().current!.entferneSprechgruppe(3);
    expect(apiSend).toHaveBeenCalledWith('/api/incidents/7/talk-groups/3', 'DELETE');
    expect(invalidiert(SPRECHGRUPPEN_KEY)).toBe(true);
    expect(invalidiert(SKIZZE_KEY)).toBe(true);
  });

  it('entferneSprechgruppe schluckt 404', async () => {
    vi.mocked(apiSend).mockRejectedValue(new ApiError(404, 'weg'));
    await expect(setup().current!.entferneSprechgruppe(3)).resolves.toBeUndefined();
    expect(invalidiert(SPRECHGRUPPEN_KEY)).toBe(true);
  });

  it('entferneSprechgruppe wirft 409 weiter', async () => {
    vi.mocked(apiSend).mockRejectedValue(new ApiError(409, 'noch zugeordnet'));
    await expect(setup().current!.entferneSprechgruppe(3)).rejects.toMatchObject({ status: 409 });
  });
});

describe('useSkizzenAktionen — Skizzendaten', () => {
  it('übernimmt die gespeicherte Lage in den Cache', async () => {
    vi.mocked(setzeSkizzenLage).mockResolvedValue({
      element: 'ab-3',
      x: 16,
      y: 8,
      breite: null,
      version: 2,
    });
    const lage = await setup().current!.verschiebe('ab-3', { x: 16, y: 8 }, 1);
    expect(setzeSkizzenLage).toHaveBeenCalledWith(7, 'ab-3', { x: 16, y: 8, version: 1 });
    expect(lage.version).toBe(2);
    expect(qc.getQueryData<Fernmeldeskizze>(SKIZZE_KEY)!.lage).toEqual([
      { element: 'ab-3', x: 16, y: 8, breite: null, version: 2 },
    ]);
  });

  it('holt bei 409 den Stand des Servers und reicht den Fehler weiter (D4)', async () => {
    vi.mocked(setzeSkizzenLage).mockRejectedValue(new ApiError(409, 'verschoben'));
    await expect(setup().current!.verschiebe('ab-3', { x: 1, y: 1 }, 1)).rejects.toMatchObject({
      status: 409,
    });
    expect(invalidiert(SKIZZE_KEY)).toBe(true);
  });

  it('verwirft beim Neu-Anordnen alle Lagen', async () => {
    vi.mocked(verwerfeSkizzenLage).mockResolvedValue(undefined);
    await setup().current!.neuAnordnen();
    expect(qc.getQueryData<Fernmeldeskizze>(SKIZZE_KEY)!.lage).toEqual([]);
  });

  it('hängt eine neue Verbindung an und setzt das Schriftfeld', async () => {
    const v: SkizzenVerbindung = {
      id: 9,
      von: { art: 'fuehrungsstelle', id: null },
      nach: { art: 'stelle', id: 5 },
      art: 'daten',
      medium: 'leitung',
      status: 'geplant',
      verkehr: null,
      hinweis: null,
    };
    vi.mocked(legeSkizzenVerbindungAn).mockResolvedValue(v);
    vi.mocked(setzeSchriftfeld).mockResolvedValue({ ...SKIZZE.schriftfeld, gez_name: 'S6' });
    const a = setup().current!;
    await a.legeVerbindungAn(v.von, v.nach, { art: 'daten', medium: 'leitung', status: 'geplant' });
    expect(legeSkizzenVerbindungAn).toHaveBeenCalledWith(7, {
      von: v.von,
      nach: v.nach,
      art: 'daten',
      medium: 'leitung',
      status: 'geplant',
    });
    await a.setzeSchriftfeld({ gez_name: 'S6' });
    const neu = qc.getQueryData<Fernmeldeskizze>(SKIZZE_KEY)!;
    expect(neu.verbindungen).toEqual([v]);
    expect(neu.schriftfeld.gez_name).toBe('S6');
  });

  it('entfernt eine Komponente und holt Lage und Verbindungen neu (der Server räumt mit)', async () => {
    vi.mocked(entferneKomponente).mockResolvedValue(undefined);
    await setup().current!.entferneKomponente(2);
    expect(entferneKomponente).toHaveBeenCalledWith(7, 2);
    expect(qc.getQueryData<Fernmeldeskizze>(SKIZZE_KEY)!.komponenten).toEqual([]);
    expect(invalidiert(SKIZZE_KEY)).toBe(true);
  });
});

describe('useSkizzenAktionen — Datensatz der Stelle', () => {
  it('schreibt den Rufname über den PATCH des Datensatzes (Abschnitt: `rufname`, LLH-1134)', async () => {
    vi.mocked(patcheAbschnitt).mockResolvedValue({} as never);
    vi.mocked(patcheEinheit).mockResolvedValue({} as never);
    const fs = { rufname: 'Florian Kreis 1', sprechgruppen: [] } as unknown as Fuehrungsstelle;
    vi.mocked(patcheFuehrungsstelle).mockResolvedValue(fs);
    const a = setup().current!;
    // Der Rufname zu Beginn der Handlung geht als Altwert mit (Feld-CAS, LLH-1945).
    await a.setzeRufname('ab-3', 'EA N', null);
    expect(patcheAbschnitt).toHaveBeenCalledWith(7, 3, { rufname: 'EA N' }, { rufname: null });
    expect(invalidiert(ABSCHNITTE_KEY)).toBe(true);
    await a.setzeRufname('eh-10', null, 'Florian 1');
    expect(patcheEinheit).toHaveBeenCalledWith(
      7,
      10,
      { funkrufname: null },
      { funkrufname: 'Florian 1' },
    );
    expect(invalidiert(EINHEITEN_KEY)).toBe(true);
    // Kein Schreibweg für Kommunikationsmittel mehr (LLH-1134): Funk und Telefon getrennt.
    expect(a).not.toHaveProperty('setzeKommunikationsmittel');
    await a.setzeRufname('fs', 'Florian Kreis 1', null);
    expect(patcheFuehrungsstelle).toHaveBeenCalledWith(
      7,
      { rufname: 'Florian Kreis 1' },
      { rufname: null },
    );
    expect(qc.getQueryData(FS_KEY)).toEqual(fs);
  });

  it('die angezeigte Kurzbezeichnung eines Abschnitts ohne Rufnamen ist kein Altwert', async () => {
    vi.mocked(patcheAbschnitt).mockResolvedValue({} as never);
    qc.setQueryData(ABSCHNITTE_KEY, [{ id: 3, rufname: null, kurzbezeichnung: 'EA-N' }]);
    const vorher = await setup().current!.setzeRufname('ab-3', 'Florian 1', 'EA-N');
    expect(patcheAbschnitt).toHaveBeenCalledWith(7, 3, { rufname: 'Florian 1' }, { rufname: null });
    // Rückgängig stellt den gespeicherten Wert wieder her, nicht die Kurzbezeichnung.
    expect(vorher).toBeNull();
  });

  it('409 mit fremdem Rufnamen: „Verwerfen und neu laden“ lässt die Handlung verfallen', async () => {
    vi.mocked(patcheAbschnitt).mockRejectedValue(
      new ApiError(409, 'Das Feld wurde zwischenzeitlich geändert.'),
    );
    vi.mocked(listeAbschnitte).mockResolvedValue([
      { id: 3, rufname: 'Florian Fremd', kurzbezeichnung: null },
    ] as never);
    // Sofort abgefangen: die Ablehnung kommt erst nach dem Klick in der Rückfrage.
    const ausgang = setup()
      .current!.setzeRufname('ab-3', 'Florian 1', null)
      .then(
        () => 'gespeichert',
        (e: unknown) => e,
      );
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Rufname inzwischen: „Florian Fremd“');
    await userEvent.click(screen.getByRole('button', { name: 'Verwerfen und neu laden' }));
    const e = await ausgang;
    expect(e).toBeInstanceOf(HandlungVerfallen);
    expect(e).toMatchObject({ ergebnis: VERWORFEN });
    expect(patcheAbschnitt).toHaveBeenCalledTimes(1);
  });

  it('409 mit fremdem Rufnamen: „Meine Änderung übernehmen“ schreibt ohne Altwert', async () => {
    vi.mocked(patcheAbschnitt)
      .mockRejectedValueOnce(new ApiError(409, 'Das Feld wurde zwischenzeitlich geändert.'))
      .mockResolvedValueOnce({} as never);
    vi.mocked(listeAbschnitte).mockResolvedValue([
      { id: 3, rufname: 'Florian Fremd', kurzbezeichnung: null },
    ] as never);
    const versuch = setup().current!.setzeRufname('ab-3', 'Florian 1', null);
    await screen.findByRole('dialog');
    await userEvent.click(screen.getByRole('button', { name: 'Meine Änderung übernehmen' }));
    await expect(versuch).resolves.toBeNull();
    expect(patcheAbschnitt).toHaveBeenLastCalledWith(7, 3, { rufname: 'Florian 1' }, undefined);
  });

  it('kennt keinen Rufnamen an einer externen Stelle', async () => {
    await expect(setup().current!.setzeRufname('ks-5', 'x', null)).rejects.toThrow();
  });

  it('legt eine externe Stelle an und gibt GENAU die vom Server genannte zurück, auch bei leerem Plan-Cache (Review S4)', async () => {
    const gleichnamig: KommunikationsStelle = {
      id: 3,
      stellenart: 'leitstelle',
      bezeichnung: 'ILS Musterhausen',
      verbindungen: [],
      sprechgruppen: [],
    };
    const ils: KommunikationsStelle = { ...gleichnamig, id: 4 };
    // Der Plan ist noch nicht geladen: aus dem Cache ließe sich „neu“ nicht ablesen.
    qc.removeQueries({ queryKey: PLAN_KEY });
    vi.mocked(legeKommunikationsStelleEinzelnAn).mockResolvedValue(ils);
    const neu = await setup().current!.legeExterneStelleAn('leitstelle', 'ILS Musterhausen');
    expect(legeKommunikationsStelleEinzelnAn).toHaveBeenCalledWith(7, {
      stellenart: 'leitstelle',
      bezeichnung: 'ILS Musterhausen',
    });
    expect(neu).toBe(ils);
  });

  it('der neue Plan kommt per Abruf, nicht aus einer Vermutung', async () => {
    qc.setQueryData(PLAN_KEY, []);
    vi.mocked(legeKommunikationsStelleEinzelnAn).mockResolvedValue({
      id: 4,
      stellenart: 'leitstelle',
      bezeichnung: 'ILS',
      verbindungen: [],
      sprechgruppen: [],
    });
    await setup().current!.legeExterneStelleAn('leitstelle', 'ILS');
    expect(invalidiert(PLAN_KEY)).toBe(true);
  });

  it('entfernt eine externe Stelle (Rückgängig des Anlegens), setzt den Plan und holt die Skizze', async () => {
    const plan: KommunikationsStelle[] = [
      {
        id: 1,
        stellenart: 'behoerde',
        bezeichnung: 'Polizei',
        verbindungen: [],
        sprechgruppen: [],
      },
    ];
    vi.mocked(entferneKommunikationsStelle).mockResolvedValue(plan);
    await setup().current!.entferneExterneStelle(4);
    expect(entferneKommunikationsStelle).toHaveBeenCalledWith(7, 4);
    expect(qc.getQueryData(PLAN_KEY)).toEqual(plan);
    expect(invalidiert(SKIZZE_KEY)).toBe(true);
  });
});

describe('useSkizzenAktionen — Festnetz, Mobil, E-Mail (LLH-2600)', () => {
  const ALT = [
    { id: 1, mittel: 'festnetz' as const, wert: '0561 1', hinweis: null },
    { id: 2, mittel: 'mobil' as const, wert: '0170 1', hinweis: 'Zugführer' },
    { id: 3, mittel: 'mobil' as const, wert: '0170 2', hinweis: null },
    { id: 4, mittel: 'fax' as const, wert: '0561 9', hinweis: null },
  ];

  it('ersetzt am Datensatz nur die erste Angabe je Mittel, der Rest bleibt (Feld-CAS)', async () => {
    vi.mocked(patcheEinheit).mockResolvedValue({} as never);
    await setup().current!.setzeVerbindungen(
      'eh-10',
      { mobil: '0170 9', email: 'el@x.example' },
      ALT,
    );
    expect(patcheEinheit).toHaveBeenCalledWith(
      7,
      10,
      {
        verbindungen: [
          { mittel: 'festnetz', wert: '0561 1' },
          { mittel: 'mobil', wert: '0170 9', hinweis: 'Zugführer' },
          { mittel: 'mobil', wert: '0170 2' },
          { mittel: 'fax', wert: '0561 9' },
          { mittel: 'email', wert: 'el@x.example' },
        ],
      },
      {
        verbindungen: [
          { mittel: 'festnetz', wert: '0561 1' },
          { mittel: 'mobil', wert: '0170 1', hinweis: 'Zugführer' },
          { mittel: 'mobil', wert: '0170 2' },
          { mittel: 'fax', wert: '0561 9' },
        ],
      },
    );
    expect(invalidiert(EINHEITEN_KEY)).toBe(true);
  });

  it('leert das Festnetz eines Abschnitts und setzt die Führungsstelle in den Cache', async () => {
    vi.mocked(patcheAbschnitt).mockResolvedValue({} as never);
    const fs = { rufname: null, sprechgruppen: [], verbindungen: [] } as unknown as Fuehrungsstelle;
    vi.mocked(patcheFuehrungsstelle).mockResolvedValue(fs);
    const a = setup().current!;
    await a.setzeVerbindungen('ab-3', { festnetz: null }, ALT.slice(0, 1));
    expect(patcheAbschnitt).toHaveBeenCalledWith(
      7,
      3,
      { verbindungen: [] },
      { verbindungen: [{ mittel: 'festnetz', wert: '0561 1' }] },
    );
    await a.setzeVerbindungen('fs', { festnetz: '0561 2' }, []);
    expect(patcheFuehrungsstelle).toHaveBeenCalledWith(
      7,
      { verbindungen: [{ mittel: 'festnetz', wert: '0561 2' }] },
      { verbindungen: [] },
    );
    expect(qc.getQueryData(FS_KEY)).toEqual(fs);
  });

  it('schreibt an einer externen Stelle je Mittel über die Wege des Kommunikationsplans', async () => {
    const plan = [{ id: 5 }] as unknown as KommunikationsStelle[];
    vi.mocked(legeVerbindungAn).mockResolvedValue(plan);
    vi.mocked(aendereVerbindung).mockResolvedValue(plan);
    vi.mocked(entferneVerbindung).mockResolvedValue(plan);
    await setup().current!.setzeVerbindungen(
      'ks-5',
      { festnetz: null, mobil: '0170 9', email: 'ils@x.example' },
      ALT,
    );
    expect(entferneVerbindung).toHaveBeenCalledWith(7, 1);
    expect(aendereVerbindung).toHaveBeenCalledWith(7, 2, { wert: '0170 9' });
    expect(legeVerbindungAn).toHaveBeenCalledWith(7, 5, { mittel: 'email', wert: 'ils@x.example' });
    expect(patcheEinheit).not.toHaveBeenCalled();
    expect(qc.getQueryData(PLAN_KEY)).toEqual(plan);
  });

  it('kennt keine Verbindungen an einer Komponente', async () => {
    await expect(setup().current!.setzeVerbindungen('ko-2', { mobil: '1' }, [])).rejects.toThrow();
  });
});

describe('useSkizzenAktionen — einzelne Lage verwerfen (Review O3)', () => {
  it('verwirft die Lage mit erwarteter Version und nimmt sie aus dem Cache', async () => {
    vi.mocked(entferneSkizzenLage).mockResolvedValue(undefined);
    await setup().current!.entferneLage('ab-3', 1);
    expect(entferneSkizzenLage).toHaveBeenCalledWith(7, 'ab-3', 1);
    expect(qc.getQueryData<Fernmeldeskizze>(SKIZZE_KEY)!.lage).toEqual([]);
  });

  it('holt bei 409 den Stand des Servers und reicht den Fehler weiter', async () => {
    vi.mocked(entferneSkizzenLage).mockRejectedValue(new ApiError(409, 'verschoben'));
    await expect(setup().current!.entferneLage('ab-3', 1)).rejects.toBeInstanceOf(ApiError);
    expect(invalidiert(SKIZZE_KEY)).toBe(true);
    expect(qc.getQueryData<Fernmeldeskizze>(SKIZZE_KEY)!.lage).toHaveLength(1);
  });
});

describe('skizzenRechte (D5, D8)', () => {
  const aktiv = {
    status: 'aktiv',
    meine_rolle: 'fuehrungspersonal',
    meine_rechte: rechteFuer('fuehrungspersonal'),
  } as EinsatzAnzeige;

  it('leitet je Quelle das Recht aus Schreibrecht und Modulfreigabe ab', () => {
    expect(skizzenRechte(aktiv, null, freigabenFixture())).toEqual({
      einsatzabschnitte: true,
      einheiten: true,
      verwaltung: true,
      fernmeldewesen: true,
    });
  });

  it('nimmt einem gesperrten Modul sein Recht, die Führungsstelle hat kein Modul', () => {
    const freigaben = freigabenFixture();
    freigaben.einheiten = { ...freigaben.einheiten, zugriff: false };
    expect(skizzenRechte(aktiv, null, freigaben)).toEqual({
      einsatzabschnitte: true,
      einheiten: false,
      verwaltung: true,
      fernmeldewesen: true,
    });
  });

  it('gibt dem Admin ohne Rolle nur in der eigenen Org die Führungsstelle frei, Module nie (LFH-1066, LFH-1118)', () => {
    const ohneRolle = {
      status: 'aktiv',
      meine_rolle: null,
      meine_rechte: [],
      org_id: 1,
    } as unknown as EinsatzAnzeige;
    const fremd = { system_rolle: 'admin', org_id: 2 } as BenutzerAnzeige;
    expect(skizzenRechte(ohneRolle, fremd, freigabenFixture()).verwaltung).toBe(false);
    const eigen = { system_rolle: 'admin', org_id: 1 } as BenutzerAnzeige;
    expect(skizzenRechte(ohneRolle, eigen, freigabenFixture())).toEqual({
      einsatzabschnitte: false,
      einheiten: false,
      verwaltung: true,
      fernmeldewesen: false,
    });
  });

  // LLH-1180: das Skizzeneigene hängt am Fernmeldewesen.
  it('Fernmeldewesen frei: das Recht am Skizzeneigenen steht, Fernmeldewesen gesperrt: es fällt', () => {
    expect(skizzenRechte(aktiv, null, freigabenFixture()).fernmeldewesen).toBe(true);
    const ohneFmw = freigabenFixture({ fernmeldewesen: { zugriff: false } });
    expect(skizzenRechte(aktiv, null, ohneFmw).fernmeldewesen).toBe(false);
  });

  it('gibt ohne Schreibrecht im Einsatz nichts frei', () => {
    const beobachter = {
      status: 'aktiv',
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    } as EinsatzAnzeige;
    expect(skizzenRechte(beobachter, null, freigabenFixture())).toEqual({
      einsatzabschnitte: false,
      einheiten: false,
      verwaltung: false,
      fernmeldewesen: false,
    });
  });
});
