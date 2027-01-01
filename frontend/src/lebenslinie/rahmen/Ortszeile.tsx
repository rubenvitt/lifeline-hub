import { Fragment, useLayoutEffect, useRef, useState } from 'react';
import { isAmHandy, useViewport } from '../../components/useViewport';
import { IconChevronRunter, IconSchloss } from '../../icons';
import { handleLinkKlick } from '../../routing/linkModifier';
import { Menue, Taste } from '../bausteine';
import { blattId } from './Blatt';
import { BlattKnopf } from './BlattKnopf';
import { kurzeZahl, type Bereich, type BereichKey, type ModulPunkt } from './navigation';
import { useHinweisPlatz, useIsPlatzStatt, useSuchPlatz } from './PlatzContext';
import { useAngemeldeteSeite } from './SeiteContext';
import { useReihe } from './useReihe';
import type { Hand, Licht } from './useUmstaende';
import { useWeichen } from './useWeichen';
import './Ortszeile.css';

interface OrtszeileProps {
  licht: Licht;
  hand: Hand;
  bereiche: readonly Bereich[];
  aktuell: BereichKey;
  /** Das Modul, auf dem man steht, mit seinem Namen für den Titel. */
  modul: { key: string; text: string } | null;
  isBlattOffen: boolean;
  onBlatt: (knopf: HTMLElement) => void;
  onNavigate: (pfad: string, modul?: string) => void;
  /** „Zugang und Einrichtung“, unter „Mehr“ des Bereichs Führung. */
  einrichtung: string;
}

/**
 * Titel der Seite, Module des Bereichs, Tasten der Seite. Sie rollt mit dem Inhalt; am Handy, auch
 * quer, ist sie ein Streifen des Rahmens, klebt am Kopf und weicht beim Rollen nach unten
 * (`useWeichen.ts`). Dort steht nur eine Haupttaste, die gerade geht: Mit dem Grund ihrer Sperre
 * passte sie nicht in die eine Zeile und steht so lange oben unter „Mehr“. Mit `isUnten` steht sie
 * beim Daumen (`Rahmen.tsx`). Quer steht neben dem Titel auch, was die Seite dort meldet
 * (`useHinweisOrt`), und Suche und „Filter“ stehen dort (`useSuchOrt`): Über der Liste ließen sie ihr
 * mit Handschuh keine Zeile. Für die Module gilt „alle oder keins“: Passt der breiteste Bereich nicht, steht in keinem Bereich eines da, und der
 * Titel öffnet das Modulblatt. Eine alte Seite hat ihren Titel selbst, dort stehen nur die Module.
 */
