import { useId, type CSSProperties, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { IconChevronRechts, IconLkw, type Icon } from '../icons';
import './seitenAnfang.css';

/** Ein Einstieg der Startfläche: eine Handlung, die die leere Menge füllt. */
export interface SeitenAnfangEinstieg {
  /** Verb und Sache, wie der Knopf im Seitenkopf („Aus dem Lager disponieren“). */
  label: string;
  icon: Icon;
  /**
   * Was für diesen Weg bereitsteht, aus einer vorhandenen Quelle (Lager, Vorlagen, Stamm). `null`:
   * die Quelle ist noch nicht da oder gescheitert, es steht „—“. Ohne Angabe keine Zahl.
   */
  zahl?: number | null;
  /** Das Wort hinter der Zahl („Posten im Lager“). */
  zahlWort?: string;
  /** Zielpfad aus `routing/deeplinks.ts`; sonst `onClick`. */
  pfad?: string;
  onClick?: () => void;
  /**
   * Grund, warum genau dieser Weg gesperrt ist (etwa ein anderes Modul ohne Schreibrecht). Er steht
   * sichtbar unter der Kachel, nie nur im Tooltip.
   */
  gesperrt?: string | null;
}

/** Was schon unterwegs ist, ehe die Menge sich füllt (zugesagte Nachforderungen). */
export interface SeitenAnfangUnterwegs {
  zahl: number;
  /** Wort hinter der Zahl, in Ein- und Mehrzahl vom Aufrufer gewählt („Nachforderungen erwartet“). */
  wort: string;
  aktion: { label: string; pfad?: string; onClick?: () => void };
}

interface SeitenAnfangProps {
  /** Was hier noch nicht ist („Noch kein Material im Einsatz“). */
  titel: string;
  /**
   * Ein bis drei Wege, der erste ist der Hauptweg (blaue Kante). Die Einzahl des Hauptwegs steckt
   * in der Reihenfolge, nicht in einer Prüfung zur Laufzeit.
   */
  einstiege: readonly [SeitenAnfangEinstieg, ...SeitenAnfangEinstieg[]];
  /**
   * Grund, warum hier niemand füllen darf (Schreibrecht): alle Kacheln stehen gesperrt, der Grund
   * einmal darunter. Tragen alle Wege dieselbe eigene Sperre (etwa „Einsatz abgeschlossen“ auf einer
   * Seite, deren Wege in verschiedene Module schreiben), steht sie ebenso nur einmal.
   */
  gesperrt?: string | null;
  unterwegs?: SeitenAnfangUnterwegs | null;
}

/**
 * Startfläche einer leeren Liste (LLH-2640, Variante A): statt „Noch nichts“ über leeren
 * Spaltenköpfen und Nullzählern die zwei, drei Wege, die die Liste im Einsatz wirklich füllen,
 * jeder mit der Zahl dessen, was dafür bereitsteht. Darunter, was schon unterwegs ist.
 *
 * Die Zahlen kommen aus Quellen, die die Seite ohnehin lädt; eine unbekannte steht als „—“, nie
 * als 0. Die Knöpfe des Seitenkopfs bleiben, die Fläche verdoppelt sie bewusst: der Kopf ist der
 * Weg für die gefüllte Liste, die Fläche der für den Anfang.
 *
 * Steht nur, solange die GESAMTMENGE leer ist (`Datensicht`, Prop `anfang`); leert erst ein
 * Filter die Liste, bleibt es beim Filter-Leerzustand. **Kein `role`** wie `SeitenLeer`: die
 * Region gehört der `Datensicht`. Breite über eine Container-Abfrage: unter 560 px stehen die
 * Kacheln als Zeilen (Handschirm, schmale Spalte).
 */
export function SeitenAnfang({
  titel,
  einstiege,
  gesperrt = null,
  unterwegs = null,
}: SeitenAnfangProps) {
  const navigate = useNavigate();
  const grundId = useId();
  const alleGesperrt = gesperrt ?? gemeinsameSperre(einstiege);
  const gehe = (ziel: { pfad?: string; onClick?: () => void }) =>
    ziel.onClick ?? (ziel.pfad != null ? () => void navigate(ziel.pfad!) : undefined);
  return (
    <div className="lfh-anfang" data-lfh="seiten-anfang">
      <div className="lfh-anfang__flaeche">
        <h2 className="lfh-anfang__titel">
          <span className="lfh-anfang__marke" aria-hidden />
          {titel}
        </h2>
        <div
          className="lfh-anfang__kacheln"
          style={{ '--lfh-anfang-spalten': einstiege.length } as CSSProperties}
        >
          {einstiege.map((e, i) => (
            <Kachel
              key={e.label}
              einstieg={e}
              haupt={i === 0}
              sperre={alleGesperrt ?? e.gesperrt ?? null}
              grundId={alleGesperrt != null ? grundId : `${grundId}-${i}`}
              eigenerGrund={alleGesperrt == null && e.gesperrt != null}
              onClick={gehe(e)}
            />
          ))}
        </div>
        {alleGesperrt != null && (
          <div id={grundId} className="lfh-anfang__grund lfh-anfang__grund--alle">
            {alleGesperrt}
          </div>
        )}
        {unterwegs != null && unterwegs.zahl > 0 && (
          <div className="lfh-anfang__unterwegs" data-lfh="seiten-anfang-unterwegs">
            <span className="lfh-anfang__unterwegs-bild" aria-hidden>
              <IconLkw size={20} />
            </span>
            <span>
              <span className="lfh-anfang__unterwegs-zahl">{unterwegs.zahl}</span> {unterwegs.wort}
            </span>
            <button
              type="button"
              className="lfh-anfang__unterwegs-aktion"
              onClick={gehe(unterwegs.aktion)}
            >
              {unterwegs.aktion.label}
              <IconChevronRechts size={14} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/** Die Sperre, die jeder Weg gleich trägt; sonst `null` (dann nennt jede Kachel ihre eigene). */
function gemeinsameSperre(einstiege: readonly SeitenAnfangEinstieg[]): string | null {
  const erste = einstiege[0]?.gesperrt ?? null;
  return erste != null && einstiege.every((e) => e.gesperrt === erste) ? erste : null;
}

function Kachel({
  einstieg,
  haupt,
  sperre,
  grundId,
  eigenerGrund,
  onClick,
}: {
  einstieg: SeitenAnfangEinstieg;
  haupt: boolean;
  sperre: string | null;
  grundId: string;
  eigenerGrund: boolean;
  onClick: (() => void) | undefined;
}) {
  const { icon: Bild, label, zahl, zahlWort } = einstieg;
  const zahlText: ReactNode = zahl === undefined ? null : zahl === null ? '—' : String(zahl);
  return (
    <div className="lfh-anfang__zelle">
      <button
        type="button"
        className={haupt ? 'lfh-anfang__kachel lfh-anfang__kachel--haupt' : 'lfh-anfang__kachel'}
        disabled={sperre != null}
        aria-describedby={sperre != null ? grundId : undefined}
        onClick={onClick}
      >
        {/* Die Hülle trägt die Farbe: das Icon selbst erbt sie inline (`color: inherit`). */}
        <span className="lfh-anfang__bild" aria-hidden>
          <Bild size={24} />
        </span>
        <span className="lfh-anfang__label">{label}</span>
        {/* Die Leerzeichen trennen die Teile im vorgelesenen Namen; Grid und Flex zeichnen sie nicht. */}
        {(zahlText != null || zahlWort != null) && ' '}
        {(zahlText != null || zahlWort != null) && (
          <span className="lfh-anfang__meta">
            {zahlText != null && <span className="lfh-anfang__zahl">{zahlText}</span>}
            {zahlText != null && zahlWort != null && ' '}
            {zahlWort != null && <span className="lfh-anfang__wort">{zahlWort}</span>}
          </span>
        )}
      </button>
      {eigenerGrund && (
        <div id={grundId} className="lfh-anfang__grund">
          {sperre}
        </div>
      )}
    </div>
  );
}
