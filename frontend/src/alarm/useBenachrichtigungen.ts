import { QueryClientContext, type QueryClient } from '@tanstack/react-query';
import { useCallback, useContext, useEffect, useRef } from 'react';
import {
  ladeBenachrichtigung,
  ladeOffeneBenachrichtigungen,
  quittiereBenachrichtigung,
} from '../api/benachrichtigungen';
import { ApiError } from '../api/client';
import { einsatzKeys } from '../api/queryKeys';
import { replaceDaten } from '../api/replaceDaten';
import type {
  BenachrichtigungAnzeige,
  BenachrichtigungEreignis,
  BenachrichtigungVerlauf,
  OpenAlarms,
} from '../api/types';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import type { AnzeigeKonventionen } from '../anzeige/format';
import { useAuthOptional } from '../auth/AuthContext';
import { schreibaktionenLaden } from '../offline/queue';
import { saveBenachrichtigungQuittiertOfflineCapable } from '../offline/schreiben';
import { zeitKurz } from '../anzeige/zeitDarstellung';
import { serverText } from '../anzeige/serverText';
import {
  BENACHRICHTIGUNG_WINDOW_EVENT,
  NACHREICHEN_WINDOW_EVENT,
} from '../live/benachrichtigungListener';
import { spieleAlarmTon } from './alarmTon';
import { useMeldeImArbeitsplatz, useQuittungenImArbeitsplatz } from './arbeitsplatzAlarm';
import {
  BENACHRICHTIGUNG_ARTEN,
  ersatzPfad,
  istOrgArt,
  toastSchluessel,
  sammelZielVon,
  zielVon,
} from './benachrichtigungKatalog';
import {
  blendeAus,
  gezeigt,
  inArbeit,
  istAusgeblendet,
  kannWiederRufen,
  merkeRuf,
  merkeServerQuittiert,
  quittiert,
  ruftNachAusblenden,
  vergissAusgeblendet,
  vergissQuittiert,
} from './benachrichtigungGedaechtnis';
import {
  holeHinweisInhalt,
  ladeHinweisInhalt,
  titelMit,
  type HinweisInhalt,
} from './hinweisInhalt';
import { gemerkterInhalt, spaeterInhalt } from './hinweisInhaltSpeicher';
import { markAlarmeGesehen } from './offeneAlarme';
import type { AlarmToastEintrag, AlarmToasts } from './useAlarmToasts';
import { markVerlaufQuittiert } from './useBenachrichtigungVerlauf';
import {
  eingangTon,
  merkeEingangTon,
  type EingangEintrag,
  type Eingangshinweis,
} from './useEingangshinweis';
import { schliessePushMeldungen } from './webPush';
import { aktuelleSpeicherKennung } from '../auth/identitaet';

/** Wer in welchem Einsatz quittiert: nötig, um ohne Netz vorzumerken (LLH-1477). */
export interface QuittierOrt {
  benutzerId: number;
  einsatzId: number;
  /** Trägt Verlauf und offene Alarme; ohne ihn (Zentrale ohne Query-Provider) zählt erst der nächste Abruf. */
  qc?: QueryClient;
}

/**
 * Quittiert auf dem Server; der Server meldet es allen Verbindungen des Nutzers (Spec
 * „Quittieren gilt für alle Verbindungen“). Scheitert der Aufruf, darf das Nachreichen sie
 * wieder zeigen: verloren ist dann nur ein Klick, nicht die Benachrichtigung.
 *
 * Mit `ort` (eine Einsatz-Zentrale, LLH-1477) merkt es ohne Netz vor, statt zu scheitern: der
 * Eintrag gilt im Verlauf sofort als gelesen, die Zahl fällt, und der Abgleich quittiert nach der
 * Rückkehr (`offline/useOfflineSync.ts`). Ohne `ort` (Org-Zentrale) bleibt es online.
 */
