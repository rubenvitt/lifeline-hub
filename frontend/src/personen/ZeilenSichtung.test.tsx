import { describe, expect, it, vi } from 'vitest';
import type { Person } from '../api/types';
import { renderMitProviders } from '../test/utils';
import { farbenHell } from '../theme/tokens';
import ZeilenSichtung from './ZeilenSichtung';

const rueckmeldung = { beginne: vi.fn(), melde: vi.fn(), hold: vi.fn() };

function person(kategorie: string | null) {
  return { id: 5, name: 'Anna', aktuelle_sichtung: kategorie } as unknown as Person;
}

describe('ZeilenSichtung — Rahmen heißt bedienbar (LLH-1780, D6)', () => {
  it('eine gesetzte Sichtung ist ein Knopf mit Rahmen und Pfeil um das BBK-Feld', () => {
    renderMitProviders(
      <ZeilenSichtung p={person('sk2')} einsatzId={7} rueckmeldung={rueckmeldung} />,
    );
    const knopf = document.querySelector<HTMLElement>('[data-lfh="sichtung-ausloeser"]')!;
    expect(knopf).toHaveStyle({ borderColor: farbenHell.steuerRahmen });
    expect(knopf.querySelector('[data-lfh="status-pfeil"]')).toHaveTextContent('▾');
  });

  it('der Knopf trägt den einzigen Rahmen: das Feld darin hat keinen eigenen Kasten (LLH-2243)', () => {
    renderMitProviders(
      <ZeilenSichtung p={person('sk2')} einsatzId={7} rueckmeldung={rueckmeldung} />,
    );
    const knopf = document.querySelector<HTMLElement>('[data-lfh="sichtung-ausloeser"]')!;
    expect(knopf.querySelector('.ant-tag')).toBeNull();
    // Feld und Pfeil stehen einzeln im Flex des Knopfs (kein Fragment-`span` von antd), damit
    // der Pfeil rechts steht und alle Kategorien gleich breit sind.
    const feld = knopf.querySelector<HTMLElement>('[data-sichtung="sk2"]')!;
    expect(feld).toHaveTextContent('SK II');
    expect(feld.parentElement).toBe(knopf);
    expect(knopf.querySelector('[data-lfh="status-pfeil"]')!.parentElement).toBe(knopf);
    expect(knopf.style.minWidth).not.toBe('');
  });

  it('ohne Sichtung bleibt es der Link „Sichten“, ohne Rahmen', () => {
    renderMitProviders(
      <ZeilenSichtung p={person(null)} einsatzId={7} rueckmeldung={rueckmeldung} />,
    );
    expect(document.querySelector('[data-lfh="sichtung-ausloeser"]')).toHaveTextContent('Sichten');
    expect(document.querySelector('[data-lfh="status-pfeil"]')).toBeNull();
  });
});
