import { App, Form, Typography } from 'antd';
import type { Rule } from 'antd/es/form';
import { useEffect, useMemo, useRef } from 'react';
import type { Nachforderung } from '../api/types';
import { ErfassungsModal } from '../components/Erfassung';
import { MengenFeld } from '../components/MengenFeld';
import { Select } from '../components/Select';
import { Feld, Segmentleiste } from '../components/instrument';
import type { SegmentOption } from '../components/instrument/Segmentleiste';
import { pflicht } from '../components/pflichtRegel';
import {
  bereinigeZeilen,
  bestehendeEinheit,
  checkEinheiten,
  einheitVorschlaege,
  restAnzahl,
  typVorbelegung,
} from './einheitUebernahme';
import {
  ALS_LABEL,
  ALS_REIHE,
  alsFehlt,
  alsSperre,
  alsVorbelegung,
  eintreffenBody,
  eintreffenVorbelegung,
  type EintreffenAls,
  type EintreffenWerte,
} from './eintreffen';
import { ortVorbelegung, verbleibVorbelegung } from './verbleib';
import { ArtFeld, OrtFeld } from './MaterialFelder';
import { nachforderungKurzname } from './nachforderungName';
import { useEintreffenKontext, useEintreffenMelden } from './useEintreffen';
import VerbleibFeld from './VerbleibFeld';

export interface EintreffenModalProps {
  einsatzId: number;
  /** Die Nachforderung im aktuellen Stand; `null` = zu. */
  nachforderung: Nachforderung | null;
  onSchliessen: () => void;
  /** Nach dem Melden, wenn der neue Stand geladen ist (Fokus, Zufluss der Seite). */
  onErledigt?: (n: Nachforderung) => void;
}

/** Je Eintrag eine Einheit; höchstens der Rest der Anzahl (wie „Als Einheit übernehmen“, D4). */
function einheitenRegeln(rest: number): Rule[] {
  return [
    {
      validator: (_r, wert: string[] | undefined) => {
        const fehler = checkEinheiten(wert, rest);
        return fehler ? Promise.reject(new Error(fehler)) : Promise.resolve();
      },
    },
  ];
}

/**
 * Dialog „Eintreffen“ an einer zugesagten oder unterwegs gemeldeten Nachforderung (LLH-2296,
 * Variante A, freigegeben 08.12.2026): Eintreffen melden und das Eingetroffene als Einheiten
 * (mit Verbleib Raum, Abschnitt oder nur Einsatz) oder als Material (mit Ort) übernehmen, in einem
 * Aufruf. Höchstens vier Felder: „Als“ und die drei der gewählten Handlung.
 *
 * Eigenständig, damit auch die erwarteten Kräfte (Fahrzeuge, Kräfteübersicht) ihn öffnen: Rechte,
 * Räume, Abschnitte, Einheiten und Typen lädt er selbst. Vorbelegt wird beim Öffnen; was erst
 * danach lädt (Typen, Räume), trägt er nach, solange das Feld unberührt ist.
 */
