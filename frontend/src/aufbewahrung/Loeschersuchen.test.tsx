import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArchivAkte, PersonTreffer, Schwaerzungsantrag } from '../api/types';
import { DEFAULT_KONVENTIONEN } from '../anzeige/format';
import { server } from '../test/server';
import { renderMitProviders, sortTarget } from '../test/utils';
import { kopfFilterWaehlen } from '../test/kopfFilter';
import Loeschersuchen, { antragswege } from './Loeschersuchen';
import PersonensucheDialog from './PersonensucheDialog';
import ArchivPersonAntragDialog, {
  archivAntragBody,
  kennungAusEingabe,
} from './ArchivPersonAntragDialog';
import SchwaerzungsantragDialog, {
  type AntragZielWahl,
  antragBody,
  kennungPasst,
  personenUmfang,
  vollzugAb,
} from './SchwaerzungsantragDialog';
import { zeitpunkt } from '../anzeige/zeitDarstellung';

/** Löschersuchen nach Art. 17 (LFH-751): Rückfrage, Personensuche, Paneel der Akte. */

const BASIS = '/api/retention/incidents/7';
let gesendet: Record<string, unknown>[];

beforeEach(() => {
  gesendet = [];
});

// ---------- Rückfrage ----------

function DialogHarness({ ziel }: { ziel: AntragZielWahl }) {
  const [offen, setOffen] = useState(true);
  return offen ? (
    <SchwaerzungsantragDialog einsatzId={7} ziel={ziel} onSchliessen={() => setOffen(false)} />
  ) : (
    <output aria-label="zu">zu</output>
  );
}

const PERSON: AntragZielWahl = { art: 'betroffene', id: 11, kennung: 'R-042' };

describe('SchwaerzungsantragDialog', () => {
  it('Kennung „R-04“ für R-042 → Absenden gesperrt; erst die passende Kennung gibt frei', async () => {
    server.use(
      http.post(`${BASIS}/redaction-requests`, async ({ request }) => {
        gesendet.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({}, { status: 201 });
      }),
    );
    const { client } = renderMitProviders(<DialogHarness ziel={PERSON} />);
    const invalidiert = vi.spyOn(client, 'invalidateQueries');
    const dialog = await screen.findByRole('dialog', {
      name: 'Löschersuchen: Betroffene Person R-042',
    });
    expect(dialog.querySelector('[data-lfh="antrag-faellig"]')).not.toBeNull();
    const knopf = within(dialog).getByRole('button', { name: 'Person schwärzen lassen' });
    expect(knopf).toBeDisabled();
    expect(knopf).toHaveClass('ant-btn-dangerous');
    const u = userEvent.setup();
    const [az, kennung] = within(dialog).getAllByRole('textbox');
    await u.type(az!, 'DS-2026-014');
    await u.type(kennung!, 'R-04');
    expect(knopf).toBeDisabled();
    await u.type(kennung!, '2');
    expect(knopf).toBeEnabled();
    await u.click(knopf);
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toEqual({
      ziel: { art: 'betroffene', id: 11 },
      aktenzeichen: 'DS-2026-014',
      bestaetigung: 'R-042',
    });
    expect(await screen.findByLabelText('zu')).toBeInTheDocument();
    // Präfix: Übersicht, Akte und Antragsliste in einem Zug.
    expect(invalidiert).toHaveBeenCalledWith({ queryKey: ['aufbewahrung'] });
  });

  it('nennt die Freitext-Erwähnungen nur beim Personen-Antrag', async () => {
    const { unmount } = renderMitProviders(<DialogHarness ziel={PERSON} />);
    const dialog = await screen.findByRole('dialog');
    expect(dialog.querySelector('[data-lfh="antrag-freitext-hinweis"]')).not.toBeNull();
    unmount();
    renderMitProviders(<DialogHarness ziel={{ art: 'einsatz', kennung: 'E-2026-0007' }} />);
    const einsatz = await screen.findByRole('dialog', {
      name: 'Löschersuchen: Einsatz E-2026-0007',
    });
    expect(einsatz.querySelector('[data-lfh="antrag-freitext-hinweis"]')).toBeNull();
    expect(
      within(einsatz).getByRole('button', { name: 'Einsatz schwärzen lassen' }),
    ).toBeDisabled();
  });

  it('zeigt die Ablehnung des Servers im Dialog und lässt die Felder stehen', async () => {
    server.use(
      http.post(`${BASIS}/redaction-requests`, () =>
        HttpResponse.json(
          { error: 'Für R-042 besteht bereits ein offener Antrag' },
          { status: 409 },
        ),
      ),
    );
    renderMitProviders(<DialogHarness ziel={PERSON} />);
    const dialog = await screen.findByRole('dialog');
    const u = userEvent.setup();
    const [az, kennung] = within(dialog).getAllByRole('textbox');
    await u.type(az!, 'DS-1');
    await u.type(kennung!, 'R-042');
    await u.click(within(dialog).getByRole('button', { name: 'Person schwärzen lassen' }));
    expect(await within(dialog).findByText(/bereits ein offener Antrag/)).toBeInTheDocument();
    expect(az).toHaveValue('DS-1');
  });

  it('Body, Kennungsvergleich und Fälligkeit sind rein', () => {
    expect(vollzugAb(new Date('2026-10-02T08:00:00Z'))).toBe('2026-10-03 08:00:00');
    expect(kennungPasst(' R-042 ', 'R-042')).toBe(true);
    expect(kennungPasst('r-042', 'R-042')).toBe(false);
    expect(kennungPasst(undefined, 'R-042')).toBe(false);
    // LFH-757: bei Betroffenen gehen Fotos und Dateien mit, bei den übrigen Arten gibt es keine.
    expect(personenUmfang('betroffene')).toContain('Fotos und Dateien');
    expect(personenUmfang('externe_kraft')).not.toContain('Dateien');
    expect(
      antragBody({ art: 'einsatz', kennung: 'E-1' }, { aktenzeichen: ' A ', bestaetigung: 'E-1 ' }),
    ).toEqual({
      ziel: { art: 'einsatz' },
      aktenzeichen: 'A',
      bestaetigung: 'E-1',
    });
  });
});

