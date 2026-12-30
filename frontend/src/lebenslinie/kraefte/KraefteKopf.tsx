import type { ReactNode } from 'react';
import { Taste, Zahl } from '../bausteine';
import './KraefteSeite.css';

interface KraefteKopfProps {
  zahlen: {
    imEinsatz: number | null;
    vorOrt: number | null;
    ohneAngabe?: number;
    staerke: string;
  };
  /** Die gestellte Frage: was sie zeigt, und wie sie wieder geht. */
  frage?: { ergebnis: ReactNode; onAlle: () => void } | null;
  /** Fremde Änderungen, die warten, solange hier jemand zielt. */
  wartend?: { anzahl: number; onUebernehmen: () => void };
}

/** Zeigt, was andere geändert haben, solange hier jemand zielte. */
export function UebernehmenTaste({
  anzahl,
  onUebernehmen,
}: NonNullable<KraefteKopfProps['wartend']>) {
  return (
    <Taste onClick={onUebernehmen}>
      {anzahl === 1 ? '1 Änderung' : `${anzahl} Änderungen`} übernehmen
    </Taste>
  );
}

/** Wie viele da sind, und was über die Tafel gerade gilt. Immer gleich hoch, damit sie nicht rückt. */
export function KraefteKopf({ zahlen, frage, wartend }: KraefteKopfProps) {
  const hasWartend = wartend !== undefined && wartend.anzahl > 0;
  return (
    <div className="ll-kraefte-kopf" data-mehr={frage || hasWartend ? '' : undefined}>
      {(frage || hasWartend) && (
        <div className="ll-kraefte-gilt" data-beides={frage && hasWartend ? '' : undefined}>
          {frage && (
            <>
              <span className="ll-kraefte-frage">{frage.ergebnis}</span>
              <span className="ll-kraefte-alle">
                <Taste onClick={frage.onAlle}>Alle zeigen</Taste>
              </span>
            </>
          )}
          {hasWartend && <UebernehmenTaste {...wartend} />}
        </div>
      )}
      <span className="ll-kraefte-zahlen">
        <Zahl wert={zahlen.imEinsatz} einheit="im Einsatz" />,{' '}
        <Zahl wert={zahlen.vorOrt} einheit="vor Ort" />
        {zahlen.ohneAngabe ? (
          <>
            , <Zahl wert={zahlen.ohneAngabe} einheit="ohne Angabe" />
          </>
        ) : null}
      </span>
      <span className="ll-kraefte-staerke">
        <span className="ll-kraefte-wort">Stärke </span>
        {zahlen.staerke}
      </span>
    </div>
  );
}
