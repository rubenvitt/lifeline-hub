import { Button, Collapse, Form, Input } from 'antd';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ErfassungsModal } from '../components/Erfassung';
import { Feld, Stapel, Textstufe } from '../components/instrument';
import { Select } from '../components/Select';
import { pflicht } from '../components/pflichtRegel';
import { globalKeys } from '../api/queryKeys';
import {
  ersetzeZeichenBegriff,
  legeZeichenBegriffAn,
  type ZeichenBegriffEingabe,
} from '../api/zeichenBegriffe';
import type { ZeichenBegriff } from '../api/types';
import EigenesZeichenDialog from '../pages/lagekarte/EigenesZeichenDialog';
import { ZeichenAufPlatte } from '../pages/lagekarte/zeichenKachel';
import { freiesZeichen } from '../zeichen/freiesZeichen';
import { eintragZuId, orgSpec, searchZeichen, wortkatalog } from '../zeichen/wortkatalog';

/** Grenzen wie am Server (`crates/lifeline-fachmodule/src/zeichen_begriff/mod.rs`). */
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
 * Das Zeichen eines Begriffs: Vorschau, Vorlage aus dem festen Katalog und der Baukasten „Eigenes
 * Zeichen“ (LLH-2578) zum Anpassen. Gesteuert über `value`/`onChange` am `Feld`.
 */
function ZeichenWahl({
  value,
  onChange,
}: {
  value?: string | null;
  onChange?: (spec: string | null) => void;
}) {
  const [baukastenOffen, setBaukastenOffen] = useState(false);
  const quelle = useRef<'maus' | 'touch'>('maus');
  // Ohne Begriff die Kurzliste der Schnellwahl, mit Begriff dieselbe Suche über den ganzen Katalog
  // der Bibliothek (LLH-2650), ohne die eigenen Begriffe, um die es hier geht.
  const [suche, setSuche] = useState('');
  const vorlagen = useMemo(
    () =>
      (suche.trim() ? searchZeichen(suche) : wortkatalog()).map((e) => ({
        value: e.id,
        label: e.kuerzel === e.name ? e.name : `${e.kuerzel} · ${e.name}`,
      })),
    [suche],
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
          showSearch={{ filterOption: false, onSearch: setSuche }}
          onChange={(id: string) => {
            const e = eintragZuId(id);
            if (e) onChange?.(e.zeichenSpec);
            setSuche('');
          }}
        />
        <Button
          onPointerDown={(e) => {
            quelle.current = e.pointerType === 'mouse' ? 'maus' : 'touch';
          }}
          onClick={() => setBaukastenOffen(true)}
          style={{ alignSelf: 'flex-start' }}
        >
          Zeichen wählen …
        </Button>
      </Stapel>
      <EigenesZeichenDialog
        offen={baukastenOffen}
        vorlage={value ?? null}
        zweck="tauschen"
        quelle={quelle.current}
        onFertig={(spec) => {
          onChange?.(spec);
          setBaukastenOffen(false);
        }}
        onAbbrechen={() => setBaukastenOffen(false)}
      />
    </Stapel>
  );
}

/**
 * Vorbelegung beim Anlegen aus einem gesetzten Zeichen (LLH-2593): das Zeichen, dazu was sich aus
 * ihm ablesen lässt. Name bleibt leer, den tippt der Mensch.
 */
export interface ZeichenBegriffVorlage {
  zeichen_spec: string;
  kuerzel?: string;
  beschreibung?: string;
}

/** Ein eigener Begriff der Organisation im Wortkatalog der Zeichen (LLH-2579). */
export default function ZeichenBegriffFormModal({
  offen,
  begriff,
  vorlage,
  onClose,
  onGespeichert,
}: {
  offen: boolean;
  begriff: ZeichenBegriff | null;
  /** Nur beim Anlegen (`begriff` null): vorbelegte Felder, etwa aus der Auswahl der Lagekarte. */
  vorlage?: ZeichenBegriffVorlage | null;
  onClose: () => void;
  /** Der Server hat den Begriff angenommen (Anlegen wie Ersetzen), vor dem Schließen. */
  onGespeichert?: (begriff: ZeichenBegriff) => void;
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

  // Vorbelegung aus einem gesetzten Zeichen (LLH-2593): `setFieldsValue` zählt nicht als Eingabe,
  // ein Abbrechen fragt also nicht nach.
  useEffect(() => {
    if (!offen || begriff || !vorlage) return;
    form.setFieldsValue({
      zeichen_spec: vorlage.zeichen_spec,
      ...(vorlage.kuerzel ? { kuerzel: vorlage.kuerzel.slice(0, KUERZEL_MAX) } : {}),
      ...(vorlage.beschreibung
        ? { beschreibung: vorlage.beschreibung.slice(0, BESCHREIBUNG_MAX) }
        : {}),
    });
  }, [offen, begriff, vorlage, form]);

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
    onSuccess: (gespeichert) => {
      qc.invalidateQueries({ queryKey: globalKeys.zeichenBegriffe() });
      onGespeichert?.(gespeichert);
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
