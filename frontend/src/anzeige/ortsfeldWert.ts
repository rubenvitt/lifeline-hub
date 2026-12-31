import type { LatLon } from './koordinaten';
import { erkenneKoordinate } from './koordinatenErkennung';

/**
 * Woher die Koordinate eines Ortsfelds kommt (LLH-1108). `adresse` (gewählter Treffer) und
 * `koordinate` (getippt) hängen am Text: ändert er sich, fällt die Koordinate weg bzw. wird neu
 * erkannt. `karte` (Nadel gesetzt oder gezogen, Ortsname übernommen) ist vom Text gelöst.
 */
export type OrtQuelle = 'adresse' | 'koordinate' | 'karte';

/**
 * Wert des Ortsfelds: der Text und eine Koordinate mit ihrer Herkunft (Spec `ortsfeld`, „Treffer
 * setzt Adresse und Koordinate“, „Koordinate im Feld“, „Nadel verschieben“). `quelle` steht nur
 * neben einer Koordinate; ein Wert ohne ist reiner Text.
 */
export interface OrtsfeldWert {
  text: string;
  koordinate: LatLon | null;
  quelle?: OrtQuelle;
}

/**
 * Wert nach einer Textänderung: eine getippte Koordinate wird ohne Server erkannt; ein auf der
 * Karte gesetzter Punkt bleibt; die Koordinate eines Treffers oder einer getippten Koordinate
 * fällt weg. Ein geleerter Text leert auch einen Kartenpunkt (LLH-1534): ohne Text geht keine
 * Koordinate hinaus (`ortFelder`), die Maske zeigte sonst einen Punkt, der nie gespeichert wird.
 * Neben einem Kartenpunkt steht als Koordinate im Text nur dieser Punkt (`nachKartenpunkt` schreibt
 * ihn im eingestellten Format hinein). Nennt der Text in diesem Format denselben Punkt (etwa nach
 * einem angehängten und wieder gelöschten Zeichen), bleibt der Kartenpunkt mit voller Genauigkeit;
 * jede andere getippte Koordinate ersetzt ihn. Verglichen wird in der Genauigkeit des Formats,
 * nicht mit einem festen Abstand: 52.50000 → 52.50009 ist eine Änderung, ein auf Sekunden
 * gerundetes DMS derselbe Punkt.
 */
export function nachTextaenderung(
  vorher: OrtsfeldWert,
  text: string,
  formatKoordinate: (lat: number, lon: number) => string,
): OrtsfeldWert {
  if (!text.trim()) return { text, koordinate: null };
  const getippt = erkenneKoordinate(text);
  const kartenpunkt = vorher.quelle === 'karte' ? vorher.koordinate : null;
  const alsText = kartenpunkt && formatKoordinate(kartenpunkt.lat, kartenpunkt.lon);
  // Der Text selbst zählt vor der Rückrechnung: an einer UTM-Zonengrenze formatiert die erkannte
  // Koordinate in die Nachbarzone und wäre sonst ein anderer Punkt.
  const derselbe =
    alsText != null &&
    (text.trim() === alsText ||
      (getippt != null && formatKoordinate(getippt.lat, getippt.lon) === alsText));
  if (getippt && !derselbe) return { text, koordinate: getippt, quelle: 'koordinate' };
  if (kartenpunkt) return { text, koordinate: kartenpunkt, quelle: 'karte' };
  return { text, koordinate: null };
}

/**
 * Wert nach einem Punkt aus der Karte (Nadel gezogen, „Auf Karte wählen“): `quelle: 'karte'`, ein
 * Text bleibt. Ist er leer, steht die Koordinate als Text da (LLH-1534), damit der Punkt mit
 * gespeichert wird (`ortFelder` schickt eine Koordinate nur neben einem Text). Ist er eine
 * Koordinate (eingetragen oder getippt), zieht er mit: sonst nennte der Text einen anderen Ort als
 * die Nadel. Den Ortsnamen bietet danach „Als Adresse übernehmen“ an.
 */
export function nachKartenpunkt(
  vorher: OrtsfeldWert,
  punkt: LatLon,
  formatKoordinate: (lat: number, lon: number) => string,
): OrtsfeldWert {
  const alt = vorher.text.trim();
  const mitziehen = !alt || erkenneKoordinate(alt) != null;
  return {
    text: mitziehen ? formatKoordinate(punkt.lat, punkt.lon) : vorher.text,
    koordinate: punkt,
    quelle: 'karte',
  };
}