export function quittiereNachNutzer(id: number, ort?: QuittierOrt): void {
  if (quittiert.has(id)) return;
  quittiert.add(id);
  vergissAusgeblendet(id);
  void schliessePushMeldungen(id);
  if (!ort) {
    quittiereBenachrichtigung(id).then(
      () => bestaetigeQuittung(id),
      () => quittiert.delete(id),
    );
    return;
  }
  const reloadAlarme = markAlarmGesehen(ort, id);
  saveBenachrichtigungQuittiertOfflineCapable(ort.benutzerId, ort.einsatzId, id)
    .then((zustand) => {
      // Gesendet: das Quittier-Ereignis des Servers gleicht den Verlauf ab (useVerlaufAbgleich).
      if (zustand !== 'vorgemerkt') {
        bestaetigeQuittung(id);
        return;
      }
      if (!ort.qc) return;
      replaceDaten<BenachrichtigungVerlauf>(
        ort.qc,
        einsatzKeys.benachrichtigungVerlauf(ort.einsatzId),
        (alt) => markVerlaufQuittiert(alt, new Set([id])),
      );
    })
    .catch(() => quittiert.delete(id))
    .finally(reloadAlarme);
}

/**
 * Der Alarm gilt sofort als gesehen, der Stand der Liste wird davon nicht jünger. Ein Abruf, der schon
 * läuft, brächte ihn ungesehen zurück und wird deshalb abgebrochen, auch wenn die Liste den Alarm
 * noch gar nicht kennt; was danach gilt, holt der Rückruf, auch nach einer Ablehnung: Dann steht der
 * Alarm wieder ungesehen da.
 */
function markAlarmGesehen({ qc, einsatzId }: QuittierOrt, id: number): () => void {
  const queryKey = einsatzKeys.alarme(einsatzId);
  const alt = qc?.getQueryData<OpenAlarms>(queryKey);
  const neu = alt && markAlarmeGesehen(alt, new Set([id]));
  if (!qc || (neu === alt && qc.isFetching({ queryKey }) === 0)) return () => {};
  void qc.cancelQueries({ queryKey });
  replaceDaten<OpenAlarms>(qc, queryKey, (daten) => markAlarmeGesehen(daten, new Set([id])));
  return () => void qc.invalidateQueries({ queryKey });
}

/** Kommt die Antwort erst, nachdem der Alarm wieder gerufen hat, gilt sie der alten Quittung. */
function bestaetigeQuittung(id: number): void {
  if (quittiert.has(id)) merkeServerQuittiert(id);
}

/**
 * {@link quittiereNachNutzer} für die Zentrale eines Einsatzes (LLH-1477): Verlauf, Alarmzone und
 * Eingangsband merken ohne Netz vor. `null` (Org-Zentrale) oder ohne Benutzer: nur online.
 */
export function useQuittiereNachNutzer(einsatzId: number | null): (id: number) => void {
  // Optional wie in `AnhangVorschau`: die Zentrale steht auch ohne Query-Provider (Tests).
  const qc = useContext(QueryClientContext);
  const benutzerId = useAuthOptional()?.benutzer?.id;
  const melde = useMeldeImArbeitsplatz();
  return useCallback(
    (id: number) => {
      // Die anderen Fenster des Arbeitsplatzes sofort, nicht erst über den Server (LLH-2728).
      if (!quittiert.has(id)) melde.gesehen(einsatzId, [id]);
      quittiereNachNutzer(
        id,
        einsatzId != null && benutzerId != null ? { benutzerId, einsatzId, qc } : undefined,
      );
    },
    [einsatzId, benutzerId, qc, melde],
  );
}

/**
 * Vorgemerkte Quittierungen dieses Benutzers (LLH-1477) gelten als quittiert, auch nach einem
 * Neuladen ohne Netz: das Nachreichen nach der Rückkehr zeigte sie sonst wieder, bevor der
 * Abgleich gesendet hat. Ist die Queue nicht lesbar, bleibt es beim Gedächtnis.
 */
async function merkeVorgemerkteQuittierungen(benutzerId: number | undefined): Promise<void> {
  if (benutzerId == null) return;
  const zeilen = await schreibaktionenLaden(benutzerId, undefined, aktuelleSpeicherKennung()).catch(
    () => [],
  );
  for (const { aktion } of zeilen) {
    if (aktion.art === 'benachrichtigung_quittiert')
      quittiert.add(aktion.daten.benachrichtigung_id);
  }
}

