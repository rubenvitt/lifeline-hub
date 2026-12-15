import { useState } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { renderMitProviders } from '../test/utils';
import { server } from '../test/server';
import { einsatzFixture, freigabenFixture } from '../test/fixtures';
import {
  ERINNERUNG_ANLEGEN_EVENT,
  ErinnerungAnlegenProvider,
  erinnerungsTitel,
  useBezugAnmelden,
  useErinnerungAnlegen,
  type ErinnerungBezug,
} from './ErinnerungAnlegen';

// Katalog und Besetzung stehen fest, statt über das Netz zu kommen (LFH-549).
vi.mock('../fuehrung/useFunktionsVorschlaege', async () => ({
  useFunktionsVorschlaege: (await import('../test/fuehrungsfunktionen')).vorschlaegeFuer,
}));

const MELDUNG: ErinnerungBezug = {
  typ: 'meldung',
  id: 41,
  lfdNr: 12,
  text: 'Keller Hauptstraße 3 voll Wasser',
};

/** Eine Karte wie `KommKarte`: Fokusziel mit `data-meldung-id`, meldet ihren Bezug an. */
function Karte({ bezug }: { bezug: ErinnerungBezug }) {
  useBezugAnmelden(bezug);
  return (
    <div data-meldung-id={bezug.id}>
      <button type="button">Karte {bezug.lfdNr}</button>
    </div>
  );
}

function Ausloeser() {
  const oeffne = useErinnerungAnlegen();
  return oeffne ? (
    <button type="button" onClick={() => oeffne(MELDUNG)}>
      Von außen
    </button>
  ) : (
    <span>kein Weg</span>
  );
}

function zeige({
  einsatz = einsatzFixture(),
  freigaben = freigabenFixture(),
}: {
  einsatz?: ReturnType<typeof einsatzFixture>;
  freigaben?: ReturnType<typeof freigabenFixture>;
} = {}) {
  return renderMitProviders(
    <ErinnerungAnlegenProvider einsatzId={1} einsatz={einsatz} freigaben={freigaben}>
      <Karte bezug={MELDUNG} />
      <Ausloeser />
      <input aria-label="Notiz" />
    </ErinnerungAnlegenProvider>,
  );
}

function kuerzel(init: KeyboardEventInit = {}) {
  fireEvent.keyDown(document.activeElement ?? window, {
    key: 'E',
    ctrlKey: true,
    shiftKey: true,
    ...init,
  });
}

const dialog = () => screen.queryByText('Neue Erinnerung');

/** Zweite Anmeldung desselben Bezugs ohne eigene Karte, wie das Detail neben der Listenkarte. */
function NurAnmeldung({ bezug }: { bezug: ErinnerungBezug }) {
  useBezugAnmelden(bezug);
  return null;
}

function ZweiAnmeldungen() {
  const [detail, setDetail] = useState(true);
  return (
    <ErinnerungAnlegenProvider
      einsatzId={1}
      einsatz={einsatzFixture()}
      freigaben={freigabenFixture()}
    >
      <Karte bezug={MELDUNG} />
      {detail && <NurAnmeldung bezug={MELDUNG} />}
      <button type="button" onClick={() => setDetail(false)}>
        Detail schließen
      </button>
    </ErinnerungAnlegenProvider>
  );
}

