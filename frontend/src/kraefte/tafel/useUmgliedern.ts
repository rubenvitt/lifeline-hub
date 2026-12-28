import { useQueryClient, type QueryClient, type QueryKey } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fehlerText, istKonflikt } from '../../api/client';
import { listeEinheiten, nimmEinheitEntlassungZurueck, patcheEinheit } from '../../api/einheiten';
import { listeEinsatzPersonal, platzierePerson } from '../../api/einsatzPersonal';
import { einsatzKeys } from '../../api/queryKeys';
import type { Einheit, EinsatzPersonal } from '../../api/types';
import { OFFEN_LASSEN } from '../../components/InlineAngabe';
import {
  useFeldKonflikt,
  VERWORFEN,
  type FeldKonfliktAuftrag,
  type FremderWert,
  type KonfliktFrage,
} from '../../components/useFeldKonflikt';
import { ALS_GELADEN, type DatenWeg } from '../datenWeg';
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
  /** Nichts mehr zurückzunehmen (Rückgängig mit Auslassungen gelaufen): ohne Knopf. */
  endgueltig?: boolean;
}

/** Was die Quittung zurücknimmt: ein Umgliederungsschritt oder das Entlassen einer Einheit (E1). */
type Vorgang =
  { art: 'schritt'; schritt: Schritt } | { art: 'entlassung'; eid: number; name: string };

interface Stand extends Quittung {
  vorgang: Vorgang;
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
  /** Quittung nach dem Entlassen einer Einheit (E1); Rückgängig ruft `…/stand-down/undo`. */
  zeigeEntlassung: (eid: number, name: string) => void;
  quittung: Quittung | null;
  rueckgaengig: () => void;
  schliesse: () => void;
  laeuft: boolean;
  /** Zählt angewandte eigene Schritte; die Tafel ordnet danach neu (Schleuse). */
  version: number;
}

/** `verfallen`: Ein anderer war schneller, und der Schritt wurde nicht gegen ihn gesetzt. */
type Ergebnis = 'gespeichert' | 'verfallen';

/**
 * Der eine Schreibweg eines Umgliederungsschritts, ohne Quittung: Die Anzeige zieht sofort nach, der
 * Server bekommt den Stand beim Auslösen als `erwartet`, und was nicht gespeichert wurde, steht wieder
 * wie zuvor. Darauf bauen {@link useUmgliedern} und die neue Kräfteseite.
 */
