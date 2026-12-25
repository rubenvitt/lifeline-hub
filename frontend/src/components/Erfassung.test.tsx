import { Form, Input, theme, type FormInstance } from 'antd';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRef, useRef, type ReactElement, type ReactNode, type Ref } from 'react';
import {
  ErfassungsFormular,
  ErfassungsModal,
  SERIEN_KUERZEL_KLASSE,
  seitenfussKante,
  kopfBoden,
  serienKuerzel,
  titelzeilenHoehe,
  type ErfassungsFormularSteuerung,
  type Nebenaktion,
  type Speicherung,
} from './Erfassung';
import { CommandPaletteProvider } from '../command-palette/CommandPaletteProvider';
import { renderMitProviders as renderMitBasisProviders } from '../test/utils';
import { setzeViewportBreite } from '../test/viewport';
import type { Dayjs } from 'dayjs';
import { ZeitpunktEingabe } from '../anzeige/ZeitpunktEingabe';
import { alsBackendZeit } from '../anzeige/zeitEingabe';
import { antdThema } from '../theme/tokens';
import { beendeHuelle, type IosNachricht, starteIosHuelle } from '../test/huelle';

function renderMitProviders(
  ui: ReactElement,
  options?: Parameters<typeof renderMitBasisProviders>[1],
) {
  const ergebnis = renderMitBasisProviders(
    <CommandPaletteProvider>{ui}</CommandPaletteProvider>,
    options,
  );
  const basisRerender = ergebnis.rerender;
  return {
    ...ergebnis,
    rerender: (naechstesUi: ReactElement) =>
      basisRerender(<CommandPaletteProvider>{naechstesUi}</CommandPaletteProvider>),
  };
}

interface Werte {
  ort: string;
  melder: string;
  notiz: string;
}

/** Geänderte Eingaben gehen erst nach der Rückfrage verloren (LLH-1755): „Verwerfen“ bestätigen. */
async function verwerfenBestaetigen() {
  await userEvent.click(await screen.findByRole('button', { name: 'Verwerfen' }));
}

/**
 * Zwei Textfelder plus eine Textarea am Ende, weil genau sie NICHT an der Formularübermittlung
 * teilnimmt. „Letztes Eingabefeld" meint deshalb `Melder`.
 */
function Harness(props: {
  onErfassen: (w: Werte) => Promise<unknown>;
  onFertig?: () => void;
  onAbbrechen?: () => void;
  serie?: boolean;
  uebernahme?: (keyof Werte)[];
  steuerungRef?: Ref<ErfassungsFormularSteuerung>;
  onErfasst?: (werte: Werte) => void | Promise<void>;
  zusammenfassung?: ReactNode;
  fussKlebt?: 'dialog' | 'seite';
  ohneErfassenKnopf?: boolean;
  vorAbsenden?: (werte: Werte) => boolean;
  nebenaktionen?: Nebenaktion[];
}) {
  const [form] = Form.useForm<Werte>();
  return (
    <ErfassungsFormular<Werte>
      form={form}
      vorAbsenden={props.vorAbsenden}
      nebenaktionen={props.nebenaktionen}
      ohneErfassenKnopf={props.ohneErfassenKnopf}
      fussKlebt={props.fussKlebt}
      onErfassen={props.onErfassen}
      onFertig={props.onFertig ?? (() => {})}
      onAbbrechen={props.onAbbrechen}
      serie={props.serie}
      uebernahme={props.uebernahme}
      steuerungRef={props.steuerungRef}
      onErfasst={props.onErfasst}
      zusammenfassung={props.zusammenfassung}
    >
      <Form.Item label="Ort" name="ort">
        <Input />
      </Form.Item>
      <Form.Item label="Melder" name="melder">
        <Input />
      </Form.Item>
      <Form.Item label="Notiz" name="notiz">
        <Input.TextArea rows={2} />
      </Form.Item>
    </ErfassungsFormular>
  );
}

/** Wie {@link Harness}, aber mit einem Pflichtfeld — für die Prüfungs-Fälle. */
function PflichtHarness(props: {
  onErfassen: (w: Werte) => Promise<unknown>;
  onFertig: () => void;
  vorAbsenden?: (werte: Werte) => boolean;
}) {
  const [form] = Form.useForm<Werte>();
  return (
    <ErfassungsFormular<Werte>
      form={form}
      vorAbsenden={props.vorAbsenden}
      onErfassen={props.onErfassen}
      onFertig={props.onFertig}
      serie
    >
      <Form.Item label="Ort" name="ort" rules={[{ required: true, message: 'Ort ist Pflicht' }]}>
        <Input />
      </Form.Item>
    </ErfassungsFormular>
  );
}

describe('ErfassungsFormular — Fokus', () => {
  it('setzt den Fokus beim Öffnen auf das erste Feld', async () => {
    renderMitProviders(<Harness onErfassen={vi.fn().mockResolvedValue(undefined)} />);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Ort')));
  });
});

/** Zwei Kandidaten VOR dem Ziel: ein ausgeblendetes Eingabefeld (wie rc-uploads Datei-Input) und
 *  ein sichtbares Textfeld; dahinter ein Knopf mit ausdrücklichem Fokusziel. */
function FokuszielHarness(props: { markiert: boolean; serie?: boolean }) {
  const [form] = Form.useForm<{ ort: string }>();
  return (
    <ErfassungsFormular<{ ort: string }>
      form={form}
      onErfassen={vi.fn().mockResolvedValue(undefined)}
      onFertig={() => {}}
      serie={props.serie}
    >
      <input aria-label="Versteckt" style={{ display: 'none' }} />
      <Form.Item label="Ort" name="ort">
        <Input />
      </Form.Item>
      <button type="button" data-erfassung-fokus={props.markiert ? '' : undefined}>
        Datei wählen
      </button>
    </ErfassungsFormular>
  );
}

describe('ErfassungsFormular — Fokusziel (Code-Review C2 zu LFH-21)', () => {
  /** jsdom rechnet kein Layout: `getClientRects` ist überall leer. Für die Sichtbarkeitsfrage
   *  wird es so gestellt, dass nur `display: none` keine Box hat — wie im Browser. */
  function mitBoxen() {
    return vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (
      this: HTMLElement,
    ) {
      const liste = this.style.display === 'none' ? [] : [new DOMRect(0, 0, 10, 10)];
      return Object.assign(liste, {
        item: (i: number) => liste[i] ?? null,
      }) as unknown as DOMRectList;
    });
  }

  it('bevorzugt ein ausdrückliches Fokusziel `[data-erfassung-fokus]` beim Öffnen', async () => {
    renderMitProviders(<FokuszielHarness markiert />);
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Datei wählen' })),
    );
  });

  it('kehrt nach „Speichern und nächste“ auf das ausdrückliche Fokusziel zurück', async () => {
    renderMitProviders(<FokuszielHarness markiert serie />);
    const knopf = screen.getByRole('button', { name: 'Datei wählen' });
    await waitFor(() => expect(document.activeElement).toBe(knopf));
    await userEvent.click(screen.getByRole('button', { name: 'Speichern und nächste' }));
    await waitFor(() => expect(screen.getByText('Erfasst: 1')).toBeInTheDocument());
    await waitFor(() => expect(document.activeElement).toBe(knopf));
  });

  it('überspringt ohne Fokusziel ein nicht gerendertes Feld (display: none)', async () => {
    const spion = mitBoxen();
    renderMitProviders(<FokuszielHarness markiert={false} />);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Ort')));
    spion.mockRestore();
  });
});

describe('ErfassungsFormular — Enter sendet ab', () => {
  it('Enter im letzten Eingabefeld schickt das Formular ab', async () => {
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    renderMitProviders(<Harness onErfassen={onErfassen} />);
    const nutzer = userEvent.setup();

    await nutzer.type(screen.getByLabelText('Ort'), 'Brücke');
    await nutzer.type(screen.getByLabelText('Melder'), 'Löschzug 1{Enter}');

    await waitFor(() => expect(onErfassen).toHaveBeenCalledTimes(1));
    expect(onErfassen.mock.calls[0][0]).toMatchObject({ ort: 'Brücke', melder: 'Löschzug 1' });
  });

  it('Enter in der Textarea sendet NICHT ab, sondern bricht um', async () => {
    // Beleg für Zusicherung 1: die eingebaute Übermittlung übergeht mehrzeilige Felder, sonst
    // wäre ein Notizfeld unbenutzbar.
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    renderMitProviders(<Harness onErfassen={onErfassen} />);
    const nutzer = userEvent.setup();

    // Erst den Mount-Fokus abwarten, dann tippen — sonst spränge der Cursor mitten im Wortlaut ins
    // erste Feld.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Ort')));
    await nutzer.type(screen.getByLabelText('Notiz'), 'Zeile 1{Enter}Zeile 2');

    expect(onErfassen).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Notiz')).toHaveValue('Zeile 1\nZeile 2');
  });
});

describe('ErfassungsFormular — Serienmodus', () => {
  it('„Speichern und nächste" hält offen, leert die Felder, zählt und fokussiert zurück', async () => {
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    const onFertig = vi.fn();
    renderMitProviders(<Harness onErfassen={onErfassen} onFertig={onFertig} serie />);
    const nutzer = userEvent.setup();

    await nutzer.type(screen.getByLabelText('Ort'), 'Sammelstelle');
    await nutzer.click(screen.getByRole('button', { name: 'Speichern und nächste' }));

    await waitFor(() => expect(onErfassen).toHaveBeenCalledTimes(1));
    expect(onFertig).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByLabelText('Ort')).toHaveValue(''));
    expect(screen.getByText('Erfasst: 1')).toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Ort')));
  });

  it('der Primär-Knopf meldet stattdessen fertig', async () => {
    const onFertig = vi.fn();
    renderMitProviders(
      <Harness onErfassen={vi.fn().mockResolvedValue(undefined)} onFertig={onFertig} serie />,
    );
    const nutzer = userEvent.setup();

    await nutzer.type(screen.getByLabelText('Ort'), 'Brücke');
    await nutzer.click(screen.getByRole('button', { name: 'Erfassen' }));

    await waitFor(() => expect(onFertig).toHaveBeenCalledTimes(1));
  });

  it('eine gescheiterte Prüfung färbt das nächste reguläre Absenden nicht zum Serienlauf', async () => {
    // Die Serien-Marke wird im Klick gesetzt und nur in `onFinish` verbraucht. Scheitert die
    // Prüfung, läuft `onFinish` nie; ohne `onFinishFailed` bliebe die Marke stehen, der nächste
    // „Erfassen"-Klick meldete kein `onFertig`, und ein zweiter Druck legte doppelt an. Diese Folge
    // prüft der letzte Aufruf mit.
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    const onFertig = vi.fn();
    renderMitProviders(<PflichtHarness onErfassen={onErfassen} onFertig={onFertig} />);
    const nutzer = userEvent.setup();

    // Leeres Pflichtfeld: die Prüfung scheitert, gespeichert wird nichts.
    await nutzer.click(screen.getByRole('button', { name: 'Speichern und nächste' }));
    await waitFor(() => expect(screen.getByText('Ort ist Pflicht')).toBeInTheDocument());
    expect(onErfassen).not.toHaveBeenCalled();

    await nutzer.type(screen.getByLabelText('Ort'), 'Brücke');
    await nutzer.click(screen.getByRole('button', { name: 'Erfassen' }));

    await waitFor(() => expect(onErfassen).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(onFertig).toHaveBeenCalledTimes(1));
  });

  it('ohne Serienmodus gibt es „Speichern und nächste" gar nicht', () => {
    renderMitProviders(<Harness onErfassen={vi.fn().mockResolvedValue(undefined)} />);
    expect(screen.queryByRole('button', { name: 'Speichern und nächste' })).not.toBeInTheDocument();
  });
});

