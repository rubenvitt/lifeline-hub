import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { EIGENE_EINGABE, ROLL_FRIST_MS } from './rollGedaechtnis';
import { useLinkAuftrag } from './useLinkAuftrag';

/**
 * Wie weit die Seite ist: `warten`, solange der Datensatz lädt oder ein anderer Auftrag desselben
 * Links (etwa `?abschnitt=`) noch läuft; `bereit`, sobald das Feld gezeichnet ist; `verwerfen`,
 * wenn es das Ziel nicht gibt (Datensatz fehlt): dann verschwindet die Marke still.
 */
export type FeldmarkeLage = 'warten' | 'bereit' | 'verwerfen';

/**
 * Hält das Feld im Bild, solange darüber Inhalt nachwächst (Paneele laden später): bis die Person
 * selbst eingreift, höchstens {@link ROLL_FRIST_MS}. Vorbild `components/RollWiederherstellung.tsx`.
 */
function halteImBild(ziel: HTMLElement): () => void {
  let beobachter: ResizeObserver | null = null;
  const rolle = () => {
    if (ziel.isConnected) ziel.scrollIntoView?.({ block: 'start' });
  };
  const aufhoeren = () => {
    clearTimeout(frist);
    beobachter?.disconnect();
    beobachter = null;
    for (const art of EIGENE_EINGABE) window.removeEventListener(art, aufhoeren);
  };
  const frist = setTimeout(aufhoeren, ROLL_FRIST_MS);
  for (const art of EIGENE_EINGABE) window.addEventListener(art, aufhoeren, { passive: true });
  rolle();
  if (typeof ResizeObserver !== 'undefined') {
    beobachter = new ResizeObserver(rolle);
    beobachter.observe(document.documentElement);
    beobachter.observe(document.body);
  }
  return aufhoeren;
}

/**
 * Feldmarke `?feld=<name>` (LLH-2432; `frontend/AGENTS.md`, „Deeplink-Muster“): ein Hinweis auf
 * eine fehlende Angabe springt auf das Feld. Ein Link-Auftrag, einmal je Verlaufseintrag:
 *
 * 1. Das Feld (`data-feldmarke="<name>"`, am `Datenfeld` oder an `components/FeldmarkeZiel.tsx`)
 *    rollt unter den klebenden Rahmen und bleibt dort, bis die Person selbst eingreift.
 * 2. Der Fokus geht auf den Auslöser der Angabe im Feld, ohne Schreibrecht auf das Feld selbst.
 *    Geöffnet wird nichts: bloßes Ankommen meldet niemandem „bearbeitet gerade“.
 * 3. Der Parameter verschwindet (`replace`). Ein unbekannter Name oder ein Feld, das die Seite
 *    nicht zeichnet, verschwindet ebenso, ohne Hinweis.
 *
 * Liefert das Feld, das die Seite hervorhebt, solange `traeger` (der Datensatz, an dem die Marke
 * ankam) derselbe bleibt. Zustand der Ansicht, kein Speicher.
 */
export function useFeldmarke<F extends string>(
  parse: (params: URLSearchParams) => F | undefined,
  lage: FeldmarkeLage,
  traeger: string | number | null = null,
): F | null {
  const [params] = useSearchParams();
  const auftrag = useLinkAuftrag();
  const [marke, setMarke] = useState<{ feld: F; traeger: string | number | null } | null>(null);
  const loslassen = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!params.has('feld') || auftrag.verbraucht()) return;
    const feld = parse(params);
    if (feld === undefined || lage === 'verwerfen') {
      auftrag.raeume('feld');
      return;
    }
    if (lage === 'warten') return;
    // `feld` stammt aus der erlaubten Liste der Seite, nie roh aus der Adresse.
    const ziel = document.querySelector<HTMLElement>(`[data-feldmarke="${feld}"]`);
    if (!ziel) {
      auftrag.raeume('feld');
      return;
    }
    setMarke({ feld, traeger });
    loslassen.current?.();
    loslassen.current = halteImBild(ziel);
    // Der erste Knopf im Feld ist der Auslöser seiner Angabe („… eintragen“, „… bearbeiten“), wie
    // beim Sprung auf ein Paneel der Einsatzdaten (`usePaneelSprung`).
    const ausloeser = ziel.querySelector<HTMLElement>('button:not([disabled])');
    (ausloeser ?? ziel).focus({ preventScroll: true });
    auftrag.raeume('feld');
  }, [params, lage, traeger, parse, auftrag]);

  // Das Halten überlebt das Räumen des Parameters; es endet mit der Seite.
  useEffect(() => () => loslassen.current?.(), []);

  // Ein anderer Datensatz: die Hervorhebung ist vorbei und kommt nicht wieder.
  useEffect(() => {
    setMarke((alt) => (alt && alt.traeger !== traeger ? null : alt));
  }, [traeger]);

  return marke && marke.traeger === traeger ? marke.feld : null;
}
