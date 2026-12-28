import { isNichtGeladen } from '../../api/abrufZustand';
import { Alert, Button } from 'antd';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { fetchEinsatzSchichtmodell } from '../../api/abloesungen';
import { listeEinheiten } from '../../api/einheiten';
import { listeEinsatzPersonal } from '../../api/einsatzPersonal';
import { listeUhs } from '../../api/einsatzUhs';
import { listePersonal } from '../../api/personal';
import { einsatzKeys, globalKeys } from '../../api/queryKeys';
import {
  updateSchichtplanBlock,
  updateSchichtplanHelfer,
  erzeugeSchichten,
  fetchSchichtplan,
  createSchichtplanBlock,
  createSchichtplanHelfer,
  deleteSchichtplanBlock,
  deleteSchichtplanHelfer,
} from '../../api/schichtplan';
import type {
  AbloesungVorgabe,
  EinsatzAnzeige,
  QualiSollEintrag,
  Schichtplan,
  SchichtplanBlock,
  SchichtplanHelfer,
} from '../../api/types';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { datum, uhrzeit } from '../../anzeige/zeitDarstellung';
import { alsZeitpunkt } from '../../anzeige/zeitEingabe';
import { SegmentUmschalter, Segmentleiste, useRollen } from '../../components/instrument';
import { zielmodulGrund } from '../../components/nurAnsicht';
import { istKeyFreigegeben, type ModulKey } from '../../einsatz/modulRegistry';
import { useModulFreigaben } from '../../einsatz/useSprungSperre';
import { formatRegelKurz } from '../schichtmodellText';
import { useUhr } from '../useUhr';
import SchichtplanEinlesen from './SchichtplanEinlesen';
import HelferListe from './HelferListe';
import { spanneAus, type SpannenWahl } from './raster';
import SchichtplanEditor, { type SchichtplanEditorAdapter } from './SchichtplanEditor';
import SchichtplanWechselDialog from './SchichtplanWechselDialog';
import SchichtplanWechselLeiste from './SchichtplanWechselLeiste';
import {
  alsRasterBlock,
  buildZeilen,
  personenOptionen,
  postenEingabe,
  postenSchluessel,
} from './schichtplanZeilen';
import { serverJetztMs } from '../../offline/serveruhr';
import { useServeruhrVersatz } from '../../offline/useServeruhrVersatz';

/**
 * Ansicht „Schichtplan“ der Ablösung (`?ansicht=plan`, LLH-1554, Konzept LLH-1523 Abschnitt 6):
 * Raster mit Posten als Zeilen und der Zeit als Spalten, Personen zum Ziehen in der Seitenleiste,
 * der Blockdialog als Weg ohne Ziehen. Auf dem Handschirm eine Liste je Posten.
 *
 * Kein eigener Rechenweg: Lücke, Befunde und Soll-Kopie liefert der Server
 * (`frontend/src/kraefte/AGENTS.md`, „Schichtplan“), jeder Schreibweg antwortet mit dem ganzen
 * Plan, der den Cache ersetzt. Live kommt der Plan über `abloesung`. Uhrabhängige Befunde
 * (`abweichung`) fragt die Ansicht zu `naechste_pruefung_at` neu ab.
 *
 * Zeilen brauchen Einheiten (Modul Einheiten) und UHS (Modul Unfallhilfsstellen); ohne Freigabe
 * fehlen nur deren Posten ohne Blöcke. Personen brauchen das Modul Personal: ohne steht die
 * Seitenleiste gesperrt mit Grund, der Blockdialog ebenso (Server: 403).
 *
 * LLH-2525: Geschrieben wird an einer Einheit oder UHS nur mit Freigabe UND Schreibrecht in deren
 * Modul, mit Personen (auch Helfer, Wechsel, Einlesen, Löschen eines belegten Blocks) nur mit
 * beidem in Personal (`fordere_posten_modul` und Folgende am Server). Ohne steht die Zeile gesperrt
 * (`RasterZeile.gesperrt`): ihre Blöcke bleiben lesbar, der Grund steht im Blockdialog.
 *
 * LLH-1555 Welle 3: über dem Raster die Wechsel-Leiste (`SchichtplanWechselLeiste`), je Zeitpunkt
 * die Wechsel laut Plan mit ihrem Griff; ein gebündelter Hinweis springt mit `?wechsel=` hinein.
 *
 * LLH-1603: Höchstdienst und Mindestruhe stehen und werden bedient nur in Einstellungen › Ablösung
 * (LLH-2418, A4: die Lesezeile über dem Raster ist entfallen).
 *
 * LLH-1584: Strg/Alt beim Verschieben kopiert den Block (mit Personen, ohne Notiz), der Blockdialog
 * kopiert ihn als nächsten Block (ohne Personen) und öffnet die Kopie, „Blöcke erzeugen“ füllt
 * einen Zeitraum am Posten (`SchichtenErzeugenDialog`).
 *
 * Hülle des gemeinsamen `SchichtplanEditor` (Change `y106s29r-blockplan-kern`, D6): hier stehen
 * nur Laden, Zeilen, Personen, Vorgaben, Zeitspanne, Grenzwerte, Wechsel-Teil und die Aufrufe der
 * API des Einsatzes; Mutationen, Zug und Ablage und die Dialoge trägt der Editor.
 *
 * Helfer (design.md D7, Spec `kraefte-schichtplan`, „Helfer des Plans bedienen“): der Knopf
 * „Helfer“ in der Werkzeugzeile schaltet wie der Reiter einer Planung zwischen Plan und
 * `HelferListe`. Ohne Personal liefert der Plan `helfer: null`, die Liste steht gesperrt; ohne
 * Schreibrecht nur lesend. Eine Antwort ist der Helfer: er kommt sofort in den Plan im Cache
 * (Seitenleiste, Blockdialog), danach lädt der Plan neu (Namen in den Blöcken).
 */

