import type { ReactNode } from 'react';
import { theme } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { Navigate, NavLink, Outlet, useParams, useSearchParams } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { ohneStand } from '../api/abrufZustand';
import { ladeEinsatz, ladeModulFreigaben } from '../api/einsaetze';
import { einsatzKeys } from '../api/queryKeys';
import type { Funktionsansicht, GeraetAnzeige, ModulFreigaben } from '../api/types';
import {
  IconBesteck,
  IconFunkmast,
  IconHausHerz,
  IconKachelraster,
  IconKarte,
  IconKistenstapel,
  IconKlemmbrettListe,
  IconLagerhalle,
  IconOrganigramm,
  IconPapierflieger,
  IconPersonPlus,
  IconPersonen,
  type Icon,
} from '../icons';
import { useEinsatzLiveStream } from '../live/useEinsatzLiveStream';
import LiveStatusBanner from '../live/LiveStatusBanner';
import SpiegelBand from '../einsatz/spiegel/SpiegelBand';
import { EINSATZKOPF_REFETCH_MS, UebungsBand, schriftStil } from '../components/instrument';
import { abgleichFuer, useOfflineSync } from '../offline/useOfflineSync';
import {
  EinsatzPfadeProvider,
  GERAET_BETREUUNG_PFADE,
  GERAET_PFADE,
} from '../routing/EinsatzPfade';
import {
  geraetAbschnittPfad,
  geraetAufnahmePfad,
  geraetAuftraegePfad,
  geraetBetreuungPfad,
  geraetBetroffenAufnahmePfad,
  geraetBetroffenePfad,
  geraetBrPfad,
  geraetKartePfad,
  geraetMaterialPfad,
  geraetMeldenPfad,
  geraetMeldungenPfad,
  geraetMonitorPfad,
  geraetPatientenPfad,
  geraetStatusPfad,
  geraetKontaktePfad,
  geraetStellePfad,
  geraetUhsPfad,
  geraetVerpflegungPfad,
  parseRouteId,
} from '../routing/deeplinks';
import { rahmenFarben } from '../theme/tokens';
import { SeitenLeer } from '../components/SeitenZustand';
import AufnahmePage from '../pages/personen/AufnahmePage';
import BrDetailPage from '../pages/bereitstellungsraum/BrDetailPage';
import MaterialWeitergebenSeite from './material/MaterialWeitergebenSeite';
import UhsDetailPage from '../pages/uhs/UhsDetailPage';
import VerpflegungPage from '../pages/VerpflegungPage';
import AusgabeAnsicht from '../verpflegung/AusgabeAnsicht';
import GeraetMeldungenPage from './GeraetMeldungenPage';
import NachschubMeldenPage from './material/NachschubMeldenPage';
import GeraetStellePage from './GeraetStellePage';
import LagemonitorPage from './LagemonitorPage';
import { useKeepBestaetigerLoaded } from './BestaetigtVonFeld';
import { GeraeteKopf } from './GeraeteKopf';
import { useAuftragsVibration } from './auftragsVibration';
import { geraetDarf } from './geraetSicht';

/** Ob die Ansicht eine der UHS-Ansichten ist, die die Seiten unter {@link GeraetUhsRahmen} nutzen. */
export function istUhsAnsicht(ansicht: Funktionsansicht): boolean {
  return ansicht === 'uhs-tablet' || ansicht === 'uhs-laptop';
}

/**
 * Startseite der Ansicht: Tablet und Laptop beginnen mit der Patientenliste ihrer UHS, die
 * Betreuungsstelle mit ihren Betroffenen, der Lagemonitor mit seinem Großbild, der
 * Bereitstellungsraum mit seinem Raum (LFH-1042), die Verpflegung mit ihren Zeitfenstern
 * (LFH-1044), die Einheit mit ihren Aufträgen (LLH-1579). Eine Ansicht ohne eigene Seiten (noch nicht freigeschaltet, LFH-1040) hat keine:
 * `null`.
 */
