import type { FormInstance } from 'antd';
import { alsBackendZeit } from '../anzeige/zeitEingabe';
import { serverJetzt } from '../offline/serveruhr';

/**
 * Stand der Übernahme je Abschnitt (LLH-1357, Spec `lagevortrag-uebernahme`): wann der Text eines
 * Abschnitts mit Quelle zuletzt übernommen wurde. Er reist als `uebernommen_at` im Abschnitt
 * (`LageberichtAbschnitt`), das Fortschreiben trägt ihn mit dem Text in die neue Fassung. Gesetzt
 * wird er nur hier im Client, im Moment der Übernahme: Einzelübernahme, Sammelfüllung und
 * Startinhalt.
 */

/**
 * Formularfeld der Stände: `['uebernommen_at', <schlüssel>]`, neben den Abschnitten als Feldern der
 * obersten Ebene. Kein Abschnitt einer Vorlage heißt so (`standFeld.test.ts`).
 */
export const UEBERNOMMEN_FIELD = 'uebernommen_at';

/**
 * Stand der Vorformulierung (LLH-2308, ADR-0178): wann ein Sprachmodell den Abschnitt
 * vorformuliert hat. Reist wie der Stand der Übernahme als `vorformuliert_at` im Abschnitt, bleibt
 * nach einem Bearbeiten stehen und fällt mit einem geleerten Abschnitt weg.
 */
export const VORFORMULIERT_FIELD = 'vorformuliert_at';

/** Name des Formularfelds für den Stand der Vorformulierung eines Abschnitts. */
export function vorformuliertFeld(schluessel: string): [typeof VORFORMULIERT_FIELD, string] {
  return [VORFORMULIERT_FIELD, schluessel];
}

export type Staende = Record<string, string | undefined>;

/** Name des Formularfelds für den Stand eines Abschnitts. */
export function standFeld(schluessel: string): [typeof UEBERNOMMEN_FIELD, string] {
  return [UEBERNOMMEN_FIELD, schluessel];
}

/** Jetzt im Wire-Format (UTC ohne Zonenkennung), wie jede Zeit an den Server; nach der Serveruhr (LFH-1031). */
export function standJetzt(): string {
  return alsBackendZeit(serverJetzt());
}

/**
 * Stammt der Stand aus der Vorfassung? Ja, wenn der Entwurf fortgeschrieben ist (`grenze` = sein
 * `erstellt_at`, sonst `undefined`) und der Stand davor liegt: fortgeschrieben wird nur
 * Freigegebenes, jeder ältere Stand entstand also vor der Freigabe der Vorfassung. Beide im
 * Wire-Format, daher genügt der Textvergleich.
 */
export function isAusVorfassung(stand: string, grenze: string | undefined): boolean {
  return grenze != null && stand < grenze;
}

const isLeer = (wert: unknown) => !(typeof wert === 'string' && wert.trim() !== '');

/**
 * Ein ganz geleerter Abschnitt verliert seine Stände (Übernahme, Vorformulierung), damit ein danach getippter eigener Text
 * keinen fremden trägt (der Server verwirft ihn an einem leeren Abschnitt ebenso). Für
 * `onValuesChange` der Seite: `geaendert` sind die eben getippten Felder.
 */
export function verwerfeStandGeleerter(
  form: FormInstance,
  geaendert: Record<string, unknown>,
): void {
  for (const [schluessel, wert] of Object.entries(geaendert)) {
    if (schluessel === UEBERNOMMEN_FIELD || schluessel === VORFORMULIERT_FIELD || !isLeer(wert))
      continue;
    for (const feld of [standFeld(schluessel), vorformuliertFeld(schluessel)]) {
      if (form.getFieldValue(feld) != null) form.setFieldValue(feld, undefined);
    }
  }
}
