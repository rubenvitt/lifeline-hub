import { describe, expect, it } from 'vitest';
import type { InstanzKopplungAnzeige, InstanzUebersicht } from '../api/types';
import {
  codeAusstellenSperre,
  codeVorOrtSperre,
  gefundenZeile,
  iosPushHubBandText,
  iosPushHubBandTitel,
  kopplungHinweise as kopplungHinweiseMit,
  kopplungZustandZeile,
  richtungText,
  schluesselZeile,
  spiegelEinsatzZeile,
  stammdatenZeile,
  zertifikatWarnt,
  zertifikatZeile,
} from './instanzText';

// `zeit` ist Pflicht (LLH-2086), damit die Seite sie nicht vergessen kann; hier zeigt sie den Rohwert.
const kopplungHinweise = (
  k: InstanzKopplungAnzeige,
  datentraegerBestaetigt = true,
  zeit: (wert: string) => string = (wert) => wert,
  fuehrungHier = false,
) => kopplungHinweiseMit(k, datentraegerBestaetigt, zeit, fuehrungHier);

const kopplung = (teil: Partial<InstanzKopplungAnzeige> = {}): InstanzKopplungAnzeige => ({
  id: 1,
  art: 'standard',
  gegenueber_name: 'Hub DRK',
  gegenueber_kennung: 'k',
  gegenueber_fingerabdruck: 'ABCD-EFGH',
  richtung: 'meldet_sich',
  gegenueber_adresse: 'https://hub.example.org',
  zustand: 'aktiv',
  protokoll: 'passt',
  zuletzt_gesehen_at: '2026-11-08 12:00:00',
  gegenueber_softwarestand: '1.2.0',
  wartende_schluessel: 0,
  ohne_gueltigen_schluessel: false,
  org: {
    id: 1,
    fremde_org_name: 'DRK KV Nord',
    fremde_org_kennung: 'k/1',
    angelegt_at: '2026-11-08 11:00:00',
    stammdaten: {
      stand: 0,
      hinweise: [],
      geheimnisse_verteilt: true,
      konten_mit_geheimnis: 0,
      konto_konflikte: [],
    },
  },
  spiegel: { einsaetze: [] },
  ...teil,
});

const zeit = (w: string) => `[${w}]`;