export function geraetStartPfad(geraet: GeraetAnzeige): string | null {
  switch (geraet.ansicht) {
    case 'lagemonitor':
      return geraetMonitorPfad(geraet.einsatz_id);
    case 'uhs-tablet':
    case 'uhs-laptop':
      return geraetPatientenPfad(geraet.einsatz_id);
    case 'betreuungsstelle':
      return geraetBetroffenePfad(geraet.einsatz_id);
    case 'einsatzabschnitt':
      return geraetAbschnittPfad(geraet.einsatz_id);
    case 'bereitstellungsraum':
      return geraet.stelle_id == null ? null : geraetBrPfad(geraet.einsatz_id, geraet.stelle_id);
    case 'verpflegung':
      return geraetVerpflegungPfad(geraet.einsatz_id);
    case 'einheit':
      return geraetAuftraegePfad(geraet.einsatz_id);
    // Der Helfer hat keine Seiten in der Hülle (Spec Helfer-App): er nutzt die Helfer-App.
    case 'helfer':
      return null;
    // Die gespielte Leitstelle läuft im Server (LLH-2721) und meldet sich nie an einer Hülle an.
    case 'leitstelle':
      return null;
  }
}

/** Leitet auf die Startseite der Ansicht (Index und jede fremde Adresse). */
export function GeraetStart() {
  const { geraet } = useAuth();
  if (!geraet) return <Navigate to="/einsaetze" replace />;
  const pfad = geraetStartPfad(geraet);
  // Ohne Startseite kein Umleiten: jede Seite führte wieder hierher.
  if (!pfad) return <SeitenLeer titel="Ansicht nicht verfügbar" />;
  return <Navigate to={pfad} replace />;
}

/** Hält `:id` beim eigenen Einsatz; eine fremde Einsatz-ID führt zur Startseite. */
export function GeraetEinsatzRahmen() {
  const { geraet } = useAuth();
  const { id } = useParams();
  if (!geraet || parseRouteId(id) !== geraet.einsatz_id) return <GeraetStart />;
  return <Outlet />;
}

/** Die Seiten der UHS-Ansichten; jede andere Ansicht landet auf ihrer Startseite. */
export function GeraetUhsRahmen() {
  const { geraet } = useAuth();
  if (!geraet || !istUhsAnsicht(geraet.ansicht)) return <GeraetStart />;
  return <Outlet />;
}

/**
 * Reiter „Material“ (LLH-2536, LLH-2555): nur die Ansichten, die Material am eigenen Ort buchen
 * (`material-feld`: UHS-Tablet, UHS-Laptop, Bereitstellungsraum), und nur mit gebundener Stelle;
 * jede andere landet auf ihrer Startseite.
 */
export function GeraetMaterialRahmen() {
  const { geraet } = useAuth();
  if (
    !geraet ||
    (geraet.uhs_id ?? geraet.stelle_id) == null ||
    !geraetDarf(geraet, 'material-feld')
  ) {
    return <GeraetStart />;
  }
  return <Outlet />;
}

/** Die Seiten der Betreuungsstelle (LFH-1041); jede andere Ansicht landet auf ihrer Startseite. */
export function GeraetBetreuungRahmen() {
  const { geraet } = useAuth();
  if (!geraet || geraet.ansicht !== 'betreuungsstelle') return <GeraetStart />;
  return <Outlet />;
}

/** Die Seiten der Abschnittsansicht (LFH-1043); jede andere Ansicht landet auf ihrer Startseite. */
export function GeraetAbschnittRahmen() {
  const { geraet } = useAuth();
  if (!geraet || geraet.ansicht !== 'einsatzabschnitt') return <GeraetStart />;
  return <Outlet />;
}

/**
 * Aufträge und Melden (LFH-1043, LLH-1579): Abschnittsgerät und Einheitengerät teilen die Seiten,
 * den Bereich schneidet der Server zu. Jede andere Ansicht landet auf ihrer Startseite.
 */
