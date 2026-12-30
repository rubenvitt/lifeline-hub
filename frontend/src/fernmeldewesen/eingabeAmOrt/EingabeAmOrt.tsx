import { useQuery } from '@tanstack/react-query';
import { Button, Drawer, Popover, theme } from 'antd';
import type { TooltipRef } from 'antd/es/tooltip';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { ladeEinsatz } from '../../api/einsaetze';
import { einsatzKeys } from '../../api/queryKeys';
import { useAuth } from '../../auth/AuthContext';
import { useRollen } from '../../components/instrument';
import { wertKnopfStil } from '../../components/BemerkungZelle';
import { useViewport } from '../../components/useViewport';
import { useModulFreigabe } from '../../einsatz/useModulFreigabe';
import { darfImEinsatzSchreiben } from '../../einsatz/schreibrecht';
import { OHNE_VERBINDUNG_NICHT_AENDERBAR, useOhneVerbindung } from '../../offline/verbindung';
import type { Rechtsquelle } from '../fernmeldeskizze';
import { KEIN_SCHREIBRECHT_IM_EINSATZ, rechtGrund } from '../skizze/bedienung';
import { useNetzQuellen } from '../useNetzQuellen';
import { skizzenRechte, useSkizzenAktionen } from '../useSkizzenAktionen';
import KommunikationsFormular from './KommunikationsFormular';
import {
  angabenDerStelle,
  FELD_ETIKETT,
  stelleAus,
  vorgabeArt,
  type AngabenFeld,
  type LueckenArt,
  type StellenArt,
} from './kommunikationsangaben';

/**
 * Eingabe am Ort (LLH-2600; Entwurf LLH-2309, Bild K2; freigegeben 15.12.2026): EIN Baustein, mit
 * dem Organigramm, Funkplan-Tabelle und Skizze die Kommunikationsangaben einer Stelle dort ändern,
 * wo sie stehen. Schnittstelle: `/mnt/project-files/LLH-2600/schnittstelle.md`.
 *
 * - {@link EingabeAmOrtBereich} einmal je Seite: liest Freigabe, Netzquellen, Schreibwege, Rechte
 *   und Verbindung selbst; höchstens eine offene Eingabe.
 * - {@link AmOrt}: ein gefülltes Feld wird zum Knopf, {@link LueckeAmOrt}: eine fehlende Angabe als
 *   gestricheltes Feld in Achtung (`data-luecke="<stelle>:<art>"` für den ‹ ›-Sprung, LLH-2603).
 * - {@link useEingabeAmOrt}: `oeffne`, `recht`, `offen` für eigene Auslöser (SVG der Skizze).
 *
 * Fükw und Tablet zeigen die Eingabe als Popover am Auslöser, das Handy (unter `md`) als Blatt von
 * unten. Ein Klick daneben schließt nur eine unveränderte Eingabe; gespeichert wird nie beim
 * Verlassen. Der Fokus kehrt beim Schließen zum Auslöser zurück.
 */

export type RechtAmOrt = { darf: true } | { darf: false; grund: string };

export interface OeffneAmOrt {
  stelle: string;
  feld: AngabenFeld;
  /** Das Element, an dem die Eingabe steht und zu dem der Fokus zurückkehrt. */
  anker: Element;
  onSchliessen?: () => void;
}

export interface EingabeAmOrt {
  /** Öffnet die Eingabe; `false`, wenn sie nicht öffnet (kein Recht, Stelle fehlt, Entwurf offen). */
  oeffne: (o: OeffneAmOrt) => boolean;
  recht: (stelle: string, feld: AngabenFeld) => RechtAmOrt;
  offen: { stelle: string; feld: AngabenFeld } | null;
}

/** Ohne Bereich: nichts öffnet, alles bleibt lesbar. */
const OHNE_BEREICH: EingabeAmOrt = {
  oeffne: () => false,
  recht: () => ({ darf: false, grund: KEIN_SCHREIBRECHT_IM_EINSATZ }),
  offen: null,
};

const Kontext = createContext<EingabeAmOrt>(OHNE_BEREICH);

