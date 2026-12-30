import { useId, type AnchorHTMLAttributes, type MouseEvent, type ReactNode } from 'react';
import { useTrenner } from './instrument/kette';
import { useRollen } from './instrument/rollenwerte';
import { formatGroesse } from '../karten/formatGroesse';
import {
  isBildMime,
  ORIGINAL_TEXT,
  originalDateiname,
  originalZugaenglicherName,
} from '../api/anhangFassung';
import AnhangVorschau from './AnhangVorschau';
import { useAnhangDownload } from './useAnhangDownload';

/**
 * Ein Download-Verweis auf einen Anhang (`href`, `download`), der am Spiegel „wird geholt“ kennt
 * (LLH-1492, `useAnhangDownload`): dort lädt der Klick erst und nennt den Stand daneben. Ohne
 * Spiegel der native Verweis, unverändert.
 */
export function AnhangVerweis({
  href,
  download,
  children,
  onClick,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; download: string }) {
  const { rollen, token } = useRollen();
  const abruf = useAnhangDownload(href, download);
  // Erst der Aufrufer, dann am Spiegel der Abruf: der eigene `onClick` geht nicht verloren.
  const beimKlick = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    abruf.onClick?.(e);
  };
  return (
    <>
      <a {...rest} href={href} download={download} onClick={beimKlick}>
        {children}
      </a>
      {abruf.hinweis && (
        <span
          role="status"
          data-lfh="anhang-download-hinweis"
          style={{ color: rollen.text2, fontSize: token.fontSizeSM }}
        >
          {abruf.hinweis}
        </span>
      )}
    </>
  );
}

/**
 * Stil des Download-Ankers (LFH-21). Ein `<a>` ist ein handgebautes Bedienziel und erbt keine
 * Steuerhöhe — deshalb die ZWEI Angaben aus LFH-365: `minHeight` aus `controlHeight` plus
 * Polsterung aus einem Token. Die Polsterung ist bewusst `paddingXS` statt `paddingSM`: der
 * Anker steht in Tabellenzellen und Listenzeilen, die selbst polstern; mit `paddingSM` wüchse
 * jede Zeile im Fükw über die Staffel hinaus. Rein und exportiert, damit der Boden ohne Render
 * über die Dichtestufen prüfbar ist.
 *
 * Farben aus den Rollen, nicht aus antds Linkfarbe: blauer Bedien-TEXT nimmt `bedienText`
 * (LFH-650, der Linkton hielt den Boden nicht überall), die Nebenangaben `text2`.
 */
export function downloadAnkerStil(token: {
  controlHeight: number;
  paddingXS: number;
  fontWeightStrong: number;
}) {
  return {
    display: 'inline-flex',
    flexDirection: 'column',
    justifyContent: 'center',
    boxSizing: 'border-box',
    minHeight: token.controlHeight,
    paddingBlock: token.paddingXS,
    fontWeight: token.fontWeightStrong,
  } as const;
}

interface Props {
  /**
   * Download-Adresse — immer die modul-gegatete Route, nie `/attachments/{aid}` des Einsatzes.
   * Einzige Ausnahme ist der Chat (n:m, kein Eintrag in `MODUL_LINKER`): seine Anhänge laden
   * über die generische Route, die sie an lebenden Nachrichten freigibt (`routes/anhang.rs`).
   */
  href: string;
  /** Name für das `download`-Attribut und sichtbarer Text, wenn `text` fehlt. */
  dateiname: string;
  /** Sichtbarer Text statt des Dateinamens (Dokumentenablage: der Titel). */
  text?: ReactNode;
  /** Größe in Byte; steht hinter dem Text. */
  groesse?: number;
  /** Zweite Zeile, z. B. „abgelegt von · Zeit“. */
  zusatz?: ReactNode;
  /**
   * Zugänglicher Name mit Zeilenkennung („dach.jpg, 2,0 MB, Datei von Schaden S-003
   * herunterladen“) — n Zeilen liefern sonst n gleich klingende Verweise.
   */
  zugaenglicherName?: string;
  /**
   * Adresse des Originals (`originalPfad(href)`, LFH-747). Gesetzt nur, wenn der Benutzer
   * Originale laden darf (`darfOriginalLaden`) UND die Datei ein Bild ist: dann steht neben dem
   * Hauptverweis (bereinigte Fassung) ein zweiter Verweis „Original (mit Standort)“.
   */
  originalHref?: string;
  /**
   * Zeilenkennung für den zugänglichen Namen des Original-Verweises („dach.jpg, Schaden S-003“),
   * wie beim Hauptverweis: n Zeilen mit `IMG_0001.jpg` klängen sonst gleich. Fehlt sie, steht
   * der Dateiname da.
   */
  originalKennung?: string;
  /**
   * MIME-Typ des Anhangs (LFH-759). Ist es ein Bild, steht vor dem Verweis ein Vorschaubild
   * (`AnhangVorschau`), das die Großansicht in der App öffnet. Fehlt er, gibt es keins.
   */
  mime?: string | null;
  /** Zeilenkennung für den zugänglichen Namen des Vorschaubilds („Schaden S-003“). */
  vorschauKennung?: string;
}