interface SchichtplanAnsichtProps {
  einsatzId: number;
  /** Beginn des Einsatzes (Wire) für die Spanne „Einsatz“. */
  einsatzBeginn: string;
  /**
   * Die Rechte am Einsatz für die Zielmodule (LLH-2525): ein Block an einer Einheit oder UHS
   * schreibt dort, Personen schreiben in Personal. `darfSchreiben` bleibt das Recht der Ablösung.
   */
  einsatz: Partial<Pick<EinsatzAnzeige, 'meine_rechte'>>;
  darfSchreiben: boolean;
  /** Abschnitte in der Reihenfolge der Gliederung (Vorgaben der Ablösung). */
  abschnitte: readonly AbloesungVorgabe[];
  /**
   * Die Abschnitte sind geladen (oder gescheitert). Vorher friert die Zeilenschleuse nicht ein
   * (LLH-1604, `SchichtplanSchleuse`, `bereit`). Vorgabe `true`.
   */
  abschnitteBereit?: boolean;
  /** Weitere Werkzeuge rechts in der Werkzeugzeile (etwa der Fehler der Excel-Mappe). */
  werkzeuge?: ReactNode;
  /** „Schichtplan einlesen“ (LLH-1556) im Menü „Mehr“ anbieten (Schreibrecht und Personal). */
  einlesen?: boolean;
  /** Sprung `?wechsel=<minute>` (LLH-1555): dieser Zeitpunkt steht in der Wechsel-Leiste gewählt. */
  wechselSprung?: number;
  /** Kennung des Sprungs (`location.key`): derselbe Sprung noch einmal wählt erneut. */
  wechselSprungKennung?: string;
  /** Vollzug einer Schicht aus der Wechsel-Leiste; die Seite öffnet ihren Vollzug-Dialog. */
  onVollziehen?: (abloesungId: number) => void;
}

const SPANNEN: { wert: SpannenWahl; label: string }[] = [
  { wert: '6h', label: '6 h' },
  { wert: '12h', label: '12 h' },
  { wert: 'einsatz', label: 'Einsatz' },
];

