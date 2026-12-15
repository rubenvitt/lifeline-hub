import { Alert, Button, Form, Input } from 'antd';
import type { Dayjs } from 'dayjs';
import { useState } from 'react';
import { INFOTELEFON_KURZ_MAX, INFOTELEFON_NOTIZ_MAX } from '../api/eingabegrenzen';
import type { AnrufAenderung } from '../api/infotelefon';
import type { InfotelefonAnliegen, InfotelefonAnruf } from '../api/types';
import { ZeitpunktEingabe } from '../anzeige/ZeitpunktEingabe';
import { alsBackendZeit, alsZeitpunkt } from '../anzeige/zeitEingabe';
import { ErfassungsModal, type Speicherung } from '../components/Erfassung';
import { Feld, useRollen } from '../components/instrument';
import { pflicht } from '../components/pflichtRegel';
import { Select } from '../components/Select';
import { ereignisZukunft } from '../components/ungewoehnlich';
import { zeichenGrenze, zeichenRegel } from '../components/zeichenGrenze';
import { ANLIEGEN_LABEL, ANLIEGEN_REIHENFOLGE } from './labels';

/**
 * „Anruf bearbeiten“ (LLH-2311, Entwurf `/mnt/project-files/LLH-2311/entwurf.md` D2, D5, D6): die
 * Felder der Erfassung, vorbelegt mit dem Anruf, auf der Erfassungshülle wie „Nachricht
 * bearbeiten“ im Chat. Der Status bleibt bei der Statuswahl.
 *
 * - **Fassung:** Der Dialog merkt sich beim Öffnen den Anruf (`basis`) und schickt dessen Fassung
 *   mit. Kommt über das Live-Ereignis eine neuere an (oder antwortet der Server 409), steht über
 *   den Feldern „Inzwischen von … geändert“ mit dem Ausweg „Neuen Stand übernehmen“; bis dahin
 *   lehnt der Server jedes Speichern ab, nichts wird überschrieben.
 * - **Uhrzeit:** Unberührt geht der gespeicherte Wert zurück, nicht seine Umrechnung über den
 *   Picker: sonst entstünde eine Fassung, die sich nur in der Schreibweise unterscheidet.
 * - **Rückrufnummer:** Pflicht, solange der Rückruf offen steht (sonst 422 am Server).
 * - Ein Zeitpunkt in der Zukunft ist ungewöhnlich, nicht verboten (LLH-2468), wie beim Erfassen.
 */
interface Werte {
  anliegen: InfotelefonAnliegen;
  notiz?: string;
  anrufer_name?: string;
  rueckruf?: string;
  eingang?: Dayjs;
}

function vorbelegung(a: InfotelefonAnruf): Werte {
  return {
    anliegen: a.anliegen,
    notiz: a.notiz ?? '',
    anrufer_name: a.anrufer_name ?? '',
    rueckruf: a.rueckruf ?? '',
    eingang: alsZeitpunkt(a.eingang_at),
  };
}

/** Body des PATCH aus den Werten und der Fassung, auf der die Person gearbeitet hat. */
export function aenderungAus(w: Werte, basis: InfotelefonAnruf): AnrufAenderung {
  const vorher = alsZeitpunkt(basis.eingang_at);
  const eingangUnveraendert =
    w.eingang == null || (vorher != null && w.eingang.valueOf() === vorher.valueOf());
  return {
    anliegen: w.anliegen,
    notiz: w.notiz?.trim() ?? '',
    anrufer_name: w.anrufer_name?.trim() ?? '',
    rueckruf: w.rueckruf?.trim() ?? '',
    eingang_at: eingangUnveraendert ? basis.eingang_at : alsBackendZeit(w.eingang!),
    fassung: basis.fassung,
  };
}

export default function AnrufBearbeiten({
  anruf,
  onSpeichern,
  onSchliessen,
  speicherung,
}: {
  /** Der Anruf in seinem jüngsten bekannten Stand (live aus der Liste). */
  anruf: InfotelefonAnruf;
  /** Muss bei Ablehnung ablehnen (`mutateAsync`), sonst schließt die Hülle. */
  onSpeichern: (aenderung: AnrufAenderung) => Promise<unknown>;
  onSchliessen: () => void;
  speicherung: Speicherung;
}) {
  const [form] = Form.useForm<Werte>();
  const { token } = useRollen();
  const [basis, setBasis] = useState(anruf);
  const ueberholt = anruf.fassung !== basis.fassung;

  return (
    <ErfassungsModal<Werte>
      offen
      titel="Anruf bearbeiten"
      form={form}
      initialValues={vorbelegung(basis)}
      erfassenText="Speichern"
      laeuft={speicherung.isPending}
      speicherung={speicherung}
      speicherFehlerTitel="Anruf nicht gespeichert"
      ungewoehnlich={{ felder: { eingang: ereignisZukunft }, verb: 'speichern' }}
      onErfassen={(w) => onSpeichern(aenderungAus(w, basis))}
      onFertig={onSchliessen}
      onAbbrechen={onSchliessen}
    >
      {ueberholt && (
        <Alert
          type="warning"
          showIcon
          title={
            anruf.bearbeitet_von_name
              ? `Inzwischen von ${anruf.bearbeitet_von_name} geändert`
              : 'Inzwischen geändert'
          }
          action={
            <Button
              size="small"
              onClick={() => {
                speicherung.reset();
                setBasis(anruf);
                form.setFieldsValue(vorbelegung(anruf));
              }}
            >
              Neuen Stand übernehmen
            </Button>
          }
          style={{ marginBottom: token.margin }}
        />
      )}
      <Feld label="Anliegen" name="anliegen" rules={[pflicht('Anliegen')]}>
        <Select
          options={ANLIEGEN_REIHENFOLGE.map((a) => ({ value: a, label: ANLIEGEN_LABEL[a] }))}
        />
      </Feld>
      <Feld
        label="Notiz zum Anruf"
        name="notiz"
        rules={[zeichenRegel(INFOTELEFON_NOTIZ_MAX, 'Notiz')]}
      >
        <Input.TextArea
          autoSize={{ minRows: 2, maxRows: 8 }}
          count={zeichenGrenze(INFOTELEFON_NOTIZ_MAX)}
        />
      </Feld>
      <Feld label="Name" name="anrufer_name">
        <Input maxLength={INFOTELEFON_KURZ_MAX} />
      </Feld>
      <Feld
        label="Rückrufnummer"
        name="rueckruf"
        rules={[
          {
            required: basis.status === 'offen',
            whitespace: true,
            message: 'Rückrufnummer fehlt',
          },
        ]}
      >
        <Input maxLength={INFOTELEFON_KURZ_MAX} />
      </Feld>
      <Feld label="Uhrzeit" name="eingang" rules={[pflicht('Uhrzeit')]}>
        <ZeitpunktEingabe
          art="ereignis"
          ohneZukunftHinweis
          allowClear={false}
          style={{ width: '100%' }}
        />
      </Feld>
    </ErfassungsModal>
  );
}
