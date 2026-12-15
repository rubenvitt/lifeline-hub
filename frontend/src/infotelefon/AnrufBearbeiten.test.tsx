import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderMitProviders } from '../test/utils';
import type { InfotelefonAnruf } from '../api/types';
import { alsZeitpunkt } from '../anzeige/zeitEingabe';
import AnrufBearbeiten, { aenderungAus } from './AnrufBearbeiten';
import { geaenderteAngaben } from './FruehereFassungen';

function anruf(teil: Partial<InfotelefonAnruf> = {}): InfotelefonAnruf {
  return {
    id: 7,
    einsatz_id: 1,
    anliegen: 'hinweis',
    status: 'offen',
    notiz: 'Keller voll',
    rueckruf: '0171 000',
    eingang_at: '2026-09-30 10:00:00',
    angelegt_von_id: 1,
    angelegt_at: '2026-09-30 10:00:00',
    fassung: 1,
    ...teil,
  };
}

const speicherung = () => ({ error: null, isPending: false, reset: vi.fn() });

describe('aenderungAus (LLH-2311)', () => {
  it('schickt eine unberührte Uhrzeit so, wie sie gespeichert ist, und die Fassung der Basis', () => {
    const basis = anruf({ fassung: 3 });
    expect(
      aenderungAus(
        {
          anliegen: 'hinweis',
          notiz: ' Keller voll ',
          anrufer_name: '',
          rueckruf: '0171 000',
          eingang: alsZeitpunkt(basis.eingang_at),
        },
        basis,
      ),
    ).toEqual({
      anliegen: 'hinweis',
      notiz: 'Keller voll',
      anrufer_name: '',
      rueckruf: '0171 000',
      eingang_at: '2026-09-30 10:00:00',
      fassung: 3,
    });
  });

  it('schickt eine geänderte Uhrzeit in der Form des Backends', () => {
    const basis = anruf();
    const neu = alsZeitpunkt(basis.eingang_at)!.subtract(5, 'minute');
    expect(aenderungAus({ anliegen: 'hinweis', eingang: neu }, basis).eingang_at).not.toBe(
      basis.eingang_at,
    );
  });
});

describe('geaenderteAngaben (LLH-2311)', () => {
  it('nennt nur die Angaben, die sich unterscheiden; fehlend und leer sind gleich', () => {
    const vorher = anruf({ anrufer_name: undefined });
    expect(geaenderteAngaben(vorher, { ...vorher, anrufer_name: '' })).toEqual([]);
    expect(
      geaenderteAngaben(vorher, { ...vorher, notiz: 'Keller nass', anliegen: 'hilfeangebot' }),
    ).toEqual(['anliegen', 'notiz']);
  });
});

describe('AnrufBearbeiten (LLH-2311)', () => {
  it('ist mit dem Anruf vorbelegt; die Rückrufnummer eines offenen Rückrufs ist Pflicht', async () => {
    const speichern = vi.fn().mockResolvedValue({});
    renderMitProviders(
      <AnrufBearbeiten
        anruf={anruf()}
        speicherung={speicherung()}
        onSpeichern={speichern}
        onSchliessen={vi.fn()}
      />,
    );
    expect(await screen.findByLabelText('Notiz zum Anruf')).toHaveValue('Keller voll');
    await userEvent.clear(screen.getByLabelText('Rückrufnummer'));
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Rückrufnummer fehlt')).toBeInTheDocument();
    expect(speichern).not.toHaveBeenCalled();
  });

  it('eine inzwischen neuere Fassung nennt, wer geändert hat, und übernimmt sie auf Wunsch', async () => {
    const speichern = vi.fn().mockResolvedValue({});
    const s = speicherung();
    const { rerender } = renderMitProviders(
      <AnrufBearbeiten
        anruf={anruf()}
        speicherung={s}
        onSpeichern={speichern}
        onSchliessen={vi.fn()}
      />,
    );
    await screen.findByLabelText('Notiz zum Anruf');
    rerender(
      <AnrufBearbeiten
        anruf={anruf({ fassung: 2, notiz: 'Keller nass', bearbeitet_von_name: 'Disponent 2' })}
        speicherung={s}
        onSpeichern={speichern}
        onSchliessen={vi.fn()}
      />,
    );
    expect(await screen.findByText('Inzwischen von Disponent 2 geändert')).toBeInTheDocument();
    // Bis zur Übernahme arbeitet der Dialog auf der alten Fassung: der Server lehnt ab (409).
    expect(screen.getByLabelText('Notiz zum Anruf')).toHaveValue('Keller voll');
    await userEvent.click(screen.getByRole('button', { name: 'Neuen Stand übernehmen' }));
    await waitFor(() =>
      expect(screen.getByLabelText('Notiz zum Anruf')).toHaveValue('Keller nass'),
    );
    expect(screen.queryByText('Inzwischen von Disponent 2 geändert')).toBeNull();
    expect(s.reset).toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(speichern).toHaveBeenCalledWith(expect.objectContaining({ fassung: 2 })),
    );
  });
});