describe('instanzText', () => {
  it('Zustandszeile nennt Zustand, zuletzt gesehen, Stand und Org', () => {
    expect(kopplungZustandZeile(kopplung(), zeit)).toBe(
      'aktiv · zuletzt gesehen [2026-11-08 12:00:00] · Stand 1.2.0 · Org dort: DRK KV Nord',
    );
    expect(
      kopplungZustandZeile(
        kopplung({
          zustand: 'angebahnt',
          zuletzt_gesehen_at: undefined,
          gegenueber_softwarestand: undefined,
        }),
        zeit,
      ),
    ).toBe('wartet auf erste Meldung · noch nie gesehen · Org dort: DRK KV Nord');
  });

  it('Richtung ohne Hub und ELW', () => {
    expect(richtungText(kopplung())).toBe('diese Instanz meldet sich dort');
    expect(richtungText(kopplung({ richtung: 'wird_gemeldet' }))).toBe('meldet sich hier');
  });

  // LLH-2487: Führung je Einsatz nur an einer Seite an, oder dort unbekannt (älterer Stand).
  it('Hinweis zum Schalter der Führung je Einsatz', () => {
    const mit = (dort: boolean | undefined, hier: boolean, teil = {}) =>
      kopplungHinweise(kopplung({ gegenueber_fuehrung_an: dort, ...teil }), true, zeit, hier);
    expect(mit(false, true)).toEqual(['Führung je Einsatz bei Hub DRK aus']);
    expect(mit(true, false)).toEqual(['Führung je Einsatz hier aus, bei Hub DRK an']);
    expect(mit(undefined, true)).toEqual(['Führung je Einsatz bei Hub DRK unbekannt']);
    expect(mit(true, true)).toEqual([]);
    expect(mit(false, false)).toEqual([]);
    expect(mit(undefined, false)).toEqual([]);
    // Nach dem Widerruf meldet niemand mehr: der Stand wäre veraltet.
    expect(mit(false, true, { zustand: 'widerrufen' })).toEqual([]);
  });

  it('Hinweise: Update, Uhr, Fehler, bleibender Hinweis', () => {
    expect(kopplungHinweise(kopplung())).toEqual([]);
    expect(kopplungHinweise(kopplung({ uhr_abweichung_s: 119 }))).toEqual([]);
    expect(
      kopplungHinweise(
        kopplung({
          protokoll: 'update_gegenueber',
          uhr_abweichung_s: -400,
          letzter_fehler: 'nicht erreichbar: Zeitüberschreitung',
          hinweis: 'Unterschriftsschlüssel von X abgelehnt',
        }),
      ),
    ).toEqual([
      'Update nötig: das Gegenüber ist zu alt',
      'Uhr weicht um 400 s ab',
      'Letzte Meldung: nicht erreichbar: Zeitüberschreitung',
      'Unterschriftsschlüssel von X abgelehnt',
    ]);
    // LLH-1678: Eine Gegenstelle vor Ort vor Protokoll 4 trägt keinen Führungswechsel.
    expect(
      kopplungHinweise(
        kopplung({ art: 'vor_ort', gegenueber_name: 'ELW 2', gegenueber_protokoll: 3 }),
      ),
    ).toEqual(['Führungswechsel vor Ort erst nach Update von ELW 2']);
    expect(kopplungHinweise(kopplung({ art: 'vor_ort', gegenueber_protokoll: 4 }))).toEqual([]);
    expect(kopplungHinweise(kopplung({ art: 'vor_ort', gegenueber_protokoll: null }))).toEqual([]);
    expect(kopplungHinweise(kopplung({ protokoll: 'update_hier' }))).toEqual([
      'Update nötig: diese Instanz ist zu alt',
    ]);
  });

  it('Hinweise: wartende Schlüssel und Kopplung ohne gültigen Schlüssel (LLH-1605)', () => {
    expect(kopplungHinweise(kopplung({ wartende_schluessel: 1 }))).toEqual([
      '1 neuer Unterschriftsschlüssel wartet auf Bestätigung',
    ]);
    expect(kopplungHinweise(kopplung({ wartende_schluessel: 2 }))).toEqual([
      '2 neue Unterschriftsschlüssel warten auf Bestätigung',
    ]);
    expect(kopplungHinweise(kopplung({ ohne_gueltigen_schluessel: true }))).toEqual([
      'Kein gültiger Unterschriftsschlüssel mehr: Kopplung widerrufen und neu koppeln',
    ]);
  });

  it('Hinweis: das Push-Relais sperrt den Hub (LLH-2074)', () => {
    expect(
      kopplungHinweise(
        kopplung({ gegenueber_ios_push_gesperrt_seit: '2026-11-23 08:15:00' }),
        true,
        () => '08:15',
      ),
    ).toEqual([
      'iOS-Push an Hub-Konten kommt nicht an: das Push-Relais sperrt den Hub (seit 08:15)',
    ]);
  });

  it('keine Sperre an einer widerrufenen Kopplung oder Zuordnung (LLH-2074)', () => {
    const gesperrt = { gegenueber_ios_push_gesperrt_seit: '2026-11-23 08:15:00' };
    expect(
      kopplungHinweise(kopplung({ ...gesperrt, zustand: 'widerrufen' }), true, () => '08:15'),
    ).not.toContainEqual(expect.stringContaining('iOS-Push'));
    const k = kopplung(gesperrt);
    expect(
      kopplungHinweise({ ...k, org: { ...k.org, widerrufen_at: '2026-11-23 09:00:00' } }, true),
    ).not.toContainEqual(expect.stringContaining('iOS-Push'));
  });

  it('Band zur Sperre des Hubs: Titel und Text (LLH-2074)', () => {
    expect(iosPushHubBandTitel('Hub Nord')).toBe(
      'iOS-Push über den Hub „Hub Nord“ wird nicht zugestellt',
    );
    expect(iosPushHubBandText('08:15')).toBe(
      'Das Push-Relais sperrt den Hub seit 08:15. Alarme erreichen iPhones von Hub-Konten nicht; ' +
        'Web Push und die offene App bleiben. Den Betreiber des Hubs informieren.',
    );
  });

  it('Schlüsselzeile eines wartenden Schlüssels nennt Zustand und Unterzeichner', () => {
    expect(
      schluesselZeile(
        {
          id: 3,
          benutzer_name: 'Bea',
          bezeichnung: 'Stick',
          fingerabdruck: 'AAAA-BBBB',
          zustand: 'wartet_auf_bestaetigung',
          herkunft: 'gegenueber',
          eigen: false,
          erstellt_at: '2026-11-09 08:00:00',
          fremde_org_name: 'DRK LV',
          gegengezeichnet_von: 'Anna',
          unterzeichner_fingerabdruck: 'CCCC-DDDD',
          erklaert_at: '2026-11-09 07:59:00',
        },
        zeit,
      ),
    ).toBe('wartet auf Bestätigung · von DRK LV · gegengezeichnet von Anna');
  });

  it('Widerruf, der noch nicht zugestellt ist, steht als Hinweis', () => {
    const offen = kopplung({
      zustand: 'widerrufen',
      letzter_fehler: 'nicht erreichbar: Zeitüberschreitung',
    });
    expect(kopplungHinweise(offen)).toEqual([
      'Widerruf noch nicht beim Gegenüber, wird nachgereicht',
      'Letzte Meldung: nicht erreichbar: Zeitüberschreitung',
    ]);
    expect(kopplungHinweise(kopplung({ zustand: 'widerrufen' }))).toEqual([]);
    expect(
      kopplungHinweise(
        kopplung({ zustand: 'widerrufen', richtung: 'wird_gemeldet', letzter_fehler: 'x' }),
      ),
    ).toEqual(['Letzte Meldung: x']);
  });

  it('Stammdaten: Hinweise aus der Übernahme und fehlende Plattenbestätigung (LLH-1493)', () => {
    const org = (teil: Partial<InstanzKopplungAnzeige['org']['stammdaten']>) => ({
      ...kopplung().org,
      stammdaten: { ...kopplung().org.stammdaten, ...teil },
    });
    expect(
      kopplungHinweise(
        kopplung({ org: org({ hinweise: ['Konto „admin“ ist hier schon vergeben.'] }) }),
      ),
    ).toEqual(['Konto „admin“ ist hier schon vergeben.']);
    expect(kopplungHinweise(kopplung(), false)).toEqual([
      'Geheimnisse nicht verteilt: Datenträgerverschlüsselung nicht bestätigt',
    ]);
    expect(
      kopplungHinweise(
        kopplung({ richtung: 'wird_gemeldet', org: org({ geheimnisse_verteilt: false }) }),
      ),
    ).toEqual([
      'Kontogeheimnisse gehen nicht hinaus: Datenträgerverschlüsselung dort nicht bestätigt',
    ]);
    expect(stammdatenZeile(kopplung({ org: org({ stand: 42 }) }))).toBe(
      'Stammdaten übernommen bis Stand 42',
    );
    expect(stammdatenZeile(kopplung())).toBeNull();
    expect(
      stammdatenZeile(
        kopplung({ richtung: 'wird_gemeldet', org: org({ konten_mit_geheimnis: 3 }) }),
      ),
    ).toBe('Kontogeheimnisse dort: 3 Konten');
  });

  it('Code ausstellen ist ohne Passkeys oder eigenen Schlüssel gesperrt', () => {
    const u = (teil: Partial<InstanzUebersicht>): InstanzUebersicht => ({
      name: 'ELW',
      kennung: 'k',
      fingerabdruck: 'F',
      protokoll: 1,
      softwarestand: '1',
      passkeys_eingerichtet: true,
      eigener_schluessel: true,
      datentraeger_bestaetigt: true,
      fuehrung_an: true,
      tls_eigen: true,
      lan_entdeckung: false,
      kopplungen: [],
      schluessel: [],
      ...teil,
    });
    expect(codeAusstellenSperre(u({}))).toBeUndefined();
    // Direktkopplung (LLH-1497): zusätzlich nur mit eigenem TLS.
    expect(codeVorOrtSperre(u({}))).toBeUndefined();
    expect(codeVorOrtSperre(u({ tls_eigen: false }))).toBe(
      'Eine Direktkopplung vor Ort braucht TLS an dieser Instanz (--tls)',
    );
    expect(codeVorOrtSperre(u({ eigener_schluessel: false }))).toBe(
      'Erst einen eigenen Unterschriftsschlüssel registrieren',
    );
    expect(codeAusstellenSperre(u({ eigener_schluessel: false }))).toBe(
      'Erst einen eigenen Unterschriftsschlüssel registrieren',
    );
    expect(codeAusstellenSperre(u({ passkeys_eingerichtet: false }))).toBe(
      'Passkeys sind an dieser Instanz nicht eingerichtet',
    );
  });
});

