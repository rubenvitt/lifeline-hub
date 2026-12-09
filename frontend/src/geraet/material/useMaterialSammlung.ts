/**
 * Zeitgeber, Abschlussereignisse und Senden der Zählung an einem Posten (LLH-2536), nach dem
 * Muster von `verpflegung/useAusgabeSammlung.ts` (LLH-1032, design.md D2/D5):
 *
 * - **senden oder vormerken** (`erfasseMaterialbewegungOfflineFaehig`): nach Ruhe, nach der
 *   Höchstdauer, über „Buchen“ und beim Wechsel zwischen „Entnehmen“ und „Zurücklegen“ (die Seite
 *   steht noch, die Rückmeldung hat ihren Ort). Die `client_id` setzt die Funktion beim Abschluss.
 * - **sofort vormerken, ohne Sendeversuch und ohne Hinweis** (`merkeMaterialbewegungVor`): beim
 *   Verlassen der Zählseite oder Wechsel des Postens (Unmount), bei `visibilitychange=hidden` und
 *   `pagehide`. Dort gibt es keinen Ort mehr für Erfolg oder Ablehnung (Regel LFH-1077); die
 *   Warteschlange sendet und legt Ablehnungen in den Wiederherstellungsbereich.
 *
 * Ein gesendetes, noch unbeantwortetes Bündel zählt weiter in `menge`, bis die Antwort den Posten
 * in den Cache geschrieben hat; sonst sänke die Zahl für die Dauer einer Anfrage. Bewusst keine
 * TanStack-Mutation (wie die Verpflegung): jede Zählung ist ein eigener, unabhängiger Aufruf.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { einsatzKeys } from '../../api/queryKeys';
import type { EinsatzMaterial, MaterialMovementKind } from '../../api/types';
import type { VormerkGrund } from '../../offline/fehler';
import {
  erfasseMaterialbewegungOfflineFaehig,
  merkeMaterialbewegungVor,
} from '../../offline/schreiben';
import { MaterialSammlung } from './materialSammlung';

interface PostenZiel {
  id: number;
  bezeichnung: string;
}

/** Eine abgeschlossene Zählung: genau eine Bewegung. */
export interface Zaehlbuendel {
  art: MaterialMovementKind;
  menge: number;
}

export interface MaterialSammlungOptionen {
  benutzerId: number | undefined;
  einsatzId: number;
  /** Der gezählte Posten; `null`, solange er nicht geladen ist. */
  posten: PostenZiel | null;
  /** Gewählte Art: ein Wechsel bucht die offene Zählung mit der alten Art. */
  art: MaterialMovementKind;
  /**
   * Wie viel der Posten für diese Art noch hergibt, abzüglich des Vorgemerkten (`zaehlPlatz`).
   * Was gerade unterwegs ist, zieht der Hook selbst ab.
   */
  platz: number;
  /** Mit Netz gebucht; nur, solange die Zählseite dieses Postens steht. */
  onGebucht?: (b: Zaehlbuendel) => void;
  /** Ohne Netz an Ort und Stelle vorgemerkt; nur, solange die Zählseite steht. */
  onVorgemerkt?: (b: Zaehlbuendel, grund: VormerkGrund) => void;
  /** Am Spiegel als Antrag angenommen (LLH-1492); nur, solange die Zählseite steht. */
  onBeantragt?: (b: Zaehlbuendel) => void;
}

/** Fachlich abgelehnte Zählung (409, 404, 403): gebucht ist nichts. */
export interface Zaehlablehnung {
  fehler: unknown;
  buendel: Zaehlbuendel;
}

export interface MaterialSammlungStand {
  /** Offene Zählung samt gesendeten, unbeantworteten Bündeln derselben Art. */
  menge: number;
  /** Eine Zählung ist offen: „−1“ und „Buchen“ sind möglich. */
  offen: boolean;
  /** Zeitpunkt (ms, `Date.now()`), zu dem die offene Zählung von selbst bucht; sonst `null`. */
  faellig: number | null;
  /** Wie viel „+1“, „+5“, „+10“ und „Menge …“ noch annehmen. */
  frei: number;
  ablehnung: Zaehlablehnung | null;
  tippe: (n: number) => void;
  nimmZurueck: () => void;
  buchen: () => void;
}

