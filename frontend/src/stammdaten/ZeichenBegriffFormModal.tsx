import { Button, Collapse, Form, Input, Modal } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ErfassungsModal } from '../components/Erfassung';
import { Feld, Knopfreihe, Stapel, Textstufe } from '../components/instrument';
import { Select } from '../components/Select';
import { MASKE_HAELT_FOKUS } from '../components/maskeHaeltFokus';
import { pflicht } from '../components/pflichtRegel';
import { globalKeys } from '../api/queryKeys';
import {
  ersetzeZeichenBegriff,
  legeZeichenBegriffAn,
  type ZeichenBegriffEingabe,
} from '../api/zeichenBegriffe';
import type { ZeichenBegriff } from '../api/types';
import FreiesZeichenPicker, {
  ZeichenAufPlatte,
  hatZeichen,
  type ZeichenEntwurf,
} from '../pages/lagekarte/FreiesZeichenPicker';
import { freiesZeichen } from '../zeichen/freiesZeichen';
import { orgSpec, wortkatalog } from '../zeichen/wortkatalog';

/** Grenzen wie am Server (`src/zeichen_begriff/mod.rs`). */
export const KUERZEL_MAX = 20;
export const NAME_MAX = 100;
export const BESCHREIBUNG_MAX = 100;
export const SUCHWOERTER_MAX = 10;
export const SUCHWORT_MAX = 40;

const VORSCHAU = 64;

interface FormWerte {
  kuerzel: string;
  name: string;
  zeichen_spec: string | null;
  suchwoerter?: string[];
  beschreibung?: string;
}

/**
 * Das Zeichen eines Begriffs: Vorschau, Vorlage aus dem festen Katalog und der Zeichen-Picker im
 * eigenen Dialog (bis LLH-2578 den Baukasten bringt). Gesteuert über `value`/`onChange` am `Feld`.
 */
