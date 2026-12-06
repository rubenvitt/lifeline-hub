import type { AbrufZustand } from '../../api/abrufZustand';
import type {
  AbschnittLagezustand,
  Einheit,
  Einsatzabschnitt,
  Fuehrungsstelle,
  Staerke,
} from '../../api/types';
import { abschnittLagezustand } from '../../theme/statusFarben';
import { staerkeText } from '../../anzeige/staerke';
import { abgestelltVon } from '../../kraefte/kraeftebaumKern';
import type { FunktionZeile } from '../../fuehrung/besetzungAusMitgliedern';
import { einsatzleiterMarkdown, type EinsatzleiterDarstellung } from '../../einsatz/einsatzleiter';
import { ZUSTAND_GRUND } from '../../api/abrufZustand';
import { md } from '../../lib/markdown';
import { fuehrungsstelleErfasst } from '../../einsatz/fuehrungsstelle';
import { baueTzProps, type TzProps } from '../lagekarte/taktischesZeichen';
import { abschnittStaerken } from './abschnittStaerke';

/**
 * Die Führungsorganisation des Einsatzes (FwDV 100) als Organigramm — eine reine Ableitung aus
 * Abschnitten und Einheiten, ohne eigene Datenhaltung (LFH-626). Bildschirm, Druck und Lagebericht
 * lesen alle dieses eine Modell.
 *
 * - **Platzierung wie im Meldebild** und sonst wie im Funkplan (`fernmeldewesen/funkplan.ts:baueFunkplan`):
 *   Unterabschnitte unter ihren Abschnitt, Waisen an die Wurzel; oberste Einheiten unter ihren
 *   Abschnitt, Untereinheiten unter ihre Einheit; Einheiten ohne Abschnitt in den Sammelknoten.
 *   Eine abgestellte Untereinheit (eigener Abschnitt ungleich dem ihrer Obereinheit) steht wie im
 *   Meldebild unter ihrem Abschnitt, mit „aus <Obereinheit>“ (LLH-1744, `abgestelltVon`); der
 *   Funkplan behält sie am Führungsweg ihres Verbands. Dieselben Schlüssel (`ab-<id>`, `eh-<id>`,
 *   `sammel`), damit der Kommunikationsplan (LFH-625) seine Ebene auf diesen Baum setzen kann.
 * - **Stärke aus derselben Rechnung wie der Gliederungsbaum** (`abschnittStaerken`, LFH-550). Die
 *   Wurzel „Einsatzleitung“ gehört nicht ins Modell: sie trägt keine Zahl, die Einsatzstärke hat
 *   ihre Heimat im Meldebild.
 * - **Lagezustand am Abschnitt, Lücken gezählt** (LLH-1742): der gepflegte Zustand steht im Modell,
 *   damit Bildschirm, Druck und Bericht dieselbe Angabe lesen; die fehlende Leitung zählt
 *   {@link countOhneLeitung} einmal für die Sammelzeile über dem Baum.
 *
 * Herleitung: `openspec/changes/archive/2026-10-01-lfh-626-fuehrungsorganisation-skizze/design.md` (D2, D4).
 */

interface KnotenBasis {
  key: string;
  /** Datenbank-ID — nur für Deeplinks, nie für die Anzeige. */
  id: number;
  name: string;
  /** Abschnitt: Kurzbezeichnung · Einheit: Funkrufname. Nie geraten. */
  rufname: string | null;
  /** Abschnitt: Abschnittsleiter · Einheit: Führer. */
  leitung: string | null;
  /** `null`: keine Einheit zugeordnet oder Einheiten nicht geladen — nie „0“. */
  staerke: Staerke | null;
  tz: TzProps;
  kinder: OrgKnoten[];
}

export type OrgKnoten =
  | (KnotenBasis & {
      art: 'abschnitt';
      /** Der gepflegte Lagezustand (LFH-608); `null` = nicht beurteilt. Nur der eigene. */
      lagezustand: AbschnittLagezustand | null;
    })
  | (KnotenBasis & {
      art: 'einheit';
      /** Name der Obereinheit, aus der die Einheit in ihren Abschnitt abgestellt ist (LLH-1744). */
      abgestelltAus?: string;
    })
  | { art: 'sammel'; key: 'sammel'; kinder: OrgKnoten[] };

