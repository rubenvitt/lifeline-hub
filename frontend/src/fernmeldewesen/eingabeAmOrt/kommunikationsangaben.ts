import type { Quelle } from '../../api/abrufZustand';
import { ABSCHNITT_RUFNAME_MAX, VERBINDUNG_TEXT_MAX } from '../../api/eingabegrenzen';
import type {
  Betriebsart,
  Einheit,
  Einsatzabschnitt,
  KommunikationsStelle,
  KommunikationsVerbindung,
  NeueVerbindung,
  Sprechgruppe,
  Verbindungsmittel,
} from '../../api/types';
import type { FuehrungsstelleQuelle } from '../../einsatz/fuehrungsstelle';
import { EINSATZLEITUNG } from '../fernmeldeskizze';
import { STELLENART_LABEL } from '../kommunikationsplan';
import { vergleicheSprechgruppen } from '../sprechgruppenOrdnung';

/**
 * Die Kommunikationsangaben EINER Stelle für die Eingabe am Ort (LLH-2600, Entwurf LLH-2309 Bild
 * K2; freigegeben 15.12.2026): Funkrufname, Sprechgruppen, Festnetz, Mobil und E-Mail, gelesen aus
 * dem Datensatz der Stelle, nie aus einer Kopie im Plan. Reine Funktionen; geschrieben wird über
 * `SkizzenAktionen` (`EingabeAmOrt.tsx`).
 *
 * Stellen heißen wie im Netz der Skizze: `fs`, `ab-<id>`, `eh-<id>`, `ks-<id>` (externe Stelle des
 * Kommunikationsplans). Komponenten der Skizze tragen keine Kommunikationsangaben.
 */

/** Der angeklickte Teil der Eingabe; `telefon` ist das Festnetz. */
export type AngabenFeld = 'rufname' | 'sprechgruppe' | 'telefon' | 'mobil' | 'email';

/** Die drei festen Felder der Verbindungen (Entscheidung 15.12.: drei Felder statt Liste). */
export type FesteVerbindung = 'festnetz' | 'mobil' | 'email';

export const FESTE_VERBINDUNGEN: readonly FesteVerbindung[] = ['festnetz', 'mobil', 'email'];

export const FELD_VERBINDUNG: Record<'telefon' | 'mobil' | 'email', FesteVerbindung> = {
  telefon: 'festnetz',
  mobil: 'mobil',
  email: 'email',
};

/** Das Etikett eines Felds in der Eingabe und das Wort seiner Lücke („+ Mobil“). */
export const FELD_ETIKETT: Record<AngabenFeld, string> = {
  rufname: 'Funkrufname',
  sprechgruppe: 'Sprechgruppe',
  telefon: 'Festnetz',
  mobil: 'Mobil',
  email: 'E-Mail',
};

/**
 * Die Arten der Lücken, wie `countLuecken` sie zählt (abgestimmt mit LLH-2601/2603 für den ‹ ›-Sprung
 * des Plankopfs, `data-luecke="<stelle>:<art>"`).
 */
export type LueckenArt =
  | 'ohne-sprechgruppe'
  | 'keine-gemeinsame'
  | 'ohne-funkrufname'
  | 'ohne-telefon'
  | 'lokal-ohne-zuordnung'
  | 'ein-teilnehmer'
  | 'leitstelle';

/** Die Art, die eine Lücke an diesem Feld zählt; E-Mail zählt nicht als Lücke. */
export function vorgabeArt(feld: AngabenFeld): LueckenArt | null {
  switch (feld) {
    case 'rufname':
      return 'ohne-funkrufname';
    case 'sprechgruppe':
      return 'ohne-sprechgruppe';
    case 'telefon':
    case 'mobil':
      return 'ohne-telefon';
    case 'email':
      return null;
  }
}

export type StellenArt = 'fuehrungsstelle' | 'abschnitt' | 'einheit' | 'extern';