describe('ErfassungsFormular — Zähler nur für Angenommenes (LLH-1758)', () => {
  const vorgemerkt = { zustand: 'vorgemerkt', client_id: 'c-1', grund: 'serverfehler' };
  const gesendet = { zustand: 'gesendet', daten: { id: 1 } };

  async function speichere(nutzer: ReturnType<typeof userEvent.setup>, ort: string) {
    await nutzer.type(screen.getByLabelText('Ort'), ort);
    await nutzer.click(screen.getByRole('button', { name: 'Speichern und nächste' }));
    await waitFor(() => expect(screen.getByLabelText('Ort')).toHaveValue(''));
  }

  it('zählt Vorgemerktes als „nicht gesendet“, nie als erfasst', async () => {
    const onErfassen = vi
      .fn()
      .mockResolvedValueOnce(vorgemerkt)
      .mockResolvedValueOnce(vorgemerkt)
      .mockResolvedValueOnce(gesendet);
    renderMitProviders(<Harness onErfassen={onErfassen} serie />);
    const nutzer = userEvent.setup();

    await speichere(nutzer, 'A');
    expect(screen.getByText('nicht gesendet: 1')).toBeInTheDocument();
    expect(screen.queryByText(/Erfasst:/)).not.toBeInTheDocument();

    await speichere(nutzer, 'B');
    await speichere(nutzer, 'C');
    expect(screen.getByText('Erfasst: 1')).toBeInTheDocument();
    expect(screen.getByText('nicht gesendet: 2')).toBeInTheDocument();
  });

  it('eine Antwort ohne Vormerk-Zustand zählt als erfasst', async () => {
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    renderMitProviders(<Harness onErfassen={onErfassen} serie />);
    await speichere(userEvent.setup(), 'A');
    expect(screen.getByText('Erfasst: 1')).toBeInTheDocument();
    expect(screen.queryByText(/nicht gesendet/)).not.toBeInTheDocument();
  });
});

describe('ErfassungsFormular — Wertübernahme', () => {
  it('steht beim Öffnen auf AUS', () => {
    renderMitProviders(
      <Harness onErfassen={vi.fn().mockResolvedValue(undefined)} serie uebernahme={['ort']} />,
    );
    expect(screen.getByRole('checkbox', { name: 'Werte behalten' })).not.toBeChecked();
  });

  it('behält die Übernahmefelder über ein Serien-Speichern hinweg, sobald er AN ist', async () => {
    renderMitProviders(
      <Harness onErfassen={vi.fn().mockResolvedValue(undefined)} serie uebernahme={['ort']} />,
    );
    const nutzer = userEvent.setup();

    await nutzer.click(screen.getByRole('checkbox', { name: 'Werte behalten' }));
    await nutzer.type(screen.getByLabelText('Ort'), 'Sammelstelle');
    await nutzer.type(screen.getByLabelText('Melder'), 'RTW 1');
    await nutzer.click(screen.getByRole('button', { name: 'Speichern und nächste' }));

    await waitFor(() => expect(screen.getByLabelText('Melder')).toHaveValue(''));
    expect(screen.getByLabelText('Ort')).toHaveValue('Sammelstelle');
  });

  it('leert ohne Zutun auch das Übernahmefeld — der Schalter ist die Ausnahme, nicht die Regel', async () => {
    renderMitProviders(
      <Harness onErfassen={vi.fn().mockResolvedValue(undefined)} serie uebernahme={['ort']} />,
    );
    const nutzer = userEvent.setup();

    await nutzer.type(screen.getByLabelText('Ort'), 'Sammelstelle');
    await nutzer.click(screen.getByRole('button', { name: 'Speichern und nächste' }));

    await waitFor(() => expect(screen.getByLabelText('Ort')).toHaveValue(''));
  });

  it('zeigt „Werte behalten" nur, wenn es Übernahmefelder gibt', () => {
    renderMitProviders(<Harness onErfassen={vi.fn().mockResolvedValue(undefined)} serie />);
    expect(screen.queryByRole('checkbox', { name: 'Werte behalten' })).not.toBeInTheDocument();
  });
});

