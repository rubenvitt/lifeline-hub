import { describe, expect, it } from 'vitest';
import type {
  Betreuungsstelle,
  BrListenEintrag,
  Einheit,
  Einsatzabschnitt,
  EinsatzFahrzeug,
  FahrzeugStatus,
  Fuehrungsstelle,
  FuehrungskraftKarte,
  Schaden,
  Uhs,
} from '../../api/types';
import { farbenDunkel } from '../../theme/tokens';
import { einsatzKeys } from '../../api/queryKeys';
import { lagebildKuerzen } from '../../offline/lagebildKuerzung';
import type { KarteMarker } from './marker';
import type { TierKartenEintrag } from './tierMarker';
import type { LayerSichtbar } from './Sidebar';
import { fachebeneKeys } from './fachebenen';
import {
  BAUM_KLAPP_VORGABE,
  EBENEN,
  EBENEN_GRUPPEN,
  FACHEBENEN_GRUPPEN,
  LEERE_ROHDATEN,
  baumKlappLesen,
  ebenenGruppen,
  filtereGruppe,
  gruppenZiel,
  gruppenZustand,
  auswahlRaster,
  auswahlUnterzeile,
  ebenenFarbe,
  ebenenZeilen,
  grundlageAufloesen,
  blindHinweis,
  grundlageOptionen,
  grundlageWert,
  letzteMeldungBlock,
  staerkeText,
  verortetAnzahl,
  type AuswahlRoh,
} from './leistenDaten';

const ALLE_AN: LayerSichtbar = {
  einsatzort: true,
  fuehrungsstelle: true,
  uhs: true,
  schaden: true,
  einheit: true,
  fahrzeug: true,
  fuehrung: true,
  abschnitt: true,
  zone: true,
  lagemeldung: true,
  freies_zeichen: true,
  person: true,
  betreuungsstelle: true,
  bereitstellungsraum: true,
  tier: true,
  sammelstelle: true,
};

const marker = (typ: KarteMarker['typ'], id = 1, label = 'X'): KarteMarker => ({
  schluessel: `${typ}-${id}`,
  typ,
  id,
  lat: 50,
  lon: 8,
  label,
  farbe: farbenDunkel.bedien,
});

/** Das sichtbare Etikett: Text und das antippbar erklärte Kürzel dahinter (LLH-1825). */
const etikett = (f: { label: string; labelKuerzel?: string }) =>
  f.labelKuerzel ? `${f.label} ${f.labelKuerzel}` : f.label;

