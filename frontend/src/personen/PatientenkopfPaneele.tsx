import { Button, Flex, Form, Popconfirm, Typography } from 'antd';
import { useQuery, type UseMutationResult } from '@tanstack/react-query';
import type { Dayjs } from 'dayjs';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ladeEinsatz } from '../api/einsaetze';
import type { AnlassEingabe, MassnahmeEingabe, TransportEingabe } from '../api/einsatzPerson';
import { einsatzKeys } from '../api/queryKeys';
import type {
  Fachrichtung,
  Massnahme,
  MassnahmeArt,
  PersonAnlass,
  PersonDetail,
  PzcList,
  TransportArt,
  TransportPrioritaet,
} from '../api/types';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { ZeitpunktEingabe } from '../anzeige/ZeitpunktEingabe';
import { alsBackendZeit } from '../anzeige/zeitEingabe';
import { serverJetzt } from '../offline/serveruhr';
import ZeitAnzeige from '../anzeige/ZeitAnzeige';
import { ErfassungsFormular } from '../components/Erfassung';
import { Feld, Segmentleiste, Stapel, useRollen } from '../components/instrument';
import { Marke } from '../components/instrument/Marke';
import Textstufe from '../components/instrument/Textstufe';
import { Select } from '../components/Select';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import {
  trotzdemText,
  UngewoehnlichHinweis,
  useUngewoehnlich,
  vorBeginnGrund,
} from '../components/ungewoehnlich';
import BestaetigtVonFeld, { BESTAETIGT_FELD } from '../geraet/BestaetigtVonFeld';
import AnlassWahl from './AnlassWahl';
import FlaechenWahl from './FlaechenWahl';
import {
  FACHRICHTUNG_WORT,
  MASSNAHME_REIHE,
  MASSNAHME_WORT,
  TRANSPORT_ART_WORT,
  TRANSPORT_PRIORITAET_REIHE,
  gueltig,
} from './personMeta';
import { uhrzeit } from '../anzeige/zeitDarstellung';
import {
  dringlichkeitAusSichtung,
  erlaubteDringlichkeiten,
  indikationOptionen,
  isPzcDringlichkeit,
  PZC_DRINGLICHKEIT_WORT,
  PZC_DRINGLICHKEITEN,
  pzcCode,
  pzcListenName,
  type PzcDringlichkeit,
} from './pzc';
import { usePzcListen } from './PzcAnzeige';
import { transportErwartet } from './transportAbgleich';
import { useTransportSenden } from './useTransportSenden';
import { pflicht } from '../components/pflichtRegel';

/**
 * Die Paneele „Anlass festlegen“ (LLH-1566), „Transport festlegen“ und „Maßnahme erfassen“ des
 * Patientenkopfs (Change `y18v58dt-pat-kern`, design.md D14, Spec `personen-detail`, „Sichten,
 * Verbleib und Notiz ohne Dialog“). Wie Sichtung und Verbleib: die Mutation hält der Kopf (Wechselsperre), das Paneel
 * schließt nur sich selbst, eine Ablehnung bleibt in ihm stehen. Am UHS-Gerät nennt
 * `BestaetigtVonFeld` die bestätigende Person.
 */

/** „ohne“ als eigener Wert der Segmentleiste: die Leiste kennt kein Leer. */
const OHNE = 'ohne';
type MitOhne<W extends string> = W | typeof OHNE;

/** Eine Segmentleiste als Formularfeld; `null` steht als „ohne“. */
function SegmentFeld<W extends string>({
  id,
  value,
  onChange,
  optionen,
  beschriftung,
}: {
  id?: string;
  value?: MitOhne<W>;
  onChange?: (wert: MitOhne<W>) => void;
  optionen: readonly { wert: MitOhne<W>; label: string }[];
  beschriftung: string;
}) {
  return (
    <div id={id}>
      <Segmentleiste<MitOhne<W>>
        optionen={optionen}
        wert={value ?? OHNE}
        onWechsel={(w) => onChange?.(w)}
        beschriftung={beschriftung}
      />
    </div>
  );
}

interface TransportWerte {
  prioritaet: MitOhne<TransportPrioritaet>;
  art: MitOhne<TransportArt>;
  fachrichtung?: Fachrichtung | null;
  pzc_indikation?: string | null;
  pzc_dringlichkeit: MitOhne<DringlichkeitWert>;
  [BESTAETIGT_FELD]?: number;
}

/** Die Dringlichkeit als Wert der Segmentleiste: „1“, „2“, „3“. */
type DringlichkeitWert = `${PzcDringlichkeit}`;

