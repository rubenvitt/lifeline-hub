import type { ReactNode } from 'react';
import { MELDEWEG_OPTIONEN } from '../../etb/schnellerfassungModell';
import { Haekchen } from '../bausteine';
import type { DazuFeld } from './schreibzeileKern';
import type { useSchreibzeile } from './useSchreibzeile';
import './SchreibDazu.css';

interface FeldAngaben {
  ref: (el: HTMLInputElement | HTMLSelectElement | null) => void;
  className: string;
  autoComplete: string;
  'aria-invalid': true | undefined;
  'aria-describedby': string | undefined;
  onFocus: () => void;
  onBlur: () => void;
}

interface SchreibDazuProps {
  /** `id` der Felder, für `aria-controls` an der Taste „Dazu“. */
  id: string;
  zeile: Pick<
    ReturnType<typeof useSchreibzeile>,
    'dazu' | 'bearbeitet' | 'changeMeldeweg' | 'changeVeranlassung' | 'changeEingang'
  >;
  form: 'reihe' | 'blatt';
  /** Zeigt alles, was es dazu gibt. Sonst steht nur da, was gesetzt ist. */
  isOffen: boolean;
  /** Was jedes Feld der Schreibzeile trägt: Fokus, Fehler, Hinweise. */
  feld: (name: 'meldeweg' | 'veranlassung') => FeldAngaben;
  istBeruehrung: boolean;
  /** Im Blatt die Taste „Dazu“ unter den Feldern: Es wächst nach oben, sie bleibt unter dem Finger. */
  taste?: ReactNode;
}

const ALLE: readonly DazuFeld[] = ['meldeweg', 'veranlassung', 'eingang'];

/**
 * Was ein Eintrag selten braucht (Regel S39): zugeklappt steht nur da, was gesetzt ist, damit nichts
 * ungesehen mitgeht. Ein neues Feld kommt in `DazuFeld`, `getGesetztes` und hierher.
 */
export function SchreibDazu({
  id,
  zeile,
  form,
  isOffen,
  feld,
  istBeruehrung,
  taste,
}: SchreibDazuProps) {
  const { meldeweg, veranlassung, eingang, gesetzt } = zeile.dazu;
  const steht = (name: DazuFeld) =>
    (name !== 'eingang' || eingang.isMoeglich) &&
    // Ein eben geleertes Feld bleibt, bis man es verlässt: Sonst verschwände es unter dem Fokus.
    (isOffen || gesetzt.includes(name) || zeile.bearbeitet === name);
  const hasFelder = ALLE.some(steht);
  if (!hasFelder && !taste) return null;
  return (
    <div className={`ll-schreibdazu ll-schreibdazu-${form}`}>
      {hasFelder && (
        <div id={id} role="group" aria-label="Dazu" className="ll-schreibdazu-felder">
          {steht('meldeweg') && (
            <label className="ll-schreibfeld ll-schreibfeld-weg">
              <span>Meldeweg</span>
              <select
                {...feld('meldeweg')}
                value={meldeweg ?? ''}
                onChange={(e) =>
                  zeile.changeMeldeweg(
                    MELDEWEG_OPTIONEN.find((o) => o.value === e.target.value)?.value,
                  )
                }
              >
                <option value="">ohne Angabe</option>
                {MELDEWEG_OPTIONEN.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {steht('veranlassung') && (
            <label className="ll-schreibfeld ll-schreibfeld-veranlassung">
              <span>Veranlassung</span>
              <input
                {...feld('veranlassung')}
                type="text"
                enterKeyHint={istBeruehrung ? 'next' : 'send'}
                value={veranlassung}
                onChange={(e) => zeile.changeVeranlassung(e.target.value)}
              />
            </label>
          )}
          {steht('eingang') && (
            <div className="ll-schreibdazu-eingang">
              <Haekchen
                name="Meldungseingang"
                an={eingang.isAn}
                gesperrt={eingang.gesperrt}
                onWert={zeile.changeEingang}
              />
            </div>
          )}
        </div>
      )}
      {taste}
    </div>
  );
}
