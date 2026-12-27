import { App, Form, Input, type UploadFile } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ErfassungsModal } from '../../components/Erfassung';
import { SpeicherFehler } from '../../components/SpeicherHinweis';
import UploadFortschrittAnzeige from '../../components/UploadFortschritt';
import { ablageFehlerKopf, useUploadFortschritt } from '../../components/useUploadFortschritt';
import DateiFeld from '../../components/DateiFeld';
import { einsatzKeys } from '../../api/queryKeys';
import { DOKUMENT_ACCEPT } from '../../api/dokumente';
import { legeInDenEingang, type EingangAblageEingabe } from '../../api/dokumentEingang';

interface Formular {
  datei?: UploadFile[];
  hinweis?: string;
}

/** Wie der Server (`HINWEIS_MAX` in `crates/lifeline-fachmodule/src/dokument/eingang/mod.rs`). */
export const HINWEIS_MAX = 500;

/**
 * „In den Eingang legen“ (LLH-2292): Die Mitarbeit legt eine Datei mit Hinweis in den
 * Dokumenten-Eingang; Einsatzleitung oder Führungspersonal übernimmt sie in die Dokumente.
 * Rückmeldung und Verhalten ohne Netz wie `DokumentAblegenModal` (nichts wird vorgemerkt).
 */
export default function InDenEingangModal({
  einsatzId,
  offen,
  onSchliessen,
}: {
  einsatzId: number;
  offen: boolean;
  onSchliessen: () => void;
}) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [form] = Form.useForm<Formular>();
  const fortschritt = useUploadFortschritt();

  const mutation = useMutation({
    mutationFn: (eingabe: EingangAblageEingabe) =>
      fortschritt.begleite((onFortschritt) => legeInDenEingang(einsatzId, eingabe, onFortschritt)),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: einsatzKeys.dokumentEingang(einsatzId) });
      message.success('In den Eingang gelegt');
    },
  });

  function schliessen() {
    mutation.reset();
    onSchliessen();
  }

  return (
    <ErfassungsModal<Formular>
      offen={offen}
      titel="In den Eingang legen"
      form={form}
      onErfassen={(werte) =>
        mutation.mutateAsync({
          datei: werte.datei?.[0]?.originFileObj as File,
          hinweis: werte.hinweis,
        })
      }
      onFertig={schliessen}
      onAbbrechen={schliessen}
      laeuft={mutation.isPending}
      erfassenText="In den Eingang legen"
    >
      <SpeicherFehler fehler={mutation.error} {...ablageFehlerKopf(mutation.error)} />
      <UploadFortschrittAnzeige stand={mutation.isPending ? fortschritt.stand : null} />
      <DateiFeld accept={DOKUMENT_ACCEPT} />
      <Form.Item name="hinweis" label="Hinweis">
        <Input.TextArea maxLength={HINWEIS_MAX} autoSize={{ minRows: 2, maxRows: 5 }} />
      </Form.Item>
    </ErfassungsModal>
  );
}
