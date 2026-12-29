import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { neueClientId } from '../offline/clientId';
import { useArbeitsplatz } from './ArbeitsplatzProvider';
import { kartenfensterNebenan, lagekarteEinsatz } from './fensterZiele';

/**
 * Ort auf der Karte nebenan wählen (LLH-2729): Das Ortsfeld in einem Fenster bittet die Lagekarte
 * in einem anderen um einen Punkt; ein Tipp dort füllt das Feld. Ein Auftrag je Ortsfeld und je
 * Karte. Er endet mit dem Punkt, mit „Abbrechen“ auf einer der beiden Seiten, wenn das Formular
 * oder die Karte schließt oder eines der Fenster weg ist. Ein neuer Auftrag an dieselbe Karte
 * beendet den alten.
 */

interface Laufend {
  auftrag: string;
  /** Das andere Fenster: die Karte (beim Ortsfeld) oder das Ortsfeld (bei der Karte). */
  fenster: string;
}

export interface OrtWahlNebenan {
  /** Eine Karte nebenan zeigt diesen Einsatz: „Auf Karte wählen“ geht dorthin. */
  verfuegbar: boolean;
  /** Die Karte nebenan wartet auf den Tipp. */
  laeuft: boolean;
  /** `false`: keine Karte nebenan, der Aufrufer wählt wie bisher. */
  starte: () => boolean;
  abbrechen: () => void;
}

/** Seite des Ortsfelds: `onPunkt` bekommt den Punkt aus der Karte nebenan. */
export function useOrtWahlNebenan(
  einsatzId: number | null | undefined,
  onPunkt: (punkt: { lat: number; lon: number }) => void,
): OrtWahlNebenan {
  const arbeitsplatz = useArbeitsplatz();
  const [laufend, setLaufend] = useState<Laufend | null>(null);
  const ziel =
    arbeitsplatz?.verbunden && einsatzId != null
      ? kartenfensterNebenan(arbeitsplatz.andere, einsatzId)
      : null;

  // Die Karte ist weg (Fenster zu, andere Seite, verdeckt): das Wählen endet, ohne Nachricht.
  const karte = laufend ? arbeitsplatz?.andere.get(laufend.fenster) : undefined;
  const karteDa = karte != null && karte.sichtbar && lagekarteEinsatz(karte.pfad) === einsatzId;
  if (laufend && !karteDa) setLaufend(null);

  const aktuell = useRef({ arbeitsplatz, laufend, onPunkt });
  useLayoutEffect(() => {
    aktuell.current = { arbeitsplatz, laufend, onPunkt };
  });

  const abonniere = arbeitsplatz?.abonniere;
  useEffect(() => {
    if (!abonniere) return;
    return abonniere((n) => {
      const offen = aktuell.current.laufend;
      if (!offen || (n.art !== 'ort-gewaehlt' && n.art !== 'ort-ende')) return;
      if (n.auftrag !== offen.auftrag || n.von !== offen.fenster) return;
      setLaufend(null);
      if (n.art === 'ort-gewaehlt') aktuell.current.onPunkt({ lat: n.lat, lon: n.lon });
    });
  }, [abonniere]);

  // Das Formular schließt: die Karte nebenan hört auf zu warten.
  useEffect(
    () => () => {
      const { arbeitsplatz: ap, laufend: offen } = aktuell.current;
      if (ap && offen) ap.sende({ art: 'ort-ende', an: offen.fenster, auftrag: offen.auftrag });
    },
    [],
  );

  const starte = useCallback(() => {
    const ap = aktuell.current.arbeitsplatz;
    if (!ap || ziel === null || einsatzId == null) return false;
    const vorher = aktuell.current.laufend;
    if (vorher) ap.sende({ art: 'ort-ende', an: vorher.fenster, auftrag: vorher.auftrag });
    const auftrag = neueClientId();
    ap.sende({ art: 'ort-waehlen', an: ziel, auftrag, einsatzId });
    setLaufend({ auftrag, fenster: ziel });
    return true;
  }, [ziel, einsatzId]);

  const abbrechen = useCallback(() => {
    const { arbeitsplatz: ap, laufend: offen } = aktuell.current;
    if (ap && offen) ap.sende({ art: 'ort-ende', an: offen.fenster, auftrag: offen.auftrag });
    setLaufend(null);
  }, []);

  return { verfuegbar: ziel !== null, laeuft: laufend !== null && karteDa, starte, abbrechen };
}

export interface OrtWahlFuerAndere {
  /** Ein Ortsfeld nebenan wartet auf einen Tipp in diese Karte. */
  aktiv: boolean;
  waehle: (punkt: { lat: number; lon: number }) => void;
  abbrechen: () => void;
}

/** Seite der Lagekarte dieses Einsatzes: nimmt die Bitte eines Ortsfelds nebenan an. */
export function useOrtWahlFuerAndere(einsatzId: number): OrtWahlFuerAndere {
  const arbeitsplatz = useArbeitsplatz();
  const [laufend, setLaufend] = useState<Laufend | null>(null);

  // Das Fenster des Ortsfelds ist weg: niemand wartet mehr.
  if (laufend && !arbeitsplatz?.andere.has(laufend.fenster)) setLaufend(null);

  const aktuell = useRef({ arbeitsplatz, laufend });
  useLayoutEffect(() => {
    aktuell.current = { arbeitsplatz, laufend };
  });

  const abonniere = arbeitsplatz?.abonniere;
  useEffect(() => {
    if (!abonniere) return;
    return abonniere((n) => {
      const { arbeitsplatz: ap, laufend: offen } = aktuell.current;
      if (n.art === 'ort-waehlen') {
        if (n.einsatzId !== einsatzId) {
          ap?.sende({ art: 'ort-ende', an: n.von, auftrag: n.auftrag });
          return;
        }
        if (offen) ap?.sende({ art: 'ort-ende', an: offen.fenster, auftrag: offen.auftrag });
        const neu = { auftrag: n.auftrag, fenster: n.von };
        aktuell.current = { ...aktuell.current, laufend: neu };
        setLaufend(neu);
        return;
      }
      if (n.art === 'ort-ende' && offen && n.auftrag === offen.auftrag && n.von === offen.fenster) {
        aktuell.current = { ...aktuell.current, laufend: null };
        setLaufend(null);
      }
    });
  }, [abonniere, einsatzId]);

  useEffect(
    () => () => {
      const { arbeitsplatz: ap, laufend: offen } = aktuell.current;
      if (ap && offen) ap.sende({ art: 'ort-ende', an: offen.fenster, auftrag: offen.auftrag });
    },
    [],
  );

  const beende = useCallback((punkt: { lat: number; lon: number } | null) => {
    const { arbeitsplatz: ap, laufend: offen } = aktuell.current;
    if (!ap || !offen) return;
    if (punkt)
      ap.sende({ art: 'ort-gewaehlt', an: offen.fenster, auftrag: offen.auftrag, ...punkt });
    else ap.sende({ art: 'ort-ende', an: offen.fenster, auftrag: offen.auftrag });
    aktuell.current = { ...aktuell.current, laufend: null };
    setLaufend(null);
  }, []);

  const waehle = useCallback((punkt: { lat: number; lon: number }) => beende(punkt), [beende]);
  const abbrechen = useCallback(() => beende(null), [beende]);

  return { aktiv: laufend !== null, waehle, abbrechen };
}
