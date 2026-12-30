import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { stilBisher, stilNeu } from '../../test/randkante';
import { BreiterRahmen } from '../../test/HandyRahmen';
import { renderMitProviders } from '../../test/utils';
import type { FrageSchluessel, FrageWert } from './fragen';
import Fragezeile from './Fragezeile';

const leer = {
  einheitIds: new Set<number>(),
  personalIds: new Set<number>(),
  nachforderungIds: new Set<number>(),
  mittelKeys: new Set<string>(),
};

function w(teil: Partial<FrageWert>): FrageWert {
  return {
    ...leer,
    zustand: 'daten',
    grund: null,
    zahl: 0,
    zahlText: '0',
    zusatz: null,
    ton: 'neutral',
    ...teil,
  };
}

const FRAGEN: Record<FrageSchluessel, FrageWert> = {
  da: w({ zahl: 14, zahlText: '14', zusatz: 'Personen in 4 Einheiten' }),
  frei: w({ zahl: 2, zahlText: '2', zusatz: '1 Einheit · 1 Person', ton: 'normal' }),
  // Die alte Zeile bietet sie nicht an.
  ohne_auftrag: w({ zahl: 3, zahlText: '3' }),
  rueckmeldung: w({ zahl: 1, zahlText: '1', zusatz: 'E2, 40 min', ton: 'alarm' }),
  abloesung: w({ zustand: 'laden', zahl: null, zahlText: null }),
  ausfall: w({ zustand: 'fehler', zahl: null, zahlText: null }),
  erwartet: w({
    zustand: 'gesperrt',
    zahl: null,
    zahlText: null,
    grund: 'Nachforderungen nicht freigegeben',
  }),
};

describe('Fragezeile (LLH-2540)', () => {
  it('zeigt sechs Fragen mit Zahl und Zusatz, unbekannte Zahlen nie als 0', () => {
    renderMitProviders(<Fragezeile fragen={FRAGEN} aktiv={new Set()} onWahl={() => {}} />);
    const knoepfe = screen.getAllByRole('button');
    expect(knoepfe).toHaveLength(6);
    expect(
      screen.getByRole('button', { name: /Wer ist da\s*14\s*Personen in 4 Einheiten/ }),
    ).toBeEnabled();
    expect(screen.getByRole('button', { name: /Ablösung fällig/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Ausfall\s*\?\s*Stand unbekannt/ })).toBeDisabled();
    expect(
      screen.getByRole('button', { name: /Erwartet\s*—\s*Nachforderungen nicht freigegeben/ }),
    ).toBeDisabled();
  });

  it('meldet die Wahl und zeigt die gewählte Frage als gedrückt', async () => {
    const onWahl = vi.fn();
    renderMitProviders(<Fragezeile fragen={FRAGEN} aktiv={new Set(['frei'])} onWahl={onWahl} />);
    const frei = screen.getByRole('button', { name: /Wer ist frei/ });
    expect(frei).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /Wer ist da/ })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await userEvent.click(screen.getByRole('button', { name: /Ohne Rückmeldung/ }));
    expect(onWahl).toHaveBeenCalledWith('rueckmeldung');
  });

  it('trägt Alarm in Wort und Zeichen, bisher in Wort und Kante, nicht nur in der Farbe (Prüfliste 6)', () => {
    renderMitProviders(<Fragezeile fragen={FRAGEN} aktiv={new Set()} onWahl={() => {}} />);
    const rm = screen.getByRole('button', { name: /Ohne Rückmeldung/ });
    expect(rm).toHaveAttribute('data-ton', 'alarm');
    expect(stilBisher(rm, 'boxShadow')).toMatch(/inset 6px 0 0 0 /);
    expect(stilNeu(rm, 'boxShadow')).not.toMatch(/6px/);
    expect(rm.querySelector('[data-statt-kante="alarm"]')).not.toBeNull();
    expect(rm).toHaveAttribute('title', 'E2, 40 min');
  });
});

