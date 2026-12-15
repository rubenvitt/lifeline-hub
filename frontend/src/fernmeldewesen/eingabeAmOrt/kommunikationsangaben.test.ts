import { describe, expect, it } from 'vitest';
import type { Quelle } from '../../api/abrufZustand';
import type {
  Einheit,
  Einsatzabschnitt,
  KommunikationsStelle,
  KommunikationsVerbindung,
  Sprechgruppe,
} from '../../api/types';
import type { FuehrungsstelleQuelle } from '../../einsatz/fuehrungsstelle';
import {
  angabenDerStelle,
  entwurfAus,
  ersetzeErsteJeMittel,
  istLeer,
  pruefeEntwurf,
  schreibplan,
  stelleAus,
  vorgabeArt,
  type AngabenQuellen,
} from './kommunikationsangaben';

const sg = (id: number, betriebsart: 'TMO' | 'DMO', bezeichnung: string): Sprechgruppe =>
  ({ id, betriebsart, bezeichnung, sortier: 0, einsatz_lokal: false }) as Sprechgruppe;
const v = (id: number, mittel: KommunikationsVerbindung['mittel'], wert: string) =>
  ({ id, mittel, wert, hinweis: null }) as KommunikationsVerbindung;
const daten = <T>(liste: T[]): Quelle<T> => ({ zustand: 'daten', daten: liste });

const ABSCHNITT = {
  id: 3,
  name: 'Logistik',
  kurzbezeichnung: 'EA 3',
  rufname: null,
  sprechgruppen: [sg(11, 'DMO', '505'), sg(10, 'TMO', '311_F_EL')],
  verbindungen: [v(1, 'festnetz', '0561 1')],
} as unknown as Einsatzabschnitt;
const EINHEIT = {
  id: 20,
  name: 'Logistiktrupp',
  abschnitt_id: 3,
  abschnitt_name: 'Logistik',
  funkrufname: ' Rotkreuz Musterstadt 93-1 ',
  sprechgruppen: [],
  verbindungen: [v(2, 'mobil', '0170 1'), v(3, 'mobil', '0170 2')],
} as unknown as Einheit;
const STELLE = {
  id: 5,
  stellenart: 'leitstelle',
  bezeichnung: 'ILS Musterstadt',
  sprechgruppen: [{ sprechgruppe: sg(10, 'TMO', '311_F_EL'), status: 'geplant' }],
  verbindungen: [],
} as unknown as KommunikationsStelle;
const FS: FuehrungsstelleQuelle = {
  zustand: 'daten',
  daten: {
    bezeichnung: null,
    rufname: 'Florian Musterstadt 11-1',
    sprechgruppen: [],
    verbindungen: [],
    fahrzeug_ids: [4],
  },
} as unknown as FuehrungsstelleQuelle;

const QUELLEN: AngabenQuellen = {
  abschnitte: daten([ABSCHNITT]),
  einheiten: daten([EINHEIT]),
  fuehrungsstelle: FS,
  stellen: daten([STELLE]),
};

describe('stelleAus / vorgabeArt (LLH-2600)', () => {
  it('liest die Netzschlüssel, Komponenten tragen keine Angaben', () => {
    expect(stelleAus('fs')).toEqual({ art: 'fuehrungsstelle' });
    expect(stelleAus('ab-3')).toEqual({ art: 'abschnitt', id: 3 });
    expect(stelleAus('eh-20')).toEqual({ art: 'einheit', id: 20 });
    expect(stelleAus('ks-5')).toEqual({ art: 'extern', id: 5 });
    expect(stelleAus('ko-2')).toBeNull();
  });

  it('nennt die Lückenart von countLuecken, E-Mail zählt nicht', () => {
    expect(vorgabeArt('rufname')).toBe('ohne-funkrufname');
    expect(vorgabeArt('sprechgruppe')).toBe('ohne-sprechgruppe');
    expect(vorgabeArt('telefon')).toBe('ohne-telefon');
    expect(vorgabeArt('mobil')).toBe('ohne-telefon');
    expect(vorgabeArt('email')).toBeNull();
  });
});

