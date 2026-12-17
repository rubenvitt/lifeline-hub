import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { meHandler, server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import { adminFixture, benutzerFixture } from '../test/fixtures';
import { STAMMDATEN_RECHTE_TEXT } from './rechteText';
import { waehleMenueEintrag } from '../test/menue';
import type { HelferGeraetAnzeige } from '../api/types';
import HelferGeraeteTab from './HelferGeraeteTab';

const admin = adminFixture();

function geraet(extra: Partial<HelferGeraetAnzeige> & { id: number }): HelferGeraetAnzeige {
  return {
    name: 'Kim Beispiel',
    device_name: 'iPhone',
    shared: false,
    state: 'approved',
    requested_at: '2026-12-03 11:41:00',
    last_seen_at: null,
    switched_at: null,
    group_ids: [],
    ...extra,
  };
}

const LISTE: HelferGeraetAnzeige[] = [
  geraet({ id: 1, name: 'Alex Muster', state: 'pending' }),
  geraet({
    id: 2,
    name: 'Bereitschaftstablet 2',
    device_name: 'Android',
    shared: true,
    state: 'pending',
  }),
  geraet({ id: 3, name: 'Kim Beispiel', last_seen_at: '2026-12-03 12:02:00' }),
  geraet({ id: 4, name: 'Bereitschaftstablet 1', device_name: 'Android', shared: true }),
  geraet({ id: 5, name: 'Jo Altgerät', device_name: 'Android', state: 'blocked' }),
];

const GRUPPEN = [
  { id: 7, name: 'Sanität', device_count: 1 },
  { id: 8, name: 'Technik', device_count: 0 },
];

interface Stand {
  liste?: HelferGeraetAnzeige[];
  qr?: { created_at: string; redemptions: number; pending_limit: number } | null;
}

/** Handler der Seite; `aufrufe` sammelt jede Anfrage, die nicht ein Abruf ist. */
function handler({ liste = LISTE, qr = null }: Stand = {}) {
  const aufrufe: string[] = [];
  const merke = (r: Request) => aufrufe.push(`${r.method} ${new URL(r.url).pathname}`);
  server.use(
    meHandler(admin),
    http.get('/api/helper-devices', () => HttpResponse.json(liste)),
    http.get('/api/helper-devices/invitations', () => HttpResponse.json(qr)),
    http.post('/api/helper-devices/invitations', ({ request }) => {
      merke(request);
      return HttpResponse.json({ code: 'K7RM4QX2', url: null }, { status: 201 });
    }),
    http.post('/api/helper-devices/invitations/revoke', ({ request }) => {
      merke(request);
      return new HttpResponse(null, { status: 204 });
    }),
    http.post('/api/helper-devices/:id/:aktion', ({ request }) => {
      merke(request);
      return new HttpResponse(null, { status: 204 });
    }),
    http.delete('/api/helper-devices/:id', ({ request }) => {
      merke(request);
      return new HttpResponse(null, { status: 204 });
    }),
    http.get('/api/helper-groups', () => HttpResponse.json(GRUPPEN)),
    http.put('/api/helper-devices/:id/groups', async ({ request }) => {
      const body = (await request.json()) as { group_ids: number[] };
      aufrufe.push(`PUT ${new URL(request.url).pathname} [${body.group_ids.join(',')}]`);
      return new HttpResponse(null, { status: 204 });
    }),
    http.get('/api/organization', () =>
      HttpResponse.json({ id: 1, name: 'DRK', tz_organisation: 'hilfsorganisation' }),
    ),
  );
  return aufrufe;
}

function renderTab() {
  return renderMitProviders(<HelferGeraeteTab />);
}

function bereich(name: string): HTMLElement {
  return screen.getByRole('region', { name });
}

describe('HelferGeraeteTab', () => {
  // Zuerst: eine vorher angemeldete Admin-Kennung bliebe sonst bis zur Antwort von `/api/auth/me`
  // im Speicher und löste den Abruf aus (wie `admin/AdminLayout.test.tsx`).
  it('ohne Admin-Recht: Rechtehinweis, keine Liste, keine Anfrage', async () => {
    let angemeldet = false;
    const angefragt: string[] = [];
    const merke = ({ request }: { request: Request }) => {
      angefragt.push(new URL(request.url).pathname);
      return HttpResponse.json([]);
    };
    server.use(
      http.get('/api/auth/me', () => {
        angemeldet = true;
        return HttpResponse.json(
          benutzerFixture({ id: 2, anzeigename: 'Eva', org_rolle: 'fuehrungskraft' }),
        );
      }),
      http.get('/api/helper-devices', merke),
      http.get('/api/helper-devices/invitations', merke),
    );
    renderTab();
    await waitFor(() => expect(angemeldet).toBe(true));
    expect(await screen.findByText(STAMMDATEN_RECHTE_TEXT)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Helfergeräte' })).toBeInTheDocument();
    // Ein Abruf liefe jetzt; es darf keiner kommen.
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('region', { name: 'Org-QR' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Beantragt' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Freigeschaltet' })).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(angefragt).toEqual([]);
  });

  it('zeigt den Zähler im Kopf und je Zustand eine Liste', async () => {
    handler();
    renderTab();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Helfergeräte' }),
    ).toBeInTheDocument();
    await screen.findByText('Alex Muster');
    const zaehler = screen.getByText(/freigeschaltet/).closest('span')!.parentElement!;
    expect(zaehler).toHaveTextContent('2 freigeschaltet · 2 beantragt · 1 gesperrt');

    const beantragt = bereich('Beantragt');
    expect(within(beantragt).getByText('Alex Muster')).toBeInTheDocument();
    expect(within(beantragt).getAllByRole('button', { name: 'Freischalten …' })).toHaveLength(2);
    expect(within(beantragt).getAllByRole('button', { name: 'Ablehnen' })).toHaveLength(2);

    const frei = bereich('Freigeschaltet');
    expect(within(frei).getByText('Kim Beispiel')).toBeInTheDocument();
    expect(within(frei).getByText('Bereitschaftstablet 1')).toBeInTheDocument();

    const gesperrt = bereich('Gesperrt');
    expect(within(gesperrt).getByText('Jo Altgerät')).toBeInTheDocument();
    expect(
      within(gesperrt).getByRole('button', { name: 'Wieder freischalten' }),
    ).toBeInTheDocument();
    expect(within(gesperrt).getByRole('button', { name: 'Entfernen …' })).toBeInTheDocument();
  });

  it('kennzeichnet geteilte Geräte und nennt „noch nie“ ohne Zeitpunkt', async () => {
    handler();
    renderTab();
    await screen.findByText('Kim Beispiel');
    expect(within(bereich('Beantragt')).getByText('geteilt')).toBeInTheDocument();
    const frei = bereich('Freigeschaltet');
    expect(within(frei).getByText('geteilt')).toBeInTheDocument();
    // Bereitschaftstablet 1 wurde nie gesehen, Kim Beispiel schon.
    const zeile = within(frei).getByText('Bereitschaftstablet 1').closest('tr')!;
    expect(within(zeile).getByText('noch nie')).toBeInTheDocument();
    const kim = within(frei).getByText('Kim Beispiel').closest('tr')!;
    expect(within(kim).queryByText('noch nie')).toBeNull();
  });

  it('lässt leere Listen ganz weg', async () => {
    handler({ liste: [geraet({ id: 3 })] });
    renderTab();
    await screen.findByText('Kim Beispiel');
    expect(screen.queryByRole('region', { name: 'Beantragt' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Gesperrt' })).toBeNull();
    expect(screen.getByRole('region', { name: 'Freigeschaltet' })).toBeInTheDocument();
  });

  it('Freischalten … fragt nach Gruppen, ruft confirm und setzt die Gruppen; Ablehnen ruft reject', async () => {
    const aufrufe = handler();
    renderTab();
    await screen.findByText('Alex Muster');
    const erste = within(bereich('Beantragt')).getAllByRole('button', {
      name: 'Freischalten …',
    })[0];
    await userEvent.click(erste);
    const dialog = await screen.findByRole('dialog', { name: 'Alex Muster freischalten' });
    expect(
      within(dialog).getByText('Ohne Gruppe wird das Gerät nie alarmiert.'),
    ).toBeInTheDocument();
    await userEvent.click(await within(dialog).findByRole('checkbox', { name: 'Sanität' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Freischalten' }));
    await waitFor(() => expect(aufrufe).toContain('PUT /api/helper-devices/1/groups [7]'));
    expect(aufrufe.indexOf('POST /api/helper-devices/1/confirm')).toBeLessThan(
      aufrufe.indexOf('PUT /api/helper-devices/1/groups [7]'),
    );
    const ablehnen = within(bereich('Beantragt')).getAllByRole('button', { name: 'Ablehnen' })[1];
    await userEvent.click(ablehnen);
    await waitFor(() => expect(aufrufe).toContain('POST /api/helper-devices/2/reject'));
  });

  it('Gruppen: Spalte zeigt die Namen, „Gruppen …“ ersetzt sie, das Paneel legt an (LLH-2567)', async () => {
    const aufrufe = handler({
      liste: [geraet({ id: 3, group_ids: [7] }), geraet({ id: 4, name: 'Ohne Gruppe' })],
    });
    server.use(
      http.post('/api/helper-groups', async ({ request }) => {
        const body = (await request.json()) as { name: string };
        aufrufe.push(`POST /api/helper-groups ${body.name}`);
        return HttpResponse.json({ id: 9 }, { status: 201 });
      }),
    );
    renderTab();
    const frei = await screen.findByRole('region', { name: 'Freigeschaltet' });
    const kim = (await within(frei).findByText('Kim Beispiel')).closest('tr')!;
    expect(await within(kim).findByText('Sanität')).toBeInTheDocument();
    const ohne = within(frei).getByText('Ohne Gruppe').closest('tr')!;
    expect(within(ohne).getByText('keine, wird nie alarmiert')).toBeInTheDocument();

    await waehleMenueEintrag(
      screen.getByRole('button', { name: 'Aktionen zu Kim Beispiel' }),
      'Gruppen …',
    );
    const dialog = await screen.findByRole('dialog', { name: 'Gruppen von Kim Beispiel' });
    expect(within(dialog).getByRole('checkbox', { name: 'Sanität' })).toBeChecked();
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Technik' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(aufrufe).toContain('PUT /api/helper-devices/3/groups [7,8]'));
    expect(aufrufe).not.toContain('POST /api/helper-devices/3/confirm');

    const gruppen = bereich('Gruppen');
    await userEvent.type(
      within(gruppen).getByRole('textbox', { name: 'Name der neuen Gruppe' }),
      'Logistik',
    );
    await userEvent.click(within(gruppen).getByRole('button', { name: 'Anlegen' }));
    await waitFor(() => expect(aufrufe).toContain('POST /api/helper-groups Logistik'));
  });

  it('Gruppen: Umbenennen und Löschen stehen im ⋮ der Zeile, Löschen fragt per Dialog (LLH-2599)', async () => {
    const aufrufe = handler();
    server.use(
      http.patch('/api/helper-groups/:id', async ({ request }) => {
        const body = (await request.json()) as { name: string };
        aufrufe.push(`PATCH ${new URL(request.url).pathname} ${body.name}`);
        return new HttpResponse(null, { status: 204 });
      }),
      http.delete('/api/helper-groups/:id', ({ request }) => {
        aufrufe.push(`DELETE ${new URL(request.url).pathname}`);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderTab();
    await screen.findByText('Kim Beispiel');
    const gruppen = bereich('Gruppen');
    await within(gruppen).findByText('Technik');
    // Keine Knopfreihe in der schmalen Spalte: die Aktionen stehen im ⋮.
    expect(within(gruppen).queryByRole('button', { name: 'Umbenennen …' })).toBeNull();
    expect(within(gruppen).queryByRole('button', { name: 'Löschen …' })).toBeNull();

    await waehleMenueEintrag(
      within(gruppen).getByRole('button', { name: 'Aktionen zu Gruppe Sanität' }),
      'Umbenennen …',
    );
    const umbenennen = await screen.findByRole('dialog', { name: 'Gruppe umbenennen' });
    const feld = within(umbenennen).getByRole('textbox', { name: 'Neuer Name' });
    await userEvent.clear(feld);
    await userEvent.type(feld, 'Sanitätsdienst');
    await userEvent.click(within(umbenennen).getByRole('button', { name: 'Umbenennen' }));
    await waitFor(() => expect(aufrufe).toContain('PATCH /api/helper-groups/7 Sanitätsdienst'));

    await waehleMenueEintrag(
      within(gruppen).getByRole('button', { name: 'Aktionen zu Gruppe Technik' }),
      'Löschen …',
    );
    const frage = await screen.findByRole('dialog', { name: 'Gruppe Technik löschen?' });
    expect(
      within(frage).getByText('Die Geräte bleiben freigeschaltet, nur ohne diese Gruppe.'),
    ).toBeInTheDocument();
    expect(aufrufe).not.toContain('DELETE /api/helper-groups/8');
    await userEvent.click(within(frage).getByRole('button', { name: 'Löschen' }));
    await waitFor(() => expect(aufrufe).toContain('DELETE /api/helper-groups/8'));
  });

  it('Wieder freischalten ruft reactivate', async () => {
    const aufrufe = handler();
    renderTab();
    await screen.findByText('Jo Altgerät');
    await userEvent.click(
      within(bereich('Gesperrt')).getByRole('button', { name: 'Wieder freischalten' }),
    );
    await waitFor(() => expect(aufrufe).toContain('POST /api/helper-devices/5/reactivate'));
  });

  it('Sperren … fragt zurück und ruft erst dann deactivate', async () => {
    const aufrufe = handler();
    renderTab();
    await screen.findByText('Kim Beispiel');
    await waehleMenueEintrag(
      screen.getByRole('button', { name: 'Aktionen zu Kim Beispiel' }),
      'Sperren …',
    );
    const dialog = await screen.findByRole('dialog');
    expect(aufrufe).toEqual([]);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Gerät sperren' }));
    await waitFor(() => expect(aufrufe).toEqual(['POST /api/helper-devices/3/deactivate']));
  });

  it('Entfernen … fragt zurück und ruft DELETE; Abbrechen ruft nichts', async () => {
    const aufrufe = handler();
    renderTab();
    await screen.findByText('Kim Beispiel');
    await waehleMenueEintrag(
      screen.getByRole('button', { name: 'Aktionen zu Kim Beispiel' }),
      'Entfernen …',
    );
    const erster = await screen.findByRole('dialog', { name: 'Kim Beispiel entfernen?' });
    await userEvent.click(within(erster).getByRole('button', { name: 'Abbrechen' }));
    expect(aufrufe).toEqual([]);

    // Gesperrte Geräte haben den Knopf direkt.
    await userEvent.click(within(bereich('Gesperrt')).getByRole('button', { name: 'Entfernen …' }));
    const dialog = await screen.findByRole('dialog', { name: 'Jo Altgerät entfernen?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Gerät entfernen' }));
    await waitFor(() => expect(aufrufe).toEqual(['DELETE /api/helper-devices/5']));
  });

  describe('Org-QR', () => {
    it('ohne Stand steht „Org-QR erstellen“; nach dem Erstellen QR, Code und Drucken …', async () => {
      const aufrufe = handler({ qr: null });
      renderTab();
      const feld = await screen.findByRole('region', { name: 'Org-QR' });
      expect(within(feld).queryByRole('button', { name: 'Widerrufen …' })).toBeNull();
      await userEvent.click(await within(feld).findByRole('button', { name: 'Org-QR erstellen' }));
      await waitFor(() => expect(aufrufe).toContain('POST /api/helper-devices/invitations'));
      expect(await within(feld).findByText('K7RM-4QX2')).toBeInTheDocument();
      expect(
        within(feld).getByRole('img', { name: 'QR-Code der Organisation' }),
      ).toBeInTheDocument();
      expect(within(feld).getByRole('button', { name: 'Drucken …' })).toBeInTheDocument();
      expect(within(feld).getByRole('button', { name: 'Ersetzen …' })).toBeInTheDocument();
      expect(within(feld).getByRole('button', { name: 'Widerrufen …' })).toBeInTheDocument();
    });

    it('bietet keinen Knopf an, solange der Stand lädt', async () => {
      let freigeben!: () => void;
      const warten = new Promise<void>((r) => (freigeben = r));
      const aufrufe = handler({ qr: null });
      server.use(
        http.get('/api/helper-devices/invitations', async () => {
          await warten;
          return HttpResponse.json(null);
        }),
      );
      renderTab();
      const feld = await screen.findByRole('region', { name: 'Org-QR' });
      expect(within(feld).queryByRole('button')).toBeNull();
      freigeben();
      expect(
        await within(feld).findByRole('button', { name: 'Org-QR erstellen' }),
      ).toBeInTheDocument();
      expect(aufrufe).toEqual([]);
    });

    it('nennt einen Ladefehler des Stands im Feld, ohne Knopf und ohne „Nicht gespeichert“', async () => {
      const aufrufe = handler({ qr: null });
      server.use(
        http.get('/api/helper-devices/invitations', () =>
          HttpResponse.json({ error: 'Kaputt' }, { status: 500 }),
        ),
      );
      renderTab();
      const feld = await screen.findByRole('region', { name: 'Org-QR' });
      expect(await within(feld).findByText('Org-QR nicht ladbar')).toBeInTheDocument();
      expect(within(feld).queryByRole('button', { name: 'Org-QR erstellen' })).toBeNull();
      expect(within(feld).queryByRole('button', { name: 'Ersetzen …' })).toBeNull();
      expect(within(feld).queryByRole('button', { name: 'Widerrufen …' })).toBeNull();
      expect(within(feld).getByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
      expect(screen.queryByText('Nicht gespeichert')).toBeNull();
      expect(aufrufe).toEqual([]);
    });

    it('mit Stand, aber ohne Code: „gültig seit“ mit Ersetzen … und Widerrufen …', async () => {
      handler({ qr: { created_at: '2026-12-01 17:04:00', redemptions: 7, pending_limit: 100 } });
      renderTab();
      const feld = await screen.findByRole('region', { name: 'Org-QR' });
      expect(await within(feld).findByText(/gültig seit/)).toBeInTheDocument();
      expect(within(feld).queryByRole('img', { name: 'QR-Code der Organisation' })).toBeNull();
      expect(within(feld).queryByRole('button', { name: 'Drucken …' })).toBeNull();
      expect(within(feld).queryByRole('button', { name: 'Org-QR erstellen' })).toBeNull();
      expect(within(feld).getByText('7')).toBeInTheDocument();
    });

    it('Ersetzen … fragt zurück und legt erst dann einen neuen an', async () => {
      const aufrufe = handler({
        qr: { created_at: '2026-12-01 17:04:00', redemptions: 0, pending_limit: 100 },
      });
      renderTab();
      const feld = await screen.findByRole('region', { name: 'Org-QR' });
      await userEvent.click(await within(feld).findByRole('button', { name: 'Ersetzen …' }));
      const dialog = await screen.findByRole('dialog');
      expect(aufrufe).toEqual([]);
      await userEvent.click(within(dialog).getByRole('button', { name: 'Org-QR ersetzen' }));
      await waitFor(() => expect(aufrufe).toEqual(['POST /api/helper-devices/invitations']));
      expect(await within(feld).findByText('K7RM-4QX2')).toBeInTheDocument();
    });

    it('Widerrufen … fragt zurück und ruft revoke', async () => {
      const aufrufe = handler({
        qr: { created_at: '2026-12-01 17:04:00', redemptions: 0, pending_limit: 100 },
      });
      renderTab();
      const feld = await screen.findByRole('region', { name: 'Org-QR' });
      await userEvent.click(await within(feld).findByRole('button', { name: 'Widerrufen …' }));
      const dialog = await screen.findByRole('dialog');
      expect(aufrufe).toEqual([]);
      await userEvent.click(within(dialog).getByRole('button', { name: 'Org-QR widerrufen' }));
      await waitFor(() => expect(aufrufe).toEqual(['POST /api/helper-devices/invitations/revoke']));
    });

    it('ab der Obergrenze offener Anträge: Hinweis im Paneel „Beantragt“ mit „Org-QR ersetzen …“ (LLH-2398)', async () => {
      const aufrufe = handler({
        qr: { created_at: '2026-12-01 17:04:00', redemptions: 2, pending_limit: 2 },
      });
      renderTab();
      const beantragt = await screen.findByRole('region', { name: 'Beantragt' });
      expect(
        await within(beantragt).findByText(
          /offene Anträge: neue Anträge aus der App werden abgewiesen/,
        ),
      ).toBeInTheDocument();
      await userEvent.click(within(beantragt).getByRole('button', { name: 'Org-QR ersetzen …' }));
      const dialog = await screen.findByRole('dialog', { name: 'Org-QR ersetzen?' });
      expect(aufrufe).toEqual([]);
      await userEvent.click(within(dialog).getByRole('button', { name: 'Org-QR ersetzen' }));
      await waitFor(() => expect(aufrufe).toEqual(['POST /api/helper-devices/invitations']));
    });

    it('unter der Obergrenze und ohne Org-QR kein Hinweis', async () => {
      handler({ qr: { created_at: '2026-12-01 17:04:00', redemptions: 2, pending_limit: 3 } });
      const { unmount } = renderTab();
      const beantragt = await screen.findByRole('region', { name: 'Beantragt' });
      await within(screen.getByRole('region', { name: 'Org-QR' })).findByText(/gültig seit/);
      expect(within(beantragt).queryByText(/werden abgewiesen/)).toBeNull();
      unmount();

      handler({ qr: null });
      renderTab();
      const ohneQr = await screen.findByRole('region', { name: 'Beantragt' });
      await within(screen.getByRole('region', { name: 'Org-QR' })).findByRole('button', {
        name: 'Org-QR erstellen',
      });
      expect(within(ohneQr).queryByText(/werden abgewiesen/)).toBeNull();
    });

    it('Drucken … öffnet das Blatt mit Adresse und Org-Code zum Eintippen (LLH-2530)', async () => {
      handler({ qr: null });
      renderTab();
      const feld = await screen.findByRole('region', { name: 'Org-QR' });
      await userEvent.click(await within(feld).findByRole('button', { name: 'Org-QR erstellen' }));
      await userEvent.click(await within(feld).findByRole('button', { name: 'Drucken …' }));
      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Org-Code')).toBeInTheDocument();
      expect(within(dialog).getByText('K7RM-4QX2')).toBeInTheDocument();
      expect(within(dialog).getByText('Adresse')).toBeInTheDocument();
      expect(within(dialog).getByText(window.location.host)).toBeInTheDocument();
    });
  });
});