describe('ErfassungsFormular — ohne Primärknopf (LLH-2174)', () => {
  it('zeigt keinen Primärknopf, und Strg/⌘ + S sendet nicht', async () => {
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    renderMitProviders(<Harness onErfassen={onErfassen} onAbbrechen={vi.fn()} ohneErfassenKnopf />);

    expect(screen.queryByRole('button', { name: 'Erfassen' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Abbrechen' })).toBeInTheDocument();
    const ort = screen.getByLabelText('Ort');
    await waitFor(() => expect(document.activeElement).toBe(ort));
    fireEvent(
      ort,
      new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true }),
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(onErfassen).not.toHaveBeenCalled();
  });
});

describe('ErfassungsFormular — Tastenkürzel für den Serienlauf', () => {
  it('Strg/⌘ + S löst den normalen Submit aus', async () => {
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    const onFertig = vi.fn();
    renderMitProviders(<Harness onErfassen={onErfassen} onFertig={onFertig} serie />);

    const ort = screen.getByLabelText('Ort');
    await waitFor(() => expect(document.activeElement).toBe(ort));
    await userEvent.type(ort, 'Sammelstelle');
    const ereignis = new KeyboardEvent('keydown', {
      key: 's',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    fireEvent(ort, ereignis);

    expect(ereignis.defaultPrevented).toBe(true);
    await waitFor(() => expect(onErfassen).toHaveBeenCalledTimes(1));
    expect(onFertig).toHaveBeenCalledTimes(1);
  });

  it('Strg/⌘ + Enter speichert und hält offen', async () => {
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    const onFertig = vi.fn();
    renderMitProviders(<Harness onErfassen={onErfassen} onFertig={onFertig} serie />);
    const nutzer = userEvent.setup();

    await nutzer.type(screen.getByLabelText('Ort'), 'Sammelstelle');
    await nutzer.keyboard('{Control>}{Enter}{/Control}');

    await waitFor(() => expect(onErfassen).toHaveBeenCalledTimes(1));
    // Der Serienlauf schließt NICHT — sonst wäre es der Primär-Knopf mit Umweg über die Tastatur.
    expect(onFertig).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByLabelText('Ort')).toHaveValue(''));
  });

  it('lokales Strg/⌘ + Enter verhindert den globalen Normal-Submit und sendet nur einmal', async () => {
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    const onFertig = vi.fn();
    renderMitProviders(<Harness onErfassen={onErfassen} onFertig={onFertig} serie />);

    const ort = screen.getByLabelText('Ort');
    await waitFor(() => expect(document.activeElement).toBe(ort));
    await userEvent.type(ort, 'Sammelstelle');
    const ereignis = new KeyboardEvent('keydown', {
      key: 'Enter',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    fireEvent(ort, ereignis);

    expect(ereignis.defaultPrevented).toBe(true);
    await waitFor(() => expect(onErfassen).toHaveBeenCalledTimes(1));
    expect(onErfassen).toHaveBeenCalledTimes(1);
    expect(onFertig).not.toHaveBeenCalled();
  });

  it('ignoriert die Wiederholung des lokalen Serien-Kürzels vollständig', async () => {
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    renderMitProviders(<Harness onErfassen={onErfassen} serie />);

    const ort = screen.getByLabelText('Ort');
    await waitFor(() => expect(document.activeElement).toBe(ort));
    await userEvent.type(ort, 'Sammelstelle');
    const ereignis = new KeyboardEvent('keydown', {
      key: 'Enter',
      ctrlKey: true,
      repeat: true,
      bubbles: true,
      cancelable: true,
    });
    fireEvent(ort, ereignis);

    expect(ereignis.defaultPrevented).toBe(false);
    await Promise.resolve();
    expect(onErfassen).not.toHaveBeenCalled();
  });

  it('ignoriert das lokale Serien-Kürzel während einer IME-Komposition', async () => {
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    renderMitProviders(<Harness onErfassen={onErfassen} serie />);
    const ort = screen.getByLabelText('Ort');
    await waitFor(() => expect(document.activeElement).toBe(ort));
    await userEvent.type(ort, 'Sammelstelle');
    const ereignis = new KeyboardEvent('keydown', {
      key: 'Enter',
      ctrlKey: true,
      isComposing: true,
      bubbles: true,
      cancelable: true,
    });

    fireEvent(ort, ereignis);

    expect(ereignis.defaultPrevented).toBe(false);
    await Promise.resolve();
    expect(onErfassen).not.toHaveBeenCalled();
  });

  it('ignoriert Speichern und nächste mit Shift oder Alt', async () => {
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    renderMitProviders(<Harness onErfassen={onErfassen} serie />);
    const ort = screen.getByLabelText('Ort');
    await waitFor(() => expect(document.activeElement).toBe(ort));
    await userEvent.type(ort, 'Sammelstelle');
    const shiftEnter = new KeyboardEvent('keydown', {
      key: 'Enter',
      ctrlKey: true,
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    const altEnter = new KeyboardEvent('keydown', {
      key: 'Enter',
      metaKey: true,
      altKey: true,
      bubbles: true,
      cancelable: true,
    });

    fireEvent(ort, shiftEnter);
    fireEvent(ort, altEnter);

    expect(shiftEnter.defaultPrevented).toBe(false);
    expect(altEnter.defaultPrevented).toBe(false);
    await Promise.resolve();
    expect(onErfassen).not.toHaveBeenCalled();
  });

  it('nimmt auch die Meta-Taste (⌘ auf dem Mac)', async () => {
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    renderMitProviders(<Harness onErfassen={onErfassen} serie />);
    const nutzer = userEvent.setup();

    await nutzer.type(screen.getByLabelText('Ort'), 'Sammelstelle');
    await nutzer.keyboard('{Meta>}{Enter}{/Meta}');

    await waitFor(() => expect(onErfassen).toHaveBeenCalledTimes(1));
  });

  it('sendet bei gehaltener Taste nicht doppelt', async () => {
    // Die Zusage bleibt offen, bis der Test sie einlöst — das Fenster, in dem eine
    // Tastenwiederholung ein zweites Mal absenden würde. Der Knopf ist dann `loading`, die Tastatur
    // nicht.
    let einloesen: () => void = () => {};
    const onErfassen = vi.fn(
      () =>
        new Promise<void>((res) => {
          einloesen = res;
        }),
    );
    renderMitProviders(<Harness onErfassen={onErfassen} serie />);
    const nutzer = userEvent.setup();

    await nutzer.type(screen.getByLabelText('Ort'), 'Sammelstelle');
    await nutzer.keyboard('{Control>}{Enter}{/Control}');
    await waitFor(() => expect(onErfassen).toHaveBeenCalledTimes(1));
    await nutzer.keyboard('{Control>}{Enter}{/Control}');

    expect(onErfassen).toHaveBeenCalledTimes(1);
    einloesen();
    await waitFor(() => expect(screen.getByLabelText('Ort')).toHaveValue(''));
  });

  it('zeigt das Kürzel, ohne den zugänglichen Namen des Knopfes zu verändern', () => {
    // Der sichtbare Zusatz steht `aria-hidden` IM Knopf; sonst hieße er „Speichern und nächste
    // Strg + ↵", und die Aufrufstellen fänden ihn nicht mehr. `toHaveAccessibleName` prüft exakt.
    renderMitProviders(<Harness onErfassen={vi.fn().mockResolvedValue(undefined)} serie />);
    const knopf = screen.getByRole('button', { name: 'Speichern und nächste' });
    expect(knopf).toHaveAccessibleName('Speichern und nächste');
    // …und das Kürzel steht trotzdem sichtbar drin.
    expect(knopf).toHaveTextContent('Strg + ↵');
  });

  it('zeigt das Kürzel nur bei feinem Zeiger: Klasse am Span, Medienabfrage im CSS (LFH-953)', () => {
    renderMitProviders(<Harness onErfassen={vi.fn().mockResolvedValue(undefined)} serie />);
    const knopf = screen.getByRole('button', { name: 'Speichern und nächste' });
    const kuerzel = knopf.querySelector(`.${SERIEN_KUERZEL_KLASSE}`);
    expect(kuerzel).not.toBeNull();
    expect(kuerzel).toHaveAttribute('aria-hidden');
    expect(kuerzel).toHaveTextContent('Strg + ↵');

    // jsdom wertet kein CSS aus; der Vertrag steht deshalb am Quelltext: ohne Medienabfrage aus,
    // nur mit feinem Zeiger und Hover an. Die Darstellung belegt `e2e/dialoge-handy.spec.ts`.
    const css = readFileSync(join(process.cwd(), 'src/components/Erfassung.css'), 'utf8');
    const ohneKommentare = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const [vorher, abfrage] = ohneKommentare.split(
      /@media\s*\(hover:\s*hover\)\s*and\s*\(pointer:\s*fine\)/,
    );
    expect(abfrage, 'Medienabfrage (hover: hover) and (pointer: fine) fehlt').toBeDefined();
    expect(vorher).toMatch(new RegExp(`\\.${SERIEN_KUERZEL_KLASSE}\\s*\\{\\s*display:\\s*none;`));
    expect(abfrage).toMatch(
      new RegExp(`\\.${SERIEN_KUERZEL_KLASSE}\\s*\\{\\s*display:\\s*inline;`),
    );
  });

  it('beschriftet das Kürzel nach der Plattform', () => {
    // jsdom ist kein Mac, deshalb über die reine Funktion.
    expect(serienKuerzel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe('⌘ ↵');
    expect(serienKuerzel('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('Strg + ↵');
  });

  it('sendet ohne Serienmodus regulär und setzt keine Serien-Marke', async () => {
    // Ohne lokalen Serienhandler erreicht Strg/⌘ + Enter die Registry und ist ein
    // normaler Submit. Entscheidend bleibt: Es darf keine Serien-Marke gesetzt werden.
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    const onFertig = vi.fn();
    renderMitProviders(<Harness onErfassen={onErfassen} onFertig={onFertig} />);
    const nutzer = userEvent.setup();

    await nutzer.type(screen.getByLabelText('Ort'), 'Sammelstelle');
    await nutzer.keyboard('{Control>}{Enter}{/Control}');
    await waitFor(() => expect(onErfassen).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(onFertig).toHaveBeenCalledTimes(1));
  });
});

describe('ErfassungsFormular — Fuß unter md (LFH-953)', () => {
  function fussKnoepfe() {
    return ['Abbrechen', 'Speichern und nächste', 'Erfassen'].map((name) =>
      screen.getByRole('button', { name }),
    );
  }

  it('stapelt die Knöpfe auf dem Handschirm in voller Breite: Abbrechen oben, Primärknopf unten', () => {
    setzeViewportBreite(390);
    renderMitProviders(
      <Harness onErfassen={vi.fn().mockResolvedValue(undefined)} onAbbrechen={vi.fn()} serie />,
    );
    const knoepfe = fussKnoepfe();
    for (const k of knoepfe) expect(k).toHaveClass('ant-btn-block');
    // Der Fuß ist eine Knopfreihe (LLH-1973): unter md eine Spalte, Primär zuletzt.
    const reihe = knoepfe[0].parentElement!;
    expect(reihe).toHaveStyle({ flexDirection: 'column', alignItems: 'stretch' });
    // Reihenfolge im Baum = Reihenfolge von oben nach unten.
    const imBaum = Array.from(reihe!.querySelectorAll('button'));
    expect(imBaum).toEqual(knoepfe);
  });

  it('lässt die Reihe ab md rechtsbündig nebeneinander, mit Umbruch als Rückfall', () => {
    renderMitProviders(
      <Harness onErfassen={vi.fn().mockResolvedValue(undefined)} onAbbrechen={vi.fn()} serie />,
    );
    const knoepfe = fussKnoepfe();
    for (const k of knoepfe) expect(k).not.toHaveClass('ant-btn-block');
    const reihe = knoepfe[0].parentElement!;
    expect(reihe).toHaveStyle({ flexDirection: 'row' });
    expect(reihe.style.flexWrap).toBe('wrap');
    expect(reihe.style.justifyContent).toBe('flex-end');
    // Abstand `md` der Knopfreihe; nacktes Theme: antds `padding` (LLH-1973).
    expect(reihe.style.gap).toBe(`${theme.getDesignToken().padding}px`);
  });
});

describe('ErfassungsFormular — Ablehnung und Abbruch', () => {
  it('meldet akzeptierte Werte vor dem Fertig-Callback', async () => {
    const reihenfolge: string[] = [];
    const onErfasst = vi.fn((werte: Werte) => {
      reihenfolge.push(`akzeptiert:${werte.ort}`);
    });
    renderMitProviders(
      <Harness
        onErfassen={vi.fn(async () => {
          reihenfolge.push('gespeichert');
        })}
        onErfasst={onErfasst}
        onFertig={() => {
          reihenfolge.push('fertig');
        }}
      />,
    );

    await userEvent.type(screen.getByLabelText('Ort'), 'Brücke');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));

    await waitFor(() =>
      expect(reihenfolge).toEqual(['gespeichert', 'akzeptiert:Brücke', 'fertig']),
    );
  });

  it('meldet akzeptierte Werte auch im erfolgreichen Serienlauf', async () => {
    const onErfasst = vi.fn();
    const onFertig = vi.fn();
    renderMitProviders(
      <Harness
        onErfassen={vi.fn().mockResolvedValue(undefined)}
        onErfasst={onErfasst}
        onFertig={onFertig}
        serie
      />,
    );

    await userEvent.type(screen.getByLabelText('Ort'), 'Sammelstelle');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern und nächste' }));

    await waitFor(() =>
      expect(onErfasst).toHaveBeenCalledWith(expect.objectContaining({ ort: 'Sammelstelle' })),
    );
    expect(onFertig).not.toHaveBeenCalled();
  });

  it('schließt nach einem synchron werfenden Akzeptanz-Hook trotzdem erfolgreich ab', async () => {
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    const onFertig = vi.fn();
    renderMitProviders(
      <Harness
        onErfassen={onErfassen}
        onErfasst={() => {
          throw new Error('lokaler Hook gescheitert');
        }}
        onFertig={onFertig}
      />,
    );

    await userEvent.type(screen.getByLabelText('Ort'), 'Brücke');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));

    await waitFor(() => expect(onFertig).toHaveBeenCalledTimes(1));
    expect(onErfassen).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('Ort')).toHaveValue('');
  });

  it('wartet einen ablehnenden Akzeptanz-Hook ab und schließt danach genau einmal', async () => {
    let hookAblehnen!: (grund: Error) => void;
    const hookAntwort = new Promise<void>((_resolve, reject) => {
      hookAblehnen = reject;
    });
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    const onErfasst = vi.fn(() => hookAntwort);
    const onFertig = vi.fn();
    renderMitProviders(
      <Harness onErfassen={onErfassen} onErfasst={onErfasst} onFertig={onFertig} />,
    );

    await userEvent.type(screen.getByLabelText('Ort'), 'Brücke');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(onErfasst).toHaveBeenCalledTimes(1));
    const fertigVorHookEnde = onFertig.mock.calls.length;
    await act(async () => {
      hookAblehnen(new Error('lokaler Hook abgelehnt'));
      await hookAntwort.catch(() => undefined);
    });

    expect(fertigVorHookEnde).toBe(0);
    await waitFor(() => expect(onFertig).toHaveBeenCalledTimes(1));
    expect(onErfassen).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('Ort')).toHaveValue('');
  });

  it('blockiert einen zweiten Submit, solange der Akzeptanz-Hook läuft', async () => {
    let hookFreigeben!: () => void;
    const hookAntwort = new Promise<void>((resolve) => {
      hookFreigeben = resolve;
    });
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    const onErfasst = vi.fn(() => hookAntwort);
    const onFertig = vi.fn();
    renderMitProviders(
      <Harness onErfassen={onErfassen} onErfasst={onErfasst} onFertig={onFertig} />,
    );

    await userEvent.type(screen.getByLabelText('Ort'), 'Brücke');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(onErfasst).toHaveBeenCalledTimes(1));
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));

    expect(onErfassen).toHaveBeenCalledTimes(1);
    await act(async () => {
      hookFreigeben();
      await hookAntwort;
    });
    await waitFor(() => expect(onFertig).toHaveBeenCalledTimes(1));
    expect(onErfassen).toHaveBeenCalledTimes(1);
  });

  it('räumt den Serienlauf auch nach einem werfenden Akzeptanz-Hook auf', async () => {
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    const onFertig = vi.fn();
    renderMitProviders(
      <Harness
        onErfassen={onErfassen}
        onErfasst={() => {
          throw new Error('Serien-Hook gescheitert');
        }}
        onFertig={onFertig}
        serie
      />,
    );

    await userEvent.type(screen.getByLabelText('Ort'), 'Sammelstelle');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern und nächste' }));

    await waitFor(() => expect(screen.getByText('Erfasst: 1')).toBeInTheDocument());
    expect(onErfassen).toHaveBeenCalledTimes(1);
    expect(onFertig).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Ort')).toHaveValue('');
  });

  it('führt nach Abbruch während des Akzeptanz-Hooks keinen späten Abschluss aus', async () => {
    let hookFreigeben!: () => void;
    const hookAntwort = new Promise<void>((resolve) => {
      hookFreigeben = resolve;
    });
    const steuerung = createRef<ErfassungsFormularSteuerung>();
    const onAbbrechen = vi.fn();
    const onFertig = vi.fn();
    const onErfasst = vi.fn(() => hookAntwort);
    renderMitProviders(
      <Harness
        onErfassen={vi.fn().mockResolvedValue(undefined)}
        onErfasst={onErfasst}
        onFertig={onFertig}
        onAbbrechen={onAbbrechen}
        steuerungRef={steuerung}
      />,
    );

    await userEvent.type(screen.getByLabelText('Ort'), 'Brücke');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(onErfasst).toHaveBeenCalledTimes(1));
    expect(onFertig).not.toHaveBeenCalled();
    await act(async () => {
      steuerung.current?.abbrechen();
    });
    await verwerfenBestaetigen();
    await act(async () => {
      hookFreigeben();
      await hookAntwort;
    });

    expect(onAbbrechen).toHaveBeenCalledTimes(1);
    expect(onFertig).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Ort')).toHaveValue('');
  });

  it('lässt den Wortlaut stehen, wenn das Speichern abgelehnt wird', async () => {
    // `resetFields()` synchron neben `mutate()` kostete bei einem 422 den Wortlaut; die Hülle lässt
    // die Felder stehen, wenn die Zusage bricht.
    const onErfassen = vi.fn().mockRejectedValue(new Error('abgelehnt'));
    const onFertig = vi.fn();
    renderMitProviders(<Harness onErfassen={onErfassen} onFertig={onFertig} />);
    const nutzer = userEvent.setup();

    await nutzer.type(screen.getByLabelText('Ort'), 'Brücke');
    await nutzer.click(screen.getByRole('button', { name: 'Erfassen' }));

    await waitFor(() => expect(onErfassen).toHaveBeenCalledTimes(1));
    expect(onFertig).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Ort')).toHaveValue('Brücke');
  });

  it('leert die Felder auch beim Abbrechen', async () => {
    const onAbbrechen = vi.fn();
    renderMitProviders(
      <Harness onErfassen={vi.fn().mockResolvedValue(undefined)} onAbbrechen={onAbbrechen} />,
    );
    const nutzer = userEvent.setup();

    await nutzer.type(screen.getByLabelText('Ort'), 'Brücke');
    await nutzer.click(screen.getByRole('button', { name: 'Abbrechen' }));
    await verwerfenBestaetigen();

    expect(onAbbrechen).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('Ort')).toHaveValue('');
  });

  it('führt einen äußeren Drawer-Abbruch über denselben Reset-Pfad', async () => {
    const onAbbrechen = vi.fn();
    const steuerung = createRef<ErfassungsFormularSteuerung>();
    renderMitProviders(
      <Harness
        onErfassen={vi.fn().mockResolvedValue(undefined)}
        onAbbrechen={onAbbrechen}
        steuerungRef={steuerung}
      />,
    );

    await userEvent.type(screen.getByLabelText('Ort'), 'Brücke');
    await act(async () => {
      steuerung.current?.abbrechen();
    });
    await verwerfenBestaetigen();

    expect(onAbbrechen).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('Ort')).toHaveValue('');
  });
});

