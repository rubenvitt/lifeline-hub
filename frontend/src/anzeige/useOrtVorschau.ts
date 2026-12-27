import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { LatLon } from './koordinaten';
import { ladeOrtVorschau, ladeOrtVorschauInOrg, type OrtVorschau } from '../api/ortVorschau';
import { einsatzKeys, globalKeys } from '../api/queryKeys';
import { useAuthOptional } from '../auth/AuthContext';
import { ortKeyVon, holeOrt, setzeOrt } from './ortCache';

/** Auf ~100 m runden (3 Nachkommastellen) — teilt den serverseitigen Cache-Treffer. */
function runde(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/**
 * Debounced Ort-Vorschau (Peilung + ggf. Ortsname): Abruf erst ~debounceMs nach der letzten
 * Änderung (Nominatim-ToS). Nur bei gültiger Koordinate.
 *
 * Ohne Einsatz (`einsatzId` `null`, LLH-1376) fragt sie die Ort-Vorschau der Organisation: nur
 * der Ortsname, keine Peilung, `exclude` entfällt.
 *
 * Am gekoppelten Gerät fragt sie nie (LLH-1483): seine Routenliste (`crates/lifeline-fachmodule/src/geraet/mod.rs`) kennt
 * keine Ort-Vorschau, und die Peilung zeigte auf Marker außerhalb seiner Ansicht. Die Ort-Zeile
 * bleibt dort leer, an jeder Fläche, die sie einbindet.
 *
 * `merken: false` legt den Ortsnamen nicht im Local-Store ab: für die eigene Position, die vor dem
 * Speichern nirgends bleiben soll (LLH-1567, design.md D7).
 */
export function useOrtVorschau(
  einsatzId: number | null,
  koord: LatLon | null,
  exclude?: string,
  debounceMs = 700,
  merken = true,
) {
  const [debounced, setDebounced] = useState<LatLon | null>(null);
  const amGeraet = (useAuthOptional()?.geraet ?? null) != null;

  // lat/lon als Primitive, sonst setzte die Objekt-Identität von `koord` je Render den Debounce zurück.
  const lat = koord?.lat;
  const lon = koord?.lon;
  useEffect(() => {
    if (lat == null || lon == null) {
      setDebounced(null);
      return;
    }
    const t = setTimeout(() => setDebounced({ lat, lon }), debounceMs);
    return () => clearTimeout(t);
  }, [lat, lon, debounceMs]);

  return useQuery<OrtVorschau>({
    queryKey:
      einsatzId == null
        ? globalKeys.orgOrtVorschau(
            debounced ? runde(debounced.lat) : null,
            debounced ? runde(debounced.lon) : null,
          )
        : einsatzKeys.ortVorschau(
            einsatzId,
            debounced ? runde(debounced.lat) : null,
            debounced ? runde(debounced.lon) : null,
            exclude ?? null,
          ),
    queryFn: async () => {
      const key = ortKeyVon(debounced!.lat, debounced!.lon);
      try {
        const live =
          einsatzId == null
            ? await ladeOrtVorschauInOrg(debounced!.lat, debounced!.lon)
            : await ladeOrtVorschau(einsatzId, debounced!.lat, debounced!.lon, exclude);
        if (live.ortsname) {
          // Ortsname (unveränderlich) lang persistieren. Nicht abwarten: die Vorschau steht
          // schon, und ein blockiertes Öffnen der DB hielte sie sonst fest (LFH-941).
          if (merken) void setzeOrt(key, live.ortsname);
          return live;
        }
        // Live ohne Ortsname (offline/Rate-Limit) → persistierten Ort als Fallback zeigen
        return { peilung: live.peilung, ortsname: await holeOrt(key) };
      } catch (e) {
        // Server nicht erreichbar → Peilung fehlt, aber persistierter Ort kann existieren
        const persisted = await holeOrt(key);
        if (persisted) return { peilung: null, ortsname: persisted };
        throw e;
      }
    },
    enabled: !amGeraet && (einsatzId == null || Number.isFinite(einsatzId)) && debounced != null,
    // Peilung bleibt live (Marker ändern sich); der Ortsname ist über den Local-Store ohnehin dauerhaft.
    staleTime: 30_000,
  });
}
