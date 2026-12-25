import { eingaengeName, eingaengeZahlText } from '../../alarm/eingaenge';
import { useBenachrichtigungVerlauf } from '../../alarm/useBenachrichtigungVerlauf';
import { geladeneDaten, isNichtGeladen } from '../../api/abrufZustand';
import { IconGlocke, IconGlockeAus, IconPosteingang } from '../../icons';
import type { BlattArt } from './Blatt';
import { BlattKnopf } from './BlattKnopf';
import { useAlarmeImRahmen } from './AlarmeContext';
import type { Alarme } from './useAlarme';
import './AlarmZeichen.css';

type Stand = 'ruhe' | 'offen' | 'uebernommen' | 'unbekannt';

/** Stand, sichtbare Zahl und Wortlaut. Eine Zahl oder Ruhe steht nur da, wenn sie stimmt. */
function readStand({ offen, zahl, zustand }: Alarme): [stand: Stand, zahl: string, wort: string] {
  if (zahl > 0) {
    // Über der Obergrenze der Abfrage kennt niemand jeden einzelnen: Dann gilt der lautere Stand.
    const hatJeder = zahl === offen.length && offen.every((a) => a.uebernahme);
    const wort = `${zahl} offen${hatJeder ? ', übernommen' : ''}`;
    const alt = zustand === 'aktuell' ? '' : ', Stand nicht aktuell';
    return [hatJeder ? 'uebernommen' : 'offen', eingaengeZahlText(zahl), wort + alt];
  }
  if (zustand === 'aktuell') return ['ruhe', '', 'keiner offen'];
  if (zustand === 'laedt') return ['ruhe', '—', 'lädt'];
  return ['unbekannt', '?', zustand === 'alt' ? 'Stand nicht aktuell' : 'nicht abrufbar'];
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
  const eingaenge = (verlauf.data?.ungelesen ?? 0) + alarme.hinweise.length;
  const [eingangszahl, eingangswort] =
    eingaenge > 0 || geladeneDaten(verlauf)
      ? [eingaengeZahlText(eingaenge), eingaengeName(eingaenge)]
      : isNichtGeladen(verlauf)
        ? ['?', 'Eingänge, nicht abrufbar']
        : ['—', 'Eingänge, lädt'];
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
        name={eingangswort}
      >
        <IconPosteingang />
        {eingaenge > 0 && <span className="ll-alarmzeichen-wort">Eingänge</span>}
        <span>{eingangszahl}</span>
      </BlattKnopf>
    </>
  );
}
