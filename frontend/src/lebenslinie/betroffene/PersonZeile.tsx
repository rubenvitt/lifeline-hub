import { memo } from 'react';
import { Sichtung, Stand } from '../bausteine';
import type { PersonText } from './zeilenText';
import './PersonZeile.css';

interface PersonZeileProps extends PersonText {
  /** Statt der Sichtung: „vermisst“, „abgemeldet“. Zu sichten ist dann niemand. */
  status: string | null;
  sichtung: string | null;
  /** „SK I vorgemerkt“: gesichtet, aber noch nicht am Server. */
  vorgemerkt?: string | null;
  /** „Notiz angefangen“: Im Seitenblick dieser Person steht etwas, das noch niemand gesendet hat. */
  angefangen?: string | null;
}

/** Eine Person in der Liste. Nur einfache Werte, damit tausend Zeilen nicht mit jeder Minute neu entstehen. */
export const PersonZeile = memo(function PersonZeile({
  status,
  sichtung,
  name,
  angaben,
  zustand,
  isOhneZustand,
  ort,
  isVerbleibOffen,
  isKontaminiert,
  seit,
  vorgemerkt,
  angefangen,
}: PersonZeileProps) {
  return (
    <span className="ll-person">
      <span className="ll-person-marke">{status ?? <Sichtung kategorie={sichtung} />}</span>
      <span className="ll-person-wer">
        <span className="ll-person-name">{name}</span>{' '}
        <span className="ll-person-angaben">{angaben}</span>
      </span>{' '}
      <span className="ll-person-zustand" data-ohne={isOhneZustand ? '' : undefined}>
        {zustand}
      </span>{' '}
      <span className="ll-person-wo">
        <span>
          {ort && (
            <>
              <span className="ll-person-ort">{ort}</span>
              <span className="ll-person-komma">, </span>
            </>
          )}
          <span className="ll-person-seit">{seit}</span>
        </span>{' '}
        {vorgemerkt && <Stand art="beachten">{vorgemerkt}</Stand>}{' '}
        {angefangen && <Stand art="beachten">{angefangen}</Stand>}{' '}
        {isKontaminiert && <Stand art="beachten">kontaminiert</Stand>}{' '}
        {isVerbleibOffen && <Stand art="beachten">Verbleib offen</Stand>}
      </span>
    </span>
  );
});