const PRIORITAET_OPTIONEN = [
  ...TRANSPORT_PRIORITAET_REIHE.map((p) => ({ wert: p, label: p })),
  { wert: OHNE, label: 'ohne' },
] as const;

const ART_OPTIONEN = [
  ...(Object.keys(TRANSPORT_ART_WORT) as TransportArt[]).map((a) => ({
    wert: a,
    label: TRANSPORT_ART_WORT[a],
  })),
  { wert: OHNE, label: 'ohne' },
] as const;

const FACHRICHTUNG_OPTIONEN = (Object.keys(FACHRICHTUNG_WORT) as Fachrichtung[]).map((f) => ({
  value: f,
  label: FACHRICHTUNG_WORT[f],
}));

/**
 * Formularwerte → voller Stand (Spec: jedes Feld einzeln leer, alle leer heben auf). Den PZC
 * (LLH-2550) schickt das Paneel mit seiner Liste, damit ein vorgemerkter Stand nicht in eine
 * inzwischen andere Wahl der Organisation rutscht; `ausSichtung` heißt, die Dringlichkeit ist der
 * unveränderte Vorschlag. Die Zielklinik (LLH-2552) zeigt das Paneel nicht; `zielklinik` trägt sie
 * unverändert weiter, sonst höbe jeder Stand die Zuweisung der Leitstelle auf. Mit dem Stand beim
 * Öffnen als `erwartet` übernimmt der Server eine inzwischen eingetragene Zielklinik (LLH-2744).
 */
export function transportEingabe(
  v: TransportWerte,
  pzc: { liste?: string | null; ausSichtung?: boolean } = {},
  zielklinik?: string | null,
): TransportEingabe {
  const bestaetigt = v[BESTAETIGT_FELD];
  const indikation = v.pzc_indikation ?? null;
  const dringlichkeit =
    v.pzc_dringlichkeit == null || v.pzc_dringlichkeit === OHNE
      ? null
      : (Number(v.pzc_dringlichkeit) as PzcDringlichkeit);
  return {
    prioritaet: v.prioritaet === OHNE ? null : v.prioritaet,
    art: v.art === OHNE ? null : v.art,
    fachrichtung: v.fachrichtung ?? null,
    // Ohne PZC bleibt der Body, wie er vor LLH-2550 war.
    ...(indikation != null || dringlichkeit != null
      ? {
          pzc_indikation: indikation,
          pzc_dringlichkeit: dringlichkeit,
          pzc_liste: indikation != null ? (pzc.liste ?? null) : null,
          pzc_dringlichkeit_aus_sk: dringlichkeit != null && (pzc.ausSichtung ?? false),
        }
      : {}),
    // Ohne Zielklinik bleibt der Body, wie er vor LLH-2552 war.
    ...(zielklinik ? { zielklinik } : {}),
    ...(bestaetigt != null ? { bestaetigt_personal_id: bestaetigt } : {}),
  };
}

/**
 * Die Vorbelegung der Dringlichkeit (LLH-2550): der gespeicherte Stand, solange ihn jemand selbst
 * gewählt hat; sonst der Vorschlag der aktuellen Sichtung, wenn der Stand noch keinen PZC trägt
 * oder die Dringlichkeit selbst schon aus der Sichtung kam (dann folgt sie einer neuen Sichtung).
 */
export function dringlichkeitVorbelegung(person: PersonDetail): {
  wert: PzcDringlichkeit | null;
  ausSichtung: boolean;
} {
  const stand = person.transporte?.[0];
  const gespeichert = isPzcDringlichkeit(person.transport_pzc_dringlichkeit)
    ? person.transport_pzc_dringlichkeit
    : null;
  const vorschlag = dringlichkeitAusSichtung(person.aktuelle_sichtung);
  const ausSk = gespeichert != null && stand?.pzc_dringlichkeit_aus_sk === true;
  if (gespeichert != null && !ausSk) return { wert: gespeichert, ausSichtung: false };
  const ohnePzc = gespeichert == null && person.transport_pzc_indikation == null;
  if (vorschlag != null && (ausSk || ohnePzc)) return { wert: vorschlag, ausSichtung: true };
  return { wert: gespeichert, ausSichtung: ausSk };
}

