import { useId, type ReactNode } from 'react';
import { WIRD_GESPEICHERT } from './akteEntwurf';
import { verdecktText } from './tafelPlan';
import { Taste } from './Taste';
import { showSpalte, useTafelSeiten } from './useTafelSeiten';
import './Tafel.css';

/** Der Kopf einer Spalte oder Gruppe als Ziel, solange jemand etwas dorthin setzt. */
interface TafelZiel {
  onWahl: () => void;
  /** Warum es hier nicht geht; steht am Kopf. */
  gesperrt?: string;
  /** Was dorthin soll, wird gerade noch gespeichert: Der Kopf bleibt Taste, nimmt aber nichts an. */
  laeuft?: boolean;
}

interface TafelProps {
  spalten: readonly {
    key: string;
    titel: string;
    /** Was die Spalte zusammen hat: „1/1/6//8“; unbekannt „—“. */
    summe: string;
    /** Ein Wort zur Lage dort: „angespannt“. */
    lage?: string;
    /** Schrumpft auf den Kopf und bleibt Ziel beim Verschieben. */
    leer: boolean;
    /** Ziel eines Links, der zu dieser Spalte rollt. */
    id?: string;
    ziel?: TafelZiel;
  }[];
  /** Der Inhalt einer Spalte, auch einer leeren. */
  block: (key: string) => ReactNode;
}

/**
 * Wer wo ist, in Spalten. Passen nicht alle, rollt nur diese Fläche quer, nie die Seite (Regel 26):
 * Keine Spalte steht dann halb da, und am Rand nennt eine Taste, was noch kommt. In einer schmalen
 * Fläche stehen die Spalten untereinander.
 */
export function Tafel({ spalten, block }: TafelProps) {
  const tafelId = useId();
  const { tafel, plan, seite, open } = useTafelSeiten();
  // Bis zur nächsten Messung kann der Plan noch eine Spalte kennen, die es nicht mehr gibt.
  const hier = plan?.seiten[seite];
  const verdeckt = hier ? spalten.slice(hier.bis + 1) : [];
  const davor = plan && hier && seite > 0 ? plan.seiten[seite - 1].von : null;
  return (
    <div ref={tafel} className="ll-tafel">
      <div
        className="ll-tafel-flaeche"
        data-fokus-frei=""
        style={{
          paddingInlineEnd: plan?.rest ? `calc(var(--ll-b) * 0.25 + ${plan.rest}px)` : undefined,
        }}
        // Tab führt auch in Spalten, die noch nicht dastehen.
        onFocus={(e) => showSpalte(e.target)}
      >
        {spalten.map(({ key, titel, summe, lage, leer, id, ziel }, i) => (
          <section
            key={key}
            id={id}
            className="ll-tafel-spalte"
            aria-labelledby={`${tafelId}-${key}`}
            data-leer={leer ? '' : undefined}
            data-halt={plan?.seiten.some((s) => s.von === i) ? '' : undefined}
            style={{
              flex: plan?.breiten[i] ? `0 0 ${plan.breiten[i]}px` : undefined,
              marginInlineEnd: plan?.frei[i],
            }}
            data-fokus-frei=""
          >
            <header
              className="ll-tafel-kopf"
              data-ziel={ziel && !ziel.gesperrt && !ziel.laeuft ? '' : undefined}
            >
              <h3 id={`${tafelId}-${key}`} className="ll-tafel-titel">
                <TafelZielName titel={titel} ziel={ziel} />
              </h3>
              <span className="ll-tafel-summe">{summe}</span>
              {lage && <span className="ll-tafel-lage">{lage}</span>}
              {ziel?.gesperrt && <span className="ll-tafel-lage">{ziel.gesperrt}</span>}
            </header>
            {block(key)}
          </section>
        ))}
      </div>
      {plan && hier && (
        <div className="ll-tafel-wege" style={{ width: plan.rand }}>
          {verdeckt.length > 0 && (
            // Wer zum fünften Abschnitt will, drückt schnell; „zurück“ steht daneben.
            <Taste wiederholbar onClick={() => open(hier.bis + 1)}>
              <VerdecktText titel={verdeckt.map((s) => s.titel)} />
            </Taste>
          )}
          {davor !== null && spalten[davor] && (
            <Taste wiederholbar onClick={() => open(davor)}>
              <span className="ll-tafel-zurueck" title={spalten[davor].titel}>
                zurück zu {spalten[davor].titel}
              </span>
            </Taste>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Der Name im Kopf. Ist der Kopf ein gültiges Ziel, trifft die Taste seine ganze Fläche; der Kopf
 * braucht dafür `position: relative`.
 */
export function TafelZielName({ titel, ziel }: { titel: string; ziel?: TafelZiel }) {
  if (!ziel || ziel.gesperrt) return titel;
  return (
    <button
      type="button"
      className="ll-tafel-ziel"
      aria-disabled={ziel.laeuft ? true : undefined}
      aria-description={ziel.laeuft ? WIRD_GESPEICHERT : undefined}
      onClick={() => {
        if (!ziel.laeuft) ziel.onWahl();
      }}
    >
      {titel}
    </button>
  );
}

/** Je Name eine Zeile, zu lange enden mit „…“; vorgelesen und beim Zeigen steht er ganz da. */
function VerdecktText({ titel }: { titel: readonly string[] }) {
  const { zahl, zeilen, weitere } = verdecktText(titel);
  return (
    <span className="ll-tafel-verdeckt">
      <span>{zahl}</span>
      {zeilen.map(({ name, danach }, i) => (
        // Namen können doppelt vorkommen, ihre Folge wechselt nie allein.
        <span key={i} className="ll-tafel-name" title={name}>
          {name + danach}
        </span>
      ))}
      {weitere && <span>{weitere}</span>}
    </span>
  );
}
