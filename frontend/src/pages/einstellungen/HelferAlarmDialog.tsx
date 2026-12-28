import { isNichtGeladen } from '../../api/abrufZustand';
import { useState } from 'react';
import { Alert, App, Button, Checkbox, Input, Modal } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Knopfreihe, MetaZeile, Stapel, Textstufe } from '../../components/instrument';
import { SeitenFehler, SeitenSkeleton } from '../../components/SeitenZustand';
import { SpeicherFehler } from '../../components/SpeicherHinweis';
import { createHelferAlarm, loadHelferAlarmErreichbarkeit } from '../../api/helferAlarm';
import { einsatzKeys } from '../../api/queryKeys';

/** Höchstlänge des Zusatztexts, wie am Server (`helfer::pager::TEXT_MAX_ZEICHEN`). */
export const ALARM_TEXT_MAX = 600;

interface Props {
  einsatzId: number;
  offen: boolean;
  onSchliessen: () => void;
}

/**
 * Dialog „Helfer alarmieren“ (LLH-2567, ADR-0176): Gruppen wählen, je Gruppe „n von m erreichbar“,
 * optional ein kurzer Text. Stichwort, Ort und Beginn nimmt der Server aus dem Einsatz. Die
 * Erreichbarkeit lädt jedes Öffnen frisch (nicht live). Sind in der Auswahl keine Geräte
 * erreichbar, warnt der Dialog; auslösen geht trotzdem, der Server legt den Alarm mit „0 Geräte“
 * im ETB an, und wer die App später öffnet, sieht ihn.
 */
export default function HelferAlarmDialog({ einsatzId, offen, onSchliessen }: Props) {
  const qc = useQueryClient();
  const { message } = App.useApp();
  const [gewaehlt, setGewaehlt] = useState<number[]>([]);
  const [text, setText] = useState('');

  const erreichbarQ = useQuery({
    queryKey: einsatzKeys.helferAlarmErreichbarkeit(einsatzId),
    queryFn: () => loadHelferAlarmErreichbarkeit(einsatzId),
    enabled: offen,
    staleTime: 0,
  });
  const ausloesen = useMutation({
    mutationFn: () => createHelferAlarm(einsatzId, gewaehlt, text.trim() || null),
    onSuccess: (a) => {
      void qc.invalidateQueries({ queryKey: einsatzKeys.helferAlarme(einsatzId) });
      message.success(
        a.devices === 1
          ? `Alarm an 1 Gerät, ${a.reachable} erreichbar`
          : `Alarm an ${a.devices} Geräte, davon ${a.reachable} erreichbar`,
      );
      schliessen();
    },
  });

  const schliessen = () => {
    setGewaehlt([]);
    setText('');
    ausloesen.reset();
    onSchliessen();
  };

  const gruppen = erreichbarQ.data ?? [];
  const auswahl = gruppen.filter((g) => gewaehlt.includes(g.group_id));
  // Obergrenze: ein Gerät in zwei gewählten Gruppen zählt hier doppelt, der Server alarmiert es einmal.
  const erreichbar = auswahl.reduce((s, g) => s + g.reachable, 0);

  return (
    <Modal
      open={offen}
      title="Helfer alarmieren"
      mask={{ closable: false }}
      onCancel={schliessen}
      destroyOnHidden
      footer={
        <Knopfreihe fuss>
          <Button onClick={schliessen}>Abbrechen</Button>
          <Button
            type="primary"
            disabled={gewaehlt.length === 0}
            loading={ausloesen.isPending}
            onClick={() => ausloesen.mutate()}
          >
            Alarm auslösen
          </Button>
        </Knopfreihe>
      }
    >
      <Stapel abstand="md">
        <Textstufe als="p" ton="schwach">
          Die Geräte der gewählten Gruppen klingeln. „Komme“ und „Komme in X min“ melden das Gerät
          unbestätigt am Einsatz an.
        </Textstufe>
        {isNichtGeladen(erreichbarQ) ? (
          <SeitenFehler
            text="Gruppen nicht ladbar"
            ursache={erreichbarQ.error}
            laedt={erreichbarQ.isFetching}
            onWiederholen={() => void erreichbarQ.refetch()}
          />
        ) : erreichbarQ.isLoading ? (
          <SeitenSkeleton />
        ) : gruppen.length === 0 ? (
          <Alert
            type="info"
            showIcon
            title="Keine Gruppen"
            description="Gruppen legt die Leitung der Organisation unter Verwaltung → Helfergeräte an."
          />
        ) : (
          <Checkbox.Group
            value={gewaehlt}
            onChange={(v) => setGewaehlt(v as number[])}
            aria-label="Gruppen"
          >
            <Stapel abstand="xs">
              {gruppen.map((g) => (
                <Checkbox key={g.group_id} value={g.group_id} data-lfh="alarm-gruppe">
                  <Stapel als="span" richtung="zeile" abstand="sm" ausrichten="mitte" umbruch>
                    <span>{g.name}</span>
                    <MetaZeile>
                      <MetaZeile.Teil>
                        <MetaZeile.Zahl>{g.reachable}</MetaZeile.Zahl>
                        {' von '}
                        <MetaZeile.Zahl>{g.devices}</MetaZeile.Zahl>
                        {' erreichbar'}
                      </MetaZeile.Teil>
                    </MetaZeile>
                  </Stapel>
                </Checkbox>
              ))}
            </Stapel>
          </Checkbox.Group>
        )}
        {auswahl.length > 0 && erreichbar === 0 && (
          <Alert
            type="warning"
            showIcon
            title="Kein Gerät erreichbar"
            description="Der Alarm wird angelegt, klingelt aber nirgends. Auf anderem Weg nachfassen."
          />
        )}
        <Input.TextArea
          aria-label="Text zum Alarm"
          placeholder="Text zum Alarm (optional), z. B. Treffpunkt"
          value={text}
          maxLength={ALARM_TEXT_MAX}
          showCount
          autoSize={{ minRows: 2, maxRows: 5 }}
          onChange={(e) => setText(e.target.value)}
          // Platz für den Zähler, der sonst über den Knöpfen liegt.
          style={{ marginBottom: 'var(--lfh-luft-3)' }}
        />
        <SpeicherFehler fehler={ausloesen.error} titel="Nicht alarmiert" />
      </Stapel>
    </Modal>
  );
}
