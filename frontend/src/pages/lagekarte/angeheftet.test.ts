import { describe, it, expect, beforeEach, vi } from 'vitest';
import { serializeAnySpec } from '@einsatzzeichen/core/exact';
import type { AnySpec } from '@einsatzzeichen/schema';
import {
  ANGEHEFTET_MAX,
  heftAn,
  isAngeheftet,
  loadAngeheftet,
  loeseAngeheftet,
  restoreAngeheftet,
  subscribeAngeheftet,
} from './angeheftet';

beforeEach(() => localStorage.clear());

const SCHLUESSEL = 'lfh:lagekarte:zeichen-angeheftet-v1';
const spec = (s: AnySpec) => serializeAnySpec(s);
const PERSON = spec({ kind: 'person' });
const GEFAHR = spec({ kind: 'hazard' });
const FAHRZEUG = spec({ kind: 'vehicle-land' });
const STELLE = spec({ kind: 'building' });
const EINHEIT = spec({ kind: 'formation' });

describe('angeheftet — Reihenfolge und Grenze', () => {
  it('liefert leer, solange nichts angeheftet ist', () => {
    expect(loadAngeheftet()).toEqual([]);
  });

  it('hält die Reihenfolge des Anheftens, das älteste vorn', () => {
    heftAn(PERSON);
    heftAn(GEFAHR);
    heftAn(FAHRZEUG);
    expect(loadAngeheftet()).toEqual([PERSON, GEFAHR, FAHRZEUG]);
  });

  it('heftet dasselbe Zeichen nur einmal an und lässt die Reihenfolge stehen', () => {
    heftAn(PERSON);
    heftAn(GEFAHR);
    expect(heftAn(PERSON)).toBeNull();
    expect(loadAngeheftet()).toEqual([PERSON, GEFAHR]);
  });

  it('lässt bei voller Reihe das älteste herausfallen und nennt es', () => {
    for (const s of [PERSON, GEFAHR, FAHRZEUG, STELLE]) heftAn(s);
    expect(loadAngeheftet()).toHaveLength(ANGEHEFTET_MAX);
    expect(heftAn(EINHEIT)).toBe(PERSON);
    expect(loadAngeheftet()).toEqual([GEFAHR, FAHRZEUG, STELLE, EINHEIT]);
  });

  it('löst ein Zeichen, die übrigen behalten ihre Reihenfolge', () => {
    for (const s of [PERSON, GEFAHR, FAHRZEUG]) heftAn(s);
    loeseAngeheftet(GEFAHR);
    expect(loadAngeheftet()).toEqual([PERSON, FAHRZEUG]);
    expect(isAngeheftet(GEFAHR)).toBe(false);
    expect(isAngeheftet(PERSON)).toBe(true);
  });

  it('stellt einen früheren Stand wieder her', () => {
    const vorher = [PERSON, GEFAHR, FAHRZEUG, STELLE];
    for (const s of vorher) heftAn(s);
    heftAn(EINHEIT);
    restoreAngeheftet(vorher);
    expect(loadAngeheftet()).toEqual(vorher);
  });
});

describe('angeheftet — Speicher', () => {
  it('überlebt ein Neuladen (liest aus localStorage)', () => {
    heftAn(PERSON);
    const roh = localStorage.getItem(SCHLUESSEL);
    localStorage.clear();
    localStorage.setItem(SCHLUESSEL, roh ?? '');
    expect(loadAngeheftet()).toEqual([PERSON]);
  });

  it('verwirft kaputtes JSON und unlesbare Einträge, ohne zu werfen', () => {
    localStorage.setItem(SCHLUESSEL, '{kaputt');
    expect(loadAngeheftet()).toEqual([]);
    localStorage.setItem(SCHLUESSEL, JSON.stringify([{ spec: 'kein zeichen' }, { spec: PERSON }]));
    expect(loadAngeheftet()).toEqual([PERSON]);
  });

  it('vergleicht kanonisch', () => {
    heftAn(PERSON);
    // Dieselbe Beschreibung, anders geschrieben (Einrückung): gilt als dasselbe Zeichen.
    const andersGeschrieben = JSON.stringify(JSON.parse(PERSON), null, 2);
    expect(andersGeschrieben).not.toBe(PERSON);
    expect(isAngeheftet(andersGeschrieben)).toBe(true);
    expect(isAngeheftet('kein zeichen')).toBe(false);
  });

  it('benachrichtigt Abonnenten, wenn ein anderes Fenster ändert', () => {
    const fn = vi.fn();
    const ab = subscribeAngeheftet(fn);
    window.dispatchEvent(new StorageEvent('storage', { key: SCHLUESSEL }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'etwas-anderes' }));
    ab();
    window.dispatchEvent(new StorageEvent('storage', { key: SCHLUESSEL }));
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('benachrichtigt Abonnenten bei jeder Änderung', () => {
    const fn = vi.fn();
    const ab = subscribeAngeheftet(fn);
    heftAn(PERSON);
    loeseAngeheftet(PERSON);
    ab();
    heftAn(GEFAHR);
    expect(fn).toHaveBeenCalledTimes(2);
  });
});
