import { App, Form, Switch } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Dayjs } from 'dayjs';
import { ZeitpunktEingabe } from '../anzeige/ZeitpunktEingabe';
import { stelleWiederHer } from '../api/aufbewahrung';
import { einsatzKeys, globalKeys } from '../api/queryKeys';
import type { WiederherstellenBody } from '../api/types';
import { ErfassungsModal } from '../components/Erfassung';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import { alsBackendZeit } from '../anzeige/zeitEingabe';
import { Feld } from '../components/instrument';
import { serverJetzt } from '../offline/serveruhr';

/**
 * „Wiederherstellen" während der Karenz als `ErfassungsModal`.
 *
 * Die neue Frist ist PFLICHT: sonst merkte der nächste Purge-Lauf den Einsatz sofort wieder
 * vor. Zwei Felder: Zeitpunkt und „unbegrenzt" (Schalter, Vorgabe AUS); ist er an, geht `null`
 * hinaus und der Zeitpunkt ist gesperrt.
 *
 * Keine `danger`-Rückfrage: Wiederherstellen ist umkehrbar und hebt eine Sperre auf. An einem
 * archivierten Einsatz (LLH-2635) verwirft es das Archiv und die Nachbereitung; das sagt ein
 * Satz unter der Frist (ein neues Archiv entsteht, sobald die Nachbereitung neu gesetzt ist).
 * Fehler (409, 422) stehen im Dialog mit dem Wortlaut des Servers, nicht im Toast; `mutateAsync`
 * lehnt ab, die Hülle lässt die Felder stehen. Montiert = offen, jede Öffnung hat eine frische
 * Mutation.
 */

interface WiederherstellenWerte {
  frist?: Dayjs | null;
  unbegrenzt?: boolean;
}

const FRIST_VERGANGEN = 'Die neue Frist muss in der Zukunft liegen';

/** Reiner Body-Bau — ohne Render prüfbar. */
function wiederherstellenBody(werte: WiederherstellenWerte): WiederherstellenBody {
  if (werte.unbegrenzt) return { retention_bis: null };
  if (!werte.frist) throw new Error('Frist fehlt');
  return { retention_bis: alsBackendZeit(werte.frist) };
}

interface WiederherstellenDialogProps {
  einsatzId: number;
  /** Anzeigename des Einsatzes im Titel (Einsatznummer oder Bezeichnung). */
  einsatzLabel: string;
  /** Der Einsatz ist archiviert (LLH-2635): Wiederherstellen verwirft das Archiv und die
   *  Nachbereitung. */
  archiviert?: boolean;
  onSchliessen: () => void;
}

export default function WiederherstellenDialog({
  einsatzId,
  einsatzLabel,
  archiviert = false,
  onSchliessen,
}: WiederherstellenDialogProps) {
  const qc = useQueryClient();
  const { message } = App.useApp();
  const [form] = Form.useForm<WiederherstellenWerte>();
  const unbegrenzt = Form.useWatch('unbegrenzt', form) === true;

  const mutation = useMutation({
    mutationFn: (body: WiederherstellenBody) => stelleWiederHer(einsatzId, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: globalKeys.aufbewahrung() });
      void qc.invalidateQueries({ queryKey: globalKeys.einsaetze() });
      void qc.invalidateQueries({ queryKey: einsatzKeys.einsatz(einsatzId) });
      void qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
      message.success('Einsatz wiederhergestellt');
    },
  });

  return (
    <ErfassungsModal<WiederherstellenWerte>
      offen
      titel={`${einsatzLabel} wiederherstellen`}
      form={form}
      initialValues={{ frist: null, unbegrenzt: false }}
      erfassenText="Wiederherstellen"
      laeuft={mutation.isPending}
      onErfassen={async (werte) => {
        await mutation.mutateAsync(wiederherstellenBody(werte));
      }}
      onFertig={onSchliessen}
      onAbbrechen={onSchliessen}
    >
      <Feld
        label="Neue Aufbewahrungsfrist"
        name="frist"
        extra={
          archiviert
            ? 'Hebt die Löschvormerkung auf, verwirft das Archiv und die Nachbereitung.'
            : 'Hebt die Löschvormerkung auf.'
        }
        rules={[
          {
            validator: (_, wert: Dayjs | null | undefined) => {
              if (form.getFieldValue('unbegrenzt')) return Promise.resolve();
              if (!wert) return Promise.reject(new Error('Zeitpunkt wählen oder „unbegrenzt“'));
              return wert.isAfter(serverJetzt())
                ? Promise.resolve()
                : Promise.reject(new Error(FRIST_VERGANGEN));
            },
          },
        ]}
        dependencies={['unbegrenzt']}
      >
        <ZeitpunktEingabe art="frist" disabled={unbegrenzt} style={{ width: '100%' }} />
      </Feld>
      <Feld label="Unbegrenzt aufbewahren" name="unbegrenzt" valuePropName="checked">
        <Switch />
      </Feld>
      <SpeicherFehler fehler={mutation.error} titel="Wiederherstellen fehlgeschlagen" />
    </ErfassungsModal>
  );
}
