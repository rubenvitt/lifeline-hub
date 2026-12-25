import { useEffect, useRef, useState } from 'react';
import type { ModulFreigaben } from '../api/types';
import { wetterPegelPfad } from '../routing/deeplinks';
import {
  ALARM_TON_STATUS_EVENT,
  alarmTonStatus,
  entsperreAlarmTon,
  istAlarmGemutet,
  pruefeAlarmTonBereitschaft,
  setzeAlarmMute,
  type AlarmTonStatus,
} from './alarmTon';
import {
  DESKTOP_ZUSTAND_EVENT,
  desktopPermission,
  fordereDesktopPermission,
  schliesseAlleDesktopAlarme,
  schliesseDesktopAlarm,
} from './desktopAlarm';
import { useAlarmToasts, type AlarmToasts } from './useAlarmToasts';
import { useBenachrichtigungen, useQuittiereNachNutzer } from './useBenachrichtigungen';
import { useEingangshinweis } from './useEingangshinweis';
import { isAmAltenOrt, type Ortslage } from '../wetter/unwetter';

/**
 * Payload von `lfh:unwetter-alarm` (`wetter/useUnwetterHinweis.ts`, LFH-663). Die Texte baut der
 * Auslöser, weil nur er die Anzeige-Konventionen des Einsatzes kennt; `schluessel` ist das Paar
 * aus Stufe und Ereignis.
 */
type UnwetterDetail = {
  schluessel?: string;
  titel?: string;
  beschreibung?: string;
  /** Der Ortsstand, für den sie gilt. */
  ortSeit?: string;
};

/**
 * Zustand der Benachrichtigungen (LFH-950). `nicht-verfuegbar` ist eine Eigenschaft des Geräts
 * (iOS-Safari ohne installierte PWA, Chromium auf Android), keine Störung: ohne Warnfarbe.
 */
export type DesktopZustand = 'aus' | 'erlaubt' | 'blockiert' | 'nicht-verfuegbar';

/**
 * Tonzustand der Anzeige (LFH-637). `prueft` gilt, bis die Audio-Prüfung zum ersten Mal
 * antwortet: „blockiert" hieße dort etwas, das niemand festgestellt hat, und das Wort brach beim
 * Start die Kopfzeile bei 1024 px um (CLS 0,46). `prueft` ist keine Störung, steht also wie der
 * Ruhezustand: gedämpft, ohne durchgestrichene Glocke, ohne Wort (LLH-1726). Seit LFH-950 dauert es
 * höchstens `ALARM_TON_FRIST_MS`: ohne Antwort meldet `alarmTon` danach „blockiert", ein
 * dauerhaftes „prüft" verdeckte sonst einen stummen Alarm.
 */
export type TonZustand = AlarmTonStatus | 'prueft';

function desktopZustand(permission: NotificationPermission | 'unsupported'): DesktopZustand {
  if (permission === 'granted') return 'erlaubt';
  if (permission === 'default') return 'aus';
  if (permission === 'denied') return 'blockiert';
  return 'nicht-verfuegbar';
}

/**
 * Bediengesten, die den Alarmton freischalten (LFH-950). `pointerdown` und `keydown` für Maus und
 * Tastatur; `pointerup`, weil ein Fingertipp erst beim Loslassen als Nutzeraktivierung zählt.
 */
const FREISCHALT_GESTEN = ['pointerdown', 'pointerup', 'keydown'] as const;

/** So lange gilt der Zustand beim Drücken für den folgenden Klick (siehe `umschalten`). */
const GESTE_GILT_MS = 2000;
/** Gängige Doppelklickzeit der Betriebssysteme (Windows-Vorgabe 500 ms). */
const DOPPELKLICK_MS = 500;

