import { StaerkeSchreibweise } from '../../anzeige/KuerzelErklaerung';
import { Button, Space } from 'antd';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  useId,
  useMemo,
  useState,
  type CSSProperties,
  type Dispatch,
  type SetStateAction,
} from 'react';
import { Link, useNavigate } from 'react-router';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { ladeFuehrungsstelle, ladeModulFreigaben } from '../../api/einsaetze';
import { abrufZustand } from '../../api/abrufZustand';
import { legeLageberichtAn } from '../../api/lageberichte';
import { einsatzKeys } from '../../api/queryKeys';
import Druckkopf from '../../components/druck/Druckkopf';
import { MenueAusloeser } from '../../components/MenueAusloeser';
import { einsatzRechteGrund, MODUL_EINHEITEN_GESPERRT } from '../../components/nurAnsicht';
import type { SeitenStandVeraltetProps } from '../../components/SeitenZustand';
import { SpeicherFehler } from '../../components/SpeicherHinweis';
import { SprungKnopf } from '../../components/Sprung';
import { istKeyFreigegeben, istSprungGesperrt } from '../../einsatz/modulRegistry';
import { darfImEinsatzSchreiben } from '../../einsatz/schreibrecht';
import type { Einheit, EinsatzAnzeige, Einsatzabschnitt } from '../../api/types';
import { STAERKE_AUSGESCHRIEBEN, staerkeText } from '../../anzeige/staerke';
import {
  monoStil,
  Stapel,
  Status,
  Textstufe,
  useRollen,
  schriftStil,
} from '../../components/instrument';
import { abschnittLagezustand } from '../../theme/statusFarben';
import { useViewport } from '../../components/useViewport';
import HaengenderBaum, {
  baumZielStil,
  klappbareSchluessel,
} from '../../components/organigramm/HaengenderBaum';
import {
  einheitDetailPfad,
  einsatzabschnittePfad,
  lageberichtDetailPfad,
} from '../../routing/deeplinks';
import { ZUSTAND_GRUND } from '../../api/abrufZustand';
import {
  einsatzleiterDarstellung,
  type EinsatzleiterDarstellung,
} from '../../einsatz/einsatzleiter';
import type { Quelle } from '../../api/abrufZustand';
import {
  fuehrungsfunktionZeilen,
  mitgliederAbfrage,
  type FunktionZeile,
} from '../../fuehrung/besetzungAusMitgliedern';
import type { RenderTheme } from '@einsatzzeichen/core';
import EinsatzZeichen from '../../zeichen/EinsatzZeichen';
import { useZeichenTheme } from '../../zeichen/useZeichenTheme';
import { fachobjektZeichen } from '../../zeichen/fachobjektZeichen';
import {
  abschnitteOhneLeitung,
  einheitenOhneFuehrer,
  buildFuehrungsorganisation,
  countOhneLeitung,
  ohneLeitungTeile,
  renderFuehrungsorganisationMarkdown,
  wurzelFuehrungsstelle,
  type Fuehrungsorganisation,
  type OrgKnoten,
  type WurzelFuehrungsstelle,
} from './fuehrungsorganisation';
import { zeitKurz, zeitpunkt } from '../../anzeige/zeitDarstellung';
import './organigrammPrint.css';
import { datenstandAufServeruhr } from '../../offline/serveruhr';

