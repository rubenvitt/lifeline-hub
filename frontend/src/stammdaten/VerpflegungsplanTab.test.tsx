import { http, HttpResponse } from 'msw';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { setzeZeitdarstellung } from '../anzeige/zeitDarstellungStore';
import type { VerpflegungVorlage } from '../api/types';
import { VERPFLEGUNG_VORLAGE_BEZEICHNUNG_MAX } from '../api/eingabegrenzen';
import { adminFixture } from '../test/fixtures';
import { meHandler, server } from '../test/server';
import { renderMitProviders, setzeOnline } from '../test/utils';
import {
  eintraegeVon,
  erwarteBrowsermenue,
  knopfreiheVon,
  oeffneKontextmenue,
} from '../test/kontextmenue';
import { setzeViewportBreite } from '../test/viewport';
import { herkunftHandler } from '../test/stammdatenHerkunft';
import { mahlzeit, verpflegungsplan } from '../test/verpflegungVorlageDaten';
import VerpflegungsplanTab from './VerpflegungsplanTab';

const admin = adminFixture();
const nichtAdmin = adminFixture({ system_rolle: 'keiner' });

interface Anfrage {
  methode: string;
  pfad: string;
  body: unknown;
}

/** Liefert den Plan und schreibt jede Schreibanfrage mit; `antwort` ersetzt die 200/201. */
function render(
  benutzer: typeof admin,
  plan: VerpflegungVorlage[] = verpflegungsplan(),
  antwort?: () => Response,
) {
  const anfragen: Anfrage[] = [];
  const lesen: string[] = [];
  const schreib = async ({ request }: { request: Request }) => {
    const url = new URL(request.url);
    anfragen.push({ methode: request.method, pfad: url.pathname, body: await request.json() });
    return antwort
      ? antwort()
      : HttpResponse.json(plan[0], { status: request.method === 'POST' ? 201 : 200 });
  };
  server.use(
    meHandler(benutzer),
    http.get('/api/catering-templates', ({ request }) => {
      lesen.push(new URL(request.url).search);
      return HttpResponse.json(plan);
    }),
    http.post('/api/catering-templates', schreib),
    http.patch('/api/catering-templates/:id', schreib),
  );
  const user = userEvent.setup();
  renderMitProviders(<VerpflegungsplanTab />);
  return { anfragen, lesen, user };
}

/** Die Zeile einer Mahlzeit (Leitspalte trägt die Bezeichnung). */
async function zeile(bezeichnung: string): Promise<HTMLElement> {
  const zelle = await screen.findByText(bezeichnung);
  return zelle.closest('tr')!;
}

function dialog(): HTMLElement {
  return screen.getByRole('dialog');
}