describe('ebenenZeilen', () => {
  it('führt dieselben Schalter wie die Ebenen der Karte, jeden genau einmal', () => {
    const keys = EBENEN.map((e) => e.key).sort();
    expect(keys).toEqual((Object.keys(ALLE_AN) as (keyof LayerSichtbar)[]).sort());
  });

  it('zählt je Ebene die verorteten Marker ihres Typs', () => {
    const zeilen = ebenenZeilen(
      [marker('einheit', 1), marker('einheit', 2), marker('uhs', 3), marker('abschnitt', 4)],
      0,
      ALLE_AN,
      false,
    );
    const anzahl = Object.fromEntries(zeilen.map((z) => [z.key, z.anzahl]));
    expect(anzahl.einheit).toBe(2);
    expect(anzahl.uhs).toBe(1);
    expect(anzahl.abschnitt).toBe(1);
    expect(anzahl.fahrzeug).toBe(0);
  });

  it('markiert die Ebene, die nur der Verortungsauftrag zeichnet, als „eingeblendet“ (LLH-1125)', () => {
    const aus = { ...ALLE_AN, person: false, schaden: false };
    const frei = { zugriff: 'frei', anzahl: 1 } as const;
    const zeilen = ebenenZeilen([], 0, aus, false, frei, undefined, undefined, 'person');
    const person = zeilen.find((z) => z.key === 'person')!;
    // Der Schalter bleibt die Wahl: aus, aber eingeblendet.
    expect(person).toMatchObject({ sichtbar: false, eingeblendet: true });
    expect(zeilen.find((z) => z.key === 'schaden')!.eingeblendet).toBeFalsy();
    // Ohne Modulfreigabe gibt es nichts einzublenden.
    const gesperrt = ebenenZeilen(
      [],
      0,
      aus,
      false,
      { zugriff: 'gesperrt', anzahl: 0 },
      undefined,
      undefined,
      'person',
    );
    expect(gesperrt.find((z) => z.key === 'person')!.eingeblendet).toBeFalsy();
    // Ein Vorrang auf eine andere Ebene greift nur dort.
    const schaden = ebenenZeilen([], 0, aus, false, frei, undefined, undefined, 'schaden');
    expect(schaden.find((z) => z.key === 'schaden')!.eingeblendet).toBe(true);
    expect(schaden.find((z) => z.key === 'person')!.eingeblendet).toBeFalsy();
  });

  it('zählt Zonen aus der ungegatterten Liste — auch bei abgeschalteter Ebene', () => {
    // `zonenFeatures` wäre bei `layer.zone = false` leer, die Zeile zeigte „0" für vorhandene Zonen
    // — deshalb kommt die Zahl von außen.
    const zeilen = ebenenZeilen([], 3, { ...ALLE_AN, zone: false }, false);
    const zone = zeilen.find((z) => z.key === 'zone')!;
    expect(zone.anzahl).toBe(3);
    expect(zone.sichtbar).toBe(false);
  });

  it('führt die Führungsstelle als eigene Zeile mit ihrer Zahl, gleich nach dem Einsatzort (LFH-1181)', () => {
    const zeilen = ebenenZeilen(
      [marker('einsatzort'), marker('fuehrungsstelle')],
      0,
      ALLE_AN,
      false,
    );
    expect(zeilen.slice(0, 2)).toMatchObject([
      { key: 'einsatzort', anzahl: 1 },
      { key: 'fuehrungsstelle', name: 'Führungsstelle', anzahl: 1, sichtbar: true },
    ]);
    expect(verortetAnzahl([marker('einsatzort'), marker('fuehrungsstelle'), marker('uhs')])).toBe(
      1,
    );
  });

  it('zeigt im Fehlerfall „—" statt einer Null, die niemand geprüft hat', () => {
    const zeilen = ebenenZeilen([marker('uhs')], 2, ALLE_AN, true);
    expect(zeilen.every((z) => z.anzahl === '—')).toBe(true);
  });

  // Ebene „Betroffene": die Zeile folgt dem Zugriff, nicht bloß dem Schalter.
  it('„Betroffene" ohne Personenangabe: keine Zeile (Vorgabe „ausgeblendet")', () => {
    const zeilen = ebenenZeilen([], 0, ALLE_AN, false);
    expect(zeilen.map((z) => z.key)).not.toContain('person');
    expect(zeilen).toHaveLength(11);
  });

  it('„Betroffene" frei: Zeile mit der Zahl der übergebenen Personen-Marker, Schaltzustand vom Schalter', () => {
    const zeilen = ebenenZeilen([], 0, { ...ALLE_AN, person: false }, false, {
      zugriff: 'frei',
      anzahl: 3,
    });
    const person = zeilen.find((z) => z.key === 'person')!;
    expect(person).toMatchObject({ name: 'Betroffene', anzahl: 3, sichtbar: false });
    expect(person.sperrgrund).toBeUndefined();
    expect(zeilen).toHaveLength(12);
  });

  it('„Betroffene" gesperrt: Zeile mit Grund und OHNE Zahl — auch bei eingeschaltetem Schalter', () => {
    const zeilen = ebenenZeilen([], 0, ALLE_AN, false, { zugriff: 'gesperrt', anzahl: 5 });
    const person = zeilen.find((z) => z.key === 'person')!;
    expect(person.sperrgrund).toBe('Keine Berechtigung');
    expect(person.anzahl).toBeNull();
    // Nie „an": eine gesperrte Ebene zeichnet nichts, egal was die geteilte Ansicht sagt.
    expect(person.sichtbar).toBe(false);
  });

  it('„Betroffene" im Rückblick: Grund statt einer „0", die niemand gesichert hat', () => {
    const zeilen = ebenenZeilen([], 0, ALLE_AN, false, { zugriff: 'rueckblick', anzahl: 0 });
    const person = zeilen.find((z) => z.key === 'person')!;
    expect(person.sperrgrund).toBe('Nicht in gesicherten Lageständen');
    expect(person.anzahl).toBeNull();
  });

  it('„Betroffene" frei, aber die Personenliste scheiterte: „—" an dieser Zeile, die übrigen zählen', () => {
    const zeilen = ebenenZeilen([marker('uhs')], 0, ALLE_AN, false, {
      zugriff: 'frei',
      anzahl: 0,
      fehler: true,
    });
    expect(zeilen.find((z) => z.key === 'person')!.anzahl).toBe('—');
    expect(zeilen.find((z) => z.key === 'uhs')!.anzahl).toBe(1);
  });

  it('„Betroffene" ohne Netz mit nicht geladenen Fundorten: „—" statt „0" (LFH-1095)', () => {
    const zeilen = ebenenZeilen([], 0, ALLE_AN, false, {
      zugriff: 'frei',
      anzahl: 0,
      nichtGeladen: true,
    });
    expect(zeilen.find((z) => z.key === 'person')!.anzahl).toBe('—');
  });

  it('„Betroffene" ausgeblendet: keine Zeile', () => {
    const zeilen = ebenenZeilen([], 0, ALLE_AN, false, { zugriff: 'ausgeblendet', anzahl: 0 });
    expect(zeilen.map((z) => z.key)).not.toContain('person');
  });

  // Ebene „Betreuungsstellen": dieselbe Zugriffsregel, die Zahl aus den Markern.
  it('„Betreuungsstellen" ohne Angabe: keine Zeile (Vorgabe „ausgeblendet")', () => {
    const zeilen = ebenenZeilen([marker('betreuungsstelle')], 0, ALLE_AN, false);
    expect(zeilen.map((z) => z.key)).not.toContain('betreuungsstelle');
  });

  it('„Betreuungsstellen" frei: Zeile neben der UHS, gezählt aus den verorteten Markern', () => {
    const zeilen = ebenenZeilen(
      [marker('betreuungsstelle', 1), marker('betreuungsstelle', 2)],
      0,
      ALLE_AN,
      false,
      undefined,
      { zugriff: 'frei' },
    );
    const i = zeilen.findIndex((z) => z.key === 'betreuungsstelle');
    expect(zeilen[i]).toMatchObject({ name: 'Betreuungsstellen', anzahl: 2, sichtbar: true });
    expect(zeilen[i - 1].key).toBe('uhs');
  });

  it('„Betreuungsstellen" gesperrt: Grund, keine Zahl, nie „an"', () => {
    const zeilen = ebenenZeilen([], 0, ALLE_AN, false, undefined, { zugriff: 'gesperrt' });
    const z = zeilen.find((x) => x.key === 'betreuungsstelle')!;
    expect(z).toMatchObject({ anzahl: null, sichtbar: false, sperrgrund: 'Keine Berechtigung' });
  });

  // Ebene „Bereitstellungsräume" (LLH-1107): dieselbe Regel.
  it('„Bereitstellungsräume" ohne Angabe: keine Zeile (Vorgabe „ausgeblendet")', () => {
    const zeilen = ebenenZeilen([marker('bereitstellungsraum')], 0, ALLE_AN, false);
    expect(zeilen.map((z) => z.key)).not.toContain('bereitstellungsraum');
  });

  it('„Bereitstellungsräume" frei: Zeile nach den Betreuungsstellen, gezählt aus den Markern', () => {
    const zeilen = ebenenZeilen(
      [marker('bereitstellungsraum', 1), marker('bereitstellungsraum', 2)],
      0,
      ALLE_AN,
      false,
      undefined,
      { zugriff: 'frei' },
      { zugriff: 'frei' },
    );
    const i = zeilen.findIndex((z) => z.key === 'bereitstellungsraum');
    expect(zeilen[i]).toMatchObject({ name: 'Bereitstellungsräume', anzahl: 2, sichtbar: true });
    expect(zeilen[i - 1].key).toBe('betreuungsstelle');
  });

  it('„Bereitstellungsräume" gesperrt: Grund, keine Zahl, nie „an"', () => {
    const zeilen = ebenenZeilen([], 0, ALLE_AN, false, undefined, undefined, {
      zugriff: 'gesperrt',
    });
    const z = zeilen.find((x) => x.key === 'bereitstellungsraum')!;
    expect(z).toMatchObject({ anzahl: null, sichtbar: false, sperrgrund: 'Keine Berechtigung' });
  });

  // Ebene „Tiere" (LLH-1123): dieselbe Regel, Zeile nach den Bereitstellungsräumen.
  it('„Tiere" ohne Angabe: keine Zeile (Vorgabe „ausgeblendet")', () => {
    const zeilen = ebenenZeilen([marker('tier')], 0, ALLE_AN, false);
    expect(zeilen.map((z) => z.key)).not.toContain('tier');
  });

  it('„Tiere" frei: Zeile nach den Bereitstellungsräumen, gezählt aus den Markern', () => {
    const zeilen = ebenenZeilen(
      [marker('tier', 1), marker('tier', 2), marker('tier', 3)],
      0,
      ALLE_AN,
      false,
      undefined,
      { zugriff: 'frei' },
      { zugriff: 'frei' },
      null,
      { zugriff: 'frei' },
    );
    const i = zeilen.findIndex((z) => z.key === 'tier');
    expect(zeilen[i]).toMatchObject({ name: 'Tiere', anzahl: 3, sichtbar: true });
    expect(zeilen[i - 1].key).toBe('bereitstellungsraum');
  });

  it('„Tiere" gesperrt: Grund, keine Zahl, nie „an"', () => {
    const zeilen = ebenenZeilen([], 0, ALLE_AN, false, undefined, undefined, undefined, null, {
      zugriff: 'gesperrt',
    });
    const z = zeilen.find((x) => x.key === 'tier')!;
    expect(z).toMatchObject({ anzahl: null, sichtbar: false, sperrgrund: 'Keine Berechtigung' });
  });

  // Ebene „Sammelstellen" (LLH-1393): dieselbe Regel an der Grenze des Moduls Evakuierung.
  it('„Sammelstellen" ohne Angabe: keine Zeile (Vorgabe „ausgeblendet")', () => {
    const zeilen = ebenenZeilen([marker('sammelstelle')], 0, ALLE_AN, false);
    expect(zeilen.map((z) => z.key)).not.toContain('sammelstelle');
  });

  it('„Sammelstellen" frei: Zeile nach den Betreuungsstellen, gezählt aus den Markern', () => {
    const zeilen = ebenenZeilen(
      [marker('sammelstelle', 1), marker('sammelstelle', 2)],
      0,
      ALLE_AN,
      false,
      undefined,
      { zugriff: 'frei' },
      undefined,
      null,
      undefined,
      { zugriff: 'frei' },
    );
    const i = zeilen.findIndex((z) => z.key === 'sammelstelle');
    expect(zeilen[i]).toMatchObject({ name: 'Sammelstellen', anzahl: 2, sichtbar: true });
    expect(zeilen[i - 1].key).toBe('betreuungsstelle');
  });

  it('„Sammelstellen" gesperrt: Grund, keine Zahl, nie „an"', () => {
    const zeilen = ebenenZeilen(
      [],
      0,
      ALLE_AN,
      false,
      undefined,
      undefined,
      undefined,
      null,
      undefined,
      { zugriff: 'gesperrt' },
    );
    const z = zeilen.find((x) => x.key === 'sammelstelle')!;
    expect(z).toMatchObject({ anzahl: null, sichtbar: false, sperrgrund: 'Keine Berechtigung' });
  });

  it('trägt den Schaltzustand je Ebene', () => {
    const zeilen = ebenenZeilen([], 0, { ...ALLE_AN, schaden: false }, false);
    expect(zeilen.find((z) => z.key === 'schaden')!.sichtbar).toBe(false);
    expect(zeilen.find((z) => z.key === 'uhs')!.sichtbar).toBe(true);
  });
});

