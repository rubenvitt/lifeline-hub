import { IconPlus } from '../icons';
import { useModulFreigabenStand, useSprungSperre } from '../einsatz/useSprungSperre';
import { useUhr } from '../abloesung/useUhr';
import {
  freigabeVon,
  istKeyFreigegeben,
  KEINE_BERECHTIGUNG,
  modulName,
} from '../einsatz/modulRegistry';
import { Breadcrumb, Button, theme } from 'antd';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  einheitDetailPfad,
  fahrzeugePfad,
  lageberichtDetailPfad,
  personalPfad,
} from '../routing/deeplinks';
import { useQueryParamSelektion } from '../routing/useQueryParamSelektion';
import { useAdressWert } from '../routing/useAdressWert';
import { useLinkAuftrag } from '../routing/useLinkAuftrag';
import Kraefteverlauf from '../kraefte/verlauf/Kraefteverlauf';
import { DeeplinkHinweis } from '../components/DeeplinkHinweis';
import { einsatzKeys, globalKeys } from '../api/queryKeys';
import { ladeEinsatz } from '../api/einsaetze';
import {
  darfErfassungBeantragen,
  darfImEinsatzSchreiben,
  hatRecht,
  nurErfassen,
} from '../einsatz/schreibrecht';
import { einsatzRechteGrund } from '../components/nurAnsicht';
import { listAufgeloesteEinheiten, listeEinheiten, setzeEinheitStatus } from '../api/einheiten';
import { listeEinsatzPersonal, listEntlassenesPersonal } from '../api/einsatzPersonal';
import { listeEinsatzFahrzeuge, listEntlasseneFahrzeuge } from '../api/einsatzFahrzeuge';
import { listEinsatzMaterial, listEntlassenesMaterial } from '../api/einsatzMaterial';
import { listeAbschnitte } from '../api/einsatzabschnitte';
import { listeOffeneAuftraege } from '../api/auftraege';
import { listeAbloesungen } from '../api/abloesungen';
import { holeRueckmeldungen } from '../api/meldungen';
import { listeNachforderungen } from '../api/nachforderungen';
import { rueckmeldungJeEinheit, seitEintreffenJeEinheit } from '../meldungen/rueckmeldung';
import {
  abrufZustand,
  angehaltenOhneStand,
  schlechtesterZustand,
  zustandNachFreigabe,
} from '../api/abrufZustand';
import { ladeZeitachseGrenzwerte, listeEinheitenPerioden } from '../api/kraefteZeitachse';
import { useEinheitStatusQuittung } from '../kraefte/useStatusQuittung';
import { useFahrzeugStatusWechsel } from '../kraefte/useFahrzeugStatusWechsel';
import { useMaterialStatusWechsel } from '../kraefte/useMaterialStatusWechsel';
import { materialDarstellung } from '../kraefte/materialPosten';
import type { MaterialStatus } from '../api/types';
import {
  buildEinstufungen,
  kraftDauern,
  type Einstufung,
  type LaufendeDauer,
} from '../kraefte/zeitachse';
import { listeFahrzeugStatus } from '../api/fahrzeugStatus';
import { staerkeText } from '../anzeige/staerke';
import {
  baueKraeftebild,
  rendereMeldebildMarkdown,
  verdichte,
  type Rohdaten,
} from '../kraefte/kraeftebild';
import {
  baueMeldebildRaster,
  einheitZeilen,
  rueckmeldungDerZeile,
  type RasterZeile,
  type RueckmeldungAnzeige,
} from '../kraefte/meldebildRaster';
import { handStatusOptionen, KEIN_HANDSTATUS } from '../kraefte/fmsTableauKern';
import { legeLageberichtAn } from '../api/lageberichte';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import { useZeilenFehler } from '../components/useZeilenFehler';
import StatusWahl from '../components/StatusWahl';
import { kategorieDarstellung } from '../theme/statusFarben';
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
import EinheitSeitenblick, {
  type DesinfektionErfassen,
  type RueckmeldungErfassen,
} from '../kraefte/meldebild/EinheitSeitenblick';
import RueckmeldungDialog, {
  type RueckmeldungEinheit,
} from '../kraefte/meldebild/RueckmeldungDialog';
import MeldeblattDruck, { type StatusKontext } from '../kraefte/meldebild/MeldeblattDruck';
import { abloesungZiel, type AbloesungPlanen } from '../kraefte/meldebild/abloesungAusweg';
import { hinweiseDerEinheit, type Hinweis } from '../kraefte/meldebild/hinweise';
import { datenstandAufServeruhr, serverJetzt } from '../offline/serveruhr';
import { erwarteteNachforderungen } from '../kraefte/erwartet';
import EintreffenModal from '../nachforderungen/EintreffenModal';
import Fragezeile from '../kraefte/tafel/Fragezeile';
import { aktiveTreffer, werteFragen, type FrageSchluessel } from '../kraefte/tafel/fragen';
import { useFrageAdresse } from '../kraefte/tafel/useFrageAdresse';
import { baueTafel, ohneBelegt } from '../kraefte/tafel/tafelKern';
import KraefteTafel, { type TafelKontext } from '../kraefte/tafel/KraefteTafel';
import QuittungsZeile from '../kraefte/tafel/QuittungsZeile';
import { useTafelUmgliedern } from '../kraefte/tafel/useTafelUmgliedern';
import type { TafelRueckkehr } from '../kraefte/tafel/EinheitEntlassen';
import type { MenueEintrag } from '../components/MenueAusloeser';
import PersonalDisponierenModal from '../kraefte/PersonalDisponierenModal';
import EinheitBildenDialog from '../kraefte/EinheitBildenDialog';

