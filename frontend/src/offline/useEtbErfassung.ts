import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, fehlerText, queueSendOptionen } from '../api/client';
import { isAntragAngenommen, type AntragAngenommen } from '../api/antragEreignis';
import { erfasseEtb, type NeuerEintrag } from '../api/etb';
import type { EtbEintragAnzeige } from '../api/types';
import { einsatzKeys } from '../api/queryKeys';
import { meldeSitzungAbgelaufen } from '../auth/sitzungsEvent';
import { aktuelleSpeicherKennung } from '../auth/identitaet';
import { huelleHaptics } from '../huelle/faehigkeiten';
import {
  OFFLINE_QUEUE_EVENT,
  abgelehntEntfernen,
  abgelehntLaden,
  queueAblehnen,
  queueEinreihen,
  queueEntfernen,
  queueLaden,
  type AbgelehnterEintrag,
  type AusstehenderEintrag,
} from './queue';
import { neueClientId } from './clientId';
import { istOfflineTransient } from './fehler';

/**
 * Stabile leere Listen: die Zeitachse leitet ihre Chronologie gemerkt ab (LFH-947), ein neues
 * `[]` je Render ließe das Memo leerlaufen.
 */
const KEINE_AUSSTEHENDEN: AusstehenderEintrag[] = [];
const KEINE_ABGELEHNTEN: AbgelehnterEintrag[] = [];

/**
 * Entscheidet, ob ein Fehler den Eintrag in der Queue belässt (transient → Retry) oder als
 * fachliche Ablehnung gilt. Das ETB ist beweissicherndes Tagebuch — im Zweifel behalten:
 *  - `TypeError` = Netzwerkfehler (offline).
 *  - `ApiError` 401, 408, 429 oder ≥500 → transient.
 *  - 400/403/404/409/422 → fachliche Ablehnung → dequeuen.
 *  - alles andere (Programmier-/Parse-Fehler) → NICHT behalten.
 */
/** Exponentieller Backoff (ms) für den automatischen Retry transient gebliebener Einträge.
 *  Nach der letzten Stufe bleibt es beim Cap. */
const BACKOFF_MS = [1000, 5000, 15000, 30000];

