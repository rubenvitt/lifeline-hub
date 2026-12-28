import type { Einheit, Einsatzabschnitt } from '../../api/types';
import { buildEinheitOptions, ordneAbschnitte } from '../../kraefte/kraeftebaumKern';
import { unterstellZiele, type Schritt } from '../../kraefte/tafel/umgliedernKern';
import { wahlOptionen } from './wahlOptionen';

export type VerschiebeSchritt = Exclude<Schritt, { art: 'person' }>;

/** Wohin eine Einheit kann, oder warum nicht. */
export interface Ziel {
  text: string;
  schritt: VerschiebeSchritt;
  /** Warum es nicht geht. */
  grund?: string;
  /** Hier ist sie schon. */
  isHier: boolean;
  /** Warum es nur auf der Tafel nicht geht: Dort stünde sie danach nicht. */
  tafelGrund?: string;
}

export interface VerschiebeZiele {
  /** Je Abschnitt, `null` für „ohne Abschnitt“. Leer ohne Freigabe der Abschnitte. */
  abschnitte: ReadonlyMap<number | null, Ziel>;
  /** Je Obereinheit; `null` nimmt sie aus ihrer heraus. */
  einheiten: ReadonlyMap<number | null, Ziel>;
}

/** Alle Ziele von `einheit` in der Folge der Tafel, die ungültigen mit ihrem Grund. */
export function buildZiele(
  einheit: Einheit,
  einheiten: readonly Einheit[],
  abschnitte: readonly Einsatzabschnitt[] | null,
): VerschiebeZiele {
  const { id: eid, name } = einheit;
  const abschnitt = einheit.abschnitt_id ?? null;
  const ober = einheit.ueber_einheit_id ?? null;
  const oberName = einheiten.find((e) => e.id === ober)?.name;
  const abschnittName = new Map(abschnitte?.map((a) => [a.id, a.name]));

  const abschnittZiele = !abschnitte
    ? []
    : wahlOptionen<number | null>([
        ...ordneAbschnitte(abschnitte).map((a) => ({
          value: a.id,
          label: [abschnittName.get(a.ueber_abschnitt_id ?? 0), a.name].filter(Boolean).join(', '),
        })),
        // Ohne eigenen Abschnitt steht eine unterstellte Einheit bei ihrer Obereinheit.
        { value: null, label: oberName ? `Wie ${oberName}` : 'Ohne Abschnitt' },
      ]);

  const gueltig = new Set(unterstellZiele(einheiten, abschnitte ?? [], eid).map((o) => o.id));
  const einheitGrund = (id: number | null) =>
    id === ober ? 'untersteht ihr schon' : id !== null && !gueltig.has(id) && `untersteht ${name}`;
  const einheitZiele = wahlOptionen<number | null>([
    ...(ober === null ? [] : [{ value: null, label: 'Keiner Einheit unterstellt' }]),
    ...buildEinheitOptions(einheiten, abschnitte ?? [])
      .filter((o) => o.id !== eid)
      .map((o) => ({ value: o.id, label: o.name })),
  ]);

  return {
    abschnitte: new Map(
      abschnittZiele.map(({ wert: nach, text }) => [
        nach,
        {
          text,
          schritt: { art: 'abschnitt', eid, name, von: abschnitt, nach },
          grund: nach === abschnitt ? 'steht schon hier' : undefined,
          isHier: nach === abschnitt,
          tafelGrund: nach === null && oberName ? `untersteht ${oberName}` : undefined,
        },
      ]),
    ),
    einheiten: new Map(
      einheitZiele.map(({ wert: nach, text }) => [
        nach,
        {
          text,
          schritt: { art: 'unterstellen', eid, name, von: ober, nach },
          grund: einheitGrund(nach) || undefined,
          isHier: nach === ober,
        },
      ]),
    ),
  };
}
