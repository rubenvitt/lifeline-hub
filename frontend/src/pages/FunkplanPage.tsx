import { Breadcrumb, Button, Flex, Space, Typography } from 'antd';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type Key,
  type RefObject,
} from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import type { AbrufZustand } from '../api/abrufZustand';
import { legeBefehlAn } from '../api/befehle';
import { ladeEinsatz } from '../api/einsaetze';
import { legeLageberichtAn } from '../api/lageberichte';
import { einsatzKeys } from '../api/queryKeys';
import { useAuth } from '../auth/AuthContext';
import { gemeinsamerDatenstand } from '../components/Datenstand';
import EinsatzSeite from '../components/EinsatzSeite';
import Druckkopf from '../components/druck/Druckkopf';
import { useDruckNebenwege } from '../components/druck/useDruckNebenwege';
import { useDruckModus } from '../components/druck/useDruckModus';
import { Paneel, PaneelZeile, Stapel, monoStil, useRollen } from '../components/instrument';
import { SeitenFehler, SeitenSkeleton } from '../components/SeitenZustand';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import { istKeyFreigegeben } from '../einsatz/modulRegistry';
import { darfImEinsatzSchreiben } from '../einsatz/schreibrecht';
import { OHNE_VERBINDUNG_NICHT_AENDERBAR, useOhneVerbindung } from '../offline/verbindung';
import {
  einheitDetailPfad,
  einsatzabschnittePfad,
  einsatzdatenPfad,
  kommunikationsplanPfad,
  befehlDetailPfad,
  lageberichtDetailPfad,
  parseFunkplanAnsicht,
  type EinheitFeld,
  type FunkplanAnsicht,
} from '../routing/deeplinks';
import { baueFernmeldenetz, type Fernmeldenetz } from '../fernmeldewesen/fernmeldeskizze';
import FernmeldeskizzeBild from '../fernmeldewesen/FernmeldeskizzeBild';
import FunkplanTabelleAnsicht from '../fernmeldewesen/FunkplanTabelleAnsicht';
import { EingabeAmOrtBereich, useEingabeAmOrt } from '../fernmeldewesen/eingabeAmOrt/EingabeAmOrt';
import type { AngabenFeld } from '../fernmeldewesen/eingabeAmOrt/kommunikationsangaben';
import {
  baueFunkplanTabelle,
  funkplanTabelleSicht,
  type FunkplanTabelle,
} from '../fernmeldewesen/funkplanTabelle';
import SprechgruppeBearbeitenDialog from '../fernmeldewesen/SprechgruppeBearbeitenDialog';
import SprechgruppeEntfernenDialog from '../fernmeldewesen/SprechgruppeEntfernenDialog';
import SprechgruppeZuordnenDialog from '../fernmeldewesen/SprechgruppeZuordnenDialog';
import {
  KanalTeilnehmerKontext,
  useKanalTeilnehmer,
  type KanalBedienung,
} from '../fernmeldewesen/kanalBedienung';
import { KEIN_SCHREIBRECHT_IM_EINSATZ } from '../fernmeldewesen/skizze/bedienung';
import { bedingungszeichenText } from '../fernmeldewesen/skizzenZeichen';
import {
  DRUCKFORMAT_VORGABE,
  skizzenDruckKlasse,
  type Druckformat,
} from '../fernmeldewesen/skizze/druckformat';
import { Befehlsstapel } from '../fernmeldewesen/skizzenBefehle';
import {
  GEGENSTELLE_HINWEIS,
  fehlendeQuellen,
  strukturVollstaendig,
  funkplanLuecken,
  gegenstelleHinweis,
  rendereFunkplanMarkdown,
  type FunkplanQuellen,
} from '../fernmeldewesen/funkplan';
import { ZUSTAND_GRUND } from '../api/abrufZustand';
import { countLuecken, type Luecke, type Verbindung } from '../fernmeldewesen/luecken';
import {
  ausschnittOptionen,
  bildeAusschnitt,
  imAusschnitt,
  lueckenImAusschnitt,
} from '../fernmeldewesen/ausschnitt';
import PlanKopf, { type PlanKopfProps } from '../fernmeldewesen/PlanKopf';
import {
  skizzenLueckenZiele,
  type SkizzenLueckenZiel,
} from '../fernmeldewesen/skizze/lueckenZiele';
import { useLueckenFolgeImDom, useLueckenFolgeListe } from '../fernmeldewesen/useLueckenFolge';
import { usePlanSicht } from '../fernmeldewesen/usePlanSicht';
import { FASSUNG_NICHT_AENDERBAR, useFassungAmPlan } from '../fernmeldewesen/useFassungAmPlan';
import { useFassungsSicht } from '../fernmeldewesen/useFassungen';
import { anzahl } from '../anzeige/anzahl';
import type { SkizzenAktionen } from '../fernmeldewesen/skizzenAktionen';
import {
  baueSprechgruppenplan,
  type SprechgruppenZeile,
  type TeilnehmerAngabe,
} from '../fernmeldewesen/sprechgruppenplan';
import { linkZeilenzielStil } from '../components/linkZeilenziel';
import { skizzenRechte, useSkizzenAktionen } from '../fernmeldewesen/useSkizzenAktionen';
import { useNetzQuellen } from '../fernmeldewesen/useNetzQuellen';
import { modulFreigabeAnzeige, useModulFreigabe } from '../einsatz/useModulFreigabe';
import { modulName } from '../einsatz/modulRegistry';
import FernmeldewesenReiter, {
  FERNMELDEWESEN_REITER,
} from '../fernmeldewesen/FernmeldewesenReiter';
import { zeitpunkt } from '../anzeige/zeitDarstellung';
import './funkplanPrint.css';
import { isUebung } from '../einsatz/einsatzart';
import { ModulGerippeSeite } from '../einsatz/ModulWechselGerippe';
import { datenstandAufServeruhr, serverJetzt } from '../offline/serveruhr';

