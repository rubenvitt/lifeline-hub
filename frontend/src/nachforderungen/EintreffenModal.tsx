import { App, Form, Typography } from 'antd';
import type { Rule } from 'antd/es/form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef } from 'react';
import { EINHEIT_NAME_MAX } from '../api/eingabegrenzen';
import { listeEinheiten } from '../api/einheiten';
import { listeEinheitTypen } from '../api/einheitTypen';
import { ladeEinsatz, ladeModulFreigaben } from '../api/einsaetze';
import { listeAbschnitte } from '../api/einsatzabschnitte';
import { listeBr } from '../api/einsatzBereitstellungsraum';
import { meldeEintreffen } from '../api/nachforderungen';
import { einsatzKeys, globalKeys } from '../api/queryKeys';
import type { Einheit, EinheitTyp, Nachforderung } from '../api/types';
import { ErfassungsModal } from '../components/Erfassung';
import { MengenFeld } from '../components/MengenFeld';
import { Select } from '../components/Select';
import { Feld, Segmentleiste } from '../components/instrument';
import type { SegmentOption } from '../components/instrument/Segmentleiste';
import { pflicht } from '../components/pflichtRegel';
import type { ModulKey } from '../einsatz/modulRegistry';
import { istKeyFreigegeben } from '../einsatz/modulRegistry';
import { hatModulrecht } from '../einsatz/schreibrecht';
import {
  bereinigeZeilen,
  bestehendeEinheit,
  einheitVorschlaege,
  restAnzahl,
  typVorbelegung,
} from './einheitUebernahme';
import {
  alsSperre,
  alsVorbelegung,
  eintreffenBody,
  eintreffenVorbelegung,
  type EintreffenAls,
  type EintreffenKontext,
  type EintreffenWerte,
} from './eintreffen';
import { ortVorbelegung, verbleibVorbelegung } from './verbleib';
import { ArtFeld, OrtFeld } from './MaterialFelder';
import { nachforderungKurzname } from './nachforderungName';
import VerbleibFeld from './VerbleibFeld';

const KEINE_EINHEITEN: readonly Einheit[] = [];
const KEINE_TYPEN: readonly EinheitTyp[] = [];
const KEINE_RAEUME: EintreffenKontext['raeume'] = [];
const KEINE_ABSCHNITTE: EintreffenKontext['abschnitte'] = [];

