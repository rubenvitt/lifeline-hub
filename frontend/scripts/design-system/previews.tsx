/**
 * Vorschauen des Design Systems aus den ECHTEN Bausteinen (design.md D4): jede Vorschau wird mit
 * `react-dom/server` im antd-Theme der App gerendert (`antdThema`, dieselbe Quelle wie der
 * `ConfigProvider` in `theme/ThemeModeProvider.tsx`), Nacht über Tag, Dichte `kompakt`. Das CSS
 * kommt aus antds CSS-in-JS (`extractStyle`) und den Stilen der App (`theme/rollen.css`,
 * `theme/sprache.css`, `index.css`); die Rollen schalten per `data-theme` am Abschnitt, wie in
 * der App am `<html>`.
 *
 * Ein Zustand, den nur eine Bedienung erreicht (die offene `InlineAngabe`), wird im jsdom des
 * Vitest-Laufs mit `react-dom/client` gerendert und angeklickt. Das CSS kommt auch dann aus dem
 * Cache (`mock="server"` hängt nichts ins Dokument), aber nur, solange der Baum hängt: cssinjs
 * räumt einen Eintrag ab, sobald sein letzter Nutzer aushängt (`useGlobalCache`). Deshalb liest
 * `renderPreview` das CSS vor dem Aushängen. Die Variablenklasse ist je Thema fest
 * (`css-var-nacht`, `css-var-tag`; antd setzt den Schlüssel selbst als Klasse) statt antds
 * `css-var-<useId>`, dessen Wert im Client-Render an einem Zähler des Prozesses hängt.
 *
 * Nachbauten in HTML gibt es nicht: sie drifteten. Kombinationen aus Text und Grund sind die der
 * Bausteine, also von deren Kontrast-Tests gedeckt.
 */
