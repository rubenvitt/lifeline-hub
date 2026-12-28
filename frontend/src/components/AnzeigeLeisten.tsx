import { useId, type KeyboardEvent, type ReactNode } from 'react';
import { theme } from 'antd';
import { Augenbraue, Segmentleiste, Stapel, type SegmentOption } from './instrument';
import {
  useDichte,
  useHelligkeit,
  useThemeMode,
  type ThemeModus,
} from '../theme/ThemeModeProvider';
import type { Dichte } from '../theme/tokens';
import {
  DARSTELLUNG_OPTIONEN,
  DICHTE_OPTIONEN,
  HELLIGKEIT_OPTIONEN,
} from '../theme/darstellungOptionen';
import { HELLIGKEIT_BODEN_WARNUNG, type Helligkeit } from '../theme/helligkeit';

/** Kennzeichen der Gruppe im Menü: daran findet `BenutzerMenu` sie für Tab (LLH-1642 D2). */
export const ANZEIGE_GRUPPE = 'benutzermenue-anzeige';

/**
 * Höchstbreite der Leisten auf einer Seite (LLH-1730): fünf Helligkeitsstufen im Handschuh-Betrieb
 * brauchen 440 px (LLH-1642 D12), am Desktop liefen sie sonst über die ganze Seite.
 */
export const ANZEIGE_LEISTEN_BREITE = 480;

/**
 * Tasten, die eine Leiste selbst bedient (Segmentleiste: Pfeile, Pos1, Ende; Knopf: Enter,
 * Leertaste). Sie gehen NICHT an das Menü weiter: `rc-menu` zöge sonst den Menüfokus mit, und
 * Enter auf dem Menü schlösse es.
 */
const OWN_KEYS = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'Enter',
  ' ',
]);

const DARSTELLUNG: SegmentOption<ThemeModus>[] = DARSTELLUNG_OPTIONEN.map((o) => ({
  wert: o.wert,
  label: o.titel,
}));
const DICHTE: SegmentOption<Dichte>[] = DICHTE_OPTIONEN.map((o) => ({
  wert: o.wert,
  label: o.titel,
}));

/**
 * Die Gruppe „Umstände“ des Benutzermenüs (LLH-1642, Spec `benutzermenue`; bis LLH-2688 „Anzeige“):
 * Licht, Hand und Helligkeit, mit den Wörtern des Blatts „Umstände“ im neuen Rahmen
 * (`lebenslinie/rahmen/Umstaende.tsx`). Die Nacht bietet nur der neue Rahmen an; ist sie gewählt,
 * steht hier „Dämmerung“. Im neuen Rahmen fehlt die Gruppe im Benutzermenü. Die drei als je eine
 * Segmentleiste in voller Breite, statt elf Einträgen unter drei Überschriften. Der gewählte Wert
 * ist ausgewählt (`aria-checked`); eine Wahl wirkt sofort, das Menü bleibt offen (die Gruppe ist
 * Inhalt eines Gruppentitels, kein `menuitem`, und löst kein `onClick` des Menüs aus).
 *
 * DIE SPERRE WIRD ERKLÄRT, NICHT STUMM WEGGESCHALTET (LFH-397, M16, Spec `bedien-helligkeit`):
 * mit aktiver Warnung nennt das Etikett Boden und Grund, die Stufen darunter sind gesperrt und
 * nennen den Grund, und liegt die Wahl darunter, sagt eine Zeile, was wirkt. Die Wahl selbst bleibt
 * stehen — endet die Warnung, gilt sie wieder.
 *
 * Angebunden über `useThemeMode`/`useDichte`/`useHelligkeit`, NICHT über die Kommandopalette.
 *
 * AUCH AUSSERHALB DES MENÜS (LLH-1730): im Reiter „Umstände“ der Einsatz-Einstellungen und im
 * Profil. Dort trägt der Paneeltitel die Überschrift (`hasTitel={false}`); die Gruppe heißt für
 * Hilfstechnik weiter „Umstände“. Das Abfangen der Tasten schadet dort nicht: die Leisten bedienen
 * dieselben Tasten selbst. Alle Orte lesen dieselben Hooks und zeigen denselben Wert.
 */
