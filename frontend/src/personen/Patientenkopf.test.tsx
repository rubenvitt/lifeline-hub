import { delay, http, HttpResponse } from 'msw';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { einsatzKeys } from '../api/queryKeys';
import { PERSON_ZUSTAND_MAX, VERLAUFSNOTIZ_MAX } from '../api/eingabegrenzen';
import type { Massnahme, PersonDetail, Verletzung } from '../api/types';
import { benutzerFixture, einsatzFixture, freigabenFixture } from '../test/fixtures';
import { EinsatzPfadeProvider, GERAET_BETREUUNG_PFADE } from '../routing/EinsatzPfade';
import { meHandler, server } from '../test/server';
import { setzeViewportBreite } from '../test/viewport';
import {
  queueLeerenFuerTests,
  schreibaktionEinreihen,
  schreibaktionenLaden,
} from '../offline/queue';
import { renderMitProviders, setzeOnline } from '../test/utils';
import { erzeugeQueryClient } from '../api/queryClient';
import {
  OHNE_VERBINDUNG_NICHT_AENDERBAR,
  meldeServerErreichbar,
  verbindungZuruecksetzenFuerTests,
} from '../offline/verbindung';
import Patientenkopf, { AUFHEBEN_OHNE_NETZ } from './Patientenkopf';
import { PAT_OHNE_NETZ } from './PatKennzeichen';
import { EINHEIT_OHNE_NETZ } from './VersorgtVon';
import { oeffne, optionenVon, waehle } from '../test/auswahlListe';
import { cssForm } from '../test/cssForm';
import dayjs, { type Dayjs } from 'dayjs';
import { MONATE_DTG } from '../anzeige/zeitDarstellung';
import { alsBackendZeit } from '../anzeige/zeitEingabe';

/**
 * Der Patientenkopf (LLH-1094, Spec `personen-detail`): die Patientenfragen auf einen Blick, Sichten,
 * Verbleib und Notiz ohne Dialog. Die Seite prüft Aufbau und Ladehoheit, hier geht es um Inhalt und
 * Bedienung des Bausteins.
 */
const basis = {
  id: 10,
  einsatz_id: 1,
  registrier_nr: 12,
  status: 'betroffen',
  name: null,
  vorname: null,
  geschlecht: 'maennlich',
  geburtsdatum: null,
  alter_geschaetzt: 45,
  herkunft_adresse: null,
  antreff_ort: 'Brücke',
  melder_kontakt: null,
  notiz: null,
  zustand: 'Verdacht auf Hüftfraktur',
  erfasst_at: '2026-10-18 08:00:00',
  erfasst_von: 1,
  geaendert_at: '2026-10-18 08:00:00',
  geaendert_von: 1,
  storniert_at: null,
  versorgung: 'offen',
  aktuelle_sichtung: 'sk2',
  aktuelle_sichtung_at: '2026-10-18 09:18:00',
  aktueller_verbleib: null,
  aktuelle_uhs_id: 3,
  aktueller_platz_id: null,
  sichtungen: [
    {
      id: 1,
      einsatz_id: 1,
      person_id: 10,
      kategorie: 'sk2',
      gesichtet_at: '2026-10-18 09:18:00',
      gesichtet_von: 1,
      bestaetigt_name: 'Dr. A. Muster',
    },
  ],
  notizen: [
    {
      id: 4,
      einsatz_id: 1,
      person_id: 10,
      text: 'Schmerzmittel verweigert',
      erfasst_at: '2026-10-18 09:30:00',
      erfasst_von: 1,
    },
  ],
  verbleib: [],
  abgleiche: [],
  transporte: [],
  massnahmen: [],
  verletzungen: [],
  gueltige_pzc_liste: 'ost-1.1',
  anlaesse: [],
  aufenthalt: {
    uhs_id: 3,
    uhs_bezeichnung: 'Turnhalle',
    platz_id: null,
    platz_bezeichnung: null,
    seit: '2026-10-18 09:05:00',
  },
} as PersonDetail;

const aufenthaltVon = (kopf: HTMLElement) =>
  kopf.querySelector<HTMLElement>('[data-lfh="aufenthalt"]')!;

function zeige(person: Partial<PersonDetail> = {}, props: Record<string, unknown> = {}) {
  const onGeschrieben = vi.fn();
  const { client } = renderMitProviders(
    <Patientenkopf
      einsatzId={1}
      person={{ ...basis, ...person } as PersonDetail}
      darfSchreiben
      onGeschrieben={onGeschrieben}
      {...props}
    />,
  );
  return {
    onGeschrieben,
    client,
    kopf: screen.getByRole('region', { name: 'Patientenkopf' }),
  };
}

let gesendet: { pfad: string; body: unknown }[];
beforeEach(() => {
  gesendet = [];
  server.use(
    // Das Maßnahmen-Paneel liest den Einsatzbeginn (LLH-2423); hier liegt er weit zurück.
    http.get('/api/incidents/1', () => HttpResponse.json(einsatzFixture())),
    http.get('/api/incidents/1/persons/hospitals', () => HttpResponse.json([])),
    http.get('/api/incidents/1/persons/transport-means', () =>
      HttpResponse.json({ im_einsatz: [], bisher: [], stamm: [] }),
    ),
    http.post('/api/incidents/1/persons/10/:was', async ({ request, params }) => {
      gesendet.push({ pfad: String(params.was), body: await request.json() });
      return HttpResponse.json({ id: 99 }, { status: 201 });
    }),
  );
});

describe('Patientenkopf — lesen (LLH-1094)', () => {
  it('beantwortet Sichtung, Zustand / Verdacht, Aufenthalt und letzte Notiz', () => {
    const { kopf } = zeige();
    expect(within(kopf).getByText(/SK II · schwer/)).toBeInTheDocument();
    expect(kopf.querySelector('[data-lfh="sichtung-zeit"]')?.textContent).toMatch(
      /gesichtet .+ · .+ · bestätigt: Dr\. A\. Muster/,
    );
    expect(within(kopf).getByText('Zustand / Verdacht')).toBeInTheDocument();
    expect(kopf.querySelector('[data-lfh="aufenthalt"]')?.textContent).toMatch(
      /^Turnhalle · Wartebereich · seit /,
    );
    expect(within(kopf).getByText(/Schmerzmittel verweigert/)).toBeInTheDocument();
  });

  it('nennt den Platz, wenn die Person auf einem liegt', () => {
    const { kopf } = zeige({
      aufenthalt: { ...basis.aufenthalt!, platz_id: 7, platz_bezeichnung: 'Behandlungsplatz 2' },
    });
    expect(kopf.querySelector('[data-lfh="aufenthalt"]')?.textContent).toMatch(
      /^Turnhalle · Behandlungsplatz 2/,
    );
  });

  it('die UHS des Aufenthalts führt auf ihre Seite (LLH-2275)', () => {
    const { kopf } = zeige();
    expect(within(aufenthaltVon(kopf)).getByRole('link', { name: 'Turnhalle' })).toHaveAttribute(
      'href',
      '/einsaetze/1/unfallhilfsstellen/3',
    );
  });

  it('ohne Zugriff auf das Modul UHS bleibt die UHS des Aufenthalts Text (LLH-2275)', async () => {
    server.use(
      http.get('/api/incidents/1/module-access', () =>
        HttpResponse.json(freigabenFixture({ unfallhilfsstellen: { zugriff: false } })),
      ),
    );
    const { client, kopf } = zeige();
    await waitFor(() =>
      expect(client.getQueryState(einsatzKeys.modulFreigaben(1))?.status).toBe('success'),
    );
    expect(aufenthaltVon(kopf).textContent).toMatch(/^Turnhalle · Wartebereich/);
    expect(within(aufenthaltVon(kopf)).queryByRole('link')).toBeNull();
  });

  it('zeigt nach dem Abtransport den Verbleib statt des Aufenthalts', () => {
    const { kopf } = zeige({
      aufenthalt: null,
      aktuelle_uhs_id: null,
      verbleib: [
        {
          id: 2,
          einsatz_id: 1,
          person_id: 10,
          art: 'transport',
          ziel: 'KH Mitte',
          transportmittel: 'RTW 1-83-1',
          zeitpunkt_at: '2026-10-18 10:40:00',
          erfasst_von: 1,
        },
      ],
    });
    expect(within(kopf).getByText('Verbleib')).toBeInTheDocument();
    expect(kopf.querySelector('[data-lfh="aufenthalt"]')?.textContent).toMatch(
      /^Transport → KH Mitte \(RTW 1-83-1\)/,
    );
  });

  describe('Verbleib „Notunterkunft“ führt auf die Stelle (LLH-1347)', () => {
    const inStelle = {
      aufenthalt: null,
      aktuelle_uhs_id: null,
      verbleib: [
        {
          id: 5,
          einsatz_id: 1,
          person_id: 10,
          art: 'notunterkunft' as const,
          ziel: 'NU Turnhalle Nord',
          transportmittel: null,
          betreuungsstelle_id: 8,
          zeitpunkt_at: '2026-10-18 10:40:00',
          erfasst_von: 1,
        },
      ],
    };

    it('mit Stelle ist der Verbleib ein Link auf deren Seite', async () => {
      const { kopf } = zeige(inStelle);
      const link = await within(kopf).findByRole('link', {
        name: 'Notunterkunft → NU Turnhalle Nord',
      });
      expect(link).toHaveAttribute('href', '/einsaetze/1/betreuung/8');
    });

    it('ohne Stelle bleibt der Verbleib Text', () => {
      const { kopf } = zeige({
        ...inStelle,
        verbleib: [{ ...inStelle.verbleib[0], betreuungsstelle_id: null }],
      });
      expect(kopf.querySelector('[data-lfh="aufenthalt"]')?.textContent).toMatch(
        /^Notunterkunft → NU Turnhalle Nord · /,
      );
      // Nur der Verbleib: die Zeile „Rettungsmittel“ (LLH-1573) springt eigens.
      expect(within(aufenthaltVon(kopf)).queryByRole('link')).toBeNull();
    });

    it('ohne Zugriff auf das Modul Betreuung entfällt der Link, der Text bleibt', async () => {
      server.use(
        http.get('/api/incidents/1/module-access', () =>
          HttpResponse.json(freigabenFixture({ betreuung: { zugriff: false } })),
        ),
      );
      const { client } = renderMitProviders(
        <Patientenkopf
          einsatzId={1}
          person={{ ...basis, ...inStelle } as PersonDetail}
          darfSchreiben
        />,
      );
      await waitFor(() =>
        expect(client.getQueryState(einsatzKeys.modulFreigaben(1))?.status).toBe('success'),
      );
      const kopf = screen.getByRole('region', { name: 'Patientenkopf' });
      expect(kopf.querySelector('[data-lfh="aufenthalt"]')?.textContent).toMatch(
        /^Notunterkunft → NU Turnhalle Nord · /,
      );
      // Nur der Verbleib: die Zeile „Rettungsmittel“ (LLH-1573) springt eigens.
      expect(within(aufenthaltVon(kopf)).queryByRole('link')).toBeNull();
    });

    it('am Gerät kein Sprung: dort gibt es keine Stellenseite', () => {
      renderMitProviders(
        <EinsatzPfadeProvider pfade={GERAET_BETREUUNG_PFADE}>
          <Patientenkopf
            einsatzId={1}
            person={{ ...basis, ...inStelle } as PersonDetail}
            darfSchreiben
          />
        </EinsatzPfadeProvider>,
      );
      const kopf = screen.getByRole('region', { name: 'Patientenkopf' });
      expect(kopf.querySelector('[data-lfh="aufenthalt"]')?.textContent).toMatch(
        /^Notunterkunft → NU Turnhalle Nord · /,
      );
      // Nur der Verbleib: die Zeile „Rettungsmittel“ (LLH-1573) springt eigens.
      expect(within(aufenthaltVon(kopf)).queryByRole('link')).toBeNull();
    });
  });

  it('nennt eine ungesichtete Person „ungesichtet“', () => {
    const { kopf } = zeige({ aktuelle_sichtung: null, aktuelle_sichtung_at: null, sichtungen: [] });
    expect(within(kopf).getByRole('button', { name: 'Sichten, bisher ungesichtet' })).toBeVisible();
    expect(kopf.querySelector('[data-lfh="sichtung-zeit"]')).toBeNull();
  });

  it('zeigt eine verstorbene Person mit Sichtung und Verbleib des Leichnams', () => {
    const { kopf } = zeige({
      status: 'verstorben',
      aktuelle_sichtung: 'tot',
      aufenthalt: null,
      aktuelle_uhs_id: null,
      verbleib: [
        {
          id: 3,
          einsatz_id: 1,
          person_id: 10,
          art: 'verstorben',
          ziel: null,
          transportmittel: null,
          zeitpunkt_at: '2026-10-18 11:00:00',
          erfasst_von: 1,
        },
      ],
    } as Partial<PersonDetail>);
    expect(
      within(kopf).getByRole('button', { name: /^Nachsichten, aktuell .*verstorben/ }),
    ).toBeVisible();
    expect(kopf.querySelector('[data-lfh="aufenthalt"]')?.textContent).toMatch(
      /^Verbleib des Leichnams · /,
    );
  });

  it('bietet an einer stornierten Person keine Bedienung an, zeigt aber den Inhalt', () => {
    const { kopf } = zeige({ storniert_at: '2026-10-18 12:00:00' });
    expect(within(kopf).queryAllByRole('button')).toHaveLength(0);
    expect(within(kopf).queryByRole('textbox')).toBeNull();
    expect(within(kopf).getByText(/SK II · schwer/)).toBeInTheDocument();
    expect(within(kopf).getByText(/Schmerzmittel verweigert/)).toBeInTheDocument();
  });

  it.each([
    ['ohne Schreibrecht', { darfSchreiben: false }],
    ['in der Lesefassung', { modus: 'lesen' }],
  ])('bietet %s keine Bedienung an', (_fall, props) => {
    const { kopf } = zeige({}, props);
    expect(within(kopf).queryAllByRole('button')).toHaveLength(0);
    expect(within(kopf).queryByRole('textbox')).toBeNull();
    expect(within(kopf).getByText('Verdacht auf Hüftfraktur')).toBeInTheDocument();
  });
});

