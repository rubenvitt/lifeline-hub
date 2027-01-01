import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { handleLinkKlick } from '../../routing/linkModifier';
import { IconMenue, IconSchloss } from '../../icons';
import { blattId } from './Blatt';
import { BlattKnopf } from './BlattKnopf';
import type { Bereich, BereichKey } from './navigation';
import { useBlattRiegel } from './useBlattRiegel';
import { useReihe } from './useReihe';
import './Bereiche.css';

interface BereicheProps {
  bereiche: readonly Bereich[];
  aktuell: BereichKey;
  /** Am Rechner im Kopf, darunter als Leiste am unteren Rand, dort mit Zeichen. */
  ort: 'kopf' | 'unten';
  /** Am Handy passt „Kommunikation“ nicht in ein Fünftel der Breite. */
  isKurz?: boolean;
  /** Das Modulblatt ist offen, und zwar für diesen Bereich. */
  offen: BereichKey | null;
  onNavigate: (pfad: string) => void;
  onBlatt: (knopf: HTMLElement, bereich: BereichKey) => void;
}

/** Unten neben dem Zeichen: Vor dem Wort nähme es ihm die Breite, „Kommunik.“ ragte hinaus. */
const Schloss = () => (
  <span className="ll-bereich-schloss">
    <IconSchloss />
  </span>
);

const KURZ: Partial<Record<BereichKey, string>> = { kommunikation: 'Kommunik.' };

/**
 * Die fünf Bereiche. Ein Griff führt in das zuletzt benutzte Modul, ein zweiter auf den aktuellen
 * Bereich öffnet das Modulblatt, ebenso Pfeil runter. Ohne freies Modul bleibt ein Bereich mit
 * Schloss stehen; der Grund steht im Blatt.
 */
export function Bereiche({
  bereiche,
  aktuell,
  ort,
  isKurz = false,
  offen,
  onNavigate,
  onBlatt,
}: BereicheProps) {
  const { reihe, glied } = useReihe(
    bereiche.findIndex((b) => b.key === aktuell),
    bereiche.length,
  );
  const riegel = useBlattRiegel(offen !== null);
  const zuletzt = useRef<BereichKey>(null);
  /**
   * Der zweite Klick eines Doppelklicks trifft schon den aktuellen Bereich und öffnet nichts. Ein
   * anderer Bereich ist ein neuer Griff und geht sofort.
   */
  const press = (bereich: BereichKey, isBlatt: boolean, aktion: () => void) => {
    if (zuletzt.current === bereich && riegel.gesperrt()) return;
    zuletzt.current = bereich;
    riegel.angefragt(isBlatt && offen !== bereich);
    aktion();
  };
  return (
    <nav className={`ll-bereiche ll-bereiche-${ort}`} aria-label="Bereiche" {...reihe}>
      {bereiche.map((bereich, i) => {
        const isAktuell = bereich.key === aktuell;
        const isGesperrt = bereich.pfad === null;
        const Icon = isAktuell ? bereich.icon.gefuellt : bereich.icon.umriss;
        return (
          <a
            key={bereich.key}
            className="ll-bereich"
            href={bereich.pfad ?? undefined}
            role={isGesperrt ? 'button' : undefined}
            aria-label={bereich.text}
            aria-current={isAktuell ? 'true' : undefined}
            aria-description={isGesperrt ? 'kein Modul freigegeben' : undefined}
            aria-expanded={isAktuell || isGesperrt ? offen === bereich.key : undefined}
            aria-controls={isAktuell || isGesperrt ? blattId('module') : undefined}
            data-ll-oeffnet={isAktuell || isGesperrt ? 'module' : undefined}
            {...glied(i)}
            onClick={(e) => {
              const knopf = e.currentTarget;
              if (isGesperrt) press(bereich.key, true, () => onBlatt(knopf, bereich.key));
              else
                handleLinkKlick(e, () =>
                  press(bereich.key, isAktuell, () =>
                    isAktuell ? onBlatt(knopf, bereich.key) : onNavigate(bereich.pfad!),
                  ),
                );
            }}
            onKeyDown={(e: KeyboardEvent<HTMLElement>) => {
              const opens = e.key === 'ArrowDown' && offen !== bereich.key;
              // Ein Link ohne Adresse kennt weder Enter noch Leertaste.
              if (!opens && !(isGesperrt && (e.key === 'Enter' || e.key === ' '))) return;
              e.preventDefault();
              onBlatt(e.currentTarget, bereich.key);
            }}
          >
            {ort === 'unten' && (
              <span className="ll-bereich-zeichen">
                <Icon />
                {isGesperrt && <Schloss />}
              </span>
            )}
            <span className="ll-bereich-text">
              {isGesperrt && ort === 'kopf' && <IconSchloss />}
              {(isKurz && KURZ[bereich.key]) || bereich.text}
            </span>
          </a>
        );
      })}
    </nav>
  );
}

interface BereicheAmHandschuhProps {
  /** Adresse des Überblicks; `null`, wenn er gesperrt oder ausgeblendet ist. */
  ueberblick: { pfad: string; isAktuell: boolean } | null;
  bereiche: readonly Bereich[];
  aktuell: BereichKey;
  isOffen: boolean;
  onNavigate: (pfad: string) => void;
  onBlatt: (knopf: HTMLElement) => void;
  /** „Eintragen“ steht zwischen beiden. */
  children?: ReactNode;
}

/** Handy mit Handschuh: Fünf Ziele zu 72 px passen nicht nebeneinander, es bleiben zwei. */
export function BereicheAmHandschuh({
  ueberblick,
  bereiche,
  aktuell,
  isOffen,
  onNavigate,
  onBlatt,
  children,
}: BereicheAmHandschuhProps) {
  const fuehrung = bereiche.find((b) => b.key === 'fuehrung')!.icon;
  const Icon = ueberblick?.isAktuell ? fuehrung.gefuellt : fuehrung.umriss;
  return (
    <nav className="ll-bereiche ll-bereiche-unten" aria-label="Bereiche">
      {ueberblick && (
        <a
          className="ll-bereich"
          href={ueberblick.pfad}
          aria-current={ueberblick.isAktuell ? 'page' : undefined}
          onClick={(e) => handleLinkKlick(e, () => onNavigate(ueberblick.pfad))}
        >
          <Icon />
          <span className="ll-bereich-text">Überblick</span>
        </a>
      )}
      {children}
      <BlattKnopf
        art="module"
        klasse="ll-bereich"
        isOffen={isOffen}
        name={`Bereiche, jetzt ${bereiche.find((b) => b.key === aktuell)!.text}`}
        onUmschalten={onBlatt}
      >
        <IconMenue />
        <span className="ll-bereich-text">Bereiche</span>
      </BlattKnopf>
    </nav>
  );
}
