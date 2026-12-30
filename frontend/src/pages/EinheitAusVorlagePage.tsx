import { isNichtGeladen } from '../api/abrufZustand';
import { App, Breadcrumb, Button, Checkbox, Form, Input, Typography } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { ApiError, isVeraltet } from '../api/client';
import { ladeEinsatz } from '../api/einsaetze';
import { listeAbschnitte } from '../api/einsatzabschnitte';
import { createEinheitAusVorlage, listeEinheiten, loadEinheitAusVorlage } from '../api/einheiten';
import { EINHEIT_NAME_MAX } from '../api/eingabegrenzen';
import { POSITION_LABELS } from '../api/personal';
import { einsatzKeys } from '../api/queryKeys';
import type {
  AusVorlageEingabe,
  VorlageVorschau,
  VorschauFahrzeug,
  VorschauKnoten,
  VorschauMaterial,
  VorschauPersonal,
  ZeilenArt,
} from '../api/types';
import EinsatzSeite from '../components/EinsatzSeite';
import { ErfassungsFormular } from '../components/Erfassung';
import {
  Feld,
  MetaZeile,
  Paneel,
  Stapel,
  Textstufe,
  monoStil,
  useRollen,
  zielEinzug,
  Kennung,
  Wortlaut,
} from '../components/instrument';
import type { PaneelUeberschrift } from '../components/instrument/Paneel';
import { einsatzRechteGrund } from '../components/nurAnsicht';
import { istNichtGefunden, SeitenFehler, SeitenNichtGefunden } from '../components/SeitenZustand';
import { RechteHinweis, ZeilenFehler } from '../components/SpeicherHinweis';
import { useZeilenFehler } from '../components/useZeilenFehler';
import {
  LEERE_WAHL,
  reconcileWahl,
  alleMaterial,
  allePersonen,
  anDerEinheit,
  buildAnfrage,
  deckelGrund,
  gruendeJeZeile,
  isGesperrt,
  isMaterialGesperrt,
  isNameVergeben,
  kommtMit,
  materialZustandWort,
  offersUmhaengen,
  ohneFahrzeug,
  setMaterialWahl,
  setWahl,
  umhaengenText,
  verlaesstFahrzeug,
  showsUmhaengen,
  zeilenSchluessel,
  zusammenfassung,
  zustandWort,
  ohneGesperrteTeile,
  vorlageSperren,
  type VorlageSperren,
  type Wahl,
} from '../einheit/ausVorlageKern';
import { modulName } from '../einsatz/modulRegistry';
import { darfImEinsatzSchreiben } from '../einsatz/schreibrecht';
import { useModulFreigaben, useSprungSperre } from '../einsatz/useSprungSperre';
import { einheitDetailPfad, kraefteuebersichtPfad, parseRouteId } from '../routing/deeplinks';
import { Marke } from '../components/instrument/Marke';
import { ListenRueckweg } from '../components/ListenRueckweg';
import { pflicht } from '../components/pflichtRegel';
import { ModulGerippeSeite } from '../einsatz/ModulWechselGerippe';
import AbschnittWahl, { type AbschnittWahlProps } from './einsatzabschnitte/AbschnittWahl';

/**
 * Einheit aus Vorlage bilden (LLH-1049, Spec `einheit-vorlagen`, „Seite zum Bilden aus der
 * Vorlage“ und „Rückmeldung der Seite“; Change `h997wi4l-einheit-aus-vorlage` D1, D4, D12, D14,
 * D15). Kopf: Name der obersten Einheit (vorbelegt, änderbar, Warnung bei gleichem Namen) und
 * Abschnitt. Darunter der Baum der Vorlage mit einem Häkchen je Fahrzeug (Vorgabe an) und je
 * Person (Vorgabe aus), dazu je Material-Position (Vorgabe an, LLH-1261); jede Zeile nennt ihren
 * Zustand als Wort. Ein Absenden bildet alles oder
 * nichts; Gründe einer Ablehnung stehen an der Zeile, nie im Toast. Danach öffnet das Meldebild
 * mit der neuen Einheit, ohne dessen Freigabe die Ansicht der Einheit.
 *
 * Die Logik steht im reinen Kern `einheit/ausVorlageKern.ts`; die Seite rendert und verdrahtet.
 * Online-only: die Vorschau liegt nicht im Lagebild ohne Netz (`frontend/src/offline/AGENTS.md`).
 */
