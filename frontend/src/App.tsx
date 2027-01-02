import { createRoutesFromElements, Navigate, Outlet, Route } from 'react-router';
import { Fragment, lazy, Suspense } from 'react';
import type { ReactElement, ReactNode } from 'react';
import RequireAuth from './routes/RequireAuth';
import { useSitzungsWache } from './auth/useSitzungsWache';
import BenutzerKonfliktDialog from './auth/BenutzerKonfliktDialog';
import SitzungBeendetDialog from './auth/SitzungBeendetDialog';
import SitzungErneuernDialog from './auth/SitzungErneuernDialog';
import AppLayout from './components/AppLayout';
import RollWiederherstellung from './components/RollWiederherstellung';
import SprungZumInhalt from './components/SprungZumInhalt';
import Fehlergrenze from './components/Fehlergrenze';
import { SeitenSkeleton } from './components/SeitenZustand';
import LoginPage from './pages/LoginPage';
import AppAnmeldungPage from './pages/AppAnmeldungPage';
import KoppelnPage from './geraet/KoppelnPage';
import HelferWeichePage from './geraet/HelferWeichePage';
import HelferOrgWeichePage from './geraet/HelferOrgWeichePage';
import { HELFER_ORG_PFAD } from './api/helferGeraete';
import KopplungBeendetPage from './geraet/KopplungBeendetPage';
import GeraeteLayout, {
  GeraetAbschnittRahmen,
  GeraetAufnahme,
  GeraetBetreuungRahmen,
  GeraetBetroffenAufnahme,
  GeraetBr,
  GeraetEinheitRahmen,
  GeraetEinsatzRahmen,
  GeraetFuehrungRahmen,
  GeraetMaterialRahmen,
  GeraetMeldungen,
  GeraetNachschub,
  GeraetVerpflegung,
  GeraetVerpflegungAusgabe,
  GeraetMaterialWeitergeben,
  GeraetStart,
  GeraetMonitor,
  GeraetStelle,
  GeraetUhsRahmen,
  GeraetUhs,
} from './geraet/GeraeteLayout';
import GeraetPatientenPage from './geraet/GeraetPatientenPage';
import GeraetBetroffenePage from './geraet/GeraetBetroffenePage';
import GeraetBetreuungsstellePage from './geraet/GeraetBetreuungsstellePage';
import GeraetRegistrierlisteDruckPage from './geraet/GeraetRegistrierlisteDruckPage';
import GeraetAbschnittPage from './geraet/GeraetAbschnittPage';
import GeraetAuftraegePage from './geraet/GeraetAuftraegePage';
import GeraetMeldenPage from './geraet/GeraetMeldenPage';
import GeraetStatusPage from './geraet/GeraetStatusPage';
import GeraetKontaktePage from './geraet/GeraetKontaktePage';
import GeraetMaterialPage from './geraet/material/GeraetMaterialPage';
import MaterialPostenPage from './geraet/material/MaterialPostenPage';
import { NachschubMeldenKnopf } from './geraet/material/NachschubMelden';
import EinsaetzePage from './pages/EinsaetzePage';
import BenutzerPage from './pages/BenutzerPage';
import FahrzeugDetailPage from './stammdaten/FahrzeugDetailPage';
import AnbindungAnsicht from './pages/einstellungen/AnbindungAnsicht';
import AdapterAnsicht from './pages/einstellungen/AdapterAnsicht';
import EinheitVorlageDetailPage from './stammdaten/EinheitVorlageDetailPage';
import DrehbuchEditorPage from './stammdaten/DrehbuchEditorPage';
import PersonalDetailPage from './stammdaten/PersonalDetailPage';
import ProfilPage from './pages/ProfilPage';
// Nicht lazy: als eigener Chunk kippt er die Chunk-Aufteilung, und der Haupt-Chunk sprengt das
// Precache-Limit (vite.config.ts, `maximumFileSizeToCacheInBytes`).
import BenachrichtigungenPage from './pages/BenachrichtigungenPage';
import EtbPage from './pages/EtbPage';
import EtbWeiche from './pages/EtbWeiche';
import EtbDruckPage from './pages/EtbDruckPage';
import DruckVorschau from './components/druck/DruckVorschau';
import PersonenDruckPage from './pages/PersonenDruckPage';
import PassListeDruckPage from './pages/PassListeDruckPage';
import AnmeldelisteDruckPage from './pages/AnmeldelisteDruckPage';
import PersonDruckPage from './pages/PersonDruckPage';
import TiereDruckPage from './pages/TiereDruckPage';
import SchaedenDruckPage from './pages/SchaedenDruckPage';
import EinsatzberichtDruckPage from './pages/EinsatzberichtDruckPage';
import EinsatzakteDruckPage from './pages/EinsatzakteDruckPage';
import ChatPage from './pages/ChatPage';
import ErinnerungenPage from './pages/ErinnerungenPage';
import AuftraegePage from './pages/AuftraegePage';
import AuftraegeWeiche from './pages/AuftraegeWeiche';
import MeldungenPage from './pages/MeldungenPage';
import NachforderungenPage from './pages/NachforderungenPage';
import LagemeldungenPage from './pages/LagemeldungenPage';
import EinsatzdatenPage from './pages/EinsatzdatenPage';
import EinsatzEinstellungenPage from './pages/EinsatzEinstellungenPage';
import EinsatzAllgemein from './pages/einstellungen/EinsatzAllgemein';
import EinsatzVerhalten from './pages/einstellungen/EinsatzVerhalten';
import EinsatzAufbewahrung from './pages/einstellungen/EinsatzAufbewahrung';
import EinsatzModule from './pages/einstellungen/EinsatzModule';
import EinsatzPegel from './pages/einstellungen/EinsatzPegel';
import EinsatzKennzahlen from './pages/einstellungen/EinsatzKennzahlen';
import EinsatzAbloesung from './pages/einstellungen/EinsatzAbloesung';
import EinsatzUnterkunft from './pages/einstellungen/EinsatzUnterkunft';
import EinsatzBenachrichtigungen from './pages/einstellungen/EinsatzBenachrichtigungen';
import EinsatzGeraete from './pages/einstellungen/EinsatzGeraete';
import EinsatzZugriff from './pages/einstellungen/EinsatzZugriff';
import EinsatzAnzeige from './pages/einstellungen/EinsatzAnzeige';
import EinsatzSpeicher from './pages/einstellungen/EinsatzSpeicher';
import FahrzeugePage from './pages/FahrzeugePage';
import MaterialPage from './pages/MaterialPage';
import PersonalWeiterleitung from './kraefte/personen/PersonalWeiterleitung';
import KraefteSeite from './pages/KraefteSeite';
import KraefteWeiche from './pages/KraefteWeiche';
import MeldungenWeiche from './pages/MeldungenWeiche';
import EinheitenWeiterleitung from './pages/EinheitenWeiterleitung';
import EinheitDetailPage from './pages/EinheitDetailPage';
import EinheitAusVorlagePage from './pages/EinheitAusVorlagePage';
import EinsatzkraftPage from './pages/EinsatzkraftPage';
import EinsatzabschnittePage from './pages/EinsatzabschnittePage';
import GefahrenPage from './pages/gefahren/GefahrenPage';
import BetroffeneWeiche from './pages/BetroffeneWeiche';
import PersonenPage from './pages/PersonenPage';
import LageDashboardPage from './pages/lage-dashboard/LageDashboardPage';
import UeberblickPage from './pages/fuehrung/UeberblickPage';
import UeberblickWeiche from './pages/UeberblickWeiche';
import TierePage from './pages/TierePage';
import TiereDetailPage from './pages/TiereDetailPage';
import SchaedenPage from './pages/SchaedenPage';
import DokumentePage from './pages/DokumentePage';
import LagebesprechungPage from './pages/LagebesprechungPage';
import FunkplanPage from './pages/FunkplanPage';
import FernmeldewesenStart from './fernmeldewesen/FernmeldewesenStart';
import InfotelefonPage from './pages/InfotelefonPage';
import AbloesungPage from './pages/AbloesungPage';
import BetreuungPage from './pages/BetreuungPage';
import BetreuungsstelleDetailPage from './pages/BetreuungsstelleDetailPage';
import RegistrierlisteDruckPage from './pages/RegistrierlisteDruckPage';
import UnterkunftPlanenPage from './pages/UnterkunftPlanenPage';
import EvakuierungPage from './pages/EvakuierungPage';
import EvakuierungsbezirkPage from './pages/EvakuierungsbezirkPage';
import VerpflegungPage from './pages/VerpflegungPage';
import AusgabeAnsicht from './verpflegung/AusgabeAnsicht';
import TagAusVorlage from './verpflegung/TagAusVorlage';
import WetterPegelPage from './pages/WetterPegelPage';
import SchaedenDetailPage from './pages/SchaedenDetailPage';
import PersonenDetailPage from './pages/PersonenDetailPage';
import AufnahmePage from './pages/personen/AufnahmePage';
import LageberichtePage from './pages/LageberichtePage';
import LageberichtDetailPage from './pages/LageberichtDetailPage';
import BefehlDetailPage from './pages/BefehlDetailPage';
import AuftragDruckPage from './pages/AuftragDruckPage';
import SchichtplanDruckPage from './pages/SchichtplanDruckPage';
import UnfallhilfsstellenPage from './pages/UnfallhilfsstellenPage';
import UnfallhilfsstellenDefault from './pages/UnfallhilfsstellenDefault';
import UhsDetailPage from './pages/uhs/UhsDetailPage';
import BereitstellungsraeumePage from './pages/bereitstellungsraum/BereitstellungsraeumePage';
import BereitstellungsraeumeDefault from './pages/bereitstellungsraum/BereitstellungsraeumeDefault';
import BrDetailPage from './pages/bereitstellungsraum/BrDetailPage';
import AdminLayout from './admin/AdminLayout';
import { VerlaufMerken } from './routing/VerlaufMerken';
import DemoDatenPage from './admin/DemoDatenPage';
import BereitschaftUebersicht from './admin/BereitschaftUebersicht';
import AufbewahrungUebersicht from './aufbewahrung/AufbewahrungUebersicht';
import ZugangsprotokollPage from './zugangsprotokoll/ZugangsprotokollPage';
import NurMitPlanungsrecht from './planung/NurMitPlanungsrecht';
import {
  adminGruppen,
  adminBenutzerPfad,
  defaultAdminPfad,
  ersteSektionPfad,
} from './admin/adminNav';
import EinsatzRahmenWahl from './einsatz/EinsatzRahmenWahl';
import DefaultModulRedirect from './einsatz/DefaultModulRedirect';
import SeiteNichtGefunden from './einsatz/SeiteNichtGefunden';
import ModulRedirect from './einsatz/ModulRedirect';
import AltpfadWeiterleitung from './einsatz/AltpfadWeiterleitung';
import ModulStub from './einsatz/ModulStub';
import { ModulGerippeSeite } from './einsatz/ModulWechselGerippe';
import { modulRegistry } from './einsatz/modulRegistry';
import {
  EINSTELLUNGEN_SEKTIONEN,
  GERAET_START_PFAD,
  BENACHRICHTIGUNGEN_PFAD,
  HILFE_PFAD,
  KOPPELN_PFAD,
  HELFER_PFAD,
  EXTERN_PFAD,
  EINGANG_PFAD,
  KOPPLUNG_BEENDET_PFAD,
  kartePfad,
} from './routing/deeplinks';
import LiveStatusBanner from './live/LiveStatusBanner';
import { useOrgLiveStream } from './live/useOrgLiveStream';
import { abgleichFuer, useOfflineSync } from './offline/useOfflineSync';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { ArbeitsplatzProvider } from './arbeitsplatz/ArbeitsplatzProvider';
import { useEinsatzFolgt } from './arbeitsplatz/useEinsatzFolgt';
import { useFensterAuftraege } from './arbeitsplatz/fensterZiele';
import { useTonImArbeitsplatz } from './alarm/arbeitsplatzAlarm';
import { CommandPaletteProvider } from './command-palette/CommandPaletteProvider';
import { HilfeSeitenleisteProvider } from './hilfe/HilfeSeitenleisteProvider';
import { RundgangProvider } from './hilfe/rundgang/RundgangProvider';

