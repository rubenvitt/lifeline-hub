import { Form, Input } from 'antd';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ErfassungsFormular, ErfassungsModal, type Nebenaktion } from './Erfassung';
import { Feld } from './instrument';
import { CommandPaletteProvider } from '../command-palette/CommandPaletteProvider';
import { renderMitProviders } from '../test/utils';
import type { UngewoehnlichPruefungen } from './ungewoehnlich';

/**
 * Rückfrage bei Ungewöhnlichem in der Erfassungs-Hülle (LLH-2425, `frontend/AGENTS.md`,
 * Bedien-Leitlinie „Drei Sorten Grenze“).
 */
interface Werte {
  menge: string;
  ort?: string;
}

const PRUEFUNGEN: UngewoehnlichPruefungen<Werte> = {
  menge: (wert) => (Number(wert) > 100 ? `ist mit ${wert} ungewöhnlich hoch` : null),
};
const GRUND = 'ist mit 500 ungewöhnlich hoch';

function Harness(props: {
  onErfassen: (w: Werte, aktion?: string) => Promise<unknown>;
  nebenaktionen?: readonly Nebenaktion[];
  pflicht?: boolean;
}) {
  const [form] = Form.useForm<Werte>();
  return (
    <ErfassungsFormular<Werte>
      form={form}
      onErfassen={props.onErfassen}
      onFertig={() => {}}
      nebenaktionen={props.nebenaktionen}
      ungewoehnlich={{ felder: PRUEFUNGEN, verb: 'erfassen' }}
    >
      <Feld<Werte> label="Menge" name="menge">
        <Input />
      </Feld>
      <Feld<Werte>
        label="Ort"
        name="ort"
        rules={props.pflicht ? [{ required: true, message: 'Ort ist Pflicht' }] : undefined}
      >
        <Input />
      </Feld>
    </ErfassungsFormular>
  );
}

function zeige(props: Parameters<typeof Harness>[0]) {
  return renderMitProviders(
    <CommandPaletteProvider>
      <Harness {...props} />
    </CommandPaletteProvider>,
  );
}

const hinweis = () => document.querySelector('[data-ungewoehnlich]');

describe('ErfassungsFormular — Ungewöhnliches fragt einmal nach (LLH-2425)', () => {
  it('der Hinweis steht am Feld, sobald der Wert ungewöhnlich ist', async () => {
    zeige({ onErfassen: vi.fn().mockResolvedValue(undefined) });
    expect(hinweis()).toBeNull();
    await userEvent.type(screen.getByLabelText('Menge'), '500');
    await waitFor(() => expect(hinweis()).toHaveTextContent(GRUND));
    expect(screen.getByLabelText('Menge').closest('.ant-form-item')).toContainElement(
      hinweis() as HTMLElement,
    );
  });

  it('der erste Druck sendet nicht, setzt den Fokus aufs Feld und benennt den Knopf um; der zweite sendet', async () => {
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    zeige({ onErfassen });
    await userEvent.type(screen.getByLabelText('Menge'), '500');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    const trotzdem = await screen.findByRole('button', { name: 'Trotzdem erfassen' });
    expect(onErfassen).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByLabelText('Menge')).toHaveFocus());
    expect(trotzdem.getAttribute('aria-describedby')).toContain((hinweis() as HTMLElement).id);
    await userEvent.click(trotzdem);
    await waitFor(() => expect(onErfassen).toHaveBeenCalledTimes(1));
    expect(onErfassen).toHaveBeenCalledWith({ menge: '500', ort: undefined });
  });

  it('auf einen üblichen Wert korrigiert: Hinweis weg, Knopf wie zuvor, ein Druck sendet', async () => {
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    zeige({ onErfassen });
    const menge = screen.getByLabelText('Menge');
    await userEvent.type(menge, '500');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await screen.findByRole('button', { name: 'Trotzdem erfassen' });
    await userEvent.clear(menge);
    await userEvent.type(menge, '50');
    await waitFor(() => expect(hinweis()).toBeNull());
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(onErfassen).toHaveBeenCalledTimes(1));
  });

  it('ein anderer ungewöhnlicher Wert fragt erneut', async () => {
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    zeige({ onErfassen });
    const menge = screen.getByLabelText('Menge');
    await userEvent.type(menge, '500');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await screen.findByRole('button', { name: 'Trotzdem erfassen' });
    await userEvent.type(menge, '0');
    await userEvent.click(await screen.findByRole('button', { name: 'Erfassen' }));
    expect(onErfassen).not.toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: 'Trotzdem erfassen' })).toBeInTheDocument();
  });

  it('eine rote Regel geht vor: keine Rückfrage, kein Senden', async () => {
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    zeige({ onErfassen, pflicht: true });
    await userEvent.type(screen.getByLabelText('Menge'), '500');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    expect((await screen.findAllByText('Ort ist Pflicht')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Trotzdem erfassen' })).toBeNull();
    expect(onErfassen).not.toHaveBeenCalled();
  });

  it('eine Nebenaktion fragt an; der Hauptknopf danach sendet ohne ihre Aktion', async () => {
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    zeige({ onErfassen, nebenaktionen: [{ schluessel: 'uhs', text: 'Zur UHS' }] });
    await userEvent.type(screen.getByLabelText('Menge'), '500');
    await userEvent.click(screen.getByRole('button', { name: 'Zur UHS' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Trotzdem erfassen' }));
    await waitFor(() => expect(onErfassen).toHaveBeenCalledTimes(1));
    expect(onErfassen.mock.calls[0]).toHaveLength(1);
  });
});

function ModalHarness({ onErfassen }: { onErfassen: (w: Werte) => Promise<unknown> }) {
  const [form] = Form.useForm<Werte>();
  const [offen, setOffen] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setOffen(true)}>
        Öffnen
      </button>
      <ErfassungsModal<Werte>
        offen={offen}
        titel="Lieferung"
        form={form}
        initialValues={{ menge: '500' }}
        onErfassen={onErfassen}
        onFertig={() => setOffen(false)}
        onAbbrechen={() => setOffen(false)}
        ungewoehnlich={{ felder: PRUEFUNGEN, verb: 'erfassen' }}
      >
        <Feld<Werte> label="Menge" name="menge">
          <Input />
        </Feld>
      </ErfassungsModal>
    </>
  );
}

describe('ErfassungsModal — die Bestätigung überlebt das Schließen nicht (LLH-2425)', () => {
  it('nach Abbrechen und erneutem Öffnen fragt der erste Druck wieder', async () => {
    const onErfassen = vi.fn().mockResolvedValue(undefined);
    renderMitProviders(
      <CommandPaletteProvider>
        <ModalHarness onErfassen={onErfassen} />
      </CommandPaletteProvider>,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Erfassen' }));
    await screen.findByRole('button', { name: 'Trotzdem erfassen' });
    await userEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    // jsdom beendet antds Schließ-Animation nicht; die Hülle selbst muss die Bestätigung verwerfen.
    await userEvent.click(screen.getByRole('button', { name: 'Öffnen', hidden: true }));
    await userEvent.click(await screen.findByRole('button', { name: 'Erfassen' }));
    expect(await screen.findByRole('button', { name: 'Trotzdem erfassen' })).toBeInTheDocument();
    expect(onErfassen).not.toHaveBeenCalled();
  });
});
