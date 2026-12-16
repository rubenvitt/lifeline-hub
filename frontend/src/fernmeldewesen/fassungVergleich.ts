import type { Quelle } from '../api/abrufZustand';
import type {
  Einheit,
  Einsatzabschnitt,
  KommunikationsStelle,
  KommunikationsVerbindung,
} from '../api/types';
import { VERBINDUNGSMITTEL_LABEL } from '../components/verbindungen';
import { einsatzleiterDarstellung, einsatzleiterKurz } from '../einsatz/einsatzleiter';
import {
  FUEHRUNGSSTELLE_STELLE,
  fuehrungsstelleErfasst,
  type FuehrungsstelleQuelle,
} from '../einsatz/fuehrungsstelle';
import { STELLENART_LABEL } from './kommunikationsplan';

/**
 * „Änderungen seit Fassung n“ (LLH-2604, Entwurf „Änderungen seit“): je Stelle verglichen, was in
 * einem ausgegebenen Plan steht. Eine reine Rechnung über zwei Sätze von Quellen (die eingefrorenen
 * einer Fassung, `fassungQuellen`, und die Live-Quellen oder eine zweite Fassung). Dieselbe Rechnung
 * speist den Dialog „Ausgeben“, den Plankopf („seitdem 2 Änderungen“) und die Zeilen, die der
 * Server mit der Fassung ablegt und ins ETB schreibt.
 *
 * Stellen heißen wie in Skizze und Lücken (`fs`, `ab-<id>`, `eh-<id>`, `ks-<id>`). Verglichen
 * werden die Angaben, die ein Plan druckt: Name, Rufname, Leitung, Abschnitt der Einheit,
 * Sprechgruppen und Verbindungen (Telefon, Mobil, E-Mail …). Personal, Material, Position und
 * Status sind kein Inhalt des Fernmeldeplans.
 *
 * Fehlt eine Quelle auf einer Seite (gesperrt, nicht geladen), gibt es keinen Vergleich: wer aus
 * einer fehlenden Liste „alle weg“ macht, meldet Änderungen, die niemand gemacht hat.
 */

export interface StellenStand {
  key: string;
  name: string;
  rufname: string | null;
  leitung: string | null;
  /** Nur bei Einheiten: der Abschnitt, unter dem sie steht. */
  abschnitt: string | null;
  sprechgruppen: string[];
  verbindungen: string[];
}

export interface VergleichsQuellen {
  abschnitte: Quelle<Einsatzabschnitt>;
  einheiten: Quelle<Einheit>;
  fuehrungsstelle: FuehrungsstelleQuelle;
  stellen: Quelle<KommunikationsStelle>;
}

/** „EA 1 Sanitätsdienst“ wie im ETB-Text des Servers (`fassung::abschnitt_name`). */
export function abschnittName(a: Pick<Einsatzabschnitt, 'name' | 'kurzbezeichnung'>): string {
  const kurz = a.kurzbezeichnung?.trim();
  return kurz ? `${kurz} ${a.name}` : a.name;
}

function leer(s: string | null | undefined): string | null {
  const t = s?.trim();
  return t ? t : null;
}

function verbindungen(liste: readonly KommunikationsVerbindung[]): string[] {
  return liste.map((v) => `${VERBINDUNGSMITTEL_LABEL[v.mittel]} ${v.wert.trim()}`).sort();
}

function sortiert(namen: readonly string[]): string[] {
  return [...namen].sort((a, b) => a.localeCompare(b, 'de'));
}

function stelleName(s: KommunikationsStelle): string {
  return leer(s.bezeichnung) ?? leer(s.funktion_label) ?? STELLENART_LABEL[s.stellenart];
}

/**
 * Die Stellen der Quellen, oder `null`, wenn eine Quelle fehlt. `nur` schränkt auf die Schlüssel
 * eines Ausschnitts ein (`bildeAusschnitt`); ohne gilt der ganze Einsatz.
 */
export function stellenStand(
  q: VergleichsQuellen,
  nur?: ReadonlySet<string> | null,
): Map<string, StellenStand> | null {
  if (
    q.abschnitte.zustand !== 'daten' ||
    q.einheiten.zustand !== 'daten' ||
    q.fuehrungsstelle.zustand !== 'daten' ||
    q.stellen.zustand !== 'daten'
  ) {
    return null;
  }
  const m = new Map<string, StellenStand>();
  const setze = (s: StellenStand) => {
    if (!nur || nur.has(s.key)) m.set(s.key, s);
  };
  const fs = q.fuehrungsstelle.daten;
  if (fs && fuehrungsstelleErfasst(fs)) {
    const el = einsatzleiterDarstellung(q.fuehrungsstelle);
    setze({
      key: 'fs',
      name: FUEHRUNGSSTELLE_STELLE,
      rufname: leer(fs.rufname),
      leitung: el.art === 'erfasst' ? einsatzleiterKurz(el) : null,
      abschnitt: null,
      sprechgruppen: sortiert(fs.sprechgruppen.map((s) => s.bezeichnung)),
      verbindungen: verbindungen(fs.verbindungen),
    });
  }
  const abschnitte = new Map(q.abschnitte.daten.map((a) => [a.id, abschnittName(a)]));
  for (const a of q.abschnitte.daten) {
    setze({
      key: `ab-${a.id}`,
      name: abschnittName(a),
      rufname: leer(a.rufname),
      leitung: leer(a.leiter_name),
      abschnitt: null,
      sprechgruppen: sortiert(a.sprechgruppen.map((s) => s.bezeichnung)),
      verbindungen: verbindungen(a.verbindungen),
    });
  }
  for (const e of q.einheiten.daten) {
    setze({
      key: `eh-${e.id}`,
      name: e.name,
      rufname: leer(e.funkrufname),
      leitung: leer(e.fuehrer_name),
      abschnitt: e.abschnitt_id != null ? (abschnitte.get(e.abschnitt_id) ?? null) : null,
      sprechgruppen: sortiert(e.sprechgruppen.map((s) => s.bezeichnung)),
      verbindungen: verbindungen(e.verbindungen),
    });
  }
  for (const s of q.stellen.daten) {
    setze({
      key: `ks-${s.id}`,
      name: stelleName(s),
      rufname: null,
      leitung: null,
      abschnitt: null,
      sprechgruppen: sortiert(s.sprechgruppen.map((k) => k.sprechgruppe.bezeichnung)),
      verbindungen: verbindungen(s.verbindungen),
    });
  }
  return m;
}

