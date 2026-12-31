import type { LageMeldung } from '../../api/types';
import { istSofort } from '../../meldungen/meldungKorrekturKern';
import './MeldungZeile.css';

interface LageZeileProps {
  eintrag: LageMeldung;
  /** Schreibt einen Zeitpunkt vom Server kurz. */
  zeit: (utc: string) => string;
}

/** Was an einer Lagemeldung vom Gewöhnlichen abweicht, und seit wann sie eingearbeitet ist. */
export function LageStand({ eintrag: l, zeit, von }: LageZeileProps & { von?: string }) {
  const worte = [
    von && `gemeldet von ${von}`,
    istSofort(l) && 'Sofortmeldung',
    l.richtung === 'extern' && 'von außen',
    l.is_von_geraet && 'von einem Gerät',
    l.etb_berichtigung_id != null && 'im Tagebuch berichtigt',
    !l.is_neu && (l.gesehen_at ? `eingearbeitet ${zeit(l.gesehen_at)}` : 'eingearbeitet'),
  ].filter(Boolean);
  if (worte.length === 0) return null;
  return (
    <span className="ll-meldung-stand">
      <span>{worte.join(', ')}</span>
    </span>
  );
}

/**
 * Eine Meldung, wie sie in der Lage steht: wann, wo und der Text für die Lage. Ohne Ort steht vorn, wer
 * sie gemeldet hat. Ob sie gelesen ist, sagt diese Sicht nicht: Hier zählt, ob sie eingearbeitet ist.
 */
export function LageZeile({ eintrag: l, zeit }: LageZeileProps) {
  const ort = l.ort?.trim();
  return (
    <span className="ll-meldung">
      <span className="ll-meldung-zeit">{zeit(l.ereigniszeit)}</span>
      <span className="ll-meldung-von">
        <span>{ort || l.meldung_absender}</span>
      </span>
      <span className="ll-meldung-text">{l.text}</span>
      <LageStand eintrag={l} zeit={zeit} von={ort ? l.meldung_absender : undefined} />
    </span>
  );
}