export function GeraetFuehrungRahmen() {
  const { geraet } = useAuth();
  if (!geraet || (geraet.ansicht !== 'einsatzabschnitt' && geraet.ansicht !== 'einheit')) {
    return <GeraetStart />;
  }
  return <Outlet />;
}

/** Die Seiten nur des Einheitengeräts (LLH-1579): der Status der eigenen Einheit. */
export function GeraetEinheitRahmen() {
  const { geraet } = useAuth();
  if (!geraet || geraet.ansicht !== 'einheit') return <GeraetStart />;
  return <Outlet />;
}

/** Großbild nur für den Lagemonitor. */
export function GeraetMonitor() {
  const { geraet } = useAuth();
  if (!geraet || geraet.ansicht !== 'lagemonitor') return <GeraetStart />;
  return <LagemonitorPage />;
}

/** Aufnahme immer in die eigene UHS: der Auftrag `?uhs` steht fest, ein anderer wird ersetzt. */
export function GeraetAufnahme() {
  const { geraet } = useAuth();
  const [suche] = useSearchParams();
  if (!geraet || geraet.uhs_id == null) return <GeraetStart />;
  if (parseRouteId(suche.get('uhs') ?? undefined) !== geraet.uhs_id) {
    return <Navigate to={geraetAufnahmePfad(geraet.einsatz_id, { uhs: geraet.uhs_id })} replace />;
  }
  return <AufnahmePage />;
}

/**
 * Aufnahme in die eigene Betreuungsstelle: ohne UHS-Auftrag, die Stelle bucht der Server mit der
 * Person (LFH-1041). Ein mitgebrachtes `?uhs` fällt weg.
 */
export function GeraetBetroffenAufnahme() {
  const { geraet } = useAuth();
  const [suche] = useSearchParams();
  if (!geraet) return <GeraetStart />;
  if (suche.has('uhs')) {
    return <Navigate to={geraetBetroffenAufnahmePfad(geraet.einsatz_id)} replace />;
  }
  return <AufnahmePage />;
}

/** Grundriss nur der eigenen UHS; jede andere Kennung führt zur Startseite. */
export function GeraetUhs() {
  const { geraet } = useAuth();
  const { uhsId } = useParams();
  if (!geraet || geraet.uhs_id == null || parseRouteId(uhsId) !== geraet.uhs_id) {
    return <GeraetStart />;
  }
  return <UhsDetailPage />;
}

/** Der eigene Bereitstellungsraum (LFH-1042); jede andere Kennung führt zur Startseite. */
export function GeraetBr() {
  const { geraet } = useAuth();
  const { brId } = useParams();
  if (
    !geraet ||
    geraet.ansicht !== 'bereitstellungsraum' ||
    geraet.stelle_id == null ||
    parseRouteId(brId) !== geraet.stelle_id
  ) {
    return <GeraetStart />;
  }
  return <BrDetailPage />;
}

/** Meldungen an die Einsatzleitung für Ansichten ohne eigenen Stellenbereich (Bereitstellungsraum,
 *  Verpflegung). */
export function GeraetMeldungen() {
  const { geraet } = useAuth();
  if (!geraet || (geraet.ansicht !== 'bereitstellungsraum' && geraet.ansicht !== 'verpflegung')) {
    return <GeraetStart />;
  }
  return <GeraetMeldungenPage />;
}

/**
 * „Nachschub melden“ und „Ausfall melden“ (LLH-2538) nur an den Material-Geräten (UHS-Tablet,
 * UHS-Laptop, Bereitstellungsraum); jede andere Ansicht landet auf ihrer Startseite.
 */
export function GeraetNachschub() {
  const { geraet } = useAuth();
  if (!geraet || !geraetDarf(geraet, 'nachschub-melden')) return <GeraetStart />;
  return <NachschubMeldenPage />;
}

