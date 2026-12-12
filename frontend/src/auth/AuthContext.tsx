import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { BenutzerAnzeige, GeraetAnzeige, MeAntwort } from '../api/types';
import { ApiError, NetzFehler, setzeErwartetenBenutzer } from '../api/client';
import * as authApi from '../api/auth';
import { abonniereAuthWechsel, meldeAuthWechsel } from './authKanal';
import {
  holeAbmeldungNach,
  istAufgegebeneSitzung,
  abmeldungGescheitert,
  beginneAbmeldung,
  offenerVorgang,
  vergissOffeneAbmeldung,
  vergissOffeneAbmeldungSeit,
} from './abmeldungOffen';
import {
  BENUTZER_PRUEFEN,
  meldeSitzungAbgelaufen,
  meldeSitzungWiederhergestellt,
  sitzungsMeldungZuruecksetzen,
} from './sitzungsEvent';
import { sitzungEntsperren, sitzungSperren } from './sitzungsSperre';
import { seiteNeuLaden } from './seiteNeuLaden';
import { erneuernSchliessen, leseErneuernOffen } from './anmeldungEndet';
import {
  gleicheIdentitaet,
  setzeSpeicherKennung,
  setzeUebergangsKennung,
  wirksameKennung,
  type SitzungsBenutzer,
} from './identitaet';
import { erfassungsSitzungBinden } from '../components/erfassungsSitzung';
import { listenGedaechtnisBinden } from '../components/listenGedaechtnis';
import {
  lagebildAnmelden,
  lagebildBeenden,
  lagebildKennungNachtragen,
  lagebildKopplungAuffrischen,
  lagebildLoeschen,
  lagebildStarten,
  lagebildUnterbrechen,
} from '../offline/lagebildSitzung';
import type { MeErgebnis } from '../offline/lagebildStart';
import { queueAltbestandUebernehmen } from '../offline/queue';
import { entwuerfeAltbestandUebernehmen } from '../etb/entwuerfe/entwurfStore';
import {
  geraetFuerBenutzerRaeumen,
  geraetPlatteRaeumen,
  geraetRaeumen,
  geraetTabRaeumen,
  type AusgangsAnlass,
} from '../offline/geraetRaeumung';
import { merkeGeraet } from '../geraet/geraetMarke';
import { confirmGeraetKonto } from '../offline/fruehereKopplung';
import { pushKanal } from '../alarm/pushKanal';
import {
  GATEWAY_NICHT_ERREICHBAR,
  istVerbindungsfehler,
  meldeServerErreichbar,
} from '../offline/verbindung';

/**
 * Ergebnis von `login()`: Sofort-Erfolg, TOTP-Zweitfaktor (`mfa_erforderlich`), bei dem
 * `LoginPage` auf die Code-Eingabe umschaltet, oder Änderungszwang nach einem Einmalpasswort
 * (`passwort_wechsel`, LFH-1121), bei dem sie auf „Neues Passwort festlegen“ umschaltet.
 * `benutzer` bleibt in beiden Zwischenschritten `null`: es gibt noch keine Session, also auch
 * keinen Offline-Schnappschuss und keine Übernahme in anderen Tabs.
 */
export type LoginErgebnis =
  { status: 'ok' } | { status: 'mfa_erforderlich' } | { status: 'passwort_wechsel' };

/** Die Sitzung gehört einem anderen Benutzer als dem, den dieser Tab zeigt (LFH-387): in einem
 *  anderen Tab hat sich `jetzt` angemeldet. Der Tab bleibt bei `bisher` — seine
 *  Schreibanfragen tragen weiter dessen Kennung und scheitern am Server mit 412 —, bis die
 *  Person im `BenutzerKonfliktDialog` die Seite neu lädt. */
export interface BenutzerKonflikt {
  bisher: SitzungsBenutzer;
  jetzt: SitzungsBenutzer;
  /** Folgte auf eine unterbrochene Sitzung (LLH-1770): `bisher` hat keine gültige Sitzung mehr,
   *  der Dialog verdeckt die Seite deshalb undurchsichtig wie „Sitzung beendet“. */
  ausUnterbrechung?: boolean;
}

/** Wie lange die Seite hinter dem Dialog „Sitzung beendet“ höchstens montiert bleibt
 *  (LLH-1770); danach folgt der volle Ausgang. */
export const UNTERBRECHUNG_FRIST_MS = 15 * 60_000;

/** Die Sitzung endete im laufenden Betrieb (LLH-1770): die Seite bleibt montiert und verdeckt,
 *  bis `bisher` sich wieder anmeldet, jemand anderes übernimmt oder die Frist abläuft. */
export interface SitzungsUnterbrechung {
  bisher: SitzungsBenutzer;
  /** Eintritt, ms seit Epoche; die Frist zählt ab hier. */
  seit: number;
}

