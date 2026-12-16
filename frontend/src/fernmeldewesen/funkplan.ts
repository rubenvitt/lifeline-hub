import { ZUSTAND_GRUND, type AbrufZustand } from '../api/abrufZustand';
import { md } from '../lib/markdown';
import type { Einheit, EinsatzFahrzeug, Einsatzabschnitt, Sprechgruppe } from '../api/types';
import type { Fernmeldenetz } from './fernmeldeskizze';
import { fuehrungsstelleErfasst, type FuehrungsstelleQuelle } from '../einsatz/fuehrungsstelle';
import {
  abschnitteOhneSprechgruppe,
  einheitenOhneFunkrufname,
  einheitenOhneSprechgruppe,
  einheitenOhneTelefon,
  lokaleSprechgruppenOhneZuordnung,
  verbindungenOhneGemeinsameSprechgruppe,
  type Luecke,
  type Verbindung,
  type WeitereKanalQuellen,
} from './luecken';
import { type Quelle } from '../api/abrufZustand';
import type { FunkplanBlock, FunkplanTabelle, FunkplanTabellenZeile } from './funkplanTabelle';
import { bedingungszeichenText } from './skizzenZeichen';

/**
 * Quellen, Lücken und Übernahme des Funkplans (S6, LFH-548). Die Tabelle selbst baut seit
 * LLH-2602 `funkplanTabelle.ts` (je Sprechgruppe ein Block, DV 810.3 Anlage 7); hier stehen die
 * Quellen, die Lückenrechnung für Seite und Lagevortrag (LFH-869) und der Wortlaut für Lagebericht
 * und Befehl. Keine eigene Datenhaltung.
 *
 * Führungsstelle: `openspec/changes/archive/2026-10-04-lfh-849-eigene-fuehrungsstelle/design.md` (D4).
 */

export interface FunkplanQuellen {
  abschnitte: Quelle<Einsatzabschnitt>;
  einheiten: Quelle<Einheit>;
  fahrzeuge: Quelle<EinsatzFahrzeug>;
  sprechgruppen: Quelle<Sprechgruppe>;
  /** Die eigene Führungsstelle (LFH-849): eine Angabe, keine Liste. */
  fuehrungsstelle: FuehrungsstelleQuelle;
}

// ── Lücken ─────────────────────────────────────────────────────────────────────────────────────

export interface FunkplanLuecken {
  abschnitteOhneSprechgruppe: Luecke<Einsatzabschnitt>;
  einheitenOhneSprechgruppe: Luecke<Einheit>;
  /** Einheiten ohne eigenen Funkrufname (LLH-1134). */
  einheitenOhneFunkrufname: Luecke<Einheit>;
  /** Einheiten ohne Festnetz- oder Mobilverbindung (LLH-1134). */
  einheitenOhneTelefon: Luecke<Einheit>;
  /** Stelle und übergeordnete Stelle ohne gemeinsame Sprechgruppe (LFH-625 D3). */
  verbindungenOhneGemeinsameSprechgruppe: Luecke<Verbindung>;
  lokaleSprechgruppenOhneZuordnung: Luecke<Sprechgruppe>;
}

/**
 * Was die Lücken lesen: Fahrzeuge und Personal tragen keine (LFH-869 liest nur diese). Externe
 * Stellen und Daten der Skizze (LFH-893) tragen Sprechgruppen wie die Struktur; reicht der
 * Aufrufer sie mit, zählt „lokale Sprechgruppen ohne Zuordnung“ wie das Bild (Review O2).
 */
export type LueckenQuellen = Pick<
  FunkplanQuellen,
  'abschnitte' | 'einheiten' | 'sprechgruppen' | 'fuehrungsstelle'
> &
  Partial<WeitereKanalQuellen>;

