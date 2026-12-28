import type { EinsatzFahrzeug, EinsatzPersonal, Fahrzeug, Personal } from '../../api/types';
import { normalisiere } from '../../command-palette/fuzzy';
import { funktionText } from '../../kraefte/einsatzfunktionKern';
import { filterAktive } from '../../kraefte/kraeftebaumKern';
import type { Namen } from '../../kraefte/tafel/umgliedernKern';

/** Woher eine Kraft käme, in der Folge der Liste. `neu` gibt es weder im Einsatz noch im Stamm. */
type Herkunft = 'frei' | 'stamm' | 'andere' | 'neu';

/** Eine Person oder ein Fahrzeug, das sich einer Einheit zuordnen lässt. */
export type Kraft = {
  key: string;
  herkunft: Herkunft;
  /** Im Einsatz oder, bei `stamm`, im Bestand; `null`, wo es sie noch nicht gibt. */
  id: number | null;
  name: string;
  /** Was die Zeile daneben nennt: Funktion, Können, Einheit. */
  neben: string;
  suchtext: string;
  isDemo: boolean;
  /** Die Einheit, der sie genommen würde. */
  einheitId: number | null;
} & ({ art: 'person'; person?: EinsatzPersonal } | { art: 'fahrzeug'; fahrzeug?: EinsatzFahrzeug });

export interface KraefteQuellen {
  /** Die Einheit, der zugeordnet wird. */
  einheitId: number;
  /** `null`, solange die Liste nicht geladen oder nicht zu lesen ist. */
  personal: readonly EinsatzPersonal[] | null;
  fahrzeuge: readonly EinsatzFahrzeug[] | null;
  /** Leer, wo sich nichts aus dem Bestand holen lässt. */
  stammPersonal: readonly Personal[];
  stammFahrzeuge: readonly Fahrzeug[];
  /** Entlassene des Einsatzes, mit ihrer Id im Bestand: Sie holt „Beendete“ zurück. */
  vergeben: { personal: ReadonlySet<number>; fahrzeuge: ReadonlySet<number> };
  namen: Namen;
}

const FOLGE: readonly Herkunft[] = ['frei', 'stamm', 'andere', 'neu'];
const join = (teile: readonly (string | null | undefined | false)[], mit = ', ') =>
  teile.filter(Boolean).join(mit);

