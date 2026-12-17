import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Button, Input, InputNumber } from 'antd';
import { useRef, useState } from 'react';
import { Link, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import { renderMitProviders } from '../../test/utils';
import { OffeneBearbeitungProvider } from '../offeneBearbeitung';
import BearbeitbaresPaneel, {
  bearbeitetePatch,
  type BearbeitbaresFeld,
  type BearbeitbaresPaneelProps,
} from './BearbeitbaresPaneel';
import { FELD_GRENZE } from './Feld';
import { UNGEWOEHNLICH_SPERRE_MS, setzeUngewoehnlichSperre } from '../ungewoehnlich';

/**
 * Baustein „Bearbeiten in der Ansicht“ (LLH-1139, `frontend/AGENTS.md`, „Bearbeiten in der
 * Ansicht“; Spec `formularseiten`, „Eine offene Bearbeitung je Ansicht“).
 *
 * Mutationsproben (von Hand, je rot gesehen, dann zurückgedreht):
 * - Patch aus allen Feldern statt nur den geänderten: rot in „schickt nur geänderte Felder“.
 * - Basis aus dem aktuellen `datensatz` statt aus der Sitzung: rot in „Basis bleibt eingefroren“.
 * - 409 wie jeder Fehler behandelt: rot in „Konflikt fragt nach“.
 * - `melde('offen')` beim Öffnen entfernt: rot in „zweites Paneel gesperrt, mit Grund“.
 * - Escape-Zweig entfernt: rot in „Escape bricht ab“.
 * - Fokusrückgabe entfernt: rot in „Umschalten“ (Fokus zurück auf „Bearbeiten“).
 */

interface Funk {
  rufname: string;
  kanal: number | null;
}

const FUNK: Funk = { rufname: 'Florian 1', kanal: 41 };

function funkFelder(w: Funk): BearbeitbaresFeld<Funk>[] {
  return [
    {
      name: 'rufname',
      label: 'Rufname',
      anzeige: w.rufname,
      eingabe: <Input />,
      regeln: [{ required: true, whitespace: true, message: 'Bitte einen Rufnamen angeben' }],
    },
    {
      name: 'kanal',
      label: 'Kanal',
      anzeige: w.kanal ?? '—',
      eingabe: <InputNumber />,
      mono: true,
      breite: 'kurz',
    },
  ];
}

type FunkProps = Partial<BearbeitbaresPaneelProps<Funk>>;

function FunkPaneel(props: FunkProps) {
  const werte = props.werte ?? FUNK;
  return (
    <BearbeitbaresPaneel<Funk>
      titel="Funk"
      datensatz={{ geaendert_at: '2026-10-22T10:00:00' }}
      werte={werte}
      felder={funkFelder(werte)}
      onSpeichern={async () => undefined}
      darfSchreiben
      {...props}
    />
  );
}

function TelefonPaneel() {
  return (
    <BearbeitbaresPaneel<{ nummer: string }>
      titel="Telefon"
      datensatz={{ geaendert_at: '2026-10-22T10:00:00' }}
      werte={{ nummer: '0511 1' }}
      felder={[{ name: 'nummer', label: 'Nummer', anzeige: '0511 1', eingabe: <Input /> }]}
      onSpeichern={async () => undefined}
      darfSchreiben
    />
  );
}

function rendern(ui: React.ReactElement) {
  return renderMitProviders(ui, { datenRouter: true });
}

describe('BearbeitbaresPaneel · Umschalten', () => {
  it('zeigt die Werte, schaltet nur dieses Paneel auf Eingaben und zurück, Fokus hin und zurück', async () => {
    const user = userEvent.setup();
    rendern(<FunkPaneel />);
    const paneel = screen.getByRole('region', { name: 'Funk' });
    expect(within(paneel).getByText('Florian 1')).toBeInTheDocument();
    expect(within(paneel).queryByRole('textbox')).toBeNull();

    const bearbeiten = within(paneel).getByRole('button', { name: 'Funk bearbeiten' });
    await user.click(bearbeiten);
    const rufname = await screen.findByRole('textbox', { name: /^Rufname/ });
    expect(rufname).toHaveValue('Florian 1');
    expect(screen.getByRole('spinbutton', { name: /^Kanal/ })).toHaveValue('41');
    // Die Etiketten bleiben die Begriffe des Rasters.
    expect(screen.getByText('Rufname').closest('dt')).not.toBeNull();
    await waitFor(() => expect(rufname).toHaveFocus());
    expect(screen.queryByRole('button', { name: 'Funk bearbeiten' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(screen.queryByRole('textbox', { name: /^Rufname/ })).toBeNull();
    expect(screen.getByText('Florian 1')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Funk bearbeiten' })).toHaveFocus(),
    );
  });

  it('reicht die Breitenstufe eines Felds an seine Eingabezelle durch (LLH-2000)', async () => {
    const user = userEvent.setup();
    rendern(<FunkPaneel />);
    await user.click(screen.getByRole('button', { name: 'Funk bearbeiten' }));
    const zelle = (await screen.findByRole('spinbutton', { name: /^Kanal/ })).closest(
      '.ant-form-item',
    ) as HTMLElement;
    expect(zelle.style.getPropertyValue(FELD_GRENZE)).toBe('120px');
  });

  it('Abbrechen verwirft die Eingabe: beim nächsten Öffnen steht wieder der gespeicherte Wert', async () => {
    const user = userEvent.setup();
    rendern(<FunkPaneel />);
    await user.click(screen.getByRole('button', { name: 'Funk bearbeiten' }));
    const rufname = await screen.findByRole('textbox', { name: /^Rufname/ });
    await user.clear(rufname);
    await user.type(rufname, 'Florian 9');
    await user.click(screen.getByRole('button', { name: 'Abbrechen' }));
    await user.click(screen.getByRole('button', { name: 'Funk bearbeiten' }));
    expect(await screen.findByRole('textbox', { name: /^Rufname/ })).toHaveValue('Florian 1');
  });
});

describe('BearbeitbaresPaneel · Zusatzhandlungen im Kopf (LLH-1920)', () => {
  it('stehen im Lesezustand vor „Bearbeiten“, fehlen während der Bearbeitung', async () => {
    const user = userEvent.setup();
    rendern(<FunkPaneel zusatz={<Button>Auf Karte verorten</Button>} />);
    const paneel = screen.getByRole('region', { name: 'Funk' });
    const verorten = within(paneel).getByRole('button', { name: 'Auf Karte verorten' });
    const bearbeiten = within(paneel).getByRole('button', { name: 'Funk bearbeiten' });
    expect(
      verorten.compareDocumentPosition(bearbeiten) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    await user.click(bearbeiten);
    await screen.findByRole('textbox', { name: /^Rufname/ });
    expect(screen.queryByRole('button', { name: 'Auf Karte verorten' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(screen.getByRole('button', { name: 'Auf Karte verorten' })).toBeInTheDocument();
  });

  it('auch ohne „Bearbeiten“ (ohne Schreibrecht, ohne Grund) bleibt der Zusatz stehen', () => {
    rendern(<FunkPaneel darfSchreiben={false} zusatz={<Button>Drucken</Button>} />);
    expect(screen.getByRole('button', { name: 'Drucken' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Funk bearbeiten' })).toBeNull();
  });
});

describe('BearbeitbaresPaneel · Speichern', () => {
  it('schickt nur geänderte Felder mit der Basis der Sitzung und schließt', async () => {
    const user = userEvent.setup();
    const onSpeichern = vi.fn(async () => undefined);
    rendern(<FunkPaneel onSpeichern={onSpeichern} />);
    await user.click(screen.getByRole('button', { name: 'Funk bearbeiten' }));
    const kanal = await screen.findByRole('spinbutton', { name: /^Kanal/ });
    await user.clear(kanal);
    await user.type(kanal, '42');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    expect(onSpeichern).toHaveBeenCalledWith({ kanal: 42 }, '2026-10-22T10:00:00');
    await waitFor(() => expect(screen.queryByRole('spinbutton')).toBeNull());
  });

  it('Speichern ist ohne Änderung gesperrt und nennt „Keine Änderungen“ (LLH-1829)', async () => {
    const user = userEvent.setup();
    rendern(<FunkPaneel />);
    await user.click(screen.getByRole('button', { name: 'Funk bearbeiten' }));
    expect(await screen.findByRole('button', { name: 'Speichern' })).toBeDisabled();
    expect(screen.getByText('Keine Änderungen')).toBeVisible();
    await user.type(screen.getByRole('textbox', { name: /^Rufname/ }), 'x');
    expect(await screen.findByText('1 Änderung')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Speichern' })).toBeEnabled();
  });

  it('ein geändertes Feld trägt den Punkt (LLH-1829)', async () => {
    const user = userEvent.setup();
    rendern(<FunkPaneel />);
    await user.click(screen.getByRole('button', { name: 'Funk bearbeiten' }));
    await user.type(await screen.findByRole('textbox', { name: /^Rufname/ }), 'x');
    expect(await screen.findByRole('textbox', { name: /^Rufname\s*\(geändert\)$/ })).toHaveValue(
      'Florian 1x',
    );
    expect(screen.getByRole('spinbutton', { name: /^Kanal/ })).toBeInTheDocument();
  });

  it('Enter ohne Änderung schließt das Paneel, ohne Aufruf (LLH-1829)', async () => {
    const user = userEvent.setup();
    const onSpeichern = vi.fn(async () => undefined);
    rendern(<FunkPaneel onSpeichern={onSpeichern} />);
    await user.click(screen.getByRole('button', { name: 'Funk bearbeiten' }));
    const rufname = await screen.findByRole('textbox', { name: /^Rufname/ });
    await waitFor(() => expect(rufname).toHaveFocus());
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
    expect(onSpeichern).not.toHaveBeenCalled();
  });

  it('nach gescheitertem Speichern bleiben Punkt und „1 Änderung“ (LLH-1829)', async () => {
    const user = userEvent.setup();
    const onSpeichern = vi.fn(async () => {
      throw new ApiError(422, 'Kanal unbekannt');
    });
    rendern(<FunkPaneel onSpeichern={onSpeichern} />);
    await user.click(screen.getByRole('button', { name: 'Funk bearbeiten' }));
    const kanal = await screen.findByRole('spinbutton', { name: /^Kanal/ });
    await user.clear(kanal);
    await user.type(kanal, '99');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Kanal unbekannt')).toBeVisible();
    expect(screen.getByText('1 Änderung')).toBeVisible();
    expect(screen.getByRole('spinbutton', { name: /^Kanal\s*\(geändert\)$/ })).toBeInTheDocument();
  });

  it('Basis bleibt eingefroren, auch wenn der Datensatz im Hintergrund neuer wird', async () => {
    const user = userEvent.setup();
    const onSpeichern = vi.fn(async () => undefined);
    const { rerender } = rendern(<FunkPaneel onSpeichern={onSpeichern} />);
    await user.click(screen.getByRole('button', { name: 'Funk bearbeiten' }));
    const rufname = await screen.findByRole('textbox', { name: /^Rufname/ });
    rerender(
      <FunkPaneel
        onSpeichern={onSpeichern}
        datensatz={{ geaendert_at: '2026-10-22T10:05:00' }}
        werte={{ rufname: 'Florian 2', kanal: 41 }}
      />,
    );
    // Die Eingabe bleibt die der Sitzung, kein Nachziehen unter der Hand.
    expect(rufname).toHaveValue('Florian 1');
    await user.clear(rufname);
    await user.type(rufname, 'Florian 3');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(onSpeichern).toHaveBeenCalledWith({ rufname: 'Florian 3' }, '2026-10-22T10:00:00'),
    );
  });

  it('zeigt den Prüffehler sichtbar unter der Zelle und sendet nicht', async () => {
    const user = userEvent.setup();
    const onSpeichern = vi.fn(async () => undefined);
    rendern(<FunkPaneel onSpeichern={onSpeichern} />);
    await user.click(screen.getByRole('button', { name: 'Funk bearbeiten' }));
    await user.clear(await screen.findByRole('textbox', { name: /^Rufname/ }));
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    const meldung = await screen.findByText('Bitte einen Rufnamen angeben');
    // antd blendet die Meldung über eine Einblend-Animation ein (Höhe und Deckkraft 0 im ersten
    // Bild); unter Last kommt `findByText` davor an. Sichtbar heißt: nach der Animation.
    await waitFor(() => expect(meldung).toBeVisible());
    expect(meldung.closest('[data-lfh="datenfeld"]')).toBe(
      screen.getByText('Rufname').closest('[data-lfh="datenfeld"]'),
    );
    expect(screen.getByRole('textbox', { name: /^Rufname/ })).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    expect(onSpeichern).not.toHaveBeenCalled();
  });

  it('eine Ablehnung steht am Paneel, die Eingabe bleibt offen', async () => {
    const user = userEvent.setup();
    const onSpeichern = vi.fn(async () => {
      throw new ApiError(422, 'Kanal unbekannt');
    });
    rendern(<FunkPaneel onSpeichern={onSpeichern} />);
    await user.click(screen.getByRole('button', { name: 'Funk bearbeiten' }));
    const kanal = await screen.findByRole('spinbutton', { name: /^Kanal/ });
    await user.clear(kanal);
    await user.type(kanal, '99');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Kanal unbekannt')).toBeVisible();
    expect(screen.getByRole('spinbutton', { name: /^Kanal/ })).toHaveValue('99');
  });
});

describe('BearbeitbaresPaneel · Konflikt', () => {
  it('Konflikt fragt nach: „Meine Änderung übernehmen“ sendet ohne Basis', async () => {
    const user = userEvent.setup();
    const onSpeichern = vi
      .fn<(patch: Partial<Funk>, basis: string | undefined) => Promise<unknown>>()
      .mockRejectedValueOnce(new ApiError(409, 'geändert'))
      .mockResolvedValueOnce(undefined);
    rendern(<FunkPaneel onSpeichern={onSpeichern} />);
    await user.click(screen.getByRole('button', { name: 'Funk bearbeiten' }));
    const kanal = await screen.findByRole('spinbutton', { name: /^Kanal/ });
    await user.clear(kanal);
    await user.type(kanal, '43');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    const dialog = await screen.findByRole('dialog', { name: 'Zwischenzeitlich geändert' });
    await user.click(within(dialog).getByRole('button', { name: 'Meine Änderung übernehmen' }));
    await waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(2));
    expect(onSpeichern).toHaveBeenLastCalledWith({ kanal: 43 }, undefined);
    await waitFor(() => expect(screen.queryByRole('spinbutton')).toBeNull());
  });

  it('mit `isSperrkonflikt`: ein anderer 409 steht als Grund am Paneel, keine Rückfrage (LLH-1920)', async () => {
    const user = userEvent.setup();
    rendern(
      <FunkPaneel
        isSperrkonflikt={(e) => e instanceof ApiError && e.grund === 'veraltet'}
        onSpeichern={async () => {
          throw new ApiError(409, 'Rufname schon vergeben');
        }}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Funk bearbeiten' }));
    const kanal = await screen.findByRole('spinbutton', { name: /^Kanal/ });
    await user.clear(kanal);
    await user.type(kanal, '43');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Rufname schon vergeben')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Zwischenzeitlich geändert' })).toBeNull();
    expect(screen.getByRole('spinbutton', { name: /^Kanal/ })).toHaveValue('43');
  });

  it('mit `isSperrkonflikt`: der Sperrkonflikt fragt weiter nach', async () => {
    const user = userEvent.setup();
    rendern(
      <FunkPaneel
        isSperrkonflikt={(e) => e instanceof ApiError && e.grund === 'veraltet'}
        onSpeichern={async () => {
          throw new ApiError(409, 'geändert', { grund: 'veraltet' });
        }}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Funk bearbeiten' }));
    const kanal = await screen.findByRole('spinbutton', { name: /^Kanal/ });
    await user.clear(kanal);
    await user.type(kanal, '43');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(
      await screen.findByRole('dialog', { name: 'Zwischenzeitlich geändert' }),
    ).toBeInTheDocument();
  });

  it('„Verwerfen und neu laden“ schließt und lädt neu', async () => {
    const user = userEvent.setup();
    const onNeuLaden = vi.fn();
    rendern(
      <FunkPaneel
        onSpeichern={async () => {
          throw new ApiError(409, 'geändert');
        }}
        onNeuLaden={onNeuLaden}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Funk bearbeiten' }));
    const kanal = await screen.findByRole('spinbutton', { name: /^Kanal/ });
    await user.clear(kanal);
    await user.type(kanal, '43');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    const dialog = await screen.findByRole('dialog', { name: 'Zwischenzeitlich geändert' });
    await user.click(within(dialog).getByRole('button', { name: 'Verwerfen und neu laden' }));
    expect(onNeuLaden).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('spinbutton')).toBeNull());
  });
});

describe('BearbeitbaresPaneel · eine offene Bearbeitung je Seite', () => {
  it('zweites Paneel gesperrt, mit Grund; nach dem Abbrechen wieder frei', async () => {
    const user = userEvent.setup();
    rendern(
      <OffeneBearbeitungProvider>
        <FunkPaneel />
        <TelefonPaneel />
      </OffeneBearbeitungProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'Funk bearbeiten' }));
    const telefon = screen.getByRole('button', { name: 'Telefon bearbeiten' });
    expect(telefon).toBeDisabled();
    expect(telefon).toHaveAccessibleDescription('Erst „Funk“ speichern oder abbrechen');
    expect(screen.getByText('Erst „Funk“ speichern oder abbrechen')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(screen.getByRole('button', { name: 'Telefon bearbeiten' })).toBeEnabled();
    expect(screen.queryByText('Erst „Funk“ speichern oder abbrechen')).toBeNull();
  });

  it('ohne Schreibrecht gesperrt mit Grund; ohne Grund kein Knopf', () => {
    const { unmount } = rendern(<FunkPaneel darfSchreiben={false} grund="Einsatz abgeschlossen" />);
    const knopf = screen.getByRole('button', { name: 'Funk bearbeiten' });
    expect(knopf).toBeDisabled();
    expect(knopf).toHaveAccessibleDescription('Einsatz abgeschlossen');
    unmount();
    rendern(<FunkPaneel darfSchreiben={false} />);
    expect(screen.queryByRole('button', { name: 'Funk bearbeiten' })).toBeNull();
  });
});

describe('BearbeitbaresPaneel · Verlassen-Schutz', () => {
  function Seite() {
    return (
      <Routes>
        <Route
          path="/"
          element={
            <>
              <FunkPaneel />
              <Link to="/anderswo">Anderswo</Link>
            </>
          }
        />
        <Route path="/anderswo" element={<div>ANDERSWO</div>} />
      </Routes>
    );
  }

  it('fragt mit geänderter Eingabe, auch ohne Merker der Seite', async () => {
    const user = userEvent.setup();
    rendern(<Seite />);
    await user.click(screen.getByRole('button', { name: 'Funk bearbeiten' }));
    await user.type(await screen.findByRole('textbox', { name: /^Rufname/ }), 'x');
    await user.click(screen.getByRole('link', { name: 'Anderswo' }));
    await screen.findByRole('dialog', { name: 'Ungespeicherte Änderungen' });
    await user.click(screen.getByRole('button', { name: 'Bleiben' }));
    expect(screen.getByRole('textbox', { name: /^Rufname/ })).toHaveValue('Florian 1x');
  });

  it('offen ohne Änderung fragt nicht', async () => {
    const user = userEvent.setup();
    rendern(<Seite />);
    await user.click(screen.getByRole('button', { name: 'Funk bearbeiten' }));
    await screen.findByRole('textbox', { name: /^Rufname/ });
    await user.click(screen.getByRole('link', { name: 'Anderswo' }));
    expect(await screen.findByText('ANDERSWO')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('nach dem Speichern frei', async () => {
    const user = userEvent.setup();
    rendern(<Seite />);
    await user.click(screen.getByRole('button', { name: 'Funk bearbeiten' }));
    await user.type(await screen.findByRole('textbox', { name: /^Rufname/ }), 'x');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await screen.findByRole('button', { name: 'Funk bearbeiten' });
    await user.click(screen.getByRole('link', { name: 'Anderswo' }));
    expect(await screen.findByText('ANDERSWO')).toBeInTheDocument();
  });
});

describe('BearbeitbaresPaneel · Tastaturweg', () => {
  it('Enter speichert', async () => {
    const user = userEvent.setup();
    const onSpeichern = vi.fn(async () => undefined);
    rendern(<FunkPaneel onSpeichern={onSpeichern} />);
    await user.click(screen.getByRole('button', { name: 'Funk bearbeiten' }));
    const rufname = await screen.findByRole('textbox', { name: /^Rufname/ });
    await user.type(rufname, 'x{Enter}');
    await waitFor(() =>
      expect(onSpeichern).toHaveBeenCalledWith({ rufname: 'Florian 1x' }, '2026-10-22T10:00:00'),
    );
  });

  it('Escape bricht ab und sendet nichts', async () => {
    const user = userEvent.setup();
    const onSpeichern = vi.fn(async () => undefined);
    rendern(<FunkPaneel onSpeichern={onSpeichern} />);
    await user.click(screen.getByRole('button', { name: 'Funk bearbeiten' }));
    const rufname = await screen.findByRole('textbox', { name: /^Rufname/ });
    await user.type(rufname, 'x');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('textbox', { name: /^Rufname/ })).toBeNull();
    expect(onSpeichern).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Funk bearbeiten' })).toHaveFocus(),
    );
  });
});

describe('BearbeitbaresPaneel · Modus „ansicht“', () => {
  function Ansicht({ onSpeichern }: { onSpeichern: (p: Partial<Funk>) => Promise<unknown> }) {
    const [offen, setOffen] = useState(false);
    const knopf = useRef<HTMLButtonElement>(null);
    return (
      <>
        {!offen && (
          <>
            <p>Lesefassung Florian 1</p>
            <Button ref={knopf} onClick={() => setOffen(true)}>
              Ändern
            </Button>
          </>
        )}
        <FunkPaneel
          modus="ansicht"
          offen={offen}
          onOffenAenderung={setOffen}
          ausloeserRef={knopf}
          onSpeichern={onSpeichern}
        />
      </>
    );
  }

  it('der Aufrufer öffnet, die Leiste klebt unten, Speichern schließt und gibt den Fokus zurück', async () => {
    const user = userEvent.setup();
    const onSpeichern = vi.fn(async () => undefined);
    rendern(<Ansicht onSpeichern={onSpeichern} />);
    expect(screen.queryByRole('region', { name: 'Funk' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Ändern' }));
    const rufname = await screen.findByRole('textbox', { name: /^Rufname/ });
    await waitFor(() => expect(rufname).toHaveFocus());
    const leiste = screen.getByRole('button', { name: 'Speichern' }).closest('[data-lfh]')!;
    expect(leiste).toHaveAttribute('data-lfh', 'speicherleiste');
    await user.type(rufname, 'x');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(onSpeichern).toHaveBeenCalledWith({ rufname: 'Florian 1x' }, '2026-10-22T10:00:00'),
    );
    expect(await screen.findByText('Lesefassung Florian 1')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Ändern' })).toHaveFocus());
  });
});

describe('bearbeitetePatch', () => {
  it('nimmt nur geänderte Schlüssel, Werte gleich nach Inhalt', () => {
    expect(
      bearbeitetePatch({ a: 1, b: 'x', c: { d: 1 } }, { a: 1, b: 'y', c: { d: 1 } }, [
        'a',
        'b',
        'c',
      ]),
    ).toEqual({ b: 'y' });
    expect(bearbeitetePatch({ a: 1 }, { a: 1 }, ['a'])).toEqual({});
  });
});

describe('BearbeitbaresPaneel · Ungewöhnliches (LLH-2425)', () => {
  const felderMitPruefung = (w: Funk): BearbeitbaresFeld<Funk>[] =>
    funkFelder(w).map((f) =>
      f.name === 'kanal'
        ? {
            ...f,
            ungewoehnlich: (wert) =>
              typeof wert === 'number' && wert > 100 ? `Kanal ${wert} ist ungewöhnlich hoch` : null,
          }
        : f,
    );
  const hinweis = () => document.querySelector('[data-ungewoehnlich]');

  it('der erste Druck fragt am Feld nach, der zweite sendet', async () => {
    const user = userEvent.setup();
    const onSpeichern = vi.fn(async () => undefined);
    rendern(<FunkPaneel felder={felderMitPruefung(FUNK)} onSpeichern={onSpeichern} />);
    await user.click(screen.getByRole('button', { name: 'Funk bearbeiten' }));
    const kanal = await screen.findByRole('spinbutton', { name: /^Kanal/ });
    expect(hinweis()).toBeNull();
    await user.clear(kanal);
    await user.type(kanal, '500');
    await waitFor(() => expect(hinweis()).toHaveTextContent('Kanal 500 ist ungewöhnlich hoch'));
    expect(kanal.closest('[data-lfh="datenfeld"]')).toContainElement(hinweis() as HTMLElement);

    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    const trotzdem = await screen.findByRole('button', { name: 'Trotzdem speichern' });
    expect(onSpeichern).not.toHaveBeenCalled();
    await waitFor(() => expect(kanal).toHaveFocus());
    expect(trotzdem.getAttribute('aria-describedby')).toContain((hinweis() as HTMLElement).id);

    await user.click(trotzdem);
    await waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    expect(onSpeichern).toHaveBeenCalledWith({ kanal: 500 }, '2026-10-22T10:00:00');
  });

  it('ein Doppelklick auf „Speichern“ sendet nicht; ein Druck nach der Sperrzeit schon (LLH-2475)', async () => {
    setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
    const user = userEvent.setup();
    const onSpeichern = vi.fn(async () => undefined);
    rendern(<FunkPaneel felder={felderMitPruefung(FUNK)} onSpeichern={onSpeichern} />);
    await user.click(screen.getByRole('button', { name: 'Funk bearbeiten' }));
    const kanal = await screen.findByRole('spinbutton', { name: /^Kanal/ });
    await user.clear(kanal);
    await user.type(kanal, '500');
    await user.dblClick(screen.getByRole('button', { name: 'Speichern' }));
    const trotzdem = await screen.findByRole('button', { name: 'Trotzdem speichern' });
    expect(trotzdem).toBeEnabled();
    expect(onSpeichern).not.toHaveBeenCalled();

    await new Promise((r) => setTimeout(r, UNGEWOEHNLICH_SPERRE_MS));
    await user.click(trotzdem);
    await waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
  });

  it('eine gehaltene Enter-Taste sendet nicht, auch nach der Sperrzeit (LLH-2475)', async () => {
    setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
    const user = userEvent.setup();
    const onSpeichern = vi.fn(async () => undefined);
    rendern(<FunkPaneel felder={felderMitPruefung(FUNK)} onSpeichern={onSpeichern} />);
    await user.click(screen.getByRole('button', { name: 'Funk bearbeiten' }));
    const kanal = await screen.findByRole('spinbutton', { name: /^Kanal/ });
    await user.clear(kanal);
    await user.type(kanal, '500');
    // Gehalten über die Sperrzeit hinaus: ein Druck, dann Wiederholungen (`repeat`) im Abstand
    // einer halben Sperrzeit, zuletzt losgelassen.
    const halten = userEvent.setup({ delay: UNGEWOEHNLICH_SPERRE_MS / 2 });
    await halten.keyboard('{Enter>5/}');
    await screen.findByRole('button', { name: 'Trotzdem speichern' });
    expect(onSpeichern).not.toHaveBeenCalled();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
  });

  it('ein schon gespeicherter ungewöhnlicher Wert fragt nicht, wenn nur ein anderes Feld sich ändert', async () => {
    const user = userEvent.setup();
    const onSpeichern = vi.fn(async () => undefined);
    const werte: Funk = { rufname: 'Florian 1', kanal: 500 };
    rendern(
      <FunkPaneel werte={werte} felder={felderMitPruefung(werte)} onSpeichern={onSpeichern} />,
    );
    await user.click(screen.getByRole('button', { name: 'Funk bearbeiten' }));
    await user.type(await screen.findByRole('textbox', { name: /^Rufname/ }), 'x');
    expect(hinweis()).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    expect(onSpeichern).toHaveBeenCalledWith({ rufname: 'Florian 1x' }, '2026-10-22T10:00:00');
  });

  it('ein gespeicherter ungewöhnlicher Wert, auf einen anderen ungewöhnlichen geändert, fragt', async () => {
    const user = userEvent.setup();
    const onSpeichern = vi.fn(async () => undefined);
    const werte: Funk = { rufname: 'Florian 1', kanal: 500 };
    rendern(
      <FunkPaneel werte={werte} felder={felderMitPruefung(werte)} onSpeichern={onSpeichern} />,
    );
    await user.click(screen.getByRole('button', { name: 'Funk bearbeiten' }));
    const kanal = await screen.findByRole('spinbutton', { name: /^Kanal/ });
    await user.clear(kanal);
    await user.type(kanal, '600');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByRole('button', { name: 'Trotzdem speichern' })).toBeInTheDocument();
    expect(onSpeichern).not.toHaveBeenCalled();
  });

  it('Wert und Druck im selben Zug: der Fokus geht trotzdem aufs Feld', async () => {
    const user = userEvent.setup();
    const onSpeichern = vi.fn(async () => undefined);
    rendern(<FunkPaneel felder={felderMitPruefung(FUNK)} onSpeichern={onSpeichern} />);
    await user.click(screen.getByRole('button', { name: 'Funk bearbeiten' }));
    const kanal = await screen.findByRole('spinbutton', { name: /^Kanal/ });
    // Erst ein anderes Feld ändern: ohne Änderung ist „Speichern“ gesperrt.
    await user.type(screen.getByRole('textbox', { name: /^Rufname/ }), 'x');
    const speichern = screen.getByRole('button', { name: 'Speichern' });
    await waitFor(() => expect(speichern).toBeEnabled());
    // Wie eine Eingabe, die ihren Wert erst im Zug des Drucks meldet: der Render dazwischen fehlt.
    act(() => {
      speichern.focus();
      fireEvent.change(kanal, { target: { value: '500' } });
      fireEvent.click(speichern);
    });
    await screen.findByRole('button', { name: 'Trotzdem speichern' });
    expect(onSpeichern).not.toHaveBeenCalled();
    await waitFor(() => expect(kanal).toHaveFocus());
  });

  it('„Meine Änderung übernehmen“ nach dem Sperrkonflikt fragt nicht erneut', async () => {
    const user = userEvent.setup();
    const onSpeichern = vi
      .fn<(patch: Partial<Funk>, basis: string | undefined) => Promise<unknown>>()
      .mockRejectedValueOnce(new ApiError(409, 'geändert'))
      .mockResolvedValueOnce(undefined);
    rendern(<FunkPaneel felder={felderMitPruefung(FUNK)} onSpeichern={onSpeichern} />);
    await user.click(screen.getByRole('button', { name: 'Funk bearbeiten' }));
    const kanal = await screen.findByRole('spinbutton', { name: /^Kanal/ });
    await user.clear(kanal);
    await user.type(kanal, '500');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await user.click(await screen.findByRole('button', { name: 'Trotzdem speichern' }));
    const dialog = await screen.findByRole('dialog', { name: 'Zwischenzeitlich geändert' });
    await user.click(within(dialog).getByRole('button', { name: 'Meine Änderung übernehmen' }));
    await waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(2));
    expect(onSpeichern).toHaveBeenLastCalledWith({ kanal: 500 }, undefined);
  });

  it('von außen geschlossen: die Bestätigung geht mit, derselbe Wert fragt beim nächsten Öffnen wieder', async () => {
    const user = userEvent.setup();
    const onSpeichern = vi.fn(async () => undefined);
    function Gesteuert() {
      const [offen, setOffen] = useState(false);
      return (
        <>
          <Button onClick={() => setOffen(true)}>Ändern</Button>
          {/* Schließt am Paneel vorbei, wie eine Seite, die die Bearbeitung selbst beendet. */}
          <Button onClick={() => setOffen(false)}>Von außen schließen</Button>
          <FunkPaneel
            modus="ansicht"
            offen={offen}
            onOffenAenderung={setOffen}
            felder={felderMitPruefung(FUNK)}
            onSpeichern={onSpeichern}
          />
        </>
      );
    }
    rendern(<Gesteuert />);
    for (let lauf = 0; lauf < 2; lauf += 1) {
      await user.click(screen.getByRole('button', { name: 'Ändern' }));
      const kanal = await screen.findByRole('spinbutton', { name: /^Kanal/ });
      await user.clear(kanal);
      await user.type(kanal, '500');
      await user.click(screen.getByRole('button', { name: 'Speichern' }));
      await screen.findByRole('button', { name: 'Trotzdem speichern' });
      expect(onSpeichern).not.toHaveBeenCalled();
      await user.click(screen.getByRole('button', { name: 'Von außen schließen' }));
      await waitFor(() => expect(screen.queryByRole('spinbutton')).toBeNull());
    }
  });

  it('Abbrechen verwirft die Bestätigung: derselbe Wert fragt beim nächsten Öffnen wieder', async () => {
    const user = userEvent.setup();
    const onSpeichern = vi.fn(async () => undefined);
    rendern(<FunkPaneel felder={felderMitPruefung(FUNK)} onSpeichern={onSpeichern} />);
    for (let lauf = 0; lauf < 2; lauf += 1) {
      await user.click(screen.getByRole('button', { name: 'Funk bearbeiten' }));
      const kanal = await screen.findByRole('spinbutton', { name: /^Kanal/ });
      await user.clear(kanal);
      await user.type(kanal, '500');
      await user.click(screen.getByRole('button', { name: 'Speichern' }));
      await screen.findByRole('button', { name: 'Trotzdem speichern' });
      expect(onSpeichern).not.toHaveBeenCalled();
      await user.click(screen.getByRole('button', { name: 'Abbrechen' }));
    }
  });
});