const LagekartePage = lazy(() => import('./pages/LagekartePage'));
// MapLibre gehört nicht ins Bündel der Gerätehülle (wie `LagekartePage`).
const GeraetAbschnittKarte = lazy(() => import('./geraet/GeraetAbschnittKarte'));
// Hilfe (LFH-1096): eigener Chunk mit den Kapiteltexten; der Service Worker hält ihn vor.
const HilfePage = lazy(() => import('./hilfe/HilfePage'));
const LagebildExternPage = lazy(() => import('./extern/LagebildExternPage'));
const DokumentEingangPage = lazy(() => import('./extern/DokumentEingangPage'));
// Wand (LLH-2730): ein eigenes Fenster, nicht im Startbündel.
const WandPage = lazy(() => import('./arbeitsplatz/WandPage'));
const NeuigkeitenPage = lazy(() => import('./neuigkeiten/NeuigkeitenPage'));
// Regie der Übung (LLH-2717): nur in Übungen gebraucht, deshalb nachgeladen.
const RegiePage = lazy(() => import('./pages/einsatzdaten/regie/RegiePage'));
const RegieplanDruckPage = lazy(() => import('./pages/einsatzdaten/regie/RegieplanDruckPage'));
const AuswertungPage = lazy(() => import('./pages/einsatzdaten/regie/AuswertungPage'));
const AuswertungDruckPage = lazy(() => import('./pages/einsatzdaten/regie/AuswertungDruckPage'));
// Karte ohne Einsatz (LLH-2574): MapLibre in eigenem Chunk wie `LagekartePage`.
const KartePage = lazy(() => import('./karte/KartePage'));
// Vorplanung ohne Einsatz (LLH-1586): eigener Chunk, nur Planer kommen hierher.
const PlanungenPage = lazy(() => import('./planung/PlanungenPage'));
const PlanungPage = lazy(() => import('./planung/PlanungPage'));
const PlanungDruckPage = lazy(() => import('./planung/PlanungDruckPage'));
// Karte einer Planung (LLH-2582): eigener Chunk wie `KartePage`.
const PlanungKartePage = lazy(() => import('./karte/PlanungKartePage'));
// Skizze an der Karte ohne Einsatz (LLH-2583): im Chunk der Karte.
const SkizzeKartePage = lazy(() => import('./karte/SkizzeKartePage'));
// Archivakte (LFH-23, LLH-1494): eigener Chunk, nur der System-Admin kommt hierher. Der Haupt-Chunk
// liegt an der Precache-Grenze (`maximumFileSizeToCacheInBytes` in vite.config.ts).
const ArchivAktePage = lazy(() => import('./aufbewahrung/ArchivAktePage'));

