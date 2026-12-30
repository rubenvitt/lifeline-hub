import { useTrenner } from '../components/instrument/kette';
import { Alert, App, Breadcrumb, Button, Form, Modal, Space, Typography, theme } from 'antd';
import { Select } from '../components/Select';
import { BemerkungZelle } from '../components/BemerkungZelle';
import { useBemerkungMitAltwert } from '../components/useBemerkungMitAltwert';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { isNichtGeladen } from '../api/abrufZustand';
import { ladeEinsatz, ladeModulFreigaben } from '../api/einsaetze';
import {
  darfImEinsatzSchreiben,
  darfVerwaltung,
  isEinsatzGesperrt,
  istSpiegel,
} from '../einsatz/schreibrecht';
import { useAuth } from '../auth/AuthContext';
import { fahrzeugDetailPfad } from '../stammdaten/stammdatenDetail';
import { useAdressWertNachRueckfrage } from '../routing/useAdressWert';
import { deeplinkStand, useQueryParamSelektion } from '../routing/useQueryParamSelektion';
import { DeeplinkHinweis } from '../components/DeeplinkHinweis';
import { listeFahrzeugStatus } from '../api/fahrzeugStatus';
import { POSITION_LABELS } from '../api/personal';
import {
  updateDisposition,
  disponiereAdhoc,
  entlasseDisposition,
  gibBesatzungFrei,
  listeEinsatzFahrzeuge,
  listEntlasseneFahrzeuge,
  ordneBesatzungZu,
  nimmEntlassungZurueck,
  reaktiviereDisposition,
  storniereDisposition,
  type AdhocEingabe,
} from '../api/einsatzFahrzeuge';
import {
  disponiereAdhoc as disponiereAdhocPerson,
  listeEinsatzPersonal,
} from '../api/einsatzPersonal';
import { AnlegenFehler, useAnlegenInAuswahl } from '../components/anlegenInAuswahl';
import { KennungsLink } from '../components/kennungsLink';
import { einsatzKeys, globalKeys } from '../api/queryKeys';
import { useFehlerOhneDaten } from '../api/useFehlerOhneDaten';
import type { EinsatzFahrzeug, EinsatzPersonal, Staerke } from '../api/types';
import StaerkeAnzeige from '../anzeige/StaerkeAnzeige';
import StatusWahl from '../components/StatusWahl';
import EinsatzSeite from '../components/EinsatzSeite';
import {
  FELD_KLASSE,
  monoStil,
  Segmentleiste,
  Stapel,
  Knopfreihe,
  Kennung,
  schriftStil,
} from '../components/instrument';
import {
  kraefteuebersichtPfad,
  FAHRZEUGE_ANSICHT_ERLAUBT,
  type FahrzeugeAnsicht,
  einsatzkraftPfad,
} from '../routing/deeplinks';
import { gibFahrzeugFrei, listeEinheiten, ordneFahrzeugZu } from '../api/einheiten';
import { listeAbschnitte } from '../api/einsatzabschnitte';
import { freigabeVon, istKeyFreigegeben } from '../einsatz/modulRegistry';
import {
  MODUL_EINHEITEN_GESPERRT,
  MODUL_PERSONAL_GESPERRT,
  einsatzRechteGrund,
} from '../components/nurAnsicht';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import EinheitAngabe from '../kraefte/EinheitAngabe';
import { funktionText } from '../kraefte/einsatzfunktionKern';
import { FAHRZEUG_BEMERKUNG_MAX } from '../api/eingabegrenzen';
import AdhocFahrzeugFelder from '../kraefte/AdhocFahrzeugFelder';
import FahrzeugAngabenDialog from '../kraefte/FahrzeugAngabenDialog';
import { useMinutenTakt } from '../components/useMinutenTakt';
import { positionsAlter } from './lagekarte/positionsAlter';
import OrtungKoppelnDialog from '../kraefte/OrtungKoppelnDialog';
import { trenneOrtung } from '../api/ortung';
import { hasFehlerIn, type AdhocFeld } from '../kraefte/fahrzeugAngaben';
import FmsTableau from '../kraefte/FmsTableau';
import Verdichtungszeile from '../kraefte/Verdichtungszeile';
import { gemeinsamerDatenstand } from '../components/Datenstand';
import Datensicht, { scrolleZurZeile, spaltenFuer } from '../components/Datensicht';
import { KennungMitZusatz } from '../components/KennungMitZusatz';
import { useListenGedaechtnis, type GedaechtnisSpalte } from '../components/listenGedaechtnis';
import { ErfassungsModal } from '../components/Erfassung';
import {
  nichtGefundenInhalt,
  SeitenFehler,
  SeitenStandVeraltet,
} from '../components/SeitenZustand';
import {
  KATEGORIE_REIHENFOLGE,
  KATEGORIE_WERTE,
  kategorieEtikett,
  kategorieVon,
} from '../kraefte/statusAchse';
import { besatzungsUrteil } from '../theme/statusFarben';
import { menueSpaltenBreite } from '../components/menueSpalte';
import { useDichte } from '../theme/ThemeModeProvider';
import { useViewport } from '../components/useViewport';
import { GesetzteWahlen } from '../components/FilterBereich';
import FilterKnopf from '../components/FilterKnopf';
import DemoMarke from '../components/DemoMarke';
import FahrzeugeDisponierenModal from '../kraefte/FahrzeugeDisponierenModal';
import { SeitenHinweise, SpeicherFehler, ZeilenFehler } from '../components/SpeicherHinweis';
import { useHoldGeloest } from '../components/useHoldGeloest';
import { useZeilenFehler, type ZeilenGrund } from '../components/useZeilenFehler';
import {
  OffeneBearbeitungGrundZeile,
  OffeneBearbeitungProvider,
  useWechselNachRueckfrage,
} from '../components/offeneBearbeitung';
import { useFahrzeugStatusWechsel } from '../kraefte/useFahrzeugStatusWechsel';
import { useHandyRahmen } from '../einsatz/neuerRahmen';
import { istSprungGesperrt, modulName } from '../einsatz/modulRegistry';
import {
  abschnittDerEinheit,
  besatzungsStaerke,
  besatzungsUrteilVon,
  buildEinheitOptions,
} from '../kraefte/kraeftebaumKern';
import { MenueAusloeser, type MenueEintrag } from '../components/MenueAusloeser';
import { schliesseRueckgaengig, zeigeRueckgaengig } from '../kommunikation/rueckgaengig';
import { useEigeneRuecknahme } from '../kraefte/useEigeneRuecknahme';
import { ausgelassenSatz } from '../kraefte/ruecknahmeSatz';
import EntlassenBlock from '../kraefte/EntlassenBlock';
import ErwartetBlock from '../kraefte/ErwartetBlock';
import { SeitenAnfang } from '../components/SeitenAnfang';
import { IconAuto, IconPlus } from '../icons';
import { listeFahrzeuge } from '../api/fahrzeuge';
import EinheitBildenDialog from '../kraefte/EinheitBildenDialog';
import { freiImStamm, useVorlagenWeg, zahlWort } from '../kraefte/useAnfangsWege';
import EigeneEinheitDialog from '../kraefte/EigeneEinheitDialog';
import BesatzungUebernehmenDialog from '../kraefte/BesatzungUebernehmenDialog';
import MaterialAmOrt from '../kraefte/MaterialAmOrt';
import { listEinsatzMaterial } from '../api/einsatzMaterial';
import { besatzungKandidaten, besatzungVorschlag } from '../kraefte/besatzungVorschlag';
import { useNewGesture } from './einsatzabschnitte/useNewGesture';
import { zeitKurz } from '../anzeige/zeitDarstellung';
import { Status } from '../components/instrument/Status';
import { Marke } from '../components/instrument/Marke';
import { staerkeText } from '../anzeige/staerke';
import { verdichte } from '../kraefte/kraeftebild';
import { ModulGerippeSeite } from '../einsatz/ModulWechselGerippe';

/**
 * Besatzung als Urteil (`Status` über die Karte `besatzungsUrteil`) plus beschriftete Stärke:
 * „Ist 1/0/0//1 · Soll 0/1/8//9". Rot steht nur bei echter Unterbesetzung; das Wort ist der
 * zweite Kanal, nicht die Farbe.
 */
function BesatzungsStaerkeBadge({
  crew,
  soll,
  erfassen,
}: {
  crew: EinsatzPersonal[];
  soll: Staerke | null;
  /**
   * Ausweg von „Besatzung nicht erfasst“ in der Liste (LLH-2431, `frontend/AGENTS.md`, „Ein Hinweis
   * trägt seinen Ausweg“): das Etikett ist dann ein Knopf, der die Besatzung der Zeile aufklappt.
   * `name` ist der Funkrufname für den zugänglichen Namen. Fehlt er (nur Ansicht, im Block selbst),
   * bleibt das Etikett Text.
   */
  erfassen?: { name: string; onOeffnen: () => void };
}) {
  const { token } = theme.useToken();
  const trenner = useTrenner();
  const ist = besatzungsStaerke(crew);
  const urteil = besatzungsUrteilVon(crew.length, ist, soll);
  const etikett = <Status darstellung={besatzungsUrteil[urteil]} />;
  return (
    <Space size={token.marginSM} wrap data-lfh="besatzung-urteil" data-urteil={urteil}>
      {urteil === 'nicht_erfasst' && erfassen ? (
        // Ohne eigene Polsterung: die Spalte behält ihre Breite (LFH-1149), die Höhe kommt aus dem
        // `ConfigProvider` (`frontend/AGENTS.md`, „Handgebautes Bedienziel“).
        <Button
          type="text"
          data-lfh="besatzung-erfassen"
          aria-label={`${besatzungsUrteil[urteil].label}: Besatzung von ${erfassen.name} erfassen`}
          title="Besatzung erfassen"
          style={{ paddingInline: 0 }}
          onClick={(e) => {
            // Die Tabelle darf den Klick nicht zusätzlich als Zeilenklick lesen.
            e.stopPropagation();
            erfassen.onOeffnen();
          }}
        >
          {etikett}
        </Button>
      ) : (
        etikett
      )}
      <span style={schriftStil('textKlein')}>
        {urteil !== 'nicht_erfasst' && (
          <>
            Ist{' '}
            <span style={monoStil('monoKlein')}>
              <StaerkeAnzeige wert={ist} />
            </span>
          </>
        )}
        {urteil !== 'nicht_erfasst' && soll && trenner}
        {soll && (
          <>
            Soll{' '}
            <span style={monoStil('monoKlein')}>
              <StaerkeAnzeige wert={soll} />
            </span>
          </>
        )}
      </span>
    </Space>
  );
}

/**
 * Besatzungs-Block je disponiertem Fahrzeug: Mitglieder (über `fahrzeug_id`), Ist/Soll als
 * `Staerke`, Frei-Pool-Picker (nur `fahrzeug_id == null`). Eine Kraft in einer anderen Einheit als
 * das Fahrzeug wird markiert.
 *
 * Abgelehntes Zuordnen steht unter dem Auswahlfeld, abgelehntes Lösen an der Kraft (LFH-1077,
 * `frontend/AGENTS.md`, „Rückwege und Fehler“).
 */
/** Auswahlwert des Eintrags „„…“ als Person anlegen“ (LLH-2275); keine Kraft hat eine negative ID. */
const ANLEGEN_KRAFT = -2;