function ZeichenWahl({
  value,
  onChange,
}: {
  value?: string | null;
  onChange?: (spec: string | null) => void;
}) {
  const [pickerOffen, setPickerOffen] = useState(false);
  const [entwurf, setEntwurf] = useState<ZeichenEntwurf>({ zeichen_spec: value ?? null });
  const vorlagen = useMemo(
    () =>
      wortkatalog().map((e) => ({
        value: e.id,
        label: `${e.kuerzel} · ${e.name}`,
      })),
    [],
  );
  const zeichnet = value ? orgSpec(value) != null : false;
  return (
    <Stapel richtung="zeile" abstand="md" ausrichten="start">
      <span data-lfh="zeichen-begriff-vorschau">
        {value && zeichnet ? (
          <ZeichenAufPlatte
            drawing={freiesZeichen({ zeichen_spec: value }).drawing}
            size={VORSCHAU}
          />
        ) : (
          <span
            style={{
              display: 'flex',
              width: VORSCHAU,
              height: VORSCHAU,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Textstufe stufe="textKlein" ton="gedaempft">
              —
            </Textstufe>
          </span>
        )}
      </span>
      <Stapel abstand="xs" wachsen>
        <Select
          aria-label="Vorlage aus dem Katalog"
          placeholder="Vorlage: RTW, LF, BtS …"
          value={null}
          options={vorlagen}
          onChange={(id: string) => {
            const e = wortkatalog().find((k) => k.id === id);
            if (e) onChange?.(e.zeichenSpec);
          }}
        />
        <Button
          onClick={() => {
            setEntwurf({ zeichen_spec: value ?? null });
            setPickerOffen(true);
          }}
          style={{ alignSelf: 'flex-start' }}
        >
          Zeichen wählen …
        </Button>
      </Stapel>
      <Modal
        open={pickerOffen}
        title="Zeichen wählen"
        onCancel={() => setPickerOffen(false)}
        mask={{ closable: false }}
        wrapProps={MASKE_HAELT_FOKUS}
        destroyOnHidden
        footer={
          <Knopfreihe fuss>
            <Button onClick={() => setPickerOffen(false)}>Abbrechen</Button>
            <Button
              type="primary"
              disabled={!hatZeichen(entwurf)}
              onClick={() => {
                if (!hatZeichen(entwurf)) return;
                onChange?.(entwurf.zeichen_spec);
                setPickerOffen(false);
              }}
            >
              Übernehmen
            </Button>
          </Knopfreihe>
        }
      >
        <FreiesZeichenPicker
          wert={entwurf}
          onChange={setEntwurf}
          onAbsenden={(spec) => {
            onChange?.(spec.zeichen_spec);
            setPickerOffen(false);
          }}
          mitBezeichnung={false}
        />
      </Modal>
    </Stapel>
  );
}

/** Ein eigener Begriff der Organisation im Wortkatalog der Zeichen (LLH-2579). */
export default function ZeichenBegriffFormModal({
  offen,
  begriff,
  onClose,
}: {
  offen: boolean;
  begriff: ZeichenBegriff | null;
  onClose: () => void;
}) {
  const [form] = Form.useForm<FormWerte>();
  const qc = useQueryClient();

  // VORBELEGUNG, kein Zurücksetzen — Begründung in `FahrzeugFormModal`.
  useEffect(() => {
    if (!offen || !begriff) return;
    form.setFieldsValue({
      kuerzel: begriff.kuerzel,
      name: begriff.name,
      zeichen_spec: begriff.zeichen_spec,
      suchwoerter: [...begriff.suchwoerter],
      beschreibung: begriff.beschreibung ?? undefined,
    });
  }, [offen, begriff, form]);

  const mutation = useMutation({
    mutationFn: (werte: FormWerte) => {
      const daten: ZeichenBegriffEingabe = {
        kuerzel: werte.kuerzel.trim(),
        name: werte.name.trim(),
        suchwoerter: (werte.suchwoerter ?? []).map((w) => w.trim()).filter(Boolean),
        beschreibung: werte.beschreibung?.trim() || null,
        zeichen_spec: werte.zeichen_spec ?? '',
      };
      return begriff ? ersetzeZeichenBegriff(begriff.id, daten) : legeZeichenBegriffAn(daten);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: globalKeys.zeichenBegriffe() });
    },
  });

  return (
    <ErfassungsModal<FormWerte>
      offen={offen}
      titel={begriff ? 'Begriff bearbeiten' : 'Begriff anlegen'}
      form={form}
      erfassenText={begriff ? 'Speichern' : 'Anlegen'}
      laeuft={mutation.isPending}
      speicherung={mutation}
      initialValues={{ zeichen_spec: null, suchwoerter: [] }}
      // Der Formularspeicher statt der `onFinish`-Werte: Suchwörter und Beschreibung sind ohne
      // Aufklappen nicht montiert, der PUT ersetzt aber den ganzen Begriff (wie `EtbBausteinFormModal`).
      onErfassen={() => mutation.mutateAsync(form.getFieldsValue(true))}
      onFertig={onClose}
      onAbbrechen={onClose}
    >
      <Stapel richtung="zeile" abstand="md">
        <Feld
          label="Kürzel"
          name="kuerzel"
          zeile="kurz"
          rules={[pflicht('Kürzel', { whitespace: true }), { max: KUERZEL_MAX }]}
        >
          <Input placeholder="GW-San" maxLength={KUERZEL_MAX} />
        </Feld>
        <Feld
          label="Name"
          name="name"
          zeile="voll"
          rules={[pflicht('Name', { whitespace: true }), { max: NAME_MAX }]}
        >
          <Input placeholder="Gerätewagen Sanität" maxLength={NAME_MAX} />
        </Feld>
      </Stapel>
      <Feld
        label="Zeichen"
        name="zeichen_spec"
        rules={[
          {
            validator: (_, v: string | null) =>
              v && orgSpec(v) ? Promise.resolve() : Promise.reject(new Error('Zeichen wählen')),
          },
        ]}
      >
        <ZeichenWahl />
      </Feld>
      <Collapse
        ghost
        style={{ marginInline: 'calc(-1 * var(--lfh-luft-2))' }}
        items={[
          {
            key: 'weitere',
            label: 'Weitere Angaben',
            children: (
              <>
                <Feld
                  label="Suchwörter (optional)"
                  name="suchwoerter"
                  rules={[
                    {
                      validator: (_, v: string[] | undefined) => {
                        if ((v?.length ?? 0) > SUCHWOERTER_MAX) {
                          return Promise.reject(
                            new Error(`Höchstens ${SUCHWOERTER_MAX} Suchwörter`),
                          );
                        }
                        if (v?.some((w) => w.trim().length > SUCHWORT_MAX)) {
                          return Promise.reject(
                            new Error(`Ein Suchwort hat höchstens ${SUCHWORT_MAX} Zeichen`),
                          );
                        }
                        return Promise.resolve();
                      },
                    },
                  ]}
                >
                  <Select
                    mode="tags"
                    open={false}
                    suffix={null}
                    tokenSeparators={[',']}
                    placeholder="Sanitätsdienst, Gerätewagen"
                  />
                </Feld>
                <Feld
                  label="Beschreibung (optional)"
                  name="beschreibung"
                  rules={[{ max: BESCHREIBUNG_MAX }]}
                >
                  <Input placeholder="Fahrzeug · Sanität · HiOrg" maxLength={BESCHREIBUNG_MAX} />
                </Feld>
              </>
            ),
          },
        ]}
      />
    </ErfassungsModal>
  );
}