function liste(werte: readonly string[]): string {
  return werte.length > 0 ? werte.join(', ') : '—';
}

function wert(w: string | null): string {
  return w ?? '—';
}

/** Eine Angabe, die sich geändert hat: „~ Name · Feld alt → neu“. */
function feldZeilen(alt: StellenStand, neu: StellenStand): string[] {
  const z: string[] = [];
  const kopf = `~ ${neu.name}`;
  if (alt.name !== neu.name) z.push(`~ ${alt.name} · Name → ${neu.name}`);
  if (alt.rufname !== neu.rufname)
    z.push(`${kopf} · Rufname ${wert(alt.rufname)} → ${wert(neu.rufname)}`);
  if (alt.leitung !== neu.leitung)
    z.push(`${kopf} · Leitung ${wert(alt.leitung)} → ${wert(neu.leitung)}`);
  if (alt.abschnitt !== neu.abschnitt)
    z.push(`${kopf} · Abschnitt ${wert(alt.abschnitt)} → ${wert(neu.abschnitt)}`);
  if (liste(alt.sprechgruppen) !== liste(neu.sprechgruppen))
    z.push(`${kopf} · Sprechgruppe ${liste(alt.sprechgruppen)} → ${liste(neu.sprechgruppen)}`);
  if (liste(alt.verbindungen) !== liste(neu.verbindungen))
    z.push(`${kopf} · Verbindung ${liste(alt.verbindungen)} → ${liste(neu.verbindungen)}`);
  return z;
}

function neuZeile(s: StellenStand): string {
  const angaben = [
    s.rufname ? `Rufname ${s.rufname}` : null,
    s.sprechgruppen.length > 0 ? `Sprechgruppe ${liste(s.sprechgruppen)}` : null,
  ].filter((x): x is string => x != null);
  return [`+ ${s.name}`, ...angaben].join(' · ');
}

const REIHENFOLGE = ['fs', 'ab', 'eh', 'ks'];

function rang(key: string): number {
  const i = REIHENFOLGE.indexOf(key.split('-')[0] ?? '');
  return i < 0 ? REIHENFOLGE.length : i;
}

/**
 * Die Zeilen „seit“: `+` hinzu, `−` weg, `~` geändert; je Stelle in der Reihenfolge des Plans
 * (Führungsstelle, Abschnitte, Einheiten, externe Stellen), innerhalb nach Name. `null`, wenn eine
 * Seite nicht vollständig ist.
 */
export function vergleicheStellen(
  alt: Map<string, StellenStand> | null,
  neu: Map<string, StellenStand> | null,
): string[] | null {
  if (!alt || !neu) return null;
  const keys = [...new Set([...alt.keys(), ...neu.keys()])].sort((a, b) => {
    const r = rang(a) - rang(b);
    if (r !== 0) return r;
    const na = (neu.get(a) ?? alt.get(a))?.name ?? '';
    const nb = (neu.get(b) ?? alt.get(b))?.name ?? '';
    return na.localeCompare(nb, 'de');
  });
  const zeilen: string[] = [];
  for (const k of keys) {
    const a = alt.get(k);
    const n = neu.get(k);
    if (a && n) zeilen.push(...feldZeilen(a, n));
    else if (n) zeilen.push(neuZeile(n));
    else if (a) zeilen.push(`− ${a.name}`);
  }
  return zeilen;
}

/** Bequem: beide Seiten als Quellen, mit derselben Einschränkung auf einen Ausschnitt. */
export function aenderungenSeit(
  alt: VergleichsQuellen,
  neu: VergleichsQuellen,
  nur?: { alt?: ReadonlySet<string> | null; neu?: ReadonlySet<string> | null },
): string[] | null {
  return vergleicheStellen(stellenStand(alt, nur?.alt), stellenStand(neu, nur?.neu));
}

/** Grenzen des Servers (`fassung::AENDERUNGEN_MAX`, `AENDERUNG_MAX`). */
export const AENDERUNGEN_MAX = 50;
export const AENDERUNG_MAX = 200;

/**
 * Die Zeilen, wie sie mit der Fassung gespeichert werden: jede höchstens `AENDERUNG_MAX` Zeichen
 * (gekürzt mit „…“), höchstens `AENDERUNGEN_MAX` Zeilen; was nicht mehr passt, zählt die letzte
 * Zeile („und 12 weitere Änderungen“).
 */
export function zeilenFuerDieFassung(zeilen: readonly string[]): string[] {
  const kurz = (z: string) => {
    const zeichen = [...z];
    return zeichen.length > AENDERUNG_MAX ? `${zeichen.slice(0, AENDERUNG_MAX - 1).join('')}…` : z;
  };
  if (zeilen.length <= AENDERUNGEN_MAX) return zeilen.map(kurz);
  const behalten = zeilen.slice(0, AENDERUNGEN_MAX - 1).map(kurz);
  const rest = zeilen.length - behalten.length;
  return [...behalten, `und ${rest} weitere Änderungen`];
}