/**
 * Organigramm der Führungsorganisation (FwDV 100, LFH-626) — die zweite Ansicht der Seite
 * Einsatzabschnitte. Liest, druckt und übernimmt; bearbeitet wird am Datensatz (Namen sind
 * Deeplinks). Herleitung: `openspec/changes/archive/2026-10-01-lfh-626-fuehrungsorganisation-skizze/design.md`.
 *
 * - **Hängendes Layout ohne Bibliothek** (D3): das Gerüst `components/organigramm/HaengenderBaum`
 *   (Spalten der ersten Ebene, senkrechte Zweige, Klappziele, Druckregeln), geteilt mit der
 *   Fernmeldeskizze des S6 (LFH-625 D4).
 * - **Einsatzleitung ohne erfundene Leitung** (D5, LFH-1199): die Wurzel zeigt den Einsatzleiter,
 *   der an der eigenen Führungsstelle erfasst ist (`einsatz/einsatzleiter.ts`), sonst die benannte
 *   Lücke — nie die App-Rolle. Darüber stehen Bezeichnung und Rufname der Führungsstelle
 *   (`openspec/changes/archive/2026-10-11-lfh-1181-fuehrungsstelle-ort/design.md`, D6). Die
 *   Kasten „Sachgebiete“ steht daneben, sobald ein Mitglied ein Sachgebiet S1–S7 führt (i6k6mzed,
 *   D7; LLH-2287), ohne Modulfreigabe; ein Sachgebiet ohne Mitglied fehlt, ohne Mitglieder der
 *   Kasten.
 * - **Keine Zahl an der Wurzel** (D4): die Einsatzstärke hat ihre Heimat im Meldebild (LFH-550).
 * - **Lagezustand am Knoten, Lücken einmal oben** (LLH-1742, Herleitung
 *   `openspec/changes/archive/2026-11-16-zo7em8le-organigramm-lagezustand/design.md`): der
 *   Abschnitt trägt seinen Lagezustand in der Form der Gliederung; „Leitung nicht besetzt“ steht am
 *   Knoten leise, laut ist nur die Sammelzeile über dem Organigramm.
 */

const ZEICHEN_PX = 22;

interface BildProps {
  einsatzId: number;
  org: Fuehrungsorganisation;
  /** Aus der Führungsstelle (LFH-1199); der Aufrufer lädt sie. */
  einsatzleiter: EinsatzleiterDarstellung;
  /** Die geführten Sachgebiete aus den Mitgliedern; leer = kein Kasten „Sachgebiete“. */
  sachgebiete: readonly FunktionZeile[];
  fuehrungsstelle?: WurzelFuehrungsstelle | null;
  /** Führungsstelle oder Mitglieder laden noch: die Schleuse hält den Kopf nicht (LLH-1166). */
  kopfLaedt?: boolean;
  /** Die Aktualisierung der Abschnitte ist gescheitert (LLH-1927): Hinweis in der Standzeile. */
  veraltet?: SeitenStandVeraltetProps;
  zugeklappt: ReadonlySet<string>;
  onUmschalten: (key: string) => void;
}

/**
 * Einsatzleitung, daneben (unter `md` darunter) der Kasten „Sachgebiete“. Eigene Komponente: die Schleuse des
 * Gerüsts (LFH-867) hält das Element mit seinem Inhalt, die Anordnung folgt der Breite trotzdem —
 * `useViewport` rendert das gehaltene Element bei einem Wechsel neu.
 */