/** Die Zeitfenster der Verpflegungsansicht (LFH-1044), einsatzweit ohne Stelle. */
export function GeraetVerpflegung() {
  const { geraet } = useAuth();
  if (!geraet || geraet.ansicht !== 'verpflegung') return <GeraetStart />;
  return <VerpflegungPage />;
}

/**
 * Ausgabeansicht eines Zeitfensters (LLH-1032, design.md D1): Unterseite der Verpflegung, nur in
 * der Ansicht `verpflegung`; jede andere landet auf ihrer Startseite. Das Navigationsziel
 * „Verpflegung“ bleibt hier aktiv (`NavLink` ohne `end`).
 */
export function GeraetVerpflegungAusgabe() {
  const { geraet } = useAuth();
  if (!geraet || geraet.ansicht !== 'verpflegung') return <GeraetStart />;
  return <AusgabeAnsicht />;
}

/** „Weitergeben“ eines Postens an eine Einheit im Raum (LLH-2537): nur am BR-Gerät. */
export function GeraetMaterialWeitergeben() {
  const { geraet } = useAuth();
  if (!geraet || !geraetDarf(geraet, 'br-material-weitergeben')) return <GeraetStart />;
  return <MaterialWeitergebenSeite />;
}

/** Bereich „UHS“ nur für die Ansicht, die Material und Dateien ihrer UHS führt (UHS-Laptop). */
export function GeraetStelle() {
  const { geraet } = useAuth();
  if (!geraet || geraet.uhs_id == null || !geraetDarf(geraet, 'uhs-material')) {
    return <GeraetStart />;
  }
  return <GeraetStellePage />;
}

function NavZiel({
  zu,
  Icon,
  end,
  children,
}: {
  zu: string;
  Icon: Icon;
  end?: boolean;
  children: ReactNode;
}) {
  const { token } = theme.useToken();
  return (
    <NavLink
      to={zu}
      end={end}
      style={({ isActive }) => ({
        flex: '1 1 0',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 2,
        // Daumenziel: die Steuerhöhe der Stufe, nie unter 48 px (LFH-384).
        minHeight: Math.max(56, token.controlHeight),
        paddingBlock: token.paddingXS,
        textDecoration: 'none',
        ...schriftStil('textKlein'),
        background: isActive ? rahmenFarben.aktiv : 'transparent',
        // Ortsmarke in der Bedienfarbe wie Rail und Modulpanel (eon26eat D7).
        boxShadow: isActive ? `inset 0 3px 0 ${rahmenFarben.bedien}` : 'none',
        color: isActive ? rahmenFarben.text : rahmenFarben.gedaempft,
      })}
    >
      <Icon size={22} />
      {children}
    </NavLink>
  );
}

/** Betroffene, Aufnahme und „Stelle“ mit Belegung und Meldungen der Betreuungsstelle (LFH-1041). */
function BetreuungNavigationsziele({ eid }: { eid: number }) {
  return (
    <>
      {/* `end`: die Aufnahme liegt unter den Betroffenen und markiert sonst beide Ziele. */}
      <NavZiel zu={geraetBetroffenePfad(eid)} Icon={IconPersonen} end>
        Betroffene
      </NavZiel>
      <NavZiel zu={geraetBetroffenAufnahmePfad(eid)} Icon={IconPersonPlus}>
        Aufnahme
      </NavZiel>
      <NavZiel zu={geraetBetreuungPfad(eid)} Icon={IconHausHerz}>
        Stelle
      </NavZiel>
    </>
  );
}

/** Ziele des Bereitstellungsraums (LFH-1042): Raum, Material (LLH-2555) und Melden. */
function BrNavigationsziele({ geraet }: { geraet: GeraetAnzeige }) {
  const eid = geraet.einsatz_id;
  return (
    <>
      {geraet.stelle_id != null && (
        <>
          <NavZiel zu={geraetBrPfad(eid, geraet.stelle_id)} Icon={IconLagerhalle}>
            Raum
          </NavZiel>
          {/* LLH-2555: Reiter „Material“ wie am UHS-Gerät; ohne `end`, Zählseite und
              Gerätestatus liegen darunter. */}
          {geraetDarf(geraet, 'material-feld') && (
            <NavZiel zu={geraetMaterialPfad(eid)} Icon={IconKistenstapel}>
              Material
            </NavZiel>
          )}
        </>
      )}
      <NavZiel zu={geraetMeldungenPfad(eid)} Icon={IconPapierflieger}>
        Melden
      </NavZiel>
    </>
  );
}

