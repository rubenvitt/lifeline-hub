import { Breadcrumb, Button, Space, Typography } from 'antd';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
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
import { Stapel, useRollen } from '../components/instrument';
import { SeitenFehler, SeitenSkeleton } from '../components/SeitenZustand';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import { istKeyFreigegeben } from '../einsatz/modulRegistry';
import { useSprungSperre } from '../einsatz/useSprungSperre';
import { einsatzRechteGrund } from '../components/nurAnsicht';
import { SeitenAnfang, type SeitenAnfangEinstieg } from '../components/SeitenAnfang';
import EinheitBildenDialog from '../kraefte/EinheitBildenDialog';
import { useVorlagenWeg } from '../kraefte/useAnfangsWege';
import { IconOrganigramm } from '../icons';
import { darfImEinsatzSchreiben } from '../einsatz/schreibrecht';
import { OHNE_VERBINDUNG_NICHT_AENDERBAR, useOhneVerbindung } from '../offline/verbindung';
import {
  einsatzabschnittePfad,
  einsatzdatenPfad,
  befehlDetailPfad,
  lageberichtDetailPfad,
  parseFunkplanAnsicht,
  type FunkplanAnsicht,
} from '../routing/deeplinks';
import { baueFernmeldenetz, type Fernmeldenetz } from '../fernmeldewesen/fernmeldeskizze';
import FernmeldeskizzeBild from '../fernmeldewesen/FernmeldeskizzeBild';
import FunkplanTabelleAnsicht, { LueckenKnopf } from '../fernmeldewesen/FunkplanTabelleAnsicht';
import { EingabeAmOrtBereich, LueckeAmOrt } from '../fernmeldewesen/eingabeAmOrt/EingabeAmOrt';
import { AnlegenDialog } from '../fernmeldewesen/skizze/SkizzenDialoge';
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
import { countLuecken } from '../fernmeldewesen/luecken';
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
 *   sie als erste Zeile, sonst nennt die Wurzel des Plans sie (`PlanWurzel`, LLH-2603).
 * - **Form:** `form="tabelle"` in jeder Breite (Vergleichsfläche, `NUR_TABELLE`). Kein Suchen,
 *   Sortieren oder Filtern, die Ordnung ist der Baum (D3, D4). Bearbeitet wird am Datensatz, jede
 *   Zeile führt über ihre Kennung dorthin (D7).
 * - **Telefon** (Festnetz und Mobil aus den Verbindungen des Datensatzes, LLH-1134) ist
 *   personenbezogen: am Schirm ab `xl`, im Druck immer, im Lagebericht nie (D5, Entscheidung
 *   30.09.2026). Funk steht getrennt davon in Rufname, TMO und DMO.
 * - **Drei Darstellungen** (LFH-625, `openspec/changes/archive/2026-10-01-lfh-625-fernmeldeskizze/design.md` D1, D6;
 *   LFH-848, `openspec/changes/archive/2026-10-04-lfh-848-kommunikationsplan/design.md` D8): „Tabelle“, „Skizze“
 *   (Fernmeldeskizze, `fernmeldewesen/FernmeldeskizzeBild.tsx`) und „Sprechgruppen“ (Kanalbelegung,
 *   `fernmeldewesen/sprechgruppenplan.ts`). Dieselben Quellen, derselbe Kopf (`PlanKopf`), dieselbe Übernahme
 *   (sie schreibt immer die Tabelle); eine Druckwurzel, der Druckkopf nennt die aktive
 *   Darstellung. Die Tabelle klappt, die Sprechgruppen sind flach.
 * - **Taktische Fernmeldeskizze** (LFH-893, `openspec/changes/archive/2026-10-05-lfh-893-taktische-fernmeldeskizze/
 *   design.md`): zwei weitere Quellen mit eigener Weiche — die Stellen des Kommunikationsplans und
 *   die Daten der Skizze (ohne Netz aus dem vorgehaltenen Stand, LLH-2315; ohne ihn „nicht
 *   geladen“). Das Netz
 *   (`baueFernmeldenetz`) entsteht EINMAL und speist Skizze, Kopf und Übernahme. Bearbeitet wird nur mit
 *   Schreibrecht und Verbindung (`useSkizzenAktionen`, sonst schreibgeschützt). Der Druck der
 *   Skizze hängt die Funkplan-Tabelle als Anlage ab neuer Seite an (`data-lfh="druck-anlage"`).
 * - **Lücken tragen ihren Ausweg** (LLH-2432,
 *   `docs/superpowers/specs/2026-12-04-w3usu761-funkplan-luecken-feldsprung-design.md`): seit
 *   LLH-2603 am Ort: jede Lücke steht an ihrer Zeile bzw. ihrem Element und öffnet die Eingabe am
 *   Ort (LLH-2600) oder den Dialog `fernmeldewesen/SprechgruppeZuordnenDialog.tsx`; das Paneel
 *   „Lücken“ ist weg.
 */

