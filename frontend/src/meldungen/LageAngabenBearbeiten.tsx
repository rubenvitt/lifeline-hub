import { App, Button, Form, Input, Space, theme } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ETB_INHALT_MAX, MELDUNG_LAGE_ORT_MAX } from '../api/eingabegrenzen';
import { korrigiereMeldung } from '../api/meldungen';
import { einsatzKeys } from '../api/queryKeys';
import type { LageMeldung, MeldungKorrekturPatch } from '../api/types';
import { EinsatzOrtsfeld } from '../anzeige/EinsatzOrtsfeld';
import type { OrtsfeldWert } from '../anzeige/Ortsfeld';
import { ortFelder, ortRegeln, ortsfeldAusGespeichert } from '../anzeige/ortsfeldFormular';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import { zeichenGrenze, zeichenRegel } from '../components/zeichenGrenze';
import { istLeer, lageAenderung } from './meldungKorrekturKern';
import { Feld } from '../components/instrument';

interface Props {
  einsatzId: number;
  /** Die Lagemeldung, wie die Lage sie zeigt: `text` ist der eigene Lage-Text oder der Wortlaut. */
  lage: Pick<LageMeldung, 'meldung_id' | 'meldung_lfd_nr' | 'text' | 'lat' | 'lon' | 'ort'>;
  /** Gespeichert, ohne Änderung bestätigt oder abgebrochen. */
  onFertig: () => void;
}

interface FormWerte {
  text: string;
  ort?: OrtsfeldWert;
}

/**
 * Lage-Text und Verortung einer Meldung in der Lage nachträglich setzen, ändern oder leeren
 * (LLH-1066, design.md D6, D9): in der Zeile der Seite Lagemeldungen und im Inspector der
 * Lagekarte. Schreibt über die Korrektur der Meldung (`PATCH …/reports/{mid}`), also mit
 * Schreibrecht und Freigabe Meldungen; die Aufrufer zeigen den Knopf nur dann. Ein geänderter
 * Text ist für die Lage wieder neu, ein versetzter Ort nicht. Eine Ablehnung steht im Formular.
 *
 * Kartenmuster bis zum Baustein „Bearbeiten in der Ansicht“ (LLH-1022): **später auf Baustein
 * umstellen**.
 */
export default function LageAngabenBearbeiten({ einsatzId, lage, onFertig }: Props) {
  const { token } = theme.useToken();
  const [form] = Form.useForm<FormWerte>();
  const qc = useQueryClient();
  const { message } = App.useApp();
  const speichern = useMutation({
    mutationFn: (aenderung: MeldungKorrekturPatch) =>
      korrigiereMeldung(einsatzId, lage.meldung_id, aenderung),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: einsatzKeys.lagemeldungen(einsatzId) });
      void qc.invalidateQueries({ queryKey: einsatzKeys.meldungen(einsatzId) });
      void qc.invalidateQueries({ queryKey: einsatzKeys.modulZaehler(einsatzId) });
      message.success(`Lage-Angaben zu Meldung #${lage.meldung_lfd_nr} gespeichert`);
      onFertig();
    },
  });

  const absenden = (w: FormWerte) => {
    const aenderung = lageAenderung(lage, { text: w.text ?? '', ort: ortFelder(w.ort) });
    if (istLeer(aenderung)) {
      onFertig();
      return;
    }
    speichern.mutate(aenderung);
  };
  const abbrechen = () => {
    if (!speichern.isPending) onFertig();
  };

  return (
    <Form<FormWerte>
      form={form}
      layout="vertical"
      initialValues={{
        text: lage.text,
        ort: ortsfeldAusGespeichert(lage.ort, lage.lat, lage.lon),
      }}
      onFinish={absenden}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          abbrechen();
        }
      }}
      aria-label={`Lage-Angaben zu Meldung #${lage.meldung_lfd_nr}`}
      style={{ width: '100%' }}
    >
      <Feld name="text" label="Lage-Text" rules={[zeichenRegel(ETB_INHALT_MAX, 'Lage-Text')]}>
        {/* Leer gilt der Wortlaut: der Platzhalter sagt es, wie „jetzt“ an der Ereigniszeit. */}
        <Input.TextArea
          aria-label="Lage-Text"
          rows={3}
          placeholder="Wortlaut der Meldung"
          count={zeichenGrenze(ETB_INHALT_MAX)}
        />
      </Feld>
      <Feld name="ort" label="Ort" rules={ortRegeln(MELDUNG_LAGE_ORT_MAX, 'Ort')}>
        <EinsatzOrtsfeld
          einsatzId={einsatzId}
          etikett="Ort der Lagemeldung"
          exclude={`lagemeldung:${lage.meldung_id}`}
          count={zeichenGrenze(MELDUNG_LAGE_ORT_MAX)}
        />
      </Feld>
      {speichern.error != null && (
        <div style={{ marginBottom: token.margin }}>
          <SpeicherFehler fehler={speichern.error} />
        </div>
      )}
      <Space style={{ justifyContent: 'flex-end', width: '100%' }} wrap>
        <Button onClick={abbrechen} disabled={speichern.isPending}>
          Abbrechen
        </Button>
        <Button type="primary" htmlType="submit" loading={speichern.isPending}>
          Speichern
        </Button>
      </Space>
    </Form>
  );
}
