import { useHandyRahmen, useRuhigeGestalt } from '../einsatz/neuerRahmen';
import { relativ } from '../anzeige/dauer';
import { Button, Typography } from 'antd';
import type { Dayjs } from 'dayjs';
import type { Abloesung, BeendetGrund } from '../api/types';
import ZeitAnzeige from '../anzeige/ZeitAnzeige';
import { MenueAusloeser } from '../components/MenueAusloeser';
import type { KartenAktion } from '../components/kartenKontext';
import { useKartenKontext } from '../components/useKartenKontext';
import { ZeilenFehler } from '../components/SpeicherHinweis';
import type { ZeilenGrund } from '../components/useZeilenFehler';
import {
  monoStil,
  schriftStil,
  Stapel,
  Textstufe,
  useRollen,
  zielEinzug,
} from '../components/instrument';
import { abloesungEinstufung, rollenFarbe } from '../theme/statusFarben';
import { schrift } from '../theme/tokens';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { abloeserText } from './abloeser';
import { besatzungPlanText, besatzungText, nachBesatzungswechselText } from './besatzung';
import { verbleibText } from './verbleib';
import { beginnWort } from './beginnText';
import { abloeserStandText, type AbloeserStand } from './abloeserStand';
import { abloesungZeit, einstufungOf } from './einstufung';
import { planungEntfallenText, planungWarnungText } from './planungWarnung';
import { lautPlanText } from './lautPlan';
import { planAbweichungText, schichtlaengeText, schichtlaengeZeile } from './taktgeber';
import { Kette, Wortlaut, useTrenner } from '../components/instrument/kette';
import { Status } from '../components/instrument/Status';
import { kartenkante } from '../theme/randkante';

const { Text } = Typography;

interface AbloesungKarteProps {
  schicht: Abloesung;
  jetzt: Dayjs;
  darfSchreiben: boolean;
  onVollziehen?: (schicht: Abloesung) => void;
  onAbloeserPlanen?: (schicht: Abloesung) => void;
  onRhythmusAendern?: (schicht: Abloesung) => void;
  /** A1 (LLH-2418): hebt die ausdrückliche Planung auf, damit wieder der Schichtplan führt. */
  onPlanungAufheben?: (schicht: Abloesung) => void;
  onZuruecknehmen?: (schicht: Abloesung) => void;
  /** Grund der zuletzt abgelehnten Rücknahme an dieser Karte, aus `components/useZeilenFehler.ts`. */
  fehlerGrund?: ZeilenGrund | null;
  /**
   * Stand der geplanten Ablöser aus der Kräfte-Zeitachse (LLH-1131 Teil II,
   * `abloesung/abloeserStand.ts`); `null`, solange keiner ein Ereignis trägt.
   */
  abloeserStand?: readonly AbloeserStand[] | null;
  /** Per Deeplink `?schicht=` angesprungen (Spec `deeplink-hervorhebung`). */
  hervorgehoben?: boolean;
  /**
   * Das Schichtmodell des Einsatzes gibt Wechselzeiten vor (LLH-2418, A3): eine Schicht, die ihm
   * folgt, nennt dann die Wechselzeit statt einer Dauer.
   */
  einsatzWechselzeiten?: boolean;
}

/** Einzeilig mit „…“, der ganze Text im `title` (LFH-708: fremde Änderungen ändern die Höhe nicht). */
const EINZEILIG = {
  display: 'block',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
} as const;

/** Zeiten in Mono mit festen Ziffern, in der Größe der Zeile (LFH-771). */
const ZAHL = { fontFamily: schrift.zahl, fontVariantNumeric: 'tabular-nums' } as const;

/** „in 23 min" · „seit 12 min überfällig" — das Wort neben der Uhrzeit. */
function abstandText(faelligAt: string, jetzt: Dayjs): string {
  const f = abloesungZeit(faelligAt);
  if (!f) return '';
  const minuten = Math.floor((f.valueOf() - jetzt.valueOf()) / 60_000);
  return minuten < 0 ? relativ(-minuten, 'seit') : relativ(minuten, 'in');
}

