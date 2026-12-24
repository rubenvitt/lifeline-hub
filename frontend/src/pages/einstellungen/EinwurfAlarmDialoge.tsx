import { Form, Input, Modal, Radio } from 'antd';
import { Feld, Stapel } from '../../components/instrument';
import { SpeicherFehler } from '../../components/SpeicherHinweis';
import { pflicht } from '../../components/pflichtRegel';
import { formatKalenderdatum, parseKalenderdatum } from '../../anzeige/kalenderdatum';
import { ALARM_PROFILE } from '../../api/einwurfZugaenge';
import { EINWURF_FREIGABE_STELLE_MAX } from '../../api/eingabegrenzen';
import type { AlarmProfil, EinwurfZugangAnzeige } from '../../api/types';
import { PROFIL_TEXT } from '../../einsatzvorschlag/einsatzvorschlagText';

// Dialoge eines Zugangs für Alarmmeldungen auf „Anbindungen“ (LLH-1192, Design-Doc D2 und D5):
// Profil wählen, Freigabe des Aufgabenträgers vermerken. Beide bleiben offen, solange gespeichert
// wird, und zeigen den Grund, wenn der Server ablehnt.

interface DialogGrund {
  laeuft: boolean;
  fehler: unknown;
  onAbbrechen: () => void;
}

/** „Profil ändern …“: wie der Absender seine Meldungen schickt. */
export function ProfilDialog({
  zugang,
  laeuft,
  fehler,
  onOk,
  onAbbrechen,
}: DialogGrund & {
  zugang: EinwurfZugangAnzeige | null;
  onOk: (z: EinwurfZugangAnzeige, profil: AlarmProfil) => void;
}) {
  const [form] = Form.useForm<{ profil: AlarmProfil }>();
  return (
    <Modal
      open={zugang != null}
      title={zugang ? `Profil von ${zugang.name}` : 'Profil'}
      okText="Profil übernehmen"
      cancelText="Abbrechen"
      okButtonProps={{ loading: laeuft }}
      cancelButtonProps={{ disabled: laeuft }}
      closable={!laeuft}
      mask={{ closable: false }}
      keyboard={!laeuft}
      onOk={() => {
        const profil = form.getFieldValue('profil') as AlarmProfil | undefined;
        if (zugang && profil) onOk(zugang, profil);
      }}
      onCancel={() => {
        if (!laeuft) onAbbrechen();
      }}
      destroyOnHidden
    >
      <div data-lfh="einwurf-profil-dialog">
        <Form form={form} layout="vertical" initialValues={{ profil: zugang?.profil }}>
          <Feld label="Profil" name="profil">
            <Radio.Group>
              <Stapel abstand="xxs">
                {ALARM_PROFILE.map((p) => (
                  <Radio key={p} value={p}>
                    {PROFIL_TEXT[p]}
                  </Radio>
                ))}
              </Stapel>
            </Radio.Group>
          </Feld>
        </Form>
        <SpeicherFehler fehler={fehler} titel="Profil nicht geändert" />
      </div>
    </Modal>
  );
}

/** Was der Freigabe-Dialog von seinem Gegenstand braucht. */
export interface MitFreigabe {
  name: string;
  freigabe?: { stelle: string; am: string } | null;
}

interface FreigabeWerte {
  stelle?: string;
  am?: string;
}

/**
 * „Freigabe vermerken …“: Stelle und Datum der Freigabe des Aufgabenträgers (G2). Das Datum als
 * Kalendertag, nie in der Zukunft; dieselbe Prüfung macht der Server.
 */
export function FreigabeDialog<Z extends MitFreigabe>({
  zugang,
  heute,
  laeuft,
  fehler,
  onOk,
  onAbbrechen,
}: DialogGrund & {
  /** Ein Einwurf-Zugang oder ein Adapter, der Alarme abruft (LLH-1193). */
  zugang: Z | null;
  /** Heutiger Kalendertag `YYYY-MM-DD` in der Anzeigezone. */
  heute: string;
  onOk: (z: Z, freigabe: { stelle: string; am: string }) => void;
}) {
  const [form] = Form.useForm<FreigabeWerte>();
  return (
    <Modal
      open={zugang != null}
      title={zugang ? `Freigabe für ${zugang.name}` : 'Freigabe'}
      okText="Freigabe vermerken"
      cancelText="Abbrechen"
      okButtonProps={{ loading: laeuft }}
      cancelButtonProps={{ disabled: laeuft }}
      closable={!laeuft}
      mask={{ closable: false }}
      keyboard={!laeuft}
      onOk={() => {
        void form.validateFields().then(
          (w) => {
            const r = parseKalenderdatum(w.am ?? '', heute);
            if (zugang && r.ok && r.datum)
              onOk(zugang, { stelle: (w.stelle ?? '').trim(), am: r.datum });
          },
          () => {
            // Der Grund steht am Feld.
          },
        );
      }}
      onCancel={() => {
        if (!laeuft) onAbbrechen();
      }}
      destroyOnHidden
    >
      <div data-lfh="einwurf-freigabe-dialog">
        <Form
          form={form}
          layout="vertical"
          initialValues={{
            stelle: zugang?.freigabe?.stelle ?? '',
            am: formatKalenderdatum(zugang?.freigabe?.am ?? heute),
          }}
        >
          <Feld
            label="Stelle"
            name="stelle"
            rules={[
              pflicht('Stelle', { whitespace: true }),
              {
                max: EINWURF_FREIGABE_STELLE_MAX,
                message: `Höchstens ${EINWURF_FREIGABE_STELLE_MAX} Zeichen`,
              },
            ]}
          >
            <Input placeholder="Leitstelle Musterkreis" maxLength={EINWURF_FREIGABE_STELLE_MAX} />
          </Feld>
          <Feld
            label="Freigegeben am"
            name="am"
            rules={[
              pflicht('Datum'),
              {
                validator: (_, w: string | undefined) => {
                  const r = parseKalenderdatum(w ?? '', heute);
                  return r.ok ? Promise.resolve() : Promise.reject(new Error(r.grund));
                },
              },
            ]}
          >
            <Input placeholder="TT.MM.JJJJ" data-schrift="kennung" />
          </Feld>
        </Form>
        <SpeicherFehler fehler={fehler} titel="Freigabe nicht vermerkt" />
      </div>
    </Modal>
  );
}
