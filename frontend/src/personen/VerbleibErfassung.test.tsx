import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Betreuungsstelle, Fachrichtung, ModulFreigaben } from '../api/types';
import { server } from '../test/server';
import { einsatzKeys } from '../api/queryKeys';
import { neuerQueryClient, renderMitProviders } from '../test/utils';
import VerbleibErfassung from './VerbleibErfassung';
import { einsatzFixture, freigabenFixture } from '../test/fixtures';

/**
 * Verbleib-Dialog auf der Hülle. Die reinen Kerne prüft `verbleibErfassungKern.test.ts`; hier
 * geht es um Struktur, Feldbudget, die Grenze zur Betreuung und den gesendeten Body.
 */

const stelle = (teil: Partial<Betreuungsstelle> & { id: number; bezeichnung: string }) =>
  ({
    einsatz_id: 1,
    art: 'notunterkunft',
    status: 'in_betrieb',
    angelegt_at: '2026-09-24 08:00:00',
    ...teil,
  }) as Betreuungsstelle;

const NORD = stelle({ id: 7, bezeichnung: 'NU Turnhalle Nord' });
const SUED = stelle({ id: 8, bezeichnung: 'NU Schule Süd' });

let gesendet: Record<string, unknown>[];
let betreuungAbrufe: number;
let freigaben: ModulFreigaben;
let postAntwort: () => Response;

beforeEach(() => {
  gesendet = [];
  betreuungAbrufe = 0;
  freigaben = freigabenFixture();
  postAntwort = () =>
    HttpResponse.json(
      {
        id: 1,
        einsatz_id: 1,
        person_id: 2,
        art: 'notunterkunft',
        zeitpunkt_at: '',
        erfasst_von: 1,
      },
      { status: 201 },
    );
  server.use(
    http.get('/api/incidents/1/module-access', () => HttpResponse.json(freigaben)),
    http.get('/api/incidents/1/care', () => {
      betreuungAbrufe += 1;
      return HttpResponse.json({ stellen: [NORD, SUED] });
    }),
    http.get('/api/incidents/1/persons/transport-means', () =>
      HttpResponse.json({
        im_einsatz: [{ einsatz_fahrzeug_id: 9, funkrufname: '1/83-1', fahrzeugtyp: 'RTW' }],
        bisher: ['RTW 3/83-2'],
        stamm: ['KTW 4/85-1'],
      }),
    ),
    http.get('/api/incidents/1/persons/hospitals', () =>
      HttpResponse.json([
        { id: 1, name: 'Klinikum Nord', location: 'Nordstadt', specialties: ['innere'] },
        { id: 2, name: 'Kinderklinik Süd', specialties: ['kinder', 'unfallchirurgie'] },
        { id: 3, name: 'St. Marien', specialties: [] },
      ]),
    ),
    http.post('/api/incidents/1/persons/2/whereabouts', async ({ request }) => {
      gesendet.push((await request.json()) as Record<string, unknown>);
      return postAntwort();
    }),
  );
});

function zeige(client?: ReturnType<typeof neuerQueryClient>, fachrichtung?: Fachrichtung) {
  const onErfasst = vi.fn();
  const onSchliessen = vi.fn();
  const r = renderMitProviders(
    <VerbleibErfassung
      einsatzId={1}
      person={{ id: 2, registrier_nr: 2, transport_fachrichtung: fachrichtung }}
      onErfasst={onErfasst}
      onSchliessen={onSchliessen}
    />,
    client ? { client } : undefined,
  );
  return { ...r, onErfasst, onSchliessen };
}

type Nutzer = ReturnType<typeof userEvent.setup>;

async function waehle(user: Nutzer, feld: string, eintrag: string) {
  const dialog = await screen.findByRole('dialog');
  await user.click(within(dialog).getByRole('combobox', { name: feld }));
  await user.click(await screen.findByTitle(eintrag));
}

/** Sichtbare Felder: das versteckte `einsatz_fahrzeug_id` (LLH-1332) zählt nicht zum Budget. */
const feldZahl = (dialog: HTMLElement) =>
  dialog.querySelectorAll('.ant-form-item:not(.ant-form-item-hidden)').length;

