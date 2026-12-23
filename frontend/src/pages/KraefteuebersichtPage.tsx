import { IconAuto, IconPersonen, IconPlus } from '../icons';
import { useModulFreigabenStand, useSprungSperre } from '../einsatz/useSprungSperre';
import { useUhr } from '../abloesung/useUhr';
import { freigabeVon, KEINE_BERECHTIGUNG, modulName } from '../einsatz/modulRegistry';
import { Breadcrumb, Button, theme } from 'antd';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  einheitDetailPfad,
  einsatzkraftPfad,
  lageberichtDetailPfad,
  parseRouteId,
  personalPfad,
} from '../routing/deeplinks';
import { tafelZiel } from '../kraefte/tafel/tafelZiel';
import { useAdressWert } from '../routing/useAdressWert';
import { useLinkAuftrag } from '../routing/useLinkAuftrag';
import Kraefteverlauf from '../kraefte/verlauf/Kraefteverlauf';
import { einsatzKeys, globalKeys } from '../api/queryKeys';
import { ladeEinsatz } from '../api/einsaetze';
import {
  darfErfassungBeantragen,
  darfImEinsatzSchreiben,
  nurErfassen,
} from '../einsatz/schreibrecht';
import { einsatzRechteGrund } from '../components/nurAnsicht';
import { listAufgeloesteEinheiten } from '../api/einheiten';
import { listEntlassenesPersonal } from '../api/einsatzPersonal';
import { listEntlasseneFahrzeuge } from '../api/einsatzFahrzeuge';
import { listEntlassenesMaterial } from '../api/einsatzMaterial';
import { listeAbloesungen } from '../api/abloesungen';
import { abrufZustand, angehaltenOhneStand, zustandNachFreigabe } from '../api/abrufZustand';
import { kraftDauern, type Einstufung, type LaufendeDauer } from '../kraefte/zeitachse';
import { staerkeText } from '../anzeige/staerke';
import { baueKraeftebild, rendereMeldebildMarkdown, verdichte } from '../kraefte/kraeftebild';
import { einheitZeilen, type RasterZeile } from '../kraefte/meldebildRaster';
import { legeLageberichtAn } from '../api/lageberichte';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import { ModulGerippeSeite } from '../einsatz/ModulWechselGerippe';
import { SeitenFehler, SeitenLeer, SeitenSkeleton } from '../components/SeitenZustand';
import EinsatzSeite, { type Nebenweg } from '../components/EinsatzSeite';
import Druckkopf from '../components/druck/Druckkopf';
import { useDruckNebenwege } from '../components/druck/useDruckNebenwege';
import { useDruckModus } from '../components/druck/useDruckModus';
import EntlassenBlock from '../kraefte/EntlassenBlock';
import {
  toEntlassene,
  toEntlasseneFahrzeuge,
  toHerausgenommenesMaterial,
} from '../kraefte/entlassene';
import { gemeinsamerDatenstand } from '../components/Datenstand';
import { Knopfreihe, Segmentleiste } from '../components/instrument';
import { PANEEL_FEHLER_TITEL } from '../components/instrument/PaneelZustand';
import './kraefteuebersichtPrint.css';
import { MODUL_EINHEITEN_GESPERRT, modulSperre } from '../components/nurAnsicht';
import { funktionText } from '../kraefte/einsatzfunktionKern';
import { zeitKurz, zeitpunkt } from '../anzeige/zeitDarstellung';
import { abschnittDerEinheit } from '../kraefte/kraeftebaumKern';
import RueckmeldungDialog, {
  type RueckmeldungEinheit,
} from '../kraefte/meldebild/RueckmeldungDialog';
import MeldeblattDruck from '../kraefte/meldebild/MeldeblattDruck';
import { abloesungZiel, type AbloesungPlanen } from '../kraefte/meldebild/abloesungAusweg';
import { datenstandAufServeruhr, serverJetzt } from '../offline/serveruhr';
import EintreffenModal from '../nachforderungen/EintreffenModal';
import Fragezeile from '../kraefte/tafel/Fragezeile';
import { useTabletForm } from '../kraefte/useTabletForm';
import { aktiveTreffer, type FrageSchluessel } from '../kraefte/tafel/fragen';
import { frageZiel, useFrageAdresse } from '../kraefte/tafel/useFrageAdresse';
import { useKraefteLage } from '../kraefte/tafel/useKraefteLage';
import { baueTafel, ohneBelegt } from '../kraefte/tafel/tafelKern';
import KraefteTafel, { type TafelKontext } from '../kraefte/tafel/KraefteTafel';
import QuittungsZeile from '../kraefte/tafel/QuittungsZeile';
import { useTafelUmgliedern } from '../kraefte/tafel/useTafelUmgliedern';
import type { TafelRueckkehr } from '../kraefte/tafel/EinheitEntlassen';
import type { MenueEintrag } from '../components/MenueAusloeser';
import PersonalDisponierenModal from '../kraefte/PersonalDisponierenModal';
import EinheitBildenDialog from '../kraefte/EinheitBildenDialog';
import FahrzeugeDisponierenModal from '../kraefte/FahrzeugeDisponierenModal';
import { SeitenAnfang, type SeitenAnfangEinstieg } from '../components/SeitenAnfang';
import { freiImStamm, useVorlagenWeg, zahlWort } from '../kraefte/useAnfangsWege';
import { listePersonal } from '../api/personal';
import { listeFahrzeuge } from '../api/fahrzeuge';

/**
 * Seite „Kräfte“ (LLH-2540, Entwurf LLH-2294,
 * `docs/superpowers/specs/2026-12-08-zdjft09h-kraefte-einheiten-personal-design.md`). Route und
 * Schlüssel `kraefteuebersicht` bleiben, damit Deeplinks und gespeicherte Standardmodule halten.
 *
 * Aufbau: Kopf (Stärke, Einheiten und Fahrzeuge, Ansicht Tafel · Personen · Verlauf, „Einheit
 * bilden“, Nebenwege) → Fragezeile (sechs Fragen, eine Wahl hebt Treffer hervor) → Tafel (Spalte je
 * Einsatzabschnitt, Karte je Einheit) → Entlassen. Ein Klick auf eine Karte öffnet den Arbeitsplatz
 * der Einheit (LLH-2542; den Seitenblick davor ersetzt er seit LLH-2559). Die Tafel ist zunächst nur lesend,
 * Umgliedern folgt mit LLH-2541. Liste, Sichten, Suche und Filter der Kräfteübersicht (LLH-2241)
 * entfallen: die Tafel zeigt immer alles, die Fragezeile dämpft statt zu filtern.
 *
 * Ein Raster aus den ungefilterten Rohlisten trägt Tafel, Druck und Lagebericht.
 * Der Druck bleibt das bisherige Meldeblatt (`MeldeblattDruck`), nur auf Papier sichtbar.
 */