/**
 * Seite „Kräfte“ (LLH-2540, Entwurf LLH-2294,
 * `docs/superpowers/specs/2026-12-08-zdjft09h-kraefte-einheiten-personal-design.md`). Route und
 * Schlüssel `kraefteuebersicht` bleiben, damit Deeplinks und gespeicherte Standardmodule halten.
 *
 * Aufbau: Kopf (Stärke, Einheiten und Fahrzeuge, Ansicht Tafel · Personen · Verlauf, „Einheit
 * bilden“, Nebenwege) → Fragezeile (sechs Fragen, eine Wahl hebt Treffer hervor) → Tafel (Spalte je
 * Einsatzabschnitt, Karte je Einheit) → Entlassen. Ein Klick auf eine Karte öffnet den Seitenblick
 * der Einheit; ihn ersetzt der Arbeitsplatz (LLH-2542). Die Tafel ist zunächst nur lesend,
 * Umgliedern folgt mit LLH-2541. Liste, Sichten, Suche und Filter der Kräfteübersicht (LLH-2241)
 * entfallen: die Tafel zeigt immer alles, die Fragezeile dämpft statt zu filtern.
 *
 * Ein Raster aus den ungefilterten Rohlisten trägt Tafel, Seitenblick, Druck und Lagebericht.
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
 * bis zur eigenen Ansicht (LLH-2543) der Weg zur Seite Personal.
 */
type KraefteAnsicht = 'tafel' | 'verlauf';
type AnsichtWahl = KraefteAnsicht | 'personen';
const ANSICHT_ERLAUBT: Record<KraefteAnsicht, true> = { tafel: true, verlauf: true };

/** Hinweise je Einheitenschlüssel über das Raster; Einheiten ohne Hinweis fehlen. */
function hinweiseJeEinheit(
  raster: readonly RasterZeile[],
  rueckmeldung: ReadonlyMap<string, RueckmeldungAnzeige>,
  einstufungen: ReadonlyMap<number, Einstufung> | null,
): Map<string, readonly Hinweis[]> {
  const m = new Map<string, readonly Hinweis[]>();
  for (const z of einheitZeilen(raster)) {
    if (z.einheitId == null) continue;
    const h = hinweiseDerEinheit(z, rueckmeldung.get(z.key), einstufungen?.get(z.einheitId));
    if (h.length > 0) m.set(z.key, h);
  }
  return m;
}

/** Die Einträge im ⋮ einer Karte. */
type KartenAktion = 'ansehen' | 'rueckmeldung' | 'einheit';