export function useEtbErfassung(einsatzId: number, benutzerId?: number) {
  const qc = useQueryClient();
  const scopeKey = `${benutzerId ?? 'anonym'}:${einsatzId}`;
  const [ausstehendStand, setAusstehendStand] = useState<{
    scope: string;
    werte: AusstehenderEintrag[];
  }>({ scope: scopeKey, werte: [] });
  const [abgelehntStand, setAbgelehntStand] = useState<{
    scope: string;
    werte: AbgelehnterEintrag[];
  }>({ scope: scopeKey, werte: [] });
  /*
   * Die client_ids, die DIESES Gerät vergab (LLH-1833): selbst vergeben beim Erfassen, aus der
   * gerätweiten Warteschlange gelesen oder von hier aus ihr gesendet. Was ein anderer Tab
   * schreibt und selbst sendet, ohne dass dieser Tab es in der Warteschlange sah, zählt als fremd
   * und steht hinter dem Banner — es fehlte hier vorher auch nicht als vorgemerkte Zeile. Die Zeitachse lässt
   * hochgerollt nur diese Einträge sofort durch; derselbe Benutzer auf einem anderen Gerät
   * schreibt fremd. Die Menge wächst nur: ein gesendeter Eintrag verlässt die Warteschlange, bleibt
   * aber der eigene. Kennungen sind zufällig, ein Wechsel von Einsatz oder Person stört nicht.
   */
  const [eigeneClientIds, setEigeneClientIds] = useState<ReadonlySet<string>>(() => new Set());
  const rememberClientIds = useCallback((ids: readonly (string | null | undefined)[]) => {
    setEigeneClientIds((vorher) => {
      const neu = ids.filter((id): id is string => id != null && !vorher.has(id));
      return neu.length === 0 ? vorher : new Set([...vorher, ...neu]);
    });
  }, []);
  const aktiverScope = useRef({ key: scopeKey, generation: 0 });
  if (aktiverScope.current.key !== scopeKey) {
    aktiverScope.current = {
      key: scopeKey,
      generation: aktiverScope.current.generation + 1,
    };
  }
  const montiert = useRef(true);
  const flushtGerade = useRef(false);
  const backoffTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const backoffStufe = useRef(0);
  // Ref auf die aktuelle flush-Funktion, damit der Backoff-Timer sie ohne Zyklus
  // flush → Backoff → flush im useCallback aufrufen kann.
  const flushRef = useRef<() => Promise<void>>(async () => {});

  const ladeAusstehend = useCallback(async () => {
    const generation = aktiverScope.current.generation;
    if (aktiverScope.current.key !== scopeKey) return;
    if (benutzerId == null) {
      setAusstehendStand({ scope: scopeKey, werte: [] });
      return;
    }
    const geladen = await queueLaden(benutzerId, einsatzId, aktuelleSpeicherKennung());
    if (
      montiert.current &&
      aktiverScope.current.key === scopeKey &&
      aktiverScope.current.generation === generation
    ) {
      rememberClientIds(geladen.map((a) => a.eintrag.client_id));
      setAusstehendStand({ scope: scopeKey, werte: geladen });
    }
  }, [benutzerId, einsatzId, scopeKey, rememberClientIds]);

  const ladeAbgelehnt = useCallback(async () => {
    const generation = aktiverScope.current.generation;
    if (aktiverScope.current.key !== scopeKey) return;
    if (benutzerId == null) {
      setAbgelehntStand({ scope: scopeKey, werte: [] });
      return;
    }
    const geladen = await abgelehntLaden(benutzerId, einsatzId, aktuelleSpeicherKennung());
    if (
      montiert.current &&
      aktiverScope.current.key === scopeKey &&
      aktiverScope.current.generation === generation
    )
      setAbgelehntStand({ scope: scopeKey, werte: geladen });
  }, [benutzerId, einsatzId, scopeKey]);

  useEffect(() => {
    void ladeAusstehend();
    void ladeAbgelehnt();
  }, [ladeAusstehend, ladeAbgelehnt]);

  useEffect(() => {
    const neuLaden = () => {
      void ladeAusstehend();
      void ladeAbgelehnt();
    };
    window.addEventListener(OFFLINE_QUEUE_EVENT, neuLaden);
    return () => window.removeEventListener(OFFLINE_QUEUE_EVENT, neuLaden);
  }, [ladeAusstehend, ladeAbgelehnt]);

  const flush = useCallback(async () => {
    if (benutzerId == null || !navigator.onLine || aktiverScope.current.key !== scopeKey) return;
    const generation = aktiverScope.current.generation;
    const durchlauf = async () => {
      const darfFortsetzen = () =>
        montiert.current &&
        aktiverScope.current.key === scopeKey &&
        aktiverScope.current.generation === generation;
      if (!darfFortsetzen()) return;
      // Erst innerhalb des Locks lesen: ein wartender Tab darf nicht mit einem
      // veralteten Snapshot weiterarbeiten.
      const liste = await queueLaden(benutzerId, einsatzId, aktuelleSpeicherKennung());
      // Vor dem Senden: die Live-Meldung kann vor `ladeAusstehend` eintreffen (Review LLH-1833).
      rememberClientIds(liste.map((a) => a.eintrag.client_id));
      let transientOffen = false;
      for (const a of liste) {
        if (!darfFortsetzen()) break;
        try {
          // Mit der Kennung der Zeile (LLH-2205): weicht die des Servers ab, bleibt sie liegen.
          await erfasseEtb(einsatzId, a.eintrag, queueSendOptionen(benutzerId, a.instanz));
          if (!darfFortsetzen()) break;
          await queueEntfernen(benutzerId, a.id!);
        } catch (e) {
          if (!darfFortsetzen()) break;
          if (istOfflineTransient(e)) {
            // 401 → die Sitzungswache übernimmt den Re-Login. Die Queue bleibt: die Einträge gehen nach
            // dem Anmelden raus.
            if (e instanceof ApiError && e.status === 401) meldeSitzungAbgelaufen();
            transientOffen = true;
            break; // Reihenfolge wahren; Rest beim nächsten Durchlauf
          }
          // Fachliche Ablehnung → persistent als abgelehnt ablegen, nicht still verlieren.
          await queueAblehnen(benutzerId, a, fehlerText(e, 'Abgelehnt'));
        }
      }
      if (!darfFortsetzen()) return;
      await ladeAusstehend();
      await ladeAbgelehnt();
      // Nur nach einem Versand: die leere Queue beim Mount löste sonst jedes Mal ein Neuladen
      // des ganzen Seitenfensters aus, und das brach ein laufendes „Neuere laden“ ab (LFH-947).
      if (liste.length > 0) qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });

      if (transientOffen) {
        // Automatischer Retry mit Backoff — zusätzlich zu den online-/mount-Triggern.
        const wartezeit = BACKOFF_MS[Math.min(backoffStufe.current, BACKOFF_MS.length - 1)];
        backoffStufe.current += 1;
        if (backoffTimer.current) clearTimeout(backoffTimer.current);
        backoffTimer.current = setTimeout(() => {
          void flushRef.current();
        }, wartezeit);
      } else {
        backoffStufe.current = 0;
        if (backoffTimer.current) {
          clearTimeout(backoffTimer.current);
          backoffTimer.current = null;
        }
      }
    };

    // Cross-Tab-Serialisierung: die Queue ist origin-weit, mehrere Tabs feuern beim online-Event
    // parallel. Web Locks lassen nur EINEN Tab flushen (client_id bleibt der Idempotenz-Backstop).
    const locks: LockManager | undefined = navigator.locks;
    if (locks) {
      await locks.request(`offline-flush-${einsatzId}`, durchlauf);
    } else {
      // Fallback ohne Web Locks API: wenigstens instanzlokal serialisieren.
      if (flushtGerade.current) return;
      flushtGerade.current = true;
      try {
        await durchlauf();
      } finally {
        flushtGerade.current = false;
      }
    }
  }, [benutzerId, einsatzId, qc, ladeAusstehend, ladeAbgelehnt, scopeKey, rememberClientIds]);

  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  // Backoff-Timer beim Unmount clearen (kein setState nach Unmount).
  useEffect(() => {
    montiert.current = true;
    return () => {
      montiert.current = false;
      if (backoffTimer.current) clearTimeout(backoffTimer.current);
    };
  }, []);

  useEffect(() => {
    window.addEventListener('online', flush);
    return () => window.removeEventListener('online', flush);
  }, [flush]);

  // 'online' feuert nur beim Übergang; beim Mount einmal selbst flushen, damit nichts liegen bleibt.
  useEffect(() => {
    if (navigator.onLine) void flush();
  }, [flush]);

  const erfassen = useCallback(
    async (eintrag: NeuerEintrag): Promise<EtbEintragAnzeige | null> => {
      // EINE stabile client_id vor dem Versuch minten, für Online-Senden UND Einreihen — sonst
      // erzeugt ein Timeout-nach-Commit beim Retry ein Duplikat mit neuer lfd_nr.
      const mitId: NeuerEintrag = {
        ...eintrag,
        client_id: eintrag.client_id ?? neueClientId(),
      };
      if (benutzerId == null) throw new Error('Nicht angemeldet');
      // Vor dem Senden: die Live-Meldung des eigenen Eintrags kann vor der Antwort eintreffen.
      rememberClientIds([mitId.client_id]);
      try {
        const angenommen: EtbEintragAnzeige | AntragAngenommen = await erfasseEtb(
          einsatzId,
          mitId,
          queueSendOptionen(benutzerId, aktuelleSpeicherKennung()),
        );
        // Haptik der Hülle (Spec `huellen-vertrag`): der Server hat angenommen — auch ein Antrag
        // am Spiegel ist angenommen, nur noch ohne Nummer.
        huelleHaptics('success');
        // Am Spiegel (LLH-1492): ein Antrag, noch ohne Nummer. Die Zeitachse zeigt ihn aus der
        // Antragsliste wie einen ausstehenden; Liste und Kopf gleichen über `ANTRAG_EREIGNIS` ab.
        if (isAntragAngenommen(angenommen)) return null;
        qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
        // Die Antwort geht an den Aufrufer: die Seite prüft, ob der Eintrag zum Filter passt
        // (LLH-1071, „Nr. … erfasst – außerhalb des Filters“).
        return angenommen;
      } catch (e) {
        if (istOfflineTransient(e)) {
          if (e instanceof ApiError && e.status === 401) meldeSitzungAbgelaufen();
          await queueEinreihen(benutzerId, einsatzId, mitId, aktuelleSpeicherKennung());
          // Vorgemerkt, nicht angenommen: `tap` statt `success`, es gibt noch keine Nummer.
          huelleHaptics('tap');
          await ladeAusstehend();
          return null;
        } else {
          huelleHaptics('error');
          throw e; // fachliche Ablehnung an den Aufrufer reichen
        }
      }
    },
    [benutzerId, einsatzId, qc, ladeAusstehend, rememberClientIds],
  );

  // Einen persistent abgelegten abgelehnten Eintrag bewusst verwerfen (Dismiss-UX).
  const abgelehntVerwerfen = useCallback(
    async (id: number) => {
      if (benutzerId == null) return;
      await abgelehntEntfernen(benutzerId, id);
      await ladeAbgelehnt();
    },
    [benutzerId, ladeAbgelehnt],
  );

  return {
    erfassen,
    ausstehend: ausstehendStand.scope === scopeKey ? ausstehendStand.werte : KEINE_AUSSTEHENDEN,
    flush,
    abgelehnt: abgelehntStand.scope === scopeKey ? abgelehntStand.werte : KEINE_ABGELEHNTEN,
    abgelehntVerwerfen,
    eigeneClientIds,
  };
}
