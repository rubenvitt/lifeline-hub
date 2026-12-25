import { useId, type KeyboardEvent } from 'react';
import { enterKeyHintFuer, isSendeTaste } from '../../components/enterVertrag';
import { IconSchloss } from '../../icons';
import { useBegin } from './akteEntwurf';
import './Feld.css';

interface FeldProps {
  /** Etikett, immer sichtbar. */
  name: string;
  /** Das Getippte, wie es dasteht; Prüfen und Lesen ist Sache des Aufrufers. */
  wert: string;
  onWert: (wert: string) => void;
  /** Enter, mehrzeilig Strg+Enter. Verlassen, Tab und Klick daneben übernehmen nie (Regel 14). */
  onUebernehmen?: () => void;
  /** Der Grund der Sperre, sichtbar neben dem Etikett. Lesbar und mit Tab erreichbar bleibt es. */
  gesperrt?: string;
  /** Warum das Getippte nicht gilt und was hilft. */
  fehler?: string;
  mehrzeilig?: boolean;
  art?: 'text' | 'zahl' | 'zeit';
}

/** Ein Eingabefeld für Text, ganze Zahl oder Uhrzeit. */
export function Feld({
  name,
  wert,
  onWert,
  onUebernehmen,
  gesperrt,
  fehler,
  mehrzeilig = false,
  art = 'text',
}: FeldProps) {
  const id = useId();
  const begin = useBegin();
  const enter = { mehrzeilig, inZeile: false, istBeruehrung: false };
  const gemeinsam = {
    id,
    className: 'll-feld-eingabe',
    value: wert,
    autoComplete: 'off',
    'aria-invalid': fehler ? true : undefined,
    'aria-describedby':
      [gesperrt && `${id}-grund`, fehler && `${id}-fehler`].filter(Boolean).join(' ') || undefined,
    readOnly: Boolean(gesperrt),
    enterKeyHint: onUebernehmen ? enterKeyHintFuer(enter) : undefined,
    onChange: (e: { target: { value: string } }) => {
      begin();
      onWert(e.target.value);
    },
    onKeyDown: (e: KeyboardEvent) => {
      if (!onUebernehmen) return;
      const isSenden = isSendeTaste(e.nativeEvent, enter);
      // Auch ein gehaltenes Enter schickt kein umgebendes Formular ab.
      if (isSenden || (!mehrzeilig && e.key === 'Enter' && e.repeat)) e.preventDefault();
      if (isSenden && !gesperrt) onUebernehmen();
    },
  };

  return (
    <div className="ll-feld">
      <span className="ll-feld-kopf">
        <label htmlFor={id} className="ll-feld-name">
          {name}
        </label>
        {gesperrt && (
          <span id={`${id}-grund`} className="ll-feld-grund">
            <IconSchloss /> {gesperrt}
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