export interface Fuehrungsorganisation {
  /** Oberste Abschnitte, danach „Ohne Abschnitt“ (nur, wenn es solche Einheiten gibt). */
  wurzeln: OrgKnoten[];
  /** Die Einheiten fehlen (gesperrt/nicht geladen): Abschnitte ohne Stärke, Hinweis an der Seite. */
  einheitenFehlen: boolean;
}

function groupBy<T, K>(liste: readonly T[], schluessel: (x: T) => K): Map<K, T[]> {
  const m = new Map<K, T[]>();
  for (const x of liste) {
    const k = schluessel(x);
    const bisher = m.get(k);
    if (bisher) bisher.push(x);
    else m.set(k, [x]);
  }
  return m;
}

/**
 * @param einheiten `null`, wenn die Einheiten nicht vorliegen — ein fehlender Bestand ist kein
 *   leerer.
 */
export function buildFuehrungsorganisation(
  abschnitte: readonly Einsatzabschnitt[],
  einheiten: readonly Einheit[] | null,
  /**
   * `false`: abgestellte Untereinheiten bleiben am Verband (Fernmeldeskizze, wie der Funkplan,
   * LLH-1744). Vorgabe `true`: das Organigramm hängt sie wie das Meldebild unter ihren Abschnitt.
   */
  { detachAbgestellte = true }: { detachAbgestellte?: boolean } = {},
): Fuehrungsorganisation {
  const einheitenFehlen = einheiten == null;
  const alleEinheiten = einheiten ?? [];
  // Zyklussicher: ein korrupter Ring hängt sonst endlos ab. Jeder Knoten höchstens einmal.
  const gesehen = new Set<string>();

  const einheitIds = new Set(alleEinheiten.map((e) => e.id));
  const abgestellt = detachAbgestellte ? abgestelltVon(alleEinheiten) : () => undefined;
  const istUntereinheit = (e: Einheit) =>
    e.ueber_einheit_id != null && einheitIds.has(e.ueber_einheit_id) && !abgestellt(e);
  const untereinheiten = groupBy(alleEinheiten.filter(istUntereinheit), (e) => e.ueber_einheit_id!);

  // Stärke eines Einheitknotens: eigene plus die der Untereinheiten, die unter ihm stehen — wie
  // die Meldebild-Zeile (LLH-1744). Eine abgestellte Untereinheit zählt in ihrem Abschnitt.
  const teilbaumStaerke = (e: Einheit, pfad: Set<number> = new Set()): Staerke | null => {
    if (e.aufgeloest_at) return null;
    const s = {
      fuehrer: e.ist?.fuehrer ?? 0,
      unterfuehrer: e.ist?.unterfuehrer ?? 0,
      mannschaft: e.ist?.mannschaft ?? 0,
    };
    pfad.add(e.id);
    for (const u of untereinheiten.get(e.id) ?? []) {
      if (pfad.has(u.id)) continue;
      const t = teilbaumStaerke(u, pfad);
      if (!t) continue;
      s.fuehrer += t.fuehrer;
      s.unterfuehrer += t.unterfuehrer;
      s.mannschaft += t.mannschaft;
    }
    return s;
  };

  const einheitKnoten = (e: Einheit): OrgKnoten | null => {
    const key = `eh-${e.id}`;
    if (gesehen.has(key)) return null;
    gesehen.add(key);
    const aus = abgestellt(e);
    return {
      art: 'einheit',
      key,
      id: e.id,
      name: e.name,
      rufname: e.funkrufname ?? null,
      leitung: e.fuehrer_name ?? null,
      staerke: teilbaumStaerke(e),
      ...(aus ? { abgestelltAus: aus.name } : {}),
      tz: baueTzProps({
        objekttyp: 'einheit',
        einheitTypLabel: e.typ_label,
        fachaufgabe: e.tz_fachaufgabe,
        organisation: e.tz_organisation,
      }),
      kinder: knotenFrom(untereinheiten.get(e.id) ?? [], einheitKnoten),
    };
  };

  const abschnittIds = new Set(abschnitte.map((a) => a.id));
  const istUnterabschnitt = (a: Einsatzabschnitt) =>
    a.ueber_abschnitt_id != null && abschnittIds.has(a.ueber_abschnitt_id);
  const unterabschnitte = groupBy(
    abschnitte.filter(istUnterabschnitt),
    (a) => a.ueber_abschnitt_id!,
  );
  const obersteEinheiten = alleEinheiten.filter((e) => !istUntereinheit(e));
  const einheitenJeAbschnitt = groupBy(
    obersteEinheiten.filter((e) => e.abschnitt_id != null && abschnittIds.has(e.abschnitt_id)),
    (e) => e.abschnitt_id!,
  );

  const abschnittKnoten = (a: Einsatzabschnitt): OrgKnoten | null => {
    const key = `ab-${a.id}`;
    if (gesehen.has(key)) return null;
    gesehen.add(key);
    return {
      art: 'abschnitt',
      key,
      id: a.id,
      name: a.name,
      // Wie der Funkplan (LLH-1134): der Rufname der Abschnittsleitung vor der Kurzbezeichnung.
      rufname: a.rufname?.trim() || a.kurzbezeichnung || null,
      leitung: a.leiter_name ?? null,
      lagezustand: a.lagezustand ?? null,
      // Derselbe Aufruf wie der Gliederungsbaum (`buildBaum`): inklusive aller Unterabschnitte.
      staerke: einheitenFehlen
        ? null
        : abschnittStaerken([...abschnitte], [...alleEinheiten], a.id).inklUnter,
      tz: baueTzProps({
        objekttyp: 'abschnitt',
        fachaufgabe: a.tz_fachaufgabe,
        organisation: a.tz_organisation,
      }),
      kinder: [
        ...knotenFrom(unterabschnitte.get(a.id) ?? [], abschnittKnoten),
        ...knotenFrom(einheitenJeAbschnitt.get(a.id) ?? [], einheitKnoten),
      ],
    };
  };

  const wurzeln = knotenFrom(
    abschnitte.filter((a) => !istUnterabschnitt(a)),
    abschnittKnoten,
  );
  // Ein Ring aus Abschnitten hat keine Wurzel; seine Mitglieder kommen sonst nie vor.
  wurzeln.push(...knotenFrom(abschnitte, abschnittKnoten));

  const heimatlos = knotenFrom(
    obersteEinheiten.filter((e) => e.abschnitt_id == null || !abschnittIds.has(e.abschnitt_id)),
    einheitKnoten,
  );
  // Ebenso ein Ring aus Einheiten: an seinem Abschnitt bzw. im Sammelknoten nachtragen.
  for (const e of alleEinheiten) {
    if (gesehen.has(`eh-${e.id}`)) continue;
    const k = einheitKnoten(e);
    if (!k) continue;
    const heimat = e.abschnitt_id != null ? findKnoten(wurzeln, `ab-${e.abschnitt_id}`) : undefined;
    (heimat ? heimat.kinder : heimatlos).push(k);
  }
  if (heimatlos.length > 0) wurzeln.push({ art: 'sammel', key: 'sammel', kinder: heimatlos });

  return { wurzeln, einheitenFehlen };
}