/** Der Alarmton dieses Geräts: sein Zustand, seine Freischaltung und „Stumm“. */
function useTonSchalter() {
  const [gemutet, setGemutet] = useState(istAlarmGemutet());
  const [tonStatus, setTonStatus] = useState<TonZustand>(alarmTonStatus() ?? 'prueft');

  // Stummer Einsatz-Einstiegstest + Statusabgleich mit späteren Abspielversuchen.
  useEffect(() => {
    let aktiv = true;
    void pruefeAlarmTonBereitschaft().then((status) => {
      if (aktiv) setTonStatus(status);
    });
    const onStatus = (ev: Event) => {
      const status = (ev as CustomEvent<{ status?: AlarmTonStatus }>).detail?.status;
      if (status) setTonStatus(status);
    };
    window.addEventListener(ALARM_TON_STATUS_EVENT, onStatus);
    return () => {
      aktiv = false;
      window.removeEventListener(ALARM_TON_STATUS_EVENT, onStatus);
    };
  }, []);

  // Freischaltung bei der ersten Bediengeste irgendwo in der App (LFH-950): ein Klick auf die
  // Karte genügt, niemand muss die Glocke finden. Der Zuhörer merkt sich außerdem den Zustand
  // BEIM DRÜCKEN: die Freischaltung aus `pointerdown` ist durch, bevor der Klick kommt, und ohne
  // diese Lesung schaltete der Tipp auf die gesperrte Glocke danach stumm.
  //
  // Gelesen wird der Zustand aus dem Modul, nicht aus React: der gerenderte Wert hinkt nach, bis
  // der nächste Render samt Effekten durch ist, und eine Geste in dieser Lücke ginge verloren.
  const gesteRef = useRef<{ gemutet: boolean; tonStatus: TonZustand; zeit: number } | null>(null);
  /** Zeitpunkt der letzten Geste, die freischalten musste (siehe `umschalten`). */
  const freigabeRef = useRef(0);
  useEffect(() => {
    const beiGeste = (ev: Event) => {
      const status = alarmTonStatus() ?? 'prueft';
      if (ev.type !== 'pointerup') {
        gesteRef.current = { gemutet: istAlarmGemutet(), tonStatus: status, zeit: Date.now() };
      }
      if (status !== 'bereit') {
        freigabeRef.current = Date.now();
        void entsperreAlarmTon();
      }
    };
    for (const typ of FREISCHALT_GESTEN) window.addEventListener(typ, beiGeste, true);
    return () => {
      for (const typ of FREISCHALT_GESTEN) window.removeEventListener(typ, beiGeste, true);
    };
  }, []);

  // In `prueft` und `blockiert` schaltet ein Tipp frei, NIE stumm (LFH-950): stumm hieße dort,
  // den Alarm abzuschalten, den die Person gerade hören wollte. Maßgeblich ist der Zustand, den
  // sie beim Drücken gesehen hat. Der zweite Klick eines Doppelklicks auf die gesperrte Glocke
  // sieht schon „bereit"; er gehört noch zum Freischalten und schaltet nicht stumm.
  const umschalten = async () => {
    const geste = gesteRef.current;
    gesteRef.current = null;
    const vorher =
      geste && Date.now() - geste.zeit <= GESTE_GILT_MS ? geste : { gemutet, tonStatus };
    const freigabeGerade = Date.now() - freigabeRef.current <= DOPPELKLICK_MS;
    if (!vorher.gemutet && vorher.tonStatus === 'bereit' && freigabeGerade) return;
    if (vorher.gemutet) {
      setzeAlarmMute(false);
      setGemutet(false);
      setTonStatus(await entsperreAlarmTon());
      return;
    }
    if (vorher.tonStatus !== 'bereit') {
      setTonStatus(await entsperreAlarmTon());
      return;
    }
    setzeAlarmMute(true);
    setGemutet(true);
  };

  return { isStumm: gemutet, status: tonStatus, umschalten };
}

/** Die Berechtigung für Meldungen des Betriebssystems. */
function useDesktopSchalter() {
  const [permission, setPermission] = useState(desktopPermission());

  // Browser-Einstellungen können außerhalb der App geändert werden; beim Zurückkehren in den Tab
  // wird der Zustand neu gelesen. Ist der Tab wieder sichtbar, trägt die Alarmzone die Alarme, und
  // die OS-Meldungen dieses Tabs werden geschlossen (LFH-951): sonst häuften sich erledigte
  // Alarme im Benachrichtigungs-Center.
  useEffect(() => {
    const aktualisieren = () => {
      setPermission(desktopPermission());
      if (!document.hidden) schliesseAlleDesktopAlarme();
    };
    // Der Service Worker bestätigt den zweiten Weg erst nach dem Mount (LFH-1062). Eine verweigerte
    // Berechtigung braucht ihn nicht, sie steht schon im ersten Bild (LLH-1910).
    const neuLesen = () => setPermission(desktopPermission());
    window.addEventListener('focus', aktualisieren);
    document.addEventListener('visibilitychange', aktualisieren);
    window.addEventListener(DESKTOP_ZUSTAND_EVENT, neuLesen);
    return () => {
      window.removeEventListener('focus', aktualisieren);
      document.removeEventListener('visibilitychange', aktualisieren);
      window.removeEventListener(DESKTOP_ZUSTAND_EVENT, neuLesen);
    };
  }, []);

  return {
    zustand: desktopZustand(permission),
    aktivieren: () => {
      fordereDesktopPermission((p) => setPermission(p));
    },
  };
}

