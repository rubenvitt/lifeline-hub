import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { useLocation } from 'react-router';
import { renderMitProviders } from '../../test/utils';
import type { Hinweis } from '../meldebild/hinweise';
import EinheitHinweise from './EinheitHinweise';

// Hinweise der Einheit im Arbeitsplatz (LLH-2559, vorher im Seitenblick): jeder mit seinem Ausweg.

const material: Hinweis = {
  art: 'material',
  rolle: 'achtung',
  text: 'Material: Sanitätsrucksack, Desinfektion nötig',
  mittelKey: 'em-3',
};
const ausfall: Hinweis = {
  art: 'ausfall_fahrzeug',
  rolle: 'alarm',
  text: 'KTW 85-2 nicht einsatzbereit',
  mittelKey: 'ef-2',
};
const keine: Hinweis = {
  art: 'rueckmeldung_keine',
  rolle: 'alarm',
  text: 'Keine Rückmeldung',
  mittelKey: null,
};
const dienst: Hinweis = {
  art: 'dienst_zu_lang',
  rolle: 'achtung',
  text: 'Dienst zu lang, 13 h 20 min',
  mittelKey: null,
};

const basis = {
  hinweise: [] as Hinweis[],
  markiert: null,
  rueckmeldungErfassen: null,
  abloesungPlanen: null,
  desinfektionErfassen: () => null,
  postenName: (key: string) => (key === 'em-3' ? 'Sanitätsrucksack' : null),
  onAnsehen: () => undefined,
};

const zeileVon = (text: string) => screen.getByText(text).closest('li') as HTMLElement;

describe('EinheitHinweise (LLH-2559)', () => {
  it('ohne Hinweise steht nichts', () => {
    renderMitProviders(<EinheitHinweise {...basis} />);
    expect(document.querySelector('[data-lfh="arbeitsplatz-hinweise"]')).toBeNull();
  });

  it('jeder Hinweis in seiner Rolle', () => {
    renderMitProviders(<EinheitHinweise {...basis} hinweise={[ausfall, dienst]} />);
    expect(zeileVon(ausfall.text)).toHaveAttribute('data-ton', 'alarm');
    expect(zeileVon(dienst.text)).toHaveAttribute('data-ton', 'achtung');
  });

  it('„Desinfektion erfassen“ am Hinweis, ein Klick erfasst sie', () => {
    const onErfassen = vi.fn();
    renderMitProviders(
      <EinheitHinweise
        {...basis}
        hinweise={[material]}
        desinfektionErfassen={(key) => (key === 'em-3' ? { onErfassen } : null)}
      />,
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Desinfektion erfassen für Sanitätsrucksack' }),
    );
    expect(onErfassen).toHaveBeenCalledTimes(1);
  });

  it('„Desinfektion erfassen“ gesperrt mit sichtbarem Grund (M16)', () => {
    renderMitProviders(
      <EinheitHinweise
        {...basis}
        hinweise={[material]}
        desinfektionErfassen={() => ({ gesperrt: 'Einsatz abgeschlossen' })}
      />,
    );
    expect(screen.getByRole('button', { name: /Desinfektion erfassen/ })).toBeDisabled();
    expect(screen.getByText('Einsatz abgeschlossen')).toBeInTheDocument();
  });

  it('Ausfall und anderer Materialhinweis: „Ansehen“ führt zum Mittel', () => {
    const onAnsehen = vi.fn();
    renderMitProviders(
      <EinheitHinweise
        {...basis}
        hinweise={[ausfall, { ...material, text: 'Material: Sanitätsrucksack, Defekt' }]}
        onAnsehen={onAnsehen}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: `${ausfall.text} ansehen` }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Material: Sanitätsrucksack, Defekt ansehen' }),
    );
    expect(onAnsehen.mock.calls).toEqual([['ef-2'], ['em-3']]);
  });

  it('das markierte Mittel hebt seinen Hinweis hervor', () => {
    renderMitProviders(
      <EinheitHinweise {...basis} hinweise={[ausfall, material]} markiert="ef-2" />,
    );
    expect(zeileVon(ausfall.text)).toHaveClass('zeile-hervorgehoben');
    expect(zeileVon(material.text)).not.toHaveClass('zeile-hervorgehoben');
  });

  it('„Rückmeldung erfassen“ am Hinweis, ohne Recht gesperrt mit Grund', () => {
    const onOeffnen = vi.fn();
    const { unmount } = renderMitProviders(
      <EinheitHinweise {...basis} hinweise={[keine]} rueckmeldungErfassen={{ onOeffnen }} />,
    );
    fireEvent.click(
      within(zeileVon('Keine Rückmeldung')).getByRole('button', { name: 'Rückmeldung erfassen' }),
    );
    expect(onOeffnen).toHaveBeenCalledTimes(1);
    unmount();
    renderMitProviders(
      <EinheitHinweise
        {...basis}
        hinweise={[keine]}
        rueckmeldungErfassen={{ gesperrt: 'Einsatz abgeschlossen' }}
      />,
    );
    expect(screen.getByRole('button', { name: 'Rückmeldung erfassen' })).toBeDisabled();
    expect(screen.getByText('Einsatz abgeschlossen')).toBeInTheDocument();
  });

  it('ohne Ausweg der Rückmeldung (Meldungen nicht lesbar) kein Knopf', () => {
    renderMitProviders(<EinheitHinweise {...basis} hinweise={[keine]} />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  describe('Ausweg der Dienstzeit (LLH-2501)', () => {
    function Ort() {
      const l = useLocation();
      return <div data-testid="ort">{l.pathname + l.search}</div>;
    }

    it('„Ablösung planen“ springt zur Schicht', () => {
      renderMitProviders(
        <>
          <EinheitHinweise
            {...basis}
            hinweise={[dienst]}
            abloesungPlanen={{ ziel: '/einsaetze/1/abloesung?schicht=5' }}
          />
          <Ort />
        </>,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Ablösung planen' }));
      expect(screen.getByTestId('ort')).toHaveTextContent('/einsaetze/1/abloesung?schicht=5');
    });

    it('ohne Freigabe gesperrt mit Kurzgrund', () => {
      renderMitProviders(
        <EinheitHinweise
          {...basis}
          hinweise={[{ ...dienst, art: 'ruhe_zu_kurz', text: 'Ruhe zu kurz, 5 h' }]}
          abloesungPlanen={{ gesperrt: 'Ablösung nicht freigegeben' }}
        />,
      );
      expect(screen.getByRole('button', { name: 'Ablösung planen' })).toBeDisabled();
      expect(screen.getByText('Ablösung nicht freigegeben')).toBeInTheDocument();
    });
  });
});
