import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EINGEFUEHRTE_KUERZEL } from '../anzeige/kuerzel';
import { describe, expect, it } from 'vitest';
import { SIGN_CATALOG, catalogEntry } from '@einsatzzeichen/core/catalog';
import { parseAnySpec, serializeAnySpec } from '@einsatzzeichen/core/exact';
import { freiesZeichen } from './freiesZeichen';
import {
  eintragZuId,
  KATALOG_ROH,
  katalogEintraegeZu,
  kuerzelZu,
  ORG_BESCHREIBUNG_ERSATZ,
  orgKatalog,
  type OrgBegriff,
  searchZeichen,
  TEILWORT_AB,
  weitereEintraege,
  wortkatalog,
} from './wortkatalog';

const kuerzel = (begriff: string) => searchZeichen(begriff).map((e) => e.kuerzel);
const eintrag = (id: string) => wortkatalog().find((e) => e.id === id)!;

/** Die Werteliste des Servers (`crates/lifeline-fuehrung/src/freies_zeichen/zeichen_werte.json`, LFH-836). */
const werteliste = JSON.parse(
  readFileSync(
    join(
      dirname(fileURLToPath(import.meta.url)),
      '..',
      '..',
      '..',
      'crates',
      'lifeline-fuehrung',
      'src',
      'freies_zeichen',
      'zeichen_werte.json',
    ),
    'utf8',
  ),
) as {
  spec: {
    felder: Record<string, { form: string; katalog?: unknown[]; werte?: string[] }>;
  };
};

/**
 * Nähme der Server diese Zeichenbeschreibung an? Nachgebaut für die Felder, die ein Katalogzeichen
 * berührt: gesperrte Felder (`verboten`), Beschriftungen (`zusatz`: genau eine aus `katalog`) und
 * Bezeichnungen (`katalog`: genau eine aus `werte`). Die übrigen Felder prüft der Server gegen
 * dieselben Werte der Bibliothek, aus der sie stammen.
 */
function serverNimmtAn(zeichenSpec: string): boolean {
  const spec = (JSON.parse(zeichenSpec) as { spec?: Record<string, unknown> }).spec;
  if (!spec) return true;
  return Object.entries(spec).every(([feld, wert]) => {
    const regel = werteliste.spec.felder[feld];
    if (!regel || regel.form === 'verboten') return false;
    if (regel.form === 'katalog') return (regel.werte ?? []).includes(wert as string);
    if (regel.form !== 'zusatz') return true;
    return (regel.katalog ?? []).some((l) => JSON.stringify(l) === JSON.stringify(wert));
  });
}

