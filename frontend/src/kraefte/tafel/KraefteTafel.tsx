import { Button } from 'antd';
import type { Dayjs } from 'dayjs';
import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { AbrufZustand } from '../../api/abrufZustand';
import type { EinsatzAlarmRueckmeldungen, Nachforderung } from '../../api/types';
import {
  AlarmRueckmeldungenKarte,
  useAlarmRueckmeldungen,
} from '../../einsatzvorschlag/DiveraZahlen';
import { staerkeText } from '../../anzeige/staerke';
import ZeitAnzeige from '../../anzeige/ZeitAnzeige';
import { KennungsLink } from '../../components/kennungsLink';
import { MenueAusloeser, type MenueEintrag } from '../../components/MenueAusloeser';
import { MODUL_AUFTRAEGE_GESPERRT } from '../../components/nurAnsicht';
import { Augenbraue, monoStil, schriftStil, Status, useRollen } from '../../components/instrument';
import { statusFlaeche } from '../../components/instrument/statusFlaeche';
import { NACHFORDERUNG_STATUS } from '../../kommunikation';
import {
  bannerText,
  useZuflussSchleuse,
  useZuflussSteuerung,
} from '../../components/useZuflussSchleuse';
import { auftraegePfad, einsatzabschnittePfad, nachforderungenPfad } from '../../routing/deeplinks';
import { abschnittLagezustand } from '../../theme/statusFarben';
import EinheitZeichen from '../EinheitZeichen';
import type { ErwarteteZeile } from '../erwartet';
import type { SprungGesperrt } from '../KraeftebaumZelle';
import type { RasterZeile, RueckmeldungAnzeige } from '../meldebildRaster';
import type { AbloesungPlanen } from '../meldebild/abloesungAusweg';
import { RueckmeldungKurz } from '../meldebild/einheitenSpalten';
import { funkrufKurz } from '../meldebild/einheitenliste';
import type { Hinweis } from '../meldebild/hinweise';
import { lagewort } from '../meldebild/lagewort';
import NichtUebernommenMarke from '../NichtUebernommenMarke';
import type { FrageTreffer } from './fragen';
import Seitenmarke from './Seitenmarke';
import { TafelZiehen, useZiehbar, useZiel } from './TafelZiehen';
import type { Platzierung } from './umgliedernKern';
import type { ZiehDaten, ZielDaten } from './umgliedernKern';
import type { PersonUmgliedern } from './useTafelUmgliedern';
import {
  halteTafel,
  kurzname,
  OHNE_ABSCHNITT,
  ohneBelegt,
  tafelKarten,
  type Tafel,
  type TafelKarteImPlatz,
  type TafelSpalte,
} from './tafelKern';
import './tafel.css';
import { innenkante, nurBisherig, stattKante } from '../../theme/randkante';

/**
 * Die Lagetafel der Seite „Kräfte“ (LLH-2540, Entwurf LLH-2294, Bild `a-lagetafel.png`): je
 * Einsatzabschnitt eine Spalte mit einer Karte je Einheit, vorn „Ohne Abschnitt“ mit Einheiten ohne
 * Abschnitt, „Nicht übernommen“, „Nicht eingeteilt“ und „Erwartet“. Umgliedern (LLH-2541) über das
 * Menü am Namen und am ⋮ der Karte, mit der Maus auch per Ziehen (`TafelZiehen.tsx`).
 *
 * - **Kein Sprung** (Prüfliste 12): Eine Frage der Fragezeile dämpft, was nicht trifft, und rahmt
 *   die Treffer; nichts verschwindet, keine Karte ändert ihre Höhe.
 * - **Spaltenkopf steht** (Prüfliste 13): Die Tafel rollt in sich, waagerecht wie senkrecht; die
 *   Köpfe kleben oben in der Tafel, nicht über der Seite. `scroll-padding-top` hält eine
 *   fokussierte Karte unter dem Kopf frei.
 * - **Wort vor Farbe** (Prüfliste 6): Jeder Hinweis steht als Wort, die Farbe ist zweiter Kanal
 *   (Quadrat und Kante), „EF“ als Wort am Namen.
 */

export interface TafelKontext {
  einsatzId: number;
  auftraege: AbrufZustand;
  rueckmeldung: { zustand: AbrufZustand; jeZeile: ReadonlyMap<string, RueckmeldungAnzeige> };
  /** Hinweise je Einheitenschlüssel über das ungefilterte Raster. */
  hinweise: ReadonlyMap<string, readonly Hinweis[]>;
  jetzt: Dayjs;
  sprungGesperrt: SprungGesperrt;
  /** Ohne Freigabe oder Liste des Personals keine Namen und keine Stärke (LLH-1462). */
  personalBekannt: boolean;
  /** Ausweg „Rückmeldung erfassen“; ohne Recht oder ohne lesbare Meldungen fehlt er. */
  onRueckmeldung?: (z: RasterZeile) => void;
  /** Ausweg „Ablösung planen“ eines Dienst-Hinweises; `null`, wo keiner gilt. */
  abloesung: (einheitId: number) => AbloesungPlanen | null;
  /** Einträge des ⋮ einer Karte. */
  menue: (z: RasterZeile) => readonly MenueEintrag[];
  onMenue: (key: string, z: RasterZeile) => void;
  /** Öffnet die Einheit; `mittel` hebt dort ein Mittel hervor. */
  onOeffne: (key: string, mittel?: string | null) => void;
  /** Umgliedern (LLH-2541); ohne fehlen Menü am Namen und Ziehen. */
  umgliedern?: TafelUmgliedernKontext;
}

/** Was die Tafel zum Umgliedern braucht (`useTafelUmgliedern`). */
export interface TafelUmgliedernKontext {
  personen: PersonUmgliedern;
  /** Ziehen möglich (Schreibrecht Einheiten). */
  ziehbar: boolean;
  /** Fahrzeugzeilen nehmen Personen an (Schreibrecht Fahrzeuge). */
  fahrzeugZiele: boolean;
  ziehe: (z: ZiehDaten, ziel: ZielDaten) => void;
  /** Gespeicherter Platz einer Person (Einheit, Fahrzeug); `undefined` unbekannt. */
  platzVon: (epId: number) => Platzierung | undefined;
  /** Eigener Abschnitt einer Einheit, nicht der geerbte. */
  eigenerAbschnitt: (eid: number) => number | null;
}