describe('ErfassungsFormular — klebender Fuß auf der Seite (LLH-1761)', () => {
  class FalschesViewport extends EventTarget {
    height = 844;
    offsetTop = 0;
  }

  afterEach(() => {
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: undefined });
  });

  it('auf der Seite klebt der Fuß mit eigenem Grund und eigener Variable', () => {
    const { unmount } = renderMitProviders(
      <Harness fussKlebt="seite" onErfassen={vi.fn().mockResolvedValue(undefined)} />,
    );
    const fuss = document.querySelector<HTMLElement>('[data-lfh="erfassung-fuss-seite"]');
    expect(fuss).not.toBeNull();
    expect(fuss!.contains(screen.getByRole('button', { name: 'Erfassen' }))).toBe(true);
    expect(fuss!.style.position).toBe('sticky');
    // Um das Polster des Behälters tiefer, falls er eins nennt (LLH-1760); im Dokument 0.
    expect(fuss!.style.bottom).toBe(seitenfussKante(0));
    // Kein negativer Rand: der reicht nur im Dialog über dessen Polster.
    expect(fuss!.style.marginBottom).toBe('');
    expect(
      document.documentElement.style.getPropertyValue('--lfh-erfassung-seite-fokusabstand'),
    ).not.toBe('');
    unmount();
    expect(
      document.documentElement.style.getPropertyValue('--lfh-erfassung-seite-fokusabstand'),
    ).toBe('');
  });

  it('der Seitenfuß liegt über kompakten Eingabegruppen und nimmt den Grund der Fläche dahinter', () => {
    renderMitProviders(
      <div style={{ backgroundColor: 'rgb(1, 2, 3)' }}>
        <div>
          <Harness fussKlebt="seite" onErfassen={vi.fn().mockResolvedValue(undefined)} />
        </div>
      </div>,
    );
    const fuss = document.querySelector<HTMLElement>('[data-lfh="erfassung-fuss-seite"]')!;
    // antds `Space.Compact` hebt seine Glieder auf z-index 2 (Fundort der Aufnahme).
    expect(Number(fuss.style.zIndex)).toBeGreaterThan(2);
    expect(fuss.style.backgroundColor).toBe('rgb(1, 2, 3)');
  });

  it('unter md klebt auf der Seite nur der Abschluss samt „Abbrechen“, die Serie steht am Ende', () => {
    setzeViewportBreite(390);
    renderMitProviders(
      <Harness
        fussKlebt="seite"
        serie
        uebernahme={['ort']}
        onAbbrechen={() => {}}
        onErfassen={vi.fn().mockResolvedValue(undefined)}
      />,
    );
    const fuss = document.querySelector<HTMLElement>('[data-lfh="erfassung-fuss-seite"]')!;
    const serie = document.querySelector<HTMLElement>('[data-lfh="erfassung-serie"]')!;
    expect(fuss.contains(screen.getByRole('button', { name: 'Erfassen' }))).toBe(true);
    // Eine Seite hat keinen Dialogkopf: „Abbrechen“ bleibt im klebenden Fuß.
    expect(fuss.contains(screen.getByRole('button', { name: 'Abbrechen' }))).toBe(true);
    expect(serie).not.toBeNull();
    expect(serie.contains(screen.getByRole('button', { name: /Speichern und nächste/ }))).toBe(
      true,
    );
    expect(serie.contains(screen.getByRole('checkbox', { name: /Werte behalten/ }))).toBe(true);
  });

  it('ohne fussKlebt klebt nichts', () => {
    renderMitProviders(<Harness onErfassen={vi.fn().mockResolvedValue(undefined)} />);
    expect(document.querySelector('[data-lfh^="erfassung-fuss"]')).toBeNull();
  });

  it('Seite und Dialog messen getrennte Variablen', () => {
    function Beide({ dialog }: { dialog: boolean }) {
      const [form] = Form.useForm<Werte>();
      return (
        <>
          <Harness fussKlebt="seite" onErfassen={vi.fn().mockResolvedValue(undefined)} />
          <ErfassungsModal<Werte>
            offen={dialog}
            titel="Dialog"
            form={form}
            onErfassen={vi.fn().mockResolvedValue(undefined)}
            onFertig={() => {}}
            onAbbrechen={() => {}}
          >
            <Form.Item label="Feld" name="ort">
              <Input />
            </Form.Item>
          </ErfassungsModal>
        </>
      );
    }
    const { rerender } = renderMitProviders(<Beide dialog />);
    expect(document.querySelector('[data-lfh="erfassung-fuss"]')).not.toBeNull();
    rerender(<Beide dialog={false} />);
    expect(
      document.documentElement.style.getPropertyValue('--lfh-erfassung-seite-fokusabstand'),
    ).not.toBe('');
  });

  it('mit Fokus und offener Tastatur rückt der Seitenfuß über sie', () => {
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });
    const vv = new FalschesViewport();
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: vv });
    renderMitProviders(
      <Harness fussKlebt="seite" onErfassen={vi.fn().mockResolvedValue(undefined)} />,
    );
    act(() => screen.getByLabelText('Ort').focus());
    act(() => {
      vv.height = 500;
      vv.dispatchEvent(new Event('resize'));
    });
    const fuss = document.querySelector<HTMLElement>('[data-lfh="erfassung-fuss-seite"]');
    expect(fuss!.style.bottom).toBe(seitenfussKante(344));
  });
});

