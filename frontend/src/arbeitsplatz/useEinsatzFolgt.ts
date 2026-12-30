import { useCallback, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { modulAusPfad } from '../einsatz/modulRegistry';
import { einsatzPfad, istWandPfad, wandPfad } from '../routing/deeplinks';
import { useArbeitsplatz } from './ArbeitsplatzProvider';
import { einsatzIdAusPfad } from './kanal';
import { abonniereOffeneEingabe, istEingabeOffen } from './offeneEingabe';

/**
 * Der Einsatz folgt (LLH-2727, Epic LLH-2726, Ruben 28.12.2026: „Ja, immer“, in beiden Rahmen).
 *
 * - Wechselt dieses Fenster durch Bedienung in Einsatz Y (aus Einsatz X ≠ Y oder von außerhalb,
 *   etwa aus der Einsatzliste), meldet es `einsatz: Y`. Das erste Laden meldet nichts: Ein neues
 *   oder neu geladenes Fenster zieht die anderen nicht mit.
 * - Steht ein anderes Fenster in einem Einsatz X ≠ Y, geht es in Y und behält sein Modul; ist das
 *   Modul in Y nicht frei, nimmt die Weiche der Index-Route das Standardmodul (`?modul=`). Die
 *   Wand (LLH-2730) geht auf die Wand von Y. Ein
 *   Fenster außerhalb eines Einsatzes (Einsatzliste, Verwaltung) bleibt stehen.
 * - Ein gefolgter Wechsel meldet nichts (kein Pingpong).
 * - Steht hier eine ungespeicherte Eingabe offen (`offeneEingabe.ts`), folgt das Fenster erst nach
 *   Speichern oder Verwerfen. Wechselt es vorher selbst den Einsatz, verfällt das Folgen.
 *
 * Genau einmal je Fenster, unter dem Rahmen (`App.tsx`, `SitzungsLayout`).
 */
export function useEinsatzFolgt(): void {
  const arbeitsplatz = useArbeitsplatz();
  const sende = arbeitsplatz?.sende;
  const abonniere = arbeitsplatz?.abonniere;
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const einsatzId = einsatzIdAusPfad(pathname);

  const pfadRef = useRef(pathname);
  const vorherRef = useRef(einsatzId);
  /** Ziel eines gefolgten Wechsels, bis er ankommt. */
  const gefolgtRef = useRef<number | null>(null);
  /** Ziel, das auf eine offene Eingabe wartet. */
  const ausstehendRef = useRef<number | null>(null);

  useEffect(() => {
    pfadRef.current = pathname;
  }, [pathname]);

  // Eigenen Wechsel melden.
  useEffect(() => {
    const vorher = vorherRef.current;
    vorherRef.current = einsatzId;
    if (einsatzId === null || einsatzId === vorher) return;
    ausstehendRef.current = null;
    const gefolgt = gefolgtRef.current === einsatzId;
    gefolgtRef.current = null;
    if (!gefolgt) sende?.({ art: 'einsatz', einsatzId });
  }, [einsatzId, sende]);

  const folge = useCallback(
    (ziel: number) => {
      const pfad = pfadRef.current;
      const jetzt = einsatzIdAusPfad(pfad);
      if (jetzt === null || jetzt === ziel) {
        ausstehendRef.current = null;
        return;
      }
      if (istEingabeOffen()) {
        ausstehendRef.current = ziel;
        return;
      }
      ausstehendRef.current = null;
      gefolgtRef.current = ziel;
      // Die Wand (LLH-2730) bleibt Wand; jedes andere Fenster behält sein Modul.
      navigate(
        istWandPfad(pfad)
          ? wandPfad(ziel)
          : einsatzPfad(ziel, { modul: modulAusPfad(pfad)?.key ?? null }),
      );
    },
    [navigate],
  );

  useEffect(() => {
    if (!abonniere) return;
    return abonniere((n) => {
      if (n.art === 'einsatz') folge(n.einsatzId);
    });
  }, [abonniere, folge]);

  // Die offene Eingabe ist gespeichert oder verworfen: jetzt nachziehen. Nicht im selben Zug, denn
  // die Meldung kommt aus dem Aufräumen eines anderen Bauteils.
  useEffect(() => {
    let zeitgeber: ReturnType<typeof setTimeout> | undefined;
    const abbestellen = abonniereOffeneEingabe(() => {
      if (ausstehendRef.current === null || istEingabeOffen()) return;
      clearTimeout(zeitgeber);
      zeitgeber = setTimeout(() => {
        const ziel = ausstehendRef.current;
        if (ziel !== null) folge(ziel);
      }, 0);
    });
    return () => {
      clearTimeout(zeitgeber);
      abbestellen();
    };
  }, [folge]);
}