export interface ErwartetKontext {
  zustand: AbrufZustand;
  zeilen: readonly ErwarteteZeile<Nachforderung>[];
  /** Grund, warum „Eintreffen buchen“ gesperrt ist; `null` mit Recht. */
  sperre: string | null;
  onBuchen: (nachforderungId: number) => void;
}

interface KraefteTafelProps {
  tafel: Tafel;
  erwartet: ErwartetKontext;
  ctx: TafelKontext;
  /** Treffer der aktiven Fragen; `null` ohne Frage (nichts gedämpft). */
  treffer: FrageTreffer | null;
  /**
   * Ein Dialog zu einer Karte ist offen: die Schleuse hält wie bei Zeiger oder
   * Fokus auf der Tafel (`useZuflussSchleuse`, `halten`).
   */
  halten?: boolean;
  /**
   * Zählt eigene Umgliederungen (`useUmgliedern`, `version`): die Tafel ordnet danach sofort neu,
   * statt die eigene Handlung hinter das Sammelbanner zu stellen.
   */
  eigeneSchritte?: number;
  /** Quittung der letzten Umgliederung (`QuittungsZeile`): schwebt unten über der Tafel. */
  quittung?: ReactNode;
  /**
   * `tablet` (LLH-2544, `useTabletForm`): Spalten rasten ein, Seitenmarke darunter, große Griffe,
   * kein Ziehen (nur der Menüweg).
   */
  form?: 'voll' | 'tablet';
}

const karteSchluessel = (k: TafelKarteImPlatz) => k.zeile.key;
const kartePlatz = (k: TafelKarteImPlatz) => k.platz;

/** Mindestbreite einer Spalte in px (Entwurf LLH-2294). */
export const SPALTE_MIN = 280;

/**
 * Breite einer Spalte in der Tablet-Form (Entwurf LLH-2544 E3): zweieinhalb Spalten im Bild, die
 * angeschnittene zeigt, dass es weitergeht; nie schmaler als 320 px, damit Name und Stärke einer
 * Karte nebeneinander passen.
 */
export const SPALTE_TABLET = 'max(320px, calc(100% / 2.5))';

function Klein({ children, farbe }: { children: ReactNode; farbe?: string }) {
  const { rollen } = useRollen();
  return (
    <span style={{ ...schriftStil('textKlein'), color: farbe ?? rollen.gedaempft }}>
      {children}
    </span>
  );
}

/** Ob eine Einheit, eine ihrer Untereinheiten oder eine ihrer Personen trifft. */
function trifftIrgendwo(z: RasterZeile, t: FrageTreffer): boolean {
  if (z.einheitId != null && t.einheitIds.has(z.einheitId)) return true;
  if (z.art === 'person' && z.mittelId != null && t.personalIds.has(z.mittelId)) return true;
  return (z.children ?? []).some((k) => trifftIrgendwo(k, t));
}

/** Zugdaten einer Person; `null`, wo nicht gezogen wird. */
function personZug(p: RasterZeile, u: TafelUmgliedernKontext | undefined): ZiehDaten | null {
  if (!u?.ziehbar || p.mittelId == null) return null;
  const von = u.platzVon(p.mittelId);
  // Wer auf einem Fahrzeug sitzt, verlässt es mit jedem Zug: ohne Schreibrecht Fahrzeuge kein Zug.
  if (!von || (von.vehicle_id != null && !u.fahrzeugZiele)) return null;
  return { art: 'person', epId: p.mittelId, name: p.bezeichnung, von };
}

/**
 * Name einer Person: mit Umgliedern ein Menü („In Einheit …“, „Aus Einheit lösen“, „Ansehen“) und
 * mit der Maus ziehbar, sonst Text.
 */
function PersonName({
  p,
  karte,
  ctx,
  children,
  voll,
}: {
  p: RasterZeile;
  karte: RasterZeile;
  ctx: Pick<TafelKontext, 'umgliedern'>;
  children: ReactNode;
  /** Ganzer Name (Zeile unter „Nicht eingeteilt“) statt Kurzname. */
  voll?: boolean;
}) {
  const u = ctx.umgliedern;
  const zug = useZiehbar(personZug(p, u));
  if (!u) return <>{children}</>;
  const eintraege = u.personen.person(p, karte);
  return (
    <span
      ref={zug.ref}
      {...zug.griff}
      style={{ ...zug.griff.style, opacity: zug.zieht ? 0.4 : undefined }}
    >
      <MenueAusloeser
        eintraege={eintraege}
        zugaenglicherName={p.bezeichnung}
        label={voll ? p.bezeichnung : children}
        wort
        onWahl={(key) => u.personen.onPerson(key, p, karte)}
      />
    </span>
  );
}

function Personen({
  personen,
  treffer,
  karte,
  ctx,
}: {
  personen: readonly RasterZeile[];
  treffer: FrageTreffer | null;
  karte: RasterZeile;
  ctx: Pick<TafelKontext, 'umgliedern'>;
}) {
  const { rollen } = useRollen();
  return (
    <span data-lfh="tafel-besatzung" style={{ minWidth: 0 }}>
      {personen.map((p, i) => {
        const trifft = treffer != null && p.mittelId != null && treffer.personalIds.has(p.mittelId);
        return (
          <span key={p.key} data-lfh="tafel-person" data-treffer={trifft || undefined}>
            {i > 0 && ' · '}
            <PersonName p={p} karte={karte} ctx={ctx}>
              <span
                title={p.bezeichnung}
                style={{
                  fontWeight: p.person?.isFuehrer ? 600 : undefined,
                  color: trifft ? rollen.bedienText : undefined,
                  textDecoration: trifft ? 'underline' : undefined,
                  textDecorationColor: trifft ? rollen.bedien : undefined,
                  textUnderlineOffset: 3,
                }}
              >
                {kurzname(p.bezeichnung)}
              </span>
            </PersonName>
            {p.person?.isFuehrer && <Klein> EF</Klein>}
            {p.ausfall && <Klein farbe={rollen.alarmText}> ausgefallen</Klein>}
            {/* Pause ist kein Ausfall (LLH-2372): gedämpft, ohne Alarmfarbe. */}
            {p.pause && <Klein> Pause</Klein>}
          </span>
        );
      })}
    </span>
  );
}