/** Die Stelle hinter einem Netzschlüssel; `null` bei Komponenten und Unbekanntem. */
export function stelleAus(
  stelle: string,
): { art: 'fuehrungsstelle' } | { art: Exclude<StellenArt, 'fuehrungsstelle'>; id: number } | null {
  if (stelle === 'fs') return { art: 'fuehrungsstelle' };
  const m = /^(ab|eh|ks)-(\d+)$/.exec(stelle);
  if (!m) return null;
  const art = ({ ab: 'abschnitt', eh: 'einheit', ks: 'extern' } as const)[
    m[1] as 'ab' | 'eh' | 'ks'
  ];
  return { art, id: Number(m[2]) };
}

export interface KommunikationsAngaben {
  stelle: string;
  art: StellenArt;
  /** Name der Stelle im Kopf der Eingabe. */
  titel: string;
  /** Einordnung rechts im Kopf („EA 3 Logistik“, „Leitstelle“); `null` ohne. */
  einordnung: string | null;
  /** Externe Stellen tragen keinen Funkrufnamen (der Datensatz hat keinen). */
  traegtRufname: boolean;
  /** Der GESPEICHERTE Rufname (beim Abschnitt nie die Kurzbezeichnung). */
  rufname: string | null;
  /** Die zugeordneten Sprechgruppen, TMO vor DMO. */
  sprechgruppen: Sprechgruppe[];
  /** Alle Verbindungen des Datensatzes, wie geladen (für Feld-CAS und um Weiteres zu erhalten). */
  verbindungen: KommunikationsVerbindung[];
  /** Nur bei Einheiten mit Abschnitt: dessen Name und Sprechgruppen für „wie EA n“. */
  abschnitt: { kurz: string; sprechgruppen: Sprechgruppe[] } | null;
  /** Für die Vorschläge des Rufnamens. */
  vorschlagsBezug:
    | { art: 'fuehrungsstelle'; fahrzeugIds: readonly number[] }
    | { art: 'einheit'; id: number }
    | { art: 'abschnitt'; einheitenIds: number[] }
    | null;
}

export interface AngabenQuellen {
  abschnitte: Quelle<Einsatzabschnitt>;
  einheiten: Quelle<Einheit>;
  fuehrungsstelle: FuehrungsstelleQuelle;
  stellen: Quelle<KommunikationsStelle>;
}

const sortiert = (liste: readonly Sprechgruppe[]) => [...liste].sort(vergleicheSprechgruppen);

/** „EA 3“ bzw. der Name, wenn keine Kurzbezeichnung vergeben ist. */
export function abschnittKurz(a: Pick<Einsatzabschnitt, 'kurzbezeichnung' | 'name'>): string {
  return a.kurzbezeichnung?.trim() || a.name;
}

/**
 * Die Angaben einer Stelle aus den geladenen Listen; `null`, wenn ihre Quelle fehlt oder es den
 * Datensatz (nicht mehr) gibt. Die Eingabe öffnet dann nicht: ohne Stand gäbe es keinen Altwert.
 */