export default function SchichtplanAnsicht({
  einsatzId,
  einsatzBeginn,
  einsatz,
  darfSchreiben,
  abschnitte,
  abschnitteBereit = true,
  werkzeuge,
  einlesen = false,
  wechselSprung,
  wechselSprungKennung,
  onVollziehen,
}: SchichtplanAnsichtProps) {
  const qc = useQueryClient();
  const { token } = useRollen();
  const { konventionen } = useAnzeigeKonventionen();
  const jetzt = useUhr().valueOf();
  const [spannenWahl, setSpannenWahl] = useState<SpannenWahl>('12h');
  const [isHelferOpen, setHelferOpen] = useState(false);
  const [einlesenOffen, setEinlesenOffen] = useState(false);
  // Gewählter Zeitpunkt der Wechsel-Leiste; ein neuer Sprung wählt seinen.
  const [wechselGewaehlt, setWechselGewaehlt] = useState<number | null>(wechselSprung ?? null);
  useEffect(() => {
    if (wechselSprung != null) setWechselGewaehlt(wechselSprung);
  }, [wechselSprung, wechselSprungKennung]);

  const freigaben = useModulFreigaben(einsatzId);
  const einheitenFrei = istKeyFreigegeben('einheiten', freigaben);
  const uhsFrei = istKeyFreigegeben('unfallhilfsstellen', freigaben);
  const personalFrei = istKeyFreigegeben('personal', freigaben);
  // Freigabe und Schreibrecht der Zielmodule (Server `fordere_posten_modul`, Personal bei Personen,
  // LLH-2282): ohne steht der Grund am Feld bzw. an der Zeile (LLH-2525).
  const zielGrund = (ziel: ModulKey) => zielmodulGrund(einsatz, ziel, freigaben);
  const personenGesperrt = zielGrund('personal');
  const einheitenGrund = zielGrund('einheiten');
  const uhsGrund = zielGrund('unfallhilfsstellen');

  const planKey = einsatzKeys.schichtplan(einsatzId);
  const planQuery = useQuery({
    queryKey: planKey,
    queryFn: () => fetchSchichtplan(einsatzId),
  });
  const einheitenQuery = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
    enabled: einheitenFrei,
  });
  const uhsQuery = useQuery({
    queryKey: einsatzKeys.uhs(einsatzId),
    queryFn: () => listeUhs(einsatzId),
    enabled: uhsFrei,
  });
  const einsatzPersonalQuery = useQuery({
    queryKey: einsatzKeys.personal(einsatzId),
    queryFn: () => listeEinsatzPersonal(einsatzId),
    enabled: personalFrei && personenGesperrt == null && darfSchreiben,
  });
  const stammQuery = useQuery({
    queryKey: globalKeys.personalListe('im-dienst'),
    queryFn: () => listePersonal(true),
    enabled: personalFrei && personenGesperrt == null && darfSchreiben,
  });
  // Schichtmodell des Einsatzes: teilt „Schichten erzeugen“ ohne eigene Länge (LLH-1584).
  const einsatzVorgabeQuery = useQuery({
    queryKey: einsatzKeys.abloesungEinsatzVorgabe(einsatzId),
    queryFn: () => fetchEinsatzSchichtmodell(einsatzId),
    enabled: darfSchreiben,
  });
  const einsatzModell = einsatzVorgabeQuery.data?.schichtmodell ?? null;
  const schichtmodellKurz = einsatzModell ? formatRegelKurz(einsatzModell, konventionen) : null;

  // Uhrabhängige Befunde (Plan gegen Ist ab Blockbeginn + 10 min) ändern sich ohne Ereignis. Der
  // Wecker rechnet nach der Serveruhr (LLH-2417): `naechste_pruefung_at` ist ein Serverzeitpunkt.
  const naechstePruefung = planQuery.data?.naechste_pruefung_at ?? null;
  const versatz = useServeruhrVersatz();
  useEffect(() => {
    if (!naechstePruefung) return;
    const bis = (alsZeitpunkt(naechstePruefung)?.valueOf() ?? 0) - serverJetztMs();
    const t = window.setTimeout(
      () => void qc.invalidateQueries({ queryKey: einsatzKeys.schichtplan(einsatzId) }),
      Math.max(1_000, Math.min(bis + 1_000, 2_147_000_000)),
    );
    return () => window.clearTimeout(t);
  }, [naechstePruefung, qc, einsatzId, versatz]);

  const plan = planQuery.data;
  const bloecke = useMemo(() => (plan?.bloecke ?? []).map(alsRasterBlock), [plan]);
  // Eine Zeile an einer Einheit oder UHS ohne Schreibrecht dort bleibt lesbar, aber gesperrt
  // (LLH-2525): der Server lehnt jeden Schreibweg an ihren Blöcken mit 403 ab.
  const zeilen = useMemo(
    () =>
      buildZeilen({
        einheiten: einheitenFrei ? einheitenQuery.data : undefined,
        uhs: uhsFrei ? uhsQuery.data : undefined,
        abschnitte,
        bloecke: plan?.bloecke ?? [],
      }).map((z) => {
        const art = postenEingabe(z.schluessel)?.art;
        const gesperrt = art === 'einheit' ? einheitenGrund : art === 'uhs' ? uhsGrund : undefined;
        return gesperrt == null ? z : { ...z, gesperrt };
      }),
    [
      einheitenFrei,
      einheitenQuery.data,
      uhsFrei,
      uhsQuery.data,
      abschnitte,
      plan,
      einheitenGrund,
      uhsGrund,
    ],
  );
  // Die Zeilen kommen aus vier Quellen; die Pause steht sofort da. Erst wenn alle geantwortet
  // haben, darf die Zeilenschleuse einfrieren (LLH-1604). Eine abgeschaltete Abfrage bleibt in
  // TanStack `isPending`, deshalb zählt sie nur mit Freigabe.
  const zeilenBereit =
    freigaben != null &&
    (!einheitenFrei || !einheitenQuery.isPending) &&
    (!uhsFrei || !uhsQuery.isPending) &&
    abschnitteBereit;
  const personen = useMemo(
    () =>
      personenGesperrt || !darfSchreiben
        ? null
        : einsatzPersonalQuery.data && stammQuery.data
          ? personenOptionen(einsatzPersonalQuery.data, stammQuery.data, plan?.helfer)
          : null,
    [personenGesperrt, darfSchreiben, einsatzPersonalQuery.data, stammQuery.data, plan],
  );
  const sollVorgabe = useMemo(() => {
    const m = new Map<string, number | null>();
    for (const e of einheitenQuery.data ?? [])
      m.set(
        postenSchluessel({ art: 'einheit', einheit_id: e.id }),
        e.soll ? e.soll.fuehrer + e.soll.unterfuehrer + e.soll.mannschaft : null,
      );
    for (const u of uhsQuery.data ?? [])
      m.set(postenSchluessel({ art: 'uhs', uhs_id: u.id }), u.soll_anzahl ?? null);
    return m;
  }, [einheitenQuery.data, uhsQuery.data]);
  // Wirksames Qualifikationssoll je Posten (Einheit, sonst ihr Typ; UHS), wie der Server kopiert.
  const qualiVorgabe = useMemo(() => {
    const m = new Map<string, readonly QualiSollEintrag[] | null>();
    for (const e of einheitenQuery.data ?? [])
      m.set(postenSchluessel({ art: 'einheit', einheit_id: e.id }), e.quali_soll ?? null);
    for (const u of uhsQuery.data ?? [])
      m.set(postenSchluessel({ art: 'uhs', uhs_id: u.id }), u.quali_soll ?? null);
    return m;
  }, [einheitenQuery.data, uhsQuery.data]);

  const beginn = alsZeitpunkt(einsatzBeginn)?.valueOf() ?? jetzt;
  const spanne = useMemo(
    () => spanneAus(spannenWahl, jetzt, beginn, bloecke),
    [spannenWahl, jetzt, beginn, bloecke],
  );

  // ── Adapter des Editors ── Jede Antwort ist der ganze Plan; er ersetzt den Cache.
  // Die Leiste reicht 36 h: ein Zeitpunkt an einem anderen Tag nennt sein Datum.
  const zeitpunktText = (ms: number) => {
    const u = uhrzeit(dayjs(ms), konventionen);
    const tag = datum(dayjs(ms), konventionen);
    return tag === datum(dayjs(jetzt), konventionen) ? u : `${tag} ${u}`;
  };
  // Wechsel aus dem Plan (LLH-1555): an der UHS mit Unfallhilfsstellen, immer mit Personal; je
  // mit Freigabe und Schreibrecht (Server `fordere_wechsel_module`, LLH-2525).
  const wechselMoeglich = (b: SchichtplanBlock) =>
    darfSchreiben &&
    personalFrei &&
    personenGesperrt == null &&
    !b.posten.aufgeloest &&
    (b.posten.art === 'pause' || (b.posten.art === 'uhs' && uhsFrei && uhsGrund == null));

  const setHelfer = (h: SchichtplanHelfer) =>
    qc.setQueryData<Schichtplan>(planKey, (p) =>
      p?.helfer
        ? {
            ...p,
            helfer: p.helfer.some((x) => x.id === h.id)
              ? p.helfer.map((x) => (x.id === h.id ? h : x))
              : [...p.helfer, h],
          }
        : p,
    );
  const helferAnzahl = plan?.helfer?.length;

  const adapter: SchichtplanEditorAdapter<Schichtplan> = {
    dataLfh: 'schichtplan-ansicht',
    bloecke: plan?.bloecke ?? [],
    rasterBloecke: bloecke,
    getBloecke: (p) => p.bloecke,
    zeilen,
    zeilenBereit,
    personen,
    personenGesperrt,
    sollVorgabe,
    qualiVorgabe,
    schichtmodell: schichtmodellKurz,
    jetzt,
    spanne,
    spanneSelect: (
      <Segmentleiste
        beschriftung="Zeitspanne"
        wert={spannenWahl}
        onWechsel={setSpannenWahl}
        optionen={SPANNEN}
        style={{ flex: 'none' }}
      />
    ),
    canWrite: darfSchreiben,
    // Erst mit geladenem Plan: die Meldung zählt nur, was vorher nicht darin stand.
    isErzeugenDisabled: !plan,
    beschriftung: 'Schichtplan',
    fehlerTitel: 'Schichtplan nicht geändert',
    mehr: einlesen
      ? [
          {
            key: 'einlesen',
            label: 'Schichtplan einlesen',
            onWahl: () => setEinlesenOffen(true),
          },
        ]
      : [],
    tools: (
      <>
        <SegmentUmschalter
          an={isHelferOpen}
          onWechsel={setHelferOpen}
          zugaenglicherName="Helfer"
          label="Helfer"
          zahl={helferAnzahl == null ? undefined : String(helferAnzahl)}
        />
        {werkzeuge}
        {einlesen && (
          <SchichtplanEinlesen
            einsatzId={einsatzId}
            offen={einlesenOffen}
            onSchliessen={() => setEinlesenOffen(false)}
          />
        )}
      </>
    ),
    // Ohne geladenen Plan bleibt das Raster mit Ladekreis bzw. Fehlerhinweis stehen: eine leere
    // Helferliste mit „Helfer anlegen“ behauptete sonst einen leeren Plan (Review zu LLH-1684).
    alternative:
      isHelferOpen && plan ? (
        <HelferListe
          dataLfh="schichtplan-helfer"
          helfer={plan.helfer ?? null}
          bloecke={plan?.bloecke ?? []}
          // Helfer anlegen, ändern und löschen schreibt in Personal (LLH-2525).
          readOnly={!darfSchreiben || personenGesperrt != null}
          api={{
            create: (body) => createSchichtplanHelfer(einsatzId, body),
            update: (helferId, body) => updateSchichtplanHelfer(einsatzId, helferId, body),
            delete: (helferId) => deleteSchichtplanHelfer(einsatzId, helferId),
          }}
          cache={{
            set: setHelfer,
            invalidate: () => qc.invalidateQueries({ queryKey: planKey }),
          }}
        />
      ) : undefined,
    header: (
      <>
        {isNichtGeladen(planQuery) && (
          <Alert
            type="error"
            showIcon
            style={{ marginBottom: token.marginSM }}
            title="Schichtplan konnte nicht geladen werden"
            action={<Button onClick={() => void planQuery.refetch()}>Erneut abrufen</Button>}
          />
        )}
      </>
    ),
    isLoading: planQuery.isLoading,
    api: {
      create: (body) => createSchichtplanBlock(einsatzId, body),
      update: (blockId, body) => updateSchichtplanBlock(einsatzId, blockId, body),
      delete: (b) => deleteSchichtplanBlock(einsatzId, b.id, b.version),
      erzeugen: (body) => erzeugeSchichten(einsatzId, body),
    },
    cache: {
      get: () => qc.getQueryData<Schichtplan>(planKey),
      set: (p) => qc.setQueryData(planKey, p),
      invalidate: () => void qc.invalidateQueries({ queryKey: planKey }),
    },
    wechsel: {
      canWechsel: wechselMoeglich,
      vollzug: (b) => {
        if (!darfSchreiben || !onVollziehen) return undefined;
        const eintrag = plan?.wechsel
          .flatMap((w) => w.eintraege)
          .find((e) => e.block_id === b.id && e.art === 'einheit' && e.stand === 'offen');
        const id = eintrag?.abloesung_id;
        return id != null ? () => onVollziehen(id) : undefined;
      },
      renderLeiste: (griff) =>
        plan && (
          <SchichtplanWechselLeiste
            wechsel={plan.wechsel}
            bloecke={plan.bloecke}
            jetzt={jetzt}
            formatZeit={zeitpunktText}
            gewaehlt={wechselGewaehlt}
            onWaehlen={setWechselGewaehlt}
            wechselGriff={griff}
            onVollziehen={darfSchreiben ? onVollziehen : undefined}
          />
        ),
      renderDialog: (blockId, onSchliessen) => (
        <SchichtplanWechselDialog
          key={`w-${blockId}`}
          einsatzId={einsatzId}
          blockId={blockId}
          onSchliessen={onSchliessen}
        />
      ),
    },
  };

  // Je Einsatz ein eigener Editor: Dialoge und eine offene Rückfrage (LLH-2424) gehören zum Plan,
  // an dem sie entstanden sind (`frontend/AGENTS.md`, „Drei Sorten Grenze“).
  return <SchichtplanEditor key={einsatzId} adapter={adapter} />;
}