/** Personen eines Zweigs, auch unter „Ohne Fahrzeug“. */
function personenVon(zeilen: readonly RasterZeile[]): RasterZeile[] {
  return zeilen.flatMap((k) =>
    k.art === 'person' ? [k] : k.art === 'ohne-fahrzeug' ? personenVon(k.children ?? []) : [],
  );
}

/** Eine Mittelzeile: Kennung bzw. „ohne Fz“, Status und Besatzung. */
function MittelZeile({
  kennung,
  personen,
  leer,
  ctx,
  treffer,
  karte,
  ziel,
}: {
  kennung: ReactNode;
  personen: readonly RasterZeile[];
  leer: string;
  ctx: Pick<TafelKontext, 'personalBekannt' | 'umgliedern'>;
  treffer: FrageTreffer | null;
  karte: RasterZeile;
  /** Fahrzeugzeile als Ziel einer Person; ohne kein Ziel. */
  ziel?: { daten: ZielDaten; name: string };
}) {
  const { token, rollen } = useRollen();
  const flaeche = useZiel(ziel?.daten ?? null, ziel?.name ?? '');
  return (
    <div
      ref={flaeche.ref}
      data-darueber={flaeche.darueber}
      data-lfh="tafel-mittel"
      style={{
        ...flaeche.stil,
        display: 'grid',
        gridTemplateColumns: '5.5em minmax(0, 1fr)',
        alignItems: 'baseline',
        columnGap: token.marginXS,
        ...schriftStil('textKlein'),
      }}
    >
      <span style={{ ...monoStil('monoKlein'), color: rollen.text2, minWidth: 0 }}>{kennung}</span>
      {!ctx.personalBekannt ? (
        <Klein>—</Klein>
      ) : personen.length > 0 ? (
        <Personen personen={personen} treffer={treffer} karte={karte} ctx={ctx} />
      ) : (
        <Klein>{leer}</Klein>
      )}
    </div>
  );
}

function Mittel({
  zeile: z,
  ctx,
  treffer,
  karte = z,
}: {
  zeile: RasterZeile;
  ctx: Pick<TafelKontext, 'personalBekannt' | 'umgliedern'>;
  treffer: FrageTreffer | null;
  /** Die Karte, zu der die Mittel gehören. */
  karte?: RasterZeile;
}) {
  const kinder = z.children ?? [];
  const fahrzeuge = kinder.filter((k) => k.art === 'fahrzeug');
  const ohneFz = personenVon(kinder.filter((k) => k.art !== 'fahrzeug' && k.art !== 'einheit'));
  return (
    <>
      {fahrzeuge.map((f) => (
        <MittelZeile
          key={f.key}
          kennung={
            <Status
              groesse="klein"
              ton={f.status?.ton ?? 'neutral'}
              code={f.status?.code ?? undefined}
              wort={funkrufKurz(f.bezeichnung)}
              title={`${f.bezeichnung}: ${f.status?.wort ?? 'ohne Status'}`}
            />
          }
          personen={personenVon(f.children ?? [])}
          leer="keine Besatzung"
          ctx={ctx}
          treffer={treffer}
          karte={karte}
          ziel={
            z.einheitId != null && f.mittelId != null
              ? {
                  daten: { art: 'fahrzeug', eid: z.einheitId, efId: f.mittelId },
                  name: `${z.bezeichnung}, ${funkrufKurz(f.bezeichnung)}`,
                }
              : undefined
          }
        />
      ))}
      {ohneFz.length > 0 && (
        <MittelZeile
          kennung={fahrzeuge.length > 0 ? 'ohne Fz' : ''}
          personen={ohneFz}
          leer=""
          ctx={ctx}
          treffer={treffer}
          karte={karte}
        />
      )}
    </>
  );
}

function AuftragText({ zeile: z, ctx }: { zeile: RasterZeile; ctx: TafelKontext }) {
  const { rollen } = useRollen();
  if (ctx.auftraege === 'gesperrt') return <Klein>{MODUL_AUFTRAEGE_GESPERRT}</Klein>;
  if (ctx.auftraege === 'fehler') return <Klein>Aufträge nicht abrufbar</Klein>;
  if (ctx.auftraege === 'laden') return <Klein>…</Klein>;
  const a = z.auftrag;
  if (!a) return <Klein>kein Auftrag</Klein>;
  const text = [a.nr != null ? `Nr. ${a.nr}` : null, a.text].filter(Boolean).join(' ');
  return (
    <span data-lfh="tafel-auftrag" style={{ ...schriftStil('textKlein') }}>
      <KennungsLink to={auftraegePfad(ctx.einsatzId, { auftrag: a.id })} title={text}>
        {text}
      </KennungsLink>
      {a.ueberfaellig && <span style={{ color: rollen.alarmText }}> · überfällig</span>}
    </span>
  );
}