/** Sichtbarer Text des Original-Verweises; die Quelle steht in `api/anhangFassung.ts`. */
export { ORIGINAL_TEXT };

/**
 * Nativer Download-Verweis (`<a href download>`), geteilt von Dokumentenablage, Chat und
 * Schaden-Anhängen (LFH-21). Kein Knopf mit `fetch`: der Browser lädt selbst, mit
 * Sitzungs-Cookie, ETag und eigenem Fortschritt.
 */
export default function DownloadAnker({
  href,
  dateiname,
  text,
  groesse,
  zusatz,
  zugaenglicherName,
  originalHref,
  originalKennung,
  mime,
  vorschauKennung,
}: Props) {
  const { token, rollen } = useRollen();
  const trenner = useTrenner();
  // Das `aria-label` ersetzt den Inhalt im zugänglichen Namen; die Zusatzzeile (wer, wann) bleibt
  // über `aria-describedby` erreichbar. Ohne `aria-label` steht sie ohnehin im Namen.
  const zusatzId = useId();
  const beschrieben = zugaenglicherName != null && zusatz != null;
  const anker = (
    <AnhangVerweis
      href={href}
      download={dateiname}
      aria-label={zugaenglicherName}
      aria-describedby={beschrieben ? zusatzId : undefined}
      style={{ ...downloadAnkerStil(token), color: rollen.bedienText }}
    >
      <span>
        <span data-lfh="download-anker-name">{text ?? dateiname}</span>
        {groesse != null && (
          <span style={{ fontWeight: 'normal', color: rollen.text2 }}>
            {trenner}
            {formatGroesse(groesse)}
          </span>
        )}
      </span>
      {zusatz != null && (
        <span
          id={zusatzId}
          style={{
            fontWeight: 'normal',
            fontSize: token.fontSizeSM,
            color: rollen.text2,
          }}
        >
          {zusatz}
        </span>
      )}
    </AnhangVerweis>
  );
  const verweise =
    originalHref == null ? (
      anker
    ) : (
      <span
        data-lfh="download-anker-mit-original"
        style={{
          display: 'inline-flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          columnGap: token.marginSM,
        }}
      >
        {anker}
        <a
          href={originalHref}
          download={originalDateiname(dateiname)}
          aria-label={originalZugaenglicherName(originalKennung ?? dateiname)}
          data-lfh="download-anker-original"
          style={{
            ...downloadAnkerStil(token),
            fontWeight: 'normal',
            color: rollen.bedienText,
          }}
        >
          {ORIGINAL_TEXT}
        </a>
      </span>
    );
  if (!isBildMime(mime)) return verweise;
  return (
    <span
      data-lfh="download-anker-mit-vorschau"
      style={{ display: 'inline-flex', alignItems: 'center', columnGap: token.marginSM }}
    >
      <AnhangVorschau href={href} mime={mime} dateiname={dateiname} kennung={vorschauKennung} />
      {verweise}
    </span>
  );
}
