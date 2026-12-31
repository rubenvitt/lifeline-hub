import { describe, expect, it } from 'vitest';
import {
  ApiError,
  AUSGANG_UNBEKANNT_TEXT,
  AUSGANG_WIEDERHOLBAR_TEXT,
  AusgangUnbekannt,
  NetzFehler,
  fehlerText,
} from '../../api/client';
import { isUngewiss, OhneAntwort, scheiterText } from './ohneAntwort';

describe('isUngewiss', () => {
  it('kennt beide Arten der ausgebliebenen Antwort', () => {
    expect(isUngewiss(new AusgangUnbekannt())).toBe(true);
    expect(isUngewiss(new OhneAntwort())).toBe(true);
  });

  it('ohne Netz beim Absenden und eine Ablehnung sind gewiss', () => {
    expect(isUngewiss(new NetzFehler())).toBe(false);
    expect(isUngewiss(new ApiError(422, 'Einsatz ist beendet'))).toBe(false);
    expect(isUngewiss(new Error('x'))).toBe(false);
  });
});

describe('scheiterText (LLH-2740)', () => {
  it('eine Ablehnung des Servers bleibt „nicht eingetragen“', () => {
    expect(
      scheiterText(
        'Rückmeldung San-Zug nicht eingetragen',
        new ApiError(422, 'Einsatz ist beendet'),
      ),
    ).toBe('Rückmeldung San-Zug nicht eingetragen: Einsatz ist beendet');
  });

  it('ohne Netz beim Absenden bleibt die Meldung wie bisher', () => {
    const e = new NetzFehler();
    expect(scheiterText('Nicht eingetragen', e)).toBe(`Nicht eingetragen: ${fehlerText(e)}`);
  });

  it.each([
    ['Rückmeldung San-Zug nicht eingetragen', `Rückmeldung San-Zug: ${AUSGANG_UNBEKANNT_TEXT}`],
    ['Meier nicht zugeordnet', `Meier: ${AUSGANG_UNBEKANNT_TEXT}`],
    ['Nr. 5 nicht in die Lage übernommen', `Nr. 5: ${AUSGANG_UNBEKANNT_TEXT}`],
    ['Trupp „nicht da“ nicht zugeordnet', `Trupp „nicht da“: ${AUSGANG_UNBEKANNT_TEXT}`],
    ['Nicht eingetragen', AUSGANG_UNBEKANNT_TEXT],
    ['Nicht auf Musterstadt 83-1 gesetzt', AUSGANG_UNBEKANNT_TEXT],
  ])('ohne Antwort behauptet „%s“ kein Scheitern', (scheitert, erwartet) => {
    expect(scheiterText(scheitert, new AusgangUnbekannt())).toBe(erwartet);
  });

  it('nennt den Grund, den der Aufrufer schon hat', () => {
    const e = new AusgangUnbekannt({ wiederholbar: true });
    expect(scheiterText('Nicht nachgetragen', e, e.message)).toBe(AUSGANG_WIEDERHOLBAR_TEXT);
    expect(scheiterText('Nicht eingetragen', new ApiError(409, 'x'), 'Kennung vergeben')).toBe(
      'Nicht eingetragen: Kennung vergeben',
    );
  });

  it('auch nach einem Rückweg ohne Antwort', () => {
    expect(scheiterText('Feldbett nicht zugeordnet', new OhneAntwort())).toBe(
      `Feldbett: ${fehlerText(new OhneAntwort())}`,
    );
  });

  it('ohne „nicht …“ im Satz steht nur der Grund', () => {
    expect(scheiterText('Abgelehnt', new AusgangUnbekannt())).toBe(AUSGANG_UNBEKANNT_TEXT);
  });
});
