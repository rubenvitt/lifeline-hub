import type { EinsatzMaterial } from '../../api/types';
import { AUFGEBRAUCHT, isAufgebraucht, istKnapp } from '../../kraefte/materialPosten';
import { materialStatus } from '../../theme/statusFarben';

/**
 * Text und Auswahl für „Nachschub melden“ und „Ausfall melden“ am Gerät (LLH-2538, Entwurf
 * LLH-2298, Board „Nachschub melden“). Ein Mangel geht als Meldung an die Einsatzleitung, nie als
 * Nachforderung: die Nachforderung bleibt eine Entscheidung der Führung (wie die Fehlmenge der
 * Verpflegung, `meldungVorbelegung`).
 */

export type NachschubPosten = Pick<
  EinsatzMaterial,
  'id' | 'art' | 'bezeichnung' | 'kategorie' | 'menge' | 'ausgegeben' | 'status' | 'bestandsnummer'
>;

/**
 * Vorgeschlagen sind die knappen und die aufgebrauchten Verbrauchsgüter. Ein Gerät im Ausfall
 * steht zur Wahl, aber nicht angekreuzt: für es gibt „Ausfall melden“.
 */
export function istNachschubVorschlag(em: NachschubPosten): boolean {
  return istKnapp(em) || isAufgebraucht(em);
}

const vergleich = (a: NachschubPosten, b: NachschubPosten) =>
  (a.kategorie ?? '').localeCompare(b.kategorie ?? '', 'de') ||
  a.bezeichnung.localeCompare(b.bezeichnung, 'de') ||
  a.id - b.id;

/**
 * Die Posten der Auswahl in fester Folge: erst die Vorschläge, dann der Rest, je nach Kategorie
 * und Bezeichnung. So springt beim Ankreuzen nichts unter dem Finger.
 */
export function nachschubReihenfolge<T extends NachschubPosten>(posten: readonly T[]): T[] {
  const vorschlag = posten.filter(istNachschubVorschlag).sort(vergleich);
  const rest = posten.filter((p) => !istNachschubVorschlag(p)).sort(vergleich);
  return [...vorschlag, ...rest];
}

/** Bezeichnung mit Bestandsnummer, wo es ein bestimmtes Stück ist. */
function name(em: NachschubPosten): string {
  return em.bestandsnummer ? `${em.bezeichnung} (Nr. ${em.bestandsnummer})` : em.bezeichnung;
}

/**
 * Eine Zeile der Meldung: „Kühlkompressen: aufgebraucht (0 von 20)“, „Verbandpäckchen groß: Rest
 * 7 von 40“, „Absaugpumpe: defekt“.
 */
export function nachschubZeile(em: NachschubPosten): string {
  if (em.art === 'geraet') return `${name(em)}: ${materialStatus[em.status].label}`;
  const rest = Math.max(0, em.menge - em.ausgegeben);
  if (isAufgebraucht(em)) return `${name(em)}: ${AUFGEBRAUCHT} (0 von ${em.menge})`;
  return `${name(em)}: Rest ${rest} von ${em.menge}`;
}

/** Wie die Stelle in der Meldung heißt: „UHS Turnhalle“, „BR Festwiese“, ohne Dopplung. */
export function stelleImText(art: 'uhs' | 'br', bezeichnung: string): string {
  const kuerzel = art === 'uhs' ? 'UHS' : 'BR';
  const name = bezeichnung.trim();
  if (!name) return kuerzel;
  return name.toLocaleUpperCase('de').startsWith(`${kuerzel} `) ? name : `${kuerzel} ${name}`;
}

/** Inhalt der Nachschub-Meldung aus den angekreuzten Posten, in der Folge der Auswahl. */
export function nachschubInhalt(stelle: string, posten: readonly NachschubPosten[]): string {
  const kopf = `Nachschub ${stelle}:`;
  if (posten.length === 0) return kopf;
  return [kopf, ...posten.map((p) => `– ${nachschubZeile(p)}`)].join('\n');
}

/** Inhalt der Ausfall-Meldung eines Geräts: „Ausfall UHS Nord: Absaugpumpe (Nr. 7) defekt“. */
export function ausfallInhalt(stelle: string, em: NachschubPosten): string {
  return `Ausfall ${stelle}: ${name(em)} ${materialStatus[em.status].label}`;
}

/**
 * Den Inhalt nach einer neuen Auswahl nachziehen. Steht der zuletzt erzeugte Text noch am Anfang
 * (nichts oder nur dahinter ergänzt), tritt der neue an seine Stelle und das Ergänzte bleibt;
 * hat jemand den erzeugten Teil umgeschrieben, gilt sein Wortlaut und bleibt unberührt.
 */
export function zieheInhaltNach(aktuell: string, alt: string, neu: string): string {
  if (aktuell === '' || aktuell === alt) return neu;
  if (aktuell.startsWith(alt)) return neu + aktuell.slice(alt.length);
  return aktuell;
}