function Ausweg({
  hinweis,
  zeile,
  ctx,
}: {
  hinweis: Hinweis;
  zeile: RasterZeile;
  ctx: TafelKontext;
}) {
  const knopf = { type: 'link' as const, style: { paddingInline: 0 } };
  if (hinweis.art === 'rueckmeldung_keine' || hinweis.art === 'rueckmeldung_ueberfaellig') {
    if (!ctx.onRueckmeldung) return null;
    const oeffne = ctx.onRueckmeldung;
    return (
      <Button {...knopf} data-lfh="tafel-ausweg" onClick={() => oeffne(zeile)}>
        Rückmeldung erfassen
      </Button>
    );
  }
  if (hinweis.art === 'dienst_zu_lang' || hinweis.art === 'ruhe_zu_kurz') {
    const a = zeile.einheitId != null ? ctx.abloesung(zeile.einheitId) : null;
    if (!a) return null;
    if ('ziel' in a)
      return (
        <KennungsLink to={a.ziel} data-lfh="tafel-ausweg">
          Ablösung planen
        </KennungsLink>
      );
    if ('gesperrt' in a) return <Klein>Ablösung planen ({a.gesperrt})</Klein>;
    return <Klein>…</Klein>;
  }
  // Ein Mittel ohne Einheit (LLH-2460) öffnet sich in seiner eigenen Liste (`tafelZiel`): ohne
  // Freigabe dieser Liste gibt es keinen Ausweg.
  if (zeile.einheitId == null) {
    const modul = MITTEL_MODUL[hinweis.mittelKey?.slice(0, 2) ?? ''];
    if (!modul || ctx.sprungGesperrt(modul)) return null;
    return (
      <Button
        {...knopf}
        data-lfh="tafel-ausweg"
        aria-label={`${hinweis.text}: ansehen`}
        onClick={() => ctx.onOeffne(zeile.key, hinweis.mittelKey)}
      >
        Ansehen
      </Button>
    );
  }
  // Ausfall und Material: die Einheit öffnet sich mit dem auslösenden Mittel.
  return (
    <Button
      {...knopf}
      data-lfh="tafel-ausweg"
      aria-label={`${hinweis.text}: ${zeile.bezeichnung} ansehen`}
      onClick={() => ctx.onOeffne(zeile.key, hinweis.mittelKey)}
    >
      Ansehen
    </Button>
  );
}

/** Die Liste, in der ein Mittel ohne Einheit seinen Ausweg hat (`tafelZiel`). */
const MITTEL_MODUL: Record<string, 'fahrzeuge' | 'personal' | 'material'> = {
  ef: 'fahrzeuge',
  ep: 'personal',
  em: 'material',
};

function Hinweise({
  zeile,
  ctx,
  treffer,
}: {
  zeile: RasterZeile;
  ctx: TafelKontext;
  /**
   * Nur unter „Nicht eingeteilt“ (LLH-2460): jeder Hinweis trifft für sich (`mittelKeys`), weil
   * es keine Karte gibt, die hervorgehoben wird. Material zählt in der Frage „Ausfall“ mit
   * (LLH-2609) und trifft oder dämpft wie jeder andere Hinweis.
   */
  treffer?: FrageTreffer | null;
}) {
  const { token, rollen } = useRollen();
  const hinweise = ctx.hinweise.get(zeile.key) ?? [];
  if (hinweise.length === 0) return null;
  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: token.marginXXS }}>
      {hinweise.map((h, i) => {
        const f = statusFlaeche(rollen, h.rolle);
        const trifft =
          treffer != null && h.mittelKey != null && treffer.mittelKeys.has(h.mittelKey);
        const gedaempft = treffer != null && !trifft;
        return (
          <li
            key={`${h.art}-${h.mittelKey ?? i}`}
            data-lfh="tafel-hinweis"
            data-ton={h.rolle}
            data-treffer={trifft || undefined}
            data-gedaempft={gedaempft || undefined}
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'baseline',
              columnGap: token.marginXS,
              ...schriftStil('textKlein'),
              ...(trifft
                ? {
                    background: rollen.bedienFlaeche,
                    boxShadow: `inset 0 0 0 2px ${rollen.bedien}`,
                    paddingInline: token.paddingXS,
                  }
                : {}),
            }}
          >
            <span
              aria-hidden
              style={{
                width: token.marginXS,
                height: token.marginXS,
                background: f.kante,
                flex: '0 0 auto',
                alignSelf: 'center',
                display: nurBisherig('block'),
              }}
            />
            <span {...stattKante(h.rolle)} style={{ color: f.text }}>
              {h.text}
            </span>
            <Ausweg hinweis={h} zeile={zeile} ctx={ctx} />
          </li>
        );
      })}
    </ul>
  );
}