describe('VerbleibErfassung — Hülle und Feldbudget', () => {
  it('trägt keine antd-Fusszeile — der Absende-Knopf liegt im Formular', async () => {
    zeige();
    const dialog = await screen.findByRole('dialog');
    expect(dialog.querySelector('.ant-modal-footer')).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Erfassen' }).closest('form')).not.toBeNull();
  });

  it('Transport: höchstens drei sichtbare Felder, die Notiz erst nach dem Aufklappen', async () => {
    const user = userEvent.setup();
    zeige();
    await waehle(user, 'Art', 'Transport');
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('combobox', { name: /Rettungsmittel/ })).toBeInTheDocument();
    expect(feldZahl(dialog)).toBe(3);
    expect(within(dialog).queryByLabelText('Notiz')).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /Weitere Angaben/ }));
    await waitFor(() => expect(within(dialog).getByLabelText('Notiz')).toBeInTheDocument());
    expect(feldZahl(dialog)).toBeGreaterThan(3);
  });

  it('Rettungsmittel nur beim Transport', async () => {
    const user = userEvent.setup();
    zeige();
    await waehle(user, 'Art', 'Entlassung vor Ort');
    expect(screen.queryByRole('combobox', { name: /Rettungsmittel/ })).not.toBeInTheDocument();
  });
});

describe('VerbleibErfassung — Ziel eines Transports (LLH-2551)', () => {
  const ziel = () => screen.getByRole('combobox', { name: 'Ziel' });
  /** Nur das Aufklappmenü des Ziels: das der Art bleibt in jsdom im Dokument. */
  const vorschlaege = () => {
    const liste = document.getElementById(ziel().getAttribute('aria-controls') ?? '');
    const menue = liste?.closest('.ant-select-dropdown');
    return [...(menue?.querySelectorAll('.ant-select-item-option') ?? [])].map(
      (o) => o.textContent,
    );
  };

  it('schlägt die Krankenhäuser vor, die zur Fachrichtung des Transports passenden zuerst', async () => {
    const user = userEvent.setup();
    zeige(undefined, 'kinder');
    await waehle(user, 'Art', 'Transport');
    await user.click(ziel());
    await waitFor(() =>
      expect(vorschlaege()).toEqual([
        'Kinderklinik Süd · Kinder',
        'Klinikum Nord · Nordstadt',
        'St. Marien',
      ]),
    );
  });

  it('übernimmt die Bezeichnung als Text; Freitext bleibt möglich', async () => {
    const user = userEvent.setup();
    zeige();
    await waehle(user, 'Art', 'Transport');
    await user.type(ziel(), 'Nord');
    await user.click(await screen.findByText('Klinikum Nord · Nordstadt'));
    expect(ziel()).toHaveValue('Klinikum Nord');
    await user.type(screen.getByRole('combobox', { name: /Rettungsmittel/ }), 'RTW 1');
    await user.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toMatchObject({ art: 'transport', ziel: 'Klinikum Nord' });
    expect(gesendet[0]).not.toHaveProperty('externe_stelle_id');
  });

  it('ohne Transport kein Abruf und ein freies Ziel', async () => {
    let abrufe = 0;
    server.use(
      http.get('/api/incidents/1/persons/hospitals', () => {
        abrufe += 1;
        return HttpResponse.json([]);
      }),
    );
    const user = userEvent.setup();
    zeige();
    await waehle(user, 'Art', 'Entlassung vor Ort');
    expect(screen.getByLabelText('Ziel')).toHaveAttribute('placeholder', 'Freitext');
    expect(abrufe).toBe(0);
  });
});

