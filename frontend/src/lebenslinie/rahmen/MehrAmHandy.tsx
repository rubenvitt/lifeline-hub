import BenutzerMenu from '../../components/BenutzerMenu';
import { KopfGrundProvider } from '../../components/kopfGrund';
import { Taste } from '../bausteine';
import type { Licht } from './useUmstaende';

interface MehrAmHandyProps {
  licht: Licht;
  funktion: string | null | undefined;
  onSuche: () => void;
  onUmstaende: () => void;
  onSchliessen: () => void;
}

/** Was am Handy im Kopf keinen Platz hat, unten im Modulblatt: Suche, Umstände, eigene Stelle. */
export function MehrAmHandy({
  licht,
  funktion,
  onSuche,
  onUmstaende,
  onSchliessen,
}: MehrAmHandyProps) {
  return (
    <>
      <Taste onClick={onSuche}>Suchen</Taste>
      <Taste onClick={onUmstaende}>Umstände</Taste>
      <KopfGrundProvider value={licht === 'tag' ? 'hell' : 'dunkel'}>
        <BenutzerMenu
          funktion={funktion}
          hasUmstaende={false}
          hilfeDaneben
          hilfeZurSeite
          inNavigation
          onVorHilfe={onSchliessen}
        />
      </KopfGrundProvider>
    </>
  );
}
