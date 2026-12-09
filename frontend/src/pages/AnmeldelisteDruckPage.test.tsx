import { http, HttpResponse } from 'msw';
import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Route, Routes } from 'react-router';
import { server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import type { Person } from '../api/types';
import AnmeldelisteDruckPage from './AnmeldelisteDruckPage';
import { rechteFuer } from '../test/rechte';

/**
 * Druck „Anmeldeliste“ (LLH-2552): dieselben Zeilen in derselben Folge wie die Ansicht, über den
 * protokollierenden Abruf, mit der PZC-Liste im Kopf.
 */

const EINSATZ = {
  id: 7,
  bezeichnung: 'ÜBUNG – Starkregen Musterstadt',
  einsatznummer_intern: 'E-2026-0007',
  status: 'aktiv',
  meine_rolle: 'einsatzleitung',
  meine_rechte: rechteFuer('einsatzleitung'),
};

function person(nr: number, over: Partial<Person> = {}): Person {
  return {
    id: nr * 10,
    einsatz_id: 7,
    registrier_nr: nr,
    status: 'betroffen',
    name: null,
    vorname: null,
    geschlecht: null,
    geburtsdatum: null,
    alter_geschaetzt: null,
    herkunft_adresse: null,
    antreff_ort: null,
    melder_kontakt: null,
    notiz: null,
    erfasst_at: '2026-12-09 06:00:00',
    erfasst_von: 1,
    geaendert_at: '2026-12-09 06:00:00',
    geaendert_von: 1,
    storniert_at: null,
    versorgung: 'offen',
    ...over,
  };
}

function rendere() {
  return renderMitProviders(
    <Routes>
      <Route path="/einsaetze/:id/personen/anmeldung-druck" element={<AnmeldelisteDruckPage />} />
    </Routes>,
    { route: '/einsaetze/7/personen/anmeldung-druck' },
  );
}

describe('AnmeldelisteDruckPage', () => {
  it('druckt nur die Wartenden in der Folge der Anmeldung, mit PZC-Liste', async () => {
    const abrufe = { druck: 0, liste: 0 };
    server.use(
      http.get('/api/incidents/7', () => HttpResponse.json(EINSATZ)),
      http.get('/api/incidents/7/persons/print', () => {
        abrufe.druck += 1;
        return HttpResponse.json([
          person(1, { transport_prioritaet: 'normal', transport_zielklinik: 'Klinikum Nord' }),
          person(2, {
            geschlecht: 'weiblich',
            alter_geschaetzt: 67,
            transport_prioritaet: 'dringlich',
            transport_pzc_indikation: '332',
            transport_pzc_dringlichkeit: 1,
            transport_pzc_liste: 'ost-1.1',
          }),
          person(3, { transport_prioritaet: 'sofort', aktuelle_verbleib_art: 'transport' }),
          person(4),
        ]);
      }),
      http.get('/api/incidents/7/persons', () => {
        abrufe.liste += 1;
        return HttpResponse.json([]);
      }),
    );
    rendere();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Drucken / als PDF' })).toBeEnabled(),
    );
    const zeilen = Array.from(
      document.querySelectorAll('[data-lfh="anmeldeliste-tabelle"] tbody tr'),
    ).map((tr) => Array.from(tr.querySelectorAll('td')).map((td) => td.textContent));
    expect(zeilen).toEqual([
      ['R-002', '332 67 1', 'STEMI / „OMI“', 'w', '—', '—'],
      ['R-001', '—', 'PZC fehlt', '—', '—', 'Klinikum Nord'],
    ]);
    expect(document.querySelector('[data-lfh="anmeldeliste-pzc-liste"]')?.textContent).toBe(
      'PZC-Liste: Berlin, Brandenburg, Sachsen, Sachsen-Anhalt · Version 1.1 (11.11.2022), gültig ab 01.02.2024',
    );
    expect(abrufe).toEqual({ druck: 1, liste: 0 });
  });
});
