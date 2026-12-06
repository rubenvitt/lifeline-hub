import { describe, expect, it } from 'vitest';
import type { Fernmeldenetz } from './fernmeldeskizze';
import {
  kanalWeitere,
  verschmelzeGehaltene,
  type KanalBedienung,
  type KanalPosten,
} from './kanalBedienung';
import type { SkizzenAktionen } from './skizzenAktionen';
import type { SprechgruppenTeilnehmer, SprechgruppenZeile } from './sprechgruppenplan';

/** Haltefolge der Kanalbelegung (LLH-2413): was nach „Aus … lösen“ wieder eingesetzt wird. */

const TEILNEHMER: SprechgruppenTeilnehmer = {
  art: 'einheit',
  key: 'eh-1',
  id: 1,
  name: '1. Zug',
  rufname: null,
  ziel: null,
};

const zeile = (id: number, teilnehmer: SprechgruppenTeilnehmer[]): SprechgruppenZeile => ({
  key: `sg-${id}`,
  id,
  bezeichnung: String(id),
  betriebsart: 'DMO',
  bedingung: 'DMO',
  hinweis: null,
  herkunft: 'einsatzlokal',
  teilnehmer: { art: 'vollstaendig', teilnehmer },
});

const posten = (z: SprechgruppenZeile): KanalPosten => ({ id: 1, zeile: z, t: TEILNEHMER, pos: 0 });

describe('verschmelzeGehaltene', () => {
  it('setzt die Zeile mit dem gehaltenen Teilnehmer wieder ein, solange die Sprechgruppe im Netz steht', () => {
    const z = zeile(505, [TEILNEHMER]);
    const ergebnis = verschmelzeGehaltene([], [posten(z)], new Set([505]));
    expect(ergebnis.map((r) => r.id)).toEqual([505]);
  });

  it('setzt die Zeile einer aus dem Netz entfernten Sprechgruppe nicht wieder ein', () => {
    const z = zeile(505, [TEILNEHMER]);
    expect(verschmelzeGehaltene([], [posten(z)], new Set())).toEqual([]);
  });

  it('ohne Netzangabe bleibt es beim Wiedereinsetzen', () => {
    const z = zeile(505, [TEILNEHMER]);
    expect(verschmelzeGehaltene([], [posten(z)])).toHaveLength(1);
  });
});

describe('kanalWeitere', () => {
  const bedienung = (mitWeg = true): KanalBedienung => ({
    aktionen: mitWeg ? ({} as SkizzenAktionen) : null,
    gesperrtGrund: null,
    netz: { sprechgruppen: [], schienen: [], stellen: [] } as unknown as Fernmeldenetz,
    onZuordnen: () => {},
    onBearbeiten: () => {},
    onEntfernen: () => {},
  });
  const katalog = { ...zeile(1, []), herkunft: 'katalog' as const };
  const lokal = zeile(9, []);
  const schluessel = (b: KanalBedienung, z: SprechgruppenZeile, mitZuordnen: boolean) =>
    kanalWeitere(b, { mitZuordnen })
      .eintraege(z)
      .map((e) => e.key);

  it('Tabelle: die Katalogzeile bietet nur „Teilnehmer hinzufügen …“', () => {
    const eintraege = kanalWeitere(bedienung(), { mitZuordnen: true }).eintraege(katalog);
    expect(eintraege.map((e) => [e.key, e.label])).toEqual([
      ['zuordnen', 'Teilnehmer hinzufügen …'],
    ]);
  });

  it('Tabelle: die einsatzlokale Zeile bietet Zuordnen, Bearbeiten und Entfernen in dieser Folge', () => {
    expect(schluessel(bedienung(), lokal, true)).toEqual(['zuordnen', 'bearbeiten', 'entfernen']);
  });

  it('Karte: ohne Zuordnen im ⋮, damit es neben dem sichtbaren Knopf nicht doppelt steht', () => {
    expect(schluessel(bedienung(), katalog, false)).toEqual([]);
    expect(schluessel(bedienung(), lokal, false)).toEqual(['bearbeiten', 'entfernen']);
  });

  it('ohne Schreibweg steht „Teilnehmer hinzufügen …“ gesperrt da', () => {
    const [zuordnen] = kanalWeitere(bedienung(false), { mitZuordnen: true }).eintraege(katalog);
    expect(zuordnen.gesperrt).toBe(true);
  });

  it('die Wahl „zuordnen“ ruft onZuordnen mit der Sprechgruppe', () => {
    const gerufen: number[] = [];
    const b = { ...bedienung(), onZuordnen: (id: number) => gerufen.push(id) };
    kanalWeitere(b, { mitZuordnen: true }).onWahl('zuordnen', lokal);
    expect(gerufen).toEqual([9]);
  });
});