/** Die Maske „Externe Stelle anlegen“ legt hier nur die Leitstelle an; die übrigen Arten fehlen. */
const nurExtern = async () => {};

/**
 * Was im Funkplan an der Wurzel steht, weil es keine Zeile hat (LLH-2603 Teil B; das Paneel
 * „Lücken“ ist weg): die eigene Führungsstelle, solange sie fehlt (Hinweis mit Ausweg, zählt
 * nicht), und die Lücke „Leitstelle“. In der Skizze stehen beide am Kasten der Einsatzleitung.
 */
function PlanWurzel({
  einsatzId,
  gegenstelle,
  fuehrungsstelleGeladen,
  leitstelle,
  leitstelleName,
  stellenGeladen,
  onLeitstelleAnlegen,
}: {
  einsatzId: number;
  gegenstelle: string | null;
  fuehrungsstelleGeladen: boolean;
  leitstelle: Fernmeldenetz['luecken']['leitstelle'];
  leitstelleName: string | null;
  stellenGeladen: boolean;
  /** `null` ohne Schreibweg oder Recht: dann bleibt „+ Leitstelle“ fokussierbares Ziel. */
  onLeitstelleAnlegen: (() => void) | null;
}) {
  const { token, rollen } = useRollen();
  const leitstelleZeigen = leitstelle.zustand !== 'daten' || leitstelle.fehlt;
  if (gegenstelle == null && !leitstelleZeigen) return null;
  return (
    <div data-lfh="funkplan-wurzel" style={{ marginBlockEnd: token.marginSM }}>
      <Stapel richtung="zeile" umbruch abstand="md" ausrichten="baseline">
        {gegenstelle != null && (
          <Stapel richtung="zeile" umbruch abstand="xs" ausrichten="baseline">
            <span>{GEGENSTELLE_HINWEIS}</span>
            <span style={{ color: rollen.gedaempft }}>{gegenstelle}</span>
            {fuehrungsstelleGeladen && (
              <Link
                to={einsatzdatenPfad(einsatzId, { paneel: 'fuehrungsstelle' })}
                style={linkZeilenzielStil(token)}
              >
                auf Einsatzdaten erfassen
              </Link>
            )}
          </Stapel>
        )}
        {leitstelleZeigen &&
          (leitstelle.zustand !== 'daten' ? (
            <span style={{ color: rollen.gedaempft }}>
              {`Leitstelle — ${
                stellenGeladen
                  ? `Fernmeldeskizze ${ZUSTAND_GRUND[leitstelle.zustand]}`
                  : `Kommunikationsplan ${ZUSTAND_GRUND[leitstelle.zustand]}`
              }`}
            </span>
          ) : leitstelle.element && leitstelle.element !== 'fs' ? (
            <Stapel richtung="zeile" umbruch abstand="xs" ausrichten="baseline">
              <span>{leitstelleName ?? 'Leitstelle'}</span>
              <LueckeAmOrt
                stelle={leitstelle.element}
                feld="telefon"
                art="leitstelle"
                wort="+ Verbindung"
              />
            </Stapel>
          ) : (
            <LueckenKnopf
              luecke="fs:leitstelle"
              wort="+ Leitstelle"
              onKlick={onLeitstelleAnlegen}
            />
          ))}
      </Stapel>
    </div>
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
  wurzelZeile,
  anfang,
}: {
  tabelle: FunkplanTabelle;
  ladend: boolean;
  leerText: string;
  druckt: boolean;
  bedienung: KanalBedienung | null;
  kanal: ReturnType<typeof useKanalTeilnehmer>;
  /** Wurzel der ‹ ›-Folge im Plankopf (LLH-2603): alle `data-luecke` darunter. */
  wurzel: RefObject<HTMLDivElement | null>;
  /** Was an der Wurzel des Plans steht (`PlanWurzel`), vor den Blöcken. */
  wurzelZeile: ReactNode;
  /** Startfläche des leeren Plans (LLH-2640): steht an Stelle des Leertexts. */
  anfang?: ReactNode;
}) {
  const { rollen } = useRollen();
  if (ladend && tabelle.bloecke.length === 0) return <SeitenSkeleton />;
  if (tabelle.bloecke.length === 0) {
    return (
      <div ref={wurzel}>
        {wurzelZeile}
        {anfang ?? (
          <Typography.Paragraph data-lfh="funkplan-leer" style={{ color: rollen.gedaempft }}>
            {leerText}
          </Typography.Paragraph>
        )}
      </div>
    );
  }
  return (
    <div ref={wurzel}>
      {wurzelZeile}
      <div data-lfh="funkplan" {...kanal.rootProps}>
        <KanalTeilnehmerKontext.Provider value={kanal.kontext}>
          <FunkplanTabelleAnsicht tabelle={tabelle} druckt={druckt} bedienung={bedienung} />
        </KanalTeilnehmerKontext.Provider>
      </div>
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
  // Mit Stellen und Skizze: Kopf und Bild zählen dieselben Träger (Review O2).
  const luecken = useMemo(
    () => funkplanLuecken({ ...quellen, stellen, skizze: skizzenDaten }),
    [quellen, stellen, skizzenDaten],
  );

  // Das Netz EINMAL (LFH-893): Skizze, Kopf und Übernahme lesen dasselbe. Die Rechte je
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
  // Das in der Skizze gewählte Element; ‹ › im Kopf setzt es von außen (LLH-2603).
  const [gewaehlt, setGewaehlt] = useState<string | null>(null);

  // ── Gemeinsamer Kopf der Pläne (LLH-2603) ───────────────────────────────────────────────────
  // „Nur Lücken“ und Ausschnitt stehen in der Adresse; der Zähler zählt im Ausschnitt dieselben
  // Lücken nach `countLuecken`; ‹ › wählt in der Skizze das Element und fokussiert sein Lückenfeld.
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
    // Erst holt die Fläche das Element ins Bild und den Fokus, dann geht er auf das Lückenfeld
    // (LLH-2603 Teil B); fehlt es (Druckform), bleibt er am Element.
    requestAnimationFrame(() => {
      const element = document.querySelector<SVGGElement>(
        `[data-lfh="skizze-element"][data-key="${CSS.escape(z.element)}"]`,
      );
      const feld = element?.querySelector<SVGGElement>(
        `[data-luecke="${CSS.escape(z.schluessel)}"]`,
      );
      (feld ?? element)?.focus();
    });
  }, []);
  const skizzenFolge = useLueckenFolgeListe(skizzenZiele, springeInSkizze);
  // „+ Leitstelle“ an der Wurzel des Funkplans öffnet „Externe Stelle anlegen“ (LLH-2603).
  const [leitstelleAnlegen, setLeitstelleAnlegen] = useState(false);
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

  /*
   * Startfläche des leeren Plans (LLH-2640, Variante A): Der Funkplan füllt sich aus Abschnitten
   * und Einheiten. Beide Wege führen in ihr Modul und tragen dessen Sperre; nur am lebenden Plan
   * mit vollständiger Struktur, nie an einer angesehenen Fassung.
   */
  const [bildenOffen, setBildenOffen] = useState(false);
  const planLeer =
    tabelle.bloecke.length === 0 && strukturVollstaendig(quellen) && !ansehen && !druckt;
  const vorlagenWeg = useVorlagenWeg({
    einsatzId,
    einsatz: einsatzQuery.data,
    aktiv: planLeer,
    inhalt: 'alle',
    onBilden: () => setBildenOffen(true),
    ohneVorlage: true,
  });
  const sprungGesperrt = useSprungSperre(einsatzId);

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
  const anfangsWege: SeitenAnfangEinstieg[] = [
    ...(sprungGesperrt('einsatzabschnitte')
      ? []
      : [
          {
            label: 'Ersten Abschnitt anlegen',
            icon: IconOrganigramm,
            pfad: einsatzabschnittePfad(einsatzId, { neu: true }),
            gesperrt: darfImEinsatzSchreiben(einsatz, 'einsatzabschnitte')
              ? null
              : einsatzRechteGrund(einsatz, 'einsatzabschnitte'),
          },
        ]),
    ...vorlagenWeg.einstiege,
  ];
  const [ersterWeg, ...weitereWege] = anfangsWege;
  const anfang = planLeer && ersterWeg != null && (
    <SeitenAnfang
      titel="Weder Abschnitte noch Einheiten im Einsatz"
      einstiege={[ersterWeg, ...weitereWege]}
    />
  );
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

  const bearbeitenSprechgruppe =
    bearbeitenId == null
      ? null
      : (netz.sprechgruppen.find((g) => g.id === bearbeitenId && g.einsatz_lokal) ?? null);
  const entfernenAngabe: TeilnehmerAngabe = sprechgruppenplan.find((z) => z.id === entfernenId)
    ?.teilnehmer ?? { art: 'unbekannt', fehlend: [] };

  // Lücke „Leitstelle“ (LFH-848, LFH-893): dieselbe Regel wie im Kommunikationsplan; im Funkplan
  // an der Wurzel (`PlanWurzel`), in der Skizze am Element.
  const leitstelle = netz.luecken.leitstelle;
  const leitstelleName =
    leitstelle.element != null
      ? (netz.stellen.find((st) => st.key === leitstelle.element)?.bezeichnung ?? null)
      : null;
  const darfLeitstelleAnlegen = aktionen != null && rechte?.fernmeldewesen === true && !druckt;

  return (
    // Druckwurzel (LFH-22): Mechanik in `druck/druck.css`, Eigenheiten in `funkplanPrint.css`.
    <div className="funkplan-print-root" data-lfh="druckwurzel">
      <EinsatzSeite
        titel={modulName('fernmeldewesen')}
        meta={umfang || undefined}
        dataUpdatedAt={datenstand}
        weitere={{
          name: 'Weitere Aktionen zum Fernmeldewesen',
          eintraege: [...fassung.nebenwege, ...druckWege],
        }}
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
                anfang={anfang || undefined}
                wurzelZeile={
                  <PlanWurzel
                    einsatzId={einsatzId}
                    gegenstelle={gegenstelle}
                    fuehrungsstelleGeladen={quellen.fuehrungsstelle.zustand === 'daten'}
                    leitstelle={leitstelle}
                    leitstelleName={leitstelleName}
                    stellenGeladen={stellen.zustand === 'daten'}
                    onLeitstelleAnlegen={
                      darfLeitstelleAnlegen ? () => setLeitstelleAnlegen(true) : null
                    }
                  />
                }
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
        {vorlagenWeg.bildbar && (
          <EinheitBildenDialog
            einsatzId={einsatzId}
            einsatz={einsatz}
            offen={bildenOffen}
            onSchliessen={() => setBildenOffen(false)}
          />
        )}
        {/* „+ Leitstelle“ an der Wurzel des Funkplans (LLH-2603): dieselbe Maske wie in der Skizze. */}
        {leitstelleAnlegen && aktionen && (
          <AnlegenDialog
            art="extern"
            onExtern={(art, bezeichnung) => aktionen.legeExterneStelleAn(art, bezeichnung)}
            onKomponente={nurExtern}
            onBereich={nurExtern}
            onSprechgruppe={nurExtern}
            onSchliessen={() => setLeitstelleAnlegen(false)}
          />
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
