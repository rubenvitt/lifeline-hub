import { AUFTRAG_AUFHEBUNGSGRUND_MAX } from '../../api/eingabegrenzen';
import { ENDGUELTIG } from '../kraefte/zuordnen';
import { AuftragText, type AuftragTextProps } from './AuftragText';
import { isAufgehoben, isAufhebbar } from './regeln';
import type { AuftragSchritte } from './useAuftragSchritte';
import { auftragName } from './zeilenText';

/** Den Auftrag aufheben: mit Grund und endgültig. */
export function AuftragAufheben({
  hebeAuf,
  ...props
}: AuftragTextProps & { hebeAuf: AuftragSchritte['hebeAuf'] }) {
  const { auftrag: a } = props.lage;
  return (
    <AuftragText
      {...props}
      teil="aufheben"
      name="Grund"
      beispiel="Warum er nicht mehr gilt"
      max={AUFTRAG_AUFHEBUNGSGRUND_MAX}
      taste="Auftrag aufheben"
      fehlt="Grund fehlt"
      folge={`Danach erwartet niemand mehr Quittung oder Vollzug, der Grund steht im Tagebuch. ${ENDGUELTIG}`}
      zuSpaet={
        isAufhebbar(a)
          ? null
          : `Der Auftrag ist inzwischen ${isAufgehoben(a) ? 'aufgehoben' : 'abgenommen'}. Der Grund ist nicht gesendet.`
      }
      gespeichert={a.aufhebungsgrund}
      scheitert={`${auftragName(a)} nicht aufgehoben`}
      tu={(grund) => hebeAuf(a, grund)}
    />
  );
}