export function useEingabeAmOrt(): EingabeAmOrt {
  return useContext(Kontext);
}

/** Wessen Recht die Angaben einer Stelle schreibt (wie `skizzenRechte`, LLH-1180). */
const RECHT_DER_STELLE: Record<StellenArt, Rechtsquelle> = {
  fuehrungsstelle: 'verwaltung',
  abschnitt: 'einsatzabschnitte',
  einheit: 'einheiten',
  extern: 'fernmeldewesen',
};

/** Die Lage des Ankers in Seitenkoordinaten, nachgeführt bei Bildlauf und Größenänderung. */
interface Lage {
  top: number;
  left: number;
  width: number;
  height: number;
}

function useAnkerLage(anker: Element | null): Lage | null {
  const [lage, setLage] = useState<Lage | null>(null);
  useLayoutEffect(() => {
    if (!anker) {
      setLage(null);
      return;
    }
    let raf = 0;
    const miss = () => {
      raf = 0;
      // Ein Anker, der live verschwindet (Zeile neu gebaut), hält die letzte Lage.
      if (!anker.isConnected) return;
      const r = anker.getBoundingClientRect();
      setLage((alt) => {
        const neu = {
          top: r.top + window.scrollY,
          left: r.left + window.scrollX,
          width: r.width,
          height: r.height,
        };
        return alt &&
          alt.top === neu.top &&
          alt.left === neu.left &&
          alt.width === neu.width &&
          alt.height === neu.height
          ? alt
          : neu;
      });
    };
    const plane = () => {
      if (!raf) raf = requestAnimationFrame(miss);
    };
    miss();
    window.addEventListener('scroll', plane, true);
    window.addEventListener('resize', plane);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(plane);
    ro?.observe(anker);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('scroll', plane, true);
      window.removeEventListener('resize', plane);
      ro?.disconnect();
    };
  }, [anker]);
  return lage;
}

/** Ziele außerhalb der Eingabe, deren Klick sie nicht schließt: Auswahllisten, Rückfrage. */
const NICHT_DANEBEN = '.ant-select-dropdown, .ant-modal-root, .ant-modal-wrap, .ant-message';

interface Offen extends OeffneAmOrt {
  /** Zählt jedes Öffnen, damit ein erneuter Klick auf denselben Teil den Fokus wieder setzt. */
  nr: number;
}

