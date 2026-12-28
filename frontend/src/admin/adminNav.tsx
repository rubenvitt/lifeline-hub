import { lazy, Suspense, type ReactElement } from 'react';
import StichworteTab from '../stammdaten/StichworteTab';
import EinsatzVorlagenTab from '../stammdaten/EinsatzVorlagenTab';
import ExterneStellenTab from '../stammdaten/ExterneStellenTab';
import FahrzeugeTab from '../stammdaten/FahrzeugeTab';
import MaterialTab from '../stammdaten/MaterialTab';
import StatusKatalogTab from '../stammdaten/StatusKatalogTab';
import PersonalTab from '../stammdaten/PersonalTab';
import QualifikationenTab from '../stammdaten/QualifikationenTab';
import PersonalStatusTab from '../stammdaten/PersonalStatusTab';
import EtbBausteineTab from '../stammdaten/EtbBausteineTab';
import EinheitTypenTab from '../stammdaten/EinheitTypenTab';
import EinheitVorlagenTab from '../stammdaten/EinheitVorlagenTab';
import ZeichenBegriffeTab from '../stammdaten/ZeichenBegriffeTab';
import DrehbuecherTab from '../stammdaten/DrehbuecherTab';
import SchichtmodelleTab from '../stammdaten/SchichtmodelleTab';
import VerpflegungsplanTab from '../stammdaten/VerpflegungsplanTab';
import OrganisationTab from '../stammdaten/OrganisationTab';
import HelferGeraeteTab from '../stammdaten/HelferGeraeteTab';
import { useBeantragtZahl } from '../stammdaten/useHelferGeraete';
import SprechgruppenTab from '../stammdaten/SprechgruppenTab';
import FuehrungsfunktionenTab from '../stammdaten/FuehrungsfunktionenTab';
import EinsatzrollenTab from './einsatzrollen/EinsatzrollenTab';
import UnterkunftRichtwerteTab from '../stammdaten/UnterkunftRichtwerteTab';
import AnzeigeEinstellungen from '../pages/einstellungen/AnzeigeEinstellungen';
import EinsatzDefaults from '../pages/einstellungen/EinsatzDefaults';
import Anmeldeverfahren from '../pages/einstellungen/Anmeldeverfahren';
import Anbindungen from '../pages/einstellungen/Anbindungen';
import InstanzkopplungSeite from '../instanz/InstanzkopplungSeite';
import KartenOnlineSektion from '../karten/KartenOnlineSektion';
import KartenOfflineSektion from '../karten/KartenOfflineSektion';
import { SeitenSkeleton } from '../components/SeitenZustand';
import { adminSektionPfad, archivaktePfad } from './adminPfade';

// Eigener Chunk wie `PlanungenPage` (App.tsx): nur der System-Admin kommt hierher, und der
// Haupt-Chunk liegt an der Precache-Grenze (`maximumFileSizeToCacheInBytes` in vite.config.ts).
const ArchivSchluessel = lazy(() => import('../pages/einstellungen/ArchivSchluessel'));

/**
 * Admin-Nav-Registry: einzige Quelle für die Sidebar-Einträge UND die Routen unter `/admin`.
 * Sektions-Keys sind stabil, damit Deep-Links weiterfunktionieren.
 */

export interface AdminSektion {
  key: string;
  label: string;
  /** Ein ELEMENT, nicht `ReactNode`, damit sich die Sektion im Test rendern lässt. */
  element: ReactElement;
  /**
   * Zahl neben dem Menüeintrag (LLH-2393: beantragte Helfergeräte), als Hook, weil sie aus einer
   * Abfrage kommt. Die Marke steht nur bei einer Zahl über null; `AdminLayout` ruft den Hook in
   * `MenueZahl`, nie in einer Schleife.
   */
  useZahl?: () => number | undefined;
  /** Was die Zahl zählt, für Vorleser („2 beantragt“); die Marke zeigt nur die Ziffer. */
  zahlWort?: string;
}

interface AdminGruppe {
  key: string;
  label: string;
  sektionen: AdminSektion[];
}

