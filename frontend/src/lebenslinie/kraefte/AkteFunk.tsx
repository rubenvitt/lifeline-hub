import { isNichtGeladen } from '../../api/abrufZustand';
import { useQuery } from '@tanstack/react-query';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { normalisiere } from '../../command-palette/fuzzy';
import {
  EINHEIT_FUNKRUFNAME_MAX,
  VERBINDUNG_TEXT_MAX,
  VERBINDUNGEN_MAX,
} from '../../api/eingabegrenzen';
import { patcheEinheit } from '../../api/einheiten';
import { einsatzKeys } from '../../api/queryKeys';
import { listeEinsatzSprechgruppen } from '../../api/sprechgruppen';
import type { Betriebsart, Einheit, NeueVerbindung, Verbindungsmittel } from '../../api/types';
import { mitBetriebsart } from '../../components/kommunikationsmittel';
import {
  alsEingabe,
  VERBINDUNGSMITTEL_LABEL,
  VERBINDUNGSMITTEL_OPTIONEN,
  verbindungsVerweis,
} from '../../components/verbindungen';
import { grenzeText, istZuLang } from '../../components/zeichenGrenze';
import { Feld, Kennung, Klappe, Taste, Wahl } from '../bausteine';
import { AkteAngabe, AkteWert, type AngabenLage } from './AkteAngabe';
import { SchrittMeldung } from './SchrittMeldung';
import { useKeepFocus } from './useKeepFocus';
import { funkWeg } from './useRueckwege';
import { useSprechgruppen, type SprechgruppenSchritte } from './useSprechgruppen';
import { ENDGUELTIG } from './zuordnen';
import './AkteFunk.css';
import './AkteZuordnen.css';

interface AkteFunkProps {
  lage: AngabenLage;
  /** Darf die Person eine Sprechgruppe anlegen? Sie gehört dem Fernmeldewesen. */
  isAnlegenFrei: boolean;
  onUeberholt: (vorgang: string) => void;
  /** Ein Verweis führt hierher. */
  offen?: boolean;
}

const zuLang = (grenze: number) => (neu: string | null) =>
  istZuLang(neu, grenze) ? `höchstens ${grenzeText(grenze)} Zeichen` : undefined;

/** Sprechgruppen suchen und mit einem Druck zuordnen; was es nicht gibt, lässt sich anlegen. */
function SprechgruppenSuche({
  einsatzId,
  einheit,
  isAnlegenFrei,
  schritte,
}: {
  einsatzId: number;
  einheit: Einheit;
  isAnlegenFrei: boolean;
  schritte: SprechgruppenSchritte;
}) {
  const id = useId();
  const [text, setText] = useState('');
  const abfrage = useQuery({
    queryKey: einsatzKeys.sprechgruppen(einsatzId),
    queryFn: () => listeEinsatzSprechgruppen(einsatzId),
  });
  const { data } = abfrage;
  const suche = normalisiere(text.trim());
  const da = new Set(einheit.sprechgruppen.map((s) => s.id));
  const treffer = (data ?? []).filter(
    (s) => !da.has(s.id) && normalisiere(`${s.betriebsart} ${s.bezeichnung}`).includes(suche),
  );
  const neu = text.trim();
  const isAnlegbar =
    isAnlegenFrei &&
    data !== undefined &&
    neu !== '' &&
    !data.some((s) => normalisiere(s.bezeichnung) === suche);
  const tu = async (schritt: Promise<boolean>) => {
    if (await schritt) setText('');
  };
  return (
    <div className="ll-zuordnen" data-dran>
      <Feld name="Sprechgruppe suchen" wert={text} ohneEntwurf onWert={setText} />
      {isNichtGeladen(abfrage) && <p className="ll-akte-satz">Sprechgruppen nicht geladen</p>}
      {data && treffer.length === 0 && !isAnlegbar && (
        <p className="ll-akte-satz">{neu ? 'Kein Treffer' : 'Keine andere Sprechgruppe'}</p>
      )}
      <ul className="ll-akte-liste">
        {treffer.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              className="ll-zuordnen-kraft ll-waehlbar"
              aria-disabled={schritte.laeuft || undefined}
              onClick={() => void tu(schritte.add(s))}
            >
              <span className="ll-zuordnen-name">
                {mitBetriebsart(s.betriebsart, s.bezeichnung)}
              </span>
              {s.einsatz_lokal && <span className="ll-akte-neben"> nur in diesem Einsatz</span>}
            </button>
          </li>
        ))}
        {isAnlegbar && (
          <li id={`${id}-folge`} className="ll-akte-neben">
            {`„${neu}“ ist neu. ${ENDGUELTIG}`}
          </li>
        )}
        {isAnlegbar &&
          (['TMO', 'DMO'] as const satisfies readonly Betriebsart[]).map((art) => (
            <li key={art}>
              <button
                type="button"
                className="ll-zuordnen-kraft ll-waehlbar"
                aria-disabled={schritte.laeuft || undefined}
                aria-describedby={`${id}-folge`}
                onClick={() => void tu(schritte.create(neu, art))}
              >
                <span className="ll-zuordnen-name">{`„${mitBetriebsart(art, neu)}“ anlegen`}</span>
              </button>
            </li>
          ))}
      </ul>
    </div>
  );
}

