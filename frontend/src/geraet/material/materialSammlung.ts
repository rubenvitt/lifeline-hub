/**
 * Reiner Kern der Zählung an einem Posten (LLH-2536), nach der Sammelregel der Verpflegungsausgabe
 * (LLH-1032, `verpflegung/ausgabeSammlung.ts`): Tipps sammeln sich zu EINER Bewegung, die nach
 * {@link RUHE_MS} ohne Tipp, spätestens {@link HOECHSTDAUER_MS} nach dem ersten Tipp oder sofort
 * über „Buchen“ hinausgeht. Die übrigen Auslöser (Wechsel der Art, Verlassen, Verbergen) setzt
 * `useMaterialSammlung`.
 *
 * Anders als die Verpflegung zählt hier nur eine Menge, ohne Kostformen, und die Grenze ist der
 * Stand des Postens (`zaehlPlatz`), keine feste Höchstmenge. Der Abschluss gibt die Menge heraus
 * und leert die Sammlung im selben Schritt: zwei Auslöser im selben Takt ergeben genau eine
 * Bewegung. Ohne Zeitgeber und ohne Netz: die Zeit kommt als Zahl (ms) herein.
 */
import { HOECHSTDAUER_MS, RUHE_MS } from '../../verpflegung/ausgabeSammlung';

export { HOECHSTDAUER_MS, RUHE_MS };

export class MaterialSammlung {
  private stand = 0;
  private ersterTipp: number | null = null;
  private letzterTipp: number | null = null;

  /** Gezählt, noch nicht gebucht. */
  get menge(): number {
    return this.stand;
  }

  get istLeer(): boolean {
    return this.stand === 0;
  }

  /**
   * Zählt `n` dazu, wenn es ganz ist, ab 1, und in `platz` passt (was der Posten noch hergibt,
   * abzüglich der Sammlung selbst rechnet der Aufrufer nicht); `false` heißt, es wurde nichts
   * gezählt.
   */
  tippe(n: number, jetzt: number, platz: number): boolean {
    if (!Number.isInteger(n) || n < 1 || this.stand + n > platz) return false;
    this.stand += n;
    if (this.ersterTipp == null) this.ersterTipp = jetzt;
    this.letzterTipp = jetzt;
    return true;
  }

  /** „−1“: nimmt eins zurück; leer ist die Sammlung verworfen. */
  nimmZurueck(): void {
    if (this.stand === 0) return;
    this.stand -= 1;
    if (this.stand === 0) this.leeren();
  }

  /** Ob Ruhe oder Höchstdauer abgelaufen sind. */
  mussAbschliessen(jetzt: number): boolean {
    const faellig = this.naechsterAbschluss();
    return faellig != null && jetzt >= faellig;
  }

  /** Zeitpunkt (ms), zu dem die Sammlung von selbst bucht; `null` ohne Sammlung. */
  naechsterAbschluss(): number | null {
    if (this.istLeer || this.ersterTipp == null || this.letzterTipp == null) return null;
    return Math.min(this.letzterTipp + RUHE_MS, this.ersterTipp + HOECHSTDAUER_MS);
  }

  /** Gibt die Menge heraus und leert im selben Schritt; leer: `null`. */
  abschluss(): number | null {
    if (this.istLeer) return null;
    const menge = this.stand;
    this.leeren();
    return menge;
  }

  private leeren(): void {
    this.stand = 0;
    this.ersterTipp = null;
    this.letzterTipp = null;
  }
}
