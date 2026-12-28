import { isNichtGeladen } from '../../api/abrufZustand';
import { useState } from 'react';
import { Button, Popconfirm } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Augenbraue,
  Marke,
  MetaZeile,
  Paneel,
  Stapel,
  Textstufe,
  useRollen,
  WarnstufenHinweis,
} from '../../components/instrument';
import { Liste, ListenEintrag, ListenEintragMeta } from '../../components/Liste';
import { SeitenFehler } from '../../components/SeitenZustand';
import { SpeicherFehler } from '../../components/SpeicherHinweis';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
import { endHelferAlarm, loadHelferAlarme } from '../../api/helferAlarm';
import { einsatzKeys } from '../../api/queryKeys';
import type { AlarmEmpfaengerAnzeige, HelferAlarmAnzeige } from '../../api/types';
import {
  alarmZaehlung,
  ankunft,
  antwortText,
  erreicht,
  empfaengerSortiert,
  hatWiderspruch,
  zustellText,
} from './helferAlarmKern';
import HelferAlarmDialog from './HelferAlarmDialog';

interface Props {
  einsatzId: number;
  /** Auslösen und Beenden: `incident:helpers` am aktiven, selbst geführten Einsatz. */
  darf: boolean;
  /** Am Spiegel alarmiert die führende Instanz; hier steht dann nur der Hinweis. */
  spiegel: boolean;
}

/**
 * Paneel „Helfer-Alarm“ im Bereich Helfer (LLH-2567, ADR-0176): „Helfer alarmieren …“ und je Alarm
 * die Rückmeldungen. Live über `helfer` mit `helfer_alarm_id` (Auslösen, übergeben, gesehen,
 * zugestellt, Antwort, Ende). Beendete Alarme bleiben lesbar, auch nach dem Einsatzende; ihre
 * Empfänger klappen auf Wunsch auf.
 */
export default function HelferAlarmPaneel({ einsatzId, darf, spiegel }: Props) {
  const { token } = useRollen();
  const [dialogOffen, setDialogOffen] = useState(false);
  const alarmeQ = useQuery({
    queryKey: einsatzKeys.helferAlarme(einsatzId),
    queryFn: () => loadHelferAlarme(einsatzId),
  });
  const alarme = alarmeQ.data ?? [];
  const offen = alarme.filter((a) => a.ended_at == null).length;

  return (
    <Paneel
      titel="Helfer-Alarm"
      meta={offen > 0 ? `${offen} offen` : undefined}
      aktion={
        darf ? (
          <Button type="primary" onClick={() => setDialogOffen(true)}>
            Helfer alarmieren …
          </Button>
        ) : spiegel ? (
          <Marke>alarmiert die führende Instanz</Marke>
        ) : undefined
      }
      koerperPolster
      style={{ marginBlockEnd: token.margin }}
    >
      {isNichtGeladen(alarmeQ) ? (
        <SeitenFehler
          text="Alarme nicht ladbar"
          ursache={alarmeQ.error}
          laedt={alarmeQ.isFetching}
          onWiederholen={() => void alarmeQ.refetch()}
        />
      ) : alarme.length === 0 ? (
        <Textstufe ton="schwach">
          {alarmeQ.isLoading ? 'Lädt …' : 'Noch kein Alarm in diesem Einsatz.'}
        </Textstufe>
      ) : (
        <Stapel abstand="lg">
          {alarme.map((a) => (
            <AlarmBlock key={a.id} einsatzId={einsatzId} alarm={a} darf={darf} />
          ))}
        </Stapel>
      )}
      {darf && (
        <HelferAlarmDialog
          einsatzId={einsatzId}
          offen={dialogOffen}
          onSchliessen={() => setDialogOffen(false)}
        />
      )}
    </Paneel>
  );
}