/** Der ausgeblendete Alarm hat wieder gerufen: er zählt als neu, mit Ton. */
function zeigeNachAusblenden(id: number): void {
  vergissAusgeblendet(id);
  gezeigt.delete(id);
}

type Bezug = Pick<BenachrichtigungEreignis, 'art' | 'einsatz_id'>;

/** Gehört die Benachrichtigung in diese Zentrale? Org-Arten überall, sonst nur im Einsatz. */
function passt(e: Bezug, einsatzId: number | null): boolean {
  return istOrgArt(e.art) || (einsatzId != null && e.einsatz_id === einsatzId);
}

/**
 * Ersatz, wenn der Text nicht zu holen war (Netz, Server): Name der Art und Sprung ins Modul. Ein
 * Alarm darf an einem langsamen Server nicht hängen bleiben.
 */
function ersatzAnzeige(e: BenachrichtigungEreignis): BenachrichtigungAnzeige {
  return {
    id: e.benachrichtigung_id,
    einsatz_id: e.einsatz_id,
    art: e.art,
    stufe: e.stufe,
    bezug_typ: e.bezug_typ,
    bezug_id: e.bezug_id,
    erstellt_at: '',
    titel: BENACHRICHTIGUNG_ARTEN[e.art]?.name ?? 'Benachrichtigung',
    pfad: ersatzPfad(e),
  };
}

/**
 * Die Detailzeile des Servers in der wirksamen Schreibweise (LLH-2434): der Server legt die Stellen
 * ihrer Zeiten bei, `serverText` schreibt sie neu.
 */
export function detailAmSchirm(
  a: Pick<BenachrichtigungAnzeige, 'detail' | 'detail_zeitstellen'>,
  konv: AnzeigeKonventionen,
): string | null | undefined {
  return a.detail == null ? a.detail : serverText(a.detail, a.detail_zeitstellen, konv);
}

/**
 * Der Eintrag einer Benachrichtigung in der Alarmzone. `inhalt` (`hinweisInhalt.ts`: Meldung
 * LLH-1052, Erinnerung LLH-1737, weitere Arten LLH-1909) ergänzt oder ersetzt Titel und
 * Detailzeile des Servers; was fehlt, bleibt beim Server.
 */
function eintragVon(
  a: BenachrichtigungAnzeige,
  opts: {
    uhrzeit: string | null;
    desktop: boolean;
    inhalt?: HinweisInhalt | null;
    konv: AnzeigeKonventionen;
  },
): AlarmToastEintrag {
  const schluessel = toastSchluessel({ ...a, benachrichtigung_id: a.id });
  const anfang = opts.inhalt?.anfang ?? null;
  const beschreibung =
    [anfang ?? detailAmSchirm(a, opts.konv), opts.uhrzeit].filter(Boolean).join(' · ') || undefined;
  return {
    schluessel,
    art: a.stufe === 'alarm' ? 'warning' : 'info',
    titel: titelMit(a.titel, opts.inhalt),
    beschreibung,
    beschreibungVoll: anfang ? (opts.inhalt?.wortlaut ?? undefined) : undefined,
    pfad: a.pfad,
    seit: a.erstellt_at,
    name: BENACHRICHTIGUNG_ARTEN[a.art]?.name ?? a.titel,
    stufe: a.stufe,
    benachrichtigungId: a.id,
    // `tag` `<einsatz>-<schlüssel>`: dieselbe Benachrichtigung ersetzt ihre OS-Meldung.
    desktop: opts.desktop ? { tag: `${a.einsatz_id}-${schluessel}` } : undefined,
  };
}

/**
 * Gehört die Benachrichtigung in den Eingangshinweis? Jeder Eingang des Einsatzes (Stufe
 * `hinweis`, LLH-1143 D7; bis dahin nur die Art `meldung`, LLH-1062). Org-Arten betreffen keinen
 * offenen Einsatz und stehen in der Alarmzone.
 */
function istEingang<T extends Pick<BenachrichtigungEreignis, 'art' | 'stufe' | 'einsatz_id'>>(
  e: T,
): e is T & { einsatz_id: number } {
  return e.stufe === 'hinweis' && !istOrgArt(e.art) && e.einsatz_id != null;
}

