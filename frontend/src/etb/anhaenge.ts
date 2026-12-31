import { ApiError, type UploadFortschritt } from '../api/client';
import { ETB_ANHAENGE_MAX, ladeEtbAnhangHoch } from '../api/etb';
import { DATEINAME_ZU_LANG, istDateinameZuLang, UPLOAD_MAX_GROESSE } from '../api/upload';
import { weiter } from '../components/useUploadFortschritt';
import type { HochgeladeneDatei } from './entwuerfe/entwurfModell';
import { isKennungKonflikt } from './kennungKonflikt';

/**
 * Anhänge eines ETB-Eintrags ohne Oberfläche: wählen, nacheinander hochladen, wieder freigeben.
 * Genutzt von `Schnellerfassung.tsx` und der Schreibzeile (`lebenslinie/rahmen/useSchreibzeile.ts`).
 * Hochgeladen wird immer VOR dem Eintrag: Er entsteht erst, wenn alle Dateien oben sind.
 */

/** Eine Datei am Eintrag: gewählt, oder nach einem Neuladen nur noch mit ihrer Nummer beim Server. */
export type AnhangDatei = File | HochgeladeneDatei;

/**
 * Welche Datei schon oben liegt: nach einem Teilausfall lädt der nächste Versuch nur den
 * Rest. Auf Modulebene, weil der Tabwechsel die Schnellerfassung neu montiert; ein `WeakMap`
 * nach `File` hält keine Datei fest, die niemand mehr kennt. Lehnt der Server fachlich ab,
 * werden die Zuordnungen dieses Versuchs verworfen ({@link releaseAnhaenge}), weil die ID die
 * Ursache sein könnte.
 */
const hochgeladeneIds = new WeakMap<File, number>();

const getNummer = (d: AnhangDatei) => ('anhang_id' in d ? d.anhang_id : hochgeladeneIds.get(d));

/** Die Dateien, die schon oben sind, mit ihren Nummern: So merkt sie sich der Entwurf. */
export const getHochgeladene = (dateien: readonly AnhangDatei[]): HochgeladeneDatei[] =>
  dateien.flatMap((d) => {
    const anhang_id = getNummer(d);
    if (anhang_id === undefined) return [];
    return [{ name: d.name, size: d.size, lastModified: d.lastModified, anhang_id }];
  });

const ANHANG_ZU_GROSS = `ist zu groß (${UPLOAD_MAX_GROESSE / 1024 / 1024} MiB erlaubt)`;

/**
 * Dieselbe Datei, neu gewählt: jede Dateiwahl liefert NEUE `File`-Objekte, ein
 * Identitätsvergleich griffe nie. Name, Größe und Änderungszeit trennen zwei Dateien
 * hinreichend — ein Foto zweimal am Eintrag ließe sich wegen der Unveränderlichkeit nicht
 * mehr entfernen.
 */
function gleicheDatei(a: AnhangDatei, b: AnhangDatei): boolean {
  return a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;
}

/**
 * Nimmt Dateien dazu. Name über 255 Zeichen, über 25 MiB, über der Höchstzahl und doppelt Gewähltes
 * wird schon hier abgewiesen, jeweils mit Grund — nicht erst nach dem Upload.
 */
export function addAnhaenge(
  bisher: readonly AnhangDatei[],
  gewaehlt: Iterable<File>,
): { dateien: AnhangDatei[]; gruende: string[] } {
  const dateien = [...bisher];
  const gruende: string[] = [];
  for (const d of gewaehlt) {
    if (istDateinameZuLang(d.name))
      // Der Name selbst ist das Problem: gekürzt, sonst sprengt er die Zeile.
      gruende.push(`${[...d.name].slice(0, 40).join('')}…: ${DATEINAME_ZU_LANG}`);
    else if (d.size > UPLOAD_MAX_GROESSE) gruende.push(`${d.name} ${ANHANG_ZU_GROSS}`);
    else if (dateien.some((x) => gleicheDatei(x, d))) gruende.push(`${d.name} ist schon gewählt`);
    else if (dateien.length >= ETB_ANHAENGE_MAX)
      gruende.push(`${d.name}: höchstens ${ETB_ANHAENGE_MAX} Anhänge je Eintrag`);
    else dateien.push(d);
  }
  return { dateien, gruende };
}

/** Datei `n` von `von`, mit dem Stand ihrer Übertragung (LFH-878). */
export interface AnhangFortschritt {
  n: number;
  von: number;
  stand: UploadFortschritt;
}

/** Diese Datei kam nicht hoch; `cause` trägt den Fehler der Anfrage. */
export class AnhangFehler extends Error {
  readonly datei: File;
  readonly cause: unknown;
  constructor(datei: File, cause: unknown) {
    super(`${datei.name} nicht hochgeladen`);
    this.name = 'AnhangFehler';
    this.datei = datei;
    this.cause = cause;
  }
}

/**
 * Lädt die Dateien nacheinander hoch (eine je Anfrage) und liefert ihre IDs in Wahlreihenfolge.
 * Scheitert eine, lehnt es mit {@link AnhangFehler} ab, und der Eintrag darf nicht hinaus.
 * `onHochgeladen` läuft nach jeder einzelnen, bevor es weitergeht: Der Aufrufer sichert dort die Nummern
 * ({@link getHochgeladene}).
 */
export async function uploadAnhaenge(
  einsatzId: number,
  dateien: readonly AnhangDatei[],
  onFortschritt: (fortschritt: AnhangFortschritt) => void,
  onHochgeladen?: () => void,
): Promise<number[]> {
  const ids: number[] = [];
  for (const [i, d] of dateien.entries()) {
    let id = getNummer(d);
    if (id === undefined && d instanceof File) {
      const n = i + 1;
      const von = dateien.length;
      // Sofort ein Balken ohne Zahl; danach nur vorwärts (`weiter`), wie im Ablegen-Dialog.
      let stand: UploadFortschritt = { phase: 'senden', anteil: null };
      let laeuft = true;
      onFortschritt({ n, von, stand });
      try {
        id = (
          await ladeEtbAnhangHoch(einsatzId, d, (neu) => {
            if (!laeuft) return;
            stand = weiter(stand, neu);
            onFortschritt({ n, von, stand });
          })
        ).id;
      } catch (e) {
        throw new AnhangFehler(d, e);
      } finally {
        laeuft = false;
      }
      hochgeladeneIds.set(d, id);
      onHochgeladen?.();
    }
    ids.push(id!);
  }
  return ids;
}

/**
 * Nach einer Ablehnung des Eintrags: Die IDs dieses Versuchs nur verwerfen, wenn sie nicht mehr gelten
 * können: 400/422 (unbekannt, gebunden, zu viele), oder aus dem Entwurf steht schon ein Eintrag im ETB,
 * dann hängen sie an ihm. Bei 403 oder einer anderen 409 sind die Dateien frei und unverändert oben —
 * ein zweiter Upload wäre nur Volumen und verwaiste Bytes. Liefert, was danach noch da ist: Von einer
 * Datei, die nur ihre Nummer hatte, bleibt nichts.
 */
export function releaseAnhaenge(dateien: readonly AnhangDatei[], fehler: unknown): AnhangDatei[] {
  const isVerfallen =
    isKennungKonflikt(fehler) ||
    (fehler instanceof ApiError && (fehler.status === 400 || fehler.status === 422));
  if (!isVerfallen) return [...dateien];
  const geblieben = dateien.filter((d) => d instanceof File);
  for (const d of geblieben) hochgeladeneIds.delete(d);
  return geblieben;
}
