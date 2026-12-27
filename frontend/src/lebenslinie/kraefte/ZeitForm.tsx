import { use, useEffect, useId, useRef, useState } from 'react';
import { fehlerText } from '../../api/client';
import { Feld, Taste, Wahl } from '../bausteine';
import { AkteEntwurfContext } from '../bausteine/akteEntwurf';

/** Was in den Feldern steht, je Name. */
export type Werte = Readonly<Record<string, string>>;

/** Was an der Eingabe nicht stimmt; ohne `feld` gilt es für alles. */
export interface Mangel {
  feld?: string;
  grund: string;
}

interface ZeitFormProps {
  /** Überschrift und Name der Gruppe: „Eintreffen 1810 berichtigen“. */
  titel: string;
  felder: readonly {
    name: string;
    art?: 'zeit' | 'text';
    /** Statt eines Felds eine Wahl. */
    optionen?: readonly { wert: string; text: string }[];
  }[];
  start: Werte;
  pruefe: (werte: Werte) => Mangel | null;
  /** Was daraus wird, mit der gelesenen Zeit. */
  folge?: (werte: Werte) => string;
  taste: string;
  gesperrt?: string;
  /** Es läuft schon etwas an derselben Zeitachse. */
  laeuft?: boolean;
  /** „Nicht berichtigt“; der Grund kommt dahinter. */
  scheitert: string;
  onSend: (werte: Werte) => Promise<void>;
  onZu: () => void;
}

/** Ein kleines Formular der Zeitachse. Was jemand darin begonnen hat, hält die Akte. */
export function ZeitForm({
  titel,
  felder,
  start,
  pruefe,
  folge,
  taste,
  gesperrt,
  laeuft,
  scheitert,
  onSend,
  onZu,
}: ZeitFormProps) {
  const id = useId();
  const flaeche = useRef<HTMLDivElement>(null);
  const akte = use(AkteEntwurfContext);
  const [werte, setWerte] = useState(start);
  const [mangel, setMangel] = useState<Mangel | null>(null);
  const isBegonnen = Object.entries(werte).some(([name, wert]) => wert !== (start[name] ?? ''));
  useEffect(() => akte?.melde(id, isBegonnen), [akte, id, isBegonnen]);
  useEffect(() => {
    flaeche.current
      ?.querySelector<HTMLElement>('input, [role="radio"]')
      ?.focus({ preventScroll: true });
    flaeche.current?.scrollIntoView?.({ block: 'nearest' });
  }, []);
  useEffect(() => {
    if (mangel?.feld) flaeche.current?.querySelector<HTMLElement>('[aria-invalid]')?.focus();
  }, [mangel]);

  const close = () => {
    akte?.melde(id, false);
    onZu();
  };
  const submit = async () => {
    if (laeuft || gesperrt) return;
    const neu = pruefe(werte);
    setMangel(neu);
    if (neu) return;
    try {
      await onSend(werte);
      close();
    } catch (e) {
      setMangel({ grund: `${scheitert}: ${fehlerText(e)}` });
    }
  };
  const change = (name: string) => (wert: string) => {
    setMangel(null);
    setWerte((alt) => ({ ...alt, [name]: wert }));
  };
  const satz = folge?.(werte);

  return (
    <div ref={flaeche} role="group" aria-label={titel} className="ll-angabe-offen" data-dran>
      <div className="ll-feld-name">{titel}</div>
      {felder.map(({ name, art, optionen }) =>
        optionen ? (
          <div key={name}>
            <Wahl
              name={name}
              wert={werte[name] || null}
              optionen={optionen}
              ohneEntwurf
              laeuft={laeuft}
              onWahl={change(name)}
            />
            {mangel?.feld === name && (
              <p role="alert" className="ll-akte-satz ll-akte-ablehnung">
                {mangel.grund}
              </p>
            )}
          </div>
        ) : (
          <Feld
            key={name}
            name={name}
            art={art}
            wert={werte[name] ?? ''}
            ohneEntwurf
            laeuft={laeuft}
            fehler={mangel?.feld === name ? mangel.grund : undefined}
            onWert={change(name)}
            onUebernehmen={() => void submit()}
          />
        ),
      )}
      {satz && <p className="ll-akte-satz ll-akte-neben">{satz}</p>}
      {mangel && !mangel.feld && (
        <p role="alert" className="ll-akte-satz ll-akte-ablehnung">
          {mangel.grund}
        </p>
      )}
      <div className="ll-angabe-tasten">
        <Taste
          haupt
          gesperrt={gesperrt}
          laeuft={laeuft}
          laeuftText="Wird gespeichert"
          onClick={() => void submit()}
        >
          {taste}
        </Taste>
        <Taste laeuft={laeuft} onClick={close}>
          Abbrechen
        </Taste>
      </div>
    </div>
  );
}