interface AuthWert {
  benutzer: SitzungsBenutzer | null;
  /** Die Kopplung, wenn dieser Tab als gekoppeltes Gerät läuft (LFH-892); sonst `null`. Kommt
   *  allein aus `/api/auth/me`, nie aus einer Eingabe im Gerät. */
  geraet: GeraetAnzeige | null;
  laedt: boolean;
  login: (benutzername: string, passwort: string) => Promise<LoginErgebnis>;
  /** Legt nach einem Login mit Einmalpasswort das eigene Passwort fest (LFH-1121); erst danach
   *  ist die Person angemeldet und wird übernommen. Wirft {@link ApiError} wie der Server. */
  passwortFestlegen: (neuesPasswort: string) => Promise<void>;
  /** Meldet über den Server ab. `false`, wenn der Server mit 412 ablehnte (die Sitzung gehört
   *  inzwischen einem anderen Benutzer, LFH-387): dann bleibt der Tab angemeldet. */
  logout: () => Promise<boolean>;
  /** Räumt nur den Zustand dieses Tabs, das Lagebild und die übrigen Gerätedaten (LFH-767),
   *  ohne Server-Logout (LFH-387) — für einen erkannten Sitzungsablauf; ein Server-Logout träfe
   *  eine inzwischen neu angelegte Sitzung. Der Anlass entscheidet über die ETB-Entwürfe: ein
   *  Sitzungsende behält sie, gebunden und befristet. Wirft nie. */
  abmeldenLokal: (anlass: AusgangsAnlass) => Promise<void>;
  /** Steht, solange die Sitzung einem anderen Benutzer gehört (LFH-387). Aufgelöst per Neuladen
   *  (`BenutzerKonfliktDialog`), nie im laufenden Baum. */
  konflikt: BenutzerKonflikt | null;
  /** Steht, solange die Sitzung im Betrieb unterbrochen ist (LLH-1770, `SitzungBeendetDialog`). */
  unterbrechung: SitzungsUnterbrechung | null;
  /**
   * Unterbricht nach einer 401 im Betrieb, statt abzumelden (LLH-1770): der Benutzer bleibt
   * (die Seite bleibt montiert), Leseanfragen warten an der Sitzungssperre, Lagebild-Platte und
   * Gerätedaten auf der Platte gehen sofort. `true`, wenn die Unterbrechung danach steht (neu
   * oder schon vorher); `false` ohne Benutzer und bei einem gekoppelten Gerät — dann gilt der
   * bisherige Ausgang.
   */
  unterbrechen: () => boolean;
  /** Voller Ausgang aus der Unterbrechung (Frist, „Abmelden“ im Dialog): lokal abmelden wie
   *  beim Sitzungsende, wartende Leseanfragen scheitern. Wirft nie. */
  unterbrechungBeenden: () => Promise<void>;
  /** Die letzte Sitzung endete über „Sitzung beendet“ (Frist oder „Abmelden“ im Dialog); die
   *  Anmeldeseite nennt dann den Grund. Fällt mit der nächsten Anmeldung (LLH-1770). */
  sitzungBeendet: boolean;
  /**
   * Lädt `/api/auth/me` neu und übernimmt den Benutzer — für Login-Wege, die die Session
   * serverseitig ohne `authApi.login` setzen (Passkey, `totpFinish`).
   */
  aktualisiere: () => Promise<void>;
}

const AuthContext = createContext<AuthWert | null>(null);

/** Gescheiterte Sitzungsprüfung, klassifiziert für die Lagebild-Vorhaltung (LFH-723): nur ein
 *  Netzfehler (oder die Meldung eines Gateways, der Server sei nicht erreichbar) öffnet die
 *  Offline-Identität, jede Antwort des Servers selbst ungleich Erfolg nicht. */
function meFehlerEinordnen(e: unknown, merkerVorher: string | null): MeErgebnis {
  // Auch 502/503/504 zählen, gleich von wem: über die Sitzung sagen sie nichts — ein
  // überlasteter eigener Server (503 MIT Umschlag) löschte sonst den vorgehaltenen Stand
  // (design.md D2). Als „nicht erreichbar" für die Kennzeichnung gilt nur ein echter
  // Leitungsfehler (`istVerbindungsfehler`).
  if (
    e instanceof NetzFehler ||
    (e instanceof ApiError && GATEWAY_NICHT_ERREICHBAR.has(e.status))
  ) {
    if (istVerbindungsfehler(e)) meldeServerErreichbar(false);
    return { art: 'netzfehler' };
  }
  // 401 = nicht angemeldet (erwartet); andere Fehler ebenfalls als „anonym" behandeln
  if (!(e instanceof ApiError)) console.error('Auth-Prüfung fehlgeschlagen', e);
  // Keine Sitzung mehr: eine gescheiterte Abmeldung (LLH-1535) hat sich erledigt — die, die beim
  // Absenden gemerkt war, nicht eine inzwischen neu gemerkte.
  else if (e.status === 401) vergissOffeneAbmeldungSeit(merkerVorher);
  return { art: 'abgelehnt' };
}

/** Ergänzt die Antwort einer Anmeldung um die Speicherkennung aus `/me` (LLH-2205). Nur wenn
 *  `/me` denselben Benutzer liefert; sonst (Netz, inzwischen ein anderer Tab) bleibt die Antwort,
 *  wie sie ist, und die nächste Prüfung klärt den Rest. Wirft nie. */
async function mitSpeicherKennung(antwort: BenutzerAnzeige): Promise<SitzungsBenutzer> {
  try {
    const me = await authApi.me();
    return me.id === antwort.id ? { ...antwort, ...me } : antwort;
  } catch {
    return antwort;
  }
}

/** Online bestätigt (LLH-2205): was dieser Benutzer ohne Speicherkennung vorgemerkt oder als
 *  Entwurf gespeichert hat, gehört ab jetzt dieser Instanz und wird gesendet. Nicht nur einmal:
 *  ein Tab mit altem Bundle daneben und ein Tab, der offline aus einem Altkopf startete, schreiben
 *  weiter ohne Kennung. Deshalb nach JEDER online bestätigten Prüfung (idempotent, ohne Zeilen
 *  ohne Kennung nur ein Lesen); `routine` meldet der Warteschlange dann nur eine echte Übernahme,
 *  sonst stieße jede Prüfung einen Abgleich an. Nie im Offline-Start — dort ist nicht bestätigt,
 *  an welcher Instanz die ID gilt. Wirft nie und wird nicht abgewartet. */
