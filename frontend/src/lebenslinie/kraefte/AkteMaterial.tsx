import type { AbrufZustand } from '../../api/abrufZustand';
import { useEffect, useRef, useState } from 'react';
import { MATERIAL_ADHOC_TEXT_MAX } from '../../api/eingabegrenzen';
import type { Einheit, EinsatzFahrzeug, EinsatzMaterial, MaterialArt } from '../../api/types';
import { normalisiere } from '../../command-palette/fuzzy';
import { filterAktive } from '../../kraefte/kraeftebaumKern';
import { useMaterialOrtKontext } from '../../kraefte/MaterialOrtAngabe';
import {
  ART_OPTIONEN,
  hoechsteTeilmenge,
  materialDarstellung,
  materialStatusOptionen,
  mengeText,
  ortText,
  ortVon,
  restVon,
  toOrtValue,
} from '../../kraefte/materialPosten';
import { materialStatus } from '../../theme/statusFarben';
import { Angabe, Feld, Klappe, Taste, Wahl } from '../bausteine';
import { useUmstaende } from '../rahmen/useUmstaende';
import { unbekanntText } from './kraefteText';
import { SchrittMeldung } from './SchrittMeldung';
import type { Senden } from './useFormular';
import { useKeepFocus } from './useKeepFocus';
import type { MaterialSchritte, MaterialZiel } from './useMaterial';
import { materialWeg, type Rueckwege } from './useRueckwege';
import { ENDGUELTIG } from './zuordnen';
import './AkteZuordnen.css';

interface AkteMaterialProps {
  einsatzId: number;
  einheit: Einheit;
  /** Alles Material des Einsatzes; was die Liste nicht hergibt, sagt `zustand`. */
  material: readonly EinsatzMaterial[];
  zustand: AbrufZustand;
  /** Die Fahrzeuge der Einheit: Auch ihre Beladung steht hier. */
  fahrzeuge: readonly EinsatzFahrzeug[];
  /** Darf die Person am Material etwas ändern? */
  darf: boolean;
  gesperrt?: string;
  schritte: MaterialSchritte;
  wege: Rueckwege;
  onSenden: Senden;
  onUeberholt: (vorgang: string) => void;
  /** Ein Verweis führt hierher. */
  offen?: boolean;
}

/** Ein Posten, wie ihn auch das DTO der Einheit nennt, ohne Freigabe für Material. */
type GezeigterPosten = Pick<
  EinsatzMaterial,
  'id' | 'bezeichnung' | 'menge' | 'ausgegeben' | 'art' | 'status'
>;

const standText = (p: GezeigterPosten) =>
  [p.art === 'geraet' ? null : mengeText(p), materialDarstellung(p).label]
    .filter(Boolean)
    .join(', ');
const AUS = 'aus';

/** Eine ganze Zahl von 1 bis `hoechstens`, sonst nichts. */
const toMenge = (text: string | null, hoechstens = Infinity) => {
  const n = /^\d{1,6}$/.test(text?.trim() ?? '') ? Number(text) : 0;
  return n >= 1 && n <= hoechstens ? n : null;
};