function Karte({
  zeile: z,
  ctx,
  treffer,
  tiefe = 0,
}: {
  zeile: RasterZeile;
  ctx: TafelKontext;
  treffer: FrageTreffer | null;
  tiefe?: number;
}) {
  const { token, rollen } = useRollen();
  const hinweise = ctx.hinweise.get(z.key) ?? [];
  const rolle = hinweise.some((h) => h.rolle === 'alarm')
    ? 'alarm'
    : hinweise.length > 0
      ? 'achtung'
      : null;
  const selbst = treffer != null && z.einheitId != null && treffer.einheitIds.has(z.einheitId);
  const gedaempft = treffer != null && !trifftIrgendwo(z, treffer);
  const l = lagewort(z.einheitStatus);
  const unter = (z.children ?? []).filter((k) => k.art === 'einheit');
  const menue = ctx.menue(z);
  const u = ctx.umgliedern;
  const ziel = useZiel(
    z.einheitId != null ? { art: 'einheit', eid: z.einheitId } : null,
    z.bezeichnung,
  );
  const zug = useZiehbar(
    u?.ziehbar && z.einheitId != null
      ? {
          art: 'karte',
          eid: z.einheitId,
          name: z.bezeichnung,
          von: u.eigenerAbschnitt(z.einheitId),
        }
      : null,
  );
  const schatten = [
    rolle ? innenkante(statusFlaeche(rollen, rolle).kante) : null,
    selbst ? `inset 0 0 0 2px ${rollen.bedien}` : null,
  ].filter(Boolean);
  // Eigene Bedienziele der Karte (Links, Knöpfe, Menü) bedienen den Klick allein.
  const klick = (e: MouseEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest('a, button, [role="menu"]')) return;
    e.stopPropagation();
    ctx.onOeffne(z.key);
  };
  return (
    <article
      ref={ziel.ref}
      data-darueber={ziel.darueber}
      data-lfh="tafel-karte"
      data-key={z.key}
      data-tiefe={tiefe}
      data-ton={rolle ?? undefined}
      data-treffer={selbst || undefined}
      data-gedaempft={gedaempft || undefined}
      aria-label={z.bezeichnung}
      onClick={klick}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: token.marginXS,
        padding: token.paddingSM,
        background: selbst ? rollen.bedienFlaeche : rollen.flaeche,
        border: `1px solid ${rollen.linie}`,
        boxShadow: schatten.length > 0 ? schatten.join(', ') : undefined,
        cursor: 'pointer',
        minWidth: 0,
        marginInlineStart: tiefe > 0 ? token.marginSM : undefined,
        opacity: zug.zieht ? 0.4 : undefined,
        ...ziel.stil,
      }}
    >
      <div
        ref={zug.ref}
        data-lfh="tafel-karte-kopf"
        onPointerDown={zug.griff.onPointerDown}
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: token.marginXS,
          minWidth: 0,
          ...zug.griff.style,
        }}
      >
        {z.einheitId != null && <EinheitZeichen tz={z.tz} groesse={22} />}
        <span style={{ flex: '1 1 auto', minWidth: 0 }}>
          <Button
            type="link"
            data-lfh="tafel-karte-name"
            onClick={(e) => {
              e.stopPropagation();
              ctx.onOeffne(z.key);
            }}
            style={{
              padding: 0,
              height: 'auto',
              // Ohne Grenze wäre der Knopf so breit wie sein Text und liefe unter die Stärke
              // („Rettungsstaffel0/0/4//4“ bei 1280 px); so bricht der Name um.
              maxWidth: '100%',
              justifyContent: 'flex-start',
              whiteSpace: 'normal',
              // Ein langes Wort in schmaler Unterkarte (Handschuh) trennt, statt überzulaufen.
              hyphens: 'auto',
              overflowWrap: 'anywhere',
              textAlign: 'start',
              fontWeight: 600,
              color: rollen.text,
            }}
          >
            {z.bezeichnung}
          </Button>
          {z.isNichtUebernommen && <NichtUebernommenMarke />}
          {z.abgestelltAus && (
            <span style={{ display: 'block' }}>
              <Klein>aus {z.abgestelltAus}</Klein>
            </span>
          )}
        </span>
        <span
          data-lfh="tafel-staerke"
          title="Stärke"
          style={{ ...monoStil('monoKlein', 500), whiteSpace: 'nowrap', paddingBlockStart: 2 }}
        >
          {ctx.personalBekannt && z.staerke ? staerkeText(z.staerke) : '—'}
        </span>
        {menue.length > 0 && (
          <MenueAusloeser
            eintraege={menue}
            zugaenglicherName={`Aktionen zu ${z.bezeichnung}`}
            onWahl={(key) => ctx.onMenue(key, z)}
          />
        )}
      </div>
      <span data-lfh="tafel-lage" style={{ ...schriftStil('textKlein'), color: rollen.text2 }}>
        <span data-lfh="lagewort">{l.wort}</span>
        {l.zusatz && `, ${l.zusatz}`}
        {' · '}
        <AuftragText zeile={z} ctx={ctx} />
      </span>
      <Hinweise zeile={z} ctx={ctx} />
      <Mittel zeile={z} ctx={ctx} treffer={treffer} />
      {unter.map((u) => (
        <Karte key={u.key} zeile={u} ctx={ctx} treffer={treffer} tiefe={tiefe + 1} />
      ))}
      {tiefe === 0 && (
        <div
          data-lfh="tafel-fuss"
          style={{
            display: 'flex',
            alignItems: 'baseline',
            gap: token.marginXS,
            paddingBlockStart: token.paddingXXS,
            borderBlockStart: `1px solid ${rollen.linie}`,
            ...schriftStil('textKlein'),
            color: rollen.gedaempft,
          }}
        >
          Rückmeldung
          <RueckmeldungKurz zeile={z} ctx={ctx} />
        </div>
      )}
    </article>
  );
}

function NichtEingeteilt({
  zeile: z,
  ctx,
  treffer,
}: {
  zeile: RasterZeile;
  ctx: TafelKontext;
  treffer: FrageTreffer | null;
}) {
  const { token, rollen } = useRollen();
  const kinder = z.children ?? [];
  const personen = personenVon(kinder.filter((k) => k.art !== 'fahrzeug'));
  const fahrzeuge = kinder.filter((k) => k.art === 'fahrzeug');
  const ziel = useZiel({ art: 'frei' }, 'Nicht eingeteilt');
  // Ausfall der Mittel ohne Einheit (LLH-2460): wie an einer Karte, mit Ausweg je Mittel.
  const hinweise = ctx.hinweise.get(z.key) ?? [];
  const rolle = hinweise.some((h) => h.rolle === 'alarm') ? 'alarm' : 'achtung';
  return (
    <div
      ref={ziel.ref}
      data-darueber={ziel.darueber}
      data-lfh="tafel-nicht-eingeteilt"
      style={{ display: 'grid', gap: token.marginXXS, ...ziel.stil }}
    >
      {hinweise.length > 0 && (
        <div
          data-lfh="tafel-nicht-eingeteilt-hinweise"
          data-ton={rolle}
          style={{
            padding: token.paddingSM,
            border: `1px solid ${rollen.linie}`,
            background: rollen.flaeche,
            boxShadow: innenkante(statusFlaeche(rollen, rolle).kante),
          }}
        >
          <Hinweise zeile={z} ctx={ctx} treffer={treffer} />
        </div>
      )}
      {fahrzeuge.length > 0 && (
        <div
          style={{
            padding: token.paddingSM,
            border: `1px solid ${rollen.linie}`,
            background: rollen.flaeche,
          }}
        >
          <Mittel zeile={{ ...z, children: fahrzeuge }} ctx={ctx} treffer={treffer} />
        </div>
      )}
      {ctx.personalBekannt &&
        personen.map((p) => {
          const trifft =
            treffer != null && p.mittelId != null && treffer.personalIds.has(p.mittelId);
          const zeilenStil = {
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: token.marginXS,
            minHeight: token.controlHeight,
            padding: token.paddingSM,
            border: `1px solid ${rollen.linie}`,
            boxShadow: trifft ? `inset 0 0 0 2px ${rollen.bedien}` : undefined,
            background: trifft ? rollen.bedienFlaeche : rollen.flaeche,
            color: rollen.text,
          } as const;
          if (ctx.umgliedern) {
            // Der Name trägt das Menü (mit „Ansehen“) und den Zug.
            return (
              <div
                key={p.key}
                data-lfh="tafel-person-frei"
                data-treffer={trifft || undefined}
                data-gedaempft={(treffer != null && !trifft) || undefined}
                style={zeilenStil}
              >
                <span style={{ minWidth: 0 }}>
                  <PersonName p={p} karte={z} ctx={ctx} voll>
                    {p.bezeichnung}
                  </PersonName>
                </span>
                {p.zusatz && <Klein>{p.zusatz}</Klein>}
              </div>
            );
          }
          return (
            <button
              type="button"
              key={p.key}
              data-lfh="tafel-person-frei"
              data-treffer={trifft || undefined}
              data-gedaempft={(treffer != null && !trifft) || undefined}
              onClick={() => ctx.onOeffne(z.key, p.key)}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: token.marginXS,
                // Eigener Knopf: hält die Dichte-Staffel über `controlHeight` (Gate 3).
                minHeight: token.controlHeight,
                padding: token.paddingSM,
                border: `1px solid ${rollen.linie}`,
                boxShadow: trifft ? `inset 0 0 0 2px ${rollen.bedien}` : undefined,
                background: trifft ? rollen.bedienFlaeche : rollen.flaeche,
                color: rollen.text,
                font: 'inherit',
                textAlign: 'start',
                cursor: 'pointer',
                borderRadius: 0,
              }}
            >
              <span style={{ minWidth: 0 }}>{p.bezeichnung}</span>
              {p.zusatz && <Klein>{p.zusatz}</Klein>}
            </button>
          );
        })}
    </div>
  );
}

