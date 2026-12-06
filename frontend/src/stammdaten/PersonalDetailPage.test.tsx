import { http, HttpResponse } from 'msw';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes, useNavigate } from 'react-router';
import { meHandler, server } from '../test/server';
import { renderMitProviders, setzeOnline } from '../test/utils';
import PersonalDetailPage from './PersonalDetailPage';
import PersonalTab from './PersonalTab';
import { einheitVorlageDetailPath, personalDetailPfad } from './stammdatenDetail';
import { adminFixture } from '../test/fixtures';
import { einheitVorlageFixture } from '../test/einheitVorlagen';

/**
 * Die Personal-Detailroute (LFH-346). Gegenstück zu `FahrzeugDetailPage.test.tsx`; dieselben
 * vier Aussagen, an der Personal-Feldmenge gemessen.
 */

const admin = adminFixture();
const nichtAdmin = adminFixture({ system_rolle: 'keiner' });

const person = {
  id: 5,
  name: 'Thomas Müller',
  personalnummer: 'P-42',
  traegerorganisation: 'DRK Musterstadt',
  telefon: '0170 1234567',
  staerke_position: 'fuehrer',
  benutzer_id: null,
  bemerkung: 'Springer',
  dienststatus: 'in_dienst',
  qualifikationen: [{ id: 1, label: 'Sanitäter' }],
  angelegt_at: '2026-05-26 09:00:00',
  ist_demo: false,
};

/** Zweiter Datensatz derselben Route — Ziel des Detail→Detail-Wechsels. */
const personZwei = {
  ...person,
  id: 6,
  name: 'Anna Schmidt',
  telefon: '0160 7654321',
  bemerkung: 'Zweite',
};

function handler(
  benutzer = admin,
  personal: unknown[] = [person],
  onPatch: (b: unknown) => void = () => {},
) {
  server.use(
    meHandler(benutzer),
    // Ohne eigene Angabe steht nichts in einer Vorlage (LLH-2416).
    http.get('/api/unit-templates', () => HttpResponse.json([])),
    http.get('/api/personnel', () => HttpResponse.json(personal)),
    http.get('/api/personnel-suggestions', () =>
      HttpResponse.json({ traegerorganisation: ['DRK Musterstadt'] }),
    ),
    http.get('/api/qualifications', () =>
      HttpResponse.json([{ id: 1, label: 'Sanitäter', aktiv: true }]),
    ),
    http.get('/api/users', () => HttpResponse.json([])),
    http.patch('/api/personnel/5', async ({ request }) => {
      onPatch(await request.json());
      return HttpResponse.json(person);
    }),
  );
}

function renderRoute(pfad: string) {
  return renderMitProviders(
    <Routes>
      <Route path="/admin/stammdaten/personal" element={<PersonalTab />} />
      <Route path="/admin/stammdaten/personal/:personalId" element={<PersonalDetailPage />} />
    </Routes>,
    { route: pfad, datenRouter: true },
  );
}

/** Detail→Detail-Sprung wie in `FahrzeugDetailPage.test.tsx` — dieselbe Begründung. */
function NaechstePerson() {
  const navigate = useNavigate();
  return <button onClick={() => navigate(personalDetailPfad(6))}>Nächste Person</button>;
}

function renderMitWechsel() {
  handler(admin, [person, personZwei]);
  return renderMitProviders(
    <>
      <NaechstePerson />
      <Routes>
        <Route path="/admin/stammdaten/personal/:personalId" element={<PersonalDetailPage />} />
      </Routes>
    </>,
    { route: personalDetailPfad(5), datenRouter: true },
  );
}