function Posten({
  posten: p,
  isAufFahrzeug,
  gesperrt,
  schritte,
}: {
  posten: EinsatzMaterial;
  isAufFahrzeug: boolean;
  gesperrt?: string;
  schritte: MaterialSchritte;
}) {
  const rest = restVon(p);
  const laeuft = schritte.isBelegt(p);
  const [isOffen, setIsOffen] = useState(false);
  /** Welche ungewissen Mengen jemand am offenen Feld liest, für die schon eine neue Kennung gilt. */
  const [gelesen, setGelesen] = useState<readonly number[] | null>(null);
  const ungewiss = schritte.ungewiss(p);
  const mengen = ungewiss?.mengen ?? gelesen;
  /** Nur was der Server sagte: dass keine Antwort kam, und der Stand, der seither geladen ist. */
  const hinweis = mengen && [
    `Ausgabe von ${mengen.join(' und ')} ungewiss` +
      (!ungewiss || ungewiss.isNeuGeladen ? `, inzwischen ${p.ausgegeben} ausgegeben` : ''),
    ...(isOffen
      ? [
          ungewiss
            ? 'Dieselbe Menge noch einmal übernehmen bucht nicht doppelt.'
            : 'Übernehmen bucht eine neue Ausgabe.',
        ]
      : []),
  ];
  const handleOffen = (offen: boolean) => {
    setIsOffen(offen);
    const isGelesen = offen && ungewiss?.isNeuGeladen;
    setGelesen(isGelesen ? ungewiss.mengen : null);
    if (isGelesen) schritte.dropUngewisse(p);
  };
  const isMenge = (menge: number | null) =>
    menge !== null && (menge <= rest || ungewiss?.mengen.includes(menge));
  return (
    <li data-posten={p.id}>
      <Angabe
        name={p.bezeichnung}
        wert={p.status}
        anzeige={standText(p)}
        gesperrt={gesperrt}
        laeuft={laeuft}
        optionen={[
          ...materialStatusOptionen(p.art).map((s) => ({
            wert: s as string,
            text: materialStatus[s].label,
          })),
          { wert: AUS, text: isAufFahrzeug ? 'vom Fahrzeug nehmen' : 'aus der Einheit' },
        ]}
        onUebernehmen={async (neu) => {
          if (neu === AUS) await schritte.loese(p);
          else await schritte.setStatus(p, neu as EinsatzMaterial['status']);
        }}
      />
      {(rest > 0 || isOffen || ungewiss) && (
        <Angabe
          name={`${p.bezeichnung} ausgeben`}
          wert={null}
          anzeige="Menge eintragen"
          gesperrt={gesperrt}
          laeuft={laeuft}
          hinweis={hinweis?.join('. ')}
          onOffen={handleOffen}
          pruefe={(neu) =>
            isMenge(toMenge(neu))
              ? undefined
              : rest > 0
                ? `Eine Zahl von 1 bis ${rest}`
                : 'Nichts mehr übrig'
          }
          onUebernehmen={(neu) => schritte.issue(p, toMenge(neu)!)}
        />
      )}
    </li>
  );
}

