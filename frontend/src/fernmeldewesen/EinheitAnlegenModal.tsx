import { Form, Input, TreeSelect } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { bildeEinheit } from '../api/einheiten';
import { leerZuNull } from '../api/patchTriState';
import { einsatzKeys } from '../api/queryKeys';
import type { Einsatzabschnitt } from '../api/types';
import { ErfassungsModal } from '../components/Erfassung';
import { Feld } from '../components/instrument';
import { pflicht } from '../components/pflichtRegel';

interface Werte {
  name: string;
  funkrufname?: string;
  abschnitt_id?: number | null;
}

/**
 * „Stelle hinzufügen › Einheit“ und „+ Einheit“ unter einem Abschnitt des Kommunikationsplans
 * (LLH-2601): derselbe Weg wie „… als Einheit anlegen“ der Abschnitte (`bildeEinheit` mit
 * `abschnitt_id`), dazu der Funkrufname, weil der Plan ihn als Erstes braucht. Alles Weitere ergänzt
 * man an der Einheit.
 */
interface Knoten {
  value: number;
  title: string;
  children: Knoten[];
}

export default function EinheitAnlegenModal({
  einsatzId,
  abschnitte,
  abschnittId,
  onSchliessen,
}: {
  einsatzId: number;
  abschnitte: readonly Einsatzabschnitt[];
  /** Vorbelegung; `null` = ohne Abschnitt. */
  abschnittId: number | null;
  onSchliessen: () => void;
}) {
  const [form] = Form.useForm<Werte>();
  const qc = useQueryClient();
  const anlegen = useMutation({
    mutationFn: (w: Werte) =>
      bildeEinheit(einsatzId, {
        name: w.name.trim(),
        funkrufname: leerZuNull(w.funkrufname),
        abschnitt_id: w.abschnitt_id ?? null,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: einsatzKeys.einheiten(einsatzId) });
      void qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
    },
  });
  const ids = new Set(abschnitte.map((a) => a.id));
  const baum = (oben: number | null): Knoten[] =>
    abschnitte
      .filter((a) =>
        oben == null
          ? a.ueber_abschnitt_id == null || !ids.has(a.ueber_abschnitt_id)
          : a.ueber_abschnitt_id === oben,
      )
      .map((a) => ({
        value: a.id,
        title: a.kurzbezeichnung?.trim() ? `${a.kurzbezeichnung} · ${a.name}` : a.name,
        children: baum(a.id),
      }));

  return (
    <ErfassungsModal<Werte>
      offen
      titel="Einheit anlegen"
      form={form}
      erfassenText="Anlegen"
      laeuft={anlegen.isPending}
      speicherung={anlegen}
      initialValues={{ abschnitt_id: abschnittId }}
      onErfassen={async (w) => {
        await anlegen.mutateAsync(w);
      }}
      onFertig={onSchliessen}
      onAbbrechen={onSchliessen}
    >
      <Feld label="Name" name="name" rules={[pflicht('Name', { whitespace: true })]}>
        <Input />
      </Feld>
      <Feld label="Funkrufname" name="funkrufname">
        <Input allowClear />
      </Feld>
      <Feld label="Abschnitt" name="abschnitt_id">
        <TreeSelect
          allowClear
          placeholder="ohne Abschnitt"
          treeData={baum(null)}
          treeDefaultExpandAll
        />
      </Feld>
    </ErfassungsModal>
  );
}