function knotenFrom<T>(liste: readonly T[], bau: (x: T) => OrgKnoten | null): OrgKnoten[] {
  return liste.map(bau).filter((k): k is OrgKnoten => k != null);
}

function findKnoten(knoten: readonly OrgKnoten[], key: string): OrgKnoten | undefined {
  for (const k of knoten) {
    if (k.key === key) return k;
    const t = findKnoten(k.kinder, key);
    if (t) return t;
  }
  return undefined;
}

// ── Fehlende Leitung (LLH-1742) ──────────────────────────────────────────────────────────────

export interface OhneLeitung {
  abschnitte: number;
  /** `null`, wenn die Einheiten fehlen: ein fehlender Bestand ist kein leerer, also nie „0“. */
  einheiten: number | null;
}

/** Zählt die Knoten ohne Leitung im ganzen Baum, Sammelknoten und unterstellte Einheiten mit. */
export function countOhneLeitung(org: Fuehrungsorganisation): OhneLeitung {
  let abschnitte = 0;
  let einheiten = 0;
  const visit = (k: OrgKnoten) => {
    if (k.art === 'abschnitt' && k.leitung == null) abschnitte++;
    if (k.art === 'einheit' && k.leitung == null) einheiten++;
    k.kinder.forEach(visit);
  };
  org.wurzeln.forEach(visit);
  return { abschnitte, einheiten: org.einheitenFehlen ? null : einheiten };
}

