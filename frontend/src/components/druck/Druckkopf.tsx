import { useEffect, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { theme } from 'antd';
import { ladeOrganisation, orgLogoPfad } from '../../api/organisation';
import { globalKeys } from '../../api/queryKeys';
import { useAuth } from '../../auth/AuthContext';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { zeitpunkt } from '../../anzeige/zeitDarstellung';
import type { Einsatzart } from '../../api/types';
import { isUebung } from '../../einsatz/einsatzart';
import { serverJetzt } from '../../offline/serveruhr';

/** Eine Angabe unter dem Titel: „Stand", „Auswahl" o. Ä. — vom Aufrufer geliefert. */
interface DruckkopfZeile {
  etikett: string;
  wert: ReactNode;
}

/**
 * Der Einsatz (oder die Planung) im Druckkopf. `einsatzart` trägt die Übungsmarke (LLH-1725); wer
 * sie nicht kennt, lässt sie weg, dann steht keine Marke.
 */
export interface DruckEinsatz {
  bezeichnung: string;
  einsatznummer_intern?: string | null;
  einsatzart?: Einsatzart | null;
}

/**
 * Der Einsatz in Worten, wie er auf Papier steht: „Bezeichnung (interne Nummer)“, ohne Klammer, wenn
 * die Nummer fehlt oder leer ist. Druckkopf und Laufzeile des ETB-Drucks (LLH-1837) nennen ihn gleich.
 */
export function druckEinsatzName(
  einsatz: Pick<DruckEinsatz, 'bezeichnung' | 'einsatznummer_intern'>,
): string {
  const nummer = einsatz.einsatznummer_intern?.trim();
  return nummer ? `${einsatz.bezeichnung} (${nummer})` : einsatz.bezeichnung;
}

/**
 * „ÜBUNG“ auf Papier (LLH-1725): ein umrandeter Block, Rahmen und Wort tragen ihn, kein Hintergrund
 * (den druckt der Browser ohne `print-color-adjust` nicht). Im Druckkopf und im Titel eines Blatts
 * ohne Druckkopf (Bild-Anlage).
 */
export function DruckUebung({ 'data-lfh': lfh = 'druck-uebung' }: { 'data-lfh'?: string }) {
  const { token } = theme.useToken();
  return (
    <span
      data-lfh={lfh}
      style={{
        display: 'inline-block',
        marginInlineStart: token.marginXS,
        paddingInline: token.paddingXS,
        border: '2px solid currentColor',
        fontWeight: 700,
        letterSpacing: '0.14em',
      }}
    >
      ÜBUNG
    </span>
  );
}

interface DruckkopfProps {
  /** Art des Dokuments: „Befehl", „Lagebericht", „Meldebild", „Einsatztagebuch". */
  dokumentart: string;
  /** Titel des Dokuments, falls es einen eigenen hat (Befehl, Lagebericht). */
  titel?: string;
  einsatz: DruckEinsatz;
  /** Etikett der Zeile zu `einsatz`; „Planung“ für eine Vorplanung ohne Einsatz (LLH-1593). */
  bezug?: string;
  /** Stand bzw. gedruckte Auswahl — die Seite weiß, was ihren Stand ausmacht. */
  zeilen?: DruckkopfZeile[];
  /**
   * `druck`: nur auf Papier (Befehl, Lagebericht, Meldebild — dort stehen dieselben Angaben
   * am Bildschirm schon in Seitenkopf und Leisten). `immer`: auch am Bildschirm
   * (ETB-Druckansicht, die ihr Papier vorab zeigt).
   */
  sichtbarkeit: 'druck' | 'immer';
  /**
   * Ebene der Dokumentüberschrift; Vorgabe `h1`. Die ETB-Druckansicht zeigt den Kopf auch
   * am Bildschirm unter dem Seitenkopf, der schon das `h1` trägt — dort `2`, damit die
   * Seite nicht zwei `h1` hat. Auf Papier ist der Seitenkopf ausgeblendet.
   */
  ebene?: 1 | 2;
}

/**
 * Der gemeinsame Druckkopf (LFH-22, design.md D2 des Changes `lfh-22-druck-export`).
 *
 * Ein Blatt muss ohne Bildschirm zuordenbar sein: WELCHE Organisation, WELCHES Dokument,
 * WELCHER Einsatz, WELCHER Stand, WER hat gedruckt und WANN. Lagebericht, Befehl, Meldebild und
 * ETB-Druck tragen denselben Kopf.
 *
 * Er gehört INNERHALB der Druckwurzel (`data-lfh="druckwurzel"`): `druck/druck.css` blendet im
 * Druck alles außerhalb aus. Seine Bildschirmregel (`.druckkopf--nur-druck`) steht dort.
 *
 * DRUCKZEITPUNKT: in der Anzeigezone (`useAnzeigeKonventionen`), als taktische DTG. Gesetzt
 * beim Rendern UND bei `beforeprint` erneuert — zwischen Öffnen und Strg+P können Stunden
 * liegen. `flushSync`, weil ein Update aus einem Browser-Ereignis außerhalb von React sonst erst
 * nach dem Druckbild gerendert würde.
 *
 * Gedruckt wird erst mit geladener Organisation — das stellt `useDrucken` sicher. Bis dahin
 * zeigt der Kopf keinen Namen statt eines Platzhalters.
 */
export default function Druckkopf({
  dokumentart,
  titel,
  einsatz,
  bezug = 'Einsatz',
  zeilen = [],
  sichtbarkeit,
  ebene = 1,
}: DruckkopfProps) {
  const Ueberschrift = ebene === 1 ? 'h1' : 'h2';
  const { token } = theme.useToken();
  const { benutzer } = useAuth();
  const { konventionen } = useAnzeigeKonventionen();
  const organisation = useQuery({
    queryKey: globalKeys.organisation(),
    queryFn: ladeOrganisation,
  });
  // „Gedruckt“ nach der Serveruhr (LLH-2417), passend zur Kopfzeilenuhr und zu den Zeiten im Blatt.
  const [jetzt, setJetzt] = useState(() => serverJetzt().toDate());
  // Ein Logo, das nicht lädt, fällt weg (kein leerer Bildrahmen auf dem Blatt). Gemerkt je
  // sha256: ein ersetztes Logo bekommt einen neuen Versuch.
  const [kaputtesLogo, setKaputtesLogo] = useState<string | null>(null);
  const logo = organisation.data?.logo;

  useEffect(() => {
    const vorDruck = () => flushSync(() => setJetzt(serverJetzt().toDate()));
    window.addEventListener('beforeprint', vorDruck);
    return () => window.removeEventListener('beforeprint', vorDruck);
  }, []);

  const uebung = isUebung(einsatz);
  const name = druckEinsatzName(einsatz);
  const angaben: DruckkopfZeile[] = [
    {
      etikett: bezug,
      // Übung (LLH-1725, Spec `druck-dokumente`, D8): ein umrandeter Block neben dem Namen. Rahmen
      // und Wort tragen ihn, kein Hintergrund: den druckt der Browser ohne
      // `print-color-adjust` nicht, und das Papier ist hell.
      wert: uebung ? (
        <>
          {name} <DruckUebung data-lfh="druckkopf-uebung" />
        </>
      ) : (
        name
      ),
    },
    ...zeilen,
    // Die DRUCKENDE Person, nicht die Urheberin: „Erstellt von" läse sich als Urheberschaft. Zwei
    // Zeilen statt „Gedruckt: DTG · Name": die DTG bleibt ein eigener, maschinenlesbarer Wert.
    { etikett: 'Gedruckt von', wert: benutzer?.anzeigename ?? '—' },
    { etikett: 'Gedruckt am', wert: zeitpunkt(jetzt.toISOString(), konventionen) },
  ];

  return (
    <header
      data-lfh="druckkopf"
      // Markiert die Wurzel für die benannte Seite „uebung“ mit Randfeld je Blatt (`druck/druck.css`).
      data-uebung={uebung ? '' : undefined}
      className={sichtbarkeit === 'druck' ? 'druckkopf druckkopf--nur-druck' : 'druckkopf'}
      // Am Schirm ist der Kopf bei `druck` per CSS weg; `aria-hidden` sagt dasselbe dem
      // Zugänglichkeitsbaum, auch wo kein CSS geladen ist (jsdom). Auf Papier gibt es keinen
      // Vorlesebaum, die Angabe kostet dort nichts.
      aria-hidden={sichtbarkeit === 'druck' ? true : undefined}
      style={{ marginBlockEnd: token.marginLG }}
    >
      <div
        className="druckkopf__org"
        style={{ display: 'flex', alignItems: 'center', gap: token.marginSM, fontWeight: 600 }}
      >
        {/* Nur mit hinterlegtem Logo — sonst weder Bild noch Platzhalter. `?v=<sha256>`, damit
            ein ersetztes Logo nicht aus dem Bildspeicher kommt. `alt=""`: der Name steht
            daneben, das Bild wiederholt ihn nur. `useDrucken` wartet vor dem Druck auf
            `decode()` dieses Knotens. */}
        {logo && kaputtesLogo !== logo.sha256 && (
          <img
            className="druckkopf__logo"
            src={orgLogoPfad(logo.sha256)}
            alt=""
            style={{ maxHeight: 48, maxWidth: 200, objectFit: 'contain' }}
            onError={() => flushSync(() => setKaputtesLogo(logo.sha256))}
          />
        )}
        <span>{organisation.data?.name}</span>
      </div>
      <Ueberschrift
        className="druckkopf__titel"
        style={{ fontSize: token.fontSizeHeading4, margin: 0 }}
      >
        {titel ? `${dokumentart} – ${titel}` : dokumentart}
      </Ueberschrift>
      <dl
        className="druckkopf__angaben"
        style={{
          display: 'grid',
          gridTemplateColumns: 'max-content 1fr',
          columnGap: token.marginSM,
          rowGap: 2,
          margin: `${token.marginXS}px 0 0`,
        }}
      >
        {angaben.map((a) => (
          <div key={a.etikett} style={{ display: 'contents' }}>
            <dt style={{ color: token.colorTextSecondary }}>{a.etikett}</dt>
            <dd style={{ margin: 0 }}>{a.wert}</dd>
          </div>
        ))}
      </dl>
    </header>
  );
}