describe('ErfassungsModal', () => {
  function ModalHarness(props: {
    offen: boolean;
    onErfassen: (w: Werte) => Promise<unknown>;
    onErfasst?: (w: Werte) => void;
    onFertig?: () => void;
    onAbbrechen?: () => void;
    speicherung?: Speicherung;
    serie?: boolean;
    uebernahme?: (keyof Werte)[];
    nebenaktionen?: Nebenaktion[];
    zusammenfassung?: ReactNode;
  }) {
    const [form] = Form.useForm<Werte>();
    return (
      <ErfassungsModal<Werte>
        offen={props.offen}
        titel="Person erfassen"
        form={form}
        onErfassen={props.onErfassen}
        onFertig={props.onFertig ?? (() => {})}
        onAbbrechen={props.onAbbrechen ?? (() => {})}
        onErfasst={props.onErfasst}
        speicherung={props.speicherung}
        serie={props.serie}
        uebernahme={props.uebernahme}
        nebenaktionen={props.nebenaktionen}
        zusammenfassung={props.zusammenfassung}
      >
        <Form.Item label="Ort" name="ort">
          <Input />
        </Form.Item>
      </ErfassungsModal>
    );
  }

  it('der Fuß klebt im Dialog unten und meldet seinen Fokusabstand, inline nicht (LLH-1274)', () => {
    const { unmount } = renderMitProviders(
      <ModalHarness offen onErfassen={vi.fn().mockResolvedValue(undefined)} />,
    );
    const fuss = document.querySelector<HTMLElement>('[data-lfh="erfassung-fuss"]');
    expect(fuss).not.toBeNull();
    expect(fuss!.contains(screen.getByRole('button', { name: 'Erfassen' }))).toBe(true);
    expect(fuss!.style.position).toBe('sticky');
    expect(fuss!.style.bottom).toBe('0px');
    expect(
      document.documentElement.style.getPropertyValue('--lfh-erfassung-fokusabstand'),
    ).not.toBe('');
    unmount();
    // Beim Schließen räumt der Fuß die Variable, sonst rollte jeder spätere Dialog zu weit.
    expect(document.documentElement.style.getPropertyValue('--lfh-erfassung-fokusabstand')).toBe(
      '',
    );

    renderMitProviders(<Harness onErfassen={vi.fn().mockResolvedValue(undefined)} />);
    expect(document.querySelector('[data-lfh="erfassung-fuss"]')).toBeNull();
  });

  it('ohne deckende Fläche dahinter deckt der Seitenfuß mit der Leinwand (LLH-1760)', () => {
    // Die Gerätehülle malt keinen Grund; ein fester Token stand dort als grauer Balken.
    renderMitProviders(
      <Harness fussKlebt="seite" onErfassen={vi.fn().mockResolvedValue(undefined)} />,
    );
    const fuss = document.querySelector<HTMLElement>('[data-lfh="erfassung-fuss-seite"]')!;
    expect(fuss.style.backgroundColor.toLowerCase()).toBe('canvas');
  });

  it('seitenfussKante zieht das Polster ab, das der Behälter nennt (LLH-1760)', () => {
    expect(seitenfussKante(0)).toBe(
      'calc(max(0px, var(--lfh-rahmen-unten, 0px)) - var(--lfh-fuss-kante, 0px))',
    );
    expect(seitenfussKante(312)).toBe(
      'calc(max(312px, var(--lfh-rahmen-unten, 0px)) - var(--lfh-fuss-kante, 0px))',
    );
  });

  it('fokussiert beim Öffnen das erste Feld und sendet per Enter', async () => {
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    renderMitProviders(<ModalHarness offen onErfassen={onErfassen} />);
    const nutzer = userEvent.setup();

    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Ort')));
    await nutzer.type(screen.getByLabelText('Ort'), 'Brücke{Enter}');

    await waitFor(() => expect(onErfassen).toHaveBeenCalledTimes(1));
  });

  it('ohne Änderung schließen Escape und Kreuz sofort und still', async () => {
    for (const weg of ['escape', 'kreuz'] as const) {
      const onAbbrechen = vi.fn();
      const { unmount } = renderMitProviders(
        <ModalHarness
          offen
          onErfassen={vi.fn().mockResolvedValue(undefined)}
          onAbbrechen={onAbbrechen}
        />,
      );
      const nutzer = userEvent.setup();
      await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Ort')));
      if (weg === 'escape') await nutzer.keyboard('{Escape}');
      else await nutzer.click(screen.getByRole('button', { name: /Close|Schliessen|Schließen/i }));

      await waitFor(() => expect(onAbbrechen).toHaveBeenCalledTimes(1));
      expect(screen.queryByRole('button', { name: 'Verwerfen' })).toBeNull();
      unmount();
    }
  });

  it('Escape und Kreuz mit Änderung fragen nach, nennen den Dialog und leeren erst nach „Verwerfen“', async () => {
    // `onCancel` roh durchgereicht deckte nur den Abbrechen-KNOPF. `destroyOnHidden` rettet das
    // nicht: der Speicher von rc-field-form überlebt und gewinnt beim nächsten Öffnen gegen
    // `initialValues`. Beide Wege einzeln, weil sie im Modal an verschiedenen Stellen hängen.
    for (const weg of ['escape', 'kreuz'] as const) {
      const onAbbrechen = vi.fn();
      const { unmount } = renderMitProviders(
        <ModalHarness
          offen
          onErfassen={vi.fn().mockResolvedValue(undefined)}
          onAbbrechen={onAbbrechen}
        />,
      );
      const nutzer = userEvent.setup();
      await nutzer.type(screen.getByLabelText('Ort'), 'Brücke');

      if (weg === 'escape') await nutzer.keyboard('{Escape}');
      else await nutzer.click(screen.getByRole('button', { name: /Close|Schliessen|Schließen/i }));

      expect(
        await screen.findByText('Die Eingaben in „Person erfassen“ gehen verloren.'),
      ).toBeInTheDocument();
      expect(onAbbrechen).not.toHaveBeenCalled();
      await verwerfenBestaetigen();
      await waitFor(() => expect(screen.getByLabelText('Ort')).toHaveValue(''));
      expect(onAbbrechen).toHaveBeenCalledTimes(1);
      unmount();
    }
  });

  it('ein Klick auf die Maske nimmt dem Feld den Fokus nicht, Escape bleibt wirksam (LLH-1755)', async () => {
    renderMitProviders(<ModalHarness offen onErfassen={vi.fn().mockResolvedValue(undefined)} />);
    const maske = document.querySelector<HTMLElement>('.ant-modal-wrap');
    expect(maske).not.toBeNull();
    // `fireEvent` liefert `false`, wenn der Standard verhindert wurde: der Browser verschiebt den
    // Fokus dann nicht auf `<body>`, wo keine Tastatur-Ebene Escape hörte.
    expect(fireEvent.mouseDown(maske!)).toBe(false);
  });

  it('ein Klick auf die Maske schließt nie, auch ohne Änderung (LLH-1755)', async () => {
    const onAbbrechen = vi.fn();
    renderMitProviders(
      <ModalHarness
        offen
        onErfassen={vi.fn().mockResolvedValue(undefined)}
        onAbbrechen={onAbbrechen}
      />,
    );
    const maske = document.querySelector<HTMLElement>('.ant-modal-wrap');
    expect(maske).not.toBeNull();
    await userEvent.click(maske!);

    expect(onAbbrechen).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Person erfassen' })).not.toHaveClass(
      'ant-zoom-leave',
    );
  });

  it('Escape läuft genau einmal über die Registry und verwirft die Eingabe', async () => {
    const onAbbrechen = vi.fn();
    renderMitProviders(
      <ModalHarness
        offen
        onErfassen={vi.fn().mockResolvedValue(undefined)}
        onAbbrechen={onAbbrechen}
      />,
    );

    const ort = screen.getByLabelText('Ort');
    await waitFor(() => expect(document.activeElement).toBe(ort));
    await userEvent.type(ort, 'Brücke');
    const ereignis = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    fireEvent(ort, ereignis);

    expect(ereignis.defaultPrevented).toBe(true);
    await verwerfenBestaetigen();
    expect(onAbbrechen).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByLabelText('Ort')).toHaveValue(''));
  });

  it('verwirft einen laufenden Abschluss über das Kreuz', async () => {
    // Die Maske schließt seit LLH-1755 nie; der Abbruch läuft über Kreuz und Rückfrage.
    {
      let antwortFreigeben!: () => void;
      const antwort = new Promise<void>((resolve) => {
        antwortFreigeben = resolve;
      });
      const onAbbrechen = vi.fn();
      const onFertig = vi.fn();
      const onErfasst = vi.fn();
      const onErfassen = vi.fn(() => antwort);
      const { unmount } = renderMitProviders(
        <ModalHarness
          offen
          onErfassen={onErfassen}
          onErfasst={onErfasst}
          onFertig={onFertig}
          onAbbrechen={onAbbrechen}
        />,
      );

      await userEvent.type(screen.getByLabelText('Ort'), 'Brücke');
      await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
      await waitFor(() => expect(onErfassen).toHaveBeenCalledTimes(1));
      await userEvent.click(screen.getByRole('button', { name: /Close|Schliessen|Schließen/i }));
      await verwerfenBestaetigen();
      await act(async () => {
        antwortFreigeben();
        await antwort;
      });

      expect(onAbbrechen).toHaveBeenCalledTimes(1);
      expect(onErfasst).not.toHaveBeenCalled();
      expect(onFertig).not.toHaveBeenCalled();
      unmount();
    }
  });

  it('zeigt am Handy statt des Kreuzes „Abbrechen“ im Kopf (LLH-1763)', () => {
    setzeViewportBreite(390);
    renderMitProviders(<ModalHarness offen onErfassen={vi.fn().mockResolvedValue(undefined)} />);
    const knoepfe = screen.getAllByRole('button', { name: 'Abbrechen' });
    expect(knoepfe).toHaveLength(1);
    const [abbrechen] = knoepfe;
    expect(abbrechen).toHaveClass('ant-modal-close');
    expect(abbrechen.closest('form')).toBeNull();
    expect(screen.queryByRole('button', { name: /Close|Schliessen|Schließen/i })).toBeNull();
  });

  it('behält ab md das Schließkreuz, ohne „Abbrechen“ im Kopf', () => {
    renderMitProviders(<ModalHarness offen onErfassen={vi.fn().mockResolvedValue(undefined)} />);
    const kreuz = screen.getByRole('button', { name: /Close|Schliessen|Schließen/i });
    expect(kreuz).toHaveClass('ant-modal-close');
    expect(kreuz).not.toHaveTextContent('Abbrechen');
  });

  it('„Abbrechen“ im Kopf fragt nach, leert nach „Verwerfen“ und ruft onAbbrechen einmal (LLH-1763, LLH-1755)', async () => {
    setzeViewportBreite(390);
    const onAbbrechen = vi.fn();
    renderMitProviders(
      <ModalHarness
        offen
        onErfassen={vi.fn().mockResolvedValue(undefined)}
        onAbbrechen={onAbbrechen}
      />,
    );
    const nutzer = userEvent.setup();
    await nutzer.type(screen.getByLabelText('Ort'), 'Brücke');
    await nutzer.click(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(onAbbrechen).not.toHaveBeenCalled();
    await verwerfenBestaetigen();
    expect(onAbbrechen).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByLabelText('Ort')).toHaveValue(''));
  });

  it('„Abbrechen“ im Kopf ist gesperrt, solange gespeichert wird (LLH-1763)', () => {
    setzeViewportBreite(390);
    renderMitProviders(
      <ModalHarness
        offen
        onErfassen={vi.fn().mockResolvedValue(undefined)}
        speicherung={{ isPending: true, error: null, reset: vi.fn() }}
      />,
    );
    expect(screen.getByRole('button', { name: 'Abbrechen' })).toBeDisabled();
  });

  describe('Fuß am Handy: nur der Abschluss klebt (LLH-1763)', () => {
    const fussVon = () => document.querySelector<HTMLElement>('[data-lfh="erfassung-fuss"]')!;
    const serieVon = () => document.querySelector<HTMLElement>('[data-lfh="erfassung-serie"]');

    it('klebt nur den Abschluss: Primärknopf im Fuß, kein Abbrechen, keine Serie', () => {
      setzeViewportBreite(390);
      renderMitProviders(
        <ModalHarness
          offen
          serie
          uebernahme={['ort']}
          onErfassen={vi.fn().mockResolvedValue(undefined)}
        />,
      );
      const fuss = fussVon();
      expect(fuss.style.position).toBe('sticky');
      expect(within(fuss).getByRole('button', { name: 'Erfassen' })).toBeInTheDocument();
      expect(within(fuss).queryByRole('button', { name: 'Abbrechen' })).toBeNull();
      expect(within(fuss).queryByRole('button', { name: /Speichern und nächste/ })).toBeNull();
      expect(within(fuss).queryByText('Werte behalten')).toBeNull();
    });

    it('Serienzeile und „Speichern und nächste“ stehen am Formularende, nicht klebend', () => {
      setzeViewportBreite(390);
      renderMitProviders(
        <ModalHarness
          offen
          serie
          uebernahme={['ort']}
          onErfassen={vi.fn().mockResolvedValue(undefined)}
        />,
      );
      const serie = serieVon();
      expect(serie).not.toBeNull();
      expect(serie!.style.position).not.toBe('sticky');
      expect(
        within(serie!).getByRole('button', { name: /Speichern und nächste/ }),
      ).toBeInTheDocument();
      expect(within(serie!).getByText('Werte behalten')).toBeInTheDocument();
      expect(serie!.closest('form')).not.toBeNull();
      // Im Baum vor dem klebenden Fuß, also beim Rollen darüber.
      expect(serie!.compareDocumentPosition(fussVon()) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
    });

    it('ohne Serie gibt es am Handy keinen Serienteil', () => {
      setzeViewportBreite(390);
      renderMitProviders(<ModalHarness offen onErfassen={vi.fn().mockResolvedValue(undefined)} />);
      expect(serieVon()).toBeNull();
    });

    it('Nebenaktionen kleben mit dem Primärknopf, der Primärknopf zuletzt', () => {
      setzeViewportBreite(390);
      renderMitProviders(
        <ModalHarness
          offen
          nebenaktionen={[{ schluessel: 'rtw', text: 'RTW nötig', danger: true }]}
          onErfassen={vi.fn().mockResolvedValue(undefined)}
        />,
      );
      const knoepfe = within(fussVon()).getAllByRole('button');
      expect(knoepfe.map((k) => k.textContent)).toEqual(['RTW nötig', 'Erfassen']);
    });

    it('die Zusammenfassung bleibt am Primärknopf im klebenden Fuß', () => {
      setzeViewportBreite(390);
      renderMitProviders(
        <ModalHarness
          offen
          zusammenfassung="3 Personen"
          onErfassen={vi.fn().mockResolvedValue(undefined)}
        />,
      );
      expect(within(fussVon()).getByText('3 Personen')).toBeInTheDocument();
    });

    it('Enter im Feld sendet weiter über den Primärknopf, nicht als Serie', async () => {
      setzeViewportBreite(390);
      const onErfassen = vi.fn().mockResolvedValue(undefined);
      const onFertig = vi.fn();
      renderMitProviders(<ModalHarness offen serie onErfassen={onErfassen} onFertig={onFertig} />);
      await userEvent.type(screen.getByLabelText('Ort'), 'Brücke{Enter}');
      await waitFor(() => expect(onFertig).toHaveBeenCalledTimes(1));
      expect(onErfassen).toHaveBeenCalledTimes(1);
    });

    it('ab md bleibt der Fuß eine klebende Reihe mit Abbrechen und Serie', () => {
      renderMitProviders(
        <ModalHarness offen serie onErfassen={vi.fn().mockResolvedValue(undefined)} />,
      );
      expect(serieVon()).toBeNull();
      const fuss = fussVon();
      for (const name of ['Abbrechen', 'Speichern und nächste', 'Erfassen']) {
        expect(within(fuss).getByRole('button', { name: new RegExp(name) })).toBeInTheDocument();
      }
    });
  });

  it('trägt keine eigene antd-Fusszeile — der Absende-Knopf liegt im Formular', () => {
    // Zusicherung 1: läge der Knopf in `footer`, stünde er außerhalb des `<form>`, und Enter wäre
    // tot.
    const { container } = renderMitProviders(
      <ModalHarness offen onErfassen={vi.fn().mockResolvedValue(undefined)} />,
    );
    expect(container.ownerDocument.querySelector('.ant-modal-footer')).toBeNull();
    const knopf = screen.getByRole('button', { name: 'Erfassen' });
    expect(knopf.closest('form')).not.toBeNull();
  });
});