export function angabenDerStelle(stelle: string, q: AngabenQuellen): KommunikationsAngaben | null {
  const ziel = stelleAus(stelle);
  if (!ziel) return null;
  switch (ziel.art) {
    case 'fuehrungsstelle': {
      const fs = q.fuehrungsstelle.zustand === 'daten' ? q.fuehrungsstelle.daten : null;
      if (!fs) return null;
      return {
        stelle,
        art: 'fuehrungsstelle',
        titel: 'Führungsstelle',
        einordnung: fs.bezeichnung?.trim() || EINSATZLEITUNG,
        traegtRufname: true,
        rufname: fs.rufname?.trim() || null,
        sprechgruppen: sortiert(fs.sprechgruppen),
        verbindungen: [...(fs.verbindungen ?? [])],
        abschnitt: null,
        vorschlagsBezug: { art: 'fuehrungsstelle', fahrzeugIds: fs.fahrzeug_ids ?? [] },
      };
    }
    case 'abschnitt': {
      if (q.abschnitte.zustand !== 'daten') return null;
      const a = q.abschnitte.daten.find((x) => x.id === ziel.id);
      if (!a) return null;
      const einheitenIds =
        q.einheiten.zustand === 'daten'
          ? q.einheiten.daten.filter((e) => e.abschnitt_id === a.id).map((e) => e.id)
          : [];
      return {
        stelle,
        art: 'abschnitt',
        titel: a.name,
        einordnung: a.kurzbezeichnung?.trim() || null,
        traegtRufname: true,
        rufname: a.rufname?.trim() || null,
        sprechgruppen: sortiert(a.sprechgruppen),
        verbindungen: [...a.verbindungen],
        abschnitt: null,
        vorschlagsBezug: { art: 'abschnitt', einheitenIds },
      };
    }
    case 'einheit': {
      if (q.einheiten.zustand !== 'daten') return null;
      const e = q.einheiten.daten.find((x) => x.id === ziel.id);
      if (!e) return null;
      const ab =
        e.abschnitt_id != null && q.abschnitte.zustand === 'daten'
          ? (q.abschnitte.daten.find((x) => x.id === e.abschnitt_id) ?? null)
          : null;
      return {
        stelle,
        art: 'einheit',
        titel: e.name,
        einordnung: ab ? `${abschnittKurz(ab)} ${ab.name}`.trim() : (e.abschnitt_name ?? null),
        traegtRufname: true,
        rufname: e.funkrufname?.trim() || null,
        sprechgruppen: sortiert(e.sprechgruppen),
        verbindungen: [...e.verbindungen],
        abschnitt: ab
          ? { kurz: abschnittKurz(ab), sprechgruppen: sortiert(ab.sprechgruppen) }
          : null,
        vorschlagsBezug: { art: 'einheit', id: e.id },
      };
    }
    case 'extern': {
      if (q.stellen.zustand !== 'daten') return null;
      const st = q.stellen.daten.find((x) => x.id === ziel.id && x.stellenart !== 'funktion');
      if (!st) return null;
      return {
        stelle,
        art: 'extern',
        titel: st.bezeichnung ?? STELLENART_LABEL[st.stellenart],
        einordnung: STELLENART_LABEL[st.stellenart],
        traegtRufname: false,
        rufname: null,
        sprechgruppen: sortiert(st.sprechgruppen.map((k) => k.sprechgruppe)),
        verbindungen: [...st.verbindungen],
        abschnitt: null,
        vorschlagsBezug: null,
      };
    }
  }
}

/** Der Wert der ERSTEN Verbindung eines Mittels; weitere bleiben in der Liste unberührt. */
export function ersteVerbindung(
  verbindungen: readonly Pick<KommunikationsVerbindung, 'mittel' | 'wert'>[],
  mittel: Verbindungsmittel,
): string | null {
  return verbindungen.find((v) => v.mittel === mittel)?.wert.trim() || null;
}

/** Eine neue Sprechgruppe, die erst beim Speichern angelegt wird. */
export interface NeueSprechgruppe {
  bezeichnung: string;
  betriebsart: Betriebsart;
}

/** Ein Eintrag der Auswahl: eine vorhandene Sprechgruppe (ID) oder eine anzulegende. */
export type SprechgruppenWahl = number | NeueSprechgruppe;

export interface AngabenEntwurf {
  rufname: string;
  sprechgruppen: SprechgruppenWahl[];
  festnetz: string;
  mobil: string;
  email: string;
}

export function entwurfAus(a: KommunikationsAngaben): AngabenEntwurf {
  return {
    rufname: a.rufname ?? '',
    sprechgruppen: a.sprechgruppen.map((s) => s.id),
    festnetz: ersteVerbindung(a.verbindungen, 'festnetz') ?? '',
    mobil: ersteVerbindung(a.verbindungen, 'mobil') ?? '',
    email: ersteVerbindung(a.verbindungen, 'email') ?? '',
  };
}