export function funkplanLuecken(q: LueckenQuellen): FunkplanLuecken {
  return {
    abschnitteOhneSprechgruppe: abschnitteOhneSprechgruppe(q.abschnitte),
    einheitenOhneSprechgruppe: einheitenOhneSprechgruppe(q.einheiten),
    einheitenOhneFunkrufname: einheitenOhneFunkrufname(q.einheiten),
    einheitenOhneTelefon: einheitenOhneTelefon(q.einheiten),
    verbindungenOhneGemeinsameSprechgruppe: verbindungenOhneGemeinsameSprechgruppe(
      q.abschnitte,
      q.einheiten,
      q.fuehrungsstelle,
    ),
    lokaleSprechgruppenOhneZuordnung: lokaleSprechgruppenOhneZuordnung(
      q.sprechgruppen,
      q.abschnitte,
      q.einheiten,
      q.fuehrungsstelle,
      q.stellen && q.skizze ? { stellen: q.stellen, skizze: q.skizze } : undefined,
    ),
  };
}

/** Warum eine Zahl oder Zelle fehlt — derselbe Wortlaut auf Seite, Druck und Lagebericht. */

/** Die Quellen, deren Fehlen eine Ebene oder Spalte leert — mit ihrem Namen für Seite und Bericht. */
export const QUELLEN_NAME: Record<'abschnitte' | 'einheiten', string> = {
  abschnitte: 'Abschnitte',
  einheiten: 'Einheiten',
};

export interface FehlendeQuelle {
  quelle: keyof typeof QUELLEN_NAME;
  name: string;
  zustand: Exclude<AbrufZustand, 'daten'>;
}

/**
 * Quellen ohne Daten (gesperrt, gescheitert, noch ladend), in fester Reihenfolge. Was hier steht,
 * fehlt im Plan; Seite und Bericht nennen es, statt eine leere Ebene als Bestand auszugeben.
 */
export function fehlendeQuellen(
  q: Pick<FunkplanQuellen, 'abschnitte' | 'einheiten'>,
): FehlendeQuelle[] {
  return (Object.keys(QUELLEN_NAME) as (keyof typeof QUELLEN_NAME)[]).flatMap((quelle) => {
    const { zustand } = q[quelle];
    return zustand === 'daten' ? [] : [{ quelle, name: QUELLEN_NAME[quelle], zustand }];
  });
}

/** Sind Abschnitte und Einheiten geladen? Erst dann heißt „keine Zeile“ „kein Bestand“. */
export function strukturVollstaendig(
  q: Pick<FunkplanQuellen, 'abschnitte' | 'einheiten'>,
): boolean {
  return q.abschnitte.zustand === 'daten' && q.einheiten.zustand === 'daten';
}

/** Der Hinweis auf die eigene Gegenstelle, solange sie fehlt (LFH-849 D4). */
export const GEGENSTELLE_HINWEIS = 'Eigene Gegenstelle (Führungsstelle)';

/**
 * Was der Hinweis auf die eigene Gegenstelle sagt: „nicht erfasst“, der Grund, warum sie nicht
 * vorliegt, oder `null` — dann ist sie erfasst und steht als erste Zeile im Plan. Seite und
 * Bericht fragen nur hier.
 */
export function gegenstelleHinweis(q: Pick<FunkplanQuellen, 'fuehrungsstelle'>): string | null {
  const { zustand, daten } = q.fuehrungsstelle;
  if (zustand !== 'daten') return ZUSTAND_GRUND[zustand];
  return fuehrungsstelleErfasst(daten) ? null : 'nicht erfasst';
}

// ── Markdown für den Lagebericht ───────────────────────────────────────────────────────────────

function lueckeMarkdown<T>(titel: string, l: Luecke<T>, name: (x: T) => string): string {
  if (l.zustand !== 'daten') return `- ${titel}: — (${ZUSTAND_GRUND[l.zustand]})`;
  const namen = l.treffer.length > 0 ? ` (${l.treffer.map((x) => md(name(x))).join(', ')})` : '';
  return `- ${titel}: ${l.treffer.length}${namen}`;
}

function gegenstelleMarkdown(q: Pick<FunkplanQuellen, 'fuehrungsstelle'>): string[] {
  const hinweis = gegenstelleHinweis(q);
  if (hinweis == null) return [];
  // Wie jede andere Lücke: ohne Daten „—“ mit Grund.
  return [
    q.fuehrungsstelle.zustand === 'daten'
      ? `- ${GEGENSTELLE_HINWEIS}: ${hinweis}`
      : `- ${GEGENSTELLE_HINWEIS}: — (${hinweis})`,
  ];
}

/**
 * Die Lücken als Listenzeilen, mit dem Hinweis auf die eigene Gegenstelle. EIN Wortlaut für den
 * Funkplan im Lagebericht und die Führungsprobleme im Lagevortrag (LFH-869).
 */