/** Transport festlegen: vorbelegt mit dem aktuellen Stand der Person. */
export function TransportPaneel({
  einsatzId,
  person,
  mutation,
  onSchliessen,
}: {
  einsatzId: number;
  person: PersonDetail;
  mutation: UseMutationResult<unknown, Error, TransportEingabe>;
  onSchliessen: () => void;
}) {
  const [form] = Form.useForm<TransportWerte>();
  // Die Liste des Stands, sonst die des Einsatzes: so bleibt eine gespeicherte Indikation wählbar,
  // auch wenn Organisation oder Einsatz inzwischen eine andere Liste gewählt haben.
  const listenKennung = person.transport_pzc_liste ?? person.gueltige_pzc_liste;
  const listen = usePzcListen();
  const liste = listen.data?.lists.find((l) => l.key === listenKennung);
  const [vorbelegung] = useState(() => dringlichkeitVorbelegung(person));
  // Der Stand beim Öffnen (LLH-2744), wie die Vorbelegung: der Server gleicht je Angabe dagegen ab.
  const [erwartet] = useState(() => transportErwartet(person));
  const senden = useTransportSenden(einsatzId, person.id, mutation.mutateAsync);
  const [ausSichtung, setAusSichtung] = useState(vorbelegung.ausSichtung);
  const indikation = Form.useWatch('pzc_indikation', form) ?? null;
  const code = pzcCode(listen.data?.lists, listenKennung, indikation);
  const erlaubt = useMemo(() => erlaubteDringlichkeiten(code), [code]);
  const dringlichkeitOptionen = [
    ...PZC_DRINGLICHKEITEN.map((d) => ({
      wert: String(d) as DringlichkeitWert,
      label: `${d} ${PZC_DRINGLICHKEIT_WORT[d]}`,
      gesperrt: erlaubt.includes(d) ? undefined : `nicht bei ${code?.number ?? ''}`,
    })),
    { wert: OHNE, label: 'ohne' },
  ] as const;
  // Eine Indikation, die nur eine Dringlichkeit erlaubt (Ost: 332, 421 nur Notfall), setzt sie;
  // der Vorschlag aus der Sichtung ist das dann nicht mehr.
  useEffect(() => {
    const d = form.getFieldValue('pzc_dringlichkeit') as MitOhne<DringlichkeitWert> | undefined;
    if (d == null || d === OHNE || erlaubt.includes(Number(d) as PzcDringlichkeit)) return;
    form.setFieldValue('pzc_dringlichkeit', erlaubt.length === 1 ? String(erlaubt[0]) : OHNE);
    setAusSichtung(false);
  }, [erlaubt, form]);
  return (
    <section aria-label="Transport festlegen" data-lfh="transport-paneel">
      <ErfassungsFormular<TransportWerte>
        form={form}
        erfassenText="Transport festlegen"
        laeuft={mutation.isPending}
        speicherung={mutation}
        speicherFehlerTitel="Transport nicht festgelegt"
        initialValues={{
          prioritaet: person.transport_prioritaet ?? OHNE,
          art: person.transport_art ?? OHNE,
          fachrichtung: person.transport_fachrichtung ?? undefined,
          pzc_indikation: person.transport_pzc_indikation ?? undefined,
          pzc_dringlichkeit:
            vorbelegung.wert != null ? (String(vorbelegung.wert) as DringlichkeitWert) : OHNE,
        }}
        onErfassen={(v) =>
          senden({
            ...transportEingabe(v, { liste: listenKennung, ausSichtung }, erwartet.zielklinik),
            erwartet,
          })
        }
        onFertig={onSchliessen}
        onAbbrechen={onSchliessen}
      >
        <Feld label="Priorität" name="prioritaet">
          <SegmentFeld<TransportPrioritaet>
            optionen={PRIORITAET_OPTIONEN}
            beschriftung="Priorität"
          />
        </Feld>
        <Feld label="Art" name="art">
          <SegmentFeld<TransportArt> optionen={ART_OPTIONEN} beschriftung="Art" />
        </Feld>
        <Feld label="Fachrichtung" name="fachrichtung">
          <Select<Fachrichtung> allowClear options={FACHRICHTUNG_OPTIONEN} />
        </Feld>
        {/* PZC (LLH-2550): Indikation aus der Liste, Dringlichkeit als Segment; das Alter kommt
            aus der Person. Über der Auswahl klein Bereich und Fassung der Liste. */}
        <Feld label="Indikation" name="pzc_indikation">
          <IndikationWahl
            liste={liste}
            laedt={listen.isLoading}
            onChange={(nr) => form.setFieldValue('pzc_indikation', nr)}
          />
        </Feld>
        <Feld label="Dringlichkeit" name="pzc_dringlichkeit">
          <DringlichkeitWahl
            optionen={dringlichkeitOptionen}
            ausSichtung={ausSichtung}
            onWahl={() => setAusSichtung(false)}
          />
        </Feld>
        <BestaetigtVonFeld einsatzId={einsatzId} />
      </ErfassungsFormular>
    </section>
  );
}