describe('PersonalDetailPage (LFH-346 · A7)', () => {
  /**
   * `PersonalAnzeige` trägt jedes editierbare Feld von `PersonalEingabe` — deshalb genügt
   * die Listen-Query und es gibt keinen Einzel-GET. Der Abrufzähler ist die zweite Hälfte
   * dieser Aussage.
   */
  it('zeigt die Person aus der Listen-Query — auch die vier gewanderten Felder', async () => {
    let abrufe = 0;
    handler();
    server.use(
      http.get('/api/personnel', () => {
        abrufe += 1;
        return HttpResponse.json([person]);
      }),
    );
    renderRoute('/admin/stammdaten/personal/5');

    expect(await screen.findByRole('heading', { name: 'Thomas Müller' })).toBeInTheDocument();
    expect(screen.getByLabelText('Telefon')).toHaveValue('0170 1234567');
    expect(screen.getByLabelText('Bemerkung')).toHaveValue('Springer');
    expect(screen.getByText('Führer')).toBeInTheDocument();
    expect(screen.getByLabelText('Benutzer-Konto (optional)')).toBeInTheDocument();
    // Kein Zweck-Absatz unter dem Titel (LFH-1078).
    expect(screen.queryByText(/Grundfelder/)).toBeNull();
    expect(abrufe).toBe(1);
  });

  it('meldet eine unbekannte id statt ein leeres Formular zu zeigen', async () => {
    handler(admin, []);
    renderRoute('/admin/stammdaten/personal/999');

    expect(await screen.findByText('Person nicht gefunden')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zur Personalliste' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Name')).not.toBeInTheDocument();
  });

  it('zeigt unter dem Pfad OHNE id weiterhin die Liste, nicht die Detailseite', async () => {
    handler();
    renderRoute('/admin/stammdaten/personal');

    expect(await screen.findByRole('button', { name: 'Person anlegen' })).toBeInTheDocument();
    expect(screen.queryByText('Kontakt & Konto')).not.toBeInTheDocument();
  });

  it('speichert den vollen Feldsatz in EINEM Absenden', async () => {
    const gesendet = vi.fn();
    handler(admin, [person], gesendet);
    const nutzer = userEvent.setup();
    renderRoute('/admin/stammdaten/personal/5');

    await nutzer.clear(await screen.findByLabelText('Telefon'));
    await nutzer.type(screen.getByLabelText(/^Telefon/), '0171 9');
    await nutzer.click(screen.getByRole('button', { name: 'Speichern' }));

    await waitFor(() => expect(gesendet).toHaveBeenCalledTimes(1));
    expect(gesendet.mock.calls[0][0]).toMatchObject({
      name: 'Thomas Müller',
      telefon: '0171 9',
      staerke_position: 'fuehrer',
      qualifikation_ids: [1],
      bemerkung: 'Springer',
    });
  });

  it('ohne Admin-Recht: Speichern gesperrt statt weg, mit Begründung', async () => {
    handler(nichtAdmin);
    renderRoute('/admin/stammdaten/personal/5');

    expect(await screen.findByRole('button', { name: 'Speichern' })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('Nur Ansicht nur System-Admin');
  });

  it('mit Admin-Recht ist derselbe Knopf nach einer Änderung bedienbar (LLH-1829)', async () => {
    const nutzer = userEvent.setup();
    handler(admin);
    renderRoute('/admin/stammdaten/personal/5');
    expect(await screen.findByRole('button', { name: 'Speichern' })).toBeDisabled();
    expect(screen.getByText('Keine Änderungen')).toBeVisible();
    await nutzer.type(screen.getByLabelText('Bemerkung'), 'x');
    expect(await screen.findByText('1 Änderung')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Speichern' })).toBeEnabled();
  });

  it('leitet eine kaputte Route-ID auf die Liste um', async () => {
    handler();
    renderRoute('/admin/stammdaten/personal/0');

    expect(await screen.findByRole('button', { name: 'Person anlegen' })).toBeInTheDocument();
  });
  /**
   * `key={id}` am `<Form>` — Gegenstück zu `FahrzeugDetailPage.test.tsx`, gleiche Begründung:
   * `initialValues` wird genau EINMAL beim Mount gelesen, ohne den Schlüssel bearbeitete man
   * Person 6 mit den Feldern von Person 5. Die Überschrift ist die Positivprobe für den
   * Routenwechsel, das Feld die eigentliche Aussage.
   */
  it('trägt nach dem Wechsel auf einen anderen Datensatz DESSEN Werte', async () => {
    const nutzer = userEvent.setup();
    renderMitWechsel();

    expect(await screen.findByRole('heading', { name: 'Thomas Müller' })).toBeInTheDocument();
    expect(screen.getByLabelText('Telefon')).toHaveValue('0170 1234567');

    await nutzer.click(screen.getByRole('button', { name: 'Nächste Person' }));

    expect(await screen.findByRole('heading', { name: 'Anna Schmidt' })).toBeInTheDocument();
    expect(screen.getByLabelText('Telefon')).toHaveValue('0160 7654321');
    expect(screen.getByLabelText('Bemerkung')).toHaveValue('Zweite');
  });

  it('nach dem Wechsel auf einen anderen Datensatz kein Punkt (LLH-1829)', async () => {
    const nutzer = userEvent.setup();
    renderMitWechsel();
    expect(await screen.findByRole('heading', { name: 'Thomas Müller' })).toBeInTheDocument();
    await nutzer.type(screen.getByLabelText('Telefon'), '9');
    expect(await screen.findByText('•')).toBeInTheDocument();

    await nutzer.click(screen.getByRole('button', { name: 'Nächste Person' }));
    await nutzer.click(await screen.findByRole('button', { name: 'Verwerfen' }));

    expect(await screen.findByRole('heading', { name: 'Anna Schmidt' })).toBeInTheDocument();
    expect(screen.queryByText('•')).toBeNull();
    expect(screen.getByText('Keine Änderungen')).toBeVisible();
  });
});

/** LFH-733 (Spec `demo-daten`): der Seitenkopf kennzeichnet eine Demo-Person. */
describe('PersonalDetailPage — Einheiten-Vorlagen (LLH-2416)', () => {
  it('nennt die Vorlagen der Stammbesetzung mit Link auf die Vorlage', async () => {
    handler();
    server.use(
      http.get('/api/unit-templates', () =>
        HttpResponse.json([
          einheitVorlageFixture({
            id: 12,
            name: 'Sanitätsgruppe',
            personal: [
              {
                auch_in: [],
                dienststatus: 'in_dienst',
                ist_demo: false,
                name: 'Thomas Müller',
                personal_id: 5,
              },
            ],
          }),
        ]),
      ),
    );
    renderRoute('/admin/stammdaten/personal/5');

    expect(await screen.findByRole('link', { name: 'Sanitätsgruppe' })).toHaveAttribute(
      'href',
      einheitVorlageDetailPath(12),
    );
  });
});

describe('PersonalDetailPage — Demo-Marke', () => {
  it.each([
    [true, 'zeigt'],
    [false, 'zeigt keine'],
  ])('ist_demo=%s: der Kopf %s Marke „Demo“', async (istDemo) => {
    handler(admin, [{ ...person, ist_demo: istDemo }]);
    renderRoute('/admin/stammdaten/personal/5');
    const kopf = await screen.findByRole('heading', { level: 1, name: /Thomas Müller/ });
    expect(kopf.textContent?.includes('Demo')).toBe(istDemo);
  });
});

describe('ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
  afterEach(() => setzeOnline(true));

  it('ohne Netz, ohne Stand: Ladefehler statt „nicht gefunden“', async () => {
    setzeOnline(false);
    handler();
    renderRoute('/admin/stammdaten/personal/5');
    expect(await screen.findByText('Personal konnte nicht geladen werden')).toBeInTheDocument();
    expect(screen.queryByText('Person nicht gefunden')).toBeNull();
  });
});
