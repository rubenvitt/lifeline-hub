import { Form, Input } from 'antd';
import type { Dayjs } from 'dayjs';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { ZeitpunktEingabe } from '../anzeige/ZeitpunktEingabe';
import { alsZeitpunkt, tagInZone } from '../anzeige/zeitEingabe';
import { PLANUNG_BEZEICHNUNG_MAX } from '../api/eingabegrenzen';
import { copyPlanung, listPlanungen } from '../api/planungen';
import { globalKeys } from '../api/queryKeys';
import type { Planung } from '../api/types';
import { ErfassungsModal } from '../components/Erfassung';
import { Feld } from '../components/instrument';
import { pflicht } from '../components/pflichtRegel';
import { planungPfad } from '../routing/deeplinks';
import { kopieName } from './kopieName';
import { applyPlanung } from './planungCache';

interface Werte {
  bezeichnung: string;
  ersterTag: Dayjs | null;
}

/**
 * „Als Kopie anlegen“ (LLH-2299): legt eine offene Planung mit allem an, was die Quelle hat (Kopf,
 * Grenzwerte, Posten, Blöcke, Helfer, Einteilungen, Ablauf). „Erster Tag“ verschiebt den Zeitraum,
 * die Blöcke und den Ablauf um ganze Tage; die Uhrzeiten bleiben. Geht auch bei einer übernommenen
 * Planung: so lässt sich eine Übernahme in den falschen Einsatz neu aufsetzen. Danach öffnet die
 * Kopie.
 */
export default function PlanungKopieDialog({
  planung,
  onClose,
}: {
  planung: Planung;
  onClose: () => void;
}) {
  const [form] = Form.useForm<Werte>();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { konventionen } = useAnzeigeKonventionen();
  const zone = konventionen.zeitzone;
  const { kopf } = planung;
  const liste = useQuery({ queryKey: globalKeys.planungen(), queryFn: listPlanungen });
  const vorschlag = useMemo(
    () =>
      kopieName(
        kopf.bezeichnung,
        (liste.data ?? []).map((p) => p.bezeichnung),
      ),
    [kopf.bezeichnung, liste.data],
  );
  // Kommt die Liste erst nach dem Öffnen, rückt der Vorschlag nach, solange niemand getippt hat.
  useEffect(() => {
    if (!form.isFieldTouched('bezeichnung')) form.setFieldValue('bezeichnung', vorschlag);
  }, [form, vorschlag]);

  const mutation = useMutation({
    mutationFn: (w: Werte) =>
      copyPlanung(kopf.id, {
        bezeichnung: w.bezeichnung.trim(),
        ...(w.ersterTag ? { erster_tag: tagInZone(w.ersterTag, zone) } : {}),
      }),
    onSuccess: (p) => {
      applyPlanung(qc, p);
      void qc.invalidateQueries({ queryKey: globalKeys.planungen(), exact: true });
    },
  });

  return (
    <ErfassungsModal<Werte>
      offen
      titel={`${kopf.bezeichnung} als Kopie anlegen`}
      form={form}
      erfassenText="Anlegen"
      laeuft={mutation.isPending}
      speicherung={mutation}
      speicherFehlerTitel="Kopie nicht angelegt"
      initialValues={{ bezeichnung: vorschlag, ersterTag: alsZeitpunkt(kopf.von) ?? null }}
      onErfassen={async (w) => {
        const p = await mutation.mutateAsync(w);
        void navigate(planungPfad(p.kopf.id));
      }}
      onFertig={onClose}
      onAbbrechen={onClose}
    >
      <Feld<Werte>
        label="Bezeichnung"
        name="bezeichnung"
        rules={[pflicht('Bezeichnung', { whitespace: true })]}
      >
        <Input maxLength={PLANUNG_BEZEICHNUNG_MAX} />
      </Feld>
      <Feld<Werte>
        label="Erster Tag"
        name="ersterTag"
        breite="mittel"
        rules={[pflicht('Erster Tag')]}
      >
        <ZeitpunktEingabe nurTag allowClear={false} style={{ width: '100%' }} />
      </Feld>
    </ErfassungsModal>
  );
}