/**
 * Der Umfang für den Druckkopf — Einheitenzahl und Stärke in BOS-Schreibweise (`F/UF/M//Σ`).
 *
 * Bei gesetztem Filter nennt die Zeile den Ausschnitt und den Bezugswert („3 von 7 Einheiten ·
 * Stärke 1/0/5//6 von 2/3/10//15"). Rein und exportiert, damit beide Zweige ohne Rendern prüfbar
 * sind.
 */
export function meldebildMeta(args: {
  einheiten: number;
  einheitenGesamt: number;
  staerke: string;
  staerkeGesamt: string;
  gefiltert: boolean;
  /** Ohne Freigabe oder Liste der Einheiten ist ihre Zahl unbekannt (LLH-1462): keine „0 Einheiten“. */
  einheitenUnbekannt?: boolean;
}): string {
  if (args.einheitenUnbekannt) {
    return args.gefiltert
      ? `Stärke ${args.staerke} von ${args.staerkeGesamt}`
      : `Stärke ${args.staerkeGesamt}`;
  }
  const wort = args.einheitenGesamt === 1 ? 'Einheit' : 'Einheiten';
  if (!args.gefiltert) return `${args.einheitenGesamt} ${wort} · Stärke ${args.staerkeGesamt}`;
  return (
    `${args.einheiten} von ${args.einheitenGesamt} ${wort} · ` +
    `Stärke ${args.staerke} von ${args.staerkeGesamt}`
  );
}

/**
 * Ansicht der Seite in der Adresse (`?ansicht=`): die Tafel steht ohne Parameter. „Personen“ ist
 * eine eigene Ansicht (LLH-2543, Weiche `KraefteSeite`), die Wahl führt dorthin.
 */
type KraefteAnsicht = 'tafel' | 'verlauf';
type AnsichtWahl = KraefteAnsicht | 'personen';
const ANSICHT_ERLAUBT: Record<KraefteAnsicht, true> = { tafel: true, verlauf: true };

/** Die Einträge im ⋮ einer Karte. */
type KartenAktion = 'rueckmeldung' | 'einheit';

/** Eigene Einträge des ⋮ vor den Umgliederungswegen; deren Schlüssel kommen aus `useTafelUmgliedern`. */
const KARTEN_AKTIONEN: readonly string[] = ['rueckmeldung', 'einheit'] satisfies KartenAktion[];