export function EingabeAmOrtBereich({
  einsatzId,
  nurLesen,
  children,
}: {
  einsatzId: number;
  /**
   * Lesend mit diesem Grund, etwa solange eine Fassung angesehen wird (LLH-2604): nichts öffnet,
   * Lücken stehen als Marke mit dem Grund da.
   */
  nurLesen?: string | null;
  children: ReactNode;
}) {
  const { benutzer } = useAuth();
  const freigabe = useModulFreigabe(einsatzId, 'fernmeldewesen');
  const ohneVerbindung = useOhneVerbindung();
  const quellen = useNetzQuellen(einsatzId, freigabe, ohneVerbindung);
  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const darfSchreiben =
    freigabe.zustand === 'frei' &&
    darfImEinsatzSchreiben(einsatzQuery.data, 'fernmeldewesen') &&
    !ohneVerbindung;
  const rechte = useMemo(
    () =>
      darfSchreiben ? skizzenRechte(einsatzQuery.data, benutzer, quellen.freigaben) : undefined,
    [darfSchreiben, einsatzQuery.data, benutzer, quellen.freigaben],
  );
  const aktionen = useSkizzenAktionen(einsatzId, darfSchreiben);
  const { abschnitte, einheiten, fuehrungsstelle, stellen } = quellen;
  const angabenQuellen = useMemo(
    () => ({ abschnitte, einheiten, fuehrungsstelle, stellen }),
    [abschnitte, einheiten, fuehrungsstelle, stellen],
  );

  const recht = useCallback(
    (stelle: string, feld: AngabenFeld): RechtAmOrt => {
      const ziel = stelleAus(stelle);
      if (!ziel) return { darf: false, grund: 'Ohne Kommunikationsangaben' };
      if (feld === 'rufname' && ziel.art === 'extern') {
        return { darf: false, grund: 'Ohne Funkrufname' };
      }
      if (ohneVerbindung) return { darf: false, grund: OHNE_VERBINDUNG_NICHT_AENDERBAR };
      if (!aktionen || !rechte) return { darf: false, grund: KEIN_SCHREIBRECHT_IM_EINSATZ };
      const quelle = RECHT_DER_STELLE[ziel.art];
      if (rechte[quelle] !== true) return { darf: false, grund: rechtGrund(quelle) };
      if (!angabenDerStelle(stelle, angabenQuellen)) {
        return { darf: false, grund: 'Angaben nicht geladen' };
      }
      return { darf: true };
    },
    [ohneVerbindung, aktionen, rechte, angabenQuellen],
  );

  const [offen, setOffen] = useState<Offen | null>(null);
  const offenRef = useRef<Offen | null>(null);
  offenRef.current = offen;
  const zaehler = useRef(0);
  // Geändert als Zustand (das Blatt schließt dann nicht beim Tippen daneben) und als Ref (für den
  // Zeiger-Hörer und `oeffne`, ohne sie bei jeder Eingabe neu zu bauen).
  const [geaendert, setGeaendert] = useState(false);
  const geaendertRef = useRef(false);
  const sendetRef = useRef(false);
  const inhaltRef = useRef<HTMLDivElement | null>(null);
  // Die ausstehende Fokusrückgabe an den alten Auslöser; eine neue Eingabe hebt sie auf.
  const rueckgabeRef = useRef(0);

  const schliessen = useCallback(() => {
    const alt = offenRef.current;
    offenRef.current = null;
    setOffen(null);
    setGeaendert(false);
    geaendertRef.current = false;
    sendetRef.current = false;
    if (!alt) return;
    alt.onSchliessen?.();
    // Fokus zurück zum Auslöser, sobald die Eingabe weg ist; nicht, wenn im selben Frame schon
    // die nächste aufging (sonst nähme die alte Rückgabe ihr den Fokus).
    cancelAnimationFrame(rueckgabeRef.current);
    rueckgabeRef.current = requestAnimationFrame(() => {
      rueckgabeRef.current = 0;
      if (offenRef.current) return;
      if (alt.anker.isConnected) (alt.anker as HTMLElement | SVGElement).focus?.();
    });
  }, []);

  const oeffne = useCallback(
    (o: OeffneAmOrt): boolean => {
      if (!recht(o.stelle, o.feld).darf) return false;
      if (offen && offen.stelle !== o.stelle && (geaendertRef.current || sendetRef.current)) {
        // Ein offener Entwurf geht vor: höchstens eine Eingabe, nichts geht still verloren.
        inhaltRef.current
          ?.querySelector<HTMLElement>('input, button')
          ?.focus({ preventScroll: true });
        return false;
      }
      zaehler.current += 1;
      cancelAnimationFrame(rueckgabeRef.current);
      rueckgabeRef.current = 0;
      if (offen && offen.stelle !== o.stelle) offen.onSchliessen?.();
      setOffen({ ...o, nr: zaehler.current });
      return true;
    },
    [recht, offen],
  );

  // Klick daneben schließt eine unveränderte Eingabe; eine geänderte bleibt offen (LLH-1829).
  useEffect(() => {
    if (!offen) return;
    const beiZeiger = (e: PointerEvent) => {
      const ziel = e.target;
      if (!(ziel instanceof Element)) return;
      if (inhaltRef.current?.contains(ziel) || offen.anker.contains(ziel)) return;
      if (ziel.closest(NICHT_DANEBEN)) return;
      // Ein anderer Auslöser öffnet selbst (`oeffne`); das Schließen hier käme ihm zuvor.
      if (ziel.closest('[data-lfh="am-ort"], [data-luecke], [data-lfh="luecke-am-ort"]')) return;
      if (geaendertRef.current || sendetRef.current) return;
      schliessen();
    };
    document.addEventListener('pointerdown', beiZeiger, true);
    return () => document.removeEventListener('pointerdown', beiZeiger, true);
  }, [offen, schliessen]);

  const angaben = offen ? angabenDerStelle(offen.stelle, angabenQuellen) : null;
  // Gibt es die Stelle nicht mehr (live entfernt), schließt die Eingabe.
  useEffect(() => {
    if (offen && !angaben) schliessen();
  }, [offen, angaben, schliessen]);

  const wert = useMemo<EingabeAmOrt>(
    () =>
      nurLesen
        ? { oeffne: () => false, recht: () => ({ darf: false, grund: nurLesen }), offen: null }
        : { oeffne, recht, offen: offen ? { stelle: offen.stelle, feld: offen.feld } : null },
    [nurLesen, oeffne, recht, offen],
  );

  const onGeaendert = useCallback((g: boolean) => {
    geaendertRef.current = g;
    setGeaendert(g);
  }, []);
  const onSendet = useCallback((s: boolean) => {
    sendetRef.current = s;
  }, []);

  const formular =
    offen && angaben && aktionen ? (
      <div ref={inhaltRef}>
        <KommunikationsFormular
          // Je Stelle ein eigener Entwurf; ein anderer Teil derselben Stelle behält ihn.
          key={offen.stelle}
          angaben={angaben}
          feld={offen.feld}
          aktionen={aktionen}
          sprechgruppen={quellen.sprechgruppen}
          disponiert={quellen.fahrzeuge.zustand === 'daten' ? quellen.fahrzeuge.daten : null}
          darfAnlegen={rechte?.fernmeldewesen === true}
          onGeaendert={onGeaendert}
          onSendet={onSendet}
          onSchliessen={schliessen}
        />
      </div>
    ) : null;

  return (
    <Kontext.Provider value={wert}>
      {children}
      <Darstellung
        anker={offen?.anker ?? null}
        nr={offen?.nr ?? 0}
        titel={angaben?.titel ?? ''}
        geaendert={geaendert}
        onAbbrechen={schliessen}
      >
        {formular}
      </Darstellung>
    </Kontext.Provider>
  );
}

