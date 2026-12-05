/**
 * Kern des Dialogs „Sprechgruppe entfernen“ (LLH-2413, `SprechgruppeEntfernenDialog.tsx`): was er
 * aus dem Netz zeigt, wann er sperrt und in welcher Folge er schreibt. Der Server entfernt eine
 * Sprechgruppe nur ohne Teilnehmer (409); der Dialog löst deshalb erst die Zuordnungen, je Stelle
 * über `SkizzenAktionen.loese`, und entfernt dann. Rechte und Vollständigkeit der Teilnehmer
 * prüft er vorher: lösen darf er nur, was er vollständig und schreibbar sieht.
 */
import type { Fernmeldenetz, NetzStelle } from './fernmeldeskizze';
import { rechtGrund } from './skizze/bedienung';
import type { SkizzenAktionen } from './skizzenAktionen';
import { fehlendText, type TeilnehmerAngabe } from './sprechgruppenplan';
import { zuordnenLage } from './sprechgruppeZuordnen';

export interface EntfernenLage {
  /** Betriebsart und Bezeichnung wie am Bedingungszeichen, z. B. „DMO 505“. */
  zeichen: string;
  /** Die Stellen, die die Sprechgruppe heute tragen. */
  teilnehmer: NetzStelle[];
  /** Warum „Entfernen“ gesperrt ist, sonst `null`. */
  gesperrt: string | null;
}

/**
 * Die Lage für eine Sprechgruppe, aus dem aktuellen Netz; `null`, wenn das Netz sie nicht (mehr)
 * kennt. `angabe` ist die Vollständigkeit der Teilnehmer (`sprechgruppenplan.ts`): ist sie nicht
 * belegt, wäre „Entfernen“ blind, und der Server nennte erst im 409, wer noch zugeordnet ist.
 * Die Rechte der Teilnehmer zählen nur mit Schreibweg (`mitSchreibweg`): ohne ihn ist der Grund
 * der fehlende Weg selbst, den der Aufrufer nennt, nicht ein Recht an der Stelle.
 */
export function entfernenLage(
  netz: Fernmeldenetz,
  sprechgruppeId: number,
  angabe: TeilnehmerAngabe,
  mitSchreibweg = true,
): EntfernenLage | null {
  const lage = zuordnenLage(netz, sprechgruppeId);
  if (lage === null) return null;
  const ohneRecht = mitSchreibweg ? lage.teilnehmer.find((s) => !s.schreibbar) : undefined;
  const gesperrt =
    angabe.art !== 'vollstaendig'
      ? `Teilnehmer nicht vollständig bekannt: ${fehlendText(angabe.fehlend)}`
      : ohneRecht
        ? `${ohneRecht.bezeichnung}: ${rechtGrund(ohneRecht.recht)}`
        : null;
  return { zeichen: lage.zeichen, teilnehmer: lage.teilnehmer, gesperrt };
}

/** Der Satz der Rückfrage, wenn Stellen die Sprechgruppe tragen. */
export function entfernenSatz(zeichen: string, namen: readonly string[]): string {
  const stellen = namen.length === 1 ? '1 Stelle' : `${namen.length} Stellen`;
  return `${zeichen} ist ${stellen} zugeordnet: ${namen.join(', ')}. Die Zuordnungen werden gelöst.`;
}

/**
 * Löst die Sprechgruppe von den Stellen, eine Anfrage nach der anderen, dann entfernt sie. Die
 * erste Ablehnung hält an: Gelöstes bleibt gelöst, `entferne` läuft nicht. `fehler` ist `null`,
 * wenn alles gelang. Ordnet ein anderer Arbeitsplatz zwischen Lösen und Entfernen neu zu, lehnt der
 * Server das Entfernen mit 409 ab: dann ist `fehler` dieser 409.
 */
export async function entferneSprechgruppeFolge(p: {
  teilnehmer: readonly string[];
  sprechgruppeId: number;
  loese: SkizzenAktionen['loese'];
  entferne: SkizzenAktionen['entferneSprechgruppe'];
}): Promise<{ geloest: string[]; fehler: unknown }> {
  const geloest: string[] = [];
  for (const key of p.teilnehmer) {
    try {
      await p.loese(key, p.sprechgruppeId);
    } catch (fehler) {
      return { geloest, fehler };
    }
    geloest.push(key);
  }
  try {
    await p.entferne(p.sprechgruppeId);
  } catch (fehler) {
    return { geloest, fehler };
  }
  return { geloest, fehler: null };
}