describe('Abgleich der Einsätze (LLH-1492, Spec `einsatz-spiegel`)', () => {
  it('nennt gespiegelt oder geliefert, Stand, letzten Abgleich und ein Ende', () => {
    expect(
      spiegelEinsatzZeile(
        {
          einsatz_id: 4,
          bezeichnung: 'Hochwasser',
          gespiegelt: true,
          stand: 812,
          letzter_abgleich_at: '2026-11-10 08:00:00',
          beendet: false,
        },
        zeit,
      ),
    ).toBe('hier gespiegelt · Stand 812 · letzter Abgleich [2026-11-10 08:00:00]');
    expect(
      spiegelEinsatzZeile(
        { einsatz_id: 5, bezeichnung: 'Fest', gespiegelt: false, stand: 0, beendet: true },
        zeit,
      ),
    ).toBe('von hier geliefert · Stand 0 · noch kein Abgleich · Abgleich beendet');
  });

  it('übernimmt den Hinweis des Abgleichs an die Kopplung', () => {
    expect(
      kopplungHinweise(
        kopplung({
          spiegel: { einsaetze: [], hinweis: 'Gegenüber spiegelt noch nicht (Update nötig).' },
        }),
      ),
    ).toContain('Gegenüber spiegelt noch nicht (Update nötig).');
    expect(kopplungHinweise(kopplung())).toEqual([]);
  });
});