import { act, useId, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import { createRoot } from 'react-dom/client';
import { createCache, extractStyle, StyleProvider } from '@ant-design/cssinjs';
import { QueryClient, QueryClientProvider, type QueryKey } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { Alert, Breadcrumb, Button, Col, ConfigProvider, Form, Input, Row, Segmented } from 'antd';
import deDE from 'antd/locale/de_DE';
import {
  antdKaestchen,
  antdKlappkopf,
  antdKnopf,
  antdOptionsknopf,
  antdThema,
  rahmenFarben,
  type Dichte,
} from '../../src/theme/tokens';
import { rollenFarbe, statusKategorie, warnstufeBalkenFarbe } from '../../src/theme/statusFarben';
import type { Sichtungskategorie, Verletzung } from '../../src/api/types';
import { createMemoryRouter, Link, MemoryRouter, RouterProvider } from 'react-router';
import {
  AlarmZeile,
  Augenbraue,
  BearbeitbaresPaneel,
  DashboardFlaeche,
  DashboardPaneel,
  Datenfeld,
  DatenfeldEingabe,
  Datenraster,
  Feld,
  FeldFehler,
  Formularpaneel,
  GliederungsPaneel,
  Kennzahl,
  Kennzahlenband,
  KlappBand,
  ListenAbschnitt,
  ListenPaneel,
  listenZeileStil,
  MatrixPaneel,
  MetaZeile,
  Paneel,
  PaneelZeile,
  PaneelZustand,
  Sammelbanner,
  SegmentFeld,
  Segmentleiste,
  Marke,
  Stapel,
  Knopfreihe,
  Status,
  StatusBlock,
  StatusKnopf,
  StatusZelle,
  StromPaneel,
  Textstufe,
  UebungsBand,
  UebungsMarke,
  VerteilungsPaneel,
  WarnstufenHinweis,
  Zeitachseneintrag,
  useRollen,
  schriftStil,
} from '../../src/components/instrument';
import { GrossKennzahl, GrossZeile, GrossZeilen } from '../../src/components/grossbild';
import SichtungsTag from '../../src/components/SichtungsTag';
import BreiteHalten from '../../src/components/BreiteHalten';
import { InlineAngabe } from '../../src/components/InlineAngabe';
import FunkUndTelefon from '../../src/components/FunkUndTelefon';
import { VerbindungenAngabe } from '../../src/components/VerbindungenFeld';
import type { KommunikationsVerbindung } from '../../src/api/types';
import { OffeneBearbeitungProvider } from '../../src/components/offeneBearbeitung';
import { useSpeicherLeiste } from '../../src/components/speicherLeiste';
import SpeicherKnopf from '../../src/components/SpeicherKnopf';
import { AenderungsstandProvider } from '../../src/components/aenderungsstand';
import DokumentEntwurf from '../../src/entwurf/DokumentEntwurf';
import { VORLAGEN } from '../../src/befehle/vorlagen';
import StammdatenFeld, { type Vorschlagsquelle } from '../../src/components/StammdatenFeld';
import KatalogTabelle from '../../src/components/KatalogTabelle';
import { Select } from '../../src/components/Select';
import { ZeilenMenueAusloeser } from '../../src/components/ZeilenMenueAusloeser';
import type { WeitereAktionen } from '../../src/components/Datensicht';
import { ErfassungsModal } from '../../src/components/Erfassung';
import {
  SeitenFehler,
  SeitenLeer,
  SeitenSkeleton,
  SeitenStandVeraltet,
  StandVeraltetHinweis,
} from '../../src/components/SeitenZustand';
import { RechteHinweis, SpeicherFehler } from '../../src/components/SpeicherHinweis';
import { StornoBanner } from '../../src/components/StornoBanner';
import { EINSATZ_ABGESCHLOSSEN, MODUL_PERSONAL_GESPERRT } from '../../src/components/nurAnsicht';
import EinsatzSeite from '../../src/components/EinsatzSeite';
import { ThemeModusFest } from '../../src/theme/ThemeModeProvider';
import IconRail from '../../src/einsatz/IconRail';
import ModulPanel from '../../src/einsatz/ModulPanel';
import { kategorien, moduleNachKategorie, modulRegistry } from '../../src/einsatz/modulRegistry';
import { sprungmarkenNachKategorie } from '../../src/einsatz/sprungmarken';
import type { ModulFreigaben } from '../../src/api/types';
import { ApiError, NetzFehler } from '../../src/api/client';
import {
  IconHierarchie,
  IconLagerhalle,
  IconPlus,
  IconPunkteSenkrecht,
  IconStift,
} from '../../src/icons';
import { SeitenAnfang, type SeitenAnfangEinstieg } from '../../src/components/SeitenAnfang';
import type { ListenGedaechtnis } from '../../src/components/listenGedaechtnis';
import { AnzeigeKonventionenProvider } from '../../src/anzeige/AnzeigeKonventionenContext';
import ZeitAnzeige from '../../src/anzeige/ZeitAnzeige';
import { ZeitpunktEingabe } from '../../src/anzeige/ZeitpunktEingabe';
import { Ortsfeld } from '../../src/anzeige/Ortsfeld';
import type { OrtSucheAntwort } from '../../src/api/karteOrtSuche';
import type { OrtVorschau } from '../../src/api/ortVorschau';
import { einsatzKeys } from '../../src/api/queryKeys';
import AlarmZone from '../../src/alarm/AlarmZone';
import { zoneSetzen, type ZonenEintrag } from '../../src/alarm/alarmZoneSpeicher';
import EingaengeKnopf from '../../src/alarm/EingaengeKnopf';
import Eingangsband from '../../src/alarm/Eingangsband';
import SichtungsWahl from '../../src/personen/SichtungsWahl';
import Koerperschema from '../../src/personen/koerperschema/Koerperschema';
import EinsatzZeichen from '../../src/zeichen/EinsatzZeichen';
import { useZeichenTheme } from '../../src/zeichen/useZeichenTheme';
import EinheitZeichen, { FahrzeugZeichen } from '../../src/kraefte/EinheitZeichen';
import { baueTzProps, schadenTz, type TzProps } from '../../src/pages/lagekarte/taktischesZeichen';
import Geheimfeld from '../../src/components/Geheimfeld';
import {
  Ablesungsband,
  Ablesungslinie,
  Bezugslinie,
  Bilanz,
  Diagramm,
  Grundlinie,
  JetztLinie,
  Punktmarke,
  Saeulen,
  Spannenbalken,
  Verlaufspfad,
  Wasserfall,
  Zeitachse,
  bandAn,
  naechsterPunkt,
  saeulenGeometrie,
  spannenGeometrie,
  stufenPfad,
  wertskala,
  zeileAn,
} from '../../src/components/instrument/diagramm';
import type {
  BilanzTon,
  Bilanzschritt,
  WasserfallZeile,
} from '../../src/components/instrument/diagramm';
import { anlassVerlaufFarbe, bilanzFarbe, vorgangsPhaseFarbe } from '../../src/theme/statusFarben';
import type { AdapterGeheimnisAnzeige } from '../../src/api/types';

/** Die Vorschauen zeigen die Stufe des Fükw, des primären Kontexts. */
const DICHTE: Dichte = 'kompakt';

export interface PreviewSpec {
  /** Ordner unter `components/` und Titel der Karte. */
  name: string;
  title: string;
  group: string;
  /**
   * Höhe der Karte in px (Nacht und Tag untereinander): gemessene Inhaltshöhe bei 720 px Breite mit
   * den Schriften plus etwa 16 px (19.10.2026, Chromium). Die Karte scrollt nicht; wächst der
   * Inhalt, neu messen.
   */
  height: number;
  /** Quelldatei relativ zu `frontend/src/`, aus deren JSDoc die README entsteht. */
  source: string;
  /** Zeile, vor der der JSDoc-Block steht; ohne Anker der erste Block der Datei. */
  docAnchor?: string;
  /** Statt JSDoc: die Regel aus `frontend/AGENTS.md` (Spiegelstrich mit diesem fetten Kopf). */
  ruleHead?: string;
  /** Weitere Quelle (relativ zu `frontend/src/`), deren erster JSDoc-Absatz die README ergänzt. */
  moreDoc?: string;
  /**
   * Regeln aus `frontend/AGENTS.md` (Spiegelstriche mit diesem fetten Kopf), die nur diese Karte
   * betreffen: sie stehen in der README der Karte statt in der README des Design Systems.
   */
  regeln?: readonly string[];
  /**
   * Stile, die der Baustein selbst importiert (relativ zu `frontend/src/`): der Rahmen trägt sonst
   * nur `theme/rollen.css`, `theme/sprache.css` und `index.css` (`generate.tsx`, `appCss`).
   */
  styles?: readonly string[];
  content: () => ReactNode;
  /** Bedienung nach dem Render; macht die Vorschau zu einem Client-Render im jsdom. */
  interact?: (container: HTMLElement) => Promise<void>;
  /**
   * Client-Render im jsdom ohne Bedienung: für Bausteine, die den Viewport lesen
   * (`useViewport` hat keinen Server-Stand, `renderToString` bräche ab) oder ein Portal öffnen.
   */
  client?: true;
}

const nichts = () => undefined;

function InlineAngabeBeispiel({ etikett, wert }: { etikett: string; wert: string }) {
  const [gespeichert, setGespeichert] = useState(wert);
  return (
    <InlineAngabe<string>
      etikett={etikett}
      wert={gespeichert}
      anzeige={gespeichert}
      leer={(w) => w.trim() === ''}
      darfSchreiben
      eingabe={({ feld, value, onChange }) => (
        <Input {...feld} value={value} onChange={(e) => onChange(e.target.value)} />
      )}
      onSpeichern={async (neu) => setGespeichert(neu)}
    />
  );
}

const BEISPIEL_VERBINDUNGEN: KommunikationsVerbindung[] = [
  { id: 1, mittel: 'mobil', wert: '0170 1234567', hinweis: 'Zugführer' },
  { id: 2, mittel: 'festnetz', wert: '05141 9930' },
  { id: 3, mittel: 'email', wert: 'ea-nord@example.org' },
];

function VerbindungenBeispiel() {
  const [liste, setListe] = useState<KommunikationsVerbindung[]>(BEISPIEL_VERBINDUNGEN);
  return (
    <VerbindungenAngabe
      etikett="Telefon und weitere Verbindungen"
      verbindungen={liste}
      darfSchreiben
      onSpeichern={async (neu) => setListe(neu.map((v, i) => ({ id: i + 1, ...v })))}
    />
  );
}

/**
 * Zwei Paneele einer Ansicht unter EINEM Merker; „Funk“ wird in `interact` geöffnet, „Telefon“
 * steht dann gesperrt mit Grund. Der Merker hängt die Rückfrage vor dem Verlassen ein, und die
 * braucht einen Data Router (`useBlocker`).
 */
function BearbeitbaresPaneelBeispiel() {
  const [router] = useState(() =>
    createMemoryRouter([
      {
        path: '*',
        element: (
          <OffeneBearbeitungProvider>
            <div className="ds-stapel">
              <BearbeitbaresPaneel<{ rufname: string; kanal: string }>
                titel="Funk"
                ueberschrift="h3"
                datensatz={{ geaendert_at: '2026-10-22 10:00:00' }}
                werte={{ rufname: 'Florian Celle 1-46-1', kanal: '41' }}
                felder={[
                  {
                    name: 'rufname',
                    label: 'Rufname',
                    anzeige: 'Florian Celle 1-46-1',
                    eingabe: <Input />,
                  },
                  { name: 'kanal', label: 'Sprechgruppe', anzeige: '41', eingabe: <Input /> },
                ]}
                spalten={2}
                onSpeichern={async () => undefined}
                darfSchreiben
              />
              <BearbeitbaresPaneel<{ nummer: string }>
                titel="Telefon"
                ueberschrift="h3"
                datensatz={{ geaendert_at: '2026-10-22 10:00:00' }}
                werte={{ nummer: '05141 2026' }}
                felder={[
                  {
                    name: 'nummer',
                    label: 'Verbindung',
                    anzeige: '05141 2026',
                    eingabe: <Input />,
                  },
                ]}
                spalten={2}
                onSpeichern={async () => undefined}
                darfSchreiben
              />
            </div>
          </OffeneBearbeitungProvider>
        ),
      },
    ]),
  );
  return <RouterProvider router={router} />;
}

/**
 * Speicherleiste mit `SpeicherKnopf` (LLH-1829): oben ein geändertes Feld (Punkt am Etikett,
 * „1 Änderung“, Knopf bedienbar), unten dasselbe ohne Änderung (gesperrt, „Keine Änderungen“).
 */
function SpeicherleisteBeispiel() {
  const leiste = useSpeicherLeiste({ hasAbbrechen: true });
  const leiste2 = useSpeicherLeiste({ hasAbbrechen: true });
  const beispiel = (ausgang: string, l: typeof leiste) => (
    <Form layout="vertical" initialValues={{ bezeichnung: 'Bereitstellungsraum Nord' }}>
      <AenderungsstandProvider ausgangswerte={{ bezeichnung: ausgang }}>
        <Feld label="Bezeichnung" name="bezeichnung">
          <Input />
        </Feld>
        <div {...l}>
          <SpeicherKnopf />
          <Button>Abbrechen</Button>
        </div>
      </AenderungsstandProvider>
    </Form>
  );
  return (
    <Stapel abstand="lg">
      {beispiel('Bereitstellungsraum', leiste)}
      {beispiel('Bereitstellungsraum Nord', leiste2)}
    </Stapel>
  );
}

/** antds `Segmented` mit einem gesperrten Eintrag; eigener Gruppenname je Thema. */
function SegmentedBeispiel() {
  const name = useId();
  return (
    <Segmented
      name={name}
      aria-label="Ansicht"
      options={[
        { label: 'Liste', value: 'liste' },
        { label: 'Karte', value: 'karte' },
        { label: 'Archiv', value: 'archiv', disabled: true },
      ]}
      defaultValue="liste"
    />
  );
}

/** Gliederung der echten Vorlage „Befehl LAD (vereinfacht)“: Lage, Auftrag, Durchführung. */
const BEFEHL_LAD = VORLAGEN.find((v) => v.schluessel === 'befehl_lad')!.abschnitte;

/** Lage und Durchführung gefüllt, Auftrag leer: Füllstand, Leer-Marke und Haken in einem Bild. */
const BEFEHL_WERTE = {
  lage:
    'Brand eines landwirtschaftlichen Anwesens, Scheune im Vollbrand. ' +
    'Wohnhaus **nicht** betroffen, Wasserversorgung über Hydrant und offenes Gewässer.',
  auftrag: '',
  durchfuehrung:
    '- EA 1: Brandbekämpfung Scheune, Riegelstellung zum Wohnhaus\n' +
    '- EA 2: Wasserversorgung vom Löschteich',
};

/** Eigener Formularname je Instanz: die Feld-IDs (`<name>_lage`) stehen sonst viermal im Dokument. */
function DokumentEntwurfBeispiel() {
  const [form] = Form.useForm();
  const name = useId();
  return (
    <Form form={form} name={name} layout="vertical" initialValues={BEFEHL_WERTE}>
      <DokumentEntwurf form={form} abschnitte={BEFEHL_LAD} einstieg={undefined} />
    </Form>
  );
}

/**
 * Zwei Paneeltypen des Dashboard-Baukastens in ihrer Fläche: eine Verteilung (Einheiten nach
 * Status, eine Kategorie mit Ausfall „—“) und eine Stufenmatrix. Farben aus dem Vertrag, aufgelöst
 * im Thema der Karte.
 */
function DashboardBeispiel() {
  const { token, rollen } = useRollen();
  const verteilung = [
    { schluessel: 'frei', wort: 'frei', rolle: 'normal', wert: 12 },
    { schluessel: 'unterwegs', wort: 'unterwegs', rolle: 'bedien', wert: 9 },
    { schluessel: 'am-ort', wort: 'am Einsatzort', rolle: 'bedien', wert: 8 },
    { schluessel: 'ausser-dienst', wort: 'außer Dienst', rolle: 'alarm', wert: null },
  ] as const;
  return (
    <DashboardFlaeche>
      <VerteilungsPaneel
        titel="Einheiten nach FMS-Status"
        ueberschrift="h3"
        kennung="fms"
        zustand="daten"
        meta="29 Einheiten"
        sprung={{ label: 'Kräfteübersicht', onKlick: nichts }}
        leerText="Keine Einheiten im Einsatz."
        gesperrtText="Modul Einheiten nicht freigegeben."
        onNeuladen={nichts}
        zeilen={verteilung.map((z) => ({
          schluessel: z.schluessel,
          wort: z.wort,
          wert: z.wert,
          anteil: (z.wert ?? 0) / 29,
          balkenFarbe: rollenFarbe(z.rolle, token),
        }))}
      />
      <MatrixPaneel
        titel="Gefahrenmatrix"
        ueberschrift="h3"
        kennung="gefahren"
        zustand="daten"
        meta="2 Gebiete"
        sprung={{ label: 'Gefahren', onKlick: nichts }}
        leerText="Keine Gefahr über Stufe „keine“."
        gesperrtText="Modul Gefahren nicht freigegeben."
        onNeuladen={nichts}
        stufen={['niedrig', 'mittel', 'hoch', 'akut']}
        zeilen={(
          [
            ['Brand', 'hoch', 3, 'alarm'],
            ['Einsturz', 'mittel', 2, 'achtung'],
            ['Gas', 'niedrig', 1, 'neutral'],
          ] as const
        ).map(([name, stufe, rang, ton]) => ({
          schluessel: name,
          name,
          beschriftung: `${name}: ${stufe}`,
          rang,
          farbe: warnstufeBalkenFarbe(stufe, token) ?? rollen.gedaempft,
          stufenwort: stufe,
          ton,
        }))}
      />
      {/* Kopf-Aktion (LLH-1815): eine Handlung am Paneel selbst, ohne „›“ — wie „Ausblenden“ der
          Startliste im Überblick. */}
      <ListenPaneel<readonly [string, string]>
        titel="Einsatz starten"
        ueberschrift="h3"
        zustand="daten"
        kopfAktion={{ label: 'Ausblenden', onKlick: nichts }}
        leerText=""
        gesperrtText=""
        onNeuladen={nichts}
        eintraege={[
          ['Einsatzort', 'Deich West · nicht verortet'],
          ['Einsatzleiter', 'offen'],
          ['Erste Lagefeststellung', '— nicht freigegeben'],
        ]}
        max={3}
        schluessel={(e) => e[0]}
        zeile={(e) => (
          <div style={{ ...listenZeileStil(rollen, token), alignItems: 'baseline' }}>
            <span style={{ fontWeight: 500 }}>{e[0]}</span>
            <span style={{ color: rollen.gedaempft }}>{e[1]}</span>
          </div>
        )}
      />
    </DashboardFlaeche>
  );
}

/** Eine Quelle „Im Einsatz“ und ein Katalog mit Anlage, ohne Recht (LLH-1144). */
const STAMMDATEN_QUELLEN: readonly Vorschlagsquelle[] = [
  {
    id: 'funkrufnamenEinsatz',
    gruppe: 'einsatz',
    eintraege: [{ label: 'Florian Musterstadt 1/10-1', wert: 'Florian Musterstadt 1/10-1' }],
  },
  {
    id: 'externeStellen',
    gruppe: 'stammdaten',
    eintraege: [],
    uebernahme: {
      ziel: 'Externe Stellen',
      anlegen: async () => ({ id: 0 }),
      gesperrt: 'nur System-Admin',
    },
  },
];

/** Eigener Formularname je Instanz: die Feld-IDs stehen sonst viermal im Dokument. */
function StammdatenFeldBeispiel() {
  const name = useId();
  return (
    <Form
      name={name}
      layout="vertical"
      initialValues={{ absender: 'Florian Musterstadt 1/10-1', empfaenger: 'Polizei vor Ort' }}
    >
      <Form.Item label="Absender (Funkrufname/Stelle)" name="absender">
        <StammdatenFeld nurText quellen={STAMMDATEN_QUELLEN} />
      </Form.Item>
      <Form.Item label="Empfänger / Adressat" name="empfaenger">
        <StammdatenFeld nurText quellen={STAMMDATEN_QUELLEN} />
      </Form.Item>
    </Form>
  );
}

/** Plätze des Geheimfelds: nicht gesetzt (Pflicht), gesetzt, unlesbar (LLH-2018). */
const GEHEIM_OFFEN: AdapterGeheimnisAnzeige = {
  name: 'token-offen',
  bezeichnung: 'API-Schlüssel',
  pflicht: true,
  is_gesetzt: true,
  gesetzt_at: '2026-11-21 17:04:00',
  gesetzt_von_name: 'R. Vitt',
  is_unlesbar: false,
};
const GEHEIM_LEER: AdapterGeheimnisAnzeige = {
  name: 'token-leer',
  bezeichnung: 'API-Schlüssel',
  pflicht: true,
  is_gesetzt: false,
  is_unlesbar: false,
};
const GEHEIM_GESETZT: AdapterGeheimnisAnzeige = { ...GEHEIM_OFFEN, name: 'token-gesetzt' };
const GEHEIM_UNLESBAR: AdapterGeheimnisAnzeige = {
  ...GEHEIM_OFFEN,
  name: 'token-unlesbar',
  is_unlesbar: true,
};
const nichtsGesendet = () => Promise.resolve();

function GeheimfeldBeispiel() {
  return (
    <AnzeigeKonventionenProvider konventionen={KONVENTIONEN_DATUM}>
      <div className="ds-stapel">
        <Geheimfeld
          platz={GEHEIM_LEER}
          darfSchreiben
          maxLaenge={4096}
          onSetzen={nichtsGesendet}
          onEntfernen={nichtsGesendet}
        />
        <Geheimfeld
          platz={GEHEIM_GESETZT}
          darfSchreiben
          maxLaenge={4096}
          onSetzen={nichtsGesendet}
          onEntfernen={nichtsGesendet}
        />
        <Geheimfeld
          platz={GEHEIM_OFFEN}
          darfSchreiben
          startOffen
          maxLaenge={4096}
          onSetzen={nichtsGesendet}
          onEntfernen={nichtsGesendet}
        />
        <Geheimfeld
          platz={GEHEIM_UNLESBAR}
          darfSchreiben
          maxLaenge={4096}
          onSetzen={nichtsGesendet}
          onEntfernen={nichtsGesendet}
        />
        <Geheimfeld
          platz={{ ...GEHEIM_LEER, name: 'token-gesperrt' }}
          darfSchreiben
          gesperrt="Geheimnisspeicher ohne Schlüssel"
          maxLaenge={4096}
          onSetzen={nichtsGesendet}
          onEntfernen={nichtsGesendet}
        />
        <Geheimfeld
          platz={{ ...GEHEIM_GESETZT, name: 'token-lesen' }}
          darfSchreiben={false}
          maxLaenge={4096}
          onSetzen={nichtsGesendet}
          onEntfernen={nichtsGesendet}
        />
      </div>
    </AnzeigeKonventionenProvider>
  );
}

const SICHTUNGEN: Sichtungskategorie[] = ['sk1', 'sk2', 'sk3', 'sk4', 'tot', 'unverletzt'];

/**
 * Konventionen der Vorschauen mit Zeiten: feste Zone, damit die Ausgabe nicht an der Zone des
 * Rechners hängt; Darstellung je Aufruf.
 */
const KONVENTIONEN_TAKTISCH = { zeitzone: 'Europe/Berlin', zeitdarstellung: 'taktisch' } as const;
const KONVENTIONEN_DATUM = { zeitzone: 'Europe/Berlin', zeitdarstellung: 'datum_uhrzeit' } as const;

/**
 * Ein QueryClient ohne Abruf: jede Abfrage ohne eigenes `enabled` steht still, eine mit eigenem
 * `enabled` findet ihre Daten frisch im Cache. Die Vorschau fragt so nie einen Server.
 */
function stillerQueryClient(daten: readonly (readonly [QueryKey, unknown])[] = []): QueryClient {
  const client = new QueryClient({
    defaultOptions: { queries: { enabled: false, retry: false, staleTime: Infinity } },
  });
  for (const [key, wert] of daten) client.setQueryData(key, wert);
  return client;
}

/** Zwei Zeitpunkte aus der Vergangenheit: „heute“ träfe je nach Lauf eine andere Form. */
const ZEIT_ALARM = '2026-10-10T12:30:00Z';
const ZEIT_LAGE = '2026-10-09T07:05:00Z';

/**
 * Die drei Rollen der Zeitdarstellung in beiden Darstellungen, je Zeile eine Rolle. Die Form
 * „heute“ von `kurz` fehlt: sie hinge am Tag des Laufs.
 */
/** Breite der Diagramme in der Karte (jsdom misst nicht; die Karte ist 720 px breit). */
const DS_DIAGRAMM_BREITE = 640;
const DS_TOENE = [
  'verletzung',
  'internistisch',
  'intoxikation',
  'hitze_kaelte',
  'uebrige',
] as const;
const DS_TON_WORT = ['Verletzung', 'Internistisch', 'Intoxikation', 'Hitze/Kälte', 'Übrige'];
const DS_STUNDEN = [2, 4, 6, 9, 7, 5, 8, 11, 6, 4, 5, 3].map((gesamt, i) => {
  const je = Object.fromEntries(DS_TOENE.map((t) => [t, 0])) as Record<
    (typeof DS_TOENE)[number],
    number
  >;
  for (let k = 0; k < gesamt; k++) je[DS_TOENE[(k + i) % 5]]++;
  return { stunde: String(9 + i).padStart(2, '0'), gesamt, je };
});
const DS_STUFEN = [
  { t: 0, wert: 12 },
  { t: 50, wert: 30 },
  { t: 105, wert: 41 },
  { t: 150, wert: 58 },
];
const DS_VORGAENGE = [
  {
    name: 'NF 3 · 2 RTW',
    phasen: [
      [40, 65, 'zusage'],
      [65, 110, 'eintreffen'],
    ],
  },
  {
    name: 'NF 7 · Betreuungszug',
    phasen: [
      [135, 155, 'zusage'],
      [155, null, 'eintreffen'],
    ],
  },
  { name: 'NF 8 · Feldbetten 80', phasen: [[230, null, 'zusage']] },
] as const;

/** Säulen, Stufe und Spannenbalken aus dem Diagramm-Baukasten mit Beispieldaten. */
function DiagrammBeispiel() {
  const { token, rollen } = useRollen();
  const farbe = (t: (typeof DS_TOENE)[number]) => anlassVerlaufFarbe(t, token);
  // Skala über die Höhe ohne Kopf (Platz für die Spitze), Säulen auf der Grundlinie bei 96.
  const skala = wertskala([11], 72, { abNull: true, mindestOben: 4 });
  const saeulen = (breite: number) =>
    saeulenGeometrie(
      DS_STUNDEN.map((s) => s.je),
      DS_TOENE,
      breite,
      96,
      { ...skala, y: (v: number) => skala.y(v) + 24 },
    );
  const stufe = (breite: number) => {
    const skala = wertskala(
      DS_STUFEN.map((p) => p.wert),
      84,
      { abNull: true, luft: 0.1, zusatz: [64] },
    );
    return {
      punkte: DS_STUFEN.map((p) => ({ x: (p.t / 150) * breite, y: skala.y(p.wert) })),
      bezug: skala.y(64),
    };
  };
  const spannen = (breite: number) =>
    spannenGeometrie(
      DS_VORGAENGE.map((v) => v.phasen.map(([von, bis, ton]) => ({ von, bis, ton }))),
      { von: 0, bis: 300 },
      260,
      breite - 140,
      { zeilenHoehe: 28, balkenHoehe: 16 },
    );
  const phasenFarbe = (ton: 'zusage' | 'eintreffen') =>
    ton === 'zusage'
      ? { fuellung: rollen.achtungFuellung, kante: rollen.achtung }
      : { fuellung: rollen.bedienFlaeche, kante: rollen.bedien };
  return (
    <Stapel abstand="lg">
      <Diagramm
        kennung="ds-diagramm-saeulen"
        aussage="Kontakte je Stunde 09 bis 20 Uhr: 70 Kontakte, Spitze 16 Uhr mit 11"
        hoehe={114}
        ersatzBreite={DS_DIAGRAMM_BREITE}
        anzahl={DS_STUNDEN.length}
        stelleAn={(x, _y, f) => bandAn(x, f.breite, DS_STUNDEN.length)}
        anker={(i, f) => {
          const s = saeulen(f.breite)[i];
          return { x: s.x + s.breite / 2, y: s.oben };
        }}
        ablesung={(i) => ({
          kopf: `${DS_STUNDEN[i].stunde} Uhr`,
          wert: String(DS_STUNDEN[i].gesamt),
          zeilen: DS_TOENE.map((t, k) => ({
            wort: DS_TON_WORT[k],
            wert: String(DS_STUNDEN[i].je[t]),
            farbe: farbe(t),
          })).filter((z) => z.wert !== '0'),
        })}
      >
        {({ breite, aktiv }) => {
          const g = saeulen(breite);
          return (
            <>
              {aktiv != null && (
                <Ablesungsband x={g[aktiv].x - 1} y={0} breite={g[aktiv].breite + 2} hoehe={96} />
              )}
              <Saeulen saeulen={g} farbe={farbe} />
              <Grundlinie y={96.5} breite={breite} rolle="linieStark" />
              <Zeitachse
                y={99}
                breite={breite}
                eintraege={g.map((s, i) => ({
                  x: s.x + s.breite / 2,
                  text: DS_STUNDEN[i].stunde,
                  betont: i === g.length - 1,
                }))}
              />
            </>
          );
        }}
      </Diagramm>
      <Diagramm
        aussage="Stand evakuiert von etwa 12 auf 58, 4 Meldungen, Plangröße 64"
        hoehe={96}
        ersatzBreite={DS_DIAGRAMM_BREITE}
        anzahl={DS_STUFEN.length}
        stelleAn={(x, _y, f) =>
          naechsterPunkt(
            stufe(f.breite).punkte.map((p) => p.x),
            x,
          )
        }
        anker={(i, f) => {
          const p = stufe(f.breite).punkte[i];
          return { x: p.x, y: p.y + 6 };
        }}
        ablesung={(i) => ({
          kopf: `${DS_STUFEN[i].t} min`,
          wert: `${DS_STUFEN[i].wert} evakuiert`,
        })}
      >
        {({ breite, aktiv }) => {
          const g = stufe(breite);
          return (
            <g transform="translate(0 6)">
              <Grundlinie y={84} breite={breite} />
              <Bezugslinie y={g.bezug} breite={breite} />
              {aktiv != null && <Ablesungslinie x={g.punkte[aktiv].x} hoehe={84} />}
              <Verlaufspfad d={stufenPfad(g.punkte)} />
              {g.punkte.map((p, i) => (
                <Punktmarke key={i} x={p.x} y={p.y} />
              ))}
            </g>
          );
        }}
      </Diagramm>
      <Diagramm
        aussage="Nachforderungen von angefordert bis eingetroffen; offen: NF 7, NF 8"
        hoehe={3 * 28 + 18}
        ersatzBreite={DS_DIAGRAMM_BREITE}
        anzahl={DS_VORGAENGE.length}
        richtung="senkrecht"
        stelleAn={(_x, y) => zeileAn(y, 0, 28, DS_VORGAENGE.length)}
        anker={(i) => ({ x: 140, y: i * 28 + 6 })}
        ablesung={(i) => ({ kopf: DS_VORGAENGE[i].name })}
      >
        {({ breite, aktiv }) => {
          const z = spannen(breite);
          return (
            <>
              {aktiv != null && <Ablesungsband x={0} y={aktiv * 28} breite={breite} hoehe={28} />}
              {DS_VORGAENGE.map((v, i) => (
                <text
                  key={v.name}
                  x={0}
                  y={i * 28 + 18}
                  fill={rollen.text}
                  style={schriftStil('textKlein')}
                >
                  {v.name}
                </text>
              ))}
              <g transform="translate(140 0)">
                <Spannenbalken zeilen={z} farbe={phasenFarbe} />
                <JetztLinie x={((260 - 0) / 300) * (breite - 140)} hoehe={3 * 28} />
              </g>
            </>
          );
        }}
      </Diagramm>
    </Stapel>
  );
}

/** Vorgangs-Wasserfall (LLH-2360) mit Nachforderungen der Übungslage: fertig, offen, abgelehnt. */
const DS_WF_TON = ['zusage', 'abmarsch', 'unterwegs'] as const;
const DS_WF_WORT = { zusage: 'bis Zusage', abmarsch: 'bis Abmarsch', unterwegs: 'unterwegs' };
const DS_WF_STUFE = { zusage: 1, abmarsch: 2, unterwegs: 3 } as const;
const dsUhr = (hhmm: string) => new Date(`2026-12-08T${hhmm}:00+01:00`).getTime();
const DS_WF_JETZT = dsUhr('13:20');
const DS_WF_ZEILEN: WasserfallZeile<(typeof DS_WF_TON)[number]>[] = [
  {
    id: 1,
    name: '2× RTW',
    zusatz: 'Leitstelle Musterstadt',
    pfad: '#',
    beginn: dsUhr('08:40'),
    phasen: [
      { von: dsUhr('08:40'), bis: dsUhr('08:55'), ton: 'zusage' },
      { von: dsUhr('08:55'), bis: dsUhr('09:05'), ton: 'abmarsch' },
      { von: dsUhr('09:05'), bis: dsUhr('09:50'), ton: 'unterwegs' },
    ],
  },
  {
    id: 2,
    name: '1× Betreuungsgruppe',
    zusatz: 'Kreisverband',
    pfad: '#',
    beginn: dsUhr('09:30'),
    phasen: [
      { von: dsUhr('09:30'), bis: dsUhr('09:45'), ton: 'zusage' },
      { von: dsUhr('09:45'), bis: null, ton: 'abmarsch' },
    ],
  },
  {
    id: 3,
    name: '3× Tauchpumpe',
    zusatz: 'THW OV Musterstadt',
    pfad: '#',
    beginn: dsUhr('10:10'),
    phasen: [
      { von: dsUhr('10:10'), bis: dsUhr('10:30'), ton: 'zusage' },
      { von: dsUhr('10:30'), bis: dsUhr('11:00'), ton: 'abmarsch' },
      { von: dsUhr('11:00'), bis: null, ton: 'unterwegs' },
    ],
  },
  {
    id: 4,
    name: '80× Feldbetten',
    zusatz: 'Leitstelle Musterstadt',
    beginn: dsUhr('11:00'),
    phasen: [],
    abbruch: { zeit: dsUhr('11:45'), wort: 'abgelehnt' },
  },
];

function WasserfallBeispiel() {
  const { token } = useRollen();
  return (
    <MemoryRouter>
      <Wasserfall
        kennung="ds-wasserfall"
        zeilen={DS_WF_ZEILEN}
        reihe={DS_WF_TON}
        worte={DS_WF_WORT}
        farbe={(ton) => vorgangsPhaseFarbe(DS_WF_STUFE[ton], token)}
        jetzt={DS_WF_JETZT}
        aussage="Verlauf: 4 Nachforderungen, davon 2 offen"
      />
    </MemoryRouter>
  );
}

/** Bilanz-Wasserfall (LLH-2361): Betroffene der Übungslage, Endsäule nach Verbleib geteilt. */
const DS_BILANZ: Bilanzschritt<BilanzTon>[] = [
  { art: 'start', schluessel: 'zugang', wort: 'erfasst', wert: 48 },
  { art: 'ab', schluessel: 'abgang', wort: 'entlassen', wert: 21 },
  { art: 'ab', schluessel: 'abgang', wort: 'übergeben', wert: 9 },
  { art: 'ab', schluessel: 'abgang', wort: 'Notunterkunft', wert: 4 },
  { art: 'ab', schluessel: 'abgang', wort: 'verstorben', wert: 0 },
  {
    art: 'ende',
    schluessel: 'bestand',
    wort: 'in Versorgung',
    wert: 14,
    teile: [
      { schluessel: 'teil0', wort: 'in UHS', wert: 9 },
      { schluessel: 'teil1', wort: 'unterwegs', wert: 2 },
      { schluessel: 'teil2', wort: 'übrige', wert: 3 },
    ],
  },
];

function BilanzBeispiel() {
  const { token } = useRollen();
  return (
    <Bilanz
      kennung="ds-bilanz"
      titel="Betroffene"
      schritte={DS_BILANZ}
      farbe={(t) => bilanzFarbe(t, token)}
    />
  );
}

function ZeitdarstellungBeispiel() {
  const rollen = [
    ['Zeitpunkt', 'zeitpunkt'],
    ['Kurz (nicht heute)', 'kurz'],
    ['Uhrzeit', 'uhrzeit'],
  ] as const;
  return (
    <Datenraster spalten={3} beschriftung="Zeitdarstellung">
      {(
        [
          ['taktisch', KONVENTIONEN_TAKTISCH],
          ['Datum und Uhrzeit', KONVENTIONEN_DATUM],
        ] as const
      ).flatMap(([darstellung, konventionen]) =>
        rollen.map(([etikett, rolle]) => (
          <AnzeigeKonventionenProvider key={`${darstellung}-${rolle}`} konventionen={konventionen}>
            <Datenfeld label={`${etikett} · ${darstellung}`} mono>
              <ZeitAnzeige wert={ZEIT_ALARM} rolle={rolle} />
            </Datenfeld>
          </AnzeigeKonventionenProvider>
        )),
      )}
    </Datenraster>
  );
}

/**
 * Drei Zeitfelder: eine Ereigniszeit mit Wert und Schnellwahl, eine leere Frist und eine
 * unlesbare Eingabe nach dem Verlassen (in `interact` getippt): der geltende Wert steht wieder da,
 * daneben der Grund. Die Deutung beim Tippen zeigt nur das fokussierte Feld, also je Seite eines.
 */
function ZeiteingabeBeispiel() {
  const name = useId();
  return (
    <AnzeigeKonventionenProvider konventionen={KONVENTIONEN_TAKTISCH}>
      <Form
        name={name}
        layout="vertical"
        initialValues={{ alarmiert: dayjs(ZEIT_ALARM), frist: null, lage: dayjs(ZEIT_LAGE) }}
      >
        <Form.Item label="Alarmiert" name="alarmiert">
          <ZeitpunktEingabe art="ereignis" schnellwahl />
        </Form.Item>
        <Form.Item label="Frist" name="frist">
          <ZeitpunktEingabe art="frist" />
        </Form.Item>
        <Form.Item label="Lage gemeldet" name="lage">
          <ZeitpunktEingabe art="ereignis" data-ds-tippen="14:3x" />
        </Form.Item>
      </Form>
    </AnzeigeKonventionenProvider>
  );
}

/** Tippt in jedes Zeitfeld mit `data-ds-tippen` dessen Text und verlässt es wieder. */
async function tippeInZeitfelder(container: HTMLElement): Promise<void> {
  const felder = container.querySelectorAll<HTMLInputElement>('input[data-ds-tippen]');
  if (felder.length !== 2) throw new Error('Design System: Zeitfelder zum Tippen nicht gefunden');
  const setzeWert = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  for (const feld of felder) {
    await act(async () => {
      feld.focus();
      setzeWert.call(feld, feld.dataset.dsTippen);
      feld.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => feld.blur());
  }
}

/** Ein Ort mit Ortsname und Peilung aus dem Cache; auf 3 Stellen, wie der Schlüssel der Vorschau rundet. */
const ORT_PUNKT = { lat: 52.625, lon: 10.082 };
const ORT_VORSCHAU: OrtVorschau = {
  ortsname: 'Celle, Altstadt',
  peilung: { bezug_label: 'Einsatzort', distanz_m: 420, richtung: 'NO' },
};

/**
 * Drei Ortsfelder: leer mit Suche und „Auf Karte wählen“, auf der Karte gesetzt (Rahmen der
 * Kartenvorschau, Ort-Zeile, „Als Adresse übernehmen“) und eine personenbezogene Adresse als reiner
 * Text. Das Kartenbild selbst zeichnet MapLibre erst im Browser; die Vorschau zeigt seinen Rahmen.
 */
function OrtsfeldBeispiel() {
  const [client] = useState(() =>
    stillerQueryClient([
      [einsatzKeys.ortVorschau(1, ORT_PUNKT.lat, ORT_PUNKT.lon, 'schaden:7'), ORT_VORSCHAU],
    ]),
  );
  const name = useId();
  const suche = {
    suchen: async (): Promise<OrtSucheAntwort> => ({ zustand: 'ok', treffer: [] }),
    suchSchluessel: (begriff: string) => einsatzKeys.einsatzortSuche(1, begriff),
  };
  return (
    <QueryClientProvider client={client}>
      <AnzeigeKonventionenProvider konventionen={KONVENTIONEN_TAKTISCH}>
        <Form
          name={name}
          layout="vertical"
          initialValues={{
            leer: { text: '', koordinate: null },
            gesetzt: { text: 'Hinter der Scheune', koordinate: ORT_PUNKT, quelle: 'karte' },
            herkunft: { text: 'Musterweg 3, 29221 Celle', koordinate: null },
          }}
        >
          <Form.Item label="Standort" name="leer">
            <Ortsfeld {...suche} karte={{ etikett: 'Standort', einsatzId: 1 }} />
          </Form.Item>
          <Form.Item label="Schadenort" name="gesetzt">
            <Ortsfeld
              {...suche}
              karte={{ etikett: 'Schadenort', einsatzId: 1, exclude: 'schaden:7' }}
            />
          </Form.Item>
          <Form.Item label="Herkunft / Adresse" name="herkunft">
            <Ortsfeld ohneSuche="personenbezogen" />
          </Form.Item>
        </Form>
      </AnzeigeKonventionenProvider>
    </QueryClientProvider>
  );
}

/** Wartet die Entprellung der Ort-Vorschau ab (`useOrtVorschau`, 700 ms). */
async function warteAufOrtVorschau(container: HTMLElement): Promise<void> {
  await act(() => new Promise((fertig) => setTimeout(fertig, 800)));
  const vorschlaege = [...container.querySelectorAll('button')].filter(
    (knopf) => knopf.textContent === 'Als Adresse übernehmen',
  );
  if (vorschlaege.length !== 2) {
    throw new Error('Design System: Vorschlag „Als Adresse übernehmen“ fehlt');
  }
}

const ZONE_BEISPIEL = Symbol('design-system');

function zonenEintrag(schluessel: string, titel: string, beschreibung: string, name: string) {
  const eintrag: ZonenEintrag = {
    schluessel,
    stufe: 'alarm',
    titel,
    beschreibung,
    name,
    pfad: '/einsaetze/1/auftraege',
    einsatzId: 1,
    nummer: { laden: 0, nr: 0 },
    seit: '2026-10-21 12:05:00',
    oeffnen: nichts,
    gelesen: nichts,
    ausblenden: nichts,
  };
  return eintrag;
}

/**
 * Die Alarmzone gebündelt und aufgeklappt: Kopfzeile mit Zahl und Arten, darunter je Alarm eine
 * Zeile. In der App klebt sie unter Kopf und Übungsband; hier steht sie im Fluss der Karte.
 */
function AlarmZoneBeispiel() {
  useState(() => {
    zoneSetzen(ZONE_BEISPIEL, [
      zonenEintrag('b-1', 'Auftrag überfällig', 'Auftrag #12 an S2 · 1912', 'Auftrag überfällig'),
      zonenEintrag(
        'b-2',
        'Auftrag überfällig',
        'Auftrag #11 an Florian 3 · 1916',
        'Auftrag überfällig',
      ),
      zonenEintrag(
        'b-3',
        'Bestätigung ausstehend · RTW 2',
        'Patient ansprechbar, Transport ins Klinikum · 1923',
        'Bestätigung ausstehend',
      ),
    ]);
    return null;
  });
  return <AlarmZone />;
}

/** Der Knopf „Eingänge“ ohne und mit ungelesenen Eingängen, auf dem dauerdunklen Rahmengrund. */
function EingaengeKnopfBeispiel({ ungelesen }: { ungelesen: number }) {
  const [client] = useState(() =>
    stillerQueryClient([
      [einsatzKeys.benachrichtigungVerlauf(ungelesen), { eintraege: [], ungelesen }],
    ]),
  );
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <EingaengeKnopf einsatzId={ungelesen} />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

/**
 * Knopf und Eingangsband. Das Band hängt in der App als Portal fest am unteren Rand; `interact`
 * setzt eine Kopie an seinen Platz unter dem Kopf (`data-ds-band`) und löst sie aus der festen
 * Lage, sonst stünde es außerhalb der Karte.
 */
function EingaengeBeispiel() {
  return (
    <div className="ds-stapel">
      <div className="ds-reihe" style={{ background: rahmenFarben.grund, padding: 8 }}>
        <EingaengeKnopfBeispiel ungelesen={0} />
        <EingaengeKnopfBeispiel ungelesen={3} />
      </div>
      <div data-ds-band="" />
      <Eingangsband
        titel="3 neue Eingänge"
        aktion={{ text: 'Ansehen', beiKlick: nichts }}
        beiSchliessen={nichts}
      >
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBlockStart: 4 }}>
          <span style={{ flex: 1, minWidth: 0 }}>
            <strong>Meldung von Florian Celle 1-46-1</strong>: Wasserversorgung steht · 1430
          </span>
          <Button>Sichten</Button>
        </div>
        <div style={{ marginBlockStart: 4 }}>
          <strong>Lagemeldung EA 2</strong>: Lage unverändert · 1426
        </div>
        <div style={{ marginBlockStart: 4 }}>+ 1 weitere</div>
      </Eingangsband>
    </div>
  );
}

async function holeEingangsband(container: HTMLElement): Promise<void> {
  const baender = [...document.body.querySelectorAll<HTMLElement>('[data-lfh="eingangsband"]')];
  const plaetze = container.querySelectorAll('[data-ds-band]');
  if (baender.length !== 2 || plaetze.length !== 2) {
    throw new Error('Design System: Eingangsband nicht gefunden');
  }
  // Eine Kopie: das Original gehört React und hängt beim Aushängen aus `document.body` aus.
  baender.forEach((band, i) => {
    const kopie = band.cloneNode(true) as HTMLElement;
    kopie.style.position = 'static';
    kopie.style.width = 'auto';
    plaetze[i].replaceWith(kopie);
  });
}

/** Die Sichtungswahl ohne Wahl und mit gewählter SK II. */
function SichtungsWahlBeispiel() {
  const [wahl, setWahl] = useState<Sichtungskategorie | null>('sk2');
  return (
    <div className="ds-stapel">
      <SichtungsWahl aria-label="Sichtung (ohne Wahl)" value={null} onChange={nichts} />
      <SichtungsWahl aria-label="Sichtung" value={wahl} onChange={setWahl} />
    </div>
  );
}

/** Drei Verletzungen, vorn und hinten, eine ohne Schwere; ohne Lage, also mittig in der Region. */
const VERLETZUNGEN: Verletzung[] = (
  [
    [1, 'vorn', 'unterarm_l', 'fraktur_verdacht', 'schwer'],
    [2, 'vorn', 'kopf', 'wunde_blutung', null],
    [3, 'hinten', 'ruecken', 'schmerz', 'mittel'],
  ] as const
).map(([id, ansicht, region, art, schwere]) => ({
  id,
  einsatz_id: 1,
  person_id: 1,
  ansicht,
  region,
  art,
  schwere,
  erfasst_at: ZEIT_LAGE,
  erfasst_von: 1,
  zeitpunkt_at: ZEIT_LAGE,
}));

function KoerperschemaBeispiel() {
  return (
    <AnzeigeKonventionenProvider konventionen={KONVENTIONEN_TAKTISCH}>
      <Koerperschema
        einsatzId={1}
        verletzungen={VERLETZUNGEN}
        geschlecht="maennlich"
        modus="lesen"
      />
    </AnzeigeKonventionenProvider>
  );
}

interface Quelle {
  kennung: string;
  ort: string;
  abschnitt: string;
  meldung: string;
  ausmass: 'gross' | 'mittel' | 'klein';
}

const AUSMASS = [
  { text: 'Groß', value: 'gross' },
  { text: 'Mittel', value: 'mittel' },
  { text: 'Klein', value: 'klein' },
] as const;

const SCHAEDEN: Quelle[] = [
  {
    kennung: 'S-01',
    ort: 'Scheune Hof Meyer',
    abschnitt: 'EA 1',
    meldung: '1412',
    ausmass: 'gross',
  },
  { kennung: 'S-02', ort: 'Wohnhaus Nord', abschnitt: 'EA 1', meldung: '1418', ausmass: 'klein' },
  { kennung: 'S-03', ort: 'Stallung', abschnitt: 'EA 1', meldung: '1421', ausmass: 'mittel' },
  { kennung: 'S-04', ort: 'Lagerhalle', abschnitt: 'EA 2', meldung: '1433', ausmass: 'gross' },
  { kennung: 'S-05', ort: 'Garage', abschnitt: 'EA 2', meldung: '1440', ausmass: 'klein' },
  { kennung: 'S-06', ort: 'Trafostation', abschnitt: 'EA 2', meldung: '1446', ausmass: 'mittel' },
  { kennung: 'S-07', ort: 'Brücke Allerweg', abschnitt: 'EA 3', meldung: '1452', ausmass: 'gross' },
];

/**
 * Ein gemerkter Stand: nach Ort sortiert, Ausmaß „Klein“ ausgefiltert, die Spalte „Gemeldet“ von
 * Hand ausgeblendet (der Spaltenschalter zählt sie).
 */
const SCHAEDEN_GEDAECHTNIS: ListenGedaechtnis = {
  start: {
    sortierung: { spalte: 'ort', richtung: 'auf' },
    filter: { ausmass: ['gross', 'mittel'] },
    suche: '',
  },
  spaltenStart: { aus: ['meldung'], an: [] },
  melde: nichts,
  meldeSpalten: nichts,
};

/** Eine Quelle für das ⋮ der Aktionsspalte und das Kontextmenü der Zeile. */
const SCHADEN_MENUE: WeitereAktionen<Quelle> = {
  eintraege: () => [
    { key: 'bearbeiten', label: 'Bearbeiten' },
    { key: 'auftrag', label: 'Auftrag erteilen' },
    { key: 'stornieren', label: 'Stornieren', gefahr: true },
  ],
  zugaenglicherName: (s) => `Aktionen zu Schaden ${s.kennung}`,
  onWahl: nichts,
};

/**
 * Eine Vergleichstabelle mit Suche, Spaltenschalter und ⋮ je Zeile; Sortieren und Filtern im
 * Kopf: sortiert nach Ort, gefiltert nach Ausmaß, darüber Chips und Filterhinweis.
 */
function TabelleBeispiel() {
  return (
    <KatalogTabelle<Quelle>
      rowKey="kennung"
      dataSource={SCHAEDEN}
      gedaechtnis={SCHAEDEN_GEDAECHTNIS}
      mehrzahl="Schäden"
      pagination={false}
      suche={{ platzhalter: 'Kennung, Ort oder Abschnitt' }}
      spaltenSchalter={{ bezeichnung: 'Schäden' }}
      zeilenMenue={SCHADEN_MENUE}
      columns={[
        {
          title: 'Kennung',
          dataIndex: 'kennung',
          key: 'kennung',
          zahl: true,
          sorter: (a, b) => a.kennung.localeCompare(b.kennung),
        },
        {
          title: 'Ort',
          dataIndex: 'ort',
          key: 'ort',
          sorter: (a, b) => a.ort.localeCompare(b.ort),
        },
        { title: 'Abschnitt', dataIndex: 'abschnitt', key: 'abschnitt' },
        { title: 'Gemeldet', dataIndex: 'meldung', key: 'meldung', zahl: true },
        {
          title: 'Ausmaß',
          key: 'ausmass',
          render: (_, s) => AUSMASS.find((a) => a.value === s.ausmass)!.text,
          filters: [...AUSMASS],
          onFilter: (wert, s) => s.ausmass === wert,
        },
        {
          title: 'Aktionen',
          key: 'aktionen',
          immerSichtbar: true,
          fixed: 'right',
          render: (_, s) => <ZeilenMenueAusloeser menue={SCHADEN_MENUE} zeile={s} />,
        },
      ]}
    />
  );
}

/**
 * Die übrigen Paneeltypen des Dashboard-Baukastens: Abschnitte einer Liste („Offene Vorgänge“,
 * einer leer, einer gesperrt), eine Gliederung mit Lagekante und ein Strom mit Sammelbanner.
 */
function DashboardListenBeispiel() {
  const { token, rollen } = useRollen();
  const auftraege = [
    ['A-12', 'Riegelstellung Wohnhaus', 'EA 1'],
    ['A-13', 'Wasserversorgung vom Löschteich', 'EA 2'],
  ] as const;
  return (
    <MemoryRouter>
      <DashboardFlaeche>
        <DashboardPaneel
          titel="Offene Vorgänge"
          ueberschrift="h3"
          zustand="daten"
          leerText="Keine offenen Vorgänge."
          gesperrtText="Nicht freigegeben."
          onNeuladen={nichts}
        >
          <ListenAbschnitt<(typeof auftraege)[number]>
            titel="Aufträge"
            ueberschrift="h4"
            zahl={2}
            zahlWort="offen"
            notiz="davon 1 überfällig"
            zustand="daten"
            eintraege={auftraege}
            schluessel={(a) => a[0]}
            zeile={(a) => (
              <Link to={`/auftraege/${a[0]}`} style={listenZeileStil(rollen, token)}>
                {`${a[0]} ${a[1]} · ${a[2]}`}
              </Link>
            )}
            sprung={{ ziel: '/auftraege', name: 'Aufträge' }}
            gesperrtText="nicht freigegeben"
            onNeuladen={nichts}
          />
          <ListenAbschnitt<string>
            titel="Nachforderungen"
            ueberschrift="h4"
            zahl={0}
            zustand="daten"
            eintraege={[]}
            schluessel={(e) => e}
            zeile={(e) => e}
            gesperrtText="nicht freigegeben"
            onNeuladen={nichts}
          />
          <ListenAbschnitt<string>
            titel="Erinnerungen"
            ueberschrift="h4"
            zahl={null}
            zustand="gesperrt"
            eintraege={[]}
            schluessel={(e) => e}
            zeile={(e) => e}
            gesperrtText="Modul Erinnerungen nicht freigegeben"
            onNeuladen={nichts}
          />
        </DashboardPaneel>
        <GliederungsPaneel
          titel="Einsatzabschnitte"
          ueberschrift="h3"
          zustand="daten"
          meta="2 Abschnitte"
          leerText="Keine Abschnitte."
          gesperrtText="Nicht freigegeben."
          onNeuladen={nichts}
          zeilen={[
            {
              schluessel: 1,
              ziel: '/abschnitte/1',
              kante: { farbe: rollen.alarm, rolle: 'alarm' },
              titel: 'EA 1 Brandbekämpfung',
              kopf: 'kritisch',
              inhalt: 'Riegelstellung zum Wohnhaus',
              zahl: '1/4/18',
            },
            {
              schluessel: 2,
              ziel: '/abschnitte/2',
              kante: null,
              titel: 'EA 2 Wasserversorgung',
              inhalt: 'Löschteich, 2 B-Leitungen',
              zahl: '0/2/9',
            },
          ]}
        />
        <StromPaneel
          titel="Jüngste Einträge"
          ueberschrift="h3"
          zustand="daten"
          leerText="Keine Einträge."
          gesperrtText="Nicht freigegeben."
          onNeuladen={nichts}
          neu={2}
          bannerText="2 neue Einträge"
          onAnzeigen={nichts}
          listeName="Jüngste Einträge"
        >
          <Zeitachseneintrag als="li" zeit="1430" nr="Nr. 42" typ="meldung" typwort="Meldung">
            Wasserversorgung vom Löschteich steht
          </Zeitachseneintrag>
          <Zeitachseneintrag als="li" zeit="1426" nr="Nr. 41" typ="lage" typwort="Lage">
            Lage unverändert, Riegelstellung hält
          </Zeitachseneintrag>
        </StromPaneel>
      </DashboardFlaeche>
    </MemoryRouter>
  );
}

/**
 * Zeichen der Fachobjekte (LLH-1475): Einheit und Fahrzeug mit und ohne Organisation, Gefahr mit
 * und ohne Ausmaß. Ohne Organisation zeichnet die Bibliothek nur einen Umriss, nachts der Fall,
 * den das Render-Theme `dark` trägt.
 */
const ZEICHEN_BEISPIELE: readonly { wort: string; tz: TzProps }[] = [
  { wort: 'Zug', tz: baueTzProps({ objekttyp: 'einheit', einheitTypLabel: 'Zug' }) },
  {
    wort: 'Gruppe Feuerwehr',
    tz: baueTzProps({
      objekttyp: 'einheit',
      einheitTypLabel: 'Gruppe',
      organisation: 'feuerwehr',
      fachaufgabe: 'brandbekaempfung',
    }),
  },
  { wort: 'Fahrzeug', tz: baueTzProps({ objekttyp: 'fahrzeug' }) },
  {
    wort: 'Fahrzeug THW',
    tz: baueTzProps({ objekttyp: 'fahrzeug', traegerorganisation: 'THW', fachaufgabe: 'bergung' }),
  },
  { wort: 'Brand, groß', tz: schadenTz('gross', 'brand') },
  { wort: 'Einsturz, ohne Ausmaß', tz: schadenTz(null, 'einsturz') },
];

function TaktischeZeichenBeispiel() {
  const theme = useZeichenTheme();
  const { rollen } = useRollen();
  return (
    <div className="ds-stapel">
      <div className="ds-reihe" style={{ gap: 16, alignItems: 'flex-start' }}>
        {ZEICHEN_BEISPIELE.map(({ wort, tz }) => (
          <figure
            key={wort}
            style={{
              margin: 0,
              width: 96,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <EinsatzZeichen tz={tz} size={48} theme={theme} />
            <figcaption style={{ color: rollen.text2, fontSize: 12, textAlign: 'center' }}>
              {wort}
            </figcaption>
          </figure>
        ))}
      </div>
      {/* Die Zeilen des Meldebilds: Einheit 26 px, Fahrzeug 22 px, je im Rahmen. */}
      <div className="ds-reihe">
        <EinheitZeichen tz={{ typLabel: 'Gruppe', fachaufgabe: null, organisation: null }} />
        <span>1. Gruppe</span>
        <FahrzeugZeichen
          tz={{
            fahrzeugtyp: 'LF 20',
            traegerorganisation: 'Feuerwehr',
            opta: null,
            fachaufgabe: null,
            organisation: null,
          }}
        />
        <span>Florian Celle 1-46-1</span>
      </div>
    </div>
  );
}

/** Zeilen im Großbild mit Warnstufen-Marken aus dem Theme (Nacht und Tag). */
function GrossZeilenVorschau() {
  const { token } = useRollen();
  return (
    <GrossZeilen beschriftung="Gefahren und Führung">
      <GrossZeile
        bezeichnung="Hochwasser"
        marke={warnstufeBalkenFarbe('hoch', token) ?? undefined}
        wert="hoch"
        art="wort"
        ton="alarm"
      />
      <GrossZeile
        bezeichnung="Sturm"
        marke={warnstufeBalkenFarbe('mittel', token) ?? undefined}
        wert="mittel"
        art="wort"
        ton="achtung"
      />
      <GrossZeile bezeichnung="Aufträge offen" wert={5} notiz="1 überfällig" ton="alarm" />
      <GrossZeile bezeichnung="Meldungen offen" wert={9} notiz="2 neu" />
    </GrossZeilen>
  );
}

/**
 * Das Ende einer CSS-Bewegung, wie der Browser es meldet. jsdom spielt keine Bewegung ab und
 * meldet kein Ende; rc-motion hört auf genau einen Namen je Art, je nach Umgebung mit oder ohne
 * Vorsilbe (jsdom kennt kein `AnimationEvent`, also `webkitAnimationEnd`). Gemeldet werden alle.
 */
const BEWEGUNG_ENDE = [
  'animationend',
  'webkitAnimationEnd',
  'transitionend',
  'webkitTransitionEnd',
];

/**
 * Beendet die Einblendung von antd (Dialog, Maske, Fehlerzeile), sonst stünde ihr Anfang (Höhe 0,
 * unsichtbar) in der Vorschau. Eine Bewegung endet am gemeldeten Ende oder, wo sie eine Frist hat,
 * an der Frist (`motionDeadline`, 500 ms; die Fehlerzeile wartet auf das Ende der Höhe). In
 * kleinen Schritten, weil `act` die Updates eines Schritts erst an seinem Ende anwendet und jede
 * Phase der Bewegung auf der vorigen aufbaut.
 */
async function beendeBewegung(container: HTMLElement): Promise<void> {
  const LAUFEND = '[class*="-appear"], [class*="-enter"]';
  for (let schritt = 0; schritt < 40; schritt += 1) {
    await act(async () => {
      for (const element of container.querySelectorAll(LAUFEND)) {
        for (const name of BEWEGUNG_ENDE) element.dispatchEvent(new Event(name));
      }
      await new Promise((fertig) => setTimeout(fertig, 50));
    });
    if (!container.querySelector(LAUFEND)) return;
  }
  throw new Error('Design System: die Einblendung von antd endet nicht');
}

/** Abschnitte eines Einsatzes als Auswahl, für Eingabefeld, Dialog und Formularlayout. */
const ABSCHNITTE = [
  { value: 'ea1', label: 'EA 1 Brandbekämpfung' },
  { value: 'ea2', label: 'EA 2 Wasserversorgung' },
  { value: 'ea3', label: 'EA 3 Bereitstellung' },
];

/**
 * Felder mit Beschriftung darüber: Text, Auswahl und Zeitpunkt (`ZeitpunktEingabe`, die
 * Datumseingabe der App), ein Pflichtfeld mit sichtbarer Fehlerzeile. Darunter ein Feld ohne
 * `Form.Item` mit `FeldFehler`. Eigener Formularname je Instanz: die Feld-IDs stehen sonst
 * doppelt im Dokument.
 */
function EingabefeldBeispiel() {
  const name = useId();
  const feldId = useId();
  const fehlerId = useId();
  return (
    <AnzeigeKonventionenProvider konventionen={KONVENTIONEN_TAKTISCH}>
      <Form
        name={name}
        layout="vertical"
        initialValues={{
          einheit: 'Florian Celle 1-46-1',
          abschnitt: 'ea2',
          eingetroffen: dayjs(ZEIT_LAGE),
        }}
      >
        <Feld label="Einheit (Funkrufname)" name="einheit" breite="mittel">
          <Input />
        </Feld>
        <Feld label="Einsatzabschnitt" name="abschnitt" breite="mittel">
          <Select options={ABSCHNITTE} />
        </Feld>
        <Feld label="Eingetroffen" name="eingetroffen">
          <ZeitpunktEingabe art="ereignis" />
        </Feld>
        <Feld
          label="Auftrag"
          name="auftrag"
          required
          validateStatus="error"
          help="Auftrag ist Pflicht"
        >
          <Input />
        </Feld>
      </Form>
      <div className="ds-feld">
        <label htmlFor={feldId}>Einsatzort</label>
        <Input id={feldId} aria-invalid aria-describedby={fehlerId} />
        <FeldFehler id={fehlerId}>Ort ist Pflicht</FeldFehler>
      </div>
    </AnzeigeKonventionenProvider>
  );
}

interface Lagemeldung {
  absender: string;
  abschnitt: string;
  lage: string;
}

/**
 * Die Erfassungshülle als Dialog im Serienmodus. Die Feld-IDs tragen eine eigene Vorsilbe je
 * Instanz (`ErfassungsFormular` setzt keinen Formularnamen), sonst stünden sie doppelt im Dokument.
 */
function ErfassungsBeispiel() {
  const [form] = Form.useForm<Lagemeldung>();
  const id = useId();
  return (
    <ErfassungsModal<Lagemeldung>
      offen
      titel="Lagemeldung erfassen"
      form={form}
      onErfassen={async () => undefined}
      onFertig={nichts}
      onAbbrechen={nichts}
      serie
      uebernahme={['absender', 'abschnitt']}
      initialValues={{ absender: 'Florian Celle 1-46-1', abschnitt: 'ea1' }}
    >
      <Form.Item
        label="Absender"
        name="absender"
        htmlFor={`${id}-absender`}
        rules={[{ required: true, message: 'Absender ist Pflicht' }]}
      >
        <Input id={`${id}-absender`} />
      </Form.Item>
      <Form.Item label="Einsatzabschnitt" name="abschnitt" htmlFor={`${id}-abschnitt`}>
        <Select id={`${id}-abschnitt`} options={ABSCHNITTE} />
      </Form.Item>
      <Form.Item label="Lage" name="lage" htmlFor={`${id}-lage`}>
        <Input.TextArea id={`${id}-lage`} rows={3} />
      </Form.Item>
    </ErfassungsModal>
  );
}

/**
 * Der Dialog öffnet als Portal. Hier landet er über `getPopupContainer` in einem Rahmen der Karte;
 * `transform` macht den Rahmen zum Bezug seiner festen Lage (Maske und Dialog), so steht beides
 * in der Karte statt über dem Fenster.
 */
function DialogBeispiel() {
  const [rahmen, setRahmen] = useState<HTMLDivElement | null>(null);
  return (
    <div
      ref={setRahmen}
      style={{ position: 'relative', transform: 'translateZ(0)', height: 520, overflow: 'hidden' }}
    >
      {rahmen && (
        <ConfigProvider getPopupContainer={() => rahmen}>
          <ErfassungsBeispiel />
        </ConfigProvider>
      )}
    </div>
  );
}

/** Die drei Zustände eines Paneels nebeneinander, je in einem Paneel. */
const PANEEL_ZUSTAENDE = [
  ['laden', 'Meldungen'],
  ['leer', 'Aufträge'],
  ['fehler', 'Nachforderungen'],
] as const;

/**
 * Lade-, Leer- und Fehlerzustand einer Seite, darunter dieselben drei eines Paneels. Der
 * Leerzustand führt mit einer Aktion heraus; der Fehler bietet den erneuten Abruf an.
 */
function ZustaendeBeispiel() {
  return (
    <MemoryRouter>
      <div className="ds-stapel">
        <SeitenSkeleton />
        <SeitenLeer
          titel="Noch keine Schäden erfasst"
          hinweis="Schäden entstehen aus Meldungen oder werden hier angelegt."
          aktion={{ label: 'Schaden erfassen', onClick: nichts }}
        />
        <SeitenFehler
          text="Schäden konnten nicht abgerufen werden"
          ursache={new ApiError(503, 'Dienst vorübergehend nicht erreichbar')}
          onWiederholen={nichts}
        />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
          {PANEEL_ZUSTAENDE.map(([zustand, titel]) => (
            <Paneel key={zustand} titel={titel} ueberschrift="h3">
              <PaneelZustand
                zustand={zustand}
                titel={titel}
                leerText={`Keine ${titel} offen.`}
                leerAktion="Auftrag erteilen"
                onLeerAktion={nichts}
                onNeuladen={nichts}
              >
                {null}
              </PaneelZustand>
            </Paneel>
          ))}
        </div>
      </div>
    </MemoryRouter>
  );
}

/** Die drei Wege der leeren Materialliste (LLH-2640), mit Zahlen wie aus Lager und Vorlagen. */
const ANFANG_EINSTIEGE: readonly [SeitenAnfangEinstieg, ...SeitenAnfangEinstieg[]] = [
  {
    label: 'Aus dem Lager disponieren',
    icon: IconLagerhalle,
    zahl: 43,
    zahlWort: 'Posten verfügbar',
    onClick: nichts,
  },
  {
    label: 'Einheit aus Vorlage bilden',
    icon: IconHierarchie,
    zahl: 3,
    zahlWort: 'Vorlagen mit Beladung',
    onClick: nichts,
  },
  { label: 'Ad-hoc erfassen', icon: IconPlus, onClick: nichts },
];

/**
 * Startfläche einer leeren Liste: breit mit Band „erwartet“, darunter schmal (Handschirm) und ohne
 * Schreibrecht, der Grund einmal unter den gesperrten Kacheln.
 */
function SeitenAnfangBeispiel() {
  return (
    <MemoryRouter>
      <div className="ds-stapel">
        <SeitenAnfang
          titel="Noch kein Material im Einsatz"
          einstiege={ANFANG_EINSTIEGE}
          unterwegs={{
            zahl: 2,
            wort: 'Nachforderungen erwartet',
            aktion: { label: 'Eintreffen buchen', onClick: nichts },
          }}
        />
        <div style={{ maxWidth: 390 }}>
          <SeitenAnfang
            titel="Noch kein Material im Einsatz"
            einstiege={ANFANG_EINSTIEGE}
            gesperrt={EINSATZ_ABGESCHLOSSEN}
          />
        </div>
      </div>
    </MemoryRouter>
  );
}

/**
 * Hinweise einer Fläche: fehlendes Recht als eine Zeile, die Warnstufe im Seitenkopf und `Alert`
 * auf den Statusflächen (bedien, normal, achtung, alarm). Achtung und Alarm sind die echten
 * Hinweise der App: veralteter Stand und Speicherfehler ohne Netz. Das Storno-Banner sperrt eine
 * offene Detailseite, deren Datensatz storniert wurde (LLH-1832).
 */
function HinweisBeispiel() {
  return (
    <div className="ds-stapel">
      <StornoBanner
        stand={{ storniert_at: '2026-10-09 12:32:00', storniert_von_name: 'Anna Beispiel' }}
      />
      <RechteHinweis sichtbar text={EINSATZ_ABGESCHLOSSEN} />
      <RechteHinweis sichtbar marke="Ohne Besatzung" text={MODUL_PERSONAL_GESPERRT} />
      <div className="ds-reihe">
        <WarnstufenHinweis ton="achtung">Warnstufe mittel</WarnstufenHinweis>
        <WarnstufenHinweis ton="alarm">Warnstufe hoch</WarnstufenHinweis>
      </div>
      <Alert type="info" showIcon title="Zeitachse: kein Status trägt ein Ereignis" />
      <Alert type="success" showIcon title="Lagebericht 3 freigegeben" />
      <SeitenStandVeraltet deckt={[]} onWiederholen={nichts} />
      {/* Kompakt für die Standzeile eines Baums mit Schleuse (LLH-1927). */}
      <StandVeraltetHinweis deckt={[]} onWiederholen={nichts} />
      <SpeicherFehler fehler={new NetzFehler()} />
    </div>
  );
}

/**
 * Seitenkopf einer Modulseite: Ortspfad, Titel als `h1`, Mono-Meta, eine Primäraktion und ein
 * Nebenweg; darunter knapp der Inhalt. Der letzte Eintrag des Ortspfads nennt die Seite selbst
 * und ist ausgeblendet. Ohne Kleben: die Karte hat keinen Rahmen, unter dem er stehen könnte.
 */
function SeitenkopfBeispiel() {
  // Der Seitenkopf liest den Abfragestand für „Stand womöglich veraltet“.
  const [client] = useState(() => stillerQueryClient());
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <EinsatzSeite
          breadcrumb={
            <Breadcrumb
              items={[
                { title: <Link to="/einsaetze">Einsätze</Link> },
                { title: <Link to="/einsaetze/7">Hochwasser Aller</Link> },
                { title: 'Schäden' },
              ]}
            />
          }
          titel="Schäden"
          meta="12 Schäden · 3 offen"
          aktionen={<Button type="primary">Schaden erfassen</Button>}
          weitere={{
            name: 'Weitere Aktionen zu den Schäden',
            eintraege: [{ key: 'drucken', label: 'Drucken', onWahl: nichts }],
          }}
          kopfKlebt={false}
        >
          <Paneel titel="Offene Schäden" ueberschrift="h2" meta="3 Schäden">
            <PaneelZeile>S-01 Scheune Hof Meyer · EA 1</PaneelZeile>
            <PaneelZeile>S-04 Lagerhalle · EA 2</PaneelZeile>
            <PaneelZeile>S-07 Brücke Allerweg · EA 3</PaneelZeile>
          </Paneel>
        </EinsatzSeite>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

/**
 * Navigation im Einsatz (d78gipem D3): die Rail mit „Führung“ offen und dem Griff „Menü“, daneben
 * das Modulpanel der Kategorie mit dem ETB als aktivem Modul, Zählern, der Sprungmarke
 * „Entscheidungen“, einem vom Server gesperrten Modul und dem Fuß „Einsatzdauer“. Ohne Kleben
 * (`kleben={false}`): der Träger gibt die Höhe vor, nicht das Fenster des Betrachters. Die Dauer
 * steht fest, weil der Einsatz abgeschlossen ist; eine laufende Dauer änderte die Karte bei jedem
 * Lauf.
 */
const NAVIGATION_FREIGABEN: ModulFreigaben = Object.fromEntries(
  modulRegistry.map((m) => [m.key, { sichtbar: true, zugriff: m.key !== 'dokumente' }]),
);

function NavigationBeispiel() {
  return (
    <div style={{ display: 'flex', height: 600 }}>
      <IconRail
        kategorien={kategorien}
        aktiveKategorie="fuehrung"
        onKategorieKlick={nichts}
        panel={{ offen: true, onUmschalten: nichts }}
        kleben={false}
      />
      <ModulPanel
        einsatzId={7}
        titel="Führung"
        einsatz={{ begonnen_at: '2026-11-15T08:00:00Z', abgeschlossen_at: '2026-11-15T11:12:00Z' }}
        module={moduleNachKategorie('fuehrung')}
        freigaben={NAVIGATION_FREIGABEN}
        zaehler={{
          etb: { wert: 14, beschreibung: '14 Einträge im Einsatztagebuch' },
          auftraege: { wert: 3, beschreibung: '3 offene Aufträge, davon 1 überfällig' },
        }}
        aktiverModulKey="etb"
        onModulKlick={nichts}
        sprungmarken={sprungmarkenNachKategorie('fuehrung')}
        kleben={false}
      />
    </div>
  );
}

/**
 * Eine Formularseite: zwei Feldgruppen als `Formularpaneel` im selben `<Form>`, danach die
 * Speicherleiste mit genau einem Knopf. Eigener Formularname je Instanz.
 */
function FormularlayoutBeispiel() {
  const { token } = useRollen();
  const leiste = useSpeicherLeiste();
  const name = useId();
  return (
    <Form
      name={name}
      layout="vertical"
      initialValues={{
        bezeichnung: 'Bereitstellungsraum Nord',
        abschnitt: 'ea3',
        rufname: 'Florian Celle 1-46-1',
        sprechgruppe: '412_F_DRK',
      }}
    >
      <Formularpaneel
        titel="Bereitstellungsraum"
        ueberschrift="h3"
        beschreibung="Gilt für alle Einheiten, die hier eintreffen."
      >
        <Row gutter={token.margin}>
          <Col xs={24} sm={12}>
            <Form.Item label="Bezeichnung" name="bezeichnung">
              <Input />
            </Form.Item>
          </Col>
          <Col xs={24} sm={12}>
            <Form.Item label="Einsatzabschnitt" name="abschnitt">
              <Select options={ABSCHNITTE} />
            </Form.Item>
          </Col>
        </Row>
      </Formularpaneel>
      <Formularpaneel titel="Funk" ueberschrift="h3">
        <Row gutter={token.margin}>
          <Col xs={24} sm={12}>
            <Form.Item label="Rufname der Leitung" name="rufname">
              <Input />
            </Form.Item>
          </Col>
          <Col xs={24} sm={12}>
            <Form.Item label="Sprechgruppe" name="sprechgruppe">
              <Input />
            </Form.Item>
          </Col>
        </Row>
      </Formularpaneel>
      <div {...leiste}>
        <Button type="primary" htmlType="submit">
          Speichern
        </Button>
      </div>
    </Form>
  );
}

/** Die feste Liste der vorgestellten Bausteine (design.md D4), in Kartenreihenfolge. */
export const PREVIEWS: readonly PreviewSpec[] = [
  {
    name: 'Paneel',
    title: 'Paneel',
    group: 'Flächen',
    height: 423,
    source: 'components/instrument/Paneel.tsx',
    docAnchor: 'export const PANEEL_KOPF_HOEHE',
    content: () => (
      <Paneel titel="Einsatzabschnitte" ueberschrift="h3" meta="3 Abschnitte · 31 Einheiten">
        <PaneelZeile>EA 1 Brandbekämpfung</PaneelZeile>
        <PaneelZeile>EA 2 Wasserversorgung</PaneelZeile>
        <PaneelZeile>EA 3 Bereitstellung</PaneelZeile>
      </Paneel>
    ),
  },
  {
    name: 'Seitenkopf',
    title: 'Seitenkopf (Ortspfad, Titel, Meta, Kopfaktionen)',
    group: 'Rahmen',
    height: 665,
    source: 'components/EinsatzSeite.tsx',
    docAnchor: 'export default function EinsatzSeite',
    regeln: ['Seitenkopf'],
    styles: ['components/EinsatzSeite.css', 'icons/icons.css'],
    client: true,
    content: () => <SeitenkopfBeispiel />,
  },
  {
    name: 'Navigation',
    title: 'Navigation im Einsatz (Rail und Modulpanel)',
    group: 'Rahmen',
    height: 1330,
    source: 'einsatz/IconRail.tsx',
    docAnchor: 'export default function IconRail',
    content: () => <NavigationBeispiel />,
  },
  {
    name: 'Dashboard',
    title: 'Dashboard-Baukasten (Verteilung, Matrix, Kopf-Aktion)',
    group: 'Flächen',
    height: 1200,
    source: 'components/instrument/DashboardPaneel.tsx',
    ruleHead: 'Dashboard-Baukasten',
    styles: ['components/instrument/matrixPaneel.css'],
    content: () => <DashboardBeispiel />,
  },
  {
    name: 'Datenraster',
    title: 'Datenraster mit DatenfeldEingabe und FeldFehler',
    group: 'Daten',
    height: 570,
    source: 'components/instrument/Datenraster.tsx',
    content: () => (
      <Form layout="vertical" initialValues={{ funkrufname: 'Florian Celle 1-46-1' }}>
        <Datenraster spalten={2} beschriftung="Einsatzdaten">
          <Datenfeld label="Einsatznummer" mono>
            2026-1019-0042
          </Datenfeld>
          <Datenfeld label="Stichwort">THL 2</Datenfeld>
          <Datenfeld label="Alarmiert" mono>
            19.10.2026 14:30
          </Datenfeld>
          <DatenfeldEingabe label="Funkrufname" name="funkrufname">
            <Input />
          </DatenfeldEingabe>
        </Datenraster>
        <div className="ds-feld">
          <label htmlFor="ds-ort">Einsatzort</label>
          <Input id="ds-ort" aria-invalid aria-describedby="ds-ort-fehler" />
          <FeldFehler id="ds-ort-fehler">Ort ist Pflicht</FeldFehler>
        </div>
      </Form>
    ),
  },
  {
    name: 'Text',
    title: 'Textstufe (Stufen der Schriftskala und Töne)',
    group: 'Flächen',
    height: 555,
    source: 'components/instrument/Textstufe.tsx',
    content: () => (
      <Stapel abstand="sm">
        <Textstufe stufe="seitentitel" als="h2">
          Fahrzeuge
        </Textstufe>
        <Textstufe stufe="kartentitel" als="h3">
          RTW 1/83-1
        </Textstufe>
        <Textstufe>Fahrzeug steht ab 06:00 wieder bereit.</Textstufe>
        <Textstufe ton="text2">Besatzung: zwei Notfallsanitäter</Textstufe>
        <Textstufe stufe="textKlein" ton="gedaempft">
          Hinweis unter einem Feld
        </Textstufe>
        <Textstufe stufe="textKlein" ton="alarm">
          Funkrufname ist schon vergeben
        </Textstufe>
        <Textstufe stufe="meta" ton="schwach">
          14:32 · Nr. 0412
        </Textstufe>
        <Textstufe stufe="augenbraue" ton="schwach">
          Augenbraue
        </Textstufe>
      </Stapel>
    ),
  },
  {
    name: 'Stapel',
    title: 'Stapel (Abstand als Rasterstufe, senkrecht und als Zeile)',
    group: 'Flächen',
    height: 890,
    source: 'components/instrument/Stapel.tsx',
    content: () => {
      const kachel: CSSProperties = { height: 20, background: 'var(--lfh-flaeche-3)' };
      return (
        <Stapel abstand="lg">
          {(['xs', 'sm', 'md', 'lg'] as const).map((stufe) => (
            <Stapel key={stufe} abstand="xs">
              <Textstufe stufe="meta" ton="schwach">
                abstand=&quot;{stufe}&quot;
              </Textstufe>
              <Stapel abstand={stufe}>
                <div style={kachel} />
                <div style={kachel} />
              </Stapel>
            </Stapel>
          ))}
          <Stapel richtung="zeile" abstand="sm" umbruch>
            <Button>Übernehmen</Button>
            <Button>Verwerfen</Button>
          </Stapel>
        </Stapel>
      );
    },
  },
  {
    name: 'Knopfreihe',
    title: 'Knopfreihe (Knöpfe nebeneinander, Abstand md)',
    group: 'Flächen',
    height: 260,
    source: 'components/instrument/Knopfreihe.tsx',
    content: () => (
      <Stapel abstand="lg">
        <Stapel abstand="xs">
          <Textstufe stufe="meta" ton="schwach">
            Kopf, Paneel, Zeile: Primär vorn
          </Textstufe>
          <Knopfreihe>
            <Button type="primary">Personal disponieren</Button>
            <Button>Ad-hoc-Person</Button>
          </Knopfreihe>
        </Stapel>
        <Stapel abstand="xs">
          <Textstufe stufe="meta" ton="schwach">
            fuss: rechtsbündig, Primär hinten
          </Textstufe>
          <Knopfreihe fuss>
            <Button>Abbrechen</Button>
            <Button type="primary" danger>
              Abschnitt auflösen
            </Button>
          </Knopfreihe>
        </Stapel>
      </Stapel>
    ),
  },
  {
    name: 'MetaZeile',
    title: 'MetaZeile (Nebenangaben eines Datensatzes)',
    group: 'Daten',
    height: 335,
    source: 'components/instrument/MetaZeile.tsx',
    content: () => (
      <Stapel abstand="md">
        <Stapel abstand="xs">
          <Textstufe stufe="kartentitel">RTW 1/83-1</Textstufe>
          <MetaZeile>
            <MetaZeile.Teil mono>HH-RK 1083</MetaZeile.Teil>
            <MetaZeile.Teil>Wache Nord</MetaZeile.Teil>
            <MetaZeile.Teil mono>17.11. 14:32</MetaZeile.Teil>
          </MetaZeile>
        </Stapel>
        <Stapel abstand="xs">
          <Textstufe stufe="kartentitel">Leitstelle Nord</Textstufe>
          <MetaZeile>
            <MetaZeile.Teil>Leitstelle</MetaZeile.Teil>
            <MetaZeile.Teil mono>040 4285-0</MetaZeile.Teil>
            <MetaZeile.Teil ton="alarm">nicht erreichbar</MetaZeile.Teil>
          </MetaZeile>
        </Stapel>
      </Stapel>
    ),
  },
  {
    name: 'Status',
    title: 'Status, Marke und Statusknopf (Rahmen heißt bedienbar)',
    group: 'Status',
    height: 520,
    source: 'components/instrument/Status.tsx',
    content: () => (
      <div className="ds-stapel">
        <div className="ds-fugenraster" data-fugenraster="">
          <StatusZelle ton="normal" wert={12} wort="bereit" />
          <StatusZelle ton="bedien" wert={4} wort="unterwegs" />
          <StatusZelle ton="achtung" wert={3} wort="Sprechwunsch" />
          <StatusZelle ton="alarm" wert={1} wort="ausgefallen" />
          <StatusZelle ton="neutral" wert={0} wort="gebunden" />
        </div>
        <div className="ds-reihe">
          <Status groesse="klein" ton="normal" code="S2" trenner wort="Einsatzbereit Wache" />
          <Status groesse="klein" ton="neutral" code="S3" trenner wort="Einsatz übernommen" />
          <Status groesse="klein" ton="achtung" code="S5" trenner wort="Sprechwunsch" />
          <Status groesse="klein" ton="alarm" code="S6" trenner wort="außer Dienst" />
        </div>
        <div className="ds-reihe">
          {Object.values(statusKategorie).map((darstellung) => (
            <Status key={darstellung.label} darstellung={darstellung} />
          ))}
          <Status ton="alarm" wort="unterbesetzt" />
        </div>
        <div className="ds-reihe">
          <Marke>ad-hoc</Marke>
          <Marke>Einheitsführer</Marke>
          <Marke>RTW</Marke>
          <Marke onEntfernen={() => {}}>Suche: „85“</Marke>
        </div>
        <div className="ds-reihe">
          <StatusKnopf
            darstellung={{ rolle: 'normal', label: 'Einsatzbereit Wache' }}
            code="S2"
            aria-label="Status von 85-1 ändern"
          />
          <StatusKnopf
            darstellung={{ rolle: 'achtung', label: 'Sprechwunsch' }}
            code="S5"
            aria-label="Status von 85-2 ändern"
          />
        </div>
        <div className="ds-reihe" style={{ width: 260 }}>
          <StatusKnopf
            variante="gross"
            darstellung={{ rolle: 'normal', label: 'Einsatzbereit Wache' }}
            code="2"
            aria-label="Status von 85-1 ändern"
          />
          <StatusBlock darstellung={{ rolle: 'neutral', label: 'Einsatz übernommen' }} code="3" />
        </div>
      </div>
    ),
  },
  {
    name: 'Kennzahl',
    title: 'Kennzahl und Kennzahlenband',
    group: 'Daten',
    height: 513,
    source: 'components/instrument/Kennzahl.tsx',
    regeln: ['Kennzahlenband', 'Eine Heimat je Zahl'],
    content: () => (
      <Kennzahlenband spalten={2} beschriftung="Lage in Zahlen">
        <Kennzahl titel="Betroffene" wert={42} notiz="davon 3 SK I" />
        <Kennzahl titel="Einheiten frei" wert={7} ton="normal" notiz="von 31 im Einsatz" />
        <Kennzahl titel="Aufträge überfällig" wert={2} ton="achtung" notiz="älteste 18 min" />
        <Kennzahl titel="Meldungen offen" wert={5} ton="alarm" notiz="Bestätigung überfällig" />
      </Kennzahlenband>
    ),
  },
  {
    name: 'KlappBand',
    title: 'Klappbares Kennzahlenband',
    group: 'Daten',
    height: 320,
    source: 'components/instrument/KlappBand.tsx',
    content: () => (
      <div style={{ display: 'grid', gap: 12 }}>
        <KlappBand
          seite="design-system-offen"
          titel="Unterbringung in Zahlen"
          kurzform="12 in Betreuung · 18 frei · 1 voll"
        >
          <Kennzahlenband spalten={3} beschriftung="Unterbringung in Zahlen">
            <Kennzahl titel="In Betreuung" wert={12} groesse="klein" />
            <Kennzahl titel="Frei" wert={18} groesse="klein" />
            <Kennzahl titel="Voll/überbelegt" wert={1} ton="alarm" groesse="klein" />
          </Kennzahlenband>
        </KlappBand>
      </div>
    ),
  },
  // Großbild (LLH-1747): die Vorschau hat kein ganzes Fenster, deshalb setzt sie die Einheit auf
  // 0,375 px fest (1920 px Bezug auf 720 px Karte), statt sie aus `vw`/`vh` zu nehmen.
  {
    name: 'GrossKennzahl',
    title: 'Großbild: Kennzahl',
    group: 'Großbild',
    height: 425,
    source: 'components/grossbild/GrossKennzahl.tsx',
    docAnchor: 'export default function GrossKennzahl',
    moreDoc: 'components/grossbild/grossMass.ts',
    content: () => (
      <div
        style={
          {
            '--lfh-gross-einheit': '0.375px',
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            gap: 12,
          } as CSSProperties
        }
      >
        <GrossKennzahl titel="Betroffene" wert={248} notiz="· 2 ohne Sichtung" />
        <GrossKennzahl titel="Kräfte" wert="0/12/58//70" groesse="zahlKlein" notiz="14 Einheiten" />
        <GrossKennzahl titel="Vermisste" wert={3} ton="alarm" notiz="1 seit über 4 h" />
        <GrossKennzahl titel="Lagebericht" wert="—" notiz="nicht freigegeben" />
      </div>
    ),
  },
  {
    name: 'GrossZeile',
    title: 'Großbild: Zeilen',
    group: 'Großbild',
    height: 383,
    source: 'components/grossbild/GrossZeile.tsx',
    docAnchor: 'export function GrossZeilen',
    content: () => (
      <div style={{ '--lfh-gross-einheit': '0.375px' } as CSSProperties}>
        <GrossZeilenVorschau />
      </div>
    ),
  },
  {
    name: 'Segmentleiste',
    title: 'Segmentleiste (Filter, Umbruch, als Formularfeld)',
    group: 'Bedienung',
    height: 425,
    source: 'components/instrument/Segmentleiste.tsx',
    // Die zweite Leiste zeigt den Zeilenumbruch im Wortlaut (Ablösung im Handschuh-Betrieb).
    // `alignItems` hält beide Leisten so breit wie ihre Segmente, wie in der App.
    content: () => (
      <div className="ds-stapel" style={{ alignItems: 'flex-start' }}>
        <Segmentleiste<string>
          beschriftung="Meldungen filtern"
          wert="offen"
          onWechsel={nichts}
          optionen={[
            { wert: 'alle', label: 'Alle' },
            { wert: 'offen', label: 'Offen' },
            { wert: 'erledigt', label: 'Erledigt' },
            { wert: 'archiv', label: 'Archiv', gesperrt: 'Nur Einsatzleitung' },
          ]}
        />
        <Segmentleiste<string>
          beschriftung="Ansicht"
          wert="laufend"
          onWechsel={nichts}
          optionen={[
            { wert: 'laufend', label: 'Laufend' },
            { wert: 'ohne', label: 'Ohne\nSchicht' },
            { wert: 'vergangen', label: 'Vergangen' },
          ]}
        />
        {/* Als Formularfeld (Spec `bedien-umschalten`): kurze Wahl im `Form`, Beschriftung darüber. */}
        <Form layout="vertical" initialValues={{ raeumung: 'laeuft' }} style={{ width: '100%' }}>
          <Form.Item name="raeumung" label="Räumungszustand" style={{ marginBottom: 0 }}>
            <SegmentFeld<string>
              beschriftung="Räumungszustand"
              optionen={[
                { wert: 'angeordnet', label: 'Angeordnet' },
                { wert: 'laeuft', label: 'Läuft' },
                { wert: 'geraeumt', label: 'Geräumt' },
              ]}
            />
          </Form.Item>
        </Form>
      </div>
    ),
  },
  {
    name: 'AlarmZeile',
    title: 'AlarmZeile „Handlungsbedarf“ (Einträge, Ruhe, unvollständig, Großbild)',
    group: 'Rückmeldung',
    height: 390,
    source: 'components/instrument/AlarmZeile.tsx',
    content: () => (
      <MemoryRouter>
        <div style={{ display: 'grid', gap: 8 }}>
          <AlarmZeile
            daten={{
              stand: 'vollstaendig',
              fehlend: [],
              eintraege: [
                {
                  art: 'sofort',
                  rolle: 'alarm',
                  text: '1 Sofortmeldung · älteste 2 min',
                  voll: '1 Sofortmeldung · älteste 2 min',
                  bezug: [],
                },
                {
                  art: 'kritisch',
                  rolle: 'alarm',
                  text: 'kritisch: UHS Turnhalle',
                  voll: 'kritisch: UHS Turnhalle',
                  bezug: [],
                },
                {
                  art: 'erinnerung',
                  rolle: 'achtung',
                  text: '1 Erinnerung fällig',
                  voll: '1 Erinnerung fällig',
                  bezug: [],
                },
              ],
            }}
            ziel={() => '/meldungen'}
          />
          <AlarmZeile daten={{ stand: 'vollstaendig', fehlend: [], eintraege: [] }} />
          <AlarmZeile
            daten={{ stand: 'unvollstaendig', fehlend: ['Rückmeldungen'], eintraege: [] }}
          />
          {/* Größe `grossbild` (LLH-1931): Maße über `grossMass`, hier mit festgesetzter Einheit. */}
          <div style={{ '--lfh-gross-einheit': '0.375px' } as CSSProperties}>
            <AlarmZeile
              groesse="grossbild"
              daten={{
                stand: 'vollstaendig',
                fehlend: [],
                eintraege: [
                  {
                    art: 'vermisst',
                    rolle: 'alarm',
                    text: '1 vermisst',
                    voll: '1 vermisst',
                    bezug: [],
                  },
                  {
                    art: 'auftrag',
                    rolle: 'alarm',
                    text: '1 Auftrag überfällig',
                    voll: '1 Auftrag überfällig',
                    bezug: [],
                  },
                ],
              }}
            />
          </div>
        </div>
      </MemoryRouter>
    ),
  },
  {
    name: 'Sammelbanner',
    title: 'Sammelbanner',
    group: 'Rückmeldung',
    height: 213,
    source: 'components/instrument/Sammelbanner.tsx',
    content: () => (
      <Sammelbanner aktion={{ label: 'Anzeigen', onKlick: nichts }}>12 neue Meldungen</Sammelbanner>
    ),
  },
  {
    name: 'Zustaende',
    title: 'Zustände: Seite und Paneel (laden, leer, Fehler)',
    group: 'Rückmeldung',
    height: 1217,
    source: 'components/SeitenZustand.tsx',
    moreDoc: 'components/instrument/PaneelZustand.tsx',
    content: () => <ZustaendeBeispiel />,
  },
  {
    name: 'SeitenAnfang',
    title: 'Startfläche einer leeren Liste (Wege mit Zahl, Erwartetes)',
    group: 'Rückmeldung',
    height: 1208,
    source: 'components/SeitenAnfang.tsx',
    docAnchor: 'export function SeitenAnfang',
    styles: ['components/seitenAnfang.css', 'icons/icons.css'],
    content: () => <SeitenAnfangBeispiel />,
  },
  {
    name: 'Hinweis',
    title: 'Hinweis: Rechte, Warnstufe und Alert auf der Statusfläche',
    group: 'Rückmeldung',
    height: 880,
    source: 'components/SpeicherHinweis.tsx',
    moreDoc: 'components/instrument/WarnstufenHinweis.tsx',
    styles: ['icons/icons.css'],
    content: () => <HinweisBeispiel />,
  },
  {
    name: 'InlineAngabe',
    title: 'InlineAngabe (geschlossen, leer, offen)',
    group: 'Bedienung',
    height: 602,
    source: 'components/InlineAngabe.tsx',
    content: () => (
      <Datenraster spalten={1} beschriftung="Angaben">
        <Datenfeld label="Leitstellen-Nr." mono>
          <InlineAngabeBeispiel etikett="Leitstellen-Nr." wert="LST-26-08812" />
        </Datenfeld>
        <Datenfeld label="Bemerkung">
          <InlineAngabeBeispiel etikett="Bemerkung" wert="" />
        </Datenfeld>
        <Datenfeld label="Einsatzstichwort">
          <InlineAngabeBeispiel etikett="Einsatzstichwort" wert="THL 2" />
        </Datenfeld>
      </Datenraster>
    ),
    interact: async (container) => {
      const ausloeser = [...container.querySelectorAll('button')].filter(
        (knopf) => knopf.getAttribute('aria-label') === 'Einsatzstichwort bearbeiten',
      );
      if (ausloeser.length !== 2) {
        throw new Error('Design System: Auslöser „Einsatzstichwort bearbeiten“ nicht gefunden');
      }
      for (const knopf of ausloeser) await act(async () => knopf.click());
    },
  },
  {
    name: 'Verbindungen',
    title: 'Verbindungen (Funk und Telefon getrennt; Liste offen)',
    group: 'Bedienung',
    height: 1025,
    source: 'components/VerbindungenFeld.tsx',
    moreDoc: 'components/FunkUndTelefon.tsx',
    content: () => (
      <div className="ds-stapel">
        <Datenraster spalten={1} beschriftung="Anzeige">
          <FunkUndTelefon
            rufname="Florian Celle 1-46-1"
            sprechgruppen={[
              {
                id: 1,
                bezeichnung: '412_F_DRK',
                betriebsart: 'TMO',
                aktiv: true,
                einsatz_lokal: false,
                einsatz_id: null,
                sortier: 1,
              },
            ]}
            verbindungen={BEISPIEL_VERBINDUNGEN}
          />
        </Datenraster>
        <Datenraster spalten={1} beschriftung="Bearbeiten">
          <Datenfeld label="Telefon und weitere Verbindungen" breit>
            <VerbindungenBeispiel />
          </Datenfeld>
        </Datenraster>
      </div>
    ),
    interact: async (container) => {
      const ausloeser = [...container.querySelectorAll('button')].filter(
        (knopf) =>
          knopf.getAttribute('aria-label') === 'Telefon und weitere Verbindungen bearbeiten',
      );
      if (ausloeser.length !== 2) {
        throw new Error(
          'Design System: Auslöser „Telefon und weitere Verbindungen bearbeiten“ fehlt',
        );
      }
      for (const knopf of ausloeser) await act(async () => knopf.click());
    },
  },
  {
    name: 'Uebung',
    title: 'Übungsmarke: Band und Marke',
    group: 'Status',
    height: 236,
    source: 'components/instrument/Uebung.tsx',
    content: () => (
      <div className="ds-stapel">
        <UebungsBand einsatz={{ einsatzart: 'uebung' }} />
        <div className="ds-reihe">
          <UebungsMarke einsatz={{ einsatzart: 'uebung' }} />
          <span>Starkregen Nord</span>
        </div>
      </div>
    ),
  },
  {
    name: 'Sichtung',
    title: 'Sichtungsmarke (BBK)',
    group: 'Status',
    height: 240,
    source: 'components/SichtungsTag.tsx',
    docAnchor: 'export default function SichtungsTag',
    content: () => (
      <div className="ds-stapel">
        <div className="ds-reihe">
          {SICHTUNGEN.map((k) => (
            <SichtungsTag key={k} kategorie={k} />
          ))}
        </div>
        <div className="ds-reihe">
          {SICHTUNGEN.map((k) => (
            <SichtungsTag key={k} kategorie={k} form="kompakt" />
          ))}
          <SichtungsTag kategorie={null} form="kompakt" />
        </div>
      </div>
    ),
  },
  {
    name: 'BearbeitbaresPaneel',
    title: 'BearbeitbaresPaneel (offen und gesperrt)',
    group: 'Formular',
    height: 751,
    source: 'components/instrument/BearbeitbaresPaneel.tsx',
    content: () => <BearbeitbaresPaneelBeispiel />,
    interact: async (container) => {
      const ausloeser = [...container.querySelectorAll('button')].filter(
        (knopf) => knopf.getAttribute('aria-label') === 'Funk bearbeiten',
      );
      if (ausloeser.length !== 2) {
        throw new Error('Design System: Auslöser „Funk bearbeiten“ nicht gefunden');
      }
      for (const knopf of ausloeser) await act(async () => knopf.click());
      if (container.querySelectorAll('[data-lfh="paneel-sperrgrund"]').length !== 2) {
        throw new Error('Design System: „Telefon“ steht nicht gesperrt mit Grund');
      }
    },
  },
  {
    name: 'Knopf',
    title: 'Knopf (primär, Standard, Text, Gefahr, gesperrt, mit Symbol)',
    group: 'Eingabe',
    height: 361,
    source: 'theme/tokens.ts',
    docAnchor: 'export function antdKnopf',
    styles: ['icons/icons.css'],
    content: () => (
      <div className="ds-stapel">
        <div className="ds-reihe">
          <Button type="primary">Erfassen</Button>
          <Button>Bearbeiten</Button>
          <Button type="text">Abbrechen</Button>
          <Button danger>Stornieren</Button>
        </div>
        <div className="ds-reihe">
          <Button type="primary" disabled>
            Erfassen
          </Button>
          <Button disabled>Bearbeiten</Button>
          <Button type="text" disabled>
            Abbrechen
          </Button>
          <Button danger disabled>
            Stornieren
          </Button>
        </div>
        <div className="ds-reihe">
          <Button type="primary" icon={<IconPlus />}>
            Meldung erfassen
          </Button>
          <Button icon={<IconStift />}>Bearbeiten</Button>
          <Button aria-label="Weitere Aktionen" icon={<IconPunkteSenkrecht />} />
        </div>
      </div>
    ),
  },
  {
    name: 'Eingabefeld',
    title: 'Eingabefeld (Feld mit Breitenstufe, Pflicht mit Fehlerzeile, FeldFehler)',
    group: 'Eingabe',
    height: 903,
    source: 'components/instrument/Feld.tsx',
    moreDoc: 'components/instrument/FeldFehler.tsx',
    styles: ['anzeige/ZeitpunktEingabe.css'],
    content: () => <EingabefeldBeispiel />,
    interact: beendeBewegung,
  },
  {
    name: 'Formularlayout',
    title: 'Formularlayout (Feldgruppen im Formularpaneel, Speicherleiste)',
    group: 'Eingabe',
    height: 915,
    source: 'components/instrument/Formularpaneel.tsx',
    content: () => <FormularlayoutBeispiel />,
  },
  {
    name: 'Dialog',
    title: 'Dialog: ErfassungsModal (Felder und Fuß, Serienmodus)',
    group: 'Eingabe',
    height: 1173,
    source: 'components/Erfassung.tsx',
    docAnchor: 'export function ErfassungsModal',
    regeln: [
      'Zwei Muster.',
      'Ein Sendeverb.',
      'Ein Enter-Vertrag nach Feldart',
      'Ein Pflichtfehler „‹Feld› fehlt“',
    ],
    styles: ['components/Erfassung.css'],
    content: () => <DialogBeispiel />,
    interact: beendeBewegung,
  },
  {
    name: 'Speicherleiste',
    title: 'Speicherleiste (SpeicherKnopf, Punkt am geänderten Feld)',
    group: 'Formular',
    height: 520,
    source: 'components/speicherLeiste.ts',
    docAnchor: 'export function speicherLeisteStil',
    content: () => <SpeicherleisteBeispiel />,
  },
  {
    name: 'Geheimfeld',
    title: 'Geheimfeld (nicht gesetzt, gesetzt, offen, unlesbar, gesperrt, nur lesen)',
    group: 'Formular',
    height: 830,
    source: 'components/Geheimfeld.tsx',
    docAnchor: 'export default function Geheimfeld',
    content: () => <GeheimfeldBeispiel />,
  },
  {
    name: 'StammdatenFeld',
    title: 'StammdatenFeld (aus Stammdaten oder frei)',
    group: 'Formular',
    height: 420,
    source: 'components/StammdatenFeld.tsx',
    docAnchor: 'export default function StammdatenFeld',
    content: () => <StammdatenFeldBeispiel />,
  },
  {
    name: 'DokumentEntwurf',
    title: 'DokumentEntwurf (Bearbeiten und Lesefassung)',
    group: 'Formular',
    height: 1687,
    source: 'entwurf/DokumentEntwurf.tsx',
    docAnchor: 'export default function DokumentEntwurf',
    styles: [
      'entwurf/dokumentEntwurf.css',
      'components/MarkdownEditor.css',
      'components/Markdown.css',
    ],
    content: () => (
      <div className="ds-stapel">
        <DokumentEntwurfBeispiel />
        <DokumentEntwurfBeispiel />
      </div>
    ),
    // Die Ansicht ist innerer Zustand des Bausteins: die zweite Instanz je Thema in die Lesefassung.
    interact: async (container) => {
      const umschalter = [...container.querySelectorAll('[data-lfh="dokument-entwurf"]')]
        .filter((_, i) => i % 2 === 1)
        .map((entwurf) =>
          [...entwurf.querySelectorAll<HTMLButtonElement>('button[role="tab"]')].find(
            (tab) => tab.textContent === 'Lesefassung',
          ),
        );
      if (umschalter.length !== 2 || umschalter.some((tab) => !tab)) {
        throw new Error('Design System: Umschalter „Lesefassung“ nicht gefunden');
      }
      for (const tab of umschalter) await act(async () => tab!.click());
      const lesen = container.querySelectorAll('[data-lfh="entwurf-lesefassung"]:not([hidden])');
      const bearbeiten = container.querySelectorAll(
        '[data-lfh="entwurf-abschnitte"]:not([hidden])',
      );
      if (lesen.length !== 2 || bearbeiten.length !== 2) {
        throw new Error('Design System: DokumentEntwurf zeigt nicht je Thema beide Ansichten');
      }
      // Das mitwachsende Feld (`autoSize`) misst seine Höhe; jsdom hat kein Layout und setzt
      // `height: 0px`. Statt der Messung wächst das Feld im Browser mit dem Inhalt, wie in der App.
      for (const feld of container.querySelectorAll('textarea')) {
        feld.style.removeProperty('height');
        feld.style.setProperty('field-sizing', 'content');
      }
    },
  },
  {
    name: 'Gesperrt',
    title: 'Frei und gesperrt',
    group: 'Bedienung',
    height: 360,
    source: 'index.css',
    ruleHead: 'Gesperrt trägt die Sperre ohne Farbe',
    moreDoc: 'theme/gesperrtZeichen.guard.test.ts',
    content: () => (
      <div className="ds-stapel">
        <div className="ds-reihe">
          <Button type="primary">Speichern</Button>
          <Button type="primary" disabled>
            Speichern
          </Button>
          <Button>Drucken</Button>
          <Button disabled>Drucken</Button>
        </div>
        <div className="ds-reihe">
          <Input aria-label="Funkrufname (frei)" defaultValue="Florian Celle 1-46-1" />
          <Input aria-label="Funkrufname (gesperrt)" defaultValue="Florian Celle 1-46-1" disabled />
        </div>
        <div className="ds-reihe">
          <SegmentedBeispiel />
        </div>
      </div>
    ),
  },
  {
    name: 'BreiteHalten',
    title: 'Kopfaktion mit wechselndem Wortlaut (frei und gesperrt)',
    group: 'Bedienung',
    height: 275,
    source: 'components/BreiteHalten.tsx',
    docAnchor: 'export default function BreiteHalten',
    content: () => (
      <div className="ds-stapel">
        <div className="ds-reihe">
          <Button danger>
            <BreiteHalten reserve={['Auflösen (noch 00 Personen)']}>Auflösen</BreiteHalten>
          </Button>
        </div>
        <div className="ds-reihe">
          <Button danger disabled>
            <BreiteHalten reserve={['Auflösen (noch 00 Personen)']}>
              Auflösen (noch 1 Person)
            </BreiteHalten>
          </Button>
        </div>
      </div>
    ),
  },
  {
    name: 'DashboardListen',
    title: 'Dashboard-Baukasten (Abschnitte, Gliederung, Strom)',
    group: 'Flächen',
    height: 1350,
    source: 'components/instrument/ListenPaneel.tsx',
    docAnchor: 'export function ListenAbschnitt',
    moreDoc: 'components/instrument/StromPaneel.tsx',
    styles: ['components/instrument/gliederungsPaneel.css'],
    client: true,
    content: () => <DashboardListenBeispiel />,
  },
  {
    name: 'Tabelle',
    title: 'Tabelle: KatalogTabelle mit Suche, Spalten, Filtern und Zeilenmenü',
    group: 'Daten',
    height: 921,
    source: 'components/KatalogTabelle.tsx',
    docAnchor: 'export type KatalogSpalte<T>',
    moreDoc: 'components/tabellenFilter.tsx',
    client: true,
    content: () => <TabelleBeispiel />,
  },
  {
    name: 'Diagramm',
    title: 'Diagramm-Baukasten (Säulen, Stufe, Spannenbalken, Ablesung)',
    group: 'Daten',
    height: 826,
    source: 'components/instrument/diagramm/Diagramm.tsx',
    ruleHead: 'Diagramm-Baukasten',
    content: () => <DiagrammBeispiel />,
    interact: async (container) => {
      const bilder = container.querySelectorAll('svg[data-lfh="ds-diagramm-saeulen"]');
      if (bilder.length !== 2) throw new Error('Design System: Säulendiagramm nicht gefunden');
      for (const bild of bilder) {
        await act(async () => {
          bild.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
          bild.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
        });
      }
    },
  },
  {
    name: 'Bilanz',
    title: 'Bilanz-Wasserfall (woraus ein Bestand entsteht)',
    group: 'Daten',
    height: 240,
    source: 'components/instrument/diagramm/Bilanz.tsx',
    ruleHead: 'Diagramm-Baukasten',
    content: () => <BilanzBeispiel />,
  },
  {
    name: 'Wasserfall',
    title: 'Vorgangs-Wasserfall (wo ein Vorgang hängt)',
    group: 'Daten',
    height: 260,
    source: 'components/instrument/diagramm/Wasserfall.tsx',
    ruleHead: 'Diagramm-Baukasten',
    content: () => <WasserfallBeispiel />,
  },
  {
    name: 'Zeitdarstellung',
    title: 'Zeitdarstellung (taktisch und Datum mit Uhrzeit)',
    group: 'Daten',
    height: 355,
    source: 'anzeige/zeitDarstellung.ts',
    ruleHead: 'Zeitdarstellung',
    content: () => <ZeitdarstellungBeispiel />,
  },
  {
    name: 'Zeiteingabe',
    title: 'Zeiteingabe (Wert mit Schnellwahl, leer, unlesbar)',
    group: 'Formular',
    height: 640,
    source: 'anzeige/ZeitpunktEingabe.tsx',
    styles: ['anzeige/ZeitpunktEingabe.css'],
    content: () => <ZeiteingabeBeispiel />,
    interact: tippeInZeitfelder,
  },
  {
    name: 'Ortsfeld',
    title: 'Ortsfeld (leer, verortet, nur Text; Kartenbild nur in der App)',
    group: 'Formular',
    height: 1146,
    source: 'anzeige/Ortsfeld.tsx',
    docAnchor: 'export function Ortsfeld',
    content: () => <OrtsfeldBeispiel />,
    interact: warteAufOrtVorschau,
  },
  {
    name: 'Alarmzone',
    title: 'Alarmzone (gebündelt, aufgeklappt)',
    group: 'Rückmeldung',
    height: 490,
    source: 'alarm/AlarmZone.tsx',
    docAnchor: 'export default function AlarmZone',
    content: () => <AlarmZoneBeispiel />,
    interact: async (wurzel) => {
      const knopf = [...wurzel.querySelectorAll('button')].find((b) =>
        b.textContent?.startsWith('+ 2 weitere'),
      );
      if (!knopf) throw new Error('Design System: „+ 2 weitere“ fehlt an der Alarmzone');
      await act(async () => knopf.click());
    },
  },
  {
    name: 'Eingaenge',
    title: 'Eingänge (Knopf im Kopf und Eingangsband)',
    group: 'Rückmeldung',
    height: 590,
    source: 'alarm/EingaengeKnopf.tsx',
    docAnchor: 'export default function EingaengeKnopf',
    moreDoc: 'alarm/Eingangsband.tsx',
    content: () => <EingaengeBeispiel />,
    interact: holeEingangsband,
  },
  {
    name: 'SichtungsWahl',
    title: 'SichtungsWahl (BBK-Flächen, ohne und mit Wahl)',
    group: 'Fach',
    height: 445,
    source: 'personen/SichtungsWahl.tsx',
    docAnchor: 'export interface SichtungsWahlProps',
    client: true,
    content: () => <SichtungsWahlBeispiel />,
  },
  {
    name: 'Koerperschema',
    title: 'Körperschema (Lesen)',
    group: 'Fach',
    height: 870,
    source: 'personen/koerperschema/Koerperschema.tsx',
    docAnchor: 'export interface KoerperschemaProps',
    client: true,
    content: () => <KoerperschemaBeispiel />,
  },
  {
    name: 'TaktischeZeichen',
    title: 'Taktische Zeichen (Einheit, Fahrzeug, Gefahr; Meldebildzeile)',
    group: 'Fach',
    height: 375,
    source: 'zeichen/EinsatzZeichen.tsx',
    moreDoc: 'zeichen/zeichenTheme.ts',
    content: () => <TaktischeZeichenBeispiel />,
  },
];

function ThemaAbschnitt({ dunkel, children }: { dunkel: boolean; children: ReactNode }) {
  return (
    <ConfigProvider
      locale={deDE}
      // Ohne Klassen-Hash: der trennt nur die Stile zweier Themes, die in antd 6 ohnehin über
      // CSS-Variablen laufen. Mit ihm stünde jedes Komponenten-CSS je Thema einmal in der Datei.
      // Fester Schlüssel der Variablenklasse je Thema, gleich in Server- und Client-Render.
      theme={{
        ...antdThema(dunkel, DICHTE),
        hashed: false,
        cssVar: { key: dunkel ? 'css-var-nacht' : 'css-var-tag' },
      }}
      button={antdKnopf(DICHTE)}
      collapse={antdKlappkopf(DICHTE)}
      checkbox={antdKaestchen(DICHTE)}
      radio={antdOptionsknopf(DICHTE)}
    >
      {/* Der Modus der App je Abschnitt (d78gipem D5): Bausteine mit `useModusFarben` (Modulpanel,
         Seitenkopf) folgen sonst im Tag der Vorgabe Nacht. */}
      <ThemeModusFest effektiv={dunkel ? 'dark' : 'light'} dichte={DICHTE}>
        <section className="ds-thema" data-theme={dunkel ? 'dark' : 'light'}>
          <Augenbraue als="h2">{dunkel ? 'Nacht' : 'Tag'}</Augenbraue>
          <div className="ds-inhalt">{children}</div>
        </section>
      </ThemeModusFest>
    </ConfigProvider>
  );
}

function tree(spec: PreviewSpec, cache: ReturnType<typeof createCache>): ReactElement {
  return (
    <StyleProvider cache={cache} mock="server">
      <main className="ds-themen" aria-label={spec.title}>
        <ThemaAbschnitt dunkel>{spec.content()}</ThemaAbschnitt>
        <ThemaAbschnitt dunkel={false}>{spec.content()}</ThemaAbschnitt>
      </main>
    </StyleProvider>
  );
}

/** Markup und antd-CSS einer Vorschau. */
export async function renderPreview(spec: PreviewSpec): Promise<{ html: string; css: string }> {
  const cache = createCache();
  if (!spec.interact && !spec.client) {
    const html = renderToString(tree(spec, cache));
    return { html, css: extractStyle(cache, { plain: true }) };
  }
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(tree(spec, cache)));
  await spec.interact?.(container);
  // Vor dem Aushängen: danach ist der Cache leer (Kopf dieser Datei).
  const result = { html: container.innerHTML, css: extractStyle(cache, { plain: true }) };
  await act(async () => root.unmount());
  container.remove();
  return result;
}

/** Stile des Rahmens um die Bausteine: nur Anordnung, Farben aus den Rollen der App. */
export const LAYOUT_CSS = [
  'html,body{margin:0;padding:0}',
  'body{background:var(--lfh-grund);color:var(--lfh-text);font-family:var(--lfh-schrift-text)}',
  '.ds-themen{display:flex;flex-direction:column}',
  '.ds-thema{background:var(--lfh-grund);color:var(--lfh-text);padding:16px;display:flex;flex-direction:column;gap:12px}',
  '.ds-thema h2{margin:0}',
  '.ds-inhalt{max-width:720px}',
  '.ds-stapel{display:flex;flex-direction:column;gap:12px}',
  '.ds-reihe{display:flex;flex-wrap:wrap;gap:8px;align-items:center}',
  // antds Eingabefeld ist 100 % breit; nebeneinander teilen sich zwei die Reihe.
  '.ds-reihe>.ant-input{flex:1 1 200px;width:auto}',
  '.ds-fugenraster{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:1px;background:var(--lfh-linie);border:1px solid var(--lfh-linie)}',
  '.ds-feld{display:flex;flex-direction:column;gap:4px;margin-top:12px;max-width:320px;font-size:13px}',
].join('\n');
