import { useOhneMittelpunkt } from './kette';
import type { CSSProperties, HTMLAttributes, ReactNode } from 'react';
import type { EtbTyp } from '../../api/types';
import { strichkante, versalStil } from '../../theme/randkante';
import { etbTypFarbe } from '../../theme/statusFarben';
import { schriftskala, type EtbTypFarbe, type Farbrollen } from '../../theme/tokens';
import { useViewport } from '../useViewport';
import { useRuhigeGestalt } from '../../einsatz/neuerRahmen';
import { monoStil, schriftStil, useRollen } from './rollenwerte';

/**
 * Zeitachsen-Eintrag — die Zeile des Einsatztagebuchs und jedes anderen zeitlich gelesenen
 * Stroms (Meldungen, Entscheidungen, Anordnungen).
 *
 * Aufbau von links: Zeit Mono 13/500 (+ Nr. Mono 11 `schwach`) · 2-px-KANTE in Typfarbe ·
 * TYPWORT Meta 11 Versalien, Sperrung .1em, in Wortfarbe, daneben Meta 11 · Text 13/1.5 ·
 * optionale Hinweiszeile 11 · rechts Verfasser / Weg in Meta 11 (Textschrift, LLH-2046) · Aktionen.
 *
 * DICHTE (LFH-958, {@link zeitachsenAufbau}): in `kompakt` stehen Verfasser und Weg als Meta
 * in der Kopfzeile neben dem Typwort, das Zeilenmenü (`menue`) an ihrem Ende; die Spalte rechts
 * trägt dann nur noch Text-Aktionen (`aktionen`). So ist ein einzeiliger Eintrag im Fükw eine
 * Zeile hoch statt drei. In `komfortabel` und `handschuh` bleibt die Spalte. Trägt sie schon eine
 * Aktion (Statuswahl im Informationstelefon), steht das Zeilenmenü links unter der Zeit, wo die
 * Zeitspalte ohnehin Höhe frei hat: untereinander in der auf 40 % gedeckelten Spalte machten zwei
 * 72-px-Ziele die Zeile am Handy 185 px hoch, nebeneinander passen sie nicht, und in der
 * Kopfzeile ließen sie dem Text am Handy keine Breite (LLH-2311, e2e `leisten-flaeche.spec.ts`).
 *
 * AM HANDY (nj8658vv; unter `md` oder unter 500 px Höhe) stehen die Aktionen in einer eigenen
 * Reihe unter dem Text, mit ihnen das Zeilenmenü: 40 % von 360 px sind schmaler als „Als gesehen
 * markieren“, die Taste lag über dem Text. Verfasser und Weg bleiben rechts oben.
 *
 * TYP ALS KANTE + WORT, NICHT ALS ETIKETT. Die Farbe kommt aus `etbTypFarbe`
 * (`theme/statusFarben.ts`): Kante und Wort sind zwei Werte, weil sie verschiedene Böden haben
 * (Dekoration gegen Text). Der zweite Kanal ist das TYPWORT; es ist Pflicht und kommt vom
 * Aufrufer (`etbTyp[typ].label` o. ä.), hier steht keine zweite Beschriftungskarte. Für Ströme
 * außerhalb des ETB nimmt `farben` ein eigenes Kante/Wort-Paar, `typ` bleibt dann weg.
 *
 * ZEILENTÖNUNG `berichtigung` / `luecke` / `problem` — ganze Zeile auf der jeweiligen
 * Zeilenrolle. Sie ersetzt das Typwort nicht; sie markiert den Eintrag in der Menge.
 *
 * Die Hülle reicht HTML-Attribute durch (`data-*`, `id`, `className`): eine Zeile braucht
 * `data-lfh="datensicht-karte"` und ihre Zeilenklasse, sonst findet `scrolleZurZeile` sie nicht.
 */

type Zeilentoenung = 'berichtigung' | 'luecke' | 'problem';
type HinweisTon = 'schwach' | 'bedien' | 'alarm';

const TOENUNG: Record<Zeilentoenung, keyof Farbrollen> = {
  berichtigung: 'berichtigungZeile',
  luecke: 'lueckeZeile',
  problem: 'problemZeile',
};