/**
 * Funkplan des Sachgebiets S6 (FwDV 100 Anlage 5, LFH-548): eine schreibgeschützte, aus dem
 * Bestand abgeleitete Tabelle Abschnitt → Einheit → Fahrzeug. Herleitung:
 * `openspec/changes/archive/2026-09-30-lfh-548-funkplan/design.md`.
 *
 * - **Ort:** Startseite des Moduls Fernmeldewesen (`funkplanPfad`, LLH-1180), Reiter „Funkplan“,
 *   „Fernmeldeskizze“ und „Sprechgruppen“ (`fernmeldewesen/FernmeldewesenReiter.tsx`). Sperre und
 *   Sichtbarkeit sind die des Fernmeldewesens, nicht mehr die des Stabs (LFH-548 D1 abgelöst).
 * - **Daten:** fünf bestehende Listen, jede mit eigener Rechteweiche. Eine gesperrte Liste ist
 *   kein leerer Bestand: ihre Ebene fehlt, und der Grund steht oberhalb der Tabelle (D2). Eine
 *   Liste eines fremden Moduls läuft nur bei Freigabe des Servers (LFH-669, Spec
 *   `modul-freigabe`); ist ihr Modul gesperrt, geht sie ohne Anfrage durch dieselbe Weiche wie
 *   ein 403. Die Sprechgruppen gehören keinem Modul (`PFAD_KEY`), ebenso die eigene
 *   Führungsstelle als sechste Quelle (LFH-849, gepflegt auf den Einsatzdaten): erfasst steht
 *   sie als erste Zeile, sonst nennt das Lücken-Paneel sie.
 * - **Form:** `form="tabelle"` in jeder Breite (Vergleichsfläche, `NUR_TABELLE`). Kein Suchen,
 *   Sortieren oder Filtern, die Ordnung ist der Baum (D3, D4). Bearbeitet wird am Datensatz, jede
 *   Zeile führt über ihre Kennung dorthin (D7).
 * - **Telefon** (Festnetz und Mobil aus den Verbindungen des Datensatzes, LLH-1134) ist
 *   personenbezogen: am Schirm ab `xl`, im Druck immer, im Lagebericht nie (D5, Entscheidung
 *   30.09.2026). Funk steht getrennt davon in Rufname, TMO und DMO.
 * - **Drei Darstellungen** (LFH-625, `openspec/changes/archive/2026-10-01-lfh-625-fernmeldeskizze/design.md` D1, D6;
 *   LFH-848, `openspec/changes/archive/2026-10-04-lfh-848-kommunikationsplan/design.md` D8): „Tabelle“, „Skizze“
 *   (Fernmeldeskizze, `fernmeldewesen/FernmeldeskizzeBild.tsx`) und „Sprechgruppen“ (Kanalbelegung,
 *   `fernmeldewesen/sprechgruppenplan.ts`). Dieselben Quellen, dasselbe Lücken-Paneel, dieselbe Übernahme
 *   (sie schreibt immer die Tabelle); eine Druckwurzel, der Druckkopf nennt die aktive
 *   Darstellung. Die Tabelle klappt, die Sprechgruppen sind flach.
 * - **Taktische Fernmeldeskizze** (LFH-893, `openspec/changes/archive/2026-10-05-lfh-893-taktische-fernmeldeskizze/
 *   design.md`): zwei weitere Quellen mit eigener Weiche — die Stellen des Kommunikationsplans und
 *   die Daten der Skizze (ohne Netz aus dem vorgehaltenen Stand, LLH-2315; ohne ihn „nicht
 *   geladen“). Das Netz
 *   (`baueFernmeldenetz`) entsteht EINMAL und speist Skizze, Lücken-Paneel und Übernahme; das
 *   Paneel trägt dazu „Sprechgruppen mit nur einem Teilnehmer“ und die Lücke „Leitstelle“. In der
 *   Skizze wählt ein Klick auf einen Betroffenen das Element. Bearbeitet wird nur mit
 *   Schreibrecht und Verbindung (`useSkizzenAktionen`, sonst schreibgeschützt). Der Druck der
 *   Skizze hängt die Funkplan-Tabelle als Anlage ab neuer Seite an (`data-lfh="druck-anlage"`).
 * - **Lücken tragen ihren Ausweg** (LLH-2432,
 *   `docs/superpowers/specs/2026-12-04-w3usu761-funkplan-luecken-feldsprung-design.md`): ein
 *   Treffer an Abschnitt oder Einheit führt mit Feldmarke (`?feld=`) auf das Feld, an dem die
 *   Angabe fehlt. Die beiden Sprechgruppen-Lücken handeln am Treffer: der Dialog
 *   `fernmeldewesen/SprechgruppeZuordnenDialog.tsx` ordnet über denselben Einzelweg zu wie die
 *   Skizze. Die Tabellen bleiben schreibgeschützt.
 */

/** Höchstens so viele Betroffene je Lücke, danach „+n weitere". */
const TREFFER_DECKEL = 5;

/** Ein Betroffener einer Lücke; `element` ist sein Schlüssel in der Skizze (`ab-1`, `sg-3` …). */
interface LueckenTreffer {
  key: Key;
  name: string;
  ziel: string | null;
  element?: string;
  /**
   * ID der Sprechgruppe, deren Lücke der Dialog „zuordnen“ schließt (LLH-2432); `zeichen` nennt
   * sie im Namen des Knopfes („DMO 505 zuordnen“).
   */
  zuordnen?: number;
  zeichen?: string;
  /** Öffnet die Eingabe am Treffer (LLH-2600); ohne Recht bleibt `ziel`. */
  amOrt?: { stelle: string; feld: AngabenFeld };
}

/** Ein Treffer, der die Eingabe am Ort an sich selbst öffnet (LLH-2600). */
function AmOrtTreffer({ name, stelle, feld }: { name: string; stelle: string; feld: AngabenFeld }) {
  const amOrt = useEingabeAmOrt();
  const ref = useRef<HTMLSpanElement>(null);
  return (
    <span ref={ref} style={{ display: 'inline-flex' }}>
      <WahlKnopf
        name={name}
        onWahl={() => {
          const knopf = ref.current?.querySelector('button');
          if (knopf) amOrt.oeffne({ stelle, feld, anker: knopf });
        }}
      />
    </span>
  );
}

/**
 * Wahl statt Verweis (LFH-893, Spec „Lücken am Bild“): in der Skizze wählt der Betroffene sein
 * Element, statt die Seite zu verlassen. Ein Knopf mit der Trefffläche der Lücken-Verweise.
 */
function WahlKnopf({
  name,
  onWahl,
  handlung,
  gesperrt = false,
}: {
  name: string;
  onWahl: () => void;
  /**
   * Zugänglicher Name, wenn der Knopf nicht wählt, sondern handelt („DMO 505 zuordnen“,
   * LLH-2432); er enthält den sichtbaren Namen (WCAG 2.5.3).
   */
  handlung?: string;
  /** Gesperrt steht er ohne Unterstreichung da; den Grund nennt die Zeile der Lücke. */
  gesperrt?: boolean;
}) {
  const { token, rollen } = useRollen();
  return (
    <button
      type="button"
      onClick={onWahl}
      aria-label={handlung}
      disabled={gesperrt}
      style={{
        ...linkZeilenzielStil(token),
        background: 'none',
        border: 'none',
        font: 'inherit',
        color: gesperrt ? rollen.gedaempft : 'inherit',
        cursor: gesperrt ? 'not-allowed' : 'pointer',
        textDecoration: gesperrt ? 'none' : 'underline',
      }}
    >
      {name}
    </button>
  );
}

function LueckenZeile<T>({
  titel,
  luecke,
  treffer,
  letzte = false,
  onWahl,
  onZuordnen,
  zuordnenGrund = null,
  druckt = false,
}: {
  titel: string;
  luecke: Luecke<T>;
  treffer: (x: T) => LueckenTreffer;
  letzte?: boolean;
  /** Nur in der Skizze: ein Betroffener mit `element` wählt sein Element. */
  onWahl?: (element: string) => void;
  /**
   * Öffnet den Dialog „zuordnen“ für einen Treffer mit `zuordnen` (LLH-2432). Fehlt der Weg
   * (kein Schreibrecht, ohne Verbindung), stehen diese Treffer gesperrt da und die Zeile nennt
   * `zuordnenGrund` einmal, sichtbar und nicht je Treffer (M16).
   */
  onZuordnen?: (sprechgruppeId: number) => void;
  zuordnenGrund?: string | null;
  /** Im Druck bleibt ein Zuordnen-Treffer Text. */
  druckt?: boolean;
}) {
  const { token, rollen } = useRollen();
  const amOrt = useEingabeAmOrt();
  const gezeigt = luecke.treffer.slice(0, TREFFER_DECKEL).map(treffer);
  const rest = luecke.treffer.length - gezeigt.length;
  // Rangfolge je Treffer: in der Skizze wählt er sein Element, sonst handelt er (Dialog), sonst
  // führt er weg oder bleibt Text.
  const hasAction = (t: LueckenTreffer) => !druckt && !(onWahl && t.element) && t.zuordnen != null;
  const showGrund = !onZuordnen && zuordnenGrund != null && gezeigt.some(hasAction);
  return (
    <PaneelZeile style={letzte ? { borderBlockEnd: 'none' } : undefined}>
      <div data-lfh="funkplan-luecke">
        <Stapel richtung="zeile" umbruch abstand="xs" ausrichten="baseline">
          <span>{titel}</span>
          {luecke.zustand === 'daten' ? (
            <span style={monoStil('monoGross', 500)}>{luecke.treffer.length}</span>
          ) : (
            <>
              <span style={monoStil('monoGross', 500)}>—</span>
              <span style={{ color: rollen.gedaempft }}>{ZUSTAND_GRUND[luecke.zustand]}</span>
            </>
          )}
          {showGrund && <span style={{ color: rollen.gedaempft }}>{zuordnenGrund}</span>}
        </Stapel>
        {gezeigt.length > 0 && (
          <Flex wrap align="center">
            {gezeigt.map((t) =>
              onWahl && t.element ? (
                <WahlKnopf key={t.key} name={t.name} onWahl={() => onWahl(t.element!)} />
              ) : hasAction(t) ? (
                <WahlKnopf
                  key={t.key}
                  name={t.name}
                  handlung={`${t.zeichen ?? t.name} zuordnen`}
                  gesperrt={!onZuordnen}
                  onWahl={() => onZuordnen?.(t.zuordnen!)}
                />
              ) : t.amOrt && !druckt && amOrt.recht(t.amOrt.stelle, t.amOrt.feld).darf ? (
                <AmOrtTreffer
                  key={t.key}
                  name={t.name}
                  stelle={t.amOrt.stelle}
                  feld={t.amOrt.feld}
                />
              ) : t.ziel ? (
                <Link key={t.key} to={t.ziel} style={linkZeilenzielStil(token)}>
                  {t.name}
                </Link>
              ) : (
                <span
                  key={t.key}
                  style={{ ...linkZeilenzielStil(token), ...monoStil('monoKlein') }}
                >
                  {t.name}
                </span>
              ),
            )}
            {rest > 0 && <span style={{ color: rollen.gedaempft }}>+{rest} weitere</span>}
          </Flex>
        )}
      </div>
    </PaneelZeile>
  );
}

