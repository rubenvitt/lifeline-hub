import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { IconHierarchie, IconLagerhalle, IconPlus } from '../icons';
import { renderMitProviders } from '../test/utils';
import { SeitenAnfang, type SeitenAnfangEinstieg } from './SeitenAnfang';

const lager = (weiter: Partial<SeitenAnfangEinstieg> = {}): SeitenAnfangEinstieg => ({
  label: 'Aus dem Lager disponieren',
  icon: IconLagerhalle,
  zahl: 43,
  zahlWort: 'Posten verfügbar',
  ...weiter,
});

describe('SeitenAnfang (LLH-2640)', () => {
  it('trägt Titel und je Weg einen Knopf mit Zahl und Wort im Namen', () => {
    renderMitProviders(
      <SeitenAnfang
        titel="Noch kein Material im Einsatz"
        einstiege={[
          lager(),
          {
            label: 'Einheit aus Vorlage bilden',
            icon: IconHierarchie,
            zahl: 3,
            zahlWort: 'Vorlagen',
          },
          { label: 'Ad-hoc erfassen', icon: IconPlus },
        ]}
      />,
    );
    expect(
      screen.getByRole('heading', { name: 'Noch kein Material im Einsatz' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Aus dem Lager disponieren 43 Posten verfügbar' }),
    ).toHaveClass('lfh-anfang__kachel--haupt');
    expect(
      screen.getByRole('button', { name: 'Einheit aus Vorlage bilden 3 Vorlagen' }),
    ).not.toHaveClass('lfh-anfang__kachel--haupt');
    expect(screen.getByRole('button', { name: 'Ad-hoc erfassen' })).toBeEnabled();
  });

  it('eine unbekannte Zahl steht als „—“, nie als 0', () => {
    renderMitProviders(<SeitenAnfang titel="Leer" einstiege={[lager({ zahl: null })]} />);
    expect(
      screen.getByRole('button', { name: 'Aus dem Lager disponieren — Posten verfügbar' }),
    ).toBeInTheDocument();
  });

  it('onClick löst aus, pfad navigiert', async () => {
    const onClick = vi.fn();
    renderMitProviders(
      <Routes>
        <Route
          path="/"
          element={
            <SeitenAnfang
              titel="Leer"
              einstiege={[
                lager({ onClick }),
                { label: 'Zur Vorlage', icon: IconHierarchie, pfad: '/ziel' },
              ]}
            />
          }
        />
        <Route path="/ziel" element={<p>Ziel erreicht</p>} />
      </Routes>,
    );
    await userEvent.click(screen.getByRole('button', { name: /Aus dem Lager/ }));
    expect(onClick).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('button', { name: 'Zur Vorlage' }));
    expect(await screen.findByText('Ziel erreicht')).toBeInTheDocument();
  });

  it('gesperrt: alle Kacheln gesperrt, der Grund steht einmal sichtbar darunter', async () => {
    const onClick = vi.fn();
    renderMitProviders(
      <SeitenAnfang
        titel="Leer"
        gesperrt="Einsatz abgeschlossen"
        einstiege={[lager({ onClick }), { label: 'Ad-hoc erfassen', icon: IconPlus, onClick }]}
      />,
    );
    const knoepfe = screen.getAllByRole('button');
    expect(knoepfe).toHaveLength(2);
    for (const k of knoepfe) {
      expect(k).toBeDisabled();
      expect(document.getElementById(k.getAttribute('aria-describedby')!)).toHaveTextContent(
        'Einsatz abgeschlossen',
      );
    }
    expect(screen.getAllByText('Einsatz abgeschlossen')).toHaveLength(1);
    await userEvent.click(knoepfe[0]!);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('ein einzelner Weg nennt seine eigene Sperre unter seiner Kachel', () => {
    renderMitProviders(
      <SeitenAnfang
        titel="Leer"
        einstiege={[
          lager(),
          {
            label: 'Einheit aus Vorlage bilden',
            icon: IconHierarchie,
            gesperrt: 'Ohne Recht Einheiten',
          },
        ]}
      />,
    );
    expect(screen.getByRole('button', { name: /Aus dem Lager/ })).toBeEnabled();
    const vorlage = screen.getByRole('button', { name: 'Einheit aus Vorlage bilden' });
    expect(vorlage).toBeDisabled();
    expect(document.getElementById(vorlage.getAttribute('aria-describedby')!)).toHaveTextContent(
      'Ohne Recht Einheiten',
    );
  });

  it('tragen alle Wege dieselbe eigene Sperre, steht sie einmal darunter', () => {
    renderMitProviders(
      <SeitenAnfang
        titel="Leer"
        einstiege={[
          lager({ gesperrt: 'Einsatz abgeschlossen' }),
          { label: 'Ad-hoc erfassen', icon: IconPlus, gesperrt: 'Einsatz abgeschlossen' },
        ]}
      />,
    );
    for (const k of screen.getAllByRole('button')) {
      expect(k).toBeDisabled();
      expect(document.getElementById(k.getAttribute('aria-describedby')!)).toHaveTextContent(
        'Einsatz abgeschlossen',
      );
    }
    expect(screen.getAllByText('Einsatz abgeschlossen')).toHaveLength(1);
  });

  it('das Band nennt, was unterwegs ist; ohne Zahl steht es nicht', async () => {
    const onClick = vi.fn();
    const { container, rerender } = renderMitProviders(
      <SeitenAnfang
        titel="Leer"
        einstiege={[lager()]}
        unterwegs={{
          zahl: 2,
          wort: 'Nachforderungen erwartet',
          aktion: { label: 'Eintreffen buchen', onClick },
        }}
      />,
    );
    const band = container.querySelector<HTMLElement>('[data-lfh="seiten-anfang-unterwegs"]')!;
    expect(band).toHaveTextContent('2 Nachforderungen erwartet');
    await userEvent.click(within(band).getByRole('button', { name: 'Eintreffen buchen' }));
    expect(onClick).toHaveBeenCalledTimes(1);

    rerender(
      <SeitenAnfang
        titel="Leer"
        einstiege={[lager()]}
        unterwegs={{
          zahl: 0,
          wort: 'Nachforderungen erwartet',
          aktion: { label: 'Eintreffen buchen', onClick },
        }}
      />,
    );
    expect(container.querySelector('[data-lfh="seiten-anfang-unterwegs"]')).toBeNull();
  });
});
