import { describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { neuerQueryClient, renderMitProviders } from '../test/utils';
import SprechgruppenPicker from './SprechgruppenPicker';
import type { Sprechgruppe } from '../api/types';
import { ApiError } from '../api/client';
import { einsatzKeys } from '../api/queryKeys';
import { einsatzFixture } from '../test/fixtures';
import { rechteFuer } from '../test/rechte';

vi.mock('../api/sprechgruppen', () => ({
  listeEinsatzSprechgruppen: vi.fn(),
  legeEinsatzSprechgruppeAn: vi.fn(),
}));

import { listeEinsatzSprechgruppen, legeEinsatzSprechgruppeAn } from '../api/sprechgruppen';

const MOCK_LISTE: Sprechgruppe[] = [
  {
    id: 1,
    einsatz_id: null,
    einsatz_lokal: false,
    bezeichnung: '412',
    betriebsart: 'TMO',
    hinweis: null,
    aktiv: true,
    sortier: 1,
  },
  {
    id: 2,
    einsatz_id: null,
    einsatz_lokal: false,
    bezeichnung: 'DMO 31',
    betriebsart: 'DMO',
    hinweis: null,
    aktiv: true,
    sortier: 2,
  },
];

describe('SprechgruppenPicker', () => {
  it('listet Sprechgruppen im Multi-Select und meldet die Auswahl', async () => {
    vi.mocked(listeEinsatzSprechgruppen).mockResolvedValue(MOCK_LISTE);

    const onChange = vi.fn();
    renderMitProviders(<SprechgruppenPicker einsatzId={5} value={[]} onChange={onChange} />);

    // Multi-Select öffnen (einzige combobox, solange das Anlegen-Formular zu ist)
    const select = screen.getByRole('combobox');
    await userEvent.click(select);

    // Optionen erscheinen erst beim Öffnen; '412' anklicken → ids = [1]
    await userEvent.click(await screen.findByText('412'));
    expect(onChange).toHaveBeenCalledWith([1]);
  });

  it('filtert die Optionen beim Tippen nach Label (optionFilterProp im showSearch-Objekt, LFH-169)', async () => {
    vi.mocked(listeEinsatzSprechgruppen).mockResolvedValue(MOCK_LISTE);
    renderMitProviders(<SprechgruppenPicker einsatzId={5} value={[]} onChange={vi.fn()} />);

    const select = screen.getByRole('combobox');
    await userEvent.click(select);
    // Vor dem Tippen sind beide Sprechgruppen als Option sichtbar.
    expect(await screen.findByText('412')).toBeInTheDocument();
    expect(screen.getByText('DMO 31')).toBeInTheDocument();

    // Tippen filtert per Label: '412' matcht nur die eine Option, 'DMO 31' verschwindet.
    await userEvent.type(select, '412');
    expect(await screen.findByText('412')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('DMO 31')).not.toBeInTheDocument());
  });

  it('legt eine einsatz-lokale Sprechgruppe an und hakt sie an (ohne Form-Submit/Reload)', async () => {
    vi.mocked(listeEinsatzSprechgruppen).mockResolvedValue(MOCK_LISTE);
    const neueSprechgruppe: Sprechgruppe = {
      id: 9,
      einsatz_id: 5,
      einsatz_lokal: true,
      bezeichnung: 'Sonder 1',
      betriebsart: 'DMO',
      hinweis: null,
      aktiv: true,
      sortier: 10,
    };
    vi.mocked(legeEinsatzSprechgruppeAn).mockResolvedValue(neueSprechgruppe);

    const onChange = vi.fn();
    renderMitProviders(<SprechgruppenPicker einsatzId={5} value={[]} onChange={onChange} />);

    // Inline-Anlegen aufklappen
    await userEvent.click(
      await screen.findByRole('button', { name: /neue sprechgruppe anlegen/i }),
    );

    // Bezeichnung eingeben
    await userEvent.type(screen.getByLabelText('Neue Bezeichnung'), 'Sonder 1');

    // Betriebsart wählen: zweite combobox (nach dem Multi-Select) öffnen, Option 'DMO' klicken
    const comboboxen = screen.getAllByRole('combobox');
    await userEvent.click(comboboxen[1]); // [0] = Multi-Select, [1] = Betriebsart
    // Den Options-CONTENT-Knoten klicken (der role=option-Wrapper committet in antd nicht zuverlässig)
    const dmoOption = await screen.findByText(
      (_, el) => el?.className === 'ant-select-item-option-content' && el?.textContent === 'DMO',
    );
    await userEvent.click(dmoOption);

    // Anlegen (reiner onClick-Button, kein Submit)
    await userEvent.click(screen.getByRole('button', { name: /^anlegen$/i }));

    await waitFor(() => {
      expect(legeEinsatzSprechgruppeAn).toHaveBeenCalledWith(5, {
        bezeichnung: 'Sonder 1',
        betriebsart: 'DMO',
      });
      expect(onChange).toHaveBeenCalledWith(expect.arrayContaining([9]));
    });
  });

  // Anlegen fordert am Server `fernmeldewesen:write` (LLH-2282): wer nur die Einheiten schreibt,
  // wählt aus, legt aber keine Sprechgruppe an.
  describe('Anlegen folgt dem Recht im Fernmeldewesen (LLH-2282)', () => {
    function mitEinsatz(meine_rechte: string[]) {
      const client = neuerQueryClient();
      client.setQueryData(einsatzKeys.einsatz(5), einsatzFixture({ id: 5, meine_rechte }));
      return client;
    }

    it('eigene Rolle ohne Fernmeldewesen: „neue Sprechgruppe anlegen“ gesperrt mit Grund', async () => {
      vi.mocked(listeEinsatzSprechgruppen).mockResolvedValue(MOCK_LISTE);
      renderMitProviders(<SprechgruppenPicker einsatzId={5} value={[]} onChange={vi.fn()} />, {
        client: mitEinsatz(['module:einheiten:write']),
      });
      const knopf = await screen.findByRole('button', { name: /neue sprechgruppe anlegen/i });
      expect(knopf).toBeDisabled();
      expect(knopf).toHaveAttribute('title', 'Keine Berechtigung');
    });

    it('Führungspersonal legt wie vorher an', async () => {
      vi.mocked(listeEinsatzSprechgruppen).mockResolvedValue(MOCK_LISTE);
      renderMitProviders(<SprechgruppenPicker einsatzId={5} value={[]} onChange={vi.fn()} />, {
        client: mitEinsatz(rechteFuer('fuehrungspersonal')),
      });
      expect(
        await screen.findByRole('button', { name: /neue sprechgruppe anlegen/i }),
      ).toBeEnabled();
    });
  });

  /** Öffnet die Anlegen-Zeile, füllt sie und legt an. */
  async function legeSonderAn(bezeichnung = 'Sonder 1', betriebsart = 'DMO') {
    await userEvent.click(
      await screen.findByRole('button', { name: /neue sprechgruppe anlegen/i }),
    );
    await userEvent.type(screen.getByLabelText('Neue Bezeichnung'), bezeichnung);
    await userEvent.click(screen.getAllByRole('combobox')[1]);
    await userEvent.click(
      await screen.findByText(
        (_, el) =>
          el?.className === 'ant-select-item-option-content' && el?.textContent === betriebsart,
      ),
    );
    await userEvent.click(screen.getByRole('button', { name: /^anlegen$/i }));
  }

  describe('Name einer vorhandenen Sprechgruppe (LLH-1645)', () => {
    it('wählt die Katalog-Sprechgruppe aus, statt eine Einsatz-Sprechgruppe anzulegen', async () => {
      vi.mocked(listeEinsatzSprechgruppen).mockResolvedValue(MOCK_LISTE);
      const onChange = vi.fn();
      renderMitProviders(<SprechgruppenPicker einsatzId={5} value={[2]} onChange={onChange} />);
      await legeSonderAn(' 412 ', 'TMO');

      await waitFor(() => expect(onChange).toHaveBeenCalledWith([2, 1]));
      expect(legeEinsatzSprechgruppeAn).not.toHaveBeenCalled();
      expect(screen.queryByLabelText('Neue Bezeichnung')).toBeNull();
      expect(await screen.findByText('Sprechgruppe „412" ausgewählt')).toBeInTheDocument();
    });

    it('Altbestand: nimmt die lokale, ohne die Katalogzeile neu in den Einsatz zu holen', async () => {
      const paar = [...MOCK_LISTE, { ...MOCK_LISTE[0], id: 7, einsatz_id: 5, einsatz_lokal: true }];
      vi.mocked(listeEinsatzSprechgruppen).mockResolvedValue(paar);
      const onChange = vi.fn();
      renderMitProviders(<SprechgruppenPicker einsatzId={5} value={[]} onChange={onChange} />);
      await legeSonderAn('412', 'TMO');
      await waitFor(() => expect(onChange).toHaveBeenCalledWith([7]));
      expect(legeEinsatzSprechgruppeAn).not.toHaveBeenCalled();
    });

    it('Altbestand: eine schon gewählte Sprechgruppe des Paars bleibt allein', async () => {
      const paar = [...MOCK_LISTE, { ...MOCK_LISTE[0], id: 7, einsatz_id: 5, einsatz_lokal: true }];
      vi.mocked(listeEinsatzSprechgruppen).mockResolvedValue(paar);
      const onChange = vi.fn();
      renderMitProviders(<SprechgruppenPicker einsatzId={5} value={[1]} onChange={onChange} />);
      await legeSonderAn('412', 'TMO');
      expect(await screen.findByText('Sprechgruppe „412" ausgewählt')).toBeInTheDocument();
      expect(onChange).not.toHaveBeenCalled();
      expect(legeEinsatzSprechgruppeAn).not.toHaveBeenCalled();
    });

    it('sperrt „Anlegen“, solange die Liste lädt', async () => {
      vi.mocked(listeEinsatzSprechgruppen).mockImplementation(() => new Promise(() => {}));
      renderMitProviders(<SprechgruppenPicker einsatzId={5} value={[]} onChange={vi.fn()} />);
      await legeSonderAn('412', 'TMO');
      expect(screen.getByRole('button', { name: /^anlegen$/i })).toBeDisabled();
      expect(legeEinsatzSprechgruppeAn).not.toHaveBeenCalled();
    });

    it('legt bei anderer Betriebsart an', async () => {
      vi.mocked(listeEinsatzSprechgruppen).mockResolvedValue(MOCK_LISTE);
      vi.mocked(legeEinsatzSprechgruppeAn).mockImplementation(() => new Promise(() => {}));
      renderMitProviders(<SprechgruppenPicker einsatzId={5} value={[]} onChange={vi.fn()} />);
      await legeSonderAn('412', 'DMO');

      await waitFor(() =>
        expect(legeEinsatzSprechgruppeAn).toHaveBeenCalledWith(5, {
          bezeichnung: '412',
          betriebsart: 'DMO',
        }),
      );
    });

    it('nennt die Ablehnung des Servers, wenn der Katalog den Namen außerhalb der Auswahl trägt', async () => {
      // Deaktivierte Katalog-Sprechgruppe, die der Einsatz noch nutzt: nicht in der Auswahl.
      vi.mocked(listeEinsatzSprechgruppen).mockResolvedValue(MOCK_LISTE);
      vi.mocked(legeEinsatzSprechgruppeAn).mockRejectedValue(
        new ApiError(409, 'Sprechgruppe „Sonder 1“ (DMO) steht schon im Katalog'),
      );
      renderMitProviders(<SprechgruppenPicker einsatzId={5} value={[]} onChange={vi.fn()} />);
      await legeSonderAn();

      const grund = await screen.findByRole('alert');
      expect(grund).toHaveTextContent('Sprechgruppe nicht angelegt');
      expect(grund).toHaveTextContent('Sprechgruppe „Sonder 1“ (DMO) steht schon im Katalog');
      expect(screen.getByLabelText('Neue Bezeichnung')).toHaveValue('Sonder 1');
    });
  });

  describe('Ablehnung am Ort (LFH-1077)', () => {
    it('zeigt den Grund unter der Zeile, die Eingabe bleibt, kein Toast', async () => {
      vi.mocked(listeEinsatzSprechgruppen).mockResolvedValue(MOCK_LISTE);
      vi.mocked(legeEinsatzSprechgruppeAn).mockRejectedValue(
        new ApiError(409, 'Bezeichnung schon vergeben'),
      );
      renderMitProviders(<SprechgruppenPicker einsatzId={5} value={[]} onChange={vi.fn()} />);
      await legeSonderAn();

      const grund = await screen.findByRole('alert');
      expect(grund).toHaveTextContent('Sprechgruppe nicht angelegt');
      expect(grund).toHaveTextContent('Bezeichnung schon vergeben');
      expect(screen.getByLabelText('Neue Bezeichnung')).toHaveValue('Sonder 1');
      expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
    });

    it('räumt den Grund beim nächsten Anlegen', async () => {
      vi.mocked(listeEinsatzSprechgruppen).mockResolvedValue(MOCK_LISTE);
      vi.mocked(legeEinsatzSprechgruppeAn)
        .mockRejectedValueOnce(new ApiError(409, 'Bezeichnung schon vergeben'))
        .mockImplementationOnce(() => new Promise(() => {}));
      renderMitProviders(<SprechgruppenPicker einsatzId={5} value={[]} onChange={vi.fn()} />);
      await legeSonderAn();
      await screen.findByText('Bezeichnung schon vergeben');

      await userEvent.click(screen.getByRole('button', { name: /^anlegen$/i }));
      await waitFor(() => expect(legeEinsatzSprechgruppeAn).toHaveBeenCalledTimes(2));
      expect(screen.queryByText('Bezeichnung schon vergeben')).toBeNull();
    });

    it('sperrt Abbrechen, solange das Anlegen läuft', async () => {
      vi.mocked(listeEinsatzSprechgruppen).mockResolvedValue(MOCK_LISTE);
      vi.mocked(legeEinsatzSprechgruppeAn).mockImplementation(() => new Promise(() => {}));
      renderMitProviders(<SprechgruppenPicker einsatzId={5} value={[]} onChange={vi.fn()} />);
      await legeSonderAn();

      await waitFor(() => expect(screen.getByRole('button', { name: 'Abbrechen' })).toBeDisabled());
    });

    it('zeigt nach Abbrechen und erneutem Öffnen keinen alten Grund', async () => {
      vi.mocked(listeEinsatzSprechgruppen).mockResolvedValue(MOCK_LISTE);
      vi.mocked(legeEinsatzSprechgruppeAn).mockRejectedValue(
        new ApiError(409, 'Bezeichnung schon vergeben'),
      );
      renderMitProviders(<SprechgruppenPicker einsatzId={5} value={[]} onChange={vi.fn()} />);
      await legeSonderAn();
      await screen.findByText('Bezeichnung schon vergeben');

      await userEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
      await userEvent.click(screen.getByRole('button', { name: /neue sprechgruppe anlegen/i }));
      expect(screen.getByLabelText('Neue Bezeichnung')).toHaveValue('');
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('meldet eine Ablehnung aus dem vorigen Einsatz nicht im neuen', async () => {
      vi.mocked(listeEinsatzSprechgruppen).mockResolvedValue(MOCK_LISTE);
      let lehneAb: (e: Error) => void = () => {};
      vi.mocked(legeEinsatzSprechgruppeAn).mockImplementation(
        () => new Promise((_r, reject) => (lehneAb = reject)),
      );
      const client = neuerQueryClient();
      const { rerender } = renderMitProviders(
        <SprechgruppenPicker einsatzId={5} value={[]} onChange={vi.fn()} />,
        { client },
      );
      await legeSonderAn();
      await waitFor(() => expect(legeEinsatzSprechgruppeAn).toHaveBeenCalledTimes(1));

      rerender(<SprechgruppenPicker einsatzId={6} value={[]} onChange={vi.fn()} />);
      act(() => lehneAb(new ApiError(409, 'Bezeichnung schon vergeben')));
      // Erst prüfen, wenn die Ablehnung angekommen ist und die Beobachter sie gesehen haben.
      await waitFor(() =>
        expect(client.getMutationCache().getAll()[0]?.state.status).toBe('error'),
      );
      await act(() => new Promise((r) => setTimeout(r, 20)));
      expect(screen.queryByRole('alert')).toBeNull();
    });
  });
});
