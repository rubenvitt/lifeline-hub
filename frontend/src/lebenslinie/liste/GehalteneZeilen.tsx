import { useEffect, useEffectEvent, useLayoutEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { readRahmenOben } from '../../components/rahmenOben';
import { rahmenUntenPx } from '../../components/rahmenUnten';
import { useBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';
import { Taste, Zeilen } from '../bausteine';
import { useHinweisOrt } from '../rahmen/PlatzContext';
import { ListenAnker } from './ListenAnker';
import { useGehalteneZeilen, type HalteGruppe, type HalteZeile } from './useGehalteneZeilen';
import { useRuhigeAnsage } from './useRuhigeAnsage';
import '../bausteine/NurVorlesen.css';
import './Listenseite.css';

interface GehalteneZeilenProps<K extends string> {
  /** Wie die Liste jetzt stünde. Der `key` einer Zeile ist zugleich ihre `id`. */
  gruppen: readonly HalteGruppe<K>[];
  /** Was es noch gibt, die Liste mit ihren Filtern aber nicht zeigt. */
  uebrige?: readonly HalteZeile<K>[];
  /** Die Gruppe, die auch beim Zielen wächst. */
  sofort: string;
  /** Alles, was es gibt, auch was kein Filter zeigt: Nur was darin dazukommt, ist neu. */
  alle: readonly K[];
  /** Was nicht als neu zählt, etwa was die Person selbst angelegt hat. */
  bekannte: ReadonlySet<K>;
  /** Was die Liste zeigt: Frage, Filter, Suche. Wechselt sie, beginnt die Liste von vorn. */
  ansicht: string;
  /** Ändert er sich, hat die Person selbst etwas an der Liste getan; es steht gleich da. */
  schritt?: string;
  /** Wie die Zeile am unteren Rand es nennt: „3 neue Meldungen“. */
  nennt: (neue: readonly K[], weitere: readonly K[]) => string;
  /** Wie an `Zeilen`. */
  spalten?: readonly string[];
  aktiv: K | null;
  onWahl: (key: K) => void;
  unten?: ReactNode;
  /** Was dasteht, wenn die Liste nichts zeigt. */
  leer?: ReactNode;
}

/** Ganz oder zum größeren Teil zwischen Kopf und unterer Leiste. */
function isImBild(zeile: HTMLElement): boolean {
  const { top, bottom } = zeile.getBoundingClientRect();
  const mitte = (top + bottom) / 2;
  return mitte > readRahmenOben() && mitte < window.innerHeight - rahmenUntenPx();
}

/**
 * Die Liste, in der nichts wegrutscht: Solange jemand zielt, wartet Neues, und am unteren Rand steht,
 * wie viel. Dieselbe Zeile nennt auch, was schon in der Liste steht, aber außerhalb des Bilds
 * dazukam. Ein Druck zeigt alles und führt zum ersten davon.
 */
export function GehalteneZeilen<K extends string>({
  gruppen: frisch,
  uebrige,
  sofort,
  alle,
  bekannte,
  ansicht,
  schritt = '',
  nennt,
  leer,
  unten,
  ...rest
}: GehalteneZeilenProps<K>) {
  const { zielen, isZielend, gruppen, neue, weitere, uebernehmen, markGesehen } =
    useGehalteneZeilen({
      gruppen: frisch,
      uebrige,
      sofort,
      alle,
      bekannte,

      stand: `${ansicht}|${schritt}`,
    });

  const checkGesehen = useEffectEvent(() => {
    if (document.hidden) return;
    const gesehen = neue.filter((key) => {
      const zeile = document.getElementById(key);
      return zeile !== null && !zeile.closest('[inert]') && isImBild(zeile);
    });
    if (gesehen.length > 0) markGesehen(gesehen);
  });
  useLayoutEffect(() => checkGesehen());
  useEffect(() => {
    let bild = 0;
    const listener = () => {
      cancelAnimationFrame(bild);
      bild = requestAnimationFrame(() => checkGesehen());
    };
    window.addEventListener('scroll', listener, { passive: true });
    window.addEventListener('resize', listener);
    document.addEventListener('visibilitychange', listener);
    return () => {
      cancelAnimationFrame(bild);
      window.removeEventListener('scroll', listener);
      window.removeEventListener('resize', listener);
      document.removeEventListener('visibilitychange', listener);
    };
  }, []);

  /** Dorthin geht es, sobald die Liste alles zeigt. */
  const [sprung, setSprung] = useState<{ key: K } | null>(null);
  useLayoutEffect(() => {
    if (!sprung) return;
    const zeile = document.getElementById(sprung.key);
    zeile?.scrollIntoView?.({ block: 'center', behavior: 'instant' });
    zeile?.focus({ preventScroll: true });
  }, [sprung]);
  const showNeue = () => {
    const key = neue[0] ?? weitere[0];
    if (key) setSprung({ key });
    uebernehmen();
  };

  const text = neue.length + weitere.length > 0 ? nennt(neue, weitere) : '';
  const hasZeilen = gruppen.length > 0;
  return (
    <>
      <ListenAnker zielen={zielen} isZielend={isZielend} ansicht={ansicht}>
        {hasZeilen && <Zeilen<K> gruppen={gruppen} unten={unten} {...rest} />}
        {/* Hält noch jemand die letzte Zeile, ist sie nicht leer. */}
        {gruppen.every(
          (g) => g.zeilen.length <= (frisch.find((f) => f.key === g.key)?.zeilen.length ?? 0),
        ) && leer}
        {!hasZeilen && unten}
      </ListenAnker>
      <Neues text={text} hasFinger={zielen.hasFinger} onZeigen={showNeue} />
    </>
  );
}

/**
 * Die Taste am unteren Rand, quer am Handy neben dem Titel der Seite: Dort deckte sie sonst die Suche zu.
 * Vorgelesen wird sie nur ab und zu (`useRuhigeAnsage`).
 */
function Neues({
  text,
  hasFinger,
  onZeigen,
}: {
  text: string;
  hasFinger: () => boolean;
  onZeigen: () => void;
}) {
  const ansage = useRuhigeAnsage(text);
  const riegel = useBestaetigungsRiegel();
  const [isDa, setIsDa] = useState(false);
  const show = useEffectEvent(() => {
    if (hasFinger()) return;
    // Erscheint sie unter dem Zeiger, galt sein Druck noch der Zeile darunter.
    riegel.angefragt();
    setIsDa(true);
  });
  const isLeer = text === '';
  if (isLeer && isDa) setIsDa(false);
  useLayoutEffect(() => {
    if (isLeer || isDa) return;
    show();
    // Liegt ein Finger auf, kommt sie erst, wenn er weg ist: Sein Druck gilt der Zeile, die da steht.
    const listener = () => setTimeout(show, 0);
    for (const name of ['touchend', 'touchcancel']) document.addEventListener(name, listener);
    return () => {
      for (const name of ['touchend', 'touchcancel']) document.removeEventListener(name, listener);
    };
  }, [isLeer, isDa]);
  const imKopf = useHinweisOrt(isDa && !isLeer);
  const taste = isDa && !isLeer && (
    <Taste
      onClick={() => {
        if (!riegel.gesperrt()) onZeigen();
      }}
    >
      {text}
    </Taste>
  );
  return (
    <div className="ll-listenseite-neues">
      <span role="status" className="ll-nur-vorlesen">
        {ansage}
      </span>
      {imKopf ? createPortal(taste, imKopf) : taste}
    </div>
  );
}