/** Was beim Speichern geschrieben wird; ein fehlender Schlüssel bleibt unverändert. */
export interface Schreibplan {
  /** `null` leert. */
  rufname?: string | null;
  /** Je geändertes festes Feld der neue Wert, `null` entfernt die erste Angabe des Mittels. */
  verbindungen?: Partial<Record<FesteVerbindung, string | null>>;
  anlegen: NeueSprechgruppe[];
  zuordnen: number[];
  loesen: number[];
}

const leerZuNull = (t: string) => t.trim() || null;

export function istNeu(w: SprechgruppenWahl): w is NeueSprechgruppe {
  return typeof w !== 'number';
}

/** Nur das Geänderte, gegen den Stand beim Öffnen (Regel „Nur geänderte Felder senden“). */
export function schreibplan(basis: KommunikationsAngaben, entwurf: AngabenEntwurf): Schreibplan {
  const plan: Schreibplan = { anlegen: [], zuordnen: [], loesen: [] };
  if (basis.traegtRufname) {
    const neu = leerZuNull(entwurf.rufname);
    if (neu !== basis.rufname) plan.rufname = neu;
  }
  const alt = entwurfAus(basis);
  for (const mittel of FESTE_VERBINDUNGEN) {
    const neu = leerZuNull(entwurf[mittel]);
    if (neu !== leerZuNull(alt[mittel])) {
      plan.verbindungen = { ...plan.verbindungen, [mittel]: neu };
    }
  }
  const vorher = new Set(basis.sprechgruppen.map((s) => s.id));
  const nachher = new Set<number>();
  for (const w of entwurf.sprechgruppen) {
    if (istNeu(w)) plan.anlegen.push(w);
    else nachher.add(w);
  }
  plan.zuordnen = [...nachher].filter((id) => !vorher.has(id));
  plan.loesen = [...vorher].filter((id) => !nachher.has(id));
  return plan;
}

export function istLeer(plan: Schreibplan): boolean {
  return (
    plan.rufname === undefined &&
    plan.verbindungen === undefined &&
    plan.anlegen.length === 0 &&
    plan.zuordnen.length === 0 &&
    plan.loesen.length === 0
  );
}

/**
 * Die Ersatzliste der Verbindungen (Abschnitt, Einheit, Führungsstelle; der Server ersetzt sie
 * ganz): je geändertem Mittel wird die ERSTE Angabe ersetzt oder entfernt, fehlt sie, kommt eine
 * neue ans Ende. Weitere Angaben (Fax, zweite Nummer) und Hinweise bleiben, wie sie sind.
 */
export function ersetzeErsteJeMittel(
  liste: readonly NeueVerbindung[],
  aenderung: Partial<Record<FesteVerbindung, string | null>>,
): NeueVerbindung[] {
  let neu = [...liste];
  for (const mittel of FESTE_VERBINDUNGEN) {
    if (!(mittel in aenderung)) continue;
    const wert = aenderung[mittel] ?? null;
    const i = neu.findIndex((v) => v.mittel === mittel);
    if (i < 0) {
      if (wert != null) neu = [...neu, { mittel, wert }];
    } else if (wert == null) {
      neu = neu.filter((_, j) => j !== i);
    } else {
      neu = neu.map((v, j) => (j === i ? { ...v, wert } : v));
    }
  }
  return neu;
}

/** Grund, warum der Entwurf so nicht gesendet wird; `null` = in Ordnung (Spiegel der Servergrenzen). */
export function pruefeEntwurf(e: AngabenEntwurf): string | null {
  if (e.rufname.trim().length > ABSCHNITT_RUFNAME_MAX) {
    return `Funkrufname: höchstens ${ABSCHNITT_RUFNAME_MAX} Zeichen`;
  }
  for (const [mittel, etikett] of [
    ['festnetz', 'Festnetz'],
    ['mobil', 'Mobil'],
    ['email', 'E-Mail'],
  ] as const) {
    if (e[mittel].trim().length > VERBINDUNG_TEXT_MAX) {
      return `${etikett}: höchstens ${VERBINDUNG_TEXT_MAX} Zeichen`;
    }
  }
  return null;
}