function BesatzungsBlock({
  einsatzId,
  ef,
  personal,
  darfSchreiben,
  freiInhalt,
  onZuordnen,
  onAnlegen,
  onFreigeben,
  crewZeilen,
  laeuft,
  onZurueck,
  haltenProps,
  zuordnenFehler,
  freigebenFehler,
  uebernehmen,
  gesperrt,
  unbekannt,
  fokus = null,
  onFokus,
}: {
  /**
   * Auftrag „Besatzung erfassen“ (LLH-2431): die Auswahl „Kraft zur Besatzung …“ bekommt den Fokus
   * und rollt in den Blick, sobald sie da ist. `onFokus` nimmt den Auftrag zurück: klappt die
   * Person „Details“ später selbst wieder auf, bleibt der Fokus am Auslöser.
   */
  fokus?: object | null;
  onFokus?: () => void;
  einsatzId: number;
  ef: EinsatzFahrzeug;
  personal: EinsatzPersonal[];
  darfSchreiben: boolean;
  /**
   * Text des Frei-Pools, wenn er nichts anzubieten hat — vom Aufrufer entschieden, weil nur dort
   * bekannt ist, ob die Personalliste ankam. Der Block zeigt den Zustand an und urteilt nicht über
   * ihn.
   */
  freiInhalt: string;
  onZuordnen: (epId: number) => void;
  /**
   * Eine Kraft, die es im Einsatz noch nicht gibt, ad hoc disponieren und auf das Fahrzeug setzen
   * (LLH-2275, „Eine Verknüpfung steht an beiden Enden“, Punkt 4). Lehnt bei Ablehnung ab.
   */
  onAnlegen: (name: string) => Promise<unknown>;
  onFreigeben: (epId: number, name: string) => void;
  /**
   * Die Besatzung dieses Fahrzeugs samt gehaltener Zeilen (LLH-1924, Spec `bedien-muster`,
   * „Gelöste Zeile hält ihre Stelle“): eine gelöste Person steht als „Gelöst“ an ihrer Stelle,
   * „Rückgängig“ an der ihrer Angabe.
   */
  crewZeilen: readonly { p: EinsatzPersonal; isGeloest: boolean }[];
  /** Läuft für diese Person gerade ein Lösen oder Rückgängig? Ein zweiter Tipp schickt nichts. */
  laeuft: (epId: number) => boolean;
  onZurueck: (p: EinsatzPersonal) => void;
  /** Handler der gehaltenen Zeilen: Zeiger und Fokus im Block halten sie. */
  haltenProps: ReturnType<typeof useHoldGeloest<EinsatzPersonal>>['rootProps'];
  /** Grund des letzten abgelehnten Zuordnens an diesem Fahrzeug. */
  zuordnenFehler: ZeilenGrund | null;
  /** Grund des letzten abgelehnten Freigebens je Kraft. */
  freigebenFehler: (epId: number) => ZeilenGrund | null;
  /**
   * „Personal der Einheit übernehmen“ (LLH-1073, design.md D12): `null` ohne Einheit des Fahrzeugs
   * (der Knopf fehlt), sonst die Zahl freier Kräfte der Einheit und der Öffner des Dialogs.
   */
  uebernehmen: { kandidaten: number; onOeffnen: () => void } | null;
  /**
   * Grund, wenn das Modul Personal gesperrt ist (LLH-1462): die Seite fragt das Personal dann nicht
   * ab, die Besatzung ist unbekannt, nicht leer. Der Block nennt nur den Grund, ohne Auswahl.
   */
  gesperrt?: string;
  /**
   * Personal frei, aber (noch) ohne Daten: „—“ oder der Abruffehler (LLH-1462). Wie gesperrt ohne
   * Urteil und ohne Auswahl, sonst stünde „Keine Besatzung zugeordnet“ für eine ungeprüfte Lage.
   */
  unbekannt?: string;
}) {
  const { token } = theme.useToken();
  const anlegen = useAnlegenInAuswahl<number, unknown>({
    sache: 'Person',
    wert: ANLEGEN_KRAFT,
    darfAnlegen: darfSchreiben,
    vorhandene: personal.map((p) => p.name),
    anlegen: onAnlegen,
  });
  const auswahlRef = useRef<HTMLDivElement>(null);
  const eingabeFehlt = gesperrt != null || !darfSchreiben;
  useEffect(() => {
    if (fokus == null) return;
    // Ohne Recht oder gesperrt gibt es keine Auswahl: der Auftrag verfällt, statt später zu feuern.
    if (eingabeFehlt) {
      onFokus?.();
      return;
    }
    // Die Personalliste fehlt noch (Kaltstart über den Link): der Auftrag wartet, der Effekt läuft
    // mit `unbekannt` erneut.
    const eingabe = auswahlRef.current?.querySelector('input');
    if (!eingabe) return;
    eingabe.focus({ preventScroll: true });
    auswahlRef.current?.scrollIntoView?.({ block: 'nearest' });
    onFokus?.();
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [fokus, eingabeFehlt, unbekannt]);
  if (gesperrt || unbekannt) {
    return (
      <div data-lfh="besatzung-block" style={{ paddingLeft: token.paddingSM }}>
        <Space size={token.marginSM}>
          <Typography.Text type="secondary">Besatzung</Typography.Text>
          <Typography.Text
            type="secondary"
            data-lfh={gesperrt ? 'besatzung-sperre' : 'besatzung-unbekannt'}
          >
            {gesperrt ?? unbekannt}
          </Typography.Text>
        </Space>
      </div>
    );
  }
  const crew = personal.filter((p) => p.fahrzeug_id === ef.id);
  // Gehaltene Personen sind nicht frei zu wählen, bis ihre Zeile fällt.
  const gehalten = new Set(crewZeilen.filter((z) => z.isGeloest).map((z) => z.p.id));
  const frei = personal.filter((p) => p.fahrzeug_id == null && !gehalten.has(p.id));
  return (
    <div data-lfh="besatzung-block" style={{ paddingLeft: token.paddingSM }} {...haltenProps}>
      <Space size={token.marginSM} style={{ marginBottom: token.marginSM }}>
        <Typography.Text type="secondary">Besatzung</Typography.Text>
        <BesatzungsStaerkeBadge crew={crew} soll={ef.soll_besatzung ?? null} />
      </Space>
      {darfSchreiben && uebernehmen && (
        // Gesperrt steht der Grund sichtbar daneben, nicht nur im Tooltip (D12).
        <Space size={token.marginSM} wrap style={{ display: 'flex', marginBottom: token.marginSM }}>
          <Button disabled={uebernehmen.kandidaten === 0} onClick={uebernehmen.onOeffnen}>
            Personal der Einheit übernehmen
          </Button>
          {uebernehmen.kandidaten === 0 && (
            <Typography.Text type="secondary">keine freien Kräfte der Einheit</Typography.Text>
          )}
        </Space>
      )}
      {crewZeilen.length === 0 ? (
        <div>
          <Typography.Text type="secondary">Keine Besatzung zugeordnet</Typography.Text>
        </div>
      ) : (
        crewZeilen.map(({ p: m, isGeloest: geloest }) => {
          const grund = freigebenFehler(m.id);
          const nurPlatz = geloest ? ({ visibility: 'hidden' } as const) : undefined;
          // Position und Funktion je Person (LLH-1073, design.md D13): die Position als Wort
          // (LFH-946), die Funktion wie überall über `funktionText` (LLH-1067).
          const angabe = [
            m.staerke_position ? POSITION_LABELS[m.staerke_position] : null,
            funktionText(m),
          ]
            .filter(Boolean)
            .join(' · ');
          return (
            <div key={m.id}>
              <Space
                size="middle"
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  maxWidth: 'var(--lfh-feld-mittel)',
                }}
              >
                <Space size={token.marginSM} wrap>
                  {/* Der Name führt auf die Personenansicht (LLH-2275, Rückverweis); gelöst steht er
                      als Text, die Zeile hält nur noch ihre Stelle. */}
                  {geloest ? (
                    <Typography.Text type="secondary">{m.name}</Typography.Text>
                  ) : (
                    <KennungsLink to={einsatzkraftPfad(einsatzId, m.id)}>{m.name}</KennungsLink>
                  )}
                  {/* Gehalten steht hier „Rückgängig“, weit weg vom Knopf, den ein zweiter Tipp
                      trifft (LLH-1924). */}
                  <span style={{ display: 'inline-grid' }}>
                    <span style={{ gridArea: '1 / 1', ...nurPlatz }}>
                      {angabe && <Typography.Text type="secondary">{angabe}</Typography.Text>}
                      {m.einheit_id != null && m.einheit_id !== ef.einheit_id && (
                        <Marke style={{ margin: 0, marginInlineStart: angabe ? 8 : 0 }}>
                          andere Einheit
                        </Marke>
                      )}
                    </span>
                    {geloest && darfSchreiben && (
                      <span style={{ gridArea: '1 / 1' }}>
                        <Button
                          aria-label={`Rückgängig: ${m.name} zurück auf das Fahrzeug`}
                          loading={laeuft(m.id)}
                          onClick={() => {
                            if (!laeuft(m.id)) onZurueck(m);
                          }}
                        >
                          Rückgängig
                        </Button>
                      </span>
                    )}
                  </span>
                </Space>
                {/* Umkehrbar: `danger` mit Abstand, ohne Rückfrage, mit Rückgängig-Hinweis (D13,
                    LLH-1722). Einzige Handlung der Zeile, deshalb ein Knopf. Der Name nennt
                    Handlung und Person. Gehalten steht „Gelöst“ träge an seiner Stelle. */}
                {darfSchreiben && (
                  <span style={{ display: 'inline-grid', justifyItems: 'end' }}>
                    <span style={{ gridArea: '1 / 1', ...nurPlatz }}>
                      <Button
                        danger
                        aria-label={`${m.name} vom Fahrzeug lösen`}
                        aria-hidden={geloest || undefined}
                        tabIndex={geloest ? -1 : undefined}
                        loading={!geloest && laeuft(m.id)}
                        onClick={() => {
                          if (!geloest && !laeuft(m.id)) onFreigeben(m.id, m.name);
                        }}
                      >
                        Vom Fahrzeug lösen
                      </Button>
                    </span>
                    {geloest && (
                      <span style={{ gridArea: '1 / 1' }}>
                        <Button
                          type="text"
                          aria-label={`${m.name} gelöst`}
                          aria-disabled
                          style={{ cursor: 'default' }}
                        >
                          <Typography.Text type="secondary">Gelöst</Typography.Text>
                        </Button>
                      </span>
                    )}
                  </span>
                )}
              </Space>
              {grund && <ZeilenFehler fehler={grund.fehler} fallback={grund.fallback} />}
            </div>
          );
        })
      )}
      {darfSchreiben && (
        // Feld ohne Formular (`frontend/AGENTS.md`, Bausteine, `Feld`): die Hülle trägt die Breite
        // der Besatzungszeilen darüber (Stufe `mittel`).
        <div
          ref={auswahlRef}
          className={FELD_KLASSE}
          style={{ maxWidth: 'var(--lfh-feld-mittel)', marginTop: token.marginSM }}
        >
          <Select<number>
            placeholder="Kraft zur Besatzung …"
            aria-label={`Kraft zur Besatzung von ${ef.funkrufname ?? 'Fahrzeug'}`}
            value={null}
            loading={anlegen.laeuft}
            notFoundContent={freiInhalt}
            showSearch={{ optionFilterProp: 'label', onSearch: anlegen.beiSuche }}
            options={[
              ...frei.map((p) => ({ value: p.id, label: p.name })),
              ...(anlegen.eintrag ? [anlegen.eintrag] : []),
            ]}
            onSelect={(epId) => {
              if (anlegen.waehle(epId)) return;
              anlegen.raeume();
              onZuordnen(Number(epId));
            }}
          />
          <AnlegenFehler sache="Person" fehler={anlegen.fehler} />
        </div>
      )}
      {zuordnenFehler && (
        <div style={{ maxWidth: 'var(--lfh-feld-mittel)', marginTop: token.marginSM }}>
          <SpeicherFehler
            fehler={zuordnenFehler.fehler}
            titel="Nicht zugeordnet"
            fallback={zuordnenFehler.fallback}
          />
        </div>
      )}
    </div>
  );
}

/**
 * Zwei Ansichten derselben Menge (LFH-642): die Tabelle zum Pflegen und Vergleichen, das
 * FMS-Tableau als Überblicksfläche mit Statuswahl. Beide lesen dieselbe Query und bedienen denselben
 * Statusweg (`kraefte/useFahrzeugStatusWechsel.ts`) — das Tableau ist kein zweites Modul.
 */
/** Wahlfläche hinter „Filter (n)“ am Handschirm (`aria-controls`, LLH-1786). */
const FILTERFLAECHE_ID = 'fahrzeuge-wahlen';

const ANSICHT_OPTIONEN = [
  { wert: 'liste', label: 'Liste' },
  { wert: 'tableau', label: 'FMS-Tableau' },
] as const satisfies readonly { wert: FahrzeugeAnsicht; label: string }[];

/** Im Disponieren stehen vier Felder sichtbar (Schnellerfassung), nur OPTA im Klappteil. */
const ADHOC_WEITERE: readonly AdhocFeld[] = ['opta'];

/** Einträge des Zeilenmenüs (design.md D6; „Als eigene Einheit führen“ D9). */
type ZeilenAktion =
  | 'entlassen'
  | 'angaben'
  | 'stamm'
  | 'einheit'
  | 'ortung-koppeln'
  | 'ortung-trennen'
  | 'stornieren';

type FahrzeugSpalteKey =
  | 'funkrufname'
  | 'typ'
  | 'einheit'
  | 'abschnitt'
  | 'status'
  | 'seit'
  | 'besatzung'
  | 'kennzeichen'
  | 'traeger'
  | 'bemerkung'
  | 'aktionen';