/**
 * Leertext der Tabelle: „kein Bestand“ nur, wenn alle drei Strukturquellen geladen sind. Sonst
 * steht der Grund da, gruppiert nach Grund („Abschnitte, Einheiten: nicht freigegeben“).
 */
function leerTextFuer(quellen: FunkplanQuellen): string {
  if (strukturVollstaendig(quellen)) return 'Weder Abschnitte noch Einheiten im Einsatz';
  const jeGrund = new Map<string, string[]>();
  for (const f of fehlendeQuellen(quellen)) {
    const grund = ZUSTAND_GRUND[f.zustand];
    jeGrund.set(grund, [...(jeGrund.get(grund) ?? []), f.name]);
  }
  return `Keine Zeilen darstellbar — ${[...jeGrund]
    .map(([grund, namen]) => `${namen.join(', ')}: ${grund}`)
    .join(' · ')}`;
}

/** Was der Seitenkopf zählt; eine gesperrte Liste zählt nicht mit (keine „0"). */
const FUNKPLAN_SEITE = { titel: 'Funkplan', mitArtikel: 'der Funkplan' };

const UMFANG: { quelle: 'abschnitte' | 'einheiten'; wort: string }[] = [
  { quelle: 'abschnitte', wort: 'Abschnitte' },
  { quelle: 'einheiten', wort: 'Einheiten' },
];

/**
 * Der Funkplan als Tabelle je Sprechgruppe (LLH-2602) mit der Bedienung der Kanalbelegung;
 * gelöste Teilnehmer halten ihren Platz (`rootProps` der Haltefolge, LLH-2413). Ohne Schreibweg
 * nennt der Plankopf den Grund einmal.
 */
function FunkplanBereich({
  tabelle,
  ladend,
  leerText,
  druckt,
  bedienung,
  kanal,
  wurzel,
}: {
  tabelle: FunkplanTabelle;
  ladend: boolean;
  leerText: string;
  druckt: boolean;
  bedienung: KanalBedienung | null;
  kanal: ReturnType<typeof useKanalTeilnehmer>;
  /** Wurzel der ‹ ›-Folge im Plankopf (LLH-2603): alle `data-luecke` darunter. */
  wurzel: RefObject<HTMLDivElement | null>;
}) {
  const { rollen } = useRollen();
  if (ladend && tabelle.bloecke.length === 0) return <SeitenSkeleton />;
  if (tabelle.bloecke.length === 0) {
    return (
      <Typography.Paragraph data-lfh="funkplan-leer" style={{ color: rollen.gedaempft }}>
        {leerText}
      </Typography.Paragraph>
    );
  }
  return (
    <div ref={wurzel} data-lfh="funkplan" {...kanal.rootProps}>
      <KanalTeilnehmerKontext.Provider value={kanal.kontext}>
        <FunkplanTabelleAnsicht tabelle={tabelle} druckt={druckt} bedienung={bedienung} />
      </KanalTeilnehmerKontext.Provider>
    </div>
  );
}

/**
 * Die Skizze mit ihren Quellzuständen (LFH-625 D5, LFH-893): ohne Abschnitte gibt es keine
 * Fläche, nur den Grund. Jede übrige fehlende Quelle (Einheiten, externe Stellen, Daten der
 * Skizze) nennt die Fläche selbst, einmal, aus `netz.fehlend` (Review O5).
 */
function SkizzenBereich({
  abschnitte,
  netz,
  aktionen,
  einsatzbezeichnung,
  uebung,
  gewaehlt,
  onWahl,
  druckFormat,
  onDruckFormat,
  druckt,
  befehle,
  onHalten,
  sprechgruppenplan,
  schreibGrund,
  nurLuecken,
  ausschnitt,
}: {
  abschnitte: AbrufZustand;
  netz: Fernmeldenetz;
  aktionen: SkizzenAktionen | null;
  /** Warum `aktionen` fehlt (ohne Verbindung, Schreibrecht entzogen); steht in den Dialogen. */
  schreibGrund: string | null;
  einsatzbezeichnung: string;
  uebung: boolean;
  gewaehlt: string | null;
  onWahl: (key: string | null) => void;
  druckFormat: Druckformat;
  onDruckFormat: (f: Druckformat) => void;
  druckt: boolean;
  befehle: Befehlsstapel;
  onHalten: (halten: boolean) => void;
  /** Die Kanalbelegung: die Skizze liest daraus die Vollständigkeit der Teilnehmer (LLH-2413). */
  sprechgruppenplan: readonly SprechgruppenZeile[];
  /** Sicht aus dem gemeinsamen Kopf (LLH-2603). */
  nurLuecken: boolean;
  ausschnitt: ReadonlySet<string> | null;
}) {
  const { rollen } = useRollen();
  if (abschnitte === 'laden') return <SeitenSkeleton />;
  if (abschnitte !== 'daten') {
    return (
      <Typography.Paragraph style={{ color: rollen.gedaempft }}>
        {`Keine Skizze darstellbar — Abschnitte: ${ZUSTAND_GRUND[abschnitte]}`}
      </Typography.Paragraph>
    );
  }
  return (
    <FernmeldeskizzeBild
      netz={netz}
      aktionen={aktionen}
      einsatzbezeichnung={einsatzbezeichnung}
      uebung={uebung}
      gewaehlt={gewaehlt}
      onWahl={onWahl}
      druckFormat={druckFormat}
      onDruckFormat={onDruckFormat}
      druckt={druckt}
      befehle={befehle}
      onHalten={onHalten}
      sprechgruppenplan={sprechgruppenplan}
      schreibGrund={schreibGrund}
      nurLuecken={nurLuecken}
      ausschnitt={ausschnitt}
    />
  );
}

