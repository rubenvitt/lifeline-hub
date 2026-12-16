import { useCallback, useMemo } from 'react';
import { useLocation } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth/AuthContext';
import {
  darfErfassungBeantragen,
  darfImEinsatzSchreiben,
  darfZugriffVerwalten,
} from '../einsatz/schreibrecht';
import { useDichte, useHelligkeit, useThemeMode } from '../theme/ThemeModeProvider';
import { listeEinsaetze, ladeModulFreigaben, ladeEinsatz } from '../api/einsaetze';
import { einsatzKeys, globalKeys } from '../api/queryKeys';
import { setzeOverride } from '../anzeige/koordinatenSystemStore';
import { setzeZeitdarstellung } from '../anzeige/zeitDarstellungStore';
import { einsatzIdAusPfad } from './einsatzPfad';
import { baueBefehle } from './befehle';
import { leseZuletztModule, merkeModulBesuch } from '../einsatz/zuletztModule';
import { modulAusPfad, type ModulKey } from '../einsatz/modulRegistry';
import { useHilfeSeitenleiste } from '../hilfe/HilfeSeitenleisteProvider';
import { useRundgang } from '../hilfe/rundgang/RundgangProvider';
import { useViewport } from '../components/useViewport';
import type { BefehlsGedaechtnis } from './useZuletztBefehle';
import type { SchnellaktionZaehlung } from './useSchnellaktionZaehler';
import type { Befehl, BefehlKontext, SchnellDialog, TastaturAktionen } from './typen';
import { geraetDarf } from '../geraet/geraetSicht';
import { ERINNERUNG_ANLEGEN_EVENT } from '../erinnerung/ereignis';

/** Kein Gedächtnis übergeben → keine Gruppe, keine Aufzeichnung. EIN Objekt statt eines
 *  Vorgabewerts im Kopf: ein `{}` dort wäre je Render eine neue Identität und machte das
 *  `useMemo` unten wirkungslos. */
const OHNE_GEDAECHTNIS: BefehlsGedaechtnis = { ids: [], merke: () => {} };
/** Dasselbe für die Zählung der Schnellaktionen (y3zh5ymv D5). */
const OHNE_ZAEHLUNG: SchnellaktionZaehlung = { zaehlung: {}, zaehle: () => {} };

/**
 * Verdrahtet Auth/Theme/Router/Query mit der reinen baueBefehle-Funktion.
 *
 * Das Befehls-Gedächtnis kommt als PARAMETER von einem Träger oberhalb der Palette (Herleitung
 * an `useZuletztBefehle`); optional, weil `useBefehle` auch außerhalb der Palette rendert.
 *
 * `abmelden` öffnet die Rückfrage zum Abmelden (LLH-1730). Sie hängt am Provider, nicht hier: die
 * Palette schließt beim Ausführen, ein Dialog in ihr verschwände mit ihr.
 *
 * `navigate` ist PFLICHT: es ist das `gehZu` des Paletten-Hosts, der als EINZIGE Stelle den neuen
 * Tab öffnet. Ein eigenes `useNavigate` öffnete Strg/⌘+↵ still im aktuellen Tab. Identitätsstabil
 * übergeben, es steht in der Dependency-Liste.
 */