/**
 * Was das Listengedächtnis beim Aufbau der Seite prüft (LLH-1096, `components/listenGedaechtnis.ts`):
 * die Adresse wird beim ersten Rendern gelesen, die Spalten stehen erst mit Einsatz, Freigaben und
 * Zeilen fest. Fest sind die Sortierachsen und der Status mit seinen Kategorien; Typ, Einheit,
 * Abschnitt und Träger nehmen ihre Werte aus den Zeilen bzw. stehen hinter der Freigabe der
 * Einheiten (`ausDaten`). Muss zu `spalten` passen: ein fehlender Schlüssel fiele aus der Adresse.
 */
const GEDAECHTNIS_SPALTEN: readonly GedaechtnisSpalte[] = [
  { key: 'funkrufname', sortWert: true },
  { key: 'status', sortWert: true, filter: { werte: KATEGORIE_WERTE } },
  { key: 'seit', sortWert: true },
  { key: 'besatzung', sortWert: true },
  { key: 'kennzeichen', sortWert: true },
  // Ohne Sortierung und Filter, aber voreingestellt aus: fehlte sie hier, fiele sie aus der
  // gemerkten Spaltenwahl, stünde nach dem Neuladen unverlangt da, und der Schalter meldete eine
  // eigene Wahl (LLH-1790).
  { key: 'bemerkung' },
];
const GEDAECHTNIS_AUS_DATEN: readonly FahrzeugSpalteKey[] = [
  'typ',
  'einheit',
  'abschnitt',
  'traeger',
];

/**
 * Merker der Seite (LLH-1468, `frontend/AGENTS.md`, „Ein offenes, geändertes Einzelfeld in einer
 * Ansicht …“): eine geänderte Inline-Angabe der Liste (Einheit) meldet sich selbst an und fragt vor
 * dem Verlassen nach. Solange sie einen Entwurf hat, sind die übrigen Angaben und Bemerkungen
 * gesperrt; der Grund steht EINMAL in der Werkzeugzeile der Liste (`OffeneBearbeitungGrundZeile`,
 * LLH-1480). Er umfasst auch die Segmentleiste im Seitenkopf: der Wechsel aufs Tableau
 * hängt die Liste aus. Ohne `aktiv`, weil die Seite erst darunter weiß, ob sie schreiben darf;
 * ohne Schreibrecht meldet keine Angabe einen Entwurf.
 */
export default function FahrzeugePage() {
  return (
    <OffeneBearbeitungProvider>
      <FahrzeugeInhalt />
    </OffeneBearbeitungProvider>
  );
}

