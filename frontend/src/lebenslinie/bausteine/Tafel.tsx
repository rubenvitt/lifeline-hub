import { useId, type ReactNode } from 'react';
import { useBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';
import { IconChevronRechts } from '../../icons';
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
    /** Was im Kopf einer Klappe dazukommt: „3 Einheiten“, und als `Stand`, was dort offen ist. */
    kurz?: { umfang: string; stand?: ReactNode };
  }[];
  /** Der Inhalt einer Spalte, auch einer leeren. */
  block: (key: string) => ReactNode;
  /**
   * Stehen die Spalten untereinander, sind sie damit Klappen, die leeren nicht. Nebeneinander steht
   * immer alles da, ebenso eine Spalte, die gerade Ziel ist.
   */
  klappen?: { offen: ReadonlySet<string>; onUmschalten: (key: string) => void };
}

/**
 * Wer wo ist, in Spalten. Passen nicht alle, rollt nur diese Fläche quer, nie die Seite (Regel 26):
 * Keine Spalte steht dann halb da, und am Rand nennt eine Taste, was noch kommt. In einer schmalen
 * Fläche stehen die Spalten untereinander.
 */
export function Tafel({ spalten, block, klappen }: TafelProps) {
  const tafelId = useId();
  const { tafel, plan, seite, open, isUntereinander } = useTafelSeiten();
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
        {spalten.map(({ key, titel, summe, lage, leer, id, ziel, kurz }, i) => {
          const isKlappe = klappen !== undefined && isUntereinander && !leer && !ziel;
          const isZu = isKlappe && !klappen.offen.has(key);
          const zusatz = [isUntereinander && kurz?.umfang, lage].filter(Boolean).join(', ');
          const stand = isUntereinander && kurz?.stand;
          return (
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
                data-klappe={isKlappe ? (isZu ? 'zu' : 'offen') : undefined}
              >
                <h2 id={`${tafelId}-${key}`} className="ll-tafel-titel">
                  {isKlappe ? (
                    <KlappTaste
                      titel={titel}
                      offen={!isZu}
                      flaeche={`${tafelId}-${key}-inhalt`}
                      onUmschalten={() => klappen.onUmschalten(key)}
                    />
                  ) : (
                    <TafelZielName titel={titel} ziel={ziel} />
                  )}
                </h2>
                <span className="ll-tafel-summe">{summe}</span>
                {(zusatz || stand) && (
                  <span className="ll-tafel-lage">
                    {zusatz && <span>{zusatz}</span>}
                    {stand}
                  </span>
                )}
                {ziel?.gesperrt && <span className="ll-tafel-lage">{ziel.gesperrt}</span>}
              </header>
              <div id={`${tafelId}-${key}-inhalt`} className="ll-tafel-inhalt" hidden={isZu}>
                {block(key)}
              </div>
            </section>
          );
        })}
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

/** Der Name im Kopf als Taste, die ihn auf- und zuklappt; sie trifft seine ganze Fläche. */
function KlappTaste({
  titel,
  offen,
  flaeche,
  onUmschalten,
}: {
  titel: string;
  offen: boolean;
  flaeche: string;
  onUmschalten: () => void;
}) {
  const riegel = useBestaetigungsRiegel();
  return (
    <button
      type="button"
      className="ll-tafel-klappe"
      aria-expanded={offen}
      aria-controls={flaeche}
      onClick={() => {
        // Ein Doppelklick klappte sie sonst gleich wieder zu.
        if (riegel.gesperrt()) return;
        riegel.angefragt();
        onUmschalten();
      }}
    >
      <IconChevronRechts />
      <span>{titel}</span>
    </button>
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
