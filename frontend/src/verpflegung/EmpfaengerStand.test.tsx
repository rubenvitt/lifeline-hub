import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderMitProviders } from '../test/utils';
import {
  ABSCHNITT_DEICH,
  BS_TURNHALLE,
  GRUPPE_1,
  GRUPPE_2,
  KEINE_EMPFAENGER,
  ZUG,
  ausgabe,
  empfaenger,
  empfaengerMitBetreuung,
  zeitfenster,
} from '../test/verpflegungDaten';
import EmpfaengerStand from './EmpfaengerStand';

const liste = (lfh: string) => document.querySelector<HTMLElement>(`[data-lfh="${lfh}"]`);
const zeilen = (lfh: string) =>
  [...(liste(lfh)?.querySelectorAll<HTMLElement>(':scope > li') ?? [])].map((li) => li.textContent);

describe('EmpfaengerStand (LLH-1055 Teil II)', () => {
  it('„Ohne Ausgabe“ mit Stärke und Abschnitt, „ohne Eintreffen“ gesondert, „Mit Ausgabe“ mit Menge und Zeit', () => {
    renderMitProviders(
      <EmpfaengerStand
        zeitfenster={zeitfenster({
          ausgaben: [ausgabe({ id: 1, menge: 9, einheit_id: GRUPPE_1 })],
        })}
        empfaenger={empfaenger()}
        ueberschrift="h2"
      />,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Ohne Ausgabe · 2' })).toBeVisible();
    expect(zeilen('stand-offen')).toEqual([
      '1. Zug · Florian 1 · 1/2/17//20 · Deich',
      '2. Gruppe · Florian 1-2 · 0/1/8//9 · Deich',
    ]);
    expect(screen.getByRole('heading', { level: 3, name: 'ohne Eintreffen · 1' })).toBeVisible();
    expect(zeilen('stand-ohne-eintreffen')).toEqual(['Wasserrettung']);
    expect(screen.getByRole('heading', { level: 2, name: 'Mit Ausgabe · 1' })).toBeVisible();
    // 09:40 UTC = 11:40 in Berlin (Suiten-Zone).
    expect(zeilen('stand-verpflegt')).toEqual(['1. Gruppe · Florian 1-1 · 9 EP 1140 · Deich']);
  });

  it('die Gliederung rückt ein; der Zug nennt seine mitverpflegten Untereinheiten', () => {
    renderMitProviders(
      <EmpfaengerStand
        zeitfenster={zeitfenster({ ausgaben: [ausgabe({ id: 1, menge: 20, einheit_id: ZUG })] })}
        empfaenger={empfaenger()}
        ueberschrift="h3"
      />,
    );
    expect(zeilen('stand-verpflegt')).toEqual([
      '1. Zug · Florian 1 · 20 EP 1140 · mit 2 Untereinheiten · Deich',
    ]);
    expect(screen.getByRole('heading', { level: 3, name: 'Ohne Ausgabe · 0' })).toBeVisible();
    expect(liste('stand-offen')).toBeNull();
  });

  it('eingerückt nach der Gliederung', () => {
    renderMitProviders(
      <EmpfaengerStand
        zeitfenster={zeitfenster({ ausgaben: [] })}
        empfaenger={empfaenger()}
        ueberschrift="h2"
      />,
    );
    const li = liste('stand-offen')!.querySelectorAll<HTMLElement>(':scope > li');
    expect(li[0].dataset.tiefe).toBe('0');
    expect(li[1].dataset.tiefe).toBe('1');
  });

  it('vorgemerkt: „ausstehend“ an der Zeile, die Einheit bleibt in der Liste (AK)', () => {
    renderMitProviders(
      <EmpfaengerStand
        zeitfenster={zeitfenster({ ausgaben: [] })}
        empfaenger={empfaenger()}
        ausstehend={[{ menge: 9, einheit_id: GRUPPE_2 }]}
        ueberschrift="h2"
      />,
    );
    const zeile = within(liste('stand-offen')!)
      .getByText(/2\. Gruppe/)
      .closest('li')!;
    expect(zeile).toHaveTextContent('ausstehend 9 EP');
    expect(screen.getByRole('heading', { name: 'Ohne Ausgabe · 3' })).toBeVisible();
  });

  it('Zuführung: eigene Zeile unter „Mit Ausgabe“, die Einheiten im Abschnitt nennen sie', () => {
    renderMitProviders(
      <EmpfaengerStand
        zeitfenster={zeitfenster({
          ausgaben: [ausgabe({ id: 1, menge: 40, abschnitt_id: ABSCHNITT_DEICH })],
        })}
        empfaenger={empfaenger()}
        ueberschrift="h2"
      />,
    );
    expect(zeilen('stand-zufuehrung')).toEqual(['Zuführung Deich · 40 EP 1140']);
    expect(zeilen('stand-offen')[0]).toContain('Zuführung an Deich');
    expect(screen.getByRole('heading', { name: 'Mit Ausgabe · 0' })).toBeVisible();
  });

  it('reiner Stand ohne Knöpfe (LLH-2419 V4: gewählt wird nur über die Auswahl)', () => {
    renderMitProviders(
      <EmpfaengerStand
        zeitfenster={zeitfenster({ ausgaben: [] })}
        empfaenger={empfaenger()}
        ueberschrift="h2"
      />,
    );
    expect(screen.queryAllByRole('button')).toEqual([]);
  });

  it('ohne Einheiten im Einsatz nichts', () => {
    const { container } = renderMitProviders(
      <EmpfaengerStand
        zeitfenster={zeitfenster({ ausgaben: [] })}
        empfaenger={KEINE_EMPFAENGER}
        ueberschrift="h2"
      />,
    );
    expect(container.querySelector('[data-lfh="verpflegung-stand"]')).toBeNull();
  });
  it('anderswo verpflegt (LLH-1048): „Ausgabe anderswo · n EP“ statt „ohne Ausgabe“', () => {
    renderMitProviders(
      <EmpfaengerStand
        zeitfenster={zeitfenster({
          ausgaben: [ausgabe({ id: 1, menge: 9, einheit_id: GRUPPE_1 })],
          verpflegt_anderswo: [
            { einheit_id: GRUPPE_2, menge: 40 },
            { einheit_id: GRUPPE_1, menge: 5 },
          ],
        })}
        empfaenger={empfaenger()}
        ueberschrift="h2"
      />,
    );
    expect(zeilen('stand-offen')).toEqual(['1. Zug · Florian 1 · 1/2/17//20 · Deich']);
    expect(zeilen('stand-verpflegt')).toEqual([
      '1. Gruppe · Florian 1-1 · 9 EP 1140 · Ausgabe anderswo · 5 EP · Deich',
      '2. Gruppe · Florian 1-2 · Ausgabe anderswo · 40 EP · Deich',
    ]);
  });

  it('Betreuungsstelle (LLH-1295): eigene Zeile unter „Mit Ausgabe“, „Ohne Ausgabe“ bleibt (AK)', () => {
    renderMitProviders(
      <EmpfaengerStand
        zeitfenster={zeitfenster({
          ausgaben: [ausgabe({ id: 1, menge: 40, betreuungsstelle_id: BS_TURNHALLE })],
        })}
        empfaenger={empfaengerMitBetreuung()}
        ueberschrift="h2"
      />,
    );
    expect(zeilen('stand-betreuung')).toEqual(['Turnhalle Nord · 40 EP 1140']);
    expect(screen.getByRole('heading', { name: 'Ohne Ausgabe · 3' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Mit Ausgabe · 0' })).toBeVisible();
  });
});
