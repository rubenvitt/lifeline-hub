import { describe, expect, it } from 'vitest';
import type { AdapterFeld } from '../../api/types';
import { adapterFehlerText, adapterVersuchText } from '../../api/adapter';
import {
  adapterPath,
  adapterZustandAnzeige,
  einstellungenVon,
  einstellungsRegeln,
  hostWechsel,
  isVersandArt,
  isZustandSichtbar,
  letzteUebergabeAnzeige,
} from './adapterAnzeige';

/** Anzeige-Hilfen der Adapter (LLH-2018). */

const felder: AdapterFeld[] = [
  { name: 'url', bezeichnung: 'Adresse', typ: 'url', pflicht: true, max: 512 },
  { name: 'standort', bezeichnung: 'Standort-Kennung', typ: 'text', pflicht: false, max: 40 },
  { name: 'server', bezeichnung: 'Mailserver', typ: 'host', pflicht: false, max: 100 },
  { name: 'seite', bezeichnung: 'Seitengröße', typ: 'zahl', pflicht: false, max: 0 },
];

describe('adapterZustandAnzeige', () => {
  it('gibt jedem Zustand Wort und Ton', () => {
    expect(adapterZustandAnzeige({ zustand: 'ok' })).toEqual({ wort: 'ok', ton: 'normal' });
    expect(adapterZustandAnzeige({ zustand: 'wartet' })).toEqual({
      wort: 'noch nie abgerufen',
      ton: 'neutral',
    });
    expect(adapterZustandAnzeige({ zustand: 'gestoert' })).toEqual({
      wort: 'gestört',
      ton: 'bedien',
    });
    expect(adapterZustandAnzeige({ zustand: 'braucht_eingriff' })).toEqual({
      wort: 'braucht Eingriff',
      ton: 'achtung',
    });
    expect(adapterZustandAnzeige({ zustand: 'aus' })).toEqual({ wort: 'aus', ton: 'neutral' });
    expect(adapterZustandAnzeige({ zustand: 'art_unbekannt' })).toEqual({
      wort: 'Art unbekannt',
      ton: 'achtung',
    });
  });
});

describe('isZustandSichtbar', () => {
  it('zeigt den Status in der Liste nur, wenn er etwas verlangt', () => {
    expect(isZustandSichtbar('gestoert')).toBe(true);
    expect(isZustandSichtbar('braucht_eingriff')).toBe(true);
    expect(isZustandSichtbar('aus')).toBe(true);
    expect(isZustandSichtbar('art_unbekannt')).toBe(true);
    expect(isZustandSichtbar('ok')).toBe(false);
    expect(isZustandSichtbar('wartet')).toBe(false);
  });
});

describe('adapterPath', () => {
  it('liegt unter den Anbindungen und maskiert die Kennung', () => {
    expect(adapterPath('a b')).toBe('/admin/einstellungen/anbindungen/adapter/a%20b');
  });
});

describe('hostWechsel', () => {
  it('meldet nichts bei gleichem Host, auch mit anderem Pfad oder anderer Schreibung', () => {
    expect(
      hostWechsel(
        felder,
        { url: 'https://alarm.example/api' },
        { url: 'https://ALARM.example/v2' },
      ),
    ).toEqual([]);
  });

  it('meldet einen anderen Host mit altem und neuem Namen', () => {
    expect(
      hostWechsel(
        felder,
        { url: 'https://alarm.example/api' },
        { url: 'https://alarm2.example/api' },
      ),
    ).toEqual([{ feld: 'Adresse', bisher: 'alarm.example', neu: 'alarm2.example' }]);
  });

  it('meldet auch die erste Adresse', () => {
    expect(hostWechsel(felder, {}, { url: 'https://alarm.example' })).toEqual([
      { feld: 'Adresse', bisher: null, neu: 'alarm.example' },
    ]);
  });

  it('meldet einen geänderten Host-Namen, nicht eine andere Schreibung', () => {
    expect(
      hostWechsel(felder, { server: 'smtp.a.example' }, { server: ' SMTP.A.example ' }),
    ).toEqual([]);
    expect(hostWechsel(felder, { server: 'smtp.a.example' }, { server: 'smtp.b.example' })).toEqual(
      [{ feld: 'Mailserver', bisher: 'smtp.a.example', neu: 'smtp.b.example' }],
    );
    expect(hostWechsel(felder, {}, { server: 'smtp.b.example' })).toEqual([
      { feld: 'Mailserver', bisher: null, neu: 'smtp.b.example' },
    ]);
    expect(hostWechsel(felder, { server: 'smtp.a.example' }, { server: '' })).toEqual([]);
  });

  it('übergeht eine unlesbare oder geleerte Adresse und Felder ohne URL', () => {
    expect(hostWechsel(felder, { url: 'https://a.example' }, { url: 'kein url' })).toEqual([]);
    expect(hostWechsel(felder, { url: 'https://a.example' }, { url: '' })).toEqual([]);
    expect(hostWechsel(felder, { standort: 'A' }, { standort: 'B' })).toEqual([]);
  });
});