export default function EintreffenModal({
  einsatzId,
  nachforderung,
  onSchliessen,
  onErledigt,
}: EintreffenModalProps) {
  const { message } = App.useApp();
  const [form] = Form.useForm<EintreffenWerte>();
  const offen = nachforderung != null;

  const { kontext, isBereit: freigabenDa } = useEintreffenKontext(einsatzId, offen);

  // Stand in einer Ref: der Vorbeleg-Effekt hängt nur am Öffnen (Muster `EinheitUebernahmeModal`).
  const stand = useRef({ nachforderung, kontext });
  useEffect(() => {
    stand.current = { nachforderung, kontext };
  }, [nachforderung, kontext]);
  const offenId = nachforderung?.id ?? null;
  useEffect(() => {
    const n = stand.current.nachforderung;
    if (offenId == null || !n || !freigabenDa) return;
    form.setFieldsValue(eintreffenVorbelegung(n, stand.current.kontext));
  }, [offenId, freigabenDa, form]);
  // Typen, Räume und Abschnitte kommen evtl. erst nach dem Öffnen: nachtragen, solange unberührt.
  useEffect(() => {
    const n = stand.current.nachforderung;
    if (offenId == null || !n || !freigabenDa) return;
    const nachtragen = <K extends keyof EintreffenWerte>(feld: K, wert: EintreffenWerte[K]) => {
      if (!form.isFieldTouched(feld)) form.setFieldValue(feld, wert);
    };
    nachtragen('als', alsVorbelegung(n, kontext));
    if (form.getFieldValue('typ_id') == null)
      nachtragen('typ_id', typVorbelegung(n, kontext.typen));
    nachtragen('verbleib', verbleibVorbelegung(n, kontext));
    nachtragen('ort', ortVorbelegung(n, kontext));
  }, [offenId, freigabenDa, kontext, form]);

  const mutation = useEintreffenMelden(einsatzId, {
    onGemeldet: () => message.success('Eintreffen gemeldet'),
    onGeladen: onErledigt,
  });
  // Ein neues Öffnen räumt den Grund einer früheren Ablehnung.
  const mutationRef = useRef(mutation);
  mutationRef.current = mutation;
  useEffect(() => {
    const m = mutationRef.current;
    if (offenId != null && !m.isPending && m.error != null) m.reset();
  }, [offenId]);

  const als: EintreffenAls | null = Form.useWatch('als', form) ?? null;
  const art = Form.useWatch('art', form);
  const isGeraet = art === 'geraet';
  useEffect(() => {
    if (isGeraet) form.setFieldValue('menge', 1);
  }, [isGeraet, form]);
  const zeilen = Form.useWatch('einheiten', form);
  const verknuepft = useMemo(
    () => bereinigeZeilen(zeilen).filter((z) => bestehendeEinheit(z, kontext.einheiten) != null),
    [zeilen, kontext.einheiten],
  );
  const vorschlaege = useMemo(
    () => einheitVorschlaege(kontext.einheiten).map((v) => ({ value: v, label: v })),
    [kontext.einheiten],
  );
  const typOptionen = useMemo(
    () => kontext.typen.map((t) => ({ value: t.id, label: t.label })),
    [kontext.typen],
  );
  const alsOptionen = useMemo<SegmentOption<EintreffenAls>[]>(
    () =>
      ALS_REIHE.map((wert) => {
        const sperre = nachforderung ? alsSperre(wert, nachforderung, kontext) : null;
        return { wert, label: ALS_LABEL[wert], ...(sperre ? { gesperrt: sperre } : {}) };
      }),
    [nachforderung, kontext],
  );
  const rest = nachforderung ? restAnzahl(nachforderung) : 0;

  return (
    <ErfassungsModal<EintreffenWerte>
      offen={offen}
      titel={nachforderung ? `Eintreffen: ${nachforderungKurzname(nachforderung)}` : undefined}
      form={form}
      erfassenText="Eintreffen melden"
      laeuft={mutation.isPending}
      speicherung={mutation}
      speicherFehlerTitel="Eintreffen nicht gemeldet"
      speicherFehlerFallback="Eintreffen melden fehlgeschlagen"
      onErfassen={(werte) =>
        nachforderung
          ? mutation.mutateAsync({
              id: nachforderung.id,
              eingabe: eintreffenBody(werte, kontext.einheiten),
            })
          : Promise.resolve()
      }
      onFertig={onSchliessen}
      onAbbrechen={onSchliessen}
    >
      {nachforderung?.bezeichnung && (
        <Typography.Paragraph type="secondary">{nachforderung.bezeichnung}</Typography.Paragraph>
      )}
      <Feld label="Als" name="als" rules={ALS_REGELN}>
        <AlsFeld optionen={alsOptionen} />
      </Feld>
      {als === 'einheiten' && (
        <>
          <Feld
            label="Einheiten"
            name="einheiten"
            rules={einheitenRegeln(rest)}
            extra={
              verknuepft.length > 0
                ? `Schon im Einsatz, wird verknüpft: ${verknuepft.join(', ')}`
                : undefined
            }
          >
            <Select<string[]>
              aria-label="Einheiten"
              mode="tags"
              tokenSeparators={[',']}
              options={vorschlaege}
              maxCount={rest > 0 ? rest : undefined}
            />
          </Feld>
          <Feld label="Typ" name="typ_id">
            <Select<number | null> aria-label="Typ" allowClear options={typOptionen} />
          </Feld>
          <Feld label="Verbleib" name="verbleib">
            <VerbleibFeld
              raeume={kontext.raeume}
              abschnitte={kontext.abschnitte}
              raeumeFrei={kontext.raeumeFrei}
              abschnitteFrei={kontext.abschnitteFrei}
            />
          </Feld>
        </>
      )}
      {als === 'material' && (
        <>
          <Feld label="Art" name="art">
            <ArtFeld />
          </Feld>
          <Feld
            breite="kurz"
            label="Menge"
            name="menge"
            rules={[pflicht('Menge')]}
            extra={isGeraet ? 'Ein Gerät steht je Stück im Einsatz' : undefined}
          >
            <MengenFeld beschriftung="Menge" disabled={isGeraet} />
          </Feld>
          <Feld label="Ort" name="ort">
            <OrtFeld einsatzId={einsatzId} />
          </Feld>
        </>
      )}
    </ErfassungsModal>
  );
}

/** Eine unbekannte Art ist nicht vorgewählt (LLH-2707): ohne Wahl nennt „Als“ den Grund. */
const ALS_REGELN: Rule[] = [
  {
    validator: (_r, wert: EintreffenAls | null | undefined) => {
      const fehlt = alsFehlt(wert ?? null);
      return fehlt ? Promise.reject(new Error(fehlt)) : Promise.resolve();
    },
  },
];

/** Die Segmente „Als“; ein gesperrtes nennt seinen Grund. Ohne Wahl ist keines gewählt. */
function AlsFeld({
  optionen,
  value,
  onChange,
}: {
  optionen: readonly SegmentOption<EintreffenAls>[];
  value?: EintreffenAls | null;
  onChange?: (als: EintreffenAls) => void;
}) {
  return (
    <Segmentleiste<EintreffenAls | ''>
      beschriftung="Als"
      wert={value ?? ''}
      onWechsel={(als) => {
        if (als !== '') onChange?.(als);
      }}
      optionen={optionen}
    />
  );
}