/**
 * Die Abschnitte ohne Leitung in der Folge des Baums: dieselbe Menge wie
 * {@link countOhneLeitung}`.abschnitte`. Für den Ausweg der Sammelzeile (LLH-2431,
 * `frontend/AGENTS.md`, „Ein Hinweis trägt seinen Ausweg“).
 */
export function abschnitteOhneLeitung(org: Fuehrungsorganisation): { id: number; name: string }[] {
  return ohneLeitung(org, 'abschnitt');
}

/**
 * Die Einheiten ohne Führer in der Folge des Baums, Untereinheiten und Sammelknoten mit: dieselbe
 * Menge wie {@link countOhneLeitung}`.einheiten`. Fehlen die Einheiten, leer. Für den Ausweg der
 * Sammelzeile (LLH-2467).
 */
export function einheitenOhneFuehrer(org: Fuehrungsorganisation): { id: number; name: string }[] {
  return ohneLeitung(org, 'einheit');
}

function ohneLeitung(
  org: Fuehrungsorganisation,
  art: 'abschnitt' | 'einheit',
): { id: number; name: string }[] {
  const liste: { id: number; name: string }[] = [];
  const visit = (k: OrgKnoten) => {
    if (k.art === art && k.leitung == null) liste.push({ id: k.id, name: k.name });
    k.kinder.forEach(visit);
  };
  org.wurzeln.forEach(visit);
  return liste;
}

/**
 * Die Teile der Sammelzeile: „2 Abschnitte ohne Leitung“, „7 Einheiten ohne Führer“. Ein Teil mit
 * 0 (oder ohne Zahl) entfällt. Der Bildschirm setzt je Teil einen Chip.
 */
export function ohneLeitungTeile(z: OhneLeitung): string[] {
  return [
    z.abschnitte > 0
      ? `${z.abschnitte} ${z.abschnitte === 1 ? 'Abschnitt' : 'Abschnitte'} ohne Leitung`
      : null,
    z.einheiten != null && z.einheiten > 0
      ? `${z.einheiten} ${z.einheiten === 1 ? 'Einheit' : 'Einheiten'} ohne Führer`
      : null,
  ].filter((t): t is string => t != null);
}

/** Die Sammelzeile als Text, wie sie im Bericht steht; `null`, wenn nichts fehlt. */
export function ohneLeitungText(z: OhneLeitung): string | null {
  const teile = ohneLeitungTeile(z);
  return teile.length > 0 ? teile.join(' · ') : null;
}

// ── Markdown für den Lagebericht (D8) ──────────────────────────────────────────────────────────

function knotenMarkdown(k: OrgKnoten, tiefe: number): string[] {
  const einzug = '  '.repeat(tiefe);
  const kopf =
    k.art === 'sammel'
      ? `${einzug}- Ohne Abschnitt`
      : `${einzug}- ${[
          `**${md(k.name)}**`,
          ...(k.art === 'abschnitt' && k.lagezustand
            ? [`Lage ${abschnittLagezustand[k.lagezustand].label}`]
            : []),
          k.rufname != null ? `Rufname ${md(k.rufname)}` : 'kein Rufname',
          k.leitung != null ? `Leitung ${md(k.leitung)}` : 'Leitung nicht besetzt',
          `Stärke ${staerkeText(k.staerke)}`,
          ...(k.art === 'einheit' && k.abgestelltAus ? [`aus ${md(k.abgestelltAus)}`] : []),
        ].join(' · ')}`;
  return [kopf, ...k.kinder.flatMap((c) => knotenMarkdown(c, tiefe + 1))];
}

/** Die erfasste eigene Führungsstelle an der Wurzel „Einsatzleitung“ (LFH-1181). */
export interface WurzelFuehrungsstelle {
  bezeichnung: string | null;
  rufname: string | null;
}

/**
 * Was die Wurzel von der eigenen Führungsstelle zeigt — EINE Ableitung für Bildschirm, Druck und
 * beide Übernahmen in den Lagebericht. Nicht erfasst oder nicht geladen: `null`, die Wurzel bleibt
 * wie ohne Führungsstelle.
 */
