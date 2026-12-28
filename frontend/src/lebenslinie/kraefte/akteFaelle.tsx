import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { rechteFuer } from '../../test/rechte';
import { server } from '../../test/server';
import { setzeOnline } from '../../test/utils';
import { akte, API, imRahmen, knopf, note, renderSeite, stand, stop } from './akteUmgebung';
import { EINSATZ } from './kraefteFixture';

type Methode = 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** Ein Schreibweg der Akte, wie ihn {@link checkSchreibweg} durchspielt. */
export interface Schreibweg {
  /** Stellt her, was der Schritt braucht; läuft nach `resetStand`. */
  vorher?: () => void;
  /** Die Einheit, an der es geschieht; ohne Angabe San-Zug. */
  einheit?: { id: number; name: string };
  /** Von der offenen Akte bis zum Absenden, wie es jemand drückt. */
  tu: (akte: HTMLElement) => Promise<void>;
  /** Die Taste oder Angabe, mit der es beginnt. */
  taste: string | RegExp;
  /**
   * Die Taste oder Möglichkeit, deren Druck sendet. Sie steht noch da, solange es läuft: Ein zweiter
   * Druck auf sie darf nichts senden.
   */
  sendeTaste: string | RegExp;
  /** Öffnet, wohinter die Taste steht; ohne Angabe ist sie gleich zu sehen. */
  open?: (akte: HTMLElement) => Promise<void>;
  /** Was hinausgeht: „POST units/1/take-over“ und sein Body mit dem gesehenen Wert. */
  sendet: readonly [`${Methode} ${string}`, unknown];
  /** Was danach dasteht. */
  gelungen: () => Promise<void>;
  /** Wen und was die Ablehnung im Rahmen nennt, wenn die Akte zu ist. */
  imRahmen: string;
  /** Taste, die der Fokus nach dem Schritt trägt; ohne Angabe genügt: nicht verloren. */
  fokus?: string | RegExp;
}

const GRUND = 'Einsatz ist beendet';

/**
 * Die Fälle, die an jedem Schreibweg der Akte vorkommen. Was nur einer hat (Konflikt, Rückweg), steht
 * bei ihm.
 */
export function checkSchreibweg(name: string, weg: Schreibweg) {
  const { id, name: titel } = weg.einheit ?? { id: 1, name: 'San-Zug' };
  const [methode, pfad] = weg.sendet[0].split(' ') as [Methode, string];
  const start = async () => {
    weg.vorher?.();
    renderSeite(`?einheit=${id}`);
    const a = await akte(titel);
    await weg.open?.(a);
    await knopf(weg.taste, a);
    return a;
  };
  const lehneAb = () =>
    server.use(
      http[methode.toLowerCase() as 'post'](
        `${API}/${pfad.split('?')[0]}`,
        async ({ request }) => {
          await note(request);
          return HttpResponse.json({ error: GRUND }, { status: 422 });
        },
        { once: true },
      ),
    );
  const sendeTasten = (a: HTMLElement) =>
    (['button', 'radio'] as const).flatMap((role) =>
      within(a).queryAllByRole(role, { name: weg.sendeTaste }),
    );
  /** Erst dann heißt „fehlt“ nicht nur „lädt noch“. */
  const geladen = () => waitFor(() => expect(stand.client.isFetching()).toBe(0));
  const anzahl = () => stand.gesendet.filter(([was]) => was === weg.sendet[0]).length;

  describe(name, () => {
    it('schickt genau das und zeigt das Ergebnis', async () => {
      await weg.tu(await start());
      await waitFor(() => expect(stand.gesendet).toContainEqual([...weg.sendet]));
      await weg.gelungen();
      expect(anzahl()).toBe(1);
    });

    it('zeigt die Ablehnung in der Akte, bis es gelingt', async () => {
      const a = await start();
      lehneAb();
      await weg.tu(a);
      await waitFor(() => expect(a).toHaveTextContent(GRUND));
      expect(imRahmen()).toBe('');
      await weg.tu(a);
      await weg.gelungen();
      expect(document.body).not.toHaveTextContent(GRUND);
      expect(screen.queryAllByRole('alert')).toEqual([]);
    });

    it('nennt die Ablehnung im Rahmen, wenn inzwischen eine andere Akte offen ist', async () => {
      const a = await start();
      lehneAb();
      const weiter = stop();
      await weg.tu(a);
      await waitFor(() => expect(anzahl()).toBe(1));
      stand.geh('/einsaetze/7/kraefteuebersicht?einheit=3');
      const andere = await akte('Logistiktrupp');
      // An ihr läuft nichts, also ist an ihr nichts gesperrt.
      expect(await knopf('Verschieben', andere)).not.toHaveAttribute('aria-disabled');
      await geladen();
      expect([...andere.querySelectorAll('[aria-busy="true"]')]).toEqual([]);
      weiter();
      await waitFor(() => expect(imRahmen()).toContain(weg.imRahmen));
      expect(imRahmen()).toContain(GRUND);
      expect(andere).not.toHaveTextContent(GRUND);
    });

    it('nennt sie auch, wenn die Seite verlassen ist', async () => {
      const a = await start();
      lehneAb();
      const weiter = stop();
      await weg.tu(a);
      await waitFor(() => expect(anzahl()).toBe(1));
      stand.geh('/weg');
      await screen.findByText('woanders');
      weiter();
      await waitFor(() => expect(imRahmen()).toContain(GRUND));
      expect(imRahmen()).toContain(weg.imRahmen);
    });

    it('nimmt an derselben Sache nichts an, solange es läuft', async () => {
      const a = await start();
      const weiter = stop();
      await weg.tu(a);
      await waitFor(() => expect(anzahl()).toBe(1));
      for (const taste of within(a).queryAllByRole('button', { name: weg.taste }))
        expect(taste).toHaveAttribute('aria-disabled', 'true');
      const tasten = sendeTasten(a);
      expect(tasten).not.toEqual([]);
      for (const taste of tasten) {
        expect(taste).toHaveAttribute('aria-disabled', 'true');
        await userEvent.click(taste);
      }
      expect(anzahl()).toBe(1);
      weiter();
      await weg.gelungen();
      expect(anzahl()).toBe(1);
    });

    it('verliert den Fokus nicht', async () => {
      const a = await start();
      await weg.tu(a);
      await weg.gelungen();
      if (weg.fokus) await waitFor(async () => expect(await knopf(weg.fokus!, a)).toHaveFocus());
      else await waitFor(() => expect(document.body).not.toHaveFocus());
    });

    it('ist ohne Verbindung gesperrt und nennt den Grund', async () => {
      const a = await start();
      setzeOnline(false);
      await waitFor(async () =>
        expect(await knopf(weg.taste, a)).toHaveAccessibleDescription(/^Ohne Verbindung/),
      );
      await userEvent.click(await knopf(weg.taste, a));
      for (const taste of sendeTasten(a)) expect(taste).toHaveAttribute('aria-disabled', 'true');
      expect(stand.gesendet).toEqual([]);
    });

    it('fehlt ohne Schreibrecht', async () => {
      weg.vorher?.();
      stand.einsatz = {
        ...EINSATZ,
        meine_rolle: 'beobachter',
        meine_rechte: rechteFuer('beobachter'),
      };
      renderSeite(`?einheit=${id}`);
      const a = await akte(titel);
      await within(a).findByRole('region', { name: 'Fahrzeuge und Besatzung' });
      await geladen();
      await weg.open?.(a).catch(() => undefined);
      await geladen();
      expect(within(a).queryByRole('button', { name: weg.taste })).toBeNull();
    });
  });
}