export function useBefehle(
  tastaturAktionen: TastaturAktionen | undefined,
  gedaechtnis: BefehlsGedaechtnis | undefined,
  navigate: BefehlKontext['navigate'],
  abmelden: BefehlKontext['abmelden'],
  /** Zählung der Schnellaktionen, wie `gedaechtnis` von oberhalb der Palette und memoisiert. */
  zaehlung?: SchnellaktionZaehlung,
): Befehl[] {
  const gedaechtnisOderLeer = gedaechtnis ?? OHNE_GEDAECHTNIS;
  const zaehlungOderLeer = zaehlung ?? OHNE_ZAEHLUNG;
  const { benutzer, geraet } = useAuth();
  const { setModus } = useThemeMode();
  const { setDichte } = useDichte();
  // Wie `setDichte`: der Setter ist identitätsstabil, das Objekt von `useHelligkeit()` nicht.
  const { setHelligkeit } = useHelligkeit();
  const { pathname } = useLocation();
  const { oeffneHilfe } = useHilfeSeitenleiste();
  const { starte: starteRundgang } = useRundgang();
  const { istBeruehrung } = useViewport();
  const einsatzId = einsatzIdAusPfad(pathname);
  /**
   * Die AKTUELLE ROUTE als Modulschlüssel, zerlegt über die Registry. Ein Primitiv in der
   * Dependency-Liste, kein Registry-Objekt.
   */
  const aktuellerModulKey = modulAusPfad(pathname)?.key ?? null;

  const { data: einsaetze = [] } = useQuery({
    queryKey: globalKeys.einsaetze(),
    queryFn: listeEinsaetze,
  });
  // Modulfreigaben des Servers (LFH-669): solange sie fehlen, bietet die Palette kein Modul an.
  const { data: freigaben } = useQuery({
    queryKey: einsatzKeys.modulFreigaben(einsatzId),
    queryFn: () => ladeModulFreigaben(einsatzId!),
    enabled: einsatzId != null,
  });
  const { data: aktuellerEinsatz } = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId!),
    enabled: einsatzId != null,
  });
  // Je Modul (LLH-2282): die Schnellaktionen fragen das Recht ihres eigenen Moduls. Memoisiert über
  // den Einsatzkopf, damit das `useMemo` unten nicht je Render neu baut.
  const darfSchreibenIn = useCallback(
    (modul: ModulKey) => darfImEinsatzSchreiben(aktuellerEinsatz, modul),
    [aktuellerEinsatz],
  );
  const darfErfassenIn = useCallback(
    (modul: ModulKey) => darfErfassungBeantragen(aktuellerEinsatz, modul),
    [aktuellerEinsatz],
  );
  const darfZugriff = darfZugriffVerwalten(aktuellerEinsatz);
  // Dialogzeilen (LLH-2312): der Dialog hängt am Einsatzrahmen, unterhalb der Palette; sie ruft ihn
  // über ein Fensterereignis mit dem Einsatz. Ein Gerät legt nichts in fremden Modulen an.
  const geraetDarfFremde = geraetDarf(geraet ?? null, 'fremde-module');
  const oeffneDialog = useMemo(
    () =>
      einsatzId == null || !geraetDarfFremde
        ? undefined
        : (dialog: SchnellDialog) => {
            if (dialog === 'erinnerung-anlegen')
              window.dispatchEvent(
                new CustomEvent(ERINNERUNG_ANLEGEN_EVENT, { detail: { einsatzId } }),
              );
          },
    [einsatzId, geraetDarfFremde],
  );

  /**
   * Der Speicher liegt in localStorage, nicht in React: gelesen wird bei JEDEM Render (höchstens
   * drei Einträge). Memoisiert über die Zeichenkette statt das je Render frische Array, damit die
   * Dependency-Liste vollständig bleibt, ohne `oxlint-disable`.
   */
  const benutzerId = benutzer?.id ?? null;
  const zuletztSchluessel =
    einsatzId == null || benutzerId == null
      ? ''
      : leseZuletztModule(benutzerId, einsatzId).join(',');
  const zuletztModulKeys = useMemo(
    () => (zuletztSchluessel ? zuletztSchluessel.split(',') : []),
    [zuletztSchluessel],
  );

  /**
   * Aufzeichnung am BEWUSSTEN Klick, nicht am Routenwechsel. `useCallback`, weil die Funktion in
   * den Dependencies des `useMemo` darunter steht. Anders benannt als der Import: ein
   * `merkeModulBesuch`, das sich selbst beschattet, prüft der Typecheck nicht.
   */
  const merkeBesuch = useCallback(
    (modulKey: string) => {
      if (einsatzId != null && benutzerId != null)
        merkeModulBesuch(benutzerId, einsatzId, modulKey);
    },
    [einsatzId, benutzerId],
  );

  return useMemo(
    () =>
      baueBefehle({
        einsatzId,
        benutzer,
        einsaetze,
        freigaben,
        darfSchreibenIn,
        darfErfassenIn,
        darfZugriffVerwalten: darfZugriff,
        zuletztModulKeys,
        aktuellerModulKey,
        merkeModulBesuch: merkeBesuch,
        zuletztBefehlIds: gedaechtnisOderLeer.ids,
        merkeBefehl: gedaechtnisOderLeer.merke,
        schnellaktionZaehlung: zaehlungOderLeer.zaehlung,
        zaehleSchnellaktion: zaehlungOderLeer.zaehle,
        navigate,
        setThemeModus: setModus,
        setDichte,
        setHelligkeit,
        setKoordinaten: setzeOverride,
        setZeitdarstellung: setzeZeitdarstellung,
        abmelden,
        tastaturAktionen,
        userAgent: typeof navigator === 'undefined' ? '' : navigator.userAgent,
        oeffneHilfe,
        starteRundgang,
        istBeruehrung,
        oeffneDialog,
      }),
    // `setDichte` ist identitätsstabil, das Objekt aus `useDichte()` NICHT (je Aufruf frisch).
    // `gedaechtnis` als Ganzes: es ist beim Aufrufer memoisiert.
    [
      einsatzId,
      benutzer,
      einsaetze,
      freigaben,
      darfSchreibenIn,
      darfErfassenIn,
      darfZugriff,
      navigate,
      setModus,
      setDichte,
      setHelligkeit,
      abmelden,
      tastaturAktionen,
      zuletztModulKeys,
      aktuellerModulKey,
      merkeBesuch,
      gedaechtnisOderLeer,
      zaehlungOderLeer,
      oeffneHilfe,
      starteRundgang,
      istBeruehrung,
      oeffneDialog,
    ],
  );
}
