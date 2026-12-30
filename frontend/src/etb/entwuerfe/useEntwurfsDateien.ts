import { createContext, useCallback, useContext, useMemo, useState } from 'react';

/** Gewählte Anhänge je Entwurfs-id, nur im Speicher (LFH-117, design.md D9). */
export interface EntwurfsDateien {
  je: Record<string, File[]>;
  setzen: (id: string, dateien: File[]) => void;
  verwerfen: (id: string) => void;
  /** Hängt die Dateien eines Entwurfs an seine neue id (neue client_id nach 409). */
  umhaengen: (alt: string, neu: string) => void;
}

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
  const [je, setJe] = useState<Record<string, File[]>>({});
  const setzen = useCallback((id: string, dateien: File[]) => {
    setJe((alt) => ({ ...alt, [id]: dateien }));
  }, []);
  const verwerfen = useCallback((id: string) => {
    setJe((alt) => {
      if (!(id in alt)) return alt;
      const rest = { ...alt };
      delete rest[id];
      return rest;
    });
  }, []);
  const umhaengen = useCallback((alt: string, neu: string) => {
    setJe((vorher) => {
      if (!(alt in vorher)) return vorher;
      const rest = { ...vorher, [neu]: vorher[alt] };
      delete rest[alt];
      return rest;
    });
  }, []);
  return useMemo(() => ({ je, setzen, verwerfen, umhaengen }), [je, setzen, verwerfen, umhaengen]);
}
