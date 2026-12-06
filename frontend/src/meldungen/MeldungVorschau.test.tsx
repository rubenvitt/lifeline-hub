import { screen } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import type { Meldung } from '../api/types';
import { datensatzAbfrage } from '../command-palette/datensatzAbfrage';
import { server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import MeldungVorschau from './MeldungVorschau';

const meldung = (over: Partial<Meldung> = {}): Meldung => ({
  id: 21,
  einsatz_id: 5,
  lfd_nr: 4,
  absender: 'Florian Nord 1',
  empfaenger: 'ELW 1',
  meldeweg: 'funk',
  inhalt: 'Deich instabil',
  meldungsart: 'sofortmeldung',
  prioritaet: 'dringend',
  richtung: 'intern',
  status: 'gesichtet',
  bearbeiter_id: null,
  bearbeiter_name: null,
  lagerelevant: false,
  ereigniszeit: '2026-06-12 09:00:00',
  eingang_at: '2026-06-12 09:05:00',
  etb_meldung_id: 7,
  auftrag_id: null,
  is_auftrag_aufgehoben: false,
  is_auftrag_verknuepft: false,
  erfasst_von_id: 1,
  erstellt_at: '2026-06-12 09:05:00',
  ist_offen: true,
  erledigt_at: null,
  bestaetigung_pflicht: false,
  bestaetigung_frist_at: null,
  eskaliert: false,
  bestaetigt_at: null,
  bestaetigt_von_id: null,
  bestaetigt_von_name: null,
  ist_bestaetigt: false,
  ist_ueberfaellig: false,
  ...over,
});

function meldungenHandler(antwort: Meldung[], zaehler?: { n: number }) {
  server.use(
    http.get('/api/incidents/5/reports', () => {
      if (zaehler) zaehler.n += 1;
      return HttpResponse.json(antwort);
    }),
  );
}

describe('MeldungVorschau (LFH-664)', () => {
  it('zeigt Nummer, Status mit Wort, Priorität, Absender → Empfänger, Inhalt und Bestätigung', async () => {
    meldungenHandler([
      meldung({ id: 20, lfd_nr: 3, inhalt: 'Andere Meldung' }),
      meldung({
        bestaetigung_pflicht: true,
        ist_bestaetigt: true,
        bestaetigt_von_name: 'Vitt',
        bestaetigt_at: '2026-06-12 09:06:00',
      }),
    ]);
    renderMitProviders(<MeldungVorschau einsatzId={5} id={21} />);

    expect(await screen.findByText('Deich instabil')).toBeInTheDocument();
    expect(screen.queryByText('Andere Meldung')).not.toBeInTheDocument();
    expect(screen.getByText('#4')).toBeInTheDocument();
    expect(screen.getByText('Gesichtet')).toBeInTheDocument();
    expect(screen.getByText('Dringend')).toBeInTheDocument();
    expect(screen.getByText('Florian Nord 1')).toBeInTheDocument();
    expect(screen.getByText('→ ELW 1')).toBeInTheDocument();
    expect(screen.getByText(/Quittiert von Vitt/)).toBeInTheDocument();
  });

  it('zeigt an einer erledigten Meldung, wann sie erledigt wurde — wie die Abgeschlossen-Ansicht', async () => {
    meldungenHandler([
      meldung({ status: 'erledigt', ist_offen: false, erledigt_at: '2026-06-12 10:00:00' }),
    ]);
    renderMitProviders(<MeldungVorschau einsatzId={5} id={21} />);

    expect(await screen.findByText(/Erledigt:/)).toBeInTheDocument();
  });

  /** Der schlimmste Fall: auf der Seite stünden alle Aktionen. Die Vorschau liest nur. */
  it('trägt keine Aktion, auch nicht an einer neuen bestätigungspflichtigen Meldung', async () => {
    meldungenHandler([
      meldung({
        status: 'neu',
        bestaetigung_pflicht: true,
        ist_bestaetigt: false,
        bestaetigung_frist_at: '2026-06-12 09:15:00',
      }),
    ]);
    renderMitProviders(<MeldungVorschau einsatzId={5} id={21} />);

    await screen.findByText('Deich instabil');
    // Der Bestätigungsstand steht da — nur der Knopf dazu nicht.
    expect(screen.getByText(/Bestätigung offen bis/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Bestätigen' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sichten' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Aktionen zu Meldung/ })).not.toBeInTheDocument();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryAllByRole('combobox')).toHaveLength(0);
  });

  it('führt den Verweis auf den Auftrag als Link', async () => {
    meldungenHandler([meldung({ auftrag_id: 33 })]);
    renderMitProviders(<MeldungVorschau einsatzId={5} id={21} />);

    const link = await screen.findByRole('link', { name: '› Auftrag' });
    expect(link).toHaveAttribute('href', '/einsaetze/5/auftraege?auftrag=33');
  });

  // LLH-1402: Die Vorschau ist die Karte der Seite, also trägt sie auch die Marke aus LLH-1382.
  it('zeigt an einer berichtigten Meldung die Marke „berichtigt“ mit Sprung ins ETB', async () => {
    meldungenHandler([meldung({ etb_berichtigung_id: 41, etb_berichtigung_lfd_nr: 9 })]);
    renderMitProviders(<MeldungVorschau einsatzId={5} id={21} />);

    const link = await screen.findByRole('link', { name: 'Berichtigung im ETB, Nr. 9' });
    expect(link).toHaveAttribute('href', '/einsaetze/5/etb?eintrag=41');
    expect(screen.getByText('berichtigt')).toBeInTheDocument();
    expect(screen.getByText('Deich instabil')).toBeInTheDocument();
  });

  it('zeigt ohne Berichtigung keine Marke', async () => {
    meldungenHandler([meldung()]);
    renderMitProviders(<MeldungVorschau einsatzId={5} id={21} />);

    await screen.findByText('Deich instabil');
    expect(screen.queryByText('berichtigt')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Berichtigung/ })).not.toBeInTheDocument();
  });

  it('sagt, dass die Meldung nicht mehr vorhanden ist', async () => {
    meldungenHandler([meldung({ id: 20, inhalt: 'Andere Meldung' })]);
    renderMitProviders(<MeldungVorschau einsatzId={5} id={21} />);

    expect(await screen.findByText('Die Meldung ist nicht mehr vorhanden.')).toBeInTheDocument();
    expect(screen.queryByText('Andere Meldung')).not.toBeInTheDocument();
  });

  /**
   * 30 s alt, also zwischen beiden Frischen: für die Palette (60 s) frisch, für die globale
   * Vorgabe (10 s) nicht. Mit „jetzt" bliebe der Test auch ohne geteilte Frische grün.
   */
  it('liest aus dem warmen Listenfach der Palette, ohne neu abzurufen', () => {
    const zaehler = { n: 0 };
    meldungenHandler([], zaehler);
    const client = new QueryClient();
    const abfrage = datensatzAbfrage.meldungen(5);
    client.setQueryData(abfrage.queryKey, [meldung()], { updatedAt: Date.now() - 30_000 });

    renderMitProviders(<MeldungVorschau einsatzId={5} id={21} />, { client });

    // Synchron: stünde der Inhalt erst nach einem Abruf da, fände `getBy` ihn hier nicht.
    expect(screen.getByText('Deich instabil')).toBeInTheDocument();
    expect(client.isFetching({ queryKey: abfrage.queryKey, exact: true })).toBe(0);
    expect(zaehler.n).toBe(0);
  });
});
