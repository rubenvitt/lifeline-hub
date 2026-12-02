import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DEFAULT_KONVENTIONEN } from '../anzeige/format';
import { renderMitProviders } from '../test/utils';
import { warteAufMenueFokus } from '../test/menue';
import { ORIGINAL_TEXT } from '../components/DownloadAnker';
import NachrichtenStrom from './NachrichtenStrom';
import type { ChatNachricht } from '../api/types';
import { AnzeigeKonventionenProvider } from '../anzeige/AnzeigeKonventionenContext';
import { mitProzessZone } from '../test/prozessZone';
import { zeitKurz } from '../anzeige/zeitDarstellung';

function nachricht(over: Partial<ChatNachricht> = {}): ChatNachricht {
  return {
    id: 1,
    einsatz_id: 7,
    kanal_id: 1,
    autor_id: 1,
    autor_name: 'Max',
    inhalt: 'Hallo Stab',
    erstellt_at: '2026-06-10 10:00:00',
    bearbeitet_at: null,
    geloescht_at: null,
    etb_eintrag_id: null,
    auftrag_id: null,
    bezug_typ: null,
    bezug_id: null,
    anhaenge: [],
    ...over,
  };
}

/** Jeder Auslöser trägt Autor und Uhrzeit der Nachricht im Namen (LFH-683). */
const AKTIONEN = /^Aktionen zu Nachricht von /;

/** Das GEÖFFNETE Menü: rc-dropdown lässt geschlossene Overlays im DOM stehen. */
async function offenesMenue(): Promise<HTMLElement> {
  const menue = await waitFor(() => {
    const m = document.querySelector<HTMLElement>(
      '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
    );
    expect(m).not.toBeNull();
    return m!;
  });
  // Erst wählen, wenn der späte `autoFocus` verbraucht ist (LLH-1390, `test/menue.ts`).
  await warteAufMenueFokus();
  return menue;
}

