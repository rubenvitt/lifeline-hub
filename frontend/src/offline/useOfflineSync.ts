import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef } from 'react';
import { meldeBelegung } from '../api/betreuung';
import { sendAbmeldung, sendRegistrierung } from '../api/betreuungRegistrierung';
import { meldeStand } from '../api/evakuierung';
import {
  markiereBenachrichtigungenGelesen,
  quittiereBenachrichtigung,
} from '../api/benachrichtigungen';
import { isAntragAngenommen, type AntragAngenommen } from '../api/antragEreignis';
import { ApiError, fehlerText, queueSendOptionen } from '../api/client';
import { bucheEintreffen } from '../api/einsatzBereitstellungsraum';
import { bucheMaterialBewegung } from '../api/einsatzMaterial';
import { legeSchadenAn } from '../api/einsatzSchaden';
import { erledigeErinnerung, quittiereErinnerung } from '../api/erinnerungen';
import { erfasseEtb } from '../api/etb';
import { erfasseAnruf } from '../api/infotelefon';
import { legePersonAn } from '../api/einsatzPerson';
import { legeMeldungAn } from '../api/meldungen';
import { einsatzKeys } from '../api/queryKeys';
import type {
  EinsatzMaterial,
  MaterialMovementResult,
  Meldung,
  Person,
  Verpflegung,
  VerpflegungAusgabeErgebnis,
} from '../api/types';
import { erfasseAusgabe } from '../api/verpflegung';
import { quittiert } from '../alarm/benachrichtigungGedaechtnis';
import { meldeSitzungAbgelaufen } from '../auth/sitzungsEvent';
import { eintreffenQueryKeys } from '../bereitstellungsraum/eintreffenQueryKeys';
import { meldeOfflineSchreibaktionGesendet } from './ereignisse';
import { istOfflineTransient } from './fehler';
import { isPersonEintrag, sendPersonEintrag } from './personEintrag';
import {
  OFFLINE_QUEUE_EVENT,
  queueAblehnen,
  queueAlleLaden,
  queueEntfernen,
  queueLaden,
  schreibaktionAblehnen,
  schreibaktionEntfernen,
  schreibaktionPersonAbschliessen,
  schreibaktionenLaden,
  type AusstehendeSchreibaktion,
  type AusstehenderEintrag,
} from './queue';

const BACKOFF_MS = [1_000, 5_000, 15_000, 30_000];

type QueueElement =
  { art: 'etb'; wert: AusstehenderEintrag } | { art: 'schreiben'; wert: AusstehendeSchreibaktion };

/** Für wen der Abgleich laufen soll. Während eines Benutzerkonflikts (LFH-387) pausiert er: die
 *  Sitzung gehört dann einem anderen Benutzer, jeder Versuch scheiterte mit 412 und bliebe
 *  liegen. Ebenso während einer unterbrochenen Sitzung (LLH-1770): jeder Versuch scheiterte mit
 *  401. Die Einträge warten, bis ihr Benutzer wieder angemeldet ist. */
export function abgleichFuer(benutzer: { id: number } | null, ruht: boolean): number | undefined {
  return ruht || !benutzer ? undefined : benutzer.id;
}

/** Globaler Queue-Flush für genau die aktuell angemeldete Identität: Benutzer-ID und
 * Speicherkennung der Instanz (LLH-2205, ADR-0128). Fremde Benutzer, Zeilen einer anderen
 * Instanz und unzugeordnete Legacy-Zeilen werden weder geladen noch automatisch gesendet. Jede
 * Zeile geht mit ihrer eigenen Kennung im Kopf `X-Offline-Queue-Instanz` hinaus; weicht die des
 * Servers ab (Instanzwechsel während des Sendens), antwortet er 412, und die Zeile bleibt. Ohne
 * bekannte Kennung (`instanz` `undefined`) gelten nur Zeilen ohne Kennung, wie vor dem Update. */
