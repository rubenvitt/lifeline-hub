import type { AuftragEmpfaenger as Empfaenger } from '../../api/types';
import { useEmpfaengerPfad } from '../../auftraege/empfaengerPfad';
import { EXTERN_KATEGORIE_LABEL } from '../../fuehrung/empfaengerKern';
import { besetzungText } from '../../fuehrung/funktionsOptionenKern';
import type { AuftragLage, SendSchritt } from './auftragLage';
import { isQuittierbar, isQuittungZuruecknehmbar } from './regeln';
import { findOhneQuittung } from './schritt';
import { StellenListe } from './StellenListe';
import { getan, type AuftragSchritte } from './useAuftragSchritte';
import { auftragName } from './zeilenText';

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
  const { einsatzId, auftrag: a, darf, gesperrt, laeuft, zeit } = lage;
  const pfadVon = useEmpfaengerPfad(einsatzId);
  const alle = a.empfaenger;
  const isUndoFrei = (e: Empfaenger) =>
    darf && isQuittungZuruecknehmbar(a, e) && zuletzt !== getan.quittiert(a, e);
  return (
    <StellenListe
      titel="Empfänger"
      quittiert={alle.length - findOhneQuittung(alle).length}
      gesperrt={gesperrt}
      laeuft={laeuft}
      zeilen={sortEmpfaenger(alle).map((e) => ({
        id: e.id,
        name: e.snap_anzeige,
        pfad: pfadVon(e),
        neben: describeEmpfaenger(e, zeit),
        worte: [e.ablehnungsgrund, e.rueckmeldung],
        onQuittieren:
          darf && isQuittierbar(a, e)
            ? () =>
                send('quittieren', `${auftragName(a)}, ${e.snap_anzeige} nicht quittiert`, () =>
                  schritte.quittiere(a, [e.id]),
                )
            : undefined,
        onUndo: isUndoFrei(e)
          ? () =>
              send(
                `quittung-zurueck-${e.id}`,
                `${getan.quittiert(a, e)}, nicht zurückgenommen`,
                () => schritte.undoQuittung(a, e),
              )
          : undefined,
      }))}
    />
  );
}

/**
 * „Schulz, quittiert 1849“. An wie viele Helfer-Apps die Zeile ging, steht nicht da: Der Server nennt
 * dazu keine Uhrzeit, und seine 0 belegt nicht, dass sie niemand bekam.
 */
function describeEmpfaenger(e: Empfaenger, zeit: (utc: string) => string): string {
  const durch = e.quittiert_von_helfer ? ` durch ${e.quittiert_von_helfer} (Helfer-App)` : '';
  return [
    e.extern_kategorie && EXTERN_KATEGORIE_LABEL[e.extern_kategorie],
    besetzungText(e.aktuelle_besetzung ?? undefined),
    e.quittiert_at ? `quittiert ${zeit(e.quittiert_at)}${durch}` : 'ohne Quittung',
    e.angenommen_at && `angenommen ${zeit(e.angenommen_at)}`,
    e.abgelehnt_at && `abgelehnt ${zeit(e.abgelehnt_at)}`,
    e.erledigt_at && `erledigt ${zeit(e.erledigt_at)}`,
  ]
    .filter(Boolean)
    .join(', ');
}