/**
 * Module mit echter Implementierung; alle übrigen rendern den ModulStub.
 * Gekeyt nach `ModulEintrag.key`, nicht nach `route` — bei `gefahrenzonen` weichen beide ab.
 */
const MODUL_ELEMENTE: Record<string, ReactElement> = {
  ueberblick: <UeberblickWeiche alt={<UeberblickPage />} />,
  'lage-dashboard': <LageDashboardPage />,
  etb: <EtbWeiche alt={<EtbPage />} />,
  chat: <ChatPage />,
  erinnerungen: <ErinnerungenPage />,
  auftraege: <AuftraegeWeiche alt={<AuftraegePage />} />,
  meldungen: <MeldungenWeiche sicht="meldungen" alt={<MeldungenPage />} />,
  nachforderungen: <NachforderungenPage />,
  lagemeldungen: <MeldungenWeiche sicht="lage" alt={<LagemeldungenPage />} />,
  einsatzdaten: <EinsatzdatenPage />,
  'einsatz-einstellungen': <EinsatzEinstellungenPage />,
  fahrzeuge: <FahrzeugePage />,
  material: <MaterialPage />,
  verpflegung: <VerpflegungPage />,
  // Die Personalliste ist die Ansicht „Personen“ der Kräfte (LLH-2543); die Adresse leitet dorthin.
  personal: <PersonalWeiterleitung />,
  // LLH-2542: die Gliederung steht auf der Tafel, „?einheit=“ öffnet den Arbeitsplatz.
  einheiten: <EinheitenWeiterleitung />,
  einsatzabschnitte: <EinsatzabschnittePage />,
  lagebesprechung: <LagebesprechungPage />,
  // LLH-2601: die Modulroute des Fernmeldewesens zeigt den Kommunikationsplan; der Funkplan
  // (Darstellungen Tabelle, Fernmeldeskizze, Sprechgruppen) ist die Unterroute `funkplan`.
  fernmeldewesen: <FernmeldewesenStart />,
  // i6k6mzed: das Informationstelefon ist ein eigenes Modul (design.md D3).
  infotelefon: <InfotelefonPage />,
  dokumente: <DokumentePage />,
  abloesung: <AbloesungPage />,
  'wetter-pegel': <WetterPegelPage />,
  personen: <BetroffeneWeiche alt={<PersonenPage />} />,
  unfallhilfsstellen: <UnfallhilfsstellenDefault />,
  evakuierung: <EvakuierungPage />,
  betreuung: <BetreuungPage />,
  bereitstellungsraeume: <BereitstellungsraeumeDefault />,
  tiere: <TierePage />,
  schaeden: <SchaedenPage />,
  lageberichte: <LageberichtePage />,
  // Nachgeladene Module: derselbe Kopf mit Gerippe wie beim Modulwechsel (LLH-1838, D3).
  lagekarte: (
    <Suspense fallback={<ModulGerippeSeite modulKey="lagekarte" />}>
      <LagekartePage />
    </Suspense>
  ),
  // Tafel (nachgeladen, mit Gerippe) oder Ansicht „Personen“ (LLH-2543): `KraefteSeite` wählt.
  // Im neuen Rahmen die Tafel der „Lebenslinie“, auch unter der Adresse einer Einheit.
  kraefteuebersicht: <KraefteWeiche alt={<KraefteSeite />} />,
  gefahrenzonen: <GefahrenPage />,
};

