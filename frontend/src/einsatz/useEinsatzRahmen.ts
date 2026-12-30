import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { FRAME_QUERY } from '../api/frameQuery';
import { ladeEinsatz, ladeModulFreigaben } from '../api/einsaetze';
import { einsatzKeys } from '../api/queryKeys';
import type { EinsatzAnzeige, ModulFreigaben } from '../api/types';
import { setzeAppBadge } from '../alarm/appBadge';
import { useUngeleseneEingaenge } from '../alarm/useBenachrichtigungVerlauf';
import { useAuth } from '../auth/AuthContext';
import type { SitzungsBenutzer } from '../auth/identitaet';
import { useDokumentTitel } from '../components/useDokumentTitel';
import { SPRUNGZIEL_INHALT } from '../components/SprungZumInhalt';
import { useRundgangOrt } from '../hilfe/rundgang/RundgangProvider';
import { sollEinsatzSelbstStarten } from '../hilfe/rundgang/rundgangSchluessel';
import { useEinstellungMerken } from '../hilfe/useEinstellungMerken';
import { useEinsatzLiveStream } from '../live/useEinsatzLiveStream';
import { useAdressAenderung } from '../routing/useLinkAuftrag';
import { useWarnsperre } from '../theme/ThemeModeProvider';
import {
  ARBEITSMODUS_PARAMETER,
  arbeitsmodusKennung,
  arbeitsmodusLesen,
  arbeitsmodusSchreiben,
} from './arbeitsmodus';
import { isUebung } from './einsatzart';
import type { Arbeitsmodus } from './EinsatzRahmenKontext';
import { useGesperrteListenRaeumen } from './gesperrteListen';
import { saveKategorieModul } from './kategorieModul';
import {
  merkeLetztenOrt,
  restoreLetztenOrt,
  snapshotLetztenOrt,
  type LetzterOrt,
  type LetzterOrtSnapshot,
} from './letzterOrt';
import {
  istModulGesperrt,
  modulAusPfad,
  type KategorieKey,
  type ModulEintrag,
} from './modulRegistry';
import type { NichtGefundenMarke } from './nichtGefundenContext';
import { isNichtGeladen } from '../api/abrufZustand';
import { useAktiveWarnung } from './useAktiveWarnung';
import { useModulZaehler, type ModulZaehlerMap } from './useModulZaehler';

/** Was ein Einsatzrahmen vom Einsatz weiß; das Aussehen ist Sache des Rahmens. */
export interface EinsatzRahmenKern {
  einsatz: EinsatzAnzeige | undefined;
  einsatzQuery: UseQueryResult<EinsatzAnzeige>;
  freigaben: ModulFreigaben | undefined;
  /** Abruf hinter {@link freigaben}: lädt er noch, wartet der Modulwächter (`EinsatzInhalt`). */
  freigabenQuery: UseQueryResult<ModulFreigaben>;
  /** Modul der Adresse, auch auf seinen Unterrouten. */
  modul: ModulEintrag | null;
  /** Kategorie dieses Moduls. */
  bereich: KategorieKey | null;
  modulZaehler: ModulZaehlerMap;
  benutzer: SitzungsBenutzer | null;
  /** Ungelesene Eingänge, dieselbe Zahl wie in Tab-Titel und App-Badge. */
  ungelesen: number;
  nichtGefundenMarke: NichtGefundenMarke;
  arbeitsmodus: Arbeitsmodus;
}

/**
 * Der gemeinsame Kern beider Einsatzrahmen (`EinsatzLayout` und `lebenslinie/rahmen/Rahmen`):
 * Live-Strom, Tab-Titel, App-Badge, letzter Ort, Kategorie-Gedächtnis, Rundgang und Warnsperre.
 * Jeder Rahmen ruft ihn genau einmal; welcher Rahmen steht, wählt `EinsatzRahmenWahl`. Eine Seite
 * im Rahmen liest den Einsatz mit `useRahmenEinsatz` (`EinsatzRahmenKontext`).
 *
 * `isLebenslinie`: Der neue Rahmen hat weder Seitenspalte noch deren Ziele. Der Rundgang des alten
 * steht dort nicht bereit, und es gibt keinen Arbeitsmodus; `?arbeitsmodus=1` führt auf die Seite
 * selbst, und die alten Seiten zeigen ihren Knopf dazu nicht.
 */
