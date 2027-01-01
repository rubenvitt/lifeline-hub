import { useContext, useEffect, useRef } from 'react';
import { fehlerText, isVeraltet } from '../../api/client';
import {
  AngabeKonflikt,
  isGedeckt,
  useAblehnungen,
  useHoldQuittung,
  useIsBelegt,
  type SachenMarke,
} from '../bausteine';
import { PlatzLageContext } from '../bausteine/platzLage';
import { useBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';
import { useBestellterWechsel } from '../../routing/platzAdresse';
import { useUmstaende } from '../rahmen/useUmstaende';

/** So lange braucht jemand mindestens, um eine Ablehnung im Formular zu lesen. */
const LESEZEIT_MS = 1000;

interface Sendung {
  /** Einer von mehreren Schreibwegen der Akte: „status-20“. */
  vorgang: string;
  send: () => Promise<void>;
  /** Was im Rahmen steht, wenn die Akte es nicht mehr zeigen kann; dort fehlt, worum es geht. */
  ablehnung: (grund: string, e: unknown) => string;
  /**
   * Um wessen Zustand es geht: „person-5“. Gelingt daran etwas, ist überholt, was davor daran
   * scheiterte, gleich an welcher Akte und über welchen Weg. Gefragt wird vor dem Senden und mit dem
   * Ergebnis noch einmal: Dazwischen kann entstanden sein, was es davor nicht gab.
   */
  betrifft?: () => readonly string[];
}

const nichts = (): readonly string[] => [];

/** Ein Schreibweg der Akte. Lehnt mit dem Fehler ab: Ihn zeigt auch, wer sendet. */
export type Senden = (sendung: Sendung) => Promise<void>;

/**
 * Was die Formulare im Seitenplatz teilen: wohin der Fokus geht, und wo eine Ablehnung steht. `flaeche`
 * umschließt ihre Felder.
 */
export function useFormular({
  ziel,
  hasFehler,
  pruefung,
  isTippbereit = false,
}: {
  /** Die Adresse, unter der das Formular mit seinem Entwurf wieder aufgeht. */
  ziel: string;
  /** Steht an einem Feld ein Fehler der Prüfung? Dann geht der Fokus dorthin. */
  hasFehler: boolean;
  /** Ändert sich mit jeder Prüfung: Fehlt noch etwas, geht der Fokus dann wieder dorthin. */
  pruefung?: number;
  /**
   * Mit der Maus steht der Fokus gleich im ersten Textfeld. Mit Finger und Handschuh nicht: Die
   * Bildschirmtastatur verdeckte, was sich ohne Tippen wählen oder senden lässt.
   */
  isTippbereit?: boolean;
}) {
  const flaeche = useRef<HTMLDivElement>(null);
  const { melde, raeume, openForm, merke, meldeGelungen, isUeberholt } = useAblehnungen();
  const hold = useHoldQuittung();
  const isBelegt = useIsBelegt();
  const { hand } = useUmstaende();
  const isOffen = useRef(false);
  const { isHinten = false } = useContext(PlatzLageContext);
  const wechsel = useBestellterWechsel();
  const isZuSehen = useRef(false);
  const riegel = useBestaetigungsRiegel();
  /** Je Vorgang, was im offenen Formular ankam und dort steht. `gelesen` in ms, gezählt bis `um`. */
  const letzte = useRef(
    new Map<
      string | undefined,
      { text: string; gelesen: number; um: number; marke: SachenMarke }
    >(),
  );
  const zaehleLesezeit = () => {
    const jetzt = performance.now();
    for (const eine of letzte.current.values()) {
      if (isZuSehen.current) eine.gelesen += jetzt - eine.um;
      eine.um = jetzt;
    }
  };

  const isTippenZuerst = isTippbereit && hand === 'maus';
  useEffect(() => {
    isOffen.current = true;
    riegel.angefragt();
    const angekommen = letzte.current;
    const closeForm = openForm(ziel);
    // Nach der `Akte`, die den Fokus beim Öffnen selbst nimmt. Hat sie ihn nicht, steht etwas vor ihr.
    if (isTippenZuerst && document.activeElement?.matches('.ll-akte'))
      flaeche.current
        ?.querySelector<HTMLElement>('textarea, input')
        ?.focus({ preventScroll: true });
    return () => {
      isOffen.current = false;
      closeForm();
      // Kam sie, als jemand gerade schloss, oder nur hinter den Alarmen, hat sie niemand gelesen.
      zaehleLesezeit();
      angekommen.forEach(({ text, gelesen, marke }, vorgang) => {
        if (gelesen < LESEZEIT_MS && !isUeberholt(marke)) melde({ text, ziel, vorgang, marke });
      });
      angekommen.clear();
    };
    // Nur beim Öffnen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Hinter den Alarmen und in einem verdeckten Fenster liest niemand, und wer schon weitergegangen ist,
  // auch nicht mehr: Bis die nächste Seite geladen ist, steht diese nur noch da.
  useEffect(() => {
    const update = () => {
      zaehleLesezeit();
      isZuSehen.current = !isHinten && !document.hidden && !wechsel.isBestellt();
    };
    update();
    const unsubscribe = wechsel.subscribe(update);
    document.addEventListener('visibilitychange', update);
    return () => {
      unsubscribe();
      document.removeEventListener('visibilitychange', update);
    };
  }, [isHinten, wechsel]);

  useEffect(() => {
    if (hasFehler)
      flaeche.current
        ?.querySelector<HTMLElement>('[aria-invalid], [data-fehler]')
        ?.focus({ preventScroll: false });
  }, [hasFehler, pruefung]);

  // `vorgang` nennt, wer in der Akte schreibt, wenn sie mehr als einen Weg hat.
  /** Vor jedem Senden: Ab jetzt zählt nur dessen Antwort, nicht die Ablehnung davor. */
  const beginSenden = (vorgang?: string, sachen: readonly string[] = []) => {
    letzte.current.delete(vorgang);
    letzte.current.forEach(({ marke }, anderer) => {
      if (isGedeckt(marke, sachen)) letzte.current.delete(anderer);
    });
  };
  /** Es ist eingetragen: Auch im Rahmen steht nicht länger das Gegenteil. */
  const meldeErfolg = (vorgang?: string) => raeume(ziel, vorgang);
  /** Wer die Akte geschlossen hat, sähe die Ablehnung in ihr nicht: Sie steht dann im Rahmen. */
  const meldeAblehnung = (text: string, vorgang?: string, sachen: readonly string[] = []) => {
    const marke = merke(sachen);
    if (!isOffen.current) return melde({ text, ziel, vorgang, marke });
    letzte.current.set(vorgang, { text, gelesen: 0, um: performance.now(), marke });
    // Jetzt steht sie hier; im Rahmen wäre es dieselbe noch einmal oder eine überholte.
    raeume(ziel, vorgang);
  };
  /** Was in der Akte noch als Ablehnung steht, ist überholt: Beim Schließen ginge es sonst in den Rahmen. */
  const dropAblehnungen = () => letzte.current.clear();
  /**
   * Führt das Senden eines Formulars aus, das nur einen Schreibweg hat. Bis es zu Ende ist, gilt
   * `isUnterwegs`, auch in einem neuen, wenn jemand die Seite dazwischen verlassen hat: Gelänge das
   * erste erst nach der Ablehnung des zweiten, nähme es sie mit.
   */
  const track = async <T>(send: () => Promise<T>): Promise<T> => {
    const release = hold(ziel);
    try {
      return await send();
    } finally {
      release();
    }
  };
  const isUnterwegs = isBelegt(ziel);
  /**
   * Eben geöffnet sendet ein vorbelegtes Formular nicht: Seine Taste kann dort stehen, wo die war, die
   * es öffnete, und der zweite Tipp eines Doppeltipps trüge ungelesen etwas ein.
   */
  const isEbenGeoeffnet = () => riegel.gesperrt();
  const senden: Senden = async ({ vorgang, send, ablehnung, betrifft = nichts }) => {
    beginSenden(vorgang, betrifft());
    try {
      await send();
      meldeErfolg(vorgang);
      meldeGelungen(betrifft());
    } catch (e) {
      // Bei einem Konflikt steht in der Akte, wer was gesetzt hat; dorthin führt „Öffnen“.
      const isFremd = e instanceof AngabeKonflikt || isVeraltet(e);
      const grund = isFremd ? 'inzwischen geändert' : fehlerText(e);
      meldeAblehnung(ablehnung(grund, e), vorgang, betrifft());
      throw e;
    }
  };
  return {
    flaeche,
    beginSenden,
    meldeErfolg,
    meldeAblehnung,
    dropAblehnungen,
    track,
    isUnterwegs,
    isEbenGeoeffnet,
    senden,
  };
}
