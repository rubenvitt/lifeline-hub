import { eingaengeName, eingaengeZahlText } from '../../alarm/eingaenge';
import { useBenachrichtigungVerlauf } from '../../alarm/useBenachrichtigungVerlauf';
import { isNichtGeladen } from '../../api/abrufZustand';
import { IconGlocke, IconGlockeAus, IconPosteingang } from '../../icons';
import type { BlattArt } from './Blatt';
import { BlattKnopf } from './BlattKnopf';
import { useAlarmeImRahmen, type AlarmeImRahmen } from './AlarmeContext';
import { BEARBEITER_UNBEKANNT, WARNSTAND_UNBEKANNT } from './AlarmSatz';
import type { Alarme, AlarmZustand } from './useAlarme';
import './AlarmZeichen.css';

type Stand = 'ruhe' | 'offen' | 'uebernommen' | 'unbekannt';

const NICHT_AKTUELL = 'Stand nicht aktuell';

/** Was am Stand fehlt. */
const FEHLT: Record<Exclude<AlarmZustand, 'aktuell'>, string> = {
  laedt: 'lädt noch',
  nichtGeladen: 'nicht abrufbar',
  alt: NICHT_AKTUELL,
  warnstandUnbekannt: WARNSTAND_UNBEKANNT,
};

/** Eine Zahl, für die niemand einsteht, trägt ein Fragezeichen; allein steht es statt „keine“. */
const zahlOhneGewaehr = (zahl: number) => `${zahl > 0 ? eingaengeZahlText(zahl) : ''}?`;

/** Stand, sichtbare Zahl und Wortlaut. Eine Zahl oder Ruhe steht nur da, wenn sie stimmt. */
function readStand({ offen, zahl, zustand }: Alarme): [stand: Stand, zahl: string, wort: string] {
  if (zahl > 0) {
    // Über der Obergrenze der Abfrage kennt niemand jeden einzelnen: Dann gilt der lautere Stand.
    const hatJeder = zahl === offen.length && offen.every((a) => a.uebernahme);
    const stand = hatJeder ? 'uebernommen' : 'offen';
    const isUnbekannt = offen.some((a) => a.isBearbeiterUnbekannt);
    const wer = hatJeder ? ', übernommen' : isUnbekannt ? `, ${BEARBEITER_UNBEKANNT}` : '';
    if (zustand === 'aktuell') return [stand, eingaengeZahlText(zahl), `${zahl} offen${wer}`];
    // Fehlt nur der Warnstand, gilt die Liste selbst, auch wer die Alarme hat. Solange er lädt, sagt es
    // der Name; „?“ heißt gestört, nicht unterwegs.
    if (zustand === 'laedt')
      return [stand, eingaengeZahlText(zahl), `${zahl} offen${wer}, ${FEHLT.laedt}`];
    const rest =
      zustand === 'warnstandUnbekannt' ? `${wer}, ${WARNSTAND_UNBEKANNT}` : `, ${NICHT_AKTUELL}`;
    return [stand, zahlOhneGewaehr(zahl), `${zahl} offen${rest}`];
  }
  if (zustand === 'aktuell') return ['ruhe', '', 'keiner offen'];
  if (zustand === 'laedt') return ['ruhe', '—', 'lädt'];
  return ['unbekannt', '?', FEHLT[zustand]];
}

/** Dasselbe für die Eingänge: Zahl und Name der Taste. */
function readEingaenge(
  { hinweise, isAlt }: Pick<AlarmeImRahmen, 'hinweise' | 'isAlt'>,
  verlauf: ReturnType<typeof useBenachrichtigungVerlauf>,
): [zahl: string, name: string] {
  const zahl = (verlauf.data?.ungelesen ?? 0) + hinweise.length;
  const name = zahl > 0 ? eingaengeName(zahl) : 'Eingänge';
  if (isNichtGeladen(verlauf)) return [zahlOhneGewaehr(zahl), `${name}, nicht abrufbar`];
  if (isAlt(verlauf)) return [zahlOhneGewaehr(zahl), `${name}, ${NICHT_AKTUELL}`];
  if (zahl === 0 && !verlauf.data) return ['—', 'Eingänge, lädt'];
  return [eingaengeZahlText(zahl), eingaengeName(zahl)];
}

interface AlarmZeichenProps {
  einsatzId: number;
  isOffen: boolean;
  onBlatt: (art: BlattArt, knopf: HTMLElement) => void;
}

/**
 * Alarme und Eingänge im Kopf; beide öffnen dasselbe Blatt. Gefüllt heißt: Mindestens einen Alarm
 * hat niemand (Regel 22). „Gesehen“ ändert daran nichts.
 */
export function AlarmZeichen({ einsatzId, isOffen, onBlatt }: AlarmZeichenProps) {
  const alarme = useAlarmeImRahmen();
  const verlauf = useBenachrichtigungVerlauf(einsatzId);
  const [stand, zahl, wort] = readStand(alarme);
  const { isStumm, status } = alarme.ton;
  const ton = isStumm ? ', Ton stumm' : status === 'blockiert' ? ', Ton gesperrt' : '';
  const [eingangszahl, eingangsname] = readEingaenge(alarme, verlauf);
  const knopf = {
    art: 'alarme' as const,
    klasse: 'll-kopf-taste ll-alarmzeichen',
    isOffen,
    onUmschalten: (k: HTMLElement) => onBlatt('alarme', k),
  };

  return (
    <>
      <BlattKnopf {...knopf} stand={stand} name={`Alarme, ${wort}${ton}`}>
        {ton ? <IconGlockeAus /> : <IconGlocke />}
        {stand !== 'ruhe' && <span className="ll-alarmzeichen-wort">Alarme</span>}
        <span>{zahl}</span>
      </BlattKnopf>
      <BlattKnopf
        {...knopf}
        stand={eingangszahl === '?' ? 'unbekannt' : undefined}
        name={eingangsname}
      >
        <IconPosteingang />
        {/\d/.test(eingangszahl) && <span className="ll-alarmzeichen-wort">Eingänge</span>}
        <span>{eingangszahl}</span>
      </BlattKnopf>
    </>
  );
}
