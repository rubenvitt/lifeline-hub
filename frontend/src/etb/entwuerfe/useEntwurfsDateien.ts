import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { findVermisste } from './entwurfModell';

/** Gewählte Anhänge je Entwurfs-id, nur im Speicher (LFH-117, design.md D9). */
export interface EntwurfsDateien {
  je: Record<string, File[]>;
  /**
   * `vermisst`: Namen, die nach dem Neuladen noch fehlen. Nur die Schreibzeile gibt sie an; wählt das
   * ETB eine Datei dieses Namens, fehlt sie nicht mehr.
   */
  setzen: (id: string, dateien: File[], vermisst?: string[]) => void;
  verwerfen: (id: string) => void;
  /** Hängt die Dateien eines Entwurfs an seine neue id (neue client_id nach 409). */
  umhaengen: (alt: string, neu: string) => void;
  /** Welche Dateien ihm seit dem Neuladen fehlen; `gemerkt` sind die Namen am Entwurf. */
  findVermisste: (id: string, gemerkt: string[] | undefined) => string[];
}

interface Stand {
  dateien: File[];
  /** Fehlt es, hat in dieser Sitzung noch keine Schreibzeile an ihnen etwas geändert. */
  vermisst?: string[];
}

const namen = (dateien: File[]) => dateien.map((d) => d.name);

/**
 * Im Rahmen der Lebenslinie hält er die Dateien: Dort schreibt auch die Schreibzeile an denselben
 * Entwürfen und muss wissen, was ihnen fehlt.
 */
export const EntwurfsDateienContext = createContext<EntwurfsDateien | null>(null);

/** Die Dateien des Rahmens, ohne ihn eigene. */
export function useEntwurfsDateien(): EntwurfsDateien {
  const eigene = useEigeneEntwurfsDateien();
  return useContext(EntwurfsDateienContext) ?? eigene;
}

/**
 * Hält die gewählten Dateien je Entwurf. Ohne den Rahmen ist der Aufrufer `EtbPage`, nicht
 * `EtbEntwurfsTabs` — aus demselben Grund wie „Werte behalten": bei einer Berichtigung rendert
 * die Seite eine eigene Schnellerfassung STATT der Reiter; lägen die Dateien dort, wären sie
 * nach „Berichtigen" → „Abbrechen" still weg. NUR im Speicher: der Entwurfsspeicher
 * (IndexedDB) ist JSON, und eine Datei überlebt einen Reload ohnehin nicht als `File`.
 */
export function useEigeneEntwurfsDateien(): EntwurfsDateien {
  const [alle, setAlle] = useState<Record<string, Stand>>({});
  const setzen = useCallback((id: string, dateien: File[], vermisst?: string[]) => {
    setAlle((alt) => {
      const vorher = alt[id];
      const neue = findVermisste(namen(dateien), namen(vorher?.dateien ?? []));
      return {
        ...alt,
        [id]: {
          dateien,
          vermisst: vermisst ?? (vorher?.vermisst && findVermisste(vorher.vermisst, neue)),
        },
      };
    });
  }, []);
  const verwerfen = useCallback((id: string) => {
    setAlle((alt) => {
      if (!(id in alt)) return alt;
      const rest = { ...alt };
      delete rest[id];
      return rest;
    });
  }, []);
  const umhaengen = useCallback((alt: string, neu: string) => {
    setAlle((vorher) => {
      if (!(alt in vorher)) return vorher;
      const rest = { ...vorher, [neu]: vorher[alt] };
      delete rest[alt];
      return rest;
    });
  }, []);
  return useMemo(
    () => ({
      je: Object.fromEntries(Object.entries(alle).map(([id, { dateien }]) => [id, dateien])),
      findVermisste: (id, gemerkt) =>
        alle[id]?.vermisst ?? findVermisste(gemerkt, namen(alle[id]?.dateien ?? [])),
      setzen,
      verwerfen,
      umhaengen,
    }),
    [alle, setzen, verwerfen, umhaengen],
  );
}