/** Ziele der Verpflegung (LFH-1044): die Zeitfenster und Melden. */
function VerpflegungNavigationsziele({ eid }: { eid: number }) {
  return (
    <>
      <NavZiel zu={geraetVerpflegungPfad(eid)} Icon={IconBesteck}>
        Verpflegung
      </NavZiel>
      <NavZiel zu={geraetMeldungenPfad(eid)} Icon={IconPapierflieger}>
        Melden
      </NavZiel>
    </>
  );
}

/**
 * Ob die Navigation ein Modul anbietet: nur, wenn der Server es nicht sperrt oder ausblendet.
 * Solange die Freigaben unbekannt sind, steht es da (wie die Modulleiste, `istModulGesperrt`).
 */
export function navigationZeigt(key: string, freigaben: ModulFreigaben | undefined): boolean {
  const f = freigaben?.[key];
  return f == null ? freigaben == null : f.sichtbar && f.zugriff;
}

/** Abschnitt, Aufträge, Melden und Karte des Abschnittsgeräts (LFH-1043). */
function AbschnittNavigation({ eid }: { eid: number }) {
  const { data: freigaben } = useQuery({
    queryKey: einsatzKeys.modulFreigaben(eid),
    queryFn: () => ladeModulFreigaben(eid),
  });
  return (
    <>
      <NavZiel zu={geraetAbschnittPfad(eid)} Icon={IconOrganigramm}>
        Abschnitt
      </NavZiel>
      {navigationZeigt('auftraege', freigaben) && (
        <NavZiel zu={geraetAuftraegePfad(eid)} Icon={IconKlemmbrettListe}>
          Aufträge
        </NavZiel>
      )}
      {navigationZeigt('meldungen', freigaben) && (
        <NavZiel zu={geraetMeldenPfad(eid)} Icon={IconPapierflieger}>
          Melden
        </NavZiel>
      )}
      {navigationZeigt('lagekarte', freigaben) && (
        <NavZiel zu={geraetKartePfad(eid)} Icon={IconKarte}>
          Karte
        </NavZiel>
      )}
    </>
  );
}

/** Aufträge, Status und Melden des Einheitengeräts (LLH-1579). Keine Karte in dieser Stufe. */
function EinheitNavigation({ eid }: { eid: number }) {
  const { data: freigaben } = useQuery({
    queryKey: einsatzKeys.modulFreigaben(eid),
    queryFn: () => ladeModulFreigaben(eid),
  });
  return (
    <>
      {navigationZeigt('auftraege', freigaben) && (
        <NavZiel zu={geraetAuftraegePfad(eid)} Icon={IconKlemmbrettListe}>
          Aufträge
        </NavZiel>
      )}
      {navigationZeigt('einheiten', freigaben) && (
        <NavZiel zu={geraetStatusPfad(eid)} Icon={IconFunkmast}>
          Status
        </NavZiel>
      )}
      {navigationZeigt('meldungen', freigaben) && (
        <NavZiel zu={geraetMeldenPfad(eid)} Icon={IconPapierflieger}>
          Melden
        </NavZiel>
      )}
      {/* LLH-1580: Kontakte der Einheit (Schnellerfassung mit RTW-Anforderung). */}
      {navigationZeigt('personen', freigaben) && (
        <NavZiel zu={geraetKontaktePfad(eid)} Icon={IconPersonen}>
          Kontakte
        </NavZiel>
      )}
    </>
  );
}

