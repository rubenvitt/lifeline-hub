import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Form, Input, type FormInstance } from 'antd';
import { renderMitProviders } from '../test/utils';
import { ladeModulFreigaben } from '../api/einsaetze';
import { freigabenFixture } from '../test/fixtures';
import AbschnittUebernahme from './AbschnittUebernahme';
import type { UebernahmeQuelle } from './uebernahmeQuelle';
import { EIGENE_LAGE_QUELLE } from './eigeneLageUebernahme';
import { standFeld, vorformuliertFeld } from './standFeld';
import { ApiError } from '../api/client';

vi.mock('../api/einsaetze', () => ({ ladeModulFreigaben: vi.fn() }));

const erzeuge = vi.fn<UebernahmeQuelle['erzeuge']>();
const vorformulieren = vi.fn<(facts: string) => Promise<string>>();
const geaendert = vi.fn();

/** Eine Quelle, die am Modul `etb` hängt — der Baustein kennt keine Fachlichkeit. */
const PROBE_QUELLE: UebernahmeQuelle = {
  knopf: 'Aus Probe übernehmen',
  unterzeile: 'Probedaten',
  ersetzenTitel: 'Probe ersetzen?',
  ersetzenText: 'Vorhandener Text wird ersetzt.',
  verfuegbar: (freigaben) =>
    freigaben.etb?.zugriff ? { frei: true } : { frei: false, grund: 'ETB nicht freigegeben' },
  erzeuge,
};

/** Das Formular der Probe, für den Stand der Übernahme (LLH-1357). */
let formular: FormInstance;

function Probe({
  start = '',
  stand,
  quelle = PROBE_QUELLE,
  mitModell = false,
}: {
  start?: string;
  stand?: string;
  quelle?: UebernahmeQuelle;
  mitModell?: boolean;
}) {
  const [form] = Form.useForm();
  formular = form;
  return (
    <Form form={form} initialValues={{ probe: start, uebernommen_at: { probe: stand } }}>
      <AbschnittUebernahme
        quelle={quelle}
        einsatzId={1}
        form={form}
        feld="probe"
        onGeaendert={geaendert}
        vorformulieren={mitModell ? vorformulieren : undefined}
      />
      <Form.Item name="probe" label="Probe">
        <Input.TextArea />
      </Form.Item>
    </Form>
  );
}

const feld = () => screen.getByLabelText('Probe') as HTMLTextAreaElement;

beforeEach(() => {
  geaendert.mockReset();
  erzeuge.mockReset();
  erzeuge.mockResolvedValue('# Übernommen');
  vorformulieren.mockReset();
  vorformulieren.mockResolvedValue('Vorformuliert aus Probe.');
  vi.mocked(ladeModulFreigaben).mockReset();
  vi.mocked(ladeModulFreigaben).mockResolvedValue(freigabenFixture());
});

afterEach(() => {
  vi.useRealTimers();
});