describe('VerbleibErfassung — Rettungsmittel (LLH-1332)', () => {
  const feld = () => screen.getByRole('combobox', { name: /Rettungsmittel/ });

  it('Einsatzfahrzeug wählen: Marke „Eigentransport“, gesendet als eigen mit Fahrzeug', async () => {
    const user = userEvent.setup();
    zeige();
    await waehle(user, 'Art', 'Transport');
    await user.type(feld(), '1/83');
    await user.click(await screen.findByTitle('1/83-1 · RTW'));
    expect(screen.getByRole('dialog')).toHaveTextContent('Eigentransport');
    await user.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toMatchObject({
      art: 'transport',
      transport_durch: 'eigen',
      einsatz_fahrzeug_id: 9,
      transportmittel: '1/83-1',
    });
  });

  it('Text nach der Wahl geändert: fremdes Rettungsmittel', async () => {
    const user = userEvent.setup();
    zeige();
    await waehle(user, 'Art', 'Transport');
    await user.type(feld(), '1/83');
    await user.click(await screen.findByTitle('1/83-1 · RTW'));
    await user.type(feld(), ' RD');
    expect(screen.getByRole('dialog')).toHaveTextContent('fremdes Rettungsmittel');
    await user.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toMatchObject({ transport_durch: 'fremd', transportmittel: '1/83-1 RD' });
    expect(gesendet[0]).not.toHaveProperty('einsatz_fahrzeug_id');
  });

  it('bietet bisher verwendete und Stamm-Fahrzeuge in eigenen Gruppen an', async () => {
    const user = userEvent.setup();
    zeige();
    await waehle(user, 'Art', 'Transport');
    await user.click(feld());
    expect(await screen.findByText('Bisher verwendet')).toBeInTheDocument();
    expect(screen.getByText('Fahrzeugstamm')).toBeInTheDocument();
    expect(screen.getByTitle('RTW 3/83-2')).toBeInTheDocument();
  });

  it('Transport ohne Rettungsmittel wird nicht gespeichert', async () => {
    const user = userEvent.setup();
    zeige();
    await waehle(user, 'Art', 'Transport');
    await user.click(screen.getByRole('button', { name: 'Erfassen' }));
    expect(await screen.findByText('Rettungsmittel fehlt')).toBeInTheDocument();
    expect(gesendet).toHaveLength(0);
  });
});

