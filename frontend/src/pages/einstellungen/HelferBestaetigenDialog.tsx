import { useEffect, useRef, useState } from 'react';
import { Alert, App, AutoComplete, Button, Checkbox, Form } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Augenbraue,
  Feld,
  MetaZeile,
  SegmentFeld,
  Stapel,
  type SegmentOption,
} from '../../components/instrument';
import { Select } from '../../components/Select';
import { ErfassungsModal } from '../../components/Erfassung';
import { teilwortSuche } from '../../components/teilwortSuche';
import { pflicht } from '../../components/pflichtRegel';
import { ApiError } from '../../api/client';
import {
  confirmHelfer,
  GRUND_TARGET_CHANGED,
  GRUND_TRACKER_TAKEN,
  loadHelfer,
  type HelferBestaetigungBody,
} from '../../api/helfer';
import { listeEinheiten } from '../../api/einheiten';
import { listeEinsatzFahrzeuge } from '../../api/einsatzFahrzeuge';
import { listeEinsatzPersonal } from '../../api/einsatzPersonal';
import { listePersonal, POSITION_LABELS } from '../../api/personal';
import { listeQualifikationen } from '../../api/qualifikationen';
import { PERSONAL_ADHOC_TEXT_MAX } from '../../api/eingabegrenzen';
import { einsatzKeys, globalKeys } from '../../api/queryKeys';
import { zielmodulGrund } from '../../components/nurAnsicht';
import type { EinsatzSchreibkontext } from '../../einsatz/schreibrecht';
import { useModulFreigaben } from '../../einsatz/useSprungSperre';
import type {
  EinsatzPersonal,
  HelferAnzeige,
  HelferUebersicht,
  HelferZiel,
  StaerkePosition,
} from '../../api/types';
import {
  findTracker,
  funktionVorgabe,
  gleichesZiel,
  KRAFT_OPTIONEN,
  kraftVorgabe,
  namensTreffer,
  suggestPerson,
  zielModul,
  zielSchluessel,
  zielText,
  type KraftWahl,
} from './helferKern';

interface BestaetigenWerte {
  kraft: KraftWahl;
  /** Nur „Als Kraft aufnehmen“. */
  staerke_position?: StaerkePosition;
  /** Nur „Als Kraft aufnehmen“; vorbelegt nach {@link funktionVorgabe}. */
  funktion?: string;
  /** Nur „Vorhandene Kraft“: `einsatz_personal.id`. */
  person_id?: number;
  /** Nur „Aus Stammdaten“: `personal.id`. */
  personal_id?: number;
  /** Ziel als `unit:<id>` bzw. `vehicle:<id>` (`zielSchluessel`); vorbelegt mit der Wahl des Helfers. */
  ziel?: string;
  is_tracker: boolean;
}

/** Aktion nach einem 409 `tracker_taken`: das alte Ortungsgerät ersetzen oder nur die Person orten. */
type KonfliktAktion = 'ersetzen' | 'nur-person';

interface Belegt {
  helferId: number;
  halterName: string;
}

/**
 * Der Helfer hat sein Ziel geändert, seit der Dialog offen ist; `vorher` ist das gezeigte Ziel,
 * `geladen` sagt, ob der Dialog den neuen Stand zeigt.
 */
interface ZielGeaendert {
  helferId: number;
  vorher: HelferZiel | null;
  geladen: boolean;
}

function istTrackerTaken(e: unknown): e is ApiError {
  return e instanceof ApiError && e.status === 409 && e.grund === GRUND_TRACKER_TAKEN;
}

/** 409 `target_changed`: das gespeicherte Ziel ist nicht mehr das gezeigte (LLH-2194). */
function istZielGeaendert(e: unknown): boolean {
  return e instanceof ApiError && e.status === 409 && e.grund === GRUND_TARGET_CHANGED;
}