function OrganigrammKopf({
  einsatzleiter,
  sachgebiete,
  fuehrungsstelle,
}: {
  einsatzleiter: EinsatzleiterDarstellung;
  sachgebiete: readonly FunktionZeile[];
  fuehrungsstelle: WurzelFuehrungsstelle | null;
}) {
  const { token, rollen } = useRollen();
  const { konventionen } = useAnzeigeKonventionen();
  const { abBreite } = useViewport();
  const breit = abBreite('md');
  const linie = `1px solid ${rollen.linieStark}`;
  const kasten: CSSProperties = {
    border: linie,
    background: rollen.paneel,
    padding: `${token.paddingXS}px ${token.paddingSM}px`,
    minWidth: 0,
  };

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: breit ? 'row' : 'column',
        alignItems: breit ? 'center' : 'stretch',
        justifyContent: 'center',
      }}
    >
      <div
        role="group"
        aria-label="Einsatzleitung"
        data-lfh="org-einsatzleitung"
        style={{ ...kasten, borderWidth: 2 }}
      >
        <div style={{ fontWeight: 600 }}>Einsatzleitung</div>
        {fuehrungsstelle?.bezeichnung && <div>{fuehrungsstelle.bezeichnung}</div>}
        {fuehrungsstelle?.rufname && (
          <div data-schrift="kennung" style={monoStil(token.fontSize)}>
            {fuehrungsstelle.rufname}
          </div>
        )}
        {/* Der Einsatzleiter der Führungsstelle (LFH-1199), sonst die benannte Lücke: keine
            erfundene Leitung aus App-Rolle oder Stab. */}
        {einsatzleiter.art === 'erfasst' ? (
          <>
            <div style={{ overflowWrap: 'anywhere' }}>{einsatzleiter.name}</div>
            <div style={{ ...schriftStil('textKlein'), fontWeight: 500, color: rollen.gedaempft }}>
              {einsatzleiter.nichtMehrDisponiert && <span>nicht mehr disponiert · </span>}
              <span>
                seit{' '}
                <span style={monoStil('monoKlein', 500)}>
                  {zeitKurz(einsatzleiter.seit, konventionen)}
                </span>
              </span>
            </div>
          </>
        ) : (
          <div style={{ color: rollen.gedaempft }}>
            {einsatzleiter.art === 'zustand'
              ? `Leitung: ${einsatzleiter.grund}`
              : 'Leitung nicht erfasst'}
          </div>
        )}
      </div>
      {sachgebiete.length > 0 && (
        <>
          {/* Seitenlinie: die Sachgebiete sind beigeordnet, nicht unterstellt (FwDV 100). */}
          <span
            aria-hidden
            style={
              breit
                ? { flex: `0 0 ${token.marginLG}px`, borderBlockStart: linie }
                : {
                    alignSelf: 'center',
                    blockSize: token.marginSM,
                    borderInlineStart: linie,
                  }
            }
          />
          <SachgebieteKasten zeilen={sachgebiete} stil={kasten} />
        </>
      )}
    </div>
  );
}

/** Reine Darstellung — der Klappzustand und der Kasten „Sachgebiete“ kommen von außen. */
export function OrganigrammBild({
  einsatzId,
  org,
  einsatzleiter,
  sachgebiete,
  fuehrungsstelle = null,
  kopfLaedt = false,
  veraltet,
  zugeklappt,
  onUmschalten,
}: BildProps) {
  const { token } = useRollen();
  // Einmal für den Baum, nicht je Knoten: `useDruckModus` hängt je Aufruf eigene Druck-Hörer an.
  const zeichenTheme = useZeichenTheme();

  return (
    <HaengenderBaum<OrgKnoten>
      bezeichnung="Organigramm"
      lfh="organigramm"
      kopf={
        <OrganigrammKopf
          einsatzleiter={einsatzleiter}
          sachgebiete={sachgebiete}
          fuehrungsstelle={fuehrungsstelle}
        />
      }
      kopfLaedt={kopfLaedt}
      veraltet={veraltet}
      wurzeln={org.wurzeln}
      zugeklappt={zugeklappt}
      onUmschalten={onUmschalten}
      knotenName={(k) => (k.art === 'sammel' ? 'Ohne Abschnitt' : k.name)}
      gruppe={(k) => (k.art === 'sammel' ? 'Ohne Abschnitt' : null)}
      inhalt={(k) =>
        k.art === 'sammel' ? (
          <div style={{ fontWeight: 600, paddingBlock: token.paddingXXS }}>Ohne Abschnitt</div>
        ) : (
          <KnotenInhalt knoten={k} einsatzId={einsatzId} zeichenTheme={zeichenTheme} />
        )
      }
    />
  );
}

/** Höhe der Sammelzeile = die eines `Status`: mit und ohne Lücke gleich hoch. */
const OHNE_LEITUNG_PX = 22;

/**
 * Die Sammelzeile der fehlenden Leitung (LLH-1742): je Teil ein Chip, wie „ohne Leiter“ in der
 * Gliederung; ohne Lücke leise der `ruhe`-Text. Sie steht immer da und immer gleich hoch, außerhalb
 * der Schleuse: so folgt sie live, und ihr Wechsel schiebt den Baum unter dem Zeiger nie (Review
 * LLH-1742, Spec „Organigramm hält seine Knoten“).
 *
 * Vorne steht leise, warum Einheiten fehlen („Einheiten: lädt“; Spec `fuehrungsorganisation`,
 * „Einheiten gesperrt“). Als eigene Zeile darüber verschob ihr Verschwinden den Baum (LLH-1927).
 */