/** Popover am Anker (ab `md`) oder Blatt von unten (Handy). */
function Darstellung({
  anker,
  nr,
  titel,
  geaendert,
  onAbbrechen,
  children,
}: {
  anker: Element | null;
  nr: number;
  titel: string;
  geaendert: boolean;
  onAbbrechen: () => void;
  children: ReactNode;
}) {
  const { istSchmal } = useViewport();
  const { token } = theme.useToken();
  const lage = useAnkerLage(istSchmal ? null : anker);
  const popoverRef = useRef<TooltipRef>(null);
  useLayoutEffect(() => {
    popoverRef.current?.forceAlign();
  }, [lage, nr]);
  const offen = children != null;

  if (istSchmal) {
    return (
      <Drawer
        open={offen}
        placement="bottom"
        size="auto"
        title={titel}
        // Ein geänderter Entwurf schließt nicht beim Tippen daneben, nur über „Abbrechen“ oder ×.
        mask={{ closable: !geaendert }}
        onClose={onAbbrechen}
        destroyOnHidden
        // Sonst stünden Kopf und Schließen bei viel Inhalt über dem oberen Rand.
        styles={{ section: { maxHeight: '100dvh' }, body: { paddingBlock: token.paddingSM } }}
      >
        {children}
      </Drawer>
    );
  }

  if (!offen || !lage) return null;
  const flaeche: CSSProperties = {
    position: 'absolute',
    top: lage.top,
    left: lage.left,
    width: lage.width,
    height: lage.height,
    pointerEvents: 'none',
  };
  return createPortal(
    <Popover
      ref={popoverRef}
      open
      trigger={[]}
      placement="bottomLeft"
      // Passt die Eingabe weder unter noch über den Auslöser (Handschuh am Tablet), rückt sie
      // ins Bild, statt über den Rand zu ragen.
      align={{ overflow: { adjustX: true, adjustY: true, shiftX: true, shiftY: true } }}
      arrow={false}
      destroyOnHidden
      content={
        <div
          style={{
            minWidth: 280,
            maxWidth: 'min(380px, calc(100vw - 32px))',
            maxHeight: 'calc(100dvh - 32px)',
            overflowY: 'auto',
          }}
        >
          {children}
        </div>
      }
    >
      <span aria-hidden data-lfh="am-ort-anker" style={flaeche} />
    </Popover>,
    document.body,
  );
}