/** Hinweisfarbe je Ton — rein. */
export function hinweisFarbe(
  rollen: Pick<Farbrollen, 'schwach' | 'bedien' | 'alarmText'>,
  ton: HinweisTon,
): string {
  return ton === 'alarm' ? rollen.alarmText : ton === 'bedien' ? rollen.bedien : rollen.schwach;
}

/** Grund der Zeile — rein. Ohne Tönung transparent (die Fläche darunter trägt). */
export function zeilenGrund(rollen: Farbrollen, toenung?: Zeilentoenung): string {
  return toenung ? (rollen[TOENUNG[toenung]] as string) : 'transparent';
}

/**
 * Aufbau der Zeile aus der Dichte — rein und exportiert (LFH-958, Muster `zielEinzug.ts`): unter
 * 48 px Bedienhöhe (`kompakt`) `zeile`, sonst `spalte`. Über das Token, nicht `useDichte()`: unter
 * einem lokal überschriebenen Theme liefen Höhe und Aufbau sonst auseinander.
 */
export function zeitachsenAufbau(token: { controlHeight: number }): 'zeile' | 'spalte' {
  return token.controlHeight < 48 ? 'zeile' : 'spalte';
}

/**
 * Waagerechte Rinne der drei Spalten — rein und exportiert (Muster `bedienzielStil`).
 *
 * Unter `md` die kleine Stufe (`paddingSM`), sonst `padding`: bei 390 px in `handschuh` ließen
 * fünf 26-px-Rinnen plus Zeitspalte und 72-px-Aktion dem Eintragstext weniger als 30 % der
 * Zeilenbreite (e2e `etb-chronologie`). Die Rinne ist Luft, keine Trefffläche.
 */
export function zeitachsenRinne(token: { padding: number; paddingSM: number }, schmal: boolean) {
  return schmal ? token.paddingSM : token.padding;
}

type Hueller = Omit<HTMLAttributes<HTMLElement>, 'children' | 'style'>;

interface ZeitachseneintragProps extends Hueller {
  zeit: ReactNode;
  /** Laufende Nummer („Nr. 409"). */
  nr?: ReactNode;
  /** ETB-Typ — liefert Kante und Wortfarbe. */
  typ?: EtbTyp;
  /** Eigenes Farbpaar für Ströme außerhalb des ETB; gewinnt gegen `typ`. */
  farben?: EtbTypFarbe;
  /** Das Typwort — Pflicht, zweiter Kanal („ANORDNUNG" oder „Anordnung", Versalien per CSS). */
  typwort: string;
  /** Meta neben dem Typwort („berichtigt Nr. 388", „S2 Lage"). */
  meta?: ReactNode;
  /** Der Eintragstext. */
  children: ReactNode;
  hinweis?: ReactNode;
  hinweisTon?: HinweisTon;
  verfasser?: ReactNode;
  weg?: ReactNode;
  toenung?: Zeilentoenung;
  /** Text-Aktionen („Zurücknehmen“, „Erneut senden“) in der Spalte rechts; am Handy neben dem Text, wenn sie passen, sonst darunter. */
  aktionen?: ReactNode;
  /** Dreipunkt-Menü der Zeile (LFH-365); in `kompakt` am Ende der Kopfzeile, sonst rechts. */
  menue?: ReactNode;
  /**
   * Leiser als ein Handeintrag (LLH-1106, Systemeinträge): Text in `gedaempft` und eine Stufe
   * kleiner (`schriftskala.textKlein`), ungekürzt — die Zeile ist ein Beleg.
   */
  leise?: boolean;
  /** Element der Hülle; Vorgabe `div`, in einer Liste `li`, eigenständig `article`. */
  als?: 'div' | 'li' | 'article';
  style?: CSSProperties;
}

