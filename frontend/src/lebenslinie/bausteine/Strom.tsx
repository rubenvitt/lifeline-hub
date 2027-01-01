import {
  memo,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { zahlText } from '../../anzeige/zahl';
import { useBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';
import { useRuhigeAnsage } from '../meldungen/useRuhigeAnsage';
import { useHinweisOrt } from '../rahmen/PlatzContext';
import { gruppiereStrom, isGleicheFolge, lastOf, teileStrom, type StromGruppe } from './stromStand';
import { Taste } from './Taste';
import { findZeile, useStromLauf } from './useStromLauf';
import { zeigeEintrag } from './zeigeEintrag';
import './NurVorlesen.css';
import './Strom.css';

export interface StromLage {
  isOffen: boolean;
  /** Noch nicht gesendet: Es hat keine Nummer. */
  isVorgemerkt: boolean;
}

/**
 * `keyVon`, `kopfVon`, `zeile`, `offen` und `isEigen` bleiben von Zeichnung zu Zeichnung dieselben
 * (`useCallback`): Sonst zeichnet jede Änderung alle Zeilen neu.
 */
export interface StromProps<T> {
  /** Älteste zuerst, in der Folge des Servers. Der Strom ordnet nichts um. */
  eintraege: readonly T[];
  /** Vorgemerkt und gesendet dieselbe (`client_id`): Sonst gälte das Gesendete als neu. */
  keyVon: (eintrag: T) => string;
  /** Der Kopf, unter dem er steht, etwa sein Tag. */
  kopfVon: (eintrag: T) => string;
  /** Was in der Zeile steht, ohne eigene Bedienung: Sie ist als Ganzes die Taste. */
  zeile: (eintrag: T, lage: StromLage) => ReactNode;
  /** Was unter der offenen Zeile steht, mit ihren Tasten. */
  offen?: (eintrag: T, lage: StromLage) => ReactNode;
  /** Was darunter immer steht, etwa die Tasten zu etwas Abgelehntem. Es zählt nicht als offen: Der Strom läuft weiter. */
  darunter?: (eintrag: T, lage: StromLage) => ReactNode;
  isOffen: (eintrag: T) => boolean;
  /** Druck auf die Zeile, auch auf die offene. */
  onOeffnen: (eintrag: T) => void;
  /** Älteste zuerst. */
  vorgemerkt?: readonly T[];
  /** Auf diesem Gerät eingetragen: Es steht sofort da und wird angesteuert. */
  isEigen?: (eintrag: T) => boolean;
  /** Was neu ist und noch nicht dasteht, bei jeder Änderung: Gelesen ist davon nichts. */
  onWartend?: (eintraege: readonly T[]) => void;
  /** Schlüssel des ersten ungelesenen Eintrags; davor steht `neuSeit`. */
  ungelesenAb?: string | null;
  neuSeit?: { text: string; taste?: string; onTaste?: () => void };
  /** Fehlt, wenn es nichts Älteres gibt. */
  onAeltere?: () => void;
  /** Fehlt, wenn das Ende im Fenster steht. Solange es da ist, läuft nichts mit. */
  onNeuere?: () => void;
  laedt?: 'aeltere' | 'neuere' | null;
  /** Was der Strom zeigt: Ordnung, Suche, Filter. Wechselt es, beginnt er von vorn, am Ende. */
  ansicht?: string;
  /** Ein Eintrag aus einem Verweis: Dort beginnt er statt am Ende. */
  ziel?: string | null;
}

interface Sprung {
  wohin: 'eigen' | 'neu' | 'ziel' | 'ende';
  key?: string;
  mitFokus?: boolean;
}

interface Stand {
  ansicht: string | undefined;
  /** Was schon dastand. */
  gezeigt: ReadonlySet<string>;
  /** Was schon vorgemerkt dastand; gesendet ist es nicht neu. */
  vorgemerkt: ReadonlySet<string>;
  ziel: string | null;
  isTief: boolean;
  hatGewartet: boolean;
  /** Nur der eigene Eintrag führte ans Ende: Fremdes wartet weiter, bis jemand es zeigt oder rollt. */
  isHingefuehrt: boolean;
  warAmEnde: boolean;
  sprung: Sprung | null;
}

const NICHTS: readonly never[] = [];
const isNie = () => false;

const SPRUNG: Record<string, (von: number, anzahl: number) => number> = {
  ArrowDown: (von) => von + 1,
  ArrowUp: (von) => von - 1,
  Home: () => 0,
  End: (_, anzahl) => anzahl - 1,
};

const neueText = (zahl: number) =>
  zahl === 1 ? '1 neuen zeigen' : `${zahlText(zahl)} neue zeigen`;

/**
 * Einträge von alt nach neu, das Neueste unten. Der Strom beginnt am Ende und läuft nur dort mit.
 * Liest jemand weiter oben, steht der Fokus in einer Zeile oder ist ein Eintrag offen, wartet Neues,
 * und am unteren Rand steht, wie viel. Als gelesen gilt nichts von selbst.
 *
 * Je Kopf eine Liste (`ol`) statt `role="feed"`: Ein Feed wächst nach unten durch Weiterlesen und
 * verlangt eigene Tasten; hier steht das Ende fest, und die Folge ist die sichtbare. Die Zeilen sind
 * zusammen ein Halt für Tab, Pfeile, Pos1 und Ende gehen zeilenweise, Enter öffnet an der Stelle.
 */
export function Strom<T>({
  eintraege,
  keyVon,
  kopfVon,
  zeile,
  offen,
  darunter,
  isOffen,
  onOeffnen,
  vorgemerkt = NICHTS,
  isEigen = isNie,
  onWartend,
  ungelesenAb = null,
  neuSeit,
  onAeltere,
  onNeuere,
  laedt = null,
  ansicht,
  ziel = null,
}: StromProps<T>) {
  const id = useId();
  const spalte = useRef<HTMLDivElement>(null);
  const fuss = useRef<HTMLDivElement>(null);
  const isTief = onNeuere !== undefined;
  const keys = useMemo(() => eintraege.map(keyVon), [eintraege, keyVon]);
  const vorKeys = useMemo(() => vorgemerkt.map(keyVon), [vorgemerkt, keyVon]);
  const [hasFokus, setHasFokus] = useState(false);
  const [fokus, setFokus] = useState<string | null>(null);
  const [stand, setStand] = useState<Stand>(() => ({
    ansicht,
    gezeigt: new Set(keys),
    vorgemerkt: new Set(vorKeys),
    ziel,
    isTief,
    hatGewartet: false,
    isHingefuehrt: false,
    warAmEnde: true,
    sprung: ziel ? { wohin: 'ziel', key: ziel } : null,
  }));

  const offene = useMemo(() => {
    const menge = new Set<string>();
    eintraege.forEach((e, i) => isOffen(e) && menge.add(keys[i]));
    vorgemerkt.forEach((e, i) => isOffen(e) && menge.add(vorKeys[i]));
    return menge;
  }, [eintraege, keys, vorgemerkt, vorKeys, isOffen]);

  // Was schon dasteht, hängt an `gezeigt`; damit `useStromLauf` die gezeigten Ränder kennt, wird erst
  // geteilt und dann gerollt.
  const teile = useMemo(
    () =>
      teileStrom(
        eintraege,
        keys,
        stand.gezeigt,
        (e, key) => isEigen(e) || stand.vorgemerkt.has(key),
        stand.isTief,
      ),
    [eintraege, keys, stand.gezeigt, stand.vorgemerkt, stand.isTief, isEigen],
  );
  const [amEndeZuletzt, setAmEndeZuletzt] = useState(true);
  const isNeueAnsicht = stand.ansicht !== ansicht;
  const hasZielWechsel = stand.ziel !== ziel;
  const isHingefuehrt = stand.isHingefuehrt && (amEndeZuletzt || !stand.warAmEnde);
  const haelt =
    !isNeueAnsicht &&
    !(hasZielWechsel && ziel !== null) &&
    (!amEndeZuletzt || hasFokus || offene.size > 0 || isHingefuehrt);
  // Kommt nur Wartendes dazu, ändert sich nichts, was dasteht: Dann zeichnet auch nichts neu.
  const [gemerkt] = useState<{ sichtbar: readonly T[]; gruppen: readonly StromGruppe<T>[] }>(
    () => ({
      sichtbar: eintraege,
      gruppen: NICHTS,
    }),
  );
  const sichtbar = useMemo(() => {
    const neu = haelt ? teile.sichtbar : eintraege;
    if (!isGleicheFolge(gemerkt.sichtbar, neu)) gemerkt.sichtbar = neu;
    return gemerkt.sichtbar;
  }, [gemerkt, haelt, teile, eintraege]);
  const wartend = haelt ? teile.wartend : NICHTS;
  useLayoutEffect(() => {
    onWartend?.(
      wartend.length > 0 ? eintraege.filter((_, i) => wartend.includes(keys[i])) : NICHTS,
    );
  }, [onWartend, wartend, eintraege, keys]);
  useLayoutEffect(() => () => onWartend?.(NICHTS), [onWartend]);

  const mitTasten = useMemo(
    () =>
      vorKeys.filter((_, i) => darunter?.(vorgemerkt[i], { isOffen: false, isVorgemerkt: true })),
    [vorKeys, vorgemerkt, darunter],
  );
  // Abgelehntes hat niemand eben eingetragen: Es kommt ins Bild wie Tasten, die dazukommen (unten).
  const eigenes =
    lastOf(teile.eigen, (key) => !stand.vorgemerkt.has(key)) ??
    lastOf(
      vorKeys,
      (key) => !stand.vorgemerkt.has(key) && !stand.gezeigt.has(key) && !mitTasten.includes(key),
    );
  const gezeigtNeu = useMemo(() => sichtbar.map(keyVon), [sichtbar, keyVon]);
  const isVeraltet =
    isNeueAnsicht ||
    hasZielWechsel ||
    stand.isTief !== isTief ||
    stand.isHingefuehrt !== isHingefuehrt ||
    stand.warAmEnde !== amEndeZuletzt ||
    stand.hatGewartet !== wartend.length > 0 ||
    [...stand.vorgemerkt].some((key) => !vorKeys.includes(key)) ||
    vorKeys.some((key) => !stand.vorgemerkt.has(key)) ||
    gezeigtNeu.some((key) => !stand.gezeigt.has(key));
  if (isVeraltet) {
    const next = (): Sprung | null => {
      if (isNeueAnsicht) return null;
      if (hasZielWechsel && ziel !== null) return { wohin: 'ziel', key: ziel };
      if (eigenes !== undefined) return { wohin: 'eigen', key: eigenes };
      if (!haelt && stand.hatGewartet && teile.wartend.length > 0)
        return { wohin: 'neu', key: teile.wartend[0] };
      if (teile.isFremd) return { wohin: 'ende' };
      return stand.sprung;
    };
    setStand({
      ansicht,
      gezeigt: isNeueAnsicht ? new Set(gezeigtNeu) : new Set([...stand.gezeigt, ...gezeigtNeu]),
      vorgemerkt: new Set(vorKeys),
      ziel,
      isTief,
      hatGewartet: wartend.length > 0,
      isHingefuehrt: isHingefuehrt || (eigenes !== undefined && wartend.length > 0),
      warAmEnde: amEndeZuletzt,
      sprung: next(),
    });
  }

  const gruppen = useMemo(
    () => (gemerkt.gruppen = gruppiereStrom(sichtbar, keyVon, kopfVon, gemerkt.gruppen)),
    [gemerkt, sichtbar, keyVon, kopfVon],
  );
  const { amEnde, zumEnde, oberste, merke, isRueckweg } = useStromLauf({
    spalte,
    fuss,
    juengste: lastOf(vorKeys) ?? lastOf(gezeigtNeu),
    aelteste: gezeigtNeu[0],
    anzahl: sichtbar.length + vorgemerkt.length,
    ansicht,
    hasEnde: !isTief,
    hasZiel: ziel !== null,
  });
  if (amEnde !== amEndeZuletzt) setAmEndeZuletzt(amEnde);

  const zeilen = () => [
    ...(spalte.current?.querySelectorAll<HTMLElement>('.ll-strom-zeile') ?? []),
  ];
  const { sprung } = stand;
  useLayoutEffect(() => {
    // Zurück geht vor: Dort stand die Person zuletzt.
    if (!sprung || isRueckweg()) return;
    const el = sprung.key === undefined ? undefined : findZeile(spalte.current, sprung.key);
    const isLetzte = el !== undefined && el === lastOf(zeilen())?.closest('li');
    if (sprung.wohin === 'ende' || (sprung.wohin === 'eigen' && isLetzte)) zumEnde();
    if (sprung.wohin === 'neu') el?.scrollIntoView?.({ block: 'start', behavior: 'instant' });
    if (sprung.wohin === 'eigen') zeigeEintrag(el);
    if (sprung.wohin === 'ziel') el?.scrollIntoView?.({ block: 'center', behavior: 'instant' });
    if (sprung.mitFokus)
      el?.querySelector<HTMLElement>('.ll-strom-zeile')?.focus({ preventScroll: true });
  }, [sprung, zumEnde, isRueckweg]);

  // Geht ein Eintrag auf oder zu, bleibt er im Bild: Der offene Teil läge sonst hinter der Leiste, und
  // zugeklappt läge die Zeile über dem Kopf.
  const offenZuletzt = useRef(offene);
  useLayoutEffect(() => {
    const vorher = offenZuletzt.current;
    offenZuletzt.current = offene;
    if (vorher === offene || isRueckweg()) return;
    for (const key of [...offene, ...vorher]) {
      if (offene.has(key) !== vorher.has(key)) zeigeEintrag(findZeile(spalte.current, key));
    }
  }, [offene, isRueckweg]);

  // Lehnt der Server etwas Vorgemerktes ab, kommen Tasten dazu. Wer am Ende steht und nichts liest, sieht
  // sie; sonst wüchsen sie hinter der Leiste.
  const mitTastenZuletzt = useRef(mitTasten);
  const isFrei = amEndeZuletzt && !hasFokus && offene.size === 0;
  useLayoutEffect(() => {
    const vorher = mitTastenZuletzt.current;
    mitTastenZuletzt.current = mitTasten;
    const neu = lastOf(mitTasten, (key) => !vorher.includes(key));
    if (neu !== undefined && isFrei && !isRueckweg()) zeigeEintrag(findZeile(spalte.current, neu));
  }, [mitTasten, isFrei, isRueckweg]);

  // Baut React eine Zeile neu oder klappt der Teil unter dem Fokus zu, ginge er verloren, ohne dass der
  // Browser es meldet. Ging sie in einer anderen auf, etwa in einem Bündel, ist es die davor.
  const keysZuletzt = useRef(gezeigtNeu);
  const checkFokus = useEffectEvent(() => {
    const vorher = keysZuletzt.current;
    keysZuletzt.current = gezeigtNeu;
    if (fokus !== null && document.activeElement === document.body) {
      const bisDahin = vorher.slice(0, Math.max(0, vorher.indexOf(fokus)));
      const el =
        findZeile(spalte.current, fokus) ??
        findZeile(spalte.current, lastOf(bisDahin, (key) => gezeigtNeu.includes(key)) ?? '');
      if (el) el.querySelector<HTMLElement>('.ll-strom-zeile')?.focus({ preventScroll: true });
      else setFokus(null);
    }
    setHasFokus(spalte.current?.contains(document.activeElement) ?? false);
  });
  useLayoutEffect(() => checkFokus());
  useLayoutEffect(merke);

  const [handler] = useState(() => ({ onOeffnen }));
  useLayoutEffect(() => {
    handler.onOeffnen = onOeffnen;
  });
  const press = useMemo(() => (eintrag: T) => handler.onOeffnen(eintrag), [handler]);

  const handleTaste = (e: KeyboardEvent) => {
    const sprung = SPRUNG[e.key];
    if (!sprung || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const alle = zeilen();
    const von = alle.indexOf(e.target as HTMLElement);
    if (von < 0) return;
    e.preventDefault();
    const nach = alle[sprung(von, alle.length)];
    nach?.focus({ preventScroll: true });
    nach?.closest('li')?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
  };
  const handleFocus = (e: FocusEvent) => {
    setHasFokus(true);
    setFokus((e.target as Element).closest<HTMLElement>('[data-zeile]')?.dataset.zeile ?? null);
  };
  const handleBlur = (e: FocusEvent) => {
    // Gibt nur das Fenster den Fokus ab, bleibt er für den Browser, wo er ist.
    const wohin = e.relatedTarget ?? document.activeElement;
    if (e.currentTarget.contains(wohin)) return;
    setHasFokus(false);
    setFokus(null);
  };

  const showNeue = () => {
    const mitFokus = document.activeElement?.matches(':focus-visible') ?? false;
    setStand((s) => ({
      ...s,
      gezeigt: new Set([...s.gezeigt, ...keys]),
      hatGewartet: false,
      isHingefuehrt: false,
      sprung: { wohin: 'neu', key: teile.wartend[0], mitFokus },
    }));
  };

  const alleKeys = [...gezeigtNeu, ...vorKeys];
  const halt =
    [fokus, amEnde ? null : oberste].find((k) => k != null && alleKeys.includes(k)) ??
    lastOf(alleKeys);
  const gemeinsam = { offene, halt, ungelesenAb, neuSeit, zeile, offen, darunter, onDruck: press };
  return (
    <div className="ll-strom" data-wartet={wartend.length > 0 ? '' : undefined}>
      {onAeltere && (
        <div className="ll-strom-laden">
          <Taste laeuft={laedt === 'aeltere'} onClick={onAeltere}>
            Ältere laden
          </Taste>
        </div>
      )}
      <div
        ref={spalte}
        className="ll-strom-spalte"
        onKeyDown={handleTaste}
        onFocus={handleFocus}
        onBlur={handleBlur}
      >
        {gruppen.map((g) => (
          <Gruppe
            key={g.key}
            id={`${id}-${g.key}`}
            titel={g.titel}
            eintraege={g.eintraege}
            keys={g.keys}
            {...angabenFuer(g.keys, gemeinsam)}
          />
        ))}
        {vorgemerkt.length > 0 && (
          <Gruppe
            id={`${id}-vorgemerkt`}
            titel="Vorgemerkt"
            eintraege={vorgemerkt}
            keys={vorKeys}
            isVorgemerkt
            {...angabenFuer(vorKeys, { ...gemeinsam, ungelesenAb: null })}
          />
        )}
      </div>
      {onNeuere && (
        <div className="ll-strom-laden">
          <Taste laeuft={laedt === 'neuere'} onClick={onNeuere}>
            Neuere laden
          </Taste>
        </div>
      )}
      <Neues text={wartend.length > 0 ? neueText(wartend.length) : ''} onZeigen={showNeue} />
      <div ref={fuss} className="ll-strom-platz" aria-hidden="true" />
    </div>
  );
}

interface Gemeinsam<T>
  extends
    Pick<StromProps<T>, 'zeile' | 'offen' | 'darunter' | 'neuSeit'>,
    Required<Pick<StromProps<T>, 'ungelesenAb'>> {
  offene: ReadonlySet<string>;
  halt: string | undefined;
  onDruck: (eintrag: T) => void;
}

/** Für eine Gruppe nur, was sie betrifft: Sonst zeichneten alle neu, wenn der Halt wandert. */
function angabenFuer<T>(
  keys: readonly string[],
  { offene, halt, ungelesenAb, neuSeit, zeile, offen, darunter, onDruck }: Gemeinsam<T>,
) {
  const hier: readonly string[] = offene.size > 0 ? keys.filter((key) => offene.has(key)) : NICHTS;
  const isMarkeHier = ungelesenAb !== null && neuSeit !== undefined && keys.includes(ungelesenAb);
  return {
    zeile,
    offen,
    darunter,
    onDruck,
    offene: hier.length > 0 ? hier : NICHTS,
    halt: halt !== undefined && keys.includes(halt) ? halt : undefined,
    marke: isMarkeHier ? ungelesenAb : undefined,
    neuSeit: isMarkeHier ? neuSeit : undefined,
  };
}

interface GruppeProps<T> extends ReturnType<typeof angabenFuer<T>> {
  id: string;
  titel: string;
  eintraege: readonly T[];
  keys: readonly string[];
  isVorgemerkt?: boolean;
}

/** Ein Kopf und seine Einträge. Gemerkt wie die Zeile: Was sich in einem Tag ändert, lässt die anderen stehen. */
const Gruppe = memo(function Gruppe<T>({
  id,
  titel,
  eintraege,
  keys,
  isVorgemerkt = false,
  offene,
  halt,
  marke,
  neuSeit,
  ...zeichner
}: GruppeProps<T>) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="ll-strom-kopf">
        {titel}
      </h2>
      <ol className="ll-strom-liste">
        {eintraege.map((eintrag, i) => {
          const key = keys[i];
          const zeile = (
            <StromZeile
              key={key}
              id={`${id}-${key}`}
              schluessel={key}
              eintrag={eintrag}
              isOffen={offene.includes(key)}
              isVorgemerkt={isVorgemerkt}
              isHalt={key === halt}
              {...zeichner}
            />
          );
          return key === marke && neuSeit
            ? [<NeuSeit key="neu-seit" {...neuSeit} />, zeile]
            : zeile;
        })}
      </ol>
    </section>
  );
}) as <T>(props: GruppeProps<T>) => ReactNode;

interface StromZeileProps<T> {
  id: string;
  schluessel: string;
  eintrag: T;
  isOffen: boolean;
  isVorgemerkt: boolean;
  isHalt: boolean;
  zeile: StromProps<T>['zeile'];
  offen: StromProps<T>['offen'];
  darunter: StromProps<T>['darunter'];
  onDruck: (eintrag: T) => void;
}

/** Gemerkt: Beim Rollen und wenn Neues kommt, zeichnen nur die Zeilen neu, die sich ändern. */
const StromZeile = memo(function StromZeile<T>({
  id,
  schluessel,
  eintrag,
  isOffen,
  isVorgemerkt,
  isHalt,
  zeile,
  offen,
  darunter,
  onDruck,
}: StromZeileProps<T>) {
  const lage = { isOffen, isVorgemerkt };
  const teil = isOffen && offen ? offen(eintrag, lage) : null;
  const immer = darunter?.(eintrag, lage);
  return (
    <li data-zeile={schluessel} data-vorgemerkt={isVorgemerkt ? '' : undefined}>
      <button
        type="button"
        className="ll-strom-zeile"
        aria-expanded={isOffen}
        aria-controls={teil ? id : undefined}
        tabIndex={isHalt ? 0 : -1}
        onClick={(e) => {
          // Safari gibt einer gedrückten Taste keinen Fokus; Neues soll auch dort warten.
          e.currentTarget.focus({ preventScroll: true });
          onDruck(eintrag);
        }}
      >
        {zeile(eintrag, lage)}
      </button>
      {teil && (
        <div id={id} className="ll-strom-offen">
          {teil}
        </div>
      )}
      {immer && (
        <div className="ll-strom-offen" data-immer="">
          {immer}
        </div>
      )}
    </li>
  );
}) as <T>(props: StromZeileProps<T>) => ReactNode;

function NeuSeit({ text, taste, onTaste }: NonNullable<StromProps<unknown>['neuSeit']>) {
  return (
    <li className="ll-strom-neuseit">
      <span>{text}</span>
      {taste && onTaste && <Taste onClick={onTaste}>{taste}</Taste>}
    </li>
  );
}

/**
 * Die Taste am unteren Rand, quer am Handy neben dem Titel der Seite: Dort deckte sie sonst die
 * Zeilen zu. Vorgelesen wird sie nur ab und zu (`useRuhigeAnsage`).
 */
function Neues({ text, onZeigen }: { text: string; onZeigen: () => void }) {
  const ansage = useRuhigeAnsage(text);
  const riegel = useBestaetigungsRiegel();
  const isDa = text !== '';
  // Erscheint sie unter Finger oder Zeiger, galt sein Druck noch der Zeile darunter.
  const isGedrueckt = useRef(false);
  const kamUnterDruck = useRef(false);
  useEffect(() => {
    const down = () => {
      isGedrueckt.current = true;
      kamUnterDruck.current = false;
    };
    const up = () => {
      isGedrueckt.current = false;
      if (kamUnterDruck.current) riegel.angefragt();
      kamUnterDruck.current = false;
    };
    const optionen = { capture: true, passive: true };
    document.addEventListener('pointerdown', down, optionen);
    for (const art of ['pointerup', 'pointercancel']) document.addEventListener(art, up, optionen);
    return () => {
      document.removeEventListener('pointerdown', down, optionen);
      for (const art of ['pointerup', 'pointercancel'])
        document.removeEventListener(art, up, optionen);
    };
  }, [riegel]);
  useLayoutEffect(() => {
    if (!isDa) return;
    riegel.angefragt();
    kamUnterDruck.current = isGedrueckt.current;
  }, [isDa, riegel]);
  const imKopf = useHinweisOrt(isDa);
  const taste = isDa && (
    <Taste
      onClick={() => {
        if (!riegel.gesperrt()) onZeigen();
      }}
    >
      {text}
    </Taste>
  );
  return (
    <div className="ll-strom-neues">
      <span role="status" className="ll-nur-vorlesen">
        {ansage}
      </span>
      {imKopf ? createPortal(taste, imKopf) : taste}
    </div>
  );
}