describe('ebenenFarbe', () => {
  it('nimmt die Rollen der Karte, wo die Karte eine Rolle zeichnet', () => {
    expect(ebenenFarbe('einsatzort', farbenDunkel)).toBe(farbenDunkel.marke);
    expect(ebenenFarbe('uhs', farbenDunkel)).toBe(farbenDunkel.bedien);
    expect(ebenenFarbe('zone', farbenDunkel)).toBe(farbenDunkel.alarm);
  });

  it('„Betroffene" trägt kein Bedien-Blau: die Marker zeichnen Sichtungsfarben, die Zeile bleibt neutral', () => {
    // Blau bedient — und ein Farbfeld kann fünf Sichtungsfarben nicht erklären; das tut die
    // Sichtungslegende.
    expect(ebenenFarbe('person', farbenDunkel)).not.toBe(farbenDunkel.bedien);
    expect(ebenenFarbe('person', farbenDunkel)).toBe(farbenDunkel.text2);
  });
});

describe('verortetAnzahl', () => {
  it('zählt Objekte, nicht den Einsatzort-Anker', () => {
    expect(verortetAnzahl([marker('einsatzort', 0), marker('uhs'), marker('einheit')])).toBe(2);
  });
});

const EINHEIT = {
  id: 1,
  name: 'Zug 1',
  typ_label: 'Zug',
  ist: { fuehrer: 1, unterfuehrer: 2, mannschaft: 9 },
  abschnitt_id: 4,
  abschnitt_name: 'Nord',
  fuehrer_name: 'Meier',
  status: {
    quelle: 'fahrzeuge',
    status: {
      status_id: 4,
      label: '4 – Am Einsatzort',
      kategorie: 'gebunden',
      fms_anker: 4,
      sortier: 40,
    },
    kategorie: 'gebunden',
    seit: '2026-09-21 09:12:00',
    verteilung: [],
  },
} as unknown as Einheit;

const FAHRZEUG = {
  id: 7,
  funkrufname: 'Florian 1',
  fahrzeugtyp: 'HLF 20',
  status_label: 'am Einsatzort',
  status_kategorie: 'gebunden',
  disponiert_at: '2026-09-21 09:12:00',
  einheit_id: 1,
  kennzeichen: null,
} as unknown as EinsatzFahrzeug;

const ROH: AuswahlRoh = {
  ...LEERE_ROHDATEN,
  einheiten: [EINHEIT],
  fahrzeuge: [FAHRZEUG],
  uhs: [{ id: 3, typ: 'bhp', status: 'aktiv', abschnitt_id: 4 } as unknown as Uhs],
  schaeden: [{ id: 9, status: 'offen', ausmass: 'gross' } as unknown as Schaden],
  abschnitte: [{ id: 4, name: 'Nord', leiter_name: 'Schulz' } as unknown as Einsatzabschnitt],
};

const zeit = (s: string | null | undefined) => `Z(${s})`;

const STELLE = {
  id: 7,
  art: 'notunterkunft',
  status: 'in_betrieb',
  abschnitt_id: 4,
  kapazitaet_personen: 150,
  belegung: { id: 1, belegt: 140, zeitpunkt_at: '2026-09-24 10:00:00' },
} as unknown as Betreuungsstelle;

describe('auswahlRaster — Führungsstelle (LFH-1181, LLH-2492)', () => {
  const fs: Fuehrungsstelle = {
    art: 'ortsfest',
    rufname: 'Florian 10/1',
    standort_adresse: 'Hauptstr. 1',
    standort_lat: 50,
    standort_lon: 8,
    sprechgruppen: [],
    verbindungen: [],
    fahrzeug_ids: [],
  };
  it('nennt die Adresse mit Netz', () => {
    const raster = auswahlRaster(marker('fuehrungsstelle'), { ...ROH, fuehrungsstelle: fs }, zeit);
    expect(raster.find((f) => f.label === 'Adresse')?.wert).toBe('Hauptstr. 1');
  });

  it('nennt die Adresse ohne Netz „nicht geladen“, nicht „—“', () => {
    const gekuerzt = lagebildKuerzen({
      queryKey: einsatzKeys.fuehrungsstelle(1),
      state: { data: fs },
    }).state.data as Fuehrungsstelle;
    const raster = auswahlRaster(
      marker('fuehrungsstelle'),
      { ...ROH, fuehrungsstelle: gekuerzt },
      zeit,
    );
    expect(raster.find((f) => f.label === 'Adresse')?.wert).toBe('nicht geladen');
    expect(raster.find((f) => f.label === 'Rufname')?.wert).toBe('Florian 10/1');
  });
});