export default function Zeitachseneintrag({
  zeit,
  nr,
  typ,
  farben,
  typwort,
  meta,
  children,
  hinweis,
  hinweisTon = 'schwach',
  verfasser,
  weg,
  toenung,
  aktionen,
  menue,
  leise = false,
  als: Element = 'div',
  style,
  ...rest
}: ZeitachseneintragProps) {
  const { token, rollen } = useRollen();
  const { istSchmal, istNiedrigerAls } = useViewport();
  const isRuhig = useRuhigeGestalt();
  const ohnePunkte = useOhneMittelpunkt();
  const rinne = zeitachsenRinne(token, istSchmal);
  const farbe: EtbTypFarbe =
    farben ?? (typ ? etbTypFarbe(typ, token) : { kante: rollen.schwach, wort: rollen.gedaempft });
  const spalte = { paddingBlock: token.paddingSM } as const;
  const einzeilig = zeitachsenAufbau(token) === 'zeile';
  // Verfasser und Weg wandern nur als Text in die Kopfzeile. Ein bedienbarer Verfasser (ein
  // Verweis mit eigener Trefffläche, Infotelefon) bliebe dort ein 30-px-Ziel, das die Kopfzeile
  // hochzöge; er bleibt mit dem Weg in der Spalte.
  const metaImKopf = einzeilig && (verfasser == null || typeof verfasser === 'string');
  const menueImKopf = einzeilig && menue != null;
  const aktionenUnten = aktionen != null && (istSchmal || istNiedrigerAls(500));
  const menueUnterZeit = !einzeilig && menue != null && aktionen != null && !aktionenUnten;
  const menueUnten = aktionenUnten && !menueImKopf && menue != null;
  const hasMetaspalte =
    (!metaImKopf && (verfasser != null || weg != null)) ||
    (aktionen != null && !aktionenUnten) ||
    (!menueImKopf && !menueUnterZeit && !menueUnten && menue != null);
  const trenner = isRuhig ? null : (
    <span aria-hidden="true" style={{ ...schriftStil('meta'), color: rollen.schwach }}>
      ·
    </span>
  );
  return (
    <Element
      {...rest}
      data-lfh-eintrag="zeitachse"
      data-typ={typ}
      data-toenung={toenung}
      data-leise={leise || undefined}
      style={{
        display: 'flex',
        flexWrap: aktionenUnten ? 'wrap' : undefined,
        alignItems: 'stretch',
        borderBlockEnd: `1px solid ${rollen.flaeche2}`,
        background: zeilenGrund(rollen, toenung),
        listStyle: 'none',
        ...style,
      }}
    >
      <div
        style={{
          ...spalte,
          flex: '0 0 auto',
          minWidth: 56,
          paddingInline: rinne,
          display: 'flex',
          flexDirection: 'column',
          gap: 2,
        }}
      >
        <span data-lfh="zeitachse-zeit" style={{ ...monoStil('mono', 500), color: rollen.text }}>
          {zeit}
        </span>
        {nr != null && <span style={{ ...monoStil('monoFein'), color: rollen.schwach }}>{nr}</span>}
        {menueUnterZeit && <span data-lfh="menue-unter-zeit">{menue}</span>}
      </div>
      <span
        aria-hidden="true"
        data-lfh="typkante"
        style={{
          flex: '0 0 auto',
          marginBlock: token.paddingSM,
          ...strichkante(farbe.kante, 2),
        }}
      />
      <div
        data-lfh="eintrag-text"
        style={{
          ...spalte,
          // Am Handy mit Metaspalte Basis 0, sonst bräche ein langer Text samt Spalte in eine eigene
          // Zeile. Ohne sie hält der Text 14em, ein kurzer nur seine eigene Breite: Was daneben nicht
          // mehr passt, rutscht darunter.
          flex: !aktionenUnten ? '1 1 auto' : hasMetaspalte ? '1 1 0' : '1 1 14em',
          ...(aktionenUnten && !hasMetaspalte && !menueImKopf
            ? { maxWidth: 'max-content', marginInlineEnd: 'auto' }
            : {}),
          minWidth: 0,
          paddingInline: rinne,
          display: 'flex',
          flexDirection: 'column',
          gap: einzeilig ? 2 : 5,
        }}
      >
        <div
          style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: token.marginXS }}
        >
          <span
            data-lfh="typwort"
            style={{
              ...schriftStil('meta'),
              fontWeight: 500,
              ...versalStil('0.1em'),
              color: farbe.wort,
            }}
          >
            {typwort}
          </span>
          {meta != null && (
            <span style={{ ...schriftStil('meta'), color: rollen.schwach }}>
              {ohnePunkte(meta)}
            </span>
          )}
          {metaImKopf && verfasser != null && (
            <>
              {trenner}
              {/* Einzeilig statt des 15ch-Deckels (LFH-615), der in die Höhe umbrach; der volle
                  Name steht im Titel. */}
              <span
                data-lfh="verfasser"
                title={typeof verfasser === 'string' ? verfasser : undefined}
                style={{
                  ...schriftStil('meta'),
                  color: rollen.gedaempft,
                  maxWidth: '24ch',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {ohnePunkte(verfasser)}
              </span>
            </>
          )}
          {metaImKopf && weg != null && (
            <>
              {trenner}
              <span style={{ ...schriftStil('meta'), color: rollen.schwach }}>
                {ohnePunkte(weg)}
              </span>
            </>
          )}
          {menueImKopf && (
            // Die negative Blockkante lässt den 30-px-Knopf in die Polsterung ragen, statt die
            // Kopfzeile auf seine Höhe zu ziehen; die Trefffläche bleibt ganz.
            <span style={{ marginInlineStart: 'auto', marginBlock: -token.paddingSM }}>
              {menue}
            </span>
          )}
        </div>
        <div
          style={{
            fontSize: leise ? schriftskala.textKlein.groesse : 13,
            lineHeight: 1.5,
            color: leise ? rollen.gedaempft : rollen.text2,
            overflowWrap: 'anywhere',
            // Der Menüknopf ragt aus der Kopfzeile in die erste Textzeile; der Text hält ihm
            // die Breite frei, sonst läge der Knopf über den letzten Zeichen.
            paddingInlineEnd: menueImKopf ? token.controlHeight : undefined,
          }}
        >
          {children}
        </div>
        {hinweis != null && (
          <div style={{ fontSize: 11, lineHeight: 1.5, color: hinweisFarbe(rollen, hinweisTon) }}>
            {ohnePunkte(hinweis)}
          </div>
        )}
      </div>
      {hasMetaspalte && (
        <div
          data-lfh="metaspalte"
          style={{
            ...spalte,
            flex: '0 0 auto',
            maxWidth: '40%',
            paddingInlineEnd: rinne,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-end',
            gap: token.marginXS,
            textAlign: 'end',
          }}
        >
          {!metaImKopf && verfasser != null && (
            // Gedeckelt (LFH-615): mit Funktion („Administrator ·\u00A0EL") drückte die Spalte den
            // Meldungstext bei 1200 px unter die halbe Sicht. `ch` misst in der Schrift DIESES
            // Elements; ein längerer Verfasser bricht um.
            <span
              data-lfh="verfasser"
              style={{
                ...schriftStil('meta'),
                color: rollen.gedaempft,
                maxWidth: '15ch',
                overflowWrap: 'anywhere',
              }}
            >
              {ohnePunkte(verfasser)}
            </span>
          )}
          {!metaImKopf && weg != null && (
            <span style={{ ...schriftStil('meta'), color: rollen.schwach }}>{ohnePunkte(weg)}</span>
          )}
          {!aktionenUnten && aktionen}
          {!menueImKopf && !menueUnterZeit && !menueUnten && menue}
        </div>
      )}
      {aktionenUnten && (
        <div
          data-lfh="aktionen-unter-text"
          style={{
            flex: hasMetaspalte ? '0 0 100%' : '0 0 auto',
            maxWidth: '100%',
            boxSizing: 'border-box',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: token.marginXS,
            paddingInline: rinne,
            ...(hasMetaspalte
              ? { paddingBlockEnd: token.paddingSM }
              : { paddingBlock: token.paddingXXS }),
          }}
        >
          {aktionen}
          {menueUnten && menue}
        </div>
      )}
    </Element>
  );
}