/** Ein Divera-Alarm des Einsatzes mit seinen Rückmeldungen, nur als Zahl (LLH-2739). */
function AlarmKarte({ eintrag }: { eintrag: EinsatzAlarmRueckmeldungen }) {
  const { token, rollen } = useRollen();
  return (
    <article
      data-lfh="tafel-erwartet-alarm"
      style={{
        padding: token.paddingSM,
        border: `1px dashed ${rollen.linieStark}`,
        background: rollen.flaeche,
      }}
    >
      <AlarmRueckmeldungenKarte eintrag={eintrag} />
    </article>
  );
}

function ErwartetKarte({
  zeile,
  einsatzId,
  erwartet,
  treffer,
}: {
  zeile: ErwarteteZeile<Nachforderung>;
  einsatzId: number;
  erwartet: ErwartetKontext;
  treffer: FrageTreffer | null;
}) {
  const { token, rollen } = useRollen();
  const n = zeile.nachforderung;
  const trifft = treffer != null && treffer.nachforderungIds.has(n.id);
  const status = NACHFORDERUNG_STATUS[zeile.stufe];
  return (
    <article
      data-lfh="tafel-erwartet"
      data-treffer={trifft || undefined}
      data-gedaempft={(treffer != null && !trifft) || undefined}
      style={{
        display: 'grid',
        gap: token.marginXXS,
        padding: token.paddingSM,
        border: `1px dashed ${rollen.linieStark}`,
        background: trifft ? rollen.bedienFlaeche : rollen.flaeche,
        boxShadow: trifft ? `inset 0 0 0 2px ${rollen.bedien}` : undefined,
      }}
    >
      <span style={{ display: 'flex', justifyContent: 'space-between', gap: token.marginXS }}>
        <Link
          to={nachforderungenPfad(einsatzId, { nachforderung: n.id })}
          aria-label={`Nachforderung ${zeile.titel} ansehen`}
          style={{ fontWeight: 600 }}
        >
          {zeile.titel}
        </Link>
        {zeile.eintreffen && (
          <span style={monoStil('monoKlein')}>
            <ZeitAnzeige wert={zeile.eintreffen} rolle="kurz" />
          </span>
        )}
      </span>
      <Klein farbe={rollen.text2}>
        {[status.label, zeile.wer.length > 0 ? zeile.wer.join(', ') : null]
          .filter(Boolean)
          .join(' · ')}
        {zeile.ueberfaellig && <span style={{ color: rollen.achtungText }}> · überfällig</span>}
      </Klein>
      <span
        style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: token.marginXS }}
      >
        <Button
          data-lfh="erwartet-eintreffen"
          aria-label={`Eintreffen buchen: ${zeile.titel}`}
          disabled={erwartet.sperre != null}
          onClick={() => erwartet.onBuchen(n.id)}
        >
          Eintreffen buchen
        </Button>
        {erwartet.sperre && <Klein>{erwartet.sperre}</Klein>}
      </span>
    </article>
  );
}

function Spaltenkopf({
  name,
  abschnittId,
  lagezustand,
  staerke,
  ctx,
}: {
  name: string;
  abschnittId: number | null;
  lagezustand: TafelSpalte['lagezustand'];
  staerke: TafelSpalte['staerke'];
  ctx: TafelKontext;
}) {
  const { token, rollen } = useRollen();
  const titel =
    abschnittId != null && !ctx.sprungGesperrt('einsatzabschnitte') ? (
      <KennungsLink klein to={einsatzabschnittePfad(ctx.einsatzId, { abschnitt: abschnittId })}>
        {name}
      </KennungsLink>
    ) : (
      name
    );
  return (
    <div
      data-lfh="tafel-spaltenkopf"
      // rahmen-oben: frei — klebt im eigenen Scrollbereich der Tafel, nicht im Dokument.
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 1,
        display: 'flex',
        alignItems: 'center',
        gap: token.marginXS,
        paddingBlock: token.paddingXS,
        paddingInline: token.paddingSM,
        background: rollen.flaeche2,
        borderBlockEnd: `1px solid ${rollen.linie}`,
        minHeight: token.controlHeight,
      }}
    >
      <Augenbraue als="h3" style={{ margin: 0, flex: '1 1 auto', minWidth: 0 }}>
        {titel}
      </Augenbraue>
      {lagezustand && <Status groesse="klein" darstellung={abschnittLagezustand[lagezustand]} />}
      <span
        data-lfh="tafel-spalte-staerke"
        title="Stärke"
        style={{ ...monoStil('monoKlein'), color: rollen.text2, whiteSpace: 'nowrap' }}
      >
        {ctx.personalBekannt && staerke ? staerkeText(staerke) : '—'}
      </span>
    </div>
  );
}

