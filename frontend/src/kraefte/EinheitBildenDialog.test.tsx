import { describe, expect, it } from 'vitest';
import { EINHEIT_NAME_MAX } from '../api/eingabegrenzen';
import { delay, http, HttpResponse, type HttpHandler } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router';
import { server } from '../test/server';
import { neuerQueryClient, renderMitProviders } from '../test/utils';
import { useState } from 'react';
import EinheitBildenDialog from './EinheitBildenDialog';
import { einsatzFixture } from '../test/fixtures';
import { oeffne, optionenVon, waehle } from '../test/auswahlListe';
import { bestaetigeVerwerfen, findeDialogOhneRueckfrage } from '../test/verwerfen';
import { rechteFuer } from '../test/rechte';

const tmoSprechgruppe = {
  id: 7,
  einsatz_id: 1,
  einsatz_lokal: false,
  bezeichnung: '412_F_DRK',
  betriebsart: 'TMO' as const,
  hinweis: null,
  aktiv: true,
  sortier: 0,
};
const dmoSprechgruppe = {
  id: 8,
  einsatz_id: 1,
  einsatz_lokal: false,
  bezeichnung: 'DMO 31',
  betriebsart: 'DMO' as const,
  hinweis: null,
  aktiv: true,
  sortier: 1,
};

const einsatz = einsatzFixture({ bezeichnung: 'Lage' });
const einheiten = [
  {
    id: 10,
    einsatz_id: 1,
    abschnitt_id: null,
    abschnitt_name: null,
    ueber_einheit_id: null,
    typ_id: 1,
    typ_label: 'Zug',
    name: '1. Zug',
    fuehrer_id: null,
    fuehrer_name: null,
    bemerkung: null,
    sortier: 0,
    soll: { fuehrer: 1, unterfuehrer: 3, mannschaft: 18 },
    ist: { fuehrer: 1, unterfuehrer: 0, mannschaft: 2 },
    ist_kumuliert: { fuehrer: 1, unterfuehrer: 0, mannschaft: 2 },
    personal_mitglieder: [],
    fahrzeug_mitglieder: [],
    material_mitglieder: [],
    sprechgruppen: [tmoSprechgruppe],
  },
];

function handlers(
  rolle = 'einsatzleitung',
  status = 'aktiv',
  sprechgruppen: unknown[] = [tmoSprechgruppe, dmoSprechgruppe],
) {
  return [
    http.get('/api/incidents/1', () =>
      HttpResponse.json({
        ...einsatz,
        meine_rolle: rolle,
        meine_rechte: rechteFuer(rolle),
        status,
      }),
    ),
    // `?aufgeloeste=1` (LLH-1079) liefert getrennt; ohne eigenen Fall gibt es keine aufgelöste.
    http.get('/api/incidents/1/units', ({ request }) =>
      HttpResponse.json(new URL(request.url).searchParams.has('aufgeloeste') ? [] : einheiten),
    ),
    http.get('/api/incidents/1/sectors', () => HttpResponse.json([])),
    http.get('/api/unit-types', () =>
      HttpResponse.json([
        { id: 1, label: 'Zug', soll: { fuehrer: 1, unterfuehrer: 3, mannschaft: 18 }, sortier: 40 },
      ]),
    ),
    http.get('/api/incidents/1/personnel', () => HttpResponse.json([])),
    http.get('/api/incidents/1/vehicles', () => HttpResponse.json([])),
    http.get('/api/incidents/1/material', () => HttpResponse.json([])),
    http.get('/api/incidents/1/talk-groups', () => HttpResponse.json(sprechgruppen)),
    // Ohne aktive Vorlagen zeigt der Dialog „Einheit bilden“ kein Feld „Vorlage“ (LLH-1049).
    http.get('/api/unit-templates', () => HttpResponse.json([])),
  ];
}

/**
 * Bühne des Dialogs: ein Knopf „Einheit bilden“ wie im Kopf der Seite „Kräfte“ (LLH-2542), der
 * den Dialog öffnet. Die Einsatzdaten kommen wie dort aus dem Abruf.
 */