export function wurzelFuehrungsstelle(
  fs: Fuehrungsstelle | null | undefined,
): WurzelFuehrungsstelle | null {
  if (!fs || !fuehrungsstelleErfasst(fs)) return null;
  return { bezeichnung: fs.bezeichnung?.trim() || null, rufname: fs.rufname?.trim() || null };
}

/**
 * Die Führungsorganisation als Freitext für „In Lagebericht übernehmen“: Kopf, Einsatzleitung
 * (der Einsatzleiter, LFH-1199; die Führungsfunktionen EL und S1–S7 aus den Mitgliedern,
 * i6k6mzed D7), fehlende Quellen, dann die Gliederung als verschachtelte Liste. Namen laufen durch
 * `md()`: im Bericht stehen sie als Text, nie als Auszeichnung. Telefon führt das Organigramm nicht,
 * also auch nicht hier.
 */
export function renderFuehrungsorganisationMarkdown(
  org: Fuehrungsorganisation,
  opts: {
    stand: string;
    /**
     * EL und S1–S7 mit ihren Trägern aus den Mitgliedern (`fuehrungsfunktionZeilen`, i6k6mzed D7);
     * leer oder `null`: keine Zeile · `'fehler'`: Abruf der Mitglieder gescheitert.
     */
    fuehrungsfunktionen: readonly FunktionZeile[] | 'fehler' | null;
    einheitenZustand: AbrufZustand;
    /** Die erfasste eigene Führungsstelle (LFH-1181); fehlt sie, steht keine Zeile dafür da. */
    fuehrungsstelle?: WurzelFuehrungsstelle | null;
    /** Aus der Führungsstelle (LFH-1199). */
    einsatzleiter: EinsatzleiterDarstellung;
    /** UTC → volle taktische DTG in der Anzeigezone, für das „seit“ des Einsatzleiters. */
    dtg: (utc: string) => string;
  },
): string {
  const fs = opts.fuehrungsstelle;
  const fuehrungsstelle =
    fs && (fs.bezeichnung || fs.rufname)
      ? [
          `- ${[
            fs.bezeichnung ? `Führungsstelle ${md(fs.bezeichnung)}` : 'Führungsstelle',
            ...(fs.rufname ? [`Rufname ${md(fs.rufname)}`] : []),
          ].join(' · ')}`,
        ]
      : [];
  const f = opts.fuehrungsfunktionen;
  const funktionen =
    f === 'fehler'
      ? ['- Führungsfunktionen: Mitglieder nicht geladen']
      : f && f.length > 0
        ? [`- Führungsfunktionen: ${f.map((z) => `${z.kuerzel} ${md(z.namen)}`).join(' · ')}`]
        : [];
  // Der Bericht geht bei Freigabe unveränderlich ins ETB: was fehlt, steht darin.
  const quellen =
    opts.einheitenZustand !== 'daten'
      ? [
          '## Quellen',
          '',
          `- Einheiten: ${ZUSTAND_GRUND[opts.einheitenZustand]} — Einheiten und Stärken fehlen`,
          '',
        ]
      : [];
  const gliederung =
    org.wurzeln.length > 0
      ? org.wurzeln.flatMap((k) => knotenMarkdown(k, 0))
      : ['_(keine Abschnitte und keine Einheiten erfasst)_'];
  // Dieselbe Sammelzeile wie über dem Baum (LLH-1742).
  const ohneLeitung = ohneLeitungText(countOhneLeitung(org));
  return [
    '# Führungsorganisation',
    '',
    `**Stand:** ${opts.stand}`,
    '',
    '## Einsatzleitung',
    '',
    ...fuehrungsstelle,
    // Der Einsatzleiter der Führungsstelle (LFH-1199), sonst die benannte Lücke; ein fehlender
    // Abruf steht mit Grund darin, nicht als „nicht erfasst“.
    opts.einsatzleiter.art === 'nicht-erfasst'
      ? '- Leitung nicht erfasst'
      : `- Einsatzleiter: ${einsatzleiterMarkdown(opts.einsatzleiter, opts.dtg)}`,
    ...funktionen,
    '',
    ...quellen,
    '## Gliederung',
    '',
    ...(ohneLeitung ? [ohneLeitung, ''] : []),
    ...gliederung,
    '',
  ].join('\n');
}
