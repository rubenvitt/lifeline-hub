import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderMitProviders } from '../test/utils';
import type { AusschnittOption } from './ausschnitt';
import PlanKopf, { type PlanKopfProps } from './PlanKopf';
import { useLueckenFolgeImDom, useLueckenFolgeListe, type LueckenFolge } from './useLueckenFolge';

/** Gemeinsamer Kopf der Pläne (LLH-2603): Zähler, ‹ ›, „Nur Lücken“, Ausschnitt. */

const OPTIONEN: AusschnittOption[] = [
  { wert: null, label: 'Gesamt', tiefe: 0 },
  { wert: 'ab-1', label: 'EA 1', tiefe: 0 },
  { wert: 'ab-3', label: 'EA 1.1', tiefe: 1 },
];

const FOLGE: LueckenFolge = { vor: vi.fn(), zurueck: vi.fn(), ansage: '' };

function kopf(p: Partial<PlanKopfProps> = {}) {
  const props: PlanKopfProps = {
    luecken: { zustand: 'daten', anzahl: 3 },
    folge: FOLGE,
    nurLuecken: false,
    onNurLuecken: vi.fn(),
    ausschnitt: { wert: null, optionen: OPTIONEN, onWechsel: vi.fn() },
    ...p,
  };
  renderMitProviders(<PlanKopf {...props} />);
  return props;
}

const gruppe = () => screen.getByRole('group', { name: 'Lücken' });