function OhneLeitungZeile({
  einheitenGrund,
  teile,
  ruhe,
}: {
  einheitenGrund: string | null;
  teile: readonly string[];
  ruhe: string | null;
}) {
  const { token } = useRollen();
  return (
    <div
      data-lfh="org-ohne-leitung"
      style={{
        display: 'flex',
        flexWrap: 'nowrap',
        alignItems: 'center',
        gap: token.marginXS,
        height: OHNE_LEITUNG_PX,
        overflow: 'hidden',
        marginBlockEnd: token.marginSM,
      }}
    >
      {einheitenGrund != null && (
        <span style={{ flex: '0 0 auto', whiteSpace: 'nowrap' }}>
          <Textstufe stufe="textKlein" ton="gedaempft">
            {`Einheiten: ${einheitenGrund}`}
          </Textstufe>
        </span>
      )}
      {teile.length > 0
        ? teile.map((teil) => (
            <Status groesse="klein" key={teil} ton="achtung" wort={teil} title={teil} />
          ))
        : ruhe && (
            <Textstufe stufe="textKlein" ton="gedaempft">
              {ruhe}
            </Textstufe>
          )}
    </div>
  );
}

/**
 * Ausweg eines Teils der Sammelzeile (`frontend/AGENTS.md`, „Ein Hinweis trägt seinen Ausweg“):
 * ein Klick führt an die Stelle, an der die fehlende Leitung eingetragen wird. Bei einem Eintrag
 * direkt, bei mehreren über ein Menü mit ihren Namen. Steht in der Werkzeugzeile, weil die
 * Sammelzeile gedruckt wird und ihre Höhe hält (LLH-1742): ein Bedienziel passte dort weder in die
 * Zeile noch aufs Papier. Darf die Person nicht, gesperrt mit Kurzgrund (M16).
 *
 * - „Abschnittsleiter eintragen“ (LLH-2431): in das offene Feld der Gliederung
 *   (`?abschnitt=<id>&leiter=1`).
 * - „Einheitsführer eintragen“ (LLH-2467): auf das Feld „Einheitsführer“ der Einheit, mit der
 *   Feldmarke `?feld=fuehrer` (ADR-0162: hervorgehoben, öffnet nichts).
 */
function LeitungEintragen({
  label,
  sache,
  luecke,
  eintraege,
  ziel,
  gesperrt,
}: {
  /** Das Verb des Knopfs, etwa „Abschnittsleiter eintragen“. */
  label: string;
  /** Die Sache im Einzelfall und in der Mehrzahl, für die zugänglichen Namen. */
  sache: { eins: string; mehrere: string };
  /** Die Lücke wie in der Sammelzeile, etwa „ohne Leitung“. */
  luecke: string;
  eintraege: readonly { id: number; name: string }[];
  ziel: (id: number) => string;
  /** Kurzgrund, warum die Person nicht eintragen darf; `null`, wenn sie darf. */
  gesperrt: string | null;
}) {
  const { token, rollen } = useRollen();
  const navigate = useNavigate();
  const grundId = useId();
  if (eintraege.length === 0) return null;
  if (gesperrt != null) {
    return (
      <span
        style={{
          display: 'inline-flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: token.marginXS,
        }}
      >
        <Button disabled aria-describedby={grundId}>
          {label}
        </Button>
        <span id={grundId} style={{ ...schriftStil('textKlein'), color: rollen.gedaempft }}>
          {gesperrt}
        </span>
      </span>
    );
  }
  if (eintraege.length === 1) {
    return (
      <SprungKnopf
        to={ziel(eintraege[0].id)}
        zugaenglicherName={`${label} für ${sache.eins} ${eintraege[0].name}`}
      >
        {label}
      </SprungKnopf>
    );
  }
  return (
    <MenueAusloeser
      label={label}
      zugaenglicherName={`${label}: ${eintraege.length} ${sache.mehrere} ${luecke}`}
      eintraege={eintraege.map((e) => ({ key: String(e.id), label: e.name }))}
      onWahl={(key) => void navigate(ziel(Number(key)))}
    />
  );
}

