import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ConfigProvider } from 'antd';
import { useRollen } from '../../components/instrument';
import type { Einsatzabschnitt } from '../../api/types';
import { schrift } from '../../theme/tokens';
import AbschnittKnoten from './AbschnittKnoten';

const nord = {
  id: 5,
  einsatz_id: 1,
  ueber_abschnitt_id: null,
  name: 'Nord',
  leiter_id: 3,
  leiter_name: 'Leiter Nord',
  bemerkung: null,
  sortier: 0,
  sprechgruppen: [],
  verbindungen: [{ id: 1, mittel: 'mobil', wert: '0151 1', hinweis: null }],
} as unknown as Einsatzabschnitt;

/** Liest die Farbrollen desselben Providers, in dem der Knoten steht — der Vergleich prüft die
 *  Rolle gegen die Anzeige, nicht ein Literal gegen ein Literal. */
function RollenSonde() {
  const { rollen } = useRollen();
  return <span data-testid="sonde" data-gedaempft={rollen.gedaempft} />;
}

/**
 * jsdom normalisiert Hex-Farben in `style` zu `rgb(...)`, die `data-*`-Sonde trägt den rohen
 * Token-String — beide Seiten über dasselbe Hilfselement normalisieren.
 */
function normalisiere(wert: string | undefined): string {
  const el = document.createElement('i');
  el.style.color = wert ?? '';
  return el.style.color;
}

function renderKnoten(
  abschnitt: Einsatzabschnitt,
  staerke = { fuehrer: 1, unterfuehrer: 3, mannschaft: 4 },
  anzahl = 2,
) {
  render(
    <ConfigProvider>
      <RollenSonde />
      <AbschnittKnoten abschnitt={abschnitt} staerke={staerke} anzahlEinheiten={anzahl} />
    </ConfigProvider>,
  );
  return screen.getByTestId('sonde');
}

describe('AbschnittKnoten', () => {
  it('trägt Name, kumulierte Stärke und Einheitenzahl', () => {
    renderKnoten(nord);
    expect(screen.getByText('Nord')).toBeInTheDocument();
    expect(screen.getByText('1/3/4//8')).toBeInTheDocument();
    // Was gezählt wird, steht dran: nur die direkt zugeordneten (LFH-973).
    // Die Zahl in Mono, die Wörter in der Textschrift (ADR-0094).
    expect(screen.getByText('2', { selector: 'span' })).toHaveStyle({ fontFamily: schrift.zahl });
    expect(screen.getByText('Einheiten direkt', { exact: false })).toHaveStyle({
      fontFamily: schrift.text,
    });
  });

  it('färbt den Leiternamen aus der Rolle „gedämpft“, nicht aus einem Literal', () => {
    const sonde = renderKnoten(nord);
    const leiter = screen.getByText(/Leiter Nord/);
    expect(normalisiere(leiter.style.color)).toBe(normalisiere(sonde.dataset.gedaempft));
    // Als Verkettung geschrieben, damit `farbliteral.guard.test.ts` diese Gegenprobe nicht selbst
    // trifft.
    const verbotenerLiteralwert = '#' + '888';
    expect(normalisiere(leiter.style.color)).not.toBe(normalisiere(verbotenerLiteralwert));
  });

  it('zeigt bei besetzter Führung den Leiternamen und kein Führungssignal', () => {
    renderKnoten(nord);
    expect(screen.getByText(/Leiter Nord/)).toBeInTheDocument();
    expect(screen.queryByText('ohne Leiter')).not.toBeInTheDocument();
    expect(document.querySelector('[data-lfh="status"]')).toBeNull();
  });

  it('zeigt die unbesetzte Führung als sichtbares Wort „ohne Leiter", nicht als reinen Farbpunkt (LFH-962)', () => {
    renderKnoten({ ...nord, leiter_id: null, leiter_name: null });
    const chip = screen.getByText('ohne Leiter').closest('[data-lfh="status"]');
    expect(chip).not.toBeNull();
    expect(chip).toHaveAttribute('data-ton', 'achtung');
    // Kein Punkt mehr, der die Bedeutung nur über Farbe trägt.
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('zeigt den Lagezustand mit demselben Wort wie der Überblick', () => {
    renderKnoten({ ...nord, lagezustand: 'angespannt' } as Einsatzabschnitt);
    expect(screen.getByText('angespannt')).toBeInTheDocument();
    // Dieselbe Form wie im Überblick: der eine `Status` (LLH-1779).
    const tag = screen.getByText('angespannt').closest('[data-lfh="status"]');
    expect(tag).toHaveAttribute('data-ton', 'achtung');
  });

  it('lässt einen nicht beurteilten Lagezustand leer', () => {
    renderKnoten({ ...nord, lagezustand: null } as Einsatzabschnitt);
    for (const wort of ['planmäßig', 'angespannt', 'kritisch']) {
      expect(screen.queryByText(wort)).not.toBeInTheDocument();
    }
  });

  describe('Ausweg „Leiter eintragen“ (LLH-2431, „Ein Hinweis trägt seinen Ausweg“)', () => {
    const ohneLeiter = { ...nord, leiter_id: null, leiter_name: null } as Einsatzabschnitt;
    const renderMitAusweg = (abschnitt: Einsatzabschnitt, onLeiterEintragen?: () => void) => {
      const zeile = vi.fn();
      render(
        <ConfigProvider>
          {/* Die Zeile des Baums wählt beim Klick; der Knopf darf sie nicht mit auslösen. */}
          <div onClick={zeile}>
            <AbschnittKnoten
              abschnitt={abschnitt}
              staerke={null}
              anzahlEinheiten={0}
              onLeiterEintragen={onLeiterEintragen}
            />
          </div>
        </ConfigProvider>,
      );
      return zeile;
    };

    it('ohne Leiter steht der Knopf neben dem Etikett und nennt den Abschnitt', () => {
      const eintragen = vi.fn();
      const zeile = renderMitAusweg(ohneLeiter, eintragen);
      expect(screen.getByText('ohne Leiter')).toBeInTheDocument();
      const knopf = screen.getByRole('button', { name: 'Leiter eintragen für Abschnitt Nord' });
      expect(knopf).toHaveTextContent('Leiter eintragen');
      fireEvent.click(knopf);
      expect(eintragen).toHaveBeenCalledTimes(1);
      // Sonst wählte der Baum den schon gewählten Knoten wieder ab.
      expect(zeile).not.toHaveBeenCalled();
    });

    it('mit Leiter kein Knopf', () => {
      renderMitAusweg(nord, vi.fn());
      expect(screen.queryByRole('button')).toBeNull();
    });

    it('ohne Schreibweg (nur Ansicht) bleibt das Etikett, der Knopf entfällt', () => {
      renderMitAusweg(ohneLeiter);
      expect(screen.getByText('ohne Leiter')).toBeInTheDocument();
      expect(screen.queryByRole('button')).toBeNull();
    });
  });

  it('versteckt die Icons vor dem Vorleser — die Gruppe heißt nach dem Namen, nicht nach „user"', () => {
    renderKnoten(nord);
    // Kein role=img: die antd-Icons (user/phone) dürfen keinen eigenen liefern.
    expect(screen.queryAllByRole('img')).toHaveLength(0);
  });
});