/** Alle, die in Frage kommen: nicht eingeteilte, dann aus dem Stamm, dann bei anderer Einheit. */
export function buildKraefte({
  einheitId,
  personal,
  fahrzeuge,
  stammPersonal,
  stammFahrzeuge,
  vergeben,
  namen,
}: KraefteQuellen): Kraft[] {
  const kann = new Map(stammPersonal.map((p) => [p.id, p.qualifikationen.map((q) => q.label)]));
  const imEinsatz = {
    personal: new Set([...vergeben.personal, ...(personal ?? []).map((p) => p.personal_id)]),
    fahrzeuge: new Set([...vergeben.fahrzeuge, ...(fahrzeuge ?? []).map((f) => f.fahrzeug_id)]),
  };
  const ort = (id: number | null | undefined) =>
    ({
      herkunft: id == null ? 'frei' : 'andere',
      einheitId: id ?? null,
    }) as const;
  const wo = (id: number | null | undefined) => id != null && namen.einheit(id);

  const kraefte: Kraft[] = [
    ...filterAktive(personal ?? [])
      .filter((p) => p.einheit_id !== einheitId)
      .map((p): Kraft => {
        const labels = (p.personal_id != null && kann.get(p.personal_id)) || [];
        const funktion = funktionText(p);
        return {
          ...ort(p.einheit_id),
          art: 'person',
          key: `person-${p.id}`,
          id: p.id,
          name: p.name,
          person: p,
          neben: join([
            funktion,
            // Die Funktion nennt oft schon, was jemand kann.
            ...labels.filter((l) => !funktion?.split(', ').includes(l)),
            p.status_kategorie === 'nicht_verfuegbar' && (p.status_label ?? 'nicht verfügbar'),
            wo(p.einheit_id),
          ]),
          suchtext: join(
            [
              p.name,
              p.einsatzfunktion,
              p.funktion,
              p.traegerorganisation,
              ...labels,
              wo(p.einheit_id),
            ],
            ' ',
          ),
          isDemo: p.ist_demo === true,
        };
      }),
    ...filterAktive(fahrzeuge ?? [])
      .filter((f) => f.einheit_id !== einheitId)
      .map((f): Kraft => ({
        ...ort(f.einheit_id),
        art: 'fahrzeug',
        key: `fahrzeug-${f.id}`,
        id: f.id,
        name: f.funkrufname,
        fahrzeug: f,
        neben: join([f.fahrzeugtyp, wo(f.einheit_id)]),
        suchtext: join(
          [f.funkrufname, f.fahrzeugtyp, f.kennzeichen, f.traegerorganisation, wo(f.einheit_id)],
          ' ',
        ),
        isDemo: f.ist_demo === true,
      })),
    ...stammPersonal
      .filter((p) => p.dienststatus === 'in_dienst' && !imEinsatz.personal.has(p.id))
      .map((p): Kraft => {
        const labels = p.qualifikationen.map((q) => q.label);
        return {
          herkunft: 'stamm',
          einheitId: null,
          art: 'person',
          key: `stamm-person-${p.id}`,
          id: p.id,
          name: p.name,
          neben: join([...labels, p.ist_demo && 'Demo']),
          suchtext: join([p.name, p.personalnummer, p.traegerorganisation, ...labels], ' '),
          isDemo: p.ist_demo,
        };
      }),
    ...stammFahrzeuge
      .filter((f) => f.dienststatus === 'in_dienst' && !imEinsatz.fahrzeuge.has(f.id))
      .map((f): Kraft => ({
        herkunft: 'stamm',
        einheitId: null,
        art: 'fahrzeug',
        key: `stamm-fahrzeug-${f.id}`,
        id: f.id,
        name: f.funkrufname,
        neben: join([f.fahrzeugtyp, f.ist_demo && 'Demo']),
        suchtext: join([f.funkrufname, f.fahrzeugtyp, f.kennzeichen, f.traegerorganisation], ' '),
        isDemo: f.ist_demo,
      })),
  ];
  return kraefte.sort(
    (a, b) =>
      FOLGE.indexOf(a.herkunft) - FOLGE.indexOf(b.herkunft) ||
      (a.herkunft === 'stamm' ? Number(a.isDemo) - Number(b.isDemo) : 0) ||
      a.name.localeCompare(b.name, 'de', { numeric: true }),
  );
}

/** Jedes Wort muss vorkommen, wie in der Suche über der Tafel. */
export function findKraefte(kraefte: readonly Kraft[], text: string): Kraft[] {
  const worte = normalisiere(text.trim()).split(/\s+/).filter(Boolean);
  return kraefte.filter((k) => {
    const ganz = normalisiere(k.suchtext);
    return worte.every((wort) => ganz.includes(wort));
  });
}

/** Wer oder was gesucht ist und nirgends steht, lässt sich gleich anlegen. */
export function neueKraefte(
  kraefte: readonly Kraft[],
  text: string,
  darf: { person: boolean; fahrzeug: boolean },
): Kraft[] {
  const name = text.trim().replace(/\s+/g, ' ');
  if (!name) return [];
  return (['person', 'fahrzeug'] as const)
    .filter(
      (art) =>
        darf[art] &&
        !kraefte.some((k) => k.art === art && normalisiere(k.name) === normalisiere(name)),
    )
    .map((art) => ({
      herkunft: 'neu',
      einheitId: null,
      art,
      key: `neu-${art}-${name}`,
      id: null,
      name,
      neben: '',
      suchtext: name,
      isDemo: false,
    }));
}

/** Steht vor jedem Schritt, nach dem die Akte keinen Rückweg anbietet. */
export const ENDGUELTIG = 'Lässt sich nicht zurücknehmen.';

/** Wer auf dem Fahrzeug sitzt. */
export const besatzungAuf = (personal: readonly EinsatzPersonal[], efId: number) =>
  filterAktive(personal).filter((p) => p.fahrzeug_id === efId);