// ---------- Personensuche ----------

const TREFFER: PersonTreffer[] = [
  {
    art: 'betroffene',
    id: 11,
    kennung: 'R-042',
    erfasst_at: '2026-05-01 09:00:00',
    person_status: 'betroffen',
  },
  {
    art: 'infotelefon_anruf',
    id: 5,
    kennung: 'IT-5',
    erfasst_at: '2026-05-01 10:00:00',
    antrag: 'offen',
  },
];

describe('PersonensucheDialog', () => {
  it('sucht per POST, zeigt nur Kennungen und bietet den Antrag nur ohne bestehenden an', async () => {
    server.use(
      http.post(`${BASIS}/person-search`, async ({ request }) => {
        gesendet.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json(TREFFER);
      }),
    );
    let gewaehlt: PersonTreffer | null = null;
    renderMitProviders(
      <PersonensucheDialog
        einsatzId={7}
        onWaehlen={(t) => (gewaehlt = t)}
        onSchliessen={() => {}}
      />,
    );
    const dialog = await screen.findByRole('dialog', { name: 'Person suchen' });
    const u = userEvent.setup();
    const feld = within(dialog).getByRole('textbox');
    await u.type(feld, 'ab{Enter}');
    expect(await within(dialog).findByText('Mindestens 3 Zeichen')).toBeInTheDocument();
    expect(gesendet).toHaveLength(0);
    await u.clear(feld);
    await u.type(feld, 'Erika Mustermann{Enter}');
    await waitFor(() => expect(gesendet).toEqual([{ suchtext: 'Erika Mustermann' }]));
    const treffer = await within(dialog).findByText('2 Treffer');
    expect(treffer).toBeInTheDocument();
    expect(within(dialog).getByText('R-042')).toBeInTheDocument();
    expect(within(dialog).getByText('Anruf am Informationstelefon')).toBeInTheDocument();
    // Nur der Treffer ohne Antrag bekommt die Aktion.
    const knoepfe = within(dialog).getAllByRole('button', { name: /Antrag stellen für/ });
    expect(knoepfe.map((k) => k.getAttribute('aria-label'))).toEqual(['Antrag stellen für R-042']);
    await u.click(knoepfe[0]!);
    expect(gewaehlt).toEqual(TREFFER[0]);
  });
});

