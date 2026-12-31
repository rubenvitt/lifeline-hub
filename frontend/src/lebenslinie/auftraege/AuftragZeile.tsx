import type { Auftrag, BefehlKopf } from '../../api/types';
import { Stand, Taste } from '../bausteine';
import {
  auftragName,
  buildAuftragAngaben,
  buildAuftragStand,
  buildBefehlStand,
  type StandUhr,
  type ZeilenStand,
} from './zeilenText';
import '../bausteine/NurVorlesen.css';
import './AuftragZeile.css';

function Zeile({
  zeit,
  text,
  dazu,
  staende,
}: {
  zeit: string;
  text: string;
  dazu: string;
  staende: readonly ZeilenStand[];
}) {
  return (
    <span className="ll-auftrag">
      <span className="ll-auftrag-zeit">{zeit}</span>
      <span className="ll-auftrag-text">{text}</span>
      <span className="ll-auftrag-dazu">{dazu}</span>
      {staende.length > 0 && (
        <span className="ll-auftrag-stand">
          {staende.map((s) => (
            <Stand key={s.text} art={s.art} inArbeit={s.inArbeit}>
              {s.text}
            </Stand>
          ))}
        </span>
      )}
    </span>
  );
}

/** Ein Auftrag als Zeile: wann, was, und was bis wann fehlt. Der ganze Wortlaut steht in der Akte. */
export function AuftragZeile({
  auftrag: a,
  bei,
  uhr,
  isWeg = false,
}: {
  auftrag: Auftrag;
  /** Wer ihn übernommen hat: „S3“ oder „mir“. */
  bei?: string;
  uhr: StandUhr;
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
    />
  );
}

/** Der nächste Schritt neben der Zeile. Zu sehen ist nur das Verb; vorgelesen wird, woran. */
export function ZeilenTaste({
  auftrag: a,
  text,
  ...taste
}: {
  auftrag: Auftrag;
  text: string;
  gesperrt?: string;
  laeuft: boolean;
  onClick: () => void;
}) {
  return (
    <Taste {...taste}>
      {text} <span className="ll-nur-vorlesen">an {auftragName(a)}</span>
    </Taste>
  );
}

/** Ein schriftlicher Befehl; seine Zeile führt auf seine eigene Seite. */
export function BefehlZeile({ befehl: b, uhr }: { befehl: BefehlKopf; uhr: StandUhr }) {
  return (
    <Zeile
      zeit={uhr.zeit(b.freigegeben_at ?? b.erstellt_at)}
      text={b.titel}
      dazu={b.version > 1 ? `Einsatzbefehl, Fassung ${b.version}` : 'Einsatzbefehl'}
      staende={[buildBefehlStand(b, uhr)]}
    />
  );
}