describe('NachrichtenStrom', () => {
  it('zeigt Inhalt und Autor', () => {
    renderMitProviders(
      <NachrichtenStrom
        nachrichten={[nachricht()]}
        eigeneBenutzerId={1}
        darfSchreiben
        onBearbeiten={vi.fn()}
        onLoeschen={vi.fn()}
        onHeraufstufen={vi.fn()}
        onHeraufstufenAuftrag={vi.fn()}
      />,
    );
    expect(screen.getByText('Hallo Stab')).toBeInTheDocument();
    expect(screen.getByText('Max')).toBeInTheDocument();
  });

  it('ohne Nachrichten: „Noch keine Nachrichten“', () => {
    renderMitProviders(
      <NachrichtenStrom
        nachrichten={[]}
        eigeneBenutzerId={1}
        darfSchreiben
        onBearbeiten={vi.fn()}
        onLoeschen={vi.fn()}
        onHeraufstufen={vi.fn()}
        onHeraufstufenAuftrag={vi.fn()}
      />,
    );
    expect(screen.getByText('Noch keine Nachrichten')).toBeInTheDocument();
  });

  it('nicht geladen ist nicht leer: kein „Noch keine Nachrichten“, kein „Keine Daten“ (LLH-2376)', () => {
    renderMitProviders(
      <NachrichtenStrom
        nachrichten={[]}
        fehler
        eigeneBenutzerId={1}
        darfSchreiben
        onBearbeiten={vi.fn()}
        onLoeschen={vi.fn()}
        onHeraufstufen={vi.fn()}
        onHeraufstufenAuftrag={vi.fn()}
      />,
    );
    expect(screen.queryByText('Noch keine Nachrichten')).toBeNull();
    expect(screen.queryByText('Keine Daten')).toBeNull();
  });

  /**
   * Ein Strom ist keine Gliederung (LFH-826): bei 200 Nachrichten wären es 200 Sprungmarken in
   * der Überschriftenliste. Die Navigation je Nachricht trägt der Listenpunkt.
   */
  it('Nachrichten sind Listenpunkte, keine Überschriften', () => {
    renderMitProviders(
      <NachrichtenStrom
        nachrichten={[nachricht(), nachricht({ id: 2, inhalt: 'Zweite' })]}
        eigeneBenutzerId={1}
        darfSchreiben
        onBearbeiten={vi.fn()}
        onLoeschen={vi.fn()}
        onHeraufstufen={vi.fn()}
        onHeraufstufenAuftrag={vi.fn()}
      />,
    );
    expect(screen.queryAllByRole('heading')).toHaveLength(0);
    expect(screen.getAllByText('Max')).toHaveLength(2);
    expect(screen.getByText('Zweite').closest('li')).not.toBeNull();
  });

  it('begrenzt den Nachrichtentext auf Lesebreite, nicht den Strom', () => {
    renderMitProviders(
      <NachrichtenStrom
        nachrichten={[nachricht({ inhalt: 'Lage '.repeat(80) })]}
        eigeneBenutzerId={1}
        darfSchreiben
        onBearbeiten={vi.fn()}
        onLoeschen={vi.fn()}
        onHeraufstufen={vi.fn()}
        onHeraufstufenAuftrag={vi.fn()}
      />,
    );
    const text = document.querySelector<HTMLElement>('[data-lfh="chat-nachricht-text"]');
    expect(text?.style.maxWidth).toBe('72ch');
    // Der Scroll-Container (Höhenkette H51) bleibt unbegrenzt.
    expect(screen.getByTestId('nachrichten-strom').style.maxWidth).toBe('');
  });

  /** Umschalt+Enter setzt im Eingabefeld einen Umbruch; der Verlauf zeigt ihn (LFH-1145). */
  it('erhält die Zeilenumbrüche einer Nachricht', () => {
    renderMitProviders(
      <NachrichtenStrom
        nachrichten={[nachricht({ inhalt: 'Erste Zeile\nZweite Zeile' })]}
        eigeneBenutzerId={1}
        darfSchreiben
        onBearbeiten={vi.fn()}
        onLoeschen={vi.fn()}
        onHeraufstufen={vi.fn()}
        onHeraufstufenAuftrag={vi.fn()}
      />,
    );
    const text = screen.getByText('Erste Zeile Zweite Zeile');
    expect(text.textContent).toBe('Erste Zeile\nZweite Zeile');
    expect(text.style.whiteSpace).toBe('pre-wrap');
  });

  it('zeigt Tombstone für gelöschte Nachrichten ohne Aktionen', () => {
    renderMitProviders(
      <NachrichtenStrom
        nachrichten={[nachricht({ inhalt: null, geloescht_at: '2026-06-10 10:05:00' })]}
        eigeneBenutzerId={1}
        darfSchreiben
        onBearbeiten={vi.fn()}
        onLoeschen={vi.fn()}
        onHeraufstufen={vi.fn()}
        onHeraufstufenAuftrag={vi.fn()}
      />,
    );
    expect(screen.getByText('Nachricht gelöscht')).toBeInTheDocument();
    // Tombstone hat kein Aktions-Dropdown.
    expect(screen.queryByRole('button', { name: AKTIONEN })).not.toBeInTheDocument();
  });

  it('zeigt ETB-Badge bei heraufgestufter Nachricht', () => {
    renderMitProviders(
      <NachrichtenStrom
        nachrichten={[nachricht({ etb_eintrag_id: 42 })]}
        eigeneBenutzerId={1}
        darfSchreiben
        onBearbeiten={vi.fn()}
        onLoeschen={vi.fn()}
        onHeraufstufen={vi.fn()}
        onHeraufstufenAuftrag={vi.fn()}
      />,
    );
    expect(screen.getByText(/heraufgestuft zu ETB/i)).toBeInTheDocument();
  });

  it('zeigt Auftrag-Badge bei zu Auftrag heraufgestufter Nachricht und blendet „Zu Auftrag" aus', async () => {
    renderMitProviders(
      <NachrichtenStrom
        nachrichten={[nachricht({ auftrag_id: 7 })]}
        eigeneBenutzerId={1}
        darfSchreiben
        onBearbeiten={vi.fn()}
        onLoeschen={vi.fn()}
        onHeraufstufen={vi.fn()}
        onHeraufstufenAuftrag={vi.fn()}
      />,
    );
    expect(screen.getByText(/heraufgestuft zu Auftrag/i)).toBeInTheDocument();
    // Dropdown öffnen und prüfen, dass „Zu Auftrag" fehlt.
    await userEvent.click(screen.getByRole('button', { name: AKTIONEN }));
    expect(screen.queryByRole('menuitem', { name: 'Zu Auftrag' })).not.toBeInTheDocument();
  });

  it('blendet Bearbeiten/Löschen bei fehlendem Schreibrecht aus (eigene Nachricht)', () => {
    renderMitProviders(
      <NachrichtenStrom
        nachrichten={[nachricht({ autor_id: 1 })]}
        eigeneBenutzerId={1}
        darfSchreiben={false}
        onBearbeiten={vi.fn()}
        onLoeschen={vi.fn()}
        onHeraufstufen={vi.fn()}
        onHeraufstufenAuftrag={vi.fn()}
      />,
    );
    // Ohne Schreibrecht bleibt die Aktionsliste leer → kein Dropdown-Trigger.
    expect(screen.queryByRole('button', { name: AKTIONEN })).not.toBeInTheDocument();
  });

  it('Aktionen nur an eigenen Nachrichten; Heraufstufen löst Callback aus', async () => {
    const onHeraufstufen = vi.fn();
    renderMitProviders(
      <NachrichtenStrom
        nachrichten={[
          nachricht({ id: 1, autor_id: 1 }),
          nachricht({ id: 2, autor_id: 99, inhalt: 'fremd' }),
        ]}
        eigeneBenutzerId={1}
        darfSchreiben
        onBearbeiten={vi.fn()}
        onLoeschen={vi.fn()}
        onHeraufstufen={onHeraufstufen}
        onHeraufstufenAuftrag={vi.fn()}
      />,
    );
    // Beide Nachrichten haben ein Dropdown (Zu ETB/Auftrag/Bezug brauchen nur darfSchreiben),
    // aber „Löschen" nur die eigene (id 1, erstes Dropdown).
    const trigger = screen.getAllByRole('button', { name: AKTIONEN });
    expect(trigger).toHaveLength(2);
    await userEvent.click(trigger[0]);
    expect(screen.getByRole('menuitem', { name: 'Löschen' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Zu ETB' }));
    expect(onHeraufstufen).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));
  });

  it('„Zu Auftrag" löst Heraufstufungs-Callback aus', async () => {
    const onHeraufstufenAuftrag = vi.fn();
    renderMitProviders(
      <NachrichtenStrom
        nachrichten={[nachricht({ id: 5 })]}
        eigeneBenutzerId={1}
        darfSchreiben
        onBearbeiten={vi.fn()}
        onLoeschen={vi.fn()}
        onHeraufstufen={vi.fn()}
        onHeraufstufenAuftrag={onHeraufstufenAuftrag}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: AKTIONEN }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Zu Auftrag' }));
    expect(onHeraufstufenAuftrag).toHaveBeenCalledWith(expect.objectContaining({ id: 5 }));
  });

  // Spec `modul-freigabe` (LFH-904): ohne Freigabe des Zielmoduls steht der Eintrag gesperrt mit
  // Grund da (M16), statt zu verschwinden oder in ein 403 zu laufen.
  it('ohne ETB-Freigabe steht „Zu ETB" gesperrt mit Grund, „Zu Auftrag" bleibt bedienbar', async () => {
    const onHeraufstufen = vi.fn();
    const onHeraufstufenAuftrag = vi.fn();
    renderMitProviders(
      <NachrichtenStrom
        nachrichten={[nachricht({ id: 5 })]}
        eigeneBenutzerId={1}
        darfSchreiben
        etbGesperrt
        onBearbeiten={vi.fn()}
        onLoeschen={vi.fn()}
        onHeraufstufen={onHeraufstufen}
        onHeraufstufenAuftrag={onHeraufstufenAuftrag}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: AKTIONEN }));
    const menue = await offenesMenue();
    expect(within(menue).queryByRole('menuitem', { name: 'Zu ETB' })).toBeNull();
    const etb = within(menue).getByRole('menuitem', { name: 'Zu ETB (Keine Berechtigung)' });
    expect(etb).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(etb);
    expect(onHeraufstufen).not.toHaveBeenCalled();
    await userEvent.click(within(menue).getByRole('menuitem', { name: 'Zu Auftrag' }));
    expect(onHeraufstufenAuftrag).toHaveBeenCalledWith(expect.objectContaining({ id: 5 }));
  });

  it('ohne Auftrags-Freigabe steht „Zu Auftrag" gesperrt mit Grund', async () => {
    const onHeraufstufenAuftrag = vi.fn();
    renderMitProviders(
      <NachrichtenStrom
        nachrichten={[nachricht({ id: 5 })]}
        eigeneBenutzerId={1}
        darfSchreiben
        auftragGesperrt
        onBearbeiten={vi.fn()}
        onLoeschen={vi.fn()}
        onHeraufstufen={vi.fn()}
        onHeraufstufenAuftrag={onHeraufstufenAuftrag}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: AKTIONEN }));
    const menue = await offenesMenue();
    const auftrag = within(menue).getByRole('menuitem', {
      name: 'Zu Auftrag (Keine Berechtigung)',
    });
    expect(auftrag).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(auftrag);
    expect(onHeraufstufenAuftrag).not.toHaveBeenCalled();
    expect(within(menue).getByRole('menuitem', { name: 'Zu ETB' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('der Auslöser nennt Autor und Uhrzeit der Nachricht wie ihre Kopfzeile', () => {
    // Zwei Nachrichten, zwei unterscheidbare Namen: „Aktionen" allein wären n gleichnamige Knöpfe.
    renderMitProviders(
      <NachrichtenStrom
        nachrichten={[
          nachricht({ id: 1, autor_name: 'Meier', erstellt_at: '2026-06-10 12:02:00' }),
          nachricht({ id: 2, autor_name: 'Schulz', erstellt_at: '2026-06-10 12:05:00' }),
        ]}
        eigeneBenutzerId={1}
        darfSchreiben
        onBearbeiten={vi.fn()}
        onLoeschen={vi.fn()}
        onHeraufstufen={vi.fn()}
        onHeraufstufenAuftrag={vi.fn()}
      />,
    );
    const meier = `Aktionen zu Nachricht von Meier, ${zeitKurz('2026-06-10 12:02:00', DEFAULT_KONVENTIONEN)}`;
    const schulz = `Aktionen zu Nachricht von Schulz, ${zeitKurz('2026-06-10 12:05:00', DEFAULT_KONVENTIONEN)}`;
    expect(screen.getByRole('button', { name: meier })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: schulz })).toBeInTheDocument();
    // Dieselbe Uhrzeit steht sichtbar in der Kopfzeile.
    expect(
      screen.getByText(zeitKurz('2026-06-10 12:02:00', DEFAULT_KONVENTIONEN)),
    ).toBeInTheDocument();
  });

  it('„Löschen" fragt in einem Dialog nach; erst „Ja, löschen" löscht', async () => {
    const onLoeschen = vi.fn();
    renderMitProviders(
      <NachrichtenStrom
        nachrichten={[nachricht({ id: 5, autor_id: 1 })]}
        eigeneBenutzerId={1}
        darfSchreiben
        onBearbeiten={vi.fn()}
        onLoeschen={onLoeschen}
        onHeraufstufen={vi.fn()}
        onHeraufstufenAuftrag={vi.fn()}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: AKTIONEN }));
    const eintrag = within(await offenesMenue()).getByRole('menuitem', { name: 'Löschen' });
    expect(eintrag).toHaveClass('ant-dropdown-menu-item-danger');
    await userEvent.click(eintrag);
    // Die Rückfrage ist ein Dialog, keine Blase am Menüeintrag.
    const dialog = await screen.findByRole('dialog', { name: 'Nachricht wirklich löschen?' });
    expect(onLoeschen).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ja, löschen' }));
    expect(onLoeschen).toHaveBeenCalledTimes(1);
    expect(onLoeschen).toHaveBeenCalledWith(expect.objectContaining({ id: 5 }));
  });

  it('„Abbrechen" im Lösch-Dialog lässt die Nachricht stehen', async () => {
    const onLoeschen = vi.fn();
    renderMitProviders(
      <NachrichtenStrom
        nachrichten={[nachricht({ id: 5, autor_id: 1 })]}
        eigeneBenutzerId={1}
        darfSchreiben
        onBearbeiten={vi.fn()}
        onLoeschen={onLoeschen}
        onHeraufstufen={vi.fn()}
        onHeraufstufenAuftrag={vi.fn()}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: AKTIONEN }));
    await userEvent.click(within(await offenesMenue()).getByRole('menuitem', { name: 'Löschen' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nachricht wirklich löschen?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    expect(onLoeschen).not.toHaveBeenCalled();
  });

  it('wird die Nachricht gelöscht, während der Dialog offen ist, schließt er ohne zweites Löschen', async () => {
    // Live-Ereignis oder zweiter Tab: die Nachricht wird zum Grabstein. Ein Schnappschuss im
    // Dialog schickte sonst ein DELETE für eine schon gelöschte Nachricht.
    const onLoeschen = vi.fn();
    const props = {
      eigeneBenutzerId: 1,
      darfSchreiben: true,
      onBearbeiten: vi.fn(),
      onLoeschen,
      onHeraufstufen: vi.fn(),
      onHeraufstufenAuftrag: vi.fn(),
    };
    const { rerender } = renderMitProviders(
      <NachrichtenStrom nachrichten={[nachricht({ id: 5, autor_id: 1 })]} {...props} />,
    );
    await userEvent.click(screen.getByRole('button', { name: AKTIONEN }));
    await userEvent.click(within(await offenesMenue()).getByRole('menuitem', { name: 'Löschen' }));
    await screen.findByRole('dialog', { name: 'Nachricht wirklich löschen?' });
    rerender(
      <NachrichtenStrom
        nachrichten={[
          nachricht({ id: 5, autor_id: 1, inhalt: null, geloescht_at: '2026-06-10 10:05:00' }),
        ]}
        {...props}
      />,
    );
    // jsdom feuert kein `transitionend`: antd räumt den Knoten erst nach der Zoom-Animation ab.
    // Beobachtbar ist der Verlassen-Zustand (Muster `pages/MaterialPage.test.tsx`).
    await waitFor(() =>
      expect(screen.getByRole('dialog', { name: 'Nachricht wirklich löschen?' })).toHaveClass(
        'ant-zoom-leave',
      ),
    );
    expect(onLoeschen).not.toHaveBeenCalled();
  });

  it('zwei Nachrichten desselben Autors in derselben Minute bekommen verschiedene Namen', () => {
    renderMitProviders(
      <NachrichtenStrom
        nachrichten={[
          nachricht({ id: 1, autor_name: 'Meier', erstellt_at: '2026-06-10 12:02:05' }),
          nachricht({ id: 2, autor_name: 'Meier', erstellt_at: '2026-06-10 12:02:40' }),
          nachricht({ id: 3, autor_name: 'Schulz', erstellt_at: '2026-06-10 12:02:50' }),
        ]}
        eigeneBenutzerId={1}
        darfSchreiben
        onBearbeiten={vi.fn()}
        onLoeschen={vi.fn()}
        onHeraufstufen={vi.fn()}
        onHeraufstufenAuftrag={vi.fn()}
      />,
    );
    const zeit = zeitKurz('2026-06-10 12:02:05', DEFAULT_KONVENTIONEN);
    const namen = screen
      .getAllByRole('button', { name: AKTIONEN })
      .map((k) => k.getAttribute('aria-label'));
    expect(namen).toEqual([
      `Aktionen zu Nachricht von Meier, ${zeit} (1)`,
      `Aktionen zu Nachricht von Meier, ${zeit} (2)`,
      `Aktionen zu Nachricht von Schulz, ${zeit}`,
    ]);
  });

  it('zeigt den Sachbezug als Tag mit aufgelöstem Label', () => {
    renderMitProviders(
      <NachrichtenStrom
        nachrichten={[nachricht({ bezug_typ: 'schaden', bezug_id: 3 })]}
        eigeneBenutzerId={1}
        darfSchreiben
        bezugLabel={(typ, id) => `${typ} S-00${id}`}
        onBezugSetzen={vi.fn()}
        onBezugLoeschen={vi.fn()}
        onBearbeiten={vi.fn()}
        onLoeschen={vi.fn()}
        onHeraufstufen={vi.fn()}
        onHeraufstufenAuftrag={vi.fn()}
      />,
    );
    expect(screen.getByText('schaden S-003')).toBeInTheDocument();
  });

  it('zeigt keinen Bezug-Tag an gelöschten Nachrichten', () => {
    renderMitProviders(
      <NachrichtenStrom
        nachrichten={[
          nachricht({
            inhalt: null,
            geloescht_at: '2026-06-10 10:05:00',
            bezug_typ: 'schaden',
            bezug_id: 3,
          }),
        ]}
        eigeneBenutzerId={1}
        darfSchreiben
        bezugLabel={() => 'S-003-Label'}
        onBezugSetzen={vi.fn()}
        onBezugLoeschen={vi.fn()}
        onBearbeiten={vi.fn()}
        onLoeschen={vi.fn()}
        onHeraufstufen={vi.fn()}
        onHeraufstufenAuftrag={vi.fn()}
      />,
    );
    expect(screen.getByText('Nachricht gelöscht')).toBeInTheDocument();
    expect(screen.queryByText('S-003-Label')).not.toBeInTheDocument();
  });

  it('„Bezug" löst onBezugSetzen aus; Label wechselt zu „Bezug ändern" wenn gesetzt', async () => {
    const onBezugSetzen = vi.fn();
    const { rerender } = renderMitProviders(
      <NachrichtenStrom
        nachrichten={[nachricht({ id: 9 })]}
        eigeneBenutzerId={1}
        darfSchreiben
        bezugLabel={() => 'x'}
        onBezugSetzen={onBezugSetzen}
        onBezugLoeschen={vi.fn()}
        onBearbeiten={vi.fn()}
        onLoeschen={vi.fn()}
        onHeraufstufen={vi.fn()}
        onHeraufstufenAuftrag={vi.fn()}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: AKTIONEN }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Bezug' }));
    expect(onBezugSetzen).toHaveBeenCalledWith(expect.objectContaining({ id: 9 }));

    rerender(
      <NachrichtenStrom
        nachrichten={[nachricht({ id: 9, bezug_typ: 'meldung', bezug_id: 2 })]}
        eigeneBenutzerId={1}
        darfSchreiben
        bezugLabel={() => 'x'}
        onBezugSetzen={onBezugSetzen}
        onBezugLoeschen={vi.fn()}
        onBearbeiten={vi.fn()}
        onLoeschen={vi.fn()}
        onHeraufstufen={vi.fn()}
        onHeraufstufenAuftrag={vi.fn()}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: AKTIONEN }));
    expect(screen.getByRole('menuitem', { name: 'Bezug ändern' })).toBeInTheDocument();
  });

  it('öffnet bei Klick auf den Bezug-Tag ein Popover mit Kurzinfo', async () => {
    renderMitProviders(
      <NachrichtenStrom
        nachrichten={[nachricht({ bezug_typ: 'schaden', bezug_id: 3 })]}
        eigeneBenutzerId={1}
        darfSchreiben
        bezugLabel={() => 'S-003 · sachschaden'}
        bezugInfo={() => ({
          titel: 'S-003 · sachschaden',
          zeilen: ['Ausmaß: gering', 'Ort: B5 km12'],
        })}
        onBezugSetzen={vi.fn()}
        onBezugLoeschen={vi.fn()}
        onBearbeiten={vi.fn()}
        onLoeschen={vi.fn()}
        onHeraufstufen={vi.fn()}
        onHeraufstufenAuftrag={vi.fn()}
      />,
    );
    await userEvent.click(screen.getByText('S-003 · sachschaden'));
    expect(await screen.findByText('Ort: B5 km12')).toBeInTheDocument();
  });

  it('Bezug-Tag ist schließbar und löst onBezugLoeschen aus', async () => {
    const onBezugLoeschen = vi.fn();
    const { container } = renderMitProviders(
      <NachrichtenStrom
        nachrichten={[nachricht({ id: 4, bezug_typ: 'auftrag', bezug_id: 8 })]}
        eigeneBenutzerId={1}
        darfSchreiben
        bezugLabel={() => 'Auftrag-Label'}
        onBezugSetzen={vi.fn()}
        onBezugLoeschen={onBezugLoeschen}
        onBearbeiten={vi.fn()}
        onLoeschen={vi.fn()}
        onHeraufstufen={vi.fn()}
        onHeraufstufenAuftrag={vi.fn()}
      />,
    );
    // antd Tag-Close ist ein Icon ohne Accessible-Name → über die antd-Klasse greifen.
    const close = container.querySelector('button') as HTMLElement;
    expect(close).not.toBeNull();
    await userEvent.click(close);
    expect(onBezugLoeschen).toHaveBeenCalledWith(expect.objectContaining({ id: 4 }));
  });

  it('zeigt Anhänge als nativen Download-Anker mit Dateiname, href und Größe', () => {
    const anhang = {
      id: 42,
      einsatz_id: 7,
      dateiname: 'lage.pdf',
      mime: 'application/pdf',
      groesse: 2048,
      hochgeladen_von: 1,
      erstellt_at: '2026-06-10 10:00:00',
    };
    renderMitProviders(
      <NachrichtenStrom
        nachrichten={[nachricht({ anhaenge: [anhang] })]}
        eigeneBenutzerId={1}
        darfSchreiben
        onBearbeiten={vi.fn()}
        onLoeschen={vi.fn()}
        onHeraufstufen={vi.fn()}
        onHeraufstufenAuftrag={vi.fn()}
      />,
    );
    // Der Name trägt den Nachrichtenbezug: n Anhänge klingen sonst gleich (LFH-782).
    const link = screen.getByRole('link', {
      name: 'lage.pdf, 2,0 KB, Anhang der Nachricht von Max herunterladen',
    });
    expect(link).toHaveAttribute('href', '/api/incidents/7/attachments/42');
    // Nativer Download statt neuem Tab: `target="_blank"` läuft in der Desktop-Hülle ins Leere,
    // und ein Datei-Link ohne `download` ersetzte in WKWebView die Anwendung (LFH-720).
    expect(link).toHaveAttribute('download', 'lage.pdf');
    expect(link).not.toHaveAttribute('target');
    expect(within(link).getByText('lage.pdf')).toBeInTheDocument();
    expect(within(link).getByText(/2,0 KB/)).toBeInTheDocument();
  });

  describe('Original-Verweis (LFH-747)', () => {
    const foto = {
      id: 43,
      einsatz_id: 7,
      dateiname: 'lage.jpg',
      mime: 'image/jpeg',
      groesse: 2048,
      hochgeladen_von: 1,
      erstellt_at: '2026-06-10 10:00:00',
    };
    const pdf = { ...foto, id: 44, dateiname: 'lage.pdf', mime: 'application/pdf' };
    function rendere(darfOriginal?: boolean) {
      renderMitProviders(
        <NachrichtenStrom
          nachrichten={[nachricht({ anhaenge: [foto, pdf] })]}
          eigeneBenutzerId={1}
          darfSchreiben
          darfOriginal={darfOriginal}
          onBearbeiten={vi.fn()}
          onLoeschen={vi.fn()}
          onHeraufstufen={vi.fn()}
          onHeraufstufenAuftrag={vi.fn()}
        />,
      );
    }

    it('steht mit darfOriginal am Foto, nicht am PDF', () => {
      rendere(true);
      const original = screen.getByRole('link', {
        name: 'Original (mit Standort) herunterladen: lage.jpg, Anhang der Nachricht von Max',
      });
      expect(original).toHaveAttribute('href', '/api/incidents/7/attachments/43?fassung=original');
      expect(screen.getAllByText(ORIGINAL_TEXT)).toHaveLength(1);
    });

    it('fehlt ohne darfOriginal', () => {
      rendere();
      expect(screen.queryByText(ORIGINAL_TEXT)).toBeNull();
    });

    it('zeigt am Foto ein Vorschaubild, am PDF nicht (LFH-759)', () => {
      rendere();
      const knopf = screen.getByRole('button', {
        name: 'Vorschau: lage.jpg, Anhang der Nachricht von Max',
      });
      expect(knopf.querySelector('img')).toHaveAttribute(
        'src',
        '/api/incidents/7/attachments/43?fassung=vorschau',
      );
      expect(screen.queryByRole('button', { name: /^Vorschau: lage\.pdf/ })).toBeNull();
      expect(screen.getByRole('link', { name: /^lage\.pdf/ })).toHaveAttribute(
        'href',
        '/api/incidents/7/attachments/44',
      );
    });
  });
});