/**
 * Sektions-Routen der Einsatz-Einstellungen. Der bare Pfad `…/einstellungen` (Ziel von
 * `modulZielRoute`) leitet auf die erste Sektion aus `EINSTELLUNGEN_SEKTIONEN` um, sonst
 * stünde das Layout mit leerem `<Outlet>` da. `Navigate` relativ, weil `App` die `:id` nicht kennt.
 */
const EINSTELLUNGEN_ROUTEN = (
  <>
    <Route index element={<Navigate to={EINSTELLUNGEN_SEKTIONEN[0].key} replace />} />
    <Route path="allgemein" element={<EinsatzAllgemein />} />
    <Route path="verhalten" element={<EinsatzVerhalten />} />
    <Route path="aufbewahrung" element={<EinsatzAufbewahrung />} />
    <Route path="module" element={<EinsatzModule />} />
    <Route path="pegel" element={<EinsatzPegel />} />
    <Route path="kennzahlen" element={<EinsatzKennzahlen />} />
    <Route path="abloesung" element={<EinsatzAbloesung />} />
    <Route path="unterkunft" element={<EinsatzUnterkunft />} />
    <Route path="benachrichtigungen" element={<EinsatzBenachrichtigungen />} />
    <Route path="geraete" element={<EinsatzGeraete />} />
    <Route path="zugriff" element={<EinsatzZugriff />} />
    <Route path="speicher" element={<EinsatzSpeicher />} />
    <Route path="anzeige" element={<EinsatzAnzeige />} />
    {/* Unbekanntes Segment → erste Sektion, statt ein leeres `<Outlet>` unter markiertem Reiter. */}
    <Route path="*" element={<Navigate to={`../${EINSTELLUNGEN_SEKTIONEN[0].key}`} replace />} />
  </>
);

/**
 * Genau eine Betriebszeile für alle angemeldeten Routen; globale Topbar und
 * Einsatz-Workspace bleiben darunter Geschwister.
 */
function BetriebsLayout() {
  const { benutzer, konflikt, unterbrechung } = useAuth();
  useOfflineSync(
    abgleichFuer(benutzer, konflikt !== null || unterbrechung !== null),
    benutzer?.speicher_kennung,
  );
  // Org-Strom außerhalb eines Einsatzes (LFH-734); im Einsatz ruht er von selbst.
  useOrgLiveStream(benutzer != null);
  return (
    <>
      {/* Erster Tab-Halt jeder Rahmen-Seite, auch vor den Knöpfen einer gestörten Betriebszeile
          (nufmon70 D1, `frontend/AGENTS.md`, Rahmen, „Sprunglink zum Inhalt“). */}
      <SprungZumInhalt />
      <LiveStatusBanner benutzerId={benutzer?.id} klebend />
      {/* Herkunft je Verlaufseintrag für den Rückweg im Ortspfad (LLH-1997, `ListenRueckweg`). */}
      <VerlaufMerken />
      {/* Rollposition beim Zurück (LLH-1826): Stab und Einsatzrahmen, nicht die Gerätehülle. */}
      <RollWiederherstellung />
      <Outlet />
    </>
  );
}

/** Persistenter Rahmen auch für Login, globale Verwaltung und Einsatz-Routen. */
function App() {
  return (
    <AuthProvider>
      {/* Über der Palette, damit ihr Strg/⌘+↵ das andere Fenster kennt (LLH-2729). */}
      <Arbeitsplatz>
        {/* Über der Palette, damit sie „Hilfe zu dieser Seite“ anbietet (LLH-1824). */}
        <HilfeSeitenleisteProvider>
          {/* Über der Palette, damit sie „Rundgang“ anbietet (LLH-1990). */}
          <RundgangProvider>
            <CommandPaletteProvider>
              <SitzungsLayout />
            </CommandPaletteProvider>
          </RundgangProvider>
        </HilfeSeitenleisteProvider>
      </Arbeitsplatz>
    </AuthProvider>
  );
}

/**
 * Arbeitsplatz (LLH-2727): Fenster derselben persönlichen Anmeldung kennen sich. Ein gekoppeltes
 * Gerät und ein Tab im Benutzerkonflikt bleiben ein Fenster für sich.
 */
function Arbeitsplatz({ children }: { children: ReactNode }) {
  const { benutzer, geraet, konflikt } = useAuth();
  const benutzerId = benutzer && !geraet && !konflikt ? benutzer.id : null;
  return <ArbeitsplatzProvider benutzerId={benutzerId}>{children}</ArbeitsplatzProvider>;
}

