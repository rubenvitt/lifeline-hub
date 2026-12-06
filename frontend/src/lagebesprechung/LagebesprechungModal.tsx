import { Button, Collapse, Form, Input, Space } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Dayjs } from 'dayjs';
import { useState } from 'react';
import { ZeitpunktEingabe } from '../anzeige/ZeitpunktEingabe';
import { Feld } from '../components/instrument';
import { einsatzKeys } from '../api/queryKeys';
import { LAGEBESPRECHUNG_ENTSCHLUSS_MAX } from '../api/eingabegrenzen';
import { lagebesprechungAbschliessen } from '../api/lagebesprechung';
import type {
  Lagebesprechung,
  LagebesprechungAbschlussBody,
  LagebesprechungStand,
} from '../api/types';
import { serverJetzt } from '../offline/serveruhr';
import { ErfassungsModal } from '../components/Erfassung';
import { ereignisZukunft } from '../components/ungewoehnlich';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import { schnellwahlAuswahl, schnellwahlZeit } from '../anzeige/zeitSchnellwahl';
import { zeichenGrenze, zeichenRegel } from '../components/zeichenGrenze';
import {
  abschlussBody,
  abschlussVorbelegung,
  eigeneLagebesprechung,
  naechsteNachBesprechung,
  terminBezug,
  type AbschlussFormWerte,
} from './lagebesprechungAbschluss';
import { pflicht } from '../components/pflichtRegel';

/** Teilmenge der geteilten Schnellwahl (+30/+60/+120). */
const SCHNELLWAHL = schnellwahlAuswahl([30, 60, 120]);
const NAECHSTE_ZU_FRUEH =
  'Die nächste Lagebesprechung muss nach dem Zeitpunkt der Besprechung liegen';

interface LagebesprechungModalProps {
  einsatzId: number;
  /** Stand beim Öffnen — die Seite montiert die Maske erst, wenn er da ist. */
  stand: LagebesprechungStand;
  /** Nach erfolgreichem POST, vor dem Schließen. `undefined` = Antwort trug eine fremde Zeile. */
  onAbgeschlossen: (eigene: Lagebesprechung | undefined) => void;
  onSchliessen: () => void;
}

/**
 * „Lagebesprechung abschließen" auf `ErfassungsModal`.
 *
 * Zwei sichtbare Felder — Entschluss (Pflicht) und nächster Termin mit Schnellwahl —, der
 * Zeitpunkt unter „Weitere Angaben". `forceRender` ist TRAGEND: nur so kommt der Zeitpunkt
 * zugeklappt in `onFinish` an, und nur mit ihm lässt sich die POST-Antwort der eigenen Anfrage
 * zuordnen (`eigeneLagebesprechung`).
 *
 * Zeiten sind Zeitpunkte; Felder zeigen und lesen die Anzeigezone (`ZeitpunktEingabe`, LFH-692).
 *
 * Montiert = offen: `useState` friert Vorbelegung und Vergleichsbasis beim ÖFFNEN ein, obwohl
 * `stand` live invalidiert wird, und jede Öffnung hat eine frische Mutation. Fehler des POST
 * stehen IM Modal; Erfolg quittiert der Aufrufer per Toast.
 */