describe('auswahlRaster — Betreuungsstelle (LFH-673)', () => {
  const roh: AuswahlRoh = { ...ROH, betreuungsstellen: [STELLE] };
  it('Status, Belegung „belegt / Kapazität" mit Auslastung, Abschnitt', () => {
    const raster = auswahlRaster(marker('betreuungsstelle', 7), roh, zeit);
    expect(raster.map((f) => [etikett(f), f.wert])).toEqual([
      ['Status', 'in Betrieb'],
      ['Belegung', '140 / 150'],
      ['Abschnitt', 'Nord'],
    ]);
    expect(raster[0].rolle).toBe('normal');
    expect(raster[1].rolle).toBe('achtung'); // ≥ 90 % „fast voll"
  });
  it('ohne Meldung „—" statt 0, ohne Kapazität nur die Zahl', () => {
    const ohne = { ...STELLE, belegung: undefined } as Betreuungsstelle;
    expect(
      auswahlRaster(marker('betreuungsstelle', 7), { ...roh, betreuungsstellen: [ohne] }, zeit)[1]
        .wert,
    ).toBe('—');
    const ohneKap = { ...STELLE, kapazitaet_personen: undefined } as Betreuungsstelle;
    const f = auswahlRaster(
      marker('betreuungsstelle', 7),
      { ...roh, betreuungsstellen: [ohneKap] },
      zeit,
    )[1];
    expect(f.wert).toBe('140');
    expect(f.rolle).toBeUndefined();
  });
  it('Unterzeile nennt die Einrichtungsstufe', () => {
    expect(auswahlUnterzeile(marker('betreuungsstelle', 7), roh)).toBe(
      'Betreuungsstelle · Notunterkunft',
    );
  });
});

const RAUM = {
  id: 7,
  bezeichnung: 'BR Sportplatz',
  status: 'aktiv',
  abschnitt_name: 'Nord',
  belegung: { einheiten: 1, fahrzeuge: 3, laengste_seit_at: '2026-10-16 08:15:00' },
  einheit_ids: [1],
} as unknown as BrListenEintrag;

describe('auswahlRaster — Bereitstellungsraum (LLH-1107)', () => {
  // Stärke im Raum aus der eigenen Ist-Stärke der Einheiten im Raum (LLH-1289).
  const einheit = {
    ...EINHEIT,
    ist: { fuehrer: 0, unterfuehrer: 2, mannschaft: 9 },
    ist_kumuliert: { fuehrer: 0, unterfuehrer: 2, mannschaft: 9 },
  };
  const roh: AuswahlRoh = { ...ROH, einheiten: [einheit], bereitstellungsraeume: [RAUM] };
  it('Status, Stärke über die Einheitenliste, Zahlen der Belegung vom Server, Abschnitt', () => {
    const raster = auswahlRaster(marker('bereitstellungsraum', 7), roh, zeit);
    expect(raster.map((f) => [etikett(f), f.wert])).toEqual([
      ['Status', 'aktiv'],
      ['Stärke F/UF/M//Σ', '0/2/9//11'],
      ['Fahrzeuge', '3'],
      ['Einheiten', '1'],
      ['Wartet seit', 'Z(2026-10-16 08:15:00)'],
      ['Abschnitt', 'Nord'],
    ]);
    expect(raster[0].rolle).toBe('normal');
  });
  it('fehlt eine Einheit in der Liste, steht „—" statt einer zu kleinen Stärke', () => {
    const raster = auswahlRaster(marker('bereitstellungsraum', 7), { ...roh, einheiten: [] }, zeit);
    expect(raster.find((f) => etikett(f) === 'Stärke F/UF/M//Σ')?.wert).toBe('—');
  });
  it('leerer Raum: keine Stärke, keine Wartezeit — „—", nichts erfunden', () => {
    const leer = {
      ...RAUM,
      einheit_ids: [],
      belegung: { einheiten: 0, fahrzeuge: 0 },
    } as BrListenEintrag;
    const raster = auswahlRaster(
      marker('bereitstellungsraum', 7),
      { ...roh, bereitstellungsraeume: [leer] },
      zeit,
    );
    expect(raster.find((f) => etikett(f) === 'Stärke F/UF/M//Σ')?.wert).toBe('—');
    expect(raster.find((f) => f.label === 'Wartet seit')?.wert).toBe('—');
  });
  it('Unterzeile nennt die Objektart', () => {
    expect(auswahlUnterzeile(marker('bereitstellungsraum', 7), roh)).toBe('Bereitstellungsraum');
  });
});

describe('auswahlRaster — Schaden (LLH-1115)', () => {
  it('Status, Ausmaß, Gefahr und Schadensgrad in Worten', () => {
    const roh: AuswahlRoh = {
      ...ROH,
      schaeden: [
        {
          id: 9,
          status: 'offen',
          ausmass: 'gross',
          gefahrenart: 'elektrizitaet',
          schadensgrad: 'zerstoert',
        } as unknown as Schaden,
      ],
    };
    const raster = auswahlRaster(marker('schaden', 9), roh, zeit);
    expect(raster.map((f) => [etikett(f), f.wert])).toEqual([
      ['Status', 'offen'],
      ['Ausmaß', 'groß'],
      ['Gefahr', 'Elektrizität'],
      ['Schadensgrad', 'total zerstört'],
    ]);
  });

  it('ohne Angabe steht ein Strich', () => {
    const raster = auswahlRaster(marker('schaden', 9), ROH, zeit);
    expect(raster.find((f) => f.label === 'Gefahr')?.wert).toBe('—');
    expect(raster.find((f) => f.label === 'Schadensgrad')?.wert).toBe('—');
  });
});