/**
 * Zurücknehmen gibt es nur, wo ein Aufruf den ganzen Stand davor herstellt. Kommt das Fahrzeug nach
 * `nach` (`null`: aus der Einheit), kann er das nicht, wenn es einen Bereitstellungsraum verließ oder
 * jemand darauf sitzt, den der Server auf dem Rückweg woandershin mitnähme als davor.
 */
export const isFahrzeugEndgueltig = (
  { id, einheit_id: von, aktueller_br_id }: EinsatzFahrzeug,
  nach: number | null,
  personal: readonly EinsatzPersonal[] | null,
) =>
  aktueller_br_id != null ||
  personal === null ||
  besatzungAuf(personal, id).some(
    (p) => p.einheit_id == null || (von != null && p.einheit_id === nach),
  );

/**
 * Dasselbe für eine Person: Kein einzelner Aufruf setzt sie auf ein Fahrzeug, das nicht zu ihrer
 * Einheit gehört, und keiner gibt ihr mit dem Platz auch die Führung zurück.
 */
export const isPersonEndgueltig = (
  { id, einheit_id, fahrzeug_id }: EinsatzPersonal,
  nach: number | null,
  { fahrzeuge, namen }: Pick<KraefteQuellen, 'fahrzeuge' | 'namen'>,
) => {
  const von = einheit_id ?? null;
  const isAufFremdem =
    fahrzeug_id != null &&
    (von === null || fahrzeuge?.find((f) => f.id === fahrzeug_id)?.einheit_id !== von);
  return isAufFremdem || (von !== null && von !== nach && namen.fuehrer(von) === id);
};

/** Wen oder was die Wahl wo wegnimmt und was sich nicht zurücknehmen lässt; sonst `undefined`. */
export function folgeText(
  kraft: Kraft,
  quellen: Pick<KraefteQuellen, 'einheitId' | 'personal' | 'fahrzeuge' | 'namen'>,
): string | undefined {
  const { einheitId: nach, personal, fahrzeuge, namen } = quellen;
  if (kraft.herkunft === 'stamm') return `Kommt aus dem Stamm neu in den Einsatz. ${ENDGUELTIG}`;
  if (kraft.herkunft === 'neu')
    return `Steht nicht im Stamm und wird für diesen Einsatz angelegt. ${ENDGUELTIG}`;
  const { einheitId } = kraft;
  const einheit = einheitId === null ? null : namen.einheit(einheitId);
  const fuehrer = einheitId === null ? null : namen.fuehrer(einheitId);
  if (kraft.art === 'person') {
    const efId = kraft.person?.fahrzeug_id;
    // Ohne die Fahrzeuge hätte es hier nur eine Nummer.
    const fahrzeug = efId != null && fahrzeuge !== null && namen.fahrzeug(efId);
    const teile = [
      einheit !== null
        ? `Kommt von ${join([einheit, fahrzeug])}.`
        : fahrzeug && `Steigt von ${fahrzeug} ab.`,
      einheit !== null && kraft.id === fuehrer && `Die Führung von ${einheit} endet.`,
      kraft.person && isPersonEndgueltig(kraft.person, nach, quellen) && ENDGUELTIG,
    ];
    return join(teile, ' ') || undefined;
  }
  // Wer die Einheit führt, bleibt bei ihr, auch wenn sein Fahrzeug geht; so hält es der Server.
  const besatzung = besatzungAuf(personal ?? [], kraft.id!).filter(
    (p) => (p.einheit_id ?? einheitId) === einheitId,
  );
  const bleibt = besatzung.find((p) => p.id === fuehrer);
  const mit = besatzung.filter((p) => p !== bleibt).map((p) => p.name);
  const teile = [
    einheit !== null
      ? `Kommt von ${einheit}${mit.length > 0 ? `, mit ${mit.join(', ')}` : ''}.`
      : mit.length > 0 && `Mit ${mit.join(', ')}.`,
    bleibt && `${bleibt.name} führt ${einheit} und bleibt dort.`,
    personal === null && 'Wer darauf sitzt, kommt mit.',
    kraft.fahrzeug?.aktueller_br_id != null && 'Verlässt den Bereitstellungsraum.',
    kraft.fahrzeug && isFahrzeugEndgueltig(kraft.fahrzeug, nach, personal) && ENDGUELTIG,
  ];
  return join(teile, ' ') || undefined;
}