/** Kasten „Sachgebiete“: je geführtem Sachgebiet in S-Folge das Kürzel und die Namen der Mitglieder. */
function SachgebieteKasten({
  zeilen,
  stil,
}: {
  zeilen: readonly FunktionZeile[];
  stil: CSSProperties;
}) {
  return (
    <div role="group" aria-label="Sachgebiete" data-lfh="org-sachgebiete" style={stil}>
      <div style={{ fontWeight: 600 }}>Sachgebiete</div>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {zeilen.map((z) => (
          <Stapel als="li" key={z.kuerzel} richtung="zeile" abstand="xs">
            <span style={monoStil('monoKlein', 500)}>{z.kuerzel}</span>
            <span style={{ overflowWrap: 'anywhere' }}>{z.namen}</span>
          </Stapel>
        ))}
      </ul>
    </div>
  );
}

function KnotenInhalt({
  knoten,
  einsatzId,
  zeichenTheme,
}: {
  knoten: Exclude<OrgKnoten, { art: 'sammel' }>;
  einsatzId: number;
  zeichenTheme: RenderTheme | undefined;
}) {
  const { token, rollen } = useRollen();
  const ziel =
    knoten.art === 'abschnitt'
      ? einsatzabschnittePfad(einsatzId, { abschnitt: knoten.id })
      : einheitDetailPfad(einsatzId, knoten.id);
  const meta: CSSProperties = { ...monoStil('monoKlein'), overflowWrap: 'anywhere' };
  // Dieselbe Prüfung wie in `EinsatzZeichen` (rendert dort `null`): hier entscheidet sie, ob der
  // Platz überhaupt entsteht.
  const darstellbar = fachobjektZeichen(knoten.tz) != null;
  return (
    <>
      {/* Zierde: die Bezeichnung daneben trägt die Bedeutung. Ist kein Zeichen darstellbar,
          entfällt der Platz ganz (Spec „Taktische Zeichen als Zierde“). */}
      {darstellbar && (
        <span
          aria-hidden="true"
          data-lfh="org-zeichen"
          style={{
            display: 'inline-flex',
            flex: `0 0 ${ZEICHEN_PX}px`,
            inlineSize: ZEICHEN_PX,
            blockSize: ZEICHEN_PX,
            marginBlockStart: token.paddingXXS,
          }}
        >
          {/* Nachts selbst hell (Render-Theme `dark`, LLH-1409): Zeichen ohne Organisation
              trügen sonst nur einen schwarzen Umriss auf dunklem Grund. */}
          <EinsatzZeichen tz={knoten.tz} size={ZEICHEN_PX} theme={zeichenTheme} />
        </span>
      )}
      <div style={{ minWidth: 0, flex: 1 }}>
        {/* Name und Lagezustand in einer Zeile: wo das Auge den Knoten zuerst trifft (LLH-1742). */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            columnGap: token.marginXS,
          }}
        >
          <Link
            to={ziel}
            style={{
              ...baumZielStil(token),
              color: rollen.bedienText,
              fontWeight: knoten.art === 'abschnitt' ? 600 : 400,
              overflowWrap: 'anywhere',
            }}
          >
            {knoten.name}
          </Link>
          {/* Dieselbe Form wie Gliederungsbaum und Überblick; nicht beurteilt = kein Etikett. */}
          {knoten.art === 'abschnitt' && knoten.lagezustand && (
            <span data-lfh="org-lagezustand" style={{ display: 'inline-flex' }}>
              <Status darstellung={abschnittLagezustand[knoten.lagezustand]} />
            </span>
          )}
        </div>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            columnGap: token.marginXS,
            color: rollen.gedaempft,
          }}
        >
          {/* Der Rufname in Mono, das Wort für seine Lücke in der Textschrift. */}
          {knoten.rufname != null ? (
            <span style={meta} data-schrift="kennung">
              {knoten.rufname}
            </span>
          ) : (
            <span style={schriftStil('textKlein')}>kein Rufname</span>
          )}
          {/* Fehlt sie, steht das Wort leise da; die Warnung trägt die Sammelzeile (LLH-1742). */}
          <span style={{ overflowWrap: 'anywhere' }}>
            {knoten.leitung ?? 'Leitung nicht besetzt'}
          </span>
          <span
            style={{ ...meta, color: rollen.text }}
            title={knoten.staerke ? STAERKE_AUSGESCHRIEBEN : undefined}
          >
            {staerkeText(knoten.staerke)}
          </span>
          {knoten.art === 'einheit' && knoten.abgestelltAus && (
            <span style={{ overflowWrap: 'anywhere' }}>aus {knoten.abgestelltAus}</span>
          )}
        </div>
      </div>
    </>
  );
}

