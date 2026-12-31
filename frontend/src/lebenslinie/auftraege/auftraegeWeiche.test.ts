import { describe, expect, it } from 'vitest';
import { isAlteAuftraegeAnsicht, toNeueAngaben } from './auftraegeWeiche';

describe('isAlteAuftraegeAnsicht', () => {
  it.each([
    ['/einsaetze/7/auftraege', false],
    ['/einsaetze/7/auftraege/', false],
    ['/einsaetze/7/auftraege/befehle/4', true],
    ['/einsaetze/7/auftraege/4/druck', true],
    ['/einsaetze/7/meldungen', false],
    ['/einsaetze/7/einheiten/4', false],
  ])('%s: %s', (pfad, isAlt) => {
    expect(isAlteAuftraegeAnsicht(pfad)).toBe(isAlt);
  });
});

describe('toNeueAngaben', () => {
  it.each([
    // Diese gelten weiter.
    ['', ''],
    ['auftrag=5', 'auftrag=5'],
    ['nur=ueberfaellig', 'nur=ueberfaellig'],
    ['empf=einheit:3&richtung=extern&q=Deich', 'empf=einheit:3&richtung=extern&q=Deich'],
    ['frage=quittung', 'frage=quittung'],
    // Das Formular öffnet `useErteilen`, sobald das Recht feststeht.
    ['neu=1&empf=einheit:3', 'neu=1&empf=einheit:3'],
    // Die Sichten der alten Seite.
    ['sicht=offen', ''],
    ['sicht=verlauf', ''],
    ['sicht=abgeschlossen&q=Deich', 'q=Deich&frage=abgeschlossen'],
    ['reiter=auftraege', ''],
    // Der Reiter der Befehle mit seinen eigenen Filtern; die der Aufträge galten dort nicht.
    ['reiter=befehle', 'art=befehle'],
    // Ein Befehl öffnet seine Akte; die Liste dahinter bleibt ganz.
    ['befehl=7', 'befehl=7'],
    ['reiter=befehle&befehl=7', 'befehl=7'],
    ['reiter=befehle&befehle_sicht=entwurf', 'art=befehle&frage=entwurf'],
    ['reiter=befehle&befehle_sicht=freigegeben', 'art=befehle'],
    [
      'reiter=befehle&befehle_q=Nacht&befehle_empf=abschnitt:2&q=Deich&nur=ueberfaellig',
      'art=befehle&q=Nacht&empf=abschnitt:2',
    ],
    ['befehle_q=Nacht&q=Deich', 'q=Deich'],
    ['reiter=befehle&auftrag=5', 'auftrag=5'],
  ])('%s', (alt, neu) => {
    const angaben = new URLSearchParams(alt);
    toNeueAngaben(angaben);
    expect(decodeURIComponent(`${angaben}`)).toBe(neu);
    // Ein zweites Mal ändert nichts: Sonst liefe die Seite im Kreis.
    toNeueAngaben(angaben);
    expect(decodeURIComponent(`${angaben}`)).toBe(neu);
  });
});