/** Eigene Einträge des ⋮ vor den Umgliederungswegen; deren Schlüssel kommen aus `useTafelUmgliedern`. */
const KARTEN_AKTIONEN: readonly string[] = [
  'ansehen',
  'rueckmeldung',
  'einheit',
] satisfies KartenAktion[];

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
  const nachforderungenFrei = istKeyFreigegeben('nachforderungen', freigaben);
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
  const qc = useQueryClient();
  const { konventionen, konventionenOhneGeraet: gespeichert } = useAnzeigeKonventionen();
  // Seitenuhr im 30-s-Takt nach der Serveruhr (LLH-2324): „in 60 min“, Fristfarben und
  // „überfällig“ schlagen ohne Live-Ereignis um.
  const jetzt = useUhr();
  const druckt = useDruckModus();

  /** Schlüssel der Einheit im Seitenblick (`eh-<id>` oder „Ohne Einheit“). */
  const [blickKey, setBlickKey] = useState<string | null>(null);
  /** Hervorgehobenes Mittel im Seitenblick (Hinweis oder freie Person). */
  const [markiert, setMarkiert] = useState<string | null>(null);
  const [ansicht, setzeAnsicht] = useAdressWert<KraefteAnsicht>(
    'ansicht',
    ANSICHT_ERLAUBT,
    'tafel',
  );
  const imVerlauf = ansicht === 'verlauf';
  const [aktiveFragen, setzeFrage] = useFrageAdresse();
  const [disponierenOffen, setDisponierenOffen] = useState(false);
  const [bildenOffen, setBildenOffen] = useState(false);

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const einheitenQuery = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
    enabled: frei.einheiten === true,
  });
  const personalQuery = useQuery({
    queryKey: einsatzKeys.personal(einsatzId),
    queryFn: () => listeEinsatzPersonal(einsatzId),
    enabled: frei.personal === true,
  });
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
  const fahrzeugeQuery = useQuery({
    queryKey: einsatzKeys.fahrzeuge(einsatzId),
    queryFn: () => listeEinsatzFahrzeuge(einsatzId),
    enabled: frei.fahrzeuge === true,
  });
  const materialQuery = useQuery({
    queryKey: einsatzKeys.material(einsatzId),
    queryFn: () => listEinsatzMaterial(einsatzId),
    enabled: frei.material === true,
  });
  const abschnitteQuery = useQuery({
    queryKey: einsatzKeys.abschnitte(einsatzId),
    queryFn: () => listeAbschnitte(einsatzId),
    enabled: frei.abschnitte === true,
  });
  /** Stärken nur aus einer vorliegenden Personalliste; gesperrt oder noch ohne Daten „—“, nie 0. */
  const personalBekannt = frei.personal !== false && personalQuery.data !== undefined;
  // Zusatzabrufe. Jeder darf scheitern, ohne die Seite zu nehmen.
  const statusKatalogQuery = useQuery({
    queryKey: globalKeys.fahrzeugStatus(),
    queryFn: listeFahrzeugStatus,
  });
  // Nur offene (LFH-1071): derselbe Cache wie die ungefilterte Offen-Ansicht des Auftragsboards.
  const auftraegeQuery = useQuery({
    queryKey: einsatzKeys.auftraegePhase(einsatzId, 'offen', 'alle', 'alle'),
    queryFn: () => listeOffeneAuftraege(einsatzId),
    enabled: frei.auftraege === true,
  });
  // Liegt unter dem `meldungen`-Präfix und wird vom Live-Ereignis `meldung` mit invalidiert.
  const rueckmeldungenQuery = useQuery({
    queryKey: einsatzKeys.meldungenRueckmeldungen(einsatzId),
    queryFn: () => holeRueckmeldungen(einsatzId),
    enabled: frei.meldungen === true,
  });
  // Perioden je Einheit für „Im Einsatz“ (LFH-552) und die Grenzwerte der Einstufung (LLH-730).
  const periodenQuery = useQuery({
    queryKey: einsatzKeys.kraefteZeitachseEinheiten(einsatzId),
    queryFn: () => listeEinheitenPerioden(einsatzId),
    enabled: frei.einheiten === true,
  });
  const grenzwerteQuery = useQuery({
    queryKey: einsatzKeys.kraefteZeitachseGrenzwerte(einsatzId, 'einheiten'),
    queryFn: () => ladeZeitachseGrenzwerte(einsatzId, 'einheiten'),
    enabled: frei.einheiten === true,
  });
  // „Erwartet“ (LLH-2295): derselbe Cache wie Board und Block, live über `nachforderung`.
  const nachforderungenQuery = useQuery({
    queryKey: einsatzKeys.nachforderungen(einsatzId),
    queryFn: () => listeNachforderungen(einsatzId, {}),
    enabled: nachforderungenFrei,
  });

  const auftraegeZustand = zustandNachFreigabe(
    auftraegeQuery,
    frei.auftraege,
    freigabenGescheitert,
  );
  const rueckmeldungZustand = zustandNachFreigabe(
    rueckmeldungenQuery,
    frei.meldungen,
    freigabenGescheitert,
  );
  const einheitenZustand = zustandNachFreigabe(
    einheitenQuery,
    frei.einheiten,
    freigabenGescheitert,
  );
  const personalZustand = zustandNachFreigabe(personalQuery, frei.personal, freigabenGescheitert);
  // Dienstzeiten (LLH-2501): Perioden und Grenzwerte der Einheiten.
  const dienstZustand = schlechtesterZustand(
    zustandNachFreigabe(periodenQuery, frei.einheiten, freigabenGescheitert),
    zustandNachFreigabe(grenzwerteQuery, frei.einheiten, freigabenGescheitert),
  );
  const erwartetZustand = zustandNachFreigabe(
    nachforderungenQuery,
    frei.nachforderungen,
    freigabenGescheitert,
  );

  const roh = useMemo<Rohdaten>(
    () => ({
      abschnitte: abschnitteQuery.data ?? [],
      einheiten: einheitenQuery.data ?? [],
      personal: personalQuery.data ?? [],
      fahrzeuge: fahrzeugeQuery.data ?? [],
      material: materialQuery.data ?? [],
    }),
    [
      abschnitteQuery.data,
      einheitenQuery.data,
      personalQuery.data,
      fahrzeugeQuery.data,
      materialQuery.data,
    ],
  );
  const raster = useMemo(
    () =>
      baueMeldebildRaster({
        ...roh,
        statusKatalog: statusKatalogQuery.data ?? [],
        auftraege: auftraegeQuery.data ?? [],
      }),
    [roh, statusKatalogQuery.data, auftraegeQuery.data],
  );

  const rueckmeldungDaten = rueckmeldungZustand === 'daten' ? rueckmeldungenQuery.data : undefined;
  /**
   * Rückmeldung je Einheitenschlüssel — nur bei lesbaren Daten. Beim Laden, bei Fehler und bei
   * 403 bleibt die Tabelle leer, statt jede Einheit zu „nie zurückgemeldet“ zu machen. Hängt an
   * `jetzt`: „überfällig“ schlägt mit der Uhr um.
   */
  const rueckmeldungJeZeile = useMemo(() => {
    const m = new Map<string, RueckmeldungAnzeige>();
    if (!rueckmeldungDaten) return m;
    const je = rueckmeldungJeEinheit(rueckmeldungDaten);
    const seit = seitEintreffenJeEinheit(rueckmeldungDaten);
    for (const z of einheitZeilen(raster)) {
      const r = rueckmeldungDerZeile(z, je, jetzt, seit);
      if (r) m.set(z.key, r);
    }
    return m;
  }, [raster, rueckmeldungDaten, jetzt]);

  /**
   * Einstufung je Einheit (LLH-2501): dieselbe Funktion wie die Alarmzeile (`useAlarmZeile`), für
   * „Im Einsatz“, die Hinweise und „Ablösung fällig“; `null`, solange eine Quelle fehlt.
   */
  const jetztMs = jetzt.valueOf();
  const einstufungen = useMemo(() => {
    const perioden = periodenQuery.data;
    const grenzwerte = grenzwerteQuery.data;
    const einheiten = einheitenQuery.data;
    return perioden && grenzwerte && einheiten
      ? buildEinstufungen(einheiten, perioden, grenzwerte, jetztMs)
      : null;
  }, [periodenQuery.data, grenzwerteQuery.data, einheitenQuery.data, jetztMs]);
  const hinweiseJeKey = useMemo(
    () => hinweiseJeEinheit(raster, rueckmeldungJeZeile, einstufungen),
    [raster, rueckmeldungJeZeile, einstufungen],
  );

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

  const nachforderungenDaten = erwartetZustand === 'daten' ? nachforderungenQuery.data : undefined;
  const erwartetZeilen = useMemo(
    () =>
      nachforderungenDaten
        ? erwarteteNachforderungen(
            nachforderungenDaten,
            frei.einheiten === true ? (einheitenQuery.data ?? null) : null,
            jetztMs,
          )
        : [],
    [nachforderungenDaten, frei.einheiten, einheitenQuery.data, jetztMs],
  );
  const [buchenId, setBuchenId] = useState<number | null>(null);

  const fragen = useMemo(
    () =>
      werteFragen({
        raster,
        einheitenZustand,
        personal: { zustand: personalZustand, liste: personalQuery.data ?? [] },
        rueckmeldung: { zustand: rueckmeldungZustand, jeZeile: rueckmeldungJeZeile },
        hinweise: hinweiseJeKey,
        dienstZustand,
        erwartet: { zustand: erwartetZustand, zeilen: erwartetZeilen },
        zeit: (utc) => zeitKurz(utc, konventionen),
      }),
    [
      raster,
      einheitenZustand,
      personalZustand,
      personalQuery.data,
      rueckmeldungZustand,
      rueckmeldungJeZeile,
      hinweiseJeKey,
      dienstZustand,
      erwartetZustand,
      erwartetZeilen,
      konventionen,
    ],
  );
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

  /**
   * Handstatus einer Einheit ohne Fahrzeug, im Seitenblick (D6). Kein optimistisches Update: der
   * Status ist eine Ableitung des Servers, und die Antwort trägt ihn fertig.
   */
  const handFehler = useZeilenFehler<number>();
  const quittiereHandStatus = useEinheitStatusQuittung(einsatzId, statusKatalogQuery.data);
  const handStatusMutation = useMutation({
    mutationFn: (v: { eid: number; statusId: number | null }) =>
      setzeEinheitStatus(einsatzId, v.eid, v.statusId),
    onMutate: (v) => handFehler.beginne(v.eid),
    onSuccess: (antwort) => {
      quittiereHandStatus(antwort);
      return qc.invalidateQueries({ queryKey: einsatzKeys.einheiten(einsatzId) });
    },
    // Auch der Fehlerweg holt den Serverstand: ein 422 heißt meist, dass die Einheit inzwischen
    // ein Fahrzeug hat.
    onError: (e, v) => {
      void qc.invalidateQueries({ queryKey: einsatzKeys.einheiten(einsatzId) });
      handFehler.melde(v.eid, e, 'Status nicht gesetzt');
    },
  });

  const gesamt = useMemo(() => verdichte(roh.personal, roh.fahrzeuge, roh.material), [roh]);

  const periodenZustand = zustandNachFreigabe(periodenQuery, frei.einheiten, freigabenGescheitert);
  const grenzwerte = grenzwerteQuery.data;
  const imEinsatzJeEinheit = useMemo(() => {
    const m = new Map<number, { dauer: LaufendeDauer; einstufung: Einstufung | null }>();
    for (const e of periodenQuery.data ?? []) {
      const d = kraftDauern(e.perioden, jetztMs).laufend;
      if (d) m.set(e.einheit_id, { dauer: d, einstufung: einstufungen?.get(e.einheit_id) ?? null });
    }
    return m;
  }, [periodenQuery.data, einstufungen, jetztMs]);
  // Jede Bedienung fragt ihr Modul (LLH-2282): Handstatus die Einheiten, Fahrzeugstatus die
  // Fahrzeuge, Materialstatus und Desinfektion das Material.
  const darfEinheitenFrueh = darfImEinsatzSchreiben(einsatzQuery.data, 'einheiten');
  const darfFahrzeugeFrueh = darfImEinsatzSchreiben(einsatzQuery.data, 'fahrzeuge');
  const darfMaterialFrueh = darfImEinsatzSchreiben(einsatzQuery.data, 'material');
  const statusOptionen = useMemo(
    () => handStatusOptionen(statusKatalogQuery.data ?? []),
    [statusKatalogQuery.data],
  );
  const handLaeuft = handStatusMutation.isPending;
  const handEid = handStatusMutation.variables?.eid;
  const handMutate = handStatusMutation.mutate;
  const handStatus = useMemo<StatusKontext['handStatus']>(() => {
    if (!darfEinheitenFrueh) return null;
    const HandStatusZelle = (z: RasterZeile) => {
      const s = z.status;
      const aktuell =
        z.einheitStatus?.quelle === 'hand' ? (z.einheitStatus.status?.status_id ?? null) : null;
      return (
        <StatusWahl<number>
          darstellung={
            s && aktuell != null
              ? {
                  ...kategorieDarstellung(
                    z.einheitStatus!.status!.kategorie,
                    z.einheitStatus!.status!.fms_anker,
                  ),
                  label: s.code ? `${s.code} · ${s.wort}` : s.wort,
                }
              : null
          }
          aktuell={aktuell}
          farbe={aktuell != null ? z.einheitStatus?.status?.farbe : null}
          optionen={statusOptionen}
          kennung={z.bezeichnung}
          laeuft={handLaeuft && handEid === z.einheitId}
          gesperrt={handLaeuft}
          darfSchreiben
          onWaehlen={(wert) => {
            if (!handLaeuft && z.einheitId != null)
              handMutate({ eid: z.einheitId, statusId: wert === KEIN_HANDSTATUS ? null : wert });
          }}
        />
      );
    };
    return HandStatusZelle;
  }, [darfEinheitenFrueh, statusOptionen, handLaeuft, handEid, handMutate]);

  /**
   * FMS-Status eines Fahrzeugs im Seitenblick (LLH-2245): derselbe Schreibweg wie Fahrzeugliste und
   * FMS-Tableau (Sperre, optimistische Anzeige, Fehler je Zeile, Quittung). Ohne Schreibrecht oder
   * Katalog bleibt der Status lesend; ohne Freigabe der Fahrzeuge fehlt die Zeile und damit auch
   * der Auslöser.
   */
  const fahrzeugFehler = useZeilenFehler<number>();
  const fahrzeugWechsel = useFahrzeugStatusWechsel(
    einsatzId,
    statusKatalogQuery.data,
    fahrzeugFehler,
  );
  const fahrzeugJeId = useMemo(
    () => new Map((fahrzeugeQuery.data ?? []).map((ef) => [ef.id, ef])),
    [fahrzeugeQuery.data],
  );
  const fahrzeugStatus =
    darfFahrzeugeFrueh && (statusKatalogQuery.data?.length ?? 0) > 0
      ? (z: RasterZeile) => {
          const ef = z.mittelId != null ? fahrzeugJeId.get(z.mittelId) : undefined;
          if (!ef) return null;
          return (
            <StatusWahl<number>
              darstellung={fahrzeugWechsel.darstellungVon(ef)}
              {...fahrzeugWechsel.bedienungVon(ef)}
              darfSchreiben
            />
          );
        }
      : null;

  /**
   * Status eines Materialpostens im Seitenblick (LLH-2431): die Statusanzeige der Zeile ist ihr
   * Auslöser wie bei den Fahrzeugen. Ohne Schreibrecht bleibt der Status lesend; ohne Freigabe des
   * Materials fehlen die Zeilen und damit auch der Auslöser.
   */
  const materialFehler = useZeilenFehler<number>();
  const materialWechsel = useMaterialStatusWechsel(einsatzId, materialFehler);
  const materialJeId = useMemo(
    () => new Map((materialQuery.data ?? []).map((em) => [em.id, em])),
    [materialQuery.data],
  );
  const materialStatus = darfMaterialFrueh
    ? (z: RasterZeile) => {
        const em = z.mittelId != null ? materialJeId.get(z.mittelId) : undefined;
        if (!em) return null;
        const bedienung = materialWechsel.bedienungVon(em);
        return (
          <StatusWahl<MaterialStatus>
            darstellung={materialDarstellung({ ...em, status: bedienung.aktuell })}
            {...bedienung}
            darfSchreiben
          />
        );
      }
    : null;
  /**
   * Ausweg des Hinweises „Desinfektion nötig“ (LLH-2431, `frontend/AGENTS.md`, „Ein Hinweis trägt
   * seinen Ausweg“): der Knopf setzt den Posten wieder einsatzbereit, mit Quittung und Rückweg.
   * Eine eigene Angabe zur Desinfektion (wer, womit) führt die App nicht. Ohne Schreibrecht
   * gesperrt mit Kurzgrund (M16).
   */
  const desinfektionErfassen = (mittelKey: string): DesinfektionErfassen | null => {
    const em = mittelKey.startsWith('em-') ? materialJeId.get(Number(mittelKey.slice(3))) : null;
    if (!em || em.status !== 'desinfektion_noetig') return null;
    if (!darfMaterialFrueh) {
      return {
        gesperrt: einsatzQuery.data ? einsatzRechteGrund(einsatzQuery.data, 'material') : '',
      };
    }
    const laeuft = materialWechsel.laeuftFuer(em.id);
    return {
      onErfassen: () => materialWechsel.setze(em, 'einsatzbereit'),
      laeuft,
      wartet: materialWechsel.beschaeftigt && !laeuft,
      fehler: materialFehler.grund(em.id),
    };
  };

  /** Öffnet den Seitenblick einer Einheit, auf Wunsch mit hervorgehobenem Mittel. */
  const zeigeBlick = useCallback((key: string, mittel: string | null = null) => {
    setBlickKey(key);
    setMarkiert(mittel);
  }, []);
  /**
   * Klick auf eine Karte der Tafel (LLH-2542): eine Einheit öffnet ihren Arbeitsplatz. Ein Hinweis
   * oder eine freie Person (mit Mittel) und eine Karte ohne Einheit öffnen weiter den Seitenblick,
   * ebenso jede Karte, solange das Modul Einheiten gesperrt ist.
   */
  const oeffne = useCallback(
    (key: string, mittel: string | null = null) => {
      const eid = mittel == null ? /^eh-(\d+)$/.exec(key)?.[1] : undefined;
      if (eid != null && !einheitenGesperrt) {
        void navigate(einheitDetailPfad(einsatzId, Number(eid)));
        return;
      }
      zeigeBlick(key, mittel);
    },
    [einheitenGesperrt, navigate, einsatzId, zeigeBlick],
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
    onAnsehen: zeigeBlick,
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

  /** Das ⋮ einer Karte: die Wege des Seitenblicks, bis der Arbeitsplatz steht (LLH-2542). */
  const kartenMenue = useCallback(
    (z: RasterZeile): readonly MenueEintrag[] =>
      z.einheitId == null
        ? []
        : [
            { key: 'ansehen', label: 'Ansehen' },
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
      if (key === 'ansehen') zeigeBlick(z.key);
      else if (key === 'rueckmeldung') onRueckmeldung?.(z);
      else if (key === 'einheit' && z.einheitId != null)
        navigate(einheitDetailPfad(einsatzId, z.einheitId));
    },
    [zeigeBlick, onRueckmeldung, navigate, einsatzId, onKarteUmgliedern],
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

  // Ein Einsatzwechsel schließt den Seitenblick.
  useEffect(() => {
    setBlickKey(null);
    setMarkiert(null);
  }, [einsatzId]);

  // Sprung auf eine Einheit (LLH-1049): öffnet ihren Seitenblick. Erst mit frischen Listen, eine
  // gesperrte Liste hält den Sprung nicht auf (LLH-1462).
  const listenFrisch =
    frei.einheiten === true &&
    einheitenQuery.isSuccess &&
    !einheitenQuery.isFetching &&
    (
      [
        [personalQuery, frei.personal],
        [fahrzeugeQuery, frei.fahrzeuge],
      ] as const
    ).every(([q, f]) => f === false || (f === true && !q.isPending && !q.isFetching));
  const deeplinkHinweis = useQueryParamSelektion('einheit', listenFrisch, (eid) => {
    // Gegen das Raster, nicht die Rohliste: eine aufgelöste Einheit steht dort noch, hat aber keine
    // Zeile, und der Sprung ginge still ins Leere statt den Hinweis zu zeigen.
    if (!einheitZeilen(raster).some((z) => z.einheitId === eid)) return false;
    setBlickKey(`eh-${eid}`);
    setMarkiert(null);
  });

  // Sprungaufträge in die Tafel, einmal je Verlaufseintrag: `?erwartet=1` (Kachel „Zulauf“ des
  // Lagebilds, LLH-2295 D5) rollt zu „Erwartet“, `?filter_abschnitt=` (Überblick, LLH-2430) zur
  // Spalte des Abschnitts.
  const [searchParams] = useSearchParams();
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
  const darfFahrzeuge = darfImEinsatzSchreiben(einsatz, 'fahrzeuge');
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

  const blickZeile = blickKey
    ? (einheitZeilen(raster).find((z) => z.key === blickKey) ?? null)
    : null;
  // Im Seitenblick steht der Ausweg immer: ohne Recht gesperrt mit Kurzgrund (M16).
  const rueckmeldungImBlick: RueckmeldungErfassen | null =
    !meldungenLesbar || !blickZeile || blickZeile.einheitId == null
      ? null
      : onRueckmeldung
        ? { onOeffnen: () => onRueckmeldung(blickZeile) }
        : { gesperrt: einsatzRechteGrund(einsatz, 'meldungen', 'record') };
  const abloesungImBlick: AbloesungPlanen | null =
    blickZeile?.einheitId != null ? abloesungVon(blickZeile.einheitId) : null;

  const buchen =
    buchenId != null ? (nachforderungenDaten?.find((n) => n.id === buchenId) ?? null) : null;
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
                if (a === 'personen') navigate(personalPfad(einsatzId));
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

        <div className="kraefte-no-print">
          <DeeplinkHinweis lage={deeplinkHinweis} sache="Einheit" />
        </div>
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
            onEinheit={(eid) => oeffne(`eh-${eid}`)}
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
            <Fragezeile fragen={fragen} aktiv={aktiveFragen} onWahl={waehleFrage} />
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
            ) : tafelLeer ? (
              <SeitenLeer
                titel="Keine Einheiten und keine Kräfte im Einsatz"
                {...(darfEinheiten && !einheitenGesperrt
                  ? { aktion: { label: 'Einheit bilden', onClick: () => setBildenOffen(true) } }
                  : {})}
              />
            ) : (
              <KraefteTafel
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
                gewaehlt={blickKey}
                halten={
                  blickKey != null ||
                  rueckmeldungFuer != null ||
                  buchenId != null ||
                  umgliedern.offen
                }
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

      <EinheitSeitenblick
        einsatzId={einsatzId}
        zeile={blickZeile}
        rueckmeldung={blickZeile ? (rueckmeldungJeZeile.get(blickZeile.key) ?? null) : null}
        imEinsatz={
          blickZeile?.einheitId != null
            ? (imEinsatzJeEinheit.get(blickZeile.einheitId) ?? null)
            : null
        }
        grenzwerte={grenzwerte}
        hinweise={blickZeile ? (hinweiseJeKey.get(blickZeile.key) ?? []) : []}
        auftraege={auftraegeZustand}
        personalBekannt={personalBekannt}
        markiert={markiert}
        jetzt={jetzt}
        handStatus={handStatus}
        handFehler={blickZeile?.einheitId != null ? handFehler.grund(blickZeile.einheitId) : null}
        fahrzeugStatus={fahrzeugStatus}
        fahrzeugFehler={fahrzeugFehler.grund}
        sprungGesperrt={sprungGesperrt}
        abschnittVon={(eid) => abschnittJeEinheit.get(eid)?.id ?? null}
        helferLesbar={hatRecht(einsatz, 'incident:helpers')}
        // Im Seitenblick bleibt der Wechsel zu einer Unter- oder Übereinheit im Seitenblick.
        onEinheit={(eid) => zeigeBlick(`eh-${eid}`)}
        rueckmeldungErfassen={rueckmeldungImBlick}
        materialStatus={materialStatus}
        materialFehler={materialFehler.grund}
        desinfektionErfassen={desinfektionErfassen}
        abloesungPlanen={abloesungImBlick}
        // „Besatzung nicht erfasst“ führt zur Besatzung in der Fahrzeugliste (LLH-2431); nur wer
        // dort schreiben darf, bekommt den Sprung.
        besatzungZiel={(z) =>
          darfFahrzeuge && z.mittelId != null
            ? fahrzeugePfad(einsatzId, { fahrzeug: z.mittelId, besatzung: true })
            : null
        }
        onSchliessen={() => {
          setBlickKey(null);
          setMarkiert(null);
        }}
      />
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