describe('auswahlRaster', () => {
  it('Einheit: Stärke in BOS-Schreibweise, Status mit Code, Seit, Abschnitt, Führer (LFH-609)', () => {
    const raster = auswahlRaster(marker('einheit', 1), ROH, zeit);
    expect(raster.map((f) => [etikett(f), f.wert])).toEqual([
      ['Stärke F/UF/M//Σ', '1/2/9//12'],
      ['Status', 'S4 · Am Einsatzort'],
      ['Seit', 'Z(2026-09-21 09:12:00)'],
      ['Abschnitt', 'Nord'],
      ['Führer', 'Meier'],
    ]);
    // S4 ist `gebunden` und damit neutral (Spec `statusrollen`, eon26eat D1).
    expect(raster[1].rolle).toBe('neutral');
  });

  it('Einheit gemischt: kein erfundener Status, Verteilung im Wert, „Seit" bleibt leer', () => {
    const gemischt = {
      ...EINHEIT,
      status: {
        quelle: 'gemischt',
        kategorie: 'gebunden',
        verteilung: [
          {
            status: {
              status_id: 3,
              label: '3 – Auf Anfahrt',
              kategorie: 'gebunden',
              fms_anker: 3,
              sortier: 30,
            },
            anzahl: 1,
          },
          {
            status: {
              status_id: 4,
              label: '4 – Am Einsatzort',
              kategorie: 'gebunden',
              fms_anker: 4,
              sortier: 40,
            },
            anzahl: 2,
          },
        ],
      },
    } as unknown as Einheit;
    const raster = auswahlRaster(marker('einheit', 1), { ...ROH, einheiten: [gemischt] }, zeit);
    expect(raster.find((f) => f.label === 'Status')?.wert).toBe('gemischt (1× S3 · 2× S4)');
    expect(raster.find((f) => f.label === 'Seit')?.wert).toBe('—');
  });

  it('Fahrzeug: Status mit Rolle aus der Statuskategorie, Seit, Disponiert-Zeit, Einheit', () => {
    const mitSeit = { ...FAHRZEUG, status_seit: '2026-09-21 10:05:00' } as EinsatzFahrzeug;
    const raster = auswahlRaster(marker('fahrzeug', 7), { ...ROH, fahrzeuge: [mitSeit] }, zeit);
    // `gebunden` ist neutral (Spec `statusrollen`, eon26eat D1).
    expect(raster[0]).toMatchObject({ label: 'Status', wert: 'am Einsatzort', rolle: 'neutral' });
    expect(raster[1]).toEqual({ label: 'Seit', wert: 'Z(2026-09-21 10:05:00)' });
    expect(raster[2]).toEqual({ label: 'Disponiert', wert: 'Z(2026-09-21 09:12:00)' });
    expect(raster[3]).toMatchObject({ label: 'Einheit', wert: 'Zug 1' });
  });

  it('Fahrzeug mit Sprechwunsch: der Katalog-Anker 5 färbt gelb (eon26eat D2)', () => {
    const sprechwunsch = {
      ...FAHRZEUG,
      status_id: 55,
      status_label: 'Sprechwunsch',
    } as EinsatzFahrzeug;
    const stati = [
      { id: 55, label: '5 – Sprechwunsch', kategorie: 'gebunden', fms_anker: 5, sortier: 50 },
    ] as FahrzeugStatus[];
    const mit = auswahlRaster(
      marker('fahrzeug', 7),
      { ...ROH, fahrzeuge: [sprechwunsch], fahrzeugStati: stati },
      zeit,
    );
    expect(mit[0]).toMatchObject({ label: 'Status', rolle: 'achtung' });
    // Ohne Katalog bleibt die Kategorie: neutral.
    const ohne = auswahlRaster(marker('fahrzeug', 7), { ...ROH, fahrzeuge: [sprechwunsch] }, zeit);
    expect(ohne[0]).toMatchObject({ label: 'Status', rolle: 'neutral' });
  });

  it('Fahrzeug ohne bekannten Wechselzeitpunkt: „Seit" ist „—", nicht die Dispozeit', () => {
    const raster = auswahlRaster(marker('fahrzeug', 7), ROH, zeit);
    expect(raster.find((f) => f.label === 'Seit')?.wert).toBe('—');
  });

  it('UHS: Abschnittsname über die Abschnittsliste', () => {
    const raster = auswahlRaster(marker('uhs', 3), ROH, zeit);
    expect(raster.find((f) => f.label === 'Abschnitt')?.wert).toBe('Nord');
  });

  it('Abschnitt: Leiter und Zahl der zugeordneten Einheiten', () => {
    const raster = auswahlRaster(marker('abschnitt', 4), ROH, zeit);
    expect(raster.map((f) => [etikett(f), f.wert])).toEqual([
      ['Leiter', 'Schulz'],
      ['Einheiten', '1'],
    ]);
  });

  it('Abschnitt: zählt, wer in ihm steht — mit geerbtem Abschnitt, ohne aufgelöste (LLH-1744)', () => {
    const roh: AuswahlRoh = {
      ...ROH,
      einheiten: [
        EINHEIT,
        { ...EINHEIT, id: EINHEIT.id + 1, abschnitt_id: null, ueber_einheit_id: EINHEIT.id },
        { ...EINHEIT, id: EINHEIT.id + 2, abschnitt_id: null, ueber_einheit_id: EINHEIT.id + 1 },
        { ...EINHEIT, id: EINHEIT.id + 3, aufgeloest_at: '2026-11-16 10:00:00' },
      ],
    };
    // Zug, Gruppe und Trupp stehen in Nord (4); die aufgelöste zählt nicht.
    const raster = auswahlRaster(marker('abschnitt', 4), roh, zeit);
    expect(raster.find((f) => f.label === 'Einheiten')?.wert).toBe('3');
  });

  it('ohne Rohdatensatz kein Raster — nichts wird erfunden', () => {
    expect(auswahlRaster(marker('einheit', 99), ROH, zeit)).toEqual([]);
    expect(auswahlRaster(marker('einsatzort', 0), ROH, zeit)).toEqual([]);
  });

  it('zeigt „—" für leere Angaben statt eines leeren Feldes', () => {
    const ohne = { ...EINHEIT, abschnitt_name: null, fuehrer_name: '  ' } as unknown as Einheit;
    const raster = auswahlRaster(marker('einheit', 1), { ...ROH, einheiten: [ohne] }, zeit);
    expect(raster.find((f) => f.label === 'Abschnitt')?.wert).toBe('—');
    expect(raster.find((f) => f.label === 'Führer')?.wert).toBe('—');
  });
});

