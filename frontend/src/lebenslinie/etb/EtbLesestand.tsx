import { useState } from 'react';
import type { AnzeigeKonventionen } from '../../anzeige/format';
import { zahlText } from '../../anzeige/zahl';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
import type { EtbLesemarke } from '../../api/types';
import { Taste } from '../bausteine';

export const MERKEN = 'Als gelesen merken';

const eintraege = (n: number) => (n === 1 ? '1 Eintrag' : `${zahlText(n)} Einträge`);

/** „Neu seit 2134, 3 Einträge“; `null`, wenn nichts neu ist. */
export function neuSeitText(
  marke: EtbLesemarke | undefined,
  konventionen: AnzeigeKonventionen,
): string | null {
  if (!marke || marke.neue_anzahl <= 0 || marke.hoechste_lfd_nr == null) return null;
  if (marke.gesichtet_lfd_nr == null)
    return marke.neue_anzahl === 1
      ? '1 ungelesener Eintrag'
      : `${zahlText(marke.neue_anzahl)} ungelesene Einträge`;
  const seit = marke.gesichtet_at
    ? zeitKurz(marke.gesichtet_at, konventionen)
    : `Nr. ${marke.gesichtet_lfd_nr}`;
  return `Neu seit ${seit}, ${eintraege(marke.neue_anzahl)}`;
}

/**
 * Dasselbe über dem Strom, wo die Linie darin fehlt: unter einem Filter, nach Zeit, oder wenn die
 * Marke vor dem Geladenen liegt.
 */
export function EtbLesestand({
  text,
  onMerken,
  zurStelle,
}: {
  text: string;
  /** Fehlt, wenn alles Neue noch wartet. */
  onMerken?: () => void;
  /** Führt hin und antwortet, ob es gelang. Fehlt ohne gemerkte Stelle. */
  zurStelle?: () => Promise<boolean>;
}) {
  const [laeuft, setLaeuft] = useState(false);
  const [isGescheitert, setIsGescheitert] = useState(false);
  const press = async () => {
    setLaeuft(true);
    setIsGescheitert(false);
    try {
      setIsGescheitert(!(await zurStelle!()));
    } finally {
      setLaeuft(false);
    }
  };
  return (
    <div className="ll-etb-hinweis">
      <p>{text}</p>
      {zurStelle && (
        <Taste laeuft={laeuft} laeuftText="Lädt" onClick={() => void press()}>
          Zur Stelle
        </Taste>
      )}
      {onMerken && <Taste onClick={onMerken}>{MERKEN}</Taste>}
      {isGescheitert && <p role="alert">Die Stelle ließ sich nicht laden.</p>}
    </div>
  );
}