describe('Patientenkopf — Bedienung ohne Dialog (LLH-1094)', () => {
  it('sichtet nach: Sichtung tippen, Fläche, Übernehmen — kein Dialog', async () => {
    const { kopf, onGeschrieben } = zeige();
    await userEvent.click(
      within(kopf).getByRole('button', { name: /^Nachsichten, aktuell SK II/ }),
    );
    const paneel = screen.getByRole('region', { name: 'Sichtung erfassen' });
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(within(paneel).getByRole('radio', { name: /^SK I,/ }));
    await userEvent.click(within(paneel).getByRole('button', { name: 'Übernehmen' }));
    await waitFor(() => expect(onGeschrieben).toHaveBeenCalledTimes(1));
    expect(gesendet).toEqual([
      { pfad: 'triage', body: { kategorie: 'sk1', notiz: null, client_id: expect.any(String) } },
    ]);
    // Online ohne Erfassungszeit: der Server nimmt seine Uhr (LLH-1138).
    expect(gesendet[0].body).not.toHaveProperty('zeitpunkt_at');
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Sichtung erfassen' })).toBeNull(),
    );
  });

  it('lässt eine Ablehnung im Paneel stehen, die Eingabe bleibt', async () => {
    server.use(
      http.post('/api/incidents/1/persons/10/triage', () =>
        HttpResponse.json({ error: 'Person ist storniert' }, { status: 409 }),
      ),
    );
    const { kopf, onGeschrieben } = zeige();
    await userEvent.click(within(kopf).getByRole('button', { name: /^Nachsichten/ }));
    const paneel = screen.getByRole('region', { name: 'Sichtung erfassen' });
    await userEvent.click(within(paneel).getByRole('radio', { name: /^SK III,/ }));
    await userEvent.click(within(paneel).getByRole('button', { name: 'Übernehmen' }));
    expect(await within(paneel).findByText(/Person ist storniert/)).toBeInTheDocument();
    expect(within(paneel).getByRole('radio', { name: /^SK III,/ })).toBeChecked();
    expect(onGeschrieben).not.toHaveBeenCalled();
    // Die übrigen Bedienungen des Kopfs bleiben bedienbar.
    expect(within(kopf).getByRole('button', { name: 'Verbleib erfassen' })).toBeEnabled();
  });

  it('klappt „Verbleib erfassen“ als Paneel auf und sendet die Art', async () => {
    const { kopf, onGeschrieben } = zeige();
    await userEvent.click(within(kopf).getByRole('button', { name: 'Verbleib erfassen' }));
    const paneel = screen.getByRole('region', { name: 'Verbleib erfassen' });
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(within(paneel).getByRole('combobox', { name: 'Art' }));
    await userEvent.click(await screen.findByTitle('Transport'));
    await userEvent.type(
      within(paneel).getByRole('combobox', { name: /Rettungsmittel/ }),
      'RTW 3/83-2',
    );
    await userEvent.type(within(paneel).getByLabelText('Ziel'), 'KH Mitte');
    await userEvent.click(within(paneel).getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(onGeschrieben).toHaveBeenCalledTimes(1));
    expect(gesendet[0]).toMatchObject({
      pfad: 'whereabouts',
      body: { art: 'transport', ziel: 'KH Mitte', transport_durch: 'fremd' },
    });
  });

  it('quittiert die Übergabe eines Eigentransports als Paneel (LLH-1332)', async () => {
    const { kopf, onGeschrieben } = zeige({
      aufenthalt: null,
      versorgung: 'unterwegs',
      aktuelles_einsatz_fahrzeug_id: 9,
      aktuelles_verbleib_ziel: 'KH Mitte',
      aktueller_verbleib: 'Eigentransport 1/83-1 → KH Mitte',
    });
    await userEvent.click(within(kopf).getByRole('button', { name: 'Übergabe quittieren' }));
    const paneel = screen.getByRole('region', { name: 'Übergabe quittieren' });
    expect(within(paneel).getByLabelText('Ziel')).toHaveValue('KH Mitte');
    await userEvent.click(within(paneel).getByRole('button', { name: 'Übergabe quittieren' }));
    await waitFor(() => expect(onGeschrieben).toHaveBeenCalledTimes(1));
    expect(gesendet[0]).toMatchObject({
      pfad: 'whereabouts',
      body: {
        art: 'transport',
        transport_durch: 'eigen',
        einsatz_fahrzeug_id: 9,
        status: 'uebergeben',
        ziel: 'KH Mitte',
      },
    });
  });

  it('bietet „Übergabe quittieren“ nur an, solange der Patient unterwegs ist', () => {
    const { kopf } = zeige();
    expect(within(kopf).queryByRole('button', { name: 'Übergabe quittieren' })).toBeNull();
  });

  it('legt eine Notiz über die Eingabezeile an', async () => {
    const { onGeschrieben } = zeige();
    await userEvent.type(screen.getByRole('textbox', { name: 'Verlaufsnotiz' }), 'Infusion läuft');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(onGeschrieben).toHaveBeenCalledTimes(1));
    expect(gesendet).toEqual([
      { pfad: 'notes', body: { text: 'Infusion läuft', client_id: expect.any(String) } },
    ]);
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Verlaufsnotiz' })).toHaveValue(''),
    );
  });

  /** Hält die Antwort auf die Sichtung zurück, bis der Test sie freigibt. */
  function verzoegereSichtung(antwort: () => Response) {
    let freigeben!: () => void;
    const freigabe = new Promise<void>((r) => {
      freigeben = r;
    });
    server.use(
      http.post('/api/incidents/1/persons/10/triage', async () => {
        await freigabe;
        return antwort();
      }),
    );
    return () => freigeben();
  }

  async function sichteBisSpeichern(kopf: HTMLElement, kategorie: RegExp) {
    await userEvent.click(within(kopf).getByRole('button', { name: /^Nachsichten/ }));
    const paneel = screen.getByRole('region', { name: 'Sichtung erfassen' });
    await userEvent.click(within(paneel).getByRole('radio', { name: kategorie }));
    const uebernehmen = within(paneel).getByRole('button', { name: 'Übernehmen' });
    await userEvent.click(uebernehmen);
    await waitFor(() => expect(uebernehmen).toHaveClass('ant-btn-loading'));
    return paneel;
  }

  it('sperrt den Wechsel, solange die Sichtung speichert, und zeigt eine Ablehnung danach im Paneel', async () => {
    const freigeben = verzoegereSichtung(() =>
      HttpResponse.json({ error: 'Person ist storniert' }, { status: 409 }),
    );
    const { kopf, onGeschrieben } = zeige();
    const paneel = await sichteBisSpeichern(kopf, /^SK III,/);
    const ausloeser = within(kopf).getByRole('button', { name: /^Nachsichten/ });
    await userEvent.click(within(kopf).getByRole('button', { name: 'Verbleib erfassen' }));
    await userEvent.click(ausloeser);
    expect(screen.queryByRole('region', { name: 'Verbleib erfassen' })).toBeNull();
    expect(screen.getByRole('region', { name: 'Sichtung erfassen' })).toBe(paneel);
    expect(ausloeser).toBeDisabled();
    expect(within(kopf).getByRole('button', { name: 'Verbleib erfassen' })).toBeDisabled();

    freigeben();
    expect(await within(paneel).findByText(/Person ist storniert/)).toBeInTheDocument();
    expect(onGeschrieben).not.toHaveBeenCalled();
    expect(within(kopf).getByRole('button', { name: 'Verbleib erfassen' })).toBeEnabled();
    expect(ausloeser).toBeEnabled();
  });

  it('schließt nach gespeicherter Sichtung nur das eigene Paneel', async () => {
    const freigeben = verzoegereSichtung(() => HttpResponse.json({ id: 99 }, { status: 201 }));
    const { kopf, onGeschrieben } = zeige();
    await sichteBisSpeichern(kopf, /^SK I,/);
    // Ginge der Verbleib jetzt auf, schlösse ihn der späte Erfolg samt Eingabe.
    await userEvent.click(within(kopf).getByRole('button', { name: 'Verbleib erfassen' }));
    expect(screen.queryByRole('region', { name: 'Verbleib erfassen' })).toBeNull();

    freigeben();
    await waitFor(() => expect(onGeschrieben).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Sichtung erfassen' })).toBeNull(),
    );
    // Danach geht der Verbleib wieder auf, und nichts Spätes schließt ihn.
    await userEvent.click(within(kopf).getByRole('button', { name: 'Verbleib erfassen' }));
    const verbleib = screen.getByRole('region', { name: 'Verbleib erfassen' });
    await userEvent.type(within(verbleib).getByLabelText('Ziel'), 'KH Mitte');
    expect(screen.getByRole('region', { name: 'Verbleib erfassen' })).toBe(verbleib);
    expect(within(verbleib).getByLabelText('Ziel')).toHaveValue('KH Mitte');
  });

  it('nimmt die Aufenthalts-Handlungen der Seite auf', () => {
    const { kopf } = zeige({}, { aufenthaltAktionen: <button type="button">Verlegen</button> });
    expect(within(kopf).getByRole('button', { name: 'Verlegen' })).toBeVisible();
  });

  it('bietet an der Betreuungsstelle kein Sichten an', () => {
    const { kopf } = zeige({}, { darfSichten: false });
    expect(within(kopf).queryByRole('button', { name: /Sichten/ })).toBeNull();
    expect(within(kopf).getByText(/SK II · schwer/)).toBeInTheDocument();
  });
});

/** Eine Maßnahme der Fixture; `aufgehoben` setzt `aufgehoben_at`. */
function massnahme(id: number, art: Massnahme['art'], um: string, aufgehoben = false): Massnahme {
  return {
    id,
    einsatz_id: 1,
    person_id: 10,
    art,
    zeitpunkt_at: `2026-10-18 ${um}:00`,
    erfasst_at: `2026-10-18 ${um}:00`,
    erfasst_von: 1,
    aufgehoben_at: aufgehoben ? '2026-10-18 11:00:00' : null,
  };
}

function verletzung(
  id: number,
  region: Verletzung['region'],
  art: Verletzung['art'],
  aufgehoben = false,
  ansicht: Verletzung['ansicht'] = 'vorn',
): Verletzung {
  return {
    id,
    einsatz_id: 1,
    person_id: 10,
    ansicht,
    region,
    art,
    zeitpunkt_at: '2026-10-18 09:40:00',
    erfasst_at: '2026-10-18 09:40:00',
    erfasst_von: 1,
    aufgehoben_at: aufgehoben ? '2026-10-18 10:00:00' : null,
  };
}

/** Der volle PAT-Kern aus dem Szenario der Spec (`personen-detail`, „Voller PAT-Kern“). */
const vollerKern: Partial<PersonDetail> = {
  pat_nummer: 'A-4711',
  kontamination: true,
  transport_prioritaet: 'dringlich',
  transport_art: 'liegend',
  transport_fachrichtung: 'unfallchirurgie',
  transport_at: '2026-10-18 09:50:00',
  // Jüngste Durchführung zuerst, wie der Server liefert; die aufgehobene zählt nicht.
  massnahmen: [
    massnahme(6, 'sauerstoff', '10:20'),
    massnahme(5, 'infusion', '10:10', true),
    massnahme(4, 'zugang', '10:00'),
    massnahme(3, 'analgesie', '09:55'),
    massnahme(2, 'immobilisation', '09:45'),
    massnahme(1, 'blutstillung', '09:30'),
  ],
  // Erfassungsfolge; Nummer 2 ist aufgehoben und lässt eine Lücke.
  verletzungen: [
    verletzung(1, 'unterarm_l', 'fraktur_verdacht'),
    verletzung(2, 'kopf', 'wunde_blutung', true),
    verletzung(3, 'thorax', 'prellung_schwellung'),
    verletzung(4, 'ruecken', 'schmerz', false, 'hinten'),
    verletzung(5, 'fuss_r', 'verbrennung'),
  ],
};

