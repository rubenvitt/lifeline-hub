import { isNichtGeladen } from '../api/abrufZustand';
import { useEffect, useMemo, useState } from 'react';
import { Form, Radio } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  koppleOrtung,
  listOrtungKandidaten,
  type TrackingCandidate,
  type TrackingSource,
} from '../api/ortung';
import { ApiError } from '../api/client';
import { einsatzKeys } from '../api/queryKeys';
import type { EinsatzFahrzeug } from '../api/types';
import { vorText } from '../anzeige/dauer';
import { ErfassungsModal } from '../components/Erfassung';
import { Feld, Kennung, Stapel, Textstufe } from '../components/instrument';
import { pflicht } from '../components/pflichtRegel';
import { useMinutenTakt } from '../components/useMinutenTakt';

type Werte = { kennung?: string };

/**
 * Der Wert einer Auswahl: Quelle, Zugang und Kennung zusammen bestimmen die Kennung eindeutig
 * (zwei gekoppelte Instanzen können dieselbe Zugangs-ID haben, LLH-2144).
 */
const kennungWert = (k: Pick<TrackingCandidate, 'access_id' | 'device_id' | 'via_coupling_id'>) =>
  `${k.via_coupling_id ?? ''}\u0000${k.access_id}\u0000${k.device_id}`;

/** Zusatz hinter der Kennung: woher sie kommt. */
function herkunft(k: TrackingCandidate): string {
  if (k.via) return ` · über ${k.via}`;
  return k.via_hub ? ' · über den Hub' : '';
}

/** Solange Kennungen ausstehen: beim reinen Hub die vertrauten Sätze, sonst je Quelle. */
function ladeText(ausstehend: TrackingSource[]): string {
  return ausstehend.every((q) => q.via_hub)
    ? 'Kennungen werden vom Hub geholt …'
    : 'Kennungen werden von den gekoppelten Instanzen geholt …';
}

function stummText(q: TrackingSource | undefined): string {
  return !q || q.via_hub
    ? 'Der Hub antwortet gerade nicht. Später erneut versuchen.'
    : `${q.via} antwortet gerade nicht. Später erneut versuchen.`;
}

export interface OrtungKoppelnDialogProps {
  einsatzId: number;
  /** Das Fahrzeug, dessen Ortung gekoppelt wird; `null` = Dialog zu. */
  fahrzeug: EinsatzFahrzeug | null;
  onSchliessen: () => void;
}

/**
 * Am führenden ELW holt das ELW die Kennungen bei den gekoppelten Instanzen (Hub, LLH-2119, oder
 * direkt gekoppeltes ELW, LLH-2144); so oft fragt der Dialog erneut nach.
 */
const HUB_ABFRAGE_MS = 2000;
/** So lange wartet der Dialog auf eine Instanz, bevor er „antwortet nicht“ sagt. */
const HUB_GEDULD_MS = 15_000;

/** Warum Koppeln gesperrt ist, wenn der Org-Schalter „Ortung im Einsatz“ aus ist. */
const SCHALTER_AUS_TEXT =
  'Ortung ist für diese Organisation ausgeschaltet. Ein Admin schaltet sie unter Verwaltung → ' +
  'Einsatz-Vorgaben ein.';