export default function AnzeigeLeisten({ hasTitel = true }: { hasTitel?: boolean } = {}) {
  const { token } = theme.useToken();
  const titelId = useId();
  const hinweisId = useId();
  const { modus, setModus } = useThemeMode();
  const { dichte, setDichte } = useDichte();
  const { helligkeit, setHelligkeit, wirksam, warnungAktiv } = useHelligkeit();

  const grund = `Warnung aktiv: mindestens ${HELLIGKEIT_BODEN_WARNUNG} %`;
  // Wirkt eine andere Stufe als die gewählte, nennt eine Zeile unter der Leiste beide; die Leiste
  // verweist darauf (`aria-describedby`), wie früher der Name des Eintrags „(wirkt 80 %)“ trug.
  const hinweis =
    wirksam !== helligkeit ? `Gewählt ${helligkeit} %, wirkt ${wirksam} %` : undefined;
  // Sichtbar steht die Zahl, der zugängliche Name nennt die Einheit („40 %“).
  const helligkeitOptionen: SegmentOption<Helligkeit>[] = HELLIGKEIT_OPTIONEN.map((o) => ({
    wert: o.wert,
    label: String(o.wert),
    name: o.titel,
    gesperrt: warnungAktiv && o.wert < HELLIGKEIT_BODEN_WARNUNG ? grund : undefined,
  }));

  const etikett = { display: 'block', fontSize: token.fontSizeSM, color: token.colorTextSecondary };

  // Das sichtbare Etikett steht über der Leiste; ihren zugänglichen Namen trägt die Leiste selbst
  // (`beschriftung`), damit er nicht mit dem Warnhinweis wechselt.
  function renderLeiste(sichtbar: string, kind: ReactNode, hinweis?: string) {
    return (
      <Stapel abstand="xxs">
        <span style={etikett}>{sichtbar}</span>
        {kind}
        {hinweis && (
          <span id={hinweisId} data-lfh="helligkeit-wirkt" style={etikett}>
            {hinweis}
          </span>
        )}
      </Stapel>
    );
  }

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (OWN_KEYS.has(e.key)) e.stopPropagation();
  }

  return (
    <div
      role="group"
      aria-labelledby={hasTitel ? titelId : undefined}
      aria-label={hasTitel ? undefined : 'Umstände'}
      data-lfh={ANZEIGE_GRUPPE}
      onKeyDown={handleKeyDown}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: token.marginXS,
        padding: `${token.paddingXXS}px 0`,
        color: token.colorText,
      }}
    >
      {hasTitel && <Augenbraue id={titelId}>Umstände</Augenbraue>}
      {renderLeiste(
        'Licht',
        <Segmentleiste
          optionen={DARSTELLUNG}
          wert={modus}
          onWechsel={setModus}
          beschriftung="Licht"
          hasFullWidth
        />,
      )}
      {renderLeiste(
        'Hand',
        <Segmentleiste
          optionen={DICHTE}
          wert={dichte}
          onWechsel={setDichte}
          beschriftung="Hand"
          hasFullWidth
        />,
      )}
      {renderLeiste(
        warnungAktiv
          ? `Helligkeit · mindestens ${HELLIGKEIT_BODEN_WARNUNG} % (Warnung aktiv)`
          : 'Helligkeit',
        <Segmentleiste
          optionen={helligkeitOptionen}
          wert={helligkeit}
          onWechsel={setHelligkeit}
          beschriftung="Helligkeit"
          beschreibungId={hinweis ? hinweisId : undefined}
          hasFullWidth
        />,
        hinweis,
      )}
    </div>
  );
}