describe('AbschnittUebernahme (LFH-870)', () => {
  it('setzt mit dem Text den Stand der Übernahme, auch nach „Ersetzen“ (LLH-1357)', async () => {
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-10-21T10:30:00Z'));
    renderMitProviders(<Probe start="Eigener Text" stand="2026-10-20 08:00:00" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Aus Probe übernehmen' }));
    const dialog = await screen.findByRole('dialog', { name: 'Probe ersetzen?' });
    // Vor der Bestätigung bleibt der alte Stand.
    expect(formular.getFieldValue(standFeld('probe'))).toBe('2026-10-20 08:00:00');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ersetzen' }));
    await waitFor(() => expect(feld().value).toBe('# Übernommen'));
    expect(formular.getFieldValue(standFeld('probe'))).toMatch(/^2026-10-21 10:30:\d{2}$/);
  });

  it('„Abbrechen“ lässt auch den Stand der Übernahme stehen (LLH-1357)', async () => {
    renderMitProviders(<Probe start="Eigener Text" stand="2026-10-20 08:00:00" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Aus Probe übernehmen' }));
    await userEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Abbrechen' }),
    );
    expect(formular.getFieldValue(standFeld('probe'))).toBe('2026-10-20 08:00:00');
  });

  it('lädt erst beim Klick und füllt einen leeren Abschnitt ohne Rückfrage', async () => {
    renderMitProviders(<Probe />);
    const knopf = await screen.findByRole('button', { name: 'Aus Probe übernehmen' });
    expect(erzeuge).not.toHaveBeenCalled();
    expect(screen.getByText('Probedaten')).toBeInTheDocument();
    await userEvent.click(knopf);
    await waitFor(() => expect(feld().value).toBe('# Übernommen'));
    expect(erzeuge).toHaveBeenCalledWith(
      expect.objectContaining({ einsatzId: 1, freigaben: freigabenFixture() }),
    );
    expect(geaendert).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('ohne Unterzeile steht nur der Knopf (LFH-1078)', async () => {
    renderMitProviders(<Probe quelle={{ ...PROBE_QUELLE, unterzeile: undefined }} />);
    const knopf = await screen.findByRole('button', { name: 'Aus Probe übernehmen' });
    expect(knopf.parentElement?.textContent).toBe('Aus Probe übernehmen');
  });

  it('ersetzt einen gefüllten Abschnitt erst nach Rückfrage', async () => {
    renderMitProviders(<Probe start="Eigener Text" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Aus Probe übernehmen' }));
    const dialog = await screen.findByRole('dialog', { name: 'Probe ersetzen?' });
    expect(within(dialog).getByText('Vorhandener Text wird ersetzt.')).toBeInTheDocument();
    expect(feld().value).toBe('Eigener Text');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ersetzen' }));
    await waitFor(() => expect(feld().value).toBe('# Übernommen'));
    expect(geaendert).toHaveBeenCalledTimes(1);
  });

  it('lässt den Text bei „Abbrechen“ stehen', async () => {
    renderMitProviders(<Probe start="Eigener Text" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Aus Probe übernehmen' }));
    await userEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Abbrechen' }),
    );
    expect(feld().value).toBe('Eigener Text');
    expect(geaendert).not.toHaveBeenCalled();
  });

  it('zeigt bei gesperrter Quelle einen Hinweis mit Grund statt des Knopfes', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(freigabenFixture({ etb: { zugriff: false } }));
    renderMitProviders(<Probe />);
    expect(
      await screen.findByText('Aus Probe übernehmen nicht verfügbar: ETB nicht freigegeben'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Aus Probe übernehmen' })).toBeNull();
  });

  it('sagt es, wenn die Freigaben nicht ermittelbar sind', async () => {
    vi.mocked(ladeModulFreigaben).mockRejectedValue(new Error('Netz weg'));
    renderMitProviders(<Probe />);
    expect(
      await screen.findByText(
        'Aus Probe übernehmen nicht verfügbar: Freigaben nicht ermittelbar',
        {},
        { timeout: 5000 },
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Aus Probe übernehmen' })).toBeNull();
  });

  it('zeigt weder Knopf noch Hinweis, solange die Freigaben laden', async () => {
    vi.mocked(ladeModulFreigaben).mockReturnValue(new Promise(() => {}));
    renderMitProviders(<Probe />);
    await screen.findByLabelText('Probe');
    expect(screen.queryByRole('button', { name: 'Aus Probe übernehmen' })).toBeNull();
    expect(screen.queryByText(/nicht verfügbar/)).toBeNull();
  });

  it('erklärt im Abschnitt „Eigene Lage“, welche Freigaben fehlen, wenn kein Teil frei ist', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ einsatzabschnitte: { zugriff: false } }),
    );
    renderMitProviders(<Probe quelle={EIGENE_LAGE_QUELLE} />);
    expect(
      await screen.findByText(
        'Aus Kräfteübersicht und Führungsorganisation übernehmen nicht verfügbar: ' +
          'Kräfteübersicht nicht freigegeben (Abschnitte), ' +
          'Führungsorganisation nicht freigegeben (Abschnitte)',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('Vorformulieren (LLH-2308)', () => {
  it('ohne Sprachmodell steht kein Knopf', async () => {
    renderMitProviders(<Probe />);
    await screen.findByRole('button', { name: 'Aus Probe übernehmen' });
    expect(screen.queryByRole('button', { name: 'Vorformulieren' })).toBeNull();
  });

  it('schickt das Faktenblatt der Quelle und setzt Text und beide Stände', async () => {
    renderMitProviders(<Probe mitModell />);
    await userEvent.click(await screen.findByRole('button', { name: 'Vorformulieren' }));
    await waitFor(() => expect(feld().value).toBe('Vorformuliert aus Probe.'));
    expect(vorformulieren).toHaveBeenCalledWith('# Übernommen');
    expect(formular.getFieldValue(standFeld('probe'))).toMatch(/^\d{4}-\d\d-\d\d /);
    expect(formular.getFieldValue(vorformuliertFeld('probe'))).toMatch(/^\d{4}-\d\d-\d\d /);
    expect(geaendert).toHaveBeenCalledTimes(1);
  });

  it('ersetzt einen gefüllten Abschnitt erst nach Rückfrage', async () => {
    renderMitProviders(<Probe mitModell start="Eigener Text" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Vorformulieren' }));
    const dialog = await screen.findByRole('dialog', { name: 'Probe ersetzen?' });
    expect(feld().value).toBe('Eigener Text');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    expect(feld().value).toBe('Eigener Text');
    expect(formular.getFieldValue(vorformuliertFeld('probe'))).toBeUndefined();
  });

  it('ein Fehler des Modells lässt den Text stehen und nennt den Grund', async () => {
    vorformulieren.mockRejectedValue(
      new ApiError(502, 'zeitueberschreitung', { vomAnwendungsserver: true }),
    );
    renderMitProviders(<Probe mitModell start="Eigener Text" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Vorformulieren' }));
    expect(
      await screen.findByText('Vorformulieren gescheitert: Keine Antwort in 20 s'),
    ).toBeInTheDocument();
    expect(feld().value).toBe('Eigener Text');
    expect(geaendert).not.toHaveBeenCalled();
  });
});

describe('Vorformulieren läuft (LLH-2308)', () => {
  it('sperrt die Übernahme, solange das Modell rechnet', async () => {
    vorformulieren.mockReturnValue(new Promise(() => {}));
    renderMitProviders(<Probe mitModell />);
    await userEvent.click(await screen.findByRole('button', { name: 'Vorformulieren' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Aus Probe übernehmen' })).toBeDisabled(),
    );
  });
});
