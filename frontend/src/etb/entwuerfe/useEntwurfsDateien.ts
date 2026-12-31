import { createContext, useContext, useMemo, useRef, useState } from 'react';
import { getHochgeladene, type AnhangDatei } from '../anhaenge';
import { findVermisste, type EntwurfZustand, type EtbEntwurf } from './entwurfModell';

/** Die Dateien eines Entwurfs, und die Namen derer, die ihm seit einem Neuladen fehlen. */
export interface DateiStand {
  dateien: AnhangDatei[];
  fehlen: string[];
}

/** Ein Entwurf mit dem, was er sich von seinen Dateien gemerkt hat. */
type MitDateien = Pick<EtbEntwurf, 'id' | 'datei_namen' | 'hochgeladen'>;

/** Gewählte Anhänge je Entwurfs-id, nur im Speicher (LFH-117, design.md D9). */
export interface EntwurfsDateien {
  /** Hat dieser Tab an ihnen noch nichts geändert, gilt, was der Entwurf sich gemerkt hat. */
  getStand: (e: MitDateien) => DateiStand;
  /**
   * Der einzige Schreibweg. `change` sieht den neuesten Stand, auch wenn der Aufrufer von einem älteren
   * Rendern stammt (eine Dateiwahl, eine Antwort des Servers). Den gelieferten Stand merkt der Aufrufer
   * dem Entwurf an ({@link toZustand}), sonst weiß er nach dem Neuladen nicht, was ihm fehlt.
   */
  change: (e: MitDateien, change: (bisher: DateiStand) => DateiStand) => DateiStand;
  verwerfen: (id: string) => void;
  /** Hängt die Dateien eines Entwurfs an seine neue id (neue client_id nach 409). */
  umhaengen: (alt: string, neu: string) => void;
}

const namen = (dateien: readonly AnhangDatei[]) => dateien.map((d) => d.name);

/** Eine neue Auswahl: Was sie an Namen dazubringt, fehlt nicht mehr; was sie weglässt, auch nicht. */
export const replaceDateien = (bisher: DateiStand, dateien: AnhangDatei[]): DateiStand => ({
  dateien,
  fehlen: findVermisste(bisher.fehlen, findVermisste(namen(dateien), namen(bisher.dateien))),
});

/** Was von den Dateien noch da ist, nachdem der Server ihre Nummern nicht mehr nimmt. */
export const dropDateien = (bisher: DateiStand, geblieben: AnhangDatei[]): DateiStand => ({
  dateien: geblieben,
  fehlen: [...bisher.fehlen, ...findVermisste(namen(bisher.dateien), namen(geblieben))],
});

/** So steht es am gespeicherten Entwurf. */
export const toZustand = ({
  dateien,
  fehlen,
}: DateiStand): Required<Pick<EntwurfZustand, 'datei_namen' | 'hochgeladen'>> => ({
  datei_namen: [...namen(dateien), ...fehlen],
  hochgeladen: getHochgeladene(dateien),
});

/** Stabil: ein frisches `[]` je Rendern wäre für die Schnellerfassung jedes Mal neu. */
const KEINE_DATEIEN: AnhangDatei[] = [];

function readStand(alle: Readonly<Record<string, DateiStand>>, e: MitDateien): DateiStand {
  const dateien = e.hochgeladen ?? KEINE_DATEIEN;
  return alle[e.id] ?? { dateien, fehlen: findVermisste(e.datei_namen, namen(dateien)) };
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
 * (IndexedDB) ist JSON, und eine Datei überlebt einen Reload ohnehin nicht als `File`. Am Entwurf
 * stehen ihre Namen und, sobald sie oben sind, ihre Nummern.
 */
export function useEigeneEntwurfsDateien(): EntwurfsDateien {
  const [alle, setAlle] = useState<Readonly<Record<string, DateiStand>>>({});
  /** Gilt schon vor dem nächsten Rendern. */
  const jetzt = useRef(alle);
  const schreiben = useMemo(() => {
    const set = (neu: Readonly<Record<string, DateiStand>>) => {
      jetzt.current = neu;
      setAlle(neu);
    };
    const without = (id: string) =>
      Object.fromEntries(Object.entries(jetzt.current).filter(([andere]) => andere !== id));
    return {
      change: (e: MitDateien, change: (bisher: DateiStand) => DateiStand) => {
        const stand = change(readStand(jetzt.current, e));
        set({ ...jetzt.current, [e.id]: stand });
        return stand;
      },
      verwerfen: (id: string) => {
        if (id in jetzt.current) set(without(id));
      },
      umhaengen: (alt: string, neu: string) => {
        if (alt in jetzt.current) set({ ...without(alt), [neu]: jetzt.current[alt] });
      },
    };
  }, []);
  return useMemo(
    () => ({ ...schreiben, getStand: (e: MitDateien) => readStand(alle, e) }),
    [alle, schreiben],
  );
}