describe('angabenDerStelle (LLH-2600)', () => {
  it('Abschnitt: gespeicherter Rufname (nie die Kurzbezeichnung), Sprechgruppen TMO vor DMO', () => {
    const a = angabenDerStelle('ab-3', QUELLEN)!;
    expect(a).toMatchObject({ titel: 'Logistik', einordnung: 'EA 3', rufname: null });
    expect(a.sprechgruppen.map((s) => s.id)).toEqual([10, 11]);
    expect(a.vorschlagsBezug).toEqual({ art: 'abschnitt', einheitenIds: [20] });
  });

  it('Einheit: Einordnung und „wie EA n“ aus ihrem Abschnitt', () => {
    const e = angabenDerStelle('eh-20', QUELLEN)!;
    expect(e).toMatchObject({
      titel: 'Logistiktrupp',
      einordnung: 'EA 3 Logistik',
      rufname: 'Rotkreuz Musterstadt 93-1',
    });
    expect(e.abschnitt?.kurz).toBe('EA 3');
    expect(e.abschnitt?.sprechgruppen.map((s) => s.id)).toEqual([10, 11]);
  });

  it('externe Stelle: kein Funkrufname, Sprechgruppen aus ihren Kanälen', () => {
    const k = angabenDerStelle('ks-5', QUELLEN)!;
    expect(k).toMatchObject({ titel: 'ILS Musterstadt', traegtRufname: false, rufname: null });
    expect(k.sprechgruppen.map((s) => s.id)).toEqual([10]);
  });

  it('Führungsstelle: Rufname und ihre Fahrzeuge für die Vorschläge', () => {
    expect(angabenDerStelle('fs', QUELLEN)).toMatchObject({
      titel: 'Führungsstelle',
      rufname: 'Florian Musterstadt 11-1',
      vorschlagsBezug: { art: 'fuehrungsstelle', fahrzeugIds: [4] },
    });
  });

  it('ohne geladene Quelle oder Datensatz: keine Angaben (ohne Altwert öffnet nichts)', () => {
    expect(angabenDerStelle('eh-99', QUELLEN)).toBeNull();
    expect(
      angabenDerStelle('eh-20', { ...QUELLEN, einheiten: { zustand: 'laden', daten: [] } }),
    ).toBeNull();
    expect(angabenDerStelle('ko-1', QUELLEN)).toBeNull();
  });
});

describe('schreibplan (LLH-2600, nur Geändertes)', () => {
  const basis = angabenDerStelle('eh-20', QUELLEN)!;

  it('unverändert: nichts zu senden', () => {
    expect(istLeer(schreibplan(basis, entwurfAus(basis)))).toBe(true);
  });

  it('nimmt je Mittel die erste Angabe, Leerraum zählt nicht als Änderung', () => {
    const e = entwurfAus(basis);
    expect(e).toMatchObject({ mobil: '0170 1', festnetz: '', email: '' });
    const plan = schreibplan(basis, { ...e, rufname: ' Rotkreuz Musterstadt 93-1', mobil: '' });
    expect(plan).toEqual({ verbindungen: { mobil: null }, anlegen: [], zuordnen: [], loesen: [] });
  });

  it('Sprechgruppen: zuordnen, lösen und neu anlegen getrennt', () => {
    const ab = angabenDerStelle('ab-3', QUELLEN)!;
    const plan = schreibplan(ab, {
      ...entwurfAus(ab),
      rufname: 'Florian Musterstadt 3',
      sprechgruppen: [10, 12, { betriebsart: 'DMO', bezeichnung: '506' }],
    });
    expect(plan).toEqual({
      rufname: 'Florian Musterstadt 3',
      anlegen: [{ betriebsart: 'DMO', bezeichnung: '506' }],
      zuordnen: [12],
      loesen: [11],
    });
  });

  it('externe Stelle: ein Rufname wird nie geschrieben', () => {
    const k = angabenDerStelle('ks-5', QUELLEN)!;
    expect(schreibplan(k, { ...entwurfAus(k), rufname: 'x' }).rufname).toBeUndefined();
  });
});

describe('ersetzeErsteJeMittel (LLH-2600)', () => {
  const liste = [
    { mittel: 'mobil' as const, wert: '0170 1', hinweis: 'Zugführer' },
    { mittel: 'mobil' as const, wert: '0170 2' },
  ];

  it('ersetzt die erste, hängt Fehlendes an, entfernt mit null; Hinweise bleiben', () => {
    expect(ersetzeErsteJeMittel(liste, { mobil: '0170 9', festnetz: '0561 1' })).toEqual([
      { mittel: 'mobil', wert: '0170 9', hinweis: 'Zugführer' },
      { mittel: 'mobil', wert: '0170 2' },
      { mittel: 'festnetz', wert: '0561 1' },
    ]);
    expect(ersetzeErsteJeMittel(liste, { mobil: null, email: null })).toEqual([
      { mittel: 'mobil', wert: '0170 2' },
    ]);
  });
});

describe('pruefeEntwurf (LLH-2600)', () => {
  it('spiegelt die Längengrenzen des Servers', () => {
    const leer = { rufname: '', sprechgruppen: [], festnetz: '', mobil: '', email: '' };
    expect(pruefeEntwurf(leer)).toBeNull();
    expect(pruefeEntwurf({ ...leer, rufname: 'x'.repeat(500) })).toMatch(/^Funkrufname: höchstens/);
    expect(pruefeEntwurf({ ...leer, email: 'x'.repeat(5000) })).toMatch(/^E-Mail: höchstens/);
  });
});