function altbestandUebernehmen(b: SitzungsBenutzer, routine = false): void {
  if (!b.speicher_kennung) return;
  void queueAltbestandUebernehmen(b.id, b.speicher_kennung, {
    melden: routine ? 'bei_aenderung' : 'immer',
    kontoErstelltAt: b.erstellt_at,
  }).catch((e: unknown) => {
    console.error('Übernahme der Warteschlange fehlgeschlagen', e);
  });
  void entwuerfeAltbestandUebernehmen(b.id, b.speicher_kennung, b.erstellt_at).catch(
    (e: unknown) => {
      console.error('Übernahme der ETB-Entwürfe fehlgeschlagen', e);
    },
  );
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [benutzer, setBenutzer] = useState<SitzungsBenutzer | null>(null);
  const [laedt, setLaedt] = useState(true);
  const [konflikt, setKonflikt] = useState<BenutzerKonflikt | null>(null);
  const [unterbrechung, setUnterbrechung] = useState<SitzungsUnterbrechung | null>(null);
  /** Synchron lesbar für Prüfung und Anmeldewege, die nicht an einen Render gebunden sind. */
  const unterbrechungRef = useRef<SitzungsUnterbrechung | null>(null);
  const [sitzungBeendet, setSitzungBeendet] = useState(false);
  const queryClient = useQueryClient();
  const benutzerId = benutzer?.id ?? null;
  const istGeraet = benutzer?.geraet != null;
  // Web Push (LLH-1223): Das Abo fiel mit der alten Sitzung; hat diese Person Push auf diesem
  // Browser gewählt, meldet die neue es wieder an. Wirft nie, fragt nie nach der Erlaubnis. Ein
  // Neuladen derselben Sitzung findet das Abo am Server vor und meldet nicht erneut an (LLH-1839).
  useEffect(() => {
    if (benutzerId != null && !istGeraet)
      void pushKanal().abgleichen(benutzerId, { nurBeiBedarf: true });
  }, [benutzerId, istGeraet]);
  // Refs für die Prüfung, die aus Fremd-Ereignissen läuft und nicht an einen Render gebunden
  // sein darf: sie muss den Benutzer von JETZT vergleichen, nicht den ihres Closures.
  const benutzerRef = useRef<SitzungsBenutzer | null>(null);
  const laedtRef = useRef(true);
  const laufendePruefung = useRef<Promise<void> | null>(null);
  const nachlaufNoetig = useRef(false);
  /** Zählt jeden Wechsel des Benutzers. Eine `/me`-Antwort, die VOR einem Wechsel angefragt
   *  wurde (Erstladen oder Prüfung, parallel zu Login/`aktualisiere`), ist veraltet und wird
   *  verworfen — statt einen frischen Login zurückzurollen oder einen Schein-Konflikt zu melden. */
  const generation = useRef(0);
  /** Ein anderer Tab hat FREIWILLIG abgemeldet (LFH-767): die nächste 401 der Prüfung räumt dann
   *  auch hier wie ein Abmelden, samt ETB-Entwürfen — sonst schriebe dieser Tab sie zurück. */
  const abmeldenAngekuendigt = useRef(false);

  /** Einziger Weg, den Benutzer zu setzen: hält den erwarteten Benutzer der Schreibanfragen
   *  (`api/client.ts`) synchron mit dem Zustand — ein Effekt ließe ein Render-Fenster offen,
   *  in dem der Tab schon B zeigt, aber noch als A schreibt (oder umgekehrt). Aus demselben
   *  Grund hier gebunden: die behaltenen Erfassungswerte (LFH-785), die eine Maske von B sonst
   *  mit denen von A vorbelegte, und die Listenstände der Sitzung (LLH-1428), mit denen eine
   *  Liste von B sonst Suche und Filter von A zeigte. */
  const uebernimm = useCallback((b: SitzungsBenutzer | null, bestaetigt = true) => {
    generation.current++;
    // Nur ein bestätigter Benutzer setzt die Gerätemarke (LFH-892); ein Abmelden lässt sie
    // stehen, damit ein beendetes Gerät „Kopplung beendet" zeigt statt der Anmeldung.
    if (b) merkeGeraet(b.geraet != null);
    // Vorgemerktes früherer Kopplungen derselben Stelle übernehmen (LLH-1331,
    // `offline/fruehereKopplung.ts`). Nicht abgewartet, wirft nie. Nur serverbestätigt: ein
    // Gerät, das ohne Netz aus seinem Stand startet (LLH-2493, ADR-0165), weiß nicht, ob seine
    // Kopplung noch gilt.
    if (b?.geraet && bestaetigt)
      void confirmGeraetKonto(b.id, b.geraet, b.speicher_kennung, b.speicher_kennung_instanz);
    benutzerRef.current = b;
    setzeErwartetenBenutzer(b?.id ?? null);
    // Speicherkennung der Instanz (LLH-2205): Vormerken bindet jede Zeile daran, und die
    // behaltenen Werte gehören dem Benutzer DIESER Instanz.
    setzeSpeicherKennung(b?.speicher_kennung, b?.erstellt_at);
    // Die instanzweite Kennung von vor LLH-2378 zählt im Übergang wie keine (ADR-0179); ein
    // Abmelden lässt sie stehen, sie gilt für jedes Konto dieser Instanz.
    if (b?.speicher_kennung_instanz) setzeUebergangsKennung(b.speicher_kennung_instanz);
    erfassungsSitzungBinden(b?.id ?? null, b?.speicher_kennung);
    listenGedaechtnisBinden(b?.id ?? null, b?.speicher_kennung);
    if (b) setSitzungBeendet(false);
    setBenutzer(b);
  }, []);

  /** Setzt die Unterbrechung (LLH-1770) synchron mit ihrem Ref. Endet sie, entscheidet
   *  `ergebnis`, ob wartende Leseanfragen wiederholen oder scheitern. */
  const setzeUnterbrechung = useCallback(
    (u: SitzungsUnterbrechung | null, ergebnis: 'wiederhergestellt' | 'beendet' = 'beendet') => {
      const vorher = unterbrechungRef.current;
      unterbrechungRef.current = u;
      setUnterbrechung(u);
      // Ein offenes Erneuern endet mit der Sitzung (LLH-2322): sonst stünde es nach der Anmeldung
      // im Dialog „Sitzung beendet“ ungefragt wieder da.
      if (u) erneuernSchliessen();
      if (u) sitzungSperren();
      else if (vorher) sitzungEntsperren(ergebnis);
    },
    [],
  );

  /** Der Benutzer zuerst, das Lagebild (LFH-723, Speicher UND Platte) und die übrigen
   *  Gerätedaten (LFH-767) danach: ein Fehler beim Löschen darf die Abmeldung nicht aufhalten —
   *  sonst ließe `RequireAuth` geschützte Routen passieren und die Sitzungswache meldete wegen
   *  ihrer Sperre keinen Ablauf mehr. Der einzige Weg hinaus für beide. */
  const abmeldenLokal = useCallback(
    async (anlass: AusgangsAnlass) => {
      const warAngemeldet = benutzerRef.current !== null;
      uebernimm(null);
      setKonflikt(null);
      setzeUnterbrechung(null);
      // Nur ein echter Wechsel wird gemeldet — sonst schaukelten sich die Tabs mit
      // „abgemeldet“ gegenseitig auf.
      if (warAngemeldet) meldeAuthWechsel({ art: 'abgemeldet', anlass });
      try {
        await lagebildLoeschen(queryClient);
      } catch (e) {
        console.error('Lagebild konnte beim Abmelden nicht gelöscht werden', e);
      }
      // Wirft nie; jeder Ort wird einzeln geräumt und protokolliert (offline/geraetRaeumung.ts).
      // NICHT abgewartet: hält ein Tab mit altem Bundle die Entwurfs-DB in v1 offen, hinge das
      // Upgrade — und mit ihm die Abmeldung. IndexedDB führt die Transaktionen trotzdem in
      // Auftragsreihenfolge aus, ein späteres Anmelden räumt erst danach.
      void geraetRaeumen(anlass);
    },
    [queryClient, uebernimm, setzeUnterbrechung],
  );

  const unterbrechen = useCallback((): boolean => {
    if (unterbrechungRef.current) return true;
    const bisher = benutzerRef.current;
    if (!bisher || bisher.geraet != null) return false;
    setzeUnterbrechung({ bisher, seit: Date.now() });
    // Platte sofort, Speicher des Tabs erst mit der Frist (Design LLH-1770). Beides wirft nie
    // und wird nicht abgewartet, wie in `abmeldenLokal`.
    lagebildUnterbrechen(queryClient).catch((e: unknown) =>
      console.error('Lagebild konnte bei der Unterbrechung nicht geräumt werden', e),
    );
    void geraetPlatteRaeumen();
    return true;
  }, [queryClient, setzeUnterbrechung]);

  const unterbrechungBeenden = useCallback(async () => {
    // Der Grund steht im Provider, nicht im Navigationszustand: wer zuerst zur Anmeldeseite
    // umleitet (Dialog oder `RequireAuth`), ist dann gleich.
    if (unterbrechungRef.current) setSitzungBeendet(true);
    // `abmeldenLokal` beendet die Unterbrechung mit „beendet“: wartende Leseanfragen scheitern.
    await abmeldenLokal('sitzungsende');
  }, [abmeldenLokal]);

  /** Nach jeder geklärten Anmeldung (LFH-767, design.md D4): Entwürfe und Quittungen anderer
   *  Personen gehen von der Platte. Das Räumen wird nicht abgewartet (s. `abmeldenLokal`) — die
   *  Entwürfe anderer blendet der Index bis dahin ohnehin aus. */
  const vorhaltungAnmelden = useCallback(
    async (b: SitzungsBenutzer) => {
      await lagebildAnmelden(queryClient, b);
      void geraetFuerBenutzerRaeumen(b.id, b.speicher_kennung, undefined, b.erstellt_at);
    },
    [queryClient],
  );

  /**
   * Eine bestätigte Anmeldung trifft auf einen Tab, der schon jemanden zeigt: eine stehende
   * Unterbrechung (LLH-1770) oder das Erneuern vor der Höchstdauer (LLH-2322). Dieselbe Person:
   * übernehmen ohne Räumen — Lagebild wieder vorhalten, Leseanfragen wiederholen lassen,
   * Live-Ströme und Web Push neu, alle Abfragen frisch; die Seite bleibt, wie sie war. Eine andere
   * Person: die Seite neu laden, nie im laufenden Baum übernehmen (LFH-387) — sonst schriebe ein
   * noch offenes Formular von `bisher` mit der Kennung der neuen Person. `false` ohne
   * Unterbrechung und ohne offenes Erneuern; dann gilt der gewöhnliche Anmeldeweg, auch für den
   * Benutzerwechsel, den `/login` angemeldet erlaubt.
   */
  const imLaufendenTabAnmelden = useCallback(
    async (
      b: SitzungsBenutzer,
      // Die Unterbrechung beim START des Anmeldewegs: eine Prüfung kann sie während des Wegs
      // schon in einen Konflikt verwandelt haben, die andere Person darf dann trotzdem nicht in
      // den laufenden Baum.
      u: SitzungsUnterbrechung | null = unterbrechungRef.current,
    ): Promise<boolean> => {
      const bisher = u ? u.bisher : leseErneuernOffen() ? benutzerRef.current : null;
      if (!bisher) return false;
      // Die Anmeldung ist abgeschlossen; was folgt, entscheidet dieser Weg, nicht mehr der Dialog.
      erneuernSchliessen();
      if (!gleicheIdentitaet(b, bisher)) {
        geraetTabRaeumen();
        meldeAuthWechsel({ art: 'angemeldet' });
        const { pathname, search, hash } = window.location;
        seiteNeuLaden(`${pathname}${search}${hash}`);
        return true;
      }
      await vorhaltungAnmelden(b);
      if (u ? unterbrechungRef.current !== u : benutzerRef.current !== bisher) return true;
      vergissOffeneAbmeldung();
      uebernimm(b);
      altbestandUebernehmen(b);
      setKonflikt(null);
      setzeUnterbrechung(null, 'wiederhergestellt');
      sitzungsMeldungZuruecksetzen();
      meldeSitzungWiederhergestellt();
      // Laufende Abrufe nicht abbrechen: die an der Sperre wartenden wiederholen gerade, ein
      // Abbruch schickte jeden zweimal.
      void queryClient.invalidateQueries(undefined, { cancelRefetch: false });
      // Jede Anmeldung legt eine neue Sitzung an, das Abo der alten fiel mit ihr (D10).
      void pushKanal().abgleichen(b.id, { nurBeiBedarf: true });
      meldeAuthWechsel({ art: 'angemeldet' });
      return true;
    },
    [queryClient, setzeUnterbrechung, uebernimm, vorhaltungAnmelden],
  );

  /** Prüft, wem die Sitzung gehört (LFH-387). Die Wahrheit ist `GET /api/auth/me`; Anstöße
   *  (Kanal, 412, Sichtbarkeit) tragen keine Daten. Anstöße während eines Laufs lösen genau
   *  EINEN Nachlauf aus — zusammengefasst, aber nicht verschluckt: der Lauf kann eine Antwort
   *  von vor dem Wechsel bekommen haben, den der spätere Anstoß meldet. Während des Erstladens
   *  wird nur vorgemerkt: der Anstoß kann einen Wechsel melden, den das laufende Erstladen noch
   *  nicht sieht. */
  const pruefe = useCallback(
    function pruefeSelbst(): Promise<void> {
      if (laedtRef.current || laufendePruefung.current) {
        nachlaufNoetig.current = true;
        return laufendePruefung.current ?? Promise.resolve();
      }
      const lauf = (async () => {
        const angefragtIn = generation.current;
        // Merker beim Absenden (LLH-1535): die Antwort darf nur ihn vergessen, nicht einen, den
        // eine Abmeldung währenddessen gesetzt hat — auch in einem anderen Tab.
        const merkerVorher = offenerVorgang();
        const veraltet = () => {
          if (generation.current === angefragtIn) return false;
          nachlaufNoetig.current = true;
          return true;
        };
        let aufServer: MeAntwort;
        try {
          aufServer = await authApi.me();
        } catch (e) {
          if (veraltet()) return;
          // Keine gültige Sitzung: lokal abmelden, die Sitzungswache leitet mit Rückkehrziel zur
          // Anmeldung. Server nicht erreichbar (offline) oder sonstiger Fehler: nichts ändern.
          if (e instanceof ApiError && e.status === 401) {
            vergissOffeneAbmeldungSeit(merkerVorher);
            if (benutzerRef.current) {
              // Freiwillig abgemeldet (anderer Tab): räumen wie ein Abmelden. Sonst im Betrieb
              // unterbrechen (LLH-1770); ein Gerät meldet ab wie bisher. Die Sitzungswache
              // folgt auf die Meldung (sie unterbricht nicht doppelt).
              if (abmeldenAngekuendigt.current) void abmeldenLokal('abmelden');
              else if (!unterbrechen()) void abmeldenLokal('sitzungsende');
              abmeldenAngekuendigt.current = false;
              meldeSitzungAbgelaufen();
            }
          }
          return;
        }
        abmeldenAngekuendigt.current = false;
        if (veraltet()) return;
        // Die Sitzung, deren Server-Abmeldung scheiterte (LLH-1535): nicht übernehmen. Ein Tab,
        // der sie noch zeigt, meldet ab wie nach einer gelungenen Abmeldung (dort käme 401).
        // Danach wird die Abmeldung nachgeholt.
        if (istAufgegebeneSitzung(aufServer)) {
          if (benutzerRef.current) {
            void abmeldenLokal('abmelden');
            meldeSitzungAbgelaufen();
          }
          void holeAbmeldungNach(aufServer);
          return;
        }
        vergissOffeneAbmeldungSeit(merkerVorher);
        const lokal = benutzerRef.current;
        if (!lokal) {
          // In einem anderen Tab angemeldet, dieser Tab war anonym: übernehmen — wie ein Login,
          // mit dem Lagebild der neuen Person (LFH-723).
          await vorhaltungAnmelden(aufServer);
          if (veraltet()) return;
          uebernimm(aufServer);
          altbestandUebernehmen(aufServer);
          sitzungsMeldungZuruecksetzen();
          return;
        }
        if (unterbrechungRef.current) {
          // In einem anderen Tab angemeldet (LLH-1770): dieselbe Person heilt auch diesen Tab.
          // Eine andere endet die Unterbrechung OHNE Räumen — der Konflikt lädt neu, und die
          // Frist löschte sonst das Lagebild der neuen, gültigen Sitzung auf der Platte.
          if (gleicheIdentitaet(lokal, aufServer)) {
            await imLaufendenTabAnmelden(aufServer);
            return;
          }
          // Der Speicher des Tabs gehört `lokal`, die Seite lädt als `aufServer` neu.
          geraetTabRaeumen();
          setzeUnterbrechung(null);
          setKonflikt({ bisher: lokal, jetzt: aufServer, ausUnterbrechung: true });
          return;
        }
        // Gleiche ID an einer anderen Instanz ist ein anderer Benutzer (LLH-2205): Konflikt,
        // Neuladen, nichts aus dem Tab übernommen.
        if (!gleicheIdentitaet(lokal, aufServer)) {
          setKonflikt({ bisher: lokal, jetzt: aufServer });
          return;
        }
        setKonflikt(null);
        // Kannte der Tab die Speicherkennung noch nicht (Anmeldung, deren Nachfrage scheiterte;
        // Start ohne Netz aus einem Altkopf), lernt er sie jetzt — und mit ihm die
        // Lagebild-Vorhaltung, deren Kopf sonst ohne Kennung bliebe.
        // Ebenso, wenn der Tab noch die instanzweite Kennung von vor LLH-2378 hält (ADR-0179).
        if (
          !wirksameKennung(lokal.speicher_kennung) &&
          aufServer.speicher_kennung &&
          lokal.speicher_kennung !== aufServer.speicher_kennung
        ) {
          uebernimm(aufServer);
          lagebildKennungNachtragen(queryClient, aufServer).catch((e: unknown) =>
            console.error('Lagebild: Speicherkennung ließ sich nicht nachtragen', e),
          );
          altbestandUebernehmen(aufServer);
        } else {
          // Dieselbe Kopplung mit anderem Ende („Verlängern“, LLH-2493): Tab und Lagebild-Kopf
          // übernehmen es, sonst mäße ein Start ohne Netz am alten Ende.
          if (lokal.geraet && lokal.geraet.laeuft_ab_at !== aufServer.geraet?.laeuft_ab_at) {
            uebernimm(aufServer);
            lagebildKopplungAuffrischen(queryClient, aufServer).catch((e: unknown) =>
              console.error('Lagebild: Kopplung ließ sich nicht auffrischen', e),
            );
          }
          // Dieselbe Person hat in einem anderen Tab erneuert (LLH-2322): neue Sitzung, neue
          // Höchstdauer. Sonst warnte dieser Tab weiter und meldete die alte Sitzung ab.
          else if (
            lokal.sitzung !== aufServer.sitzung ||
            lokal.sitzung_endet_spaetestens !== aufServer.sitzung_endet_spaetestens
          ) {
            uebernimm(aufServer);
          }
          altbestandUebernehmen(aufServer, true);
        }
      })().finally(() => {
        laufendePruefung.current = null;
        if (nachlaufNoetig.current) {
          nachlaufNoetig.current = false;
          void pruefeSelbst();
        }
      });
      laufendePruefung.current = lauf;
      return lauf;
    },
    [
      abmeldenLokal,
      queryClient,
      setzeUnterbrechung,
      uebernimm,
      unterbrechen,
      imLaufendenTabAnmelden,
      vorhaltungAnmelden,
    ],
  );

  /**
   * Start: erst die Sitzungsprüfung, dann die Lagebild-Vorhaltung (LFH-723, design.md D2).
   *
   * Ohne Serverbestätigung (Netzfehler) bleibt `laedt` stehen, bis der vorgehaltene Stand im
   * Speicher ist — erst er sagt, WER angemeldet ist, und `RequireAuth` rendert bis dahin
   * nichts Geschütztes. Bei einem gültigen Stand ist die Person danach als der zuletzt
   * bestätigte Benutzer angemeldet: Sie liest den vorgehaltenen Stand, und was sie erfasst,
   * geht in die Offline-Queue, nicht auf die Anmeldung (LFH-780, e2e
   * `lagebild-offline.spec.ts`). Eine 401 nach der Rückkehr des Servers führt wie sonst zur
   * Anmeldung, die Queue bleibt. Ein Fremdstand erreicht den
   * Speicher nie: wiederhergestellt wird nur der Stand der bestätigten bzw. gespeicherten
   * Identität selbst.
   *
   * Jeder Schritt übernimmt nur, solange nichts anderes den Benutzer gesetzt hat (LFH-387) —
   * die Anmeldeseite ist währenddessen bedienbar, ein Login kann schneller sein.
   */
  useEffect(() => {
    let aktiv = true;
    let bestaetigt = false;
    let eigeneGeneration = generation.current;
    const aktuell = () => aktiv && generation.current === eigeneGeneration;
    const setze = (b: SitzungsBenutzer | null) => {
      uebernimm(b, bestaetigt);
      eigeneGeneration = generation.current;
    };
    // Wie in `pruefe` (LLH-1535): nur der Merker beim Absenden fällt mit der Antwort.
    const merkerVorher = offenerVorgang();
    const meFehlerNachAbsenden = (e: unknown) => meFehlerEinordnen(e, merkerVorher);
    authApi
      .me()
      .then((b): MeErgebnis => {
        // Serverbestätigt steht alles fest, im selben Takt wie vor LFH-723: Benutzer und
        // Ende des Ladens wechseln ZUSAMMEN (zwei Takte ließen Oberflächen außerhalb von
        // `RequireAuth` ihre Abfragen zweimal einhängen, gemessen an `DemoDatenPage`).
        // Die Wiederherstellung läuft danach — sie bringt nur den EIGENEN Stand, und
        // `hydrate` überschreibt keinen Abruf, der inzwischen neuer ist.
        bestaetigt = true;
        meldeServerErreichbar(true);
        // Die Sitzung einer gescheiterten Abmeldung (LLH-1535): ein Neuladen oder neuer Tab
        // übernimmt sie nicht, sondern gilt wie abgelehnt und holt die Abmeldung nach.
        if (istAufgegebeneSitzung(b)) {
          void holeAbmeldungNach(b);
          return { art: 'abgelehnt' };
        }
        vergissOffeneAbmeldungSeit(merkerVorher);
        if (aktuell()) {
          setze(b);
          altbestandUebernehmen(b);
          laedtRef.current = false;
          setLaedt(false);
        }
        return { art: 'ok', benutzer: b };
      }, meFehlerNachAbsenden)
      .then(async (me) => {
        const b = await lagebildStarten(queryClient, me, { abgebrochen: () => !aktuell() });
        // Serverbestätigt kommt derselbe Benutzer zurück; ohne Server ist es die Identität des
        // vorgehaltenen Stands oder niemand.
        if (!aktuell()) return;
        const bisher = benutzerRef.current;
        if (!b || !bisher || !gleicheIdentitaet(b, bisher)) {
          if (b !== bisher) setze(b);
        }
        // Gerätedaten (LFH-767). Lehnt der Server die Sitzung beim Start ab, ist das ein
        // Sitzungsende, das erst jetzt bemerkt wird — wie beim Lagebild geht dann, was der
        // Server wieder liefert. Ein Netzfehler sagt über die Sitzung nichts. Danach Fremdes
        // bzw. ohne Person Abgelaufenes (design.md D4). Wirft nie und wird nicht abgewartet
        // (s. `abmeldenLokal`).
        void (async () => {
          if (me.art === 'abgelehnt') await geraetRaeumen('sitzungsende');
          await geraetFuerBenutzerRaeumen(
            b?.id ?? null,
            b?.speicher_kennung,
            undefined,
            b?.erstellt_at,
          );
        })();
      })
      .catch((e: unknown) => {
        // Die Vorhaltung fängt ihre Speicherfehler selbst; was hier ankommt, ist unerwartet.
        // Eine bestätigte Sitzung bleibt davon unberührt — nur ohne Bestätigung gibt es dann
        // keinen Benutzer.
        console.error('Start der Sitzung fehlgeschlagen', e);
        if (aktuell() && !bestaetigt) setze(null);
      })
      .finally(() => {
        if (!aktiv) return;
        laedtRef.current = false;
        setLaedt(false);
        if (nachlaufNoetig.current) {
          nachlaufNoetig.current = false;
          void pruefe();
        }
      });
    return () => {
      aktiv = false;
      setzeErwartetenBenutzer(null);
      void lagebildBeenden(queryClient);
    };
  }, [pruefe, queryClient, uebernimm]);

  useEffect(() => {
    const anstossen = () => void pruefe();
    const beiSichtbarkeit = () => {
      if (document.visibilityState === 'visible') anstossen();
    };
    const abbestellen = abonniereAuthWechsel((wechsel) => {
      if (wechsel.art === 'abgemeldet' && wechsel.anlass === 'abmelden') {
        abmeldenAngekuendigt.current = true;
      }
      anstossen();
    });
    window.addEventListener(BENUTZER_PRUEFEN, anstossen);
    document.addEventListener('visibilitychange', beiSichtbarkeit);
    return () => {
      abbestellen();
      window.removeEventListener(BENUTZER_PRUEFEN, anstossen);
      document.removeEventListener('visibilitychange', beiSichtbarkeit);
    };
  }, [pruefe]);

  /** Jede Anmeldung legt eine neue Sitzung an, und eine Anmeldung derselben Person beendet die
   *  alte samt ihrem Web-Push-Abo (LLH-2322, D10). Ein Wechsel der Person meldet der Effekt an
   *  `benutzerId` an; dieselbe Person ändert die ID nicht und braucht deshalb den Abgleich hier.
   *  Vor `uebernimm` rufen, solange `benutzerRef` noch die bisherige Person hält. */
  const pushNachAnmeldung = useCallback((b: SitzungsBenutzer) => {
    if (b.geraet == null && benutzerRef.current?.id === b.id)
      void pushKanal().abgleichen(b.id, { nurBeiBedarf: true });
  }, []);

  /** Übernimmt die Antwort einer frisch angelegten Sitzung (Login, Festlegen nach Einmalpasswort). */
  const angemeldet = useCallback(
    async (anmeldung: BenutzerAnzeige, u: SitzungsUnterbrechung | null) => {
      // Die Antwort der Anmeldung trägt die Speicherkennung nicht, nur `/me` (LLH-2205). Scheitert
      // die Nachfrage, gilt die Anmeldung trotzdem; der Tab lernt die Kennung bei der nächsten
      // Prüfung.
      const antwort = await mitSpeicherKennung(anmeldung);
      if (await imLaufendenTabAnmelden(antwort, u)) return;
      // Eine andere Person als die vorherige räumt deren Lagebild und Gerätedaten (LFH-767),
      // bevor der Benutzer wechselt.
      await vorhaltungAnmelden(antwort);
      vergissOffeneAbmeldung();
      pushNachAnmeldung(antwort);
      uebernimm(antwort);
      altbestandUebernehmen(antwort);
      setKonflikt(null);
      // Neue gültige Sitzung → Melde-Sperre lösen, damit ein späterer Ablauf wieder gemeldet wird.
      sitzungsMeldungZuruecksetzen();
      meldeAuthWechsel({ art: 'angemeldet' });
    },
    [pushNachAnmeldung, uebernimm, imLaufendenTabAnmelden, vorhaltungAnmelden],
  );

  const login = useCallback(
    async (benutzername: string, passwort: string): Promise<LoginErgebnis> => {
      const u = unterbrechungRef.current;
      const antwort = await authApi.login(benutzername, passwort);
      // Untagged Union: der MFA-Zweig ist am Feld `mfa_erforderlich` erkennbar. KEIN Benutzer
      // — es gibt noch keine Session.
      if ('mfa_erforderlich' in antwort) {
        return { status: 'mfa_erforderlich' };
      }
      // Ebenso der Änderungszwang (LFH-1121): noch keine Session, niemand wird übernommen.
      if ('passwort_wechsel_erforderlich' in antwort) {
        return { status: 'passwort_wechsel' };
      }
      await angemeldet(antwort, u);
      return { status: 'ok' };
    },
    [angemeldet],
  );

  const passwortFestlegen = useCallback(
    async (neuesPasswort: string): Promise<void> => {
      const u = unterbrechungRef.current;
      await angemeldet(await authApi.passwortFestlegen(neuesPasswort), u);
    },
    [angemeldet],
  );

  /**
   * Meldet ab und wirft **nie** — die lokale Abmeldung darf nicht am Serverruf hängen.
   * Bliebe `benutzer` nach einem Fehler gesetzt, ließe `RequireAuth` geschützte Routen passieren,
   * und die Sitzungswache meldete wegen ihrer Sperre keinen Ablauf mehr. Lokal abgemeldet zu sein
   * ist in jedem Fall der sicherere Zustand; das Lagebild (LFH-723) geht mit. Ausnahme 412
   * (LFH-387): die Sitzung gehört jemand anderem und bleibt bestehen, samt ihrem Lagebild; die
   * 412 hat bereits die Prüfung angestoßen.
   *
   * Scheitert der Serverruf sonst, bleibt die Sitzung gültig. Sie ist deshalb schon VOR dem Ruf
   * als aufgegeben gemerkt (LLH-1535, `abmeldungOffen.ts`), damit weder die Prüfung, die das
   * Abmelden in den anderen Tabs anstößt, noch ein späteres Neuladen sie wieder übernimmt — und
   * eine Anmeldung in einem anderen Tab während des Rufs den Merker vergessen kann.
   */
  const logout = useCallback(async (): Promise<boolean> => {
    const bisher = benutzerRef.current;
    const vorgang = bisher ? beginneAbmeldung(bisher) : null;
    try {
      await authApi.logout();
      if (vorgang !== null) vergissOffeneAbmeldung(vorgang);
    } catch (e) {
      if (e instanceof ApiError && e.status === 412) {
        if (vorgang !== null) vergissOffeneAbmeldung(vorgang);
        return false;
      }
      console.error('Server-Abmeldung fehlgeschlagen — es wird trotzdem lokal abgemeldet', e);
      if (bisher && vorgang !== null) abmeldungGescheitert(bisher, vorgang);
    }
    await abmeldenLokal('abmelden');
    return true;
  }, [abmeldenLokal]);

  const aktualisiere = useCallback(async () => {
    const merkerVorher = offenerVorgang();
    const u = unterbrechungRef.current;
    const b = await authApi.me();
    if (await imLaufendenTabAnmelden(b, u)) {
      vergissOffeneAbmeldungSeit(merkerVorher);
      return;
    }
    await vorhaltungAnmelden(b);
    vergissOffeneAbmeldungSeit(merkerVorher);
    pushNachAnmeldung(b);
    uebernimm(b);
    altbestandUebernehmen(b);
    setKonflikt(null);
    // Wie in `login`: Passkey- und TOTP-Login etablieren die Sitzung hierüber.
    sitzungsMeldungZuruecksetzen();
    meldeAuthWechsel({ art: 'angemeldet' });
  }, [pushNachAnmeldung, uebernimm, imLaufendenTabAnmelden, vorhaltungAnmelden]);

  const geraet = benutzer?.geraet ?? null;
  const wert = useMemo<AuthWert>(
    () => ({
      benutzer,
      geraet,
      laedt,
      login,
      passwortFestlegen,
      logout,
      aktualisiere,
      abmeldenLokal,
      konflikt,
      unterbrechung,
      unterbrechen,
      unterbrechungBeenden,
      sitzungBeendet,
    }),
    [
      benutzer,
      geraet,
      laedt,
      login,
      passwortFestlegen,
      logout,
      aktualisiere,
      abmeldenLokal,
      konflikt,
      unterbrechung,
      unterbrechen,
      unterbrechungBeenden,
      sitzungBeendet,
    ],
  );

  return <AuthContext.Provider value={wert}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthWert {
  const wert = useContext(AuthContext);
  if (!wert) throw new Error('useAuth muss innerhalb von <AuthProvider> verwendet werden');
  return wert;
}

/**
 * Wie {@link useAuth}, aber ohne Provider `null` statt einer Ausnahme.
 *
 * Für Rahmen, die zulässig OHNE `AuthProvider` gerendert werden (etwa `CommandPaletteProvider`
 * in Testflächen); „kein Provider" heißt dann still „nicht angemeldet". Wer den Benutzer
 * BRAUCHT, nimmt `useAuth`.
 */
export function useAuthOptional(): AuthWert | null {
  return useContext(AuthContext);
}