describe('Fragezeile am Tablet (LLH-2544)', () => {
  const fragen: Record<FrageSchluessel, FrageWert> = {
    ...FRAGEN,
    abloesung: w({ zahl: 0, zahlText: '0' }),
    ausfall: w({ zahl: 2, zahlText: '2', zusatz: 'KTW 85-2 +1', ton: 'alarm' }),
    erwartet: w({ zahl: 1, zahlText: '+1', zusatz: 'Betreuungsgruppe' }),
  };

  it('zeigt drei Felder, die übrigen vier mit Wort und Zahl unter „Weitere Fragen“', () => {
    renderMitProviders(
      <Fragezeile fragen={fragen} aktiv={new Set()} onWahl={() => {}} form="tablet" />,
    );
    const zeile = screen.getByRole('group', { name: 'Fragen zur Lage der Kräfte' });
    expect(within(zeile).getAllByRole('button')).toHaveLength(3);
    expect(screen.getByRole('button', { name: /Wer ist frei/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Ohne Rückmeldung/ })).toBeInTheDocument();
    const weitere = screen.getByRole('button', {
      name: 'Weitere Fragen: Da 14, Ablösung 0, Ausfall 2, Erwartet +1',
    });
    // Alarm einer gesammelten Frage: Wort und Zeichen oder Kante, nicht nur Farbe.
    expect(stilBisher(weitere, 'boxShadow')).toMatch(/inset 6px 0 0 0 /);
    expect(weitere.querySelector('[data-statt-kante="alarm"]')).toHaveTextContent('Ausfall');
    expect(weitere).toHaveAttribute('aria-expanded', 'false');
  });

  it('öffnet die vier als Felder, meldet die Wahl und nennt eine gewählte vorn', async () => {
    const onWahl = vi.fn();
    const { rerender } = renderMitProviders(
      <Fragezeile fragen={fragen} aktiv={new Set()} onWahl={onWahl} form="tablet" />,
    );
    await userEvent.click(screen.getByRole('button', { name: /^Weitere Fragen/ }));
    const blase = await screen.findByRole('group', { name: 'Weitere Fragen' });
    expect(within(blase).getAllByRole('button')).toHaveLength(4);
    await userEvent.click(within(blase).getByRole('button', { name: /Ausfall/ }));
    expect(onWahl).toHaveBeenCalledWith('ausfall');
    rerender(
      <Fragezeile fragen={fragen} aktiv={new Set(['ausfall'])} onWahl={onWahl} form="tablet" />,
    );
    const weitere = screen.getByRole('button', { name: /^Weitere Fragen/ });
    expect(weitere).toHaveAccessibleName(
      'Weitere Fragen: Ausfall 2 (gewählt), Da 14, Ablösung 0, Erwartet +1',
    );
    expect(weitere).toHaveAttribute('data-gewaehlt', 'true');
  });
});

describe('Fragezeile als eine Zeile, Ansicht „Personen“ am Handy (nj8658vv)', () => {
  const zeige = (onWahl = vi.fn(), aktiv: FrageSchluessel[] = []) => {
    renderMitProviders(
      <Fragezeile form="zeile" fragen={FRAGEN} aktiv={new Set(aktiv)} onWahl={onWahl} />,
    );
    return onWahl;
  };

  it('zeigt alle sechs Fragen als „Zahl Wort“ in einer rollenden Zeile, Alarm zuerst', () => {
    zeige();
    const zeile = screen.getByRole('group', { name: 'Fragen zur Lage der Kräfte' });
    expect(zeile).toHaveClass('lfh-zahlenzeile');
    expect(
      screen
        .getAllByRole('button')
        .map((b) => b.querySelector('[data-lfh="frage-kurz"]')!.textContent),
    ).toEqual([
      '1 ohne Rückmeldung',
      '14 da',
      '2 frei',
      '···· Ablösung fällig',
      '? Ausfall',
      '— erwartet',
    ]);
  });

  it('bleibt ein Schalter mit derselben Wirkung und behält den Zusatz', async () => {
    const onWahl = zeige(undefined, ['frei']);
    const frei = screen.getByRole('button', { name: /^2 frei/ });
    expect(frei).toHaveAttribute('aria-pressed', 'true');
    expect(frei).toHaveAttribute('title', 'Wer ist frei: 1 Einheit · 1 Person');
    expect(frei.style.minHeight).not.toBe('');
    await userEvent.click(screen.getByRole('button', { name: /^14 da/ }));
    expect(onWahl).toHaveBeenCalledWith('da');
  });

  it('nennt den Grund einer Sperre sichtbar, Alarm trägt Zeichen und Wort', () => {
    zeige();
    const gesperrt = screen.getByRole('button', { name: /erwartet/ });
    expect(gesperrt).toBeDisabled();
    expect(screen.getByText('Nachforderungen nicht freigegeben')).not.toHaveStyle({
      position: 'absolute',
    });
    const alarm = screen.getByRole('button', { name: /ohne Rückmeldung/ });
    expect(stilNeu(alarm, 'boxShadow')).not.toMatch(/6px/);
    expect(alarm.querySelector('[data-statt-kante="alarm"]')).toHaveTextContent('1');
    expect(screen.getByRole('button', { name: /Ausfall/ })).toBeDisabled();
  });
});

describe('Fragezeile am Rechner im neuen Rahmen („Ruhige Gestalt“)', () => {
  it('liest sich als „Zahl Wort“, der Zusatz darunter ohne Mittelpunkt, ohne Etikett darüber', () => {
    const onWahl = vi.fn();
    renderMitProviders(
      <BreiterRahmen>
        <Fragezeile fragen={FRAGEN} aktiv={new Set(['frei'])} onWahl={onWahl} />
      </BreiterRahmen>,
    );
    const knoepfe = screen.getAllByRole('button');
    expect(knoepfe.map((k) => k.textContent)).toEqual([
      '14 da Personen in 4 Einheiten',
      '2 frei 1 Einheit, 1 Person',
      '1 ohne Rückmeldung E2, 40 min',
      '···· Ablösung fällig wird abgerufen',
      '? Ausfall Stand unbekannt',
      '— erwartet Nachforderungen nicht freigegeben',
    ]);
    expect(knoepfe[1]).toHaveAttribute('aria-pressed', 'true');
    expect(knoepfe[2]!.querySelector('[data-statt-kante="alarm"]')).toHaveTextContent('1');
    expect(knoepfe[5]).toBeDisabled();
  });
});