/** Auswahl der Indikation mit Bereich · Fassung der Liste klein darüber. */
function IndikationWahl({
  id,
  value,
  onChange,
  liste,
  laedt,
}: {
  id?: string;
  value?: string | null;
  onChange?: (nr: string | null) => void;
  liste: PzcList | undefined;
  laedt: boolean;
}) {
  return (
    <Stapel abstand="xxs">
      {liste && (
        <Textstufe stufe="meta" ton="gedaempft">
          <span data-lfh="pzc-liste">{pzcListenName(liste)}</span>
        </Textstufe>
      )}
      <Select<string>
        id={id}
        allowClear
        loading={laedt}
        placeholder="Nummer oder Klartext"
        value={value ?? undefined}
        options={indikationOptionen(liste)}
        onChange={(nr) => onChange?.(nr ?? null)}
      />
    </Stapel>
  );
}

/** Die Dringlichkeit als Segment, mit der Marke „aus Sichtung“, solange niemand selbst gewählt hat. */
function DringlichkeitWahl({
  id,
  value,
  onChange,
  optionen,
  ausSichtung,
  onWahl,
}: {
  id?: string;
  value?: MitOhne<DringlichkeitWert>;
  onChange?: (wert: MitOhne<DringlichkeitWert>) => void;
  optionen: readonly { wert: MitOhne<DringlichkeitWert>; label: string; gesperrt?: string }[];
  ausSichtung: boolean;
  onWahl: () => void;
}) {
  const { token } = useRollen();
  return (
    <Flex id={id} wrap align="center" gap={token.marginXS}>
      <Segmentleiste<MitOhne<DringlichkeitWert>>
        optionen={optionen}
        wert={value ?? OHNE}
        onWechsel={(w) => {
          onWahl();
          onChange?.(w);
        }}
        beschriftung="Dringlichkeit"
      />
      {ausSichtung && value != null && value !== OHNE && (
        <Marke data-lfh="pzc-aus-sichtung">aus Sichtung</Marke>
      )}
    </Flex>
  );
}

interface AnlassWerte {
  anlass?: PersonAnlass | null;
}

/**
 * Anlass festlegen (LLH-1566): vorbelegt mit dem aktuellen Anlass. Ein anderer ersetzt ihn, der
 * zurückgenommene (Tipp auf den gewählten) hebt ihn auf; beides steht danach im Verlauf. Ohne
 * Anlass an der Person gibt es nichts aufzuheben, dann ist eine Wahl Pflicht.
 */
export function AnlassPaneel({
  person,
  mutation,
  onSchliessen,
  vorgemerkterAnlass,
}: {
  person: PersonDetail;
  mutation: UseMutationResult<unknown, Error, AnlassEingabe>;
  onSchliessen: () => void;
  /**
   * Der jüngste ohne Netz vorgemerkte Stand (`null` = vorgemerkte Aufhebung), `undefined` ohne
   * Vormerkung. „Kein Anlass“ muss einen vorgemerkten Anlass aufheben können.
   */
  vorgemerkterAnlass?: AnlassEingabe['anlass'];
}) {
  const [form] = Form.useForm<AnlassWerte>();
  // Der Kopf zeigt weiter den Serverstand. Das Paneel arbeitet am Stand, der nach dem Abgleich gilt:
  // ihn wählt es vor, an ihm hängt die Pflicht, und unverändert abgeschickt sendet es nichts. Sonst
  // höbe die Vorbelegung mit dem Serverwert eine vorgemerkte Aufhebung wieder auf. Festgehalten beim
  // Öffnen: merkt ein anderer Tab währenddessen etwas vor, sendet ein unverändertes Abschicken nicht
  // die alte Vorwahl zurück, und eine bearbeitete Wahl bleibt, wie sie ist.
  const [wirksam] = useState(() =>
    vorgemerkterAnlass !== undefined ? vorgemerkterAnlass : (person.anlass ?? null),
  );
  const hatAnlass = wirksam != null;
  return (
    <section aria-label="Anlass festlegen" data-lfh="anlass-paneel">
      <ErfassungsFormular<AnlassWerte>
        form={form}
        erfassenText="Anlass festlegen"
        laeuft={mutation.isPending}
        speicherung={mutation}
        speicherFehlerTitel="Anlass nicht festgelegt"
        initialValues={{ anlass: wirksam }}
        onErfassen={async (v) => {
          const anlass = v.anlass ?? null;
          if (anlass !== wirksam) await mutation.mutateAsync({ anlass });
        }}
        onFertig={onSchliessen}
        onAbbrechen={onSchliessen}
      >
        <Feld label="Anlass" name="anlass" rules={hatAnlass ? [] : [pflicht('Anlass')]}>
          <AnlassWahl />
        </Feld>
      </ErfassungsFormular>
    </section>
  );
}

