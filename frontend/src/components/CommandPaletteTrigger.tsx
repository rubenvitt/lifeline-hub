import { IconLupe } from '../icons';
import type { CSSProperties } from 'react';
import { Button, theme } from 'antd';
import { useCommandPalette } from '../command-palette/CommandPaletteProvider';
import { farbenDunkel, rahmenFarben, schriftskala } from '../theme/tokens';
import { useKopfFarbe } from './kopfGrund';
import Tastenkuerzel from './Tastenkuerzel';
import { useViewport } from './useViewport';
import './CommandPaletteTrigger.css';

const TREFFLAECHE = 48;

/**
 * Trefffläche der Lupe: der A1-Boden, in `handschuh` die Steuerhöhe (LFH-460). Auch das
 * Suchfeld ab `lg` schrumpft nie darunter (LLH-1726: dort wird es zur Lupe, bevor der Einsatzname
 * kürzt; `kopfRasterSpalten` in `Kopfleiste.tsx`).
 */
export function suchTrefflaeche(token: { controlHeight: number }): number {
  return Math.max(TREFFLAECHE, token.controlHeight);
}

/** Größte Breite des Suchfelds in der Kommandoleiste (Neuentwurf, `shell.dc.html`). */
const SUCHFELD_MAX_BREITE = 520;

/**
 * Sichtbarer Text im Suchfeld. „Koordinate" aus dem Entwurf steht bewusst NICHT darin: die
 * Palette kann eine Koordinate heute nicht auf einen Kartenausschnitt abbilden
 * (`lagekartePfad` kennt keinen Mittelpunkt), und ein Feld, das eine Suche verspricht, die es
 * nicht gibt, ist schlechter als eines, das sie verschweigt.
 */
export const SUCHFELD_TEXT = 'Modul, Einheit, Meldung …';

/** Sichtbares Kürzel für den globalen Suchzugang. */
export function suchKuerzelFuerUserAgent(userAgent: string): string {
  return /Mac|iPhone|iPad|iPod/.test(userAgent) ? '⌘K' : 'Strg+K';
}

/**
 * Stil des Auslösers in Suchfeld-Gestalt (ab `lg`) — rein und exportiert, damit die
 * Zusicherung über die Dichtestufen ohne Rendern prüfbar ist (Muster `bedienzielStil`).
 *
 * ZWEI Angaben (LFH-365): `minHeight` aus `controlHeight` (30 / 48 / 72) plus Polsterung.
 * Grund `flaeche2`, Rahmen `linieStark` — beides Nachtwerte, weil die Kommandoleiste in
 * beiden Modi dunkel ist. Der Rahmen ist hier DEKORATION: das Ziel ist über Grund, Icon
 * und Text erkennbar, nicht allein über die Linie (WCAG 1.4.11 zielt auf die
 * identifizierende Grafik).
 */
export function suchfeldStil(
  token: { controlHeight: number; paddingSM: number; paddingXS: number },
  farbe: (dunkel: string) => string = (dunkel) => dunkel,
): CSSProperties {
  return {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: token.paddingSM,
    width: '100%',
    maxWidth: SUCHFELD_MAX_BREITE,
    minHeight: token.controlHeight,
    padding: `${token.paddingXS}px ${token.paddingSM}px`,
    background: farbe(rahmenFarben.feld),
    border: `1px solid ${farbe(farbenDunkel.linieStark)}`,
    color: farbe(rahmenFarben.gedaempft),
    fontSize: schriftskala.textKlein.groesse,
    textAlign: 'left',
    boxShadow: 'none',
  };
}

/**
 * Einheitlicher Zugang zur Kommandopalette in beiden Kopfzeilen.
 *
 * Ab `lg` in Suchfeld-Gestalt (Neuentwurf): Suchicon, Hinweistext, Kürzelmarke. Es BLEIBT
 * ein Knopf — die Palette ist ein Dialog mit eigenem Eingabefeld, ein zweites Eingabefeld im
 * Kopf wäre ein zweiter Ort derselben Eingabe. Der zugängliche Name bleibt „Suchen": der
 * Hinweistext ist Beiwerk, und an „Suchen" hängen die Abfragen der e2e-Suiten.
 *
 * Unterhalb von `lg` nur das Icon; die A1-Trefffläche bleibt der Mindestwert. Die
 * Handschuh-Stufe darf darüber wachsen (LFH-460), weil dies der sichtbare Suchzugang ist.
 */
export default function CommandPaletteTrigger() {
  const { toggle } = useCommandPalette();
  const { token } = theme.useToken();
  const farbe = useKopfFarbe();
  const { abBreite, istBeruehrung } = useViewport();
  const breit = abBreite('lg');
  const trefflaeche = suchTrefflaeche(token);
  const kuerzel = suchKuerzelFuerUserAgent(
    typeof navigator === 'undefined' ? '' : navigator.userAgent,
  );

  if (!breit) {
    return (
      <Button
        type="text"
        data-lfh="suche-ausloeser"
        aria-label="Suchen"
        aria-keyshortcuts={kuerzel === '⌘K' ? 'Meta+K' : 'Control+K'}
        icon={<IconLupe size={20} />}
        onClick={(e) => toggle(e.currentTarget)}
        style={{
          color: farbe(rahmenFarben.text),
          flexShrink: 0,
          width: trefflaeche,
          height: trefflaeche,
          minWidth: trefflaeche,
          minHeight: trefflaeche,
        }}
      />
    );
  }

  return (
    <Button
      type="text"
      data-lfh="suche-ausloeser"
      aria-label="Suchen"
      aria-keyshortcuts={kuerzel === '⌘K' ? 'Meta+K' : 'Control+K'}
      onClick={(e) => toggle(e.currentTarget)}
      className="kopf-suchfeld"
      // Die Trefffläche als Boden: wird die Suchzelle schmal, bleibt die Lupe (LLH-1726).
      style={{ ...suchfeldStil(token, farbe), minWidth: trefflaeche }}
    >
      <span aria-hidden="true" style={{ display: 'inline-flex', flexShrink: 0 }}>
        <IconLupe size={15} />
      </span>
      {/* Eine Flex-Zeile, kein Fragment: JSX verschluckt den Zeilenumbruch zwischen zwei
          Elementen ersatzlos — so stand bis zum 08.08.2026 „Suchen⌘K" in einem Zug. */}
      <span
        className="kopf-suchfeld-text"
        style={{
          flex: 1,
          minWidth: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {SUCHFELD_TEXT}
      </span>
      {/* Am Touch-Gerät verspricht das Feld keine Taste (LLH-1726, Spec `kopfleiste`); mit
          angesteckter Tastatur wirkt das Kürzel trotzdem (`aria-keyshortcuts`). */}
      {!istBeruehrung && (
        <Tastenkuerzel
          aria-hidden
          className="kopf-suchfeld-text"
          style={{ color: farbe(rahmenFarben.gedaempft) }}
        >
          {kuerzel}
        </Tastenkuerzel>
      )}
    </Button>
  );
}