describe('Direktkopplung vor Ort (LLH-1497)', () => {
  it('nennt an einer Direktkopplung keine Hinweise zu Kontogeheimnissen', () => {
    const ohneVerteilung = {
      ...kopplung().org,
      stammdaten: { ...kopplung().org.stammdaten, geheimnisse_verteilt: false },
    };
    expect(
      kopplungHinweise(kopplung({ richtung: 'wird_gemeldet', org: ohneVerteilung })),
    ).toContain(
      'Kontogeheimnisse gehen nicht hinaus: Datenträgerverschlüsselung dort nicht bestätigt',
    );
    expect(
      kopplungHinweise(
        kopplung({ art: 'vor_ort', richtung: 'wird_gemeldet', org: ohneVerteilung }),
      ),
    ).toEqual([]);
    expect(kopplungHinweise(kopplung({ art: 'vor_ort' }), false)).toEqual([]);
  });

  it('nennt den Zustand des Zertifikats nur an einer Direktkopplung', () => {
    expect(zertifikatZeile(kopplung())).toBeNull();
    const vorOrt = (zertifikat: InstanzKopplungAnzeige['zertifikat']) =>
      kopplung({ art: 'vor_ort', zertifikat });
    expect(zertifikatZeile(vorOrt('bestaetigt'))).toBe('Zertifikat bestätigt');
    expect(zertifikatWarnt(vorOrt('bestaetigt'))).toBe(false);
    expect(zertifikatZeile(vorOrt('passt_nicht'))).toBe(
      'Zertifikat passt nicht: es geht nichts hinaus',
    );
    expect(zertifikatWarnt(vorOrt('passt_nicht'))).toBe(true);
    expect(zertifikatZeile(vorOrt('gegenstelle_kennt_aelteres'))).toBe(
      'Gegenstelle kennt ein älteres Zertifikat dieser Instanz',
    );
  });

  it('beschreibt eine gefundene Instanz mit Fingerabdruck, Protokoll und Kopplung', () => {
    const g = {
      kennung: 'k-1',
      name: 'ELW 1',
      fingerabdruck: 'AB12',
      protokoll: 3,
      adressen: ['https://10.0.0.2:8443', 'https://[2001:db8::5]:8443'],
      gekoppelt: false,
      mehrfach: false,
    };
    // Die Adressen stehen je mit eigenem Knopf darunter (LLH-2181).
    expect(gefundenZeile(g)).toBe('AB12 · Protokoll 3');
    expect(gefundenZeile({ ...g, adressen: [], gekoppelt: true })).toBe(
      'AB12 · ohne Adresse · Protokoll 3 · schon gekoppelt',
    );
  });
});
