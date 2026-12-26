import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { EINSATZ_KEYS } from '../api/queryKeys';
import type { ModulFreigaben } from '../api/types';
import { lagebildSperren } from '../offline/lagebildFilter';
import { istKeyFreigegeben } from './modulRegistry';

/**
 * Die Daten eines Moduls im Cache, je Modul-Key (LLH-1462, seit LLH-2526 jedes Modul mit Daten im
 * Ohne-Netz-Vorrat `LAGEBILD_OFFLINE`). Seit die Kräfte-Seiten eine gesperrte Liste nicht mehr
 * abfragen, kommt bei einem Rechteentzug kein 403 mehr, das `raeumeNachRechteentzug`
 * (`api/queryClient.ts`) auslösen würde; ebenso fragt nach abgewähltem Lesen (LLH-2526) keine
 * Seite das Modul mehr ab, weil es in keiner Navigation steht. Ohne diese Räumung stünde der
 * zuletzt geladene Stand weiter da und ginge ohne Netz wieder auf. `zeitachse` nennt den Anteil des
 * Moduls an der geteilten Kräfte-Zeitachse (dritte Stelle des Keys). Der Wächter
 * `gesperrteListen.test.ts` hält jeden Einsatz-Prefix von `LAGEBILD_OFFLINE` hier oder im
 * {@link RAHMEN}.
 */
export const LISTEN: Readonly<Record<string, { praefixe: readonly string[]; zeitachse?: string }>> =
  {
    personal: { praefixe: [EINSATZ_KEYS.personal], zeitachse: 'personal' },
    einheiten: { praefixe: [EINSATZ_KEYS.einheiten], zeitachse: 'einheiten' },
    fahrzeuge: { praefixe: [EINSATZ_KEYS.fahrzeuge] },
    material: { praefixe: [EINSATZ_KEYS.material] },
    einsatzabschnitte: { praefixe: [EINSATZ_KEYS.abschnitte] },
    auftraege: { praefixe: [EINSATZ_KEYS.auftraege, EINSATZ_KEYS.befehle] },
    meldungen: { praefixe: [EINSATZ_KEYS.meldungen] },
    etb: { praefixe: [EINSATZ_KEYS.etb] },
    personen: {
      praefixe: [
        EINSATZ_KEYS.personen,
        EINSATZ_KEYS.personenAuswahl,
        EINSATZ_KEYS.personenTransportmittel,
        EINSATZ_KEYS.personenKrankenhaeuser,
      ],
    },
    unfallhilfsstellen: { praefixe: [EINSATZ_KEYS.uhs] },
    lagekarte: {
      praefixe: [
        EINSATZ_KEYS.zonen,
        EINSATZ_KEYS.freieZeichen,
        EINSATZ_KEYS.fuehrungskraefte,
        EINSATZ_KEYS.kartenAnsicht,
        EINSATZ_KEYS.kartenbilder,
        EINSATZ_KEYS.fremdebenen,
        EINSATZ_KEYS.fremdebeneDaten,
        EINSATZ_KEYS.lageSnapshot,
      ],
    },
    gefahrenzonen: { praefixe: [EINSATZ_KEYS.gefahrengebiete, EINSATZ_KEYS.gefahrenmatrix] },
    schaeden: { praefixe: [EINSATZ_KEYS.schaeden, EINSATZ_KEYS.schadenMarker] },
    tiere: { praefixe: [EINSATZ_KEYS.tierMarker] },
    lagemeldungen: { praefixe: [EINSATZ_KEYS.lagemeldungen] },
    betreuung: { praefixe: [EINSATZ_KEYS.betreuung] },
    evakuierung: { praefixe: [EINSATZ_KEYS.evakuierung] },
    bereitstellungsraeume: { praefixe: [EINSATZ_KEYS.br, EINSATZ_KEYS.brDetail] },
    'wetter-pegel': { praefixe: [EINSATZ_KEYS.pegel, EINSATZ_KEYS.wetter] },
    abloesung: { praefixe: [EINSATZ_KEYS.abloesungen] },
    verpflegung: { praefixe: [EINSATZ_KEYS.verpflegung] },
    fernmeldewesen: { praefixe: [EINSATZ_KEYS.fernmeldewesen] },
    lagebesprechung: { praefixe: [EINSATZ_KEYS.lagebesprechung] },
    erinnerungen: { praefixe: [EINSATZ_KEYS.erinnerungen] },
    infotelefon: { praefixe: [EINSATZ_KEYS.infotelefon] },
  };

