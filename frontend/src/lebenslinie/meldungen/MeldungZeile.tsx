import type { ReactNode } from 'react';
import type { Meldung } from '../../api/types';
import { isBestaetigungUeberfaellig, isUnbearbeitet } from '../../meldungen/meldungKennzahlen';
import { istSofort } from '../../meldungen/meldungKorrekturKern';
import { Stand } from '../bausteine';
import '../bausteine/NurVorlesen.css';
import { hasBearbeiter } from './gruppen';
import './MeldungZeile.css';

interface MeldungAngaben {
  meldung: Meldung;
  /** Die Uhr des Servers: Danach läuft die Frist der Bestätigung ab. */
  jetzt: Date;
  /** Schreibt einen Zeitpunkt vom Server kurz. */
  zeit: (utc: string) => string;
}

/** An wen, wenn nicht an die Einsatzleitung: Dort landet, was niemand anders nennt. */
function andererEmpfaenger(m: Meldung): string | null {
  const wer = m.empfaenger?.trim();
  return !wer || m.empfaenger_funktion === 'el' || /^(einsatzleitung|el)$/i.test(wer) ? null : wer;
}

/** Was mit Zeichen und Farbe dasteht. Rot gefüllt heißt: Noch kümmert sich niemand. */
function buildZeichen({ meldung: m, jetzt, zeit }: MeldungAngaben): ReactNode[] {
  const isPflichtOffen = m.bestaetigung_pflicht && !m.ist_bestaetigt;
  const frist =
    isPflichtOffen && m.bestaetigung_frist_at
      ? `bestätigen bis ${zeit(m.bestaetigung_frist_at)}`
      : 'bestätigen';
  const isUeberfaellig = isBestaetigungUeberfaellig(m, jetzt);
  const isSofort = m.ist_offen && istSofort(m);
  const zeichen: ReactNode[] = [];
  if (isSofort || isUeberfaellig)
    zeichen.push(
      <Stand key="rot" art="handeln" inArbeit={hasBearbeiter(m) && !isPflichtOffen}>
        {[isSofort && 'Sofortmeldung', isUeberfaellig && frist].filter(Boolean).join(', ')}
      </Stand>,
    );
  if (m.ist_offen && isPflichtOffen && !isUeberfaellig)
    zeichen.push(
      <Stand key="frist" art="beachten">
        {frist}
      </Stand>,
    );
  if (m.ist_offen && !isSofort && m.prioritaet === 'dringend')
    zeichen.push(
      <Stand key="dringend" art="beachten" inArbeit={hasBearbeiter(m)}>
        dringend
      </Stand>,
    );
  return zeichen;
}

/** Was an einer Meldung vom Gewöhnlichen abweicht. Am Gewöhnlichen steht nichts. */
export function MeldungStand(angaben: MeldungAngaben) {
  const { meldung: m, zeit } = angaben;
  const zeichen = buildZeichen(angaben);
  const an = andererEmpfaenger(m);
  const worte = [
    !m.ist_offen && (m.erledigt_at ? `erledigt ${zeit(m.erledigt_at)}` : 'erledigt'),
    !m.ist_offen && istSofort(m) && 'Sofortmeldung',
    m.richtung === 'extern' && 'von außen',
    an && `an ${an}`,
    m.ist_offen && m.bearbeiter_name && `bei ${m.bearbeiter_name}`,
  ].filter(Boolean);
  if (zeichen.length === 0 && worte.length === 0) return null;
  return (
    <span className="ll-meldung-stand">
      {zeichen}
      {worte.length > 0 && <span>{worte.join(', ')}</span>}
    </span>
  );
}

/** Eine Meldung als Zeile: wann, wer, was, und nur was daran abweicht. Ungelesen steht sie fett. */
export function MeldungZeile(angaben: MeldungAngaben) {
  const { meldung: m, zeit } = angaben;
  const isUngelesen = isUnbearbeitet(m);
  return (
    <span className="ll-meldung" data-ungelesen={isUngelesen ? '' : undefined}>
      <span className="ll-meldung-zeit">{zeit(m.ereigniszeit)}</span>
      <span className="ll-meldung-von">
        {isUngelesen && <span className="ll-nur-vorlesen">ungelesen, </span>}
        <span>{m.absender}</span>
      </span>
      <span className="ll-meldung-text">{m.inhalt}</span>
      <MeldungStand {...angaben} />
    </span>
  );
}