function Buehne() {
  const [offen, setOffen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOffen(true)}>
        Einheit bilden
      </button>
      <EinheitBildenDialog
        einsatzId={1}
        einsatz={{
          ...einsatz,
          meine_rolle: 'einsatzleitung',
          meine_rechte: rechteFuer('einsatzleitung'),
        }}
        offen={offen}
        onSchliessen={() => setOffen(false)}
      />
    </>
  );
}
describe('EinheitBildenDialog · Einheit bilden (LFH-339 · C4, Befund M27)', () => {
  /**
   * „Einheit bilden" schreibt erst beim Absenden: ein Datensatz vor jeder Eingabe hinterließe bei
   * einem Fehlklick eine Platzhalter-Einheit in jedem Baum, jeder Auswahlliste und jeder
   * Stärkeaggregation.
   */
  function bildenHandler() {
    const angelegt: unknown[] = [];
    return {
      angelegt,
      handler: http.post('/api/incidents/1/units', async ({ request }) => {
        const body = await request.json();
        angelegt.push(body);
        return HttpResponse.json({
          ...einheiten[0],
          id: 99,
          name: (body as { name: string }).name,
        });
      }),
    };
  }

  it('öffnet einen Dialog und legt dabei NOCH NICHTS an', async () => {
    const { angelegt, handler } = bildenHandler();
    server.use(...handlers(), handler);
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/einheiten" element={<Buehne />} />
      </Routes>,
      { route: '/einsaetze/1/einheiten', client: neuerQueryClient() },
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Einheit bilden' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(angelegt).toHaveLength(0);
  });

  it('Abbrechen legt nichts an und lässt keinen Wortlaut zurück', async () => {
    const { angelegt, handler } = bildenHandler();
    server.use(...handlers(), handler);
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/einheiten" element={<Buehne />} />
      </Routes>,
      { route: '/einsaetze/1/einheiten', client: neuerQueryClient() },
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Einheit bilden' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Verworfen');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    // Geänderte Eingaben gehen erst nach der Rückfrage verloren (LLH-1755).
    await bestaetigeVerwerfen();

    /**
     * Keine Zusicherung über das Verschwinden des Dialogs: antd hält den Knoten samt
     * `.ant-modal-wrap` für seine Schließanimation im Baum, und die läuft in jsdom nie ab.
     *
     * Geprüft werden die zwei messbaren Aussagen: nichts ist angelegt, und der verworfene Wortlaut
     * ist beim nächsten Öffnen weg (Reset auf jedem Ausweg). Die zweite ist die schärfere — ein
     * stehengebliebener Name legte beim nächsten Mal eine Dublette an.
     */
    expect(angelegt).toHaveLength(0);

    await userEvent.click(screen.getByRole('button', { name: 'Einheit bilden' }));
    const wieder = await findeDialogOhneRueckfrage();
    await waitFor(() => expect(within(wieder).getByLabelText('Name')).toHaveValue(''));
  });

  it('der Name nimmt nicht mehr Zeichen an als der Server (Spec eingabegrenzen)', async () => {
    server.use(...handlers());
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/einheiten" element={<Buehne />} />
      </Routes>,
      { route: '/einsaetze/1/einheiten', client: neuerQueryClient() },
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Einheit bilden' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Name')).toHaveAttribute(
      'maxLength',
      String(EINHEIT_NAME_MAX),
    );
  });

  it('erst das Absenden mit Namen legt an — und nie als „Neue Einheit"', async () => {
    const { angelegt, handler } = bildenHandler();
    server.use(...handlers(), handler);
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/einheiten" element={<Buehne />} />
      </Routes>,
      { route: '/einsaetze/1/einheiten', client: neuerQueryClient() },
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Einheit bilden' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Name'), '2. Zug');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bilden' }));

    await waitFor(() => expect(angelegt).toHaveLength(1));
    expect((angelegt[0] as { name: string }).name).toBe('2. Zug');
    expect(JSON.stringify(angelegt[0])).not.toContain('Neue Einheit');
  });

  it('ohne Namen wird nicht abgesendet', async () => {
    // Gegenprobe: ohne sie wäre „legt erst beim Absenden an" auch grün, wenn der Dialog jede leere
    // Eingabe durchreichte.
    const { angelegt, handler } = bildenHandler();
    server.use(...handlers(), handler);
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/einheiten" element={<Buehne />} />
      </Routes>,
      { route: '/einsaetze/1/einheiten', client: neuerQueryClient() },
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Einheit bilden' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bilden' }));
    // Über die Fehlerklasse, nicht über `role="alert"`: antds Form-Erklärung trägt
    // `.ant-form-item-explain-error` und keine ARIA-Rolle. Die eigentliche Aussage ist die Zeile
    // darunter — der Klick hat nichts angelegt.
    await waitFor(() =>
      expect(dialog.querySelector('.ant-form-item-explain-error')).not.toBeNull(),
    );
    expect(angelegt).toHaveLength(0);
  });
});

/**
 * Ein abgelehntes „Bilden“ nennt seinen Grund im Dialog, kein Toast (LFH-1077,
 * `frontend/AGENTS.md`, „Rückwege und Fehler“).
 */