export default function EinheitAusVorlagePage() {
  const { id, vorlageId } = useParams();
  const [searchParams] = useSearchParams();
  const einsatzId = Number(id);
  const vorlage = parseRouteId(vorlageId);
  // Ein Wechsel von Einsatz oder Vorlage räumt Wahl und Gründe (`frontend/AGENTS.md`, „Rückwege
  // und Fehler“): eine neue Instanz statt Aufräumcode.
  return (
    <EinheitAusVorlage
      key={`${einsatzId}-${vorlage ?? ''}`}
      einsatzId={einsatzId}
      vorlageId={vorlage}
      vorAbschnittId={parseRouteId(searchParams.get('abschnitt') ?? undefined)}
    />
  );
}

interface KopfWerte {
  name: string;
  abschnitt_id?: number | null;
}

function EinheitAusVorlage({
  einsatzId,
  vorlageId,
  vorAbschnittId,
}: {
  einsatzId: number;
  vorlageId: number | null;
  /** Der Abschnitt, den „Einheit bilden“ mitgab (`?abschnitt=`, LLH-2410); belegt das Feld vor. */
  vorAbschnittId: number | null;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const [form] = Form.useForm<KopfWerte>();
  const sprungGesperrt = useSprungSperre(einsatzId);
  const freigaben = useModulFreigaben(einsatzId);
  const zeilen = useZeilenFehler<string>();
  /** Namen der zuletzt abgesendeten Zeilen: ein Grund nennt sie, auch wenn die Zeile wegfiel. */
  const [namen, setNamen] = useState<ReadonlyMap<string, string>>(new Map());
  const [rohWahl, setRohWahl] = useState<Wahl>(LEERE_WAHL);
  const nameWert = Form.useWatch('name', form);
  // Steht die Seite noch? Der Erfolg kommt auch, wenn sie inzwischen verlassen wurde; dann bleibt
  // der Bediener, wo er hingegangen ist (nur die Rückmeldung erscheint).
  const stehtRef = useRef(true);
  useEffect(() => {
    stehtRef.current = true;
    return () => {
      stehtRef.current = false;
    };
  }, []);

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const vorschauQuery = useQuery({
    queryKey: einsatzKeys.einheitAusVorlage(einsatzId, vorlageId ?? 0),
    queryFn: () => loadEinheitAusVorlage(einsatzId, vorlageId ?? 0),
    enabled: vorlageId != null,
  });
  const einheitenQuery = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
  });
  const abschnitteQuery = useQuery({
    queryKey: einsatzKeys.abschnitte(einsatzId),
    queryFn: () => listeAbschnitte(einsatzId),
  });

  /*
   * Teile ohne Schreibrecht in ihrem Modul (LLH-2525) stehen wie eine gesperrte Freigabe: ohne
   * Zeilen, ohne Zählung, nicht im Absenden. Nur für wen die Seite schreibt; wer nur liest, sieht
   * alle Zeilen (gesperrt) wie bisher.
   */
  const rohVorschau = vorschauQuery.data;
  const schreiber = darfImEinsatzSchreiben(einsatzQuery.data, 'einheiten')
    ? (einsatzQuery.data ?? null)
    : null;
  const sperren = useMemo<VorlageSperren>(
    () => (rohVorschau ? vorlageSperren(rohVorschau, schreiber, freigaben) : {}),
    [rohVorschau, schreiber, freigaben],
  );
  const vorschau = useMemo(
    () => (rohVorschau ? ohneGesperrteTeile(rohVorschau, sperren) : undefined),
    [rohVorschau, sperren],
  );
  /*
   * Den mitgegebenen Abschnitt einmal ins Feld, sobald Formular und Abschnitte stehen (LLH-2410).
   * Nur einen, den es gibt: eine fremde Kennung stünde sonst als Zahl im Feld.
   */
  const abschnitteDa = abschnitteQuery.data;
  const vorbelegtRef = useRef(false);
  useEffect(() => {
    if (vorbelegtRef.current || vorAbschnittId == null || !vorschau || !abschnitteDa) return;
    vorbelegtRef.current = true;
    if (!abschnitteDa.some((a) => a.id === vorAbschnittId)) return;
    if (form.getFieldValue('abschnitt_id') == null) {
      form.setFieldValue('abschnitt_id', vorAbschnittId);
    }
  }, [vorAbschnittId, vorschau, abschnitteDa, form]);
  // Wahl je Stamm-ID über Abgleiche hinweg (D14): eine neu erscheinende Zeile bekommt ihre
  // Vorgabe, eine getroffene Wahl bleibt. Der Effekt hält sie fest; gerendert wird schon vorher
  // mit dem Abgleich, damit eine neue Zeile nicht einen Takt lang ohne Vorgabe steht.
  useEffect(() => {
    if (vorschau) setRohWahl((w) => reconcileWahl(w, vorschau));
  }, [vorschau]);
  const wahl = useMemo(
    () => (vorschau ? reconcileWahl(rohWahl, vorschau) : rohWahl),
    [rohWahl, vorschau],
  );

  const bilden = useMutation({
    mutationFn: (eingabe: AusVorlageEingabe) => createEinheitAusVorlage(einsatzId, eingabe),
    onMutate: () => zeilen.leere(),
    onError: (fehler) => {
      for (const [schluessel, grund] of gruendeJeZeile(fehler)) {
        zeilen.melde(schluessel, new ApiError(422, grund));
      }
      // Nach einer Ablehnung gleicht die Seite die Vorschau ab (D14): der neue Zustand steht dann
      // neben dem Grund.
      const isUeberholt =
        isVeraltet(fehler) || (fehler instanceof ApiError && fehler.status === 422);
      if (isUeberholt && vorlageId != null) {
        void qc.invalidateQueries({
          queryKey: einsatzKeys.einheitAusVorlage(einsatzId, vorlageId),
        });
      }
    },
    onSuccess: (ergebnis) => {
      for (const key of [
        einsatzKeys.einheiten(einsatzId),
        einsatzKeys.personal(einsatzId),
        einsatzKeys.fahrzeuge(einsatzId),
        einsatzKeys.material(einsatzId),
        einsatzKeys.etb(einsatzId),
        einsatzKeys.kraefteZeitachse(einsatzId),
      ])
        void qc.invalidateQueries({ queryKey: key });
      message.success('Einheit gebildet');
      if (!stehtRef.current) return;
      // In den Arbeitsplatz der neuen Einheit (D12; seit LLH-2559 statt des Seitenblicks).
      void navigate(einheitDetailPfad(einsatzId, ergebnis.einheit_id));
    },
  });

  if (einsatzQuery.isLoading || vorschauQuery.isLoading)
    return <ModulGerippeSeite modulKey="einheiten" />;
  if (!einsatzQuery.data) {
    return (
      <SeitenFehler
        text="Einsatz nicht gefunden oder kein Zugriff"
        ursache={einsatzQuery.error}
        onWiederholen={() => void einsatzQuery.refetch()}
      />
    );
  }
  const einsatz = einsatzQuery.data;
  const darfSchreiben = darfImEinsatzSchreiben(einsatz, 'einheiten');
  const titel = 'Einheit aus Vorlage bilden';
  const breadcrumb = (
    <Breadcrumb
      items={[
        { title: <Link to="/einsaetze">Einsätze</Link> },
        { title: einsatz.bezeichnung },
        {
          title: (
            <ListenRueckweg to={kraefteuebersichtPfad(einsatzId)}>
              {modulName('kraefteuebersicht')}
            </ListenRueckweg>
          ),
        },
        { title: 'Aus Vorlage' },
      ]}
    />
  );
  // Eine Vorlage, die es nicht (mehr) gibt: unlesbare Kennung oder 404 (LLH-1960). Das Muster aus
  // `SeitenNichtGefunden`, ohne „Erneut abrufen“; der Weg zu „Aus Vorlage“ beginnt auf der Tafel
  // („Einheit bilden“, LLH-2542).
  if (vorlageId == null || istNichtGefunden(vorschauQuery.error)) {
    return (
      <SeitenNichtGefunden
        titel="Diese Vorlage gibt es nicht (mehr)"
        rueckweg={{ label: 'Zur Tafel', pfad: kraefteuebersichtPfad(einsatzId) }}
      />
    );
  }
  if (isNichtGeladen(vorschauQuery) || !vorschau) {
    return (
      <EinsatzSeite breadcrumb={breadcrumb} titel={titel} breite="schmal">
        <SeitenFehler
          text="Vorlage konnte nicht geladen werden"
          ursache={vorschauQuery.error}
          laedt={vorschauQuery.isFetching}
          onWiederholen={() => void vorschauQuery.refetch()}
        />
      </EinsatzSeite>
    );
  }

  const einheiten = einheitenQuery.data ?? [];
  const wurzelName = vorschau.knoten[0]?.name ?? '';
  const deckel = deckelGrund(vorschau, wahl);
  const zeilenSchluesselJetzt = new Set([
    ...vorschau.knoten.flatMap((k) =>
      k.fahrzeuge.map((f) => zeilenSchluessel('fahrzeug', f.fahrzeug_id)),
    ),
    ...allePersonen(vorschau).map((p) => zeilenSchluessel('personal', p.personal_id)),
    ...alleMaterial(vorschau).map((m) => zeilenSchluessel('material', m.vorlage_material_id)),
  ]);
  // Gründe ohne Zeile (aus der Vorlage gefallen) stehen über der Aktion, mit Kennung.
  const verwaisteGruende = zeilen.gemeldet().filter((k) => !zeilenSchluesselJetzt.has(k));

  const absenden = (werte: KopfWerte) => {
    const eingabe = buildAnfrage({
      vorlageId,
      name: werte.name,
      abschnittId: werte.abschnitt_id,
      vorschau,
      wahl,
    });
    setNamen(zeilenNamen(vorschau));
    return bilden.mutateAsync(eingabe);
  };

  return (
    <EinsatzSeite
      breadcrumb={breadcrumb}
      titel={titel}
      meta={wurzelName ? [wurzelName] : undefined}
      breite="schmal"
      hinweis={
        darfSchreiben ? undefined : (
          <RechteHinweis sichtbar text={einsatzRechteGrund(einsatz, 'einheiten')} />
        )
      }
    >
      <ErfassungsFormular<KopfWerte>
        form={form}
        initialValues={{ name: wurzelName, abschnitt_id: null }}
        erfassenText="Einheit bilden"
        laeuft={bilden.isPending}
        gesperrt={!darfSchreiben || deckel != null}
        speicherung={bilden}
        speicherFehlerTitel="Einheit nicht gebildet"
        speicherFehlerFallback="Bilden fehlgeschlagen"
        onErfassen={absenden}
        // Der Sprung ins Meldebild hängt am Ergebnis und steht deshalb in `onSuccess`.
        onFertig={() => {}}
        onAbbrechen={() => void navigate(kraefteuebersichtPfad(einsatzId))}
        zusammenfassung={
          <>
            {zusammenfassung(vorschau, wahl)}
            {deckel != null && (
              <Textstufe als="div" ton="alarm">
                {deckel}
              </Textstufe>
            )}
          </>
        }
      >
        <KopfFelder
          einsatzId={einsatzId}
          einheiten={einheiten}
          abschnitte={abschnitteQuery}
          // Anlegen braucht Freigabe und Schreibrecht Einsatzabschnitte (Server:
          // `EinsatzSchreibzugriff`, LLH-2282).
          darfAbschnittAnlegen={
            darfSchreiben &&
            !sprungGesperrt('einsatzabschnitte') &&
            darfImEinsatzSchreiben(einsatz, 'einsatzabschnitte')
          }
        />
        <Baum
          vorschau={vorschau}
          wahl={wahl}
          wurzelName={nameWert ?? wurzelName}
          einheiten={einheiten}
          sperren={sperren}
          gesperrt={!darfSchreiben}
          grund={(k) => zeilen.grund(k)?.fehler ?? null}
          onWahl={(art, zeile, an) =>
            setRohWahl((w) => setWahl(reconcileWahl(w, vorschau), art, zeile, an))
          }
          onMaterialWahl={(m, an) =>
            setRohWahl((w) => setMaterialWahl(reconcileWahl(w, vorschau), m, an))
          }
        />
        {verwaisteGruende.map((k) => (
          <div key={k}>
            <ZeilenFehler fehler={zeilen.grund(k)?.fehler} kennung={namen.get(k) ?? k} />
          </div>
        ))}
      </ErfassungsFormular>
    </EinsatzSeite>
  );
}