export default function FunkplanPage() {
  const reiterflaecheId = useId();
  const { id } = useParams();
  const einsatzId = Number(id);
  const { benutzer } = useAuth();
  const navigate = useNavigate();
  const { token, rollen } = useRollen();
  const { konventionen, konventionenOhneGeraet: gespeichert } = useAnzeigeKonventionen();
  const druckt = useDruckModus();

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  // Die Sperre des Fernmeldewesens (LLH-1180, design.md D6): die Listen des Funkplans hängen an
  // ANDEREN Modulen, kein Endpunkt der Tabelle prüft das Fernmeldewesen, und der Rahmen rendert die
  // Seite bei gescheitertem Freigabeabruf. Fail-closed über `useModulFreigabe`.
  const freigabe = useModulFreigabe(einsatzId, 'fernmeldewesen');
  // Modulgrenze (LFH-669): eine Liste läuft erst, wenn das Fernmeldewesen frei ist (sonst zeigt die
  // Seite ohnehin nichts) UND der Server ihr Modul freigibt. Keys nach `PFAD_KEY`. Die Quellen des
  // Netzes teilt die Seite mit der Skizze als Anlage (`fernmeldewesen/useNetzQuellen.ts`).
  const ohneVerbindung = useOhneVerbindung();
  const live = useNetzQuellen(einsatzId, freigabe, ohneVerbindung);
  // Eine angesehene Fassung (`?fassung=<n>`, LLH-2604) tauscht die Quellen; die Seite ist dann
  // lesend: keine Eingabe am Ort, keine Kanalbedienung, keine Übernahme.
  const fassungsSicht = useFassungsSicht(einsatzId);
  const ansehen = fassungsSicht.nummer != null;
  const netzQuellen = fassungsSicht.quellen ?? live;
  const {
    abschnitte,
    einheiten,
    fahrzeuge,
    mitglieder,
    sprechgruppen,
    fuehrungsstelle,
    stellen,
    freigaben,
  } = netzQuellen;
  const skizzenDaten = netzQuellen.skizze;
  const quellen: FunkplanQuellen = useMemo(
    () => ({ abschnitte, einheiten, fahrzeuge, sprechgruppen, fuehrungsstelle }),
    [abschnitte, einheiten, fahrzeuge, sprechgruppen, fuehrungsstelle],
  );
  // Mit Stellen und Skizze: Paneel und Bild zählen dieselben Träger (Review O2).
  const luecken = useMemo(
    () => funkplanLuecken({ ...quellen, stellen, skizze: skizzenDaten }),
    [quellen, stellen, skizzenDaten],
  );

  // Das Netz EINMAL (LFH-893): Skizze, Lücken-Paneel und Übernahme lesen dasselbe. Die Rechte je
  // Quelle bestimmen, was die Fläche anbietet; ohne Verbindung bietet sie nichts an.
  const darfSchreiben = darfImEinsatzSchreiben(einsatzQuery.data, 'fernmeldewesen');
  const darfSkizzeSchreiben = darfSchreiben && !ohneVerbindung && !ansehen;
  const rechte = useMemo(
    () => (darfSkizzeSchreiben ? skizzenRechte(einsatzQuery.data, benutzer, freigaben) : undefined),
    [darfSkizzeSchreiben, einsatzQuery.data, benutzer, freigaben],
  );
  const netz = useMemo(
    () =>
      baueFernmeldenetz({
        einsatzId,
        abschnitte,
        einheiten,
        fahrzeuge,
        mitglieder,
        fuehrungsstelle,
        sprechgruppen,
        stellen,
        skizze: skizzenDaten,
        rechte,
      }),
    [
      einsatzId,
      abschnitte,
      einheiten,
      fahrzeuge,
      mitglieder,
      fuehrungsstelle,
      sprechgruppen,
      stellen,
      skizzenDaten,
      rechte,
    ],
  );
  const aktionen = useSkizzenAktionen(einsatzId, darfSkizzeSchreiben);
  // Das in der Skizze gewählte Element; das Lücken-Paneel setzt es von außen (Spec „Lücken am Bild“).
  const [gewaehlt, setGewaehlt] = useState<string | null>(null);

  // ── Gemeinsamer Kopf der Pläne (LLH-2603) ───────────────────────────────────────────────────
  // „Nur Lücken“ und Ausschnitt stehen in der Adresse; der Zähler zählt im Ausschnitt dieselben
  // Lücken wie das Paneel (`countLuecken`), ‹ › wählt in der Skizze das Element der Lücke.
  const planSicht = usePlanSicht();
  const ausschnitt = useMemo(
    () =>
      bildeAusschnitt(
        { abschnitte, einheiten, fuehrungsstelle, stellen, skizze: skizzenDaten },
        planSicht.ausschnitt,
      ),
    [abschnitte, einheiten, fuehrungsstelle, stellen, skizzenDaten, planSicht.ausschnitt],
  );
  const lueckenImKopf = useMemo(() => {
    const imA = lueckenImAusschnitt(luecken, netz.luecken, ausschnitt);
    return countLuecken(imA.luecken, imA.netz);
  }, [luecken, netz.luecken, ausschnitt]);
  const ausschnittWahl = useMemo(
    () => ausschnittOptionen(abschnitte.zustand === 'daten' ? abschnitte.daten : []),
    [abschnitte],
  );
  const skizzenZiele = useMemo(
    () => skizzenLueckenZiele(netz, (k) => imAusschnitt(ausschnitt, k)),
    [netz, ausschnitt],
  );
  const springeInSkizze = useCallback((z: SkizzenLueckenZiel) => {
    setGewaehlt(z.element);
    // Steht das Element schon gewählt (zwei Lücken an einem Element), holt die Fläche den Fokus
    // nicht neu: dann direkt.
    requestAnimationFrame(() =>
      document
        .querySelector<SVGGElement>(
          `[data-lfh="skizze-element"][data-key="${CSS.escape(z.element)}"]`,
        )
        ?.focus(),
    );
  }, []);
  const skizzenFolge = useLueckenFolgeListe(skizzenZiele, springeInSkizze);
  // Die Sprechgruppe, für die der Dialog „zuordnen“ offen ist (LLH-2432).
  const [zuordnenId, setZuordnenId] = useState<number | null>(null);
  const schliesseZuordnen = useCallback(() => setZuordnenId(null), []);
  // Die einsatzlokale Sprechgruppe, die bearbeitet bzw. entfernt wird (LLH-2413).
  const [bearbeitenId, setBearbeitenId] = useState<number | null>(null);
  const schliesseBearbeiten = useCallback(() => setBearbeitenId(null), []);
  const [entfernenId, setEntfernenId] = useState<number | null>(null);
  const schliesseEntfernen = useCallback(() => setEntfernenId(null), []);
  // Papierformat und Rückgängig-Stapel der Skizze leben in der Seite: beide überdauern einen
  // Wechsel der Darstellung, der Stapel gilt je Einsatz.
  const [druckFormat, setDruckFormat] = useState<Druckformat>(DRUCKFORMAT_VORGABE);
  const [stapelJeEinsatz] = useState(() => new Map<number, Befehlsstapel>());
  const befehle = useMemo(() => {
    const da = stapelJeEinsatz.get(einsatzId);
    if (da) return da;
    const neu = new Befehlsstapel();
    stapelJeEinsatz.set(einsatzId, neu);
    return neu;
  }, [stapelJeEinsatz, einsatzId]);

  // Ruhige Fläche (LFH-1037 D2): solange die Skizze hält, schrumpft das Lücken-Paneel nicht. Was
  // wächst, gleicht die Skizze per Bildlauf aus; ein Schrumpfen ganz oben auf der Seite nicht.
  const blatt = useRef<HTMLDivElement | null>(null);
  const [lueckenHoehe, setLueckenHoehe] = useState<number | null>(null);
  const onSkizzeHaelt = useCallback((halten: boolean) => {
    const p = blatt.current?.querySelector(':scope > [data-lfh="paneel"]');
    setLueckenHoehe(halten && p ? p.getBoundingClientRect().height : null);
  }, []);

  // Ein Wortlaut für Lagebericht und Befehl: Blöcke, Lücken und Kommunikationsskizze. Das
  // Telefon kennt das Markdown nicht. Zeiten ohne die Wahl am Gerät (LLH-2435): der Text wird
  // gespeichert und gedruckt.
  const funkplanText = () => {
    const stand = zeitpunkt(serverJetzt(), gespeichert);
    const gueltigAbRoh = netz.schriftfeld?.gueltig_ab;
    const gueltigAb = gueltigAbRoh ? zeitpunkt(gueltigAbRoh, gespeichert) : null;
    const text = rendereFunkplanMarkdown(tabelle, stand, luecken, quellen, { netz, gueltigAb });
    return { titel: `Funkplan ${stand}`, text };
  };
  // EIN Aufruf mit Startinhalt (Spec `dokument-uebernahme`): das Dokument entsteht mit Text oder
  // gar nicht.
  const uebernehmen = useMutation({
    mutationFn: async () => {
      const { titel, text } = funkplanText();
      const lb = await legeLageberichtAn(einsatzId, {
        vorlage: 'freitext',
        titel,
        abschnitte: [{ schluessel: 'text', text }],
      });
      return lb.id;
    },
    onSuccess: (lbId) => navigate(lageberichtDetailPfad(einsatzId, lbId)),
  });
  // LFH-1027: Kommunikationsunterlagen ergänzen den Befehl (DV 800 Nr. 1.5.1.1). Nur LADEF hat
  // den Abschnitt „Führung und Kommunikation“; die übrigen bleiben leer.
  const inBefehl = useMutation({
    mutationFn: async () => {
      const { titel, text } = funkplanText();
      const b = await legeBefehlAn(einsatzId, {
        vorlage: 'befehl_ladef',
        titel,
        abschnitte: [{ schluessel: 'fuehrung_kommunikation', text }],
      });
      return b.id;
    },
    onSuccess: (bId) => navigate(befehlDetailPfad(einsatzId, bId)),
  });

  // ── Darstellung (LFH-625 D1, D6; LLH-1432) ──────────────────────────────────────────────────
  // Die Darstellung ist ZUSTAND der Adresse (`?ansicht=`, wie `?reiter=` der Aufträge): Zurück aus
  // einem Teilnehmer oder einer Lücke landet im selben Reiter, und ein geteilter Link zeigt
  // dieselbe Darstellung. Aus der
  // Adresse gelesen steht sie schon im ersten Bild (Review LFH-625). Der Reiterwechsel schreibt per
  // `replace`: Zurück führt aus der Seite, nicht durch die Reiter. Die Vorgabe „Funkplan“ steht
  // ohne Parameter; ein unbrauchbarer Wert wird geräumt, sonst stünde er im geteilten Link wieder.
  const [searchParams, setSearchParams] = useSearchParams();
  const ansicht = parseFunkplanAnsicht(searchParams) ?? 'tabelle';
  const setzeAnsicht = (a: FunkplanAnsicht) =>
    setSearchParams(
      (alt) => {
        const naechste = new URLSearchParams(alt);
        if (a === 'tabelle') naechste.delete('ansicht');
        else naechste.set('ansicht', a);
        return naechste;
      },
      { replace: true },
    );
  const ansichtRaeumen = searchParams.has('ansicht') && ansicht === 'tabelle';
  useEffect(() => {
    if (!ansichtRaeumen) return;
    setSearchParams(
      (alt) => {
        const rest = new URLSearchParams(alt);
        rest.delete('ansicht');
        return rest;
      },
      { replace: true },
    );
  }, [ansichtRaeumen, setSearchParams]);

  // Warum der Schreibweg fehlt (LLH-2432): ohne Verbindung mit dem Wortlaut aus `offline/`.
  const zuordnenGrund = aktionen
    ? null
    : ansehen
      ? FASSUNG_NICHT_AENDERBAR
      : ohneVerbindung
        ? OHNE_VERBINDUNG_NICHT_AENDERBAR
        : KEIN_SCHREIBRECHT_IM_EINSATZ;
  // Die Bedienung der Kanalbelegung (LLH-2413); im Druck keine Aktionen, die Spalte entfällt.
  const kanalBedienung = useMemo<KanalBedienung | null>(
    () =>
      druckt || ansehen
        ? null
        : {
            aktionen,
            gesperrtGrund: zuordnenGrund,
            netz,
            onZuordnen: setZuordnenId,
            onBearbeiten: setBearbeitenId,
            onEntfernen: setEntfernenId,
          },
    [druckt, ansehen, aktionen, zuordnenGrund, netz],
  );
  // Kanalbelegung (LFH-848 D8): Teilnehmer sind auch externe Stellen und Komponenten (LFH-893).
  // Der Funkplan baut seine Blöcke daraus, die Skizze liest die Vollständigkeit der Teilnehmer,
  // bevor sie „Entfernen“ anbietet (LLH-2413): dieselbe Rechnung, keine eigene.
  const sprechgruppenplan = useMemo(
    () => baueSprechgruppenplan(quellen, einsatzId, { stellen, skizze: skizzenDaten }),
    [quellen, einsatzId, stellen, skizzenDaten],
  );
  // Gelöst hält eine Zeile ihren Platz als „Rückgängig“ (LLH-2413): die Blöcke lesen die
  // Kanalbelegung samt der gehaltenen, selbst gelösten Teilnehmer.
  const kanal = useKanalTeilnehmer(einsatzId, sprechgruppenplan, kanalBedienung);
  // Die Tabelle je Sprechgruppe (LLH-2602): Funkplan am Schirm, im Druck und als Anlage der Skizze.
  const tabelle = useMemo(
    () =>
      baueFunkplanTabelle({ ...quellen, stellen, skizze: skizzenDaten }, einsatzId, kanal.daten),
    [quellen, stellen, skizzenDaten, einsatzId, kanal.daten],
  );
  // Ausschnitt und „Nur Lücken“ aus dem Plankopf (LLH-2603); die Anlage der Skizze druckt den
  // Ausschnitt ganz, ohne „Nur Lücken“.
  const tabelleSicht = useMemo(
    () => funkplanTabelleSicht(tabelle, ausschnitt, planSicht.nurLuecken),
    [tabelle, ausschnitt, planSicht.nurLuecken],
  );
  const anlage = useMemo(
    () => funkplanTabelleSicht(tabelle, ausschnitt, false),
    [tabelle, ausschnitt],
  );
  const tabellenWurzel = useRef<HTMLDivElement | null>(null);
  const tabellenFolge = useLueckenFolgeImDom(tabellenWurzel);
  // ── Fassungen (LLH-2604): Kopf, „Fassungen“, „Ausgeben …“ ───────────────────────────────────
  const lueckenFuer = useCallback(
    (kennung: string | null) => {
      const a = bildeAusschnitt(
        { abschnitte, einheiten, fuehrungsstelle, stellen, skizze: skizzenDaten },
        kennung,
      );
      const imA = lueckenImAusschnitt(luecken, netz.luecken, a);
      return countLuecken(imA.luecken, imA.netz);
    },
    [abschnitte, einheiten, fuehrungsstelle, stellen, skizzenDaten, luecken, netz.luecken],
  );
  const fassung = useFassungAmPlan({
    einsatzId,
    frei: freigabe.zustand === 'frei',
    sicht: fassungsSicht,
    live,
    plan: ansicht === 'skizze' ? 'skizze' : 'funkplan',
    ausschnitt: ausschnitt?.kennung ?? null,
    setAusschnitt: planSicht.setAusschnitt,
    ausschnittOptionen: ausschnittWahl,
    darfSchreiben,
    ohneVerbindung,
    lueckenFuer,
  });
  // Gemeinsamer Kopf der Pläne (LLH-2603): Lückenzähler mit ‹ ›, „Nur Lücken“, Ausschnitt. Im
  // Funkplan springt ‹ › über die Lücken am Ort der Tabelle (LLH-2602).
  const planKopf: PlanKopfProps = {
    fassung: fassung.kopf,
    grund: ansicht === 'tabelle' && !druckt && !ansehen ? zuordnenGrund : null,
    luecken: lueckenImKopf,
    folge: ansicht === 'skizze' ? skizzenFolge : tabellenFolge,
    nurLuecken: planSicht.nurLuecken,
    onNurLuecken: planSicht.setNurLuecken,
    ausschnitt: {
      wert: ausschnitt?.kennung ?? null,
      optionen: ausschnittWahl,
      onWechsel: planSicht.setAusschnitt,
    },
  };

  // Drucken im Seitenkopf (LLH-1836, `druck/AGENTS.md`, „Wortlaut und Platz“).
  const druckWege = useDruckNebenwege();

  if (einsatzQuery.isLoading) return <ModulGerippeSeite modulKey="fernmeldewesen" />;
  if (einsatzQuery.isError || !einsatzQuery.data) {
    return (
      <SeitenFehler
        text="Einsatz nicht gefunden oder kein Zugriff"
        ursache={einsatzQuery.error}
        onWiederholen={() => void einsatzQuery.refetch()}
      />
    );
  }
  const einsatz = einsatzQuery.data;
  // Fail-closed: kein Endpunkt der Tabelle prüft das Fernmeldewesen, die Freigabe ist die einzige
  // Sperre. Ohne ermittelte Freigabe wird nichts gezeigt (Review LFH-548).
  if (freigabe.zustand !== 'frei') {
    return modulFreigabeAnzeige(freigabe, 'fernmeldewesen', FUNKPLAN_SEITE, einsatzId);
  }
  // Die Übernahme legt einen Lagebericht an: Schreibrecht im Einsatz UND das Modul Lageberichte
  // freigegeben (Freigaben vom Server, LFH-669). Solange eine Quelle lädt, stünde „lädt“ im
  // unveränderlichen Bericht.
  const darfUebernehmen =
    !ansehen &&
    darfImEinsatzSchreiben(einsatz, 'lageberichte') &&
    istKeyFreigegeben('lageberichte', freigabe.freigaben);
  // Befehle hängen am Modul Aufträge (`src/routes/befehl.rs`, `MODUL_KEY`).
  const darfInBefehl =
    !ansehen &&
    darfImEinsatzSchreiben(einsatz, 'auftraege') &&
    istKeyFreigegeben('auftraege', freigabe.freigaben);
  const quellenLaden = [...Object.values(quellen), stellen, skizzenDaten].some(
    (q) => q.zustand === 'laden',
  );

  // Ein gesperrtes Modul zählt nicht zum Stand: sein Cache-Zeitstempel gehört zu nichts Gezeigtem.
  const datenstand = gemeinsamerDatenstand(...netzQuellen.zeitstempel);

  // Weder Funkplan noch Skizze zeigen einen Fahrzeugbestand (die Skizze nur Führungsmittel im
  // Kasten, LFH-1029), also zählt ihr Umfang ihn auch nicht (Review LFH-625). Der Funkplan zählt
  // seine Sprechgruppen vorweg.
  const anzahlSprechgruppen = tabelle.bloecke.filter((b) => b.sprechgruppe != null).length;
  const umfang = [
    ...(ansicht === 'tabelle'
      ? [anzahl(anzahlSprechgruppen, 'Sprechgruppe', 'Sprechgruppen')]
      : []),
    ...UMFANG.filter((u) => quellen[u.quelle].zustand === 'daten').map(
      (u) => `${quellen[u.quelle].daten.length} ${u.wort}`,
    ),
  ].join(' · ');

  const gegenstelle = gegenstelleHinweis(quellen);

  // Nur Gescheitertes und Gesperrtes: Ladendes kündigt die Tabelle selbst an.
  const fehlend = fehlendeQuellen(quellen).filter((f) => f.zustand !== 'laden');

  // Beide Enden stehen da, sonst läse sich der Treffer wie „ohne Sprechgruppe“. Der Verweis führt
  // zur unteren Stelle: dort wird die Sprechgruppe zugeordnet.
  // Ziele der Lücken (LLH-2432, `frontend/AGENTS.md`, „Ein Hinweis trägt seinen Ausweg“): der
  // Treffer springt per Feldmarke auf das Feld, an dem die Angabe fehlt. Die Stellen der Tabelle
  // führen weiter auf den Datensatz (`funkplanTabelle.ts`).
  const lueckeAbschnittZiel = (aid: number) =>
    einsatzabschnittePfad(einsatzId, { abschnitt: aid, feld: 'sprechgruppen' });
  const lueckeEinheitZiel = (eid: number, feld: EinheitFeld) =>
    einheitDetailPfad(einsatzId, eid, { feld });
  const verbindungTreffer = (v: Verbindung): LueckenTreffer => ({
    key: `${v.unten.art}-${v.unten.id}`,
    name: `${v.unten.name} → ${v.oben.name}`,
    ziel:
      v.unten.art === 'abschnitt'
        ? lueckeAbschnittZiel(v.unten.id)
        : lueckeEinheitZiel(v.unten.id, 'sprechgruppen'),
    element: `${v.unten.art === 'abschnitt' ? 'ab' : 'eh'}-${v.unten.id}`,
  });
  // In der Skizze wählt ein Betroffener sein Element (Spec „Lücken am Bild“), sonst führt er weg.
  const onLueckenWahl = ansicht === 'skizze' ? setGewaehlt : undefined;
  // Die Sprechgruppen-Lücken handeln am Treffer (LLH-2432). Ohne Schreibweg stehen die Treffer
  // gesperrt da, und die Zeile nennt, warum: ohne Verbindung mit dem Wortlaut aus `offline/`.
  const onZuordnen = aktionen ? setZuordnenId : undefined;
  const bearbeitenSprechgruppe =
    bearbeitenId == null
      ? null
      : (netz.sprechgruppen.find((g) => g.id === bearbeitenId && g.einsatz_lokal) ?? null);
  const entfernenAngabe: TeilnehmerAngabe = sprechgruppenplan.find((z) => z.id === entfernenId)
    ?.teilnehmer ?? { art: 'unbekannt', fehlend: [] };

  // Lücke „Leitstelle“ (LFH-848, LFH-893): dieselbe Regel wie im Kommunikationsplan. Ohne Stellen
  // fehlt alles, sonst nur die Skizze; geladen und verbunden steht keine Zeile.
  const leitstelle = netz.luecken.leitstelle;
  // Die Zahl im Kopf des Paneels: dieselbe Rechnung wie das Werkzeug „Funkplan“ der Stab-Seite
  // (LLH-1124). Fehlt eine Quelle, steht keine Teilsumme da; die Zeilen nennen den Grund.
  const lueckenZahl = countLuecken(luecken, netz.luecken).anzahl;
  const leitstelleZeigen = leitstelle.zustand !== 'daten' || leitstelle.fehlt;
  const leitstelleName =
    leitstelle.element != null
      ? (netz.stellen.find((st) => st.key === leitstelle.element)?.bezeichnung ?? null)
      : null;

  return (
    // Druckwurzel (LFH-22): Mechanik in `druck/druck.css`, Eigenheiten in `funkplanPrint.css`.
    <div className="funkplan-print-root" data-lfh="druckwurzel">
      <EinsatzSeite
        titel={modulName('fernmeldewesen')}
        meta={umfang || undefined}
        dataUpdatedAt={datenstand}
        weitere={{ name: 'Weitere Aktionen zum Fernmeldewesen', eintraege: druckWege }}
        aktionen={fassung.knoepfe}
        breadcrumb={
          <Breadcrumb
            items={[
              { title: <Link to="/einsaetze">Einsätze</Link> },
              { title: einsatz.bezeichnung },
              { title: modulName('fernmeldewesen') },
            ]}
          />
        }
      >
        {/* Die Reiter ersetzen die Segmentleiste „Darstellung“ (LLH-1180, design.md D5). Auch ohne
            Schreibrecht: lesen kann jeder alle Darstellungen. */}
        <FernmeldewesenReiter
          einsatzId={einsatzId}
          aktiv={ansicht}
          onDarstellung={setzeAnsicht}
          className="funkplan-no-print"
          flaecheId={reiterflaecheId}
          zusatz={<PlanKopf {...planKopf} sichtbarkeit="schirm" />}
        />
        {/* Die Eingabe am Ort (LLH-2600): Rufname, Telefon und Sprechgruppe einer Stelle werden
            am Funkplan selbst gepflegt; höchstens eine offene Eingabe je Seite. */}
        <EingabeAmOrtBereich
          einsatzId={einsatzId}
          nurLesen={ansehen ? FASSUNG_NICHT_AENDERBAR : null}
        >
          {/* Das Blatt: Druckkopf, Lücken und Darstellung. In der Skizze trägt es die Klasse des
            Papierformats (A3/A4 quer, `fernmeldewesen/skizze/skizzeDruck.css`); die Anlage steht dahinter. */}
          <div
            ref={blatt}
            role="tabpanel"
            id={reiterflaecheId}
            aria-label={FERNMELDEWESEN_REITER.find((r) => r.key === ansicht)?.label}
            data-lfh="funkplan-blatt"
            className={ansicht === 'skizze' ? skizzenDruckKlasse(druckFormat) : undefined}
          >
            <Druckkopf
              dokumentart={ansicht === 'skizze' ? 'Fernmeldeskizze' : 'Funkplan'}
              einsatz={einsatz}
              sichtbarkeit="druck"
              zeilen={[
                {
                  etikett: 'Stand',
                  wert: zeitpunkt(
                    fassung.stand ?? datenstandAufServeruhr(datenstand),
                    konventionen,
                  ),
                },
                ...(umfang ? [{ etikett: 'Umfang', wert: umfang }] : []),
              ]}
            />

            {/* Gemeinsamer Kopf der Pläne (LLH-2603) im Druck; am Schirm steht er bei den Reitern. */}
            <PlanKopf {...planKopf} sichtbarkeit="druck" />

            {/* ── Lücken ── im ersten Bild (1366 × 768, Panel offen). Jede Zahl aus denselben
            Listen wie die Tabelle; ohne Daten „—" mit Grund, nie „0". */}
            <Paneel
              titel="Lücken"
              meta={lueckenZahl != null ? anzahl(lueckenZahl, 'Lücke', 'Lücken') : undefined}
              style={{
                marginBlockEnd: token.margin,
                // Nur in der Skizze: wechselt die Darstellung beim Halten, meldet niemand dessen Ende.
                minHeight: (ansicht === 'skizze' ? lueckenHoehe : null) ?? undefined,
              }}
            >
              <LueckenZeile
                titel="Abschnitte ohne Sprechgruppe"
                luecke={luecken.abschnitteOhneSprechgruppe}
                treffer={(a) => ({
                  key: a.id,
                  name: a.name,
                  ziel: lueckeAbschnittZiel(a.id),
                  element: `ab-${a.id}`,
                  amOrt: { stelle: `ab-${a.id}`, feld: 'sprechgruppe' },
                })}
                onWahl={onLueckenWahl}
              />
              <LueckenZeile
                titel="Einheiten ohne Sprechgruppe"
                luecke={luecken.einheitenOhneSprechgruppe}
                treffer={(e) => ({
                  key: e.id,
                  name: e.name,
                  ziel: lueckeEinheitZiel(e.id, 'sprechgruppen'),
                  element: `eh-${e.id}`,
                  amOrt: { stelle: `eh-${e.id}`, feld: 'sprechgruppe' },
                })}
                onWahl={onLueckenWahl}
              />
              <LueckenZeile
                titel="Einheiten ohne Funkrufname"
                luecke={luecken.einheitenOhneFunkrufname}
                treffer={(e) => ({
                  key: e.id,
                  name: e.name,
                  ziel: lueckeEinheitZiel(e.id, 'funkrufname'),
                  element: `eh-${e.id}`,
                  amOrt: { stelle: `eh-${e.id}`, feld: 'rufname' },
                })}
                onWahl={onLueckenWahl}
              />
              <LueckenZeile
                titel="Einheiten ohne Telefon"
                luecke={luecken.einheitenOhneTelefon}
                treffer={(e) => ({
                  key: e.id,
                  name: e.name,
                  ziel: lueckeEinheitZiel(e.id, 'telefon'),
                  element: `eh-${e.id}`,
                  amOrt: { stelle: `eh-${e.id}`, feld: 'telefon' },
                })}
                onWahl={onLueckenWahl}
              />
              <LueckenZeile
                titel="Verbindungen ohne gemeinsame Sprechgruppe"
                luecke={luecken.verbindungenOhneGemeinsameSprechgruppe}
                treffer={verbindungTreffer}
                onWahl={onLueckenWahl}
              />
              <LueckenZeile
                titel="Einsatzlokale Sprechgruppen ohne Zuordnung"
                luecke={luecken.lokaleSprechgruppenOhneZuordnung}
                // Eine Sprechgruppe hat keine eigene Seite. Ihre Lücke schließt, wer sie Stellen
                // zuordnet: die Handlung steht am Treffer (LLH-2432, „Ein Hinweis trägt seinen
                // Ausweg“), der Dialog nimmt mehrere Stellen in einem Zug.
                treffer={(s) => ({
                  key: s.id,
                  name: s.bezeichnung,
                  ziel: null,
                  element: `sg-${s.id}`,
                  zuordnen: s.id,
                  zeichen: bedingungszeichenText(s.betriebsart, s.bezeichnung),
                })}
                onWahl={onLueckenWahl}
                onZuordnen={onZuordnen}
                zuordnenGrund={zuordnenGrund}
                druckt={druckt}
              />
              {/* LFH-893: dieselbe Kanalbelegung wie die Schienen der Skizze; eine einsatzlokale ohne
              Teilnehmer zählt nur oben bei „ohne Zuordnung“. */}
              <LueckenZeile
                titel="Sprechgruppen mit nur einem Teilnehmer"
                luecke={netz.luecken.schienenMitEinemTeilnehmer}
                treffer={(s) => ({
                  key: s.id,
                  name: s.bezeichnung,
                  ziel: null,
                  element: `sg-${s.id}`,
                  zuordnen: s.id,
                  zeichen: bedingungszeichenText(s.betriebsart, s.bezeichnung),
                })}
                onWahl={onLueckenWahl}
                onZuordnen={onZuordnen}
                zuordnenGrund={zuordnenGrund}
                druckt={druckt}
                letzte={gegenstelle == null && !leitstelleZeigen}
              />
              {leitstelleZeigen && (
                <PaneelZeile style={gegenstelle == null ? { borderBlockEnd: 'none' } : undefined}>
                  <div data-lfh="funkplan-luecke">
                    <Stapel richtung="zeile" umbruch abstand="xs" ausrichten="baseline">
                      {leitstelle.zustand === 'daten' ? (
                        <>
                          <span>Leitstelle: keine Verbindung erfasst</span>
                          {onLueckenWahl && leitstelle.element && leitstelleName && (
                            <WahlKnopf
                              name={leitstelleName}
                              onWahl={() => onLueckenWahl(leitstelle.element!)}
                            />
                          )}
                          <Link
                            to={kommunikationsplanPfad(einsatzId)}
                            style={linkZeilenzielStil(token)}
                          >
                            im Kommunikationsplan erfassen
                          </Link>
                        </>
                      ) : (
                        <>
                          <span>Leitstelle</span>
                          <span style={monoStil('monoGross', 500)}>—</span>
                          <span style={{ color: rollen.gedaempft }}>
                            {stellen.zustand !== 'daten'
                              ? `Kommunikationsplan ${ZUSTAND_GRUND[leitstelle.zustand]}`
                              : `Fernmeldeskizze ${ZUSTAND_GRUND[leitstelle.zustand]}`}
                          </span>
                        </>
                      )}
                    </Stapel>
                  </div>
                </PaneelZeile>
              )}
              {/* LFH-849: solange die eigene Führungsstelle nicht erfasst ist (oder nicht vorliegt),
              steht sie als benannte Lücke da, mit dem Weg zu ihrem Pflegeort. Erfasst ist sie
              die erste Zeile des Plans. */}
              {gegenstelle != null && (
                <PaneelZeile style={{ borderBlockEnd: 'none' }}>
                  <div data-lfh="funkplan-luecke">
                    <Stapel richtung="zeile" umbruch abstand="xs" ausrichten="baseline">
                      <span>{GEGENSTELLE_HINWEIS}</span>
                      <span style={monoStil('monoGross', 500)}>—</span>
                      <span style={{ color: rollen.gedaempft }}>{gegenstelle}</span>
                      {/* In derselben Zeile, mit der Trefffläche der übrigen Lücken-Verweise. */}
                      {quellen.fuehrungsstelle.zustand === 'daten' && (
                        <Link
                          to={einsatzdatenPfad(einsatzId, { paneel: 'fuehrungsstelle' })}
                          style={linkZeilenzielStil(token)}
                        >
                          auf Einsatzdaten erfassen
                        </Link>
                      )}
                    </Stapel>
                  </div>
                </PaneelZeile>
              )}
            </Paneel>

            {fehlend.length > 0 && (
              <Typography.Paragraph data-lfh="funkplan-quellen" style={{ color: rollen.gedaempft }}>
                {fehlend.map((f) => `${f.name}: ${ZUSTAND_GRUND[f.zustand]}`).join(' · ')}
              </Typography.Paragraph>
            )}

            {/* Ohne die Liste des Einsatzes fehlen nur die lokalen Sprechgruppen ohne Zuordnung; die
            zugeordneten stehen an Abschnitt und Einheit. Ladendes kündigt die Tabelle an. */}
            {ansicht === 'tabelle' &&
              (sprechgruppen.zustand === 'fehler' || sprechgruppen.zustand === 'gesperrt') && (
                <Typography.Paragraph
                  data-lfh="sprechgruppen-quelle"
                  style={{ color: rollen.gedaempft }}
                >
                  {`Sprechgruppen des Einsatzes: ${ZUSTAND_GRUND[sprechgruppen.zustand]}`}
                </Typography.Paragraph>
              )}

            {/* ── Werkzeugzeile ── außerhalb des Primitivs, nur hier trägt `.funkplan-no-print`. */}
            <Space className="funkplan-no-print" wrap style={{ marginBlockEnd: token.margin }}>
              {darfUebernehmen && (
                <Button
                  loading={uebernehmen.isPending || quellenLaden}
                  disabled={quellenLaden}
                  onClick={() => uebernehmen.mutate()}
                >
                  In Lagebericht übernehmen
                </Button>
              )}
              {darfInBefehl && (
                <Button
                  loading={inBefehl.isPending || quellenLaden}
                  disabled={quellenLaden}
                  onClick={() => inBefehl.mutate()}
                >
                  In Befehl übernehmen
                </Button>
              )}
            </Space>
            {uebernehmen.error != null && (
              <div className="funkplan-no-print" style={{ marginBlockEnd: token.margin }}>
                <SpeicherFehler
                  fehler={uebernehmen.error}
                  titel="Nicht in den Lagebericht übernommen"
                  fallback="Übernahme fehlgeschlagen"
                />
              </div>
            )}
            {inBefehl.error != null && (
              <div className="funkplan-no-print" style={{ marginBlockEnd: token.margin }}>
                <SpeicherFehler
                  fehler={inBefehl.error}
                  titel="Nicht in den Befehl übernommen"
                  fallback="Übernahme fehlgeschlagen"
                />
              </div>
            )}

            {ansicht === 'skizze' ? (
              <SkizzenBereich
                abschnitte={quellen.abschnitte.zustand}
                netz={netz}
                aktionen={aktionen}
                einsatzbezeichnung={einsatz.bezeichnung}
                uebung={isUebung(einsatz)}
                gewaehlt={gewaehlt}
                onWahl={setGewaehlt}
                druckFormat={druckFormat}
                onDruckFormat={setDruckFormat}
                druckt={druckt}
                befehle={befehle}
                onHalten={onSkizzeHaelt}
                sprechgruppenplan={sprechgruppenplan}
                schreibGrund={zuordnenGrund}
                nurLuecken={planSicht.nurLuecken}
                ausschnitt={ausschnitt?.elemente ?? null}
              />
            ) : (
              <FunkplanBereich
                tabelle={tabelleSicht}
                ladend={
                  quellen.abschnitte.zustand === 'laden' ||
                  quellen.einheiten.zustand === 'laden' ||
                  quellen.sprechgruppen.zustand === 'laden' ||
                  quellen.fuehrungsstelle.zustand === 'laden'
                }
                leerText={
                  tabelle.bloecke.length === 0
                    ? leerTextFuer(quellen)
                    : planSicht.nurLuecken
                      ? 'Keine Lücken'
                      : 'Keine Sprechgruppe im Ausschnitt'
                }
                druckt={druckt}
                bedienung={kanalBedienung}
                kanal={kanal}
                wurzel={tabellenWurzel}
              />
            )}
          </div>
        </EingabeAmOrtBereich>

        {/* Anlage nur auf Papier (Spec „Druck als eigenes Druckstück“): die Funkplan-Tabelle ganz
            offen ab neuer Seite (`druck/druck.css`, `druck-anlage`), außerhalb des Skizzenblatts,
            also im Hochformat der übrigen Druckstücke. */}
        {ansicht === 'skizze' && druckt && (
          <div data-lfh="druck-anlage">
            <Typography.Title level={2}>Anlage: Funkplan</Typography.Title>
            <FunkplanTabelleAnsicht tabelle={anlage} druckt bedienung={null} />
          </div>
        )}
        {/* Montiert nur, solange er offen ist: Auswahl und Ablehnung beginnen je Öffnen leer. Fällt
            der Schreibweg weg, bleibt er stehen und nennt den Grund; öffnen lässt er sich dann nicht. */}
        {zuordnenId != null && (
          <SprechgruppeZuordnenDialog
            einsatzId={einsatzId}
            netz={netz}
            sprechgruppeId={zuordnenId}
            aktionen={aktionen}
            gesperrtGrund={zuordnenGrund}
            onSchliessen={schliesseZuordnen}
          />
        )}
        {/* Dieselbe Regel für Bearbeiten und Entfernen (LLH-2413): montiert nur, solange offen.
            Eine Sprechgruppe, die es nicht mehr gibt, zeigt keinen Dialog. */}
        {bearbeitenId != null && bearbeitenSprechgruppe && (
          <SprechgruppeBearbeitenDialog
            sprechgruppe={bearbeitenSprechgruppe}
            aktionen={aktionen}
            gesperrtGrund={zuordnenGrund}
            onSchliessen={schliesseBearbeiten}
          />
        )}
        {entfernenId != null && (
          <SprechgruppeEntfernenDialog
            einsatzId={einsatzId}
            netz={netz}
            sprechgruppeId={entfernenId}
            angabe={entfernenAngabe}
            aktionen={aktionen}
            gesperrtGrund={zuordnenGrund}
            onSchliessen={schliesseEntfernen}
          />
        )}
      </EinsatzSeite>
    </div>
  );
}