export default function LagebesprechungModal({
  einsatzId,
  stand,
  onAbgeschlossen,
  onSchliessen,
}: LagebesprechungModalProps) {
  const qc = useQueryClient();
  const [vorbelegung] = useState(() =>
    abschlussVorbelegung(stand.naechste_lagebesprechung_at, serverJetzt()),
  );
  const [form] = Form.useForm<AbschlussFormWerte>();
  // Kontrolliert, damit ein zurückgehaltener Druck den Zeitpunkt aufklappt (LLH-2468).
  const [weitereOffen, setWeitereOffen] = useState(false);

  const mutation = useMutation({
    mutationFn: (body: LagebesprechungAbschlussBody) =>
      lagebesprechungAbschliessen(einsatzId, body),
    onSuccess: (antwort, body) => {
      // Der Prefix trifft auch den Verlauf. `einsatz` ist Hygiene für den eigenen Schirm: das
      // Live-Ereignis `einsatz` (LFH-555) kommt nur bei geändertem Termin und erst über den Strom.
      void qc.invalidateQueries({ queryKey: einsatzKeys.lagebesprechung(einsatzId) });
      void qc.invalidateQueries({ queryKey: einsatzKeys.einsatz(einsatzId) });
      onAbgeschlossen(eigeneLagebesprechung(antwort, body));
    },
  });

  return (
    <ErfassungsModal<AbschlussFormWerte>
      offen
      titel="Lagebesprechung abschließen"
      form={form}
      initialValues={{ naechste: vorbelegung.naechste, abgehalten: vorbelegung.abgehalten }}
      erfassenText="Abschließen"
      laeuft={mutation.isPending}
      onErfassen={async (werte) => {
        // `stand` ist hier die LIVE-Prop, nicht die eingefrorene Vorbelegung: nur so erkennt
        // `abschlussBody` einen inzwischen fremd gesetzten oder gelöschten Termin.
        await mutation.mutateAsync(
          abschlussBody(werte, vorbelegung, serverJetzt(), stand.naechste_lagebesprechung_at),
        );
      }}
      onPruefungGescheitert={(felder) => {
        if (felder.includes('abgehalten')) setWeitereOffen(true);
      }}
      // Ein Zeitpunkt in der Zukunft ist ungewöhnlich, nicht verboten (LLH-2468).
      ungewoehnlich={{ felder: { abgehalten: ereignisZukunft }, verb: 'abschließen' }}
      onFertig={onSchliessen}
      onAbbrechen={onSchliessen}
    >
      <Feld
        label="Entschluss"
        name="entschluss"
        rules={[
          pflicht('Entschluss', { whitespace: true }),
          zeichenRegel(LAGEBESPRECHUNG_ENTSCHLUSS_MAX, 'Entschluss'),
        ]}
      >
        <Input.TextArea
          rows={3}
          placeholder="z. B. Lage unverändert, Maßnahmen fortführen"
          count={zeichenGrenze(LAGEBESPRECHUNG_ENTSCHLUSS_MAX)}
        />
      </Feld>
      <Feld
        label="Nächste Lagebesprechung"
        name="naechste"
        // Clientseitiger Spiegel des 422; `dependencies`, damit ein verschobener Zeitpunkt den Termin
        // neu prüft. Ein leeres Feld ist zulässig.
        dependencies={['abgehalten']}
        rules={[
          ({ getFieldValue }) => ({
            validator: (_, wert: Dayjs | null | undefined) =>
              naechsteNachBesprechung(wert, getFieldValue('abgehalten'), serverJetzt())
                ? Promise.resolve()
                : Promise.reject(new Error(NAECHSTE_ZU_FRUEH)),
          }),
        ]}
        // Die Schnellwahl belegt DENSELBEN Wert vor, sie steht im selben `Form.Item` (Budget bleibt
        // zwei). Echte `Button` ohne `size`, sie erben die Dichte-Staffel.
        extra={
          <Space wrap>
            {SCHNELLWAHL.map((s) => (
              <Button
                key={s.label}
                onClick={() =>
                  form.setFieldValue(
                    'naechste',
                    // Ab dem SPÄTEREN von Zeitpunkt und jetzt: ein künftiger Zeitpunkt verhindert das 422, ein
                    // zurückliegender lässt „+1 h" nicht in der Vergangenheit landen.
                    schnellwahlZeit(
                      terminBezug(form.getFieldValue('abgehalten'), serverJetzt()),
                      s.minuten,
                    ),
                  )
                }
              >
                {s.label}
              </Button>
            ))}
            <Button onClick={() => form.setFieldValue('naechste', null)}>kein Termin</Button>
          </Space>
        }
      >
        <ZeitpunktEingabe art="frist" placeholder="kein Termin" style={{ width: '100%' }} />
      </Feld>
      <Collapse
        ghost
        activeKey={weitereOffen ? ['weitere'] : []}
        onChange={(keys) => setWeitereOffen(keys.includes('weitere'))}
        items={[
          {
            key: 'weitere',
            label: 'Weitere Angaben',
            forceRender: true,
            children: (
              <Feld label="Zeitpunkt der Besprechung" name="abgehalten" abstand="ohne">
                {/* Leer gilt der Zeitpunkt des Abschließens (`abschlussBody`). */}
                {/* Den Abstand nennt die Hülle unter dem Feld (`ungewoehnlich`, LLH-2468). */}
                <ZeitpunktEingabe
                  art="ereignis"
                  ohneZukunftHinweis
                  placeholder="jetzt"
                  style={{ width: '100%' }}
                />
              </Feld>
            ),
          },
        ]}
      />
      <SpeicherFehler fehler={mutation.error} titel="Abschluss fehlgeschlagen" />
    </ErfassungsModal>
  );
}