export function funkplanLueckenZeilen(
  luecken: FunkplanLuecken,
  quellen: Pick<FunkplanQuellen, 'fuehrungsstelle'>,
  { nurBefund = false }: { nurBefund?: boolean } = {},
): string[] {
  // Mit `nurBefund` fallen Lücken ohne Treffer weg; eine ohne Daten bleibt („—“ mit Grund).
  const zeile = <T>(titel: string, l: Luecke<T>, name: (x: T) => string): string[] =>
    nurBefund && l.zustand === 'daten' && l.treffer.length === 0
      ? []
      : [lueckeMarkdown(titel, l, name)];
  return [
    ...zeile('Abschnitte ohne Sprechgruppe', luecken.abschnitteOhneSprechgruppe, (a) => a.name),
    ...zeile('Einheiten ohne Sprechgruppe', luecken.einheitenOhneSprechgruppe, (e) => e.name),
    ...zeile('Einheiten ohne Funkrufname', luecken.einheitenOhneFunkrufname, (e) => e.name),
    ...zeile('Einheiten ohne Telefon', luecken.einheitenOhneTelefon, (e) => e.name),
    ...zeile(
      'Verbindungen ohne gemeinsame Sprechgruppe',
      luecken.verbindungenOhneGemeinsameSprechgruppe,
      (v) => `${v.unten.name} → ${v.oben.name}`,
    ),
    ...zeile(
      'Einsatzlokale Sprechgruppen ohne Zuordnung',
      luecken.lokaleSprechgruppenOhneZuordnung,
      (s) => s.bezeichnung,
    ),
    ...gegenstelleMarkdown(quellen),
  ];
}

/** Was die Übernahme aus der Fernmeldeskizze braucht (LFH-893 D10). */
export interface KommunikationsskizzeAngabe {
  netz: Fernmeldenetz;
  /** „Gültig ab“ aus dem Schriftfeld, vom Aufrufer als DTG formatiert; `null` = nicht erfasst. */
  gueltigAb: string | null;
}

/**
 * Der Abschnitt „Kommunikationsskizze“ (LFH-893 D10): „Gültig ab“ und die Verbindungen der
 * Skizze mit Art, Medium und Status. Die Sprechgruppen stehen seit LLH-2602 im Funkplan selbst
 * (je Block ihre Teilnehmer), hier nicht ein zweites Mal. Das Netz trägt weder Telefon noch
 * Rufnummern; den Hinweis einer Verbindung (Freitext, darin könnte eine Nummer stehen) lässt der
 * Bericht weg. Fehlen externe Stellen oder Skizzendaten, steht der Grund.
 */
function kommunikationsskizzeMarkdown({ netz, gueltigAb }: KommunikationsskizzeAngabe): string[] {
  const kopf = ['## Kommunikationsskizze', ''];
  if (!netz.darstellbar) {
    const abschnitte = netz.fehlend.find((f) => f.quelle === 'abschnitte');
    const grund = abschnitte ? ZUSTAND_GRUND[abschnitte.zustand] : 'fehlen';
    return [...kopf, `_(keine Verbindungen: Abschnitte ${grund})_`, ''];
  }
  const skizzeFehlt = netz.fehlend.find((f) => f.quelle === 'skizze');
  const fehlend = netz.fehlend.filter((f) => f.quelle === 'stellen' || f.quelle === 'skizze');
  const stelle = new Map(netz.stellen.map((s) => [s.key, s]));
  const verbindungen = skizzeFehlt
    ? [`— (${ZUSTAND_GRUND[skizzeFehlt.zustand]})`]
    : netz.verbindungen.length > 0
      ? netz.verbindungen.map(
          (v) =>
            `- ${md(stelle.get(v.von)!.bezeichnung)} – ${md(stelle.get(v.nach)!.bezeichnung)}: ${v.beschreibung}`,
        )
      : ['_(keine)_'];
  return [
    ...kopf,
    `**Gültig ab:** ${
      skizzeFehlt ? `— (${ZUSTAND_GRUND[skizzeFehlt.zustand]})` : gueltigAb ? md(gueltigAb) : '—'
    }`,
    '',
    ...(fehlend.length > 0
      ? [
          ...fehlend.map((f) => `- ${f.name}: ${ZUSTAND_GRUND[f.zustand]} — diese Angaben fehlen`),
          '',
        ]
      : []),
    '### Verbindungen',
    '',
    ...verbindungen,
    '',
  ];
}