describe('EinheitBildenDialog · Einheit bilden abgelehnt (LFH-1077)', () => {
  function seite() {
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/einheiten" element={<Buehne />} />
      </Routes>,
      { route: '/einsaetze/1/einheiten', client: neuerQueryClient() },
    );
  }
  async function bilde(name = '2. Zug') {
    await userEvent.click(await screen.findByRole('button', { name: 'Einheit bilden' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Name'), name);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bilden' }));
    return dialog;
  }
  const ablehnen = () =>
    http.post('/api/incidents/1/units', () =>
      HttpResponse.json({ error: 'Name bereits vergeben' }, { status: 409 }),
    );

  it('nennt den Grund im Dialog, behält den Namen und zeigt keinen Toast', async () => {
    server.use(...handlers(), ablehnen());
    seite();
    const dialog = await bilde();

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Name bereits vergeben');
    expect(within(dialog).getByLabelText('Name')).toHaveValue('2. Zug');
    expect(dialog.closest('.ant-zoom-leave')).toBeNull();
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  });

  it('das nächste Absenden räumt den Grund', async () => {
    let erster = true;
    server.use(
      ...handlers(),
      http.post('/api/incidents/1/units', async () => {
        if (erster) {
          erster = false;
          return HttpResponse.json({ error: 'Name bereits vergeben' }, { status: 409 });
        }
        await delay('infinite');
        return HttpResponse.json({});
      }),
    );
    seite();
    const dialog = await bilde();
    await within(dialog).findByRole('alert');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Bilden' }));
    await waitFor(() => expect(within(dialog).queryByRole('alert')).toBeNull());
  });

  it('nach Abbrechen und erneutem Öffnen steht kein alter Grund', async () => {
    server.use(...handlers(), ablehnen());
    seite();
    const dialog = await bilde();
    await within(dialog).findByRole('alert');

    // Kein Warten auf das Verschwinden: rc-dialog friert den Inhalt eines schließenden Dialogs
    // ein, und jsdom beendet die Animation nie.
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    // Geänderte Eingaben gehen erst nach der Rückfrage verloren (LLH-1755).
    await bestaetigeVerwerfen();
    await userEvent.click(screen.getByRole('button', { name: 'Einheit bilden' }));
    const wieder = await findeDialogOhneRueckfrage();
    await waitFor(() => expect(within(wieder).queryByRole('alert')).toBeNull());
  });
});
describe('EinheitBildenDialog · Einheit bilden aus Vorlage (LLH-1049)', () => {
  const vorlage = (id: number, name: string, extra: Record<string, unknown> = {}) => ({
    id,
    name,
    typ_id: 1,
    typ_label: 'Zug',
    aktiv: true,
    ist_demo: false,
    soll_eigen: false,
    sortier: 0,
    fahrzeuge: [],
    personal: [],
    ...extra,
  });
  const vorlagen = [
    vorlage(1, 'Sanitätszug Musterstadt', { ist_demo: true }),
    vorlage(2, 'Rettungsstaffel', { ueber_vorlage_id: 1, ist_demo: true, typ_label: 'Staffel' }),
    vorlage(3, 'Betreuungszug'),
  ];

  function Ort() {
    const ort = useLocation();
    return <div data-testid="ort">{ort.pathname + ort.search}</div>;
  }
  function seite(...abweichungen: HttpHandler[]) {
    const angelegt: unknown[] = [];
    server.use(
      ...abweichungen,
      http.get('/api/unit-templates', () => HttpResponse.json(vorlagen)),
      ...handlers(),
      http.post('/api/incidents/1/units', async ({ request }) => {
        angelegt.push(await request.json());
        return HttpResponse.json({ ...einheiten[0], id: 99 });
      }),
    );
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/einheiten" element={<Buehne />} />
        <Route path="/einsaetze/:id/einheiten/aus-vorlage/:vorlageId" element={<Ort />} />
      </Routes>,
      { route: '/einsaetze/1/einheiten', client: neuerQueryClient() },
    );
    return angelegt;
  }
  async function dialogMitVorlage() {
    await userEvent.click(await screen.findByRole('button', { name: 'Einheit bilden' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('combobox', { name: 'Vorlage' });
    return dialog;
  }

  it('„Vorlage“ ist das erste Feld; Untervorlagen mit Pfad, Demo-Vorlagen hinten', async () => {
    seite();
    const dialog = await dialogMitVorlage();
    const erstes = dialog.querySelector('.ant-form-item');
    expect(within(erstes as HTMLElement).getByRole('combobox', { name: 'Vorlage' })).toBeTruthy();
    await oeffne('Vorlage');
    expect(optionenVon('Vorlage')).toEqual([
      'Betreuungszug',
      'Sanitätszug Musterstadt',
      'Sanitätszug Musterstadt › Rettungsstaffel',
    ]);
  });

  it('mit Vorlage: Name und Typ weichen, „Weiter“ öffnet die Seite und legt nichts an', async () => {
    const angelegt = seite();
    const dialog = await dialogMitVorlage();
    await waehle('Vorlage', 'Sanitätszug Musterstadt › Rettungsstaffel');
    expect(within(dialog).queryByLabelText('Name')).toBeNull();
    expect(within(dialog).queryByRole('combobox', { name: 'Typ' })).toBeNull();
    // Feldbudget (LFH-19): Vorlage und Abschnitt (LLH-2410); die Gegenprobe ohne Vorlage unten.
    expect(dialog.querySelectorAll('.ant-form-item')).toHaveLength(2);
    // Enter-Struktur: ein Select schluckt Enter, also kein Fuß von antd und der Knopf im Formular.
    const weiter = within(dialog).getByRole('button', { name: 'Weiter' });
    expect(dialog.querySelector('.ant-modal-footer')).toBeNull();
    expect(weiter.closest('form')).not.toBeNull();
    await userEvent.click(weiter);
    expect(await screen.findByTestId('ort')).toHaveTextContent(
      '/einsaetze/1/einheiten/aus-vorlage/2',
    );
    expect(angelegt).toHaveLength(0);
  });

  it('ohne Vorlage fragt der Dialog Name, Typ und Abschnitt und bildet wie bisher', async () => {
    const angelegt = seite();
    const dialog = await dialogMitVorlage();
    // Vorlage, Name, Typ, Abschnitt (Gegenprobe zu den zwei Feldern mit Vorlage).
    expect(dialog.querySelectorAll('.ant-form-item')).toHaveLength(4);
    await userEvent.type(within(dialog).getByLabelText('Name'), '2. Zug');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bilden' }));
    await waitFor(() => expect(angelegt).toHaveLength(1));
    expect(angelegt[0]).toEqual({ name: '2. Zug', typ_id: null, abschnitt_id: null });
  });

  it('der gewählte Abschnitt geht mit (LLH-2410)', async () => {
    const angelegt = seite(
      http.get('/api/incidents/1/sectors', () =>
        HttpResponse.json([{ id: 3, einsatz_id: 1, name: 'EA Nord', sortier: 0 }]),
      ),
    );
    const dialog = await dialogMitVorlage();
    await userEvent.type(within(dialog).getByLabelText('Name'), '2. Zug');
    await waehle('Abschnitt', 'EA Nord');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bilden' }));
    await waitFor(() => expect(angelegt).toHaveLength(1));
    expect(angelegt[0]).toEqual({ name: '2. Zug', typ_id: null, abschnitt_id: 3 });
  });

  it('mit Vorlage reicht „Weiter“ den Abschnitt an die Seite weiter (LLH-2410)', async () => {
    seite(
      http.get('/api/incidents/1/sectors', () =>
        HttpResponse.json([{ id: 6, einsatz_id: 1, name: 'EA Nord', sortier: 0 }]),
      ),
    );
    const dialog = await dialogMitVorlage();
    await waehle('Vorlage', 'Betreuungszug');
    await waehle('Abschnitt', 'EA Nord');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Weiter' }));
    expect(await screen.findByTestId('ort')).toHaveTextContent(
      '/einsaetze/1/einheiten/aus-vorlage/3?abschnitt=6',
    );
  });

  it('ein fehlender Abschnitt lässt sich im Dialog anlegen (LLH-2410)', async () => {
    let body: unknown;
    const angelegt = seite(
      http.post('/api/incidents/1/sectors', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(
          { id: 8, einsatz_id: 1, name: 'EA West', sortier: 0 },
          { status: 201 },
        );
      }),
    );
    const dialog = await dialogMitVorlage();
    await userEvent.type(within(dialog).getByLabelText('Name'), '2. Zug');
    await userEvent.type(within(dialog).getByRole('combobox', { name: 'Abschnitt' }), 'EA West');
    await waehle('Abschnitt', '„EA West“ als Abschnitt anlegen');
    await waitFor(() => expect(body).toEqual({ name: 'EA West' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bilden' }));
    await waitFor(() => expect(angelegt).toHaveLength(1));
    expect(angelegt[0]).toEqual({ name: '2. Zug', typ_id: null, abschnitt_id: 8 });
  });

  it('ohne aktive Vorlage fehlt das Feld', async () => {
    server.use(...handlers());
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/einheiten" element={<Buehne />} />
      </Routes>,
      { route: '/einsaetze/1/einheiten', client: neuerQueryClient() },
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Einheit bilden' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByLabelText('Name');
    expect(within(dialog).queryByRole('combobox', { name: 'Vorlage' })).toBeNull();
    // Name, Typ und Abschnitt (LLH-2410).
    expect(dialog.querySelectorAll('.ant-form-item')).toHaveLength(3);
  });
});