describe('Wortkatalog (LLH-2575)', () => {
  it('jeder Katalogeintrag zeichnet (Wächter)', () => {
    expect(wortkatalog().map((e) => e.id)).toEqual(KATALOG_ROH.map((e) => e.id));
    for (const e of wortkatalog()) {
      expect(freiesZeichen({ zeichen_spec: e.zeichenSpec }).vereinfacht, e.id).toBe(false);
    }
  });

  // LLH-2650: Was die Bibliothek führt, kommt aus ihrem Katalog.
  it('jeder Katalog-Verweis löst auf und zeichnet das Zeichen der Bibliothek (Wächter)', () => {
    const verweise = KATALOG_ROH.flatMap((r) => ('katalog' in r.zeichen ? [r] : []));
    expect(verweise.length).toBe(13);
    for (const r of verweise) {
      const id = (r.zeichen as { katalog: string }).katalog;
      const k = catalogEntry(id);
      expect(k, id).toBeDefined();
      const e = eintrag(r.id);
      expect(e.katalogId).toBe(k!.id);
      expect(e.zeichenSpec).toBe(serializeAnySpec(k!.spec));
      expect(e.name).toBe(k!.name);
      expect(e.kuerzel).toBe(k!.abbreviation ?? r.kuerzel);
    }
  });

  it('der Server nähme jeden Eintrag an, Kurzliste wie übrigen Katalog (Wächter)', () => {
    for (const e of [...wortkatalog(), ...weitereEintraege()]) {
      expect(serverNimmtAn(e.zeichenSpec), `${e.id}: ${e.zeichenSpec}`).toBe(true);
    }
  });

  it('RTW und KTW zeichnen verschieden, mit Kürzel oben links (DV 102 F.2.3/F.2.1)', () => {
    const rtw = eintrag('rtw');
    const ktw = eintrag('ktw');
    expect(rtw.zeichenSpec).not.toBe(ktw.zeichenSpec);
    expect(JSON.parse(rtw.zeichenSpec).spec.labels).toEqual({ topLeft: 'RTW' });
    expect(JSON.parse(ktw.zeichenSpec).spec.labels).toEqual({ topLeft: 'KTW' });
  });

  it('bisherige Kürzel und Namen bleiben Suchwörter', () => {
    expect(eintrag('lf')).toMatchObject({ kuerzel: 'LF 20', name: 'Löschfahrzeug 20' });
    expect(eintrag('lf').suchwoerter).toEqual(expect.arrayContaining(['LF', 'Löschfahrzeug']));
    expect(eintrag('elw').suchwoerter).toEqual(expect.arrayContaining(['ELW', 'KdoW']));
    expect(kuerzel('rettungshubschrauber')[0]).toBe('RTH');
    expect(kuerzel('elw')[0]).toBe('ELW 1');
  });

  it('der übrige Katalog folgt ohne die Einträge der Kurzliste, sonst vollständig', () => {
    const weitere = weitereEintraege();
    const ids = new Set(weitere.map((e) => e.id));
    for (const e of wortkatalog()) if (e.katalogId) expect(ids.has(e.katalogId), e.id).toBe(false);
    expect(weitere.length).toBe(Object.keys(SIGN_CATALOG).length - 13);
    for (const e of weitere) {
      expect(freiesZeichen({ zeichen_spec: e.zeichenSpec }).vereinfacht, e.id).toBe(false);
      expect(e.weitere).toBe(true);
    }
    expect(eintragZuId('rettungsdienst.leitender-notarzt')).toMatchObject({
      kuerzel: 'LNA',
      beschreibung: 'Rettungsdienst',
    });
  });

  // LLH-2666: Die Trupps setzen eine Bezeichnung (`designation`), die der Server jetzt annimmt.
  it('findet die Rettungshundetrupps mit ihrer Bezeichnung', () => {
    const bezeichnung = (e: { zeichenSpec: string }): unknown =>
      JSON.parse(e.zeichenSpec).spec?.designation;
    const trupps = searchZeichen('Rettungshund').filter((e) => bezeichnung(e) !== undefined);
    expect(trupps.map((e) => [e.id, bezeichnung(e)]).sort()).toEqual([
      ['fachdienste.rettungshundetrupp-flaechensuche', 'Fläche'],
      ['fachdienste.rettungshundetrupp-mantrailing', 'Trailing'],
      ['fachdienste.rettungshundetrupp-truemmersuche', 'Trümmer'],
    ]);
    expect(kuerzel('mantrailer')).toContain('Rettungshundetrupp Mantrailing');
  });

  it('findet im übrigen Katalog, hinter der Kurzliste', () => {
    expect(kuerzel('lna')[0]).toBe('LNA');
    const san = searchZeichen('sanität');
    const ersterWeiterer = san.findIndex((e) => e.weitere);
    expect(ersterWeiterer).toBeGreaterThan(0);
    expect(san.slice(ersterWeiterer).every((e) => e.weitere)).toBe(true);
  });

  it(`Teilwort-Treffer im übrigen Katalog erst ab ${TEILWORT_AB} Zeichen`, () => {
    const kurz = searchZeichen('ra');
    expect(
      kurz
        .filter((e) => e.weitere)
        .every((e) => [e.kuerzel, e.name].some((t) => t.toLowerCase().startsWith('ra'))),
    ).toBe(true);
  });

  it('Kürzel und Ids sind eindeutig', () => {
    expect(new Set(KATALOG_ROH.map((e) => e.id)).size).toBe(KATALOG_ROH.length);
    expect(new Set(KATALOG_ROH.map((e) => e.kuerzel.toLowerCase())).size).toBe(KATALOG_ROH.length);
  });

  it('„rtw“ findet RTW zuerst', () => {
    expect(kuerzel('rtw')[0]).toBe('RTW');
    expect(kuerzel('RTW')[0]).toBe('RTW');
  });

  it('Kürzel vor Name: „el“ nennt EL vor ELW 1, beide vor Namenstreffern', () => {
    const k = kuerzel('el');
    expect(k.slice(0, 2)).toEqual(['EL', 'ELW 1']);
  });

  it('Umlaute wie Grundbuchstaben: „lösch“ und „losch“ finden LF 20 und LZ zuerst', () => {
    expect(kuerzel('lösch').slice(0, 2)).toEqual(['LF 20', 'LZ']);
    expect(kuerzel('losch').slice(0, 2)).toEqual(['LF 20', 'LZ']);
  });

  it('findet über Suchwörter und Beschreibung', () => {
    expect(kuerzel('notarzt')).toContain('NEF');
    expect(kuerzel('sanit')).toEqual(expect.arrayContaining(['RTW', 'SEG', 'UHS']));
  });

  it('leerer Begriff und Unbekanntes liefern nichts', () => {
    expect(searchZeichen('  ')).toEqual([]);
    expect(searchZeichen('xyz')).toEqual([]);
  });

  it('findet den Eintrag auch aus einer nicht kanonisch geschriebenen Spec', () => {
    const rtw = eintrag('rtw');
    const anders = JSON.stringify(parseAnySpec(rtw.zeichenSpec), null, 2);
    expect(serializeAnySpec(parseAnySpec(anders))).toBe(rtw.zeichenSpec);
    expect(katalogEintraegeZu(anders).map((e) => e.id)).toEqual(['rtw']);
  });

  it('erkennt die früher gesetzte Form; gleiche Zeichen nennen alle Kürzel, fremde keins', () => {
    const rtw = eintrag('rtw');
    expect(kuerzelZu(rtw.zeichenSpec)).toBe('RTW');
    expect(rtw.fruehereSpec).toBeDefined();
    expect(eintrag('ktw').fruehereSpec).toBe(rtw.fruehereSpec);
    expect(kuerzelZu(rtw.fruehereSpec)).toBe('RTW/KTW');
    expect(kuerzelZu(eintrag('lf').zeichenSpec)).toBe('LF 20');
    expect(kuerzelZu(eintrag('lf').fruehereSpec)).toBe('LF 20');
    // Gleich geblieben (LZ, BtS): keine eigene frühere Form.
    expect(eintrag('lz').fruehereSpec).toBeUndefined();
    expect(kuerzelZu(serializeAnySpec({ kind: 'trailer', organization: 'polizei' }))).toBeNull();
    expect(kuerzelZu(null)).toBeNull();
  });

  it('nennt ein Zeichen aus dem übrigen Katalog mit dessen Kürzel', () => {
    const lna = eintragZuId('rettungsdienst.leitender-notarzt')!;
    expect(kuerzelZu(lna.zeichenSpec)).toBe('LNA');
  });

  // Kürzel-Regel (frontend/AGENTS.md, LLH-1750): Kachel und Kartenbeschriftung zeigen das Kürzel
  // ohne Erklärung daneben. Erlaubt ist es nur als eingeführtes Kürzel oder als ganzes Wort.
  // Ein eingeführtes Kürzel mit Typzahl („LF 20“, „ELW 1“) gilt als eingeführt.
  it('jedes Kürzel ist eingeführt (anzeige/kuerzel.ts) oder ein ganzes Wort', () => {
    const eingefuehrt = new Set(EINGEFUEHRTE_KUERZEL.flatMap((k) => k.kuerzel.split(', ')));
    const offen = wortkatalog()
      .map((e) => e.kuerzel)
      .filter((k) => !eingefuehrt.has(k.replace(/ \d+$/, '')) && !/^[A-ZÄÖÜ][a-zäöüß]+$/.test(k));
    expect(offen).toEqual([]);
  });
});

