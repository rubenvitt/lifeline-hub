import { useLayoutEffect, useState } from 'react';
import type { Auftrag, BefehlKopf } from '../../api/types';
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
import { auftragWeg, befehlWeg } from '../kraefte/useRueckwege';
import { findOhneQuittung, getBefehlSchritt, getSchritt } from './schritt';
import type { AuftragSchritte } from './useAuftragSchritte';
import type { BefehlSchritte } from './useBefehlSchritte';
import { auftragName, befehlName } from './zeilenText';

/** Der eine Schritt, der an der Zeile geht, ohne sie zu öffnen. */
export interface ZeilenSchritt {
  /** Woran er etwas ändert (`useRueckwege`). */
  sache: string;
  /** Die Adresse der Akte dazu: Dorthin führt seine Ablehnung. */
  pfad: string;
  text: string;
  scheitert: string;
  tu: () => Promise<void>;
}

/** Fehlen mehrere Quittungen, führt die Zeile in die Akte: Wer quittiert hat, entscheidet sich dort. */
export function getZeilenSchritt(
  einsatzId: number,
  a: Auftrag,
  schritte: AuftragSchritte,
): ZeilenSchritt | null {
  const schritt = getSchritt(a);
  const woran = {
    sache: auftragWeg(a.id),
    pfad: auftraegePfad(einsatzId, { auftrag: a.id }),
  };
  if (schritt === 'abnahme')
    return {
      ...woran,
      text: 'Abnehmen',
      scheitert: `${auftragName(a)} nicht abgenommen`,
      tu: () => schritte.nimmAb(a),
    };
  const [einer, ...weitere] = findOhneQuittung(a.empfaenger);
  if (schritt !== 'quittung' || weitere.length > 0) return null;
  return {
    ...woran,
    text: 'Quittung eintragen',
    scheitert: `${auftragName(a)}, ${einer.snap_anzeige} nicht quittiert`,
    tu: () => schritte.quittiere(a, [einer.id]),
  };
}

/** Wie {@link getZeilenSchritt}. */
export function getBefehlZeilenSchritt(
  einsatzId: number,
  b: BefehlKopf,
  schritte: BefehlSchritte,
): ZeilenSchritt | null {
  const [einer, ...weitere] = findOhneQuittung(b.verteiler);
  if (getBefehlSchritt(b) !== 'quittung' || weitere.length > 0) return null;
  return {
    sache: befehlWeg(b.id),
    // Ohne den Reiter der alten Seite: Die Adresse öffnet die Akte.
    pfad: `${auftraegePfad(einsatzId)}?befehl=${b.id}`,
    text: 'Quittung eintragen',
    scheitert: `${befehlName(b)}, ${einer.snap_anzeige} nicht quittiert`,
    tu: () => schritte.quittiere(b, [einer.id]),
  };
}

/** Führt die Schritte an den Zeilen aus. Woran einer scheiterte, steht im Rahmen und in der Akte. */
export function useZeilenSchritte() {
  const { wege } = useSchritte();
  const { melde, merke, meldeGelungen } = useAblehnungen();
  const isUeberholt = useIsUeberholt();
  const [gruende, setGruende] = useState<ReadonlyMap<string, { text: string; marke: SachenMarke }>>(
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

  const run = async ({ sache, pfad, text, scheitert, tu }: ZeilenSchritt) => {
    const sachen = [sache];
    if (riegel.gesperrt() || wege.isBelegt(sache)) return;
    riegel.angefragt();
    setGruende((alt) => new Map([...alt].filter(([, g]) => !isGedeckt(g.marke, sachen))));
    try {
      await wege.track(sachen, tu);
      meldeGelungen(sachen);
    } catch (e) {
      const grund = { text: scheiterText(scheitert, e), marke: merke(sachen) };
      setGruende((alt) => new Map(alt).set(sache, grund));
      melde({ ...grund, ziel: pfad, vorgang: text });
    } finally {
      setFertige((alt) => alt + 1);
    }
  };
  return {
    run,
    laeuftAn: (sache: string) => wege.isBelegt(sache),
    /** Eben gab es einen Schritt: So lange nimmt keine Zeile etwas an. */
    isRuhe: () => riegel.gesperrt(),
    grundVon: (sache: string): string | undefined => {
      const grund = gruende.get(sache);
      return grund && !isUeberholt(grund.marke) ? grund.text : undefined;
    },
  };
}