interface MassnahmeWerte {
  art?: MassnahmeArt;
  durchgefuehrt?: Dayjs | null;
  [BESTAETIGT_FELD]?: number;
}

const MASSNAHME_OPTIONEN = MASSNAHME_REIHE.map((m) => ({ wert: m, label: MASSNAHME_WORT[m] }));

/** Formularwerte → Eingabe; ohne Uhrzeit setzt der Server die Erfassung als Durchführung. */
export function massnahmeEingabe(
  v: MassnahmeWerte & { art: MassnahmeArt },
  erfasst: Dayjs = serverJetzt(),
): MassnahmeEingabe {
  const bestaetigt = v[BESTAETIGT_FELD];
  return {
    art: v.art,
    ...(v.durchgefuehrt ? { zeitpunkt_at: alsBackendZeit(v.durchgefuehrt) } : {}),
    // Mit „Bestätigt von“ auch die Erfassung (LLH-2466): `zeitpunkt_at` ist die Durchführung, sie
    // darf vor der Einsatzzeit der Person liegen. Wird sie vor dem Nachsenden entlassen, gilt die
    // Bestätigung, wenn sie zu einer der beiden Zeiten eingesetzt war.
    ...(bestaetigt != null
      ? { bestaetigt_personal_id: bestaetigt, erfasst_at: alsBackendZeit(erfasst) }
      : {}),
  };
}

/** Zwei Zeiten der Durchführung sind dieselbe, wenn sie denselben Augenblick meinen. */
const gleicheZeit = (a: Dayjs | null, b: Dayjs | null) =>
  a === b || (a != null && b != null && a.valueOf() === b.valueOf());

/**
 * Maßnahme erfassen: Wahl aus dem Katalog als Flächen, optional die Uhrzeit der Durchführung.
 * Eine Durchführung vor dem Einsatzbeginn ist ungewöhnlich, nicht verboten (LLH-2423,
 * `frontend/AGENTS.md`, „Drei Sorten Grenze“): der Einsatz wird oft später angelegt, als er
 * begann. Das Paneel fragt einmal nach, mit dem Beginn aus dem Einsatzkopf; kennt es ihn nicht
 * (lädt noch, ohne Netz ohne Zwischenstand), fragt es nicht, und der Server nimmt die Zeit an.
 * Darunter die gültigen Maßnahmen mit „Aufheben“ (genau einmal, Spec `personen-massnahmen`):
 * eine versehentlich erfasste Maßnahme wird so korrigiert, sie bleibt im Verlauf. Das Aufheben
 * hat keinen Rückweg (kein „wieder gültig“ am Server): deshalb die Rückfrage mit benannter
 * Handlung (LFH-363, `frontend/AGENTS.md`, „Destruktiv ist nicht gleich destruktiv“).
 */
