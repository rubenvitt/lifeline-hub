import { isNichtGeladen } from '../../api/abrufZustand';
import { Alert, App, Button, Form } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ladeVorhersage, pegelSchreibScope, setzePrognose } from '../../api/pegel';
import { einsatzKeys } from '../../api/queryKeys';
import type { PegelAnzeige } from '../../api/types';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { ZeitpunktEingabe } from '../../anzeige/ZeitpunktEingabe';
import { DezimalFeld } from '../../components/DezimalFeld';
import { ErfassungsModal } from '../../components/Erfassung';
import { SpeicherFehler } from '../../components/SpeicherHinweis';
import { Feld, useRollen } from '../../components/instrument';
import {
  prognoseBody,
  prognoseVorbelegung,
  vorhersageAlsWerte,
  vorhersageSatz,
  type PrognoseFormWerte,
} from './pegelPrognoseKern';
import { pflicht } from '../../components/pflichtRegel';
import { serverJetztMs } from '../../offline/serveruhr';

interface PegelPrognoseModalProps {
  einsatzId: number;
  /** Der Pegel, dessen Prognose gepflegt wird — Stand beim Öffnen. */
  pegel: PegelAnzeige;
  onSchliessen: () => void;
}

/**
 * Erwarteten Höchststand an einem maßgeblichen Pegel erfassen oder ändern. Zwei Felder (Meter,
 * Zeitpunkt). Montiert = offen: die Vorbelegung friert beim Öffnen ein, jede Öffnung hat eine
 * frische Mutation.
 *
 * Führt die Station eine PEGELONLINE-Vorhersage (Reihe `WV`), steht ihr höchster künftiger Wert als
 * Vorschlag mit „Übernehmen" darüber — nie still eingesetzt: die Prognose ist eine Angabe des
 * Stabs, und eine Landes-Vorhersagezentrale kann eine andere Zahl nennen als die BfG. Ohne Reihe
 * oder ohne Quelle steht ein Zustand, der Dialog bleibt bedienbar. `retry: false`: einen 502 dreimal
 * zu wiederholen hielte den Hinweis nur länger auf „wird abgerufen".
 *
 * Fehler des PUT stehen im Dialog (`SpeicherFehler`), die Hülle lässt die Felder stehen.
 */
export default function PegelPrognoseModal({
  einsatzId,
  pegel,
  onSchliessen,
}: PegelPrognoseModalProps) {
  const qc = useQueryClient();
  const { message } = App.useApp();
  const { token } = useRollen();
  const { konventionen: konv } = useAnzeigeKonventionen();
  const [form] = Form.useForm<PrognoseFormWerte>();
  const [vorbelegung] = useState(() => prognoseVorbelegung(pegel.prognose));
  // Serveruhr (LLH-2417): die Vorhersage trägt Zeitpunkte der Quelle.
  const [jetzt] = useState(() => serverJetztMs());

  const vorhersageQ = useQuery({
    queryKey: einsatzKeys.pegelVorhersage(einsatzId, pegel.id),
    queryFn: () => ladeVorhersage(einsatzId, pegel.id),
    retry: false,
    staleTime: 5 * 60_000,
  });

  const speichern = useMutation({
    scope: pegelSchreibScope(einsatzId),
    mutationFn: (werte: PrognoseFormWerte) => {
      const body = prognoseBody(werte);
      if (!body) throw new Error('Höchststand und Zeitpunkt angeben');
      return setzePrognose(einsatzId, pegel.id, body);
    },
    onSuccess: (liste) => {
      qc.setQueryData(einsatzKeys.pegel(einsatzId), liste);
      message.success('Prognose gespeichert');
    },
  });

  const vorhersage = vorhersageQ.data?.vorhersage;
  const hinweis = vorhersageQ.isLoading ? (
    <Alert type="info" title="PEGELONLINE-Vorhersage wird abgerufen …" />
  ) : isNichtGeladen(vorhersageQ) ? (
    <Alert type="warning" showIcon title="PEGELONLINE-Vorhersage nicht erreichbar" />
  ) : vorhersage ? (
    <Alert
      type="info"
      showIcon
      data-lfh="pegel-vorhersage"
      title={vorhersageSatz(vorhersage, jetzt, konv)}
      action={
        <Button onClick={() => form.setFieldsValue(vorhersageAlsWerte(vorhersage))}>
          Übernehmen
        </Button>
      }
    />
  ) : (
    <Alert
      type="info"
      data-lfh="pegel-keine-vorhersage"
      title="Für diese Station liefert PEGELONLINE keine Vorhersage."
    />
  );

  return (
    <ErfassungsModal<PrognoseFormWerte>
      offen
      titel={`Prognose — ${pegel.name}`}
      form={form}
      initialValues={vorbelegung}
      erfassenText="Speichern"
      laeuft={speichern.isPending}
      onErfassen={(werte) => speichern.mutateAsync(werte)}
      onFertig={onSchliessen}
      onAbbrechen={onSchliessen}
    >
      <div style={{ marginBlockEnd: token.margin }}>{hinweis}</div>
      <Feld
        label="Erwarteter Höchststand (m)"
        name="hoechststand_m"
        rules={[pflicht('Höchststand')]}
      >
        <DezimalFeld
          beschriftung="Erwarteter Höchststand (m)"
          stellen={2}
          min={-10}
          max={50}
          style={{ width: '100%' }}
          placeholder="z. B. 7,10"
        />
      </Feld>
      <Feld label="Zeitpunkt" name="zeitpunkt" rules={[pflicht('Zeitpunkt')]}>
        <ZeitpunktEingabe art="frist" style={{ width: '100%' }} />
      </Feld>
      <SpeicherFehler fehler={speichern.error} titel="Prognose nicht gespeichert" />
    </ErfassungsModal>
  );
}