/**
 * Ein gefülltes Feld als Knopf, der die Eingabe an ihm öffnet. Ohne Recht nur die Anzeige.
 */
export function AmOrt({
  stelle,
  feld,
  children,
}: {
  stelle: string;
  feld: AngabenFeld;
  children: ReactNode;
}) {
  const amOrt = useEingabeAmOrt();
  const { token } = theme.useToken();
  const ref = useRef<HTMLButtonElement>(null);
  if (!amOrt.recht(stelle, feld).darf) return <>{children}</>;
  const aktiv = amOrt.offen?.stelle === stelle && amOrt.offen.feld === feld;
  return (
    <Button
      ref={ref}
      type="text"
      data-lfh="am-ort"
      aria-haspopup="dialog"
      aria-expanded={aktiv}
      style={{ ...wertKnopfStil(token), paddingInline: 0, color: 'inherit', font: 'inherit' }}
      onClick={() => {
        if (ref.current) amOrt.oeffne({ stelle, feld, anker: ref.current });
      }}
    >
      {children}
    </Button>
  );
}

/** Das Wort einer Lücke aus ihrem Feld („+ Mobil“, „Sprechgruppe fehlt“). */
export function lueckenWort(feld: AngabenFeld): string {
  return feld === 'sprechgruppe' ? 'Sprechgruppe fehlt' : `+ ${FELD_ETIKETT[feld]}`;
}

/**
 * Eine fehlende Angabe am Ort: gestricheltes Feld mit Wort in Achtung. Immer fokussierbar (auch
 * ohne Recht, dann ohne Knopf mit dem Grund als Titel), damit der ‹ ›-Sprung sie erreicht.
 * `art={null}` lässt `data-luecke` weg (eine zweite Angabe derselben Lücke zählt nicht doppelt).
 */
export function LueckeAmOrt({
  stelle,
  feld,
  wort,
  art,
}: {
  stelle: string;
  feld: AngabenFeld;
  wort?: string;
  art?: LueckenArt | null;
}) {
  const amOrt = useEingabeAmOrt();
  const { token } = theme.useToken();
  const { rollen } = useRollen();
  const ref = useRef<HTMLButtonElement>(null);
  const r = amOrt.recht(stelle, feld);
  const lueckenArt = art === undefined ? vorgabeArt(feld) : art;
  const daten = lueckenArt ? { 'data-luecke': `${stelle}:${lueckenArt}` } : {};
  const text = wort ?? lueckenWort(feld);
  const stil: CSSProperties = {
    ...wertKnopfStil(token),
    // Die Lücke trägt feste kurze Wörter: Umbruch nur zwischen ihnen, sonst schrumpft die
    // Spalte bis „Sprechgru|ppe fehlt“.
    overflowWrap: 'normal',
    borderStyle: 'dashed',
    borderWidth: 1,
    borderColor: rollen.achtung,
    color: rollen.achtungText,
    background: 'transparent',
  };
  if (!r.darf) {
    return (
      <span
        {...daten}
        data-lfh="luecke-am-ort"
        tabIndex={0}
        title={r.grund}
        style={{ ...stil, display: 'inline-flex', alignItems: 'center' }}
      >
        {text}
      </span>
    );
  }
  return (
    <Button
      {...daten}
      ref={ref}
      data-lfh="luecke-am-ort"
      aria-haspopup="dialog"
      style={stil}
      onClick={() => {
        if (ref.current) amOrt.oeffne({ stelle, feld, anker: ref.current });
      }}
    >
      {text}
    </Button>
  );
}