/** Namen aller Zeilen beim Absenden (Funkrufname, Name bzw. Bezeichnung). */
function zeilenNamen(v: VorlageVorschau): Map<string, string> {
  const m = new Map<string, string>();
  for (const k of v.knoten) {
    for (const f of k.fahrzeuge) m.set(zeilenSchluessel('fahrzeug', f.fahrzeug_id), f.funkrufname);
    for (const p of k.personal) m.set(zeilenSchluessel('personal', p.personal_id), p.name);
    for (const x of k.material) {
      m.set(zeilenSchluessel('material', x.vorlage_material_id), x.bezeichnung);
    }
  }
  return m;
}

/**
 * Name der obersten Einheit und Abschnitt. Den Abschnitt fragt auch der Dialog „Einheit bilden“
 * und gibt ihn mit (LLH-2410); hier lässt er sich noch ändern oder anlegen.
 */
function KopfFelder({
  einsatzId,
  einheiten,
  abschnitte,
  darfAbschnittAnlegen,
}: {
  einsatzId: number;
  einheiten: Parameters<typeof isNameVergeben>[1];
  abschnitte: AbschnittWahlProps['abschnitte'];
  darfAbschnittAnlegen: boolean;
}) {
  const name =
    (Form.useWatch('name', Form.useFormInstance<KopfWerte>()) as string | undefined) ?? '';
  const vergeben = isNameVergeben(name, einheiten);
  return (
    <>
      <Feld
        label="Name"
        name="name"
        rules={[pflicht('Name', { whitespace: true })]}
        // Warnung, keine Sperre (D15): zwei Züge derselben Vorlage sind legitim.
        validateStatus={vergeben ? 'warning' : undefined}
        help={vergeben ? 'Name schon vergeben' : undefined}
      >
        <Input maxLength={EINHEIT_NAME_MAX} />
      </Feld>
      <Feld label="Abschnitt" name="abschnitt_id">
        <AbschnittWahl
          einsatzId={einsatzId}
          abschnitte={abschnitte}
          darfAnlegen={darfAbschnittAnlegen}
          placeholder="ohne Abschnitt"
        />
      </Feld>
    </>
  );
}

