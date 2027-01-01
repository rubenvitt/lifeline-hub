import { hashKey, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import {
  EINSATZ_KEYS,
  EINSATZ_STREAM_EVENTS,
  EINSATZ_STREAM_ZIELE,
  einsatzKeys,
  type EinsatzStreamEvent,
  type LiveAbgleich,
} from '../api/queryKeys';
import { benachrichtigungListener, meldeNachreichen } from './benachrichtigungListener';
import { leerePraesenz, praesenzListener } from './praesenz';
import { meldeEinsatzStrom } from './einsatzStromStore';
import { starteErholung } from './erholung';
import {
  acquireEinsatzSammler,
  erzeugeLiveSammler,
  ZAEHLER_SAMMELFENSTER_MS,
} from './liveInvalidierung';
import { oeffneLiveVerbindung } from './liveVerbindung';
import { erzeugeZeilenSammler } from './zeilenAbgleich';
import { invalidiereOrgLiveKeys, merkeOrgStand, orgListener } from './orgListener';

/**
 * EINE SSE-Verbindung für den gesamten Einsatz-Live-Feed.
 *
 * Der Backend-`LiveHub` multiplext alle Event-Typen auf einen Kanal pro Einsatz; clientseitig
 * wird nach Event-Name auf die Query-Keys verteilt.
 *
 * Warum EINE Verbindung: je Domäne eine `EventSource` sprengt das HTTP/1.1-Limit von 6
 * Verbindungen je Origin, danach hängt JEDER weitere Request (z. B. ein POST) endlos. Das Limit
 * gilt pro Origin über alle Tabs; dagegen hilft `--tls` (HTTP/2, `docs/betrieb-tls.md`),
 * tab-übergreifendes Teilen ist offen (LFH-264).
 *
 * Listener, Invalidierung und lagged-Vollabgleich werden aus `EINSATZ_STREAM_EVENTS`
 * (`api/queryKeys.ts`) abgeleitet; ein neues Live-Modul ist ein Map-Eintrag. Explizit hier
 * stehen nur `sofortmeldung`, die Quittierfrist eines Auftrags (`erinnerung`), die
 * Benachrichtigungen (an die Zentrale, `benachrichtigungListener.ts`) und `lagged`. Ton und
 * Toast entstehen nur in der Zentrale (design.md D5), nie hier.
 * Invalidiert wird gebündelt über den Sammler des Einsatzes (LFH-922, `liveInvalidierung.ts`),
 * die Modulzähler über einen zweiten mit längerem Fenster (LFH-935).
 * Trägt die Payload eine Objekt-Kennung, ordnet `EINSATZ_STREAM_ZIELE` gezielt zu (nur Detail,
 * nur Anhangliste, eine Zeile über `zeilenAbgleich.ts`, LFH-931); fehlt sie, gelten die Prefixe.
 *
 * Der Strom trägt auch die Org-Ereignisse `einsatzliste` und `stammdaten` (LFH-734): im Einsatz
 * bleibt es bei dieser einen Verbindung, der Org-Strom `/api/live` ruht so lange
 * (`einsatzStromStore.ts`). `lagged` und jeder Wiederaufbau frischen auch die Org-Keys auf.
 * Verbindungsbau, Backoff und Status: `liveVerbindung.ts`.
 */
export function useEinsatzLiveStream(einsatzId: number): void {
  const qc = useQueryClient();
  useEffect(() => {
    const sammler = acquireEinsatzSammler(qc);
    // Die Modulzähler bekommen ein eigenes, längeres Fenster (LFH-935): ein Burst kostet je Tab
    // einen Zählerabruf, die Listen bleiben beim kurzen Fenster.
    const zaehlerSammler = erzeugeLiveSammler(qc, ZAEHLER_SAMMELFENSTER_MS);
    const vormerken = (key: readonly unknown[]) =>
      (key[0] === EINSATZ_KEYS.modulZaehler ? zaehlerSammler : sammler).vormerken(key);
    const zeilen = erzeugeZeilenSammler(qc, sammler, einsatzId);
    const inval = (key: string) => vormerken([key, einsatzId]);
    const invalAlle = (keys: readonly string[]) => keys.forEach(inval);

    // Gezielt, wenn die Payload es erlaubt (LFH-931); sonst die Prefixe des Ereignisses.
    const abgleichen = (event: EinsatzStreamEvent, ev: MessageEvent) => {
      const zuordnung = EINSATZ_STREAM_ZIELE[event];
      let ziele: readonly LiveAbgleich[] | null = null;
      if (zuordnung) {
        try {
          const payload: unknown = JSON.parse(ev.data);
          if (payload !== null && typeof payload === 'object') {
            ziele = zuordnung(payload as Record<string, unknown>, einsatzId);
          }
        } catch {
          /* unlesbare Payload → Prefixe */
        }
      }
      if (ziele === null) return invalAlle(EINSATZ_STREAM_EVENTS[event]);
      for (const z of ziele) {
        if (z.art === 'key') vormerken(z.key);
        else zeilen.vormerken(z.ziel, z.id);
      }
    };
    const listeners: [string, EventListener][] = (
      Object.keys(EINSATZ_STREAM_EVENTS) as EinsatzStreamEvent[]
    ).map((event) => [event, ((ev: MessageEvent) => abgleichen(event, ev)) as EventListener]);

    // lagged (Reconnect/Overflow) → alle Registry-Keys refetchen. Bewusst OHNE Ton, sonst
    // Fehlalarm ohne neue Sofortmeldung.
    const alleKeys = [...new Set(Object.values(EINSATZ_STREAM_EVENTS).flat())];
    // Verlorene Benachrichtigungen holt die Zentrale über die offene Liste nach (design.md D5).
    const vollabgleich = () => {
      invalAlle(alleKeys);
      invalidiereOrgLiveKeys(sammler);
      meldeNachreichen();
    };
    listeners.push(['lagged', vollabgleich]);
    // Org-Ereignisse auf derselben Verbindung (LFH-734).
    listeners.push(...orgListener(sammler));
    // Benachrichtigungen (Einsatz- und Org-Arten) gehen an die Zentrale im Layout.
    listeners.push(...benachrichtigungListener());
    // Präsenz an Einzelangaben (LLH-1946): eigener Store, kein Cache.
    listeners.push(...praesenzListener(einsatzId));

    // Sofortmeldung: frischt nur die Meldungslisten auf, auch nach einer Eskalation (Merker
    // `eskaliert`). Ton und Toast kommen seit LLH-1209 als Benachrichtigung über die Zentrale
    // (design.md D5); deshalb spielt hier und auf gekoppelten Geräten kein Ton. NICHT im
    // lagged-Fan-out.
    // Dazu die Verdichtung des Lagemonitors (LLH-1743, D7): sein Strom trägt nur dieses Signal
    // ohne Inhalt, die Alarmzeile steht so ab Eingang da, nicht erst nach dem Abruftakt. Der
    // Modulzähler steckt in den `meldung`-Keys (Zählerfenster 1 s).
    const onSofort = () => {
      invalAlle(EINSATZ_STREAM_EVENTS.meldung);
      inval(EINSATZ_KEYS.lagemonitor);
    };
    listeners.push(['sofortmeldung', onSofort as EventListener]);

    // Läuft die Quittier- oder Erledigungsfrist eines Auftrags ab, ist er überfällig: die
    // Auftragsliste frischt mit auf. Nur der Scheduler setzt `erinnerung_id`; die CRUD-Route sendet dasselbe Ereignis ohne.
    // Erinnerung und Ablösung alarmieren seit LLH-1209 als Benachrichtigung.
    const onErinnerung = (ev: MessageEvent) => {
      let detail: { erinnerung_id?: number; bezug_typ?: string | null } = {};
      try {
        detail = JSON.parse(ev.data);
      } catch {
        /* Payload optional */
      }
      const isFrist = detail.bezug_typ === 'auftrag' || detail.bezug_typ === 'auftrag_erledigung';
      if (detail.erinnerung_id != null && isFrist) {
        inval(EINSATZ_KEYS.auftraege);
      }
    };
    listeners.push(['erinnerung', onErinnerung as EventListener]);

    // Endzustand (LFH-732, LFH-910): bei gültiger Sitzung fragt eine zweite Probe den Einsatz
    // selbst ab. Die Detailroute steht hinter demselben Lese-Gate wie `/live`
    // (`EinsatzLesezugriff`), ihr Status ist also der des Feeds. Ein 404 (hart gelöscht, etwa beim
    // Entfernen der Demo-Daten, oder vom Aufbewahrungs-Purge) und ein 403 (Mitgliedschaft
    // entzogen, Lesefrist abgelaufen) sind kein Netzproblem: dann kein Reconnect mehr. Beide
    // behandelt auch der Query-Cache am Einsatzkopf gleich (`api/queryClient.ts`,
    // `raeumeNachRechteentzug`).
    const einsatzUnerreichbar = async (): Promise<boolean> => {
      try {
        const res = await fetch(`/api/incidents/${einsatzId}`, {
          credentials: 'same-origin',
          signal: AbortSignal.timeout(15_000),
        });
        return res.status === 404 || res.status === 403;
      } catch {
        // Netzfehler → kein Beleg für einen Endzustand, weiter per Backoff.
        return false;
      }
    };

    // Ein 403 kann sich umkehren (Zugriff wieder gewährt). Dann lädt der Einsatzkopf wieder,
    // etwa über „Wiederholen" in der Sackgasse, und der Rahmen zeigt den Einsatz — ohne
    // Neustart stünde er still ohne Live-Feed da, und die Betriebszeile sagte es nicht (`idle`).
    // Erst ein ABGERUFENER Kopf belegt den Zugriff, ein von Hand gesetzter (`manual`) nicht.
    const kopfHash = hashKey(einsatzKeys.einsatz(einsatzId));
    let schliessen: () => void = () => {};
    let wartenBeenden: (() => void) | null = null;
    const aufWiedergewaehrenWarten = () => {
      wartenBeenden = qc.getQueryCache().subscribe((ereignis) => {
        if (
          ereignis.type !== 'updated' ||
          ereignis.action.type !== 'success' ||
          ereignis.action.manual === true ||
          ereignis.query.queryHash !== kopfHash
        ) {
          return;
        }
        wartenBeenden?.();
        wartenBeenden = null;
        // Zwischen Endzustand und Neustart sind Ereignisse verloren: der Erst-Open dieser
        // Verbindung gleicht deshalb ab wie ein Wiederaufbau.
        verbinde(vollabgleich);
      });
    };

    // Reconnect-Resync (LFH-922, design.md D3): eine neue Verbindung hat keine `Last-Event-ID`
    // und gleicht ab wie `lagged`. Verbindet der Browser dieselbe Quelle neu, nachdem sie ihre
    // Position (`position`, D4) erhalten hat, liefert der Server das Verpasste per
    // `Last-Event-ID` nach oder meldet `lagged`; dann laden nur die Org-Keys nach, die keinen
    // Nachlieferweg haben. Der Erst-Open ohne Fehlversuch lädt nur die Org-Keys nach (die
    // Einsatz-Abfragen laden beim Mount ohnehin): ein Org-Ereignis kann beim Wechsel aus dem
    // Org-Strom zwischen beiden Verbindungen verloren gehen (LFH-734). Und nur die mit einem Stand
    // von vor dem Verbindungsaufbau, damit ein Kaltaufruf nichts doppelt lädt (LLH-1839).
    const orgAbgleich = () => invalidiereOrgLiveKeys(sammler);
    // Präsenz (LLH-1946, ADR-0074): jedes Öffnen leert den Stand, bevor die Frames der neuen
    // Verbindung kommen; ein nicht leerer Stand folgt vom Server. So bleibt nach einem Abriss kein
    // Hinweis aus der alten Verbindung stehen.
    const mitPraesenz =
      <A extends unknown[]>(f: (...a: A) => void) =>
      (...a: A) => {
        leerePraesenz(einsatzId);
        f(...a);
      };
    // Erholung: Was am Verbindungsfehler steht, trifft kein Ereignis. Jedes Öffnen und jedes
    // Lebenszeichen des Stroms lädt es nach, höchstens einmal je Rückkehr (`erholung.ts`). Beim
    // Öffnen nach dem Abgleich: Was der schon lädt, lädt die Erholung nicht noch einmal.
    const erholung = starteErholung(qc, einsatzId);
    const beiOpen = <A extends unknown[]>(f: (...a: A) => void) =>
      mitPraesenz((...a: A) => {
        f(...a);
        erholung.geoeffnet();
      });
    const verbinde = (beimErstenOpen: (nachFehlversuch: boolean) => void) => {
      schliessen = oeffneLiveVerbindung({
        url: `/api/incidents/${einsatzId}/live`,
        listeners,
        beiWiederaufbau: beiOpen(vollabgleich),
        beiNachlieferung: beiOpen(orgAbgleich),
        positionsEreignis: 'position',
        beimErstenOpen: beiOpen(beimErstenOpen),
        beiLebenszeichen: erholung.belegt,
        istEndzustand: einsatzUnerreichbar,
        beiEndzustand: () => {
          aufWiedergewaehrenWarten();
          // Den Weg in die Sackgasse öffnet der neu geholte Einsatzkopf, dessen 403/404
          // `EinsatzLayout` dorthin führt. Kein Live-Ereignis, deshalb ohne Sammler.
          void qc.invalidateQueries({ queryKey: einsatzKeys.einsatz(einsatzId) });
        },
      });
    };
    const erstAbgleich = merkeOrgStand(qc);
    // Scheiterte vorher ein Versuch (Kaltstart ohne Server), scheiterten die Abrufe der Seite
    // meist mit: Unter dem vorgehaltenen Stand lädt sie sonst niemand nach. Deshalb der volle
    // Abgleich, dazu Freigaben und Einstellungen, die kein Ereignis trägt (`NICHT_LIVE_KEYS`).
    const nachholen = () => {
      vollabgleich();
      inval(EINSATZ_KEYS.modulFreigaben);
      inval(EINSATZ_KEYS.einstellungen);
    };
    verbinde((nachFehlversuch) => (nachFehlversuch ? nachholen() : erstAbgleich(sammler)));
    const abmelden = meldeEinsatzStrom();
    return () => {
      wartenBeenden?.();
      schliessen();
      erholung.raeumen();
      zeilen.raeumen();
      sammler.raeumen();
      zaehlerSammler.raeumen();
      abmelden();
      leerePraesenz(einsatzId);
    };
  }, [einsatzId, qc]);
}