/** Material suchen und zur Einheit holen, ganz oder zum Teil; was es nicht gibt, wird angelegt. */
function MaterialZuordnen({
  einsatzId,
  ziele,
  material,
  schritte,
}: {
  einsatzId: number;
  /** Die Einheit, dann ihre Fahrzeuge. */
  ziele: readonly MaterialZiel[];
  material: readonly EinsatzMaterial[];
  schritte: MaterialSchritte;
}) {
  const { namen } = useMaterialOrtKontext(einsatzId, false, material).kontext;
  const flaeche = useRef<HTMLDivElement>(null);
  const [text, setText] = useState('');
  const [alle, setAlle] = useState(false);
  const [wahl, setWahl] = useState<{
    /** `null` für einen, den es noch nicht gibt. */
    id: number | null;
    name: string;
    menge: string;
    art: MaterialArt;
  } | null>(null);
  /** Wohin es kann: überall bei der Einheit, wo es nicht schon liegt. */
  const moeglich = (p?: EinsatzMaterial) =>
    ziele.filter((z) => !p || toOrtValue(ortVon(p)) !== toOrtValue(z.ort));
  const suche = normalisiere(text.trim());
  const treffer = filterAktive(material)
    .filter((p) => normalisiere(p.bezeichnung).includes(suche) && moeglich(p).length > 0)
    .sort(
      (a, b) =>
        Number(ortVon(a) !== null) - Number(ortVon(b) !== null) ||
        a.bezeichnung.localeCompare(b.bezeichnung, 'de', { numeric: true }),
    );
  const wo = (p: EinsatzMaterial) => ortText(ortVon(p), namen);
  const isSuche = wahl === null;
  const { hand } = useUmstaende();
  // Mit der Maus ins Feld; sonst verdeckte die Bildschirmtastatur, was ohne Tippen geht.
  const ziel = hand === 'maus' ? 'input, [role="radio"], button' : '[role="radio"], button';
  useEffect(() => {
    flaeche.current?.querySelector<HTMLElement>(ziel)?.focus({ preventScroll: true });
    // Nur beim Wechsel zwischen Suche und Ziel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSuche]);

  if (wahl) {
    const isNeu = wahl.id === null;
    const posten = filterAktive(material).find((p) => p.id === wahl.id);
    // Ein gewählter, der inzwischen weg ist, wird nicht zu einem neuen gleichen Namens.
    const weg = isNeu || posten ? undefined : 'nicht mehr im Einsatz';
    const name = posten?.bezeichnung ?? wahl.name;
    const laeuft = posten ? schritte.isBelegt(posten) : schritte.laeuft;
    const taste = `${name} ${isNeu ? 'anlegen' : 'zuordnen'}`;
    const isTeilbar = posten
      ? hoechsteTeilmenge(posten) > 0
      : isNeu && wahl.art === 'verbrauchsgut';
    const rest = posten && posten.menge - posten.ausgegeben;
    const menge = isTeilbar ? toMenge(wahl.menge, posten?.menge) : (posten?.menge ?? 1);
    // Ausgegebenes lässt sich nicht teilen: ganz oder höchstens, was übrig ist.
    const isMoeglich =
      menge !== null && (!posten || menge === posten.menge || menge <= hoechsteTeilmenge(posten));
    const orte = moeglich(posten);
    const isTeil = posten !== undefined && menge !== null && menge < posten.menge;
    const folge = [
      posten && ortVon(posten) && `${name} kommt von ${wo(posten)}.`,
      (isNeu || isTeil) && ENDGUELTIG,
    ]
      .filter(Boolean)
      .join(' ');
    const tu = async (ziel: MaterialZiel) => {
      if (!isMoeglich || weg) return;
      const ging = posten
        ? await schritte.zuordnen(posten, menge, ziel)
        : await schritte.create({ bezeichnung: name, art: wahl.art, menge }, ziel);
      if (!ging) return;
      setText('');
      setWahl(null);
    };
    return (
      <div ref={flaeche} className="ll-zuordnen" data-dran>
        {folge && <p className="ll-akte-satz">{folge}</p>}
        {isNeu && (
          <Wahl
            name={`Was ist ${name}?`}
            wert={wahl.art}
            ohneEntwurf
            laeuft={laeuft}
            optionen={ART_OPTIONEN.map((o) => ({ wert: o.wert, text: o.label }))}
            onWahl={(art) => setWahl({ ...wahl, art })}
          />
        )}
        {isTeilbar && (
          <Feld
            name="Menge"
            art="zahl"
            wert={wahl.menge}
            ohneEntwurf
            laeuft={laeuft}
            fehler={
              isMoeglich
                ? undefined
                : !posten
                  ? 'Eine Zahl ab 1'
                  : posten.ausgegeben > 0
                    ? `1 bis ${rest} oder alle ${posten.menge}`
                    : `Eine Zahl von 1 bis ${posten.menge}`
            }
            onWert={(neu) => setWahl({ ...wahl, menge: neu })}
          />
        )}
        {orte.length === 1 ? (
          <Taste gesperrt={weg} laeuft={laeuft} onClick={() => void tu(orte[0])}>
            {taste}
          </Taste>
        ) : (
          <Wahl<number | undefined>
            name={taste}
            wert={undefined}
            ohneEntwurf
            laeuft={laeuft}
            optionen={orte.map((z, i) => ({ wert: i, text: z.text, gesperrt: weg }))}
            onWahl={(i) => void tu(orte[i!])}
          />
        )}
        <Taste laeuft={schritte.laeuft} onClick={() => setWahl(null)}>
          Zurück zur Suche
        </Taste>
      </div>
    );
  }
  const neu = text.trim().slice(0, MATERIAL_ADHOC_TEXT_MAX);
  const waehle = (p: EinsatzMaterial | null) =>
    setWahl({
      id: p?.id ?? null,
      name: p?.bezeichnung ?? neu,
      menge: String(p?.menge ?? 1),
      art: p?.art ?? 'geraet',
    });
  const MEHR = 8;
  return (
    <div ref={flaeche} className="ll-zuordnen" data-dran>
      <Feld name="Material suchen" wert={text} ohneEntwurf onWert={setText} />
      <ul className="ll-akte-liste">
        {(alle ? treffer : treffer.slice(0, MEHR)).map((p) => (
          <li key={p.id}>
            <button
              type="button"
              className="ll-zuordnen-kraft ll-waehlbar"
              onClick={() => waehle(p)}
            >
              <span className="ll-zuordnen-name">{p.bezeichnung}</span>{' '}
              <span className="ll-akte-neben">
                {p.art === 'geraet' ? wo(p) : `${mengeText(p)}, ${wo(p)}`}
              </span>
            </button>
          </li>
        ))}
        {neu && !treffer.some((p) => normalisiere(p.bezeichnung) === suche) && (
          <li>
            <button
              type="button"
              className="ll-zuordnen-kraft ll-waehlbar"
              onClick={() => waehle(null)}
            >
              <span className="ll-zuordnen-name">{`„${neu}“ anlegen`}</span>
            </button>
          </li>
        )}
      </ul>
      {treffer.length === 0 && !neu && <p className="ll-akte-satz">Kein anderes Material</p>}
      {!alle && treffer.length > MEHR && (
        <Taste onClick={() => setAlle(true)}>{`${treffer.length - MEHR} weitere zeigen`}</Taste>
      )}
    </div>
  );
}

/** Was bei der Einheit und auf ihren Fahrzeugen liegt, mit seinem Stand. */
export function AkteMaterial({
  einsatzId,
  einheit,
  material: alle,
  zustand,
  fahrzeuge,
  darf,
  gesperrt,
  schritte,
  wege,
  onSenden,
  onUeberholt,
  offen,
}: AkteMaterialProps) {
  const teil = useRef<HTMLDivElement>(null);
  const [isSuchend, setIsSuchend] = useState(false);
  const material = zustand === 'daten' ? alle : null;
  const fehlend = zustand === 'daten' ? undefined : unbekanntText('Material', zustand);
  const isOffen = isSuchend && !gesperrt && !fehlend;
  const focusTeil = () => {
    const summary = teil.current?.querySelector('summary');
    const taste = teil.current?.querySelector<HTMLElement>(
      'details[open] .ll-material-taste button',
    );
    (taste ?? summary)?.focus({ preventScroll: true });
  };
  useKeepFocus(schritte.laeuft, focusTeil);
  // Ohne die Liste nennt die Einheit selbst, was bei ihr liegt; was auf ihren Fahrzeugen liegt, fehlt.
  const eigene: readonly GezeigterPosten[] = material
    ? filterAktive(material).filter((p) => p.einheit_id === einheit.id)
    : einheit.material_mitglieder.map((m) => ({ ...m, id: m.em_id }));
  const gruppen = [
    { titel: 'in der Einheit', posten: eigene, isAufFahrzeug: false },
    ...fahrzeuge.map((f) => ({
      titel: `auf ${f.funkrufname}`,
      posten: filterAktive(material ?? []).filter((p) => p.einsatz_fahrzeug_id === f.id),
      isAufFahrzeug: true,
    })),
  ].filter((g) => g.posten.length > 0);
  const anzahl = gruppen.reduce((n, g) => n + g.posten.length, 0);
  const isAenderbar = darf && material !== null;
  const hasTaste = darf && zustand !== 'gesperrt';
  if (anzahl === 0 && !darf && material) return null;
  return (
    <div ref={teil}>
      <SchrittMeldung
        wege={wege}
        eintrag={materialWeg(einheit.id)}
        gruende={schritte.gruende}
        onSenden={onSenden}
        onUeberholt={onUeberholt}
        onVerlust={focusTeil}
      />
      <Klappe titel="Material" teil="material" zahl={material ? anzahl : undefined} offen={offen}>
        <div className="ll-formular">
          {hasTaste && (
            <div className="ll-material-taste">
              <Taste gesperrt={gesperrt ?? fehlend} onClick={() => setIsSuchend(!isOffen)}>
                {isOffen ? 'Fertig' : 'Material zuordnen'}
              </Taste>
            </div>
          )}
          {/* Was die Einheit selbst nennt, steht da; „keine Freigabe“ widerspräche ihm. */}
          {fehlend && !hasTaste && (anzahl === 0 || zustand !== 'gesperrt') && (
            <p className="ll-akte-satz">{fehlend}</p>
          )}
          {isOffen && isAenderbar && (
            <MaterialZuordnen
              einsatzId={einsatzId}
              ziele={[
                { ort: { art: 'einheit', id: einheit.id }, text: einheit.name },
                ...fahrzeuge.map((f) => ({
                  ort: { art: 'fahrzeug' as const, id: f.id },
                  text: f.funkrufname,
                })),
              ]}
              material={material}
              schritte={schritte}
            />
          )}
          {gruppen.map((g) => (
            <section key={g.titel} aria-label={`Material ${g.titel}`}>
              {(gruppen.length > 1 || g.isAufFahrzeug) && (
                <div className="ll-akte-neben">{g.titel}</div>
              )}
              <ul className="ll-akte-liste">
                {g.posten.map((p) =>
                  isAenderbar ? (
                    <Posten
                      key={p.id}
                      posten={p as EinsatzMaterial}
                      isAufFahrzeug={g.isAufFahrzeug}
                      gesperrt={gesperrt}
                      schritte={schritte}
                    />
                  ) : (
                    <li key={p.id}>{`${p.bezeichnung}, ${standText(p)}`}</li>
                  ),
                )}
              </ul>
            </section>
          ))}
          {anzahl === 0 && material && <p className="ll-akte-satz">Kein Material</p>}
        </div>
      </Klappe>
    </div>
  );
}