describe('Patientenkopf — voller PAT-Kern (LLH-1324/1325/1326/1113, design.md D14)', () => {
  it('nennt PAT-Nummer und „kontaminiert“ in der Kopfzeile', () => {
    const { kopf } = zeige(vollerKern, { darfSchreiben: false });
    const zeile = kopf.querySelector<HTMLElement>('[data-lfh="patientenkopf-zeile"]');
    expect(zeile).not.toBeNull();
    expect(within(zeile!).getByText('PAT A-4711')).toBeInTheDocument();
    expect(within(zeile!).getByText('kontaminiert')).toBeInTheDocument();
  });

  it('teilt das Raster ab lg in zwei Spalten: links Lage, rechts Aufenthalt und Behandlung', () => {
    const { kopf } = zeige(vollerKern, { darfSchreiben: false });
    const spalten = kopf.querySelectorAll<HTMLElement>('dl[data-lfh="datenraster"]');
    expect(spalten).toHaveLength(2);
    const begriffe = [...spalten].map((dl) =>
      [...dl.querySelectorAll('dt')].map((dt) => dt.textContent),
    );
    // LLH-2420: der Aufenthalt steht rechts, jede Spalte nur so hoch wie ihr Inhalt.
    expect(begriffe).toEqual([
      ['Sichtung', 'Zustand / Verdacht', 'Transport'],
      ['Aufenthalt', 'Maßnahmen', 'Verletzungen', 'Letzte Notiz'],
    ]);
    const huelle = spalten[0].parentElement!;
    expect(huelle.style.alignItems).toBe('start');
    expect(huelle.style.gridTemplateColumns).toBe(
      cssForm('grid-template-columns', 'repeat(2, minmax(0, 1fr))'),
    );
  });

  it('stapelt die Spalten unter lg, die Lage zuerst', () => {
    setzeViewportBreite(800);
    const { kopf } = zeige(vollerKern, { darfSchreiben: false });
    const spalten = kopf.querySelectorAll<HTMLElement>('dl[data-lfh="datenraster"]');
    expect(spalten[0].parentElement!.style.gridTemplateColumns).toBe(
      cssForm('grid-template-columns', 'minmax(0, 1fr)'),
    );
    expect(spalten[0].querySelector('dt')?.textContent).toBe('Sichtung');
  });

  it('zeigt den Transportstand mit Priorität, Art und Fachrichtung', () => {
    const { kopf } = zeige(vollerKern, { darfSchreiben: false });
    expect(kopf.querySelector('[data-lfh="transport"]')?.textContent).toMatch(
      /^dringlich · liegend · Unfallchirurgie/,
    );
  });

  it('kürzt die Maßnahmen auf drei gültige und nennt die übrigen', () => {
    const { kopf } = zeige(vollerKern, { darfSchreiben: false });
    const liste = within(kopf).getByRole('list', { name: 'Maßnahmen' });
    const zeilen = within(liste)
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(zeilen).toHaveLength(3);
    expect(zeilen[0]).toMatch(/^Sauerstoff · /);
    expect(zeilen[1]).toMatch(/^Zugang · /);
    expect(zeilen[2]).toMatch(/^Analgesie · /);
    // Fünf gültige, drei stehen: die aufgehobene Infusion zählt nicht mit.
    expect(within(kopf).getByText('+ 2 weitere')).toBeInTheDocument();
    expect(liste.textContent).not.toContain('Infusion');
  });

  it('nummeriert die Verletzungen fest nach Erfassung, Aufgehobene lassen eine Lücke', () => {
    const { kopf } = zeige(vollerKern, { darfSchreiben: false });
    const liste = within(kopf).getByRole('list', { name: 'Verletzungen' });
    const zeilen = within(liste)
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    // Die jüngsten zuerst (gleiche Zeit: die spätere Erfassung), jede mit ihrer festen Nummer.
    expect(zeilen).toEqual([
      '5 Fuß rechts, vorn · Verbrennung · 181140',
      '4 Rücken, hinten · Schmerz · 181140',
      '3 Thorax, vorn · Prellung/Schwellung · 181140',
    ]);
    expect(within(kopf).getByText('+ 1 weitere')).toBeInTheDocument();
  });

  it('nennt leere Angaben in einem Satz „Ohne Angabe“, ohne Kopfzeile und ohne Kästen', () => {
    const { kopf } = zeige({}, { darfSchreiben: false });
    expect(kopf.querySelector('[data-lfh="patientenkopf-zeile"]')).toBeNull();
    for (const leer of ['anlass', 'transport', 'massnahmen', 'verletzungen']) {
      expect(kopf.querySelector(`[data-lfh="${leer}"]`)).toBeNull();
    }
    expect(within(kopf).queryByText('keine')).toBeNull();
    expect(kopf.querySelector('[data-lfh="kopf-ohne-angabe"]')).toHaveTextContent(
      'Ohne Angabe: Anlass, Transport, Maßnahmen, Verletzungen',
    );
    expect(within(kopf).queryByText(/weitere/)).toBeNull();
  });

  it('sammelt bedienbar leere Angaben als „+ Etikett“ in EINER Zeile (LLH-2420)', () => {
    const { kopf } = zeige();
    const zeile = kopf.querySelector<HTMLElement>('[data-lfh="kopf-ohne-angabe"]')!;
    expect(zeile).not.toBeNull();
    const knoepfe = within(zeile).getAllByRole('button');
    expect(knoepfe.map((k) => k.textContent)).toEqual([
      '+ Anlass',
      '+ Versorgt von',
      '+ Transport',
      '+ Maßnahme',
      '+ Verletzung',
      '+ PAT-Nummer',
      '+ Kontamination',
    ]);
    // Der Name nennt die Handlung wie vorher, sichtbar steht das kurze Etikett.
    expect(within(zeile).getByRole('button', { name: 'Maßnahme erfassen' })).toBeInTheDocument();
    expect(within(zeile).getByRole('button', { name: 'PAT-Nummer eintragen' })).toBeInTheDocument();
    // Die Kopfzeile über dem Raster trägt nur gesetzte Kennzeichen.
    expect(kopf.querySelector('[data-lfh="patientenkopf-zeile"]')).toBeNull();
  });

  it('eine gesetzte Angabe verlässt die Zeile und steht an ihrem Platz', () => {
    const { kopf } = zeige(vollerKern);
    const zeile = kopf.querySelector<HTMLElement>('[data-lfh="kopf-ohne-angabe"]');
    for (const name of ['Transport festlegen', 'Maßnahme erfassen', 'PAT-Nummer eintragen']) {
      expect(zeile ? within(zeile).queryByRole('button', { name }) : null).toBeNull();
    }
    const massnahmen = kopf.querySelector<HTMLElement>('[data-lfh="massnahmen"]')!.parentElement!;
    expect(within(massnahmen).getByRole('button', { name: 'Maßnahme erfassen' })).toHaveTextContent(
      '+ Maßnahme',
    );
  });

  it('zeigt „nicht kontaminiert“ nicht als Marke', () => {
    const { kopf } = zeige({ kontamination: false }, { darfSchreiben: false });
    expect(within(kopf).queryByText('kontaminiert')).toBeNull();
  });

  it.each([
    ['ohne Schreibrecht', { darfSchreiben: false }],
    ['in der Lesefassung', { modus: 'lesen' }],
  ])('zeigt %s den vollen Kern ohne jede Bedienung', (_fall, props) => {
    const { kopf } = zeige(vollerKern, props);
    expect(within(kopf).queryAllByRole('button')).toHaveLength(0);
    expect(within(kopf).queryByRole('textbox')).toBeNull();
    expect(within(kopf).getByText('PAT A-4711')).toBeInTheDocument();
    expect(within(kopf).getByRole('list', { name: 'Verletzungen' })).toBeInTheDocument();
  });
});

