import { Button, Typography } from 'antd';
import { QueryClientContext } from '@tanstack/react-query';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { zeitpunkt } from '../anzeige/zeitDarstellung';
import { einsatzKeys } from '../api/queryKeys';
import { useRollen } from '../components/instrument';
import {
  OFFLINE_QUEUE_EVENT,
  beobachteQueueAenderungen,
  queueAlleLaden,
  schreibaktionenLaden,
  type OfflineSchreibaktion,
} from './queue';
import { aktuelleSpeicherKennung } from '../auth/identitaet';
import { ANLIEGEN_LABEL } from '../infotelefon/labels';
import { kanteneinzug, randkante, stattKante } from '../theme/randkante';

/** „Erinnerung erledigt: <Titel>“ bzw. „… erübrigt: …“ (LLH-2495); „quittiert“ heißt in der
 *  Oberfläche „Erübrigt“. */
export function aktionWortErinnerung(
  aktion: Extract<OfflineSchreibaktion, { art: 'erinnerung_abschluss' }>,
): string {
  const wort = aktion.daten.ziel === 'erledigt' ? 'erledigt' : 'erübrigt';
  return `Erinnerung ${wort}: ${aktion.bezeichnung}`;
}

/**
 * Eine Materialbewegung als Text (LLH-2536): „3 × Rettungsdecke“ für eine Entnahme, „3 ×
 * Rettungsdecke zurückgelegt“ für das Zurücklegen. Mit „×“, weil die Bezeichnung freier Text im
 * Singular ist und keine Mehrzahl hergibt. Liste und Wiederherstellungsbereich lesen hier.
 */
export function materialbewegungText(
  aktion: Extract<OfflineSchreibaktion, { art: 'materialbewegung' }>,
): string {
  const was = `${aktion.daten.quantity} × ${aktion.bezeichnung}`;
  return aktion.daten.kind === 'return' ? `${was} zurückgelegt` : was;
}

/** Was eine nicht gesendete Schreibaktion ist, ohne „Abgelehnt“; exhaustiv über die Art. */
export function aktionWort(aktion: OfflineSchreibaktion): string {
  switch (aktion.art) {
    case 'person':
      return 'Personenerfassung';
    case 'meldung':
      return `Meldung von ${aktion.daten.absender}`;
    case 'stand':
      return `Standmeldung: ${aktion.bezeichnung}`;
    case 'belegung':
      return `Belegungsmeldung: ${aktion.bezeichnung}`;
    case 'registrierung':
      return `Registrierung: ${aktion.bezeichnung}`;
    case 'abmeldung':
      return `Abmeldung: ${aktion.bezeichnung}`;
    case 'ausgabe':
      return `Verpflegungsausgabe: ${aktion.bezeichnung}`;
    case 'eintreffen':
      return `Eintreffen: ${aktion.name} · ${aktion.bezeichnung}`;
    case 'materialbewegung':
      return materialbewegungText(aktion);
    case 'eingaenge_gelesen':
      return 'Eingänge „Alle gelesen“';
    case 'benachrichtigung_quittiert':
      return 'Eingang gelesen';
    case 'schaden':
      return `Schaden: ${aktion.bezeichnung}`;
    case 'erinnerung_abschluss':
      return aktionWortErinnerung(aktion);
    case 'sichtung':
      return `Sichtung: ${aktion.bezeichnung}`;
    case 'verbleib':
      return `Verbleib: ${aktion.bezeichnung}`;
    case 'notiz':
      return `Verlaufsnotiz: ${aktion.bezeichnung}`;
    case 'transport':
      return `Transport: ${aktion.bezeichnung}`;
    case 'anlass':
      return `Anlass: ${aktion.bezeichnung}`;
    case 'massnahme':
      return `Maßnahme: ${aktion.bezeichnung}`;
    case 'verletzung':
      return `Verletzung: ${aktion.bezeichnung}`;
    case 'anruf':
      // LLH-2494: das Anliegen; Name und Rückrufnummer des Anrufers gehören nicht in die Liste.
      return `Anruf: ${ANLIEGEN_LABEL[aktion.daten.anliegen] ?? aktion.daten.anliegen}`;
    default: {
      const nie: never = aktion;
      return `Offline-Aktion ${JSON.stringify(nie)}`;
    }
  }
}

