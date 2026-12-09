import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fehlerText, istKonflikt } from '../../api/client';
import { patcheEinheit, listeEinheiten } from '../../api/einheiten';
import { listeEinsatzPersonal, platzierePerson } from '../../api/einsatzPersonal';
import { einsatzKeys } from '../../api/queryKeys';
import type { Einheit, EinsatzPersonal } from '../../api/types';
import { OFFEN_LASSEN } from '../../components/InlineAngabe';
import {
  useFeldKonflikt,
  VERWORFEN,
  type FeldKonfliktAuftrag,
} from '../../components/useFeldKonflikt';
import {
  gegenschritt,
  istWirksam,
  platzText,
  quittungText,
  wendeEinheitAn,
  wendePersonAn,
  type Namen,
  type Platzierung,
  type Schritt,
} from './umgliedernKern';

/** Wie lange die Quittung samt Rückgängig stehen bleibt (Entwurf LLH-2541: bis 10 min). */
export const QUITTUNG_MS = 10 * 60_000;

/** Grund in der Zeile, wenn ein anderer Arbeitsplatz inzwischen geändert hat. */
export const RUECKGAENGIG_VERALTET = 'Zwischenzeitlich geändert';

export interface Quittung {
  text: string;
  /** Grund, wenn der Schritt oder sein Rückgängig nicht gespeichert wurde. */
  fehler: string | null;
  laeuft: boolean;
  /** `zurueck`: der Fehler gehört zum Rückgängig, der Schritt selbst steht. */
  richtung: 'vor' | 'zurueck';
}

interface Stand extends Quittung {
  schritt: Schritt;
}

/**
 * Umgliedern auf der Tafel mit stehender Quittung (LLH-2541): Ziehen und Menü rufen
 * {@link UmgliedernApi.fuehreAus}; die Anzeige zieht sofort nach (optimistisch), der Server
 * bekommt den Stand beim Auslösen als `erwartet`. Ein 409 fragt über `useFeldKonflikt`. Die
 * Quittung steht bis zum nächsten Schritt oder {@link QUITTUNG_MS}; Rückgängig schickt den
 * Gegenschritt mit dem gesetzten Stand als `erwartet`, ein Konflikt steht dann als Grund in der
 * Zeile statt eines Dialogs.
 */
export interface UmgliedernApi {
  fuehreAus: (s: Schritt) => void;
  quittung: Quittung | null;
  rueckgaengig: () => void;
  schliesse: () => void;
  laeuft: boolean;
  /** Zählt angewandte eigene Schritte; die Tafel ordnet danach neu (Schleuse). */
  version: number;
}

type Ergebnis = 'gespeichert' | 'verfallen';