/**
 * Der Eintrag im Eingangshinweis: bei einer Meldung Absender und Wortlaut aus der Meldung, sonst
 * Titel und Detailzeile des Servers mit dem Inhalt (`hinweisInhalt.ts`).
 */
function eingangVon(
  a: BenachrichtigungAnzeige & { einsatz_id: number },
  opts: { uhrzeit: string | null; inhalt: HinweisInhalt | null; konv: AnzeigeKonventionen },
): EingangEintrag {
  const inhalt = opts.inhalt;
  const meldung = a.art === 'meldung';
  const detail = detailAmSchirm(a, opts.konv);
  return {
    benachrichtigungId: a.id,
    erstelltAt: a.erstellt_at,
    einsatzId: a.einsatz_id,
    art: a.art,
    bezug: a.bezug_typ,
    bezugId: a.bezug_id,
    ziel: zielVon(a),
    sammelZiel: sammelZielVon(a),
    titel: titelMit(a.titel, inhalt),
    zeile: meldung ? (inhalt?.absender ?? detail ?? a.titel) : titelMit(a.titel, inhalt),
    anfang: inhalt?.anfang ?? (meldung ? undefined : (detail ?? undefined)),
    wortlaut: inhalt?.wortlaut ?? undefined,
    uhrzeit: opts.uhrzeit ?? undefined,
    pfad: a.pfad,
    // Ohne gelesenen Status kein „Sichten“: lieber ein Knopf zu wenig als einer ins Leere.
    neu: inhalt?.status === 'neu',
  };
}

/** Ein Eintrag, wie er zuletzt gezeichnet wurde; `mitUhrzeit`: nachgereicht, also mit Anlagezeit. */
type Gezeichnet = {
  a: BenachrichtigungAnzeige;
  inhalt: HinweisInhalt | null;
  mitUhrzeit: boolean;
};

/** Rolle „kurz“ (LLH-1061): nachgereicht kann auch eine von gestern sein. */
function uhrzeitVon({ a, mitUhrzeit }: Gezeichnet, konv: AnzeigeKonventionen): string | null {
  return (mitUhrzeit && zeitKurz(a.erstellt_at, konv)) || null;
}

/**
 * Benachrichtigungen in einer Zentrale (design.md D5). Hört auf das Live-Ereignis (über
 * `live/benachrichtigungListener.ts`), holt den Text (`GET /api/notifications/{id}`), zeigt
 * den Eintrag in der Alarmzone (LLH-1735) und spielt den Ton der Stufe; das Quittier-Ereignis nimmt ihn
 * weg. Eine fremde oder aufgeräumte Benachrichtigung (4xx) bleibt still. Ein quittierter Alarm, den
 * der Server wieder offen meldet, ruft wieder (LLH-2662, `crates/lifeline-einsatz/src/uebernahme/ablauf.rs`), live wie beim
 * Nachreichen; ebenso ein mit ✕ ausgeblendeter, der danach noch einmal gerufen hat. Ist er für alle
 * erledigt (`erledigt_at`), ruft er nicht mehr.
 *
 * Nachreichen beim Mount (Öffnen eines Einsatzes, Org-Layout) und auf Bitte des Stroms (`lagged`,
 * Neuaufbau): die offene Liste, älteste zuerst, damit die jüngste einzeln stehen bleibt; mit
 * Uhrzeit, und für alles zusammen höchstens EIN dezenter Ton. Eine OS-Meldung nur für Alarme.
 *
 * Die Texte warten nicht auf die Einstellungen des Einsatzes: Ein Alarm steht sofort. Kommen Zone
 * und Schreibweise später oder ändern sie sich, zeichnen die stehenden Einträge still nach (LLH-2766).
 *
 * `einsatzId` `null` ist die Org-Zentrale: nur Org-Arten.
 *
 * Eingänge des Einsatzes (Stufe `hinweis`) gehen ins Eingangsband (`eingang`, LLH-1062,
 * LLH-1143 D7), nicht in die Alarmzone; ihr Ton ist gedrosselt. Die Zone trägt Alarme und
 * Org-Arten. Ohne `eingang` (Org-Zentrale) gibt es keine Einsatz-Eingänge. Die Stufe `still`
 * steht nur im Verlauf.
 */
