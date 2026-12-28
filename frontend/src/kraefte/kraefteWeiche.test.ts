import { describe, expect, it } from 'vitest';
import { isAlteKraefteAnsicht, toTafelAdresse } from './kraefteWeiche';

const ort = (adresse: string) => {
  const [pathname, search] = adresse.split('?');
  return { pathname: `/einsaetze/7/${pathname}`, search: search ? `?${search}` : '' };
};

describe('isAlteKraefteAnsicht', () => {
  it.each([
    'kraefteuebersicht',
    'kraefteuebersicht?frage=frei',
    'kraefteuebersicht?ansicht=tafel',
    'kraefteuebersicht?einheit=6',
    'einheiten',
    'einheiten/6',
    'einheiten/6?frage=frei',
    'einheiten/6?reiter=material',
    'einheiten/6?feld=telefon',
    'einheiten/6?mittel=ef-3',
    'material',
  ])('%s führt zur neuen Tafel oder ist keine Ansicht der Kräfte', (adresse) => {
    expect(isAlteKraefteAnsicht(ort(adresse))).toBe(false);
  });

  it.each([
    'kraefteuebersicht?ansicht=personen',
    'kraefteuebersicht?ansicht=verlauf',
    'einheiten/aus-vorlage/4',
  ])('%s bleibt alt', (adresse) => {
    expect(isAlteKraefteAnsicht(ort(adresse))).toBe(true);
  });
});

describe('toTafelAdresse', () => {
  it('macht aus der Adresse einer Einheit die Akte an der Tafel, sonst nichts', () => {
    expect(toTafelAdresse('/einsaetze/7/einheiten/6')).toBe(
      '/einsaetze/7/kraefteuebersicht?einheit=6',
    );
    expect(toTafelAdresse('/einsaetze/7/einheiten/6?mittel=ef-3')).toBe(
      '/einsaetze/7/kraefteuebersicht?einheit=6&mittel=ef-3',
    );
    for (const pfad of ['/einsaetze/7/einheiten/aus-vorlage/4', '/einsaetze/7/meldungen?meldung=3'])
      expect(toTafelAdresse(pfad)).toBe(pfad);
  });
});