const STAERKE_OPTIONEN: readonly SegmentOption<StaerkePosition>[] = (
  ['fuehrer', 'unterfuehrer', 'mannschaft'] as const
).map((p) => ({ wert: p, label: POSITION_LABELS[p] }));

/** Ein Ziel der Wahl; ein Fahrzeug nennt seine Einheit (sie bekommt die neue Kraft mit). */
type ZielEintrag = HelferZiel & { einheit_id?: number | null };

/** Die Wahlen, die eine neue Kraft anlegen: Personal schreiben, dazu der Platz am Ziel. */
const NEUE_KRAFT: readonly KraftWahl[] = ['aufnehmen', 'stammdaten'];

interface Props {
  einsatzId: number;
  /** Rechte und Status: eine neue Kraft fordert am Server Rechte in den Zielmodulen (LLH-2525). */
  einsatz: EinsatzSchreibkontext;
  /** Der Helfer, für den der Dialog offen ist; `null` = zu. */
  helfer: HelferAnzeige | null;
  onSchliessen: () => void;
}

interface Sitzung {
  nr: number;
  helfer: HelferAnzeige;
  offen: boolean;
}

/**
 * Dialog „Helfer bestätigen — <Name>“ (Helfer-App, LLH-2393, Entwurf
 * `docs/design/2026-12-03-helfergeraete/Bestaetigen.dc.html`): bestätigt einen wartenden Helfer
 * oder ändert einen angemeldeten („Ändern …“).
 *
 * Abschnitt „Kraft“ (LLH-2391, Body höchstens eins von `admit`, `person_id`, `personal_id`): „Als
 * Kraft aufnehmen“ (Vorgabe; Stärke, Funktion nach Katalogreihenfolge), „Vorhandene Kraft“,
 * „Aus Stammdaten“ oder „Keine“. Heißt schon eine Kraft des Einsatzes so wie der Helfer, bietet
 * der Dialog sie an („Diese Kraft nehmen“), damit niemand doppelt aufgenommen wird.
 *
 * Abschnitt „Einsatz“: Ziel und Ortungsgerät. Das Ziel ist nur mit Ortungsgerät Pflicht; ein
 * Helfer ohne Ziel (Selbstanmeldung) wird ohne Ziel bestätigt. 409 `tracker_taken` nennt den
 * Halter und bietet „Ersetzen“ (und „Nur Person orten“, wenn die Person geortet werden darf);
 * 409 `target_changed` zeigt den neuen Stand, bestätigt wird erst danach (LLH-2194).
 *
 * Je Öffnen ein frisches Formular (eigene Formularinstanz): rc-field-form behielte sonst die Werte
 * des zuletzt gezeigten Helfers gegen neue `initialValues`. Nach dem Schließen bleibt der letzte
 * Helfer stehen, damit der Dialog ausblenden kann.
 */
export default function HelferBestaetigenDialog({
  einsatzId,
  einsatz,
  helfer,
  onSchliessen,
}: Props) {
  const [sitzung, setSitzung] = useState<Sitzung | null>(null);
  if (helfer && (!sitzung || !sitzung.offen || sitzung.helfer.id !== helfer.id)) {
    setSitzung({ nr: (sitzung?.nr ?? 0) + 1, helfer, offen: true });
  } else if (helfer && sitzung && sitzung.helfer !== helfer) {
    setSitzung({ ...sitzung, helfer });
  } else if (!helfer && sitzung?.offen) {
    setSitzung({ ...sitzung, offen: false });
  }
  if (!sitzung) return null;
  return (
    <BestaetigenDialog
      key={sitzung.nr}
      einsatzId={einsatzId}
      einsatz={einsatz}
      helfer={sitzung.helfer}
      offen={sitzung.offen && helfer != null}
      onSchliessen={onSchliessen}
    />
  );
}

