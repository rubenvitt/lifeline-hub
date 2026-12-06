import type { EinheitVorlage, StaerkePosition } from '../api/types';

/**
 * Die Rückrichtung der Einheiten-Vorlagen (LLH-2416, `frontend/AGENTS.md`, „Eine Verknüpfung steht
 * an beiden Enden“, Punkt 5): in welchen Vorlagen stehen ein Fahrzeug, eine Person, ein Material.
 *
 * Abgeleitet aus der Vorlagenliste (`GET /api/unit-templates?nur_aktive=false`), nicht aus einem
 * eigenen Endpunkt (Entscheidung 05.12.2026): die Liste trägt Fahrzeuge, Stammbesetzung samt
 * Fahrzeug und Material samt Ort schon, ist für dieselben Leute lesbar wie die Detailseiten und
 * wird live aufgefrischt. Inaktive Vorlagen zählen mit; die Anzeige nennt sie „Inaktiv“. Die
 * Reihenfolge ist die der Liste (Sortierung des Servers).
 */

/** Eine Vorlage, auf die ein Verweis zeigt. */
export interface VorlagenVerweis {
  vorlageId: number;
  name: string;
  aktiv: boolean;
}

/** Fahrzeug der Vorlage, auf dem eine Person sitzt oder ein Material liegt. */
export interface VorlagenFahrzeug {
  id: number;
  funkrufname: string;
}

/** Eine Person in der Stammbesetzung einer Vorlage. */
export interface PersonVerweis extends VorlagenVerweis {
  fahrzeug: VorlagenFahrzeug | null;
  /** Position in der Vorlage; `null` = es gilt die aus dem Personalstamm. */
  position: StaerkePosition | null;
}

/** Eine Material-Position einer Vorlage; `fahrzeug: null` = an der Einheit. */
export interface MaterialVerweis extends VorlagenVerweis {
  menge: number;
  fahrzeug: VorlagenFahrzeug | null;
}

function kopf(v: EinheitVorlage): VorlagenVerweis {
  return { vorlageId: v.id, name: v.name, aktiv: v.aktiv };
}

function fahrzeugDer(v: EinheitVorlage, id: number | null | undefined): VorlagenFahrzeug | null {
  if (id == null) return null;
  const f = v.fahrzeuge.find((x) => x.fahrzeug_id === id);
  return f ? { id, funkrufname: f.funkrufname } : null;
}

export function vorlagenMitFahrzeug(
  vorlagen: readonly EinheitVorlage[],
  fahrzeugId: number,
): VorlagenVerweis[] {
  return vorlagen.filter((v) => v.fahrzeuge.some((f) => f.fahrzeug_id === fahrzeugId)).map(kopf);
}

export function vorlagenMitPerson(
  vorlagen: readonly EinheitVorlage[],
  personalId: number,
): PersonVerweis[] {
  return vorlagen.flatMap((v) =>
    v.personal
      .filter((p) => p.personal_id === personalId)
      .map((p) => ({
        ...kopf(v),
        fahrzeug: fahrzeugDer(v, p.fahrzeug_id),
        position: p.staerke_position ?? null,
      })),
  );
}

/** Alle Material-Positionen nach Material-ID; einmal gebaut für die ganze Materialliste. */
export function vorlagenJeMaterial(
  vorlagen: readonly EinheitVorlage[],
): Map<number, MaterialVerweis[]> {
  const je = new Map<number, MaterialVerweis[]>();
  for (const v of vorlagen) {
    for (const m of v.material) {
      const liste = je.get(m.material_id) ?? [];
      liste.push({ ...kopf(v), menge: m.menge, fahrzeug: fahrzeugDer(v, m.fahrzeug_id) });
      je.set(m.material_id, liste);
    }
  }
  return je;
}