describe('letzteMeldungBlock (LFH-610)', () => {
  const rueck = (bezug_id: number, inhalt: string, meldeweg: 'funk' | 'telefon' = 'funk') => ({
    bezug_id,
    meldung_id: bezug_id * 10,
    lfd_nr: 3,
    ereigniszeit: '2026-09-21 14:11:00',
    inhalt,
    meldeweg,
    faellig_at: '2026-09-21 15:11:00',
  });
  const MIT: AuswahlRoh = {
    ...ROH,
    rueckmeldungen: {
      frist_min: 60,
      seit_eintreffen: [],
      einheiten: [rueck(1, 'Sandsackverbau hält.'), rueck(2, 'andere', 'telefon')],
      abschnitte: [rueck(4, 'direkt an Nord')],
    },
  };

  it('Einheit: Wortlaut und Meta-Zeile „Zeit · Meldeweg"', () => {
    expect(letzteMeldungBlock(marker('einheit', 1), MIT, zeit)).toEqual({
      text: 'Sandsackverbau hält.',
      meta: 'Z(2026-09-21 14:11:00) · Funk',
    });
    expect(letzteMeldungBlock(marker('einheit', 2), MIT, zeit)?.meta).toMatch(/· Telefon$/);
  });

  it('kein Block, wenn die Rückmeldungen nicht vorliegen (lädt, 403, Historie)', () => {
    expect(letzteMeldungBlock(marker('einheit', 1), ROH, zeit)).toBeNull();
    expect(letzteMeldungBlock(marker('einheit', 1), LEERE_ROHDATEN, zeit)).toBeNull();
  });

  it('kein Block für eine Einheit ohne Meldung — nichts erfunden', () => {
    expect(letzteMeldungBlock(marker('einheit', 99), MIT, zeit)).toBeNull();
  });

  it('nur Einheiten: ein Abschnitt mit gleicher id liest nicht die Einheitsliste', () => {
    // Einheit-id 4 gibt es nicht, Abschnitt 4 hat eine Meldung — der Abschnittsmarker bleibt leer,
    // und eine Einheit mit der id eines Abschnitts träfe nie dessen Meldung.
    expect(letzteMeldungBlock(marker('abschnitt', 4), MIT, zeit)).toBeNull();
    expect(letzteMeldungBlock(marker('fahrzeug', 1), MIT, zeit)).toBeNull();
    expect(letzteMeldungBlock(marker('einheit', 4), MIT, zeit)).toBeNull();
  });
});

describe('auswahlUnterzeile', () => {
  it('Objektart plus Typ, wo die Daten ihn tragen', () => {
    expect(auswahlUnterzeile(marker('einheit', 1), ROH)).toBe('Einheit · Zug');
    expect(auswahlUnterzeile(marker('fahrzeug', 7), ROH)).toBe('Fahrzeug · HLF 20');
    expect(auswahlUnterzeile(marker('fuehrung', 5), ROH)).toBe('Personal');
  });
});

describe('staerkeText', () => {
  it('schreibt F/UF/M//Σ und „—" ohne Angabe', () => {
    expect(staerkeText({ fuehrer: 0, unterfuehrer: 1, mannschaft: 3 })).toBe('0/1/3//4');
    expect(staerkeText(null)).toBe('—');
  });
});

describe('Kartengrundlage', () => {
  const STILE = [
    { name: 'Liberty', url: 'x', typ: 'vektor', attribution: null },
    { name: 'TopPlus', url: 'y', typ: 'raster', attribution: null },
    { name: 'Satellit (Esri)', url: 'z', typ: 'raster', attribution: null },
  ] as never[];

  it('ein Segment je Online-Stil, dazu Offline und „Ohne Karte“ — Satellit ist ein Stil (LFH-616)', () => {
    const optionen = grundlageOptionen(STILE, true);
    expect(optionen.map((o) => o.label)).toEqual([
      'Liberty',
      'TopPlus',
      'Satellit (Esri)',
      'Offline',
      'Ohne Karte',
    ]);
    expect(optionen.every((o) => o.gesperrt == null)).toBe(true);
  });

  it('sperrt, was nicht konfiguriert ist, statt es wegzulassen', () => {
    const optionen = grundlageOptionen([], false);
    expect(optionen.map((o) => [o.label, o.gesperrt != null])).toEqual([
      ['Online', true],
      ['Offline', true],
      ['Ohne Karte', false],
    ]);
  });

  it('LFH-971: der Grund einer Sperre sagt, wo die Grundlage eingerichtet wird', () => {
    const optionen = grundlageOptionen([], false);
    expect(optionen.map((o) => o.gesperrt)).toEqual([
      'Online-Karte nicht konfiguriert (Verwaltung › Karten)',
      'Offline-Karte nicht konfiguriert (Verwaltung › Karten)',
      undefined,
    ]);
    // Der Wert bleibt `blind`, nur die Beschriftung wechselt.
    expect(optionen[2].wert).toBe('blind');
  });

  it('LLH-2738: ohne Internet sagt das gesperrte Online, dass es hier abgeschaltet ist', () => {
    const optionen = grundlageOptionen([], true, true);
    expect(optionen.map((o) => [o.label, o.gesperrt])).toEqual([
      ['Online', 'Online-Karte auf diesem Server abgeschaltet'],
      ['Offline', undefined],
      ['Ohne Karte', undefined],
    ]);
  });

  it('LFH-971: der Hinweis ohne Karte unterscheidet gewählt und nicht konfiguriert', () => {
    expect(blindHinweis(grundlageOptionen(STILE, false))).toBe('Ohne Hintergrundkarte');
    expect(blindHinweis(grundlageOptionen([], true))).toBe('Ohne Hintergrundkarte');
    expect(blindHinweis(grundlageOptionen([], false))).toBe(
      'Keine Kartengrundlage konfiguriert (Verwaltung › Karten)',
    );
  });

  it('bildet Modus und Stil hin und zurück ab', () => {
    expect(grundlageWert('online', 'TopPlus', STILE)).toBe('online:TopPlus');
    expect(grundlageWert('online', null, STILE)).toBe('online:Liberty');
    expect(grundlageWert('offline', 'TopPlus', STILE)).toBe('offline');
    expect(grundlageAufloesen('online:TopPlus')).toEqual({
      basemap: 'online',
      stilName: 'TopPlus',
    });
    expect(grundlageAufloesen('blind')).toEqual({ basemap: 'blind', stilName: null });
    expect(grundlageAufloesen('offline')).toEqual({ basemap: 'offline', stilName: null });
  });
});