describe('ErinnerungAnlegen', () => {
  let gesendet: Record<string, unknown>[];
  beforeEach(() => {
    gesendet = [];
    server.use(
      http.get('/api/incidents/:id/settings', () => HttpResponse.json({})),
      http.post('/api/incidents/1/reminders', async ({ request }) => {
        const daten = (await request.json()) as Record<string, unknown>;
        gesendet.push(daten);
        return HttpResponse.json({ id: 77, ...daten });
      }),
    );
  });

  it('kürzt den Titelvorschlag auf 80 Zeichen und hält ihn einzeilig', () => {
    expect(erinnerungsTitel(MELDUNG)).toBe('Meldung #12: Keller Hauptstraße 3 voll Wasser');
    const lang = erinnerungsTitel({ ...MELDUNG, text: `Zeile eins\n${'x'.repeat(120)}` });
    expect(lang).toHaveLength(78);
    expect(lang.startsWith('Meldung #12: Zeile eins x')).toBe(true);
    expect(lang.endsWith('…')).toBe(true);
    expect(erinnerungsTitel({ typ: 'auftrag', id: 3, lfdNr: null, text: '' })).toBe('Auftrag');
  });

  it('bietet ohne Schreibrecht keinen Weg an und überhört das Kürzel', async () => {
    zeige({ einsatz: einsatzFixture({ meine_rolle: 'beobachter' }) });
    expect(screen.getByText('kein Weg')).toBeInTheDocument();
    kuerzel();
    await act(() => Promise.resolve());
    expect(dialog()).toBeNull();
  });

  it('bietet keinen Weg an, wenn das Modul Erinnerungen nicht freigegeben ist', () => {
    zeige({ freigaben: freigabenFixture({ erinnerungen: { zugriff: false } }) });
    expect(screen.getByText('kein Weg')).toBeInTheDocument();
  });

  it('öffnet mit Strg+Shift+E auch aus einem Eingabefeld, ohne Bezug', async () => {
    zeige();
    screen.getByLabelText('Notiz').focus();
    kuerzel();
    expect(await screen.findByText('Neue Erinnerung')).toBeInTheDocument();
    expect(document.querySelector('[data-lfh="erinnerung-bezug"]')).toBeNull();
    expect(screen.getByLabelText('Titel')).toHaveValue('');
  });

  it('öffnet mit ⌘⇧E', async () => {
    zeige();
    kuerzel({ ctrlKey: false, metaKey: true });
    expect(await screen.findByText('Neue Erinnerung')).toBeInTheDocument();
  });

  it('überhört das Kürzel während einer Komposition und mit Alt', async () => {
    zeige();
    kuerzel({ isComposing: true });
    kuerzel({ altKey: true });
    await act(() => Promise.resolve());
    expect(dialog()).toBeNull();
  });

  it('nimmt die fokussierte Karte als Bezug und schlägt den Titel vor', async () => {
    zeige();
    screen.getByRole('button', { name: 'Karte 12' }).focus();
    kuerzel();
    await screen.findByText('Neue Erinnerung');
    expect(screen.getByText('› Meldung #12')).toBeInTheDocument();
    expect(screen.getByLabelText('Titel')).toHaveValue(
      'Meldung #12: Keller Hauptstraße 3 voll Wasser',
    );

    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toMatchObject({ bezug_typ: 'meldung', bezug_id: 41 });
    expect(await screen.findByText('Erinnerung angelegt')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Anzeigen' })).toBeInTheDocument();
  });

  it('legt nach „Bezug entfernen“ ohne Bezug an', async () => {
    zeige();
    await userEvent.click(screen.getByRole('button', { name: 'Von außen' }));
    await screen.findByText('Neue Erinnerung');
    await userEvent.click(screen.getByRole('button', { name: 'Bezug entfernen' }));
    expect(screen.queryByText('› Meldung #12')).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).not.toHaveProperty('bezug_typ');
    expect(gesendet[0]).not.toHaveProperty('bezug_id');
  });

  it('folgt dem Wunsch der Palette nur für den eigenen Einsatz, mit der zuletzt fokussierten Karte', async () => {
    zeige();
    window.dispatchEvent(new CustomEvent(ERINNERUNG_ANLEGEN_EVENT, { detail: { einsatzId: 2 } }));
    await act(() => Promise.resolve());
    expect(dialog()).toBeNull();

    screen.getByRole('button', { name: 'Karte 12' }).focus();
    // Die Palette nimmt den Fokus an sich, bevor sie den Wunsch schickt.
    screen.getByLabelText('Notiz').blur();
    act(() => {
      window.dispatchEvent(new CustomEvent(ERINNERUNG_ANLEGEN_EVENT, { detail: { einsatzId: 1 } }));
    });
    expect(await screen.findByText('Neue Erinnerung')).toBeInTheDocument();
    expect(screen.getByText('› Meldung #12')).toBeInTheDocument();
  });
  it('behält den Bezug, wenn eine zweite Anmeldung derselben Meldung verschwindet', async () => {
    renderMitProviders(<ZweiAnmeldungen />);
    fireEvent.click(screen.getByRole('button', { name: 'Detail schließen' }));
    screen.getByRole('button', { name: 'Karte 12' }).focus();
    kuerzel();
    await screen.findByText('Neue Erinnerung');
    expect(document.querySelector('[data-lfh="erinnerung-bezug"]')).not.toBeNull();
  });

  it('öffnet über einem anderen offenen Dialog keinen zweiten', async () => {
    renderMitProviders(
      <ErinnerungAnlegenProvider
        einsatzId={1}
        einsatz={einsatzFixture()}
        freigaben={freigabenFixture()}
      >
        <div role="dialog" aria-label="Meldung erfassen">
          <input aria-label="Inhalt" />
        </div>
      </ErinnerungAnlegenProvider>,
    );
    screen.getByLabelText('Inhalt').focus();
    kuerzel();
    await act(() => Promise.resolve());
    expect(dialog()).toBeNull();
  });
});
