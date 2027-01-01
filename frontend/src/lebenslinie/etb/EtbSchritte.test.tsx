import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setzeEtbOrdnung } from '../../etb/ordnungStore';
import { queueLeerenFuerTests } from '../../offline/queue';
import { merkeServerzeit } from '../../offline/serveruhr';
import { rollGedaechtnisRaeumen } from '../../routing/rollGedaechtnis';
import { rechteFuer } from '../../test/rechte';
import { setzeOnline } from '../../test/utils';
import { setzeViewportBreite } from '../../test/viewport';
import { eintrag } from './etbFixture';
import { legeHinterDenRand, offene, renderSeite, resetStand, stand } from './etbUmgebung';

const zeile = (text: string) =>
  screen.findByText(text, { selector: '.ll-etb-text' }).then((el) => el.closest('button')!);
const schritte = () => screen.queryByRole('group', { name: 'Schritte an Nr. 4' });
const tasten = () => within(schritte()!).getAllByRole('button');
const namen = () => (schritte() ? tasten().map((t) => t.textContent) : []);
const taste = (name: string) => within(schritte()!).getByRole('button', { name });
const user = userEvent.setup();
const openNr4 = async (ziel?: string) => {
  renderSeite(ziel);
  // Die Seite merkt sich, was offen war, und jeder Test beginnt an derselben Stelle des Verlaufs.
  const nr4 = await zeile('Deich gesichert');
  if (nr4.getAttribute('aria-expanded') === 'false') await user.click(nr4);
};
const gesendet = (weg: string) => stand.gesendet.filter((g) => g.weg === weg).map((g) => g.rumpf);

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  rollGedaechtnisRaeumen();
  await queueLeerenFuerTests();
  setzeEtbOrdnung('nr');
  setzeViewportBreite(390);
  resetStand();
  window.scrollTo = vi.fn() as typeof window.scrollTo;
  Element.prototype.scrollIntoView = vi.fn();
});

describe('Schritte am offenen Eintrag', () => {
  it('bietet Berichtigen, Auftrag und Erinnerung, und nur der erste ist hell', async () => {
    await openNr4();
    await waitFor(() => expect(namen()).toEqual(['Berichtigen', 'Auftrag erteilen', 'Erinnerung']));
    expect(tasten().filter((t) => t.matches('.ll-taste-haupt'))).toEqual([taste('Berichtigen')]);
  });

  it('beginnt die Berichtigung im Rahmen, mit diesem Eintrag', async () => {
    await openNr4();
    await user.click(taste('Berichtigen'));
    expect(stand.geoeffnet).toEqual([{ berichtigt: expect.objectContaining({ id: 4 }) }]);
    expect(offene()).toEqual(['Deich gesichert']);
  });

  it('Mitarbeit berichtigt nur Eigenes und sieht an Fremdem keine Tasten', async () => {
    stand.einsatz = {
      ...stand.einsatz,
      meine_rolle: 'mitarbeit',
      meine_rechte: ['module:etb:read', 'module:etb:record'],
    };
    stand.buch.push(eintrag(5, { inhalt: 'Von mir', erfasser_id: 1 }));
    await openNr4();
    await screen.findByText(/^Eingetragen von/);
    expect(schritte()).toBeNull();
    await user.click(await zeile('Von mir'));
    const eigene = await screen.findByRole('group', { name: 'Schritte an Nr. 5' });
    expect(
      within(eigene)
        .getAllByRole('button')
        .map((t) => t.textContent),
    ).toEqual(['Berichtigen']);
  });

  it('erteilt ohne Freigabe der Aufträge und erinnert ohne die der Erinnerungen nicht', async () => {
    stand.freigaben = {
      auftraege: { sichtbar: true, zugriff: false },
      erinnerungen: { sichtbar: true, zugriff: false },
    };
    await openNr4();
    await waitFor(() => expect(namen()).toEqual(['Berichtigen']));
  });

  it('wer das Tagebuch nur liest, sich aber erinnern darf, sieht genau das', async () => {
    stand.einsatz = {
      ...stand.einsatz,
      meine_rechte: ['module:etb:read', 'module:erinnerungen:write'],
    };
    stand.hasEintragen = false;
    await openNr4();
    await waitFor(() => expect(namen()).toEqual(['Erinnerung']));
  });

  it('abgeschlossen: Ein Satz sagt warum, Tasten gibt es keine', async () => {
    stand.einsatz = { ...stand.einsatz, status: 'abgeschlossen' };
    stand.hasEintragen = false;
    await openNr4();
    expect(await screen.findByText('Nur lesen, Einsatz abgeschlossen.')).toBeVisible();
    expect(schritte()).toBeNull();
  });

  it('wer nie durfte, bekommt im abgeschlossenen Einsatz auch keinen Satz', async () => {
    stand.einsatz = {
      ...stand.einsatz,
      status: 'abgeschlossen',
      meine_rechte: rechteFuer('beobachter'),
    };
    stand.hasEintragen = false;
    await openNr4();
    await screen.findByText(/^Eingetragen von/);
    expect(screen.queryByText(/^Nur lesen, /)).toBeNull();
  });

  it('ohne Netz: Berichtigen geht, die anderen sagen vorher, warum nicht', async () => {
    await openNr4();
    await waitFor(() => expect(namen()).toHaveLength(3));
    act(() => setzeOnline(false));
    await waitFor(() => expect(taste('Erinnerung')).toHaveAttribute('aria-disabled', 'true'));
    expect(taste('Erinnerung')).toHaveAccessibleDescription('ohne Netz');
    expect(taste('Auftrag erteilen')).toHaveAccessibleDescription('ohne Netz');
    expect(taste('Berichtigen')).not.toHaveAttribute('aria-disabled');
  });
});