// ---------- Paneel der Akte ----------

function antrag(over: Partial<Schwaerzungsantrag> = {}): Schwaerzungsantrag {
  return {
    id: 1,
    ziel_art: 'betroffene',
    ziel_id: 11,
    ziel_kennung: 'R-042',
    aktenzeichen: 'DS-2026-014',
    beantragt_von_name: 'Admin',
    beantragt_at: '2026-10-02 08:00:00',
    faellig_at: '2026-10-03 08:00:00',
    stand: 'offen',
    zuruecknehmbar: true,
    ...over,
  };
}

const ARCHIV: NonNullable<ArchivAkte['archiv']> = {
  archiviert_at: '2026-06-01 08:00:00',
  block: 1,
  bloecke: 2,
  groesse: 1024,
  fingerabdruecke: ['age1abc'],
};

function archivierteAkte(): ArchivAkte {
  return { ...akte('geschwaerzt'), archiv: ARCHIV };
}

function akte(zustand: ArchivAkte['zustand']): ArchivAkte {
  return {
    kopf: {
      id: 7,
      bezeichnung: 'Hochwasser Nord',
      einsatzart: 'realeinsatz',
      einsatznummer_intern: 'E-2026-0007',
      begonnen_at: '2026-05-01 08:00:00',
    },
    zustand,
    kategorien: [],
    personen: [],
    tiere: [],
    schaeden: [],
  };
}