export function useBenachrichtigungen(
  einsatzId: number | null,
  toasts: AlarmToasts,
  eingang?: Eingangshinweis,
): void {
  // Über eine Ref: laden Zone oder Darstellung nach, soll das nicht noch einmal nachreichen.
  const { konventionen } = useAnzeigeKonventionen();
  const konvRef = useRef(konventionen);
  konvRef.current = konventionen;
  const gezeichnetRef = useRef(new Map<number, Gezeichnet>());
  const benutzerIdRef = useRef<number | undefined>(undefined);
  benutzerIdRef.current = useAuthOptional()?.benutzer?.id;
  // Für Inhalte aus dem Cache (LLH-1737, LLH-1909); optional wie in den Tests.
  const qcRef = useRef<QueryClient | undefined>(undefined);
  qcRef.current = useContext(QueryClientContext);
  // Gesehen und Gelesen in einem anderen Fenster desselben Arbeitsplatzes (LLH-2728).
  useQuittungenImArbeitsplatz(einsatzId, toasts, eingang);

  /** Zeichnet einen stehenden Eintrag neu, ohne Ton und ohne OS-Meldung; steht er nicht mehr, nichts. */
  const zeichneNach = useCallback(
    (stand: Gezeichnet) => {
      const { a, inhalt } = stand;
      if (!toasts.zeigt(a.id) && !eingang?.zeigt(a.id)) {
        gezeichnetRef.current.delete(a.id);
        return;
      }
      gezeichnetRef.current.set(a.id, stand);
      const konv = konvRef.current;
      const uhrzeit = uhrzeitVon(stand, konv);
      if (eingang && istEingang(a)) eingang.aktualisiere(eingangVon(a, { uhrzeit, inhalt, konv }));
      else toasts.aktualisiere(eintragVon(a, { uhrzeit, desktop: false, inhalt, konv }));
    },
    [toasts, eingang],
  );

  useEffect(() => {
    for (const stand of [...gezeichnetRef.current.values()]) zeichneNach(stand);
  }, [konventionen, zeichneNach]);

  useEffect(() => {
    let aktiv = true;
    const gezeichnet = gezeichnetRef.current;

    // Ausgeblendet (LLH-1736): kommt in diesem Tab nicht wieder, bis sie quittiert ist oder ruft.
    const frei = (id: number) =>
      !istAusgeblendet(id) && !inArbeit.has(id) && !toasts.zeigt(id) && !eingang?.zeigt(id);
    const unbekannt = (id: number) => !quittiert.has(id) && frei(id);

    // Kam der Inhalt nicht in der Frist, steht der Eintrag mit dem Text des Servers. Bringt der
    // Abruf, der noch läuft, ihn später, zeichnet er nach (LLH-2686); ein neuer Abruf entsteht nicht.
    const nachzeichnen = (a: BenachrichtigungAnzeige, mitUhrzeit: boolean) => {
      void spaeterInhalt(a.id).then((inhalt) => {
        if (inhalt && aktiv) zeichneNach({ a, inhalt, mitUhrzeit });
      });
    };

    const beiEreignis = async (ev: Event) => {
      const e = (ev as CustomEvent<BenachrichtigungEreignis>).detail;
      if (!e) return;
      // Die Push-Meldung (LLH-1223) steht unabhängig davon, welche Zentrale sie zeigen würde.
      if (e.quittiert) void schliessePushMeldungen(e.benachrichtigung_id);
      if (!passt(e, einsatzId)) return;
      // Stufe still (LLH-1143, design.md D2): steht nur im Verlauf, kein Eintrag, kein Ton.
      if (e.stufe === 'still') return;
      const id = e.benachrichtigung_id;
      if (e.quittiert) {
        merkeServerQuittiert(id);
        vergissAusgeblendet(id);
        toasts.entferneBenachrichtigung(id);
        eingang?.entferneBenachrichtigung(id);
        // „Alle gelesen“ (LLH-1143 D4): ein Ereignis für alle Eingänge bis dahin, nie für Alarme.
        if (e.gelesen_bis != null) eingang?.entferneBis(e.gelesen_bis);
        return;
      }
      // Ruft vielleicht wieder; ein nachgespieltes altes Ereignis sieht genauso aus. Der Text vom
      // Server entscheidet es, und eine Quittung bis dahin merkt sich das Gedächtnis neu.
      const warAusgeblendet = e.stufe === 'alarm' && ruftNachAusblenden(id, e.gerufen_at);
      merkeRuf(id, e.gerufen_at);
      if (warAusgeblendet) zeigeNachAusblenden(id);
      const wieder = e.stufe === 'alarm' && kannWiederRufen(id) && frei(id);
      if (wieder) vergissQuittiert(id);
      if (!unbekannt(id)) return;
      inArbeit.add(id);
      // Text und Inhalt (`hinweisInhalt.ts`) kommen parallel, der Inhalt mit eigener Frist; er
      // wirft nie. Quittung und Erwähnung brauchen den Sprungpfad aus dem Text.
      const anzeigeZusage = ladeBenachrichtigung(id);
      const inhaltZusage = ladeHinweisInhalt(e, {
        id,
        pfad: anzeigeZusage.then(
          (a) => a.pfad,
          () => null,
        ),
        qc: qcRef.current,
      });
      let anzeige: BenachrichtigungAnzeige;
      let inhalt: HinweisInhalt | null;
      try {
        try {
          anzeige = await anzeigeZusage;
        } catch (fehler) {
          if (fehler instanceof ApiError && fehler.status < 500) return;
          anzeige = ersatzAnzeige(e);
        }
        inhalt = await inhaltZusage;
      } finally {
        inArbeit.delete(id);
      }
      merkeRuf(id, anzeige.gerufen_at);
      // Erledigt, während das Ereignis unterwegs war: es bleibt, wie es vorher war.
      if (wieder && (anzeige.quittiert_at || anzeige.erledigt_at)) merkeServerQuittiert(id);
      if (warAusgeblendet && anzeige.erledigt_at) {
        blendeAus(id);
        return;
      }
      if (!aktiv || quittiert.has(id) || anzeige.quittiert_at) return;
      if (eingang && istEingang(anzeige)) {
        if (
          eingang.melde(eingangVon(anzeige, { uhrzeit: null, inhalt, konv: konvRef.current }), {
            ton: true,
            desktop: true,
          }) === 'neu'
        ) {
          gezeigt.add(id);
          gezeichnet.set(id, { a: anzeige, inhalt, mitUhrzeit: false });
          if (!inhalt) nachzeichnen(anzeige, false);
        }
        return;
      }
      const ergebnis = toasts.melde(
        eintragVon(anzeige, { uhrzeit: null, desktop: true, inhalt, konv: konvRef.current }),
      );
      if (ergebnis === 'inaktiv') return;
      gezeigt.add(id);
      if (ergebnis === 'neu') {
        gezeichnet.set(id, { a: anzeige, inhalt, mitUhrzeit: false });
        if (!inhalt) nachzeichnen(anzeige, false);
      }
      // Je Ruf einmal im Arbeitsplatz (LLH-2728): ein wieder gerufener Alarm klingt wieder.
      if (ergebnis === 'neu')
        spieleAlarmTon(
          e.stufe === 'alarm' ? 'alarm' : 'dezent',
          `b-${id}-${anzeige.gerufen_at ?? e.gerufen_at ?? ''}`,
        );
    };

    // Ein Abruf zur Zeit; eine Bitte währenddessen holt danach noch einmal.
    let laeuft = false;
    let nochmal = false;
    const nachreichen = async () => {
      if (laeuft) {
        nochmal = true;
        return;
      }
      laeuft = true;
      try {
        do {
          nochmal = false;
          let liste: BenachrichtigungAnzeige[];
          // Nur was schon vor dem Abruf quittiert war und trotzdem offen kommt, ruft wieder.
          const kannWieder = new Set([...quittiert].filter(kannWiederRufen));
          try {
            liste = await ladeOffeneBenachrichtigungen();
          } catch {
            return;
          }
          await merkeVorgemerkteQuittierungen(benutzerIdRef.current);
          if (!aktiv) return;
          for (const a of liste) {
            if (a.stufe === 'alarm' && !a.quittiert_at && !a.erledigt_at) {
              if (kannWieder.has(a.id)) vergissQuittiert(a.id);
              if (ruftNachAusblenden(a.id, a.gerufen_at)) zeigeNachAusblenden(a.id);
            }
            merkeRuf(a.id, a.gerufen_at);
          }
          // Der Server liefert jüngste zuerst.
          const offen = [...liste]
            .reverse()
            .filter((a) => !a.quittiert_at && passt(a, einsatzId) && unbekannt(a.id));
          // Steht einer schon ohne Inhalt (Frist abgelaufen, Netz weg), holt das Nachreichen ihn
          // jetzt, nach der Rückkehr des Stroms (LLH-2686). Nur was noch nie eine Antwort bekam.
          for (const a of liste) {
            if (a.quittiert_at || !passt(a, einsatzId) || unbekannt(a.id)) continue;
            if (gemerkterInhalt(a.id) !== undefined) continue;
            void holeHinweisInhalt(a, { id: a.id, pfad: a.pfad, qc: qcRef.current });
            nachzeichnen(a, true);
          }
          // Die Inhalte zusammen holen, je mit Frist: ein Abruf je offenem Hinweis. Listen
          // (Erinnerungen, Nachforderungen, Zonen) teilen sich über den Cache einen Abruf.
          const inhalte = await Promise.all(
            offen.map((a) => ladeHinweisInhalt(a, { id: a.id, pfad: a.pfad, qc: qcRef.current })),
          );
          if (!aktiv) return;
          const ton: number[] = [];
          const eingangNeu: number[] = [];
          for (const [i, a] of offen.entries()) {
            // Während der Inhalte kann sie live gekommen oder quittiert worden sein.
            if (!unbekannt(a.id)) continue;
            const wiederholt = gezeigt.has(a.id);
            const stand: Gezeichnet = { a, inhalt: inhalte[i], mitUhrzeit: true };
            const uhrzeit = uhrzeitVon(stand, konvRef.current);
            if (eingang && istEingang(a)) {
              const e = eingangVon(a, {
                uhrzeit,
                inhalt: inhalte[i],
                konv: konvRef.current,
              });
              if (eingang.melde(e, { ton: false, desktop: false }) !== 'neu') continue;
              if (!wiederholt) eingangNeu.push(a.id);
              gezeigt.add(a.id);
              gezeichnet.set(a.id, stand);
              if (!inhalte[i]) nachzeichnen(a, true);
              continue;
            }
            const ergebnis = toasts.melde(
              eintragVon(a, {
                uhrzeit,
                desktop: !wiederholt && a.stufe === 'alarm',
                inhalt: inhalte[i],
                konv: konvRef.current,
              }),
            );
            if (ergebnis === 'inaktiv') return;
            gezeigt.add(a.id);
            if (ergebnis !== 'neu') continue;
            gezeichnet.set(a.id, stand);
            if (!inhalte[i]) nachzeichnen(a, true);
            if (!wiederholt) ton.push(a.id);
          }
          // Für alles zusammen höchstens EIN dezenter Ton; der Eingang zählt ihn in seine Drossel.
          // Schlüssel aus den Kennungen: Fenster, die zugleich nachreichen (Einsatz folgt,
          // Neuaufbau), tönen einmal im Arbeitsplatz (LLH-2728).
          if (ton.length > 0) {
            spieleAlarmTon('dezent', `n-${ton.join('.')}`);
            merkeEingangTon();
          } else if (eingangNeu.length > 0) {
            eingangTon(`n-${eingangNeu.join('.')}`);
          }
        } while (nochmal && aktiv);
      } finally {
        laeuft = false;
      }
    };

    const beiNachreichen = () => void nachreichen();
    window.addEventListener(BENACHRICHTIGUNG_WINDOW_EVENT, beiEreignis);
    window.addEventListener(NACHREICHEN_WINDOW_EVENT, beiNachreichen);
    void nachreichen();
    return () => {
      aktiv = false;
      window.removeEventListener(BENACHRICHTIGUNG_WINDOW_EVENT, beiEreignis);
      window.removeEventListener(NACHREICHEN_WINDOW_EVENT, beiNachreichen);
    };
  }, [einsatzId, toasts, eingang, zeichneNach]);
}
