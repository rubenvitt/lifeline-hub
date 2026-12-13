import { EINGEFUEHRTE_KUERZEL } from '../anzeige/kuerzel';
import { describe, expect, it } from 'vitest';
import { parseAnySpec, serializeAnySpec } from '@einsatzzeichen/core/exact';
import { freiesZeichen } from './freiesZeichen';
import {
  KATALOG_ROH,
  katalogEintraegeZu,
  kuerzelZu,
  ORG_BESCHREIBUNG_ERSATZ,
  orgKatalog,
  type OrgBegriff,
  searchZeichen,
  wortkatalog,
} from './wortkatalog';

const kuerzel = (begriff: string) => searchZeichen(begriff).map((e) => e.kuerzel);

describe('Wortkatalog (LLH-2575)', () => {
  it('jeder Katalogeintrag zeichnet (Wächter)', () => {
    expect(wortkatalog().map((e) => e.id)).toEqual(KATALOG_ROH.map((e) => e.id));
    for (const e of wortkatalog()) {
      expect(freiesZeichen({ zeichen_spec: e.zeichenSpec }).vereinfacht, e.id).toBe(false);
    }
  });

  it('Kürzel und Ids sind eindeutig', () => {
    expect(new Set(KATALOG_ROH.map((e) => e.id)).size).toBe(KATALOG_ROH.length);
    expect(new Set(KATALOG_ROH.map((e) => e.kuerzel.toLowerCase())).size).toBe(KATALOG_ROH.length);
  });

  it('„rtw“ findet RTW zuerst', () => {
    expect(kuerzel('rtw')[0]).toBe('RTW');
    expect(kuerzel('RTW')[0]).toBe('RTW');
  });

  it('Kürzel vor Name: „el“ nennt EL vor ELW, beide vor Namenstreffern', () => {
    const k = kuerzel('el');
    expect(k.slice(0, 2)).toEqual(['EL', 'ELW']);
  });

  it('Umlaute wie Grundbuchstaben: „lösch“ und „losch“ finden LF und LZ', () => {
    expect(kuerzel('lösch')).toEqual(['LF', 'LZ']);
    expect(kuerzel('losch')).toEqual(['LF', 'LZ']);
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
    const rtw = wortkatalog().find((e) => e.id === 'rtw')!;
    const anders = JSON.stringify(parseAnySpec(rtw.zeichenSpec), null, 2);
    expect(serializeAnySpec(parseAnySpec(anders))).toBe(rtw.zeichenSpec);
    expect(katalogEintraegeZu(anders).map((e) => e.id)).toEqual(['rtw', 'ktw']);
  });

  it('gleiche Zeichen nennen alle Kürzel, fremde keins', () => {
    const rtw = wortkatalog().find((e) => e.id === 'rtw')!;
    expect(kuerzelZu(rtw.zeichenSpec)).toBe('RTW/KTW');
    const lf = wortkatalog().find((e) => e.id === 'lf')!;
    expect(kuerzelZu(lf.zeichenSpec)).toBe('LF');
    expect(kuerzelZu(serializeAnySpec({ kind: 'trailer' }))).toBeNull();
    expect(kuerzelZu(null)).toBeNull();
  });

  // Kürzel-Regel (frontend/AGENTS.md, LLH-1750): Kachel und Kartenbeschriftung zeigen das Kürzel
  // ohne Erklärung daneben. Erlaubt ist es nur als eingeführtes Kürzel oder als ganzes Wort.
  it('jedes Kürzel ist eingeführt (anzeige/kuerzel.ts) oder ein ganzes Wort', () => {
    const eingefuehrt = new Set(EINGEFUEHRTE_KUERZEL.flatMap((k) => k.kuerzel.split(', ')));
    const offen = wortkatalog()
      .map((e) => e.kuerzel)
      .filter((k) => !eingefuehrt.has(k) && !/^[A-ZÄÖÜ][a-zäöüß]+$/.test(k));
    expect(offen).toEqual([]);
  });
});

describe('Eigene Begriffe der Organisation (LLH-2579)', () => {
  const rtw = () => wortkatalog().find((e) => e.id === 'rtw')!;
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
    expect(searchZeichen('gw')).not.toContainEqual(expect.objectContaining({ kuerzel: 'GW-San' }));
  });

  it('nennt eigene Kürzel bei gleichem Zeichen nach den festen', () => {
    expect(kuerzelZu(rtw().zeichenSpec, orgKatalog([gwSan()]))).toBe('RTW/KTW/GW-San');
  });
});
