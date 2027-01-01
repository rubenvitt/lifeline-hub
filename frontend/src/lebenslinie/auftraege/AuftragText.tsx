import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Feld, Taste } from '../bausteine';
import { EntwurfZeile } from '../kraefte/EntwurfZeile';
import type { AuftragLage, SchreibTeil } from './auftragLage';
import { pruefeLaenge } from './pruefeLaenge';
import { useFokusImTeil, useSchreibTeil, type Geoeffnet } from './useSchreibTeil';

export interface AuftragTextProps {
  lage: AuftragLage;
  geoeffnet: Geoeffnet;
  onZu: () => void;
}

/**
 * Ein Schritt, der einen Text braucht: Vollzug melden oder aufheben. Geht er nicht mehr, weil jemand
 * anders schneller war, bleibt das Getippte zu lesen, bis die Person es verwirft. Steht es schon am Auftrag,
 * kam es an, und nur die Antwort ging verloren: Dann schließt der Teil.
 */
export function AuftragText({
  lage,
  geoeffnet,
  onZu,
  teil,
  name,
  beispiel,
  max,
  taste,
  fehlt,
  folge,
  zuSpaet,
  gespeichert,
  scheitert,
  tu,
  dazu,
}: AuftragTextProps & {
  teil: Extract<SchreibTeil, 'vollzug' | 'aufheben'>;
  /** Der Name des Felds. */
  name: string;
  beispiel?: string;
  max: number;
  taste: string;
  /** Steht am leeren Feld: Der Text ist Pflicht. */
  fehlt: string;
  /** Was der Schritt auslöst, bevor ihn jemand tut. */
  folge?: string;
  /** Warum er nicht mehr geht. */
  zuSpaet: string | null;
  /** Der Text dieses Schritts, wie er am Auftrag steht. */
  gespeichert: string | null | undefined;
  scheitert: string;
  tu: (text: string) => Promise<void>;
  /** Steht unter dem Feld; `add` hängt einen Text an. */
  dazu?: (add: (text: string) => void) => ReactNode;
}) {
  const { gesperrt, laeuft } = lage;
  const flaeche = useRef<HTMLDivElement>(null);
  const [isLeer, setIsLeer] = useState(false);
  const { werte, grund, seitVorher, change, hasEntwurf, close, send } = useSchreibTeil(
    lage,
    teil,
    { text: '' },
    onZu,
  );
  const { text } = werte;
  useFokusImTeil(flaeche, teil, geoeffnet);
  const focusFeld = () => flaeche.current?.querySelector('textarea')?.focus();
  const zuLang = pruefeLaenge(text, max);
  const isAngekommen = !!zuSpaet && !laeuft && !!text.trim() && text.trim() === gespeichert?.trim();
  useEffect(() => {
    // Nicht im Layout-Effekt: Die `Seite` kennt ihr neues Bild dort noch nicht und finge die Akte neu an.
    if (isAngekommen) close();
    // `close` ist je Bild eine andere; es zählt der Wechsel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAngekommen]);

  const submit = () => {
    if (gesperrt || laeuft || zuSpaet) return;
    if (text.trim() === '' || zuLang) {
      setIsLeer(text.trim() === '');
      focusFeld();
      return;
    }
    void send(scheitert, () => tu(text));
  };
  const write = (neu: string) => {
    setIsLeer(false);
    change({ text: neu });
  };

  if (isAngekommen) return null;
  return (
    // Kann er nicht mehr hinaus, gehört der Fuß wieder den Schritten, die gehen.
    <div ref={flaeche} role="group" aria-label={taste} data-dran={zuSpaet ? undefined : true}>
      <div className="ll-formular">
        <EntwurfZeile seit={seitVorher} laeuft={laeuft} onVerwerfen={close} />
        {zuSpaet && <p className="ll-akte-satz">{zuSpaet}</p>}
        <Feld
          name={name}
          mehrzeilig
          beispiel={beispiel}
          wert={text}
          onWert={write}
          onUebernehmen={submit}
          // Ohne Netz lässt sich weiterschreiben; nur die Taste wartet.
          gesperrt={zuSpaet ? 'nur lesen' : undefined}
          laeuft={laeuft}
          fehler={zuLang ?? (isLeer ? fehlt : undefined)}
        />
        {!zuSpaet &&
          dazu?.((neu) => {
            write(text.trim() ? `${text.trimEnd()}\n${neu}` : neu);
            focusFeld();
          })}
        {!zuSpaet && folge && <p className="ll-akte-satz">{folge}</p>}
        {grund && (
          <p role="alert" className="ll-akte-satz ll-akte-ablehnung">
            {grund}
          </p>
        )}
        <div className="ll-akte-reihe">
          {!zuSpaet && (
            <Taste haupt gesperrt={gesperrt} laeuft={laeuft} onClick={submit}>
              {taste}
            </Taste>
          )}
          {seitVorher === undefined && (
            <Taste laeuft={laeuft} onClick={close}>
              {hasEntwurf ? 'Verwerfen' : 'Abbrechen'}
            </Taste>
          )}
        </div>
      </div>
    </div>
  );
}
