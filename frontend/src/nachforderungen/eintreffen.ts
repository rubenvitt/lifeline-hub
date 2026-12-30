import type {
  Einheit,
  EinheitTyp,
  MaterialArt,
  Nachforderung,
  NachforderungEintreffenEingabe,
} from '../api/types';
import { ortPostFields } from '../kraefte/materialPosten';
import {
  bereinigeZeilen,
  bestehendeEinheit,
  einheitenVorbelegung,
  restAnzahl,
  typVorbelegung,
} from './einheitUebernahme';
import { uebernahmeVorbelegung } from './materialUebernahme';
import {
  ortVorbelegung,
  verbleibFelder,
  verbleibVorbelegung,
  type VerbleibKontext,
} from './verbleib';

/**
 * Dialog „Eintreffen“ an der Nachforderungskarte (LLH-2296, Variante A, freigegeben 08.12.2026),
 * rein: Vorbelegung und was auf den Draht geht. Eintreffen und Übernahme sind EIN Schritt; „Nur
 * melden“ tut, was der Klick „Eintreffen melden“ bisher tat.
 */

export type EintreffenAls = NachforderungEintreffenEingabe['als'];

export const ALS_LABEL: Record<EintreffenAls, string> = {
  einheiten: 'Einheiten',
  material: 'Material',
  melden: 'Nur melden',
};
export const ALS_REIHE = Object.keys(ALS_LABEL) as EintreffenAls[];

/** Was der Dialog trägt; je nach `als` zählen nur die passenden Felder. */
export interface EintreffenWerte {
  /** `null`: noch nicht gewählt, die Art verrät nicht, was eintrifft (LLH-2707). */
  als: EintreffenAls | null;
  einheiten: string[];
  typ_id: number | null;
  /** Verbleib-Auswahlwert (`verbleib.ts`): nur im Einsatz, `br:<id>` oder `abschnitt:<id>`. */
  verbleib: string;
  art: MaterialArt;
  menge: number;
  /** Ort-Auswahlwert der Materialliste (`toOrtValue`). */
  ort: string;
}

type NachforderungBezug = Pick<
  Nachforderung,
  | 'id'
  | 'art'
  | 'anzahl'
  | 'status'
  | 'einheit_ids'
  | 'material_ids'
  | 'zusage_rufnamen'
  | 'ziel_br_id'
  | 'ziel_abschnitt_id'
>;
type EinheitBezug = Pick<
  Einheit,
  'id' | 'name' | 'funkrufname' | 'nachforderung_id' | 'aufgeloest_at'
>;

/** Was der Dialog anbieten darf: Modulrechte und Listen, soweit geladen. */
export interface EintreffenKontext extends VerbleibKontext {
  einheitenFrei: boolean;
  materialFrei: boolean;
  einheiten: readonly EinheitBezug[];
  typen: readonly Pick<EinheitTyp, 'id' | 'label'>[];
}

/**
 * Warum ein Segment gesperrt ist, `null` wenn wählbar. Einheit und Material schließen sich aus
 * (LLH-1383 D9); die Anzahl begrenzt die Einheiten (D4).
 */
export function alsSperre(
  als: EintreffenAls,
  n: NachforderungBezug,
  k: Pick<EintreffenKontext, 'einheitenFrei' | 'materialFrei'>,
): string | null {
  if (als === 'einheiten') {
    if (!k.einheitenFrei) return 'Keine Berechtigung';
    if (n.material_ids.length > 0) return 'Schon als Material übernommen';
    if (restAnzahl(n) === 0) return 'Anzahl erreicht';
  }
  if (als === 'material') {
    if (!k.materialFrei) return 'Keine Berechtigung';
    if (n.einheit_ids.length > 0) return 'Schon als Einheit übernommen';
  }
  return null;
}

/**
 * Vorbelegung „Als“ (Entwurf, Tabelle; LLH-2707): „Material“, wenn schon Material verknüpft ist;
 * „Einheiten“, wenn schon Einheiten verknüpft sind, die Zusage Rufnamen trägt oder die Art einem
 * Einheitstyp gleicht. Sonst verrät die Art nicht, was eintrifft („Bootstrupp“), und nichts ist
 * vorgewählt: Ein falsch angelegtes Gerät ließe sich nicht zurücknehmen. Nur wenn allein „Nur
 * melden“ frei ist, steht es da.
 */
export function alsVorbelegung(n: NachforderungBezug, k: EintreffenKontext): EintreffenAls | null {
  const frei = (als: EintreffenAls) => alsSperre(als, n, k) == null;
  const nachEinheit =
    n.einheit_ids.length > 0 ||
    n.zusage_rufnamen.some((r) => r.trim() !== '') ||
    typVorbelegung(n, k.typen) != null;
  if (n.material_ids.length > 0 && frei('material')) return 'material';
  if (nachEinheit && frei('einheiten')) return 'einheiten';
  if (!frei('einheiten') && !frei('material')) return 'melden';
  return null;
}

/** Warum „Eintreffen eintragen“ noch nicht geht, `null`, sobald „Als“ gewählt ist. */
export function alsFehlt(als: EintreffenAls | null): string | null {
  return als == null ? 'Als noch nicht gewählt' : null;
}

/** Die ganze Vorbelegung beim Öffnen. */
export function eintreffenVorbelegung(
  n: NachforderungBezug,
  k: EintreffenKontext,
): EintreffenWerte {
  const material = uebernahmeVorbelegung(n, []);
  return {
    als: alsVorbelegung(n, k),
    einheiten: einheitenVorbelegung(n, k.einheiten),
    typ_id: typVorbelegung(n, k.typen),
    verbleib: verbleibVorbelegung(n, k),
    art: material.art,
    menge: material.menge,
    ort: ortVorbelegung(n, k),
  };
}

/** Body von `POST …/arrival`: nur die Felder der gewählten Handlung; ohne Wahl ein Fehler. */
export function eintreffenBody(
  w: EintreffenWerte,
  einheiten: readonly EinheitBezug[],
): NachforderungEintreffenEingabe {
  if (w.als === 'einheiten') {
    return {
      als: 'einheiten',
      einheiten: bereinigeZeilen(w.einheiten).map((name) => {
        const e = bestehendeEinheit(name, einheiten);
        return e ? { einheit_id: e.id } : { name };
      }),
      ...(w.typ_id != null ? { typ_id: w.typ_id } : {}),
      ...verbleibFelder(w.verbleib),
    };
  }
  if (w.als === 'material') {
    return {
      als: 'material',
      material: {
        art: w.art,
        menge: w.art === 'geraet' ? 1 : w.menge,
        ...ortPostFields(w.ort),
      },
    };
  }
  if (w.als === 'melden') return { als: 'melden' };
  // Ohne Wahl geht nichts hinaus: „Nur melden“ wäre geraten (LLH-2707).
  throw new Error(alsFehlt(w.als) ?? 'Als noch nicht gewählt');
}