/**
 * „n neue Nachrichten"-Pille statt bedingungslosem Sprung.
 * Die Scroll-Metriken werden gestellt: jsdom liefert konstant 0, die Komponente hielte sich
 * sonst immer für „am Boden", und „am Boden keine Pille" wäre trivial grün. Tragend bleibt
 * `e2e/chat-neue-nachrichten.spec.ts`.
 */
describe('NachrichtenStrom — Pille „n neue Nachrichten"', () => {
  /** Setzt die drei Scroll-Metriken, die jsdom nicht rechnet. */
  function setzeMetriken(
    el: HTMLElement,
    werte: { scrollTop: number; clientHeight: number; scrollHeight: number },
  ) {
    for (const [name, wert] of Object.entries(werte)) {
      Object.defineProperty(el, name, { value: wert, configurable: true, writable: true });
    }
  }

  /** Rendert den Strom und liefert Container, Scroll-Spion und `rerender`. */
  function aufbau(nachrichten: ChatNachricht[], kopfImFenster = true) {
    const gemeinsam = {
      eigeneBenutzerId: 1,
      darfSchreiben: true,
      onBearbeiten: vi.fn(),
      onLoeschen: vi.fn(),
      onHeraufstufen: vi.fn(),
      onHeraufstufenAuftrag: vi.fn(),
    };
    const { rerender } = renderMitProviders(
      <NachrichtenStrom nachrichten={nachrichten} kopfImFenster={kopfImFenster} {...gemeinsam} />,
    );
    const strom = screen.getByTestId('nachrichten-strom');
    const scrollTo = vi.fn();
    // jsdom kennt `scrollTo` auf Elementen nicht — der Spion ist zugleich das Polyfill.
    (strom as unknown as { scrollTo: unknown }).scrollTo = scrollTo;
    return {
      strom,
      scrollTo,
      zeige: (neue: ChatNachricht[], eigeneSendungen = 0, kopf = true) =>
        rerender(
          <NachrichtenStrom
            nachrichten={neue}
            eigeneSendungen={eigeneSendungen}
            kopfImFenster={kopf}
            {...gemeinsam}
          />,
        ),
    };
  }

  const A = nachricht({ id: 10, inhalt: 'A' });
  const B = nachricht({ id: 11, inhalt: 'B' });
  const C = nachricht({ id: 12, inhalt: 'C' });

  it('steht der Lesende oben, erscheint die Pille und die Sicht bleibt stehen', async () => {
    const { strom, scrollTo, zeige } = aufbau([A]);
    setzeMetriken(strom, { scrollTop: 0, clientHeight: 400, scrollHeight: 2000 });
    fireEvent.scroll(strom);

    zeige([A, B]);
    expect(await screen.findByRole('button', { name: '1 neue Nachricht' })).toBeInTheDocument();
    expect(scrollTo).not.toHaveBeenCalled();

    // Der Zähler wächst mit jeder weiteren Nachricht, die seit dem Verlassen des
    // unteren Randes dazugekommen ist.
    zeige([A, B, C]);
    expect(await screen.findByRole('button', { name: '2 neue Nachrichten' })).toBeInTheDocument();
  });

  it('steht der Lesende unten, springt der Strom mit — ohne Pille', () => {
    const { strom, scrollTo, zeige } = aufbau([A]);
    setzeMetriken(strom, { scrollTop: 1600, clientHeight: 400, scrollHeight: 2000 });
    fireEvent.scroll(strom);

    zeige([A, B]);
    expect(scrollTo).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /neue Nachricht/ })).not.toBeInTheDocument();
  });

  it('knapp über dem Boden gilt noch als unten (Toleranz)', () => {
    const { strom, scrollTo, zeige } = aufbau([A]);
    // 10 px Restweg — weniger als eine Nachrichtenzeile, also innerhalb der Toleranz.
    setzeMetriken(strom, { scrollTop: 1590, clientHeight: 400, scrollHeight: 2000 });
    fireEvent.scroll(strom);

    zeige([A, B]);
    expect(scrollTo).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /neue Nachricht/ })).not.toBeInTheDocument();
  });

  it('Klick auf die Pille springt ans Ende und räumt den Zähler', async () => {
    const { strom, scrollTo, zeige } = aufbau([A]);
    setzeMetriken(strom, { scrollTop: 0, clientHeight: 400, scrollHeight: 2000 });
    fireEvent.scroll(strom);
    zeige([A, B]);

    await userEvent.click(await screen.findByRole('button', { name: '1 neue Nachricht' }));
    expect(scrollTo).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /neue Nachricht/ })).not.toBeInTheDocument();
  });

  it('zurück an den unteren Rand gescrollt räumt Pille UND Merker', async () => {
    const { strom, scrollTo, zeige } = aufbau([A]);
    setzeMetriken(strom, { scrollTop: 0, clientHeight: 400, scrollHeight: 2000 });
    fireEvent.scroll(strom);
    zeige([A, B]);
    expect(await screen.findByRole('button', { name: '1 neue Nachricht' })).toBeInTheDocument();

    setzeMetriken(strom, { scrollTop: 1600, clientHeight: 400, scrollHeight: 2000 });
    fireEvent.scroll(strom);
    expect(screen.queryByRole('button', { name: /neue Nachricht/ })).not.toBeInTheDocument();

    // Der MERKER muss mit zurück: ohne `amBodenRef.current = unten` im Scroll-Handler bliebe
    // keine Pille, aber der Strom spränge für den Rest der Sitzung nie wieder mit.
    zeige([A, B, C]);
    expect(scrollTo).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /neue Nachricht/ })).not.toBeInTheDocument();
  });

  it('die eigene Absendung holt die Sicht zurück — Pille weg, Sprung da', async () => {
    const { strom, scrollTo, zeige } = aufbau([A]);
    setzeMetriken(strom, { scrollTop: 0, clientHeight: 400, scrollHeight: 2000 });
    fireEvent.scroll(strom);
    zeige([A, B]);
    expect(await screen.findByRole('button', { name: '1 neue Nachricht' })).toBeInTheDocument();
    scrollTo.mockClear();

    // Absendung UND neue Nachricht in einer Runde — so trifft es im Betrieb ein.
    zeige([A, B, C], 1);
    expect(scrollTo).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /neue Nachricht/ })).not.toBeInTheDocument();
  });

  it('ohne Überlauf gibt es keine Lesestelle: Merker und Zähler werden zurückgestellt', async () => {
    const { strom, scrollTo, zeige } = aufbau([A]);
    setzeMetriken(strom, { scrollTop: 0, clientHeight: 400, scrollHeight: 2000 });
    fireEvent.scroll(strom);
    zeige([A, B]);
    expect(await screen.findByRole('button', { name: '1 neue Nachricht' })).toBeInTheDocument();

    // Das Fenster wird breiter, der Inhalt passt wieder: `scrollTop` bleibt 0, es feuert KEIN
    // Scroll-Ereignis. Ohne die Rückstellung im Effekt bliebe die Pille stehen.
    scrollTo.mockClear();
    setzeMetriken(strom, { scrollTop: 0, clientHeight: 2000, scrollHeight: 2000 });
    zeige([A, B, C]);
    expect(screen.queryByRole('button', { name: /neue Nachricht/ })).not.toBeInTheDocument();
    expect(scrollTo).toHaveBeenCalled();
  });

  /*
   * Seitenfenster ohne Kopf (LLH-1886, Entwurf D3): „Neuere laden“ fügt unten an, das ist Lesen,
   * kein Zufluss. Erst Neues nach dem Kopf zählt die Pille.
   */
  it('ohne Kopf im Fenster: Anbau unten springt nicht und zählt nicht', () => {
    const { strom, scrollTo, zeige } = aufbau([A], false);
    setzeMetriken(strom, { scrollTop: 1600, clientHeight: 400, scrollHeight: 2000 });
    fireEvent.scroll(strom);

    zeige([A, B], 0, false);
    expect(scrollTo).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /neue Nachricht/ })).not.toBeInTheDocument();
  });

  it('erreicht „Neuere laden“ den Kopf, bleibt die Lesestelle; erst danach zählt die Pille', async () => {
    const { strom, scrollTo, zeige } = aufbau([A], false);
    setzeMetriken(strom, { scrollTop: 0, clientHeight: 400, scrollHeight: 2000 });
    fireEvent.scroll(strom);

    zeige([A, B], 0, true);
    expect(scrollTo).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /neue Nachricht/ })).not.toBeInTheDocument();

    zeige([A, B, C], 0, true);
    expect(await screen.findByRole('button', { name: '1 neue Nachricht' })).toBeInTheDocument();
  });

  it('kommt der Kopf ohne neue Nachricht (leere Seite), läuft die nächste Nachricht mit', () => {
    const { strom, scrollTo, zeige } = aufbau([A], false);
    setzeMetriken(strom, { scrollTop: 1600, clientHeight: 400, scrollHeight: 2000 });
    fireEvent.scroll(strom);

    zeige([A], 0, true);
    zeige([A, B], 0, true);
    expect(scrollTo).toHaveBeenCalled();
  });

  it('eigene Absendung aus tiefem Fenster springt, sobald der Kopf da ist', () => {
    const { strom, scrollTo, zeige } = aufbau([A], false);
    setzeMetriken(strom, { scrollTop: 0, clientHeight: 400, scrollHeight: 2000 });
    fireEvent.scroll(strom);

    // Erst zählt die Absendung, dann ersetzt `zumKopf` das Fenster.
    zeige([A], 1, false);
    zeige([B, C], 1, true);
    expect(scrollTo).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /neue Nachricht/ })).not.toBeInTheDocument();
  });

  it('„Ältere laden" löst weder Sprung noch Pille aus (Gegenaussage aus C8)', () => {
    const { strom, scrollTo, zeige } = aufbau([B, C]);
    setzeMetriken(strom, { scrollTop: 0, clientHeight: 400, scrollHeight: 2000 });
    fireEvent.scroll(strom);

    // Anbau VORNE: die Länge steigt, die jüngste id bleibt dieselbe.
    zeige([A, B, C]);
    expect(scrollTo).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /neue Nachricht/ })).not.toBeInTheDocument();
  });
});