const ALS_LABEL: Record<EintreffenAls, string> = {
  einheiten: 'Einheiten',
  material: 'Material',
  melden: 'Nur melden',
};
const ALS_REIHE = Object.keys(ALS_LABEL) as EintreffenAls[];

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
        const zeilen = bereinigeZeilen(wert);
        if (zeilen.length === 0) return Promise.reject(new Error('Mindestens eine Einheit'));
        if (zeilen.some((z) => z.length > EINHEIT_NAME_MAX)) {
          return Promise.reject(new Error(`Höchstens ${EINHEIT_NAME_MAX} Zeichen je Eintrag`));
        }
        if (zeilen.length > rest) {
          return Promise.reject(
            new Error(
              rest === 1 ? 'Höchstens eine weitere Einheit' : `Höchstens ${rest} Einheiten`,
            ),
          );
        }
        return Promise.resolve();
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
  const qc = useQueryClient();
  const [form] = Form.useForm<EintreffenWerte>();
  const offen = nachforderung != null;

  const freigabenQuery = useQuery({
    queryKey: einsatzKeys.modulFreigaben(einsatzId),
    queryFn: () => ladeModulFreigaben(einsatzId),
    enabled: offen,
  });
  const freigaben = freigabenQuery.data;
  // Die Rechte des Einsatzes, wie die öffnende Seite sie geladen hat: nur aus dem Cache (Muster
  // `SprechgruppenPicker`), kein eigener Abruf.
  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
    enabled: false,
  });
  const einsatz = einsatzQuery.data;
  // Jede Handlung schreibt in ihr Zielmodul: Freigabe und Schreibrecht dort (LLH-2525, Server
  // `nachforderung::eintreffen`). Solange der Einsatz lädt, gilt das Recht als offen.
  const frei = (modul: ModulKey) =>
    istKeyFreigegeben(modul, freigaben) && (einsatz == null || hatModulrecht(einsatz, modul));
  const einheitenFrei = frei('einheiten');
  const materialFrei = frei('material');
  const raeumeFrei = frei('bereitstellungsraeume');
  const abschnitteFrei = frei('einsatzabschnitte');
  const einheitenQuery = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
    enabled: offen && einheitenFrei,
  });
  const typenQuery = useQuery({
    queryKey: globalKeys.einheitTypen(),
    queryFn: listeEinheitTypen,
    enabled: offen && einheitenFrei,
  });
  const raeumeQuery = useQuery({
    queryKey: einsatzKeys.br(einsatzId),
    queryFn: () => listeBr(einsatzId),
    enabled: offen && raeumeFrei,
  });
  const abschnitteQuery = useQuery({
    queryKey: einsatzKeys.abschnitte(einsatzId),
    queryFn: () => listeAbschnitte(einsatzId),
    enabled: offen && abschnitteFrei,
  });
  const kontext = useMemo<EintreffenKontext>(
    () => ({
      einheitenFrei,
      materialFrei,
      raeumeFrei,
      abschnitteFrei,
      einheiten: (einheitenFrei && einheitenQuery.data) || KEINE_EINHEITEN,
      typen: (einheitenFrei && typenQuery.data) || KEINE_TYPEN,
      raeume: (raeumeFrei && raeumeQuery.data) || KEINE_RAEUME,
      abschnitte: (abschnitteFrei && abschnitteQuery.data) || KEINE_ABSCHNITTE,
    }),
    [
      einheitenFrei,
      materialFrei,
      raeumeFrei,
      abschnitteFrei,
      einheitenQuery.data,
      typenQuery.data,
      raeumeQuery.data,
      abschnitteQuery.data,
    ],
  );

  // Stand in einer Ref: der Vorbeleg-Effekt hängt nur am Öffnen (Muster `EinheitUebernahmeModal`).
  const stand = useRef({ nachforderung, kontext });
  useEffect(() => {
    stand.current = { nachforderung, kontext };
  }, [nachforderung, kontext]);
  const offenId = nachforderung?.id ?? null;
  const freigabenDa = freigaben != null;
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

  const mutation = useMutation({
    mutationFn: ({ n, werte }: { n: Nachforderung; werte: EintreffenWerte }) =>
      meldeEintreffen(einsatzId, n.id, eintreffenBody(werte, stand.current.kontext.einheiten)),
    onSuccess: async (neu) => {
      message.success('Eintreffen gemeldet');
      await Promise.all([
        qc.invalidateQueries({ queryKey: einsatzKeys.nachforderungen(einsatzId) }),
        qc.invalidateQueries({ queryKey: einsatzKeys.modulZaehler(einsatzId) }),
        qc.invalidateQueries({ queryKey: einsatzKeys.einheiten(einsatzId) }),
        qc.invalidateQueries({ queryKey: einsatzKeys.br(einsatzId) }),
        qc.invalidateQueries({ queryKey: einsatzKeys.material(einsatzId) }),
        qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) }),
      ]);
      onErledigt?.(neu);
    },
    onError: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: einsatzKeys.nachforderungen(einsatzId) }),
        qc.invalidateQueries({ queryKey: einsatzKeys.einheiten(einsatzId) }),
      ]),
  });
  // Ein neues Öffnen räumt den Grund einer früheren Ablehnung.
  const mutationRef = useRef(mutation);
  mutationRef.current = mutation;
  useEffect(() => {
    const m = mutationRef.current;
    if (offenId != null && !m.isPending && m.error != null) m.reset();
  }, [offenId]);

  const als: EintreffenAls = Form.useWatch('als', form) ?? 'melden';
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
        nachforderung ? mutation.mutateAsync({ n: nachforderung, werte }) : Promise.resolve()
      }
      onFertig={onSchliessen}
      onAbbrechen={onSchliessen}
    >
      {nachforderung?.bezeichnung && (
        <Typography.Paragraph type="secondary">{nachforderung.bezeichnung}</Typography.Paragraph>
      )}
      <Feld label="Als" name="als">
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
              raeumeFrei={raeumeFrei}
              abschnitteFrei={abschnitteFrei}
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

/** Die Segmente „Als“; ein gesperrtes nennt seinen Grund. */
function AlsFeld({
  optionen,
  value,
  onChange,
}: {
  optionen: readonly SegmentOption<EintreffenAls>[];
  value?: EintreffenAls;
  onChange?: (als: EintreffenAls) => void;
}) {
  return (
    <Segmentleiste<EintreffenAls>
      beschriftung="Als"
      wert={value ?? 'melden'}
      onWechsel={(als) => onChange?.(als)}
      optionen={optionen}
    />
  );
}