describe('einstellungsRegeln', () => {
  const url = {
    name: 'playlist_url',
    bezeichnung: 'Adresse',
    typ: 'url',
    pflicht: true,
    max: 512,
  } as const;
  const muster = (httpImLan: boolean) =>
    einstellungsRegeln(url, httpImLan).find((r) => 'pattern' in r && r.pattern) as {
      pattern: RegExp;
      message: string;
    };

  it('verlangt https://, außer die Art erlaubt http:// im LAN (Server prüft den Rest)', () => {
    expect(muster(false).pattern.test('http://10.0.0.5/x')).toBe(false);
    expect(muster(false).pattern.test('https://a.example')).toBe(true);
    expect(muster(true).pattern.test('http://10.0.0.5:8888/d/index.m3u8')).toBe(true);
    expect(muster(true).pattern.test('https://a.example')).toBe(true);
    expect(muster(true).pattern.test('ftp://10.0.0.5/x')).toBe(false);
    expect(muster(true).message).toBe('Adresse beginnt mit https:// oder, im LAN, mit http://');
  });
});

describe('einstellungenVon', () => {
  it('trimmt Text, nimmt Zahlen als Zahl und lässt Leeres weg', () => {
    expect(
      einstellungenVon(felder, { url: ' https://a.example ', standort: '  ', seite: '25' }),
    ).toEqual({
      url: 'https://a.example',
      seite: 25,
    });
    expect(einstellungenVon(felder, { seite: null })).toEqual({});
  });
});

describe('adapterFehlerText', () => {
  it('nennt den Fehler im Klartext, mit Status, wenn das Ziel antwortete', () => {
    expect(adapterFehlerText('abgelehnt', 401)).toBe('Zugang abgelehnt (401)');
    expect(adapterFehlerText('zeitueberschreitung')).toBe('Keine Antwort in 20 s');
    expect(adapterFehlerText('geheimnis_fehlt')).toBe('Geheimnis fehlt');
  });

  it('beschreibt einen Versuch in einer Zeile', () => {
    expect(adapterVersuchText({ erfolg: true, anzahl: 4, probe: false })).toBe(
      'abgerufen · 4 Einträge',
    );
    expect(adapterVersuchText({ erfolg: true, status: 200, anzahl: 1, probe: true })).toBe(
      'erreichbar (200) · 1 Eintrag · Prüfung',
    );
    expect(adapterVersuchText({ erfolg: false, fehler_art: 'verbindung', probe: false })).toBe(
      'Keine Verbindung zum Ziel',
    );
  });
});

/** LLH-2126: Versand-Arten sprechen von Prüfung. */
describe('Versand-Art', () => {
  it('erkennt die Versand-Art am Zweck, eine fehlende Art nicht', () => {
    expect(isVersandArt({ zweck: 'versand' })).toBe(true);
    expect(isVersandArt({ zweck: 'abruf' })).toBe(false);
    expect(isVersandArt(undefined)).toBe(false);
  });

  it('nennt den Zustand „wartet“ je nach Zweck', () => {
    expect(adapterZustandAnzeige({ zustand: 'wartet' }).wort).toBe('noch nie abgerufen');
    expect(adapterZustandAnzeige({ zustand: 'wartet' }, true).wort).toBe('noch nicht geprüft');
    expect(adapterZustandAnzeige({ zustand: 'gestoert' }, true).wort).toBe('gestört');
  });

  it('zeigt einen Versuch einer Versand-Art ohne Eintragszahl', () => {
    const ok = { erfolg: true, anzahl: 0, probe: false } as const;
    expect(adapterVersuchText(ok)).toBe('abgerufen · 0 Einträge');
    expect(adapterVersuchText(ok, true)).toBe('erreichbar');
    expect(adapterVersuchText({ ...ok, probe: true }, true)).toBe('erreichbar · Prüfung');
    expect(
      adapterVersuchText({ erfolg: false, fehler_art: 'zeitueberschreitung', probe: false }, true),
    ).toBe('Keine Antwort in 20 s');
  });
});

/** LLH-2160: letzte Übergabe aus dem Ausgang an einer Versand-Anbindung. */
describe('letzteUebergabeAnzeige', () => {
  const at = '2026-12-10 10:00:00';
  it('nennt Übergabe und Zustellung normal', () => {
    expect(letzteUebergabeAnzeige({ at, channel: 'email', state: 'uebergeben' })).toEqual({
      wort: 'übergeben',
      ton: 'normal',
    });
    expect(letzteUebergabeAnzeige({ at, channel: 'fax', state: 'zugestellt' })).toEqual({
      wort: 'zugestellt',
      ton: 'normal',
    });
  });
  it('nennt Wiederholung und Fehlschlag mit dem Wortlaut der Versandliste', () => {
    expect(
      letzteUebergabeAnzeige({ at, channel: 'email', state: 'wartet', error: 'voruebergehend' }),
    ).toEqual({
      wort: 'wird wiederholt: Mailserver vorübergehend nicht erreichbar',
      ton: 'achtung',
    });
    expect(
      letzteUebergabeAnzeige({ at, channel: 'email', state: 'fehlgeschlagen', error: 'abgelehnt' }),
    ).toEqual({ wort: 'fehlgeschlagen: Vom Mailserver abgelehnt', ton: 'achtung' });
  });
  it('ohne Übergabe nichts', () => {
    expect(letzteUebergabeAnzeige(undefined)).toBeNull();
  });
});