interface Props {
  einsatz: EinsatzAnzeige;
  abschnitte: readonly Einsatzabschnitt[];
  einheiten: Quelle<Einheit>;
  /** Ältester Stand der Quellen (`gemeinsamerDatenstand`) für den Druckkopf; ms seit Epoche. */
  datenstand?: number;
  /**
   * Klappzustand von außen (LLH-1836): die Seite druckt aus ihrem Kopf und klappt dafür vorher alles
   * auf. Ohne diese Angabe hält das Organigramm den Zustand selbst.
   */
  zugeklappt?: ReadonlySet<string>;
  onZugeklappt?: Dispatch<SetStateAction<ReadonlySet<string>>>;
  /**
   * Die Aktualisierung der Abschnitte ist gescheitert, gezeigt wird der Stand aus dem
   * Zwischenspeicher (LLH-1927): der Hinweis steht in der Standzeile des Organigramms.
   */
  veraltet?: SeitenStandVeraltetProps;
}

/**
 * Das Organigramm mit Klappzustand, Kasten „Sachgebiete“ und Werkzeugzeile. Gemerkt werden die
 * ZUGEklappten Schlüssel: es startet offen, und was live hinzukommt, steht offen da (Muster
 * `FunkplanPage`).
 */
export default function Organigramm({
  einsatz,
  abschnitte,
  einheiten,
  datenstand,
  zugeklappt: zugeklapptVonAussen,
  onZugeklappt,
  veraltet,
}: Props) {
  const { token } = useRollen();
  const navigate = useNavigate();
  const { konventionen, konventionenOhneGeraet: gespeichert } = useAnzeigeKonventionen();
  const org = useMemo(
    () =>
      buildFuehrungsorganisation(
        abschnitte,
        einheiten.zustand === 'daten' ? einheiten.daten : null,
      ),
    [abschnitte, einheiten],
  );
  const [eigenZugeklappt, setEigenZugeklappt] = useState<ReadonlySet<string>>(new Set());
  const zugeklappt = zugeklapptVonAussen ?? eigenZugeklappt;
  const setZugeklappt = onZugeklappt ?? setEigenZugeklappt;
  const klappbar = useMemo(() => klappbareSchluessel(org.wurzeln), [org]);
  // Aus dem Live-Stand; die Zeile steht außerhalb der Schleuse und hält ihre Höhe (Review LLH-1742).
  const ohneLeitung = useMemo(() => {
    const zahl = countOhneLeitung(org);
    const teile = ohneLeitungTeile(zahl);
    // Ohne Knoten gibt es nichts zu besetzen; ohne Einheiten ist „überall“ nicht belegt.
    const ruhe =
      teile.length > 0 || org.wurzeln.length === 0
        ? null
        : zahl.einheiten == null
          ? 'Alle Abschnitte mit Leitung'
          : 'Leitung überall besetzt';
    return {
      teile,
      ruhe,
      abschnitte: abschnitteOhneLeitung(org),
      einheiten: einheitenOhneFuehrer(org),
    };
  }, [org]);

  // Die Führungsstelle liest jeder mit dem Einsatz, ohne Modul (LFH-849); sie trägt den
  // Einsatzleiter (LFH-1199) und Bezeichnung und Rufname der Wurzel (LFH-1181). Gescheitert
  // oder nicht erfasst bleibt die Wurzel ohne diese Zeilen.
  const fuehrungsstelleQuery = useQuery({
    queryKey: einsatzKeys.fuehrungsstelle(einsatz.id),
    queryFn: () => ladeFuehrungsstelle(einsatz.id),
  });
  const einsatzleiter = einsatzleiterDarstellung({
    zustand: abrufZustand(fuehrungsstelleQuery),
    daten: fuehrungsstelleQuery.data ?? null,
  });
  const fuehrungsstelle = wurzelFuehrungsstelle(fuehrungsstelleQuery.data);

  // Die Mitglieder liest jedes Mitglied ohne Modul (i6k6mzed, D7); aus ihren Führungsfunktionen
  // entsteht der Kasten „Sachgebiete“. Solange nichts da ist oder der Abruf scheitert, steht keiner da.
  const mitgliederQuery = useQuery(mitgliederAbfrage(einsatz.id));
  // S1–S7 ohne EL: die Einsatzleitung steht schon in der Wurzel (LLH-2287).
  const sachgebiete = useMemo(
    () => fuehrungsfunktionZeilen(mitgliederQuery.data).filter((z) => z.funktion !== 'el'),
    [mitgliederQuery.data],
  );
  // Die Quellen des Kopfs: Führungsstelle und Mitglieder (LLH-1166).
  const kopfLaedt = fuehrungsstelleQuery.isPending || mitgliederQuery.isPending;

  // Die Übernahme legt einen Lagebericht an, also braucht es Schreibrecht UND das freigegebene
  // Modul Lageberichte.
  const freigabenQuery = useQuery({
    queryKey: einsatzKeys.modulFreigaben(einsatz.id),
    queryFn: () => ladeModulFreigaben(einsatz.id),
  });
  // Grund, warum die Person keine Leitung eintragen darf (M16); `null`, wenn sie darf. Der
  // Abschnittsleiter steht am Abschnitt, der Einheitsführer an der Einheit (LLH-2282).
  const abschnittGrund = darfImEinsatzSchreiben(einsatz, 'einsatzabschnitte')
    ? null
    : einsatzRechteGrund(einsatz, 'einsatzabschnitte');
  const einheitGrund = darfImEinsatzSchreiben(einsatz, 'einheiten')
    ? null
    : einsatzRechteGrund(einsatz, 'einheiten');
  const darfUebernehmen =
    darfImEinsatzSchreiben(einsatz, 'lageberichte') &&
    istKeyFreigegeben('lageberichte', freigabenQuery.data);
  // Solange eine Quelle lädt, stünde „lädt“ im unveränderlichen Bericht.
  const quellenLaden =
    einheiten.zustand === 'laden' || fuehrungsstelleQuery.isPending || mitgliederQuery.isPending;

  const uebernehmen = useMutation({
    mutationFn: async () => {
      // Der Stand der Daten, nicht des Klicks: eine Liste aus dem Zwischenspeicher trägt ihr
      // Alter in den unveränderlichen Bericht (Review LFH-626). Ohne die Wahl am Gerät (LLH-2435).
      const stand = zeitpunkt(datenstandAufServeruhr(datenstand), gespeichert);
      // EIN Aufruf mit Startinhalt (Spec `dokument-uebernahme`): der Bericht entsteht mit Text
      // oder gar nicht.
      const lb = await legeLageberichtAn(einsatz.id, {
        vorlage: 'freitext',
        titel: `Führungsorganisation ${stand}`,
        abschnitte: [
          {
            schluessel: 'text',
            text: renderFuehrungsorganisationMarkdown(org, {
              stand,
              fuehrungsfunktionen: mitgliederQuery.data
                ? fuehrungsfunktionZeilen(mitgliederQuery.data)
                : 'fehler',
              einheitenZustand: einheiten.zustand,
              fuehrungsstelle,
              einsatzleiter,
              dtg: (utc) => zeitpunkt(utc, gespeichert),
            }),
          },
        ],
      });
      return lb.id;
    },
    onSuccess: (lbId) => navigate(lageberichtDetailPfad(einsatz.id, lbId)),
  });

  const umschalten = (key: string) =>
    setZugeklappt((alt) => {
      const neu = new Set(alt);
      if (neu.has(key)) neu.delete(key);
      else neu.add(key);
      return neu;
    });

  return (
    // Druckwurzel (LFH-22): Mechanik in `druck/druck.css`, Eigenheiten in `organigrammPrint.css`.
    // Nur diese Ansicht trägt eine; die Gliederung hat keine — eine Wurzel je Seite.
    <div className="organigramm-print-root" data-lfh="druckwurzel">
      <Druckkopf
        dokumentart="Führungsorganisation"
        einsatz={einsatz}
        sichtbarkeit="druck"
        zeilen={[
          {
            etikett: 'Stand',
            wert: zeitpunkt(datenstandAufServeruhr(datenstand), konventionen),
          },
        ]}
      />
      <Space
        wrap
        className="organigramm-no-print"
        style={{ marginBlockEnd: token.margin }}
        data-lfh="org-werkzeuge"
      >
        <Button disabled={klappbar.length === 0} onClick={() => setZugeklappt(new Set())}>
          Alle aufklappen
        </Button>
        <Button disabled={klappbar.length === 0} onClick={() => setZugeklappt(new Set(klappbar))}>
          Alle zuklappen
        </Button>
        {darfUebernehmen && (
          <Button
            loading={uebernehmen.isPending || quellenLaden}
            disabled={quellenLaden}
            onClick={() => uebernehmen.mutate()}
          >
            In Lagebericht übernehmen
          </Button>
        )}
        <LeitungEintragen
          label="Abschnittsleiter eintragen"
          sache={{ eins: 'Abschnitt', mehrere: 'Abschnitte' }}
          luecke="ohne Leitung"
          eintraege={ohneLeitung.abschnitte}
          ziel={(id) => einsatzabschnittePfad(einsatz.id, { abschnitt: id, leiter: true })}
          gesperrt={abschnittGrund}
        />
        <LeitungEintragen
          label="Einheitsführer eintragen"
          sache={{ eins: 'Einheit', mehrere: 'Einheiten' }}
          luecke="ohne Führer"
          eintraege={ohneLeitung.einheiten}
          ziel={(id) => einheitDetailPfad(einsatz.id, id, { feld: 'fuehrer' })}
          gesperrt={
            einheitGrund ??
            (istSprungGesperrt('einheiten', freigabenQuery.data) ? MODUL_EINHEITEN_GESPERRT : null)
          }
        />
        {/* Gedruckt wird aus dem Seitenkopf (LLH-1836, `EinsatzabschnittePage`). */}
      </Space>
      {/* Die Schreibweise der Stärke einmal über den Knoten, auch im Druck (LLH-1750, Spec
          `lage-verdichtung`, „Die Stärke nennt ihre Schreibweise“). */}
      <div
        data-lfh="org-legende"
        title={STAERKE_AUSGESCHRIEBEN}
        style={{ marginBlockEnd: token.marginXS }}
      >
        <Textstufe stufe="meta" ton="gedaempft">
          Stärke <StaerkeSchreibweise />
        </Textstufe>
      </div>
      {uebernehmen.error != null && (
        <div className="organigramm-no-print" style={{ marginBlockEnd: token.margin }}>
          <SpeicherFehler
            fehler={uebernehmen.error}
            titel="Nicht in den Lagebericht übernommen"
            fallback="Übernahme fehlgeschlagen"
          />
        </div>
      )}
      {/* Gedruckt wie am Bildschirm. */}
      <OhneLeitungZeile
        einheitenGrund={einheiten.zustand === 'daten' ? null : ZUSTAND_GRUND[einheiten.zustand]}
        teile={ohneLeitung.teile}
        ruhe={ohneLeitung.ruhe}
      />
      <OrganigrammBild
        einsatzId={einsatz.id}
        org={org}
        einsatzleiter={einsatzleiter}
        sachgebiete={sachgebiete}
        fuehrungsstelle={fuehrungsstelle}
        kopfLaedt={kopfLaedt}
        veraltet={veraltet}
        zugeklappt={zugeklappt}
        onUmschalten={umschalten}
      />
    </div>
  );
}