describe('ErfassungsFormular — Zusammenfassung am Knopf (LLH-1049)', () => {
  it('steht in der Aktionszeile und beschreibt den Primärknopf', () => {
    renderMitProviders(
      <Harness
        onErfassen={vi.fn().mockResolvedValue(undefined)}
        onAbbrechen={vi.fn()}
        zusammenfassung="1 Zug, 1 Staffel, 3 Fahrzeuge, 6 Kräfte"
      />,
    );
    const knopf = screen.getByRole('button', { name: 'Erfassen' });
    expect(knopf).toHaveAccessibleDescription('1 Zug, 1 Staffel, 3 Fahrzeuge, 6 Kräfte');
    const text = screen.getByText('1 Zug, 1 Staffel, 3 Fahrzeuge, 6 Kräfte');
    // Dieselbe Zeile wie die Knöpfe, nicht ein Absatz darüber im Formular.
    expect(text.closest('[data-lfh="erfassung-aktion"]')).toBe(
      knopf.closest('[data-lfh="erfassung-aktion"]'),
    );
  });

  it('ohne Zusammenfassung trägt der Knopf keine Beschreibung', () => {
    renderMitProviders(<Harness onErfassen={vi.fn().mockResolvedValue(undefined)} />);
    expect(screen.getByRole('button', { name: 'Erfassen' })).not.toHaveAttribute(
      'aria-describedby',
    );
  });
});

/**
 * Die Zeiteingabe in einer Erfassung (LLH-1070, Review): eine unlesbare Zeit sperrt auch die
 * Kürzel, Strg/⌘+S übernimmt den getippten Text, Escape setzt nur das Feld zurück.
 */
describe('ErfassungsFormular — mit Zeiteingabe', () => {
  function ZeitHarness(props: {
    onErfassen: (w: { zeit?: Dayjs | null }) => Promise<unknown>;
    onAbbrechen?: () => void;
  }) {
    const [form] = Form.useForm<{ zeit?: Dayjs | null }>();
    return (
      <ErfassungsFormular<{ zeit?: Dayjs | null }>
        form={form}
        onErfassen={props.onErfassen}
        onFertig={() => {}}
        onAbbrechen={props.onAbbrechen}
        serie
      >
        <Form.Item label="Zeit" name="zeit">
          <ZeitpunktEingabe />
        </Form.Item>
      </ErfassungsFormular>
    );
  }

  it('Strg+Enter sendet nicht, solange die getippte Zeit unlesbar ist', async () => {
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    renderMitProviders(<ZeitHarness onErfassen={onErfassen} />);
    const nutzer = userEvent.setup();
    await nutzer.type(screen.getByLabelText('Zeit'), '2460');
    await nutzer.keyboard('{Control>}{Enter}{/Control}');
    expect(screen.getByText('Uhrzeit gibt es nicht')).toBeInTheDocument();
    expect(onErfassen).not.toHaveBeenCalled();
  });

  it('Strg+S übernimmt die getippte Zeit, bevor gespeichert wird', async () => {
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    renderMitProviders(<ZeitHarness onErfassen={onErfassen} />);
    const nutzer = userEvent.setup();
    await nutzer.type(screen.getByLabelText('Zeit'), '101430okt26');
    await nutzer.keyboard('{Control>}s{/Control}');
    await waitFor(() => expect(onErfassen).toHaveBeenCalledTimes(1));
    expect(alsBackendZeit(onErfassen.mock.lastCall![0].zeit)).toBe('2026-10-10 12:30:00');
  });

  it('Escape mit getippter Zeit setzt nur das Feld zurück, der Dialog bleibt', async () => {
    const onAbbrechen = vi.fn();
    renderMitProviders(
      <ZeitHarness onErfassen={vi.fn().mockResolvedValue(undefined)} onAbbrechen={onAbbrechen} />,
    );
    const nutzer = userEvent.setup();
    await nutzer.type(screen.getByLabelText('Zeit'), '0900');
    await nutzer.keyboard('{Escape}');
    expect(screen.getByLabelText('Zeit')).toHaveValue('');
    expect(onAbbrechen).not.toHaveBeenCalled();
  });
});

describe('kopfBoden — Abstand des Schließkreuzes zum ersten Feld (LLH-1274)', () => {
  // Leitlinie zwischen zwei Zielen als Literale (`e2e/trefflaeche-kern.ts`, `ZIELABSTAND`);
  // `kompakt` ist die Spacing-Ausnahme und darf seinen Kopf nicht wachsen sehen.
  const LEITLINIE = { kompakt: 0, komfortabel: 8, handschuh: 16 } as const;

  for (const dichte of ['kompakt', 'komfortabel', 'handschuh'] as const) {
    it(`hält das Kreuz in ${dichte} ≥ ${LEITLINIE[dichte]} px über dem Körper`, () => {
      const t = theme.getDesignToken(antdThema(true, dichte));
      const titelzeile = titelzeilenHoehe(t);
      // antds Lage des Kreuzes (`antd/es/modal/style`): mittig auf Titelzeile + 2 × `padding`.
      const kreuzUnten = (titelzeile + 2 * t.padding + t.controlHeight) / 2;
      const kopf = Math.max(titelzeile, kopfBoden(t));
      const koerperOben = t.paddingMD + kopf + t.marginXS;
      expect(koerperOben - kreuzUnten).toBeGreaterThanOrEqual(LEITLINIE[dichte]);
    });
  }

  // Mit dem Raster (Spec `abstandsraster`) sank `paddingMD` in kompakt von 20 auf 16 px; der Boden
  // greift dort jetzt um 3 px, der Körper beginnt aber nicht tiefer als vorher (20 + 24 + 3 px).
  it('lässt den Körper in kompakt nicht tiefer beginnen als vor dem Raster', () => {
    const t = theme.getDesignToken(antdThema(true, 'kompakt'));
    const kopf = Math.max(titelzeilenHoehe(t), kopfBoden(t));
    expect(t.paddingMD + kopf + t.marginXS).toBeLessThanOrEqual(47);
  });
});

/** Haptik der iOS-Hülle (Change t39ltxxi, Spec `huellen-vertrag`, „Erfassungen geben haptische Rückmeldung“). */
describe('ErfassungsFormular — Haptik in der Hülle', () => {
  afterEach(beendeHuelle);

  function mitIosHuelle() {
    const nachrichten: IosNachricht[] = [];
    starteIosHuelle({ bruecke: { postMessage: (n) => nachrichten.push(n) } });
    return () => nachrichten.filter((n) => n.cmd === 'haptics').map((n) => n.kind);
  }

  async function erfasse(onErfassen: (w: Werte) => Promise<unknown>) {
    renderMitProviders(<Harness onErfassen={onErfassen} />);
    await userEvent.setup().type(screen.getByLabelText('Melder'), 'Löschzug 1{Enter}');
  }

  it('meldet `success`, wenn der Server die Erfassung annimmt, genau einmal', async () => {
    const haptik = mitIosHuelle();
    const onFertig = vi.fn();
    renderMitProviders(
      <Harness onErfassen={vi.fn().mockResolvedValue({ id: 7 })} onFertig={onFertig} />,
    );
    await userEvent.setup().type(screen.getByLabelText('Melder'), 'Löschzug 1{Enter}');
    await waitFor(() => expect(onFertig).toHaveBeenCalled());
    expect(haptik()).toEqual(['success']);
  });

  it('meldet `tap`, nicht `success`, wenn die Erfassung ohne Netz nur vorgemerkt ist', async () => {
    const haptik = mitIosHuelle();
    const onErfassen = vi.fn().mockResolvedValue({ zustand: 'vorgemerkt', client_id: 'c-1' });
    await erfasse(onErfassen);
    await waitFor(() => expect(haptik()).toEqual(['tap']));
  });

  it('meldet `error`, wenn der Server die Erfassung ablehnt', async () => {
    const haptik = mitIosHuelle();
    await erfasse(vi.fn().mockRejectedValue(new Error('abgelehnt')));
    await waitFor(() => expect(haptik()).toEqual(['error']));
    expect(screen.getByLabelText('Melder')).toHaveValue('Löschzug 1');
  });

  it('meldet keine Haptik, solange die Prüfung im Client scheitert', async () => {
    const haptik = mitIosHuelle();
    const onErfassen = vi.fn();
    renderMitProviders(<PflichtHarness onErfassen={onErfassen} onFertig={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Erfassen/ }));
    expect(await screen.findByText('Ort ist Pflicht')).toBeInTheDocument();
    expect(onErfassen).not.toHaveBeenCalled();
    expect(haptik()).toEqual([]);
  });

  it('die Erfassung gilt auch dann, wenn die Haptik der Hülle wirft', async () => {
    window.__LIFELINE_HUELLE__ = {
      haptics: () => {
        throw new Error('kaputt');
      },
    };
    const onFertig = vi.fn();
    renderMitProviders(<Harness onErfassen={vi.fn().mockResolvedValue({})} onFertig={onFertig} />);
    await userEvent.setup().type(screen.getByLabelText('Melder'), 'Löschzug 1{Enter}');
    await waitFor(() => expect(onFertig).toHaveBeenCalledTimes(1));
  });
});