/**
 * Dialog „Ortung koppeln“ (LLH-2091, Spec `fahrzeugortung`, „Oberfläche“, Nachtrag 25.11.2026):
 * wählt eine der Kennungen, von denen in den letzten 24 Stunden eine Position eingegangen ist
 * („Zugang · Kennung · vor 2 min“; schon gekoppelte stehen ausgegraut). Koppeln geht nur mit dem
 * Org-Schalter „Ortung im Einsatz“ (ADR-0101); ob er an ist, steht als `tracking_enabled` in der
 * Kandidatenliste (die Org-Einstellungen darf nicht jeder Schreibberechtigte lesen). Ist er aus,
 * erklärt der Dialog das und sperrt „Koppeln“; maßgeblich ist der Server (422). Die Kandidaten
 * werden beim Öffnen geholt, nicht live und nicht im Lagebild ohne Netz (`NICHT_LIVE_KEYS`). Die
 * Liste trägt keine Koordinaten. Am führenden ELW (der Einsatz ist dort nicht gespiegelt) holt
 * das ELW die Kennungen beim Hub (`pending`, LLH-2119): der Dialog fragt dann alle 2 s erneut und
 * meldet nach 15 s, dass der Hub nicht antwortet; Kennungen von dort tragen „über <Name>“. Über
 * eine Direktkopplung (LLH-2144) kommen Kennungen jedes direkt gekoppelten ELW dazu; antwortet
 * eine Quelle nicht, sagt der Dialog das nur für sie (`pending_sources`), die übrigen Kennungen
 * bleiben wählbar.
 */
