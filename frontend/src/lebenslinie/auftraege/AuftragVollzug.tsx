import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { fehlerText } from '../../api/client';
import { ETB_INHALT_MAX } from '../../api/eingabegrenzen';
import { ladeMeldung } from '../../api/meldungen';
import { einsatzKeys } from '../../api/queryKeys';
import { Taste } from '../bausteine';
import { AuftragText, type AuftragTextProps } from './AuftragText';
import { isVollziehbar } from './regeln';
import type { AuftragSchritte } from './useAuftragSchritte';
import { auftragName } from './zeilenText';

const ZU_SPAET = {
  aufgehoben: 'Der Auftrag ist inzwischen aufgehoben. Der Text ist nicht gesendet.',
  vollzogen: 'Der Vollzug ist inzwischen gemeldet. Der Text ist nicht gesendet.',
  abgenommen: 'Der Auftrag ist inzwischen abgenommen. Der Text ist nicht gesendet.',
} as const;

/** Den Vollzug melden: Was getan ist, steht danach am Auftrag und im Tagebuch. */
export function AuftragVollzug({
  vollziehe,
  isMeldungFrei,
  ...props
}: AuftragTextProps & {
  vollziehe: AuftragSchritte['vollziehe'];
  /** Darf die Person die verknüpfte Meldung lesen? */
  isMeldungFrei: boolean;
}) {
  const { auftrag: a, einsatzId, gesperrt, laeuft } = props.lage;
  const status = a.bearbeitungsstatus;
  const queryClient = useQueryClient();
  const [meldung, setMeldung] = useState<{ laedt?: boolean; fehler?: string }>({});
  const loadText = async (id: number, add: (text: string) => void) => {
    setMeldung({ laedt: true });
    try {
      const { inhalt } = await queryClient.fetchQuery({
        queryKey: einsatzKeys.meldungEinzeln(einsatzId, id),
        queryFn: () => ladeMeldung(einsatzId, id),
        retry: false,
      });
      add(inhalt);
      setMeldung({});
    } catch (e) {
      setMeldung({ fehler: `Meldung nicht geladen: ${fehlerText(e)}` });
    }
  };
  return (
    <AuftragText
      {...props}
      teil="vollzug"
      name="Vollzugsmeldung"
      beispiel="Was getan ist"
      max={ETB_INHALT_MAX}
      taste="Vollzug melden"
      fehlt="Vollzugsmeldung fehlt"
      zuSpaet={isVollziehbar(a) ? null : ZU_SPAET[status as keyof typeof ZU_SPAET]}
      gespeichert={a.vollzugsmeldung}
      scheitert={`${auftragName(a)} nicht vollzogen`}
      tu={(text) => vollziehe(a, text)}
      dazu={(add) =>
        a.meldung_id != null &&
        isMeldungFrei && (
          <div className="ll-akte-reihe">
            <Taste
              gesperrt={gesperrt}
              laeuft={laeuft || meldung.laedt}
              onClick={() => void loadText(a.meldung_id!, add)}
            >
              {`Text aus Meldung ${a.meldung_lfd_nr == null ? '' : `Nr. ${a.meldung_lfd_nr} `}einsetzen`}
            </Taste>
            {meldung.fehler && (
              <p role="alert" className="ll-akte-satz ll-akte-ablehnung">
                {meldung.fehler}
              </p>
            )}
          </div>
        )
      }
    />
  );
}