describe('VerpflegungsplanTab (LLH-1058)', () => {
  it('liest auch die deaktivierten und zeigt die Zeiten taktisch, die Nacht mit Folgetag', async () => {
    const plan = [...verpflegungsplan(), mahlzeit({ id: 5, bezeichnung: 'Kaffee', aktiv: false })];
    const { lesen } = render(admin, plan);
    const fruehstueck = await zeile('Frühstück');
    expect(within(fruehstueck).getByText('0630–0800')).toBeInTheDocument();
    expect(within(fruehstueck).getByText('Aktiv')).toBeInTheDocument();
    const nacht = await zeile('Nachtverpflegung');
    expect(within(nacht).getByText('2300–0100')).toBeInTheDocument();
    expect(within(nacht).getByText('+1 Tag')).toBeInTheDocument();
    expect(within(nacht).getByText('kalt')).toBeInTheDocument();
    expect(within(fruehstueck).queryByText('+1 Tag')).toBeNull();
    expect(within(await zeile('Kaffee')).getByText('Inaktiv')).toBeInTheDocument();
    expect(lesen).toContain('?nur_aktive=false');
  });

  describe('Zeitdarstellung (LLH-1437)', () => {
    afterEach(() => setzeZeitdarstellung(null));

    it('zeigt die Zeiten als „06:30–08:00“, wenn das Gerät „Datum und Uhrzeit“ gewählt hat', async () => {
      setzeZeitdarstellung('datum_uhrzeit');
      render(admin);
      const fruehstueck = await zeile('Frühstück');
      expect(within(fruehstueck).getByText('06:30–08:00')).toBeInTheDocument();
      expect(within(await zeile('Nachtverpflegung')).getByText('23:00–01:00')).toBeInTheDocument();
    });

    it('folgt der Darstellung der Organisation, wenn das Gerät nichts wählt', async () => {
      server.use(
        http.get('/api/org-settings', () =>
          HttpResponse.json({ zeitdarstellung: 'datum_uhrzeit' }),
        ),
      );
      render(admin);
      expect(await within(await zeile('Frühstück')).findByText('06:30–08:00')).toBeInTheDocument();
    });
  });

  it('legt eine Mahlzeit an: die Maske liest 630 und 0800 als 06:30 und 08:00', async () => {
    const { anfragen, user } = render(admin, []);
    await user.click(await screen.findByRole('button', { name: 'Mahlzeit anlegen' }));
    await user.type(within(dialog()).getByLabelText('Bezeichnung'), 'Frühstück');
    await user.type(within(dialog()).getByLabelText('Beginn'), '630');
    await user.type(within(dialog()).getByLabelText('Ende'), '0800');
    await user.click(within(dialog()).getByRole('button', { name: 'Anlegen' }));
    await waitFor(() => expect(anfragen).toHaveLength(1));
    expect(anfragen[0]).toEqual({
      methode: 'POST',
      pfad: '/api/catering-templates',
      body: { bezeichnung: 'Frühstück', beginn: '06:30', ende: '08:00' },
    });
  });

  it('eine unlesbare Uhrzeit und Ende gleich Beginn stehen am Feld und gehen nicht hinaus', async () => {
    const { anfragen, user } = render(admin, []);
    await user.click(await screen.findByRole('button', { name: 'Mahlzeit anlegen' }));
    await user.type(within(dialog()).getByLabelText('Bezeichnung'), 'Mittag');
    await user.type(within(dialog()).getByLabelText('Beginn'), '6.30');
    await user.type(within(dialog()).getByLabelText('Ende'), '1200');
    await user.click(within(dialog()).getByRole('button', { name: 'Anlegen' }));
    expect(await within(dialog()).findByText('Uhrzeit wie 0630')).toBeInTheDocument();
    await user.clear(within(dialog()).getByLabelText('Beginn'));
    await user.type(within(dialog()).getByLabelText('Beginn'), '12:00');
    await user.click(within(dialog()).getByRole('button', { name: 'Anlegen' }));
    expect(await within(dialog()).findByText('Ende gleich Beginn')).toBeInTheDocument();
    expect(anfragen).toHaveLength(0);
  });

  it('ein Ende vor dem Beginn zeigt den Folgetag und wird angelegt', async () => {
    const { anfragen, user } = render(admin, []);
    await user.click(await screen.findByRole('button', { name: 'Mahlzeit anlegen' }));
    await user.type(within(dialog()).getByLabelText('Bezeichnung'), 'Nacht');
    await user.type(within(dialog()).getByLabelText('Beginn'), '2300');
    await user.type(within(dialog()).getByLabelText('Ende'), '0100');
    expect(await within(dialog()).findByText('Ende am Folgetag')).toBeInTheDocument();
    await user.click(within(dialog()).getByRole('button', { name: 'Anlegen' }));
    await waitFor(() => expect(anfragen).toHaveLength(1));
    expect(anfragen[0].body).toEqual({ bezeichnung: 'Nacht', beginn: '23:00', ende: '01:00' });
  });

  it('eine zu lange Bezeichnung wird nicht gesendet und nicht gekürzt', async () => {
    const { anfragen, user } = render(admin, []);
    await user.click(await screen.findByRole('button', { name: 'Mahlzeit anlegen' }));
    const lang = 'x'.repeat(VERPFLEGUNG_VORLAGE_BEZEICHNUNG_MAX + 1);
    fireEvent.change(within(dialog()).getByLabelText('Bezeichnung'), { target: { value: lang } });
    await user.type(within(dialog()).getByLabelText('Beginn'), '0630');
    await user.type(within(dialog()).getByLabelText('Ende'), '0800');
    await user.click(within(dialog()).getByRole('button', { name: 'Anlegen' }));
    await waitFor(() =>
      expect((within(dialog()).getByLabelText('Bezeichnung') as HTMLInputElement).value).toBe(lang),
    );
    expect(anfragen).toHaveLength(0);
  });

  it('Bearbeiten schickt nur die geänderten Felder; Art leeren schickt null', async () => {
    const { anfragen, user } = render(admin);
    await user.click(within(await zeile('Mittag')).getByRole('button', { name: 'Bearbeiten' }));
    const beginn = within(dialog()).getByLabelText('Beginn') as HTMLInputElement;
    expect(beginn.value).toBe('1200');
    await user.clear(beginn);
    await user.type(beginn, '1130');
    // Art „warm“ leeren über das Löschkreuz der Auswahl.
    const art = within(dialog()).getByLabelText('Art').closest('.ant-select')!;
    await user.hover(art);
    await user.click(art.querySelector('.ant-select-clear')!);
    await user.click(within(dialog()).getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(anfragen).toHaveLength(1));
    expect(anfragen[0]).toEqual({
      methode: 'PATCH',
      pfad: '/api/catering-templates/2',
      body: { beginn: '11:30', verpflegungsart: null },
    });
  });

  it('Deaktivieren und Aktivieren schalten ohne Rückfrage', async () => {
    const plan = [mahlzeit({ id: 1 }), mahlzeit({ id: 5, bezeichnung: 'Kaffee', aktiv: false })];
    const { anfragen, user } = render(admin, plan);
    await user.click(
      within(await zeile('Frühstück')).getByRole('button', { name: 'Deaktivieren' }),
    );
    await user.click(within(await zeile('Kaffee')).getByRole('button', { name: 'Aktivieren' }));
    await waitFor(() => expect(anfragen).toHaveLength(2));
    expect(anfragen).toEqual([
      { methode: 'PATCH', pfad: '/api/catering-templates/1', body: { aktiv: false } },
      { methode: 'PATCH', pfad: '/api/catering-templates/5', body: { aktiv: true } },
    ]);
  });

  it('ein abgelehntes Aktivieren nennt den Grund über der Tabelle', async () => {
    const plan = [mahlzeit({ id: 5, bezeichnung: 'Kaffee', aktiv: false })];
    const { user } = render(admin, plan, () =>
      HttpResponse.json(
        { error: 'Eine aktive Mahlzeit mit dieser Bezeichnung gibt es schon' },
        { status: 409 },
      ),
    );
    await user.click(within(await zeile('Kaffee')).getByRole('button', { name: 'Aktivieren' }));
    expect(
      await screen.findByText('Eine aktive Mahlzeit mit dieser Bezeichnung gibt es schon'),
    ).toBeInTheDocument();
    expect(screen.getByText('Nicht aktiviert')).toBeInTheDocument();
  });

  it('ohne Admin-Recht: Anlegen gesperrt mit Grund, keine Zeilenaktionen', async () => {
    render(nichtAdmin);
    await zeile('Frühstück');
    expect(screen.getByRole('button', { name: 'Mahlzeit anlegen' })).toBeDisabled();
    expect(screen.getByText('Nur Ansicht')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Bearbeiten' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Deaktivieren' })).toBeNull();
  });
});