export function MassnahmePaneel({
  einsatzId,
  person,
  mutation,
  aufheben,
  aufhebenGesperrt,
  onSchliessen,
}: {
  einsatzId: number;
  person: PersonDetail;
  mutation: UseMutationResult<unknown, Error, MassnahmeEingabe>;
  aufheben: UseMutationResult<unknown, Error, number>;
  /** Grund, warum ohne Netz nicht aufgehoben wird (LLH-1138); Erfassen merkt vor. */
  aufhebenGesperrt?: string;
  onSchliessen: () => void;
}) {
  const { token, rollen } = useRollen();
  const { konventionen } = useAnzeigeKonventionen();
  const [form] = Form.useForm<MassnahmeWerte>();
  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const beginn = einsatzQuery.data?.begonnen_at;
  const durchgefuehrt = Form.useWatch('durchgefuehrt', form) ?? null;
  const vorBeginn = useUngewoehnlich<Dayjs | null>(
    durchgefuehrt,
    (zeit) => vorBeginnGrund(zeit, beginn, konventionen),
    gleicheZeit,
  );
  const erfasst = gueltig(person.massnahmen ?? []);
  // Öffnen räumt den Grund eines früheren Aufhebens (LFH-1077): die Mutation hält der Kopf über
  // ein Schließen hinweg. Den Grund des Erfassens räumt die Hülle (`speicherung`).
  const aufhebenRef = useRef(aufheben);
  aufhebenRef.current = aufheben;
  useEffect(() => {
    const a = aufhebenRef.current;
    if (!a.isPending && a.error != null) a.reset();
  }, []);
  const name = (m: Massnahme) =>
    `Maßnahme ${MASSNAHME_WORT[m.art]} ${uhrzeit(m.zeitpunkt_at, konventionen)} aufheben`;
  return (
    <section aria-label="Maßnahme erfassen" data-lfh="massnahme-paneel">
      <ErfassungsFormular<MassnahmeWerte>
        form={form}
        erfassenText={trotzdemText(vorBeginn, 'Erfassen', 'erfassen')}
        laeuft={mutation.isPending}
        speicherung={mutation}
        speicherFehlerTitel="Maßnahme nicht erfasst"
        vorAbsenden={(v) => {
          if (vorBeginn.vorAbsenden(v.durchgefuehrt ?? null)) return true;
          form.scrollToField('durchgefuehrt', { block: 'nearest', focus: true });
          return false;
        }}
        onErfassen={(v) => mutation.mutateAsync(massnahmeEingabe({ ...v, art: v.art! }))}
        onFertig={onSchliessen}
        onAbbrechen={onSchliessen}
      >
        <Feld label="Maßnahme" name="art" rules={[pflicht('Maßnahme')]}>
          <FlaechenWahl<MassnahmeArt> optionen={MASSNAHME_OPTIONEN} aria-label="Maßnahme" />
        </Feld>
        <Feld
          label="Durchgeführt (optional)"
          name="durchgefuehrt"
          // Die Zeile steht immer: das Feld übernimmt beim Verlassen, also auch mit dem Mausdruck
          // auf „Erfassen“. Käme sie erst mit dem Grund, rutschte der Knopf unter dem Zeiger weg,
          // und der Klick ginge verloren (LLH-2423, `e2e/personen-detail.spec.ts`).
          extra={
            <div data-lfh="hinweis-zeile">
              <UngewoehnlichHinweis>{vorBeginn.grund}</UngewoehnlichHinweis>
            </div>
          }
        >
          <ZeitpunktEingabe art="ereignis" keineZukunftstage />
        </Feld>
        <BestaetigtVonFeld einsatzId={einsatzId} />
      </ErfassungsFormular>
      {erfasst.length > 0 && (
        <Flex vertical gap={token.marginXS} style={{ marginTop: token.marginSM }}>
          <Typography.Text type="secondary">Erfasst</Typography.Text>
          {aufhebenGesperrt && (
            <div role="status" style={{ color: rollen.text2 }}>
              {aufhebenGesperrt}
            </div>
          )}
          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {erfasst.map((m) => (
              <li key={m.id}>
                <Stapel richtung="zeile" umbruch abstand="sm" ausrichten="mitte">
                  <span>
                    {MASSNAHME_WORT[m.art]} · <ZeitAnzeige wert={m.zeitpunkt_at} rolle="kurz" />
                    {m.bestaetigt_name && (
                      <Typography.Text type="secondary">
                        {` · bestätigt: ${m.bestaetigt_name}`}
                      </Typography.Text>
                    )}
                  </span>
                  <Popconfirm
                    title={`${MASSNAHME_WORT[m.art]} aufheben?`}
                    description="Bleibt im Verlauf als aufgehoben."
                    okText="Maßnahme aufheben"
                    cancelText="Abbrechen"
                    okButtonProps={{ danger: true }}
                    disabled={!!aufhebenGesperrt || aufheben.isPending || mutation.isPending}
                    onConfirm={() => aufheben.mutate(m.id)}
                  >
                    <Button
                      danger
                      aria-label={name(m)}
                      disabled={!!aufhebenGesperrt || aufheben.isPending || mutation.isPending}
                      loading={aufheben.isPending && aufheben.variables === m.id}
                    >
                      Aufheben
                    </Button>
                  </Popconfirm>
                </Stapel>
              </li>
            ))}
          </ul>
          {aufheben.error != null && (
            <SpeicherFehler fehler={aufheben.error} titel="Maßnahme nicht aufgehoben" />
          )}
        </Flex>
      )}
    </section>
  );
}