describe('Loeschersuchen', () => {
  it('Offener Antrag: Fälligkeit und „Zurücknehmen“; nach der Rücknahme lädt die Liste neu', async () => {
    let zurueck = 0;
    let stand: Schwaerzungsantrag[] = [
      antrag(),
      antrag({
        id: 2,
        ziel_kennung: 'IT-5',
        ziel_art: 'infotelefon_anruf',
        stand: 'vollzogen',
        zuruecknehmbar: false,
        vollzogen_at: '2026-10-01 08:00:00',
      }),
    ];
    server.use(
      http.get(`${BASIS}/redaction-requests`, () => HttpResponse.json(stand)),
      http.post(`${BASIS}/redaction-requests/1/undo`, () => {
        zurueck += 1;
        stand = [
          antrag({
            stand: 'zurueckgenommen',
            zuruecknehmbar: false,
            zurueckgenommen_at: '2026-10-02 09:00:00',
            zurueckgenommen_von_name: 'Admin Zwei',
          }),
        ];
        return HttpResponse.json(stand);
      }),
    );
    renderMitProviders(<Loeschersuchen einsatzId={7} akte={akte('frist_laeuft')} />);
    const knopf = await screen.findByRole('button', { name: 'Antrag für R-042 zurücknehmen' });
    expect(screen.queryByRole('button', { name: 'Antrag für IT-5 zurücknehmen' })).toBeNull();
    expect(screen.getAllByText('DS-2026-014')).toHaveLength(2);
    // „Vollzug ab“ beider Zeilen (gleiche Fälligkeit im Fixture).
    expect(
      screen.getAllByText(zeitpunkt('2026-10-03 08:00:00', DEFAULT_KONVENTIONEN)),
    ).toHaveLength(2);
    await userEvent.setup().click(knopf);
    await waitFor(() => expect(zurueck).toBe(1));
    expect(screen.queryByRole('dialog')).toBeNull();
    // Neu geladen: kein Knopf mehr, die zurücknehmende Person steht da.
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Antrag für R-042 zurücknehmen' })).toBeNull(),
    );
    expect(screen.getByText('Admin Zwei', { exact: false })).toBeInTheDocument();
  });

  it('filtert im Kopf „Stand“ und sortiert nach dem Ziel (LLH-1096)', async () => {
    server.use(
      http.get(`${BASIS}/redaction-requests`, () =>
        HttpResponse.json([
          antrag(),
          antrag({
            id: 2,
            ziel_kennung: 'IT-5',
            ziel_art: 'infotelefon_anruf',
            stand: 'vollzogen',
          }),
          antrag({ id: 3, ziel_kennung: 'EK-9', ziel_art: 'externe_kraft', stand: 'vollzogen' }),
        ]),
      ),
    );
    renderMitProviders(<Loeschersuchen einsatzId={7} akte={akte('frist_laeuft')} />);
    await screen.findByText('R-042');
    const ziele = () =>
      [...document.querySelectorAll('tbody tr[data-row-key] td:first-child')].map(
        (z) => z.textContent,
      );
    await userEvent.click(sortTarget(screen.getByRole('columnheader', { name: /^Ziel/ })));
    await waitFor(() => expect(ziele()).toEqual(['EK-9', 'IT-5', 'R-042']));
    await kopfFilterWaehlen('Stand', ['vollzogen (2)']);
    await waitFor(() => expect(ziele()).toEqual(['EK-9', 'IT-5']));
  });

  it('Rücknahme zu spät (409): Fehler am Paneel, Liste lädt neu', async () => {
    let gets = 0;
    server.use(
      http.get(`${BASIS}/redaction-requests`, () => {
        gets += 1;
        return HttpResponse.json([antrag()]);
      }),
      http.post(`${BASIS}/redaction-requests/1/undo`, () =>
        HttpResponse.json(
          {
            error:
              'Die 24 Stunden sind abgelaufen — der Antrag wird im nächsten Purge-Lauf vollzogen',
          },
          { status: 409 },
        ),
      ),
    );
    renderMitProviders(<Loeschersuchen einsatzId={7} akte={akte('frist_laeuft')} />);
    const knopf = await screen.findByRole('button', { name: 'Antrag für R-042 zurücknehmen' });
    await userEvent.setup().click(knopf);
    expect(await screen.findByText(/24 Stunden sind abgelaufen/)).toBeInTheDocument();
    await waitFor(() => expect(gets).toBeGreaterThanOrEqual(2));
  });

  it('Geschwärzter Einsatz: keine Antragsaktion', async () => {
    server.use(http.get(`${BASIS}/redaction-requests`, () => HttpResponse.json([])));
    renderMitProviders(<Loeschersuchen einsatzId={7} akte={akte('geschwaerzt')} />);
    expect(await screen.findByText('Kein Löschersuchen gestellt')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Person suchen und schwärzen' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Einsatz sofort schwärzen' })).toBeNull();
  });

  it('„Einsatz sofort schwärzen“ öffnet die Rückfrage mit der Einsatznummer', async () => {
    server.use(http.get(`${BASIS}/redaction-requests`, () => HttpResponse.json([])));
    renderMitProviders(<Loeschersuchen einsatzId={7} akte={akte('frist_laeuft')} />);
    const knopf = await screen.findByRole('button', { name: 'Einsatz sofort schwärzen' });
    expect(knopf).toHaveClass('ant-btn-dangerous');
    await userEvent.setup().click(knopf);
    expect(
      await screen.findByRole('dialog', { name: 'Löschersuchen: Einsatz E-2026-0007' }),
    ).toBeInTheDocument();
  });

  it('Antragswege je Zustand', () => {
    const offen = { person: true, einsatz: true, archiv: false };
    expect(antragswege({ zustand: 'frist_laeuft' })).toEqual(offen);
    expect(antragswege({ zustand: 'vorgemerkt' })).toEqual(offen);
    expect(antragswege({ zustand: 'schwaerzung_beantragt' })).toEqual({
      person: true,
      einsatz: false,
      archiv: false,
    });
    const keiner = { person: false, einsatz: false, archiv: false };
    expect(antragswege({ zustand: 'geschwaerzt' })).toEqual(keiner);
    expect(antragswege({ zustand: 'loeschung_ausstehend' })).toEqual(keiner);
  });

  it('Antragswege am archivierten Einsatz (LLH-1712)', () => {
    const archiviert = { zustand: 'geschwaerzt' as const, archiv: ARCHIV };
    expect(antragswege(archiviert, [])).toEqual({ person: true, einsatz: true, archiv: true });
    expect(antragswege({ ...archiviert, zustand: 'loeschung_ausstehend' }, [])).toEqual({
      person: true,
      einsatz: true,
      archiv: true,
    });
    // Ein offener Einsatz-Antrag nimmt den Einsatz-Weg, nicht den Personen-Weg.
    expect(
      antragswege(archiviert, [antrag({ ziel_art: 'einsatz', ziel_kennung: 'E-2026-0007' })]),
    ).toEqual({ person: true, einsatz: false, archiv: true });
    // Ohne geladene Liste ist offen, ob ein Einsatz-Antrag besteht: kein Einsatz-Weg.
    expect(antragswege(archiviert, undefined)).toEqual({
      person: true,
      einsatz: false,
      archiv: true,
    });
    // Ein zurückgenommener zählt nicht.
    expect(
      antragswege(archiviert, [
        antrag({ ziel_art: 'einsatz', stand: 'zurueckgenommen', zuruecknehmbar: false }),
      ]),
    ).toEqual({ person: true, einsatz: true, archiv: true });
  });

  it('Archivierter Einsatz: „Einsatz und Archiv löschen“ und „Person per Kennung schwärzen“', async () => {
    server.use(http.get(`${BASIS}/redaction-requests`, () => HttpResponse.json([])));
    renderMitProviders(<Loeschersuchen einsatzId={7} akte={archivierteAkte()} />);
    expect(await screen.findByRole('button', { name: 'Einsatz und Archiv löschen' })).toHaveClass(
      'ant-btn-dangerous',
    );
    expect(screen.queryByRole('button', { name: 'Person suchen und schwärzen' })).toBeNull();
    expect(screen.queryByText('Einsatz bereits geschwärzt')).toBeNull();
    const u = userEvent.setup();
    await u.click(screen.getByRole('button', { name: 'Einsatz und Archiv löschen' }));
    const rueckfrage = await screen.findByRole('dialog', {
      name: 'Löschersuchen: Einsatz E-2026-0007',
    });
    expect(within(rueckfrage).getByText(/Löscht alle Blöcke des Archivs/)).toBeInTheDocument();
    await u.click(within(rueckfrage).getByRole('button', { name: 'Abbrechen' }));
    await u.click(screen.getByRole('button', { name: 'Person per Kennung schwärzen' }));
    expect(
      await screen.findByRole('dialog', { name: 'Löschersuchen: Person im Archiv' }),
    ).toBeInTheDocument();
  });

  it('Archiv in der Karenz: Wege des Klartexts, der Einsatz-Weg löscht das Archiv (LLH-2635)', async () => {
    server.use(http.get(`${BASIS}/redaction-requests`, () => HttpResponse.json([])));
    renderMitProviders(
      <Loeschersuchen einsatzId={7} akte={{ ...akte('vorgemerkt'), archiv: ARCHIV }} />,
    );
    const knopf = await screen.findByRole('button', {
      name: 'Einsatz schwärzen und Archiv löschen',
    });
    expect(screen.getByRole('button', { name: 'Person suchen und schwärzen' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Person per Kennung schwärzen' })).toBeNull();
    await userEvent.setup().click(knopf);
    const rueckfrage = await screen.findByRole('dialog', {
      name: 'Löschersuchen: Einsatz E-2026-0007',
    });
    expect(
      within(rueckfrage).getByText(
        /Schwärzt alle personenbezogenen Angaben und löscht alle Blöcke/,
      ),
    ).toBeInTheDocument();
  });

  it('Archivierter Einsatz: ohne geladene Antragsliste kein Einsatz-Weg', async () => {
    server.use(
      http.get(`${BASIS}/redaction-requests`, () =>
        HttpResponse.json({ error: 'kaputt' }, { status: 500 }),
      ),
    );
    renderMitProviders(<Loeschersuchen einsatzId={7} akte={archivierteAkte()} />);
    expect(await screen.findByText('Löschersuchen nicht ladbar')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Einsatz und Archiv löschen' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Person per Kennung schwärzen' }),
    ).toBeInTheDocument();
  });

  it('Archivierter Einsatz: ein fälliger Personen-Antrag wartet auf den Befehl', async () => {
    server.use(
      http.get(`${BASIS}/redaction-requests`, () =>
        HttpResponse.json([
          antrag({ zuruecknehmbar: false }),
          antrag({ id: 2, ziel_kennung: 'EK-17', ziel_art: 'externe_kraft' }),
        ]),
      ),
    );
    renderMitProviders(<Loeschersuchen einsatzId={7} akte={archivierteAkte()} />);
    const faellig = (await screen.findByText('R-042')).closest('tr')!;
    expect(
      within(faellig as HTMLElement).getByText('wartet auf Befehl mit Archiv-Schlüssel'),
    ).toBeInTheDocument();
    // Innerhalb der 24 Stunden noch nicht: dort steht „Zurücknehmen“.
    const frisch = screen.getByText('EK-17').closest('tr')!;
    expect(
      within(frisch as HTMLElement).queryByText('wartet auf Befehl mit Archiv-Schlüssel'),
    ).toBeNull();
  });

  it('Ohne Archiv wartet kein Antrag auf einen Befehl', async () => {
    server.use(
      http.get(`${BASIS}/redaction-requests`, () =>
        HttpResponse.json([antrag({ zuruecknehmbar: false })]),
      ),
    );
    renderMitProviders(<Loeschersuchen einsatzId={7} akte={akte('frist_laeuft')} />);
    await screen.findByText('R-042');
    expect(screen.queryByText('wartet auf Befehl mit Archiv-Schlüssel')).toBeNull();
  });
});

