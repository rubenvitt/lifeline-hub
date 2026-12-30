import { useHelligkeit, useThemeMode } from '../../theme/ThemeModeProvider';
import type { Helligkeit } from '../../theme/helligkeit';

export type Licht = 'tag' | 'daemmerung' | 'nacht';
export type Hand = 'maus' | 'hand' | 'handschuh';

type Dichte = ReturnType<typeof useThemeMode>['dichte'];

const HAND: Record<Dichte, Hand> = {
  kompakt: 'maus',
  komfortabel: 'hand',
  handschuh: 'handschuh',
};

const DICHTE: Record<Hand, Dichte> = {
  maus: 'kompakt',
  hand: 'komfortabel',
  handschuh: 'handschuh',
};

interface Umstaende {
  /** Das Licht dieses Geräts; folgt es dem System, das gerade wirksame. */
  licht: Licht;
  /** Das Licht folgt dem Gerät („System“ im alten Menü), niemand hat eines gewählt. */
  isLichtVomGeraet: boolean;
  hand: Hand;
  /** Die gewählte Helligkeit. */
  helligkeit: Helligkeit;
  /** Was am Schirm wirkt: die Wahl, bei offenem Alarm mindestens der Boden. */
  helligkeitWirksam: Helligkeit;
  /** Ein Alarm oder eine Warnung ist offen (`useWarnsperre`), der Boden gilt. */
  hasBoden: boolean;
  setLicht: (licht: Licht) => void;
  setHand: (hand: Hand) => void;
  setHelligkeit: (helligkeit: Helligkeit) => void;
}

/**
 * Licht, Hand und Helligkeit dieses Geräts. Kein eigener Speicher: Es sind Darstellung, Dichte und
 * Helligkeit des `ThemeModeProvider`, die auch das alte Benutzermenü liest und schreibt.
 *
 * Wer einen offenen Alarm kennt, meldet ihn mit `useWarnsperre(offen)`; mehrere Quellen gelten
 * nebeneinander.
 */
export function useUmstaende(): Umstaende {
  const { modus, effektiv, nacht, setModus, chooseNacht, dichte, setDichte } = useThemeMode();
  const { helligkeit, setHelligkeit, wirksam, warnungAktiv } = useHelligkeit();
  return {
    licht: effektiv === 'light' ? 'tag' : nacht ? 'nacht' : 'daemmerung',
    isLichtVomGeraet: modus === 'system',
    hand: HAND[dichte],
    helligkeit,
    helligkeitWirksam: wirksam,
    hasBoden: warnungAktiv,
    setLicht: (licht) => {
      if (licht === 'nacht') chooseNacht();
      else setModus(licht === 'tag' ? 'light' : 'dark');
    },
    setHand: (hand) => setDichte(DICHTE[hand]),
    setHelligkeit,
  };
}

/** Alte Seiten kennen keine Nacht. Der Rahmen bleibt dort bei Dämmerung, damit nichts blendet. */
export function lichtImRahmen(licht: Licht, isAlteSeite: boolean): Licht {
  return isAlteSeite && licht === 'nacht' ? 'daemmerung' : licht;
}