export const adminGruppen: AdminGruppe[] = [
  {
    key: 'stammdaten',
    label: 'Stammdaten',
    sektionen: [
      /**
       * Jede Sektion bringt ihren `AdminPage`-Rahmen selbst mit: nur sie weiß, was ihre Primäraktion
       * ist und ob sie gesperrt gehört. Der Preis ist, dass der Titel doppelt steht (`label` hier,
       * `titel` in der Sektion); `adminNav.test.tsx` fängt Drift für die Stammdaten-Sektionen.
       */
      { key: 'stichworte', label: 'Einsatz-Stichworte', element: <StichworteTab /> },
      // LLH-1375: Modulsätze, aus denen der Anlegedialog wählt; ein Stichwort kann auf eine zeigen.
      { key: 'einsatz-vorlagen', label: 'Einsatz-Vorlagen', element: <EinsatzVorlagenTab /> },
      { key: 'externe-stellen', label: 'Externe Stellen', element: <ExterneStellenTab /> },
      { key: 'fahrzeuge', label: 'Fahrzeuge', element: <FahrzeugeTab /> },
      { key: 'material', label: 'Material', element: <MaterialTab /> },
      { key: 'status', label: 'Fahrzeug-Status', element: <StatusKatalogTab /> },
      { key: 'personal', label: 'Personal', element: <PersonalTab /> },
      { key: 'qualifikationen', label: 'Qualifikationen', element: <QualifikationenTab /> },
      { key: 'personal-status', label: 'Personal-Status', element: <PersonalStatusTab /> },
      { key: 'etb-bausteine', label: 'ETB-Schnellbausteine', element: <EtbBausteineTab /> },
      { key: 'einheit-typen', label: 'Einheitstypen', element: <EinheitTypenTab /> },
      { key: 'einheiten', label: 'Einheiten-Vorlagen', element: <EinheitVorlagenTab /> },
      // Eigene Begriffe im Wortkatalog der taktischen Zeichen (LLH-2579).
      { key: 'zeichenbegriffe', label: 'Zeichenbegriffe', element: <ZeichenBegriffeTab /> },
      // Drehbücher des Trainingsmodus (LLH-2716); der Editor ist eine eigene Detailseite.
      { key: 'drehbuecher', label: 'Drehbücher', element: <DrehbuecherTab /> },
      // Schichtmodelle der Ablösung (LLH-1122); die Vorgabe der Organisation geht in neue Einsätze.
      { key: 'schichtmodelle', label: 'Schichtmodelle', element: <SchichtmodelleTab /> },
      // LLH-1058: Mahlzeiten, aus denen die Verpflegung eines Einsatzes einen Tag anlegt.
      { key: 'verpflegungsplan', label: 'Verpflegungsplan', element: <VerpflegungsplanTab /> },
      { key: 'organisation', label: 'Organisation', element: <OrganisationTab /> },
      // LLH-2393: Geräte der Helfer-App freischalten und der Org-QR; die Zahl nennt die beantragten.
      {
        key: 'helfergeraete',
        label: 'Helfergeräte',
        element: <HelferGeraeteTab />,
        useZahl: useBeantragtZahl,
        zahlWort: 'beantragt',
      },
      { key: 'sprechgruppen', label: 'Sprechgruppen', element: <SprechgruppenTab /> },
      {
        key: 'fuehrungsfunktionen',
        label: 'Führungsfunktionen',
        element: <FuehrungsfunktionenTab />,
      },
      // LLH-2282: Einsatzrollen mit Rechtematrix; die eigenen stehen im Reiter „Zugriff“ zur Wahl.
      { key: 'einsatzrollen', label: 'Einsatzrollen', element: <EinsatzrollenTab /> },
      // LLH-1520: Richtwerte des Unterkunftsrechners; ein Einsatz überschreibt sie einzeln.
      { key: 'unterkunft', label: 'Unterkunft', element: <UnterkunftRichtwerteTab /> },
    ],
  },
  {
    key: 'einstellungen',
    label: 'Einstellungen',
    sektionen: [
      { key: 'anzeige', label: 'Anzeige', element: <AnzeigeEinstellungen /> },
      { key: 'einsatz', label: 'Einsatz-Vorgaben', element: <EinsatzDefaults /> },
      { key: 'anmeldung', label: 'Anmeldeverfahren', element: <Anmeldeverfahren /> },
      // LLH-1652: Maschinenzugänge für Fremdsysteme an der öffentlichen API (`/api/v1/`). Auch
      // ein Lagemonitor ist eine Anbindung (LLH-1638); seinen Einsatz gibt die Einsatzleitung frei.
      { key: 'anbindungen', label: 'Anbindungen', element: <Anbindungen /> },
      // LLH-1490: diese Instanz mit einer anderen koppeln (ELW und Hub), Unterschriftsschlüssel.
      { key: 'instanzkopplung', label: 'Instanzkopplung', element: <InstanzkopplungSeite /> },
      // LLH-1494: Schlüssel, an die der Hub einen Einsatz nach der Nachbereitung verschlüsselt.
      {
        key: 'archiv-schluessel',
        label: 'Archiv-Schlüssel',
        element: (
          <Suspense fallback={<SeitenSkeleton />}>
            <ArchivSchluessel />
          </Suspense>
        ),
      },
    ],
  },
  {
    key: 'karten',
    label: 'Karten',
    sektionen: [
      { key: 'online', label: 'Online-Quellen', element: <KartenOnlineSektion /> },
      { key: 'offline', label: 'Offline-Karten', element: <KartenOfflineSektion /> },
    ],
  },
];