/**
 * Eine Zeile der Verbindungen. Der Server ersetzt die ganze Liste und vergleicht sie: So geht sie
 * hinaus, wie sie dasteht, nur mit dieser Zeile anders, und als gesehen, was vorher darin stand. Ein
 * Hinweis gilt dabei der Nummer, die beim Öffnen dastand, nicht einer, die andere seither eintrugen.
 */
function Verbindung({
  lage,
  name,
  index,
  mittel,
  teil,
  gleichOffen,
  onZu,
}: {
  lage: AngabenLage;
  name: string;
  index: number;
  mittel: Verbindungsmittel;
  teil: 'wert' | 'hinweis';
  gleichOffen?: boolean;
  onZu?: () => void;
}) {
  const { einsatzId, einheit } = lage;
  const valueOf = (e: Einheit) => {
    const v = e.verbindungen[index];
    return (v?.mittel === mittel && v[teil]) || null;
  };
  const nummerOf = (e: Einheit) => {
    const v = e.verbindungen[index];
    return v?.mittel === mittel ? v.wert : undefined;
  };
  const nummer = useRef<string>(undefined);
  /** Ohne Nummer gibt es die Verbindung nicht. */
  const mit = (wert: string | null): NeueVerbindung[] => {
    const liste = alsEingabe(einheit.verbindungen);
    const alt = liste[index] ?? { mittel, wert: '' };
    liste[index] =
      teil === 'wert'
        ? { ...alt, wert: wert?.trim() ?? '' }
        : {
            mittel: alt.mittel,
            wert: nummer.current ?? alt.wert,
            ...(wert && { hinweis: wert.trim() }),
          };
    return liste.filter((v) => v.wert !== '');
  };
  return (
    <AkteAngabe
      lage={lage}
      name={name}
      feld="verbindungen"
      valueOf={valueOf}
      pruefe={zuLang(VERBINDUNG_TEXT_MAX)}
      gleichOffen={gleichOffen}
      onOffen={() => {
        nummer.current = nummerOf(einheit);
      }}
      onZu={onZu}
      anderesOf={(frisch) => {
        const jetzt = nummerOf(frisch);
        if (teil === 'wert' || jetzt === undefined || jetzt === nummer.current) return undefined;
        // „Trotzdem übernehmen“ gilt dann der Nummer, die der Konflikt nennt.
        nummer.current = jetzt;
        return `Nummer ${jetzt}`;
      }}
      save={(neu, gesehen) =>
        patcheEinheit(
          einsatzId,
          einheit.id,
          { verbindungen: mit(neu) },
          { verbindungen: mit(gesehen) },
        )
      }
    />
  );
}

function Verbindungen({ lage }: { lage: AngabenLage }) {
  const { verbindungen } = lage.einheit;
  const teil = useRef<HTMLDivElement>(null);
  /** `true`: Das Mittel steht zur Wahl. */
  const [neu, setNeu] = useState<Verbindungsmittel | boolean>(false);
  const warNeu = useRef(neu);
  useLayoutEffect(() => {
    if (warNeu.current === neu) return;
    warNeu.current = neu;
    if (document.activeElement !== document.body) return;
    teil.current
      ?.querySelector<HTMLElement>(neu === true ? '[role="radio"]' : '.ll-funk-neu button')
      ?.focus({ preventScroll: true });
  }, [neu]);
  const nameOf = (mittel: Verbindungsmittel, bis: number) => {
    const n = verbindungen.slice(0, bis).filter((v) => v.mittel === mittel).length;
    return VERBINDUNGSMITTEL_LABEL[mittel] + (n > 0 ? ` ${n + 1}` : '');
  };
  return (
    <div ref={teil} className="ll-funk-verbindungen">
      {verbindungen.map((v, i) => {
        const name = nameOf(v.mittel, i);
        const verweis = verbindungsVerweis(v.mittel, v.wert);
        const link = verweis && (
          <a className="ll-verweis" href={verweis}>
            {lage.darf ? `${v.wert} ${v.mittel === 'email' ? 'schreiben' : 'anrufen'}` : v.wert}
          </a>
        );
        return lage.darf ? (
          <div key={`${v.mittel}-${name}`}>
            <Verbindung lage={lage} name={name} index={i} mittel={v.mittel} teil="wert" />
            <Verbindung
              lage={lage}
              name={`${name}, Hinweis`}
              index={i}
              mittel={v.mittel}
              teil="hinweis"
            />
            {link}
          </div>
        ) : (
          <AkteWert key={`${v.mittel}-${name}`} name={name}>
            {link ?? v.wert}
            {v.hinweis && `, ${v.hinweis}`}
          </AkteWert>
        );
      })}
      {lage.darf &&
        (typeof neu === 'string' ? (
          <Verbindung
            key={neu}
            lage={lage}
            name={nameOf(neu, verbindungen.length)}
            index={verbindungen.length}
            mittel={neu}
            teil="wert"
            gleichOffen
            onZu={() => setNeu(false)}
          />
        ) : neu ? (
          <Wahl<Verbindungsmittel | undefined>
            name="Womit erreichbar?"
            wert={undefined}
            ohneEntwurf
            optionen={VERBINDUNGSMITTEL_OPTIONEN.map((o) => ({ wert: o.value, text: o.label }))}
            onWahl={(mittel) => setNeu(mittel!)}
          />
        ) : (
          <div className="ll-funk-neu">
            <Taste
              gesperrt={
                lage.gesperrt ??
                (verbindungen.length >= VERBINDUNGEN_MAX
                  ? `höchstens ${VERBINDUNGEN_MAX}`
                  : undefined)
              }
              onClick={() => setNeu(true)}
            >
              Verbindung eintragen
            </Taste>
          </div>
        ))}
    </div>
  );
}