function FahrzeugeInhalt() {
  const { id } = useParams();
  const einsatzId = Number(id);
  const { token } = theme.useToken();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { benutzer } = useAuth();
  const jetzt = useMinutenTakt();
  const { dichte } = useDichte();
  /** Nur der Menüauslöser (Entscheidung 14.10.2026, `components/menueSpalte.ts`). */
  const aktionenBreite = menueSpaltenBreite(dichte);
  const { message } = App.useApp();
  const [adhocOffen, setAdhocOffen] = useState(false);
  const [adhocWeitereOffen, setAdhocWeitereOffen] = useState(false);
  const [disponierenOffen, setDisponierenOffen] = useState(false);
  /** „Einheit aus Vorlage bilden“ der Startfläche (LLH-2640): die Vorlage bringt ihre Fahrzeuge mit. */
  const [bildenOffen, setBildenOffen] = useState(false);
  const [highlightId, setHighlightId] = useState<number | null>(null);
  /** Offene Rückfrage „Stornieren“ (LLH-1079): als `<Modal>` außerhalb der Zeilen-`map`. */
  const [stornoFuer, setStornoFuer] = useState<{ id: number; name: string } | null>(null);
  const isNewGestureStorno = useNewGesture(stornoFuer !== null);
  /** Offener Dialog „Angaben ändern“ (design.md D7), ebenfalls außerhalb der Zeilen-`map`. */
  const [angabenFuer, setAngabenFuer] = useState<EinsatzFahrzeug | null>(null);
  /** Das Fahrzeug, dessen Ortung der Dialog koppelt (LLH-2091). */
  const [ortungFuer, setOrtungFuer] = useState<EinsatzFahrzeug | null>(null);
  /** Offener Dialog „Als eigene Einheit führen“ (design.md D9). */
  const [einheitFuer, setEinheitFuer] = useState<EinsatzFahrzeug | null>(null);
  /** Offener Dialog „Personal der Einheit übernehmen“ samt Vorwahl beim Öffnen (D12). */
  const [uebernehmenFuer, setUebernehmenFuer] = useState<{
    fahrzeug: EinsatzFahrzeug;
    vorgewaehlt: number[];
  } | null>(null);
  const [form] = Form.useForm<AdhocEingabe>();
  const { istSchmal } = useViewport();
  const handy = useHandyRahmen();
  // Am Handschirm hinter „Filter (n)“ (LLH-1786); der Zustand offen/zu ist flüchtig.
  const [filterOffen, setFilterOffen] = useState(false);
  const [listenFilterZahl, setListenFilterZahl] = useState(0);
  /** Im neuen Rahmen auch quer: Drehen behält die offenen Wahlen, und es bleibt bei einer Taste. */
  const hasFilterKnopf = istSchmal || handy !== null;
  const filterKnopfRef = useRef<HTMLButtonElement>(null);
  /** Ein Wechsel hängt die Liste samt offener Angabe aus: mit Änderung erst die Rückfrage. */
  const nachRueckfrage = useWechselNachRueckfrage();
  // Die Ansicht ist Zustand der Adresse (LLH-1826): sie überlebt Weg und Zurück, ein anderer Einsatz
  // ist eine andere Adresse. Die Sprungmarke „FMS-Tableau“ bleibt auf dem Pfad, `useBlocker` hält
  // sie nicht an: der Hook übernimmt sie wie die Leiste erst nach der Rückfrage.
  const [ansicht, setzeAnsicht, setzeAnsichtSofort] = useAdressWertNachRueckfrage(
    'ansicht',
    FAHRZEUGE_ANSICHT_ERLAUBT,
    'liste',
    nachRueckfrage,
  );

  /**
   * Sortierung, Kopffilter und Suche der Liste stehen in der Adresse (LLH-1096, Muster der
   * Schadenliste): Zurück, Neuladen und ein geteilter Link zeigen dieselbe Liste. Der Hook gehört
   * der Seite und steht vor jedem frühen Ausstieg.
   */
  const gedaechtnis = useListenGedaechtnis<FahrzeugSpalteKey>('fahrzeuge', GEDAECHTNIS_SPALTEN, {
    vorgabe: { spalte: 'funkrufname', richtung: 'auf' },
    einsatzId,
    ausDaten: GEDAECHTNIS_AUS_DATEN,
    // Ein Sprung auf ein Fahrzeug gewinnt gegen den gemerkten Filter (LLH-2473).
    zielParameter: 'fahrzeug',
  });

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const efQuery = useQuery({
    queryKey: einsatzKeys.fahrzeuge(einsatzId),
    queryFn: () => listeEinsatzFahrzeuge(einsatzId),
  });
  // Entlassene Fahrzeuge (LLH-1079 Teil II): getrennt geliefert, Liste und Tableau kennen sie nicht.
  const entlasseneQuery = useQuery({
    queryKey: einsatzKeys.fahrzeugeEntlassene(einsatzId),
    queryFn: () => listEntlasseneFahrzeuge(einsatzId),
  });
  /**
   * Startfläche der leeren Liste (LLH-2640): erst wenn feststeht, dass kein Fahrzeug disponiert
   * ist, lädt sie, was ihre Wege zählen (Bestand im Dienst, Vorlagen mit Fahrzeugen). Erwartetes
   * nennt schon der Block „Erwartet“ unter der Liste, ein Band darüber doppelte ihn.
   */
  const leerGeladen = efQuery.isSuccess && efQuery.data.length === 0;
  const bestandQuery = useQuery({
    // Derselbe Schlüssel wie der Dialog „Fahrzeuge disponieren“: ein Cache-Fach.
    queryKey: globalKeys.fahrzeugeListe('im-dienst'),
    queryFn: () => listeFahrzeuge(true),
    enabled: leerGeladen,
  });
  const vorlagenWeg = useVorlagenWeg({
    einsatzId,
    einsatz: einsatzQuery.data,
    aktiv: leerGeladen,
    inhalt: 'fahrzeuge',
    onBilden: () => setBildenOffen(true),
  });
  const statusQuery = useQuery({
    queryKey: globalKeys.fahrzeugStatus(),
    queryFn: listeFahrzeugStatus,
  });

  // Einheit und Abschnitt hängen am Modul `einheiten`, nicht an `fahrzeuge` (LLH-1073, design.md
  // D5): ohne Freigabe weder Spalten noch Abruf, das Tableau läuft ungegliedert. Die Freigaben
  // teilen den Schlüssel mit `useModulFreigaben`; der Abruf hier liefert zusätzlich den Ladezustand,
  // damit das Tableau bis zur Antwort keine ungegliederte Fläche zeigt.
  const freigabenQuery = useQuery({
    queryKey: einsatzKeys.modulFreigaben(einsatzId),
    queryFn: () => ladeModulFreigaben(einsatzId),
  });
  const einheitenFrei = istKeyFreigegeben('einheiten', freigabenQuery.data);
  // Die Besatzung kommt aus dem Personal (Modul Personal, LLH-1462): ohne Freigabe kein Abruf, und
  // Spalte wie Aufklapper nennen die Sperre statt „Ist 0“ und „Keine Besatzung zugeordnet“.
  const personalFrei = freigabeVon('personal', freigabenQuery.data);
  const personalGesperrt = personalFrei === false ? MODUL_PERSONAL_GESPERRT : undefined;
  const personalQuery = useQuery({
    queryKey: einsatzKeys.personal(einsatzId),
    queryFn: () => listeEinsatzPersonal(einsatzId),
    enabled: personalFrei === true,
  });
  const abschnitteFrei = istKeyFreigegeben('einsatzabschnitte', freigabenQuery.data);
  // Beladung im Aufklapper (LLH-1225, design.md D11): Fahrzeuge haben kein eigenes Material-DTO,
  // die Posten kommen aus der Materialliste. Ohne Freigabe Material kein Abruf (D9); der Block
  // steht dann gesperrt mit Grund statt der unbekannten Posten (LLH-2415, M16). Solange die
  // Freigaben laden (`undefined`), steht er nicht: dort dürfte noch kein Grund stehen.
  const materialFreigabe = freigabeVon('material', freigabenQuery.data);
  const materialFrei = materialFreigabe === true;
  const materialQuery = useQuery({
    queryKey: einsatzKeys.material(einsatzId),
    queryFn: () => listEinsatzMaterial(einsatzId),
    enabled: materialFrei,
  });
  const einheitenQuery = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
    enabled: einheitenFrei,
  });
  // Gescheitert ohne Daten, auch während eines neuen Versuchs: TanStack setzt eine Abfrage ohne
  // Daten beim Nachladen auf `pending` zurück, Banner und Hinweis verschwänden sonst (LLH-1581).
  // Die Fahrzeugliste hat einen zweiten Beobachter mit spätem `enabled` (`Verdichtungszeile`,
  // hinter den Freigaben), der eine gescheiterte Liste ohne Klick neu lädt.
  const efFehler = useFehlerOhneDaten(efQuery);
  const statusFehler = useFehlerOhneDaten(statusQuery);
  const einheitenFehler = useFehlerOhneDaten(einheitenQuery);
  // Der Rang der Abschnitte ordnet die Einheit-Auswahl wie den Kräftebaum; ohne Freigabe die
  // Eingabefolge (wie die Personalliste, LLH-1060).
  const abschnitteQuery = useQuery({
    queryKey: einsatzKeys.abschnitte(einsatzId),
    queryFn: () => listeAbschnitte(einsatzId),
    enabled: einheitenFrei && abschnitteFrei,
  });
  const { konventionen } = useAnzeigeKonventionen();

  /**
   * Auftrag „Besatzung erfassen“ (LLH-2431, `frontend/AGENTS.md`, „Ein Hinweis trägt seinen
   * Ausweg“): „Details“ dieses Fahrzeugs klappt auf, der Fokus steht in der Auswahl der Besatzung.
   * Gesetzt vom Etikett „Besatzung nicht erfasst“ der Zeile und vom Deeplink
   * `?fahrzeug=<id>&besatzung=1`; jeder Auftrag ist ein neues Objekt.
   */
  const [besatzungAuftrag, setBesatzungAuftrag] = useState<{ schluessel: number } | null>(null);
  /**
   * Das Ziel des letzten Deeplinks für die Liste (LLH-2473): verbirgt der Filter der offenen Liste
   * die Zeile, sagt die `Datensicht` das und bietet den Ausweg an. Jeder Sprung ist ein neues Objekt.
   */
  const [sprungziel, setSprungziel] = useState<{ schluessel: number; name: string } | null>(null);
  // Cross-Modul-Deeplink ?fahrzeug=<id> hebt die Zeile hervor (Scroll best-effort). Im Tableau gibt
  // es keine Zeile, `scrolleZurZeile` liefe still ins Leere; der Deeplink schaltet deshalb auf die
  // Liste. Ein Fahrzeug, das nicht im Einsatz steht, meldet die Hinweisleiste (LLH-1827); geprüft
  // gegen den frischen Stand, nicht gegen einen alten Cache. Ein entlassenes steht im Block
  // „Entlassen“ derselben Seite und bekommt keinen Hinweis.
  const deeplinkHinweis = useQueryParamSelektion(
    'fahrzeug',
    deeplinkStand([efQuery], [entlasseneQuery]),
    (fid, params) => {
      const ziel = (efQuery.data ?? []).find((f) => f.id === fid);
      if (!ziel) {
        return (entlasseneQuery.data ?? []).some((f) => f.id === fid) ? undefined : false;
      }
      setzeAnsichtSofort('liste');
      setHighlightId(fid);
      setSprungziel({ schluessel: fid, name: ziel.funkrufname });
      // Der Auftrag am Ziel (LLH-2431): „Besatzung erfassen“, die Besatzung der Zeile klappt auf.
      if (params.get('besatzung') === '1') setBesatzungAuftrag({ schluessel: fid });
    },
    ['besatzung'],
  );
  useEffect(() => {
    if (highlightId == null) return;
    scrolleZurZeile(highlightId);
  }, [highlightId]);

  function invalidate() {
    qc.invalidateQueries({ queryKey: einsatzKeys.fahrzeuge(einsatzId) });
    qc.invalidateQueries({ queryKey: einsatzKeys.personal(einsatzId) });
    qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
  }
  // Ablehnungen am Ort (`frontend/AGENTS.md`, „Rückwege und Fehler“, LFH-1077): die Dialoge über
  // `speicherung`, Zeilenaktionen je Fahrzeug an Zeile, Karte und Kachel, die Besatzung im Block.
  // Alle Zeilenaktionen teilen einen Speicher; die zuletzt begonnene zählt.
  const zeilen = useZeilenFehler<number>();
  const zuordnenFehler = useZeilenFehler<number>();
  const freigebenFehler = useZeilenFehler<number>();

  // Schließen und Leeren gehören der Erfassungshülle: sie schließt über `onFertig` (nur beim
  // Einzel-Erfassen) und setzt auf beiden Wegen zurück. Ein Reset hier wäre doppelt und im
  // Serienmodus falsch, weil er die übernommenen Werte mitlöschte.
  const adhocMutation = useMutation({
    mutationFn: (daten: AdhocEingabe) => disponiereAdhoc(einsatzId, daten),
    onSuccess: invalidate,
  });
  // Der eine Schreibweg des FMS-Status (LLH-2245), auch für Zifferntasten im Tableau: Sperre, optimistische Anzeige, Fehler je Zeile, Quittung.
  const statusWechsel = useFahrzeugStatusWechsel(einsatzId, statusQuery.data, zeilen);
  // Der Grund einer Ablehnung kommt aus `saveBemerkung` an die Zeile: ein 409 mit Rückfrage
  // ist keiner (LLH-1945).
  const bemerkungMutation = useMutation({
    mutationFn: (v: { efId: number; bemerkung: string; erwartet?: string | null }) =>
      updateDisposition(
        einsatzId,
        v.efId,
        { bemerkung: v.bemerkung },
        v.erwartet === undefined ? undefined : { bemerkung: v.erwartet },
      ),
    onMutate: (v) => zeilen.beginne(v.efId),
    onSuccess: invalidate,
  });
  const saveBemerkung = useBemerkungMitAltwert({
    queryKey: einsatzKeys.fahrzeuge(einsatzId),
    laden: () => listeEinsatzFahrzeuge(einsatzId),
    speichern: (efId, bemerkung, erwartet) =>
      bemerkungMutation.mutateAsync({ efId, bemerkung, erwartet }),
    melde: (efId, e) => zeilen.melde(efId, e, 'Bemerkung nicht gespeichert'),
  });
  /** Entlassen löst die Einheit; deren Mitglieder und Status nicht erst mit dem Live-Ereignis. */
  function invalidateNachEntlassen() {
    invalidate();
    qc.invalidateQueries({ queryKey: einsatzKeys.einheiten(einsatzId) });
  }
  /*
   * Erneut disponieren (LLH-1079) hat zwei Wege mit je eigenem Fehlerort (`frontend/AGENTS.md`,
   * „Rückwege und Fehler“): die Aktion im Block „Entlassen“ meldet an ihrem Eintrag, Rückgängig
   * aus dem Toast im Seitenhinweis — die Zeile ist dann weg, der Block meist eingeklappt.
   */
  const reaktivierenMutation = useMutation({
    mutationFn: (efId: number) => reaktiviereDisposition(einsatzId, efId),
    onMutate: (efId) => zeilen.beginne(efId),
    onSuccess: invalidate,
    onError: (e, efId) => zeilen.melde(efId, e, 'Nicht erneut disponiert'),
  });
  const [rueckgaengigFehler, setRueckgaengigFehler] = useState<unknown>(null);
  // Was die Rücknahme ausgelassen hat (LLH-1722): ein Teilerfolg, den niemand im Toast überliest.
  const [ausgelassenText, setAusgelassenText] = useState<string | null>(null);
  // Die nächste Rücknahme räumt den Grund der vorigen. Sie nimmt mit dem Vorzustand, den der Server
  // an der Zeile hält (LLH-2325), alles zurück (Spec `kraefte-entlassung`, design.md D5). Zwei
  // Wege: der Hinweis nach dem Entlassen (Ablehnung im Seitenhinweis) und die Zeile im Block
  // „Entlassen“ die ganze Frist lang (Ablehnung an ihrem Eintrag; ein noch stehender Hinweis
  // schließt sich, sonst schriebe sein Knopf ein zweites Mal).
  const ruecknahmeVon = useEigeneRuecknahme(entlasseneQuery.data ?? []);
  const rueckgaengigMutation = useMutation({
    mutationFn: (v: { efId: number; name: string; ausZeile?: boolean }) =>
      nimmEntlassungZurueck(einsatzId, v.efId),
    onMutate: (v) => {
      setRueckgaengigFehler(null);
      setAusgelassenText(null);
      if (v.ausZeile) {
        schliesseRueckgaengig(message);
        zeilen.beginne(v.efId);
      }
    },
    onSuccess: (antwort, v) => {
      invalidateNachEntlassen();
      if (antwort.ausgelassen.length > 0) setAusgelassenText(ausgelassenSatz(v.name, antwort));
    },
    onError: (e, v) => {
      if (v.ausZeile) zeilen.melde(v.efId, e, 'Nicht zurückgenommen');
      else setRueckgaengigFehler(e);
      invalidate();
    },
  });
  // Entlassen ist umkehrbar: keine Rückfrage, sondern ein Rückgängig-Toast (`frontend/AGENTS.md`,
  // „Beenden: Verb, Ort und Sicherung je Art“, LLH-1722). Rückgängig stellt den Zustand davor
  // her: Status, Einheit, Besatzung, Raum, Führungsstelle und Beladung.
  const entlassenMutation = useMutation({
    mutationFn: (v: { efId: number; name: string }) => entlasseDisposition(einsatzId, v.efId),
    onMutate: (v) => zeilen.beginne(v.efId),
    onSuccess: (_antwort, v) => {
      invalidateNachEntlassen();
      zeigeRueckgaengig(message, `${v.name} entlassen`, () => rueckgaengigMutation.mutate(v));
    },
    onError: (e, v) => zeilen.melde(v.efId, e, 'Nicht entlassen'),
  });
  // Stornieren ist unumkehrbar und nur kurz nach einer Fehldisposition möglich; der Server nennt
  // den Grund einer Ablehnung, er steht an der Zeile.
  const stornierenMutation = useMutation({
    mutationFn: (efId: number) => storniereDisposition(einsatzId, efId),
    onMutate: (efId) => zeilen.beginne(efId),
    onSuccess: invalidate,
    onError: (e, efId) => zeilen.melde(efId, e, 'Nicht storniert'),
  });
  // Ortung trennen (LLH-2091): umkehrbar durch erneutes Koppeln, deshalb ohne Rückfrage; die
  // Position bleibt am Fahrzeug stehen. Der Server schreibt den ETB-Eintrag.
  const ortungTrennenMutation = useMutation({
    mutationFn: (efId: number) => trenneOrtung(einsatzId, efId),
    onMutate: (efId) => zeilen.beginne(efId),
    onSuccess: () => {
      invalidate();
      void qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
    },
    onError: (e, efId) => zeilen.melde(efId, e, 'Nicht getrennt'),
  });
  const besatzungZuMutation = useMutation({
    mutationFn: (v: { efId: number; epId: number }) => ordneBesatzungZu(einsatzId, v.efId, v.epId),
    onMutate: (v) => zuordnenFehler.beginne(v.efId),
    onSuccess: invalidate,
    onError: (e, v) => zuordnenFehler.melde(v.efId, e, 'Zuordnen fehlgeschlagen'),
  });
  /**
   * Eine neue Kraft aus der Besatzungsauswahl (LLH-2275): ad hoc disponieren, dann auf das Fahrzeug.
   * Zwei Schritte, weil der Ad-hoc-Weg kein Fahrzeug kennt; scheitert der zweite, steht die Kraft
   * frei im Einsatz und der Grund unter der Auswahl.
   */
  async function besatzungAdhoc(efId: number, name: string) {
    const ep = await disponiereAdhocPerson(einsatzId, { name });
    try {
      await ordneBesatzungZu(einsatzId, efId, ep.id);
    } finally {
      invalidate();
    }
  }
  /**
   * Einheit eines Fahrzeugs über die Zuordnungswege des Moduls Einheiten (design.md D2): Wechsel =
   * PUT auf die neue Einheit (der Server hängt um und meldet beide), Leeren = DELETE über die
   * bisherige, unverändert = nichts (das hält schon `InlineAngabe`). Beim Wechsel kommt die
   * Besatzung mit (LLH-1238), daher auch das Personal neu. Erfüllt erst, wenn die neue
   * Fahrzeugliste im Cache steht; eine Ablehnung bleibt an der Angabe.
   */
  async function saveEinheit(efId: number, neu: number | null, alt: number | null) {
    if (neu === alt) return;
    if (neu != null) await ordneFahrzeugZu(einsatzId, neu, efId);
    else if (alt != null) await gibFahrzeugFrei(einsatzId, alt, efId);
    void qc.invalidateQueries({ queryKey: einsatzKeys.einheiten(einsatzId) });
    void qc.invalidateQueries({ queryKey: einsatzKeys.personal(einsatzId) });
    void qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
    await qc.invalidateQueries({ queryKey: einsatzKeys.fahrzeuge(einsatzId) });
  }
  // Eine gelöste Besatzungszeile hält ihre Stelle (LLH-1924, Spec `bedien-muster`): sonst rückt
  // „Vom Fahrzeug lösen“ der nächsten Person unter den Finger. Quelle ist die Besatzung aller
  // Fahrzeuge; eine gelöste Person fällt aus ihr heraus, ihre Zeile steht weiter unter ihrem
  // Fahrzeug. Der Block baut sich beim Zuklappen neu; wer zuklappt, hat ihn verlassen.
  const besatzungQuelle = useMemo(
    () => (personalQuery.data ?? []).filter((p) => p.fahrzeug_id != null),
    [personalQuery.data],
  );
  const besatzungHalten = useHoldGeloest(besatzungQuelle, String(einsatzId));
  const [besatzungRueckFehler, setBesatzungRueckFehler] = useState<{
    fehler: unknown;
    epId: number;
  } | null>(null);
  // Der Grund einer abgelehnten Rücknahme, deren Zeile nicht mehr steht.
  const besatzungRueckOhneZeile =
    besatzungRueckFehler != null &&
    !besatzungHalten.rows.some((r) => r.p.id === besatzungRueckFehler.epId)
      ? besatzungRueckFehler.fehler
      : null;
  const [besatzungLaufend, setBesatzungLaufend] = useState<ReadonlySet<number>>(new Set());
  const markiereBesatzung = (epId: number, an: boolean) =>
    setBesatzungLaufend((alt) => {
      const neu = new Set(alt);
      if (an) neu.add(epId);
      else neu.delete(epId);
      return neu;
    });
  // „Rückgängig“ setzt die Person wieder auf das Fahrzeug (LLH-1722, `frontend/AGENTS.md`, „Beenden:
  // Verb, Ort und Sicherung je Art“), aber nur, wenn sie nicht inzwischen auf einem anderen sitzt
  // (LLH-1924). Die Ablehnung steht an der gehaltenen Zeile; ist die gefallen, im Seitenhinweis.
  const besatzungZurueckMutation = useMutation({
    mutationFn: (v: { efId: number; epId: number }) =>
      ordneBesatzungZu(einsatzId, v.efId, v.epId, { nurWennFrei: true }),
    onMutate: (v) => {
      setRueckgaengigFehler(null);
      setBesatzungRueckFehler(null);
      freigebenFehler.beginne(v.epId);
      markiereBesatzung(v.epId, true);
    },
    onSuccess: (_d, v) => {
      besatzungHalten.release(v.epId);
      invalidate();
    },
    // An der gehaltenen Zeile; fällt sie, steht der Grund im Seitenhinweis (`besatzungRueckFehler`).
    onError: (e, v) => {
      freigebenFehler.melde(v.epId, e, 'Nicht zurückgenommen');
      setBesatzungRueckFehler({ fehler: e, epId: v.epId });
    },
    onSettled: (_d, _e, v) => markiereBesatzung(v.epId, false),
  });
  const besatzungFreiMutation = useMutation({
    mutationFn: (v: { efId: number; person: EinsatzPersonal }) =>
      gibBesatzungFrei(einsatzId, v.efId, v.person.id),
    onMutate: (v) => {
      freigebenFehler.beginne(v.person.id);
      markiereBesatzung(v.person.id, true);
    },
    onSuccess: (_d, v) => {
      besatzungHalten.add(v.person);
      invalidate();
      zeigeRueckgaengig(message, `${v.person.name} vom Fahrzeug gelöst`, () =>
        besatzungZurueckMutation.mutate({ efId: v.efId, epId: v.person.id }),
      );
    },
    onError: (e, v) => freigebenFehler.melde(v.person.id, e, 'Nicht vom Fahrzeug gelöst'),
    onSettled: (_d, _e, v) => markiereBesatzung(v.person.id, false),
  });

  if (einsatzQuery.isLoading) {
    return <ModulGerippeSeite modulKey="fahrzeuge" />;
  }
  if (!einsatzQuery.data) {
    return (
      <SeitenFehler
        text="Einsatz nicht gefunden oder kein Zugriff"
        onWiederholen={() => void einsatzQuery.refetch()}
      />
    );
  }
  const einsatz = einsatzQuery.data;
  const darfSchreiben = darfImEinsatzSchreiben(einsatz, 'fahrzeuge');
  // Abgeschlossen oder Spiegel: der Grund steht auf der Seite (LLH-1675).
  const nurAnsicht = isEinsatzGesperrt(einsatz);
  /**
   * Am Spiegel gibt es keine eigene Kopplung (sie liegt beim ELW): die Marke „Ortung“ zeigt dort,
   * dass die Position gerade aus dem Einwurf kommt, also jünger ist als „veraltet“ (LLH-2119).
   */
  const spiegelOrtung = (ef: EinsatzFahrzeug) =>
    istSpiegel(einsatz) &&
    ef.position_quelle === 'einwurf' &&
    positionsAlter(ef.position_aktualisiert_at, new Date(jetzt))?.veraltet === false;

  const efs = efQuery.data ?? [];
  const entlassene = entlasseneQuery.data ?? [];
  /** Läuft für diese Zeile Entlassen oder Stornieren? Dann keine zweite Handlung. */
  const isZeileBusy = (efId: number) =>
    (entlassenMutation.isPending && entlassenMutation.variables?.efId === efId) ||
    (stornierenMutation.isPending && stornierenMutation.variables === efId) ||
    (ortungTrennenMutation.isPending && ortungTrennenMutation.variables === efId);
  /**
   * Zeilenmenü (design.md D6, nachgeschärft 14.10.2026): „Entlassen“ steht als erster Eintrag im
   * Menü statt als Knopf — in der Tabelle braucht die Einheit-Spalte (LLH-1073) den Platz, damit
   * der Funkrufname bei 1440 px einzeilig bleibt; auf der Karte ist es seit LLH-1722 keine
   * Primäraktion mehr. Entlassen ist umkehrbar und steht deshalb nicht rot (Rückgängig-Hinweis
   * mit vollständiger Rücknahme). „Angaben ändern“ steht beim Stamm-Fahrzeug gesperrt mit dem Grund im
   * Etikett — sein Fehlen verwirrte; den Sprung in den Stamm sieht nur, wer dort schreiben darf
   * (Verwaltung der Org des Einsatzes, `src/AGENTS.md`, Admin-Schreibwege). „Stornieren“ steht für
   * jede aktive Zeile rot hinter dem Trenner, das Menü ist also nie leer.
   */
  const canStamm = darfVerwaltung(benutzer) && benutzer?.org_id === einsatz.org_id;
  const zeilenEintraege = (ef: EinsatzFahrzeug): MenueEintrag<ZeilenAktion>[] => {
    const ausStamm = ef.fahrzeug_id != null;
    return [
      { key: 'entlassen', label: 'Entlassen' },
      ausStamm
        ? { key: 'angaben', label: 'Angaben ändern · aus dem Stamm', gesperrt: true }
        : { key: 'angaben', label: 'Angaben ändern …' },
      ...(ausStamm && canStamm ? [{ key: 'stamm' as const, label: 'Im Stamm ändern ›' }] : []),
      // Nur ohne Einheit und mit Freigabe des Moduls Einheiten (D9): ein schon zugeordnetes
      // Fahrzeug wechselt über die Einheit-Spalte.
      ...(einheitenFrei && ef.einheit_id == null
        ? [{ key: 'einheit' as const, label: 'Als eigene Einheit führen …' }]
        : []),
      // Ortung (LLH-2091): die Zeile zeigt, ob sie gekoppelt ist; das Menü steht nur mit
      // Schreibrecht und im aktiven, nicht gespiegelten Einsatz (`darfSchreiben`).
      ef.ortung_gekoppelt
        ? { key: 'ortung-trennen' as const, label: 'Ortung trennen' }
        : { key: 'ortung-koppeln' as const, label: 'Ortung koppeln …' },
      { key: 'stornieren', label: 'Stornieren', gefahr: true },
    ];
  };
  const handleZeilenAktion = (aktion: ZeilenAktion, ef: EinsatzFahrzeug) => {
    if (aktion === 'entlassen') entlassenMutation.mutate({ efId: ef.id, name: ef.funkrufname });
    else if (aktion === 'angaben') setAngabenFuer(ef);
    else if (aktion === 'stamm' && ef.fahrzeug_id != null)
      void navigate(fahrzeugDetailPfad(ef.fahrzeug_id));
    else if (aktion === 'einheit') setEinheitFuer(ef);
    else if (aktion === 'ortung-koppeln') setOrtungFuer(ef);
    else if (aktion === 'ortung-trennen') ortungTrennenMutation.mutate(ef.id);
    else if (aktion === 'stornieren') setStornoFuer({ id: ef.id, name: ef.funkrufname });
  };

  /**
   * Listenzustand — der Fehler allein reicht als Bedingung nicht. Ohne Stand (`isNichtGeladen`)
   * tritt der Fehler an die Stelle der Datensicht, sonst behauptete „Noch keine Fahrzeuge
   * disponiert" eine leere Disposition. Mit Stand bleiben die Zeilen stehen und bekommen ein
   * Banner: echt, nur womöglich alt. Das gilt auch für einen Stand ohne Zeilen (LLH-2674).
   *
   * Nicht zu verwechseln mit dem Statuskatalog-Banner weiter unten: das steht zusätzlich über der
   * Tabelle und tauscht nichts aus.
   */
  const listeGescheitert = isNichtGeladen(efQuery) || efFehler.gescheitert;
  const standVeraltet = efQuery.isError && !listeGescheitert;

  /*
   * Die Wege, die die leere Liste im Einsatz füllen (LLH-2640, Variante A), in Liste und Tableau
   * gleich. Der Bestand zählt, was der Dialog „Fahrzeuge disponieren“ anbietet: im Dienst und
   * weder aktiv noch entlassen in diesem Einsatz. Unbekannt steht „—“, nie 0.
   */
  const imBestand = freiImStamm(bestandQuery.data, [
    efQuery.data?.map((ef) => ef.fahrzeug_id),
    entlasseneQuery.data?.map((ef) => ef.fahrzeug_id),
  ]);
  const anfang = (
    <SeitenAnfang
      titel="Noch keine Fahrzeuge im Einsatz"
      gesperrt={darfSchreiben ? null : einsatzRechteGrund(einsatz, 'fahrzeuge')}
      einstiege={[
        {
          label: 'Aus dem Bestand disponieren',
          icon: IconAuto,
          zahl: imBestand,
          zahlWort: zahlWort(imBestand, ['Fahrzeug verfügbar', 'Fahrzeuge verfügbar']),
          onClick: () => setDisponierenOffen(true),
        },
        ...vorlagenWeg.einstiege,
        { label: 'Ad-hoc erfassen', icon: IconPlus, onClick: () => setAdhocOffen(true) },
      ]}
    />
  );

  const stati = statusQuery.data ?? [];
  const personal = personalQuery.data ?? [];

  // Einheit und Abschnitt je Fahrzeug (D4): der Abschnitt ist der eigene der Einheit, sonst der
  // geerbte — dieselbe Lesart wie Meldebild und FMS-Tableau.
  const einheiten = einheitenFrei ? (einheitenQuery.data ?? []) : [];
  const abschnitte = einheitenFrei && abschnitteFrei ? (abschnitteQuery.data ?? []) : [];
  const einheitOptionen = buildEinheitOptions(einheiten, abschnitte);
  const einheitNameJe = new Map(einheiten.map((e) => [e.id, e.name]));
  /**
   * Besatzungsvorschlag aus der Einheit (D12): freie Kräfte der Einheit bis zum Soll, der Führer
   * der Einheit zuerst (nur mit Freigabe `einheiten` bekannt).
   */
  const fuehrerJe = new Map(einheiten.map((e) => [e.id, e.fuehrer_id ?? null]));
  const vorschlagFuer = (ef: EinsatzFahrzeug) =>
    besatzungVorschlag({
      kandidaten: besatzungKandidaten(personal, ef),
      crew: personal.filter((p) => p.fahrzeug_id === ef.id),
      soll: ef.soll_besatzung ?? null,
      fuehrerId: ef.einheit_id != null ? (fuehrerJe.get(ef.einheit_id) ?? null) : null,
    });
  const abschnittJe = abschnittDerEinheit(einheiten);
  const einheitName = (ef: EinsatzFahrzeug) =>
    ef.einheit_id != null ? (einheitNameJe.get(ef.einheit_id) ?? null) : null;
  const abschnittName = (ef: EinsatzFahrzeug) => {
    const a = ef.einheit_id != null ? abschnittJe.get(ef.einheit_id) : null;
    return a ? (a.name ?? `Abschnitt ${a.id}`) : null;
  };
  /**
   * Filterwerte aus den eigenen Zeilen; ohne jeden Wert kein Filterfeld (Muster Träger).
   * `feldOhneSpalte` (LLH-1276) für Spalten, die unter `xxl` der Breite weichen und deren Filter
   * von außen kommen kann.
   */
  const filterAus = (
    wert: (ef: EinsatzFahrzeug) => string | null,
    opts: { feldOhneSpalte?: boolean } = {},
  ) => {
    const werte = [...new Set(efs.map(wert).filter((w): w is string => !!w))]
      .sort((a, b) => a.localeCompare(b, 'de', { numeric: true }))
      .map((w) => ({ text: w, value: w }));
    return werte.length > 0
      ? { werte, trifft: (ef: EinsatzFahrzeug, w: string) => wert(ef) === w, ...opts }
      : undefined;
  };

  /** Sortierachse der Statusspalte: der FMS-Anker, sonst das Label. */
  const ankerJeStatus = new Map(stati.map((s) => [s.id, s.fms_anker]));
  /**
   * Der gemeinsame Bedienweg für Tabellen- und Kartenzweig; zwei Formen für dieselbe Handlung
   * liefen beim Umstellen einer der Stellen auseinander.
   */
  const statusDarstellung = statusWechsel.darstellungVon;
  const statusBedienungVon = statusWechsel.bedienungVon;
  const besatzungInhalt =
    nichtGefundenInhalt(personalQuery, {
      allgemein: 'Kräfte konnten nicht geladen werden',
    }) ?? 'Keine freien Kräfte';
  /** Personal frei, aber ohne Daten (LLH-1462): „—“ beim Laden, sonst der Abruffehler. */
  const besatzungUnbekannt =
    personalGesperrt || personalQuery.data !== undefined
      ? undefined
      : personalQuery.isError
        ? besatzungInhalt
        : '—';

  /**
   * Trägerfilter aus den eigenen Daten (Muster der Kräfteübersicht). `undefined`, wenn kein
   * Fahrzeug eine Trägerorganisation trägt — ein Filterfeld ohne Optionen wäre Rauschen. Folge: das
   * Feld erscheint erst mit dem ersten gepflegten Wert, nach dem Laden, mit kleiner Verschiebung in
   * der umbrechenden Werkzeugzeile. Gewollt: ein dauerhaft leeres Filterfeld sieht wie ein Werkzeug
   * aus und ist keins.
   *
   * Wie jedes Filterfeld steht es nur bei sichtbarer Spalte: unter `xxl` weicht `traeger` in den
   * Spaltenschalter (LFH-1149), und das Feld kommt erst mit der eingeblendeten Spalte zurück (wie
   * auf der Personalseite).
   */
  const traegerWerte = [
    ...new Set(efs.map((e) => e.traegerorganisation).filter((t): t is string => !!t)),
  ]
    .sort()
    .map((t) => ({ text: t, value: t }));
  const traegerFilter =
    traegerWerte.length > 0
      ? {
          werte: traegerWerte,
          trifft: (e: EinsatzFahrzeug, w: string) => e.traegerorganisation === w,
          // Wie der Abschnitt: die Kennzahl „nicht einsatzbereit“ der Kräfteübersicht führt mit
          // Abschnitt und Träger hierher (LLH-2431). Wiche der Filter mit der Spalte, zeigte die
          // Liste am Fükw mehr Fahrzeuge als die Zahl.
          feldOhneSpalte: true,
        }
      : undefined;

  /**
   * Spaltenregister der Fahrzeugseite, durch `spaltenFuer<EinsatzFahrzeug>()` geführt und nicht
   * annotiert: eine Annotation weitete die Schlüsselliterale auf `string`, und der Kartenplan nähme
   * jeden Tippfehler an.
   *
   * ── `abBreite` nur für lesende Spalten ──
   *
   * `abBreite` nimmt eine Spalte unter der Breite aus dem Bild; zurück holt sie nur der
   * Spaltenschalter. Schreibtragende Spalten (`status`, `bemerkung`, `aktionen`) bekommen deshalb
   * nie eins; soll eine weichen, dann über `spaltenAusVoreinstellung` — dann steht sie im
   * Spaltenschalter und im Zähler.
   *
   * ── Gemessen gegen 1440 (LFH-1149) ──
   *
   * `funkrufname` fließt (`mindestBreite`, LFH-523), alle übrigen tragen eine Zahlbreite; so passt
   * die Tabelle auf den Fükw-Schirm, auch wenn die Besatzung „Ist … · Soll …“ zeigt; die
   * Besatzung hält dabei eine Zeile (326 px für „unterbesetzt“ samt Ist und Soll). Den Rest
   * nimmt der Funkrufname: neben „ad-hoc“ und Auslöser trägt er bei 1440 rund 26 Zeichen in einer
   * Zeile, ein längerer bricht um (Entscheidung Ruben, 10.10.2026, damals 30 Zeichen; seit der
   * 90-px-Rail, LLH-2279, 26 px weniger). Unter `xxl`
   * weichen `typ`, `kennzeichen` und `traeger`, alle über den Spaltenschalter und im Zähler (wie
   * die Personalseite). `typ` weicht seit LLH-1079 Teil II (damals brachten „Entlassen“ und „⋯“
   * die Aktionsspalte auf 170 px): sonst blieben dem Funkrufnamen keine 30 Zeichen; den Typ trägt
   * der Funkrufname meist schon in seiner Kennzahl.
   *
   * Die Einheit-Spalte (LLH-1073, design.md D5, Entscheidungen 14.10.2026) bleibt bei 1440
   * sichtbar und schreibtragend (150 px, ein langes Einzelwort verbreitert sie). Damit der Funkrufname im Regelfall einzeilig bleibt,
   * trägt die Aktionsspalte nur noch den Menüauslöser („Entlassen“ ist sein erster Eintrag; Breite
   * je Dichte 82 / 102 / 124 px), und unter `xxl` weichen neben `typ` (seit LLH-1079 Teil II),
   * `kennzeichen` und `traeger` auch `abschnitt` (130 px, lesend; die Einheit nennt ihn mittelbar,
   * das Tableau gliedert nach ihm) und `seit` (90 px). Gemessen bei 1440 kompakt: Funkrufname
   * 358 px (Rail 90 px, LLH-2279), Zeile 45 px; ein Stamm-Name trägt rund 26 Zeichen in einer
   * Zeile, ein Ad-hoc-Name neben „ad-hoc“ rund 23. Einzeilig ist der Regelfall, keine harte Grenze: ein längerer Ad-hoc-Name und bei
   * 1366 schon kürzere Namen werden zweizeilig, ebenso eine Einheit mit langem Namen — beides
   * bricht an Wortgrenzen und ist kein Überlauf. Einheit, Status, Besatzung und Aktionen weichen
   * nie. Wer eine Breite ändert, misst neu
   * (`e2e/gate1-ueberlauf.spec.ts`, „Tabellen am Führungsarbeitsplatz“ und „Kräfte-Listen“).
   */
  const spalten = spaltenFuer<EinsatzFahrzeug>()([
    {
      title: 'Funkrufname',
      key: 'funkrufname',
      immerSichtbar: true,
      mindestBreite: 180,
      sortWert: (ef) => ef.funkrufname,
      suchText: (ef) => ef.funkrufname,
      // `wrap`: die Marken dürfen unter den Funkrufnamen rutschen, statt die Fließspalte über ihr
      // Maß zu drücken (wie `PersonenAnsicht`, LFH-975).
      // Steht die Spalte „Typ“ nicht (unter `xxl` oder per Hand verborgen), steht der Typ als zweite
      // Zeile darunter (LLH-1790, Spec `fahrzeug-bearbeitung`, „Typ eines Fahrzeugs in der Liste“);
      // steht sie, nur dort. Der Kartentitel nimmt dasselbe `render`: am Handy steht er in der Karte.
      render: (_, ef) => (
        <KennungMitZusatz
          kennung={
            <Stapel richtung="zeile" umbruch abstand="xs" ausrichten="mitte">
              {/* Funkrufname in Mono. */}
              <Kennung>{ef.funkrufname}</Kennung>
              {ef.ist_adhoc && <Marke>ad-hoc</Marke>}
              {/* Gekoppelt an eine Einwurf-Kennung (LLH-2091); dasselbe Wort wie die Quelle am
                  Marker der Lagekarte („Ortung · vor 3 min“). */}
              {(ef.ortung_gekoppelt || spiegelOrtung(ef)) && <Marke>Ortung</Marke>}
              {ef.ist_demo && <DemoMarke />}
            </Stapel>
          }
          zusatz={ef.fahrzeugtyp}
          ausSpalte="typ"
        />
      ),
    },
    {
      title: 'Typ',
      dataIndex: 'fahrzeugtyp',
      key: 'typ',
      width: 100,
      abBreite: 'xxl',
      sortWert: (ef) => ef.fahrzeugtyp,
      suchText: (ef) => ef.fahrzeugtyp,
      filter: filterAus((ef) => ef.fahrzeugtyp ?? null),
      render: (t) => t ?? '—',
    },
    ...(einheitenFrei
      ? [
          {
            // Schreibtragend, deshalb nie `abBreite` (D5); die Auswahl gruppiert nach Abschnitt.
            title: 'Einheit',
            key: 'einheit' as const,
            // 150 px als Vorgabe. Ein Name bricht an Wortgrenzen, nie mitten im Wort
            // (`EinheitAngabe`, Entscheidung 14.10.2026), und darf zweizeilig werden; ein langes
            // Einzelwort verbreitert die Spalte selbst („Betreuungsgruppe“ neben dem Stift 152 px,
            // „Verpflegungsgruppe“ 162 px). Über 157 px fehlen dem Funkrufnamen die 27 Zeichen
            // aus Gate 1 („Kräfte-Listen“).
            width: 150,
            sortWert: (ef: EinsatzFahrzeug) => einheitName(ef),
            suchText: (ef: EinsatzFahrzeug) => einheitName(ef),
            filter: filterAus(einheitName),
            render: (_: unknown, ef: EinsatzFahrzeug) => (
              <EinheitAngabe
                einsatzId={einsatzId}
                darfAnlegen
                kennung={ef.funkrufname}
                wert={ef.einheit_id ?? null}
                optionen={einheitOptionen}
                darfSchreiben={darfSchreiben}
                onSpeichern={(neu, alt) => saveEinheit(ef.id, neu, alt)}
              />
            ),
          },
          {
            title: 'Abschnitt',
            key: 'abschnitt' as const,
            width: 130,
            abBreite: 'xxl' as const,
            sortWert: (ef: EinsatzFahrzeug) => abschnittName(ef),
            filter: filterAus(abschnittName, { feldOhneSpalte: true }),
            render: (_: unknown, ef: EinsatzFahrzeug) => abschnittName(ef) ?? '—',
          },
        ]
      : []),
    {
      title: 'Status',
      key: 'status',
      width: 160,
      // Gefiltert wird über die Kategorie, nicht über `status_id`: die ID kommt aus dem
      // Mandantenkatalog und stimmte nicht mit den Gruppen derselben Achse überein.
      filter: {
        werte: KATEGORIE_WERTE,
        trifft: (ef, w) => kategorieVon(ef.status_kategorie) === w,
      },
      // Nach der FMS-Ziffer des Katalogs, ohne Ziffer nach dem Wort (Ziffern vor Wörtern); die
      // Kategorie bleibt die führende Achse (Gruppen).
      sortWert: (ef) => {
        const anker = ef.status_id != null ? ankerJeStatus.get(ef.status_id) : null;
        return anker ?? ef.status_label ?? null;
      },
      // Der Auslöser ist das Etikett, das Menü liegt im Portal — kein `Select`, dessen
      // Mindestbreite die 390-px-Karte sprengte. Der Deskriptor wird ganz gespreizt: würden
      // `optionen` und `onWaehlen` hier eigens gesetzt, könnten Tabelle und Karte unbemerkt
      // auseinanderlaufen.
      render: (_, ef) => (
        <StatusWahl
          darstellung={statusDarstellung(ef)}
          darfSchreiben={darfSchreiben}
          {...statusBedienungVon(ef)}
        />
      ),
    },
    {
      // Zeitpunkt des Status, wie in der Kräfteübersicht; ohne Wert „—“.
      title: 'Seit',
      key: 'seit',
      width: 90,
      abBreite: 'xxl',
      zahl: true,
      sortWert: (ef) => ef.status_seit,
      render: (_, ef) => (ef.status_seit ? zeitKurz(ef.status_seit, konventionen) : '—'),
    },
    {
      title: 'Besatzung',
      key: 'besatzung',
      // Urteil, Ist und Soll in EINER Zeile (LFH-1149): der randlose `Status` mit Formzeichen
      // (eon26eat) misst „▲ unterbesetzt“ 98 px, dazu Lücke 8 und „Ist 0/0/3//3 · Soll 0/1/8//9“
      // 196 px, mit Polster 326 px (CI-Schriftsatz, LLH-2044). 336 statt 344: seit der Rail 64 px
      // breit ist (LLH-2044), fehlten dem Funkrufnamen bei 1440 die 4 px für „ad-hoc“ und
      // „Details“ in seiner Zeile (`e2e/gate1-ueberlauf.spec.ts`, Fükw-Desktop).
      width: 336,
      // Nach der Ist-Stärke, wie das Abzeichen sie zählt.
      sortWert: (ef) => personal.filter((p) => p.fahrzeug_id === ef.id).length,
      render: (_, ef) =>
        personalGesperrt ? (
          <Typography.Text type="secondary" data-lfh="besatzung-sperre">
            {personalGesperrt}
          </Typography.Text>
        ) : personalQuery.data === undefined ? (
          // Liste noch nicht da (oder nicht abrufbar): unbekannt heißt „—“, nicht „nicht erfasst“.
          <Typography.Text type="secondary">—</Typography.Text>
        ) : (
          <BesatzungsStaerkeBadge
            crew={personal.filter((p) => p.fahrzeug_id === ef.id)}
            soll={ef.soll_besatzung ?? null}
            erfassen={
              darfSchreiben
                ? {
                    name: ef.funkrufname ?? 'Fahrzeug',
                    onOeffnen: () => setBesatzungAuftrag({ schluessel: ef.id }),
                  }
                : undefined
            }
          />
        ),
    },
    {
      title: 'Kennzeichen',
      dataIndex: 'kennzeichen',
      key: 'kennzeichen',
      width: 120,
      abBreite: 'xxl',
      sortWert: (ef) => ef.kennzeichen,
      suchText: (ef) => ef.kennzeichen,
      render: (t) => t ?? '—',
    },
    {
      title: 'Träger',
      dataIndex: 'traegerorganisation',
      key: 'traeger',
      width: 160,
      abBreite: 'xxl',
      sortWert: (ef) => ef.traegerorganisation,
      filter: traegerFilter,
      render: (t) => t ?? '—',
    },
    {
      // Weder Sortierung noch Filter (LLH-1096): eine Notiz in Freitext ist kein Vergleichswert;
      // gefunden wird sie über die Zeile, nicht über ihren Anfangsbuchstaben.
      title: 'Bemerkung',
      key: 'bemerkung',
      width: 200,
      render: (_, ef) => (
        <BemerkungZelle
          wert={ef.bemerkung}
          max={FAHRZEUG_BEMERKUNG_MAX}
          kennung={ef.funkrufname}
          darfSchreiben={darfSchreiben}
          // Die Zusage lässt die Zelle bis zur Antwort offen (`BemerkungZelle`, LFH-1077).
          onSpeichern={(val, { beimOeffnen }) => saveBemerkung(ef.id, val, beimOeffnen)}
        />
      ),
    },
    ...(darfSchreiben
      ? [
          {
            title: 'Aktionen',
            key: 'aktionen' as const,
            width: aktionenBreite,
            immerSichtbar: true,
            // Ab `md` rechts fixiert, die Aktion bleibt ohne Querscrollen im Bild (LLH-1789).
            amEnde: true as const,
            // Nur der Menüauslöser (Entscheidung 14.10.2026): Entlassen, Angaben, Stamm und
            // Stornieren stehen im Menü; Stornieren fragt im `<Modal>` nach (LLH-1079).
            render: (_: unknown, ef: EinsatzFahrzeug) => (
              <MenueAusloeser<ZeilenAktion>
                eintraege={zeilenEintraege(ef)}
                zugaenglicherName={`Weitere Aktionen zu ${ef.funkrufname}`}
                gesperrt={isZeileBusy(ef.id)}
                laeuft={isZeileBusy(ef.id)}
                onWahl={(aktion) => handleZeilenAktion(aktion, ef)}
              />
            ),
          },
        ]
      : []),
  ]);

  const ansichtWahl = (
    <Segmentleiste<FahrzeugeAnsicht>
      beschriftung="Ansicht"
      optionen={ANSICHT_OPTIONEN}
      wert={ansicht}
      onWechsel={setzeAnsicht}
    />
  );

  return (
    <EinsatzSeite
      dataUpdatedAt={gemeinsamerDatenstand(efQuery.dataUpdatedAt, personalQuery.dataUpdatedAt)}
      // Leer steht keine Null: die Startfläche sagt, dass nichts da ist (LLH-2640).
      meta={efQuery.isSuccess && efs.length > 0 ? `${efs.length} Fahrzeuge` : undefined}
      metaPlatzhalter="0 Fahrzeuge"
      // Die Stärke steht als Meta im Kopf, nicht als eigene Zeile über der Liste (LLH-1786, Change
      // `z137bgm5-seitenkopf-einzeilig` D2); sie hält ihre Breite beim Laden selbst.
      metaZusatz={
        <Verdichtungszeile
          einsatzId={einsatzId}
          pfad={kraefteuebersichtPfad(einsatzId)}
          form={handy ? 'kurz' : 'meta'}
          fahrzeugzahl={false}
          // Am Handschirm nennen die Gruppenköpfe der Karten die Aufteilung (LLH-1786).
          aufteilung={!istSchmal}
        />
      }
      titel={modulName('fahrzeuge')}
      breadcrumb={
        <Breadcrumb
          items={[
            { title: <Link to="/einsaetze">Einsätze</Link> },
            { title: einsatz.bezeichnung },
            { title: modulName('fahrzeuge') },
          ]}
        />
      }
      // Der Kopf ÖFFNET nur (LFH-983): disponiert wird im Dialog, nie schon beim Auswählen.
      weitere={{
        name: 'Weitere Aktionen zu den Fahrzeugen',
        eintraege: [
          ...(darfSchreiben && istSchmal
            ? [{ key: 'adhoc', label: 'Ad-hoc-Fahrzeug', onWahl: () => setAdhocOffen(true) }]
            : []),
          // Der Weg aus der Verdichtung, samt Stärke: Neben Zahl, Stand und Filter hat sie bei 360 px
          // keinen Platz.
          ...(handy && !istSprungGesperrt('kraefteuebersicht', freigabenQuery.data)
            ? [
                {
                  key: 'kraefte',
                  label: personalQuery.data
                    ? `${modulName('kraefteuebersicht')} · Stärke ${staerkeText(verdichte(personalQuery.data, [], []).staerke)}`
                    : modulName('kraefteuebersicht'),
                  onWahl: () => void navigate(kraefteuebersichtPfad(einsatzId)),
                },
              ]
            : []),
        ],
      }}
      haupt={
        darfSchreiben && (
          <Button type="primary" onClick={() => setDisponierenOffen(true)}>
            Fahrzeuge disponieren
          </Button>
        )
      }
      aktionen={(haupt) => (
        <>
          {/* Der Umschalter steht auch ohne Schreibrecht: lesen kann jeder beide Ansichten. Am
              Handschirm hinter „Filter (n)“ (LLH-1786, Change `z137bgm5-seitenkopf-einzeilig`
              D5), samt Sortierung und Status der Liste. */}
          {hasFilterKnopf ? (
            <FilterKnopf
              ref={filterKnopfRef}
              offen={filterOffen}
              onWechsel={setFilterOffen}
              // Im neuen Rahmen zählt nur, was Fahrzeuge verbirgt; das Tableau zeigt alle.
              zahl={ansicht === 'liste' ? listenFilterZahl : Number(handy === null)}
              steuert={FILTERFLAECHE_ID}
            />
          ) : (
            ansichtWahl
          )}
          {haupt}
          {/* Am Handschirm steht genau eine Erfassung sichtbar (`frontend/AGENTS.md`,
              „Nebenwege im Kopf“); die zweite geht hinter „Weitere“ (LLH-1786). */}
          {darfSchreiben && !istSchmal && (
            <Button onClick={() => setAdhocOffen(true)}>Ad-hoc-Fahrzeug</Button>
          )}
        </>
      )}
      hinweis={
        nurAnsicht ||
        rueckgaengigFehler != null ||
        besatzungRueckOhneZeile != null ||
        ausgelassenText != null ? (
          <>
            <SeitenHinweise
              rechteText={einsatzRechteGrund(einsatz, 'fahrzeuge')}
              rechteFehlt={nurAnsicht}
              fehler={rueckgaengigFehler ?? besatzungRueckOhneZeile}
              fehlerTitel="Nicht zurückgenommen"
              fehlerFallback="Rückgängig fehlgeschlagen"
            />
            {ausgelassenText != null && (
              <Alert
                type="warning"
                showIcon
                closable
                message={ausgelassenText}
                onClose={() => setAusgelassenText(null)}
              />
            )}
          </>
        ) : null
      }
    >
      {/* `karte.titel` trägt bewusst kein `ziel`: `fahrzeugePfad` ist eine
          Query-Param-Selektion auf diese Seite, der Link zeigte auf sich selbst. Tastaturziele
          der Karte sind Statuswahl und ⋮ (eine Primäraktion trägt sie seit LLH-1722 nicht); eine
          Karte im Nur-Lese-Modus hat unter `md` kein fokussierbares Element.

          `zufluss` bleibt `sammelbanner`: der Status wird in der Zeile gewechselt, eigen wie
          fremd über eine Invalidierung. */}

      {/* Der Statuskatalog trägt die Auswahlliste jeder Statuszelle. Fällt er aus, wäre der
          Statuswechsel lautlos unmöglich; die Meldung steht deshalb über der Tabelle.

          An `darfSchreiben` gekoppelt: wer nur liest, sieht `StatusBadge` aus den Zeilendaten
          und verliert nichts. */}
      {darfSchreiben && (statusQuery.isError || statusFehler.gescheitert) && (
        <div style={{ marginBottom: token.margin }}>
          <SeitenFehler
            text="Statuskatalog konnte nicht geladen werden — Statuswechsel derzeit nicht möglich"
            ursache={statusFehler.fehler}
            laedt={statusFehler.laedt}
            onWiederholen={() => void statusQuery.refetch()}
          />
        </div>
      )}

      {/* Der Listenfehler tauscht die Datensicht aus: `Datensicht` führt den Kartenzweig an
          `Liste`, und `ListeProps` kennt keinen Fehlerbegriff. Ohne diese Weiche behauptete
          „Noch keine Fahrzeuge disponiert" eine leere Disposition, wenn bloß die Verbindung
          abgerissen ist. */}
      {listeGescheitert ? (
        <SeitenFehler
          text="Disponierte Fahrzeuge konnten nicht geladen werden"
          ursache={efFehler.fehler}
          laedt={efFehler.laedt}
          onWiederholen={() => void efQuery.refetch()}
        />
      ) : (
        <>
          {standVeraltet && (
            <SeitenStandVeraltet
              deckt={[einsatzKeys.fahrzeuge(einsatzId)]}
              onWiederholen={() => void efQuery.refetch()}
            />
          )}
          <DeeplinkHinweis lage={deeplinkHinweis} sache="Fahrzeug" />
          {hasFilterKnopf && filterOffen && (
            <div id={FILTERFLAECHE_ID} style={{ marginBlockEnd: token.marginSM }}>
              {ansichtWahl}
            </div>
          )}
          {handy !== null && ansicht === 'tableau' && (
            <GesetzteWahlen
              gesetzt={[
                {
                  text: `Ansicht: ${ANSICHT_OPTIONEN.find((o) => o.wert === ansicht)!.label}`,
                  onAufheben: () => setzeAnsicht('liste'),
                  isEinschraenkung: false,
                },
              ]}
              knopfRef={filterKnopfRef}
            />
          )}
          {leerGeladen && ansicht === 'tableau' ? (
            // Das leere Tableau zeigt dieselbe Startfläche wie die Liste (LLH-2640).
            anfang
          ) : ansicht === 'tableau' ? (
            <FmsTableau
              fahrzeuge={efs}
              katalog={stati}
              einheiten={einheitenFrei ? (einheitenQuery.data ?? null) : null}
              // Nur ohne Daten: scheitert bloß ein Refetch, steht die bekannte Gliederung weiter
              // da. Ohne Freigabe sagt der Hinweis ebenfalls, warum ungegliedert.
              // Gesperrt nennt der Hinweis das Modul (LLH-1462), nur ein Ausfall heißt „nicht
              // abrufbar“.
              einheitenHinweis={
                freigabenQuery.isSuccess && !einheitenFrei
                  ? `${MODUL_EINHEITEN_GESPERRT} · Fahrzeuge ohne Gliederung`
                  : einheitenFehler.gescheitert
                    ? 'Einheiten nicht abrufbar — Fahrzeuge ohne Gliederung'
                    : undefined
              }
              darfSchreiben={darfSchreiben}
              bedienungVon={statusBedienungVon}
              zeilenFehler={(f) => zeilen.grund(f.id)}
              // Ein neuer Versuch nach gescheiterten Einheiten lässt das ungegliederte Tableau stehen.
              ladend={
                efQuery.isLoading ||
                freigabenQuery.isLoading ||
                (einheitenQuery.isLoading && !einheitenFehler.gescheitert)
              }
            />
          ) : (
            <Datensicht
              wahlenVerborgen={hasFilterKnopf && !filterOffen}
              filterKnopfRef={filterKnopfRef}
              onFilterZahl={setListenFilterZahl}
              bezeichnung="Fahrzeuge im Einsatz"
              spalten={spalten}
              daten={efs}
              zeilenSchluessel="id"
              ladend={efQuery.isLoading}
              // Leer steht die Startfläche, nicht ein Leertext (LLH-2640).
              anfang={anfang}
              suche={{ platzhalter: 'Funkrufname, Typ, Kennzeichen' }}
              // Der EINE Sperrgrund, solange eine Angabe einen Entwurf hat (LLH-1480).
              werkzeuge={<OffeneBearbeitungGrundZeile />}
              mehrzahl="Fahrzeugen"
              gedaechtnis={gedaechtnis}
              sprungziel={sprungziel}
              spaltenAusVoreinstellung={['bemerkung']}
              zeilenFehler={(f) => zeilen.grund(f.id)}
              gruppen={{
                // Die Aufteilung steht schon als Meta im Kopf (LLH-1786): kein zweiter Streifen.
                zaehler: false,
                schluessel: (ef) => kategorieVon(ef.status_kategorie),
                etikett: kategorieEtikett,
                reihenfolge: KATEGORIE_REIHENFOLGE,
                // Die Gruppenköpfe stehen direkt unter dem Seitentitel (h1).
                unterEbene: 1,
              }}
              zeilenKlasse={(r) => (r.id === highlightId ? 'zeile-hervorgehoben' : undefined)}
              // Besatzung und Beladung je Fahrzeug eingeklappt, über den beschrifteten Auslöser in
              // Tabelle UND Karte aufklappbar (LFH-697); die Ist/Soll-Stärke steht dauerhaft in der
              // Besatzungs-Spalte bzw. im Sekundärfeld. Das Etikett „Details“ deckt beide Blöcke
              // und ist kürzer als „Besatzung“: ein längeres riss die Zeile bei 1440 px
              // (LLH-1255, `e2e/gate1-ueberlauf.spec.ts`, Fükw-Desktop).
              //
              // Gemerkte Karten und Zellen zeichnen den Bereich nur neu, wenn `aufklappen` ein neues
              // Objekt ist (es steht in der Garnitur). Die Besatzungsfehler kommen wie `personal`
              // allein über diesen Abschluss: wer das Objekt einmal merkt, nimmt die Gründe in die
              // Abhängigkeiten, sonst blieben ein neuer und ein geräumter Grund unsichtbar.
              aufklappen={{
                etikett: 'Details',
                zugaenglicherName: (ef) => `Details zu ${ef.funkrufname}`,
                oeffnen: besatzungAuftrag,
                inhalt: (ef) => (
                  <>
                    <BesatzungsBlock
                      fokus={besatzungAuftrag?.schluessel === ef.id ? besatzungAuftrag : null}
                      onFokus={() => setBesatzungAuftrag(null)}
                      einsatzId={einsatzId}
                      ef={ef}
                      personal={personal}
                      darfSchreiben={darfSchreiben}
                      freiInhalt={besatzungInhalt}
                      onZuordnen={(epId) => besatzungZuMutation.mutate({ efId: ef.id, epId })}
                      onAnlegen={(name) => besatzungAdhoc(ef.id, name)}
                      onFreigeben={(epId) => {
                        const person = personal.find((p) => p.id === epId);
                        if (person) besatzungFreiMutation.mutate({ efId: ef.id, person });
                      }}
                      crewZeilen={besatzungHalten.rows.filter((z) => z.p.fahrzeug_id === ef.id)}
                      laeuft={(epId) => besatzungLaufend.has(epId)}
                      onZurueck={(p) => {
                        // Derselbe Rückweg wie im Hinweis: der schließt sich (Review LLH-1924).
                        schliesseRueckgaengig(message);
                        besatzungZurueckMutation.mutate({ efId: ef.id, epId: p.id });
                      }}
                      haltenProps={besatzungHalten.rootProps}
                      zuordnenFehler={zuordnenFehler.grund(ef.id)}
                      freigebenFehler={freigebenFehler.grund}
                      gesperrt={personalGesperrt}
                      unbekannt={besatzungUnbekannt}
                      uebernehmen={
                        ef.einheit_id != null
                          ? {
                              kandidaten: besatzungKandidaten(personal, ef).length,
                              onOeffnen: () =>
                                setUebernehmenFuer({
                                  fahrzeug: ef,
                                  vorgewaehlt: vorschlagFuer(ef).vorgewaehlt,
                                }),
                            }
                          : null
                      }
                    />
                    {materialFreigabe != null && (
                      <div
                        data-lfh="beladung-block"
                        style={{ paddingLeft: token.paddingSM, marginTop: token.margin }}
                      >
                        <MaterialAmOrt
                          einsatzId={einsatzId}
                          ort={{ art: 'fahrzeug', id: ef.id }}
                          posten={
                            materialFrei
                              ? (materialQuery.data ?? []).filter(
                                  (em) => em.einsatz_fahrzeug_id === ef.id,
                                )
                              : null
                          }
                          angebot={materialQuery}
                          darfSchreiben={darfSchreiben}
                          materialFrei={materialFrei}
                          titel="Beladung"
                          loesenText="Vom Fahrzeug lösen"
                          leerText="Keine Beladung"
                        />
                      </div>
                    )}
                  </>
                ),
              }}
              karte={{
                art: 'plan',
                titel: { spalte: 'funkrufname' },
                // Nicht das `render` der Statusspalte — der Slot nimmt die Vertragsachse als
                // Deskriptor. Beide Zweige tragen dieselbe Darstellung und denselben Bedienweg; die
                // Mandantenfarbe geht über `statusBedienung.farbe` mit und steht auf Rand und Text,
                // nie auf der Fläche.
                status: (ef) => statusDarstellung(ef),
                // Der Bedienweg sitzt am `status`-Slot, nie am `aktion`-Slot (`frontend/AGENTS.md`,
                // „Statuswechsel in Kräfte-Listen“).
                statusBedienung: (ef) => (darfSchreiben ? statusBedienungVon(ef) : null),
                // Einheit und Seit aus denselben Zellen (D5). Den Typ trägt der Titel (LLH-1790).
                sekundaer: einheitenFrei ? ['einheit', 'seit', 'besatzung'] : ['seit', 'besatzung'],
                // Keine Primäraktion: „Entlassen“ ist nie Hauptaktion einer Karte (LLH-1722, Spec
                // `fahrzeug-bearbeitung`); es steht wie in der Tabelle zuerst im Menü.
                weitere: darfSchreiben
                  ? {
                      eintraege: (ef) => zeilenEintraege(ef),
                      zugaenglicherName: (ef) => `Weitere Aktionen zu ${ef.funkrufname}`,
                      laeuft: (ef) => isZeileBusy(ef.id),
                      onWahl: (aktion, ef) => handleZeilenAktion(aktion as ZeilenAktion, ef),
                    }
                  : undefined,
              }}
            />
          )}
          {/* Erwartete Rufnamen aus Zusagen, getrennt vom Tableau (LLH-2295 D1/D3). */}
          <ErwartetBlock einsatzId={einsatzId} lesart="rufname" />
          {/* Unter beiden Ansichten: das Tableau zeigt nur aktive Fahrzeuge, der Nachweis bleibt
              erreichbar (Spec `kraefte-entlassung`). */}
          <EntlassenBlock
            titel="Entlassen"
            endeWort="entlassen"
            eintraege={entlassene.map((ef) => ({
              id: ef.id,
              name: ef.funkrufname,
              zusatz: ef.fahrzeugtyp,
              beendetAt: ef.beendet_at,
              ruecknahmeBis: darfSchreiben ? ruecknahmeVon(ef) : null,
            }))}
            ruecknahme={{
              onKlick: (efId) => {
                const ef = entlassene.find((x) => x.id === efId);
                if (ef) rueckgaengigMutation.mutate({ efId, name: ef.funkrufname, ausZeile: true });
              },
              laeuft: (efId) =>
                rueckgaengigMutation.isPending && rueckgaengigMutation.variables?.efId === efId,
            }}
            aktion={
              darfSchreiben
                ? {
                    etikett: 'Erneut disponieren',
                    onKlick: (efId) => reaktivierenMutation.mutate(efId),
                    laeuft: (efId) =>
                      reaktivierenMutation.isPending && reaktivierenMutation.variables === efId,
                  }
                : undefined
            }
            fehler={(efId) => zeilen.grund(efId)}
          />
        </>
      )}

      {/* Die Rückfrage vor dem Unumkehrbaren steht als `<Modal>`, nicht im Menü (LFH-683). Sie
          nennt ihr Fahrzeug und schließt, wenn die Zeile entfällt. */}
      <Modal
        open={stornoFuer !== null && efs.some((ef) => ef.id === stornoFuer.id)}
        title={stornoFuer ? `${stornoFuer.name} stornieren?` : undefined}
        onCancel={() => {
          if (isNewGestureStorno()) setStornoFuer(null);
        }}
        destroyOnHidden
        footer={
          <Knopfreihe fuss>
            <Button
              onClick={() => {
                if (isNewGestureStorno()) setStornoFuer(null);
              }}
            >
              Abbrechen
            </Button>
            <Button
              danger
              onClick={() => {
                if (!stornoFuer || !isNewGestureStorno()) return;
                setStornoFuer(null);
                stornierenMutation.mutate(stornoFuer.id);
              }}
            >
              Stornieren
            </Button>
          </Knopfreihe>
        }
      >
        Das Fahrzeug erscheint danach in keiner Liste und keinem Nachweis.
      </Modal>

      {/* Fahrzeuge aus dem Stamm disponieren: mehrere in einem Absenden, optional in eine Einheit
          (LLH-1100), im Serienmodus: eine Einheit nach der anderen. */}
      <FahrzeugeDisponierenModal
        offen={disponierenOffen}
        einsatzId={einsatzId}
        einsatz={einsatz}
        serie
        onSchliessen={() => setDisponierenOffen(false)}
      />

      {/* Weg der Startfläche (LLH-2640): mit gewählter Vorlage weiter auf „Aus Vorlage“. */}
      {vorlagenWeg.bildbar && (
        <EinheitBildenDialog
          einsatzId={einsatzId}
          einsatz={einsatz}
          offen={bildenOffen}
          onSchliessen={() => setBildenOffen(false)}
        />
      )}

      {/* Ad-hoc-Disposition als Schnellerfassung.

          Serienmodus, weil der Regelfall eine Menge ist: trifft eine fremde Einheit ein, werden
          ihre Fahrzeuge nacheinander erfasst. `Trägerorganisation` und `Fahrzeugtyp` überleben
          das Speichern (`uebernahme`) — beim Zug einer Einheit ist der Träger für alle gleich
          und der Typ oft auch.

          Feldbudget: vier sichtbare Felder, `OPTA` liegt unter „Weitere Angaben" — bei einem
          ad-hoc erfassten Fremdfahrzeug meist unbekannt, während Funkrufname, Typ, Träger und
          Kennzeichen ablesbar sind. Den Feldsatz teilt der Dialog „Angaben ändern“
          (`AdhocFahrzeugFelder`, dort mit `forceRender`, Grenzen und Klappteil). */}
      <ErfassungsModal<AdhocEingabe>
        offen={adhocOffen}
        titel="Ad-hoc-Fahrzeug disponieren"
        form={form}
        erfassenText="Disponieren"
        serie
        uebernahme={['traegerorganisation', 'fahrzeugtyp']}
        laeuft={adhocMutation.isPending}
        speicherung={adhocMutation}
        speicherFehlerTitel="Nicht disponiert"
        speicherFehlerFallback="Disponieren fehlgeschlagen"
        // `mutateAsync`, nicht `mutate`: die Hülle darf die Felder nur leeren, wenn der Datensatz
        // ankam. Den Grund zeigt die Hülle über `speicherung`.
        onErfassen={(w) => adhocMutation.mutateAsync(w)}
        onPruefungGescheitert={(felder) => {
          if (hasFehlerIn(ADHOC_WEITERE, felder)) setAdhocWeitereOffen(true);
        }}
        onFertig={() => setAdhocOffen(false)}
        onAbbrechen={() => setAdhocOffen(false)}
      >
        <AdhocFahrzeugFelder
          weitere={ADHOC_WEITERE}
          weitereOffen={adhocWeitereOffen}
          onWeitereOffen={setAdhocWeitereOffen}
        />
      </ErfassungsModal>

      {/* Angaben eines Ad-hoc-Fahrzeugs ändern (design.md D7), geöffnet aus dem Zeilenmenü. */}
      <FahrzeugAngabenDialog
        einsatzId={einsatzId}
        fahrzeug={angabenFuer}
        onSchliessen={() => setAngabenFuer(null)}
      />

      {/* Ortung koppeln (LLH-2091), geöffnet aus dem Zeilenmenü. */}
      <OrtungKoppelnDialog
        einsatzId={einsatzId}
        fahrzeug={ortungFuer}
        onSchliessen={() => setOrtungFuer(null)}
      />

      {/* Ein Fahrzeug als eigene Einheit führen (D9), geöffnet aus dem Zeilenmenü; der Abschnitt
          nur mit Freigabe der Einsatzabschnitte. */}
      <EigeneEinheitDialog
        einsatzId={einsatzId}
        fahrzeug={einheitFuer}
        personal={personal}
        abschnitte={einheitenFrei && abschnitteFrei ? abschnitte : null}
        besatzungUnbekannt={personalGesperrt ?? besatzungUnbekannt}
        onSchliessen={() => setEinheitFuer(null)}
      />

      {/* Personal der Einheit als Besatzung übernehmen (D12), geöffnet im Besatzungsblock. */}
      <BesatzungUebernehmenDialog
        einsatzId={einsatzId}
        auftrag={uebernehmenFuer}
        personal={personal}
        fuehrerId={
          uebernehmenFuer?.fahrzeug.einheit_id != null
            ? (fuehrerJe.get(uebernehmenFuer.fahrzeug.einheit_id) ?? null)
            : null
        }
        onSchliessen={() => setUebernehmenFuer(null)}
      />
    </EinsatzSeite>
  );
}