/**
 * Eine Zeile eines Blocks: Lfd, Stelle, Rufname, Rolle, Bemerkung. Das Telefon fehlt mit Absicht:
 * personenbezogen, und der Lagebericht geht bei Freigabe ins ETB und in die Aufbewahrung
 * (Entscheidung 30.09.2026, LLH-1134).
 */
function tabellenZeileMarkdown(z: FunkplanTabellenZeile): string {
  const teile = [
    `${z.lfd} **${md(z.name)}**${z.zusatz ? ` (${md(z.zusatz)})` : ''}`,
    z.rufname ? `Rufname ${md(z.rufname)}` : null,
    z.rolle === 'leitet' ? 'leitet' : null,
    z.auchIn.length > 0 ? `auch in ${z.auchIn.join(', ')}` : null,
    z.geplant ? 'geplant' : null,
    z.ueber ? `über ${md(z.ueber)}` : null,
  ].filter((t): t is string => t != null);
  return `- ${teile.join(' · ')}`;
}

function blockMarkdown(b: FunkplanBlock): string[] {
  const zeichen = b.sprechgruppe
    ? md(bedingungszeichenText(b.sprechgruppe.betriebsart, b.sprechgruppe.bezeichnung))
    : 'ohne Sprechgruppe';
  const kopf = [
    `### ${b.nummer != null ? `${b.nummer} · ` : ''}${zeichen}${b.zweck ? ` — ${md(b.zweck)}` : ''}`,
    '',
  ];
  const angaben = [
    ...(b.bedingung ? [`_${md(b.bedingung)}_`] : []),
    ...(b.teilnehmer.art !== 'vollstaendig'
      ? [`_(Teilnehmer unvollständig: ${b.teilnehmer.fehlend.map((f) => f.name).join(', ')})_`]
      : []),
  ];
  return [
    ...kopf,
    ...(angaben.length > 0 ? [...angaben, ''] : []),
    ...(b.zeilen.length > 0 ? b.zeilen.map(tabellenZeileMarkdown) : ['_(keine Teilnehmer)_']),
    '',
  ];
}

/**
 * Der Funkplan für Lagebericht und Befehl: Lücken, fehlende Quellen, je Sprechgruppe ein Block in
 * derselben Folge wie die Tabelle (LLH-2602), danach Gültigkeit und Verbindungen der Skizze.
 *
 * @param skizze die Fernmeldeskizze für den Abschnitt „Kommunikationsskizze“ (LFH-893 D10).
 */
export function rendereFunkplanMarkdown(
  tabelle: FunkplanTabelle,
  stand: string,
  luecken: FunkplanLuecken,
  quellen: FunkplanQuellen,
  skizze?: KommunikationsskizzeAngabe,
): string {
  const fehlend = fehlendeQuellen(quellen);
  // Der Bericht geht bei Freigabe unveränderlich ins ETB: was fehlt, steht darin, sonst läse
  // sich eine gesperrte Ebene später als „keine Einheiten“.
  const quellenAbschnitt =
    fehlend.length > 0
      ? [
          '## Quellen',
          '',
          ...fehlend.map((f) => `- ${f.name}: ${ZUSTAND_GRUND[f.zustand]} — diese Angaben fehlen`),
          '',
        ]
      : [];
  const leer = strukturVollstaendig(quellen)
    ? '_(keine Kräfte erfasst)_'
    : '_(keine Zeilen: Quellen fehlen, siehe oben)_';
  return [
    '# Funkplan',
    '',
    `**Stand:** ${stand}`,
    '',
    '## Lücken',
    '',
    ...funkplanLueckenZeilen(luecken, quellen),
    '',
    ...quellenAbschnitt,
    '## Sprechgruppen',
    '',
    ...(tabelle.bloecke.length > 0 ? tabelle.bloecke.flatMap(blockMarkdown) : [leer, '']),
    ...(skizze ? kommunikationsskizzeMarkdown(skizze) : []),
  ].join('\n');
}
