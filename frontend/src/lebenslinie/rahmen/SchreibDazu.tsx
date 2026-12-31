import type { ReactNode } from 'react';
import { MELDEWEG_OPTIONEN } from '../../etb/schnellerfassungModell';
import { Haekchen } from '../bausteine';
import { SchreibBausteine } from './SchreibBausteine';
import { SchreibDateien } from './SchreibDateien';
import { SchreibStelle } from './SchreibStelle';
import type { DazuFeld } from './schreibzeileKern';
import type { useSchreibzeile } from './useSchreibzeile';
import './SchreibDazu.css';

export interface FeldAngaben {
  ref: (el: HTMLInputElement | HTMLSelectElement | HTMLButtonElement | null) => void;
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
    | 'dazu'
    | 'bearbeitet'
    | 'changeMeldeweg'
    | 'changeVeranlassung'
    | 'changeEingang'
    | 'dateien'
    | 'bausteine'
    | 'isBausteinFehler'
    | 'insertBaustein'
    | 'stelle'
    | 'focus'
  >;
  form: 'reihe' | 'blatt';
  /** Zeigt alles, was es dazu gibt. Sonst steht nur da, was gesetzt ist. */
  isOffen: boolean;
  /** Was jedes Feld der Schreibzeile trägt: Fokus, Fehler, Hinweise. */
  feld: (name: 'meldeweg' | 'veranlassung' | 'dateien' | 'stelle') => FeldAngaben;
  /** `id` der Vorschläge für Von, An und die eigene Stelle. */
  vorschlaege: string;
  istBeruehrung: boolean;
  /** Eine Berichtigung nimmt keine Textbausteine: Sie ändert einen Wortlaut, der schon dasteht. */
  isBerichtigung: boolean;
  /** Seltenes am Entwurf selbst, nur offen: „Verwerfen“. */
  zusatz: ReactNode;
  /** Im Blatt die Taste „Dazu“ unter den Feldern: Es wächst nach oben, sie bleibt unter dem Finger. */
  taste?: ReactNode;
}

const ALLE: readonly DazuFeld[] = ['meldeweg', 'veranlassung', 'eingang', 'dateien'];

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
  vorschlaege,
  istBeruehrung,
  isBerichtigung,
  zusatz,
  taste,
}: SchreibDazuProps) {
  const { meldeweg, veranlassung, eingang, gesetzt } = zeile.dazu;
  const dateien = feld('dateien');
  const steht = (name: DazuFeld) =>
    (name !== 'eingang' || eingang.isMoeglich) &&
    // Ein eben geleertes Feld bleibt, bis man es verlässt: Sonst verschwände es unter dem Fokus.
    (isOffen || gesetzt.includes(name) || zeile.bearbeitet === name);
  // Eine halb geänderte hielte „Eintragen“ sonst an, ohne dass sie zu sehen ist.
  const hasStelle = isOffen || zeile.stelle.isGeaendert || zeile.bearbeitet === 'stelle';
  const hasFelder = ALLE.some(steht) || hasStelle;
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
          {(steht('dateien') || isOffen) && (
            <div className="ll-schreibdazu-tasten">
              {isOffen && !isBerichtigung && (
                <SchreibBausteine
                  bausteine={zeile.bausteine}
                  isFehler={zeile.isBausteinFehler}
                  onWahl={zeile.insertBaustein}
                />
              )}
              {steht('dateien') && (
                <SchreibDateien
                  dateien={zeile.dateien}
                  taste={dateien.ref}
                  onFocus={dateien.onFocus}
                  onBlur={dateien.onBlur}
                />
              )}
            </div>
          )}
          {hasStelle && (
            <SchreibStelle
              stelle={zeile.stelle}
              feld={feld('stelle')}
              vorschlaege={vorschlaege}
              onUebernommen={() => zeile.focus('text')}
            />
          )}
          {isOffen && zusatz && <div className="ll-schreibdazu-tasten">{zusatz}</div>}
        </div>
      )}
      {taste}
    </div>
  );
}