interface Zeile {
  schluessel: string;
  wort: string;
  einsatzId: number;
  erstelltAt: string;
}

/**
 * Was auf diesem Gerät noch nicht beim Server ist (LLH-1758, `offline/AGENTS.md`, „Vorgemerkt
 * heißt nicht offline“): ETB-Einträge und Schreibaktionen aller Einsätze der Person, je Zeile Art,
 * Einsatz und Erfassungszeit. „Jetzt erneut senden“ stößt den Abgleich an, statt auf den
 * Backoff zu warten. Kein Verwerfen: Ausstehendes ist Beweissicherung. Leer steht nichts da.
 */
export default function NichtGesendetListe({
  benutzerId,
  einsatzId,
}: {
  benutzerId?: number;
  einsatzId?: number;
}) {
  const { token, rollen } = useRollen();
  const { konventionen } = useAnzeigeKonventionen();
  const queryClient = useContext(QueryClientContext);
  const [zeilen, setZeilen] = useState<Zeile[]>([]);
  const generation = useRef(0);

  const laden = useCallback(async () => {
    const g = ++generation.current;
    if (benutzerId == null) {
      setZeilen([]);
      return;
    }
    const [etb, aktionen] = await Promise.all([
      queueAlleLaden(benutzerId, aktuelleSpeicherKennung()),
      schreibaktionenLaden(benutzerId, undefined, aktuelleSpeicherKennung()),
    ]);
    if (generation.current !== g) return;
    const alle: Zeile[] = [
      ...etb.map((e) => ({
        schluessel: `etb:${e.id}`,
        wort: 'ETB-Eintrag',
        einsatzId: e.einsatz_id,
        erstelltAt: e.erstellt_at,
      })),
      ...aktionen.map((a) => ({
        schluessel: `schreiben:${a.id}`,
        wort: aktionWort(a.aktion),
        einsatzId: a.einsatz_id,
        erstelltAt: a.erstellt_at,
      })),
    ]
      .filter((z) => einsatzId == null || z.einsatzId === einsatzId)
      .sort((a, b) => a.erstelltAt.localeCompare(b.erstelltAt));
    setZeilen(alle);
  }, [benutzerId, einsatzId]);

  useEffect(() => {
    void laden();
    return beobachteQueueAenderungen(() => void laden());
  }, [laden]);

  if (zeilen.length === 0) return null;
  const einsatzName = (id: number) =>
    queryClient?.getQueryData<{ bezeichnung?: string }>(einsatzKeys.einsatz(id))?.bezeichnung ??
    `Einsatz ${id}`;
  return (
    <section
      aria-label="Nicht gesendet"
      data-lfh="nicht-gesendet"
      style={{
        borderInlineStart: randkante(token.colorWarning),
        paddingInlineStart: kanteneinzug(token.paddingSM),
        color: rollen.text2,
      }}
    >
      <Typography.Text strong {...stattKante('achtung')}>
        Nicht gesendet
      </Typography.Text>
      <ul style={{ listStyle: 'none', margin: `${token.marginXS}px 0`, padding: 0 }}>
        {zeilen.map((z) => (
          <li key={z.schluessel}>
            {z.wort} · {einsatzName(z.einsatzId)} · {zeitpunkt(z.erstelltAt, konventionen)}
          </li>
        ))}
      </ul>
      <Button onClick={() => window.dispatchEvent(new Event(OFFLINE_QUEUE_EVENT))}>
        Jetzt erneut senden
      </Button>
    </section>
  );
}