/** Wie die Einheit zu erreichen ist: Funkrufname, Sprechgruppen, Telefon und andere Wege. */
export function AkteFunk({ lage, isAnlegenFrei, onUeberholt, offen }: AkteFunkProps) {
  const { einsatzId, einheit, darf, gesperrt, wege, onSenden } = lage;
  const teil = useRef<HTMLDivElement>(null);
  const [isSuchend, setIsSuchend] = useState(false);
  const isOffen = isSuchend && !gesperrt;
  const schritte = useSprechgruppen({ einsatzId, einheit, wege, onSenden });
  const focusTeil = () =>
    (
      teil.current?.querySelector<HTMLElement>('details[open] .ll-funk-gruppe') ??
      teil.current?.querySelector('summary')
    )?.focus({ preventScroll: true });
  useKeepFocus(schritte.laeuft, focusTeil);
  const { sprechgruppen, funkrufname, verbindungen } = einheit;
  if (!darf && !funkrufname && sprechgruppen.length === 0 && verbindungen.length === 0) return null;
  return (
    <div ref={teil}>
      <SchrittMeldung
        wege={wege}
        eintrag={funkWeg(einheit.id)}
        gruende={schritte.gruende}
        onSenden={onSenden}
        onUeberholt={onUeberholt}
        onVerlust={focusTeil}
      />
      <Klappe titel="Funk und Telefon" teil="funk" offen={offen}>
        <AkteAngabe
          lage={lage}
          name="Funkrufname"
          feld="funkrufname"
          valueOf={(e) => e.funkrufname ?? null}
          pruefe={zuLang(EINHEIT_FUNKRUFNAME_MAX)}
          save={(neu, gesehen) =>
            patcheEinheit(
              einsatzId,
              einheit.id,
              { funkrufname: neu?.trim() ?? null },
              { funkrufname: gesehen },
            )
          }
        />
        <section aria-label="Sprechgruppen" className="ll-funk-gruppe" tabIndex={-1}>
          <div className="ll-akte-neben">Sprechgruppen</div>
          {sprechgruppen.length > 0 ? (
            <ul className="ll-akte-liste">
              {sprechgruppen.map((s) => (
                <li key={s.id} className="ll-akte-teil-kopf">
                  <Kennung>{mitBetriebsart(s.betriebsart, s.bezeichnung)}</Kennung>
                  {darf && (
                    <Taste
                      gesperrt={gesperrt}
                      laeuft={schritte.laeuft}
                      onClick={() => void schritte.remove(s)}
                    >
                      {`${s.bezeichnung} lösen`}
                    </Taste>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="ll-akte-satz">ohne Sprechgruppe</p>
          )}
          {darf && (
            <Taste gesperrt={gesperrt} onClick={() => setIsSuchend(!isOffen)}>
              {isOffen ? 'Fertig' : 'Sprechgruppe zuordnen'}
            </Taste>
          )}
          {isOffen && (
            <SprechgruppenSuche
              einsatzId={einsatzId}
              einheit={einheit}
              isAnlegenFrei={isAnlegenFrei}
              schritte={schritte}
            />
          )}
        </section>
        <Verbindungen lage={lage} />
      </Klappe>
    </div>
  );
}