export function useUmgliedern(einsatzId: number, namen: Namen): UmgliedernApi {
  const qc = useQueryClient();
  const konflikt = useFeldKonflikt();
  const [stand, setStand] = useState<Stand | null>(null);
  const [version, setVersion] = useState(0);
  const lauf = useRef(0);
  const uhr = useRef<ReturnType<typeof setTimeout> | null>(null);
  const namenRef = useRef(namen);
  namenRef.current = namen;

  const stoppeUhr = useCallback(() => {
    if (uhr.current != null) clearTimeout(uhr.current);
    uhr.current = null;
  }, []);

  // Ein Einsatzwechsel nimmt die Quittung mit; späte Antworten zählen nicht mehr.
  useEffect(() => {
    lauf.current += 1;
    setStand(null);
    stoppeUhr();
  }, [einsatzId, stoppeUhr]);
  useEffect(() => stoppeUhr, [stoppeUhr]);

  const invalidiere = useCallback(() => {
    for (const key of [
      einsatzKeys.einheiten(einsatzId),
      einsatzKeys.personal(einsatzId),
      einsatzKeys.fahrzeuge(einsatzId),
      einsatzKeys.etb(einsatzId),
    ]) {
      void qc.invalidateQueries({ queryKey: key });
    }
  }, [qc, einsatzId]);

  /** Setzt die Anzeige auf den Schritt; die Rückgabe stellt den Stand davor wieder her. */
  const wendeAn = useCallback(
    (s: Schritt): (() => void) => {
      const key =
        s.art === 'person' ? einsatzKeys.personal(einsatzId) : einsatzKeys.einheiten(einsatzId);
      void qc.cancelQueries({ queryKey: key });
      const vorher = qc.getQueryData(key);
      if (s.art === 'person') {
        qc.setQueryData<EinsatzPersonal[]>(key, (alt) => alt && wendePersonAn(alt, s));
      } else {
        qc.setQueryData<Einheit[]>(key, (alt) => alt && wendeEinheitAn(alt, s, namenRef.current));
      }
      setVersion((v) => v + 1);
      return () => {
        qc.setQueryData(key, vorher);
        setVersion((v) => v + 1);
      };
    },
    [qc, einsatzId],
  );

  const sende = useCallback(
    (s: Schritt, erwartet: boolean): Promise<unknown> => {
      if (s.art === 'person') {
        return platzierePerson(einsatzId, s.epId, s.nach, erwartet ? s.von : undefined);
      }
      const feld = s.art === 'abschnitt' ? 'abschnitt_id' : 'ueber_einheit_id';
      return patcheEinheit(
        einsatzId,
        s.eid,
        { [feld]: s.nach },
        erwartet ? { [feld]: s.von } : undefined,
      );
    },
    [einsatzId],
  );

  /** Speichert mit Feld-CAS; ein Konflikt fragt („Zwischenzeitlich geändert“). */
  const speichere = useCallback(
    async (s: Schritt): Promise<Ergebnis> => {
      const r = await konflikt(auftrag(s, einsatzId, qc, namenRef.current, sende));
      return r === VERWORFEN || r === OFFEN_LASSEN ? 'verfallen' : 'gespeichert';
    },
    [konflikt, einsatzId, qc, sende],
  );

  const fuehreAus = useCallback(
    (s: Schritt) => {
      if (!istWirksam(s)) return;
      const mein = ++lauf.current;
      stoppeUhr();
      const zurueck = wendeAn(s);
      const text = quittungText(s, namenRef.current);
      setStand({ schritt: s, text, fehler: null, laeuft: true, richtung: 'vor' });
      speichere(s).then(
        (ergebnis) => {
          if (ergebnis === 'verfallen') zurueck();
          invalidiere();
          if (mein !== lauf.current) return;
          if (ergebnis === 'verfallen') {
            setStand(null);
            return;
          }
          setStand({ schritt: s, text, fehler: null, laeuft: false, richtung: 'vor' });
          uhr.current = setTimeout(() => {
            if (mein === lauf.current) setStand(null);
          }, QUITTUNG_MS);
        },
        (e: unknown) => {
          zurueck();
          invalidiere();
          if (mein !== lauf.current) return;
          setStand({ schritt: s, text, fehler: fehlerText(e), laeuft: false, richtung: 'vor' });
        },
      );
    },
    [stoppeUhr, wendeAn, speichere, invalidiere],
  );

  const rueckgaengig = useCallback(() => {
    if (!stand || stand.laeuft || (stand.fehler != null && stand.richtung === 'vor')) return;
    const mein = ++lauf.current;
    stoppeUhr();
    const g = gegenschritt(stand.schritt);
    const zurueck = wendeAn(g);
    const alt = stand;
    setStand({ ...alt, laeuft: true, fehler: null, richtung: 'zurueck' });
    sende(g, true).then(
      () => {
        invalidiere();
        if (mein === lauf.current) setStand(null);
      },
      (e: unknown) => {
        zurueck();
        invalidiere();
        if (mein !== lauf.current) return;
        setStand({
          ...alt,
          laeuft: false,
          fehler: istKonflikt(e) ? RUECKGAENGIG_VERALTET : fehlerText(e),
          richtung: 'zurueck',
        });
      },
    );
  }, [stand, stoppeUhr, wendeAn, sende, invalidiere]);

  const schliesse = useCallback(() => {
    lauf.current += 1;
    stoppeUhr();
    setStand(null);
  }, [stoppeUhr]);

  const quittung = useMemo<Quittung | null>(
    () =>
      stand
        ? { text: stand.text, fehler: stand.fehler, laeuft: stand.laeuft, richtung: stand.richtung }
        : null,
    [stand],
  );
  return useMemo(
    () => ({
      fuehreAus,
      quittung,
      rueckgaengig,
      schliesse,
      laeuft: quittung?.laeuft ?? false,
      version,
    }),
    [fuehreAus, quittung, rueckgaengig, schliesse, version],
  );
}

function auftrag(
  s: Schritt,
  einsatzId: number,
  qc: ReturnType<typeof useQueryClient>,
  namen: Namen,
  sende: (s: Schritt, erwartet: boolean) => Promise<unknown>,
): FeldKonfliktAuftrag<unknown, unknown> {
  const speichern = async (erwartet: unknown) => {
    await sende(s, erwartet !== undefined);
  };
  if (s.art === 'person') {
    const a: FeldKonfliktAuftrag<Platzierung, EinsatzPersonal | undefined> = {
      etikett: `Platz von „${s.name}“`,
      erwartet: s.von,
      speichern,
      ladeFrisch: async () =>
        (
          await qc.fetchQuery({
            queryKey: einsatzKeys.personal(einsatzId),
            queryFn: () => listeEinsatzPersonal(einsatzId),
            staleTime: 0,
          })
        ).find((p) => p.id === s.epId),
      aktuell: (p) => {
        if (!p) return undefined;
        const wert = { unit_id: p.einheit_id ?? null, vehicle_id: p.fahrzeug_id ?? null };
        return { wert, anzeige: platzText(wert, namen) };
      },
      text: (w) => platzText(w, namen),
      leer: () => false,
    };
    return a as FeldKonfliktAuftrag<unknown, unknown>;
  }
  const abschnitt = s.art === 'abschnitt';
  const e: FeldKonfliktAuftrag<number | null, Einheit | undefined> = {
    etikett: abschnitt ? `Abschnitt von „${s.name}“` : `Obereinheit von „${s.name}“`,
    erwartet: s.von,
    speichern,
    ladeFrisch: async () =>
      (
        await qc.fetchQuery({
          queryKey: einsatzKeys.einheiten(einsatzId),
          queryFn: () => listeEinheiten(einsatzId),
          staleTime: 0,
        })
      ).find((x) => x.id === s.eid),
    aktuell: (x) =>
      x && {
        wert: (abschnitt ? x.abschnitt_id : x.ueber_einheit_id) ?? null,
      },
    text: (w) => (w == null ? '' : abschnitt ? namen.abschnitt(w) : namen.einheit(w)),
  };
  return e as FeldKonfliktAuftrag<unknown, unknown>;
}
