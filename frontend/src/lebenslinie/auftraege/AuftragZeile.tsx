import type { Auftrag } from '../../api/types';
import { Stand, Taste } from '../bausteine';
import { useRuhe } from '../liste/useRuhe';
import { buildAuftragSpalten, type Spalte } from './spalten';
import {
  buildAuftragAngaben,
  buildAuftragStand,
  type StandUhr,
  type ZeilenStand,
} from './zeilenText';
import '../bausteine/NurVorlesen.css';
import './AuftragZeile.css';

/** Was jede Zeile zeigt: wann, was, was es ist und was fehlt. */
export function Zeile({
  zeit,
  text,
  dazu,
  staende,
  spalten,
  isMitTaste,
}: {
  zeit: string;
  text: string;
  dazu: string;
  staende: readonly ZeilenStand[];
  /** In einer breiten Liste rechts daneben, statt der Uhrzeit vorn. */
  spalten: readonly Spalte[];
  /** Wo der nächste Schritt fehlt, sitzt seine Taste: Die Zeile endet davor. */
  isMitTaste: boolean;
}) {
  const gezeigt = isMitTaste
    ? spalten.slice(
        0,
        spalten.findIndex((s) => s.fehlt),
      )
    : spalten;
  return (
    <span className="ll-auftrag">
      <span className="ll-auftrag-zeit">{zeit}</span>
      <span className="ll-auftrag-text">{text}</span>
      <span className="ll-auftrag-dazu">{dazu}</span>
      {staende.length > 0 && (
        <span className="ll-auftrag-stand">
          {staende.map((s) => (
            <Stand key={s.text} art={s.art} inArbeit={s.inArbeit}>
              {s.nebenSpalten === undefined ? (
                s.text
              ) : (
                <>
                  <span className="ll-auftrag-schmal">{s.text}</span>
                  <span className="ll-auftrag-breit">{s.nebenSpalten}</span>
                </>
              )}
            </Stand>
          ))}
        </span>
      )}
      <span className="ll-auftrag-spalten">
        {gezeigt.map((s) => (
          <span key={s.name}>
            {s.text && (
              <>
                <span className="ll-nur-vorlesen">{s.name} </span>
                {s.fehlt ? <Stand art={s.fehlt}>{s.text}</Stand> : s.text}
              </>
            )}
          </span>
        ))}
      </span>
    </span>
  );
}

/** Ein Auftrag als Zeile: wann, was, und was bis wann fehlt. Der ganze Wortlaut steht in der Akte. */
export function AuftragZeile({
  auftrag: a,
  bei,
  uhr,
  isMitTaste = false,
  isWeg = false,
}: {
  auftrag: Auftrag;
  /** Wer ihn übernommen hat: „S3“ oder „mir“. */
  bei?: string;
  uhr: StandUhr;
  isMitTaste?: boolean;
  /** Es gibt ihn hier nicht mehr, aber jemand zielt noch auf die Zeile. Wie er endete, ist nicht geladen. */
  isWeg?: boolean;
}) {
  return (
    <Zeile
      zeit={uhr.zeit(a.erteilt_at)}
      text={a.auftrag_text}
      dazu={buildAuftragAngaben(a, isWeg ? undefined : bei)}
      staende={
        isWeg
          ? [{ art: 'ruhig', text: 'abgeschlossen' }]
          : buildAuftragStand(a, { ...uhr, isInArbeit: bei !== undefined })
      }
      // Wann er endete, ist dann nicht bekannt, und es fehlt auch nichts mehr.
      spalten={buildAuftragSpalten(a, uhr.zeit).map((s) =>
        isWeg && s.fehlt ? { name: s.name, text: '' } : s,
      )}
      isMitTaste={isMitTaste}
    />
  );
}

/**
 * Der nächste Schritt neben der Zeile. Zu sehen ist nur das Verb; vorgelesen wird, woran. Macht jemand
 * anders den Schritt, heißt sie unter dem Finger plötzlich anders: Dann ruht sie kurz und zeigt es.
 */
export function ZeilenTaste({
  an,
  text,
  laeuft,
  ...taste
}: {
  /** „Auftrag 4“. */
  an: string;
  text: string;
  gesperrt?: string;
  laeuft: boolean;
  onClick: () => void;
}) {
  const { isRuhe } = useRuhe(text);
  return (
    <Taste {...taste} laeuft={laeuft || isRuhe}>
      {text} <span className="ll-nur-vorlesen">an {an}</span>
    </Taste>
  );
}