describe('PlanKopf', () => {
  it('zeigt die Zahl aus countLuecken, ‹ › bedienbar', async () => {
    const folge = { vor: vi.fn(), zurueck: vi.fn(), ansage: '' };
    kopf({ folge });
    expect(gruppe()).toHaveTextContent('3 Lücken');
    expect(gruppe()).toHaveAttribute('data-anzahl', '3');
    await userEvent.click(screen.getByRole('button', { name: 'Nächste Lücke' }));
    await userEvent.click(screen.getByRole('button', { name: 'Vorige Lücke' }));
    expect(folge.vor).toHaveBeenCalledTimes(1);
    expect(folge.zurueck).toHaveBeenCalledTimes(1);
  });

  it('ohne Lücken „keine Lücken“, ‹ › gesperrt', () => {
    kopf({ luecken: { zustand: 'daten', anzahl: 0 } });
    expect(gruppe()).toHaveTextContent('keine Lücken');
    expect(screen.getByRole('button', { name: 'Nächste Lücke' })).toBeDisabled();
  });

  it('fehlt eine Quelle, steht „—“ mit Grund, nie 0', () => {
    kopf({ luecken: { zustand: 'fehler', anzahl: null } });
    expect(gruppe()).toHaveTextContent('Lücken —');
    expect(gruppe()).not.toHaveTextContent('0');
    expect(gruppe()).not.toHaveAttribute('data-anzahl');
    expect(screen.getByRole('button', { name: 'Vorige Lücke' })).toBeDisabled();
  });

  it('„Nur Lücken“ ist ein Umschalter mit festem Namen', async () => {
    const p = kopf();
    const knopf = screen.getByRole('button', { name: 'Nur Lücken' });
    expect(knopf).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(knopf);
    expect(p.onNurLuecken).toHaveBeenCalledWith(true);
  });

  it('Ausschnitt: Gesamt heißt null, ein Abschnitt seine Kennung', async () => {
    const p = kopf({ ausschnitt: { wert: 'ab-1', optionen: OPTIONEN, onWechsel: vi.fn() } });
    await userEvent.click(screen.getByRole('combobox', { name: 'Ausschnitt' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Gesamt' }));
    expect(p.ausschnitt.onWechsel).toHaveBeenCalledWith(null);
  });

  it('sichtbarkeit „druck“ steht am Schirm nicht (der Kopf steht dort bei den Reitern)', () => {
    kopf({ sichtbarkeit: 'druck' });
    expect(document.querySelector('[data-lfh="plankopf"]')).toBeNull();
  });

  it('ohne Abschnitte ist der Ausschnitt gesperrt', () => {
    kopf({ ausschnitt: { wert: null, optionen: OPTIONEN.slice(0, 1), onWechsel: vi.fn() } });
    expect(screen.getByRole('combobox', { name: 'Ausschnitt' })).toBeDisabled();
  });
});

describe('Lückenfolge per Tastatur', () => {
  function PlanMitDom() {
    const ref = useRef<HTMLDivElement>(null);
    const folge = useLueckenFolgeImDom(ref);
    return (
      <>
        <PlanKopf
          luecken={{ zustand: 'daten', anzahl: 3 }}
          folge={folge}
          nurLuecken={false}
          onNurLuecken={() => {}}
          ausschnitt={{ wert: null, optionen: OPTIONEN, onWechsel: () => {} }}
        />
        <div ref={ref}>
          <button type="button" data-luecke="ab-1:ohne-sprechgruppe">
            EA 1, keine Sprechgruppe
          </button>
          <span>keine Lücke</span>
          <button
            type="button"
            data-luecke="eh-10:ohne-funkrufname"
            aria-label="1. Zug, kein Rufname"
          >
            + Rufname
          </button>
          <button type="button" data-luecke="eh-10:ohne-telefon">
            1. Zug, kein Telefon
          </button>
        </div>
      </>
    );
  }

  it('› erreicht jede Lücke in DOM-Folge und läuft wieder vorn an; die Ansage nennt sie', async () => {
    const user = userEvent.setup();
    renderMitProviders(<PlanMitDom />);
    const vor = screen.getByRole('button', { name: 'Nächste Lücke' });
    const erreicht: (string | null)[] = [];
    for (let i = 0; i < 4; i += 1) {
      vor.focus();
      await user.keyboard('{Enter}');
      erreicht.push(document.activeElement?.getAttribute('data-luecke') ?? null);
    }
    expect(erreicht).toEqual([
      'ab-1:ohne-sprechgruppe',
      'eh-10:ohne-funkrufname',
      'eh-10:ohne-telefon',
      'ab-1:ohne-sprechgruppe',
    ]);
    expect(screen.getByText('Lücke 1 von 3: EA 1, keine Sprechgruppe')).toBeInTheDocument();
  });

  it('‹ geht von der fokussierten Lücke aus zurück', async () => {
    const user = userEvent.setup();
    renderMitProviders(<PlanMitDom />);
    screen.getByRole('button', { name: '1. Zug, kein Rufname' }).focus();
    // Der Fokus wandert zum Knopf: der Stand ist die zuletzt fokussierte Lücke.
    await user.click(screen.getByRole('button', { name: 'Nächste Lücke' }));
    expect(document.activeElement).toHaveAttribute('data-luecke', 'ab-1:ohne-sprechgruppe');
    await user.click(screen.getByRole('button', { name: 'Vorige Lücke' }));
    expect(document.activeElement).toHaveAttribute('data-luecke', 'eh-10:ohne-telefon');
  });

  it('aus einer Liste: springe bekommt das Ziel', async () => {
    const springe = vi.fn();
    const ziele = [
      { schluessel: 'fs:leitstelle', name: 'Einsatzleitung, keine Leitstelle' },
      { schluessel: 'ab-2:ohne-sprechgruppe', name: 'EA 2, keine Sprechgruppe' },
    ];
    function PlanMitListe() {
      const folge = useLueckenFolgeListe(ziele, springe);
      const [nur, setNur] = useState(false);
      return (
        <PlanKopf
          luecken={{ zustand: 'daten', anzahl: ziele.length }}
          folge={folge}
          nurLuecken={nur}
          onNurLuecken={setNur}
          ausschnitt={{ wert: null, optionen: OPTIONEN, onWechsel: () => {} }}
        />
      );
    }
    renderMitProviders(<PlanMitListe />);
    await userEvent.click(screen.getByRole('button', { name: 'Vorige Lücke' }));
    expect(springe).toHaveBeenLastCalledWith(ziele[1]);
    await userEvent.click(screen.getByRole('button', { name: 'Nächste Lücke' }));
    expect(springe).toHaveBeenLastCalledWith(ziele[0]);
  });
});