export function Ortszeile({
  licht,
  hand,
  bereiche,
  aktuell,
  modul,
  isBlattOffen,
  onBlatt,
  onNavigate,
  einrichtung,
}: OrtszeileProps) {
  const seite = useAngemeldeteSeite();
  const zeile = useRef<HTMLDivElement>(null);
  const messung = useRef<HTMLDivElement>(null);
  const mehrMass = useRef<HTMLDivElement>(null);
  const haupt = useRef<HTMLSpanElement>(null);
  const [hasModule, setHasModule] = useState(true);
  const viewport = useViewport();
  const isHandy = isAmHandy(viewport);
  const { setHinweisOrt, hasHinweis } = useHinweisPlatz();
  const setSuchOrt = useSuchPlatz();
  useWeichen(zeile, isHandy, useIsPlatzStatt(), hasHinweis);

  useLayoutEffect(() => {
    const measure = () =>
      setHasModule(
        messung.current!.offsetWidth +
          mehrMass.current!.offsetWidth +
          (haupt.current?.offsetWidth ?? 0) <=
          zeile.current!.offsetWidth,
      );
    measure();
    // Schrift und Hand ändern die Messreihe, das Fenster die Zeile, die Seite ihre Haupttaste.
    const beobachter = new ResizeObserver(measure);
    for (const e of [zeile, messung, mehrMass, haupt]) if (e.current) beobachter.observe(e.current);
    return () => beobachter.disconnect();
  });

  const punkte = bereiche.find((b) => b.key === aktuell)!.punkte;
  const gesperrteHaupt = isHandy && seite?.haupt?.gesperrt ? seite.haupt : null;
  const isHauptUnten = isHandy && seite?.haupt?.isUnten;
  const hauptTaste = gesperrteHaupt || isHauptUnten ? undefined : seite?.haupt;
  const mehr = [
    ...(gesperrteHaupt
      ? [
          {
            text: gesperrteHaupt.text,
            onWahl: gesperrteHaupt.onClick,
            gesperrt: gesperrteHaupt.gesperrt,
          },
        ]
      : []),
    ...(seite?.mehr ?? []),
    ...(aktuell === 'fuehrung'
      ? [{ text: 'Zugang und Einrichtung', onWahl: () => onNavigate(einrichtung) }]
      : []),
  ];
  const titel = seite?.titel ?? modul?.text;

  return (
    <div
      ref={zeile}
      className="ll ll-ort"
      data-lfh="ll-ortszeile"
      data-licht={licht}
      data-hand={hand}
      data-klebt={isHandy ? '' : undefined}
    >
      {hasModule ? (
        seite && <h1 className="ll-ort-titel">{seite.titel}</h1>
      ) : (
        <Titel isUeberschrift={seite !== null}>
          <BlattKnopf
            art="module"
            klasse="ll-ort-knopf"
            isOffen={isBlattOffen}
            onUmschalten={onBlatt}
          >
            <span className="ll-ort-name">
              {/* Zu lang für die Zeile, bricht „Aufträge/Befehle“ am Schrägstrich. */}
              {(titel ?? 'Module').split('/').map((teil, i) => (
                <Fragment key={i}>
                  {i > 0 && (
                    <>
                      /<wbr />
                    </>
                  )}
                  {teil}
                </Fragment>
              ))}
            </span>
            <IconChevronRunter />
          </BlattKnopf>
        </Titel>
      )}
      {hasModule && (
        <Module
          punkte={punkte}
          modul={modul?.key ?? null}
          isBlattOffen={isBlattOffen}
          onBlatt={onBlatt}
          onNavigate={onNavigate}
        />
      )}
      {isHandy && viewport.istNiedrigerAls(500) && viewport.abBreite('sm') && (
        <div ref={setSuchOrt} className="ll-ort-suche" />
      )}
      {isHandy && viewport.abBreite('sm') && <div ref={setHinweisOrt} className="ll-ort-hinweis" />}
      {(mehr.length > 0 || hauptTaste) && (
        <div className="ll-ort-tasten">
          {mehr.length > 0 && <Menue punkte={mehr} />}
          {hauptTaste && (
            <span ref={haupt} className="ll-ort-haupt">
              <Taste
                haupt={!hauptTaste.ruhig}
                gesperrt={hauptTaste.gesperrt}
                laeuft={hauptTaste.laeuft}
                onClick={hauptTaste.onClick}
              >
                {hauptTaste.text}
              </Taste>
            </span>
          )}
        </div>
      )}
      {/* Misst den breitesten Bereich und „Mehr“, unsichtbar und ohne Platz. */}
      <div className="ll-ort-messung" aria-hidden="true">
        <div ref={messung}>
          {bereiche.map((b) => (
            <div key={b.key} className="ll-ort-module">
              {seite && <span className="ll-ort-titel" />}
              {b.punkte.map((p) => (
                <span key={p.key} className="ll-ort-modul">
                  {p.gesperrt && <IconSchloss />}
                  {p.text}
                </span>
              ))}
            </div>
          ))}
        </div>
        {/* „Mehr“ zählt auch, wo es fehlt: Sonst kippten die Module beim Wechsel des Bereichs. */}
        <div ref={mehrMass} className="ll-ort-tasten ll-ort-mehr">
          <span className="ll-taste">Mehr</span>
          {hauptTaste && <span />}
        </div>
      </div>
    </div>
  );
}

function Titel({
  isUeberschrift,
  children,
}: {
  isUeberschrift: boolean;
  children: React.ReactNode;
}) {
  return isUeberschrift ? (
    <h1 className="ll-ort-titel ll-ort-titel-allein">{children}</h1>
  ) : (
    <div className="ll-ort-titel ll-ort-titel-allein">{children}</div>
  );
}

function Module({
  punkte,
  modul,
  isBlattOffen,
  onBlatt,
  onNavigate,
}: Pick<OrtszeileProps, 'isBlattOffen' | 'onBlatt' | 'onNavigate'> & {
  punkte: readonly ModulPunkt[];
  modul: string | null;
}) {
  const { reihe, glied } = useReihe(
    punkte.findIndex((p) => p.key === modul),
    punkte.length,
  );
  return (
    <nav className="ll-ort-module" aria-label="Module" {...reihe}>
      {punkte.map((p, i) => {
        const isAktuell = p.key === modul;
        if (p.gesperrt)
          return (
            <button
              key={p.key}
              type="button"
              className="ll-ort-modul"
              aria-description={p.gesperrt}
              aria-current={isAktuell ? 'page' : undefined}
              aria-expanded={isBlattOffen}
              aria-controls={blattId('module')}
              data-ll-oeffnet="module"
              {...glied(i)}
              onClick={(e) => onBlatt(e.currentTarget)}
            >
              <IconSchloss />
              {p.text}
            </button>
          );
        return (
          <a
            key={p.key}
            className="ll-ort-modul"
            href={p.pfad}
            aria-current={isAktuell ? 'page' : undefined}
            aria-description={
              [p.zahl?.beschreibung, p.isNichtGeladen && 'nicht geladen']
                .filter(Boolean)
                .join(', ') || undefined
            }
            data-nicht-geladen={p.isNichtGeladen ? '' : undefined}
            {...glied(i)}
            onClick={(e) => handleLinkKlick(e, () => onNavigate(p.pfad, p.key))}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowDown' || isBlattOffen) return;
              e.preventDefault();
              onBlatt(e.currentTarget);
            }}
          >
            {p.text}
            {p.zahl !== undefined && (
              <sup className="ll-ort-zahl" aria-hidden="true">
                {p.zahl ? kurzeZahl(p.zahl.wert) : '—'}
              </sup>
            )}
          </a>
        );
      })}
    </nav>
  );
}