function useUnwetterAlarm(einsatzId: number, toasts: AlarmToasts): void {
  // Jede Unwetter-Auslösung bekommt einen eigenen Schlüssel.
  const zaehlerRef = useRef(0);
  /** Letzter Unwetterhinweis dieses Einsatzes: ein neuer ersetzt ihn (ein Platz im Budget). */
  const unwetterRef = useRef<{
    einsatzId: number;
    schluessel: string;
    tag: string;
    paar: string;
    ortSeit?: string;
  } | null>(null);

  // Neue Unwetterwarnung am Einsatzort (LFH-663,
  // `openspec/changes/archive/2026-10-01-lfh-663-unwetterwarnung-alarmbudget/design.md` D1/D6). Kein Live-Ereignis:
  // der Rahmen erkennt „neu" selbst und meldet es hierher, der Ton spielt dort. Die Stufe ist
  // Alarm (Warnstufe rot, LLH-1425, Katalog LLH-1142 E1). Ein neuer Hinweis
  // ERSETZT einen noch einzeln sichtbaren älteren — das Wetter belegt nie mehr als einen der drei
  // Plätze. Eigener Schlüssel je Auslösung, damit „schon gebündelt" ihn nie verschluckt.
  useEffect(() => {
    const onUnwetter = (ev: Event) => {
      const detail = (ev as CustomEvent<UnwetterDetail>).detail ?? {};
      const paar = detail.schluessel ?? 'ohne';
      const schluessel = `unwetter-${paar}-${++zaehlerRef.current}`;
      const vorher = unwetterRef.current?.einsatzId === einsatzId ? unwetterRef.current : null;
      if (vorher && toasts.istSichtbar(vorher.schluessel)) toasts.entferne(vorher.schluessel);
      // Die OS-Meldung zieht mit dem Eintrag gleich (LFH-951): die neue ersetzt die ältere, auch
      // wenn das Paar ein anderes ist. Dasselbe Paar ersetzt sie schon über den `tag`.
      const tag = `${einsatzId}-unwetter-${paar}`;
      if (vorher && vorher.tag !== tag) schliesseDesktopAlarm(vorher.tag);
      unwetterRef.current = { einsatzId, schluessel, tag, paar, ortSeit: detail.ortSeit };
      toasts.melde({
        schluessel,
        art: 'warning',
        titel: detail.titel ?? 'Unwetterwarnung',
        beschreibung: detail.beschreibung ?? 'Unwetterwarnung für den Einsatzort',
        pfad: wetterPegelPfad(einsatzId),
        name: 'Unwetterwarnung',
        stufe: 'alarm',
        desktop: { tag },
      });
    };
    // Nach einer Verlegung zählt ein Ruf für den alten Ort nur weiter, wenn dieselbe Warnung auch am
    // neuen gilt. Je Tab: Das Gedächtnis teilen sich alle, seinen Ruf hat jeder selbst.
    const onOrt = (ev: Event) => {
      const ortslage = (ev as CustomEvent<Ortslage>).detail;
      const ruf = unwetterRef.current;
      if (ruf?.einsatzId !== einsatzId || !isAmAltenOrt(ruf.ortSeit, ortslage)) return;
      if (ortslage.paare.includes(ruf.paar)) {
        ruf.ortSeit = ortslage.ortSeit;
        return;
      }
      unwetterRef.current = null;
      toasts.entferne(ruf.schluessel);
    };
    window.addEventListener('lfh:unwetter-alarm', onUnwetter);
    window.addEventListener('lfh:unwetter-ort', onOrt);
    return () => {
      window.removeEventListener('lfh:unwetter-alarm', onUnwetter);
      window.removeEventListener('lfh:unwetter-ort', onOrt);
    };
  }, [einsatzId, toasts]);
}

/**
 * Was in einem Einsatz ruft, ohne Aussehen: Alarmzone, Eingangshinweis, Ton, Meldungen des
 * Betriebssystems und die Unwetterwarnung. Genau ein Rahmen ruft es genau einmal, sonst tönte jeder
 * Alarm doppelt: der alte über `einsatz/AlarmZentrale`, der neue über `lebenslinie/rahmen/AlarmeContext`.
 */
export function useAlarmBetrieb(
  einsatzId: number,
  { darfSichten, modulFreigaben }: { darfSichten: boolean; modulFreigaben?: ModulFreigaben },
) {
  // Die eine Alarmzone (`useAlarmToasts.tsx`): Benachrichtigungen und Unwetter teilen sie.
  // Ohne Netz vorgemerkt (LLH-1477): Öffnen und Schließen quittieren auch dann.
  const quittiereNachNutzer = useQuittiereNachNutzer(einsatzId);
  const toasts = useAlarmToasts(einsatzId, quittiereNachNutzer);
  const eingang = useEingangshinweis(einsatzId, quittiereNachNutzer, darfSichten, modulFreigaben);
  useBenachrichtigungen(einsatzId, toasts, eingang.hinweis);
  useUnwetterAlarm(einsatzId, toasts);
  return { ton: useTonSchalter(), desktop: useDesktopSchalter(), eingang };
}
