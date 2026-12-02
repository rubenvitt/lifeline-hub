import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { BelegungVerlaufEintrag, StandVerlaufEintrag } from '../api/types';
import { server } from '../test/server';
import { renderMitProviders, setzeOnline } from '../test/utils';
import MeldeVerlauf from './MeldeVerlauf';

/**
 * Meldeverlauf. Die Anzeigezone ist Asia/Kolkata (UTC+5:30): der halbstündige Versatz macht eine
 * als Ortszeit gelesene UTC-Zeit sofort sichtbar.
 */
vi.mock('../anzeige/AnzeigeKonventionenContext', async () => {
  const format = await import('../anzeige/format');
  const zeit = await import('../anzeige/zeitDarstellung');
  const konventionen = {
    ...format.DEFAULT_KONVENTIONEN,
    zeitzone: 'Asia/Kolkata',
  };
  return {
    useAnzeigeKonventionen: () => ({
      konventionen,
      zeitpunkt: (s?: string | null) => zeit.zeitpunkt(s, konventionen),
      zeitKurz: (s?: string | null) => zeit.zeitKurz(s, konventionen),
      formatKoordinate: () => '',
      formatDistanz: () => '',
    }),
  };
});

const B = '/api/incidents/7/care';
/** Bezirke und Stände gehören seit LLH-1034 zum Modul Evakuierung. */
const E = '/api/incidents/7/evacuation';
const basis = (pfad: string) => (/^\/(districts|progress)\//.test(pfad) ? E : B);

const STAENDE: StandVerlaufEintrag[] = [
  {
    id: 3,
    evakuiert: 480,
    erhebung: 'gezaehlt',
    zeitpunkt_at: '2026-09-23 11:00:00',
    erfasst_at: '2026-09-23 11:00:02',
    erfasst_von: 'Leitung',
    aktuell: true,
  },
  {
    // Nachgetragen: Zeitpunkt 10:30, erfasst 11:05 (UTC).
    id: 4,
    evakuiert: 300,
    erhebung: 'gezaehlt',
    zeitpunkt_at: '2026-09-23 10:30:00',
    erfasst_at: '2026-09-23 11:05:00',
    erfasst_von: 'Stab S1',
    aktuell: false,
  },
  {
    id: 1,
    evakuiert: 212,
    erhebung: 'geschaetzt',
    zeitpunkt_at: '2026-09-23 10:00:00',
    erfasst_at: '2026-09-23 10:00:20',
    erfasst_von: 'Leitung',
    aktuell: false,
    zurueckgenommen_at: '2026-09-23 11:12:00',
    zurueckgenommen_von: 'Stab S1',
  },
];

const BELEGUNGEN: BelegungVerlaufEintrag[] = [
  {
    id: 9,
    belegt: 0,
    quelle: 'meldung',
    zeitpunkt_at: '2026-09-23 12:00:00',
    erfasst_at: '2026-09-23 12:00:00',
    erfasst_von: 'Leitung',
    aktuell: true,
  },
  {
    id: 8,
    belegt: 89,
    quelle: 'meldung',
    zeitpunkt_at: '2026-09-23 11:00:00',
    erfasst_at: '2026-09-23 11:00:00',
    erfasst_von: 'Leitung',
    aktuell: false,
  },
];

function liefere(pfad: string, antwort: unknown, status = 200) {
  const aufrufe = { n: 0 };
  server.use(
    http.get(`${basis(pfad)}${pfad}`, () => {
      aufrufe.n += 1;
      return HttpResponse.json(antwort as object, { status });
    }),
  );
  return aufrufe;
}

function faengeRuecknahme(pfadMuster: string, antwort: () => Response) {
  const ids: string[] = [];
  server.use(
    http.post(`${basis(pfadMuster)}${pfadMuster}`, ({ params }) => {
      ids.push(String(params.id));
      return antwort();
    }),
  );
  return ids;
}

const eintraege = () => screen.getAllByRole('listitem');

describe('MeldeVerlauf · Zustände', () => {
  it('lädt die Reihe des Bezirks und zeigt sie in Serverreihenfolge', async () => {
    const aufrufe = liefere('/districts/5/progress', STAENDE);
    renderMitProviders(<MeldeVerlauf einsatzId={7} art="bezirk" objektId={5} darfZuruecknehmen />);
    expect(await screen.findByText('480 evakuiert (gezählt)')).toBeInTheDocument();
    expect(eintraege().map((e) => e.textContent)).toEqual([
      expect.stringContaining('480 evakuiert'),
      expect.stringContaining('300 evakuiert'),
      expect.stringContaining('212 evakuiert'),
    ]);
    expect(aufrufe.n).toBe(1);
  });

  it('nennt den Ladefehler und zeigt NICHT „Noch keine Meldung“', async () => {
    liefere('/districts/5/progress', { error: 'kaputt' }, 500);
    renderMitProviders(<MeldeVerlauf einsatzId={7} art="bezirk" objektId={5} darfZuruecknehmen />);
    const alarm = await screen.findByRole('alert');
    expect(alarm).toHaveTextContent('Verlauf konnte nicht geladen werden');
    expect(screen.queryByText('Noch keine Meldung.')).not.toBeInTheDocument();
    expect(within(alarm).getByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
  });

  it('der Ladezustand steht in Worten da, nicht nur als Skelett', async () => {
    server.use(http.get(`${E}/districts/5/progress`, () => new Promise<Response>(() => {})));
    renderMitProviders(<MeldeVerlauf einsatzId={7} art="bezirk" objektId={5} darfZuruecknehmen />);
    expect(await screen.findByText('Verlauf wird geladen …')).toBeVisible();
  });

  it('eine leere Reihe sagt „Noch keine Meldung.“', async () => {
    liefere('/positions/9/occupancies', []);
    renderMitProviders(<MeldeVerlauf einsatzId={7} art="stelle" objektId={9} darfZuruecknehmen />);
    expect(await screen.findByText('Noch keine Meldung.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('MeldeVerlauf · ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
  afterEach(() => setzeOnline(true));

  it('ohne Netz, ohne Stand: Ladefehler statt endlosem „Verlauf wird geladen …“', async () => {
    setzeOnline(false);
    const aufrufe = liefere('/districts/5/progress', STAENDE);
    renderMitProviders(<MeldeVerlauf einsatzId={7} art="bezirk" objektId={5} darfZuruecknehmen />);
    const alarm = await screen.findByRole('alert');
    expect(alarm).toHaveTextContent('Verlauf konnte nicht geladen werden');
    expect(within(alarm).getByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
    expect(screen.queryByText('Verlauf wird geladen …')).toBeNull();
    expect(screen.queryByText('Noch keine Meldung.')).toBeNull();
    expect(aufrufe.n).toBe(0);
  });
});

describe('MeldeVerlauf · Kennzeichnung', () => {
  it('aktuell, nachgetragen und zurückgenommen stehen je als WORT an der richtigen Meldung', async () => {
    liefere('/districts/5/progress', STAENDE);
    renderMitProviders(<MeldeVerlauf einsatzId={7} art="bezirk" objektId={5} darfZuruecknehmen />);
    await screen.findByText('480 evakuiert (gezählt)');
    const [aktuell, nachgetragen, zurueck] = eintraege();

    expect(aktuell).toHaveTextContent('aktueller Stand');
    expect(aktuell).not.toHaveTextContent('nachgetragen');
    expect(aktuell).not.toHaveTextContent('zurückgenommen');

    // Zeitpunkt 10:30 UTC = 1600 in Kolkata; erfasst 11:05 UTC = 1635.
    expect(nachgetragen).toHaveTextContent(/1600/);
    expect(nachgetragen).toHaveTextContent(/nachgetragen um \d*1635/);
    expect(nachgetragen).not.toHaveTextContent('aktueller Stand');

    // 20 s zwischen Zeitpunkt und Erfassung: KEINE Nachtragung.
    expect(zurueck).not.toHaveTextContent('nachgetragen');
    expect(zurueck).toHaveTextContent(/zurückgenommen \d*1642 von Stab S1/);
    expect(zurueck).not.toHaveTextContent('aktueller Stand');
    expect(zurueck).toHaveAttribute('data-toenung', 'berichtigung');
    expect(aktuell).not.toHaveAttribute('data-toenung');
  });

  it('die Stelle nennt ihre aktuelle Meldung „aktuelle Belegung“', async () => {
    liefere('/positions/9/occupancies', BELEGUNGEN);
    renderMitProviders(<MeldeVerlauf einsatzId={7} art="stelle" objektId={9} darfZuruecknehmen />);
    await screen.findByText('0 untergebracht');
    expect(eintraege()[0]).toHaveTextContent('aktuelle Belegung');
  });
});

describe('MeldeVerlauf · Herkunft Registrierung (LLH-1612)', () => {
  it('eine Meldung aus der Registrierung nennt die Herkunft und bietet kein „Zurücknehmen“', async () => {
    liefere('/positions/9/occupancies', [
      {
        id: 12,
        belegt: 15,
        quelle: 'registrierung',
        zeitpunkt_at: '2026-09-23 13:00:00',
        erfasst_at: '2026-09-23 13:00:00',
        erfasst_von: 'Leitung',
        aktuell: true,
      },
      ...BELEGUNGEN.map((b) => ({ ...b, aktuell: false })),
    ]);
    renderMitProviders(<MeldeVerlauf einsatzId={7} art="stelle" objektId={9} darfZuruecknehmen />);
    await screen.findByText('15 untergebracht');
    expect(eintraege()[0]).toHaveTextContent('Herkunft Registrierung');
    expect(within(eintraege()[0]).queryByRole('button')).not.toBeInTheDocument();
    // Von Hand gemeldete tragen keine Herkunft und bleiben zurücknehmbar.
    expect(eintraege()[1]).not.toHaveTextContent('Registrierung');
    expect(within(eintraege()[1]).getByRole('button', { name: /zurücknehmen$/ })).toBeEnabled();
  });
});

describe('MeldeVerlauf · Zurücknehmen', () => {
  it('Auslöser nur an nicht zurückgenommenen Meldungen, mit Anzahl und Uhrzeit im Namen', async () => {
    liefere('/districts/5/progress', STAENDE);
    renderMitProviders(<MeldeVerlauf einsatzId={7} art="bezirk" objektId={5} darfZuruecknehmen />);
    await screen.findByText('480 evakuiert (gezählt)');
    const knoepfe = screen.getAllByRole('button', { name: /zurücknehmen$/ });
    expect(knoepfe).toHaveLength(2);
    expect(knoepfe[1]).toHaveAccessibleName(/^Meldung 300 von \d*1600 zurücknehmen$/);
    expect(within(eintraege()[2]).queryByRole('button')).not.toBeInTheDocument();
  });

  it('ohne Schreibrecht gibt es keinen Auslöser und keine eigene Hinweiszeile', async () => {
    liefere('/districts/5/progress', STAENDE);
    const { container } = renderMitProviders(
      <MeldeVerlauf einsatzId={7} art="bezirk" objektId={5} darfZuruecknehmen={false} />,
    );
    await screen.findByText('480 evakuiert (gezählt)');
    expect(screen.queryByRole('button', { name: /zurücknehmen$/ })).not.toBeInTheDocument();
    expect(container.querySelector('[data-lfh="verlauf-sperre"]')).toBeNull();
  });

  it('geschlossene Stelle: keine Auslöser, genau eine Hinweiszeile', async () => {
    liefere('/positions/9/occupancies', BELEGUNGEN);
    const { container } = renderMitProviders(
      <MeldeVerlauf
        einsatzId={7}
        art="stelle"
        objektId={9}
        darfZuruecknehmen={false}
        sperrHinweis="Stelle geschlossen: Zurücknehmen gesperrt"
      />,
    );
    await screen.findByText('89 untergebracht');
    expect(screen.queryByRole('button', { name: /zurücknehmen$/ })).not.toBeInTheDocument();
    expect(container.querySelectorAll('[data-lfh="verlauf-sperre"]')).toHaveLength(1);
    expect(screen.getByText('Stelle geschlossen: Zurücknehmen gesperrt')).toBeInTheDocument();
  });

  it('Abbrechen der Rückfrage sendet nichts', async () => {
    liefere('/districts/5/progress', STAENDE);
    const ids = faengeRuecknahme('/progress/:id/undo', () => HttpResponse.json({}));
    renderMitProviders(<MeldeVerlauf einsatzId={7} art="bezirk" objektId={5} darfZuruecknehmen />);
    await screen.findByText('480 evakuiert (gezählt)');
    await userEvent.click(screen.getByRole('button', { name: /^Meldung 300 von/ }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(/Meldung 300 evakuiert \(gezählt\) von .* zurücknehmen\?/);
    expect(dialog).not.toHaveTextContent('Aktuell');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    expect(ids).toEqual([]);
  });

  it('Bestätigen sendet genau EINE Rücknahme an die gewählte Meldung, die Rückfrage nennt „aktuell“', async () => {
    liefere('/districts/5/progress', STAENDE);
    const ids = faengeRuecknahme('/progress/:id/undo', () =>
      HttpResponse.json({ meldung_id: 3, bezirk: {} }),
    );
    renderMitProviders(<MeldeVerlauf einsatzId={7} art="bezirk" objektId={5} darfZuruecknehmen />);
    await screen.findByText('480 evakuiert (gezählt)');
    await userEvent.click(screen.getByRole('button', { name: /^Meldung 480 von/ }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(
      /Aktuellen Stand 480 evakuiert \(gezählt\) von .* zurücknehmen\?/,
    );
    expect(dialog).toHaveTextContent('Bleibt als „zurückgenommen“ in Verlauf und ETB.');
    const ok = within(dialog).getByRole('button', { name: 'Zurücknehmen' });
    expect(ok).toHaveClass('ant-btn-dangerous');
    await userEvent.click(ok);
    await waitFor(() => expect(ids).toEqual(['3']));
  });

  it('eine Belegungsmeldung geht an die Rücknahme-Route der Belegungen', async () => {
    liefere('/positions/9/occupancies', BELEGUNGEN);
    const ids = faengeRuecknahme('/occupancies/:id/undo', () =>
      HttpResponse.json({ meldung_id: 8, stelle: {} }),
    );
    renderMitProviders(<MeldeVerlauf einsatzId={7} art="stelle" objektId={9} darfZuruecknehmen />);
    await screen.findByText('89 untergebracht');
    await userEvent.click(screen.getByRole('button', { name: /^Meldung 89 von/ }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(/Meldung 89 untergebracht von .* zurücknehmen\?/);
    expect(dialog).not.toHaveTextContent('Aktuelle Belegung');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zurücknehmen' }));
    await waitFor(() => expect(ids).toEqual(['8']));
  });

  it('ein Fehler bleibt IM offenen Dialog und erscheint nicht als Toast', async () => {
    liefere('/districts/5/progress', STAENDE);
    faengeRuecknahme('/progress/:id/undo', () =>
      HttpResponse.json({ error: 'Die Standmeldung ist bereits zurückgenommen' }, { status: 422 }),
    );
    renderMitProviders(<MeldeVerlauf einsatzId={7} art="bezirk" objektId={5} darfZuruecknehmen />);
    await screen.findByText('480 evakuiert (gezählt)');
    await userEvent.click(screen.getByRole('button', { name: /^Meldung 300 von/ }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zurücknehmen' }));
    expect(
      await within(dialog).findByText('Die Standmeldung ist bereits zurückgenommen'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Rücknahme fehlgeschlagen')).toBeInTheDocument();
    // Gezählt wird die Message-Queue selbst: stünde der Grund zusätzlich im Toast, fände die
    // Abfrage im Dialog ihn trotzdem.
    const toasts = document.querySelector('.ant-message');
    expect(toasts?.textContent ?? '').not.toContain('bereits zurückgenommen');
    expect(dialog.closest('.ant-zoom-leave')).toBeNull();
  });

  it('ein alter Grund wandert nicht in eine neue Rückfrage', async () => {
    liefere('/districts/5/progress', STAENDE);
    faengeRuecknahme('/progress/:id/undo', () =>
      HttpResponse.json({ error: 'Alter Grund' }, { status: 422 }),
    );
    renderMitProviders(<MeldeVerlauf einsatzId={7} art="bezirk" objektId={5} darfZuruecknehmen />);
    await screen.findByText('480 evakuiert (gezählt)');
    await userEvent.click(screen.getByRole('button', { name: /^Meldung 300 von/ }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zurücknehmen' }));
    await within(dialog).findByText('Alter Grund');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    await userEvent.click(screen.getByRole('button', { name: /^Meldung 480 von/ }));
    // Die neue Rückfrage steht (sie nennt 480), der alte Grund ist weg.
    await waitFor(() =>
      expect(screen.getAllByRole('dialog').some((d) => d.textContent?.includes('480'))).toBe(true),
    );
    await waitFor(() => expect(screen.queryByText('Alter Grund')).not.toBeInTheDocument());
  });

  it('solange die Rücknahme läuft, lässt sich die Rückfrage nicht schließen', async () => {
    liefere('/districts/5/progress', STAENDE);
    let antworte: (r: Response) => void = () => {};
    server.use(
      http.post(
        `${E}/progress/:id/undo`,
        () => new Promise<Response>((fertig) => (antworte = fertig)),
      ),
    );
    renderMitProviders(<MeldeVerlauf einsatzId={7} art="bezirk" objektId={5} darfZuruecknehmen />);
    await screen.findByText('480 evakuiert (gezählt)');
    await userEvent.click(screen.getByRole('button', { name: /^Meldung 300 von/ }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zurücknehmen' }));
    // Abbrechen ist gesperrt, Escape wirkt nicht: sonst ginge ein Fehlschlag danach still verloren.
    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: 'Abbrechen' })).toBeDisabled(),
    );
    await userEvent.keyboard('{Escape}');
    antworte(HttpResponse.json({ error: 'Stelle ist geschlossen' }, { status: 422 }));
    expect(await within(dialog).findByText('Stelle ist geschlossen')).toBeInTheDocument();
    expect(dialog.closest('.ant-zoom-leave')).toBeNull();
  });

  it('nach der Rücknahme liegt der Fokus im Verlauf, nicht auf <body>', async () => {
    liefere('/districts/5/progress', STAENDE);
    faengeRuecknahme('/progress/:id/undo', () => HttpResponse.json({ meldung_id: 4, bezirk: {} }));
    const { container } = renderMitProviders(
      <MeldeVerlauf einsatzId={7} art="bezirk" objektId={5} darfZuruecknehmen />,
    );
    await screen.findByText('480 evakuiert (gezählt)');
    await userEvent.click(screen.getByRole('button', { name: /^Meldung 300 von/ }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zurücknehmen' }));
    const wurzel = container.querySelector('[data-lfh="melde-verlauf"]');
    await waitFor(() => expect(document.activeElement).toBe(wurzel));
  });
});