function BestaetigenDialog({
  einsatzId,
  einsatz,
  helfer,
  offen,
  onSchliessen,
}: {
  einsatzId: number;
  einsatz: EinsatzSchreibkontext;
  helfer: HelferAnzeige;
  offen: boolean;
  onSchliessen: () => void;
}) {
  const qc = useQueryClient();
  const { message } = App.useApp();
  // Neuer Stand nach 409 `target_changed`; bis dahin gilt der Helfer des Aufrufers.
  const [frisch, setFrisch] = useState<HelferAnzeige | null>(null);
  const h = frisch ?? helfer;
  const [belegt, setBelegt] = useState<Belegt | null>(null);
  const [zielGeaendert, setZielGeaendert] = useState<ZielGeaendert | null>(null);
  // Ob der Dialog noch offen ist; ein später Neuabruf prüft es, bevor er setzt.
  const offenRef = useRef(offen);
  useEffect(() => {
    offenRef.current = offen;
  }, [offen]);

  const [form] = Form.useForm<BestaetigenWerte>();
  const kraftFeld = Form.useWatch('kraft', form);
  const gewaehlt = Form.useWatch('ziel', form);
  const ortungsgeraet = Form.useWatch('is_tracker', form) === true;
  /*
   * Eine neue Kraft („Als Kraft aufnehmen“, „Aus Stammdaten“) fordert am Server das Schreibrecht
   * in Personal und für ihren Platz am Ziel das in Einheiten bzw. Fahrzeugen, beim Fahrzeug mit
   * Einheit auch dort (LLH-2525, `helfer.rs` `bestaetigen`). Ohne es stehen beide Wahlen gesperrt
   * mit Grund; „Vorhandene Kraft“ und „Keine“ bleiben, und die Vorwahl ist „Keine“.
   */
  const freigaben = useModulFreigaben(einsatzId);
  const neueKraftGrundFuer = (z: ZielEintrag | null | undefined): string | undefined => {
    const platz = zielModul(z);
    return (
      zielmodulGrund(einsatz, 'personal', freigaben) ??
      (platz ? zielmodulGrund(einsatz, platz, freigaben) : undefined) ??
      (z?.einheit_id != null ? zielmodulGrund(einsatz, 'einheiten', freigaben) : undefined)
    );
  };
  const vorgabe = kraftVorgabe(h);
  const kraftStart: KraftWahl =
    NEUE_KRAFT.includes(vorgabe) && neueKraftGrundFuer(h.target) ? 'keine' : vorgabe;
  const kraft = kraftFeld ?? kraftStart;

  // Dieselbe Übersicht wie die Liste (Cache): Ortung der Organisation, Halter der Ortungsgeräte.
  const helferQ = useQuery({
    queryKey: einsatzKeys.helfer(einsatzId),
    queryFn: () => loadHelfer(einsatzId),
    enabled: offen,
  });
  const zielQ = useQuery({
    queryKey: [...einsatzKeys.helfer(einsatzId), 'ziele'] as const,
    queryFn: async () => {
      const [einheiten, fahrzeuge] = await Promise.all([
        listeEinheiten(einsatzId),
        listeEinsatzFahrzeuge(einsatzId),
      ]);
      const ziele: ZielEintrag[] = [
        ...einheiten.map((e) => ({ kind: 'unit' as const, id: e.id, name: e.name })),
        ...fahrzeuge
          .filter((f) => f.beendet_als == null)
          .map((f) => ({
            kind: 'vehicle' as const,
            id: f.id,
            name: f.funkrufname,
            einheit_id: f.einheit_id ?? null,
          })),
      ];
      return ziele;
    },
    enabled: offen,
  });
  const personalQ = useQuery({
    queryKey: einsatzKeys.personal(einsatzId),
    queryFn: () => listeEinsatzPersonal(einsatzId),
    enabled: offen,
  });
  // Wie „Personal disponieren“: nur Personen im Dienst (außer Dienst lehnt der Server ab).
  const stammQ = useQuery({
    queryKey: globalKeys.personalListe('im-dienst'),
    queryFn: () => listePersonal(true),
    enabled: offen && kraft === 'stammdaten',
  });
  const qualQ = useQuery({
    queryKey: globalKeys.qualifikationen(),
    queryFn: listeQualifikationen,
    enabled: offen,
  });

  const uebersicht = helferQ.data;
  const liste = uebersicht?.helpers ?? [];
  const kraefte = (personalQ.data ?? []).filter((k) => k.beendet_at == null);

  const einheitName = (id: number | null | undefined) =>
    id == null ? undefined : zielQ.data?.find((z) => z.kind === 'unit' && z.id === id)?.name;
  const kraftText = (k: EinsatzPersonal) =>
    [k.name.trim(), einheitName(k.einheit_id)].filter(Boolean).join(' · ');

  // Wählbare Ziele; das Ziel des Helfers steht immer darin, auch wenn es nicht mehr geladen ist.
  const zielOptionen = (() => {
    const ziele: ZielEintrag[] = [...(zielQ.data ?? [])];
    const eigenes = h.target;
    if (eigenes && !ziele.some((z) => zielSchluessel(z) === zielSchluessel(eigenes))) {
      ziele.unshift(eigenes);
    }
    return ziele;
  })();
  const ziel: ZielEintrag | null =
    zielOptionen.find((z) => zielSchluessel(z) === gewaehlt) ?? h.target ?? null;
  // Für das Ziel, das jetzt gilt (gewählt oder das des Helfers), wie der Server.
  const neueKraftGrund = neueKraftGrundFuer(ziel);
  const kraftOptionen = KRAFT_OPTIONEN.map((o) =>
    neueKraftGrund && NEUE_KRAFT.includes(o.wert) ? { ...o, gesperrt: neueKraftGrund } : o,
  );
  const zielFrei = findTracker(liste, ziel, h.id) == null;
  // Ortungsgerät nur mit Wunsch der Kraft, Ortung der Organisation und Ziel (sonst 422).
  const ortungsgeraetWaehlbar =
    h.wants_tracking && uebersicht?.tracking_enabled === true && ziel != null;
  // Die Position geht nur mit „Mich als Person orten“ und Freigabe der Organisation an die Kraft.
  const personOrtung = h.person_requested && uebersicht?.person_tracking_allowed === true;

  // Vorhandene Kräfte: nicht entlassen und keinem anderen Helfer zugeordnet (sonst 422); die
  // eigene steht immer darin.
  const andereZugeordnet = new Set(
    liste.filter((x) => x.id !== h.id && x.state === 'aktiv' && x.person).map((x) => x.person!.id),
  );
  const vorhandene = kraefte.filter((k) => !andereZugeordnet.has(k.id));
  const vorhandeneOptionen = [
    ...(h.person && !vorhandene.some((k) => k.id === h.person!.id)
      ? [{ value: h.person.id, label: h.person.name }]
      : []),
    ...vorhandene.map((k) => ({ value: k.id, label: kraftText(k) })),
  ];
  // Stammdaten: ohne Personen, die schon im Einsatz disponiert sind (sonst 409).
  const disponiert = new Set(kraefte.map((k) => k.personal_id).filter((x) => x != null));
  const stammOptionen = (stammQ.data ?? [])
    .filter((p) => !disponiert.has(p.id))
    .map((p) => ({ value: p.id, label: p.name }));
  const funktionOptionen = [...(qualQ.data ?? [])]
    .sort((a, b) => a.sortier - b.sortier || a.id - b.id)
    .map((q) => ({ value: q.label }));
  // Erst mit dem Katalog; tippt die Leitung vorher, bleibt ihre Eingabe.
  const funktionStart = qualQ.isPending
    ? undefined
    : funktionVorgabe(h.qualifications, qualQ.data ?? []);

  // Nur unter den wählbaren Kräften: „Diese Kraft nehmen“ setzt sie unter „Vorhandene Kraft“.
  const treffer = kraft === 'aufnehmen' ? namensTreffer(h.display_name, vorhandene) : null;

  /** Übernimmt einen geänderten Helfer in die geladene Übersicht. */
  const uebernimm = (neu: HelferAnzeige) =>
    qc.setQueryData<HelferUebersicht>(einsatzKeys.helfer(einsatzId), (alt) =>
      alt
        ? {
            ...alt,
            helpers: alt.helpers.some((x) => x.id === neu.id)
              ? alt.helpers.map((x) => (x.id === neu.id ? neu : x))
              : [...alt.helpers, neu],
          }
        : alt,
    );

  const bestaetigen = useMutation({
    mutationFn: (v: { id: number; body: HelferBestaetigungBody }) =>
      confirmHelfer(einsatzId, v.id, v.body),
    onSuccess: (neu) => {
      uebernimm(neu);
      setBelegt(null);
      // Ein ersetztes Ortungsgerät hat seine Rolle verloren; eine neue Kraft steht im Einsatz.
      void qc.invalidateQueries({ queryKey: einsatzKeys.helfer(einsatzId) });
      void qc.invalidateQueries({ queryKey: einsatzKeys.personal(einsatzId) });
      message.success(`${neu.display_name} bestätigt`);
    },
  });

  // „Nur Person orten“ gibt es nur mit einer Kraft, die geortet werden darf; sonst entstünde ein
  // Helfer ohne Ortung.
  const konfliktAktionen = belegt
    ? [
        { schluessel: 'ersetzen', text: 'Ersetzen' },
        ...(personOrtung && kraft !== 'keine'
          ? [{ schluessel: 'nur-person', text: 'Nur Person orten' }]
          : []),
      ]
    : undefined;
  const bestaetigenFehler =
    istTrackerTaken(bestaetigen.error) || istZielGeaendert(bestaetigen.error)
      ? null
      : bestaetigen.error;

  const koerper = (w: BestaetigenWerte, aktion?: KonfliktAktion): HelferBestaetigungBody => {
    const gewaehltesZiel = zielOptionen.find((z) => zielSchluessel(z) === w.ziel);
    const funktion = w.funktion?.trim();
    return {
      ...(w.kraft === 'aufnehmen'
        ? {
            admit: {
              strength_position: w.staerke_position ?? 'mannschaft',
              ...(funktion ? { function: funktion } : {}),
            },
          }
        : {}),
      ...(w.kraft === 'vorhanden' && w.person_id != null ? { person_id: w.person_id } : {}),
      ...(w.kraft === 'stammdaten' && w.personal_id != null ? { personal_id: w.personal_id } : {}),
      ...(gewaehltesZiel && !gleichesZiel(gewaehltesZiel, h.target)
        ? { target: { kind: gewaehltesZiel.kind, id: gewaehltesZiel.id } }
        : {}),
      // Bindet die Bestätigung an das Ziel, das der Dialog zeigt (LLH-2194): hat der Helfer es
      // seither geändert, lehnt der Server mit 409 `target_changed` ab.
      ...(h.target ? { expected_target: { kind: h.target.kind, id: h.target.id } } : {}),
      is_tracker: aktion === 'nur-person' ? false : ortungsgeraetWaehlbar && w.is_tracker,
      ...(aktion === 'ersetzen' ? { replace: true } : {}),
    };
  };

  const sende = async (w: BestaetigenWerte, aktion?: KonfliktAktion) => {
    try {
      return await bestaetigen.mutateAsync({ id: h.id, body: koerper(w, aktion) });
    } catch (e) {
      if (istTrackerTaken(e)) {
        const halter = e.details.holder;
        const name =
          liste.find((x) => x.id === halter)?.display_name ??
          findTracker(liste, ziel, h.id)?.display_name ??
          'anderer Helfer';
        setBelegt({ helferId: h.id, halterName: name });
      }
      if (istZielGeaendert(e)) {
        // Neuen Stand zeigen; bestätigt wird erst, wenn die Leitung ihn gesehen hat. Ein
        // Ortungsgerät-Konflikt galt dem alten Ziel.
        setBelegt(null);
        const abruf = await helferQ.refetch();
        // Inzwischen geschlossen: nichts mehr setzen.
        if (!offenRef.current) throw e;
        const alle = abruf.isError ? [] : (abruf.data?.helpers ?? []);
        const neu = alle.find((x) => x.id === h.id);
        if (neu) {
          setFrisch(neu);
          form.setFieldsValue({
            ziel: zielSchluessel(neu.target),
            ...(neu.state === 'aktiv'
              ? {}
              : { is_tracker: findTracker(alle, neu.target, neu.id) == null }),
          });
        }
        setZielGeaendert({ helferId: h.id, vorher: h.target ?? null, geladen: neu != null });
      }
      throw e;
    }
  };

  const schliessen = () => {
    setBelegt(null);
    setZielGeaendert(null);
    onSchliessen();
  };

  const telefon = h.phone?.trim();

  return (
    <ErfassungsModal<BestaetigenWerte>
      // Erst mit der Übersicht: die Vorwahl des Ortungsgeräts hängt an ihr. Die Liste hat sie
      // immer schon geladen.
      offen={offen && uebersicht != null}
      titel={`Helfer bestätigen — ${h.display_name}`}
      // Entwurf: vier Kraft-Segmente in einer Zeile, Stärke und Funktion nebeneinander.
      breite={600}
      form={form}
      initialValues={{
        kraft: kraftStart,
        staerke_position: 'mannschaft',
        person_id: h.person?.id,
        ziel: zielSchluessel(h.target),
        is_tracker:
          h.wants_tracking &&
          uebersicht?.tracking_enabled === true &&
          h.target != null &&
          (h.state === 'aktiv' ? h.is_tracker : zielFrei),
      }}
      erfassenText="Bestätigen"
      laeuft={bestaetigen.isPending}
      nebenaktionen={konfliktAktionen}
      speicherung={{
        error: bestaetigenFehler,
        isPending: bestaetigen.isPending,
        reset: bestaetigen.reset,
      }}
      speicherFehlerTitel="Nicht bestätigt"
      onErfassen={(w, aktion) => sende(w, aktion as KonfliktAktion | undefined)}
      onFertig={schliessen}
      onAbbrechen={() => {
        bestaetigen.reset();
        schliessen();
      }}
    >
      <Stapel abstand="lg">
        <MetaZeile aria-label="Profil">
          {h.qualifications.map((q, i) => (
            <MetaZeile.Teil key={i}>{q}</MetaZeile.Teil>
          ))}
          <MetaZeile.Teil mono>{telefon || null}</MetaZeile.Teil>
          <MetaZeile.Teil>{h.wants_tracking ? 'möchte geortet werden' : null}</MetaZeile.Teil>
          <MetaZeile.Teil>
            {h.person_requested ? 'möchte als Person geortet werden' : null}
          </MetaZeile.Teil>
        </MetaZeile>

        <Stapel abstand="sm">
          <Augenbraue als="h3">Kraft</Augenbraue>
          <Feld
            name="kraft"
            abstand="ohne"
            // Das Ziel kann sich nach der Wahl ändern: dann sagt das Senden den Grund.
            rules={[
              {
                validator: (_, wahl: KraftWahl) =>
                  neueKraftGrund && NEUE_KRAFT.includes(wahl)
                    ? Promise.reject(new Error(neueKraftGrund))
                    : Promise.resolve(),
              },
            ]}
          >
            <SegmentFeld<KraftWahl>
              beschriftung="Kraft"
              optionen={kraftOptionen}
              onWahl={(wahl) => {
                if (wahl !== 'vorhanden' || form.getFieldValue('person_id') != null) return;
                const vorschlag = suggestPerson(h.display_name, vorhandene);
                if (vorschlag != null) form.setFieldValue('person_id', vorschlag);
              }}
            />
          </Feld>
          {treffer && (
            <Alert
              type="info"
              data-lfh="helfer-namenstreffer"
              title={`Gleicher Name im Einsatz: ${kraftText(treffer)}`}
              action={
                <Button
                  onClick={() => form.setFieldsValue({ kraft: 'vorhanden', person_id: treffer.id })}
                >
                  Diese Kraft nehmen
                </Button>
              }
            />
          )}
          {kraft === 'aufnehmen' && (
            <Stapel richtung="zeile" abstand="lg" umbruch>
              <Feld label="Stärke" name="staerke_position" zeile="schmal" abstand="ohne">
                <SegmentFeld<StaerkePosition> beschriftung="Stärke" optionen={STAERKE_OPTIONEN} />
              </Feld>
              <Feld
                // Neu einhängen, sobald der Katalog da ist: erst dann gilt die Vorgabe.
                key={funktionStart === undefined ? 'ohne' : 'mit'}
                label="Funktion"
                name="funktion"
                initialValue={funktionStart}
                zeile="schmal"
                abstand="ohne"
              >
                <AutoComplete
                  options={funktionOptionen}
                  showSearch={teilwortSuche}
                  maxLength={PERSONAL_ADHOC_TEXT_MAX}
                  allowClear
                />
              </Feld>
            </Stapel>
          )}
          {kraft === 'vorhanden' && (
            <Feld
              label="Kraft im Einsatz"
              name="person_id"
              rules={[pflicht('Kraft')]}
              breite="mittel"
              abstand="ohne"
            >
              <Select<number> options={vorhandeneOptionen} loading={personalQ.isPending} />
            </Feld>
          )}
          {kraft === 'stammdaten' && (
            <Feld
              label="Person"
              name="personal_id"
              rules={[pflicht('Person')]}
              breite="mittel"
              abstand="ohne"
            >
              <Select<number> options={stammOptionen} loading={stammQ.isPending} />
            </Feld>
          )}
        </Stapel>

        <Stapel abstand="sm">
          <Augenbraue als="h3">Einsatz</Augenbraue>
          <Feld
            label="Ziel"
            name="ziel"
            rules={ortungsgeraet ? [pflicht('Ziel')] : []}
            breite="mittel"
          >
            <Select<string>
              aria-label="Ziel"
              options={zielOptionen.map((z) => ({ value: zielSchluessel(z), label: zielText(z) }))}
              loading={zielQ.isPending}
            />
          </Feld>
          <Feld name="is_tracker" valuePropName="checked" abstand="ohne">
            <Checkbox disabled={!ortungsgeraetWaehlbar}>
              {ziel ? `Ortungsgerät für ${ziel.name}` : 'Ortungsgerät'}
            </Checkbox>
          </Feld>
        </Stapel>

        {zielGeaendert && zielGeaendert.helferId === h.id && (
          <Alert
            type="warning"
            showIcon
            data-lfh="helfer-ziel-geaendert"
            title={
              zielGeaendert.geladen
                ? `${h.display_name} hat das Ziel geändert: jetzt ${zielText(h.target)} (vorher ${zielText(zielGeaendert.vorher)}). Bitte prüfen und erneut bestätigen.`
                : `${h.display_name} hat das Ziel geändert, der neue Stand ließ sich nicht laden. Bitte den Dialog schließen und neu öffnen.`
            }
          />
        )}
        {belegt && belegt.helferId === h.id && (
          <Alert
            type="warning"
            showIcon
            data-lfh="helfer-belegt"
            title={`${ziel?.name ?? 'Das Ziel'} hat schon ein Ortungsgerät (${belegt.halterName}). ${
              konfliktAktionen && konfliktAktionen.length > 1
                ? 'Ersetzen oder nur Person orten?'
                : 'Ersetzen?'
            }`}
          />
        )}
      </Stapel>
    </ErfassungsModal>
  );
}