interface BaumProps {
  vorschau: VorlageVorschau;
  wahl: Wahl;
  wurzelName: string;
  einheiten: Parameters<typeof isNameVergeben>[1];
  /** Gesperrte Teile mit Grund (`vorlageSperren`, LLH-2525). */
  sperren: VorlageSperren;
  gesperrt: boolean;
  grund: (schluessel: string) => unknown;
  onWahl: (art: ZeilenArt, zeile: VorschauFahrzeug | VorschauPersonal, an: boolean) => void;
  onMaterialWahl: (m: VorschauMaterial, an: boolean) => void;
}

/** Tiefe eines Knotens im Baum der Vorlage (Wurzel 0). */
function tiefen(knoten: readonly VorschauKnoten[]): Map<number, number> {
  const t = new Map<number, number>();
  for (const k of knoten) {
    t.set(k.vorlage_id, k.ueber_vorlage_id != null ? (t.get(k.ueber_vorlage_id) ?? 0) + 1 : 0);
  }
  return t;
}

const UEBERSCHRIFTEN: PaneelUeberschrift[] = ['h2', 'h3', 'h4', 'h5', 'h6'];

/** Der Baum der Vorlage: je Einheit ein Paneel, Fahrzeuge mit ihrer Besatzung, dann der Rest. */
function Baum({
  vorschau,
  wahl,
  wurzelName,
  einheiten,
  sperren,
  gesperrt,
  grund,
  onWahl,
  onMaterialWahl,
}: BaumProps) {
  const { token } = useRollen();
  const tiefe = tiefen(vorschau.knoten);
  const gruende = [sperren.fahrzeuge, sperren.personal, sperren.material].filter(
    (g): g is string => g != null,
  );
  return (
    <Stapel abstand="sm">
      {gruende.length > 0 && (
        <Typography.Text type="secondary" data-lfh="vorlage-gesperrt">
          {gruende.join(' · ')}
        </Typography.Text>
      )}
      {vorschau.knoten.map((k, i) => {
        const t = tiefe.get(k.vorlage_id) ?? 0;
        const name = i === 0 ? wurzelName.trim() || k.name : k.name;
        const fahrzeugIds = new Set(k.fahrzeuge.map((f) => f.fahrzeug_id));
        const ohne = k.personal.filter(
          (p) => p.fahrzeug_id == null || !fahrzeugIds.has(p.fahrzeug_id),
        );
        return (
          <Paneel
            key={k.vorlage_id}
            titel={name}
            ueberschrift={UEBERSCHRIFTEN[Math.min(t, UEBERSCHRIFTEN.length - 1)]}
            meta={
              <span>
                <Wortlaut>{k.typ_label}</Wortlaut>
                {k.funkrufname && (
                  <>
                    {' · '}
                    <Kennung stufe="monoKlein">{k.funkrufname}</Kennung>
                  </>
                )}
              </span>
            }
            koerperPolster
            style={{ marginInlineStart: t * token.margin }}
          >
            {i > 0 && isNameVergeben(k.name, einheiten) && (
              <Typography.Text type="warning" style={{ display: 'block' }}>
                Name schon vergeben
              </Typography.Text>
            )}
            {k.fahrzeuge.map((f) => (
              <div key={f.fahrzeug_id}>
                <KraftZeile
                  art="fahrzeug"
                  zeile={f}
                  wahl={wahl}
                  gesperrt={gesperrt}
                  grund={grund(zeilenSchluessel('fahrzeug', f.fahrzeug_id))}
                  onWahl={onWahl}
                  beschriftung={
                    <>
                      <Kennung stufe="monoGross">{f.funkrufname}</Kennung>
                      {f.fahrzeugtyp && (
                        <Typography.Text type="secondary"> {f.fahrzeugtyp}</Typography.Text>
                      )}
                    </>
                  }
                />
                <div style={{ marginInlineStart: token.marginLG }}>
                  {k.personal
                    .filter((p) => p.fahrzeug_id === f.fahrzeug_id)
                    .map((p) => (
                      <PersonZeile
                        key={p.personal_id}
                        person={p}
                        vorschau={vorschau}
                        wahl={wahl}
                        gesperrt={gesperrt}
                        grund={grund(zeilenSchluessel('personal', p.personal_id))}
                        onWahl={onWahl}
                      />
                    ))}
                </div>
              </div>
            ))}
            {ohne.length > 0 && (
              <div>
                {k.fahrzeuge.length > 0 && (
                  <Typography.Text type="secondary">Ohne Fahrzeug</Typography.Text>
                )}
                {ohne.map((p) => (
                  <PersonZeile
                    key={p.personal_id}
                    person={p}
                    vorschau={vorschau}
                    wahl={wahl}
                    gesperrt={gesperrt}
                    grund={grund(zeilenSchluessel('personal', p.personal_id))}
                    onWahl={onWahl}
                  />
                ))}
              </div>
            )}
            {k.material.length > 0 && (
              <div>
                <Typography.Text type="secondary">Material</Typography.Text>
                {k.material.map((m) => (
                  <MaterialZeile
                    key={m.vorlage_material_id}
                    position={m}
                    vorschau={vorschau}
                    wahl={wahl}
                    gesperrt={gesperrt}
                    grund={grund(zeilenSchluessel('material', m.vorlage_material_id))}
                    onWahl={onMaterialWahl}
                  />
                ))}
              </div>
            )}
          </Paneel>
        );
      })}
    </Stapel>
  );
}