describe('Auftrag', () => {
  it('erteilt ihn im Fenster von heute, mit dem Wortlaut, und sagt es', async () => {
    await openNr4();
    await waitFor(() => expect(namen()).toHaveLength(3));
    await user.click(taste('Auftrag erteilen'));
    const fenster = await screen.findByRole('dialog', { name: /Auftrag erteilen/ });
    expect(within(fenster).getByLabelText('Auftrag / Was')).toHaveValue('Deich gesichert');
    await user.type(within(fenster).getByRole('combobox', { name: 'Empfänger' }), 'EA Nord{Enter}');
    await user.click(within(fenster).getByRole('button', { name: 'Auftrag erteilen' }));
    expect(await screen.findByText('Auftrag aus Nr. 4 erteilt')).toBeInTheDocument();
    expect(gesendet('task')).toEqual([
      expect.objectContaining({ auftrag_text: 'Deich gesichert' }),
    ]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(offene()).toEqual(['Deich gesichert']);
  });
});

describe('Auftrag, wenn die Seite schon weg ist', () => {
  it('steht die Ablehnung im Rahmen und führt zum Eintrag zurück', async () => {
    let los!: () => void;
    stand.haltSenden = new Promise((r) => (los = r));
    stand.ablehnung.task = 'Empfänger unbekannt';
    await openNr4();
    await waitFor(() => expect(namen()).toHaveLength(3));
    await user.click(taste('Auftrag erteilen'));
    const fenster = await screen.findByRole('dialog', { name: /Auftrag erteilen/ });
    await user.type(within(fenster).getByRole('combobox', { name: 'Empfänger' }), 'EA Nord{Enter}');
    await user.click(within(fenster).getByRole('button', { name: 'Auftrag erteilen' }));
    await waitFor(() => expect(gesendet('task')).toHaveLength(1));
    act(() => stand.geh('/weg'));
    await screen.findByText('woanders');
    los();
    expect(
      await screen.findByText(/^Auftrag aus Nr\. 4 nicht erteilt: Empfänger unbekannt/),
    ).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Öffnen' }));
    await waitFor(() => expect(offene()).toEqual(['Deich gesichert']));
  });
});

describe('Erinnerung', () => {
  it('klappt am Ort auf und legt mit der Frist an, nach der Uhr des Servers', async () => {
    merkeServerzeit(new Response(null, { headers: { date: 'Thu, 01 Jan 2026 13:00:00 GMT' } }));
    await openNr4();
    await waitFor(() => expect(namen()).toHaveLength(3));
    expect(taste('Erinnerung')).toHaveAttribute('aria-expanded', 'false');
    await user.click(taste('Erinnerung'));
    expect(taste('Erinnerung')).toHaveAttribute('aria-expanded', 'true');
    await user.click(taste('in 30 Minuten'));
    await waitFor(() =>
      expect(gesendet('reminders')).toEqual([
        {
          titel: 'ETB-Eintrag #4: Deich gesichert',
          faellig_at: expect.stringMatching(/^2026-01-01 13:30:0/),
          bezug_typ: 'etb',
          bezug_id: 4,
        },
      ]),
    );
    expect(await screen.findByText('Erinnerung an Nr. 4 um 1430')).toBeInTheDocument();
  });

  it('legt bei doppeltem Druck eine an', async () => {
    let los!: () => void;
    stand.haltSenden = new Promise((r) => (los = r));
    await openNr4();
    await waitFor(() => expect(namen()).toHaveLength(3));
    await user.click(taste('Erinnerung'));
    await user.click(taste('in 15 Minuten'));
    await user.click(taste('in 15 Minuten'));
    await user.click(taste('in 60 Minuten'));
    los();
    await screen.findByText(/^Erinnerung an Nr\. 4/);
    expect(gesendet('reminders')).toHaveLength(1);
    // Was darunter steht, rückt nicht unter den zweiten Druck.
    expect(taste('in 15 Minuten')).toBeVisible();
  });

  it('nennt den Grund einer Ablehnung im Wortlaut, auch neben „ohne Netz“', async () => {
    stand.ablehnung.reminders = 'Zu viele Erinnerungen';
    await openNr4();
    await waitFor(() => expect(namen()).toHaveLength(3));
    await user.click(taste('Erinnerung'));
    const gerollt = legeHinterDenRand(schritte()!.closest('li')!);
    await user.click(taste('in 15 Minuten'));
    const grund = 'Erinnerung an Nr. 4 nicht angelegt: Zu viele Erinnerungen';
    expect(await screen.findByText(grund)).toHaveAttribute('role', 'alert');
    expect(gerollt()).toBe(100);
    act(() => setzeOnline(false));
    await waitFor(() => expect(taste('Erinnerung')).toHaveAttribute('aria-disabled', 'true'));
    expect(screen.getByText(grund)).toBeVisible();
  });

  it('ist der Eintrag schon zu, steht die Ablehnung im Rahmen und führt zurück', async () => {
    let los!: () => void;
    stand.haltSenden = new Promise((r) => (los = r));
    stand.ablehnung.reminders = 'Zu viele Erinnerungen';
    await openNr4();
    await waitFor(() => expect(namen()).toHaveLength(3));
    await user.click(taste('Erinnerung'));
    await user.click(taste('in 15 Minuten'));
    await user.click(await zeile('Deich gesichert'));
    los();
    expect(await screen.findByText(/^Erinnerung an Nr\. 4 nicht angelegt: Zu viele/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Öffnen' }));
    await waitFor(() => expect(offene()).toEqual(['Deich gesichert']));
  });
});