/**
 * Übersicht (LLH-1820): Einstieg der Verwaltung, erster Menüpunkt vor den Gruppen. Sieht jede
 * Person mit Zugang zur Verwaltung; die Seite zeigt nur Zahlen.
 */
export const adminUebersicht = { key: 'uebersicht', label: 'Übersicht' } as const;

/** Benutzer-Verwaltung: Sonder-Eintrag (eigene Route, strengeres system_rolle=admin-Gate). */
export const adminBenutzer = { key: 'benutzer', label: 'Benutzer' } as const;

/**
 * Demo-Daten: Sonder-Eintrag neben {@link adminBenutzer}, sichtbar nur für den System-Admin UND
 * bei 200 von `GET /api/demo-data`. Kein Eintrag in {@link adminGruppen}, deren Sektionen jede
 * Person mit Verwaltungsrecht sieht. Die Seite schützt sich zusätzlich selbst.
 */
export const adminDemoDaten = { key: 'demo-daten', label: 'Demo-Daten' } as const;

/**
 * Aufbewahrung: Sonder-Eintrag nur für den System-Admin (die Führungskraft liest die
 * Verwaltung, dieses Archiv nicht). Die Pfad-Builder liegen hier, weil `routing/deeplinks.ts`
 * nur Einsatz-Pfade trägt.
 */
export const adminAufbewahrung = { key: 'aufbewahrung', label: 'Aufbewahrung' } as const;

/**
 * Zugangsprotokoll (LFH-1097): Sonder-Eintrag nur für den System-Admin. Anmelde- und Admin-Spur
 * sind Personen- und Beschäftigtendaten ohne Einsatzbezug; die Führungskraft sieht sie nicht.
 */
export const adminZugangsprotokoll = {
  key: 'zugangsprotokoll',
  label: 'Zugangsprotokoll',
} as const;

export { adminSektionPfad };

/** `/admin/uebersicht`. */
export function adminUebersichtPfad(): string {
  return `/admin/${adminUebersicht.key}`;
}

/** `/admin/benutzer`. */
export function adminBenutzerPfad(): string {
  return `/admin/${adminBenutzer.key}`;
}

/** `/admin/demo-daten`. */
export function adminDemoDatenPfad(): string {
  return `/admin/${adminDemoDaten.key}`;
}

/** `/admin/zugangsprotokoll`. */
export function adminZugangsprotokollPfad(): string {
  return `/admin/${adminZugangsprotokoll.key}`;
}

/** `/admin/aufbewahrung` — Übersicht der abgeschlossenen Einsätze. */
export function adminAufbewahrungPfad(): string {
  return `/admin/${adminAufbewahrung.key}`;
}

/** `/admin/aufbewahrung/<einsatzId>` — Archivakte; die stabile DB-`id`, nie die Anzeigenummer. */
export function adminAufbewahrungAktePfad(einsatzId: number): string {
  return archivaktePfad(einsatzId);
}

/** Erste Sektion einer Gruppe — Ziel des Gruppen-Redirects (`/admin/<gruppe>`). */
export function ersteSektionPfad(gruppe: string): string {
  const g = adminGruppen.find((x) => x.key === gruppe);
  return g ? adminSektionPfad(g.key, g.sektionen[0].key) : defaultAdminPfad();
}

/** Default-Ziel für `/admin`: immer die Übersicht (LLH-1820). */
export function defaultAdminPfad(): string {
  return adminUebersichtPfad();
}