// ---------- Antrag per Kennung am archivierten Einsatz (LLH-1712) ----------

describe('ArchivPersonAntragDialog', () => {
  it('liest Art und Kennung aus der Eingabe', () => {
    expect(kennungAusEingabe('R-042')).toEqual({ art: 'betroffene', kennung: 'R-042' });
    expect(kennungAusEingabe(' r-42 ')).toEqual({ art: 'betroffene', kennung: 'R-042' });
    expect(kennungAusEingabe('R-1234')).toEqual({ art: 'betroffene', kennung: 'R-1234' });
    expect(kennungAusEingabe('ek-017')).toEqual({ art: 'externe_kraft', kennung: 'EK-17' });
    expect(kennungAusEingabe('IT-5')).toEqual({ art: 'infotelefon_anruf', kennung: 'IT-5' });
    for (const falsch of ['', 'R-', 'R-0', 'X-1', 'R42', 'EK-1a', 'MK-3']) {
      expect(kennungAusEingabe(falsch), falsch).toBeNull();
    }
  });

  it('baut den Body mit der Kennung als Ziel und Bestätigung', () => {
    expect(archivAntragBody({ art: 'externe_kraft', kennung: 'EK-17' }, ' DS-2026-014 ')).toEqual({
      ziel: { art: 'externe_kraft', kennung: 'EK-17' },
      aktenzeichen: 'DS-2026-014',
      bestaetigung: 'EK-17',
    });
  });

  it('sendet erst mit gültiger Kennung und Aktenzeichen, nennt den Befehl', async () => {
    server.use(
      http.post(`${BASIS}/redaction-requests`, async ({ request }) => {
        gesendet.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({}, { status: 201 });
      }),
    );
    renderMitProviders(<ArchivPersonAntragDialog einsatzId={7} onSchliessen={() => {}} />);
    const dialog = await screen.findByRole('dialog', { name: 'Löschersuchen: Person im Archiv' });
    expect(dialog.querySelector('[data-lfh="antrag-faellig"]')).not.toBeNull();
    expect(within(dialog).getByText(/In den ersten 24 Stunden zurücknehmbar/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/Bis zum Vollzug zurücknehmbar/)).toBeNull();
    expect(within(dialog).getByText(/lifeline-hub archiv personen/)).toBeInTheDocument();
    expect(within(dialog).getByText(/lifeline-hub archiv loeschersuchen/)).toBeInTheDocument();
    const knopf = within(dialog).getByRole('button', { name: 'Person schwärzen lassen' });
    expect(knopf).toBeDisabled();
    expect(knopf).toHaveClass('ant-btn-dangerous');
    const u = userEvent.setup();
    const [kennung, az] = within(dialog).getAllByRole('textbox');
    await u.type(kennung!, 'X-1');
    await u.type(az!, 'DS-2026-014');
    expect(knopf).toBeDisabled();
    await u.clear(kennung!);
    await u.type(kennung!, 'r-42');
    expect(within(dialog).getByText('Betroffene Person R-042')).toBeInTheDocument();
    expect(knopf).toBeEnabled();
    await u.click(knopf);
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toEqual({
      ziel: { art: 'betroffene', kennung: 'R-042' },
      aktenzeichen: 'DS-2026-014',
      bestaetigung: 'R-042',
    });
  });
});
