import { relativ } from '../../anzeige/dauer';
import { einheitZeilen, type RasterZeile, type RueckmeldungAnzeige } from '../meldebildRaster';
import { funkrufKurz } from './einheitenliste';

/**
 * Was an einer Einheit hakt, mit dem auslösenden Mittel (LLH-2241, design.md D3): „KTW 85-2 nicht
 * einsatzbereit“ statt „1 Ausfall“. Liest nur Rasterzeilen; dieselben Gründe wie
 * `toenungsGruende`, aber je Mittel ein Eintrag.
 */
export type HinweisArt =
  | 'ausfall_fahrzeug'
  | 'ausfall_person'
  | 'rueckmeldung_ueberfaellig'
  | 'rueckmeldung_keine'
  | 'material';

export interface Hinweis {
  art: HinweisArt;
  rolle: 'alarm' | 'achtung';
  text: string;
  /** Schlüssel der Mittelzeile, die der Seitenblick hervorhebt; `null` bei der Rückmeldung. */
  mittelKey: string | null;
}

export interface HinweisEintrag extends Hinweis {
  einheitId: number;
  einheitKey: string;
  einheit: string;
}

/** Das Zustandswort ohne Mengenteil: „Desinfektion nötig ×1“ → „Desinfektion nötig“. */
function zustandOhneMenge(wort: string): string {
  return /^(.+?)(?: ×\d+$| · )/.exec(wort)?.[1] ?? wort;
}

/** Die eigenen Mittelzeilen einer Einheit, ohne die Zweige ihrer Untereinheiten. */
function eigeneMittel(z: RasterZeile): RasterZeile[] {
  const aus = (zeilen: readonly RasterZeile[]): RasterZeile[] =>
    zeilen.flatMap((k) => (k.art === 'einheit' ? [] : [k, ...aus(k.children ?? [])]));
  return aus(z.children ?? []);
}

export function hinweiseDerEinheit(
  z: RasterZeile,
  r: RueckmeldungAnzeige | null | undefined,
): Hinweis[] {
  const ausfall: Hinweis[] = [];
  const material: Hinweis[] = [];
  for (const m of eigeneMittel(z)) {
    if (!m.ausfall) continue;
    if (m.art === 'fahrzeug') {
      const kurz = funkrufKurz(m.bezeichnung);
      ausfall.push({
        art: 'ausfall_fahrzeug',
        rolle: 'alarm',
        text: `${m.zusatz ? `${m.zusatz} ` : ''}${kurz} nicht einsatzbereit`,
        mittelKey: m.key,
      });
    } else if (m.art === 'person') {
      ausfall.push({
        art: 'ausfall_person',
        rolle: 'alarm',
        text: `${m.bezeichnung} ausgefallen`,
        mittelKey: m.key,
      });
    } else if (m.art === 'material') {
      const zustand = m.status ? zustandOhneMenge(m.status.wort) : null;
      material.push({
        art: 'material',
        rolle: 'achtung',
        text: `Material: ${m.bezeichnung}${zustand ? `, ${zustand}` : ''}`,
        mittelKey: m.key,
      });
    }
  }
  const rueckmeldung: Hinweis[] = [];
  if (r?.zustand === 'ueberfaellig') {
    rueckmeldung.push({
      art: 'rueckmeldung_ueberfaellig',
      rolle: 'alarm',
      text:
        r.seitMin == null
          ? 'Rückmeldung überfällig'
          : `Rückmeldung überfällig, ${relativ(r.seitMin, 'seit').replace(/^seit /, '')}`,
      mittelKey: null,
    });
  } else if (r?.zustand === 'keine') {
    rueckmeldung.push({
      art: 'rueckmeldung_keine',
      rolle: 'alarm',
      text: 'Keine Rückmeldung',
      mittelKey: null,
    });
  }
  return [...ausfall, ...rueckmeldung, ...material];
}

/** Alle Hinweise in Baumfolge, rekursiv samt Untereinheiten; „Ohne Einheit“ trägt keine. */
export function alleHinweise(
  zeilen: readonly RasterZeile[],
  rJe: ReadonlyMap<string, RueckmeldungAnzeige>,
): HinweisEintrag[] {
  return einheitZeilen(zeilen).flatMap((z) =>
    z.einheitId == null
      ? []
      : hinweiseDerEinheit(z, rJe.get(z.key)).map((h) => ({
          ...h,
          einheitId: z.einheitId!,
          einheitKey: z.key,
          einheit: z.bezeichnung,
        })),
  );
}
