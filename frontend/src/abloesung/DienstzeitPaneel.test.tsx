import { http, HttpResponse } from 'msw';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { describe, expect, it } from 'vitest';
import { server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import DienstzeitPaneel from './DienstzeitPaneel';

dayjs.extend(utc);

const w = (uhr: string) => `2026-09-30 ${uhr}:00`;
const JETZT = dayjs.utc('2026-09-30T19:30:00Z');
const GRENZ = {
  max_dienst_minuten: 720,
  min_ruhe_minuten: 480,
  max_dienst_eigen: false,
  min_ruhe_eigen: false,
};
const offen = (b: string) => ({ beginn_at: w(b), anker: 'alarmierung' });
const zu = (b: string, e: string) => ({ ...offen(b), ende_at: w(e), ende_art: 'entlassung' });

function einheiten(anzahl = 0) {
  const extra = Array.from({ length: anzahl }, (_, i) => ({ id: 100 + i, name: `Trupp ${i + 1}` }));
  server.use(
    http.get('/api/incidents/7/units', () =>
      HttpResponse.json([
        { id: 1, name: 'RTW 2' },
        { id: 2, name: 'ELW 1' },
        { id: 3, name: 'Alt', aufgeloest_at: w('12:00') },
        ...extra,
      ]),
    ),
    http.get('/api/incidents/7/units/timeline', () =>
      HttpResponse.json([
        { einheit_id: 1, perioden: [offen('09:00')] },
        // Laufende Periode 4 h 30 min, Strecke ab 06:00 über die Grenze.
        { einheit_id: 2, perioden: [zu('06:00', '14:00'), offen('15:00')] },
        { einheit_id: 3, perioden: [offen('05:00')] },
        ...extra.map((e) => ({ einheit_id: e.id, perioden: [offen('18:00')] })),
      ]),
    ),
    http.get('/api/incidents/7/units/timeline/limits', () => HttpResponse.json(GRENZ)),
  );
}

describe('DienstzeitPaneel (LLH-2362)', () => {
  it('Einheiten im Dienst nach Strecke, Wort über der Grenze, aufgelöste fehlen', async () => {
    einheiten();
    renderMitProviders(<DienstzeitPaneel einsatzId={7} einheitenFrei personalFrei jetzt={JETZT} />);
    const bild = await screen.findByRole('img', {
      name: 'Dienstzeit von 2 Einheiten gegen Höchstdienst 12 h: 1 zu lang, längste ELW 1 mit 13 h 30 min.',
    });
    expect(bild).toBeInTheDocument();
    const namen = screen.getAllByText(/^(ELW 1|RTW 2|Alt)$/).map((e) => e.textContent);
    expect(namen).toEqual(['ELW 1', 'RTW 2']);
    const dauern = document.querySelectorAll('[data-lfh="dienstzeit-dauer"]');
    expect(dauern[0]).toHaveTextContent('13 h 30 minzu lang');
    expect(dauern[1]).toHaveTextContent('10 h 30 min');
    expect(within(dauern[1] as HTMLElement).queryByText('zu lang')).toBeNull();
    expect(document.querySelectorAll('[data-lfh="dienstzeit-ueber"]')).toHaveLength(1);
    expect(screen.getByText('Höchstdienst 12 h · Mindestruhe 8 h')).toBeInTheDocument();
  });

  it('die längsten zehn zuerst, „alle N zeigen“ klappt auf', async () => {
    einheiten(10);
    renderMitProviders(<DienstzeitPaneel einsatzId={7} einheitenFrei personalFrei jetzt={JETZT} />);
    const knopf = await screen.findByRole('button', { name: 'alle 12 zeigen' });
    expect(document.querySelectorAll('[data-lfh="dienstzeit-balken"]')).toHaveLength(10);
    await userEvent.click(knopf);
    expect(document.querySelectorAll('[data-lfh="dienstzeit-balken"]')).toHaveLength(12);
    expect(screen.getByRole('button', { name: 'weniger zeigen' })).toBeInTheDocument();
  });

  it('Personen aus der Adresse, mit eigenen Grenzwerten und Namen', async () => {
    server.use(
      http.get('/api/incidents/7/personnel', () =>
        HttpResponse.json([
          { id: 11, name: 'Anna Berg' },
          { id: 12, name: 'Cem Dorn' },
        ]),
      ),
      http.get('/api/incidents/7/personnel/timeline', () =>
        HttpResponse.json([
          { personal_id: 11, perioden: [offen('18:30')] },
          { personal_id: 12, perioden: [zu('06:00', '18:00')] },
        ]),
      ),
      http.get('/api/incidents/7/personnel/timeline/limits', () =>
        HttpResponse.json({ ...GRENZ, max_dienst_minuten: 600 }),
      ),
    );
    renderMitProviders(
      <DienstzeitPaneel einsatzId={7} einheitenFrei personalFrei jetzt={JETZT} />,
      {
        route: '/?dienstzeit=personen',
      },
    );
    expect(
      await screen.findByRole('img', {
        name: 'Dienstzeit von 1 Person gegen Höchstdienst 10 h: längste Anna Berg mit 1 h.',
      }),
    ).toBeInTheDocument();
  });

  it('ohne Modul Personal ist „Personen“ gesperrt und die Einheiten gelten', async () => {
    einheiten();
    renderMitProviders(
      <DienstzeitPaneel einsatzId={7} einheitenFrei personalFrei={false} jetzt={JETZT} />,
      { route: '/?dienstzeit=personen' },
    );
    expect(await screen.findByRole('img', { name: /2 Einheiten/ })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Personen/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('ohne Kraft im Dienst der Leersatz, ohne beide Module nichts', async () => {
    server.use(
      http.get('/api/incidents/7/units', () => HttpResponse.json([{ id: 1, name: 'RTW 2' }])),
      http.get('/api/incidents/7/units/timeline', () => HttpResponse.json([])),
      http.get('/api/incidents/7/units/timeline/limits', () => HttpResponse.json(GRENZ)),
    );
    const { unmount } = renderMitProviders(
      <DienstzeitPaneel einsatzId={7} einheitenFrei personalFrei={false} jetzt={JETZT} />,
    );
    expect(await screen.findByText('Keine Einheit im Dienst')).toBeInTheDocument();
    unmount();
    renderMitProviders(
      <DienstzeitPaneel einsatzId={7} einheitenFrei={false} personalFrei={false} jetzt={JETZT} />,
    );
    expect(screen.queryByText('Dienstzeit')).toBeNull();
  });
});