describe('Personal in der Leiste — Einsatzfunktion als Text (LLH-1239)', () => {
  const person = (teil: Partial<FuehrungskraftKarte>): FuehrungskraftKarte => ({
    id: 3,
    einsatz_id: 1,
    name: 'Erika Funk',
    lat: 50,
    lon: 8,
    tz_fachaufgabe: null,
    tz_organisation: null,
    funktion: 'Sanitäter',
    ist_einheitsfuehrer: false,
    ist_abschnittsleiter: false,
    ...teil,
  });
  const zeit = () => '—';

  it('Unterzeile nennt die Einsatzfunktion, ohne sie die Qualifikation', () => {
    const mit = {
      ...LEERE_ROHDATEN,
      fuehrungskraefte: [person({ einsatzfunktion: 'Sprechfunker' })],
    };
    expect(auswahlUnterzeile(marker('fuehrung', 3), mit)).toBe('Personal · Sprechfunker');
    const ohne = { ...LEERE_ROHDATEN, fuehrungskraefte: [person({})] };
    expect(auswahlUnterzeile(marker('fuehrung', 3), ohne)).toBe('Personal · Sanitäter');
    const leer = { ...LEERE_ROHDATEN, fuehrungskraefte: [person({ funktion: null })] };
    expect(auswahlUnterzeile(marker('fuehrung', 3), leer)).toBe('Personal');
  });

  it('Raster zeigt Funktion und Qualifikation getrennt', () => {
    const mit = {
      ...LEERE_ROHDATEN,
      fuehrungskraefte: [person({ einsatzfunktion: 'Sprechfunker' })],
    };
    expect(auswahlRaster(marker('fuehrung', 3), mit, zeit)).toEqual([
      { label: 'Funktion', wert: 'Sprechfunker', mono: false },
      { label: 'Qualifikation', wert: 'Sanitäter', mono: false },
    ]);
    // Alter Lage-Stand ohne das Feld: Funktion leer, Qualifikation bleibt.
    const ohne = { ...LEERE_ROHDATEN, fuehrungskraefte: [person({})] };
    expect(auswahlRaster(marker('fuehrung', 3), ohne, zeit)).toEqual([
      { label: 'Funktion', wert: '—', mono: false },
      { label: 'Qualifikation', wert: 'Sanitäter', mono: false },
    ]);
  });
});

// ── Ebenenbaum (LLH-1028): reine Gruppierung ────────────────────────────────────────────

describe('Gruppen des Ebenenbaums', () => {
  it('ordnet jede eigene Ebene genau einer Gruppe zu', () => {
    const zugeordnet = EBENEN_GRUPPEN.flatMap((g) => g.ebenen);
    expect([...zugeordnet].sort()).toEqual(EBENEN.map((e) => e.key).sort());
    expect(new Set(zugeordnet).size).toBe(zugeordnet.length);
  });

  it('ordnet jede Fachebene genau einer Untergruppe zu', () => {
    const zugeordnet = FACHEBENEN_GRUPPEN.flatMap((g) => g.ebenen);
    expect([...zugeordnet].sort()).toEqual([...fachebeneKeys()].sort());
    expect(new Set(zugeordnet).size).toBe(zugeordnet.length);
  });

  it('Gruppen in fester Reihenfolge mit den Zeilen des Entwurfs', () => {
    expect(EBENEN_GRUPPEN.map((g) => [g.name, g.ebenen])).toEqual([
      ['Kräfte', ['einheit', 'fahrzeug', 'fuehrung', 'abschnitt', 'bereitstellungsraum']],
      [
        'Lage',
        ['einsatzort', 'fuehrungsstelle', 'zone', 'schaden', 'lagemeldung', 'freies_zeichen'],
      ],
      ['Betroffene & Versorgung', ['person', 'uhs', 'betreuungsstelle', 'sammelstelle', 'tier']],
    ]);
    expect(FACHEBENEN_GRUPPEN.map((g) => [g.name, g.ebenen])).toEqual([
      ['Warnungen', ['nina', 'dwd']],
      ['Wasser', ['pegelonline', 'hochwasser']],
      ['Umwelt', ['luftqualitaet', 'odl']],
      ['Verkehr & Infrastruktur', ['autobahn', 'autobahn_parken', 'kritis', 'energie']],
      ['Satellitenauswertung', ['copernicus', 'copernicus_bilder']],
      ['Drohne', ['drohne']],
    ]);
  });

  it('verteilt die Zeilen auf ihre Gruppen und zählt an/gesamt', () => {
    const zeilen = ebenenZeilen(
      [],
      0,
      { ...ALLE_AN, fahrzeug: false, bereitstellungsraum: false },
      false,
      { zugriff: 'frei', anzahl: 0 },
      { zugriff: 'frei' },
      { zugriff: 'frei' },
      null,
      { zugriff: 'frei' },
    );
    const gruppen = ebenenGruppen(zeilen);
    expect(gruppen.map((g) => [g.kennung, g.zeilen.map((z) => z.key), g.an, g.gesamt])).toEqual([
      ['kraefte', ['einheit', 'fahrzeug', 'fuehrung', 'abschnitt', 'bereitstellungsraum'], 3, 5],
      [
        'lage',
        ['einsatzort', 'fuehrungsstelle', 'zone', 'schaden', 'lagemeldung', 'freies_zeichen'],
        6,
        6,
      ],
      ['betroffene', ['person', 'uhs', 'betreuungsstelle', 'tier'], 4, 4],
    ]);
  });

  it('eine ausgeblendete Ebene fehlt auch in ihrer Gruppe, eine gesperrte zählt nur zu „gesamt“', () => {
    const zeilen = ebenenZeilen([], 0, ALLE_AN, false, { zugriff: 'gesperrt', anzahl: 4 });
    const betroffene = ebenenGruppen(zeilen).find((g) => g.kennung === 'betroffene')!;
    // Betreuungsstellen und Tiere ohne Angabe: ausgeblendet, also keine Zeile.
    expect(betroffene.zeilen.map((z) => z.key)).toEqual(['person', 'uhs']);
    expect([betroffene.an, betroffene.gesamt]).toEqual([1, 2]);
  });
});

describe('Gruppenschalter', () => {
  const z = (sichtbar: boolean, sperrgrund?: string) => ({ sichtbar, sperrgrund });

  it('an, aus und teilweise über die frei zugänglichen Ebenen', () => {
    expect(gruppenZustand([z(true), z(true)])).toBe('an');
    expect(gruppenZustand([z(false), z(false)])).toBe('aus');
    expect(gruppenZustand([z(true), z(false)])).toBe('teilweise');
  });

  it('eine gesperrte Ebene zählt nicht mit — sie ist nie an', () => {
    expect(gruppenZustand([z(true), z(false, 'Keine Berechtigung')])).toBe('an');
  });

  it('ohne frei zugängliche Ebene gibt es keinen Schalter', () => {
    expect(gruppenZustand([z(false, 'Keine Berechtigung')])).toBeNull();
    expect(gruppenZustand([])).toBeNull();
  });

  it('aus und teilweise schalten alles an, an schaltet alles aus', () => {
    expect(gruppenZiel('aus')).toBe(true);
    expect(gruppenZiel('teilweise')).toBe(true);
    expect(gruppenZiel('an')).toBe(false);
  });
});