export function useEinsatzRahmen(
  einsatzId: number,
  { isLebenslinie = false }: { isLebenslinie?: boolean } = {},
): EinsatzRahmenKern {
  const { benutzer } = useAuth();
  const { pathname } = useLocation();

  // EINE SSE-Verbindung für den ganzen Einsatz-Workspace (hier gehoistet, NICHT pro Seite),
  // damit die Alarm-Zentrale seitenunabhängig auflöst und das HTTP/1.1-Verbindungslimit hält.
  useEinsatzLiveStream(einsatzId);

  // Modul-Segment ist der Pfad-Teil direkt nach der Einsatz-ID, nicht das letzte Segment — sonst
  // verlöre das Menü auf Sub-Routen die Hervorhebung.
  const aktuellesModul = modulAusPfad(pathname);
  const aktiveKategorie: KategorieKey | null = aktuellesModul?.kategorie ?? null;
  const arbeitsmodus = useArbeitsmodusZustand(einsatzId, isLebenslinie ? null : aktuellesModul);

  const einsatzQuery = useQuery({
    ...FRAME_QUERY,
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const einsatz = einsatzQuery.data;
  // Rundgang für Erstnutzer, Teil „Einsatz“ (LLH-1990): von selbst nur in einer Übung. Am Rahmen,
  // nicht an einer Modulseite: auch ein Deeplink in ein Modul zählt als erstes Öffnen.
  const { stand: einstellungen } = useEinstellungMerken();
  useRundgangOrt(
    isLebenslinie ? null : 'einsatz',
    !isLebenslinie && einsatz != null && sollEinsatzSelbstStarten(einstellungen, isUebung(einsatz)),
  );

  // Modulfreigaben des Servers für die Navigation (LFH-669); derselbe Key wie in jeder Seite,
  // die Daten eines fremden Moduls lädt.
  const modulFreigabenQuery = useQuery({
    ...FRAME_QUERY,
    queryKey: einsatzKeys.modulFreigaben(einsatzId),
    queryFn: () => ladeModulFreigaben(einsatzId),
  });
  const modulFreigaben = modulFreigabenQuery.data;
  useGesperrteListenRaeumen(einsatzId, modulFreigaben);
  // Tab-Titel aus dem Menünamen (LFH-954, Entscheidung 3: „Seite · Einsatz · lifeline-hub“). Hier
  // im Rahmen, nicht je Seite: so tragen auch Unterrouten und die Lagekarte ohne `EinsatzSeite`
  // einen Titel, und der Name kommt aus derselben Quelle wie das Menü. Davor die Zahl der
  // ungelesenen Eingänge, auch am App-Badge (LLH-1062, LLH-1143 D8): dieselbe Zahl wie am Knopf
  // „Eingänge“, so steht ein stiller Eingang im Hintergrund-Tab und an der installierten App.
  const ungelesen = useUngeleseneEingaenge(einsatzId);
  useDokumentTitel([aktuellesModul?.label, einsatz?.bezeichnung], ungelesen, {
    uebung: isUebung(einsatz),
  });
  useEffect(() => setzeAppBadge(ungelesen), [ungelesen]);
  useEffect(() => () => setzeAppBadge(0), []);
  // Der letzte Ort für den Rückweg von Profil und Verwaltung (LFH-954, `letzterOrt.ts`): jede
  // Ankunft zählt, auch ein Deep-Link. Nur der Pfad, keine Suche: dort stehen Freitextfilter, und
  // die gehören nicht für eine Schicht in den Browserspeicher. Nicht gemerkt wird ohne Benutzer
  // (Sitzung lädt), bei gescheitertem Einsatz und in einem gesperrten Modul — der Rückweg führte
  // sonst in die Sperre.
  const benutzerId = benutzer?.id;
  const gesperrt = aktuellesModul != null && istModulGesperrt(aktuellesModul, modulFreigaben);
  // Solange die Freigaben laden, ist die Sperre unbekannt (wie beim Modulwächter unten).
  const merkbar =
    benutzerId != null &&
    !isNichtGeladen(einsatzQuery) &&
    !modulFreigabenQuery.isLoading &&
    !gesperrt;
  // Eine unbekannte Adresse (LLH-1729) und ein Objekt, das es nicht (mehr) gibt (LLH-1827), werden
  // ebenso wenig gemerkt: die Seite meldet sich über diese Marke, sonst führte der Rückweg auf
  // „gibt es nicht“. Meldet sie sich erst nach dem Laden, stellt `revoke` den Ort davor wieder
  // her (`nichtGefundenContext.ts`); dafür hält `gemerkt` fest, was vor der Adresse gemerkt war.
  const nichtGefunden = useRef(false);
  const gemerkt = useRef<{
    benutzerId: number;
    ort: LetzterOrt;
    vorher: LetzterOrtSnapshot;
  } | null>(null);
  useEffect(() => {
    if (merkbar && benutzerId != null && !nichtGefunden.current) {
      // Merkt der Rahmen dieselbe Adresse noch einmal, bleibt der Stand davor der von vorher. Roh
      // festgehalten, samt Zeitpunkt: das Zurücknehmen verlängert die Frist nicht.
      const ort = { einsatzId, pfad: pathname };
      const vorher =
        gemerkt.current?.ort.pfad === pathname && gemerkt.current.benutzerId === benutzerId
          ? gemerkt.current.vorher
          : snapshotLetztenOrt(benutzerId);
      merkeLetztenOrt(benutzerId, ort);
      gemerkt.current = { benutzerId, ort, vorher };
    }
  }, [merkbar, benutzerId, einsatzId, pathname]);
  const nichtGefundenMarke = useMemo<NichtGefundenMarke>(
    () => ({
      marke: nichtGefunden,
      revoke: (pfad) => {
        const zuletzt = gemerkt.current;
        if (zuletzt == null || zuletzt.ort.pfad !== pfad) return;
        gemerkt.current = null;
        restoreLetztenOrt(zuletzt.benutzerId, zuletzt.ort, zuletzt.vorher);
      },
    }),
    [],
  );
  // Das zuletzt besuchte Modul je Kategorie für den Rail-Sprung (LLH-1734, `kategorieModul.ts`):
  // jede Ankunft zählt, unter derselben Bedingung wie der letzte Ort.
  useEffect(() => {
    if (merkbar && benutzerId != null && aktuellesModul) {
      saveKategorieModul(benutzerId, einsatzId, aktuellesModul);
    }
  }, [merkbar, benutzerId, einsatzId, aktuellesModul]);
  const modulZaehler = useModulZaehler({ einsatzId, freigaben: modulFreigaben });
  // Warnsperre des Helligkeitsreglers (LFH-397): nur dieser Rahmen steht für den ganzen
  // Einsatz, deshalb meldet er die Warnung. Verlässt man den Einsatz, baut er ab und nimmt
  // die Sperre mit — in der Einsatzauswahl gibt es keine Einsatzwarnung.
  useWarnsperre(
    useAktiveWarnung({
      einsatzId,
      freigaben: modulFreigaben,
      freigabenGescheitert: modulFreigabenQuery.isError,
    }),
  );

  return {
    einsatz,
    einsatzQuery,
    freigaben: modulFreigaben,
    freigabenQuery: modulFreigabenQuery,
    modul: aktuellesModul,
    bereich: aktiveKategorie,
    modulZaehler,
    benutzer,
    ungelesen,
    nichtGefundenMarke,
    arbeitsmodus,
  };
}

/**
 * Zustand des Arbeitsmodus (LLH-2305, `einsatz/arbeitsmodus.ts`): `?arbeitsmodus=1` schaltet auf
 * einem Modul mit Registry-Merkmal ein, der Tab merkt Einsatz und Modul, der Parameter wird
 * geräumt (apply-then-clean). Ein Wechsel in ein anderes Modul oder einen anderen Einsatz beendet
 * den Modus. Den Fokus holt beim Ein- und Ausschalten der jeweils neue Knopf, wenn er sonst im
 * entfernten Teil verloren wäre.
 */
function useArbeitsmodusZustand(
  einsatzId: number,
  modul: ModulEintrag | null | undefined,
): Arbeitsmodus {
  const [searchParams] = useSearchParams();
  // Nicht `setSearchParams` vom Stand des Renders: ein Link-Auftrag der Seite im selben Zug
  // käme sonst zurück (`frontend/AGENTS.md`, Deeplinks, LLH-1530).
  const aendereAdresse = useAdressAenderung();
  const [kennung, setKennung] = useState<string | null>(arbeitsmodusLesen);
  const modulKennung = modul?.arbeitsmodus ? arbeitsmodusKennung(einsatzId, modul.key) : null;
  const einstieg = searchParams.has(ARBEITSMODUS_PARAMETER);

  const merke = useCallback((wert: string | null) => {
    setKennung(wert);
    arbeitsmodusSchreiben(wert);
  }, []);

  useEffect(() => {
    if (!einstieg) return;
    if (modulKennung) merke(modulKennung);
    aendereAdresse((naechste) => naechste.delete(ARBEITSMODUS_PARAMETER));
  }, [einstieg, modulKennung, merke, aendereAdresse]);

  useEffect(() => {
    if (!einstieg && kennung !== null && kennung !== modulKennung) merke(null);
  }, [einstieg, kennung, modulKennung, merke]);

  // Im ersten Bild mit Einstieg schon aktiv: sonst blitzte der volle Rahmen auf.
  const aktiv = modulKennung !== null && (kennung === modulKennung || einstieg);

  const warAktiv = useRef(aktiv);
  useEffect(() => {
    if (warAktiv.current === aktiv) return;
    warAktiv.current = aktiv;
    const fokus = document.activeElement;
    if (fokus && fokus !== document.body && fokus.isConnected) return;
    const ziel = aktiv ? 'arbeitsmodus-verlassen' : 'arbeitsmodus-einstieg';
    // Ohne Gegenknopf (unter `lg`) das Inhaltsziel, sonst stünde der Fokus auf `body`.
    (
      document.querySelector<HTMLElement>(`[data-lfh="${ziel}"]`) ??
      document.querySelector<HTMLElement>(`[data-lfh="${SPRUNGZIEL_INHALT}"]`)
    )?.focus();
  }, [aktiv]);

  return useMemo(
    () => ({
      aktiv,
      verfuegbar: modulKennung !== null,
      einschalten: () => {
        if (modulKennung) merke(modulKennung);
      },
      verlassen: () => merke(null),
    }),
    [aktiv, modulKennung, merke],
  );
}