function PersonZeile({
  person,
  vorschau,
  wahl,
  gesperrt,
  grund,
  onWahl,
}: {
  person: VorschauPersonal;
  vorschau: VorlageVorschau;
  wahl: Wahl;
  gesperrt: boolean;
  grund: unknown;
  onWahl: BaumProps['onWahl'];
}) {
  const verlaesst = verlaesstFahrzeug(person, vorschau, wahl);
  const gewaehlt = wahl.personal.get(person.personal_id)?.an === true;
  const hinweise = [
    // Nur an einer gewählten Person: wer nicht mitkommt, braucht den Hinweis nicht.
    gewaehlt && ohneFahrzeug(person, vorschau, wahl) ? 'ohne Fahrzeug' : null,
    verlaesst != null ? `verlässt «${verlaesst}»` : null,
  ].filter((h): h is string => h != null);
  return (
    <KraftZeile
      art="personal"
      zeile={person}
      wahl={wahl}
      gesperrt={gesperrt}
      grund={grund}
      onWahl={onWahl}
      hinweise={hinweise}
      // Umgehängt endet die Führung (LLH-1461): die Marke steht wie in Liste und Ansicht schon
      // vor dem Wechsel am Wert.
      marke={
        person.zustand === 'gebunden' && person.einheitsfuehrer ? (
          <Marke style={{ marginInlineEnd: 0 }}>Einheitsführer</Marke>
        ) : undefined
      }
      beschriftung={
        <>
          {person.name}
          {person.staerke_position && (
            <Typography.Text type="secondary">
              {' '}
              {POSITION_LABELS[person.staerke_position]}
            </Typography.Text>
          )}
        </>
      }
    />
  );
}