/** Grund des Endes ohne Ablösung (LLH-1128) im Wortlaut der Karte. */
const GRUND_WORT: Record<BeendetGrund, string> = {
  entlassung: 'entlassen',
  aufloesung: 'aufgelöst',
};

/** Die Zeitspalte je Status: welcher Zeitpunkt führt und welches Wort darunter steht. */
function zeitspalte(s: Abloesung): { zeit: string | null | undefined; wort: string } {
  if (s.status === 'laufend') return { zeit: s.faellig_at, wort: 'fällig' };
  if (s.status === 'beendet') return { zeit: s.beendet_at, wort: 'beendet' };
  return { zeit: s.vollzogen_at, wort: 'abgelöst' };
}

/**
 * Eine Schicht. Der linke Rand trägt die Einstufung — EINE Farbe, Gefahr gewinnt: überfällig
 * rot, Vorwarnung gelb, sonst Linienfarbe. Zweiter Kanal ist das Wort im Etikett (WCAG 1.4.1).
 * Nichts blinkt.
 *
 * Aufbau (LLH-2418, A6): Kopf mit Name, rechts die Einstufung samt Abstand in EINER Aussage
 * („überfällig seit 4 h 35 min“, „Ablösung bald fällig in 20 min“, planmäßig nur „in 2 h 25 min“
 * ohne Marke) und das ⋮. Darunter Abschnitt und Beginn, dann die Taktzeile: genau eine Planung des
 * nächsten Wechsels in der Rangfolge aus `abloesung/taktgeber.ts` (ablösende Einheiten bzw. ihr
 * Stand, geplanter Besatzungswechsel, Schichtplan, Schichtlänge oder Wechselzeit). Die Zeile ist
 * immer einzeilig: eine fremde Planung oder Änderung tauscht ihren Inhalt, die Höhe bleibt (LFH-708).
 *
 * „Ablösung vollziehen“ steht als Knopf nur, wenn sie ansteht: ab der Vorwarnzeit oder sobald eine
 * ablösende Einheit eingetroffen ist; sonst steht sie im ⋮ (mit „Ablösung planen“ und
 * „Schichtlänge ändern“) und im Kontextmenü. Der Knopf steht rechts neben den Zeilen und bricht
 * erst auf schmalem Schirm in eine eigene Zeile um. Ohne Schreibrecht fehlen Knopf und ⋮; den
 * Grund nennt der Seitenkopf. Die Folgeschicht eines Wechsels nennt ihre Besatzung („nach
 * Besatzungswechsel · Besatzung: …“).
 *
 * Nicht laufend ist eine Schicht abgelöst (Zeitspalte: Vollzug) oder beendet (LLH-1128,
 * Zeitspalte: Ende, dazu „beendet · entlassen …“ bzw. „beendet · aufgelöst“). Eine laufende nennt
 * die Untereinheiten, die sie erben („gilt auch für: …“, Knoten-Modell).
 *
 * Hinweise an die Führung (LLH-1131 Teil II): Trägt ein geplanter Ablöser ein Ereignis der
 * Zeitachse, wird aus „Ablösung geplant durch …“ in derselben Zeile „Ablösung: 2. Rettungsstaffel ·
 * alarmiert 1340 · eingetroffen 1412 (BR Sportplatz)“, abgerufen aus dem Raum mit „· abgerufen …“
 * (LLH-1309). Ist die Planung entfallen und kein Ablöser geblieben, steht dezent „Planung entfallen
 * · 2. Rettungsstaffel aufgelöst“ (`planung_entfallen`, LLH-1309). Die Warnungen zur Planung
 * (`planung_warnungen`) stehen dezent in einer Zeile in der Rolle Achtung, im Wortlaut der Meldung
 * beim Planen; sie sind keine Einstufung und färben weder Kante noch Fläche. Sieht der Schichtplan
 * trotz ausdrücklicher Planung Personen vor (A1), steht das ebenso darunter, mit dem Ausweg
 * „Planung aufheben“ (LLH-2274). Angesprungen (`?schicht=`) trägt die Karte die
 * Deeplink-Hervorhebung: Bedienfläche, Linie oben und unten, Gefahr gewinnt (eine überfällige
 * Karte behält ihre Alarmfläche).
 */