interface Unterwegs {
  schluessel: number;
  postenId: number;
  buendel: Zaehlbuendel;
}

export function useMaterialSammlung({
  benutzerId,
  einsatzId,
  posten,
  art,
  platz,
  onGebucht,
  onVorgemerkt,
  onBeantragt,
}: MaterialSammlungOptionen): MaterialSammlungStand {
  const qc = useQueryClient();
  const sammlung = useRef(new MaterialSammlung()).current;
  const [, setTakt] = useState(0);
  const neuZeichnen = useCallback(() => setTakt((n) => n + 1), []);
  const [unterwegs, setUnterwegs] = useState<Unterwegs[]>([]);
  const [ablehnung, setAblehnung] = useState<Zaehlablehnung | null>(null);
  const zaehler = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Die Art der offenen Zählung: gesetzt beim ersten Tipp, nicht bei einem Wechsel. */
  const offeneArt = useRef<MaterialMovementKind>(art);
  const montiert = useRef(true);

  const aktuell = useRef({ benutzerId, einsatzId, posten, onGebucht, onVorgemerkt, onBeantragt });
  aktuell.current = { benutzerId, einsatzId, posten, onGebucht, onVorgemerkt, onBeantragt };

  const stoppeZeitgeber = useCallback(() => {
    if (timer.current != null) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  /** Gibt die Zählung heraus (einmalig) und schickt sie auf den gewählten Weg. */
  const abschliessen = useCallback(
    (weg: 'senden' | 'vormerken', ziel: PostenZiel | null) => {
      stoppeZeitgeber();
      const menge = sammlung.abschluss();
      if (menge == null) return;
      const buendel: Zaehlbuendel = { art: offeneArt.current, menge };
      neuZeichnen();
      const { benutzerId: bid, einsatzId: eid } = aktuell.current;
      if (bid == null || ziel == null) return;
      const eingabe = { kind: buendel.art, quantity: buendel.menge };
      if (weg === 'vormerken') {
        // Ohne Hinweis: die Seite ist weg oder verborgen. Ein Fehler des lokalen Speichers hat
        // keinen Ort; die Zählung ist dann verloren wie bei einem Absturz.
        void merkeMaterialbewegungVor(bid, eid, ziel, eingabe).catch(() => {});
        return;
      }
      setAblehnung(null);
      const schluessel = ++zaehler.current;
      setUnterwegs((u) => [...u, { schluessel, postenId: ziel.id, buendel }]);
      const entferne = () => setUnterwegs((u) => u.filter((x) => x.schluessel !== schluessel));
      // Rückmeldung nur am Ort der Handlung: derselbe Posten, Seite noch da (LFH-1077).
      const amOrt = () => montiert.current && aktuell.current.posten?.id === ziel.id;
      erfasseMaterialbewegungOfflineFaehig(bid, eid, ziel, eingabe).then(
        (ergebnis) => {
          if (ergebnis.zustand === 'vorgemerkt') {
            entferne();
            if (amOrt()) aktuell.current.onVorgemerkt?.(buendel, ergebnis.grund);
            return;
          }
          if (ergebnis.zustand === 'beantragt') {
            entferne();
            if (amOrt()) aktuell.current.onBeantragt?.(buendel);
            return;
          }
          if (amOrt()) aktuell.current.onGebucht?.(buendel);
          // Erst der bestätigte Posten in den Cache, dann das Bündel aus der Zählung: beides im
          // selben Takt, ohne Zwischenstand mit falschem Rest (wie der Sync).
          const neu = ergebnis.daten.material;
          qc.setQueryData<EinsatzMaterial[]>(einsatzKeys.material(eid), (alt) =>
            alt?.map((em) => (em.id === neu.id ? neu : em)),
          );
          entferne();
          void qc.invalidateQueries({ queryKey: einsatzKeys.material(eid) });
          void qc.invalidateQueries({ queryKey: einsatzKeys.materialBewegungen(eid, ziel.id) });
        },
        (fehler: unknown) => {
          entferne();
          if (amOrt()) setAblehnung({ fehler, buendel });
          // Abgelehnt heißt meist: der Stand ist inzwischen ein anderer.
          void qc.invalidateQueries({ queryKey: einsatzKeys.material(eid) });
        },
      );
    },
    [neuZeichnen, qc, sammlung, stoppeZeitgeber],
  );

  /** Stellt den Zeitgeber auf Ruhe bzw. Höchstdauer, oder schließt sofort ab. */
  const planeAbschluss = useCallback(() => {
    stoppeZeitgeber();
    const jetzt = Date.now();
    if (sammlung.mussAbschliessen(jetzt)) {
      abschliessen('senden', aktuell.current.posten);
      return;
    }
    const faellig = sammlung.naechsterAbschluss();
    if (faellig == null) return;
    timer.current = setTimeout(planeAbschluss, Math.max(0, faellig - jetzt));
  }, [abschliessen, sammlung, stoppeZeitgeber]);

  // Unterwegs zählt nur, was zu diesem Posten und dieser Art gehört.
  const postenId = posten?.id ?? null;
  const unterwegsMenge = unterwegs
    .filter((u) => u.postenId === postenId && u.buendel.art === art)
    .reduce((n, u) => n + u.buendel.menge, 0);
  const grenze = Math.max(0, platz - unterwegsMenge);

  const tippe = useCallback(
    (n: number) => {
      if (aktuell.current.posten == null) return;
      const warLeer = sammlung.istLeer;
      if (!sammlung.tippe(n, Date.now(), grenze)) return;
      if (warLeer) offeneArt.current = art;
      neuZeichnen();
      planeAbschluss();
    },
    [art, grenze, neuZeichnen, planeAbschluss, sammlung],
  );

  const nimmZurueck = useCallback(() => {
    sammlung.nimmZurueck();
    neuZeichnen();
    if (sammlung.istLeer) stoppeZeitgeber();
  }, [neuZeichnen, sammlung, stoppeZeitgeber]);

  const buchen = useCallback(() => abschliessen('senden', aktuell.current.posten), [abschliessen]);

  // Wechsel des Postens und Unmount: der alte Posten bekommt seine Zählung vorgemerkt.
  useEffect(() => {
    montiert.current = true;
    const ziel = aktuell.current.posten;
    return () => {
      montiert.current = false;
      if (postenId != null && ziel != null) abschliessen('vormerken', ziel);
      setAblehnung(null);
    };
  }, [postenId, abschliessen]);

  // Ein Wechsel der Art bucht die offene Zählung mit der alten Art.
  const vorigeArt = useRef(art);
  useEffect(() => {
    if (vorigeArt.current === art) return;
    vorigeArt.current = art;
    abschliessen('senden', aktuell.current.posten);
  }, [art, abschliessen]);

  // Verbergen und Beenden der Seite: sofort vormerken (ein `fetch` aus einer verborgenen Seite
  // friert der Browser oft vor der Antwort ein).
  useEffect(() => {
    const beiSicht = () => {
      if (document.visibilityState === 'hidden') abschliessen('vormerken', aktuell.current.posten);
    };
    const beiPagehide = () => abschliessen('vormerken', aktuell.current.posten);
    document.addEventListener('visibilitychange', beiSicht);
    window.addEventListener('pagehide', beiPagehide);
    return () => {
      document.removeEventListener('visibilitychange', beiSicht);
      window.removeEventListener('pagehide', beiPagehide);
    };
  }, [abschliessen]);

  useEffect(() => stoppeZeitgeber, [stoppeZeitgeber]);

  const offenDieserArt = !sammlung.istLeer && offeneArt.current === art;
  return {
    menge: (offenDieserArt ? sammlung.menge : 0) + unterwegsMenge,
    offen: !sammlung.istLeer,
    faellig: sammlung.naechsterAbschluss(),
    frei: Math.max(0, grenze - sammlung.menge),
    ablehnung,
    tippe,
    nimmZurueck,
    buchen,
  };
}