describe('VerbleibErfassung — Betreuungsstelle (LFH-674)', () => {
  it('Notunterkunft: Stelle wählen belegt das Ziel vor und sendet die Kennung mit', async () => {
    const user = userEvent.setup();
    const { onErfasst, onSchliessen } = zeige();
    await waehle(user, 'Art', 'Notunterkunft');
    await waehle(user, 'Betreuungsstelle (optional)', 'NU Turnhalle Nord');
    expect(screen.getByLabelText('Ziel')).toHaveValue('NU Turnhalle Nord');

    await user.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toMatchObject({
      art: 'notunterkunft',
      betreuungsstelle_id: 7,
      ziel: 'NU Turnhalle Nord',
    });
    await waitFor(() => expect(onSchliessen).toHaveBeenCalled());
    expect(onErfasst).toHaveBeenCalled();
  });

  it('eigener Text im Ziel bleibt beim Stellenwechsel stehen', async () => {
    const user = userEvent.setup();
    zeige();
    await waehle(user, 'Art', 'Notunterkunft');
    await user.type(screen.getByLabelText('Ziel'), 'Halle 2, Eingang Ost');
    await waehle(user, 'Betreuungsstelle (optional)', 'NU Turnhalle Nord');
    expect(screen.getByLabelText('Ziel')).toHaveValue('Halle 2, Eingang Ost');
  });

  it('ein Stellenwechsel ersetzt eine unveränderte Vorbelegung', async () => {
    const user = userEvent.setup();
    zeige();
    await waehle(user, 'Art', 'Notunterkunft');
    await waehle(user, 'Betreuungsstelle (optional)', 'NU Turnhalle Nord');
    await waehle(user, 'Betreuungsstelle (optional)', 'NU Schule Süd');
    expect(screen.getByLabelText('Ziel')).toHaveValue('NU Schule Süd');
  });

  it('ein Artwechsel weg von der Notunterkunft schickt keinen Verweis mit (sonst 422)', async () => {
    const user = userEvent.setup();
    zeige();
    await waehle(user, 'Art', 'Notunterkunft');
    await waehle(user, 'Betreuungsstelle (optional)', 'NU Turnhalle Nord');
    await waehle(user, 'Art', 'Transport');
    expect(screen.queryByRole('combobox', { name: 'Betreuungsstelle (optional)' })).toBeNull();
    await user.type(screen.getByRole('combobox', { name: /Rettungsmittel/ }), 'RTW 3/83-2');

    await user.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).not.toHaveProperty('betreuungsstelle_id');
    expect(gesendet[0]).toMatchObject({ art: 'transport', status: 'abtransportiert' });
  });

  /**
   * Solange die Freigaben nicht geladen sind, fehlt die Auswahl ohnehin; die Abwesenheit sagt
   * erst etwas, wenn sie nachweislich im Cache stehen — der Gegenfall mit freiem Modul zeigt,
   * dass der Test die Auswahl sonst findet.
   */
  it.each([
    ['frei', {}, true],
    ['ausgeblendet', { betreuung: { sichtbar: false } }, false],
    ['gesperrt', { betreuung: { zugriff: false } }, false],
  ] as const)(
    'Modul Betreuung %s: Auswahl erst nach geladenen Rechten entschieden',
    async (_, o, erwartet) => {
      const user = userEvent.setup();
      freigaben = freigabenFixture(o);
      const { client } = zeige();
      await waehle(user, 'Art', 'Notunterkunft');
      await waitFor(() =>
        expect(client.getQueryState(einsatzKeys.modulFreigaben(1))?.status).toBe('success'),
      );
      if (erwartet) {
        expect(
          await screen.findByRole('combobox', { name: 'Betreuungsstelle (optional)' }),
        ).toBeInTheDocument();
        await waitFor(() => expect(betreuungAbrufe).toBe(1));
      } else {
        expect(screen.queryByRole('combobox', { name: 'Betreuungsstelle (optional)' })).toBeNull();
        expect(betreuungAbrufe).toBe(0);
        expect(screen.getByLabelText('Ziel')).toBeInTheDocument();
      }
    },
  );

  /**
   * Das 403 wird angehalten: vorher steht die Auswahl, danach ist sie weg — ohne Fehlermeldung.
   * Ohne das Anhalten wäre „fehlt" schon vor der Antwort wahr.
   */
  it('ein 403 der Betreuung nimmt die Auswahl weg, ohne Fehler zu melden', async () => {
    const user = userEvent.setup();
    let freigeben!: () => void;
    const gehalten = new Promise<void>((r) => (freigeben = r));
    server.use(
      http.get('/api/incidents/1/care', async () => {
        await gehalten;
        return new HttpResponse(null, { status: 403 });
      }),
    );
    zeige();
    await waehle(user, 'Art', 'Notunterkunft');
    expect(
      await screen.findByRole('combobox', { name: 'Betreuungsstelle (optional)' }),
    ).toBeInTheDocument();
    freigeben();
    await waitFor(() =>
      expect(screen.queryByRole('combobox', { name: 'Betreuungsstelle (optional)' })).toBeNull(),
    );
    expect(screen.queryByText(/konnten nicht geladen werden/)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  // Eine eigene Rolle ohne Schreibrecht in der Betreuung (LLH-2525): die Aufnahme in eine Stelle
  // belegte sie, der Server lehnte mit 403 ab. Die Wahl steht gesperrt mit Grund, der Verbleib
  // geht ohne Stelle.
  it('eigene Rolle ohne Schreibrecht in der Betreuung: Stelle gesperrt mit Grund', async () => {
    const user = userEvent.setup();
    const client = neuerQueryClient();
    client.setQueryData(
      einsatzKeys.einsatz(1),
      einsatzFixture({ id: 1, meine_rechte: ['module:personen:write'] }),
    );
    zeige(client);
    await waehle(user, 'Art', 'Notunterkunft');
    expect(await screen.findByText('ohne Schreibrecht in Betreuung')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Betreuungsstelle (optional)' })).toBeDisabled();
    await user.type(screen.getByLabelText('Ziel'), 'Halle 2');
    await user.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).not.toHaveProperty('betreuungsstelle_id');
  });

  it('ein anderer Fehler der Betreuung ist ein Ausfall und sagt sich am Feld', async () => {
    const user = userEvent.setup();
    server.use(http.get('/api/incidents/1/care', () => new HttpResponse(null, { status: 500 })));
    zeige();
    await waehle(user, 'Art', 'Notunterkunft');
    expect(await screen.findByText(/Stellen konnten nicht geladen werden/)).toBeInTheDocument();
    expect(screen.getByLabelText('Ziel')).toBeInTheDocument();
  });

  it('Artwechsel weg von der Notunterkunft leert eine unveränderte Vorbelegung', async () => {
    const user = userEvent.setup();
    zeige();
    await waehle(user, 'Art', 'Notunterkunft');
    await waehle(user, 'Betreuungsstelle (optional)', 'NU Turnhalle Nord');
    expect(screen.getByLabelText('Ziel')).toHaveValue('NU Turnhalle Nord');
    await waehle(user, 'Art', 'Transport');
    expect(screen.getByLabelText('Ziel')).toHaveValue('');
  });

  it('eine Ablehnung steht im Dialog, die Felder bleiben stehen', async () => {
    const user = userEvent.setup();
    postAntwort = () =>
      HttpResponse.json({ error: 'Die Betreuungsstelle ist storniert' }, { status: 409 });
    const { onSchliessen } = zeige();
    await waehle(user, 'Art', 'Notunterkunft');
    await waehle(user, 'Betreuungsstelle (optional)', 'NU Turnhalle Nord');
    await user.click(screen.getByRole('button', { name: 'Erfassen' }));

    const dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByText('Verbleib nicht erfasst')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Ziel')).toHaveValue('NU Turnhalle Nord');
    expect(onSchliessen).not.toHaveBeenCalled();
  });
});

describe('VerbleibErfassung — Angaben am Verbleib (LLH-1568)', () => {
  it('Entlassung: „Entlassen an“ sichtbar, gegen Rat unter „Weitere Angaben“', async () => {
    const user = userEvent.setup();
    zeige();
    await waehle(user, 'Art', 'Entlassung vor Ort');
    const dialog = screen.getByRole('dialog');
    expect(feldZahl(dialog)).toBe(3);
    await waehle(user, 'Entlassen an', 'Polizei');
    await user.click(within(dialog).getByRole('button', { name: /Weitere Angaben/ }));
    expect(within(dialog).queryByRole('combobox', { name: 'Unterschrift' })).toBeNull();
    expect(within(dialog).queryByLabelText('Einsatznummer Leitstelle')).toBeNull();
    await waehle(user, 'Gegen Rat', 'Transport abgelehnt');
    await waehle(user, 'Unterschrift', 'liegt auf Papier vor');
    await user.click(within(dialog).getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toMatchObject({
      art: 'entlassung',
      entlassen_an: 'polizei',
      gegen_rat: 'transport',
      unterschrift: 'liegt_vor',
    });
  });

  it('fremder Transport: Einsatznummer der Leitstelle unter „Weitere Angaben“', async () => {
    const user = userEvent.setup();
    zeige();
    await waehle(user, 'Art', 'Transport');
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByRole('combobox', { name: /Rettungsmittel/ }), 'RTW 1');
    await user.click(within(dialog).getByRole('button', { name: /Weitere Angaben/ }));
    await user.type(await within(dialog).findByLabelText('Einsatznummer Leitstelle'), '2611-0815');
    await user.click(within(dialog).getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toMatchObject({
      art: 'transport',
      transport_durch: 'fremd',
      leitstelle_einsatznummer: '2611-0815',
    });
    expect(gesendet[0]).not.toHaveProperty('entlassen_an');
  });
});

describe('VerbleibErfassung — Zielklinik des Transportstands (LLH-2552)', () => {
  it('belegt das Ziel bei Transport mit der Zielklinik vor und nimmt sie beim Artwechsel zurück', async () => {
    const user = userEvent.setup();
    renderMitProviders(
      <VerbleibErfassung
        einsatzId={1}
        person={{ id: 2, registrier_nr: 2, transport_zielklinik: 'Klinikum Nord' }}
        onErfasst={vi.fn()}
        onSchliessen={vi.fn()}
      />,
    );
    await waehle(user, 'Art', 'Transport');
    expect(screen.getByLabelText('Ziel')).toHaveValue('Klinikum Nord');
    await waehle(user, 'Art', 'verbleibt vor Ort');
    expect(screen.getByLabelText('Ziel')).toHaveValue('');
  });
});
