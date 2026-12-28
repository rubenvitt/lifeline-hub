import { useId, type KeyboardEvent } from 'react';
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
  gesperrt,
  grundDaneben,
  laeuft,
  fehler,
  grundImFuss,
  beispiel,
  hinweis,
  mehrzeilig = false,
  ohneEntwurf,
  art = 'text',
}: FeldProps) {
  const id = useId();
  const begin = useBegin();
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
    onChange: (e: { target: { value: string } }) => {
      if (!ohneEntwurf) begin();
      onWert(e.target.value);
    },
    onKeyDown: (e: KeyboardEvent) => {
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