export default function KraefteuebersichtPage() {
  const { id } = useParams();
  const einsatzId = Number(id);
  // Sprungziele in fremde Module (LFH-888, design.md D4): gesperrt mit Grund statt ins 403.
  const sprungGesperrt = useSprungSperre(einsatzId);
  const einheitenGesperrt = sprungGesperrt('einheiten');
  const lageberichtGesperrt = sprungGesperrt('lageberichte');
  const {
    freigaben,
    gescheitert: freigabenGescheitert,
    wiederholen: freigabenWiederholen,
  } = useModulFreigabenStand(einsatzId);
  // Die Listen der Nachbarmodule nur mit deren Freigabe (LLH-1462, Spec `modul-freigabe`): eine
  // gesperrte Liste wird nicht abgefragt, die Fläche nennt die Sperre statt eines Abruffehlers.
  const frei = {
    einheiten: freigabeVon('einheiten', freigaben),
    personal: freigabeVon('personal', freigaben),
    fahrzeuge: freigabeVon('fahrzeuge', freigaben),
    material: freigabeVon('material', freigaben),
    abschnitte: freigabeVon('einsatzabschnitte', freigaben),
    auftraege: freigabeVon('auftraege', freigaben),
    meldungen: freigabeVon('meldungen', freigaben),
    nachforderungen: freigabeVon('nachforderungen', freigaben),
  };
  const navigate = useNavigate();
  const { token } = theme.useToken();
  const tabletForm = useTabletForm();
  const { konventionen, konventionenOhneGeraet: gespeichert } = useAnzeigeKonventionen();
  // Seitenuhr im 30-s-Takt nach der Serveruhr (LLH-2324): „in 60 min“, Fristfarben und
  // „überfällig“ schlagen ohne Live-Ereignis um.
  const jetzt = useUhr();
  const druckt = useDruckModus();

  const [ansicht, setzeAnsicht] = useAdressWert<KraefteAnsicht>(
    'ansicht',
    ANSICHT_ERLAUBT,
    'tafel',
  );
  const imVerlauf = ansicht === 'verlauf';
  const [aktiveFragen, setzeFrage] = useFrageAdresse();
  const [disponierenOffen, setDisponierenOffen] = useState(false);
  const [bildenOffen, setBildenOffen] = useState(false);
  /** „Fahrzeuge disponieren“ der Startfläche (LLH-2640). */
  const [fahrzeugeOffen, setFahrzeugeOffen] = useState(false);

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const {
    einheitenQuery,
    personalQuery,
    fahrzeugeQuery,
    materialQuery,
    abschnitteQuery,
    periodenQuery,
    grenzwerteQuery,
    personalBekannt,
    auftraegeZustand,
    rueckmeldungZustand,
    erwartetZustand,
    roh,
    raster,
    rueckmeldungJeZeile,
    jetztMs,
    einstufungen,
    hinweiseJeKey,
    nachforderungenDaten,
    erwartetZeilen,
    fragen,
  } = useKraefteLage(einsatzId, frei, freigabenGescheitert, jetzt, konventionen);
  // Nachweis der beendeten Kräfte (LLH-1079, LLH-1235): Blöcke unter der Tafel und im Lagebericht.
  const entlasseneQuery = useQuery({
    queryKey: einsatzKeys.personalEntlassene(einsatzId),
    queryFn: () => listEntlassenesPersonal(einsatzId),
    enabled: frei.personal === true,
  });
  const fahrzeugeEntlasseneQuery = useQuery({
    queryKey: einsatzKeys.fahrzeugeEntlassene(einsatzId),
    queryFn: () => listEntlasseneFahrzeuge(einsatzId),
    enabled: frei.fahrzeuge === true,
  });
  // Aufgelöste Einheiten (LLH-1079) stehen seit LLH-2542 hier statt auf der Seite „Einheiten“.
  const aufgeloesteQuery = useQuery({
    queryKey: einsatzKeys.einheitenAufgeloeste(einsatzId),
    queryFn: () => listAufgeloesteEinheiten(einsatzId),
    enabled: frei.einheiten === true,
  });
  const materialEntlassenQuery = useQuery({
    queryKey: einsatzKeys.materialEntlassene(einsatzId),
    queryFn: () => listEntlassenesMaterial(einsatzId),
    enabled: frei.material === true,
  });
  // Ausweg „Ablösung planen“ der Dienst-Hinweise (LLH-2501): die laufenden Schichten aus demselben
  // Cache wie Seite Ablösung und Überblick, nur solange eine Karte einen solchen Hinweis zeigt.
  const hatDienst = useMemo(
    () =>
      [...hinweiseJeKey.values()].some((hs) =>
        hs.some((h) => h.art === 'dienst_zu_lang' || h.art === 'ruhe_zu_kurz'),
      ),
    [hinweiseJeKey],
  );
  const abloesungFrei = freigabeVon('abloesung', freigaben);
  const abloesungenQuery = useQuery({
    queryKey: einsatzKeys.abloesungListe(einsatzId, 'laufend'),
    queryFn: () => listeAbloesungen(einsatzId, 'laufend'),
    enabled: abloesungFrei === true && hatDienst,
  });
  const abloesungZustand = zustandNachFreigabe(
    abloesungenQuery,
    abloesungFrei,
    freigabenGescheitert,
  );
  const abloesungVon = useCallback(
    (eid: number): AbloesungPlanen | null => {
      const dienst = (hinweiseJeKey.get(`eh-${eid}`) ?? []).some(
        (h) => h.art === 'dienst_zu_lang' || h.art === 'ruhe_zu_kurz',
      );
      if (!dienst) return null;
      if (abloesungZustand === 'gesperrt') return { gesperrt: KEINE_BERECHTIGUNG };
      if (abloesungZustand === 'fehler') return { gesperrt: 'Ablösungen nicht abrufbar' };
      if (abloesungZustand === 'laden' || !abloesungenQuery.data) return { wartet: true };
      return { ziel: abloesungZiel(einsatzId, eid, abloesungenQuery.data) };
    },
    [hinweiseJeKey, abloesungZustand, abloesungenQuery.data, einsatzId],
  );

  const [buchenId, setBuchenId] = useState<number | null>(null);
  const treffer = useMemo(() => aktiveTreffer(fragen, aktiveFragen), [fragen, aktiveFragen]);
  /** Eine Frage wählen; die gewählte noch einmal hebt auf. */
  const waehleFrage = (f: FrageSchluessel) =>
    setzeFrage(aktiveFragen.size === 1 && aktiveFragen.has(f) ? null : f);

  /** Wirksamer Abschnitt je Einheit (eigener, sonst der der Obereinheit). */
  const abschnittJeEinheit = useMemo(() => abschnittDerEinheit(roh.einheiten), [roh.einheiten]);
  const tafel = useMemo(
    () =>
      baueTafel(
        raster,
        abschnitteQuery.data ?? [],
        (eid) => abschnittJeEinheit.get(eid)?.id ?? null,
      ),
    [raster, abschnitteQuery.data, abschnittJeEinheit],
  );

  const gesamt = useMemo(() => verdichte(roh.personal, roh.fahrzeuge, roh.material), [roh]);

  const periodenZustand = zustandNachFreigabe(periodenQuery, frei.einheiten, freigabenGescheitert);
  // „Im Einsatz“ je Einheit für den Druck des Meldeblatts.
  const grenzwerte = grenzwerteQuery.data;
  const imEinsatzJeEinheit = useMemo(() => {
    const m = new Map<number, { dauer: LaufendeDauer; einstufung: Einstufung | null }>();
    for (const e of periodenQuery.data ?? []) {
      const d = kraftDauern(e.perioden, jetztMs).laufend;
      if (d) m.set(e.einheit_id, { dauer: d, einstufung: einstufungen?.get(e.einheit_id) ?? null });
    }
    return m;
  }, [periodenQuery.data, einstufungen, jetztMs]);
  // Umgliedern fragt sein Modul (LLH-2282): Einheiten und, als Ziel, Fahrzeuge.
  const darfEinheitenFrueh = darfImEinsatzSchreiben(einsatzQuery.data, 'einheiten');
  const darfFahrzeugeFrueh = darfImEinsatzSchreiben(einsatzQuery.data, 'fahrzeuge');
  /**
   * Klick auf der Tafel (LLH-2542, LLH-2559): eine Einheit öffnet ihren Arbeitsplatz, mit einem
   * Mittel (Hinweis „Ansehen“) dort markiert; eine freie Person die Ansicht der Einsatzkraft, die
   * Karte „Ohne Einheit“ die Ansicht „Personen“. Ist das Ziel gesperrt, öffnet sich nichts
   * (`kraefte/tafel/tafelZiel.ts`).
   */
  const sperren = useMemo(
    () => ({
      einheiten: einheitenGesperrt,
      personal: sprungGesperrt('personal'),
      fahrzeuge: sprungGesperrt('fahrzeuge'),
      material: sprungGesperrt('material'),
    }),
    [einheitenGesperrt, sprungGesperrt],
  );
  const oeffne = useCallback(
    (key: string, mittel: string | null = null) => {
      const ziel = tafelZiel(einsatzId, key, mittel, sperren);
      if (ziel) void navigate(ziel);
    },
    [einsatzId, sperren, navigate],
  );
  /** „Ansehen“ am Namen einer Person: die Ansicht der Einsatzkraft. */
  const ansehenPerson = useCallback(
    (_karte: string, mittel: string) => {
      const ep = /^ep-(\d+)$/.exec(mittel)?.[1];
      if (ep != null && !sperren.personal) void navigate(einsatzkraftPfad(einsatzId, Number(ep)));
    },
    [einsatzId, sperren.personal, navigate],
  );
  // Ein Hinweis trägt seinen Ausweg (LLH-2274): die Rückmeldung der Einheit wird am Hinweis
  // erfasst. Ohne lesbare Meldungen gibt es keinen Hinweis und damit keinen Ausweg.
  const [rueckmeldungFuer, setRueckmeldungFuer] = useState<RueckmeldungEinheit | null>(null);
  const meldungenLesbar = rueckmeldungZustand === 'daten';
  const darfRueckmeldung = darfErfassungBeantragen(einsatzQuery.data, 'meldungen');
  const onRueckmeldung = useMemo(
    () =>
      meldungenLesbar && darfRueckmeldung
        ? (z: RasterZeile) => {
            if (z.einheitId == null) return;
            setRueckmeldungFuer({
              einheitId: z.einheitId,
              bezeichnung: z.bezeichnung,
              funkrufname: z.funkrufname ?? null,
            });
          }
        : undefined,
    [meldungenLesbar, darfRueckmeldung],
  );

  /**
   * Umgliedern auf der Tafel (LLH-2541): Menü am Namen und am ⋮, Ziehen mit der Maus, Quittung mit
   * Rückgängig. Ohne Schreibrecht Einheiten stehen die Wege gesperrt da.
   */
  const umgliedern = useTafelUmgliedern({
    einsatzId,
    einheiten: roh.einheiten,
    fahrzeuge: roh.fahrzeuge,
    personal: roh.personal,
    abschnitte: frei.abschnitte === true ? roh.abschnitte : null,
    einheitenGrund: darfEinheitenFrueh
      ? null
      : einsatzQuery.data
        ? einsatzRechteGrund(einsatzQuery.data, 'einheiten')
        : '',
    fahrzeugGrund:
      frei.fahrzeuge === false
        ? modulSperre(['Fahrzeuge'])
        : darfFahrzeugeFrueh
          ? null
          : einsatzQuery.data
            ? einsatzRechteGrund(einsatzQuery.data, 'fahrzeuge')
            : '',
    onAnsehen: ansehenPerson,
  });
  const { kartenEintraege, onKarte: onKarteUmgliedern } = umgliedern;
  // Entlassen im Arbeitsplatz der Einheit (LLH-2541, E1): die Seite kommt mit der Einheit im
  // Navigationszustand zurück, die Quittung mit Rückgängig steht dann hier über der Tafel.
  const location = useLocation();
  const ausArbeitsplatz = (location.state as TafelRueckkehr | null)?.einheitEntlassen;
  const rueckkehrErledigt = useRef<string | null>(null);
  const { zeigeEntlassung } = umgliedern.api;
  useEffect(() => {
    if (!ausArbeitsplatz || rueckkehrErledigt.current === location.key) return;
    rueckkehrErledigt.current = location.key;
    zeigeEntlassung(ausArbeitsplatz.eid, ausArbeitsplatz.name);
    void navigate(
      { pathname: location.pathname, search: location.search },
      { replace: true, state: null },
    );
  }, [ausArbeitsplatz, location, navigate, zeigeEntlassung]);
  const tafelUmgliedern = useMemo<TafelKontext['umgliedern']>(
    () =>
      frei.personal === true
        ? {
            personen: umgliedern.personen,
            ziehbar: umgliedern.ziehbar,
            fahrzeugZiele: umgliedern.fahrzeugZiele,
            ziehe: umgliedern.ziehe,
            platzVon: (epId) => {
              const ep = roh.personal.find((x) => x.id === epId);
              return ep
                ? { unit_id: ep.einheit_id ?? null, vehicle_id: ep.fahrzeug_id ?? null }
                : undefined;
            },
            eigenerAbschnitt: (eid) =>
              roh.einheiten.find((x) => x.id === eid)?.abschnitt_id ?? null,
          }
        : undefined,
    [
      frei.personal,
      umgliedern.personen,
      umgliedern.ziehbar,
      umgliedern.fahrzeugZiele,
      umgliedern.ziehe,
      roh.personal,
      roh.einheiten,
    ],
  );

  /**
   * Das ⋮ einer Karte: Umgliedern, „Rückmeldung erfassen“ und „Einheit öffnen“ (LLH-2542). Ein
   * eigenes „Ansehen“ gibt es seit LLH-2559 nicht mehr: die Karte öffnet den Arbeitsplatz.
   */
  const kartenMenue = useCallback(
    (z: RasterZeile): readonly MenueEintrag[] =>
      z.einheitId == null
        ? []
        : [
            ...kartenEintraege(z),
            ...(meldungenLesbar
              ? [
                  {
                    key: 'rueckmeldung' as const,
                    label: 'Rückmeldung erfassen',
                    ...(onRueckmeldung ? {} : { gesperrt: true as const }),
                  },
                ]
              : []),
            {
              key: 'einheit',
              label: 'Einheit öffnen',
              ...(einheitenGesperrt ? { gesperrt: true as const } : {}),
            },
          ],
    [meldungenLesbar, onRueckmeldung, einheitenGesperrt, kartenEintraege],
  );
  const onKartenMenue = useCallback(
    (key: string, z: RasterZeile) => {
      if (!KARTEN_AKTIONEN.includes(key)) {
        onKarteUmgliedern(key, z);
        return;
      }
      if (key === 'rueckmeldung') onRueckmeldung?.(z);
      else if (key === 'einheit' && z.einheitId != null)
        navigate(einheitDetailPfad(einsatzId, z.einheitId));
    },
    [onRueckmeldung, navigate, einsatzId, onKarteUmgliedern],
  );
  const tafelKontext = useMemo<TafelKontext>(
    () => ({
      einsatzId,
      auftraege: auftraegeZustand,
      rueckmeldung: { zustand: rueckmeldungZustand, jeZeile: rueckmeldungJeZeile },
      hinweise: hinweiseJeKey,
      jetzt,
      sprungGesperrt,
      personalBekannt,
      onRueckmeldung,
      abloesung: abloesungVon,
      menue: kartenMenue,
      onMenue: onKartenMenue,
      onOeffne: oeffne,
      umgliedern: tafelUmgliedern,
    }),
    [
      einsatzId,
      auftraegeZustand,
      rueckmeldungZustand,
      rueckmeldungJeZeile,
      hinweiseJeKey,
      jetzt,
      sprungGesperrt,
      personalBekannt,
      onRueckmeldung,
      abloesungVon,
      kartenMenue,
      onKartenMenue,
      oeffne,
      tafelUmgliedern,
    ],
  );

  /**
   * Startfläche der leeren Tafel (LLH-2640): erst wenn feststeht, dass weder Einheit noch Kraft
   * noch Erwartetes da ist, lädt sie, was ihre Wege zählen (Vorlagen, Stamm, Bestand). Erwartetes
   * stünde auf der Tafel selbst, ein Band braucht die leere Tafel also nie.
   */
  const anfangAktiv =
    einheitenQuery.isSuccess &&
    tafel.spalten.length === 0 &&
    !ohneBelegt(tafel.ohne, erwartetZeilen.length);
  const vorlagenWeg = useVorlagenWeg({
    einsatzId,
    einsatz: einsatzQuery.data,
    aktiv: anfangAktiv,
    inhalt: 'alle',
    onBilden: () => setBildenOffen(true),
    ohneVorlage: true,
  });
  const stammQuery = useQuery({
    // Derselbe Schlüssel wie der Dialog „Personal disponieren“: ein Cache-Fach.
    queryKey: globalKeys.personalListe('im-dienst'),
    queryFn: () => listePersonal(true),
    enabled: anfangAktiv && frei.personal === true,
  });
  const bestandQuery = useQuery({
    queryKey: globalKeys.fahrzeugeListe('im-dienst'),
    queryFn: () => listeFahrzeuge(true),
    enabled: anfangAktiv && frei.fahrzeuge === true,
  });

  // Der Druck klappt nichts auf: das Meldeblatt steht immer ganz im DOM (D9).
  const druckNebenwege = useDruckNebenwege({ vorbereiten: async () => true });

  const uebernehmen = useMutation({
    mutationFn: async () => {
      // Stand in der Anzeigezone: die DTG landet als Text im Lagebericht (LFH-692), also ohne die
      // Wahl am Gerät, in der Schreibweise des Einsatzes (LLH-2435).
      const stand = zeitpunkt(serverJetzt(), gespeichert);
      const bild = baueKraeftebild(
        roh.abschnitte,
        roh.einheiten,
        roh.personal,
        roh.fahrzeuge,
        roh.material,
      );
      const md = rendereMeldebildMarkdown(bild, stand, {
        personal: entlasseneQuery.data ? toEntlassene(entlasseneQuery.data) : null,
        fahrzeuge: fahrzeugeEntlasseneQuery.data
          ? toEntlasseneFahrzeuge(fahrzeugeEntlasseneQuery.data)
          : null,
        material: materialEntlassenQuery.data
          ? toHerausgenommenesMaterial(materialEntlassenQuery.data)
          : null,
        dtg: (iso) => zeitpunkt(iso, gespeichert),
      });
      // EIN Aufruf mit Startinhalt (LFH-548): der Bericht entsteht mit Text oder gar nicht.
      const lb = await legeLageberichtAn(einsatzId, {
        vorlage: 'freitext',
        titel: `Kräfteübersicht ${stand}`,
        abschnitte: [{ schluessel: 'text', text: md }],
      });
      return lb.id;
    },
    onSuccess: (lbId) => navigate(lageberichtDetailPfad(einsatzId, lbId)),
  });

  /*
   * Alte Links auf eine Einheit (`?einheit=`, LLH-1049) öffneten den Seitenblick; seit LLH-2559
   * führen sie in den Arbeitsplatz der Einheit. Ob es sie gibt, sagt dort die Seite („gibt es nicht
   * (mehr)“); ohne Freigabe der Einheiten bleibt die Tafel, und der Auftrag verschwindet.
   */
  const [searchParams] = useSearchParams();
  const einheitAuftrag = useLinkAuftrag();
  useEffect(() => {
    if (!searchParams.has('einheit') || einheitAuftrag.verbraucht()) return;
    const eid = parseRouteId(searchParams.get('einheit') ?? undefined);
    if (eid != null && frei.einheiten === undefined) return;
    if (eid == null || frei.einheiten === false || einheitenGesperrt) {
      einheitAuftrag.raeume('einheit');
      return;
    }
    void navigate(einheitDetailPfad(einsatzId, eid), { replace: true });
  }, [searchParams, einheitAuftrag, frei.einheiten, einheitenGesperrt, navigate, einsatzId]);

  // Sprungaufträge in die Tafel, einmal je Verlaufseintrag: `?erwartet=1` (Kachel „Zulauf“ des
  // Lagebilds, LLH-2295 D5) rollt zu „Erwartet“, `?filter_abschnitt=` (Überblick, LLH-2430) zur
  // Spalte des Abschnitts.
  const sprung = useLinkAuftrag();
  const tafelSteht =
    !imVerlauf && einheitenQuery.isSuccess && abrufZustand(abschnitteQuery) !== 'laden';
  useEffect(() => {
    const erwartet = searchParams.get('erwartet') === '1';
    const abschnitt = searchParams.get('filter_abschnitt');
    if (!erwartet && !abschnitt) return;
    if (sprung.verbraucht() || !tafelSteht) return;
    const ziel = erwartet
      ? document.getElementById('kraefte-erwartet')?.firstElementChild
      : document.querySelector(`[data-lfh="tafel-spalte"][data-key="sp-${abschnitt}"]`);
    ziel?.scrollIntoView?.({ block: 'nearest', inline: 'start' });
    sprung.weiter((p) => {
      p.delete('erwartet');
      p.delete('filter_abschnitt');
    });
  }, [searchParams, sprung, tafelSteht]);

  // Erstaufruf: Kopf sofort, damit er beim Eintreffen des Einsatzes nicht nachrutscht (LLH-1830).
  if (einsatzQuery.isLoading) return <ModulGerippeSeite modulKey="kraefteuebersicht" />;
  if (einsatzQuery.isError || !einsatzQuery.data) {
    return (
      <SeitenFehler
        text="Einsatz nicht gefunden oder kein Zugriff"
        onWiederholen={() => void einsatzQuery.refetch()}
      />
    );
  }
  const einsatz = einsatzQuery.data;
  const darfLagebericht = darfImEinsatzSchreiben(einsatz, 'lageberichte');
  const darfEinheiten = darfImEinsatzSchreiben(einsatz, 'einheiten');
  const darfPersonal = darfImEinsatzSchreiben(einsatz, 'personal');
  const darfNachforderungen = darfImEinsatzSchreiben(einsatz, 'nachforderungen');

  /** Ältester erfolgreicher Listenabruf — trägt Kopfzeile UND Druckstand. */
  const datenstand = gemeinsamerDatenstand(
    einheitenQuery.dataUpdatedAt,
    personalQuery.dataUpdatedAt,
    fahrzeugeQuery.dataUpdatedAt,
    materialQuery.dataUpdatedAt,
    abschnitteQuery.dataUpdatedAt,
  );

  /**
   * Die Nachbarmodule, die der Tafel ohne Freigabe fehlen (LLH-1462): ohne die Marke sähen
   * Karten und Stärke vollständig aus.
   */
  const mittelGesperrt = modulSperre(
    [
      frei.personal === false ? 'Personal' : null,
      frei.fahrzeuge === false ? 'Fahrzeuge' : null,
      frei.material === false ? 'Material' : null,
      frei.abschnitte === false ? 'Einsatzabschnitte' : null,
    ].filter((n): n is string => n != null),
  );
  /** Der Lagebericht braucht alle Listen (sonst trüge er „0 Positionen“ oder verlöre Abschnitte). */
  const berichtGesperrt = frei.einheiten === false ? MODUL_EINHEITEN_GESPERRT : mittelGesperrt;
  const berichtQuellenDa = (
    [
      [einheitenQuery, frei.einheiten],
      [personalQuery, frei.personal],
      [fahrzeugeQuery, frei.fahrzeuge],
      [materialQuery, frei.material],
      [abschnitteQuery, frei.abschnitte],
    ] as const
  ).every(([q, f]) => f === true && q.isSuccess);

  const einheitenUnbekannt = frei.einheiten === false || einheitenQuery.data === undefined;
  const staerkeGesamt = personalBekannt ? staerkeText(gesamt.staerke) : '—';
  /** Umfang für den Druckkopf. */
  const meta = meldebildMeta({
    einheiten: roh.einheiten.length,
    einheitenGesamt: roh.einheiten.length,
    staerke: staerkeGesamt,
    staerkeGesamt,
    einheitenUnbekannt,
    gefiltert: false,
  });
  const einheitenZahl = einheitZeilen(raster).filter((z) => z.einheitId != null).length;
  const kopfZusatz = [
    einheitenUnbekannt ? null : `${einheitenZahl} ${einheitenZahl === 1 ? 'Einheit' : 'Einheiten'}`,
    frei.fahrzeuge === true && fahrzeugeQuery.data
      ? `${gesamt.anzahlFahrzeuge} ${gesamt.anzahlFahrzeuge === 1 ? 'Fahrzeug' : 'Fahrzeuge'}`
      : null,
  ]
    .filter(Boolean)
    .join(' · ');
  /**
   * Kein Sprung beim Laden (Prüfliste 12): solange eine Liste der Kopfzeile noch lädt, hält ein
   * unsichtbarer Platzhalter ihre Breite. Sonst stand die Meta im ersten Bild neben dem Titel und
   * brach mit den Zahlen darunter (CLS 0,11 in `handschuh` bei 1280 px, `e2e/rahmen-cls-dichte`).
   */
  const laedt = (f: boolean | undefined, q: { data: unknown; isError: boolean }) =>
    f === undefined || (f === true && q.data === undefined && !q.isError);
  const kopfLaedt =
    laedt(frei.personal, personalQuery) ||
    laedt(frei.einheiten, einheitenQuery) ||
    laedt(frei.fahrzeuge, fahrzeugeQuery);
  const platzhalter = (text: string) => (
    <span aria-hidden="true" style={{ visibility: 'hidden' }}>
      {text}
    </span>
  );

  const lageberichtSperre = lageberichtGesperrt ? KEINE_BERECHTIGUNG : berichtGesperrt;
  const nebenwege: Nebenweg[] = [
    ...(darfPersonal && frei.personal === true
      ? [
          {
            key: 'disponieren',
            label: 'Personal disponieren',
            onWahl: () => setDisponierenOffen(true),
          },
        ]
      : []),
    ...druckNebenwege,
    ...(darfLagebericht
      ? [
          {
            key: 'lagebericht',
            // Solange die Listen laden, bleibt die Beschriftung gleich und der Knopf gesperrt: ein
            // Zusatz „(Listen laden …)“ machte den Kopf beim Laden breiter, die Aktionen brachen
            // in eine zweite Zeile und sprangen mit den Daten zurück (CLS 0,14 bei 1280 px,
            // `e2e/rahmen-cls-dichte.spec.ts`, LLH-2540).
            label:
              lageberichtSperre != null
                ? `In Lagebericht übernehmen (${lageberichtSperre})`
                : 'In Lagebericht übernehmen',
            laeuft: uebernehmen.isPending,
            ...(lageberichtSperre != null || !berichtQuellenDa ? { gesperrt: true as const } : {}),
            onWahl: () => uebernehmen.mutate(),
          },
        ]
      : []),
  ];

  const ladend =
    einheitenQuery.isLoading || (frei.einheiten === undefined && !freigabenGescheitert);
  const einheitenFehler =
    freigabenGescheitert || einheitenQuery.isError || angehaltenOhneStand(einheitenQuery);
  const tafelLeer = tafel.spalten.length === 0 && !ohneBelegt(tafel.ohne, erwartetZeilen.length);

  const buchen =
    buchenId != null ? (nachforderungenDaten?.find((n) => n.id === buchenId) ?? null) : null;

  /*
   * Die Wege, die die leere Tafel füllen (LLH-2640, Variante A): eine Einheit aus einer Vorlage,
   * Personal aus dem Stamm, Fahrzeuge aus dem Bestand. Jeder Weg schreibt in sein Modul und nennt
   * dessen Sperre selbst; ohne Freigabe des Moduls fehlt er. Gezählt wird, was der jeweilige Dialog
   * anbietet; unbekannt steht „—“, nie 0.
   */
  const imStamm = freiImStamm(stammQuery.data, [
    personalQuery.data?.map((ep) => ep.personal_id),
    entlasseneQuery.data?.map((ep) => ep.personal_id),
  ]);
  const imBestand = freiImStamm(bestandQuery.data, [
    fahrzeugeQuery.data?.map((ef) => ef.fahrzeug_id),
    fahrzeugeEntlasseneQuery.data?.map((ef) => ef.fahrzeug_id),
  ]);
  const darfFahrzeuge = darfImEinsatzSchreiben(einsatz, 'fahrzeuge');
  const einstiege: SeitenAnfangEinstieg[] = [
    ...vorlagenWeg.einstiege,
    ...(frei.personal === true
      ? [
          {
            label: 'Personal disponieren',
            icon: IconPersonen,
            zahl: imStamm,
            zahlWort: zahlWort(imStamm, ['Kraft verfügbar', 'Kräfte verfügbar']),
            onClick: () => setDisponierenOffen(true),
            gesperrt: darfPersonal ? null : einsatzRechteGrund(einsatz, 'personal'),
          },
        ]
      : []),
    ...(frei.fahrzeuge === true
      ? [
          {
            label: 'Fahrzeuge disponieren',
            icon: IconAuto,
            zahl: imBestand,
            zahlWort: zahlWort(imBestand, ['Fahrzeug verfügbar', 'Fahrzeuge verfügbar']),
            onClick: () => setFahrzeugeOffen(true),
            gesperrt: darfFahrzeuge ? null : einsatzRechteGrund(einsatz, 'fahrzeuge'),
          },
        ]
      : []),
  ];
  const [hauptweg, ...nebenwegeAnfang] = einstiege;
  const ansichtWahl: AnsichtWahl = ansicht;

  return (
    // `kraefte-print-root` bleibt die äußere Hülle: `kraefteuebersichtPrint.css` hängt daran.
    <div className="kraefte-print-root" data-lfh="druckwurzel">
      <EinsatzSeite
        titel={modulName('kraefteuebersicht')}
        breadcrumb={
          <Breadcrumb
            items={[
              { title: <Link to="/einsaetze">Einsätze</Link> },
              { title: einsatz.bezeichnung },
              { title: modulName('kraefteuebersicht') },
            ]}
          />
        }
        meta={kopfLaedt ? platzhalter('0/0/0//00') : <span title="Stärke">{staerkeGesamt}</span>}
        metaPlatzhalter="0/0/0//0"
        metaZusatz={
          kopfLaedt ? platzhalter('00 Einheiten · 00 Fahrzeuge') : kopfZusatz || undefined
        }
        dataUpdatedAt={datenstand}
        weitere={{ name: 'Weitere Aktionen zu den Kräften', eintraege: nebenwege }}
        aktionen={
          <Knopfreihe className="kraefte-no-print">
            <Segmentleiste<AnsichtWahl>
              beschriftung="Ansicht"
              wert={ansichtWahl}
              onWechsel={(a) => {
                // Die gewählte Frage geht mit und filtert dort die Liste (LLH-2547).
                if (a === 'personen') navigate(personalPfad(einsatzId, frageZiel(aktiveFragen)));
                else setzeAnsicht(a);
              }}
              optionen={[
                { wert: 'tafel', label: 'Tafel' },
                {
                  wert: 'personen',
                  label: 'Personen',
                  // Ohne Freigabe „Personal“ gesperrt, mit Grund (LLH-2543).
                  gesperrt:
                    frei.personal === false ? (modulSperre(['Personal']) ?? undefined) : undefined,
                },
                { wert: 'verlauf', label: 'Verlauf' },
              ]}
            />
            {darfEinheiten && (
              <Button
                type="primary"
                icon={
                  <span aria-hidden style={{ display: 'inline-flex' }}>
                    <IconPlus />
                  </span>
                }
                disabled={einheitenGesperrt}
                title={einheitenGesperrt ? KEINE_BERECHTIGUNG : undefined}
                // Der Dialog fragt hier (LLH-2542); danach öffnet der Arbeitsplatz der neuen Einheit.
                onClick={() => setBildenOffen(true)}
              >
                Einheit bilden
              </Button>
            )}
          </Knopfreihe>
        }
      >
        {/* ── Druckkopf ── Einsatz und Stand; am Schirm verborgen. */}
        <Druckkopf
          dokumentart={modulName('kraefteuebersicht')}
          einsatz={einsatz}
          sichtbarkeit="druck"
          zeilen={[
            {
              etikett: 'Stand',
              wert: zeitpunkt(datenstandAufServeruhr(datenstand), konventionen),
            },
            { etikett: 'Umfang', wert: meta },
          ]}
        />

        {uebernehmen.error != null && (
          <div className="kraefte-no-print" style={{ marginBlockEnd: token.margin }}>
            <SpeicherFehler
              fehler={uebernehmen.error}
              titel="Nicht in den Lagebericht übernommen"
              fallback="Übernahme fehlgeschlagen"
            />
          </div>
        )}

        {imVerlauf ? (
          <Kraefteverlauf
            einsatzId={einsatzId}
            abgeschlossenAt={einsatz.abgeschlossen_at}
            onEinheit={einheitenGesperrt ? undefined : (eid) => oeffne(`eh-${eid}`)}
          />
        ) : (
          <div
            className="kraefte-no-print"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: token.margin,
              marginBlock: token.marginLG,
            }}
          >
            <Fragezeile
              fragen={fragen}
              aktiv={aktiveFragen}
              onWahl={waehleFrage}
              form={tabletForm ? 'tablet' : 'voll'}
            />
            {mittelGesperrt && (
              <span data-lfh="meldebild-sperre" style={{ color: token.colorTextSecondary }}>
                {mittelGesperrt}
              </span>
            )}
            {frei.einheiten === false ? (
              <SeitenLeer titel={MODUL_EINHEITEN_GESPERRT} />
            ) : einheitenFehler ? (
              <SeitenFehler
                text={PANEEL_FEHLER_TITEL}
                onWiederholen={() => {
                  // Nur freie Listen: `refetch` liefe trotz `enabled: false` in den 403.
                  if (freigabenGescheitert) freigabenWiederholen();
                  if (frei.personal === true) void personalQuery.refetch();
                  if (frei.fahrzeuge === true) void fahrzeugeQuery.refetch();
                  if (frei.einheiten === true) void einheitenQuery.refetch();
                }}
              />
            ) : ladend ? (
              <div data-lfh="kraefte-tafel" aria-busy="true">
                <SeitenSkeleton zeilen={6} />
              </div>
            ) : tafelLeer && hauptweg ? (
              <SeitenAnfang
                titel="Keine Einheiten und keine Kräfte im Einsatz"
                einstiege={[hauptweg, ...nebenwegeAnfang]}
              />
            ) : tafelLeer ? (
              <SeitenLeer titel="Keine Einheiten und keine Kräfte im Einsatz" />
            ) : (
              <KraefteTafel
                form={tabletForm ? 'tablet' : 'voll'}
                tafel={tafel}
                erwartet={{
                  zustand: erwartetZustand,
                  zeilen: erwartetZeilen,
                  sperre: darfNachforderungen
                    ? null
                    : einsatzRechteGrund(einsatz, 'nachforderungen'),
                  onBuchen: setBuchenId,
                }}
                ctx={tafelKontext}
                treffer={treffer}
                halten={rueckmeldungFuer != null || buchenId != null || umgliedern.offen}
                eigeneSchritte={umgliedern.api.version}
                quittung={
                  umgliedern.api.quittung && (
                    <QuittungsZeile
                      quittung={umgliedern.api.quittung}
                      onRueckgaengig={umgliedern.api.rueckgaengig}
                      onSchliessen={umgliedern.api.schliesse}
                    />
                  )
                }
              />
            )}
          </div>
        )}

        {/* Das Meldeblatt: der bisherige Baum, nur auf Papier (D9); im Verlauf druckt der Verlauf. */}
        {!imVerlauf && (
          <MeldeblattDruck
            raster={raster}
            einsatzId={einsatzId}
            auftraegeZustand={auftraegeZustand}
            kontext={{
              zeit: (utc) => zeitKurz(utc, konventionen),
              handStatus: null,
              handFehler: () => null,
            }}
            rueckmeldung={{ zustand: rueckmeldungZustand, jeZeile: rueckmeldungJeZeile }}
            imEinsatz={{ zustand: periodenZustand, jeEinheit: imEinsatzJeEinheit, grenzwerte }}
            sprungGesperrt={sprungGesperrt}
            staerkeBekannt={personalBekannt}
            ladend={ladend}
            // Ohne Freigabe oder Abruf ist der Bestand unbekannt, nie leer (LLH-1462).
            leerText={
              <span>
                {frei.einheiten === false
                  ? MODUL_EINHEITEN_GESPERRT
                  : einheitenFehler
                    ? PANEEL_FEHLER_TITEL
                    : 'Keine Einheiten und keine Kräfte im Einsatz'}
              </span>
            }
          />
        )}

        {!imVerlauf && (
          <>
            {/* Personen und Fahrzeuge in einem Block wie im Lagebericht (LLH-1235). */}
            <EntlassenBlock
              titel="Entlassen"
              endeWort="entlassen"
              aufgeklappt={druckt}
              eintraege={[
                ...(entlasseneQuery.data ?? []).map((ep) => ({
                  id: ep.id,
                  schluessel: `person-${ep.id}`,
                  name: ep.name,
                  zusatz: funktionText(ep),
                  beendetAt: ep.beendet_at,
                })),
                ...(fahrzeugeEntlasseneQuery.data ?? []).map((ef) => ({
                  id: ef.id,
                  schluessel: `fahrzeug-${ef.id}`,
                  name: ef.funkrufname,
                  zusatz: ef.fahrzeugtyp,
                  beendetAt: ef.beendet_at,
                })),
              ]}
            />
            {/* Die lesende Ansicht der aufgelösten Einheit (LLH-1266) liegt auf ihrem Arbeitsplatz. */}
            <EntlassenBlock
              titel="Aufgelöst"
              endeWort="aufgelöst"
              aufgeklappt={druckt}
              eintraege={(aufgeloesteQuery.data ?? []).map((e) => ({
                id: e.id,
                name: e.name,
                zusatz: e.typ_label,
                beendetAt: e.aufgeloest_at,
              }))}
              ziel={(eid) => einheitDetailPfad(einsatzId, eid)}
            />
            <EntlassenBlock
              titel="Aus dem Einsatz genommen"
              endeWort="aus dem Einsatz genommen"
              aufgeklappt={druckt}
              eintraege={(materialEntlassenQuery.data ?? []).map((em) => ({
                id: em.id,
                name: em.bezeichnung,
                zusatz: `×${em.menge}`,
                beendetAt: em.beendet_at,
              }))}
            />
          </>
        )}
      </EinsatzSeite>

      <RueckmeldungDialog
        einsatzId={einsatzId}
        einheit={rueckmeldungFuer}
        einheiten={einheitenQuery.data ?? []}
        abschnitte={abschnitteQuery.data ?? []}
        ohneLagemeldungsart={nurErfassen(einsatzQuery.data, 'meldungen')}
        onSchliessen={() => setRueckmeldungFuer(null)}
      />
      <EintreffenModal
        einsatzId={einsatzId}
        nachforderung={darfNachforderungen ? buchen : null}
        onSchliessen={() => setBuchenId(null)}
      />
      <PersonalDisponierenModal
        offen={disponierenOffen}
        einsatzId={einsatzId}
        einsatz={einsatz}
        onSchliessen={() => setDisponierenOffen(false)}
      />
      {umgliedern.dialoge}
      {frei.fahrzeuge === true && darfFahrzeuge && (
        <FahrzeugeDisponierenModal
          offen={fahrzeugeOffen}
          einsatzId={einsatzId}
          einsatz={einsatz}
          onSchliessen={() => setFahrzeugeOffen(false)}
        />
      )}
      {darfEinheiten && !einheitenGesperrt && (
        <EinheitBildenDialog
          einsatzId={einsatzId}
          einsatz={einsatz}
          offen={bildenOffen}
          onSchliessen={() => setBildenOffen(false)}
        />
      )}
    </div>
  );
}
