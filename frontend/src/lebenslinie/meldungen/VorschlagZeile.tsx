import type { ReportSuggestion } from '../../api/types';
import { describeHerkunft, zeitVon } from './vorschlaege';
import './MeldungZeile.css';
import './VorschlagZeile.css';

/**
 * Ein ungeprüfter Eingang als Zeile. Er steht in denselben Spalten wie eine Meldung, soll aber nicht wie
 * eine aussehen: ohne Fettung, in Nebenfarbe, und jede Zeile sagt selbst, dass ihn niemand geprüft hat.
 */
export function VorschlagZeile({
  vorschlag: v,
  zeit,
}: {
  vorschlag: ReportSuggestion;
  zeit: (utc: string) => string;
}) {
  const { weg, wer, signatur } = describeHerkunft(v.source);
  return (
    <span className="ll-meldung ll-eingang">
      <span className="ll-meldung-zeit">{zeit(zeitVon(v))}</span>
      <span className="ll-meldung-von">
        <span>{wer}</span>
      </span>
      <span className="ll-meldung-text">{v.text}</span>
      <span className="ll-meldung-stand">
        <span>{['nicht geprüft', weg, signatur].join(', ')}</span>
      </span>
    </span>
  );
}