describe('Ebene suchen', () => {
  const zeilen = [{ name: 'Pegel / Hochwasser' }, { name: 'Hochwasser-Meldeklassen (LHP)' }];

  it('ohne Begriff bleibt alles stehen', () => {
    expect(filtereGruppe('', ['Wasser'], zeilen)).toEqual(zeilen);
    expect(filtereGruppe('   ', ['Wasser'], zeilen)).toEqual(zeilen);
  });

  it('trifft den Namen der Ebene ohne Rücksicht auf Groß- und Kleinschreibung', () => {
    expect(filtereGruppe('pegel', ['Fachebenen', 'Wasser'], zeilen)).toEqual([zeilen[0]]);
    expect(filtereGruppe(' LHP ', ['Fachebenen', 'Wasser'], zeilen)).toEqual([zeilen[1]]);
  });

  it('trifft der Name einer Gruppe, steht die ganze Gruppe', () => {
    expect(filtereGruppe('wass', ['Fachebenen', 'Wasser'], zeilen)).toEqual(zeilen);
    expect(filtereGruppe('fach', ['Fachebenen', 'Wasser'], zeilen)).toEqual(zeilen);
  });

  it('ohne Treffer bleibt die Gruppe leer', () => {
    expect(filtereGruppe('xyz', ['Fachebenen', 'Wasser'], zeilen)).toEqual([]);
  });
});

describe('Klappzustand des Ebenenbaums', () => {
  it('Vorgabe: Kräfte und Lage offen, die übrigen Gruppen zu', () => {
    expect(BAUM_KLAPP_VORGABE).toMatchObject({
      kraefte: true,
      lage: true,
      betroffene: false,
      fachebenen: false,
      hintergrund: false,
      // Fremdebenen (LLH-2099) stehen offen: wer eine hinzufügt, sieht sie sofort.
      fremdebenen: true,
    });
  });

  it('liest eine gespeicherte Wahl, ungültige und fehlende Einträge fallen auf die Vorgabe', () => {
    expect(baumKlappLesen(null)).toEqual(BAUM_KLAPP_VORGABE);
    expect(baumKlappLesen('kaputt')).toEqual(BAUM_KLAPP_VORGABE);
    expect(
      baumKlappLesen(JSON.stringify({ kraefte: false, fachebenen: true, x: true, lage: 1 })),
    ).toEqual({ ...BAUM_KLAPP_VORGABE, kraefte: false, fachebenen: true });
  });
});

const TIER: TierKartenEintrag = {
  id: 7,
  registrier_nr: 7,
  status: 'vermisst',
  spezies: 'hund',
  rufname: 'Bello',
  antreff_lat: 51.9,
  antreff_lon: 8.8,
};

describe('auswahlRaster — Tier (LLH-1123)', () => {
  const roh: AuswahlRoh = { ...ROH, tiere: [TIER] };
  it('Status mit Rolle, Tierart und Rufname, keine Zeile „Fundort“ (LLH-2492) — der Rufname nur hier, nicht auf der Karte', () => {
    const raster = auswahlRaster(marker('tier', 7), roh, zeit);
    expect(raster.map((f) => [etikett(f), f.wert])).toEqual([
      ['Status', 'vermisst'],
      ['Tierart', 'Hund'],
      ['Rufname', 'Bello'],
    ]);
    expect(raster[0].rolle).toBe('achtung');
  });
  it('ein offenes Tier ohne Rufname: „—", keine Rolle', () => {
    const offen = { ...TIER, status: 'aktiv', rufname: null } as const;
    const raster = auswahlRaster(marker('tier', 7), { ...roh, tiere: [offen] }, zeit);
    expect(raster.map((f) => f.wert)).toEqual(['aktiv', 'Hund', '—']);
    expect(raster[0].rolle).toBeUndefined();
  });
  it('fehlt das Tier in der Liste, bleibt das Raster leer', () => {
    expect(auswahlRaster(marker('tier', 8), roh, zeit)).toEqual([]);
  });
  it('Unterzeile nennt die Objektart', () => {
    expect(auswahlUnterzeile(marker('tier', 7), roh)).toBe('Tier');
  });
});

describe('auswahlRaster — Sammelstelle (LLH-1393)', () => {
  const bezirk = {
    id: 4,
    einsatz_id: 1,
    bezeichnung: 'Nord',
    abschnitt_name: 'EA Süd',
    plan_personen: 120,
    plan_erhebung: 'gezaehlt',
    raeumung: 'laeuft',
    sammelstelle: 'Parkplatz Sporthalle',
    sammelstelle_lat: 51.9,
    sammelstelle_lon: 8.8,
    flaechen: 0,
    stand: { id: 1, evakuiert: 40, erhebung: 'gezaehlt', zeitpunkt_at: '2026-11-02 10:00:00' },
    angelegt_at: '2026-11-02 09:00:00',
  } as const;
  const roh: AuswahlRoh = { ...ROH, bezirke: [bezirk] };
  it('Räumung mit Rolle, Stand und Abschnitt des Bezirks', () => {
    const raster = auswahlRaster(marker('sammelstelle', 4), roh, zeit);
    expect(raster.map((f) => [etikett(f), f.wert])).toEqual([
      ['Räumung', 'läuft'],
      ['Evakuiert', '40 · von 120 geplant'],
      ['Abschnitt', 'EA Süd'],
    ]);
    // „läuft“ ist planmäßig und neutral (eon26eat D3).
    expect(raster[0].rolle).toBe('neutral');
  });
  it('fehlt der Bezirk, bleibt das Raster leer', () => {
    expect(auswahlRaster(marker('sammelstelle', 9), roh, zeit)).toEqual([]);
  });
  it('Unterzeile: Objektart und Freitext der Sammelstelle', () => {
    expect(auswahlUnterzeile(marker('sammelstelle', 4), roh)).toBe(
      'Sammelstelle · Parkplatz Sporthalle',
    );
  });
});

describe('auswahlRaster — Fahrzeug, Quelle der Position (LLH-2091)', () => {
  const raster = (f: Partial<EinsatzFahrzeug>, m: Partial<KarteMarker> = {}) =>
    auswahlRaster(
      { ...marker('fahrzeug', 7), ...m },
      { ...ROH, fahrzeuge: [{ ...FAHRZEUG, ...f } as EinsatzFahrzeug] },
      zeit,
    ).find((x) => x.label === 'Position');

  it('nennt Quelle und Alter wie der Marker', () => {
    const z = raster({ position_quelle: 'einwurf' }, { untertitel: 'Ortung · vor 3 min' });
    expect(z?.wert).toBe('Ortung · vor 3 min');
    expect(z?.rolle).toBeUndefined();
  });

  it('nennt veraltet in Worten und mit Rolle achtung', () => {
    const z = raster(
      { position_quelle: 'einwurf' },
      { untertitel: 'Ortung · vor 7 min', deckkraft: 0.5 },
    );
    expect(z?.wert).toBe('Ortung · vor 7 min · veraltet');
    expect(z?.rolle).toBe('achtung');
  });

  it('nennt manuell ohne Alter', () => {
    expect(raster({ position_quelle: 'manuell', lat: 50, lon: 8 })?.wert).toBe('manuell');
  });

  it('lässt die Zeile ohne Quelle weg', () => {
    expect(raster({ position_quelle: null })).toBeUndefined();
  });
});
