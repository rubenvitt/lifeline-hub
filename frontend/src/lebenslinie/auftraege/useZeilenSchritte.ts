import { useLayoutEffect, useState } from 'react';
import type { Auftrag } from '../../api/types';
import { useBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';
import { auftraegePfad } from '../../routing/deeplinks';
import {
  isGedeckt,
  scheiterText,
  useAblehnungen,
  useIsUeberholt,
  type SachenMarke,
} from '../bausteine';
import { useSchritte } from '../kraefte/SchritteContext';
import { auftragWeg } from '../kraefte/useRueckwege';
import { findOhneQuittung, getSchritt } from './schritt';
import type { AuftragSchritte } from './useAuftragSchritte';
import { auftragName } from './zeilenText';

/** Der eine Schritt, der an der Zeile geht, ohne sie zu öffnen. */
export interface ZeilenSchritt {
  text: string;
  scheitert: string;
  tu: () => Promise<void>;
}

/** Fehlen mehrere Quittungen, führt die Zeile in die Akte: Wer quittiert hat, entscheidet sich dort. */
export function getZeilenSchritt(a: Auftrag, schritte: AuftragSchritte): ZeilenSchritt | null {
  const schritt = getSchritt(a);
  if (schritt === 'abnahme')
    return {
      text: 'Abnehmen',
      scheitert: `${auftragName(a)} nicht abgenommen`,
      tu: () => schritte.nimmAb(a),
    };
  const [einer, ...weitere] = findOhneQuittung(a.empfaenger);
  if (schritt !== 'quittung' || weitere.length > 0) return null;
  return {
    text: 'Quittung eintragen',
    scheitert: `${auftragName(a)}, ${einer.snap_anzeige} nicht quittiert`,
    tu: () => schritte.quittiere(a, [einer.id]),
  };
}

/** Führt die Schritte an den Zeilen aus. Woran einer scheiterte, steht im Rahmen und in der Akte. */
export function useZeilenSchritte(einsatzId: number) {
  const { wege } = useSchritte();
  const { melde, merke, meldeGelungen } = useAblehnungen();
  const isUeberholt = useIsUeberholt();
  const [gruende, setGruende] = useState<ReadonlyMap<number, { text: string; marke: SachenMarke }>>(
    new Map(),
  );
  // Nach dem Schritt kann an derselben Stelle eine andere Zeile stehen: Der zweite Tipp eines
  // Doppeltipps mit Handschuh träfe sie. Darum gilt der Riegel für alle Zeilen, ab dem Druck und noch
  // einmal, sobald sie sich geändert haben.
  const riegel = useBestaetigungsRiegel();
  const [fertige, setFertige] = useState(0);
  useLayoutEffect(() => {
    if (fertige > 0) riegel.angefragt();
    // Der Riegel ist je Bild ein neuer; er zählt in einem Ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fertige]);

  const run = async (a: Auftrag, { text, scheitert, tu }: ZeilenSchritt) => {
    const sachen = [auftragWeg(a.id)];
    if (riegel.gesperrt() || sachen.some(wege.isBelegt)) return;
    riegel.angefragt();
    setGruende((alt) => new Map([...alt].filter(([, g]) => !isGedeckt(g.marke, sachen))));
    try {
      await wege.track(sachen, tu);
      meldeGelungen(sachen);
    } catch (e) {
      const grund = { text: scheiterText(scheitert, e), marke: merke(sachen) };
      setGruende((alt) => new Map(alt).set(a.id, grund));
      melde({ ...grund, ziel: auftraegePfad(einsatzId, { auftrag: a.id }), vorgang: text });
    } finally {
      setFertige((alt) => alt + 1);
    }
  };
  return {
    run,
    laeuftAn: (a: Auftrag) => wege.isBelegt(auftragWeg(a.id)),
    /** Eben gab es einen Schritt: So lange nimmt keine Zeile etwas an. */
    isRuhe: () => riegel.gesperrt(),
    grundVon: (id: number | null): string | undefined => {
      const grund = id === null ? undefined : gruende.get(id);
      return grund && !isUeberholt(grund.marke) ? grund.text : undefined;
    },
  };
}
