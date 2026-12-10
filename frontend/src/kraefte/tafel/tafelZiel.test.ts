import { describe, expect, it } from 'vitest';
import { tafelZiel, type TafelSperren } from './tafelZiel';

const offen: TafelSperren = {
  einheiten: false,
  personal: false,
  fahrzeuge: false,
  material: false,
};

describe('tafelZiel (LLH-2559): kein Seitenblick, jeder Klick führt in eine Ansicht', () => {
  it('Karte einer Einheit: ihr Arbeitsplatz', () => {
    expect(tafelZiel(7, 'eh-3', null, offen)).toBe('/einsaetze/7/einheiten/3');
  });

  it('„Ansehen“ an einem Hinweis: Arbeitsplatz mit markiertem Mittel', () => {
    expect(tafelZiel(7, 'eh-3', 'ef-12', offen)).toBe('/einsaetze/7/einheiten/3?mittel=ef-12');
    expect(tafelZiel(7, 'eh-3', 'em-5', offen)).toBe('/einsaetze/7/einheiten/3?mittel=em-5');
  });

  it('Einheiten gesperrt: kein Ziel', () => {
    expect(tafelZiel(7, 'eh-3', null, { ...offen, einheiten: true })).toBeNull();
  });

  it('freie Person: Ansicht der Einsatzkraft, ohne Freigabe Personal kein Ziel', () => {
    expect(tafelZiel(7, 'ohne', 'ep-9', offen)).toBe('/einsaetze/7/personal/9');
    expect(tafelZiel(7, 'ohne', 'ep-9', { ...offen, personal: true })).toBeNull();
  });

  it('Karte „Ohne Einheit“: Ansicht „Personen“ mit „Wer ist frei“', () => {
    expect(tafelZiel(7, 'ohne', null, offen)).toBe(
      '/einsaetze/7/kraefteuebersicht?ansicht=personen&frage=frei',
    );
  });

  it('Fahrzeug und Material ohne Einheit: ihre Liste mit der Zeile', () => {
    expect(tafelZiel(7, 'ohne', 'ef-4', offen)).toBe('/einsaetze/7/fahrzeuge?fahrzeug=4');
    expect(tafelZiel(7, 'ohne', 'em-2', offen)).toBe('/einsaetze/7/material?material=2');
    expect(tafelZiel(7, 'ohne', 'em-2', { ...offen, material: true })).toBeNull();
  });
});
