import { useId } from 'react';
import type { AuftragEmpfaenger as Empfaenger } from '../../api/types';
import { useEmpfaengerPfad } from '../../auftraege/empfaengerPfad';
import { helferHinweis } from '../../auftraege/helferZustellung';
import { EXTERN_KATEGORIE_LABEL } from '../../fuehrung/empfaengerKern';
import { besetzungText } from '../../fuehrung/funktionsOptionenKern';
import { Taste, Verweis } from '../bausteine';
import { AkteTeil } from '../kraefte/AkteTeil';
import type { AuftragLage, SendSchritt } from './auftragLage';
import { isQuittierbar, isQuittungZuruecknehmbar } from './regeln';
import { findOhneQuittung } from './schritt';
import { getan, type AuftragSchritte } from './useAuftragSchritte';
import { auftragName } from './zeilenText';
import '../bausteine/NurVorlesen.css';

interface AuftragEmpfaengerProps {
  lage: AuftragLage;
  schritte: AuftragSchritte;
  send: SendSchritt;
  /** Was oben schon mit „Zurücknehmen“ dasteht. */
  zuletzt: string | undefined;
}

/** Was geantwortet ist, geht vor: Wer ablehnte, verlangt eine neue Vergabe. */
const sortEmpfaenger = (alle: readonly Empfaenger[]): Empfaenger[] => [
  ...alle.filter((e) => e.abgelehnt_at),
  ...alle.filter((e) => !e.abgelehnt_at),
];

/** Wer den Auftrag hat, was jeder tat, und an jedem die Quittung. */
export function AuftragEmpfaenger({ lage, schritte, send, zuletzt }: AuftragEmpfaengerProps) {
  const id = useId();
  const { einsatzId, auftrag: a, darf, gesperrt, laeuft, zeit } = lage;
  const pfadVon = useEmpfaengerPfad(einsatzId);
  const alle = a.empfaenger;
  if (alle.length === 0) return null;

  const renderTaste = (e: Empfaenger) => {
    if (!darf) return null;
    if (isQuittierbar(a, e))
      return (
        <Taste
          gesperrt={gesperrt}
          laeuft={laeuft}
          onClick={() =>
            send('quittieren', `${auftragName(a)}, ${e.snap_anzeige} nicht quittiert`, () =>
              schritte.quittiere(a, [e.id]),
            )
          }
        >
          Quittung eintragen <span className="ll-nur-vorlesen">für {e.snap_anzeige}</span>
        </Taste>
      );
    if (!isQuittungZuruecknehmbar(a, e) || zuletzt === getan.quittiert(a, e)) return null;
    return (
      <Taste
        gesperrt={gesperrt}
        laeuft={laeuft}
        onClick={() =>
          send(`quittung-zurueck-${e.id}`, `${getan.quittiert(a, e)}, nicht zurückgenommen`, () =>
            schritte.undoQuittung(a, e),
          )
        }
      >
        Zurücknehmen <span className="ll-nur-vorlesen">der Quittung von {e.snap_anzeige}</span>
      </Taste>
    );
  };

  return (
    <AkteTeil titel="Empfänger">
      {alle.length > 1 && (
        <p id={id} className="ll-akte-neben">
          {alle.length - findOhneQuittung(alle).length} von {alle.length} quittiert
        </p>
      )}
      <ul className="ll-akte-liste" aria-describedby={alle.length > 1 ? id : undefined}>
        {sortEmpfaenger(alle).map((e) => {
          const pfad = pfadVon(e);
          return (
            <li key={e.id} className="ll-auftrag-empfaenger">
              <div className="ll-auftrag-wer">
                <span>
                  {pfad ? <Verweis ziel={pfad}>{e.snap_anzeige}</Verweis> : e.snap_anzeige}
                </span>
                <span className="ll-akte-neben">{describeEmpfaenger(e, zeit)}</span>
                {[e.ablehnungsgrund, e.rueckmeldung].map(
                  (wort, i) =>
                    wort?.trim() && (
                      <span key={i} className="ll-auftrag-wort">
                        {wort}
                      </span>
                    ),
                )}
              </div>
              {renderTaste(e)}
            </li>
          );
        })}
      </ul>
    </AkteTeil>
  );
}

/**
 * `helfer_gesendet` setzt der Server nur, wo es eine Helfer-App geben kann (Einheit, Fahrzeug, Person);
 * `0` heißt, dass er zustellen wollte und niemanden fand. Bei anderen Stellen und vor der Zustellung
 * fehlt es: Dort gab es nichts zu versäumen.
 */
const isOhneZustellung = (e: Empfaenger) => e.helfer_gesendet === 0 && !e.quittiert_at;

/** „Schulz, quittiert 1849“; „ohne Quittung, ohne Zustellung“. */
function describeEmpfaenger(e: Empfaenger, zeit: (utc: string) => string): string {
  const durch = e.quittiert_von_helfer ? ` durch ${e.quittiert_von_helfer} (Helfer-App)` : '';
  return [
    e.extern_kategorie && EXTERN_KATEGORIE_LABEL[e.extern_kategorie],
    besetzungText(e.aktuelle_besetzung ?? undefined),
    e.quittiert_at ? `quittiert ${zeit(e.quittiert_at)}${durch}` : 'ohne Quittung',
    !durch && (helferHinweis(e) ?? (isOhneZustellung(e) && 'ohne Zustellung')),
    e.angenommen_at && `angenommen ${zeit(e.angenommen_at)}`,
    e.abgelehnt_at && `abgelehnt ${zeit(e.abgelehnt_at)}`,
    e.erledigt_at && `erledigt ${zeit(e.erledigt_at)}`,
  ]
    .filter(Boolean)
    .join(', ');
}