/** Einsatz-Prefixe des Ohne-Netz-Vorrats, die keinem Modul gehören: Rahmen, Mitglieder,
 *  Benachrichtigungen, Sprechgruppen und die geteilte Kräfte-Zeitachse (ihre Anteile räumt
 *  `zeitachse`). */
export const RAHMEN: readonly string[] = [
  EINSATZ_KEYS.einsatz,
  EINSATZ_KEYS.modulFreigaben,
  EINSATZ_KEYS.einstellungen,
  EINSATZ_KEYS.modulZaehler,
  EINSATZ_KEYS.fuehrungsstelle,
  EINSATZ_KEYS.mitglieder,
  EINSATZ_KEYS.benachrichtigungVerlauf,
  EINSATZ_KEYS.alarme,
  EINSATZ_KEYS.uebernahmen,
  EINSATZ_KEYS.kraefteZeitachse,
  // Sprechgruppen hängen am Einsatz, nicht am Fernmeldewesen (`routes/sprechgruppe.rs`).
  EINSATZ_KEYS.sprechgruppen,
];

/**
 * Räumt die Listen der gesperrten Nachbarmodule eines Einsatzes, wie `raeumeNachRechteentzug`:
 * beobachtete Queries verlieren ihre Daten (der Observer fragt mit `enabled: false` nicht neu
 * ab), unbeobachtete verlassen den Cache, die Sperrmarke hält sie von der Platte fern.
 */
export function raeumeGesperrteListen(
  qc: QueryClient,
  einsatzId: number,
  freigaben: ModulFreigaben,
): void {
  for (const [modul, { praefixe, zeitachse }] of Object.entries(LISTEN)) {
    if (istKeyFreigegeben(modul, freigaben)) continue;
    // Die Marken auch ohne Query im Cache: ein Stand, der nur im Vorrat der Sitzung liegt
    // (`offline/lagebildSitzung.ts`), ginge sonst bei der nächsten Speicherung wieder auf die
    // Platte und käme ohne Netz zurück.
    for (const praefix of praefixe) lagebildSperren(qc, [praefix, einsatzId], 'prefix');
    if (zeitachse) {
      lagebildSperren(qc, [EINSATZ_KEYS.kraefteZeitachse, einsatzId, zeitachse], 'unterbereich');
    }
    const imBereich = (k: readonly unknown[]) =>
      k[1] === einsatzId &&
      (praefixe.includes(k[0] as string) ||
        (zeitachse !== undefined && k[0] === EINSATZ_KEYS.kraefteZeitachse && k[2] === zeitachse));
    const betroffen = qc.getQueryCache().findAll({ predicate: (q) => imBereich(q.queryKey) });
    if (betroffen.length === 0) continue;
    // Ein laufender Abruf von vor dem Entzug setzte seine Antwort sonst wieder ein. Der Abbruch
    // verwirft sie, auch wenn der Abruf selbst kein Abbruchsignal nimmt; das Zurücksetzen auf den
    // Stand vor dem Abruf geschieht sofort und wird gleich darunter geleert.
    void qc.cancelQueries({ predicate: (q) => imBereich(q.queryKey) }, { revert: true });
    for (const q of betroffen) {
      if (q.getObserversCount() > 0 && q.state.data !== undefined) {
        q.setState({ data: undefined, dataUpdatedAt: 0, status: 'pending', error: null });
      }
    }
    qc.removeQueries({ predicate: (q) => imBereich(q.queryKey) && q.getObserversCount() === 0 });
    // Eine Seite, die die Liste noch ohne Freigabe-Prüfung abfragt, fragt neu und bekommt den
    // 403 samt Fehlerzweig, statt ohne Daten im Laden stehen zu bleiben.
    void qc.invalidateQueries(
      { predicate: (q) => imBereich(q.queryKey) },
      { cancelRefetch: false },
    );
  }
}

/** Räumt bei jedem neuen Stand der Freigaben (Einsatzrahmen). */
export function useGesperrteListenRaeumen(einsatzId: number, freigaben?: ModulFreigaben): void {
  const qc = useQueryClient();
  useEffect(() => {
    if (freigaben) raeumeGesperrteListen(qc, einsatzId, freigaben);
  }, [qc, einsatzId, freigaben]);
}
