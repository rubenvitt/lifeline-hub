import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import dayjs from 'dayjs';
import Wasserfall, { type WasserfallZeile } from './Wasserfall';

type Ton = 'zusage' | 'abmarsch' | 'unterwegs';
const REIHE = ['zusage', 'abmarsch', 'unterwegs'] as const;
const WORTE: Record<Ton, string> = {
  zusage: 'bis Zusage',
  abmarsch: 'bis Abmarsch',
  unterwegs: 'unterwegs',
};
const t = (hhmm: string) => dayjs(`2026-12-08T${hhmm}:00+01:00`).valueOf();
const JETZT = t('13:20');

const ZEILEN: WasserfallZeile<Ton>[] = [
  {
    id: 1,
    name: '1× RTW',
    zusatz: 'Leitstelle',
    pfad: '/einsatz/1/nachforderungen?nachforderung=1',
    beginn: t('08:40'),
    phasen: [
      { von: t('08:40'), bis: t('08:55'), ton: 'zusage' },
      { von: t('08:55'), bis: t('09:05'), ton: 'abmarsch' },
      { von: t('09:05'), bis: t('09:50'), ton: 'unterwegs' },
    ],
  },
  {
    id: 2,
    name: '1× Betreuungsgruppe',
    beginn: t('08:48'),
    phasen: [
      { von: t('08:48'), bis: t('08:57'), ton: 'zusage' },
      { von: t('08:57'), bis: null, ton: 'abmarsch' },
    ],
  },
  {
    id: 3,
    name: '80× Feldbetten',
    beginn: t('10:00'),
    phasen: [],
    abbruch: { zeit: t('11:30'), wort: 'abgelehnt' },
  },
];

function zeige() {
  return render(
    <MemoryRouter>
      <Wasserfall
        zeilen={ZEILEN}
        reihe={REIHE}
        worte={WORTE}
        farbe={() => ({ fuellung: '#84b9f3', kante: '#2370cd' })}
        jetzt={JETZT}
        aussage="3 Nachforderungen, 1 offen"
      />
    </MemoryRouter>,
  );
}

describe('<Wasserfall>', () => {
  it('ist EIN Bild mit Aussage; Namen sind Verweise, die Legende nennt jede Phase im Wort', () => {
    zeige();
    expect(screen.getByRole('img', { name: '3 Nachforderungen, 1 offen' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '1× RTW' })).toHaveAttribute(
      'href',
      '/einsatz/1/nachforderungen?nachforderung=1',
    );
    // Ohne Pfad bleibt der Name Text.
    expect(screen.queryByRole('link', { name: '80× Feldbetten' })).toBeNull();
    const legende = screen.getByRole('list', { name: 'Legende' });
    expect(legende).toHaveTextContent('bis Zusage');
    expect(legende).toHaveTextContent('bis Abmarsch');
    expect(legende).toHaveTextContent('unterwegs');
    expect(legende).toHaveTextContent('offen, bis jetzt');
  });

  it('Namen und Dauern beginnen unter der Zeitachse, auf Höhe ihrer Balken', () => {
    zeige();
    const spalten = [
      document.querySelector('[data-lfh="wasserfall-name"]')!.parentElement!,
      document.querySelector('[data-lfh="wasserfall-dauer"]')!.parentElement!,
    ];
    for (const spalte of spalten) expect(spalte.style.paddingTop).toBe('20px');
  });

  it('rechts die Dauer; offen mit dem Wort „offen“, ein Abbruch mit seinem Wort', () => {
    zeige();
    const dauern = [...document.querySelectorAll('[data-lfh="wasserfall-dauer"]')];
    expect(dauern.map((d) => d.textContent)).toEqual([
      '1 h 10 min',
      'offen4 h 32 min',
      'abgelehnt',
    ]);
    expect(dauern.map((d) => d.getAttribute('data-stand'))).toEqual(['fertig', 'offen', 'abbruch']);
  });

  it('die offene Phase ist gestrichelt, ein Abbruch als Strecke gezeichnet', () => {
    zeige();
    const balken = [...document.querySelectorAll('[data-lfh="spannen-balken"]')];
    expect(balken).toHaveLength(5);
    const offen = balken.filter((b) => b.getAttribute('data-offen') === 'ja');
    expect(offen).toHaveLength(1);
    expect(offen[0].getAttribute('stroke-dasharray')).toBe('4 3');
    expect(document.querySelectorAll('[data-lfh="wasserfall-abbruch"]')).toHaveLength(1);
    expect(document.querySelector('[data-lfh="diagramm-jetzt"]')).not.toBeNull();
  });

  it('liest per Tastatur je Zeile Beginn, Ende und Dauer jeder Phase ab', () => {
    zeige();
    const bild = screen.getByRole('img');
    fireEvent.keyDown(bild, { key: 'ArrowDown' });
    fireEvent.keyDown(bild, { key: 'ArrowDown' });
    const live = document.querySelector('[aria-live="polite"]')!.textContent;
    expect(live).toBe(
      '1× Betreuungsgruppe: offen 4 h 32 min · bis Zusage 0848–0857 · 9 min · ' +
        'bis Abmarsch seit 0857 · offen 4 h 23 min · unterwegs —',
    );
    fireEvent.keyDown(bild, { key: 'ArrowDown' });
    expect(document.querySelector('[aria-live="polite"]')!.textContent).toBe(
      '80× Feldbetten: abgelehnt · bis Zusage — · bis Abmarsch — · unterwegs — · abgelehnt 1130',
    );
  });
});