/** LFH-913 (Spec `zeiteingabe`): Kopfzeile, Tooltip und Auslösername in der Anzeigezone. */
describe('NachrichtenStrom — Zeiten in der Anzeigezone (LFH-913)', () => {
  mitProzessZone('UTC');

  it('eine Nachricht um 10:00 UTC trägt überall die Berliner Zeit', async () => {
    renderMitProviders(
      <AnzeigeKonventionenProvider konventionen={{ zeitzone: 'Europe/Berlin' }}>
        <NachrichtenStrom
          nachrichten={[
            nachricht({ erstellt_at: '2026-06-10 10:00:00', bearbeitet_at: '2026-06-10 10:30:00' }),
          ]}
          eigeneBenutzerId={2}
          darfSchreiben
          onBearbeiten={vi.fn()}
          onLoeschen={vi.fn()}
          onHeraufstufen={vi.fn()}
          onHeraufstufenAuftrag={vi.fn()}
        />
      </AnzeigeKonventionenProvider>,
    );
    expect(
      screen.getByRole('button', { name: 'Aktionen zu Nachricht von Max, 101200' }),
    ).toBeInTheDocument();
    await userEvent.hover(screen.getByText('101200'));
    expect(await screen.findByText('101200jun26')).toBeInTheDocument();
    await userEvent.hover(screen.getByText('bearbeitet'));
    expect(await screen.findByText('bearbeitet am 101230jun26')).toBeInTheDocument();
  });

  describe('Kontextmenü (LLH-1598, D4)', () => {
    const strom = (props: Partial<Parameters<typeof NachrichtenStrom>[0]> = {}) =>
      renderMitProviders(
        <NachrichtenStrom
          nachrichten={[
            nachricht({
              anhaenge: [
                { id: 5, dateiname: 'lage.pdf', groesse: 2048, mime: 'application/pdf' },
              ] as ChatNachricht['anhaenge'],
            }),
          ]}
          eigeneBenutzerId={1}
          darfSchreiben
          onBearbeiten={vi.fn()}
          onLoeschen={vi.fn()}
          onHeraufstufen={vi.fn()}
          onHeraufstufenAuftrag={vi.fn()}
          {...props}
        />,
      );

    it('Rechtsklick neben den Text zeigt dieselben Einträge wie das ⋮', async () => {
      strom();
      expect(
        fireEvent.contextMenu(screen.getByText('Max'), { clientX: 10, clientY: 10, button: 2 }),
      ).toBe(false);
      const menue = await offenesMenue();
      expect(menue).toHaveAttribute('aria-label', expect.stringMatching(AKTIONEN));
      // Dieselben Einträge wie das ⋮ der Nachricht, aus derselben Funktion.
      expect(
        within(menue)
          .getAllByRole('menuitem')
          .map((e) => e.textContent),
      ).toEqual(['Zu ETB', 'Zu Auftrag', 'Bearbeiten', 'Löschen']);
    });

    it('„Löschen“ aus dem Kontextmenü öffnet die bestehende Rückfrage', async () => {
      strom();
      fireEvent.contextMenu(screen.getByText('Hallo Stab'), { clientX: 1, clientY: 1, button: 2 });
      await userEvent.click(
        within(await offenesMenue()).getByRole('menuitem', { name: 'Löschen' }),
      );
      expect(await screen.findByText('Nachricht wirklich löschen?')).toBeInTheDocument();
    });

    it('auf dem Anhang bleibt das Browsermenü', () => {
      strom();
      const anhang = screen
        .getAllByRole('link')
        .find((a) => a.getAttribute('href')?.includes('/attachments/5'))!;
      expect(fireEvent.contextMenu(anhang, { button: 2 })).toBe(true);
    });

    it('auf dem Vorschaubild eines Bildanhangs bleibt das Browsermenü', () => {
      strom({
        nachrichten: [
          nachricht({
            anhaenge: [
              { id: 6, dateiname: 'pegel.jpg', groesse: 4096, mime: 'image/jpeg' },
            ] as ChatNachricht['anhaenge'],
          }),
        ],
      });
      const bild = document.querySelector('[data-lfh="anhang-vorschau"] img');
      expect(bild).not.toBeNull();
      expect(fireEvent.contextMenu(bild!, { button: 2 })).toBe(true);
    });

    it('eine gelöschte Nachricht öffnet kein eigenes Menü', () => {
      strom({ nachrichten: [nachricht({ geloescht_at: '2026-06-10 10:05:00' })] });
      expect(fireEvent.contextMenu(screen.getByText('Nachricht gelöscht'), { button: 2 })).toBe(
        true,
      );
    });
  });
});
