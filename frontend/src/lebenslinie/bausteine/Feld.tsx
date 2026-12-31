import { useId, useRef, type FocusEvent, type KeyboardEvent, type MouseEvent } from 'react';
import { enterKeyHintFuer, isSendeTaste } from '../../components/enterVertrag';
import { IconSchloss } from '../../icons';
import { useBegin, WIRD_GESPEICHERT } from './akteEntwurf';
import './Feld.css';

interface FeldProps {
  /** Etikett, immer sichtbar. */
  name: string;
  /** Das Getippte, wie es dasteht; Prüfen und Lesen ist Sache des Aufrufers. */
  wert: string;
  onWert: (wert: string) => void;
  /** Enter, mehrzeilig Strg+Enter. Verlassen, Tab und Klick daneben übernehmen nie (Regel 14). */
  onUebernehmen?: () => void;
  /** Pfeil runter (`1`) und hoch (`-1`), nur einzeilig: etwa durch die Treffer einer Suche. */
  onPfeil?: (richtung: 1 | -1) => void;
  /** Der Grund der Sperre, sichtbar neben dem Etikett. Lesbar und mit Tab erreichbar bleibt es. */
  gesperrt?: string;
  /** Der Grund aus `gesperrt` steht schon an der Taste daneben; hier nennt ihn nur das Vorlesen. */
  grundDaneben?: boolean;
  /**
   * Gerade wird gespeichert, was hier steht: Es nimmt nichts an. Sichtbar sagt es die Speichertaste
   * (`laeuftText`), damit keine Zeile dazukommt; hier nennt es nur das Vorlesen.
   */
  laeuft?: boolean;
  /** Warum das Getippte nicht gilt und was hilft. */
  fehler?: string;
  /** Der Fuß der Akte nennt gerade denselben Grund: Fehlt dort der Platz, genügt er hier (`Akte.css`). */
  grundImFuss?: boolean;
  /** Was hineinpasst, solange nichts darin steht. Es ersetzt nie das Etikett. */
  beispiel?: string;
  /**
   * Womit das Feld vorbelegt ist. Steht es noch unverändert da, wählt der Weg ins Feld es aus: Tippen
   * ersetzt es, ein zweiter Klick setzt die Schreibmarke, um es zu ergänzen.
   */
  vorschlag?: string;
  /** `id` eines Satzes, der dazu dasteht. Das Vorlesen nennt ihn mit dem Feld. */
  hinweis?: string;
  mehrzeilig?: boolean;
  /** In einer Akte ginge mit dem Getippten nichts verloren, etwa eine Suche: Es hält sie nicht. */
  ohneEntwurf?: boolean;
  art?: 'text' | 'zahl' | 'zeit';
}

/** Ein Eingabefeld für Text, ganze Zahl oder Uhrzeit. */
export function Feld({
  name,
  wert,
  onWert,
  onUebernehmen,
  onPfeil,
  gesperrt,
  grundDaneben,
  laeuft,
  fehler,
  grundImFuss,
  beispiel,
  vorschlag,
  hinweis,
  mehrzeilig = false,
  ohneEntwurf,
  art = 'text',
}: FeldProps) {
  const id = useId();
  const begin = useBegin();
  const isNeuImFeld = useRef(false);
  const selectVorschlag = (feld: HTMLInputElement | HTMLTextAreaElement) => {
    if (vorschlag && wert === vorschlag) feld.select();
  };
  const grund = gesperrt || (laeuft ? WIRD_GESPEICHERT : undefined);
  const isGrundSichtbar = Boolean(gesperrt) && !grundDaneben;
  const enter = { mehrzeilig, inZeile: false, istBeruehrung: false };
  const gemeinsam = {
    id,
    className: 'll-feld-eingabe',
    value: wert,
    placeholder: beispiel,
    autoComplete: 'off',
    'aria-invalid': fehler ? true : undefined,
    'data-grund-im-fuss': fehler && grundImFuss ? '' : undefined,
    'aria-describedby':
      [grund && `${id}-grund`, hinweis, fehler && `${id}-fehler`].filter(Boolean).join(' ') ||
      undefined,
    readOnly: Boolean(grund),
    enterKeyHint: onUebernehmen ? enterKeyHintFuer(enter) : undefined,
    onFocus: (e: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => selectVorschlag(e.target),
    // Der Browser setzt die Schreibmarke erst nach dem Fokus und höbe die Auswahl damit auf.
    onPointerDown: (e: MouseEvent) => {
      isNeuImFeld.current = document.activeElement !== e.currentTarget;
    },
    onClick: (e: MouseEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (isNeuImFeld.current) selectVorschlag(e.currentTarget);
      isNeuImFeld.current = false;
    },
    onChange: (e: { target: { value: string } }) => {
      if (!ohneEntwurf) begin();
      onWert(e.target.value);
    },
    onKeyDown: (e: KeyboardEvent) => {
      const pfeil = { ArrowDown: 1, ArrowUp: -1 } as const;
      if (onPfeil && !mehrzeilig && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        e.preventDefault();
        onPfeil(pfeil[e.key]);
        return;
      }
      if (!onUebernehmen) return;
      const isSenden = isSendeTaste(e.nativeEvent, enter);
      // Auch ein gehaltenes Enter schickt kein umgebendes Formular ab.
      if (isSenden || (!mehrzeilig && e.key === 'Enter' && e.repeat)) e.preventDefault();
      if (isSenden && !grund) onUebernehmen();
    },
  };

  return (
    <div className="ll-feld">
      <span className="ll-feld-kopf">
        <label htmlFor={id} className="ll-feld-name">
          {name}
        </label>
        {grund && (
          <span id={`${id}-grund`} className="ll-feld-grund" hidden={!isGrundSichtbar}>
            <IconSchloss /> {grund}
          </span>
        )}
      </span>
      {mehrzeilig ? (
        <textarea {...gemeinsam} rows={3} />
      ) : (
        <input {...gemeinsam} type="text" inputMode={art === 'text' ? undefined : 'numeric'} />
      )}
      {fehler && (
        <span id={`${id}-fehler`} className="ll-feld-fehler" role="alert">
          {fehler}
        </span>
      )}
    </div>
  );
}
