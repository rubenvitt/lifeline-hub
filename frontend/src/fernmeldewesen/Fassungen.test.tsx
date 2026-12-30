import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FernmeldeFassung } from '../api/types';
import { renderMitProviders } from '../test/utils';
import { FASSUNG_OHNE_NETZ, FassungenListe, FassungImKopf, fassungUmfang } from './Fassungen';

function fassung(nummer: number, p: Partial<FernmeldeFassung> = {}): FernmeldeFassung {
  return {
    id: nummer,
    einsatz_id: 7,
    nummer,
    gueltig_ab: '2026-12-14 12:05:00',
    plaene: ['kommunikationsplan', 'funkplan'],
    ausschnitt: null,
    ausschnitt_name: null,
    seit_nummer: null,
    aenderungen: [],
    luecken: 0,
    stand_at: '2026-12-14 12:00:00',
    schema_version: 1,
    erstellt_von: 1,
    erstellt_at: '2026-12-14 12:00:00',
    ...p,
  };
}

describe('fassungUmfang', () => {
  it('nennt Ausschnitt und Pläne', () => {
    expect(fassungUmfang(fassung(3))).toBe('Gesamt · Kommunikationsplan, Funkplan');
    expect(
      fassungUmfang(
        fassung(2, {
          ausschnitt: 'ab-4',
          ausschnitt_name: 'EA 1 Sanitätsdienst',
          plaene: ['kommunikationsplan', 'funkplan', 'skizze'],
        }),
      ),
    ).toBe('EA 1 Sanitätsdienst · alle drei');
    // Im neuen Rahmen gibt der Aufrufer das Komma vor; der Name bleibt, wie er geschrieben ist.
    expect(
      fassungUmfang(fassung(2, { ausschnitt: 'ab-4', ausschnitt_name: 'Deich · Nord' }), ', '),
    ).toBe('Deich · Nord, Kommunikationsplan, Funkplan');
  });
});

describe('FassungImKopf', () => {
  it('Arbeitsstand ohne Fassung sagt das', () => {
    renderMitProviders(
      <FassungImKopf angesehen={null} geltend={null} seitdem={null} stand={null} />,
    );
    expect(screen.getByText('Arbeitsstand, keine Fassung')).toBeInTheDocument();
  });

  it('nennt die geltende Fassung und die Änderungen seitdem', () => {
    renderMitProviders(
      <FassungImKopf angesehen={null} geltend={fassung(3)} seitdem={2} stand={null} />,
    );
    const kopf = document.querySelector('[data-lfh="fassung-kopf"]')!;
    expect(kopf).toHaveTextContent('Fassung');
    expect(kopf).toHaveTextContent('3');
    expect(kopf).toHaveTextContent('seitdem 2 Änderungen');
  });

  it('eine angesehene Fassung führt zurück zum Arbeitsstand', async () => {
    const zurueck = vi.fn();
    renderMitProviders(
      <FassungImKopf
        angesehen={fassung(2)}
        angesehenStatus="abgeloest"
        geltend={null}
        seitdem={null}
        stand={null}
        onZumArbeitsstand={zurueck}
      />,
    );
    expect(screen.getByText(/abgelöst/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Arbeitsstand' }));
    expect(zurueck).toHaveBeenCalled();
  });
});

describe('FassungenListe', () => {
  it('zeigt je Fassung Status und „Ansehen“', async () => {
    const ansehen = vi.fn();
    renderMitProviders(
      <FassungenListe
        fassungen={[fassung(3), fassung(2), fassung(1)]}
        status={
          new Map([
            [3, 'gilt'],
            [2, 'abgeloest'],
            [1, 'abgeloest'],
          ])
        }
        angesehen={undefined}
        onAnsehen={ansehen}
      />,
    );
    const zeilen = document.querySelectorAll('[data-lfh="fassung-zeile"]');
    expect(zeilen).toHaveLength(3);
    expect(zeilen[0]).toHaveTextContent('gilt');
    await userEvent.click(screen.getByRole('button', { name: 'Fassung 2 ansehen' }));
    expect(ansehen).toHaveBeenCalledWith(2);
  });

  it('ohne Netz: nicht vorgehaltene Fassungen tragen den Grund statt „Ansehen“ (LLH-2606)', async () => {
    const ansehen = vi.fn();
    renderMitProviders(
      <FassungenListe
        fassungen={[fassung(3), fassung(2)]}
        status={
          new Map([
            [3, 'gilt'],
            [2, 'abgeloest'],
          ])
        }
        angesehen={undefined}
        nichtGeladen={(n) => n === 2}
        onAnsehen={ansehen}
      />,
    );
    const [geltend, abgeloest] = document.querySelectorAll('[data-lfh="fassung-zeile"]');
    expect(abgeloest).toHaveTextContent(FASSUNG_OHNE_NETZ);
    expect(screen.queryByRole('button', { name: 'Fassung 2 ansehen' })).toBeNull();
    expect(geltend).not.toHaveTextContent(FASSUNG_OHNE_NETZ);
    await userEvent.click(screen.getByRole('button', { name: 'Fassung 3 ansehen' }));
    expect(ansehen).toHaveBeenCalledWith(3);
  });

  it('ohne Fassung steht das', () => {
    renderMitProviders(
      <FassungenListe
        fassungen={[]}
        status={new Map()}
        angesehen={undefined}
        onAnsehen={vi.fn()}
      />,
    );
    expect(screen.getByText('Noch keine Fassung')).toBeInTheDocument();
  });
});