export function useUmgliederSchritt(
  einsatzId: number,
  namen: Namen,
  /** Fragt bei einem 409 statt des Fensters (`useFeldKonflikt`). */
  frage?: (fremd: FremderWert, s: Schritt) => ReturnType<KonfliktFrage>,
  /** Was der Schritt am Stand der Liste ändert; dieselbe Konstante bei jedem Bild. */
  datenWeg: DatenWeg = ALS_GELADEN,
) {
  const qc = useQueryClient();
  const konflikt = useFeldKonflikt();
  const [version, setVersion] = useState(0);
  const namenRef = useRef(namen);
  namenRef.current = namen;
  const frageRef = useRef(frage);
  frageRef.current = frage;

  const invalidiere = useCallback(
    () =>
      Promise.all(
        [
          einsatzKeys.einheiten(einsatzId),
          einsatzKeys.personal(einsatzId),
          einsatzKeys.fahrzeuge(einsatzId),
          einsatzKeys.material(einsatzId),
          einsatzKeys.etb(einsatzId),
        ].map((key) => qc.invalidateQueries({ queryKey: key })),
      ),
    [qc, einsatzId],
  );

  /**
   * Entlassen und seine Rücknahme sind eigene Handlungen ohne optimistische Anzeige: erst wenn die
   * Listen neu da sind, ordnet die Tafel neu, statt die Karten hinter das Sammelbanner zu stellen.
   */
  const ordneNachLaden = useCallback(() => {
    void invalidiere().then(() => setVersion((v) => v + 1));
  }, [invalidiere]);

  /**
   * Setzt die Anzeige auf den Schritt; die Rückgabe stellt den Stand davor wieder her, außer der
   * Server hat die Zeile inzwischen frisch genannt (`isFrisch`): Dann gilt sie.
   */
  const wendeAn = useCallback(
    (s: Schritt): ((isFrisch: boolean) => void) => {
      const key =
        s.art === 'person' ? einsatzKeys.personal(einsatzId) : einsatzKeys.einheiten(einsatzId);
      void datenWeg.cancel(qc, key);
      const id = s.art === 'person' ? s.epId : s.eid;
      const vorher = qc.getQueryData<{ id: number }[]>(key)?.find((z) => z.id === id);
      if (s.art === 'person') {
        datenWeg.update<EinsatzPersonal[]>(qc, key, (alt) => wendePersonAn(alt, s));
      } else {
        datenWeg.update<Einheit[]>(qc, key, (alt) => wendeEinheitAn(alt, s, namenRef.current));
      }
      setVersion((v) => v + 1);
      return (isFrisch) => {
        // Nur die eigene Zeile: Inzwischen kann ein zweiter Schritt an einer anderen stehen.
        if (vorher && !isFrisch) replaceZeile(qc, datenWeg, key, vorher);
        setVersion((v) => v + 1);
      };
    },
    [qc, einsatzId, datenWeg],
  );

  const sende = useCallback(
    (s: Schritt, erwartet: boolean): Promise<unknown> => {
      if (s.art === 'person') {
        return platzierePerson(einsatzId, s.epId, s.nach, erwartet ? s.von : undefined);
      }
      const feld = feldVon(s);
      return patcheEinheit(
        einsatzId,
        s.eid,
        { [feld]: s.nach },
        erwartet ? { [feld]: s.von } : undefined,
      );
    },
    [einsatzId],
  );

  /** So viele Schritte sind unterwegs. */
  const laufende = useRef(0);
  /** Setzt `s` sofort in die Anzeige und nimmt ihn zurück, wenn `save` ihn nicht speichert. */
  const runMit = useCallback(
    async (s: Schritt, save: (onFrisch: () => void) => Promise<Ergebnis>): Promise<Ergebnis> => {
      const zurueck = wendeAn(s);
      let isFrisch = false;
      laufende.current += 1;
      try {
        const ergebnis = await save(() => (isFrisch = true));
        if (ergebnis === 'verfallen') zurueck(isFrisch);
        return ergebnis;
      } catch (e) {
        zurueck(isFrisch);
        throw e;
      } finally {
        laufende.current -= 1;
        // Erst nach dem letzten: Ein Abruf davor nähme dessen Schritt wieder aus der Anzeige.
        if (laufende.current === 0) void invalidiere();
      }
    },
    [wendeAn, invalidiere],
  );

  /** Speichert mit Feld-CAS; ein Konflikt fragt. Lehnt mit dem Fehler der Anfrage ab. */
  const run = useCallback(
    (s: Schritt) =>
      runMit(s, async (onFrisch) => {
        const eigene = frageRef.current;
        const r = await konflikt({
          ...auftrag(
            s,
            einsatzId,
            { qc, datenWeg },
            namenRef.current,
            sende,
            onFrisch,
            eigene !== undefined,
          ),
          frage: eigene && ((fremd) => eigene(fremd, s)),
        });
        return r === VERWORFEN || r === OFFEN_LASSEN ? 'verfallen' : 'gespeichert';
      }),
    [runMit, konflikt, einsatzId, qc, sende, datenWeg],
  );

  /** Nimmt den gespeicherten Schritt zurück. Ein Konflikt fragt nicht, er lehnt ab. */
  const runZurueck = useCallback(
    (s: Schritt) => {
      const g = gegenschritt(s);
      return runMit(g, async () => {
        await sende(g, true);
        return 'gespeichert';
      });
    },
    [runMit, sende],
  );

  return { run, runZurueck, invalidiere, ordneNachLaden, version };
}

