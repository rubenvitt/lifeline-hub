/**
 * Servertexte am Schirm (LLH-2434, Entwurf LLH-2278 Runde 2): ein Text, den der Server fertig
 * schreibt (automatischer ETB-Eintrag, Detailzeile einer Benachrichtigung), steht in der
 * Schreibweise von Einsatz und Organisation. Der Server legt die Stellen seiner Zeiten bei
 * (`crates/lifeline-fachmodule/src/zeitstellen.rs`); hier werden sie in der wirksamen Schreibweise neu geschrieben, also auch
 * in der Wahl am Gerät. Ohne Beilage (Eintrag von Hand, Alteintrag) bleibt der Text, wie er ist.
 *
 * Die Stellen zählen in UTF-16-Einheiten, wie JavaScript: `slice` schneidet direkt. Eine Stelle,
 * die nicht passt (überlappend, außerhalb des Texts), bleibt unberührt; der Text bricht nie.
 */
import type { Zeitstelle } from '../api/types';
import type { AnzeigeKonventionen } from './format';
import { uhrzeit, uhrzeitOhneDatum, zeitpunkt } from './zeitDarstellung';

function neuGeschrieben(stelle: Zeitstelle, konv: AnzeigeKonventionen): string {
  switch (stelle.rolle) {
    case 'zeitpunkt':
      return zeitpunkt(stelle.wert, konv);
    case 'uhrzeit':
      return uhrzeit(stelle.wert, konv);
    case 'wanduhr':
      return uhrzeitOhneDatum(stelle.wert, konv);
  }
}

/** Der Servertext mit seinen Zeiten in der Schreibweise von `konv`. */
export function serverText(
  text: string,
  stellen: readonly Zeitstelle[] | null | undefined,
  konv: AnzeigeKonventionen,
): string {
  if (!stellen || stellen.length === 0) return text;
  const geordnet = [...stellen].sort((a, b) => a.anfang - b.anfang);
  let aus = '';
  let pos = 0;
  for (const s of geordnet) {
    const ende = s.anfang + s.laenge;
    if (s.anfang < pos || ende > text.length) continue;
    const neu = neuGeschrieben(s, konv);
    aus += text.slice(pos, s.anfang) + (neu === '' ? text.slice(s.anfang, ende) : neu);
    pos = ende;
  }
  return aus + text.slice(pos);
}
