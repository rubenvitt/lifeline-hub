import { IconPlus } from '../icons';
import { useModulFreigabenStand, useSprungSperre } from '../einsatz/useSprungSperre';
import { useUhr } from '../abloesung/useUhr';
import {
  freigabeVon,
  istKeyFreigegeben,
  KEINE_BERECHTIGUNG,
  modulName,
} from '../einsatz/modulRegistry';
import { Breadcrumb, Button, Input, theme } from 'antd';
import dayjs from 'dayjs';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { Select } from '../components/Select';
import { Link, useNavigate, useParams } from 'react-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  einheitenPfad,
  fahrzeugePfad,
  kraefteuebersichtPfad,
  lageberichtDetailPfad,
  nachforderungenPfad,
  personalPfad,
} from '../routing/deeplinks';
import { useQueryParamSelektion } from '../routing/useQueryParamSelektion';
import { useAdressWert } from '../routing/useAdressWert';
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
import { listeEinheiten, setzeEinheitStatus } from '../api/einheiten';
import { listeEinsatzPersonal, listEntlassenesPersonal } from '../api/einsatzPersonal';
import { listeEinsatzFahrzeuge, listEntlasseneFahrzeuge } from '../api/einsatzFahrzeuge';
import { listEinsatzMaterial, listEntlassenesMaterial } from '../api/einsatzMaterial';
import { listeAbschnitte } from '../api/einsatzabschnitte';
import { listeOffeneAuftraege } from '../api/auftraege';
import { listeAbloesungen } from '../api/abloesungen';
import { holeRueckmeldungen } from '../api/meldungen';
import { listeNachforderungen } from '../api/nachforderungen';
import { zulaufBand } from '../kraefte/zulauf';
import { rueckmeldungJeEinheit, seitEintreffenJeEinheit } from '../meldungen/rueckmeldung';
import {
  abrufZustand,
  angehaltenOhneStand,
  schlechtesterZustand,
  zustandNachFreigabe,
  type AbrufZustand,
} from '../api/abrufZustand';
import { ladeZeitachseGrenzwerte, listeEinheitenPerioden } from '../api/kraefteZeitachse';
import { useMeldebildFilter } from '../kraefte/useMeldebildFilter';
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
  filtereKraefte,
  rendereMeldebildMarkdown,
  verdichte,
  type Rohdaten,
} from '../kraefte/kraeftebild';
import {
  baueMeldebildRaster,
  einheitenTreffer,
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
import Datensicht, { HERVORGEHOBEN, spaltenFuer } from '../components/Datensicht';
import { useSpaltenSchalterZustand } from '../components/SpaltenSchalter';
import { ModulGerippeSeite } from '../einsatz/ModulWechselGerippe';
import { SeitenFehler } from '../components/SeitenZustand';
import EinsatzSeite, { type Nebenweg } from '../components/EinsatzSeite';
import Druckkopf from '../components/druck/Druckkopf';
import { useDruckNebenwege } from '../components/druck/useDruckNebenwege';
import { useDruckModus } from '../components/druck/useDruckModus';
import EntlassenBlock from '../kraefte/EntlassenBlock';
import ErwartetBlock from '../kraefte/ErwartetBlock';
import {
  toEntlassene,
  toEntlasseneFahrzeuge,
  toHerausgenommenesMaterial,
} from '../kraefte/entlassene';
import { gemeinsamerDatenstand } from '../components/Datenstand';
import { Knopfreihe, Segmentleiste } from '../components/instrument';
import { PANEEL_FEHLER_TITEL } from '../components/instrument/PaneelZustand';
import './kraefteuebersichtPrint.css';
import {
  MODUL_EINHEITEN_GESPERRT,
  MODUL_FAHRZEUGE_GESPERRT,
  MODUL_PERSONAL_GESPERRT,
  modulSperre,
} from '../components/nurAnsicht';
import { funktionText } from '../kraefte/einsatzfunktionKern';
import { zeitKurz, zeitpunkt } from '../anzeige/zeitDarstellung';
import { Marke } from '../components/instrument/Marke';
import KraefteKennzahlen, { type KennzahlWert } from '../kraefte/meldebild/KraefteKennzahlen';
import AufmerksamkeitPaneel from '../kraefte/meldebild/AufmerksamkeitPaneel';
import { abschnittDerEinheit, eigeneAbschnitte } from '../kraefte/kraeftebaumKern';
import { sicherLesen, sicherSchreiben } from '../lib/sichererSpeicher';
import AbschnittSicht from '../kraefte/meldebild/AbschnittSicht';
import { abschnittSpalten } from '../kraefte/meldebild/abschnittSpalten';
import EinheitSeitenblick, {
  type DesinfektionErfassen,
  type RueckmeldungErfassen,
} from '../kraefte/meldebild/EinheitSeitenblick';
import RueckmeldungDialog, {
  type RueckmeldungEinheit,
} from '../kraefte/meldebild/RueckmeldungDialog';
import MeldeblattDruck, { type StatusKontext } from '../kraefte/meldebild/MeldeblattDruck';
import {
  EinheitZelle,
  FahrzeugChips,
  KraefteZelle,
  LageZelle,
  RueckmeldungKurz,
  type EinheitenSpaltenKontext,
} from '../kraefte/meldebild/einheitenSpalten';
import {
  gesuchteListenZeilen,
  SICHTEN,
  type ListenZeile,
  sichtTreffer,
  sichtZahlen,
  type MeldebildSicht,
  type SichtQuellen,
} from '../kraefte/meldebild/einheitenliste';
import { abloesungZiel, type AbloesungPlanen } from '../kraefte/meldebild/abloesungAusweg';
import { alleHinweise, hinweiseDerEinheit, type Hinweis } from '../kraefte/meldebild/hinweise';
import {
  aktiveFilterChips,
  LEERER_FILTER,
  type MeldebildFilter,
} from '../kraefte/meldebild/filter';
import { datenstandAufServeruhr, serverJetzt } from '../offline/serveruhr';

/**
 * Kräfteübersicht (Meldebild; LLH-2241, Spec
 * `docs/superpowers/specs/2026-11-30-c51heg4u-kraefteuebersicht-verstaendlich-design.md`).
 *
 * Aufbau (D1): Seitenkopf → Kennzahlen (Einheiten, Kräfte, Fahrzeuge, Zulauf) → „Braucht
 * Aufmerksamkeit“ → Werkzeugzeile (Sicht, Suche, Abschnitt, Träger) → Einheitenliste → Entlassen.
 * Die Einheit ist die Zeile; Fahrzeuge, Personen und Material stehen im Seitenblick.
 *
 * Drei Raster aus denselben Rohlisten:
 * - `rasterVoll` (ungefiltert): Seitenblick und seine Hinweise, Rückmeldung je Einheit. Der
 *   Seitenblick zeigt die ganze Einheit, auch wenn Suche oder Sicht nur einen Teil treffen.
 * - `rasterBasis` (nur Abschnitt und Träger): Kennzahlen, „Braucht Aufmerksamkeit“, die Zahlen
 *   der Sichten und die Hinweise der Liste — sie sagen, was es im gewählten Ausschnitt gibt, nicht
 *   was gerade gezeigt wird.
 * - `raster` (dazu Sicht und Suche): Meldeblatt und Lagebericht. Die Liste nimmt ihre Zeilen aus
 *   `rasterSicht` (ohne Suche) und die Auswahl der Suche aus `raster` (`gesuchteListenZeilen`).
 *
 * Der Druck bleibt das bisherige Meldeblatt (D9, `MeldeblattDruck`), nur auf Papier sichtbar.
 */

/** Gesetzte Filter als Zustand der Adresse; Typ und Marken in `kraefte/meldebild/filter.ts`. */
export type { MeldebildFilter };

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

/** Wortlaut der Sichten in der Segmentleiste (D4). */
export const SICHT_WORT: Record<MeldebildSicht, string> = {
  alle: 'Alle',
  aufmerksamkeit: 'Aufmerksamkeit',
  'ohne-auftrag': 'Ohne Auftrag',
  frei: 'Frei',
};

/**
 * Darstellung: Liste (D5) oder Spalten je Abschnitt (D8), je Gerät gemerkt; dazu der
 * Kräfteverlauf (LLH-2297) als eigene Ansicht der Adresse (`?ansicht=verlauf`), damit er als
 * eigenständiger Baustein mit umziehen kann (LLH-2294).
 */
type Darstellung = 'liste' | 'abschnitte' | 'personen' | 'verlauf';
type Einheitendarstellung = Exclude<Darstellung, 'verlauf' | 'personen'>;
const DARSTELLUNG_SCHLUESSEL = 'lfh:kraefte:darstellung';
function gemerkteDarstellung(): Einheitendarstellung {
  return sicherLesen(DARSTELLUNG_SCHLUESSEL) === 'abschnitte' ? 'abschnitte' : 'liste';
}
/** Ansicht der Seite in der Adresse; „einheiten“ steht nicht darin. */
type KraefteAnsicht = 'einheiten' | 'verlauf';
const ANSICHT_ERLAUBT: Record<KraefteAnsicht, true> = { einheiten: true, verlauf: true };

/** Hinweise je Einheitenschlüssel über ein Raster; Einheiten ohne Hinweis fehlen. */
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

/** Warum eine Quelle nicht lesbar ist; `null`, solange sie es ist. */
function schalterGrund(zustand: AbrufZustand, quelle: string): string | null {
  return zustand === 'daten'
    ? null
    : zustand === 'gesperrt'
      ? `${quelle} nicht freigegeben`
      : zustand === 'laden'
        ? `${quelle} laden …`
        : `${quelle} nicht abrufbar`;
}

/**
 * Das erste Mittel einer Einheit, dessen Name die Suche trifft — der Seitenblick hebt es hervor
 * (D4). Eigene Mittel vor denen der Untereinheiten, in Baumfolge.
 */
export function suchTreffer(z: RasterZeile | undefined, suche: string): string | null {
  const s = suche.trim().toLocaleLowerCase('de');
  if (!z || !s) return null;
  const mittel = (zeilen: readonly RasterZeile[]): RasterZeile[] =>
    zeilen.flatMap((k) => (k.art === 'einheit' ? [] : [k, ...mittel(k.children ?? [])]));
  return (
    mittel(z.children ?? []).find(
      (k) =>
        (k.art === 'fahrzeug' || k.art === 'person' || k.art === 'material') &&
        k.bezeichnung.toLocaleLowerCase('de').includes(s),
    )?.key ?? null
  );
}

/**
 * Die fünf Spalten der Einheitenliste (D5): Einheit · Lage · Fahrzeuge · Kräfte · Rückmeldung.
 * Der Einheitenname ist ein Knopf zum Seitenblick (LLH-2249): so hat die Zeile auch per Tastatur
 * ein Ziel, denn der Zeilenklick der `Datensicht` ist nur Komfort für Maus und Tippen.
 * Keine Sortierung, kein Spaltenfilter im Primitiv: gefiltert wird über die Rohlisten
 * (`VOLLMENGE_PFLICHT`). Die Zellen stehen in `kraefte/meldebild/einheitenSpalten.tsx`.
 */
function einheitenSpalten(ctx: EinheitenSpaltenKontext, oeffne: (key: string) => void) {
  return spaltenFuer<ListenZeile>()([
    {
      title: 'Einheit',
      key: 'einheit',
      immerSichtbar: true,
      mindestBreite: 200,
      render: (_t, l) => <EinheitZelle zeile={l} ctx={ctx} onOeffne={oeffne} />,
    },
    {
      title: 'Lage',
      key: 'lage',
      width: 260,
      render: (_t, l) => <LageZelle zeile={l.zeile} ctx={ctx} />,
    },
    {
      title: 'Fahrzeuge',
      key: 'fahrzeuge',
      width: 230,
      render: (_t, l) => <FahrzeugChips zeile={l.zeile} />,
    },
    {
      title: 'Kräfte',
      key: 'kraefte',
      width: 110,
      render: (_t, l) => <KraefteZelle zeile={l.zeile} personalBekannt={ctx.personalBekannt} />,
    },
    {
      title: 'Rückmeldung',
      key: 'rueckmeldung',
      width: 140,
      render: (_t, l) => <RueckmeldungKurz zeile={l.zeile} ctx={ctx} />,
    },
  ]);
}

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
  };
  const navigate = useNavigate();
  const { token } = theme.useToken();
  const qc = useQueryClient();
  const { konventionen, konventionenOhneGeraet: gespeichert } = useAnzeigeKonventionen();
  // Seitenuhr im 30-s-Takt nach der Serveruhr (LLH-2324): „in 60 min“, Fristfarben und
  // „überfällig“ schlagen ohne Live-Ereignis um.
  const jetzt = useUhr();
  const druckt = useDruckModus();

  // Der Filter ist Zustand der Adresse (LLH-1826): er überlebt Weg und Zurück.
  const [adressFilter, setFilter] = useMeldebildFilter();
  /** Schlüssel der Einheit im Seitenblick (`eh-<id>` oder „Ohne Einheit“). */
  const [blickKey, setBlickKey] = useState<string | null>(null);
  /** Hervorgehobenes Mittel im Seitenblick (Suchtreffer oder Hinweis). */
  const [markiert, setMarkiert] = useState<string | null>(null);
  /** Liste oder Abschnitte (D4, D8), je Gerät gemerkt wie ein `KlappBand`. */
  const [einheitendarstellung, setEinheitendarstellung] =
    useState<Einheitendarstellung>(gemerkteDarstellung);
  const [ansicht, setzeAnsicht] = useAdressWert<KraefteAnsicht>(
    'ansicht',
    ANSICHT_ERLAUBT,
    'einheiten',
  );
  const imVerlauf = ansicht === 'verlauf';
  const darstellung: Darstellung = imVerlauf ? 'verlauf' : einheitendarstellung;
  /**
   * Hält die Einheitenliste ihren Zufluss, hält „Braucht Aufmerksamkeit“ darüber seine Höhe mit
   * (LLH-2246, `frontend/AGENTS.md`, „Zufluss der `Datensicht`“). Die Sicht „Abschnitte“ hält nicht.
   */
  const [listeGehalten, setListeGehalten] = useState(false);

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
  // Nachweis der beendeten Kräfte (LLH-1079, LLH-1235): Blöcke unter der Liste und im Lagebericht.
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
  /**
   * Ein Abschnitt aus der Adresse, den es im Einsatz nicht (mehr) gibt, filtert nicht (Entwurf
   * LLH-1826 D3): eine leere Liste versteckte sonst die Lage.
   */
  const filter = useMemo<MeldebildFilter>(
    () =>
      adressFilter.abschnittId != null &&
      abschnitteQuery.isSuccess &&
      !abschnitteQuery.data.some((a) => a.id === adressFilter.abschnittId)
        ? { ...adressFilter, abschnittId: null }
        : adressFilter,
    [adressFilter, abschnitteQuery.isSuccess, abschnitteQuery.data],
  );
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
  // Zulauf (LLH-1384): derselbe Cache wie das Board, live über `nachforderung`.
  const nachforderungenQuery = useQuery({
    queryKey: einsatzKeys.nachforderungen(einsatzId),
    queryFn: () => listeNachforderungen(einsatzId, {}),
    enabled: nachforderungenFrei,
  });

  const traeger = useMemo(
    () =>
      [
        ...new Set(
          [
            ...(personalQuery.data ?? []).map((x) => x.traegerorganisation),
            ...(fahrzeugeQuery.data ?? []).map((x) => x.traegerorganisation),
          ].filter((t): t is string => !!t),
        ),
      ].sort(),
    [personalQuery.data, fahrzeugeQuery.data],
  );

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
  const auftraegeLesbar = auftraegeZustand === 'daten';
  // Dienstzeiten der Sicht „Aufmerksamkeit“ (LLH-2501): Perioden und Grenzwerte der Einheiten.
  const dienstZustand = schlechtesterZustand(
    zustandNachFreigabe(periodenQuery, frei.einheiten, freigabenGescheitert),
    zustandNachFreigabe(grenzwerteQuery, frei.einheiten, freigabenGescheitert),
  );

  const rohVoll = useMemo<Rohdaten>(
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
  const baue = useMemo(() => {
    const statusKatalog = statusKatalogQuery.data ?? [];
    const auftraege = auftraegeQuery.data ?? [];
    // Ungefiltert: „fährt auf“ nennt auch ein weggefiltertes Fahrzeug, und die Besatzung Ist
    // zählt alle Kräfte auf dem Fahrzeug (D4).
    const quelle = {
      einheiten: rohVoll.einheiten,
      personal: rohVoll.personal,
      fahrzeuge: rohVoll.fahrzeuge,
    };
    return (roh: Rohdaten) => baueMeldebildRaster({ ...roh, statusKatalog, auftraege, quelle });
  }, [statusKatalogQuery.data, auftraegeQuery.data, rohVoll]);

  const rasterVoll = useMemo(() => baue(rohVoll), [baue, rohVoll]);
  const basisRoh = useMemo(
    () =>
      filtereKraefte(
        rohVoll,
        { abschnittId: filter.abschnittId, traeger: filter.traeger, kategorie: null, suche: '' },
        null,
      ),
    [rohVoll, filter.abschnittId, filter.traeger],
  );
  const rasterBasis = useMemo(() => baue(basisRoh), [baue, basisRoh]);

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
    for (const z of einheitZeilen(rasterVoll)) {
      const r = rueckmeldungDerZeile(z, je, jetzt, seit);
      if (r) m.set(z.key, r);
    }
    return m;
  }, [rasterVoll, rueckmeldungDaten, jetzt]);

  /**
   * Hinweise je Einheit (D3): über `rasterBasis` für Liste und Sichten (wie das Paneel, also mit
   * dem Träger-Filter), über das ungefilterte Raster für den Seitenblick, der die ganze Einheit
   * zeigt.
   */
  /**
   * Einstufung je Einheit (LLH-2501): dieselbe Funktion wie die Alarmzeile (`useAlarmZeile`), für
   * „Im Einsatz“ und die Hinweise; `null`, solange eine Quelle fehlt.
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
    () => hinweiseJeEinheit(rasterBasis, rueckmeldungJeZeile, einstufungen),
    [rasterBasis, rueckmeldungJeZeile, einstufungen],
  );
  const hinweiseVoll = useMemo(
    () => hinweiseJeEinheit(rasterVoll, rueckmeldungJeZeile, einstufungen),
    [rasterVoll, rueckmeldungJeZeile, einstufungen],
  );
  const aufmerksamkeit = useMemo(
    () => alleHinweise(rasterBasis, rueckmeldungJeZeile, einstufungen),
    [rasterBasis, rueckmeldungJeZeile, einstufungen],
  );
  // Ausweg „Ablösung planen“ der Dienst-Hinweise (LLH-2501): die laufenden Schichten aus demselben
  // Cache wie Seite Ablösung und Überblick, nur solange der Seitenblick einen solchen Hinweis zeigt.
  const blickHatDienst = (blickKey ? (hinweiseVoll.get(blickKey) ?? []) : []).some(
    (h) => h.art === 'dienst_zu_lang' || h.art === 'ruhe_zu_kurz',
  );
  const abloesungFrei = freigabeVon('abloesung', freigaben);
  const abloesungenQuery = useQuery({
    queryKey: einsatzKeys.abloesungListe(einsatzId, 'laufend'),
    queryFn: () => listeAbloesungen(einsatzId, 'laufend'),
    enabled: abloesungFrei === true && blickHatDienst,
  });
  const abloesungZustand = zustandNachFreigabe(
    abloesungenQuery,
    abloesungFrei,
    freigabenGescheitert,
  );

  const ohneAuftrag = useMemo(
    () =>
      auftraegeLesbar
        ? einheitenTreffer({
            einheiten: rohVoll.einheiten,
            ohneAuftrag: true,
            rueckmeldungFehlt: false,
            auftraege: auftraegeQuery.data ?? [],
            rueckmeldungen: null,
            jetzt: dayjs(0),
          })
        : null,
    [auftraegeLesbar, rohVoll.einheiten, auftraegeQuery.data],
  );
  // Ohne lesbare Meldungen fehlen Rückmeldungs-Hinweise, ohne lesbare Dienstzeiten die der
  // Einstufung (LLH-2501): die Sicht „Aufmerksamkeit“ ist dann gesperrt statt unvollständig (D4),
  // wie „Ohne Auftrag“ ohne Aufträge.
  const meldungenLesbar = rueckmeldungZustand === 'daten';
  const aufmerksamkeitLesbar = meldungenLesbar && dienstZustand === 'daten';
  const sichtQuellen = useMemo<SichtQuellen>(() => {
    if (!aufmerksamkeitLesbar) return { hinweise: null, ohneAuftrag };
    const hinweise = new Map<number, readonly Hinweis[]>();
    for (const [key, h] of hinweiseJeKey) hinweise.set(Number(key.slice(3)), h);
    return { hinweise, ohneAuftrag };
  }, [hinweiseJeKey, ohneAuftrag, aufmerksamkeitLesbar]);
  const zahlen = useMemo(() => sichtZahlen(rasterBasis, sichtQuellen), [rasterBasis, sichtQuellen]);
  const treffer = useMemo(
    () => sichtTreffer(rasterBasis, filter.sicht, sichtQuellen),
    [rasterBasis, filter.sicht, sichtQuellen],
  );

  const gefiltertRoh = useMemo(
    () => filtereKraefte(rohVoll, filter, treffer),
    [rohVoll, filter, treffer],
  );
  const raster = useMemo(() => baue(gefiltertRoh), [baue, gefiltertRoh]);
  const sichtRoh = useMemo(
    () => (filter.suche.trim() ? filtereKraefte(rohVoll, { ...filter, suche: '' }, treffer) : null),
    [rohVoll, filter, treffer],
  );
  const rasterSicht = useMemo(() => (sichtRoh ? baue(sichtRoh) : raster), [baue, sichtRoh, raster]);
  const liste = useMemo(
    () => gesuchteListenZeilen(rasterSicht, raster, filter.suche),
    [rasterSicht, raster, filter.suche],
  );
  /** Wirksamer Abschnitt je Einheit (eigener, sonst der der Obereinheit) für die Sicht D8. */
  const abschnittJeEinheit = useMemo(
    () => abschnittDerEinheit(rohVoll.einheiten),
    [rohVoll.einheiten],
  );

  const nachforderungenDaten =
    nachforderungenFrei && abrufZustand(nachforderungenQuery) === 'daten'
      ? nachforderungenQuery.data
      : undefined;
  const zulauf = useMemo(
    () =>
      nachforderungenDaten
        ? zulaufBand(nachforderungenDaten, jetzt.valueOf(), (utc) => zeitKurz(utc, konventionen))
        : null,
    [nachforderungenDaten, jetzt, konventionen],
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

  const basisZahl = useMemo(
    () => verdichte(basisRoh.personal, basisRoh.fahrzeuge, basisRoh.material),
    [basisRoh],
  );
  const v = useMemo(
    () => verdichte(gefiltertRoh.personal, gefiltertRoh.fahrzeuge, gefiltertRoh.material),
    [gefiltertRoh],
  );
  const gesamt = useMemo(
    () => verdichte(rohVoll.personal, rohVoll.fahrzeuge, rohVoll.material),
    [rohVoll],
  );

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

  /** Öffnet den Seitenblick einer Einheit; vor den Spalten, deren Name ihn öffnet (LLH-2249). */
  const oeffne = useCallback(
    (key: string, mittel: string | null = null) => {
      setBlickKey(key);
      setMarkiert(
        mittel ??
          suchTreffer(
            einheitZeilen(rasterVoll).find((z) => z.key === key),
            filter.suche,
          ),
      );
    },
    [rasterVoll, filter.suche],
  );
  // Ein Hinweis trägt seinen Ausweg (LLH-2274): die Rückmeldung der Einheit wird am Hinweis
  // erfasst. Ohne lesbare Meldungen gibt es keinen Hinweis und damit keinen Ausweg.
  const [rueckmeldungFuer, setRueckmeldungFuer] = useState<RueckmeldungEinheit | null>(null);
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
  const spaltenKontext = useMemo<EinheitenSpaltenKontext>(
    () => ({
      einsatzId,
      auftraege: auftraegeZustand,
      rueckmeldung: { zustand: rueckmeldungZustand, jeZeile: rueckmeldungJeZeile },
      hinweise: hinweiseJeKey,
      jetzt,
      sprungGesperrt,
      personalBekannt,
      abschnittVon: (eid) => abschnittJeEinheit.get(eid)?.id ?? null,
      onRueckmeldung,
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
      abschnittJeEinheit,
      onRueckmeldung,
    ],
  );
  const spalten = useMemo(() => einheitenSpalten(spaltenKontext, oeffne), [spaltenKontext, oeffne]);
  // Keine Spaltenwahl (D5): der Zustand steht bei der Seite, die keinen Schalter zeichnet. So
  // zeichnet auch die Sicht keinen, und ihr Sammelbanner schwebt über dem Kopf statt eine leere
  // Werkzeugzeile zu halten (LLH-1479).
  const keineSpaltenwahl = useSpaltenSchalterZustand<(typeof spalten)[number]['key']>();

  // Der Druck klappt nichts mehr auf: das Meldeblatt steht immer ganz im DOM (D9).
  const druckNebenwege = useDruckNebenwege({ vorbereiten: async () => true });

  const abschnittName = (aid: number) =>
    (abschnitteQuery.data ?? []).find((a) => a.id === aid)?.name ?? `Abschnitt ${aid}`;
  const chips = aktiveFilterChips(filter, abschnittName);
  /**
   * Namen des gewählten Abschnitts samt Unterabschnitten, in Listenfolge: der Filter zählt sie
   * mit (LLH-2430), die Fahrzeugliste filtert nach dem Namen des wirksamen Abschnitts. Der Sprung
   * „nicht einsatzbereit“ nennt deshalb alle, sonst fehlten dort die Fahrzeuge der Unterabschnitte.
   */
  const abschnittNamenImFilter = (() => {
    if (filter.abschnittId == null) return null;
    const alle = abschnitteQuery.data ?? [];
    const teilbaum = eigeneAbschnitte(filter.abschnittId, alle);
    const namen = alle.filter((a) => teilbaum.has(a.id)).map((a) => abschnittName(a.id));
    return namen.length > 0 ? namen : [abschnittName(filter.abschnittId)];
  })();
  /** Gefiltert ist nur, was wirkt: eine Sicht ohne lesbare Quelle filtert nicht (D4). */
  const gefiltert = chips.length > 0 || treffer != null;

  const uebernehmen = useMutation({
    mutationFn: async () => {
      // Stand in der Anzeigezone: die DTG landet als Text im Lagebericht (LFH-692), also ohne die
      // Wahl am Gerät, in der Schreibweise des Einsatzes (LLH-2435).
      const stand = zeitpunkt(serverJetzt(), gespeichert);
      const bild = baueKraeftebild(
        gefiltertRoh.abschnitte,
        gefiltertRoh.einheiten,
        gefiltertRoh.personal,
        gefiltertRoh.fahrzeuge,
        gefiltertRoh.material,
        { einheiten: rohVoll.einheiten, personal: rohVoll.personal, fahrzeuge: rohVoll.fahrzeuge },
      );
      // Gefiltert gilt der Bericht einer Auswahl; die Entlassenen gehören zu keiner mehr.
      const md = rendereMeldebildMarkdown(
        bild,
        stand,
        gefiltert
          ? undefined
          : {
              personal: entlasseneQuery.data ? toEntlassene(entlasseneQuery.data) : null,
              fahrzeuge: fahrzeugeEntlasseneQuery.data
                ? toEntlasseneFahrzeuge(fahrzeugeEntlasseneQuery.data)
                : null,
              material: materialEntlassenQuery.data
                ? toHerausgenommenesMaterial(materialEntlassenQuery.data)
                : null,
              dtg: (iso) => zeitpunkt(iso, gespeichert),
            },
      );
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

  // Sprung auf eine Einheit (LLH-1049): öffnet ihren Seitenblick, aus dem ungefilterten Raster —
  // auch wenn die Sicht sie gerade ausblendet. Erst mit frischen Listen, eine gesperrte Liste hält
  // den Sprung nicht auf (LLH-1462).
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
    if (!einheitZeilen(rasterVoll).some((z) => z.einheitId === eid)) return false;
    setBlickKey(`eh-${eid}`);
    setMarkiert(null);
  });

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

  /** Ältester erfolgreicher Listenabruf — trägt Kopfzeile UND Druckstand. */
  const datenstand = gemeinsamerDatenstand(
    einheitenQuery.dataUpdatedAt,
    personalQuery.dataUpdatedAt,
    fahrzeugeQuery.dataUpdatedAt,
    materialQuery.dataUpdatedAt,
    abschnitteQuery.dataUpdatedAt,
  );

  const listenFehler = freigabenGescheitert;
  /** Eine Kennzahl aus einer Liste: gesperrt vor Fehler vor Laden, nie 0 (LLH-1462). */
  const kennzahl = <T,>(
    modulFrei: boolean | undefined,
    q: Parameters<typeof angehaltenOhneStand>[0] & { data: unknown; isError: boolean },
    grund: string,
    wert: () => T,
  ): KennzahlWert<T> =>
    modulFrei === false
      ? { zustand: 'gesperrt', grund }
      : // Ohne Netz angehalten lädt nichts: „Stand unbekannt“ statt endlosem Laden (LLH-2376).
        listenFehler || q.isError || angehaltenOhneStand(q)
        ? { zustand: 'fehler' }
        : modulFrei === undefined || q.data === undefined
          ? { zustand: 'laden' }
          : { zustand: 'daten', wert: wert() };
  const einheitenKennzahl = kennzahl(
    frei.einheiten,
    einheitenQuery,
    MODUL_EINHEITEN_GESPERRT,
    () => ({
      anzahl: zahlen.alle ?? 0,
      frei: zahlen.frei,
      ohneAuftrag: zahlen['ohne-auftrag'],
    }),
  );
  const kraefteKennzahl = kennzahl(
    frei.personal,
    personalQuery,
    MODUL_PERSONAL_GESPERRT,
    () => basisZahl.staerke,
  );
  const fahrzeugKennzahl = kennzahl(
    frei.fahrzeuge,
    fahrzeugeQuery,
    MODUL_FAHRZEUGE_GESPERRT,
    () => ({
      anzahl: basisZahl.anzahlFahrzeuge,
      gebunden: basisZahl.fahrzeugStatus.gebunden,
      frei: basisZahl.fahrzeugStatus.verfuegbar,
      ausfall: basisZahl.fahrzeugStatus.nicht_verfuegbar,
    }),
  );

  /**
   * Die Nachbarmodule, die der Liste ohne Freigabe fehlen (LLH-1462): ohne die Marke sähen
   * Zeilen und Stärke vollständig aus.
   */
  const sperreId = `meldebild-sperre-${einsatzId}`;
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

  /** Umfang für Druckkopf: was das Blatt zeigt, gefiltert mit Bezugswert. */
  const meta = meldebildMeta({
    einheiten: einheitZeilen(raster).filter(
      (z) => z.einheitId != null && (!treffer || treffer.has(z.einheitId)),
    ).length,
    einheitenGesamt: rohVoll.einheiten.length,
    staerke: personalBekannt ? staerkeText(v.staerke) : '—',
    staerkeGesamt: personalBekannt ? staerkeText(gesamt.staerke) : '—',
    einheitenUnbekannt: frei.einheiten === false || einheitenQuery.data === undefined,
    gefiltert,
  });

  const lageberichtSperre = lageberichtGesperrt ? KEINE_BERECHTIGUNG : berichtGesperrt;
  const nebenwege: Nebenweg[] = [
    ...(darfLagebericht
      ? [
          {
            key: 'lagebericht',
            label:
              lageberichtSperre != null
                ? `In Lagebericht übernehmen (${lageberichtSperre})`
                : berichtQuellenDa
                  ? 'In Lagebericht übernehmen'
                  : 'In Lagebericht übernehmen (Listen laden …)',
            laeuft: uebernehmen.isPending,
            ...(lageberichtSperre != null || !berichtQuellenDa ? { gesperrt: true as const } : {}),
            onWahl: () => uebernehmen.mutate(),
          },
        ]
      : []),
    ...druckNebenwege,
  ];

  const ohneAuftragGrund = schalterGrund(auftraegeZustand, 'Aufträge');
  // Nicht beim Laden: die Meldungen kommen bei jedem Aufruf kurz nach den Listen, und ein
  // Segment, das grau aufblitzt, wechselte unter dem Finger sein Bedienziel. Bis dahin hat die
  // Sicht weder Zahl noch Filter (`sichtQuellen`).
  const aufmerksamkeitGrund =
    (rueckmeldungZustand === 'laden' ? null : schalterGrund(rueckmeldungZustand, 'Meldungen')) ??
    (dienstZustand === 'laden' ? null : schalterGrund(dienstZustand, 'Dienstzeiten'));
  const sichtOptionen = SICHTEN.map((s) => {
    const zahl = zahlen[s];
    return {
      wert: s,
      label: SICHT_WORT[s],
      ...(zahl != null && einheitenKennzahl.zustand === 'daten' ? { zahl } : {}),
      ...(s === 'ohne-auftrag' && ohneAuftragGrund ? { gesperrt: ohneAuftragGrund } : {}),
      ...(s === 'aufmerksamkeit' && aufmerksamkeitGrund ? { gesperrt: aufmerksamkeitGrund } : {}),
    };
  });

  const blickZeile = blickKey
    ? (einheitZeilen(rasterVoll).find((z) => z.key === blickKey) ?? null)
    : null;
  // Im Seitenblick steht der Ausweg immer: ohne Recht gesperrt mit Kurzgrund (M16).
  const rueckmeldungImBlick: RueckmeldungErfassen | null =
    !meldungenLesbar || !blickZeile || blickZeile.einheitId == null || !einsatzQuery.data
      ? null
      : onRueckmeldung
        ? { onOeffnen: () => onRueckmeldung(blickZeile) }
        : { gesperrt: einsatzRechteGrund(einsatzQuery.data, 'meldungen', 'record') };

  const abloesungImBlick: AbloesungPlanen | null =
    !blickHatDienst || blickZeile?.einheitId == null
      ? null
      : abloesungZustand === 'gesperrt'
        ? { gesperrt: KEINE_BERECHTIGUNG }
        : abloesungZustand === 'fehler'
          ? { gesperrt: 'Ablösungen nicht abrufbar' }
          : abloesungZustand === 'laden' || !abloesungenQuery.data
            ? { wartet: true }
            : { ziel: abloesungZiel(einsatzId, blickZeile.einheitId, abloesungenQuery.data) };

  const leerText =
    // Ohne Freigabe Einheiten ist der Bestand unbekannt, nicht leer (LLH-1462).
    frei.einheiten === false ? (
      <span>{MODUL_EINHEITEN_GESPERRT}</span>
    ) : // Ohne Netz angehalten ist der Bestand nicht geladen, nicht leer (LLH-2376).
    freigabenGescheitert || einheitenQuery.isError || angehaltenOhneStand(einheitenQuery) ? (
      <span>{PANEEL_FEHLER_TITEL}</span>
    ) : gefiltert ? (
      <span>Keine Einheit in dieser Auswahl</span>
    ) : (
      <span>
        Keine Einheiten und keine Kräfte im Einsatz
        {darfEinheiten && !einheitenGesperrt && (
          <>
            {' — '}
            <Link to={einheitenPfad(einsatzId)}>Einheit bilden</Link>
          </>
        )}
      </span>
    );
  const ladend =
    einheitenQuery.isLoading || (frei.einheiten === undefined && !freigabenGescheitert);
  // Abschnitte (D8): Ladeplatz und Leerzustand trägt weiter die Liste.
  const nachAbschnitten = darstellung === 'abschnitte' && !ladend && liste.length > 0;
  const abschnittsSpalten = nachAbschnitten
    ? abschnittSpalten(
        liste,
        abschnitteQuery.data ?? [],
        (id) => abschnittJeEinheit.get(id)?.id ?? null,
        !gefiltert,
      )
    : [];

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
        dataUpdatedAt={datenstand}
        weitere={{ name: 'Weitere Aktionen zur Kräfteübersicht', eintraege: nebenwege }}
        aktionen={
          darfEinheiten ? (
            <Knopfreihe className="kraefte-no-print">
              {/* Primär: eine Einheit bilden. Die Maske lebt auf der Einheiten-Seite. */}
              <Button
                type="primary"
                icon={
                  <span aria-hidden style={{ display: 'inline-flex' }}>
                    <IconPlus />
                  </span>
                }
                disabled={einheitenGesperrt}
                title={einheitenGesperrt ? KEINE_BERECHTIGUNG : undefined}
                onClick={() => navigate(einheitenPfad(einsatzId))}
              >
                Einheit
              </Button>
            </Knopfreihe>
          ) : undefined
        }
      >
        {/* ── Druckkopf ── Einsatz, Stand und Auswahl; am Schirm verborgen. */}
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
            ...(gefiltert && !imVerlauf
              ? [
                  {
                    etikett: 'Auswahl',
                    wert: [
                      ...(filter.sicht !== 'alle' && treffer ? [SICHT_WORT[filter.sicht]] : []),
                      ...chips.map((c) => c.label),
                    ].join(' · '),
                  },
                ]
              : []),
          ]}
        />

        <div
          className="kraefte-no-print"
          hidden={imVerlauf}
          style={{
            display: imVerlauf ? 'none' : 'flex',
            flexDirection: 'column',
            gap: token.margin,
            marginBlock: token.marginLG,
          }}
        >
          <KraefteKennzahlen
            einheiten={einheitenKennzahl}
            kraefte={kraefteKennzahl}
            fahrzeuge={fahrzeugKennzahl}
            // Der Zulauf gehört zu keiner Auswahl (wie die Entlassenen im Lagebericht).
            zulauf={gefiltert ? null : zulauf}
            // Mit Zulauf rollt die Kachel zum Block „Erwartet“ (LLH-2295 D5); nur Angefordertes
            // steht dort nicht, dann bleibt das Board das Ziel.
            zulaufZiel={
              zulauf && zulauf.wert > 0
                ? kraefteuebersichtPfad(einsatzId, { erwartet: true })
                : nachforderungenPfad(einsatzId)
            }
            // Ausweg der Teilzahlen (LLH-2431): beide zählen unter Abschnitt und Träger, also
            // nimmt der Sprung sie mit; Sicht und Suche grenzen nur die Liste ein und fallen weg.
            einheitenZiel={kraefteuebersichtPfad(einsatzId, {
              sicht: 'ohne-auftrag',
              abschnitt: filter.abschnittId,
              traeger: filter.traeger,
            })}
            fahrzeugeZiel={fahrzeugePfad(einsatzId, {
              nur: {
                status: 'nicht_verfuegbar',
                abschnitt: abschnittNamenImFilter,
                traeger: filter.traeger,
              },
            })}
            onNeuladen={() => {
              // Nur freie Listen: `refetch` liefe trotz `enabled: false` in den 403.
              if (freigabenGescheitert) freigabenWiederholen();
              if (frei.personal === true) void personalQuery.refetch();
              if (frei.fahrzeuge === true) void fahrzeugeQuery.refetch();
              if (frei.einheiten === true) void einheitenQuery.refetch();
            }}
          />
          <AufmerksamkeitPaneel
            eintraege={aufmerksamkeit}
            onWahl={(eid, mittel) => oeffne(`eh-${eid}`, mittel)}
            onAlle={() => setFilter((f) => ({ ...f, sicht: 'aufmerksamkeit' }))}
            halten={darstellung === 'liste' && listeGehalten}
          />
        </div>

        <div className="kraefte-no-print">
          <DeeplinkHinweis lage={deeplinkHinweis} sache="Einheit" />
        </div>

        {/* ── Werkzeugzeile ── Sicht, Suche, Abschnitt, Träger; gesetzte Filter als Marken. */}
        <div
          className="kraefte-no-print"
          data-lfh="meldebild-werkzeuge"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: token.marginSM,
            marginBlockEnd: token.margin,
          }}
        >
          <Segmentleiste<Darstellung>
            beschriftung="Darstellung"
            wert={darstellung}
            onWechsel={(d) => {
              // Die Personenliste ist eine eigene Ansicht der Seite (LLH-2543, `KraefteSeite`).
              if (d === 'personen') {
                void navigate(personalPfad(einsatzId));
                return;
              }
              if (d === 'verlauf') {
                setzeAnsicht('verlauf');
                return;
              }
              setzeAnsicht('einheiten');
              setEinheitendarstellung(d);
              sicherSchreiben(DARSTELLUNG_SCHLUESSEL, d);
            }}
            optionen={[
              { wert: 'liste', label: 'Liste' },
              { wert: 'abschnitte', label: 'Abschnitte' },
              {
                wert: 'personen',
                label: 'Personen',
                gesperrt:
                  frei.personal === false ? (modulSperre(['Personal']) ?? undefined) : undefined,
              },
              { wert: 'verlauf', label: 'Verlauf' },
            ]}
          />
          {/* Sicht, Suche und Filter meinen den Stand jetzt; im Verlauf wirken sie nicht. */}
          {!imVerlauf && (
            <>
              <Segmentleiste<MeldebildSicht>
                beschriftung="Einheiten zeigen"
                wert={filter.sicht}
                onWechsel={(sicht) => setFilter((f) => ({ ...f, sicht }))}
                optionen={sichtOptionen}
              />
              {/* Ein schlichtes Feld: die Suche wirkt bei jeder Eingabe. */}
              <div style={{ flex: '1 1 140px', minWidth: 0, maxWidth: 'var(--lfh-feld-mittel)' }}>
                <Input
                  placeholder="Suche..."
                  aria-label="Einheiten und Kräfte durchsuchen"
                  allowClear
                  value={filter.suche}
                  onChange={(e) => setFilter((f) => ({ ...f, suche: e.target.value }))}
                />
              </div>
              {/* Gibt nach, bevor die Zeile umbricht: mit drei Darstellungen und vier Sichten passt
                  die Zeile am Tablet quer im Handschuh-Betrieb sonst nicht in eine Reihe (LLH-2297). */}
              <div
                style={{
                  display: 'grid',
                  flex: '1 1 var(--lfh-feld-kurz)',
                  minWidth: 'var(--lfh-feld-kurz)',
                  maxWidth: 'var(--lfh-feld-schmal)',
                }}
              >
                <Select
                  aria-label="Abschnitt filtern"
                  placeholder="Abschnitt"
                  allowClear
                  value={filter.abschnittId ?? undefined}
                  options={(abschnitteQuery.data ?? []).map((a) => ({
                    value: a.id,
                    label: a.name,
                  }))}
                  onChange={(wert) => setFilter((f) => ({ ...f, abschnittId: wert ?? null }))}
                />
              </div>
              {traeger.length > 1 && (
                <div style={{ display: 'grid', minWidth: 'var(--lfh-feld-schmal)' }}>
                  <Select
                    placeholder="Trägerorganisation"
                    aria-label="Nach Trägerorganisation filtern"
                    allowClear
                    value={filter.traeger ?? undefined}
                    options={traeger.map((t) => ({ value: t, label: t }))}
                    onChange={(wert) => setFilter((f) => ({ ...f, traeger: wert ?? null }))}
                  />
                </div>
              )}
              {mittelGesperrt && (
                <span
                  id={sperreId}
                  data-lfh="meldebild-sperre"
                  style={{ color: token.colorTextSecondary }}
                >
                  {mittelGesperrt}
                </span>
              )}
              {chips.map((chip) => (
                <Marke
                  key={chip.schluessel}
                  onEntfernen={() =>
                    setFilter((f) => ({ ...f, [chip.schluessel]: LEERER_FILTER[chip.schluessel] }))
                  }
                  entfernenLabel={`Filter ${chip.label} entfernen`}
                >
                  {chip.label}
                </Marke>
              ))}
              {gefiltert && (
                <Button type="link" onClick={() => setFilter(LEERER_FILTER)}>
                  Filter zurücksetzen
                </Button>
              )}
            </>
          )}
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

        {/* Die Einheitenliste (D5): Zeilen nur Einheiten, flach, Untereinheiten eingerückt — kein
            Baum, denn dort klappte der Zeilenklick auf. Ein Klick auf die Zeile oder ihren
            Namen öffnet den Seitenblick (der Name ist das Tastaturziel, LLH-2249); „Ansehen“ ist
            das Ziel der Karte. Kein `suche`, kein Spaltenfilter im
            Primitiv (`VOLLMENGE_PFLICHT`). */}
        {imVerlauf ? (
          <Kraefteverlauf
            einsatzId={einsatzId}
            abgeschlossenAt={einsatz.abgeschlossen_at}
            onEinheit={(eid) => oeffne(`eh-${eid}`)}
          />
        ) : nachAbschnitten ? (
          <div className="kraefte-no-print">
            <AbschnittSicht
              spalten={abschnittsSpalten}
              ctx={spaltenKontext}
              gewaehlt={blickKey}
              onOeffne={(key) => oeffne(key)}
            />
          </div>
        ) : (
          <div className="kraefte-no-print" data-lfh="kraefte-liste">
            <Datensicht
              bezeichnung={modulName('kraefteuebersicht')}
              spalten={spalten}
              daten={liste}
              zeilenSchluessel="key"
              ladend={ladend}
              leerText={leerText}
              spaltenSchalterAussen={keineSpaltenwahl}
              onGehaltenAenderung={setListeGehalten}
              onZeileKlick={(l) => oeffne(l.key)}
              zeilenKlasse={(l) => {
                const h = hinweiseJeKey.get(l.key);
                const kante = h
                  ? h.some((x) => x.rolle === 'alarm')
                    ? 'kraefte-kante-alarm'
                    : 'kraefte-kante-achtung'
                  : null;
                return (
                  [kante, l.key === blickKey ? HERVORGEHOBEN : null].filter(Boolean).join(' ') ||
                  undefined
                );
              }}
              karte={{
                art: 'plan',
                titel: { spalte: 'einheit' },
                sekundaer: ['lage', 'fahrzeuge', 'rueckmeldung'],
                aktion: {
                  etikett: 'Ansehen',
                  zugaenglicherName: (l) => `${l.zeile.bezeichnung} ansehen`,
                  onKlick: (l) => oeffne(l.key),
                },
              }}
            />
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
            leerText={leerText}
          />
        )}

        {!gefiltert && !imVerlauf && (
          <>
            {/* Was zugesagt oder unterwegs ist, getrennt von dem, was da ist (LLH-2295 D1). */}
            <ErwartetBlock einsatzId={einsatzId} lesart="nachforderung" />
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
        hinweise={blickZeile ? (hinweiseVoll.get(blickZeile.key) ?? []) : []}
        auftraege={auftraegeZustand}
        personalBekannt={personalBekannt}
        markiert={markiert}
        jetzt={jetzt}
        handStatus={handStatus}
        handFehler={blickZeile?.einheitId != null ? handFehler.grund(blickZeile.einheitId) : null}
        fahrzeugStatus={fahrzeugStatus}
        fahrzeugFehler={fahrzeugFehler.grund}
        sprungGesperrt={sprungGesperrt}
        abschnittVon={spaltenKontext.abschnittVon}
        helferLesbar={hatRecht(einsatz, 'incident:helpers')}
        onEinheit={(eid) => oeffne(`eh-${eid}`)}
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
    </div>
  );
}
