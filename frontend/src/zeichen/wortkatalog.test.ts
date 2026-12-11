import { describe, expect, it } from 'vitest';
import { parseAnySpec, serializeAnySpec } from '@einsatzzeichen/core/exact';
import { freiesZeichen } from './freiesZeichen';
import { KATALOG_ROH, katalogEintragZu, kuerzelZu, sucheZeichen, wortkatalog } from './wortkatalog';

const kuerzel = (begriff: string) => sucheZeichen(begriff).map((e) => e.kuerzel);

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
    expect(sucheZeichen('  ')).toEqual([]);
    expect(sucheZeichen('xyz')).toEqual([]);
  });

  it('findet den Eintrag auch aus einer nicht kanonisch geschriebenen Spec', () => {
    const rtw = wortkatalog().find((e) => e.id === 'rtw')!;
    const anders = JSON.stringify(parseAnySpec(rtw.zeichenSpec), null, 2);
    expect(serializeAnySpec(parseAnySpec(anders))).toBe(rtw.zeichenSpec);
    expect(katalogEintragZu(anders)?.id).toBe('rtw');
  });

  it('gleiche Zeichen nennen alle Kürzel, fremde keins', () => {
    const rtw = wortkatalog().find((e) => e.id === 'rtw')!;
    expect(kuerzelZu(rtw.zeichenSpec)).toBe('RTW/KTW');
    const lf = wortkatalog().find((e) => e.id === 'lf')!;
    expect(kuerzelZu(lf.zeichenSpec)).toBe('LF');
    expect(kuerzelZu(serializeAnySpec({ kind: 'trailer' }))).toBeNull();
    expect(kuerzelZu(null)).toBeNull();
  });
});