/**
 * Eine Material-Position (LLH-1261): Kästchen mit Menge und Bezeichnung, daneben der Zustand als
 * Wort, darunter der Ort und der Grund einer Ablehnung. Ort ist das Fahrzeug der Vorlage, wenn es
 * mitkommt, sonst „an der Einheit“ (D3). Gesperrt (außer Dienst, schon im Einsatz) nur, solange
 * nicht angehakt; kein „umhängen“.
 */
function MaterialZeile({
  position,
  vorschau,
  wahl,
  gesperrt,
  grund,
  onWahl,
}: {
  position: VorschauMaterial;
  vorschau: VorlageVorschau;
  wahl: Wahl;
  gesperrt: boolean;
  grund: unknown;
  onWahl: BaumProps['onMaterialWahl'];
}) {
  const { token } = useRollen();
  const an = wahl.material.get(position.vorlage_material_id) === true;
  const fahrzeug =
    position.fahrzeug_id == null
      ? undefined
      : vorschau.knoten
          .flatMap((k) => k.fahrzeuge)
          .find((f) => f.fahrzeug_id === position.fahrzeug_id && kommtMit(f, wahl));
  const ort = anDerEinheit(position, vorschau, wahl)
    ? 'an der Einheit'
    : fahrzeug
      ? `auf «${fahrzeug.funkrufname}»`
      : null;
  return (
    <div
      data-lfh="vorlage-zeile"
      data-zeile={zeilenSchluessel('material', position.vorlage_material_id)}
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        columnGap: token.marginSM,
        paddingBlock: zielEinzug(token),
      }}
    >
      <Checkbox
        checked={an}
        disabled={gesperrt || (isMaterialGesperrt(position.zustand) && !an)}
        onChange={(e) => onWahl(position, e.target.checked)}
        style={{ flex: '1 1 auto', minWidth: 0 }}
      >
        {position.menge}× {position.bezeichnung}
        {position.bestandsnummer && (
          <span style={monoStil('mono')}> {position.bestandsnummer}</span>
        )}
      </Checkbox>
      <Typography.Text type="secondary" data-lfh="vorlage-zustand" style={{ whiteSpace: 'nowrap' }}>
        {materialZustandWort(position)}
      </Typography.Text>
      {((an && ort != null) || grund != null) && (
        <div style={{ flexBasis: '100%', paddingInlineStart: token.marginLG }}>
          {an && ort != null && (
            <Textstufe als="div" stufe="textKlein" ton="gedaempft">
              {ort}
            </Textstufe>
          )}
          <ZeilenFehler fehler={grund} />
        </div>
      )}
    </div>
  );
}

