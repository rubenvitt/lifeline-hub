import type { EtbOrdnung } from '../api/etb';
import type { FensterParam } from '../components/fensterBeideRichtungen';
import type { EtbZeitCursor } from './seitenfenster';

/**
 * Reine Entscheidungen der ETB-Seite je Ordnung (LLH-2289).
 *
 * Nach Nummer wachsen Kennung und laufende Nummer gemeinsam, ein Sprung blättert in die Richtung
 * des Ziels (`sprungRichtung`). Nach Ereigniszeit sagt die Kennung nichts über die Lage in der
 * Liste: ein Ziel außerhalb des Fensters öffnet das Fenster an ihm (`zuAnker`).
 */

/**
 * Der Seitenparameter, an dem ein Sprung auf `zielId` das Fenster öffnet, oder `null`, wenn die
 * Seite wie bisher blättert (Nummer-Ordnung) oder das Ziel schon im Fenster liegt.
 */
export function sprungAnker(
  ordnung: EtbOrdnung,
  richtung: 'da' | 'aelter' | 'neuer' | 'fehlt',
  zielId: number,
): FensterParam<EtbZeitCursor> | null {
  if (ordnung !== 'zeit' || richtung === 'da') return null;
  return { aelter: { id: zielId, einschliessend: true } };
}

/**
 * Wohin die Seite nach dem eigenen Eintrag rollt: ans Ende, wenn er die letzte gesendete Zeile in
 * Lesefolge ist (älteste oben, neueste unten), sonst zu seiner Zeile. Nach Ereigniszeit steht ein
 * Nachtrag mitten in der Achse, nicht unten.
 */
export function eigeneZeileZiel(
  zeilenInLesefolge: readonly { schluessel: string }[],
  eigenerSchluessel: string,
): 'ende' | 'zeile' {
  return zeilenInLesefolge[zeilenInLesefolge.length - 1]?.schluessel === eigenerSchluessel
    ? 'ende'
    : 'zeile';
}