describe('VerpflegungsplanTab · Kontextmenü (LLH-1599)', () => {
  it('am breiten Schirm zeigt das Kontextmenü die Knöpfe der Zeile, die Wahl wirkt wie der Knopf', async () => {
    setzeViewportBreite(1280);
    const plan = [...verpflegungsplan(), mahlzeit({ id: 5, bezeichnung: 'Kaffee', aktiv: false })];
    const { anfragen } = render(admin, plan);
    for (const name of ['Mittag', 'Kaffee']) {
      const z = await zeile(name);
      const menue = await oeffneKontextmenue(z.querySelector('td')!);
      expect(menue).toHaveAttribute('aria-label', `Aktionen zu Mahlzeit ${name}`);
      expect(eintraegeVon(menue)).toEqual(knopfreiheVon(z));
      await userEvent.keyboard('{Escape}');
      await waitFor(() =>
        expect(document.querySelector('[data-lfh="datensatz-kontextmenue-anker"]')).toBeNull(),
      );
    }
    const menue = await oeffneKontextmenue((await zeile('Kaffee')).querySelector('td')!);
    await userEvent.click(within(menue).getByRole('menuitem', { name: 'Aktivieren' }));
    await waitFor(() =>
      expect(anfragen).toContainEqual(
        expect.objectContaining({ methode: 'PATCH', pfad: '/api/catering-templates/5' }),
      ),
    );
  });

  it('ohne Verwaltungsrecht bleibt das Browsermenü', async () => {
    setzeViewportBreite(1280);
    render(nichtAdmin);
    erwarteBrowsermenue((await zeile('Mittag')).querySelector('td')!);
  });
});

describe('VerpflegungsplanTab mit Stammdaten vom Hub (kjezbk06 D6)', () => {
  it('sperrt die Mahlzeit vom Hub und lässt die eigene bearbeitbar', async () => {
    server.use(herkunftHandler({ verpflegung_vorlage: ['1'] }));
    render(admin);
    const hubZeile = await zeile('Frühstück');
    await waitFor(() => expect(within(hubZeile).getByText('vom Hub')).toBeInTheDocument());
    expect(within(hubZeile).getByText('Wird am Hub gepflegt')).toBeInTheDocument();
    // Gesperrt heißt auch: kein eigenes Kontextmenü (LLH-1599 × kjezbk06).
    erwarteBrowsermenue(hubZeile.querySelector('td')!);
    expect(within(hubZeile).queryByRole('button', { name: 'Bearbeiten' })).toBeNull();
    expect(within(hubZeile).queryByRole('button', { name: 'Deaktivieren' })).toBeNull();

    const lokal = await zeile('Mittag');
    expect(within(lokal).getByText('nur hier')).toBeInTheDocument();
    expect(within(lokal).getByRole('button', { name: 'Bearbeiten' })).toBeEnabled();
    expect(within(lokal).getByRole('button', { name: 'Deaktivieren' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Mahlzeit anlegen' })).toBeEnabled();
  });
});

describe('ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
  afterEach(() => setzeOnline(true));

  it('ohne Netz, ohne Stand: Ladefehler statt Leertext', async () => {
    setzeOnline(false);
    render(admin);
    expect(
      await screen.findByText('Verpflegungsplan konnte nicht geladen werden'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Noch keine Mahlzeiten')).toBeNull();
  });
});