export function useUmgliedern(einsatzId: number, namen: Namen): UmgliedernApi {
  const { run, runZurueck, invalidiere, ordneNachLaden, version } = useUmgliederSchritt(
    einsatzId,
    namen,
  );
  const [stand, setStand] = useState<Stand | null>(null);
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

  const fuehreAus = useCallback(
    (s: Schritt) => {
      if (!istWirksam(s)) return;
      const mein = ++lauf.current;
      stoppeUhr();
      const text = quittungText(s, namenRef.current);
      setStand({
        vorgang: { art: 'schritt', schritt: s },
        text,
        fehler: null,
        laeuft: true,
        richtung: 'vor',
      });
      run(s).then(
        (ergebnis) => {
          if (mein !== lauf.current) return;
          if (ergebnis === 'verfallen') {
            setStand(null);
            return;
          }
          setStand({
            vorgang: { art: 'schritt', schritt: s },
            text,
            fehler: null,
            laeuft: false,
            richtung: 'vor',
          });
          uhr.current = setTimeout(() => {
            if (mein === lauf.current) setStand(null);
          }, QUITTUNG_MS);
        },
        (e: unknown) => {
          if (mein !== lauf.current) return;
          setStand({
            vorgang: { art: 'schritt', schritt: s },
            text,
            fehler: fehlerText(e),
            laeuft: false,
            richtung: 'vor',
          });
        },
      );
    },
    [stoppeUhr, run],
  );

  const zeigeEntlassung = useCallback(
    (eid: number, name: string) => {
      const mein = ++lauf.current;
      stoppeUhr();
      ordneNachLaden();
      setStand({
        vorgang: { art: 'entlassung', eid, name },
        text: `${name} entlassen`,
        fehler: null,
        laeuft: false,
        richtung: 'vor',
      });
      uhr.current = setTimeout(() => {
        if (mein === lauf.current) setStand(null);
      }, QUITTUNG_MS);
    },
    [stoppeUhr, ordneNachLaden],
  );

  const nimmEntlassungZurueck = useCallback(
    (alt: Stand, eid: number, name: string) => {
      const mein = ++lauf.current;
      stoppeUhr();
      setStand({ ...alt, laeuft: true, fehler: null, richtung: 'zurueck' });
      nimmEinheitEntlassungZurueck(einsatzId, eid).then(
        ({ ausgelassen }) => {
          ordneNachLaden();
          if (mein !== lauf.current) return;
          if (ausgelassen.length === 0) {
            setStand(null);
            return;
          }
          const ohne = ausgelassen.map((a) => `${a.bezeichnung} (${a.grund})`).join(', ');
          setStand({
            ...alt,
            text: `${name} wieder im Einsatz, ohne ${ohne}`,
            laeuft: false,
            fehler: null,
            richtung: 'zurueck',
            endgueltig: true,
          });
        },
        (e: unknown) => {
          void invalidiere();
          if (mein !== lauf.current) return;
          setStand({ ...alt, laeuft: false, fehler: fehlerText(e), richtung: 'zurueck' });
        },
      );
    },
    [einsatzId, stoppeUhr, invalidiere, ordneNachLaden],
  );

  const rueckgaengig = useCallback(() => {
    if (!stand || stand.laeuft || stand.endgueltig) return;
    if (stand.fehler != null && stand.richtung === 'vor') return;
    if (stand.vorgang.art === 'entlassung') {
      nimmEntlassungZurueck(stand, stand.vorgang.eid, stand.vorgang.name);
      return;
    }
    const mein = ++lauf.current;
    stoppeUhr();
    const alt = stand;
    const { schritt } = stand.vorgang;
    setStand({ ...alt, laeuft: true, fehler: null, richtung: 'zurueck' });
    runZurueck(schritt).then(
      () => {
        if (mein === lauf.current) setStand(null);
      },
      (e: unknown) => {
        if (mein !== lauf.current) return;
        setStand({
          ...alt,
          laeuft: false,
          fehler: istKonflikt(e) ? RUECKGAENGIG_VERALTET : fehlerText(e),
          richtung: 'zurueck',
        });
      },
    );
  }, [stand, stoppeUhr, runZurueck, nimmEntlassungZurueck]);

  const schliesse = useCallback(() => {
    lauf.current += 1;
    stoppeUhr();
    setStand(null);
  }, [stoppeUhr]);

  const quittung = useMemo<Quittung | null>(
    () =>
      stand
        ? {
            text: stand.text,
            fehler: stand.fehler,
            laeuft: stand.laeuft,
            richtung: stand.richtung,
            ...(stand.endgueltig ? { endgueltig: true } : {}),
          }
        : null,
    [stand],
  );
  return useMemo(
    () => ({
      fuehreAus,
      zeigeEntlassung,
      quittung,
      rueckgaengig,
      schliesse,
      laeuft: quittung?.laeuft ?? false,
      version,
    }),
    [fuehreAus, zeigeEntlassung, quittung, rueckgaengig, schliesse, version],
  );
}