describe('ErfassungsFormular — Rückfrage vor dem Verwerfen (LLH-1755)', () => {
  function RueckfrageHarness(props: {
    onErfassen?: (w: Werte) => Promise<unknown>;
    onAbbrechen?: () => void;
    serie?: boolean;
    uebernahme?: (keyof Werte)[];
    steuerungRef?: Ref<ErfassungsFormularSteuerung>;
    formRef?: { current: FormInstance<Werte> | null };
    speicherung?: Speicherung;
    rueckfrageTitel?: ReactNode;
  }) {
    const [form] = Form.useForm<Werte>();
    if (props.formRef) props.formRef.current = form;
    return (
      <ErfassungsFormular<Werte>
        form={form}
        onErfassen={props.onErfassen ?? vi.fn().mockResolvedValue(undefined)}
        onFertig={() => {}}
        onAbbrechen={props.onAbbrechen ?? (() => {})}
        serie={props.serie}
        uebernahme={props.uebernahme}
        steuerungRef={props.steuerungRef}
        speicherung={props.speicherung}
        rueckfrageTitel={props.rueckfrageTitel}
      >
        <Form.Item label="Ort" name="ort">
          <Input />
        </Form.Item>
        <Form.Item label="Melder" name="melder">
          <Input />
        </Form.Item>
      </ErfassungsFormular>
    );
  }

  /** Offene Rückfrage; antd schließt im jsdom animiert und hängt dann `ant-zoom-leave` an. */
  const rueckfrage = () => {
    const d = screen.queryByRole('dialog', { name: 'Eingaben verwerfen?' });
    return d && !d.classList.contains('ant-zoom-leave') ? d : null;
  };

  it('ohne Änderung schließt Abbrechen sofort und still', async () => {
    const onAbbrechen = vi.fn();
    renderMitProviders(<RueckfrageHarness onAbbrechen={onAbbrechen} />);
    await userEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(onAbbrechen).toHaveBeenCalledTimes(1);
    expect(rueckfrage()).toBeNull();
  });

  it('mit Änderung fragt Abbrechen nach; „Weiter bearbeiten“ behält die Werte', async () => {
    const onAbbrechen = vi.fn();
    renderMitProviders(<RueckfrageHarness onAbbrechen={onAbbrechen} />);
    const nutzer = userEvent.setup();
    await nutzer.type(screen.getByLabelText('Ort'), 'Brücke');
    await nutzer.click(screen.getByRole('button', { name: 'Abbrechen' }));

    expect(await screen.findByRole('dialog', { name: 'Eingaben verwerfen?' })).toBeInTheDocument();
    expect(onAbbrechen).not.toHaveBeenCalled();

    await nutzer.click(screen.getByRole('button', { name: 'Weiter bearbeiten' }));
    await waitFor(() => expect(rueckfrage()).toBeNull());
    expect(screen.getByLabelText('Ort')).toHaveValue('Brücke');
    expect(onAbbrechen).not.toHaveBeenCalled();
  });

  it('„Verwerfen“ leert und meldet den Abbruch', async () => {
    const onAbbrechen = vi.fn();
    renderMitProviders(<RueckfrageHarness onAbbrechen={onAbbrechen} />);
    const nutzer = userEvent.setup();
    await nutzer.type(screen.getByLabelText('Ort'), 'Brücke');
    await nutzer.click(screen.getByRole('button', { name: 'Abbrechen' }));
    await nutzer.click(await screen.findByRole('button', { name: 'Verwerfen' }));

    expect(onAbbrechen).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('Ort')).toHaveValue('');
  });

  it('nennt den Titel des Dialogs im Text der Rückfrage', async () => {
    renderMitProviders(<RueckfrageHarness rueckfrageTitel="Vermisst melden" />);
    const nutzer = userEvent.setup();
    await nutzer.type(screen.getByLabelText('Ort'), 'Brücke');
    await nutzer.click(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(
      await screen.findByText('Die Eingaben in „Vermisst melden“ gehen verloren.'),
    ).toBeInTheDocument();
  });

  it('der Fokus steht in der Rückfrage auf „Weiter bearbeiten“ und kehrt danach ins Feld zurück', async () => {
    renderMitProviders(<RueckfrageHarness />);
    const nutzer = userEvent.setup();
    const melder = screen.getByLabelText('Melder');
    await nutzer.type(melder, 'Florian');
    await act(async () => {
      fireEvent.keyDown(melder, { key: 'Escape' });
    });

    const weiter = await screen.findByRole('button', { name: 'Weiter bearbeiten' });
    await waitFor(() => expect(document.activeElement).toBe(weiter));
    await nutzer.click(weiter);
    await waitFor(() => expect(document.activeElement).toBe(melder));
  });

  it('getippt und wieder gelöscht gilt als unverändert', async () => {
    const onAbbrechen = vi.fn();
    renderMitProviders(<RueckfrageHarness onAbbrechen={onAbbrechen} />);
    const nutzer = userEvent.setup();
    await nutzer.type(screen.getByLabelText('Ort'), 'x{Backspace}');
    await nutzer.click(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(rueckfrage()).toBeNull();
    expect(onAbbrechen).toHaveBeenCalledTimes(1);
  });

  it('setFieldsValue allein fragt nicht', async () => {
    const onAbbrechen = vi.fn();
    const formRef: { current: FormInstance<Werte> | null } = { current: null };
    renderMitProviders(<RueckfrageHarness onAbbrechen={onAbbrechen} formRef={formRef} />);
    act(() => {
      formRef.current!.setFieldsValue({ ort: 'Vorbelegt' });
    });
    await userEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(rueckfrage()).toBeNull();
    expect(onAbbrechen).toHaveBeenCalledTimes(1);
  });

  it('nach einem Serien-Speichern mit „Werte behalten“ fragt Abbrechen nicht', async () => {
    const onAbbrechen = vi.fn();
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    renderMitProviders(
      <RueckfrageHarness
        serie
        uebernahme={['ort']}
        onErfassen={onErfassen}
        onAbbrechen={onAbbrechen}
      />,
    );
    const nutzer = userEvent.setup();
    await nutzer.click(screen.getByRole('checkbox', { name: 'Werte behalten' }));
    await nutzer.type(screen.getByLabelText('Ort'), 'Brücke');
    await nutzer.click(screen.getByRole('button', { name: /Speichern und nächste/ }));
    await waitFor(() => expect(onErfassen).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByLabelText('Ort')).toHaveValue('Brücke'));

    await nutzer.click(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(rueckfrage()).toBeNull();
    expect(onAbbrechen).toHaveBeenCalledTimes(1);
  });

  it('Escape in der Rückfrage schließt nur die Rückfrage', async () => {
    const onAbbrechen = vi.fn();
    renderMitProviders(<RueckfrageHarness onAbbrechen={onAbbrechen} />);
    const nutzer = userEvent.setup();
    await nutzer.type(screen.getByLabelText('Ort'), 'Brücke');
    await nutzer.click(screen.getByRole('button', { name: 'Abbrechen' }));
    const weiter = await screen.findByRole('button', { name: 'Weiter bearbeiten' });
    await waitFor(() => expect(document.activeElement).toBe(weiter));

    await nutzer.keyboard('{Escape}');

    await waitFor(() => expect(rueckfrage()).toBeNull());
    // Keine zweite Rückfrage hinterher.
    await new Promise((r) => setTimeout(r, 50));
    expect(rueckfrage()).toBeNull();
    expect(screen.getByLabelText('Ort')).toHaveValue('Brücke');
    expect(onAbbrechen).not.toHaveBeenCalled();
  });

  it('Strg+Enter bei offener Rückfrage speichert nicht', async () => {
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    renderMitProviders(<RueckfrageHarness serie onErfassen={onErfassen} />);
    const nutzer = userEvent.setup();
    await nutzer.type(screen.getByLabelText('Ort'), 'Brücke');
    await nutzer.click(screen.getByRole('button', { name: 'Abbrechen' }));
    const weiter = await screen.findByRole('button', { name: 'Weiter bearbeiten' });
    await waitFor(() => expect(document.activeElement).toBe(weiter));

    await nutzer.keyboard('{Control>}{Enter}{/Control}');

    await new Promise((r) => setTimeout(r, 50));
    expect(onErfassen).not.toHaveBeenCalled();
    expect(rueckfrage()).not.toBeNull();
  });

  it('Escape schließt die Rückfrage auch mit dem Fokus auf ihrem Rahmen', async () => {
    renderMitProviders(<RueckfrageHarness />);
    const nutzer = userEvent.setup();
    await nutzer.type(screen.getByLabelText('Ort'), 'Brücke');
    await nutzer.click(screen.getByRole('button', { name: 'Abbrechen' }));
    const offen = await screen.findByRole('dialog', { name: 'Eingaben verwerfen?' });
    const rahmen = offen.closest<HTMLElement>('.ant-modal-wrap');
    expect(rahmen).not.toBeNull();
    fireEvent.keyDown(rahmen!, { key: 'Escape' });

    await waitFor(() => expect(rueckfrage()).toBeNull());
    expect(screen.getByLabelText('Ort')).toHaveValue('Brücke');
  });

  it('ein Speichern, das während der offenen Rückfrage gelingt, schließt sie mit', async () => {
    let freigeben!: () => void;
    const antwort = new Promise<void>((r) => {
      freigeben = r;
    });
    const onAbbrechen = vi.fn();
    renderMitProviders(
      <RueckfrageHarness serie onErfassen={vi.fn(() => antwort)} onAbbrechen={onAbbrechen} />,
    );
    const nutzer = userEvent.setup();
    await nutzer.type(screen.getByLabelText('Ort'), 'Brücke');
    await nutzer.click(screen.getByRole('button', { name: /Speichern und nächste/ }));
    await nutzer.click(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(await screen.findByRole('dialog', { name: 'Eingaben verwerfen?' })).toBeInTheDocument();

    await act(async () => {
      freigeben();
      await antwort;
    });

    // Gespeichert ist nichts mehr zu verwerfen: die Rückfrage geht, der Abbruch bleibt aus.
    await waitFor(() => expect(rueckfrage()).toBeNull());
    expect(onAbbrechen).not.toHaveBeenCalled();
  });

  it('der äußere Abbruch über steuerungRef fragt bei Änderung ebenso nach', async () => {
    const onAbbrechen = vi.fn();
    const steuerung = createRef<ErfassungsFormularSteuerung>();
    renderMitProviders(<RueckfrageHarness onAbbrechen={onAbbrechen} steuerungRef={steuerung} />);
    await userEvent.type(screen.getByLabelText('Ort'), 'Brücke');
    await act(async () => {
      steuerung.current?.abbrechen();
    });
    expect(await screen.findByRole('dialog', { name: 'Eingaben verwerfen?' })).toBeInTheDocument();
    expect(onAbbrechen).not.toHaveBeenCalled();
  });

  it('während des Speicherns fragt und schließt der Abbruch nicht', async () => {
    const onAbbrechen = vi.fn();
    const steuerung = createRef<ErfassungsFormularSteuerung>();
    const speicherung: Speicherung = { isPending: true, error: null, reset: vi.fn() };
    renderMitProviders(
      <RueckfrageHarness
        onAbbrechen={onAbbrechen}
        steuerungRef={steuerung}
        speicherung={speicherung}
      />,
    );
    await userEvent.type(screen.getByLabelText('Ort'), 'Brücke');
    await act(async () => {
      steuerung.current?.abbrechen();
    });
    expect(rueckfrage()).toBeNull();
    expect(onAbbrechen).not.toHaveBeenCalled();
  });
});

/** Zwei Pflichtfelder, dazu ein Abbrechen-Weg und ein Mitschnitt des Rollens (LLH-1759). */
function ZweiPflichtHarness(props: {
  onErfassen?: (w: Werte) => Promise<unknown>;
  onAbbrechen?: () => void;
  zusammenfassung?: ReactNode;
  onPruefungGescheitert?: (felder: string[]) => void;
  onRollen?: (...args: unknown[]) => void;
}) {
  const [form] = Form.useForm<Werte>();
  // antd rollt über `scroll-into-view-if-needed`, das jsdom nicht abbildet; gemessen wird deshalb
  // der Aufruf am Formular, das echte Rollen samt Fokus läuft weiter.
  const echt = useRef(form.scrollToField);
  form.scrollToField = (...args: Parameters<typeof form.scrollToField>) => {
    props.onRollen?.(...args);
    echt.current(...args);
  };
  return (
    <ErfassungsFormular<Werte>
      form={form}
      onErfassen={props.onErfassen ?? vi.fn().mockResolvedValue(undefined)}
      onFertig={() => {}}
      onAbbrechen={props.onAbbrechen ?? (() => {})}
      zusammenfassung={props.zusammenfassung}
      onPruefungGescheitert={props.onPruefungGescheitert}
    >
      <Form.Item
        label="Ort"
        name="ort"
        rules={[{ required: true, message: 'Ort ist erforderlich' }]}
      >
        <Input />
      </Form.Item>
      <Form.Item
        label="Melder"
        name="melder"
        rules={[{ required: true, message: 'Melder ist erforderlich' }]}
      >
        <Input />
      </Form.Item>
    </ErfassungsFormular>
  );
}

describe('ErfassungsFormular — Prüfung gescheitert (LLH-1759)', () => {
  const pruefzeile = () => document.querySelector('[data-lfh="erfassung-pruefung"]');

  it('rollt zum ersten fehlerhaften Feld und fokussiert es', async () => {
    const rollen = vi.fn();
    renderMitProviders(<ZweiPflichtHarness onRollen={rollen} />);
    // Der Klick nimmt den Fokus vom Startfeld: geprüft wird, dass die Prüfung ihn zurücksetzt.
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(rollen).toHaveBeenCalled());
    expect(rollen).toHaveBeenCalledWith(
      ['ort'],
      expect.objectContaining({ block: 'center', focus: true }),
    );
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Ort')));
  });

  it('nennt die Fehler am Knopf', async () => {
    renderMitProviders(<ZweiPflichtHarness zusammenfassung="1 Meldung" />);
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(pruefzeile()).not.toBeNull());
    expect(pruefzeile()).toHaveTextContent('Ort ist erforderlich');
    expect(pruefzeile()).toHaveTextContent('Melder ist erforderlich');
    expect(pruefzeile()!.closest('[aria-live]')).toHaveAttribute('aria-live', 'polite');
    const beschreibung = screen
      .getByRole('button', { name: 'Erfassen' })
      .getAttribute('aria-describedby');
    expect(beschreibung?.split(' ')).toContain(pruefzeile()!.id);
    // Die Zusammenfassung bleibt Teil der Beschreibung.
    expect(beschreibung?.split(' ')).toHaveLength(2);
  });

  it('die Zeile verschwindet, sobald die Felder stimmen', async () => {
    renderMitProviders(<ZweiPflichtHarness />);
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(pruefzeile()).not.toBeNull());
    await userEvent.type(screen.getByLabelText('Ort'), 'Halle 3');
    await waitFor(() => expect(pruefzeile()).not.toHaveTextContent('Ort ist erforderlich'));
    expect(pruefzeile()).toHaveTextContent('Melder ist erforderlich');
    await userEvent.type(screen.getByLabelText('Melder'), 'RTW 2');
    await waitFor(() => expect(pruefzeile()).toBeNull());
  });

  it('Abbrechen räumt die Zeile', async () => {
    renderMitProviders(<ZweiPflichtHarness />);
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(pruefzeile()).not.toBeNull());
    await userEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() => expect(pruefzeile()).toBeNull());
  });

  it('ruft onPruefungGescheitert vor dem Rollen', async () => {
    const reihenfolge: string[] = [];
    renderMitProviders(
      <ZweiPflichtHarness
        onPruefungGescheitert={() => reihenfolge.push('gescheitert')}
        onRollen={() => reihenfolge.push('rollen')}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(reihenfolge).toContain('rollen'));
    expect(reihenfolge[0]).toBe('gescheitert');
  });
});

