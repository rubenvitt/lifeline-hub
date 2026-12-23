import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EINTRAEGE } from 'virtual:neuigkeiten';
import { useLocation } from 'react-router';
import type { ChangelogEintrag } from '../../scripts/changelog-zerlegen.mjs';
import { Ebene1OrtProvider } from '../components/Ebene1OrtKontext';
import { server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import { VORSCHAU_GRENZE } from './neuigkeiten';
import NeuigkeitenPage from './NeuigkeitenPage';

// Feste Einträge statt der CHANGELOG des Branches: auf `beta` steht oben `1.0.0-beta.1` mit der
// ganzen Historie (1,2 MB), und der Beta-Kanal ist dort nicht leer (LLH-2649). Das Array bleibt
// dasselbe Objekt, die Tests tauschen nur seinen Inhalt.
const quelle = vi.hoisted(() => ({ eintraege: [] as ChangelogEintrag[] }));
vi.mock('virtual:neuigkeiten', () => ({ EINTRAEGE: quelle.eintraege }));

function eintrag(version: string, text: string): ChangelogEintrag {
  const kanal = /-alpha\./.test(version) ? 'alpha' : /-beta\./.test(version) ? 'beta' : 'stabil';
  return { version, link: null, datum: '2026-12-20', kanal, text };
}

const NUR_ALPHA = [
  eintrag('1.0.0-alpha.4', '### Features\n\n* vierte Änderung'),
  eintrag('1.0.0-alpha.3', '### Features\n\n* dritte Änderung'),
  eintrag('1.0.0-alpha.2', '### Bug Fixes\n\n* zweite Änderung'),
  eintrag('1.0.0-alpha.1', '### Features\n\n* erste Änderung'),
];

function setzeEintraege(liste: ChangelogEintrag[]) {
  quelle.eintraege.splice(0, quelle.eintraege.length, ...liste);
}

const LAUFEND = NUR_ALPHA[0].version;
const ZULETZT = NUR_ALPHA[2].version;

// Der Server antwortet beim Lesen wie beim Markieren mit dem vollen Stand; die Seite ersetzt den
// Cache damit, also muss das Markieren denselben Vorgänger tragen.
function versionsstand(zuletzt?: string, laufend = LAUFEND) {
  const stand = {
    laufend,
    gelesen_bis: laufend,
    ...(zuletzt ? { zuletzt_gestartet: zuletzt } : {}),
  };
  return [
    http.get('/api/release-notes', () => HttpResponse.json(stand)),
    http.post('/api/release-notes/read', () => HttpResponse.json(stand)),
  ];
}

describe('NeuigkeitenPage', () => {
  // Der Standard-Handler nennt eine Version außerhalb der festen Einträge.
  beforeEach(() => {
    setzeEintraege(NUR_ALPHA);
    server.use(...versionsstand());
  });

  it('zeigt das Archiv mit allen Versionen, neueste zuerst', async () => {
    renderMitProviders(<NeuigkeitenPage />);

    expect(await screen.findByRole('heading', { name: 'Neuigkeiten' })).toBeInTheDocument();
    expect(await screen.findByText(LAUFEND)).toBeInTheDocument();
    expect(screen.getByText(EINTRAEGE[EINTRAEGE.length - 1].version)).toBeInTheDocument();
    expect(EINTRAEGE).toBe(quelle.eintraege);
  });

  it('zeigt den Abschnitt „Seit der zuletzt gesehenen Version“ mit den Versionen seit der letzten', async () => {
    server.use(...versionsstand(ZULETZT));
    renderMitProviders(<NeuigkeitenPage />);

    const abschnitt = (await screen.findByText('Seit der zuletzt gesehenen Version')).closest(
      'section',
    )!;
    const neu = NUR_ALPHA.slice(0, 2).map((e) => e.version);
    for (const version of neu) {
      expect(within(abschnitt).getByText(version)).toBeInTheDocument();
    }
    expect(within(abschnitt).queryByText(ZULETZT)).not.toBeInTheDocument();
  });

  it('blendet den Abschnitt ohne Versionswechsel aus', async () => {
    renderMitProviders(<NeuigkeitenPage />);

    await screen.findByText(LAUFEND);
    expect(screen.queryByText('Seit der zuletzt gesehenen Version')).not.toBeInTheDocument();
  });

  it('erklärt einen leeren Beta-Kanal statt eine leere Liste zu zeigen', async () => {
    renderMitProviders(<NeuigkeitenPage />);
    await screen.findByText(LAUFEND);

    await userEvent.click(screen.getByText('Beta'));

    expect(await screen.findByText(/Noch keine Beta-Versionen/)).toBeInTheDocument();
  });

  it('markiert die laufende Version beim Öffnen als gelesen', async () => {
    let aufgerufen = false;
    server.use(
      http.get('/api/release-notes', () =>
        HttpResponse.json({ laufend: LAUFEND, gelesen_bis: ZULETZT }),
      ),
      http.post('/api/release-notes/read', () => {
        aufgerufen = true;
        return HttpResponse.json({ laufend: LAUFEND, gelesen_bis: LAUFEND });
      }),
    );
    renderMitProviders(<NeuigkeitenPage />);

    await waitFor(() => expect(aufgerufen).toBe(true));
  });

  // Das alte Bundle nach einem Server-Update kennt die Notizen der laufenden Version noch nicht:
  // es darf sie nicht als gelesen markieren, sonst sieht sie nach dem Aktualisieren niemand.
  it('markiert nichts und verweist auf die Aktualisierung, wenn die Notizen der laufenden Version fehlen', async () => {
    let aufgerufen = false;
    server.use(
      http.get('/api/release-notes', () =>
        HttpResponse.json({ laufend: '99.0.0', gelesen_bis: LAUFEND, zuletzt_gestartet: LAUFEND }),
      ),
      http.post('/api/release-notes/read', () => {
        aufgerufen = true;
        return HttpResponse.json({ laufend: '99.0.0', gelesen_bis: '99.0.0' });
      }),
    );
    renderMitProviders(<NeuigkeitenPage />);

    expect(await screen.findByText(/Die Notizen zu Version 99\.0\.0/)).toBeInTheDocument();
    // Gelegenheit für einen (falschen) Aufruf geben, bevor das Ausbleiben geprüft wird.
    await new Promise((r) => setTimeout(r, 50));
    expect(aufgerufen).toBe(false);
  });

  // Der erste Beta-Eintrag sammelt die ganze Historie davor; voll gezeichnet hängt die Seite.
  it('zeigt einen langen Beta-Eintrag zuerst als Vorschau', async () => {
    const abschnitt = (n: number) => `### Abschnitt ${n}\n\n${'* Änderung\n'.repeat(400)}`;
    const lang = Array.from({ length: 12 }, (_, i) => abschnitt(i + 1)).join('\n');
    expect(lang.length).toBeGreaterThan(VORSCHAU_GRENZE);
    setzeEintraege([eintrag('1.0.0-beta.1', lang), ...NUR_ALPHA]);
    server.use(...versionsstand(undefined, '1.0.0-beta.1'));
    renderMitProviders(<NeuigkeitenPage />);

    const knopf = await screen.findByRole('button', { name: 'Vollständig anzeigen' });
    expect(screen.queryByText('Abschnitt 12')).not.toBeInTheDocument();
    await userEvent.click(knopf);
    expect(await screen.findByText('Abschnitt 12')).toBeInTheDocument();
  });

  // LLH-1731: Neuigkeiten ist eine Seite der Ebene 1 wie Profil, mit Ortspfad und Rückweg.
  it('trägt „Einsätze › Neuigkeiten“ und führt mit dem Rückweg an die Stelle im Einsatz', async () => {
    function PfadSonde() {
      const { pathname } = useLocation();
      return <span data-testid="pfad">{pathname}</span>;
    }
    const { container } = renderMitProviders(
      <>
        <Ebene1OrtProvider
          value={{
            ort: ['Neuigkeiten'],
            rueckweg: { label: 'Zurück zu Starkregen Nord', pfad: '/einsaetze/5/lagekarte' },
          }}
        >
          <NeuigkeitenPage />
        </Ebene1OrtProvider>
        <PfadSonde />
      </>,
      { route: '/neuigkeiten' },
    );

    // Abfragen im Seitenkopf: über das ganze Archiv wäre `getByRole` zu langsam.
    await waitFor(() => expect(container.querySelector('[data-lfh="seitenkopf"]')).not.toBeNull());
    const kopf = container.querySelector('[data-lfh="seitenkopf"]') as HTMLElement;
    expect(within(kopf).getByRole('heading', { level: 1 })).toHaveTextContent('Neuigkeiten');
    const pfad = kopf.querySelector('.lfh-seitenkopf__pfad') as HTMLElement;
    expect(within(pfad).getByRole('link', { name: 'Einsätze' })).toHaveAttribute(
      'href',
      '/einsaetze',
    );
    await userEvent.click(within(kopf).getByRole('link', { name: 'Zurück zu Starkregen Nord' }));
    expect(screen.getByTestId('pfad')).toHaveTextContent('/einsaetze/5/lagekarte');
  });
});