/** Trägt eine Zeile in die Liste ein; die übrigen bleiben, wie sie dastehen. */
const replaceZeile = <T extends { id: number }>(
  qc: QueryClient,
  datenWeg: DatenWeg,
  key: QueryKey,
  zeile: T,
) => datenWeg.update<T[]>(qc, key, (alt) => alt.map((z) => (z.id === zeile.id ? zeile : z)));

const feldVon = (s: Schritt) => (s.art === 'abschnitt' ? 'abschnitt_id' : 'ueber_einheit_id');

function auftrag(
  s: Schritt,
  einsatzId: number,
  { qc, datenWeg }: { qc: QueryClient; datenWeg: DatenWeg },
  namen: Namen,
  sende: (s: Schritt, erwartet: boolean) => Promise<unknown>,
  /** Die eigene Zeile steht so da, wie der Server sie jetzt führt. */
  onFrisch: () => void,
  /** Wer und wann. Das Fenster der alten Seiten nennt es nicht. */
  mitVermerk: boolean,
): FeldKonfliktAuftrag<unknown, unknown> {
  const speichern = async (erwartet: unknown) => {
    await sende(s, erwartet !== undefined);
  };
  // Am Query-Cache vorbei, und nur die eigene Zeile: Ein zweiter Schritt bricht jeden laufenden Abruf
  // der Liste ab, und die ganze Liste nähme ihn wieder aus der Anzeige.
  const ladeZeile = async <T extends { id: number }>(
    key: QueryKey,
    liste: Promise<T[]>,
    id: number,
  ) => {
    const frisch = (await liste).find((z) => z.id === id);
    if (frisch) {
      replaceZeile(qc, datenWeg, key, frisch);
      onFrisch();
    }
    return frisch;
  };
  if (s.art === 'person') {
    const a: FeldKonfliktAuftrag<Platzierung, EinsatzPersonal | undefined> = {
      etikett: `Platz von „${s.name}“`,
      erwartet: s.von,
      speichern,
      ladeFrisch: () =>
        ladeZeile(einsatzKeys.personal(einsatzId), listeEinsatzPersonal(einsatzId), s.epId),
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
    ladeFrisch: () => ladeZeile(einsatzKeys.einheiten(einsatzId), listeEinheiten(einsatzId), s.eid),
    aktuell: (x) =>
      x && {
        wert: (abschnitt ? x.abschnitt_id : x.ueber_einheit_id) ?? null,
        vermerk: mitVermerk ? x.vermerke?.[feldVon(s)] : undefined,
      },
    text: (w) => (w == null ? '' : abschnitt ? namen.abschnitt(w) : namen.einheit(w)),
  };
  return e as FeldKonfliktAuftrag<unknown, unknown>;
}
