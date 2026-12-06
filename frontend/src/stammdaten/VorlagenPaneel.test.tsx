import { http, HttpResponse } from 'msw';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import { einheitVorlageFixture } from '../test/einheitVorlagen';
import { FahrzeugVorlagenPaneel, PersonVorlagenPaneel } from './VorlagenPaneel';
import { einheitVorlageDetailPath, fahrzeugDetailPfad } from './stammdatenDetail';

/**
 * Die Rückrichtung an Fahrzeug und Person (LLH-2416, `frontend/AGENTS.md`, „Eine Verknüpfung
 * steht an beiden Enden“, Punkt 5): jede Vorlage als Link, inaktive mit Wort, die Person dazu mit
 * Fahrzeug (Link) und Position. Nur lesend: geändert wird an der Vorlage.
 */

const vorlagen = [
  einheitVorlageFixture({
    id: 10,
    name: 'San-Gruppe',
    fahrzeuge: [
      {
        auch_in: [],
        dienststatus: 'in_dienst',
        fahrzeug_id: 7,
        funkrufname: 'RTW 1',
        ist_demo: false,
      },
    ],
    personal: [
      {
        auch_in: [],
        dienststatus: 'in_dienst',
        ist_demo: false,
        name: 'Anna',
        personal_id: 3,
        fahrzeug_id: 7,
        staerke_position: 'unterfuehrer',
      },
    ],
  }),
  einheitVorlageFixture({
    id: 11,
    name: 'Reserve',
    aktiv: false,
    fahrzeuge: [
      {
        auch_in: [],
        dienststatus: 'in_dienst',
        fahrzeug_id: 7,
        funkrufname: 'RTW 1',
        ist_demo: false,
      },
    ],
  }),
];

function mitVorlagen(liste: unknown[] = vorlagen) {
  server.use(
    http.get('/api/unit-templates', ({ request }) => {
      // Die Verwaltung liest alle, auch die inaktiven.
      expect(new URL(request.url).searchParams.get('nur_aktive')).toBe('false');
      return HttpResponse.json(liste);
    }),
  );
}

describe('FahrzeugVorlagenPaneel', () => {
  it('nennt jede Vorlage des Fahrzeugs als Link, inaktive mit Wort', async () => {
    mitVorlagen();
    renderMitProviders(<FahrzeugVorlagenPaneel fahrzeugId={7} />);

    const link = await screen.findByRole('link', { name: 'San-Gruppe' });
    expect(link).toHaveAttribute('href', einheitVorlageDetailPath(10));
    const reserve = screen.getByRole('link', { name: 'Reserve' });
    expect(reserve).toHaveAttribute('href', einheitVorlageDetailPath(11));
    // Nur die abgeschaltete Vorlage trägt das Wort.
    expect(screen.getAllByText('Inaktiv')).toHaveLength(1);
  });

  it('sagt es, wenn das Fahrzeug in keiner Vorlage steht', async () => {
    mitVorlagen();
    renderMitProviders(<FahrzeugVorlagenPaneel fahrzeugId={99} />);

    expect(await screen.findByText('In keiner Einheiten-Vorlage')).toBeVisible();
    // Kein Leerzustand ohne Ausweg: der Weg führt zu den Vorlagen, wo man es einträgt.
    expect(screen.getByRole('button', { name: 'Zu den Einheiten-Vorlagen' })).toBeVisible();
  });

  it('zeigt einen Ladefehler statt „in keiner Vorlage“', async () => {
    server.use(http.get('/api/unit-templates', () => new HttpResponse(null, { status: 500 })));
    renderMitProviders(<FahrzeugVorlagenPaneel fahrzeugId={7} />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Daten nicht abrufbar');
    expect(screen.queryByText('In keiner Einheiten-Vorlage')).not.toBeInTheDocument();
  });
});

describe('PersonVorlagenPaneel', () => {
  it('nennt Vorlage, Fahrzeug der Stammbesetzung und Position, beide als Link', async () => {
    mitVorlagen();
    renderMitProviders(<PersonVorlagenPaneel personalId={3} />);

    expect(await screen.findByRole('link', { name: 'San-Gruppe' })).toHaveAttribute(
      'href',
      einheitVorlageDetailPath(10),
    );
    expect(screen.getByRole('link', { name: 'RTW 1' })).toHaveAttribute(
      'href',
      fahrzeugDetailPfad(7),
    );
    expect(screen.getByText('Unterführer')).toBeVisible();
  });
});