/**
 * Feste Navigation am unteren Rand, in Daumenreichweite (Spec `feldgeraet-bedienung`): Patienten,
 * Aufnahme, Grundriss; der UHS-Laptop zusätzlich „UHS“ mit Plätzen, Material und Meldungen. Das
 * Abschnittsgerät, die Einheit, der Bereitstellungsraum, die Betreuungsstelle und die Verpflegung
 * haben eigene Ziele ({@link AbschnittNavigation}, {@link EinheitNavigation}, {@link BrNavigationsziele},
 * {@link BetreuungNavigationsziele}, {@link VerpflegungNavigationsziele}).
 */
function GeraeteNavigation({ geraet }: { geraet: GeraetAnzeige }) {
  const eid = geraet.einsatz_id;
  const uhsId = geraet.uhs_id;
  return (
    <nav
      aria-label="Gerätenavigation"
      data-lfh="geraet-navigation"
      style={{
        display: 'flex',
        background: rahmenFarben.grund,
        borderTop: `1px solid ${rahmenFarben.linie}`,
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      {geraet.ansicht === 'betreuungsstelle' ? (
        <BetreuungNavigationsziele eid={eid} />
      ) : geraet.ansicht === 'einsatzabschnitt' ? (
        <AbschnittNavigation eid={eid} />
      ) : geraet.ansicht === 'einheit' ? (
        <EinheitNavigation eid={eid} />
      ) : geraet.ansicht === 'bereitstellungsraum' ? (
        <BrNavigationsziele geraet={geraet} />
      ) : geraet.ansicht === 'verpflegung' ? (
        <VerpflegungNavigationsziele eid={eid} />
      ) : (
        <>
          <NavZiel zu={geraetPatientenPfad(eid)} Icon={IconPersonen}>
            Patienten
          </NavZiel>
          {uhsId != null && (
            <>
              <NavZiel zu={geraetAufnahmePfad(eid, { uhs: uhsId })} Icon={IconPersonPlus}>
                Aufnahme
              </NavZiel>
              <NavZiel zu={geraetUhsPfad(eid, uhsId)} Icon={IconKachelraster}>
                Grundriss
              </NavZiel>
              {geraetDarf(geraet, 'material-feld') && (
                // Ohne `end`: Zählseite und Gerätestatus liegen darunter (LLH-2536).
                <NavZiel zu={geraetMaterialPfad(eid)} Icon={IconKistenstapel}>
                  Material
                </NavZiel>
              )}
              {geraetDarf(geraet, 'uhs-material') && (
                <NavZiel zu={geraetStellePfad(eid)} Icon={IconHausHerz}>
                  UHS
                </NavZiel>
              )}
            </>
          )}
        </>
      )}
    </nav>
  );
}

/**
 * Hülle des Lagemonitors: bildschirmfüllend, ohne Kopfzeile und Navigation; die Statusleiste
 * trägt die Seite selbst. Der Einsatzstrom hält die Zahlen aktuell und beendet die Anzeige beim
 * Widerruf. Keine Schreib-Warteschlange: der Monitor schreibt nichts.
 */
function MonitorHuelle({ geraet }: { geraet: GeraetAnzeige }) {
  // Ein Gerät spielt keinen Ton (Spec `benachrichtigungen`, „Gekoppelte Geräte bleiben still“):
  // der Strom spielt keinen, und Benachrichtigungen erreichen Gerätekonten nicht.
  useEinsatzLiveStream(geraet.einsatz_id);
  return (
    <EinsatzPfadeProvider pfade={GERAET_PFADE}>
      <Outlet />
    </EinsatzPfadeProvider>
  );
}

function GeraeteHuelle({ geraet }: { geraet: GeraetAnzeige }) {
  const { benutzer, konflikt } = useAuth();
  // Der Einsatzstrom hält die Daten live und trägt das Ende der Kopplung: schließt der Server ihn
  // nach einem Widerruf, prüft der Client die Sitzung, und der 401 führt auf „Kopplung beendet“
  // (design.md D7). Kein Org-Strom: `/api/live` gehört nicht zur Ansicht. Kein Ton: gekoppelte
  // Geräte bleiben still (Spec `benachrichtigungen`), der Strom spielt keinen.
  useEinsatzLiveStream(geraet.einsatz_id);
  // Die Warteschlange bleibt an: eine Aufnahme ohne Netz geht nicht verloren (design.md D8).
  useOfflineSync(abgleichFuer(benutzer, konflikt !== null), benutzer?.speicher_kennung);
  // „Bestätigt von“ bleibt ohne Netz wählbar: die Liste liegt im Speicher, solange die Hülle steht.
  useKeepBestaetigerLoaded(geraet);
  // Einzige Ausnahme von „Geräte bleiben still“: das Einheitengerät vibriert kurz bei einem neuen
  // Auftrag an die eigene Einheit (LLH-1579, Spec `benachrichtigungen`).
  useAuftragsVibration(geraet);
  // Am Spiegel (LLH-1492) auch am Gerät das Hinweisband: Herkunft, Stand, eigene Anträge. Dieselbe
  // Abfrage trägt die Übungsmarke (LLH-1725).
  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(geraet.einsatz_id),
    queryFn: () => ladeEinsatz(geraet.einsatz_id),
    // Ohne Kopf keine Übungsmarke: bis er da ist, alle 30 s nachfragen (LLH-1725). Ein gescheiterter
    // Abruf (Server startet neu, 502/503) wiederholt `retry` nicht, und der Strom fragt ihn nicht ab.
    refetchInterval: (q) => (q.state.data ? false : EINSATZKOPF_REFETCH_MS),
  });
  const pfade = geraet.ansicht === 'betreuungsstelle' ? GERAET_BETREUUNG_PFADE : GERAET_PFADE;
  return (
    <EinsatzPfadeProvider pfade={pfade}>
      <div
        className="geraet-huelle"
        style={{ display: 'flex', flexDirection: 'column', height: '100dvh' }}
      >
        <GeraeteKopf geraet={geraet} />
        {/* Übung (LLH-1725, D7): direkt unter dem Kopf. Die Hülle hat feste Höhe und rollt nur in
            `main`, also steht das Band im Fluss und klebt nicht. */}
        <UebungsBand
          einsatz={einsatzQuery.data}
          klebend={false}
          unbekannt={ohneStand(einsatzQuery)}
        />
        <LiveStatusBanner benutzerId={benutzer?.id} geraet />
        <SpiegelBand einsatz={einsatzQuery.data} />
        <main
          style={{
            flex: '1 1 0',
            minHeight: 0,
            overflow: 'auto',
            padding: 'var(--lfh-seiten-polsterung)',
            // Ein klebender Seitenfuß endet bündig an der Navigation statt um das Polster darüber
            // (LLH-1760, `seitenfussKante` in `components/Erfassung.tsx`).
            ['--lfh-fuss-kante' as string]: 'var(--lfh-seiten-polsterung)',
          }}
        >
          <Outlet />
        </main>
        <GeraeteNavigation geraet={geraet} />
      </div>
    </EinsatzPfadeProvider>
  );
}

/**
 * Hülle eines gekoppelten Geräts (LFH-892, design.md D9): keine Modulleiste, keine Sprungpalette,
 * kein Benutzermenü, sondern Kopfzeile mit Stelle, Gerät, Verbindung und Kopplungsende, das
 * Gerätemenü und eine feste Navigation unten. Eine Person landet hier nicht; `RequireAuth` hält das
 * Gerät umgekehrt auf diesen Pfaden.
 */
export default function GeraeteLayout() {
  const { geraet } = useAuth();
  if (!geraet) return <Navigate to="/einsaetze" replace />;
  if (geraet.ansicht === 'lagemonitor') return <MonitorHuelle geraet={geraet} />;
  return <GeraeteHuelle geraet={geraet} />;
}