describe('Eigene Begriffe der Organisation (LLH-2579)', () => {
  const rtw = () => eintrag('rtw');
  const gwSan = (zeichen_spec = rtw().zeichenSpec): OrgBegriff => ({
    id: 7,
    kuerzel: 'GW-San',
    name: 'Gerätewagen Sanität',
    suchwoerter: ['Sanitätsdienst'],
    zeichen_spec,
  });

  it('macht aus einem Begriff einen markierten Eintrag mit kanonischer Spec', () => {
    const anders = JSON.stringify(parseAnySpec(rtw().zeichenSpec), null, 2);
    const [e] = orgKatalog([gwSan(anders)]);
    expect(e).toMatchObject({
      id: 'org-7',
      kuerzel: 'GW-San',
      org: true,
      beschreibung: ORG_BESCHREIBUNG_ERSATZ,
      zeichenSpec: rtw().zeichenSpec,
    });
  });

  it('lässt Begriffe weg, deren Zeichen nicht zeichnet', () => {
    expect(orgKatalog([gwSan('kein json'), gwSan('{"v":1,"spec":{"kind":"raumschiff"}}')])).toEqual(
      [],
    );
  });

  it('findet eigene Begriffe über Kürzel und Suchwort, bei gleichem Rang vor den festen', () => {
    const org = orgKatalog([gwSan()]);
    expect(searchZeichen('gw', org)[0]).toMatchObject({ kuerzel: 'GW-San', org: true });
    expect(searchZeichen('sanitätsd', org).map((e) => e.kuerzel)).toContain('GW-San');
    // Gleicher Rang (Kürzelanfang): der eigene vor dem festen.
    const eigenesRtw = orgKatalog([{ ...gwSan(), kuerzel: 'RTW-2' }]);
    expect(
      searchZeichen('rtw', eigenesRtw)
        .map((e) => e.kuerzel)
        .slice(0, 2),
    ).toEqual(['RTW', 'RTW-2']);
    expect(
      searchZeichen('rt', eigenesRtw)
        .map((e) => e.kuerzel)
        .slice(0, 2),
    ).toEqual(['RTW-2', 'RTW']);
    expect(searchZeichen('gw')).not.toContainEqual(expect.objectContaining({ org: true }));
  });

  it('nennt eigene Kürzel bei gleichem Zeichen nach den festen', () => {
    expect(kuerzelZu(rtw().zeichenSpec, orgKatalog([gwSan()]))).toBe('RTW/GW-San');
    // Ein Begriff, der noch die früher gesetzte Form trägt.
    const frueher = rtw().fruehereSpec!;
    expect(kuerzelZu(frueher, orgKatalog([gwSan(frueher)]))).toBe('RTW/KTW/GW-San');
  });
});