describe('Patientenkopf — Transport, Maßnahme, PAT und Kontamination (D14)', () => {
  let gepatcht: unknown[];
  beforeEach(() => {
    gepatcht = [];
    server.use(
      http.patch('/api/incidents/1/persons/10', async ({ request }) => {
        gepatcht.push(await request.json());
        return HttpResponse.json({ ...basis });
      }),
      http.post('/api/incidents/1/persons/10/interventions/:mid/void', ({ params }) => {
        gesendet.push({ pfad: `interventions/${String(params.mid)}/void`, body: null });
        return HttpResponse.json({ id: Number(params.mid) });
      }),
    );
  });

  it('legt den Transport im Paneel fest, ohne Dialog', async () => {
    const { kopf, onGeschrieben } = zeige();
    await userEvent.click(within(kopf).getByRole('button', { name: 'Transport festlegen' }));
    const paneel = screen.getByRole('region', { name: 'Transport festlegen' });
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(
      within(within(paneel).getByRole('radiogroup', { name: 'Priorität' })).getByRole('radio', {
        name: 'sofort',
      }),
    );
    await userEvent.click(
      within(within(paneel).getByRole('radiogroup', { name: 'Art' })).getByRole('radio', {
        name: 'liegend',
      }),
    );
    await userEvent.click(within(paneel).getByRole('combobox', { name: 'Fachrichtung' }));
    await userEvent.click(await screen.findByTitle('Unfallchirurgie'));
    await userEvent.click(within(paneel).getByRole('button', { name: 'Transport festlegen' }));
    await waitFor(() => expect(onGeschrieben).toHaveBeenCalledTimes(1));
    expect(gesendet).toEqual([
      {
        pfad: 'transport',
        body: {
          prioritaet: 'sofort',
          art: 'liegend',
          fachrichtung: 'unfallchirurgie',
          // SK II schlägt „2 stationär“ vor (LLH-2550), unverändert gesendet mit der Marke.
          pzc_indikation: null,
          pzc_dringlichkeit: 2,
          pzc_liste: null,
          pzc_dringlichkeit_aus_sk: true,
          client_id: expect.any(String),
          // Der Stand beim Öffnen (LLH-2744): noch keiner.
          erwartet: {
            prioritaet: null,
            art: null,
            fachrichtung: null,
            pzc_indikation: null,
            pzc_liste: null,
            pzc_dringlichkeit: null,
            pzc_dringlichkeit_aus_sk: false,
            zielklinik: null,
          },
        },
      },
    ]);
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Transport festlegen' })).toBeNull(),
    );
  });

  it('belegt das Paneel mit dem aktuellen Stand vor; „ohne“ leert ein Feld', async () => {
    const { kopf } = zeige(vollerKern);
    await userEvent.click(within(kopf).getByRole('button', { name: 'Transport bearbeiten' }));
    const paneel = screen.getByRole('region', { name: 'Transport festlegen' });
    const prio = within(paneel).getByRole('radiogroup', { name: 'Priorität' });
    expect(within(prio).getByRole('radio', { name: 'dringlich' })).toBeChecked();
    await userEvent.click(within(prio).getByRole('radio', { name: 'ohne' }));
    await userEvent.click(within(paneel).getByRole('button', { name: 'Transport festlegen' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0].body).toEqual({
      prioritaet: null,
      art: 'liegend',
      fachrichtung: 'unfallchirurgie',
      pzc_indikation: null,
      pzc_dringlichkeit: 2,
      pzc_liste: null,
      pzc_dringlichkeit_aus_sk: true,
      client_id: expect.any(String),
      erwartet: expect.objectContaining({ prioritaet: 'dringlich', art: 'liegend' }),
    });
  });

  it('fragt, wenn ein anderer dieselbe Angabe geändert hat; Escape lässt das Paneel offen, Verwerfen sendet nichts (LLH-2744)', async () => {
    let versuche = 0;
    server.use(
      http.post('/api/incidents/1/persons/10/transport', async ({ request }) => {
        versuche += 1;
        gesendet.push({ pfad: 'transport', body: await request.json() });
        return HttpResponse.json(
          { error: 'Der Datensatz wurde zwischenzeitlich geändert.', grund: 'veraltet' },
          { status: 409 },
        );
      }),
      // Inzwischen: Priorität „normal“ und eine Zielklinik aus der Anmeldung.
      http.get('/api/incidents/1/persons/10', () =>
        HttpResponse.json({
          ...basis,
          ...vollerKern,
          transport_prioritaet: 'normal',
          transport_zielklinik: 'Klinikum Nord',
        }),
      ),
    );
    const { kopf } = zeige(vollerKern);
    await userEvent.click(within(kopf).getByRole('button', { name: 'Transport bearbeiten' }));
    const paneel = screen.getByRole('region', { name: 'Transport festlegen' });
    const prio = within(paneel).getByRole('radiogroup', { name: 'Priorität' });
    await userEvent.click(within(prio).getByRole('radio', { name: 'sofort' }));
    await userEvent.click(within(paneel).getByRole('button', { name: 'Transport festlegen' }));

    const dialog = await screen.findByRole('dialog');
    // Nur die strittige Angabe; die Zielklinik der Anmeldung übernimmt der Server still.
    expect(dialog).toHaveTextContent(/Transport inzwischen: „Priorität normal“/);
    await act(async () => {
      await userEvent.keyboard('{Escape}');
    });
    // Escape entscheidet nichts: das Paneel bleibt mit der Eingabe offen.
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByRole('region', { name: 'Transport festlegen' })).toBeInTheDocument();
    expect(within(prio).getByRole('radio', { name: 'sofort' })).toBeChecked();

    await userEvent.click(within(paneel).getByRole('button', { name: 'Transport festlegen' }));
    await waitFor(() => expect(versuche).toBe(2));
    const verwerfen = await screen.findAllByRole('button', { name: 'Verwerfen und neu laden' });
    await userEvent.click(verwerfen[verwerfen.length - 1]);
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Transport festlegen' })).toBeNull(),
    );
    expect(versuche).toBe(2);
  });

  it('bildet den PZC im Paneel: Indikation aus der Liste, gesperrte Dringlichkeiten (LLH-2550)', async () => {
    const { kopf } = zeige();
    await userEvent.click(within(kopf).getByRole('button', { name: 'Transport festlegen' }));
    const paneel = screen.getByRole('region', { name: 'Transport festlegen' });
    // Über der Auswahl Bereich · Fassung der Liste, die im Einsatz gilt.
    expect(
      await within(paneel).findByText(
        /Berlin, Brandenburg, Sachsen, Sachsen-Anhalt · Version 1\.1/,
      ),
    ).toBeInTheDocument();
    // SK II schlägt „2 stationär“ vor, mit der Marke.
    const dringlichkeit = within(paneel).getByRole('radiogroup', { name: 'Dringlichkeit' });
    expect(within(dringlichkeit).getByRole('radio', { name: '2 stationär' })).toBeChecked();
    expect(within(paneel).getByText('aus Sichtung')).toBeInTheDocument();
    // 332 erlaubt in dieser Liste nur „1 Notfall“: die übrigen sind gesperrt, die Wahl springt.
    await waehle('Indikation', '332 STEMI / „OMI“');
    await waitFor(() =>
      expect(within(dringlichkeit).getByRole('radio', { name: '1 Notfall' })).toBeChecked(),
    );
    expect(within(dringlichkeit).getByRole('radio', { name: '2 stationär' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(within(paneel).queryByText('aus Sichtung')).toBeNull();
    await userEvent.click(within(paneel).getByRole('button', { name: 'Transport festlegen' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0].body).toMatchObject({
      pzc_indikation: '332',
      pzc_dringlichkeit: 1,
      pzc_liste: 'ost-1.1',
      pzc_dringlichkeit_aus_sk: false,
    });
  });

  it('nimmt die Marke „aus Sichtung“, sobald jemand selbst wählt', async () => {
    const { kopf } = zeige({ aktuelle_sichtung: 'sk1' });
    await userEvent.click(within(kopf).getByRole('button', { name: 'Transport festlegen' }));
    const paneel = screen.getByRole('region', { name: 'Transport festlegen' });
    const dringlichkeit = within(paneel).getByRole('radiogroup', { name: 'Dringlichkeit' });
    expect(within(dringlichkeit).getByRole('radio', { name: '1 Notfall' })).toBeChecked();
    expect(within(paneel).getByText('aus Sichtung')).toBeInTheDocument();
    await userEvent.click(within(dringlichkeit).getByRole('radio', { name: '3 ambulant' }));
    expect(within(paneel).queryByText('aus Sichtung')).toBeNull();
    await userEvent.click(within(paneel).getByRole('button', { name: 'Transport festlegen' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0].body).toMatchObject({
      pzc_indikation: null,
      pzc_dringlichkeit: 3,
      pzc_dringlichkeit_aus_sk: false,
    });
  });

  it('schlägt bei SK IV nichts vor und sendet ohne PZC den Body wie bisher', async () => {
    const { kopf } = zeige({ aktuelle_sichtung: 'sk4' });
    await userEvent.click(within(kopf).getByRole('button', { name: 'Transport festlegen' }));
    const paneel = screen.getByRole('region', { name: 'Transport festlegen' });
    const dringlichkeit = within(paneel).getByRole('radiogroup', { name: 'Dringlichkeit' });
    expect(within(dringlichkeit).getByRole('radio', { name: 'ohne' })).toBeChecked();
    expect(within(paneel).queryByText('aus Sichtung')).toBeNull();
    await userEvent.click(within(paneel).getByRole('radio', { name: 'normal' }));
    await userEvent.click(within(paneel).getByRole('button', { name: 'Transport festlegen' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0].body).not.toHaveProperty('pzc_dringlichkeit');
  });

  it('lässt eine Ablehnung des Transports im Paneel stehen, die übrigen bleiben bedienbar', async () => {
    server.use(
      http.post('/api/incidents/1/persons/10/transport', () =>
        HttpResponse.json({ error: 'Person ist vermisst' }, { status: 422 }),
      ),
    );
    const { kopf, onGeschrieben } = zeige();
    await userEvent.click(within(kopf).getByRole('button', { name: 'Transport festlegen' }));
    const paneel = screen.getByRole('region', { name: 'Transport festlegen' });
    await userEvent.click(within(paneel).getByRole('radio', { name: 'normal' }));
    await userEvent.click(within(paneel).getByRole('button', { name: 'Transport festlegen' }));
    expect(await within(paneel).findByText(/Person ist vermisst/)).toBeInTheDocument();
    expect(within(paneel).getByRole('radio', { name: 'normal' })).toBeChecked();
    expect(onGeschrieben).not.toHaveBeenCalled();
    expect(within(kopf).getByRole('button', { name: 'Maßnahme erfassen' })).toBeEnabled();
  });

  it('erfasst eine Maßnahme über die Flächen, ohne Uhrzeit gilt die Erfassung', async () => {
    const { kopf, onGeschrieben } = zeige();
    await userEvent.click(within(kopf).getByRole('button', { name: 'Maßnahme erfassen' }));
    const paneel = screen.getByRole('region', { name: 'Maßnahme erfassen' });
    await userEvent.click(within(paneel).getByRole('radio', { name: 'Blutstillung' }));
    await userEvent.click(within(paneel).getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(onGeschrieben).toHaveBeenCalledTimes(1));
    expect(gesendet).toEqual([
      { pfad: 'interventions', body: { art: 'blutstillung', client_id: expect.any(String) } },
    ]);
  });

  it('verlangt eine Maßnahme, bevor es sendet', async () => {
    const { kopf } = zeige();
    await userEvent.click(within(kopf).getByRole('button', { name: 'Maßnahme erfassen' }));
    const paneel = screen.getByRole('region', { name: 'Maßnahme erfassen' });
    await userEvent.click(within(paneel).getByRole('button', { name: 'Erfassen' }));
    expect(await within(paneel).findByText('Maßnahme fehlt')).toBeInTheDocument();
    expect(gesendet).toEqual([]);
  });

  it('hebt eine Maßnahme im Paneel nach Rückfrage auf (unumkehrbar, LFH-363)', async () => {
    const { kopf, onGeschrieben } = zeige(vollerKern);
    await userEvent.click(within(kopf).getByRole('button', { name: 'Maßnahme erfassen' }));
    const paneel = screen.getByRole('region', { name: 'Maßnahme erfassen' });
    await userEvent.click(
      within(paneel).getByRole('button', { name: /^Maßnahme Blutstillung .* aufheben$/ }),
    );
    // Noch nichts gesendet: erst die Rückfrage, ihr Knopf nennt die Handlung.
    expect(gesendet).toEqual([]);
    const rueckfrage = await screen.findByRole('tooltip');
    await userEvent.click(within(rueckfrage).getByRole('button', { name: 'Maßnahme aufheben' }));
    await waitFor(() => expect(onGeschrieben).toHaveBeenCalledTimes(1));
    expect(gesendet).toEqual([{ pfad: 'interventions/1/void', body: null }]);
  });

  it('hält immer nur ein Paneel offen', async () => {
    const { kopf } = zeige();
    await userEvent.click(within(kopf).getByRole('button', { name: 'Transport festlegen' }));
    expect(screen.getByRole('region', { name: 'Transport festlegen' })).toBeInTheDocument();
    await userEvent.click(within(kopf).getByRole('button', { name: 'Maßnahme erfassen' }));
    expect(screen.queryByRole('region', { name: 'Transport festlegen' })).toBeNull();
    expect(screen.getByRole('region', { name: 'Maßnahme erfassen' })).toBeInTheDocument();
    // Der Auslöser schließt sein eigenes Paneel wieder.
    await userEvent.click(
      within(kopf).getByRole('button', { name: 'Maßnahme erfassen', expanded: true }),
    );
    expect(screen.queryByRole('region', { name: 'Maßnahme erfassen' })).toBeNull();
  });

  it('sperrt den Wechsel, solange die Maßnahme speichert, und zeigt die Ablehnung im Paneel', async () => {
    let freigeben!: () => void;
    const freigabe = new Promise<void>((r) => {
      freigeben = r;
    });
    server.use(
      http.post('/api/incidents/1/persons/10/interventions', async () => {
        await freigabe;
        return HttpResponse.json({ error: 'Person ist storniert' }, { status: 409 });
      }),
    );
    const { kopf, onGeschrieben } = zeige();
    await userEvent.click(within(kopf).getByRole('button', { name: 'Maßnahme erfassen' }));
    const paneel = screen.getByRole('region', { name: 'Maßnahme erfassen' });
    await userEvent.click(within(paneel).getByRole('radio', { name: 'Sauerstoff' }));
    const senden = within(paneel).getByRole('button', { name: 'Erfassen' });
    await userEvent.click(senden);
    await waitFor(() => expect(senden).toHaveClass('ant-btn-loading'));
    const transport = within(kopf).getByRole('button', { name: 'Transport festlegen' });
    expect(transport).toBeDisabled();
    expect(within(kopf).getByRole('button', { name: /^Nachsichten/ })).toBeDisabled();
    expect(within(kopf).getByRole('button', { name: 'Verbleib erfassen' })).toBeDisabled();
    await userEvent.click(transport);
    expect(screen.getByRole('region', { name: 'Maßnahme erfassen' })).toBe(paneel);

    freigeben();
    expect(await within(paneel).findByText(/Person ist storniert/)).toBeInTheDocument();
    expect(onGeschrieben).not.toHaveBeenCalled();
    expect(transport).toBeEnabled();
  });

  it('nennt am UHS-Tablet „Bestätigt von“ und schickt die Kennung mit', async () => {
    server.use(
      meHandler({
        ...benutzerFixture({ anzeigename: 'UHS Nord · Tablet 1' }),
        geraet: {
          kopplung_id: 3,
          einsatz_id: 1,
          ansicht: 'uhs-tablet',
          uhs_id: 3,
          stelle: 'UHS Nord',
          bezeichnung: 'Tablet 1',
          laeuft_ab_at: '2026-10-08 12:00:00',
        },
      }),
      http.get('/api/incidents/1/persons/confirmers', () =>
        HttpResponse.json([{ id: 5, name: 'Dr. A. Muster', funktion: 'Notärztin' }]),
      ),
    );
    const user = userEvent.setup();
    const { kopf } = zeige();
    await user.click(within(kopf).getByRole('button', { name: 'Maßnahme erfassen' }));
    const paneel = screen.getByRole('region', { name: 'Maßnahme erfassen' });
    await user.click(within(paneel).getByRole('radio', { name: 'Zugang' }));
    await user.click(await within(paneel).findByRole('combobox', { name: 'Bestätigt von' }));
    await user.click(await screen.findByTitle('Dr. A. Muster · Notärztin'));
    await user.click(within(paneel).getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    // Mit der Erfassung am Gerät (LLH-2466): die Bestätigung gilt auch, wenn die Person vor dem
    // Nachsenden entlassen wird und die Durchführung vor ihrer Einsatzzeit liegt.
    expect(gesendet[0].body).toEqual({
      art: 'zugang',
      bestaetigt_personal_id: 5,
      erfasst_at: expect.stringMatching(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/),
      client_id: expect.any(String),
    });
  });

  it('bietet ohne Behandlungsrecht (Betreuungsstelle) weder Transport noch Maßnahme an', () => {
    const { kopf } = zeige(vollerKern, { darfBehandeln: false });
    expect(within(kopf).queryByRole('button', { name: 'Transport festlegen' })).toBeNull();
    expect(within(kopf).queryByRole('button', { name: 'Maßnahme erfassen' })).toBeNull();
    expect(kopf.querySelector('[data-lfh="transport"]')?.textContent).toMatch(/^dringlich/);
  });

  it('schreibt die PAT-Nummer inline über den PATCH, nur dieses Feld', async () => {
    const { kopf, onGeschrieben } = zeige();
    await userEvent.click(within(kopf).getByRole('button', { name: 'PAT-Nummer eintragen' }));
    const feld = within(kopf).getByRole('textbox', { name: 'PAT-Nummer' });
    await userEvent.type(feld, 'A-4711{Enter}');
    await waitFor(() =>
      expect(gepatcht).toEqual([{ pat_nummer: 'A-4711', erwartet: { pat_nummer: null } }]),
    );
    await waitFor(() => expect(onGeschrieben).toHaveBeenCalledTimes(1));
  });

  it('der Fokus folgt der PAT-Nummer aus der Zeile „Ohne Angabe“ an ihren Platz (LLH-2420)', async () => {
    function MitStand() {
      const [p, setP] = useState({ ...basis } as PersonDetail);
      return (
        <Patientenkopf
          einsatzId={1}
          person={p}
          darfSchreiben
          onGeschrieben={() => setP((alt) => ({ ...alt, pat_nummer: 'A-4711' }))}
        />
      );
    }
    renderMitProviders(<MitStand />);
    const kopf = screen.getByRole('region', { name: 'Patientenkopf' });
    await userEvent.click(within(kopf).getByRole('button', { name: 'PAT-Nummer eintragen' }));
    await userEvent.type(
      within(kopf).getByRole('textbox', { name: 'PAT-Nummer' }),
      'A-4711{Enter}',
    );
    await waitFor(() => expect(within(kopf).getByText(/A-4711/)).toBeInTheDocument());
    expect(within(kopf).queryByRole('button', { name: 'PAT-Nummer eintragen' })).toBeNull();
    await waitFor(() =>
      expect(kopf.querySelector('[data-angabe-feld="pat"]')?.contains(document.activeElement)).toBe(
        true,
      ),
    );
  });

  it('zählt die PAT-Nummer gegen die Servergrenze und sendet Überlänge nicht', async () => {
    const { kopf } = zeige();
    await userEvent.click(within(kopf).getByRole('button', { name: 'PAT-Nummer eintragen' }));
    const feld = within(kopf).getByRole('textbox', { name: 'PAT-Nummer' });
    await userEvent.type(feld, `${'9'.repeat(33)}{Enter}`);
    expect(within(kopf).getByText(/zu lang/)).toBeInTheDocument();
    expect(gepatcht).toEqual([]);
  });

  it('setzt die Kontamination inline über den PATCH', async () => {
    const { kopf } = zeige();
    await userEvent.click(within(kopf).getByRole('button', { name: 'Kontamination eintragen' }));
    await userEvent.click(within(kopf).getByRole('combobox', { name: 'Kontamination' }));
    await userEvent.click(await screen.findByTitle('kontaminiert'));
    await userEvent.click(within(kopf).getByRole('button', { name: 'Kontamination speichern' }));
    await waitFor(() =>
      expect(gepatcht).toEqual([{ kontamination: true, erwartet: { kontamination: null } }]),
    );
  });

  it('sperrt PAT-Nummer und Kontamination ohne Netz mit Grund', () => {
    setzeOnline(false);
    try {
      const { kopf } = zeige(vollerKern);
      expect(within(kopf).queryByRole('button', { name: /PAT-Nummer/ })).toBeNull();
      expect(within(kopf).queryByRole('button', { name: /Kontamination/ })).toBeNull();
      expect(within(kopf).getByText('PAT A-4711')).toBeInTheDocument();
      expect(within(kopf).getByText('kontaminiert')).toBeInTheDocument();
      expect(within(kopf).getByRole('status')).toHaveTextContent(
        'PAT-Nummer und Kontamination ohne Netz nicht änderbar',
      );
    } finally {
      setzeOnline(true);
    }
  });
});

describe('Patientenkopf — Verletzungen am Körperschema (LLH-1120, design.md D13)', () => {
  it('zeigt ab md die kleine Figur neben der Liste, darunter nur die Liste', () => {
    const { kopf } = zeige(vollerKern, { darfSchreiben: false });
    const feld = kopf.querySelector<HTMLElement>('[data-lfh="verletzungen"]')!;
    expect(feld.querySelectorAll('[data-lfh="koerperfigur"]')).toHaveLength(2);
    // Vier gültige Verletzungen, je ein Sternchen mit seiner festen Nummer.
    expect(
      [...feld.querySelectorAll('[data-lfh="stern"]')].map((s) => s.getAttribute('data-nummer')),
    ).toEqual(['1', '3', '5', '4']);
  });

  it('rollt das Paneel „Verletzung markieren“ beim Öffnen ins Bild (LLH-1769)', async () => {
    const gerollt: { el: Element; arg: unknown }[] = [];
    const vorher = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element, arg?: unknown) {
      gerollt.push({ el: this, arg });
    };
    try {
      const { kopf } = zeige();
      await userEvent.click(within(kopf).getByRole('button', { name: 'Verletzung markieren' }));
      const paneel = screen.getByRole('region', { name: 'Verletzung markieren' });
      expect(gerollt.filter((g) => g.el === paneel)).toEqual([
        { el: paneel, arg: { block: 'nearest' } },
      ]);
    } finally {
      Element.prototype.scrollIntoView = vorher;
    }
  });

  it('lässt die Figur unter md weg', () => {
    setzeViewportBreite(600);
    const { kopf } = zeige(vollerKern, { darfSchreiben: false });
    expect(kopf.querySelector('[data-lfh="koerperfigur"]')).toBeNull();
    expect(within(kopf).getByRole('list', { name: 'Verletzungen' })).toBeInTheDocument();
  });

  it('öffnet „Verletzung markieren“ als Paneel mit dem vollen Schema und speichert mit zwei Tipps', async () => {
    const { kopf, onGeschrieben } = zeige();
    await userEvent.click(within(kopf).getByRole('button', { name: 'Verletzung markieren' }));
    const paneel = screen.getByRole('region', { name: 'Verletzung markieren' });
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(within(paneel).getByRole('button', { name: 'Unterarm links, vorn' }));
    await userEvent.click(within(paneel).getByRole('radio', { name: 'Fraktur-Verdacht' }));
    await waitFor(() => expect(onGeschrieben).toHaveBeenCalledTimes(1));
    expect(gesendet).toHaveLength(1);
    expect(gesendet[0]).toMatchObject({
      pfad: 'injuries',
      body: { ansicht: 'vorn', region: 'unterarm_l', art: 'fraktur_verdacht' },
    });
    // Mehrere Verletzungen nacheinander: das Paneel bleibt offen.
    expect(screen.getByRole('region', { name: 'Verletzung markieren' })).toBe(paneel);
  });

  it('lässt eine Ablehnung am Schema stehen, die übrigen Paneele bleiben bedienbar', async () => {
    server.use(
      http.post('/api/incidents/1/persons/10/injuries', () =>
        HttpResponse.json({ error: 'Person ist vermisst' }, { status: 422 }),
      ),
    );
    const { kopf, onGeschrieben } = zeige();
    await userEvent.click(within(kopf).getByRole('button', { name: 'Verletzung markieren' }));
    const paneel = screen.getByRole('region', { name: 'Verletzung markieren' });
    await userEvent.click(within(paneel).getByRole('button', { name: 'Kopf, vorn' }));
    await userEvent.click(within(paneel).getByRole('radio', { name: 'Wunde/Blutung' }));
    expect(await within(paneel).findByText(/Person ist vermisst/)).toBeInTheDocument();
    expect(onGeschrieben).not.toHaveBeenCalled();
    expect(within(kopf).getByRole('button', { name: 'Transport festlegen' })).toBeEnabled();
  });

  it('hebt eine Verletzung am Sternchen auf', async () => {
    server.use(
      http.post('/api/incidents/1/persons/10/injuries/:vid/void', ({ params }) => {
        gesendet.push({ pfad: `injuries/${String(params.vid)}/void`, body: null });
        return HttpResponse.json({ id: Number(params.vid) });
      }),
    );
    const { kopf, onGeschrieben } = zeige(vollerKern);
    await userEvent.click(within(kopf).getByRole('button', { name: 'Verletzung markieren' }));
    const paneel = screen.getByRole('region', { name: 'Verletzung markieren' });
    await userEvent.click(
      within(paneel).getByRole('button', { name: /^Verletzung 3, Thorax, vorn/ }),
    );
    await userEvent.click(within(paneel).getByRole('button', { name: 'Aufheben' }));
    await waitFor(() => expect(onGeschrieben).toHaveBeenCalledTimes(1));
    expect(gesendet).toEqual([{ pfad: 'injuries/3/void', body: null }]);
  });

  it('hebt ohne Netz nicht auf: das Sternchen nennt den Grund', async () => {
    const { kopf } = zeige(vollerKern);
    await userEvent.click(within(kopf).getByRole('button', { name: 'Verletzung markieren' }));
    setzeOnline(false);
    try {
      const paneel = await screen.findByRole('region', { name: 'Verletzung markieren' });
      await userEvent.click(
        within(paneel).getByRole('button', { name: /^Verletzung 3, Thorax, vorn/ }),
      );
      expect(within(paneel).getByRole('button', { name: 'Aufheben' })).toBeDisabled();
      expect(within(paneel).getByText('Aufheben ohne Netz nicht möglich')).toBeVisible();
      expect(gesendet).toEqual([]);
    } finally {
      setzeOnline(true);
    }
  });

  it('bietet ohne Behandlungsrecht kein Markieren an', () => {
    const { kopf } = zeige(vollerKern, { darfBehandeln: false });
    expect(within(kopf).queryByRole('button', { name: 'Verletzung markieren' })).toBeNull();
  });
});

/**
 * Ohne Netz am UHS-Tablet (LLH-1138, design.md D8, Spec `personen-detail`, „Nachsichtung am
 * Tablet ohne Netz“): jeder Eintrag geht in die Warteschlange statt zu scheitern, am Ort steht
 * „Offline vorgemerkt“. Geladen wird online, dann fällt das Netz weg (`setzeOnline`).
 */
describe('Patientenkopf — ohne Netz am UHS-Tablet (LLH-1138)', () => {
  const TABLET = 41;
  beforeEach(async () => {
    await queueLeerenFuerTests();
    server.use(
      meHandler({
        ...benutzerFixture({ id: TABLET, anzeigename: 'UHS Nord · Tablet 1' }),
        geraet: {
          kopplung_id: 3,
          einsatz_id: 1,
          ansicht: 'uhs-tablet',
          uhs_id: 3,
          stelle: 'UHS Nord',
          bezeichnung: 'Tablet 1',
          laeuft_ab_at: '2026-10-08 12:00:00',
        },
      }),
      http.get('/api/incidents/1/persons/confirmers', () =>
        HttpResponse.json([{ id: 5, name: 'Dr. A. Muster', funktion: 'Notärztin' }]),
      ),
    );
  });
  afterEach(() => setzeOnline(true));

  /** Wartet auf die Gerätesitzung: „Bestätigt von“ erscheint im Sichtungspaneel erst mit ihr. */
  async function sitzungAbwarten(kopf: HTMLElement) {
    await userEvent.click(within(kopf).getByRole('button', { name: /^Nachsichten/ }));
    const paneel = screen.getByRole('region', { name: 'Sichtung erfassen' });
    await within(paneel).findByRole('combobox', { name: 'Bestätigt von' });
    await userEvent.click(within(paneel).getByRole('button', { name: 'Abbrechen' }));
  }

  /** Öffnet ein Paneel bei stehender Gerätesitzung und nimmt dann das Netz weg. */
  async function paneelOhneNetz(kopf: HTMLElement, knopf: RegExp | string, region: string) {
    await sitzungAbwarten(kopf);
    await userEvent.click(within(kopf).getByRole('button', { name: knopf }));
    const paneel = screen.getByRole('region', { name: region });
    setzeOnline(false);
    return paneel;
  }

  async function vorgemerkt() {
    return (await schreibaktionenLaden(TABLET, 1)).map((z) => z.aktion);
  }

  it('Nachsichtung: steht im Kopf „Offline vorgemerkt“, mit „Bestätigt von“ in der Warteschlange', async () => {
    const user = userEvent.setup();
    const { kopf, onGeschrieben } = zeige();
    const paneel = await paneelOhneNetz(kopf, /^Nachsichten/, 'Sichtung erfassen');
    await user.click(within(paneel).getByRole('radio', { name: /^SK I,/ }));
    await user.click(within(paneel).getByRole('combobox', { name: 'Bestätigt von' }));
    await user.click(await screen.findByTitle('Dr. A. Muster · Notärztin'));
    await user.click(within(paneel).getByRole('button', { name: 'Übernehmen' }));

    const quittung = await within(kopf).findByRole('region', { name: 'Offline vorgemerkt' });
    expect(quittung).toHaveTextContent('Sichtung SK I');
    expect(gesendet).toEqual([]);
    expect(onGeschrieben).not.toHaveBeenCalled();
    // Der Kopf zeigt weiter den Serverstand, das Vorgemerkte steht daneben.
    expect(within(kopf).getByRole('button', { name: /^Nachsichten, aktuell SK II/ })).toBeVisible();
    expect(await vorgemerkt()).toEqual([
      {
        art: 'sichtung',
        person_id: 10,
        bezeichnung: 'R-012',
        daten: {
          kategorie: 'sk1',
          notiz: null,
          bestaetigt_personal_id: 5,
          client_id: expect.any(String),
          zeitpunkt_at: expect.stringMatching(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/),
        },
      },
    ]);
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Sichtung erfassen' })).toBeNull(),
    );
  });

  it('Verbleib, Transport und Maßnahme: je vorgemerkt und im Kopf quittiert', async () => {
    const user = userEvent.setup();
    const { kopf } = zeige();

    let paneel = await paneelOhneNetz(kopf, 'Verbleib erfassen', 'Verbleib erfassen');
    await user.click(within(paneel).getByRole('combobox', { name: 'Art' }));
    await user.click(await screen.findByTitle('Transport'));
    await user.type(within(paneel).getByRole('combobox', { name: /Rettungsmittel/ }), 'RTW 1');
    await user.type(within(paneel).getByLabelText('Ziel'), 'KH Mitte');
    await user.click(within(paneel).getByRole('button', { name: 'Erfassen' }));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Verbleib erfassen' })).toBeNull(),
    );

    setzeOnline(true);
    paneel = await paneelOhneNetz(kopf, 'Transport festlegen', 'Transport festlegen');
    await user.click(within(paneel).getByRole('radio', { name: 'dringlich' }));
    await user.click(within(paneel).getByRole('button', { name: 'Transport festlegen' }));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Transport festlegen' })).toBeNull(),
    );

    setzeOnline(true);
    paneel = await paneelOhneNetz(kopf, 'Maßnahme erfassen', 'Maßnahme erfassen');
    await user.click(within(paneel).getByRole('radio', { name: 'Zugang' }));
    await user.click(within(paneel).getByRole('button', { name: 'Erfassen' }));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Maßnahme erfassen' })).toBeNull(),
    );

    const quittung = within(kopf).getByRole('region', { name: 'Offline vorgemerkt' });
    await waitFor(() => expect(within(quittung).getAllByRole('listitem')).toHaveLength(3));
    expect(quittung).toHaveTextContent('Verbleib Transport → KH Mitte (RTW 1)');
    expect(quittung).toHaveTextContent('Transport dringlich');
    expect(quittung).toHaveTextContent('Maßnahme Zugang');
    expect(gesendet).toEqual([]);
    expect((await vorgemerkt()).map((a) => a.art)).toEqual(['verbleib', 'transport', 'massnahme']);
  });

  it('Anlass: ein ohne Netz vorgemerkter Anlass lässt sich ohne Serverstand wieder aufheben', async () => {
    const user = userEvent.setup();
    const { kopf } = zeige();
    let paneel = await paneelOhneNetz(kopf, 'Anlass festlegen', 'Anlass festlegen');
    await user.click(
      within(within(paneel).getByRole('radiogroup', { name: 'Anlass' })).getByRole('radio', {
        name: 'Intoxikation',
      }),
    );
    await user.click(within(paneel).getByRole('button', { name: 'Anlass festlegen' }));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Anlass festlegen' })).toBeNull(),
    );
    // Der Kopf zeigt weiter den Serverstand: leer, also die Aufforderung als Wort.
    expect(within(kopf).getByRole('button', { name: 'Anlass festlegen' })).toBeInTheDocument();
    expect(within(kopf).queryByRole('button', { name: 'Anlass bearbeiten' })).toBeNull();
    await waitFor(() =>
      expect(within(kopf).getByRole('region', { name: 'Offline vorgemerkt' })).toHaveTextContent(
        'Intoxikation',
      ),
    );

    // Das Paneel wählt den vorgemerkten Stand vor; ihn abwählen hebt ihn auf.
    // Mutationsprobe: die Pflicht nur am Serverstand festmachen — „kein Anlass“ bleibt gesperrt, rot.
    await user.click(within(kopf).getByRole('button', { name: 'Anlass festlegen' }));
    paneel = screen.getByRole('region', { name: 'Anlass festlegen' });
    const gruppe = within(paneel).getByRole('radiogroup', { name: 'Anlass' });
    expect(within(gruppe).getByRole('radio', { name: 'Intoxikation' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await user.click(within(gruppe).getByRole('radio', { name: 'Intoxikation' }));
    await user.click(within(paneel).getByRole('button', { name: 'Anlass festlegen' }));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Anlass festlegen' })).toBeNull(),
    );
    expect(within(kopf).queryByText('Anlass fehlt')).toBeNull();
    expect(gesendet).toEqual([]);
    expect(
      (await vorgemerkt()).map((a) => [a.art, (a.daten as { anlass?: unknown }).anlass]),
    ).toEqual([
      ['anlass', 'intoxikation'],
      ['anlass', null],
    ]);

    // Ist die Aufhebung vorgemerkt, verlangt das Paneel wieder eine Wahl: kein zweites „aufgehoben“.
    // Mutationsprobe: nur auf irgendeinen vorgemerkten Anlass schauen, nicht auf den jüngsten, rot.
    await waitFor(() =>
      expect(
        within(within(kopf).getByRole('region', { name: 'Offline vorgemerkt' })).getAllByRole(
          'listitem',
        ),
      ).toHaveLength(2),
    );
    await user.click(within(kopf).getByRole('button', { name: 'Anlass festlegen' }));
    paneel = screen.getByRole('region', { name: 'Anlass festlegen' });
    await user.click(within(paneel).getByRole('button', { name: 'Anlass festlegen' }));
    expect(await within(paneel).findByText('Anlass fehlt')).toBeInTheDocument();
    expect(await vorgemerkt()).toHaveLength(2);
  });

  it('Anlass: eine vorgemerkte Aufhebung hebt die Vorbelegung mit dem Serverwert nicht wieder auf', async () => {
    const user = userEvent.setup();
    const { kopf } = zeige({ anlass: 'psychisch' });
    let paneel = await paneelOhneNetz(kopf, 'Anlass bearbeiten', 'Anlass festlegen');
    await user.click(
      within(within(paneel).getByRole('radiogroup', { name: 'Anlass' })).getByRole('radio', {
        name: 'Psychisch',
      }),
    );
    await user.click(within(paneel).getByRole('button', { name: 'Anlass festlegen' }));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Anlass festlegen' })).toBeNull(),
    );
    await waitFor(async () => expect(await vorgemerkt()).toHaveLength(1));
    await waitFor(() =>
      expect(within(kopf).queryByRole('region', { name: 'Offline vorgemerkt' })).not.toBeNull(),
    );
    expect(kopf.querySelector('[data-lfh="anlass"]')?.textContent).toBe('Psychisch');

    // Mutationsprobe: mit dem Serverwert vorbelegen — „Psychisch“ ginge erneut in die Warteschlange, rot.
    await user.click(within(kopf).getByRole('button', { name: 'Anlass bearbeiten' }));
    paneel = screen.getByRole('region', { name: 'Anlass festlegen' });
    expect(within(paneel).getByRole('radio', { name: 'Psychisch' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    await user.click(within(paneel).getByRole('button', { name: 'Anlass festlegen' }));
    expect(await within(paneel).findByText('Anlass fehlt')).toBeInTheDocument();
    expect((await vorgemerkt()).map((a) => (a.daten as { anlass?: unknown }).anlass)).toEqual([
      null,
    ]);
  });

  it('Anlass: merkt ein anderer Tab bei offenem Paneel etwas vor, geht keine alte Vorwahl zurück', async () => {
    const user = userEvent.setup();
    const { kopf } = zeige({ anlass: 'psychisch' });
    const anderer = () =>
      schreibaktionEinreihen(TABLET, 1, {
        art: 'anlass',
        person_id: 10,
        bezeichnung: 'R-012',
        daten: {
          anlass: 'verletzung',
          client_id: 'anderer-tab',
          zeitpunkt_at: '2026-11-06 10:00:00',
        },
      });

    // Unverändert abgeschickt: nichts geht hinaus, der Stand des anderen Tabs bleibt der letzte.
    // Mutationsprobe: gegen den laufend nachgeführten Stand vergleichen — „Psychisch“ ginge zurück, rot.
    let paneel = await paneelOhneNetz(kopf, 'Anlass bearbeiten', 'Anlass festlegen');
    await anderer();
    await waitFor(() =>
      expect(within(kopf).getByRole('region', { name: 'Offline vorgemerkt' })).toHaveTextContent(
        'Verletzung',
      ),
    );
    await user.click(within(paneel).getByRole('button', { name: 'Anlass festlegen' }));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Anlass festlegen' })).toBeNull(),
    );
    expect((await vorgemerkt()).map((a) => (a.daten as { anlass?: unknown }).anlass)).toEqual([
      'verletzung',
    ]);

    // Eine bearbeitete Wahl bleibt und geht hinaus.
    await queueLeerenFuerTests();
    await user.click(within(kopf).getByRole('button', { name: 'Anlass bearbeiten' }));
    paneel = screen.getByRole('region', { name: 'Anlass festlegen' });
    const gruppe = within(paneel).getByRole('radiogroup', { name: 'Anlass' });
    await user.click(within(gruppe).getByRole('radio', { name: 'Allergie / Insektenstich' }));
    await anderer();
    await waitFor(() =>
      expect(within(kopf).getByRole('region', { name: 'Offline vorgemerkt' })).toHaveTextContent(
        'Verletzung',
      ),
    );
    expect(within(gruppe).getByRole('radio', { name: 'Allergie / Insektenstich' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await user.click(within(paneel).getByRole('button', { name: 'Anlass festlegen' }));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Anlass festlegen' })).toBeNull(),
    );
    expect((await vorgemerkt()).map((a) => (a.daten as { anlass?: unknown }).anlass)).toEqual([
      'verletzung',
      'allergie',
    ]);
  });

  it('Maßnahme aufheben bleibt ohne Netz mit Grund gesperrt', async () => {
    const { kopf } = zeige(vollerKern);
    const paneel = await paneelOhneNetz(kopf, 'Maßnahme erfassen', 'Maßnahme erfassen');
    expect(await within(paneel).findByText('Aufheben ohne Netz nicht möglich')).toBeVisible();
    expect(
      within(paneel).getByRole('button', { name: /^Maßnahme Blutstillung .* aufheben$/ }),
    ).toBeDisabled();
  });

  it('Verletzung: markiert ohne Netz mit zwei Tipps und merkt vor', async () => {
    const user = userEvent.setup();
    const { kopf } = zeige();
    const paneel = await paneelOhneNetz(kopf, 'Verletzung markieren', 'Verletzung markieren');
    await user.click(within(paneel).getByRole('button', { name: 'Kopf, vorn' }));
    await user.click(within(paneel).getByRole('radio', { name: 'Wunde/Blutung' }));

    const quittung = await within(kopf).findByRole('region', { name: 'Offline vorgemerkt' });
    expect(quittung).toHaveTextContent('Verletzung Kopf, vorn · Wunde/Blutung');
    expect(gesendet).toEqual([]);
    expect(await vorgemerkt()).toEqual([
      expect.objectContaining({
        art: 'verletzung',
        daten: expect.objectContaining({ ansicht: 'vorn', region: 'kopf', art: 'wunde_blutung' }),
      }),
    ]);
  });

  it('Notiz: die Zeile quittiert „Offline vorgemerkt“ mit dem Text und leert sich', async () => {
    const user = userEvent.setup();
    const { kopf } = zeige();
    await sitzungAbwarten(kopf);
    setzeOnline(false);
    await user.type(screen.getByRole('textbox', { name: 'Verlaufsnotiz' }), 'Infusion läuft');
    await user.click(screen.getByRole('button', { name: 'Erfassen' }));

    const zeile = kopf.querySelector<HTMLElement>('[data-lfh="notiz-zeile"]')!;
    expect(await within(zeile).findByText(/Offline vorgemerkt/)).toBeVisible();
    expect(zeile).toHaveTextContent('Infusion läuft');
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Verlaufsnotiz' })).toHaveValue(''),
    );
    expect(gesendet).toEqual([]);
    expect(await vorgemerkt()).toEqual([
      expect.objectContaining({
        art: 'notiz',
        daten: expect.objectContaining({ text: 'Infusion läuft' }),
      }),
    ]);
  });
});

/**
 * Befunde aus dem Review des PAT-Kerns (Change `y18v58dt-pat-kern`): Verletzungsliste mit
 * Uhrzeit und jüngste zuerst, geräumte Gründe beim Öffnen (LFH-1077), Sperre ohne Verbindung
 * auch bei erreichbarem WLAN ohne Server (`useOhneVerbindung`).
 */
describe('Patientenkopf — Review PAT-Kern', () => {
  beforeEach(() => {
    server.use(
      http.post('/api/incidents/1/persons/10/interventions/:mid/void', ({ params }) => {
        gesendet.push({ pfad: `interventions/${String(params.mid)}/void`, body: null });
        return HttpResponse.json({ id: Number(params.mid) });
      }),
    );
  });
  afterEach(() => {
    verbindungZuruecksetzenFuerTests();
  });

  it('räumt den Grund eines gescheiterten Aufhebens beim neuen Öffnen des Paneels', async () => {
    server.use(
      http.post('/api/incidents/1/persons/10/interventions/:mid/void', () =>
        HttpResponse.json({ error: 'Maßnahme ist bereits aufgehoben' }, { status: 409 }),
      ),
    );
    const { kopf } = zeige(vollerKern);
    const knopf = within(kopf).getByRole('button', { name: 'Maßnahme erfassen' });
    await userEvent.click(knopf);
    let paneel = screen.getByRole('region', { name: 'Maßnahme erfassen' });
    await userEvent.click(
      within(paneel).getByRole('button', { name: /^Maßnahme Blutstillung .* aufheben$/ }),
    );
    const rueckfrage = await screen.findByRole('tooltip');
    await userEvent.click(within(rueckfrage).getByRole('button', { name: 'Maßnahme aufheben' }));
    expect(await within(paneel).findByText(/bereits aufgehoben/)).toBeVisible();
    // Schließen (Auslöser im Kopf) und wieder öffnen: der alte Grund steht nicht mehr.
    await userEvent.click(knopf);
    await userEvent.click(knopf);
    paneel = screen.getByRole('region', { name: 'Maßnahme erfassen' });
    expect(within(paneel).queryByText(/bereits aufgehoben/)).toBeNull();
  });

  it('zeigt die Verletzungen jüngste zuerst, mit Nummer und Uhrzeit', () => {
    const { kopf } = zeige(
      {
        ...vollerKern,
        verletzungen: [
          {
            ...verletzung(1, 'unterarm_l', 'fraktur_verdacht'),
            zeitpunkt_at: '2026-10-18 09:10:00',
          },
          { ...verletzung(2, 'kopf', 'wunde_blutung', true), zeitpunkt_at: '2026-10-18 09:20:00' },
          {
            ...verletzung(3, 'thorax', 'prellung_schwellung'),
            zeitpunkt_at: '2026-10-18 09:30:00',
          },
          {
            ...verletzung(4, 'ruecken', 'schmerz', false, 'hinten'),
            zeitpunkt_at: '2026-10-18 09:40:00',
          },
          { ...verletzung(5, 'fuss_r', 'verbrennung'), zeitpunkt_at: '2026-10-18 09:50:00' },
        ],
      },
      { darfSchreiben: false },
    );
    const liste = within(kopf).getByRole('list', { name: 'Verletzungen' });
    expect(
      within(liste)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      '5 Fuß rechts, vorn · Verbrennung · 181150',
      '4 Rücken, hinten · Schmerz · 181140',
      '3 Thorax, vorn · Prellung/Schwellung · 181130',
    ]);
    expect(within(kopf).getByText('+ 1 weitere')).toBeInTheDocument();
  });

  it('sperrt Aufheben, PAT-Nummer und Kontamination auch, wenn nur der Server fehlt', async () => {
    const { kopf, client } = zeige(vollerKern);
    // Erst die Freigaben (Sprung „Rettungsmittel anfordern“, LLH-1573) ankommen lassen: jede
    // Antwort meldet den Server wieder erreichbar.
    await waitFor(() =>
      expect(client.getQueryState(einsatzKeys.modulFreigaben(1))?.status).toBe('success'),
    );
    // Das Gerät hat ein Netz (`navigator.onLine`), aber der Server antwortet nicht: auch nicht auf
    // die Frage nach dem Einsatzbeginn, die das Maßnahmen-Paneel beim Öffnen stellt (LLH-2423).
    server.use(http.get('/api/incidents/1', () => HttpResponse.error()));
    act(() => meldeServerErreichbar(false));
    expect(within(kopf).queryByRole('button', { name: /PAT-Nummer/ })).toBeNull();
    expect(within(kopf).getByText(PAT_OHNE_NETZ)).toBeInTheDocument();
    await userEvent.click(within(kopf).getByRole('button', { name: 'Maßnahme erfassen' }));
    const paneel = screen.getByRole('region', { name: 'Maßnahme erfassen' });
    expect(
      within(paneel).getByRole('button', { name: /^Maßnahme Blutstillung .* aufheben$/ }),
    ).toBeDisabled();
    expect(within(paneel).getByText(AUFHEBEN_OHNE_NETZ)).toBeVisible();
  });
});

/**
 * Grenzen im Kopf (LLH-1329): Notizzeile und „Zustand / Verdacht“ zählen ab 80 % wie der Server,
 * kürzen nie, und ein Text über der Grenze geht nicht hinaus, auch nicht in die Warteschlange.
 * Mutationsprobe: `zeichenRegel` an der Notizzeile bzw. `max` am Zustand entfernt → der zu lange
 * Text geht hinaus und der Fall wird rot.
 */
describe('Patientenkopf — Grenzen der Freitexte (LLH-1329)', () => {
  it('die Notizzeile zählt, sperrt über der Grenze und kürzt nicht', async () => {
    const { onGeschrieben } = zeige();
    const feld = screen.getByRole('textbox', { name: 'Verlaufsnotiz' });
    fireEvent.change(feld, { target: { value: 'x'.repeat(VERLAUFSNOTIZ_MAX + 1) } });
    expect(screen.getByText('2.001 / 2.000 · zu lang')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(gesendet).toEqual([]);
    expect(onGeschrieben).not.toHaveBeenCalled();
    expect(feld).toHaveValue('x'.repeat(VERLAUFSNOTIZ_MAX + 1));

    fireEvent.change(feld, { target: { value: 'x'.repeat(VERLAUFSNOTIZ_MAX) } });
    expect(screen.getByText('2.000 / 2.000')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
  });

  it('„Zustand / Verdacht“ zählt, sperrt über der Grenze und kürzt nicht', async () => {
    const patches: unknown[] = [];
    server.use(
      http.patch('/api/incidents/1/persons/10', async ({ request }) => {
        patches.push(await request.json());
        return HttpResponse.json({ ...basis });
      }),
    );
    const { kopf } = zeige({ zustand: null });
    await userEvent.click(
      within(kopf).getByRole('button', { name: /^Zustand \/ Verdacht zu R-012 hinzufügen$/ }),
    );
    const zelle = kopf.querySelector<HTMLElement>('[data-lfh="zustand-zelle"]')!;
    const feld = within(zelle).getByRole('textbox');
    const lang = 'x'.repeat(PERSON_ZUSTAND_MAX + 1);
    // Eingefügt statt getippt: die Zelle liest den Entwurf aus den Eingabe-Ereignissen.
    await userEvent.click(feld);
    await userEvent.paste(lang);
    expect(within(zelle).getByText('501 / 500 · zu lang')).toBeInTheDocument();
    fireEvent.blur(feld);
    fireEvent.keyDown(feld, { key: 'Enter' });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(patches).toEqual([]);
    expect(within(zelle).getByRole('textbox')).toHaveValue(lang);
  });
});

/**
 * „Zustand / Verdacht“ ohne Netz (LLH-1103, design.md D8, Spec `personendaten-bearbeiten`, „Ohne
 * Netz gesperrt“): gesperrt mit sichtbarem Grund am Feld, im einen Wortlaut aller Gründe ohne
 * Netz. Bisher pausierte die Änderung still und überschriebe nach der Rückkehr einen ungesehenen
 * Wert. Ein schon getippter Entwurf bleibt dabei stehen.
 */
describe('Patientenkopf — Zustand / Verdacht ohne Netz (LLH-1103)', () => {
  it('sperrt den Zustand ohne Netz und nennt den Grund am Feld', async () => {
    const { kopf } = zeige({ zustand: 'gehfähig' });
    setzeOnline(false);
    try {
      // Mutationsprobe: Sperre entfernt — der Knopf bleibt bedienbar, rot.
      const knopf = within(kopf).getByRole('button', {
        name: 'Zustand / Verdacht zu R-012 bearbeiten',
      });
      await waitFor(() => expect(knopf).toBeDisabled());
      const zelle = kopf.querySelector<HTMLElement>('[data-lfh="zustand-zelle"]')!;
      expect(within(zelle).getByText(OHNE_VERBINDUNG_NICHT_AENDERBAR)).toBeVisible();
      expect(knopf).toHaveAccessibleDescription(`gehfähig ${OHNE_VERBINDUNG_NICHT_AENDERBAR}`);
    } finally {
      setzeOnline(true);
    }
  });

  it('ein getippter Entwurf bleibt ohne Netz stehen und geht erst mit Netz hinaus', async () => {
    const patches: unknown[] = [];
    server.use(
      http.patch('/api/incidents/1/persons/10', async ({ request }) => {
        patches.push(await request.json());
        return HttpResponse.json({ ...basis, zustand: 'Atemnot' });
      }),
    );
    const { kopf } = zeige({ zustand: null });
    await userEvent.click(
      within(kopf).getByRole('button', { name: 'Zustand / Verdacht zu R-012 hinzufügen' }),
    );
    const zelle = kopf.querySelector<HTMLElement>('[data-lfh="zustand-zelle"]')!;
    await userEvent.type(within(zelle).getByRole('textbox'), 'Atemnot');
    setzeOnline(false);
    try {
      // Mutationsprobe: ohne Netz wieder gegen den Textknoten tauschen — der Entwurf ist weg, rot.
      expect(await within(zelle).findByText(OHNE_VERBINDUNG_NICHT_AENDERBAR)).toBeVisible();
      const feld = within(zelle).getByRole('textbox');
      expect(feld).toHaveValue('Atemnot');
      fireEvent.blur(feld);
      await act(async () => {
        await new Promise((r) => setTimeout(r, 30));
      });
      expect(within(zelle).getByRole('textbox')).toHaveValue('Atemnot');
    } finally {
      setzeOnline(true);
    }
    // Mutationsprobe: das Senden ohne Netz nicht sperren — die Mutation geht hinaus (hier
    // antwortet MSW, im Feld scheiterte sie mit `NetzFehler`), rot.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(patches).toEqual([]);
    fireEvent.blur(within(zelle).getByRole('textbox'));
    await waitFor(() =>
      expect(patches).toEqual([{ zustand: 'Atemnot', erwartet: { zustand: null } }]),
    );
  });

  it('mit Netz bleibt er schreibbar, ohne Grund', () => {
    const { kopf } = zeige({ zustand: 'gehfähig' });
    expect(
      within(kopf).getByRole('button', { name: 'Zustand / Verdacht zu R-012 bearbeiten' }),
    ).toBeEnabled();
    expect(within(kopf).queryByText(OHNE_VERBINDUNG_NICHT_AENDERBAR)).toBeNull();
  });
});

/**
 * „Versorgt von“ (LLH-1567, design.md D4/D6): die versorgende Einheit mit Abschnitt, „aus Meldung
 * #n“ als Verweis; mit Schreibrecht inline änderbar mit Feld-CAS, ohne Netz gesperrt.
 */
describe('Patientenkopf — Versorgt von (LLH-1567)', () => {
  let gepatcht: unknown[];
  beforeEach(() => {
    gepatcht = [];
    server.use(
      http.get('/api/incidents/1/persons/units', () =>
        HttpResponse.json([
          { id: 4, name: 'Streife 2', abschnitt_id: 1, abschnitt_name: 'Bühne' },
          { id: 5, name: 'RTW 1' },
        ]),
      ),
      http.patch('/api/incidents/1/persons/10', async ({ request }) => {
        gepatcht.push(await request.json());
        return HttpResponse.json({ ...basis });
      }),
    );
  });
  afterEach(() => verbindungZuruecksetzenFuerTests());

  const versorgt = {
    versorgende_einheit_id: 4,
    versorgende_einheit_name: 'Streife 2',
    versorgende_einheit_abschnitt_name: 'Bühne',
    meldung_id: 17,
    meldung_lfd_nr: 3,
  };

  it('nennt Einheit mit Abschnitt und verweist auf die Meldung', () => {
    const { kopf } = zeige(versorgt, { darfSchreiben: false });
    expect(within(kopf).getByText('Versorgt von')).toBeInTheDocument();
    expect(kopf.querySelector('[data-lfh="versorgt-von"]')?.textContent).toBe('Streife 2 · Bühne');
    expect(within(kopf).getByRole('link', { name: 'aus Meldung #3' })).toHaveAttribute(
      'href',
      '/einsaetze/1/meldungen?meldung=17',
    );
  });

  it('nennt die Meldung ohne Freigabe der Meldungen nur als Text', async () => {
    server.use(
      http.get('/api/incidents/1/module-access', () =>
        HttpResponse.json(freigabenFixture({ meldungen: { zugriff: false } })),
      ),
    );
    const { kopf } = zeige(versorgt, { darfSchreiben: false });
    await waitFor(() =>
      expect(within(kopf).queryByRole('link', { name: 'aus Meldung #3' })).toBeNull(),
    );
    expect(within(kopf).getByText('aus Meldung #3')).toBeInTheDocument();
  });

  it('lässt die Zeile lesend ohne Einheit und Meldung weg', () => {
    const { kopf } = zeige({}, { darfSchreiben: false });
    expect(within(kopf).queryByText('Versorgt von')).toBeNull();
  });

  it('trägt die Einheit inline ein, mit dem Stand beim Öffnen als erwartet', async () => {
    const { kopf, onGeschrieben } = zeige();
    await userEvent.click(
      within(kopf).getByRole('button', { name: 'Versorgende Einheit eintragen' }),
    );
    await waehle('Versorgende Einheit', 'Streife 2 · Bühne');
    await userEvent.click(
      within(kopf).getByRole('button', { name: 'Versorgende Einheit speichern' }),
    );
    await waitFor(() =>
      expect(gepatcht).toEqual([
        { versorgende_einheit_id: 4, erwartet: { versorgende_einheit_id: null } },
      ]),
    );
    await waitFor(() => expect(onGeschrieben).toHaveBeenCalledTimes(1));
  });

  it('bietet nur die frisch geladenen Einheiten an, nicht einen frischen Cache', async () => {
    // Wie in der App: zehn Sekunden gilt der Cache als frisch.
    const client = erzeugeQueryClient({
      queries: { retry: false, staleTime: 10_000 },
      mutations: { retry: false },
    });
    // Der Cache kennt eine Einheit, die der Server inzwischen aufgelöst hat.
    client.setQueryData(einsatzKeys.personenEinheiten(1), [{ id: 9, name: 'Wache Alt' }]);
    renderMitProviders(
      <Patientenkopf
        einsatzId={1}
        person={basis as PersonDetail}
        darfSchreiben
        onGeschrieben={vi.fn()}
      />,
      { client },
    );
    const kopf = screen.getByRole('region', { name: 'Patientenkopf' });
    await userEvent.click(
      within(kopf).getByRole('button', { name: 'Versorgende Einheit eintragen' }),
    );
    await oeffne('Versorgende Einheit');
    await waitFor(() => expect(optionenVon('Versorgende Einheit')).toContain('RTW 1'));
    expect(optionenVon('Versorgende Einheit')).not.toContain('Wache Alt');
  });

  it('sperrt die Einheit ohne Server mit Grund', () => {
    const { kopf } = zeige(versorgt);
    act(() => meldeServerErreichbar(false));
    expect(within(kopf).getByText(EINHEIT_OHNE_NETZ)).toBeInTheDocument();
    expect(kopf.querySelector('[data-lfh="versorgt-von"]')?.textContent).toBe('Streife 2 · Bühne');
  });
});

/**
 * „Rettungsmittel“ (LLH-1573, design.md D3/D4/D6): Stand der Anforderung mit Verweis auf die Karte,
 * der Sprung in die Erfassung, solange keine läuft, und die Verbleib-Vorbelegung beim Eintreffen.
 */
describe('Patientenkopf — Rettungsmittel (LLH-1573)', () => {
  const zugesagt = {
    rettungsmittel: {
      nachforderung_id: 3,
      art: 'RTW',
      status: 'zugesagt' as const,
      rufnamen: ['RTW 1/83-1'],
      leitstelle_einsatznummer: '2611-0815',
    },
  };

  it('nennt den Stand und verweist auf die Karte', () => {
    const { kopf } = zeige(zugesagt, { darfSchreiben: false });
    expect(within(kopf).getByText('Rettungsmittel')).toBeInTheDocument();
    expect(kopf.querySelector('[data-lfh="rettungsmittel"]')?.textContent).toBe(
      'RTW · Zugesagt · RTW 1/83-1 · Einsatznr. 2611-0815',
    );
    expect(within(kopf).getByRole('link', { name: 'RTW' })).toHaveAttribute(
      'href',
      '/einsaetze/1/nachforderungen?nachforderung=3',
    );
    expect(within(kopf).queryByRole('button', { name: /Rettungsmittel anfordern/ })).toBeNull();
  });

  it('lässt die Zeile lesend ohne Anforderung weg', () => {
    const { kopf } = zeige({}, { darfSchreiben: false });
    expect(within(kopf).queryByText('Rettungsmittel')).toBeNull();
  });

  it('springt ohne laufende Anforderung in die Erfassung', () => {
    const { kopf } = zeige();
    expect(within(kopf).getByRole('link', { name: /Rettungsmittel anfordern/ })).toHaveAttribute(
      'href',
      '/einsaetze/1/nachforderungen?neu=1&person=10',
    );
  });

  it('belegt beim Eintreffen den Verbleib mit Rettungsmittel und Einsatznummer vor', async () => {
    const { kopf } = zeige({
      rettungsmittel: { ...zugesagt.rettungsmittel, status: 'eingetroffen' },
    });
    await userEvent.click(within(kopf).getByRole('button', { name: 'Verbleib erfassen' }));
    const paneel = await screen.findByRole('region', { name: 'Verbleib erfassen' });
    expect(within(paneel).getByLabelText(/Rettungsmittel/)).toHaveValue('RTW 1/83-1');
    expect(within(paneel).getByLabelText('Einsatznummer Leitstelle')).toHaveValue('2611-0815');
    await userEvent.click(within(paneel).getByRole('button', { name: 'Erfassen' }));
    await waitFor(() =>
      expect(gesendet).toEqual([
        {
          pfad: 'whereabouts',
          body: expect.objectContaining({
            art: 'transport',
            transportmittel: 'RTW 1/83-1',
            transport_durch: 'fremd',
            leitstelle_einsatznummer: '2611-0815',
          }),
        },
      ]),
    );
  });
});

describe('Patientenkopf — Anlass der Hilfeleistung (LLH-1566)', () => {
  it('nennt den Anlass oder „kein Anlass“', () => {
    const { kopf } = zeige({ anlass: 'intoxikation' });
    expect(kopf.querySelector('[data-lfh="anlass"]')?.textContent).toBe('Intoxikation');
  });

  it('ohne Anlass und ohne Sichtrecht bietet der Kopf keinen Anlass an', () => {
    const { kopf } = zeige({}, { darfSichten: false });
    expect(kopf.querySelector('[data-lfh="anlass"]')).toBeNull();
    expect(within(kopf).queryByRole('button', { name: /^Anlass / })).toBeNull();
  });

  it('legt den Anlass im Paneel fest, ohne Dialog', async () => {
    const { kopf, onGeschrieben } = zeige();
    await userEvent.click(within(kopf).getByRole('button', { name: 'Anlass festlegen' }));
    const paneel = screen.getByRole('region', { name: 'Anlass festlegen' });
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(
      within(within(paneel).getByRole('radiogroup', { name: 'Anlass' })).getByRole('radio', {
        name: 'Hitze / Kälte',
      }),
    );
    await userEvent.click(within(paneel).getByRole('button', { name: 'Anlass festlegen' }));
    await waitFor(() => expect(onGeschrieben).toHaveBeenCalledTimes(1));
    expect(gesendet).toEqual([
      { pfad: 'reason', body: { anlass: 'hitze_kaelte', client_id: expect.any(String) } },
    ]);
  });

  it('verlangt ohne bisherigen Anlass eine Wahl, bevor es sendet', async () => {
    const { kopf } = zeige();
    await userEvent.click(within(kopf).getByRole('button', { name: 'Anlass festlegen' }));
    const paneel = screen.getByRole('region', { name: 'Anlass festlegen' });
    await userEvent.click(within(paneel).getByRole('button', { name: 'Anlass festlegen' }));
    expect(await within(paneel).findByText('Anlass fehlt')).toBeInTheDocument();
    expect(gesendet).toEqual([]);
  });

  it('nimmt einen gesetzten Anlass per Tipp auf die gewählte Fläche zurück', async () => {
    const { kopf } = zeige({ anlass: 'psychisch' });
    await userEvent.click(within(kopf).getByRole('button', { name: 'Anlass bearbeiten' }));
    const paneel = screen.getByRole('region', { name: 'Anlass festlegen' });
    const gruppe = within(paneel).getByRole('radiogroup', { name: 'Anlass' });
    expect(within(gruppe).getByRole('radio', { name: 'Psychisch' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await userEvent.click(within(gruppe).getByRole('radio', { name: 'Psychisch' }));
    await userEvent.click(within(paneel).getByRole('button', { name: 'Anlass festlegen' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toEqual({
      pfad: 'reason',
      body: { anlass: null, client_id: expect.any(String) },
    });
  });

  it('sendet einen unverändert abgeschickten Anlass nicht erneut', async () => {
    const { kopf } = zeige({ anlass: 'psychisch' });
    await userEvent.click(within(kopf).getByRole('button', { name: 'Anlass bearbeiten' }));
    const paneel = screen.getByRole('region', { name: 'Anlass festlegen' });
    // Mutationsprobe: ohne Vergleich mit dem geltenden Stand abschicken — ein zweiter Verlaufseintrag, rot.
    await userEvent.click(within(paneel).getByRole('button', { name: 'Anlass festlegen' }));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Anlass festlegen' })).toBeNull(),
    );
    expect(gesendet).toEqual([]);
  });

  it('bietet ohne Sichtungsrecht (Betreuungsstelle) keinen Anlass an', () => {
    const { kopf } = zeige({ anlass: 'verletzung' }, { darfSichten: false });
    expect(within(kopf).queryByRole('button', { name: /^Anlass / })).toBeNull();
  });

  it('bietet an einer vermissten Person keinen Anlass an', () => {
    const { kopf } = zeige({ status: 'vermisst' });
    expect(within(kopf).queryByRole('button', { name: 'Anlass festlegen' })).toBeNull();
  });
});

describe('Patientenkopf am Spiegel (LLH-1492, design.md D13)', () => {
  it('erfasst Einträge (als Antrag), ändert aber nichts: Zustand, PAT und Versorgt von gesperrt', async () => {
    server.use(
      meHandler(benutzerFixture({ id: 11 })),
      http.post('/api/incidents/1/persons/10/notes', async ({ request }) => {
        gesendet.push({ pfad: 'notes', body: await request.json() });
        return HttpResponse.json({ antrag: { id: 8, zustand: 'ausstehend' } }, { status: 202 });
      }),
    );
    const { kopf, onGeschrieben } = zeige({}, { darfSchreiben: false, darfErfassen: true });
    // Erfassen: Sichtung, Verbleib, Notiz, Transport, Maßnahme, Verletzung.
    expect(within(kopf).getByRole('button', { name: /^Nachsichten/ })).toBeInTheDocument();
    expect(within(kopf).getByRole('button', { name: 'Verbleib erfassen' })).toBeInTheDocument();
    expect(within(kopf).getByRole('button', { name: 'Maßnahme erfassen' })).toBeInTheDocument();
    // Ändern bleibt gesperrt: Zustand / Verdacht nur als Text.
    expect(within(kopf).getByText('Verdacht auf Hüftfraktur')).toBeInTheDocument();
    expect(within(kopf).queryByRole('textbox', { name: /Zustand/ })).toBeNull();
    expect(within(kopf).queryByRole('button', { name: /Zustand/ })).toBeNull();
    expect(kopf.querySelector('[data-lfh="zustand"]')).not.toBeNull();

    await userEvent.type(screen.getByRole('textbox', { name: 'Verlaufsnotiz' }), 'Infusion läuft');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    // Beantragt ist kein neuer Serverstand: die Seite lädt nicht neu.
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Verlaufsnotiz' })).toHaveValue(''),
    );
    expect(onGeschrieben).not.toHaveBeenCalled();
  });

  it('zeigt beantragte Einträge an der Person, getrennt von „Offline vorgemerkt“', async () => {
    server.use(meHandler(benutzerFixture({ id: 11 })));
    const client = erzeugeQueryClient({ queries: { retry: false } });
    client.setQueryData(einsatzKeys.antraege(1), [
      {
        id: 5,
        art: 'sichtung',
        zustand: 'ausstehend',
        erfasst_at: '2026-10-18 10:00:00',
        ziel: { pid: 10 },
        daten: { kategorie: 'sk1', client_id: 'a-5' },
      },
      {
        id: 6,
        art: 'sichtung',
        zustand: 'ausstehend',
        erfasst_at: '2026-10-18 10:00:00',
        ziel: { pid: 99 },
        daten: { kategorie: 'sk3', client_id: 'a-6' },
      },
    ]);
    renderMitProviders(
      <Patientenkopf einsatzId={1} person={basis} darfSchreiben={false} darfErfassen />,
      { client },
    );
    const block = await screen.findByRole('region', { name: 'Beantragt' });
    expect(block).toHaveTextContent('Sichtung SK I');
    expect(block).not.toHaveTextContent('SK III');
    expect(screen.queryByRole('region', { name: 'Offline vorgemerkt' })).toBeNull();
  });
});

/**
 * Eine Form für „Bearbeiten“ (LLH-1769): ein gesetzter Stand wird am Wert mit Stift geändert, eine
 * leere Angabe fordert als Wort auf, ein neuer Eintrag entsteht über einen Rahmenknopf.
 */
describe('Patientenkopf — eine Form für Bearbeiten (LLH-1769)', () => {
  it('bietet an einem gesetzten Anlass den Stift am Wert an', async () => {
    const { kopf } = zeige({ anlass: 'internistisch' } as Partial<PersonDetail>);
    const knopf = within(kopf).getByRole('button', { name: 'Anlass bearbeiten' });
    expect(knopf).toHaveTextContent('Internistisch');
    expect(knopf).toHaveAttribute('aria-expanded', 'false');
    expect(within(kopf).queryByRole('button', { name: 'Anlass festlegen' })).toBeNull();
    await userEvent.click(knopf);
    expect(screen.getByRole('region', { name: 'Anlass festlegen' })).toBeInTheDocument();
    expect(knopf).toHaveAttribute('aria-expanded', 'true');
  });

  it('fordert ohne Anlass als Wort auf', () => {
    const { kopf } = zeige();
    const knopf = within(kopf).getByRole('button', { name: 'Anlass festlegen' });
    expect(knopf.className).toMatch(/ant-btn-link/);
    expect(within(kopf).queryByRole('button', { name: 'Anlass bearbeiten' })).toBeNull();
  });

  it('bietet an einem gesetzten Transport den Stift am Wert an', async () => {
    const { kopf } = zeige({
      transport_prioritaet: 'dringlich',
      transport_art: 'liegend',
    } as Partial<PersonDetail>);
    const knopf = within(kopf).getByRole('button', { name: 'Transport bearbeiten' });
    expect(knopf).toHaveTextContent(/dringlich · liegend/);
    expect(within(kopf).queryByRole('button', { name: 'Transport festlegen' })).toBeNull();
    await userEvent.click(knopf);
    expect(screen.getByRole('region', { name: 'Transport festlegen' })).toBeInTheDocument();
  });

  it('fordert ohne Transport als Wort auf', () => {
    const { kopf } = zeige();
    const knopf = within(kopf).getByRole('button', { name: 'Transport festlegen' });
    expect(knopf.className).toMatch(/ant-btn-link/);
  });

  it('ohne Behandlungsrecht steht der Transport nur als Text', () => {
    const { kopf } = zeige(
      { transport_prioritaet: 'dringlich', transport_art: 'liegend' } as Partial<PersonDetail>,
      { darfBehandeln: false },
    );
    expect(within(kopf).queryByRole('button', { name: /^Transport / })).toBeNull();
    expect(kopf.querySelector('[data-lfh="transport"]')).toHaveTextContent(/dringlich · liegend/);
  });

  it('an einer stornierten Person stehen Anlass und Transport nur als Text', () => {
    const { kopf } = zeige({
      anlass: 'internistisch',
      transport_prioritaet: 'dringlich',
      storniert_at: '2026-10-18 10:00:00',
    } as Partial<PersonDetail>);
    expect(within(kopf).queryByRole('button', { name: /^(Anlass|Transport) / })).toBeNull();
    expect(kopf.querySelector('[data-lfh="anlass"]')).toHaveTextContent('Internistisch');
  });

  it('neue Einträge sind Textknöpfe „+ Etikett“, kein Rahmenknopf (LLH-2420)', () => {
    const { kopf } = zeige();
    for (const name of ['Maßnahme erfassen', 'Verletzung markieren']) {
      expect(within(kopf).getByRole('button', { name }).className).toMatch(/ant-btn-link/);
    }
  });

  it('„Verbleib erfassen“ ist ein Textknopf', () => {
    const { kopf } = zeige();
    expect(within(kopf).getByRole('button', { name: 'Verbleib erfassen' }).className).toMatch(
      /ant-btn-text/,
    );
  });
});

describe('Patientenkopf — Maßnahme vor dem Einsatzbeginn (LLH-2423)', () => {
  /** Einsatzbeginn vor einer Stunde, auf die Minute. */
  const beginn = () => dayjs().startOf('minute').subtract(60, 'minute');
  /** Volle Zeitgruppe, wie das Feld sie liest (ohne Konventionen: taktisch, Browserzone). */
  const dtg = (d: Dayjs) => `${d.format('DDHHmm')}${MONATE_DTG[d.month()]}${d.format('YY')}`;

  function einsatzMitBeginn(d: Dayjs) {
    server.use(
      http.get('/api/incidents/1', () =>
        HttpResponse.json(einsatzFixture({ begonnen_at: alsBackendZeit(d) })),
      ),
    );
  }

  async function oeffnePaneel() {
    const { kopf, onGeschrieben } = zeige();
    const nutzer = userEvent.setup();
    await nutzer.click(within(kopf).getByRole('button', { name: 'Maßnahme erfassen' }));
    const paneel = screen.getByRole('region', { name: 'Maßnahme erfassen' });
    await nutzer.click(within(paneel).getByRole('radio', { name: 'Blutstillung' }));
    const feld = within(paneel).getByLabelText('Durchgeführt (optional)');
    const trage = async (d: Dayjs | null) => {
      await nutzer.clear(feld);
      if (d) await nutzer.type(feld, dtg(d));
      await nutzer.tab();
    };
    const hinweis = () => paneel.querySelector('[data-ungewoehnlich]');
    return { nutzer, paneel, feld, trage, hinweis, onGeschrieben };
  }

  // Der Mausdruck auf „Erfassen“ übernimmt die Zeit erst; käme die Zeile des Hinweises dann neu
  // dazu, rutschte der Knopf unter dem Zeiger weg. Die Geometrie belegt
  // `e2e/personen-detail.spec.ts`, hier steht, dass die Zeile nicht am Grund hängt.
  it('hält die Zeile des Hinweises frei, bevor es einen gibt', async () => {
    const b = beginn();
    einsatzMitBeginn(b);
    const { paneel, trage, hinweis } = await oeffnePaneel();

    const zeile = paneel.querySelector('[data-lfh="hinweis-zeile"]');
    expect(zeile).toBeInTheDocument();
    expect(hinweis()).toBeNull();

    await trage(b.subtract(20, 'minute'));
    await waitFor(() => expect(hinweis()).toBeInTheDocument());
    expect(zeile).toContainElement(hinweis() as HTMLElement);
  });

  it('fragt einmal nach und speichert beim zweiten Druck die Zeit vor dem Beginn', async () => {
    const b = beginn();
    einsatzMitBeginn(b);
    const { nutzer, paneel, feld, trage, hinweis, onGeschrieben } = await oeffnePaneel();
    const zeit = b.subtract(20, 'minute');
    await trage(zeit);

    await waitFor(() =>
      expect(hinweis()).toHaveTextContent(/^liegt 20 min vor der Alarmzeit \(.+\)$/),
    );
    await nutzer.click(within(paneel).getByRole('button', { name: 'Erfassen' }));

    expect(
      await within(paneel).findByRole('button', { name: 'Trotzdem erfassen' }),
    ).toBeInTheDocument();
    expect(gesendet).toEqual([]);
    await waitFor(() => expect(feld).toHaveFocus());

    await nutzer.click(within(paneel).getByRole('button', { name: 'Trotzdem erfassen' }));

    await waitFor(() => expect(onGeschrieben).toHaveBeenCalledTimes(1));
    expect(gesendet).toEqual([
      {
        pfad: 'interventions',
        body: {
          art: 'blutstillung',
          zeitpunkt_at: alsBackendZeit(zeit),
          client_id: expect.any(String),
        },
      },
    ]);
  });

  it('eine Zeit nach dem Beginn sendet ohne Rückfrage', async () => {
    const b = beginn();
    einsatzMitBeginn(b);
    const { nutzer, paneel, trage, hinweis } = await oeffnePaneel();
    await trage(b.add(10, 'minute'));

    await nutzer.click(within(paneel).getByRole('button', { name: 'Erfassen' }));

    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(hinweis()).toBeNull();
  });

  it('die Bestätigung gilt nur für diese Zeit: eine andere vor dem Beginn fragt erneut', async () => {
    const b = beginn();
    einsatzMitBeginn(b);
    const { nutzer, paneel, trage } = await oeffnePaneel();
    await trage(b.subtract(20, 'minute'));
    await nutzer.click(within(paneel).getByRole('button', { name: 'Erfassen' }));
    await within(paneel).findByRole('button', { name: 'Trotzdem erfassen' });

    await trage(b.subtract(30, 'minute'));

    const knopf = await within(paneel).findByRole('button', { name: 'Erfassen' });
    await nutzer.click(knopf);
    await within(paneel).findByRole('button', { name: 'Trotzdem erfassen' });
    expect(gesendet).toEqual([]);
  });

  it('ohne Zeit sendet es sofort, auch nach einer Anfrage', async () => {
    const b = beginn();
    einsatzMitBeginn(b);
    const { nutzer, paneel, trage } = await oeffnePaneel();
    await trage(b.subtract(20, 'minute'));
    await nutzer.click(within(paneel).getByRole('button', { name: 'Erfassen' }));
    await within(paneel).findByRole('button', { name: 'Trotzdem erfassen' });

    await trage(null);
    await nutzer.click(await within(paneel).findByRole('button', { name: 'Erfassen' }));

    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0].body).toEqual({ art: 'blutstillung', client_id: expect.any(String) });
  });

  it('kennt das Gerät den Einsatzbeginn nicht, fragt es nicht und sendet', async () => {
    server.use(
      http.get('/api/incidents/1', () => HttpResponse.json({ error: 'kaputt' }, { status: 500 })),
    );
    const { nutzer, paneel, trage, hinweis } = await oeffnePaneel();
    const zeit = beginn().subtract(20, 'minute');
    await trage(zeit);

    await nutzer.click(within(paneel).getByRole('button', { name: 'Erfassen' }));

    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(hinweis()).toBeNull();
    expect(gesendet[0].body).toMatchObject({ zeitpunkt_at: alsBackendZeit(zeit) });
  });

  it('lädt der Einsatz noch, fragt das Paneel nicht und sendet', async () => {
    server.use(
      http.get('/api/incidents/1', async () => {
        await delay('infinite');
        return HttpResponse.json(einsatzFixture());
      }),
    );
    const { nutzer, paneel, trage, hinweis } = await oeffnePaneel();
    const zeit = beginn().subtract(20, 'minute');
    await trage(zeit);

    await nutzer.click(within(paneel).getByRole('button', { name: 'Erfassen' }));

    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(hinweis()).toBeNull();
    expect(gesendet[0].body).toMatchObject({ zeitpunkt_at: alsBackendZeit(zeit) });
  });
});

describe('Patientenkopf — PZC (LLH-2550)', () => {
  const mitPzc: Partial<PersonDetail> = {
    alter_geschaetzt: 67,
    transport_prioritaet: 'sofort',
    transport_at: '2026-10-18 09:50:00',
    transport_pzc_indikation: '332',
    transport_pzc_dringlichkeit: 1,
    transport_pzc_liste: 'ost-1.1',
  };

  it('nennt den Code vor der Transportzeile, gruppiert, mit Klartext', async () => {
    const { kopf } = zeige(mitPzc, { darfSchreiben: false });
    const code = kopf.querySelector<HTMLElement>('[data-lfh="pzc-code"]');
    expect(code?.textContent).toBe('PZC332671');
    expect([...code!.querySelectorAll('span')].map((g) => g.textContent)).toEqual([
      'PZC',
      '332',
      '67',
      '1',
    ]);
    await waitFor(() =>
      expect(kopf.querySelector('[data-lfh="pzc-klartext"]')?.textContent).toBe(
        'STEMI / „OMI“ · 67 J · Notfall',
      ),
    );
  });

  it('fehlt das Alter, steht „Alter fehlt“ und „+ Alter“ öffnet die Angabe', async () => {
    const onAlterAngeben = vi.fn();
    const { kopf } = zeige({ ...mitPzc, alter_geschaetzt: null }, { onAlterAngeben });
    expect(kopf.querySelector('[data-lfh="pzc-code"]')?.textContent).toBe('PZC332––1');
    expect(kopf.querySelector('[data-lfh="pzc-klartext"]')?.textContent).toMatch(/Alter fehlt/);
    await userEvent.click(within(kopf).getByRole('button', { name: 'Alter eintragen' }));
    expect(onAlterAngeben).toHaveBeenCalledTimes(1);
  });

  it('ein Stand nur mit PZC ist ein Transport, kein „+ Transport“', () => {
    const { kopf } = zeige({
      transport_at: '2026-10-18 09:50:00',
      transport_pzc_dringlichkeit: 2,
    });
    expect(kopf.querySelector('[data-lfh="pzc-code"]')?.textContent).toBe('PZC–––452');
    expect(within(kopf).queryByRole('button', { name: 'Transport festlegen' })).toBeNull();
    expect(within(kopf).getByRole('button', { name: 'Transport bearbeiten' })).toBeEnabled();
  });
});

describe('Patientenkopf — Zielklinik (LLH-2552)', () => {
  const mitZiel: Partial<PersonDetail> = {
    transport_prioritaet: 'dringlich',
    transport_at: '2026-10-18 09:50:00',
    transport_zielklinik: 'Klinikum Musterstadt',
  };

  it('nennt die Zielklinik am Transport, nur lesend', () => {
    const { kopf } = zeige(mitZiel);
    expect(kopf.querySelector('[data-lfh="transport-zielklinik"]')?.textContent).toBe(
      'Zielklinik Klinikum Musterstadt',
    );
  });

  it('ein Stand nur mit Zielklinik ist ein Transport, kein „+ Transport“', () => {
    const { kopf } = zeige({
      transport_at: '2026-10-18 09:50:00',
      transport_zielklinik: 'Klinikum Musterstadt',
    });
    expect(within(kopf).queryByRole('button', { name: 'Transport festlegen' })).toBeNull();
    expect(within(kopf).getByRole('button', { name: 'Transport bearbeiten' })).toBeEnabled();
  });

  it('das Paneel trägt die Zielklinik unverändert weiter', async () => {
    const { kopf } = zeige(mitZiel);
    await userEvent.click(within(kopf).getByRole('button', { name: 'Transport bearbeiten' }));
    const paneel = screen.getByRole('region', { name: 'Transport festlegen' });
    await userEvent.click(
      within(within(paneel).getByRole('radiogroup', { name: 'Priorität' })).getByRole('radio', {
        name: 'sofort',
      }),
    );
    await userEvent.click(within(paneel).getByRole('button', { name: 'Transport festlegen' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toMatchObject({
      pfad: 'transport',
      body: { prioritaet: 'sofort', zielklinik: 'Klinikum Musterstadt' },
    });
  });

  it('belegt im Verbleib „Transport“ das Ziel mit der Zielklinik vor und nimmt sie beim Artwechsel zurück', async () => {
    const { kopf, onGeschrieben } = zeige(mitZiel);
    await userEvent.click(within(kopf).getByRole('button', { name: 'Verbleib erfassen' }));
    const paneel = screen.getByRole('region', { name: 'Verbleib erfassen' });
    await userEvent.click(within(paneel).getByRole('combobox', { name: 'Art' }));
    await userEvent.click(await screen.findByTitle('Transport'));
    expect(within(paneel).getByLabelText('Ziel')).toHaveValue('Klinikum Musterstadt');
    await userEvent.click(within(paneel).getByRole('combobox', { name: 'Art' }));
    await userEvent.click(await screen.findByTitle('verbleibt vor Ort'));
    expect(within(paneel).getByLabelText('Ziel')).toHaveValue('');
    await userEvent.click(within(paneel).getByRole('combobox', { name: 'Art' }));
    await userEvent.click(await screen.findByTitle('Transport'));
    await userEvent.type(
      within(paneel).getByRole('combobox', { name: /Rettungsmittel/ }),
      'RTW 3/83-2',
    );
    await userEvent.click(within(paneel).getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(onGeschrieben).toHaveBeenCalledTimes(1));
    expect(gesendet[0]).toMatchObject({
      pfad: 'whereabouts',
      body: { art: 'transport', ziel: 'Klinikum Musterstadt' },
    });
  });
});