export default function AbloesungKarte({
  schicht: s,
  jetzt,
  darfSchreiben,
  onVollziehen,
  onAbloeserPlanen,
  onRhythmusAendern,
  onPlanungAufheben,
  onZuruecknehmen,
  fehlerGrund,
  abloeserStand,
  hervorgehoben = false,
  einsatzWechselzeiten = false,
}: AbloesungKarteProps) {
  const { token, rollen } = useRollen();
  const isRuhig = useRuhigeGestalt();
  const isZeile = useHandyRahmen() !== null && isRuhig;
  const { konventionen } = useAnzeigeKonventionen();
  const laufend = s.status === 'laufend';
  const spalte = zeitspalte(s);
  const erben =
    s.erbende_einheiten.length > 0
      ? `gilt auch für: ${s.erbende_einheiten.map((e) => e.einheit_name).join(', ')}`
      : null;
  const durch = abloeserText(s);
  const trenner = useTrenner();
  const plan = laufend ? besatzungPlanText(s) : null;
  const nachWechsel = laufend ? nachBesatzungswechselText(s) : null;
  const stufe = laufend ? einstufungOf(s, jetzt) : null;
  const darstellung = stufe ? abloesungEinstufung[stufe] : null;
  const kante =
    darstellung && darstellung.rolle !== 'neutral'
      ? rollenFarbe(darstellung.rolle, token)
      : rollen.linie;
  const stand = laufend && abloeserStand && abloeserStand.length > 0 ? abloeserStand : null;
  const warnungen = laufend
    ? s.planung_warnungen.map((w) => planungWarnungText(w, konventionen)).join(' · ')
    : '';
  const entfallen = s.planung_entfallen ? planungEntfallenText(s.planung_entfallen) : null;
  const grund =
    stufe === 'ueberfaellig'
      ? rollen.alarmFlaeche
      : hervorgehoben
        ? rollen.bedienFlaeche
        : rollen.paneel;

  // Laut Plan (LLH-1555) gibt der Block die Fälligkeit, keine Schichtlänge: geändert wird der Block.
  const planZeile = lautPlanText(s, konventionen, jetzt);
  const laenge = schichtlaengeText(s, einsatzWechselzeiten, konventionen, jetzt);
  const laengeZeile = schichtlaengeZeile(s, einsatzWechselzeiten, konventionen, jetzt);
  const abweichung = laufend ? planAbweichungText(s, konventionen, jetzt) : null;
  // Die Ablösung steht an: Vorwarnzeit erreicht oder eine ablösende Einheit ist eingetroffen.
  const steht = stufe != null && stufe !== 'planmaessig';
  const eingetroffen = stand?.some((a) => a.eingetroffen_at != null) ?? false;
  const ansteht = laufend && (steht || eingetroffen);

  /*
   * Die Handlungen der Karte als Daten (LLH-1598, Spec `datensatz-aktionsmenue`, „Eine Karte mit
   * mehreren Knöpfen …“): Knopf und ⋮ lesen sie von hier, das Kontextmenü zeigt alle.
   */
  const vollziehen: KartenAktion | null =
    darfSchreiben && laufend && onVollziehen
      ? { key: 'vollziehen', label: 'Ablösung vollziehen', onWahl: () => onVollziehen(s) }
      : null;
  const menue: KartenAktion<'vollziehen' | 'abloeser' | 'rhythmus'>[] =
    darfSchreiben && laufend
      ? [
          // Steht die Ablösung noch nicht an, liegt „Ablösung vollziehen“ im ⋮ (A6).
          ...(vollziehen && !ansteht ? [{ ...vollziehen, key: 'vollziehen' as const }] : []),
          ...(onAbloeserPlanen
            ? [
                {
                  key: 'abloeser' as const,
                  label: 'Ablösung planen',
                  onWahl: () => onAbloeserPlanen(s),
                },
              ]
            : []),
          ...(onRhythmusAendern && planZeile == null
            ? [
                {
                  key: 'rhythmus' as const,
                  label: 'Schichtlänge ändern',
                  onWahl: () => onRhythmusAendern(s),
                },
              ]
            : []),
        ]
      : [];
  const zuruecknehmen: KartenAktion | null =
    darfSchreiben && !laufend && s.ruecknehmbar && onZuruecknehmen
      ? { key: 'zuruecknehmen', label: 'Vollzug zurücknehmen', onWahl: () => onZuruecknehmen(s) }
      : null;
  const { ausloeser, menue: kontextMenue } = useKartenKontext({
    aktionen: [
      ...(vollziehen && ansteht ? [vollziehen] : []),
      ...menue,
      ...(zuruecknehmen ? [zuruecknehmen] : []),
    ],
    zugaenglicherName: `Aktionen zu ${s.einheit_name}`,
  });
  const knopf = vollziehen && ansteht ? vollziehen : zuruecknehmen;

  /** Die eine Taktzeile (LLH-2418): ausdrückliche Planung, sonst Plan, sonst Schichtlänge. */
  const taktzeile = stand ? (
    <Text
      type="secondary"
      data-lfh="abloesung-abloeser"
      title={abloeserStandText(stand, konventionen)}
      style={EINZEILIG}
    >
      Ablösung:{' '}
      <Kette>
        {stand.map((a, i) => (
          <span key={a.einheit_id}>
            {i > 0 && '; '}
            <Wortlaut>{a.einheit_name}</Wortlaut>
            {a.alarmiert_at && (
              <>
                {' · alarmiert '}
                <span data-lfh="abloesung-abloeser-zeit" style={ZAHL}>
                  <ZeitAnzeige wert={a.alarmiert_at} rolle="kurz" />
                </span>
              </>
            )}
            {a.eingetroffen_at && (
              <>
                {' · eingetroffen '}
                <span data-lfh="abloesung-abloeser-zeit" style={ZAHL}>
                  <ZeitAnzeige wert={a.eingetroffen_at} rolle="kurz" />
                </span>
              </>
            )}
            {a.abgerufen_at && (
              <>
                {' · abgerufen '}
                <span data-lfh="abloesung-abloeser-zeit" style={ZAHL}>
                  <ZeitAnzeige wert={a.abgerufen_at} rolle="kurz" />
                </span>
              </>
            )}
            {a.br_name && <Wortlaut>{` (${a.br_name})`}</Wortlaut>}
          </span>
        ))}
      </Kette>
    </Text>
  ) : durch && s.status !== 'beendet' ? (
    <Text
      type="secondary"
      data-lfh="abloesung-abloeser"
      title={`${laufend ? 'Ablösung geplant durch' : 'Abgelöst durch'} ${durch}`}
      style={EINZEILIG}
    >
      {laufend ? 'Ablösung geplant durch ' : 'Abgelöst durch '}
      {durch}
    </Text>
  ) : plan ? (
    // Geplanter Besatzungswechsel (LLH-1319): eine Schicht plant das eine oder das andere.
    <Text
      type="secondary"
      data-lfh="abloesung-besatzung-plan"
      title={`Besatzungswechsel geplant · neu: ${plan.voll}`}
      style={EINZEILIG}
    >
      <Kette>
        Besatzungswechsel geplant · neu: <Wortlaut>{plan.kurz}</Wortlaut>
      </Kette>
    </Text>
  ) : planZeile != null ? (
    <Text type="secondary" data-lfh="abloesung-takt" title={planZeile} style={EINZEILIG}>
      <span data-lfh="abloesung-laut-plan">
        <Kette>{planZeile}</Kette>
      </span>
    </Text>
  ) : (
    // Einzeilig für jeden zulässigen Wert: beim längsten („167 h 59 min“, LLH-1750) und im
    // Handschuh-Betrieb kürzt die Zeile die Herkunft mit „…“, nie den Wert; der ganze Text steht
    // im `title` (gemessen in `e2e/abloesung-zufluss.spec.ts`).
    <Text type="secondary" data-lfh="abloesung-takt" title={laengeZeile} style={EINZEILIG}>
      <span data-lfh="abloesung-takt-wert">
        {laenge.wort} {laenge.wert}
      </span>{' '}
      ({laenge.quelle})
    </Text>
  );

  return (
    <article
      {...ausloeser}
      data-lfh="abloesung-karte"
      data-einstufung={stufe ?? undefined}
      data-alarm={stufe === 'ueberfaellig' ? 'true' : undefined}
      data-hervorgehoben={hervorgehoben ? 'true' : undefined}
      data-schicht-id={s.id}
      aria-label={`Schicht ${s.einheit_name}`}
      style={{
        display: 'flex',
        ...(isZeile ? { flexDirection: 'column' } : {}),
        alignItems: 'stretch',
        minWidth: 0,
        marginBottom: token.marginXS,
        background: grund,
        border: `1px solid ${rollen.linie}`,
        borderInlineStart: kartenkante(kante),
        // Wie `kommunikation/KommKarte.tsx` (LFH-896): Linien innen, kein Ring, die Kante bleibt.
        boxShadow: hervorgehoben
          ? `inset 0 2px 0 ${rollen.bedien}, inset 0 -2px 0 ${rollen.bedien}`
          : undefined,
        color: rollen.text,
      }}
    >
      {/* Zeitspalte: die Fälligkeit bzw. der Vollzug führt, in Mono. Die Zeit ist immer so breit
          wie das breiteste `kurz`-Format (`DDHHmm`, sechs Ziffern): `HHmm` gilt nur für heute,
          und wüchse die Spalte mit dem Text, bräche die Karte kurz vor Mitternacht anders um als
          am Tag (LFH-708, Kriterium 12). `ch` misst die Ziffer der Mono-Schrift, also jede Dichte.
          Herleitung:
          `openspec/changes/archive/2026-10-01-lfh-708-abloesungskarte-hoehe-stabil/design.md` */}
      <div
        style={{
          flex: '0 0 auto',
          minWidth: 64,
          paddingBlock: token.paddingSM,
          paddingInline: token.padding,
          display: 'flex',
          // Ruhig wie `KommKarte`: ohne Spaltenlinie, am Handy in der ersten Zeile.
          ...(isZeile
            ? { alignItems: 'baseline', gap: token.marginXS, paddingBlockEnd: 0 }
            : { flexDirection: 'column', gap: 2 }),
          ...(isRuhig ? {} : { borderInlineEnd: `1px solid ${rollen.flaeche3}` }),
        }}
      >
        <span
          style={{ ...monoStil('mono', 500), ...(isZeile ? {} : { minWidth: '6ch' }) }}
          data-lfh="abloesung-zeit"
        >
          <ZeitAnzeige wert={spalte.zeit} rolle="kurz" />
        </span>
        <span style={{ ...schriftStil('meta'), color: rollen.schwach }}>{spalte.wort}</span>
      </div>
      <div
        style={{
          flex: 1,
          minWidth: 0,
          padding: token.paddingSM,
          ...(isZeile
            ? { paddingInline: token.padding, paddingBlockStart: token.paddingXXS }
            : isRuhig
              ? { paddingInlineStart: 0 }
              : {}),
        }}
      >
        <Stapel abstand="xs">
          <Stapel richtung="zeile" umbruch abstand="xs" ausrichten="mitte" verteilen="between">
            <Textstufe stufe="kartentitel">{s.einheit_name}</Textstufe>
            <Stapel richtung="zeile" abstand="xs" ausrichten="mitte">
              {/* Einstufung und Abstand als eine Aussage (A6); planmäßig ohne Marke. */}
              {darstellung && stufe !== 'planmaessig' && <Status darstellung={darstellung} />}
              {laufend && (
                <Text
                  data-lfh="abloesung-abstand"
                  type={stufe === 'planmaessig' ? 'secondary' : undefined}
                  style={ZAHL}
                >
                  {abstandText(s.faellig_at, jetzt)}
                </Text>
              )}
              <MenueAusloeser
                eintraege={menue}
                zugaenglicherName={`Aktionen zu ${s.einheit_name}`}
                onWahl={(key) => menue.find((a) => a.key === key)?.onWahl()}
              />
            </Stapel>
          </Stapel>
          {/* Zeilen links, der Knopf rechts daneben; erst wenn der Platz fehlt, bricht er in eine
            eigene Zeile um. So wächst die Karte am Fükw nicht, wenn die Ablösung ansteht. */}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'flex-end',
              columnGap: token.marginSM,
              rowGap: token.marginXS,
            }}
          >
            <div style={{ flex: '1 1 18rem', minWidth: 0 }}>
              <Stapel abstand="xxs">
                <Text type="secondary" style={EINZEILIG}>
                  {s.abschnitt_name ? `${s.abschnitt_name}${trenner}` : ''}
                  {/* Die Herkunft im Wort vor der Zeit (LLH-1312), keine eigene Zeile. */}
                  {beginnWort(s.beginn_quelle)}{' '}
                  {/* Zeiten in Mono mit festen Ziffern, in der Größe der Zeile (LFH-771): in der
                    Textschrift hinge die Breite und damit der Umbruch an den Ziffern. */}
                  <span data-lfh="abloesung-beginn" style={ZAHL}>
                    <ZeitAnzeige wert={s.beginn_at} rolle="kurz" />
                  </span>
                </Text>
                {taktzeile}
                {/* A1 (LLH-2418): ausdrücklich geplant, der Plan sieht trotzdem Personen vor. Rolle
                  Achtung wie die Warnungen, mit dem Ausweg daneben (LLH-2274). */}
                {abweichung && (
                  <div
                    data-lfh="abloesung-plan-abweichung"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: token.marginXS,
                      minWidth: 0,
                    }}
                  >
                    <Text title={abweichung} style={{ ...EINZEILIG, color: rollen.achtungText }}>
                      {abweichung}
                    </Text>
                    {darfSchreiben && onPlanungAufheben && (
                      <Button
                        type="link"
                        style={{ flex: '0 0 auto', paddingInline: 0 }}
                        onClick={() => onPlanungAufheben(s)}
                      >
                        Planung aufheben
                      </Button>
                    )}
                  </div>
                )}
                {/* Knoten-Modell (LLH-1118 Punkt 1): die Erben nennt der Server, der Client rechnet
                  nichts nach. Einzeilig: kommt ein Erbe hinzu oder fällt einer weg, ändert das die
                  Höhe nur, wenn die Zeile erscheint oder verschwindet. */}
                {laufend && erben && (
                  <Text type="secondary" data-lfh="abloesung-erben" title={erben} style={EINZEILIG}>
                    {erben}
                  </Text>
                )}
                {/* Folgeschicht eines Besatzungswechsels (LLH-1319): die Besatzung beim Wechsel,
                  nicht die heutige Zuordnung; einzeilig, der ganze Text im Titel. */}
                {nachWechsel && (
                  <Text
                    type="secondary"
                    data-lfh="abloesung-nach-besatzungswechsel"
                    title={`nach Besatzungswechsel · Besatzung: ${nachWechsel}`}
                    style={EINZEILIG}
                  >
                    <Kette>
                      nach Besatzungswechsel · Besatzung: <Wortlaut>{nachWechsel}</Wortlaut>
                    </Kette>
                  </Text>
                )}
                {/* Entfallene Planung (LLH-1309): nur an einer laufenden Schicht ohne Ablöser, das
                  entscheidet der Server. Dezent in der Rolle Achtung wie die Warnungen. */}
                {laufend && entfallen && (
                  <Text
                    data-lfh="abloesung-planung-entfallen"
                    title={entfallen}
                    style={{ ...EINZEILIG, color: rollen.achtungText }}
                  >
                    {planungEntfallenText(s.planung_entfallen!, trenner)}
                  </Text>
                )}
                {/* Plausibilität beim Planen (LLH-1131): dezent, Rolle Achtung, nie Rot; die
                  Planung gilt trotzdem. Einzeilig, der ganze Text im Titel. */}
                {warnungen && (
                  <Text
                    data-lfh="abloesung-planung-warnung"
                    title={warnungen}
                    style={{ ...EINZEILIG, color: rollen.achtungText }}
                  >
                    {/* Wortlaut aus `planungWarnungText`; die Uhrzeit in Mono wie jede Zeit der Karte. */}
                    {s.planung_warnungen.map((w, i) => (
                      <span key={`${w.art}-${w.einheit_id}-${w.abloesung_id ?? ''}`}>
                        {i > 0 && trenner}
                        {w.art === 'im_einsatz' && w.seit_at ? (
                          <>
                            {w.einheit_name} steht selbst im Einsatz seit{' '}
                            <span data-lfh="abloesung-warnung-zeit" style={ZAHL}>
                              <ZeitAnzeige wert={w.seit_at} rolle="kurz" />
                            </span>
                          </>
                        ) : (
                          planungWarnungText(w, konventionen)
                        )}
                      </span>
                    ))}
                  </Text>
                )}
                {s.status === 'abgeloest' && s.abschnitt_uebergeben && (
                  <Text type="secondary" data-lfh="abloesung-abschnitt-uebergeben">
                    Abschnitt {s.uebergebener_abschnitt_name ?? ''} übergeben
                  </Text>
                )}
                {s.status === 'abgeloest' && verbleibText(s) != null && (
                  <Text type="secondary" data-lfh="abloesung-verbleib">
                    {verbleibText(s)}
                  </Text>
                )}
                {/* Besatzungswechsel (LLH-1150): Einheit und Fahrzeug blieben, die neue Besatzung
                  steht hier; einzeilig, beide Besatzungen im Titel. */}
                {s.status === 'abgeloest' && s.art === 'besatzung' && (
                  <Text
                    type="secondary"
                    data-lfh="abloesung-besatzung"
                    title={`Besatzungswechsel. Neue Besatzung: ${besatzungText(s, 'neu') ?? 'keine'}. Bisherige: ${besatzungText(s, 'alt') ?? 'keine'}`}
                    style={EINZEILIG}
                  >
                    <Kette>
                      Besatzungswechsel · neu:{' '}
                      <Wortlaut>{besatzungText(s, 'neu') ?? 'keine'}</Wortlaut>
                    </Kette>
                  </Text>
                )}
                {/* Ende ohne Ablösung (LLH-1128): kein „abgelöst“, der Grund als Wort. Die Uhrzeit
                  nur bei der Entlassung, wie die Einsatzkräfte sie melden; die Zeitspalte trägt
                  das Ende in jedem Fall. */}
                {s.status === 'beendet' && (
                  <Text type="secondary" data-lfh="abloesung-ende">
                    beendet
                    <Kette>{s.beendet_grund ? ` · ${GRUND_WORT[s.beendet_grund]}` : ''}</Kette>
                    {s.beendet_grund === 'entlassung' && s.beendet_at && (
                      <>
                        {' '}
                        <span style={ZAHL}>
                          <ZeitAnzeige wert={s.beendet_at} rolle="kurz" />
                        </span>
                      </>
                    )}
                  </Text>
                )}
              </Stapel>
            </div>
            {knopf && (
              // Kein `type="primary"`: die eine Primäraktion der Seite steht im Kopf; n blaue
              // Kartenknöpfe nähmen der Einstufung am Rand die Aufmerksamkeit.
              // Abstand zum Dreipunkt im Kopf darüber: komfortabel ≥ 8 px, handschuh ≥ 16 px
              // (Bedien-Leitlinie Kriterium 2, `zielEinzug`).
              <div
                style={{
                  flex: '0 0 auto',
                  marginInlineStart: 'auto',
                  marginBlockStart: 2 * zielEinzug(token),
                }}
              >
                <Button onClick={knopf.onWahl}>{knopf.label}</Button>
              </div>
            )}
          </div>
          {/* Grund einer abgelehnten Rücknahme oder „Planung aufheben“ unter den Zeilen, bis zur
              nächsten (LFH-1077, LLH-2418). */}
          {fehlerGrund && (
            <ZeilenFehler fehler={fehlerGrund.fehler} fallback={fehlerGrund.fallback} />
          )}
        </Stapel>
      </div>
      {kontextMenue}
    </article>
  );
}