export default function OrtungKoppelnDialog({
  einsatzId,
  fahrzeug,
  onSchliessen,
}: OrtungKoppelnDialogProps) {
  const qc = useQueryClient();
  const [form] = Form.useForm<Werte>();
  const jetzt = useMinutenTakt();
  const offen = fahrzeug !== null;
  const efId = fahrzeug?.id ?? 0;

  /** Der Hub liefert seit {@link HUB_GEDULD_MS} noch nichts: Zeit läuft ab dem ersten `pending`. */
  const [hubStumm, setHubStumm] = useState(false);

  const kandidatenQuery = useQuery({
    queryKey: einsatzKeys.ortungKandidaten(einsatzId, efId),
    queryFn: () => listOrtungKandidaten(einsatzId, efId),
    enabled: offen,
    // Ein Schnappschuss beim Öffnen: ein erneutes Öffnen holt frisch.
    staleTime: 0,
    gcTime: 0,
    // Solange das ELW die Kennungen noch beim Hub holt (`pending`), nur bei offenem Dialog und
    // höchstens {@link HUB_GEDULD_MS} lang erneut fragen; danach gilt „antwortet nicht“.
    refetchInterval: (q) =>
      offen && !hubStumm && q.state.data?.pending === true ? HUB_ABFRAGE_MS : false,
  });
  const hubHolt = kandidatenQuery.data?.pending === true;
  useEffect(() => {
    if (!hubHolt) return;
    const timer = setTimeout(() => setHubStumm(true), HUB_GEDULD_MS);
    return () => {
      clearTimeout(timer);
      setHubStumm(false);
    };
  }, [hubHolt]);
  /** Der Server nennt den Org-Schalter mit der Liste; solange sie fehlt, gilt er als aus. */
  const schalterAn = kandidatenQuery.data?.tracking_enabled === true;

  const ausstehend = useMemo(
    () => kandidatenQuery.data?.pending_sources ?? [],
    [kandidatenQuery.data],
  );

  const kennung = Form.useWatch('kennung', form);
  const kandidaten = useMemo(() => kandidatenQuery.data?.candidates ?? [], [kandidatenQuery.data]);
  const bereit = schalterAn && kennung != null;

  const mutation = useMutation({
    mutationFn: (v: { efId: number; kandidat: TrackingCandidate }) => {
      // Nach einem Neuabruf kann die gewählte Kennung inzwischen vergeben sein: nicht still schließen.
      if (v.kandidat.coupled) {
        form.setFieldValue('kennung', undefined);
        return Promise.reject(
          new Error('Diese Kennung ist inzwischen gekoppelt. Bitte eine andere wählen.'),
        );
      }
      return koppleOrtung(einsatzId, v.efId, {
        access_id: v.kandidat.access_id,
        device_id: v.kandidat.device_id,
        ...(v.kandidat.via_coupling_id != null
          ? { via_coupling_id: v.kandidat.via_coupling_id }
          : {}),
      });
    },
    // Der Server hat anders entschieden als die Liste beim Öffnen: die Kennung ist inzwischen
    // vergeben (409), oder der Org-Schalter ist aus bzw. der Zugang ungültig (422). Der Dialog
    // bleibt offen, die Kandidaten werden neu geholt (ausgegraute Kennung, Hinweis zum Schalter),
    // die Fehlerzeile nennt den Zustand.
    onError: (fehler) => {
      if (fehler instanceof ApiError && (fehler.status === 409 || fehler.status === 422)) {
        if (fehler.status === 409) form.setFieldValue('kennung', undefined);
        void kandidatenQuery.refetch();
      }
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: einsatzKeys.fahrzeuge(einsatzId) });
      // Der Server schreibt einen ETB-Eintrag „Ortung gekoppelt: …“.
      void qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
    },
  });

  let auswahl;
  if (isNichtGeladen(kandidatenQuery)) {
    auswahl = (
      <Textstufe ton="alarm" als="p">
        Kennungen konnten nicht geladen werden.
      </Textstufe>
    );
  } else if (kandidatenQuery.isPending) {
    auswahl = (
      <Textstufe ton="gedaempft" als="p">
        Kennungen werden geladen …
      </Textstufe>
    );
  } else if (!schalterAn) {
    auswahl = (
      <Textstufe ton="gedaempft" als="p">
        {SCHALTER_AUS_TEXT}
      </Textstufe>
    );
  } else if (kandidaten.length === 0 && hubHolt) {
    auswahl = <StandDerQuellen ausstehend={ausstehend} stumm={hubStumm} />;
  } else if (kandidaten.length === 0) {
    auswahl = (
      <Textstufe ton="gedaempft" als="p">
        Keine Position in den letzten 24 Stunden eingegangen.
      </Textstufe>
    );
  } else {
    auswahl = (
      <Stapel abstand="xs">
        <Feld label="Kennung" name="kennung" rules={[pflicht('Kennung')]}>
          <Radio.Group>
            <Stapel abstand="xxs">
              {kandidaten.map((k) => (
                <Radio key={kennungWert(k)} value={kennungWert(k)} disabled={k.coupled}>
                  {k.access_name} · <Kennung>{k.device_id}</Kennung> ·{' '}
                  {vorText(k.received_at, jetzt)}
                  {herkunft(k)}
                </Radio>
              ))}
            </Stapel>
          </Radio.Group>
        </Feld>
        {hubHolt && <StandDerQuellen ausstehend={ausstehend} stumm={hubStumm} />}
      </Stapel>
    );
  }

  return (
    <ErfassungsModal<Werte>
      offen={offen}
      titel={fahrzeug ? `Ortung koppeln: ${fahrzeug.funkrufname}` : 'Ortung koppeln'}
      form={form}
      erfassenText="Koppeln"
      laeuft={mutation.isPending}
      gesperrt={!bereit}
      speicherung={mutation}
      speicherFehlerTitel="Nicht gekoppelt"
      speicherFehlerFallback="Koppeln fehlgeschlagen"
      onErfassen={async (werte) => {
        if (!fahrzeug) return;
        const kandidat = kandidaten.find((k) => kennungWert(k) === werte.kennung);
        if (!kandidat) return;
        await mutation.mutateAsync({ efId: fahrzeug.id, kandidat });
      }}
      onFertig={onSchliessen}
      onAbbrechen={onSchliessen}
    >
      {auswahl}
    </ErfassungsModal>
  );
}

/** Was noch aussteht: Ladezeile, nach der Geduld je stumme Quelle ein Satz. */
function StandDerQuellen({ ausstehend, stumm }: { ausstehend: TrackingSource[]; stumm: boolean }) {
  if (!stumm) {
    return (
      <Textstufe ton="gedaempft" als="p">
        {ladeText(ausstehend)}
      </Textstufe>
    );
  }
  const quellen = ausstehend.length > 0 ? ausstehend : [undefined];
  return (
    <>
      {quellen.map((q) => (
        <Textstufe key={q?.via_coupling_id ?? 'hub'} ton="gedaempft" als="p">
          {stummText(q)}
        </Textstufe>
      ))}
    </>
  );
}