export function useOfflineSync(benutzerId?: number, instanz?: string): void {
  const qc = useQueryClient();
  const flusht = useRef(false);
  const erneutAngefordert = useRef(false);
  // Benutzer und Kennung als ein Schlüssel: ändert sich eines, bricht ein laufender Durchlauf ab.
  const identitaet = benutzerId == null ? undefined : `${benutzerId}@${instanz ?? ''}`;
  const aktiverBenutzer = useRef(identitaet);
  aktiverBenutzer.current = identitaet;
  const montiert = useRef(true);
  const backoffStufe = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushRef = useRef<() => Promise<void>>(async () => {});

  const verarbeiteEinsatz = useCallback(
    async (aktuellerBenutzerId: number, aktuelleIdentitaet: string, elemente: QueueElement[]) => {
      let transientOffen = false;
      for (const element of elemente) {
        // Die Zeile geht mit ihrer eigenen Kennung hinaus (LLH-2205); Altzeilen ohne Kennung
        // senden keinen Instanz-Kopf.
        const optionen = queueSendOptionen(aktuellerBenutzerId, element.wert.instanz);
        if (!montiert.current || aktiverBenutzer.current !== aktuelleIdentitaet) break;
        try {
          if (element.art === 'etb') {
            await erfasseEtb(element.wert.einsatz_id, element.wert.eintrag, optionen);
            if (!montiert.current || aktiverBenutzer.current !== aktuelleIdentitaet) break;
            await queueEntfernen(aktuellerBenutzerId, element.wert.id!);
            void qc.invalidateQueries({ queryKey: einsatzKeys.etb(element.wert.einsatz_id) });
            continue;
          }
          const { aktion } = element.wert;
          // Exhaustiv über die Art, mit `never` am Ende: eine neue Variante bricht den Typcheck, statt
          // still im Meldungszweig zu landen. Bewusst KEIN `switch`: ein `break` darin verließe nur den
          // `switch`, und die Abbruch-Riegel unten liefen ins Leere.
          if (aktion.art === 'person') {
            const person: Person | AntragAngenommen = await legePersonAn(
              element.wert.einsatz_id,
              aktion.daten,
              optionen,
            );
            if (!montiert.current || aktiverBenutzer.current !== aktuelleIdentitaet) break;
            // Am Spiegel (LLH-1492) wird aus der Vormerkung ein Antrag: angenommen, noch ohne
            // Person; die Antragsliste zeigt ihn (`ANTRAG_EREIGNIS` aus `apiSend`).
            if (isAntragAngenommen(person)) {
              await schreibaktionEntfernen(aktuellerBenutzerId, element.wert.id!);
              continue;
            }
            const quittung = await schreibaktionPersonAbschliessen(
              aktuellerBenutzerId,
              element.wert,
              person,
            );
            // Ein konkurrierender Tab kann dieselbe Pending-Zeile zwischen HTTP-Antwort
            // und Transaktion bereits abgeschlossen haben. Dessen persistente Quittung
            // ist dann die einzige UI-Wahrheit; hier wird kein zweites Signal erzeugt.
            if (!quittung) continue;
            qc.setQueryData<Person[]>(einsatzKeys.personen(element.wert.einsatz_id), (alt) => {
              if (!alt) return alt;
              const ohne = alt.filter((wert) => wert.id !== person.id);
              return [...ohne, person];
            });
            void qc.invalidateQueries({
              queryKey: einsatzKeys.personen(element.wert.einsatz_id),
              refetchType: 'none',
            });
            void qc.invalidateQueries({
              queryKey: einsatzKeys.personenAuswahl(element.wert.einsatz_id),
            });
            void qc.invalidateQueries({ queryKey: einsatzKeys.etb(element.wert.einsatz_id) });
            // Der Anlege-Request kann den UHS-Eintritt enthalten; die offene UHS muss auch ohne
            // Live-Stream nachladen.
            const uhsId = aktion.daten.uhs_id;
            if (uhsId != null) {
              void qc.invalidateQueries({ queryKey: einsatzKeys.uhs(element.wert.einsatz_id) });
              void qc.invalidateQueries({
                queryKey: einsatzKeys.uhsDetail(element.wert.einsatz_id, uhsId),
              });
            }
            meldeOfflineSchreibaktionGesendet({
              art: 'person',
              benutzerId: aktuellerBenutzerId,
              einsatzId: element.wert.einsatz_id,
              clientId: quittung.client_id,
              daten: person,
              sicht: quittung.sicht,
            });
          } else if (aktion.art === 'meldung') {
            const meldung: Meldung | AntragAngenommen = await legeMeldungAn(
              element.wert.einsatz_id,
              aktion.daten,
              optionen,
            );
            if (!montiert.current || aktiverBenutzer.current !== aktuelleIdentitaet) break;
            await schreibaktionEntfernen(aktuellerBenutzerId, element.wert.id!);
            // Am Spiegel (LLH-1492): ein Antrag, noch keine Meldung, nichts zu melden.
            if (isAntragAngenommen(meldung)) continue;
            void qc.invalidateQueries({ queryKey: einsatzKeys.meldungen(element.wert.einsatz_id) });
            void qc.invalidateQueries({ queryKey: einsatzKeys.etb(element.wert.einsatz_id) });
            const clientId = aktion.daten.client_id;
            if (clientId) {
              meldeOfflineSchreibaktionGesendet({
                art: 'meldung',
                benutzerId: aktuellerBenutzerId,
                einsatzId: element.wert.einsatz_id,
                clientId,
                daten: meldung,
              });
            }
          } else if (aktion.art === 'stand' || aktion.art === 'belegung') {
            // Stand- und Belegungsmeldungen: die Seite lädt über dieselben Keys nach wie online.
            // Der Eintrag trägt keine URL, nur die Kennung: ein vor LLH-1034 eingereihter Stand
            // geht deshalb ebenfalls an `…/evacuation/districts/{id}/progress`.
            if (aktion.art === 'stand') {
              await meldeStand(element.wert.einsatz_id, aktion.bezirk_id, aktion.daten, optionen);
            } else {
              await meldeBelegung(
                element.wert.einsatz_id,
                aktion.stelle_id,
                aktion.daten,
                optionen,
              );
            }
            if (!montiert.current || aktiverBenutzer.current !== aktuelleIdentitaet) break;
            await schreibaktionEntfernen(aktuellerBenutzerId, element.wert.id!);
            void qc.invalidateQueries({
              queryKey:
                aktion.art === 'stand'
                  ? einsatzKeys.evakuierung(element.wert.einsatz_id)
                  : einsatzKeys.betreuung(element.wert.einsatz_id),
            });
            void qc.invalidateQueries({ queryKey: einsatzKeys.etb(element.wert.einsatz_id) });
          } else if (aktion.art === 'registrierung' || aktion.art === 'abmeldung') {
            // LLH-1612: der ganze Haushalt bzw. die Abmeldung als EIN Request mit derselben
            // `client_id`; nach einer abgerissenen Antwort liefert der Server den ersten Stand,
            // auch nach dem Einsatzende. Ablehnungen (Stelle geschlossen 422, storniert 409,
            // Rechte 403) gehen unten in den Wiederherstellungsbereich.
            const einsatzId = element.wert.einsatz_id;
            if (aktion.art === 'registrierung') {
              await sendRegistrierung(einsatzId, aktion.stelle_id, aktion.daten, optionen);
            } else {
              await sendAbmeldung(einsatzId, aktion.stelle_id, aktion.daten, optionen);
            }
            if (!montiert.current || aktiverBenutzer.current !== aktuelleIdentitaet) break;
            // Die Liste trägt den Haushalt, BEVOR „vorgemerkt“ verschwindet (wie beim Eintreffen).
            // Der Abruf wirft nicht.
            await qc.invalidateQueries({
              queryKey: einsatzKeys.registrierliste(einsatzId, aktion.stelle_id),
            });
            await schreibaktionEntfernen(aktuellerBenutzerId, element.wert.id!);
            void qc.invalidateQueries({ queryKey: einsatzKeys.betreuung(einsatzId) });
            void qc.invalidateQueries({ queryKey: einsatzKeys.personen(einsatzId) });
            void qc.invalidateQueries({ queryKey: einsatzKeys.personenAuswahl(einsatzId) });
            void qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
          } else if (aktion.art === 'ausgabe') {
            // LFH-688, design.md D7: das bestätigte Zeitfenster steht im Cache, BEVOR die
            // ausstehende Zeile verschwindet — sonst fehlte die Ausgabe einen Takt lang auf der
            // Karte. Kein ETB: eine Ausgabe schreibt keinen Eintrag.
            const antwort: VerpflegungAusgabeErgebnis | AntragAngenommen = await erfasseAusgabe(
              element.wert.einsatz_id,
              aktion.zeitfenster_id,
              aktion.daten,
              optionen,
            );
            if (!montiert.current || aktiverBenutzer.current !== aktuelleIdentitaet) break;
            // Am Spiegel (LLH-1492): ein Antrag, noch keine Ausgabe und kein Zeitfenster-Stand.
            if (isAntragAngenommen(antwort)) {
              await schreibaktionEntfernen(aktuellerBenutzerId, element.wert.id!);
              continue;
            }
            const { zeitfenster, ausgabe_id } = antwort;
            // Vor dem Cache: die Ausgabeansicht merkt die Ausgabe als eigene vor, sonst wartete
            // sie bei gehaltener Liste hinter dem Sammelbanner (LLH-1292).
            meldeOfflineSchreibaktionGesendet({
              art: 'ausgabe',
              benutzerId: aktuellerBenutzerId,
              einsatzId: element.wert.einsatz_id,
              zeitfensterId: aktion.zeitfenster_id,
              ausgabeId: ausgabe_id,
            });
            const key = einsatzKeys.verpflegung(element.wert.einsatz_id);
            qc.setQueryData<Verpflegung>(key, (alt) =>
              alt
                ? {
                    ...alt,
                    zeitfenster: alt.zeitfenster.map((z) =>
                      z.id === zeitfenster.id ? zeitfenster : z,
                    ),
                  }
                : alt,
            );
            await schreibaktionEntfernen(aktuellerBenutzerId, element.wert.id!);
            void qc.invalidateQueries({ queryKey: key });
          } else if (aktion.art === 'eintreffen') {
            // LLH-1075 Teil III: dieselbe `client_id` wie beim ersten Versuch; hat der Server die
            // Buchung schon (abgerissene Antwort), liefert er sie erneut, statt doppelt anzulegen.
            // Ablehnungen (Raum aufgelöst 422, Kraft schon in einem Raum 409, Rechte 403) gehen
            // unten in den Wiederherstellungsbereich.
            await bucheEintreffen(element.wert.einsatz_id, aktion.br_id, aktion.daten, optionen);
            if (!montiert.current || aktiverBenutzer.current !== aktuelleIdentitaet) break;
            // Die gebuchte Kraft steht im Raum, BEVOR „vorgemerkt“ verschwindet: sonst fehlte sie
            // einen Takt lang (wie die Ausgabe oben). Ohne Antwort bleibt nur der Takt; der Abruf
            // wirft nicht.
            const [detail, ...weitere] = eintreffenQueryKeys(element.wert.einsatz_id, aktion.br_id);
            await qc.invalidateQueries({ queryKey: detail });
            await schreibaktionEntfernen(aktuellerBenutzerId, element.wert.id!);
            for (const queryKey of weitere) void qc.invalidateQueries({ queryKey });
          } else if (aktion.art === 'materialbewegung') {
            // LLH-2536: dieselbe `client_id` wie beim ersten Versuch; hat der Server die Bewegung
            // schon (abgerissene Antwort), liefert er sie mit dem Posten, wie er jetzt steht.
            // Ablehnungen (mehr als übrig 409, Posten nicht mehr an der eigenen Stelle 404,
            // Rechte 403) gehen unten in den Wiederherstellungsbereich.
            const einsatzId = element.wert.einsatz_id;
            const antwort: MaterialMovementResult | AntragAngenommen = await bucheMaterialBewegung(
              einsatzId,
              aktion.material_id,
              aktion.daten,
              optionen,
            );
            if (!montiert.current || aktiverBenutzer.current !== aktuelleIdentitaet) break;
            // Der Posten trägt die Buchung, BEVOR „ausstehend“ an ihm verschwindet (wie die
            // Ausgabe oben); am Spiegel ist sie nur beantragt.
            if (!isAntragAngenommen(antwort)) {
              qc.setQueryData<EinsatzMaterial[]>(einsatzKeys.material(einsatzId), (alt) =>
                alt?.map((em) => (em.id === antwort.material.id ? antwort.material : em)),
              );
            }
            await schreibaktionEntfernen(aktuellerBenutzerId, element.wert.id!);
            void qc.invalidateQueries({ queryKey: einsatzKeys.material(einsatzId) });
            void qc.invalidateQueries({
              queryKey: einsatzKeys.materialBewegungen(einsatzId, aktion.material_id),
            });
            void qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
          } else if (aktion.art === 'schaden') {
            // LLH-2495: dieselbe `client_id` wie beim ersten Versuch; hat der Server den Schaden
            // schon (abgerissene Antwort, auch nach Einsatzende), liefert er ihn erneut. Eine
            // Ablehnung (Einsatz abgeschlossen 409, Geschädigte unbekannt 404, Rechte 403) geht
            // unten in den Wiederherstellungsbereich.
            const einsatzId = element.wert.einsatz_id;
            await legeSchadenAn(einsatzId, aktion.daten, optionen);
            if (!montiert.current || aktiverBenutzer.current !== aktuelleIdentitaet) break;
            // Der Schaden steht in der Liste, BEVOR „Nicht gesendet“ verschwindet (wie Eintreffen).
            await qc.invalidateQueries({ queryKey: einsatzKeys.schaeden(einsatzId) });
            await schreibaktionEntfernen(aktuellerBenutzerId, element.wert.id!);
            void qc.invalidateQueries({ queryKey: einsatzKeys.schadenMarker(einsatzId) });
            void qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
          } else if (aktion.art === 'erinnerung_abschluss') {
            // LLH-2495, ADR-0166: mit Erfassungszeit; „schon im Ziel“ ist beim Server Erfolg. Ein
            // anderer Abschluss oder eine spätere Wiederöffnung ist 422 mit Grund und geht unten in
            // den Wiederherstellungsbereich.
            const einsatzId = element.wert.einsatz_id;
            const senden =
              aktion.daten.ziel === 'erledigt' ? erledigeErinnerung : quittiereErinnerung;
            await senden(einsatzId, aktion.erinnerung_id, aktion.daten.zeitpunkt_at, optionen);
            if (!montiert.current || aktiverBenutzer.current !== aktuelleIdentitaet) break;
            // Die Karte steht abgeschlossen da, BEVOR „vorgemerkt“ an ihr verschwindet.
            await qc.invalidateQueries({ queryKey: einsatzKeys.erinnerungen(einsatzId) });
            await schreibaktionEntfernen(aktuellerBenutzerId, element.wert.id!);
            void qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
          } else if (aktion.art === 'eingaenge_gelesen') {
            // LLH-1422: „Alle gelesen“ ist idempotent (nur offene Zeilen bis `bis_id`). Eine
            // Ablehnung (Einsatz nicht mehr lesbar, 403/404) geht unten in den
            // Wiederherstellungsbereich.
            const einsatzId = element.wert.einsatz_id;
            await markiereBenachrichtigungenGelesen(einsatzId, aktion.daten.bis_id, optionen);
            if (!montiert.current || aktiverBenutzer.current !== aktuelleIdentitaet) break;
            // Der Verlauf trägt den Serverstand, BEVOR die Zeile verschwindet: bis dahin legt
            // `useBenachrichtigungVerlauf` das Vorgemerkte über jeden Abruf. Der Abruf wirft nicht.
            await qc.invalidateQueries({
              queryKey: einsatzKeys.benachrichtigungVerlauf(einsatzId),
            });
            await schreibaktionEntfernen(aktuellerBenutzerId, element.wert.id!);
          } else if (aktion.art === 'benachrichtigung_quittiert') {
            // LLH-1477: idempotent wie „Alle gelesen“. Eine fremde oder inzwischen aufgeräumte
            // Benachrichtigung (404) hat keinen Lesestand mehr, den jemand retten könnte: die
            // Zeile geht ohne Karte im Wiederherstellungsbereich.
            const einsatzId = element.wert.einsatz_id;
            try {
              await quittiereBenachrichtigung(aktion.daten.benachrichtigung_id, optionen);
            } catch (e) {
              if (!(e instanceof ApiError && e.status === 404)) throw e;
            }
            if (!montiert.current || aktiverBenutzer.current !== aktuelleIdentitaet) break;
            // Wie oben: der Serverstand steht in Verlauf und Alarmen, BEVOR die Überlagerung wegfällt.
            await Promise.all([
              qc.invalidateQueries({ queryKey: einsatzKeys.benachrichtigungVerlauf(einsatzId) }),
              qc.invalidateQueries({ queryKey: einsatzKeys.alarme(einsatzId) }),
            ]);
            await schreibaktionEntfernen(aktuellerBenutzerId, element.wert.id!);
          } else if (aktion.art === 'anruf') {
            // LLH-2494: dieselbe `client_id` wie beim ersten Versuch; hat der Server den Anruf
            // schon (abgerissene Antwort, auch nach dem Einsatzabschluss), liefert er ihn erneut.
            // Ablehnungen (Einsatz abgeschlossen 409, Rechte 403, Eingabe 422) gehen unten in den
            // Wiederherstellungsbereich.
            const einsatzId = element.wert.einsatz_id;
            const ergebnis = await erfasseAnruf(einsatzId, aktion.daten, optionen);
            if (!montiert.current || aktiverBenutzer.current !== aktuelleIdentitaet) break;
            // Am Spiegel ist der Anruf beantragt, nicht im Protokoll; sonst steht er in Liste und
            // Kennzahlen, BEVOR „Nicht gesendet“ verschwindet. Der Abruf wirft nicht.
            if (!isAntragAngenommen(ergebnis)) {
              // Erst die Kennung melden, dann neu laden: sonst hielte die eingefrorene Liste den
              // eigenen Anruf als fremden hinter dem Banner zurück.
              meldeOfflineSchreibaktionGesendet({
                art: 'anruf',
                benutzerId: aktuellerBenutzerId,
                einsatzId,
                anrufId: ergebnis.id,
              });
              await qc.invalidateQueries({ queryKey: einsatzKeys.infotelefon(einsatzId) });
            }
            await schreibaktionEntfernen(aktuellerBenutzerId, element.wert.id!);
          } else if (isPersonEintrag(aktion)) {
            // LLH-1138, design.md D8: Sichtung, Verbleib, Notiz, Transport, Maßnahme, Verletzung.
            // Dieselbe `client_id` wie beim ersten Versuch: nach einer abgerissenen Antwort liefert
            // der Server den schon gespeicherten Eintrag. Ablehnungen (Person storniert 409, nicht
            // anwesend 422, Rechte 403) gehen unten in den Wiederherstellungsbereich.
            const einsatzId = element.wert.einsatz_id;
            // Die UHS vor dem Senden lesen: ein Verbleib trägt die Person dort aus.
            const uhsId =
              aktion.art === 'verbleib'
                ? qc
                    .getQueryData<Person[]>(einsatzKeys.personen(einsatzId))
                    ?.find((p) => p.id === aktion.person_id)?.aktuelle_uhs_id
                : null;
            await sendPersonEintrag(einsatzId, aktion, optionen);
            if (!montiert.current || aktiverBenutzer.current !== aktuelleIdentitaet) break;
            // Der Eintrag steht in Detail, Liste und Grundriss, BEVOR „Offline vorgemerkt“ dort
            // verschwindet (wie beim Eintreffen); sonst stünde die Person einen Takt lang ohne
            // Hinweis mit dem alten Stand da. Die Abrufe werfen nicht.
            await Promise.all([
              qc.invalidateQueries({ queryKey: einsatzKeys.person(einsatzId, aktion.person_id) }),
              qc.invalidateQueries({ queryKey: einsatzKeys.personen(einsatzId) }),
              aktion.art === 'verbleib' && uhsId != null
                ? qc.invalidateQueries({ queryKey: einsatzKeys.uhsDetail(einsatzId, uhsId) })
                : undefined,
            ]);
            await schreibaktionEntfernen(aktuellerBenutzerId, element.wert.id!);
            void qc.invalidateQueries({ queryKey: einsatzKeys.personenAuswahl(einsatzId) });
            void qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
            if (aktion.art === 'verbleib') {
              void qc.invalidateQueries({ queryKey: einsatzKeys.uhs(einsatzId) });
            }
          } else {
            const nie: never = aktion;
            throw new Error(`Unbekannte Offline-Schreibaktion ${JSON.stringify(nie)}`);
          }
        } catch (e) {
          if (!montiert.current || aktiverBenutzer.current !== aktuelleIdentitaet) break;
          if (istOfflineTransient(e)) {
            if (e instanceof ApiError && e.status === 401) meldeSitzungAbgelaufen();
            transientOffen = true;
            break; // Reihenfolge innerhalb eines Einsatzes wahren
          }
          if (element.art === 'etb') {
            await queueAblehnen(aktuellerBenutzerId, element.wert, fehlerText(e, 'Abgelehnt'));
          } else {
            await schreibaktionAblehnen(
              aktuellerBenutzerId,
              element.wert,
              fehlerText(e, 'Abgelehnt'),
            );
            const aktion = element.wert.aktion;
            if (aktion.art === 'benachrichtigung_quittiert') {
              // LLH-1477: auf dem Server ungelesen. Der Tab darf sie wieder zeigen, und der
              // Verlauf lädt den Serverstand statt des vorgemerkten „gelesen“.
              quittiert.delete(aktion.daten.benachrichtigung_id);
              void qc.invalidateQueries({
                queryKey: einsatzKeys.benachrichtigungVerlauf(element.wert.einsatz_id),
              });
              void qc.invalidateQueries({
                queryKey: einsatzKeys.alarme(element.wert.einsatz_id),
              });
            }
          }
        }
      }
      return transientOffen;
    },
    [qc],
  );

  const flush = useCallback(async () => {
    if (!montiert.current || benutzerId == null || identitaet == null || !navigator.onLine) return;
    if (flusht.current) {
      erneutAngefordert.current = true;
      return;
    }
    flusht.current = true;
    let transientOffen = false;
    try {
      do {
        erneutAngefordert.current = false;
        if (aktiverBenutzer.current !== identitaet || !navigator.onLine) break;

        // Diese erste Sicht bestimmt nur die Einsatz-IDs. Die eigentlichen
        // Elemente werden erst nach Erhalt des Cross-Tab-Locks neu geladen.
        const [etb, schreiben] = await Promise.all([
          queueAlleLaden(benutzerId, instanz),
          schreibaktionenLaden(benutzerId, undefined, instanz),
        ]);
        const einsatzIds = new Set([
          ...etb.map((wert) => wert.einsatz_id),
          ...schreiben.map((wert) => wert.einsatz_id),
        ]);

        for (const einsatzId of einsatzIds) {
          const durchlauf = async () => {
            if (!montiert.current || aktiverBenutzer.current !== identitaet) return false;
            const [aktuelleEtb, aktuelleSchreibaktionen] = await Promise.all([
              queueLaden(benutzerId, einsatzId, instanz),
              schreibaktionenLaden(benutzerId, einsatzId, instanz),
            ]);
            const elemente: QueueElement[] = [
              ...aktuelleEtb.map((wert): QueueElement => ({ art: 'etb', wert })),
              ...aktuelleSchreibaktionen.map((wert): QueueElement => ({ art: 'schreiben', wert })),
            ];
            elemente.sort(
              (a, b) =>
                a.wert.erstellt_at.localeCompare(b.wert.erstellt_at) ||
                (a.wert.id ?? 0) - (b.wert.id ?? 0),
            );
            return verarbeiteEinsatz(benutzerId, identitaet, elemente);
          };

          const locks: LockManager | undefined = navigator.locks;
          const einsatzTransient = locks
            ? await locks.request(`offline-flush-${einsatzId}`, durchlauf)
            : await durchlauf();
          // `durchlauf` muss auch ausgeführt werden, wenn ein vorheriger Einsatz
          // transient war; deshalb kein kurzschließendes ||= mit await.
          transientOffen = transientOffen || einsatzTransient;
        }
      } while (
        erneutAngefordert.current &&
        montiert.current &&
        aktiverBenutzer.current === identitaet &&
        navigator.onLine
      );
    } finally {
      flusht.current = false;
    }

    if (!montiert.current) return;
    if (aktiverBenutzer.current !== identitaet) {
      void flushRef.current();
      return;
    }
    if (transientOffen) {
      const wartezeit = BACKOFF_MS[Math.min(backoffStufe.current, BACKOFF_MS.length - 1)];
      backoffStufe.current += 1;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flushRef.current(), wartezeit);
    } else {
      backoffStufe.current = 0;
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    }
  }, [benutzerId, identitaet, instanz, verarbeiteEinsatz]);

  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  useEffect(() => {
    montiert.current = true;
    return () => {
      montiert.current = false;
    };
  }, []);

  useEffect(() => {
    const anfordern = () => void flushRef.current();
    window.addEventListener('online', anfordern);
    window.addEventListener(OFFLINE_QUEUE_EVENT, anfordern);
    if (navigator.onLine) void flush();
    return () => {
      window.removeEventListener('online', anfordern);
      window.removeEventListener(OFFLINE_QUEUE_EVENT, anfordern);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [flush]);
}
