import { useState } from 'react';

/**
 * Das Ding, um das es in einem Formular im Seitenplatz geht. Verschwindet es, während jemand schreibt
 * (aufgelöst, von anderen erledigt, Liste nicht geladen), bleibt sein letzter Stand: So steht das
 * Formular samt Text weiter da. Senden darf es dann nicht; `fehlt` sagt es dem Aufrufer, und er nennt
 * den Grund an der Taste.
 *
 * Das Bauteil darüber muss dafür stehen bleiben: Es hält auch dann, wenn es noch nichts zu zeigen gibt.
 */
export function useLetzterStand<T extends object>(
  jetzt: T | undefined,
): { ding: T; fehlt: boolean } | { ding: undefined; fehlt: true } {
  const [letzter, setLetzter] = useState(jetzt);
  if (jetzt && jetzt !== letzter) setLetzter(jetzt);
  const ding = jetzt ?? letzter;
  return ding ? { ding, fehlt: !jetzt } : { ding, fehlt: true };
}