describe('ErfassungsFormular — Rückfrage vor dem Absenden (LLH-2423)', () => {
  it('hält das Absenden zurück, solange `vorAbsenden` ablehnt, und sendet danach einmal', async () => {
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    const onFertig = vi.fn();
    const vorAbsenden = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
    renderMitProviders(
      <Harness onErfassen={onErfassen} onFertig={onFertig} vorAbsenden={vorAbsenden} />,
    );
    const nutzer = userEvent.setup();

    await nutzer.type(screen.getByLabelText('Ort'), 'Fundort');
    await nutzer.click(screen.getByRole('button', { name: 'Erfassen' }));

    await waitFor(() => expect(vorAbsenden).toHaveBeenCalledTimes(1));
    expect(vorAbsenden).toHaveBeenCalledWith(expect.objectContaining({ ort: 'Fundort' }));
    expect(onErfassen).not.toHaveBeenCalled();
    expect(onFertig).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Ort')).toHaveValue('Fundort');

    await nutzer.click(screen.getByRole('button', { name: 'Erfassen' }));

    await waitFor(() => expect(onFertig).toHaveBeenCalledTimes(1));
    expect(onErfassen).toHaveBeenCalledTimes(1);
    expect(onErfassen).toHaveBeenCalledWith(expect.objectContaining({ ort: 'Fundort' }));
  });

  it('prüft erst die Felder: ohne Pflichtangabe wird `vorAbsenden` nicht gefragt', async () => {
    const vorAbsenden = vi.fn().mockReturnValue(true);
    renderMitProviders(
      <PflichtHarness
        onErfassen={vi.fn().mockResolvedValue(undefined)}
        onFertig={vi.fn()}
        vorAbsenden={vorAbsenden}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));

    await waitFor(() => expect(screen.getByText('Ort ist Pflicht')).toBeInTheDocument());
    expect(vorAbsenden).not.toHaveBeenCalled();
  });

  it('ein zurückgehaltener Serienlauf färbt das nächste Absenden nicht', async () => {
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    const onFertig = vi.fn();
    const vorAbsenden = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
    renderMitProviders(
      <PflichtHarness onErfassen={onErfassen} onFertig={onFertig} vorAbsenden={vorAbsenden} />,
    );
    const nutzer = userEvent.setup();

    await nutzer.type(screen.getByLabelText('Ort'), 'Brücke');
    await nutzer.click(screen.getByRole('button', { name: 'Speichern und nächste' }));
    await waitFor(() => expect(vorAbsenden).toHaveBeenCalledTimes(1));
    expect(onErfassen).not.toHaveBeenCalled();

    await nutzer.click(screen.getByRole('button', { name: 'Erfassen' }));

    await waitFor(() => expect(onFertig).toHaveBeenCalledTimes(1));
    expect(onErfassen).toHaveBeenCalledTimes(1);
  });

  it('eine zurückgehaltene Nebenaktion färbt das nächste Absenden nicht', async () => {
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    const onFertig = vi.fn();
    const vorAbsenden = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
    renderMitProviders(
      <Harness
        onErfassen={onErfassen}
        onFertig={onFertig}
        vorAbsenden={vorAbsenden}
        nebenaktionen={[{ schluessel: 'rtw', text: 'RTW nötig' }]}
      />,
    );
    const nutzer = userEvent.setup();

    await nutzer.type(screen.getByLabelText('Ort'), 'Brücke');
    await nutzer.click(screen.getByRole('button', { name: 'RTW nötig' }));
    await waitFor(() => expect(vorAbsenden).toHaveBeenCalledTimes(1));
    expect(onErfassen).not.toHaveBeenCalled();

    await nutzer.click(screen.getByRole('button', { name: 'Erfassen' }));

    await waitFor(() => expect(onFertig).toHaveBeenCalledTimes(1));
    // Ohne zweites Argument: der Primärknopf sendet nicht als die zurückgehaltene Nebenaktion.
    expect(onErfassen.mock.calls).toEqual([[expect.objectContaining({ ort: 'Brücke' })]]);
  });

  it('eine gehaltene Enter-Taste bestätigt die Rückfrage nicht', async () => {
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    const onFertig = vi.fn();
    const vorAbsenden = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
    renderMitProviders(
      <Harness onErfassen={onErfassen} onFertig={onFertig} vorAbsenden={vorAbsenden} />,
    );
    const nutzer = userEvent.setup();

    await nutzer.type(screen.getByLabelText('Ort'), 'Fundort');
    // Gehalten: ein Druck und drei Wiederholungen (`repeat`), dann losgelassen.
    await nutzer.keyboard('{Enter>4/}');

    await waitFor(() => expect(vorAbsenden).toHaveBeenCalledTimes(1));
    expect(onErfassen).not.toHaveBeenCalled();

    // Der zweite, eigene Druck sendet.
    await nutzer.keyboard('{Enter}');

    await waitFor(() => expect(onFertig).toHaveBeenCalledTimes(1));
    expect(onErfassen).toHaveBeenCalledTimes(1);
  });
});