function AlarmBlock({
  einsatzId,
  alarm,
  darf,
}: {
  einsatzId: number;
  alarm: HelferAlarmAnzeige;
  darf: boolean;
}) {
  const qc = useQueryClient();
  const { konventionen: konv } = useAnzeigeKonventionen();
  const laeuft = alarm.ended_at == null;
  const [aufgeklappt, setAufgeklappt] = useState(false);
  const beenden = useMutation({
    mutationFn: () => endHelferAlarm(einsatzId, alarm.id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: einsatzKeys.helferAlarme(einsatzId) }),
  });
  const z = alarmZaehlung(alarm.recipients);
  const zeigeEmpfaenger = laeuft || aufgeklappt;

  return (
    <section data-lfh="helfer-alarm" aria-label={`Alarm ${zeitKurz(alarm.triggered_at, konv)}`}>
      <Stapel abstand="sm">
        <Stapel richtung="zeile" abstand="sm" ausrichten="mitte" umbruch>
          <Augenbraue als="h3">{laeuft ? 'Alarm läuft' : 'Alarm beendet'}</Augenbraue>
          <MetaZeile>
            <MetaZeile.Teil>
              <MetaZeile.Zahl>{zeitKurz(alarm.triggered_at, konv)}</MetaZeile.Zahl>
            </MetaZeile.Teil>
            <MetaZeile.Teil>{`von ${alarm.triggered_by}`}</MetaZeile.Teil>
            <MetaZeile.Teil>{alarm.groups.join(', ')}</MetaZeile.Teil>
            {alarm.ended_at && (
              <MetaZeile.Teil>
                {'beendet '}
                <MetaZeile.Zahl>{zeitKurz(alarm.ended_at, konv)}</MetaZeile.Zahl>
              </MetaZeile.Teil>
            )}
          </MetaZeile>
          {laeuft && darf && (
            <Popconfirm
              title="Alarm beenden?"
              description="Die Geräte hören auf zu klingeln, weitere Antworten gehen nicht mehr ein."
              okText="Beenden"
              cancelText="Abbrechen"
              okButtonProps={{ danger: true }}
              onConfirm={() => beenden.mutate()}
            >
              <Button style={{ marginInlineStart: 'auto' }} loading={beenden.isPending}>
                Beenden …
              </Button>
            </Popconfirm>
          )}
        </Stapel>
        {alarm.text && <Textstufe als="p">{alarm.text}</Textstufe>}
        <MetaZeile aria-label="Rückmeldungen">
          <MetaZeile.Teil>
            <MetaZeile.Zahl>{z.kommen}</MetaZeile.Zahl> kommen
          </MetaZeile.Teil>
          <MetaZeile.Teil>
            <MetaZeile.Zahl>{z.kommenNicht}</MetaZeile.Zahl> kommen nicht
          </MetaZeile.Teil>
          <MetaZeile.Teil>
            <MetaZeile.Zahl>{z.ohneAntwort}</MetaZeile.Zahl> ohne Antwort
          </MetaZeile.Teil>
          <MetaZeile.Teil>
            <MetaZeile.Zahl>{z.nichtErreichbar}</MetaZeile.Zahl> nicht erreichbar
          </MetaZeile.Teil>
        </MetaZeile>
        <SpeicherFehler fehler={beenden.error} titel="Nicht beendet" />
        {!laeuft && alarm.recipients.length > 0 && (
          <Button
            type="link"
            style={{ alignSelf: 'flex-start', paddingInline: 0 }}
            aria-expanded={aufgeklappt}
            onClick={() => setAufgeklappt((x) => !x)}
          >
            {aufgeklappt ? 'Empfänger ausblenden' : 'Empfänger zeigen'}
          </Button>
        )}
        {zeigeEmpfaenger && alarm.recipients.length > 0 && (
          <Liste<AlarmEmpfaengerAnzeige>
            bordered
            size="small"
            dataSource={empfaengerSortiert(alarm.recipients)}
            rowKey={(r) => r.id}
            renderItem={(r) => {
              const an = ankunft(r);
              return (
                <ListenEintrag>
                  <ListenEintragMeta
                    title={
                      <Stapel als="span" richtung="zeile" abstand="sm" ausrichten="mitte" umbruch>
                        <span data-lfh="alarm-empfaenger-name">{r.name}</span>
                        {r.removed && <Marke data-lfh="alarm-empfaenger-entfernt">entfernt</Marke>}
                        {hatWiderspruch(r) && (
                          <WarnstufenHinweis ton="achtung">
                            Widerspruch: noch angemeldet
                          </WarnstufenHinweis>
                        )}
                      </Stapel>
                    }
                    description={
                      <MetaZeile aria-label="Stand">
                        {(r.response || erreicht(r)) && (
                          <MetaZeile.Teil>{antwortText(r)}</MetaZeile.Teil>
                        )}
                        {an && (
                          <MetaZeile.Teil>
                            {'da gegen '}
                            <MetaZeile.Zahl>{zeitKurz(an, konv)}</MetaZeile.Zahl>
                          </MetaZeile.Teil>
                        )}
                        {/* Wer antwortete, hat den Alarm; der Zustellweg sagt dann nichts mehr. */}
                        {!r.response && <MetaZeile.Teil>{zustellText(r)}</MetaZeile.Teil>}
                        {r.joined && r.response !== 'not_coming' && (
                          <MetaZeile.Teil>angemeldet</MetaZeile.Teil>
                        )}
                      </MetaZeile>
                    }
                  />
                </ListenEintrag>
              );
            }}
          />
        )}
      </Stapel>
    </section>
  );
}
