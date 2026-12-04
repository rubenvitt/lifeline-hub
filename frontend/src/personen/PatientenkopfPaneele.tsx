import { Button, Flex, Form, Popconfirm, Typography } from 'antd';
import { useQuery, type UseMutationResult } from '@tanstack/react-query';
import type { Dayjs } from 'dayjs';
import { useEffect, useRef, useState } from 'react';
import { ladeEinsatz } from '../api/einsaetze';
import type { AnlassEingabe, MassnahmeEingabe, TransportEingabe } from '../api/einsatzPerson';
import { einsatzKeys } from '../api/queryKeys';
import type {
  Fachrichtung,
  Massnahme,
  MassnahmeArt,
  PersonAnlass,
  PersonDetail,
  TransportArt,
  TransportPrioritaet,
} from '../api/types';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { ZeitpunktEingabe } from '../anzeige/ZeitpunktEingabe';
import { alsBackendZeit } from '../anzeige/zeitEingabe';
import ZeitAnzeige from '../anzeige/ZeitAnzeige';
import { ErfassungsFormular } from '../components/Erfassung';
import { Feld, Segmentleiste, Stapel, useRollen } from '../components/instrument';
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
  [BESTAETIGT_FELD]?: number;
}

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

/** Formularwerte → voller Stand (Spec: jedes Feld einzeln leer, alle drei leer heben auf). */
export function transportEingabe(v: TransportWerte): TransportEingabe {
  const bestaetigt = v[BESTAETIGT_FELD];
  return {
    prioritaet: v.prioritaet === OHNE ? null : v.prioritaet,
    art: v.art === OHNE ? null : v.art,
    fachrichtung: v.fachrichtung ?? null,
    ...(bestaetigt != null ? { bestaetigt_personal_id: bestaetigt } : {}),
  };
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
        }}
        onErfassen={(v) => mutation.mutateAsync(transportEingabe(v))}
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
        <BestaetigtVonFeld einsatzId={einsatzId} />
      </ErfassungsFormular>
    </section>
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
export function massnahmeEingabe(v: MassnahmeWerte & { art: MassnahmeArt }): MassnahmeEingabe {
  const bestaetigt = v[BESTAETIGT_FELD];
  return {
    art: v.art,
    ...(v.durchgefuehrt ? { zeitpunkt_at: alsBackendZeit(v.durchgefuehrt) } : {}),
    ...(bestaetigt != null ? { bestaetigt_personal_id: bestaetigt } : {}),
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