/**
 * Eine Kraft: beschriftetes Kästchen (Name, an einer gebundenen Kraft „umhängen aus «X»“),
 * daneben der Zustand als Wort, darunter Hinweise und der Grund einer Ablehnung. Gesperrt
 * (außer Dienst) nur, solange nicht angehakt: ein vorher gesetztes Häkchen lässt sich lösen.
 * Wurde die Kraft erst nach dem Anhaken gebunden, steht darunter der Griff „umhängen aus «X»“
 * (LLH-1237): ein Klick übernimmt sie, statt das Häkchen zu lösen und neu zu setzen.
 */
function KraftZeile({
  art,
  zeile,
  wahl,
  gesperrt,
  grund,
  onWahl,
  beschriftung,
  hinweise = [],
  marke,
}: {
  art: ZeilenArt;
  zeile: VorschauFahrzeug | VorschauPersonal;
  wahl: Wahl;
  gesperrt: boolean;
  grund: unknown;
  onWahl: BaumProps['onWahl'];
  beschriftung: ReactNode;
  hinweise?: string[];
  /** Marke vor dem Zustand, etwa „Einheitsführer“ an einer gebundenen Person. */
  marke?: ReactNode;
}) {
  const { token } = useRollen();
  const id =
    art === 'fahrzeug'
      ? (zeile as VorschauFahrzeug).fahrzeug_id
      : (zeile as VorschauPersonal).personal_id;
  const eintrag = (art === 'fahrzeug' ? wahl.fahrzeuge : wahl.personal).get(id);
  const an = eintrag?.an === true;
  const umhaengen = showsUmhaengen(zeile, eintrag) ? umhaengenText(art, zeile) : null;
  const griff = !gesperrt && offersUmhaengen(zeile, eintrag) ? umhaengenText(art, zeile) : null;
  const kennung =
    art === 'fahrzeug' ? (zeile as VorschauFahrzeug).funkrufname : (zeile as VorschauPersonal).name;
  const zustandGesperrt = isGesperrt(art, zeile.zustand);
  return (
    <div
      data-lfh="vorlage-zeile"
      data-zeile={zeilenSchluessel(art, id)}
      // Zielabstand (Bedien-Leitlinie Kriterium 2): zwei Kästchen untereinander stehen
      // 0 / 8 / 16 px auseinander, je Zeile der halbe Abstand oben und unten (`zielEinzug`).
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        columnGap: token.marginSM,
        paddingBlock: zielEinzug(token),
      }}
    >
      <Checkbox
        checked={an}
        disabled={gesperrt || (zustandGesperrt && !an)}
        onChange={(e) => onWahl(art, zeile, e.target.checked)}
        style={{ flex: '1 1 auto', minWidth: 0 }}
      >
        {beschriftung}
        {umhaengen && <span> · {umhaengen}</span>}
      </Checkbox>
      {marke}
      <Typography.Text type="secondary" data-lfh="vorlage-zustand" style={{ whiteSpace: 'nowrap' }}>
        {zustandWort(art, zeile)}
      </Typography.Text>
      {(hinweise.length > 0 || grund != null || griff != null) && (
        <div style={{ flexBasis: '100%', paddingInlineStart: token.marginLG }}>
          {hinweise.length > 0 && (
            <MetaZeile>
              {hinweise.map((h) => (
                <MetaZeile.Teil key={h}>{h}</MetaZeile.Teil>
              ))}
            </MetaZeile>
          )}
          <ZeilenFehler fehler={grund} />
          {griff != null && (
            <div>
              <Button
                type="link"
                aria-label={`${griff} – ${kennung}`}
                onClick={() => onWahl(art, zeile, true)}
                style={{ paddingInline: 0 }}
              >
                {griff}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