/** Ein Unterabschnitt in seiner Spalte, eigenes Ziel einer gezogenen Karte. */
function Gruppe({
  abschnittId,
  name,
  children,
}: {
  abschnittId: number;
  name: string;
  children: ReactNode;
}) {
  const { token } = useRollen();
  const ziel = useZiel({ art: 'abschnitt', abschnittId }, name);
  return (
    <div
      ref={ziel.ref}
      data-darueber={ziel.darueber}
      data-lfh="tafel-gruppe"
      data-key={`ab-${abschnittId}`}
      style={{ display: 'grid', gap: token.marginXS, ...ziel.stil }}
    >
      {children}
    </div>
  );
}

function Zwischenkopf({ children }: { children: ReactNode }) {
  const { token } = useRollen();
  return (
    <Augenbraue
      als="h4"
      style={{ margin: 0, paddingBlockStart: token.paddingXS, display: 'block' }}
    >
      {children}
    </Augenbraue>
  );
}

function Spalte({
  children,
  kopf,
  spaltenKey,
  abschnittId,
  name,
  tablet,
}: {
  children: ReactNode;
  kopf: ReactNode;
  spaltenKey: string;
  tablet: boolean;
  /** Ziel einer gezogenen Karte: der Abschnitt der Spalte, `null` für „Ohne Abschnitt“. */
  abschnittId: number | null;
  name: string;
}) {
  const { token, rollen } = useRollen();
  const ziel = useZiel({ art: 'abschnitt', abschnittId }, name);
  return (
    <section
      ref={ziel.ref}
      data-darueber={ziel.darueber}
      data-lfh="tafel-spalte"
      data-key={spaltenKey}
      data-name={name}
      style={{
        ...ziel.stil,
        // Die Breite gibt das Raster der Tafel vor (`gridAutoColumns`).
        minWidth: SPALTE_MIN,
        scrollSnapAlign: tablet ? 'start' : undefined,
        display: 'flex',
        flexDirection: 'column',
        borderInlineEnd: `1px solid ${rollen.linie}`,
      }}
    >
      {kopf}
      <div style={{ display: 'grid', gap: token.marginXS, padding: token.paddingSM }}>
        {children}
      </div>
    </section>
  );
}