function SitzungsLayout() {
  useSitzungsWache();
  return (
    <>
      <EinsatzFolgt />
      <FensterAuftraege />
      <Outlet />
      {/* Benutzerwechsel in einem anderen Tab (LFH-387) — neben der Wache, über jeder Route. */}
      <BenutzerKonfliktDialog />
      {/* Sitzung im Betrieb beendet (LLH-1770): Anmeldung über der montierten, verdeckten Seite. */}
      <SitzungBeendetDialog />
      {/* Vor der Höchstdauer (LLH-2322): Hinweis und Erneuern über der sichtbaren Seite. */}
      <SitzungErneuernDialog />
    </>
  );
}

/** Der Einsatz folgt dem anderen Fenster (LLH-2727), ein Ton je Arbeitsplatz (LLH-2728); ein
 *  Bauteil für sich, damit beides nicht den ganzen Rahmen neu zeichnet. */
function EinsatzFolgt() {
  useEinsatzFolgt();
  useTonImArbeitsplatz();
  return null;
}

/** Zeigen und Öffnen im anderen Fenster (LLH-2729); wie `EinsatzFolgt` ein Bauteil für sich. */
function FensterAuftraege() {
  useFensterAuftraege();
  return null;
}

/** Eine Routenquelle für Browser und Integrationstests; keine nachgelagerten Routes. */
export const appRouten = createRoutesFromElements(
  // Letztes Netz (LLH-1822, D1): fängt, was ein Rahmen selbst wirft, ohne `AuthProvider`.
  <Route element={<App />} errorElement={<Fehlergrenze rahmen="wurzel" />}>
    <Route path="/login" element={<LoginPage />} />
    {/* Hilfe (LFH-1096): ohne Sitzung offen, das Kapitel „Anmelden“ braucht man davor. */}
    {[HILFE_PFAD, `${HILFE_PFAD}/:kapitel`].map((pfad) => (
      <Route
        key={pfad}
        path={pfad}
        element={
          <Suspense fallback={null}>
            <HilfePage />
          </Suspense>
        }
      />
    ))}
    {/* Gerätekopplung (LFH-892): Einlösen und Ende ohne Sitzung, ohne Anmeldung für Personen. */}
    <Route path={KOPPELN_PFAD} element={<KoppelnPage />} />
    <Route path={KOPPLUNG_BEENDET_PFAD} element={<KopplungBeendetPage />} />
    {/* Weiche der Helfer-App: ohne Sitzung, ohne Abruf, der Code steht im Fragment. */}
    <Route path={HELFER_PFAD} element={<HelferWeichePage />} />
    {/* Weiche des Org-QR (LLH-2456): ohne Sitzung, ohne Abruf, der Code steht im Fragment. */}
    <Route path={HELFER_ORG_PFAD} element={<HelferOrgWeichePage />} />
    {/* Lagebild für Externe (LLH-1496): ohne Sitzung, der Schlüssel steht im Fragment. */}
    <Route
      path={EXTERN_PFAD}
      element={
        <Suspense fallback={null}>
          <LagebildExternPage />
        </Suspense>
      }
    />
    {/* Dokumenten-Eingang für Externe (LLH-2292): ohne Sitzung, der Code steht im Fragment. */}
    <Route
      path={EINGANG_PFAD}
      element={
        <Suspense fallback={null}>
          <DokumentEingangPage />
        </Suspense>
      }
    />
    <Route element={<RequireAuth />}>
      {/* Wand (LLH-2730): Fläche des Lagemonitors ohne Rahmen und ohne Betriebszeile, für den
          Fernseher am Arbeitsplatz; nur für Personen, ein Gerät leitet `RequireAuth` um. */}
      <Route
        path="/einsaetze/:id/wand"
        element={
          <Suspense fallback={null}>
            <WandPage />
          </Suspense>
        }
      />
      {/* Hülle eines gekoppelten Geräts; die Ansichten hängen darunter (LFH-892, design.md D9). */}
      <Route path={GERAET_START_PFAD} element={<GeraeteLayout />}>
        {/* Fehlergrenze je Rahmen (LLH-1822, D1): pfadlos, damit die Hülle stehen bleibt. */}
        <Route errorElement={<Fehlergrenze rahmen="geraet" />}>
          <Route index element={<GeraetStart />} />
          <Route path=":id" element={<GeraetEinsatzRahmen />}>
            <Route errorElement={<Fehlergrenze rahmen="geraet" />}>
              <Route index element={<GeraetStart />} />
              <Route path="monitor" element={<GeraetMonitor />} />
              {/* Bereitstellungsraum (LFH-1042): der eigene Raum und die Meldungen. */}
              <Route path="br/:brId" element={<GeraetBr />} />
              <Route path="meldungen" element={<GeraetMeldungen />} />
              {/* Nachschub und Ausfall an die Einsatzleitung (LLH-2538), neben den Postenseiten. */}
              <Route path="material/nachschub" element={<GeraetNachschub />} />
              {/* Weitergeben an eine Einheit im Raum (LLH-2537), nur am BR-Gerät. */}
              <Route path="material/:emId/weitergeben" element={<GeraetMaterialWeitergeben />} />
              <Route path="verpflegung" element={<GeraetVerpflegung />} />
              {/* Ausgabeansicht je Zeitfenster (LLH-1032); die Startseite bleibt die Liste. */}
              <Route
                path="verpflegung/:zeitfensterId/ausgabe"
                element={<GeraetVerpflegungAusgabe />}
              />
              {/* UHS-Ansichten; ein Lagemonitor landet hier auf seiner Startseite. */}
              <Route element={<GeraetUhsRahmen />}>
                <Route path="patienten" element={<GeraetPatientenPage />} />
                <Route path="patienten/:personId" element={<PersonenDetailPage />} />
                <Route path="aufnahme" element={<GeraetAufnahme />} />
                <Route path="uhs/:uhsId" element={<GeraetUhs />} />
                <Route path="stelle" element={<GeraetStelle />} />
              </Route>
              {/* Reiter „Material“ (LLH-2536): Liste und je Posten Zählseite oder Status, an den
                  UHS-Geräten und seit LLH-2555 am Bereitstellungsraum. */}
              <Route path="material" element={<GeraetMaterialRahmen />}>
                <Route
                  index
                  element={<GeraetMaterialPage kopfAktion={<NachschubMeldenKnopf />} />}
                />
                <Route path=":emId" element={<MaterialPostenPage />} />
              </Route>
              {/* Betreuungsstelle (LFH-1041); jede andere Ansicht landet auf ihrer Startseite. */}
              <Route element={<GeraetBetreuungRahmen />}>
                <Route path="betroffene" element={<GeraetBetroffenePage />} />
                <Route path="betroffene/aufnahme" element={<GeraetBetroffenAufnahme />} />
                <Route path="betroffene/:personId" element={<PersonenDetailPage />} />
                <Route path="betreuung" element={<GeraetBetreuungsstellePage />} />
                {/* Registrierliste der eigenen Stelle drucken (LLH-1616). */}
                <Route
                  path="betreuung/registrierliste/druck"
                  element={
                    <DruckVorschau>
                      <GeraetRegistrierlisteDruckPage />
                    </DruckVorschau>
                  }
                />
              </Route>
              {/* Abschnittsansicht (LFH-1043); jede andere Ansicht landet auf ihrer Startseite. */}
              <Route element={<GeraetAbschnittRahmen />}>
                <Route path="abschnitt" element={<GeraetAbschnittPage />} />
                <Route
                  path="karte"
                  element={
                    <Suspense fallback={<div>Karte wird geladen…</div>}>
                      <GeraetAbschnittKarte />
                    </Suspense>
                  }
                />
              </Route>
              {/* Aufträge und Melden: Abschnittsgerät und Einheitengerät (LLH-1579). */}
              <Route element={<GeraetFuehrungRahmen />}>
                <Route path="auftraege" element={<GeraetAuftraegePage />} />
                <Route path="melden" element={<GeraetMeldenPage />} />
              </Route>
              {/* Status und Kontakte der eigenen Einheit (LLH-1579, LLH-1580). */}
              <Route element={<GeraetEinheitRahmen />}>
                <Route path="status" element={<GeraetStatusPage />} />
                <Route path="kontakte" element={<GeraetKontaktePage />} />
              </Route>
              <Route path="*" element={<GeraetStart />} />
            </Route>
          </Route>
          <Route path="*" element={<GeraetStart />} />
        </Route>
      </Route>
      {/* Bestätigung im Systembrowser für die Lageline-App (LFH-818): ohne Rahmen, wie die Anmeldung. */}
      <Route path="/app-anmeldung" element={<AppAnmeldungPage />} />
      <Route element={<BetriebsLayout />}>
        {/* Ebene 1 — globale Shell */}
        <Route element={<AppLayout />}>
          {/* Fehlergrenze je Rahmen (LLH-1822, D1): pfadlos, damit Kopf und Menü stehen bleiben. */}
          <Route errorElement={<Fehlergrenze rahmen="ebene1" />}>
            <Route path="/einsaetze" element={<EinsaetzePage />} />
            <Route path="/neuigkeiten" element={<NeuigkeitenPage />} />
            <Route path={kartePfad()} element={<KartePage />} />
            <Route path="/karte/skizzen/:skizzeId" element={<SkizzeKartePage />} />
            <Route
              path="/planungen"
              element={
                <NurMitPlanungsrecht>
                  <PlanungenPage />
                </NurMitPlanungsrecht>
              }
            />
            <Route
              path="/planungen/:planungId"
              element={
                <NurMitPlanungsrecht>
                  <PlanungPage />
                </NurMitPlanungsrecht>
              }
            />
            <Route
              path="/planungen/:planungId/karte"
              element={
                <NurMitPlanungsrecht>
                  <PlanungKartePage />
                </NurMitPlanungsrecht>
              }
            />
            <Route
              path="/planungen/:planungId/druck"
              element={
                <NurMitPlanungsrecht>
                  <DruckVorschau>
                    <PlanungDruckPage />
                  </DruckVorschau>
                </NurMitPlanungsrecht>
              }
            />
            {/* Alt-Link bleibt als Redirect in die Admin-Sidebar. */}
            <Route path="/benutzer" element={<Navigate to={adminBenutzerPfad()} replace />} />
            <Route path="/stammdaten" element={<Navigate to="/admin/stammdaten" replace />} />
            <Route path="/profil" element={<ProfilPage />} />
            <Route path={BENACHRICHTIGUNGEN_PFAD} element={<BenachrichtigungenPage />} />
            <Route path="/admin" element={<AdminLayout />}>
              {/* Fehlergrenze je Rahmen (LLH-1822, D1): pfadlos, das Verwaltungsmenü bleibt stehen. */}
              <Route errorElement={<Fehlergrenze rahmen="verwaltung" />}>
                <Route index element={<Navigate to={defaultAdminPfad()} replace />} />
                <Route path="uebersicht" element={<BereitschaftUebersicht />} />
                {adminGruppen.map((g) => (
                  <Fragment key={g.key}>
                    {/* Gruppen-Bare-Pfad → erste Sektion (z. B. /admin/stammdaten → …/stichworte). */}
                    <Route
                      path={g.key}
                      element={<Navigate to={ersteSektionPfad(g.key)} replace />}
                    />
                    {g.sektionen.map((s) => (
                      <Route key={s.key} path={`${g.key}/${s.key}`} element={s.element} />
                    ))}
                  </Fragment>
                ))}
                <Route path="benutzer" element={<BenutzerPage />} />
                {/* Demo-Daten (LFH-690): die Seite schützt sich selbst (System-Admin UND Status 200). */}
                <Route path="demo-daten" element={<DemoDatenPage />} />
                {/* Aufbewahrung (LFH-23): nur für den System-Admin, beide Seiten schützen sich selbst;
               eine ungültige id leitet auf die Übersicht. */}
                <Route path="aufbewahrung" element={<AufbewahrungUebersicht />} />
                <Route
                  path="aufbewahrung/:einsatzId"
                  element={
                    <Suspense fallback={<SeitenSkeleton />}>
                      <ArchivAktePage />
                    </Suspense>
                  }
                />
                {/* Zugangsprotokoll (LFH-1097): nur für den System-Admin, die Seite schützt sich selbst. */}
                <Route path="zugangsprotokoll" element={<ZugangsprotokollPage />} />
                {/* Stammdaten-Detailrouten liegen IM `AdminLayout`, damit die Sidebar als Rückweg bleibt,
               und neben der `adminGruppen`-Schleife, weil die Registry keine Detailadressen führt. */}
                <Route path="stammdaten/fahrzeuge/:fahrzeugId" element={<FahrzeugDetailPage />} />
                <Route path="stammdaten/personal/:personalId" element={<PersonalDetailPage />} />
                <Route
                  path="stammdaten/einheiten/:vorlageId"
                  element={<EinheitVorlageDetailPage />}
                />
                <Route path="stammdaten/drehbuecher/:drehbuchId" element={<DrehbuchEditorPage />} />
                {/* Ansicht einer Anbindung (LLH-1652); die Seite schützt die Schreibwege selbst. */}
                <Route path="einstellungen/anbindungen/:zugangId" element={<AnbindungAnsicht />} />
                {/* Ansicht eines Adapters (LLH-2018); die Seite schützt die Schreibwege selbst. */}
                <Route
                  path="einstellungen/anbindungen/adapter/:adapterId"
                  element={<AdapterAnsicht />}
                />
              </Route>
            </Route>
          </Route>
        </Route>
        {/* Ebene 2 — Einsatz-Workspace */}
        <Route path="/einsaetze/:id" element={<EinsatzRahmenWahl />}>
          {/* Fehlergrenze je Rahmen (LLH-1822, D1): pfadlos, damit Kopf, Rail und Modulleiste
              stehen bleiben; ein `errorElement` am Layout selbst ersetzte den Rahmen. */}
          <Route errorElement={<Fehlergrenze rahmen="einsatz" />}>
            <Route index element={<DefaultModulRedirect />} />
            {modulRegistry.map((m) => (
              <Route
                key={m.key}
                path={m.route}
                element={
                  m.verweistAuf ? (
                    <ModulRedirect to={m.verweistAuf} />
                  ) : (
                    (MODUL_ELEMENTE[m.key] ?? <ModulStub modul={m} />)
                  )
                }
              >
                {/* Die Einstellungs-Sektionen hängen HIER statt unter einem eigenen
                 <Route path="einstellungen">, sonst stünden zwei Routen mit demselben Pfad nebeneinander. */}
                {m.key === 'einsatz-einstellungen' && EINSTELLUNGEN_ROUTEN}
              </Route>
            ))}
            <Route path="unfallhilfsstellen/liste" element={<UnfallhilfsstellenPage />} />
            <Route path="unfallhilfsstellen/:uhsId" element={<UhsDetailPage />} />
            <Route path="bereitstellungsraeume/liste" element={<BereitstellungsraeumePage />} />
            <Route path="bereitstellungsraeume/:brId" element={<BrDetailPage />} />
            <Route path="lageberichte/:lbId" element={<LageberichtDetailPage />} />
            <Route path="auftraege/befehle/:befehlId" element={<BefehlDetailPage />} />
            {/* Druckansicht eines Auftrags (LLH-1171): das Detail führt hierher, Modul aus `auftraege/`. */}
            <Route
              path="auftraege/:auftragId/druck"
              element={
                <DruckVorschau>
                  <AuftragDruckPage />
                </DruckVorschau>
              }
            />
            {/* Druckansicht des Schichtplans (LLH-1557): Unterroute der Ablösung. */}
            <Route
              path="abloesung/schichtplan/druck"
              element={
                <DruckVorschau>
                  <SchichtplanDruckPage />
                </DruckVorschau>
              }
            />
            <Route
              path="einheiten/:einheitId"
              element={<KraefteWeiche alt={<EinheitDetailPage />} />}
            />
            {/* Einheit aus Vorlage bilden (LLH-1049): Ziel des Dialogs „Einheit bilden“. */}
            <Route path="einheiten/aus-vorlage/:vorlageId" element={<EinheitAusVorlagePage />} />
            {/* Personenansicht einer Einsatzkraft (LLH-1060); `?personal=` bleibt Zeilenmarke der Liste. */}
            <Route path="personal/:epId" element={<EinsatzkraftPage />} />
            {/* Statisches Segment vor der dynamischen Detail-Route (React Router rankt ohnehin statisch höher). */}
            <Route path="personen/aufnahme" element={<AufnahmePage />} />
            {/* ETB-Druckansicht (LFH-22), Filter aus der Adresse. */}
            <Route
              path="etb/druck"
              element={
                <DruckVorschau>
                  <EtbDruckPage />
                </DruckVorschau>
              }
            />
            {/* Druckansichten der Modul-Listen (LFH-727), Seitenfilter aus der Adresse. */}
            <Route
              path="personen/druck"
              element={
                <DruckVorschau>
                  <PersonenDruckPage />
                </DruckVorschau>
              }
            />
            <Route
              path="personen/pass-druck"
              element={
                <DruckVorschau>
                  <PassListeDruckPage />
                </DruckVorschau>
              }
            />
            {/* Anmeldeliste für die Leitstelle (LLH-2552), ohne Auswahl. */}
            <Route
              path="personen/anmeldung-druck"
              element={
                <DruckVorschau>
                  <AnmeldelisteDruckPage />
                </DruckVorschau>
              }
            />
            <Route
              path="tiere/druck"
              element={
                <DruckVorschau>
                  <TiereDruckPage />
                </DruckVorschau>
              }
            />
            <Route
              path="schaeden/druck"
              element={
                <DruckVorschau>
                  <SchaedenDruckPage />
                </DruckVorschau>
              }
            />
            {/* Einsatzbericht (LFH-726): Unterroute der Einsatzdaten, die nie ausgeblendet oder
              gesperrt sind; die Rechte prüft der Bericht je Quelle selbst. */}
            <Route
              path="einsatzdaten/bericht"
              element={
                <DruckVorschau>
                  <EinsatzberichtDruckPage />
                </DruckVorschau>
              }
            />
            <Route
              path="einsatzdaten/akte"
              element={
                <DruckVorschau>
                  <EinsatzakteDruckPage />
                </DruckVorschau>
              }
            />
            {/* Regie der Übung (LLH-2717): Unterroute der Einsatzdaten; die Rechte prüft der
              Server je Route, die Seite zeigt ohne „Übung leiten“ nur Zustand und Uhr. */}
            <Route path="einsatzdaten/regie" element={<RegiePage />} />
            <Route
              path="einsatzdaten/regie/druck"
              element={
                <DruckVorschau>
                  <RegieplanDruckPage />
                </DruckVorschau>
              }
            />
            {/* Auswertung der Übung (LLH-2724): lesbar auch nach dem Ende und dem Abschluss. */}
            <Route path="einsatzdaten/regie/auswertung" element={<AuswertungPage />} />
            <Route
              path="einsatzdaten/regie/auswertung/druck"
              element={
                <DruckVorschau>
                  <AuswertungDruckPage />
                </DruckVorschau>
              }
            />
            {/* Funkplan S6 (LFH-548): Unterroute des Moduls Fernmeldewesen (LLH-2601); die Startseite
              ist der Kommunikationsplan, seine frühere Unterroute leitet auf das Modul. */}
            <Route path="fernmeldewesen/funkplan" element={<FunkplanPage />} />
            <Route
              path="fernmeldewesen/kommunikationsplan"
              element={<AltpfadWeiterleitung modul="fernmeldewesen" />}
            />
            {/* Ausgabeansicht eines Zeitfensters (LLH-1032): Unterroute des Moduls Verpflegung,
              `modulAusPfad` gatet sie über das Segment `verpflegung`. */}
            <Route path="verpflegung/:zeitfensterId/ausgabe" element={<AusgabeAnsicht />} />
            {/* Tag aus Vorlage anlegen (LLH-1058): Unterroute des Moduls; `modulAusPfad`
              gatet sie über das Segment `verpflegung`. */}
            <Route path="verpflegung/aus-vorlage" element={<TagAusVorlage />} />
            {/* Altadressen der S6-Werkzeuge unter dem Stab leiten dauerhaft um, samt `?ansicht=`
              (LLH-1180, design.md D7). `modulAusPfad` gatet sie nach dem Fernmeldewesen. */}
            <Route
              path="stab/funkplan"
              element={<AltpfadWeiterleitung modul="fernmeldewesen" unterpfad="funkplan" />}
            />
            <Route
              path="stab/kommunikationsplan"
              element={<AltpfadWeiterleitung modul="fernmeldewesen" />}
            />
            {/* Altadresse des Informationstelefons (i6k6mzed, design.md D3/D8): leitet dauerhaft auf
              das eigene Modul um, samt `?anruf=` und `?neu=1`; `modulAusPfad` gatet sie danach. */}
            <Route path="stab/infotelefon" element={<AltpfadWeiterleitung modul="infotelefon" />} />
            {/* Altadressen des entfernten Stabs samt Presse (i6k6mzed, design.md D8): führen in den
              Einsatz statt auf die Einsatzliste, ohne eigene Hinweisseite. `..` ist relativ zur
              Route, also `/einsaetze/:id`. */}
            <Route path="stab" element={<Navigate to=".." replace />} />
            <Route path="stab/presse" element={<Navigate to=".." replace />} />
            <Route
              path="stab/presse/mitteilungen/:mitteilungId"
              element={<Navigate to=".." replace />}
            />
            <Route path="personen/:personId" element={<PersonenDetailPage />} />
            <Route
              path="personen/:personId/druck"
              element={
                <DruckVorschau>
                  <PersonDruckPage />
                </DruckVorschau>
              }
            />
            <Route path="tiere/:tierId" element={<TiereDetailPage />} />
            <Route path="betreuung/:stelleId" element={<BetreuungsstelleDetailPage />} />
            {/* Unterkunftsrechner der Stelle (LLH-1520); gegatet über das Segment `betreuung`. */}
            <Route path="betreuung/:stelleId/unterkunft" element={<UnterkunftPlanenPage />} />
            {/* Registrierliste drucken (LLH-1616); gegatet über das Segment `betreuung`. */}
            <Route
              path="betreuung/:stelleId/registrierliste/druck"
              element={
                <DruckVorschau>
                  <RegistrierlisteDruckPage />
                </DruckVorschau>
              }
            />
            <Route path="schaeden/:schadenId" element={<SchaedenDetailPage />} />
            {/* Detailseite eines Evakuierungsbezirks; gegatet über das Segment `evakuierung`. */}
            <Route path="evakuierung/:bezirkId" element={<EvakuierungsbezirkPage />} />
            {/* Unbekannte Adresse im Einsatz (LLH-1729): bleibt im Rahmen und sagt „Seite nicht
              gefunden“, statt bis zur globalen Auffangroute auf die Einsatzliste durchzufallen. */}
            <Route path="*" element={<SeiteNichtGefunden />} />
          </Route>
        </Route>
      </Route>
    </Route>
    <Route path="*" element={<Navigate to="/einsaetze" replace />} />
  </Route>,
);