export default function KraefteTafel({
  tafel: frisch,
  erwartet,
  ctx,
  treffer,
  halten = false,
  eigeneSchritte = 0,
  quittung,
  form = 'voll',
}: KraefteTafelProps) {
  const tablet = form === 'tablet';
  const flaeche = useRef<HTMLDivElement | null>(null);
  const { token, rollen } = useRollen();
  const [ziehtGerade, setZiehtGerade] = useState(false);
  /**
   * Zuflussschleuse (Entwurf LLH-2294, Prüfliste 12): solange Zeiger oder Fokus auf der Tafel sind
   * oder ein Dialog zu einer Karte offen ist, rückt keine Karte von selbst. Änderungen anderer
   * warten hinter dem Sammelbanner, der als Pille über den Spaltenköpfen schwebt und damit selbst
   * nichts verschiebt.
   */
  const wurzel = useRef<HTMLDivElement | null>(null);
  const zufluss = useZuflussSteuerung<TafelKarteImPlatz>();
  const frischeKarten = useMemo(() => tafelKarten(frisch), [frisch]);
  const bereich = useZuflussSchleuse(zufluss, {
    zeilen: frischeKarten,
    schluessel: karteSchluessel,
    aktiv: true,
    gruppeVon: kartePlatz,
    mitGerippe: false,
    wurzel,
    halten: halten || ziehtGerade,
  });
  // Eine eigene Umgliederung steht sofort am neuen Platz, nicht hinter dem Sammelbanner.
  const { nachBenutzeraktion } = zufluss;
  const ersterSchritt = useRef(eigeneSchritte);
  useEffect(() => {
    if (eigeneSchritte === ersterSchritt.current) return;
    nachBenutzeraktion();
  }, [eigeneSchritte, nachBenutzeraktion]);
  const u = ctx.umgliedern;
  const stand = zufluss.stand;
  const gehalten = useMemo(
    () => (stand.art === 'gefroren' ? halteTafel(frisch, stand.folge, stand.gruppeVon) : null),
    [frisch, stand],
  );
  const tafel = gehalten?.tafel ?? frisch;
  const banner = gehalten
    ? bannerText({ neu: gehalten.neu, umgehaengt: gehalten.umgehaengt, umsortiert: 0 })
    : null;
  const erwartetZeilen = erwartet.zustand === 'daten' ? erwartet.zeilen : [];
  // Divera-Alarme mit Rückmeldungen (LLH-2739) stehen im Block „Erwartet“ mit.
  const alarme = useAlarmRueckmeldungen(ctx.einsatzId);
  const erwartetZahl = erwartetZeilen.length + alarme.length;
  const o = tafel.ohne;
  const karte = (z: RasterZeile) => <Karte key={z.key} zeile={z} ctx={ctx} treffer={treffer} />;
  return (
    <TafelZiehen
      // Am Tablet rollt der Finger die Tafel; umgegliedert wird nur über die Menüs (E4).
      aktiv={!tablet && (u?.ziehbar ?? false)}
      fahrzeugZiele={u?.fahrzeugZiele ?? false}
      onZug={(z, ziel) => u?.ziehe(z, ziel)}
      onLaeuft={setZiehtGerade}
    >
      <div ref={wurzel} {...bereich} data-form={form} style={{ position: 'relative' }}>
        {quittung != null && (
          <div
            data-lfh="tafel-quittung-ort"
            // Schwebt wie die Pille, statt die Tafel nach unten zu schieben (Prüfliste 12).
            style={{
              position: 'absolute',
              insetInline: token.paddingSM,
              // Am Tablet über der Seitenmarke.
              bottom: token.paddingSM + (tablet ? token.controlHeight : 0),
              zIndex: 2,
              display: 'flex',
              justifyContent: 'center',
              pointerEvents: 'none',
            }}
          >
            <div style={{ pointerEvents: 'auto', boxShadow: token.boxShadowSecondary }}>
              {quittung}
            </div>
          </div>
        )}
        {banner != null && (
          <div
            data-lfh="tafel-banner-pille"
            style={{
              position: 'absolute',
              insetInline: 0,
              top: token.paddingXXS,
              // Über den klebenden Spaltenköpfen (Ebene 1).
              zIndex: 2,
              display: 'flex',
              justifyContent: 'center',
              pointerEvents: 'none',
            }}
          >
            {/* Sammelbanner statt eingeschobener Karten (WCAG 3.2.5). Kein `danger`: Rot bedient nichts. */}
            <Button
              type="primary"
              shape="round"
              onClick={zufluss.nachBenutzeraktion}
              style={{ pointerEvents: 'auto', boxShadow: token.boxShadowSecondary }}
            >
              {banner}
            </Button>
          </div>
        )}
        <div
          ref={flaeche}
          data-lfh="kraefte-tafel"
          role="region"
          aria-label="Tafel nach Abschnitten"
          // Rollbar per Tastatur (axe `scrollable-region-focusable`).
          tabIndex={0}
          style={{
            // Ein Raster statt Flex: die Zeile ist so hoch wie die längste Spalte, und jede Spalte
            // streckt sich darauf. In Flex wären die Spalten nur so hoch wie die Fläche, und der
            // klebende Spaltenkopf rollte mit seiner Spalte davon (Prüfliste 13, LLH-2544).
            display: 'grid',
            gridAutoFlow: 'column',
            gridAutoColumns: tablet ? SPALTE_TABLET : `minmax(${SPALTE_MIN}px, 1fr)`,
            alignItems: 'stretch',
            overflow: 'auto',
            // Am Tablet steht die Seitenmarke darunter mit im Fenster.
            maxHeight: tablet
              ? `max(360px, calc(100dvh - 240px - ${token.controlHeight}px))`
              : 'max(480px, calc(100dvh - 240px))',
            scrollPaddingBlockStart: token.controlHeight + token.paddingXS * 2,
            scrollSnapType: tablet ? 'x mandatory' : undefined,
            border: `1px solid ${rollen.linie}`,
            background: rollen.grund,
          }}
        >
          {ohneBelegt(o, erwartetZahl) && (
            <Spalte
              spaltenKey="sp-ohne"
              tablet={tablet}
              abschnittId={null}
              name={OHNE_ABSCHNITT}
              kopf={
                <Spaltenkopf
                  name={OHNE_ABSCHNITT}
                  abschnittId={null}
                  lagezustand={null}
                  staerke={o.staerke}
                  ctx={ctx}
                />
              }
            >
              {o.karten.map(karte)}
              {o.nichtUebernommen.length > 0 && (
                <>
                  <Zwischenkopf>Nicht übernommen · {o.nichtUebernommen.length}</Zwischenkopf>
                  {o.nichtUebernommen.map(karte)}
                </>
              )}
              {o.nichtEingeteilt && (
                <>
                  <Zwischenkopf>Nicht eingeteilt</Zwischenkopf>
                  <NichtEingeteilt zeile={o.nichtEingeteilt} ctx={ctx} treffer={treffer} />
                </>
              )}
              {erwartetZahl > 0 && (
                <div
                  id="kraefte-erwartet"
                  data-lfh="kraefte-erwartet"
                  style={{ display: 'contents' }}
                >
                  <Zwischenkopf>
                    {erwartetZeilen.length > 0 ? `Erwartet · ${erwartetZeilen.length}` : 'Erwartet'}
                  </Zwischenkopf>
                  {alarme.map((a) => (
                    <AlarmKarte key={`alarm-${a.vorschlag_id}`} eintrag={a} />
                  ))}
                  {erwartetZeilen.map((z) => (
                    <ErwartetKarte
                      key={z.schluessel}
                      zeile={z}
                      einsatzId={ctx.einsatzId}
                      erwartet={erwartet}
                      treffer={treffer}
                    />
                  ))}
                </div>
              )}
            </Spalte>
          )}
          {tafel.spalten.map((s) => (
            <Spalte
              key={s.key}
              spaltenKey={s.key}
              tablet={tablet}
              abschnittId={s.abschnittId}
              name={s.name}
              kopf={
                <Spaltenkopf
                  name={s.name}
                  abschnittId={s.abschnittId}
                  lagezustand={s.lagezustand}
                  staerke={s.staerke}
                  ctx={ctx}
                />
              }
            >
              {s.gruppen.map((g) =>
                g.tiefe > 0 ? (
                  <Gruppe key={g.key} abschnittId={g.abschnittId} name={g.name}>
                    <Zwischenkopf>{g.name}</Zwischenkopf>
                    {g.karten.map(karte)}
                  </Gruppe>
                ) : (
                  <div key={g.key} data-lfh="tafel-gruppe" style={{ display: 'contents' }}>
                    {g.karten.map(karte)}
                  </div>
                ),
              )}
              {s.gruppen.every((g) => g.karten.length === 0) && <Klein>keine Einheit</Klein>}
            </Spalte>
          ))}
        </div>
        {tablet && (
          <Seitenmarke
            tafel={flaeche}
            schluessel={[
              ohneBelegt(o, erwartetZahl) ? 'sp-ohne' : '',
              ...tafel.spalten.map((s) => s.key),
            ].join('|')}
          />
        )}
      </div>
    </TafelZiehen>
  );
}
