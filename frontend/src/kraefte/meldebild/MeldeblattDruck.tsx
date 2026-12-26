import type { ReactNode } from 'react';
import type { AbrufZustand } from '../../api/abrufZustand';
import type { SchichtplanGrenzwerte } from '../../api/types';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { StaerkeSchreibweise } from '../../anzeige/KuerzelErklaerung';
import { STAERKE_AUSGESCHRIEBEN, staerkeText } from '../../anzeige/staerke';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
import Datensicht, { spaltenFuer } from '../../components/Datensicht';
import { KennungsLink } from '../../components/kennungsLink';
import { MODUL_AUFTRAEGE_GESPERRT } from '../../components/nurAnsicht';
import { ZeilenFehler } from '../../components/SpeicherHinweis';
import type { ZeilenGrund } from '../../components/useZeilenFehler';
import {
  Kennung,
  Stapel,
  Status,
  StatusZelle,
  monoStil,
  schriftStil,
  useRollen,
} from '../../components/instrument';
import { tonVonRolle } from '../../components/instrument/statusFlaeche';
import { modulName } from '../../einsatz/modulRegistry';
import { MELDEWEG_WORT, RUECKMELDUNG_ROLLE, RUECKMELDUNG_WORT } from '../../meldungen/rueckmeldung';
import { auftraegePfad } from '../../routing/deeplinks';
import { statusKategorie } from '../../theme/statusFarben';
import DauerMitEinstufung from '../DauerMitEinstufung';
import KraeftebaumZelle, { type SprungGesperrt } from '../KraeftebaumZelle';
import { besatzungZeilen } from '../kraeftebaumKern';
import {
  aufklappbareSchluessel,
  grundWort,
  istProblemZeile,
  istRueckmeldungProblem,
  toenungsGruende,
  type RasterZeile,
  type RueckmeldungAnzeige,
  type ToenungsGrund,
} from '../meldebildRaster';
import { ankerText, type Einstufung, type LaufendeDauer } from '../zeitachse';
// Hier und nicht nur an der Seite: Auch die neue Tafel (`lebenslinie/kraefte/`) druckt dieses Blatt.
import '../../pages/kraefteuebersichtPrint.css';

/**
 * Das Meldeblatt der Kräfteübersicht (LLH-2241, design.md D9): der bisherige Kräftebaum mit acht
 * Grundspalten, voll aufgeklappt, NUR auf Papier. Am Schirm zeigt die Seite die Tafel (LLH-2540);
 * der Druck bleibt, wie er war (`e2e/meldebild-druck.spec.ts`,
 * `kraefteuebersichtPrint.css`). Er liegt immer im DOM — auch ein Druck ohne `beforeprint`
 * (`page.pdf()`) trägt so den ganzen Baum.
 *
 * Problemzeile: Ausfall oder überfällige/fehlende Rückmeldung tönt die Zeile
 * (`meldebild-problemzeile`); der zweite Kanal ist der Grund als Etikett in der Statusspalte.
 */

/** Breite der Auftragsspalte: gekürzt auf zwei Zeilen, der Volltext steht im `title`. */
const AUFTRAG_BREITE = 180;

/** Zusatzspalten, die nie auf dem Blatt stehen (LFH-1109, Begründung an `spalten`). */
const NUR_AM_SCHIRM: ReadonlySet<string> = new Set(['funk', 'mittel']);

/**
 * Die Spalten des Rasters. Eine Fabrik, weil zwei Zellen vom Kontext abhängen (Einsatz-ID für den
 * Auftrags-Deeplink, Abrufzustand der Aufträge). Durch `spaltenFuer<RasterZeile>()` geführt, nicht
 * annotiert.
 *
 * Keine Sortierung, kein Spaltenfilter, keine Suche im Primitiv (`VOLLMENGE_PFLICHT`): gefiltert
 * wird außerhalb über die Rohlisten, aus denen Zeilen und Verteilungen neu entstehen.
 */
/** Was die Rückmeldungsspalte braucht: Abrufzustand und die Anzeige je Zeilenschlüssel. */
export interface RueckmeldungSpalte {
  zustand: AbrufZustand;
  jeZeile: ReadonlyMap<string, RueckmeldungAnzeige>;
}

/** Was die Statusspalte außer der Zeile braucht: Zeitformat und den Handstatus-Weg. */
export interface StatusKontext {
  zeit: (utc: string) => string;
  handStatus: ((z: RasterZeile) => ReactNode) | null;
  /** Grund des zuletzt abgelehnten Handstatus je Einheit (`components/useZeilenFehler.ts`). */
  handFehler: (einheitId: number) => ZeilenGrund | null;
}

/**
 * Spalte „Im Einsatz" (LFH-552): laufende Einsatzdauer je Einheit aus der Kräfte-Zeitachse.
 * `gesperrt` (403) nimmt die Spalte weg; solange die Perioden laden oder scheitern, bleibt die
 * Zelle leer — ein „—" behauptete sonst „nicht im Einsatz" für eine ungeprüfte Lage. Die
 * Einstufung gegen die Grenzwerte (LLH-730) fehlt, solange diese nicht geladen sind.
 */
export interface ImEinsatzSpalte {
  zustand: AbrufZustand;
  jeEinheit: ReadonlyMap<number, { dauer: LaufendeDauer; einstufung: Einstufung | null }>;
  grenzwerte: SchichtplanGrenzwerte | undefined;
}

function rasterSpalten(
  einsatzId: number,
  auftraegeZustand: AbrufZustand,
  kontext: StatusKontext,
  rueckmeldung: RueckmeldungSpalte,
  imEinsatz: ImEinsatzSpalte,
  sprungGesperrt: SprungGesperrt,
  /** Ohne Freigabe oder Liste des Personals ist jede Stärke unbekannt, nie 0 (LLH-1462). */
  staerkeBekannt: boolean,
) {
  // Spaltenfolge nach der Frage am Schirm (LFH-973): Status, Rückmeldung und Auftrag stehen
  // vorn, damit sie bei 1440 px ohne Querscrollen im Bild liegen; Funkrufname und Mittel weichen
  // als Zusatz unter xxl. „Rückmeldung“ und „Im Einsatz“ bleiben ohne `abBreite`: `abBreite`
  // hängt an der Fensterbreite, nicht an `@media print`, und das Meldeblatt auf A4 braucht sie.
  // Die Einheit ist die Fließspalte (LFH-523): ohne sie liefe die Tabelle auf die einzeilige
  // Länge des längsten Namens, gemessen 317 px und 130 px Überlauf bei 1440. Alle übrigen
  // Spalten tragen deshalb eine Zahlbreite; zusammen passen sie in die 1050 px Inhaltsbreite des
  // Fükw-Hauptgeräts (1366), gemessen in `e2e/meldebild-tabelle.spec.ts`.
  return spaltenFuer<RasterZeile>()([
    {
      title: 'Einheit',
      key: 'einheit',
      immerSichtbar: true,
      mindestBreite: 170,
      render: (_t, z) => (
        <KraeftebaumZelle zeile={z} einsatzId={einsatzId} gesperrt={sprungGesperrt} />
      ),
    },
    {
      title: 'Status',
      key: 'status',
      width: 180,
      render: (_t, z) => (
        <StatusSpalte
          zeile={z}
          handStatus={kontext.handStatus}
          fehler={
            z.art === 'einheit' && z.einheitId != null ? kontext.handFehler(z.einheitId) : null
          }
          gruende={toenungsGruende(z, rueckmeldung.jeZeile.get(z.key))}
        />
      ),
    },
    // Für eine Rolle ohne Leserecht auf „Meldungen" (403) entfällt die Spalte — ein grauer Strich
    // stünde verwechselbar neben dem roten „—" für „nie zurückgemeldet".
    ...(rueckmeldung.zustand === 'gesperrt'
      ? []
      : [
          {
            title: 'Rückmeldung',
            key: 'rueckmeldung',
            // Der Kopf selbst braucht 114 px; schmaler setzte die Messzeile die Breite ohnehin.
            width: 116,
            render: (_t: unknown, z: RasterZeile) => (
              <RueckmeldungZelle
                zeile={z}
                zustand={rueckmeldung.zustand}
                anzeige={rueckmeldung.jeZeile.get(z.key) ?? null}
              />
            ),
          },
        ]),
    {
      title: 'Auftrag',
      key: 'auftrag',
      width: AUFTRAG_BREITE,
      render: (_t, z) => (
        <AuftragZelle einsatzId={einsatzId} zeile={z} zustand={auftraegeZustand} />
      ),
    },
    {
      // Die Schreibweise steht im Spaltenkopf (LLH-1750, Spec `lage-verdichtung`). In der schmalen
      // Spalte des Druckblatts bricht sie nur vor der Summe („F/UF/M“ · „//Σ“), nicht an jedem
      // Strich (`e2e/meldebild-druck.spec.ts`, „kein Kopf bricht im Wort“). Ganz unteilbar
      // verbreiterte sie die Spalte, und 40 Kräfte brauchten eine Seite mehr.
      title: (
        <>
          Stärke <StaerkeSchreibweise umbruchVorSumme />
        </>
      ),
      etikett: 'Stärke',
      key: 'staerke',
      width: 100,
      // Einheit: kumulierte Stärke (D2). Fahrzeug: die Besatzung Ist/Soll statt einer Stärke
      // (D4), gedämpft — sie ist in der Elternzahl schon enthalten.
      render: (_t, z) =>
        !staerkeBekannt ? (
          z.art === 'einheit' || z.art === 'fahrzeug' ? (
            <span style={monoStil('monoKlein')}>—</span>
          ) : null
        ) : z.staerke ? (
          <span style={monoStil('monoKlein')} title={STAERKE_AUSGESCHRIEBEN}>
            {staerkeText(z.staerke)}
          </span>
        ) : z.besatzung ? (
          <StaerkeBesatzung zeilen={besatzungZeilen(z.besatzung)} />
        ) : null,
    },
    // Kein `abBreite`: als Spalte ist der Abschnitt die Gliederung, und ein Meldeblatt auf A4
    // ginge sonst ohne die Zuordnung Einheit → Abschnitt hinaus.
    { title: 'Abschnitt', dataIndex: 'abschnitt', key: 'abschnitt', width: 110 },
    {
      title: 'Seit',
      key: 'seit',
      width: 90,
      render: (_t, z) =>
        (z.art === 'einheit' && z.einheitId != null) || z.art === 'fahrzeug' ? (
          <span data-lfh="meldebild-seit" style={monoStil('monoKlein')}>
            {z.seit ? kontext.zeit(z.seit) : '—'}
          </span>
        ) : null,
    },
    // Kein `abBreite`: die Einsatzdauer gehört zum Einsatzwert im Lagevortrag und auf das
    // Meldeblatt (Druck).
    ...(imEinsatz.zustand === 'gesperrt'
      ? []
      : [
          {
            title: 'Im Einsatz',
            key: 'im_einsatz',
            width: 96,
            render: (_t: unknown, z: RasterZeile) =>
              z.art === 'einheit' && z.einheitId != null ? (
                <ImEinsatzZelle
                  zustand={imEinsatz.zustand}
                  eintrag={imEinsatz.jeEinheit.get(z.einheitId) ?? null}
                  grenzwerte={imEinsatz.grenzwerte}
                  zeit={kontext.zeit}
                />
              ) : null,
          },
        ]),
    {
      title: 'Funkrufname',
      key: 'funk',
      width: 140,
      abBreite: 'xxl',
      render: (_t, z) =>
        z.art === 'einheit' && z.funkrufname ? (
          <Kennung stufe="monoKlein">{z.funkrufname}</Kennung>
        ) : null,
    },
    // Die Mittelverteilung ist Zusatz zum Einheitenstatus, keine Vergleichsachse — sie weicht
    // zuerst (Zähler im Spaltenschalter); die Statusspalte nennt einen Ausfall als Wort. Der Kopf
    // heißt wie die Gruppe der Zellen und trägt ihre Legende (LFH-962): das Wort der Zelle steht
    // sonst nur im `title`.
    {
      title: (
        <span style={{ display: 'flex', flexDirection: 'column' }}>
          <span>Fahrzeuge und Personal</span>
          <span data-lfh="status-legende" style={{ ...schriftStil('meta'), fontWeight: 400 }}>
            bereit · gebunden · Ausfall
          </span>
        </span>
      ),
      etikett: 'Fahrzeuge und Personal',
      key: 'mittel',
      width: 190,
      abBreite: 'xxl',
      render: (_t, z) => <MittelVerteilungZellen zeile={z} />,
    },
  ]);
}

function ImEinsatzZelle({
  zustand,
  eintrag,
  grenzwerte,
  zeit,
}: {
  zustand: AbrufZustand;
  eintrag: { dauer: LaufendeDauer; einstufung: Einstufung | null } | null;
  grenzwerte: SchichtplanGrenzwerte | undefined;
  zeit: (utc: string) => string;
}) {
  if (zustand !== 'daten') return null;
  if (!eintrag) return <span style={monoStil('monoKlein')}>—</span>;
  const { dauer, einstufung } = eintrag;
  // Der Anker steht sehend im `title`, vorgelesen hinter der Zahl; die Einstufung dahinter.
  return (
    <DauerMitEinstufung
      lfh="im-einsatz"
      minuten={dauer.minuten}
      einstufung={einstufung}
      grenzwerte={grenzwerte}
      zeit={zeit}
      zusatz={ankerText(dauer.anker, zeit(dauer.beginnAt))}
    />
  );
}

/** Besatzung eines Fahrzeugs in der Stärkespalte — gedämpft, Ist über Soll. */
function StaerkeBesatzung({ zeilen }: { zeilen: readonly string[] }) {
  const { rollen } = useRollen();
  // Untereinander und eine Stufe kleiner: hintereinander brach „Ist … · Soll …“ in der 100 px
  // breiten Spalte auf vier Zeilen (Doku-Bild, LLH-1025).
  return (
    <span
      data-lfh="meldebild-besatzung"
      style={{
        ...schriftStil('meta'),
        display: 'flex',
        flexDirection: 'column',
        color: rollen.gedaempft,
      }}
    >
      {zeilen.map((z) => (
        <span key={z}>{z}</span>
      ))}
    </span>
  );
}

/**
 * Statusspalte. Mittel: der Einzelstatus als Chip (Fahrzeug mit FMS-Code). Einheit: abgeleitet als
 * Chip, „gemischt" mit der Verteilung als Text daneben, und bei einer Einheit ohne Fahrzeug mit
 * Schreibrecht der Auslöser für den Handstatus.
 */
function StatusSpalte({
  zeile: z,
  handStatus,
  gruende,
  fehler,
}: {
  zeile: RasterZeile;
  handStatus: StatusKontext['handStatus'];
  gruende: readonly ToenungsGrund[];
  /**
   * Grund eines abgelehnten Handstatus (LFH-1077). Steht unabhängig vom Auslöser: nach einer
   * Ablehnung nimmt der Refetch ihn oft weg, weil die Einheit inzwischen ein Fahrzeug führt.
   */
  fehler: ZeilenGrund | null;
}) {
  const { token, rollen } = useRollen();
  // Der Grund der Zeilentönung als Etikett in der Alarmrolle (LFH-973, LLH-1741): sichtbar in
  // einer Spalte, die auch bei 1180 px steht; das Wort ist zugleich der zugängliche Name, kein
  // abweichendes `aria-label`. Die Chips brechen zwischen, nicht in einem Wort um.
  const grund = gruende.length > 0 && (
    <span
      data-lfh="meldebild-toenungsgrund"
      style={{ display: 'flex', flexWrap: 'wrap', gap: token.marginXXS }}
    >
      {gruende.map((g) => (
        <Status groesse="klein" key={g.art} ton="alarm" wort={grundWort(g)} />
      ))}
    </span>
  );
  let status: ReactNode = null;
  if (z.art === 'einheit' && z.handStatus && handStatus) status = handStatus(z);
  else if (z.status) {
    const verteilung = 'verteilung' in z.status ? z.status.verteilung : null;
    status = (
      <>
        <Status
          groesse="klein"
          ton={z.status.ton}
          code={z.status.code ?? undefined}
          wort={z.status.wort}
          trenner
        />
        {verteilung && (
          <span
            data-lfh="meldebild-statusverteilung"
            style={{ ...schriftStil('meta'), color: rollen.gedaempft }}
          >
            {verteilung}
          </span>
        )}
      </>
    );
  }
  if (!status && !grund && !fehler) return null;
  return (
    <Stapel als="span" abstand="xxs">
      {status}
      {grund}
      {fehler && <ZeilenFehler fehler={fehler.fehler} fallback={fehler.fallback} />}
    </Stapel>
  );
}

/**
 * Die verdichtete Verteilung der Fahrzeuge und des Personals als drei Statuszellen in fester Folge,
 * auch bei 0 — sonst fluchten zwei Zeilen nicht; dahinter „Pause“, nur wenn jemand in Pause ist. Eine 0 bekommt keinen Ton: eine rot getönte Null
 * meldete das Gegenteil.
 */
function MittelVerteilungZellen({ zeile: z }: { zeile: RasterZeile }) {
  const { rollen } = useRollen();
  const v = z.verteilung;
  if (!v) return null;
  const zellen = [
    { wert: v.bereit, wort: 'bereit', ton: 'normal' as const },
    // Rolle aus der Kategorie, nie fest: „gebunden“ ist überall dieselbe (Spec `statusrollen`).
    {
      wert: v.gebunden,
      wort: 'gebunden',
      ton: tonVonRolle(statusKategorie.gebunden.rolle) ?? 'neutral',
    },
    { wert: v.ausfall, wort: 'Ausfall', ton: 'alarm' as const },
    // Pause ist nicht verfügbar, aber kein Ausfall (LLH-2372): eigene neutrale Zelle, nur wenn
    // jemand in Pause ist.
    ...(v.pause > 0 ? [{ wert: v.pause, wort: 'Pause', ton: 'neutral' as const }] : []),
  ];
  return (
    <div
      role="group"
      aria-label="Fahrzeuge und Personal"
      data-lfh="meldebild-verteilung"
      title={v.ohne > 0 ? `zusätzlich ${v.ohne} ohne Status` : undefined}
      style={{
        display: 'grid',
        gridTemplateColumns: `repeat(${zellen.length}, minmax(40px, 1fr))`,
        gap: 1,
        background: rollen.linie,
        maxWidth: zellen.length * 60,
      }}
    >
      {zellen.map((c) => (
        <StatusZelle
          key={c.wort}
          ton={c.wert > 0 ? c.ton : 'neutral'}
          wert={c.wert}
          wort={c.wort}
          hoehe={24}
        />
      ))}
    </div>
  );
}
function AuftragZelle({
  einsatzId,
  zeile: z,
  zustand,
}: {
  einsatzId: number;
  zeile: RasterZeile;
  zustand: AbrufZustand;
}) {
  const { rollen } = useRollen();
  if (z.art !== 'einheit' || z.einheitId == null) return null;
  // Scheitert der Auftragsabruf, bleibt die Tabelle stehen — die Zelle sagt, dass sie nichts weiß,
  // statt „kein Auftrag" zu behaupten. Ohne Freigabe Aufträge fragt die Seite nicht ab — „nicht
  // für dich", keine Störung, und darf nicht wie eine aussehen.
  if (zustand === 'gesperrt') {
    // Der Grund steht sichtbar in der Zelle (LLH-1462): ein `title` erreicht kein Tablet, und
    // die Karte des Handschirms zeigt die Zelle ohne Spaltenkopf.
    return (
      <span data-lfh="meldebild-auftrag-sperre" style={{ color: rollen.gedaempft }}>
        {MODUL_AUFTRAEGE_GESPERRT}
      </span>
    );
  }
  if (zustand === 'fehler') {
    return (
      <span title="Aufträge nicht abrufbar" style={{ color: rollen.gedaempft }}>
        ?
      </span>
    );
  }
  if (zustand === 'laden' || !z.auftrag) return null;
  const a = z.auftrag;
  const text = [
    a.nr != null ? `Nr. ${a.nr}` : null,
    a.ueberfaellig ? 'überfällig' : a.inArbeit ? 'in Arbeit' : null,
    a.text,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    // Der Boden sitzt am Link (LFH-908), die Auslassung am inneren Span: `-webkit-box` und
    // `inline-flex` schließen einander aus.
    <KennungsLink to={auftraegePfad(einsatzId, { auftrag: a.id })} title={text}>
      <span
        // Zwei Zeilen mit Auslassung: eine nicht umbrechende Zeile setzte die Mindestbreite der
        // Spalte auf die Textlänge. Der Volltext steht im `title`.
        style={{
          display: '-webkit-box',
          WebkitLineClamp: 2,
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
          maxWidth: AUFTRAG_BREITE,
        }}
      >
        {text}
      </span>
    </KennungsLink>
  );
}

/**
 * Rückmeldungszelle: Mono 11, Uhrzeit der letzten Rückmeldung. Die Farbe trägt die Aussage nicht
 * allein (WCAG 1.4.1): „nie" ist ein eigenes Zeichen („—"), und jeder Zustand steht als Wort im
 * zugänglichen Namen und Tooltip (`RUECKMELDUNG_WORT`).
 */
function RueckmeldungZelle({
  zeile: z,
  zustand,
  anzeige,
}: {
  zeile: RasterZeile;
  zustand: AbrufZustand;
  anzeige: RueckmeldungAnzeige | null;
}) {
  const { rollen } = useRollen();
  const { konventionen } = useAnzeigeKonventionen();
  if (z.art !== 'einheit' || z.einheitId == null) return null;
  // Scheitert der Abruf, sagt die Zelle, dass sie nichts weiß — nicht „keine Rückmeldung".
  if (zustand === 'fehler') {
    return (
      <span title="Rückmeldungen nicht abrufbar" style={{ color: rollen.gedaempft }}>
        ?
      </span>
    );
  }
  if (zustand !== 'daten' || !anzeige) return null;
  const rolle = RUECKMELDUNG_ROLLE[anzeige.zustand];
  const farbe =
    rolle === 'alarm' ? rollen.alarm : rolle === 'achtung' ? rollen.achtung : rollen.gedaempft;
  const wort = RUECKMELDUNG_WORT[anzeige.zustand];
  const l = anzeige.letzte;
  const zeit = l ? zeitKurz(l.ereigniszeit, konventionen) : null;
  const beschreibung = l
    ? [wort, `letzte ${zeit}`, MELDEWEG_WORT[l.meldeweg], `Meldung Nr. ${l.lfd_nr}`].join(' · ')
    : wort;
  return (
    <span
      role="img"
      aria-label={beschreibung}
      title={beschreibung}
      data-lfh="meldebild-rueckmeldung"
      data-zustand={anzeige.zustand}
      data-rolle={rolle}
      style={{ ...monoStil('monoFein'), color: farbe, whiteSpace: 'nowrap' }}
    >
      {zeit ?? '—'}
    </span>
  );
}

interface MeldeblattDruckProps {
  raster: readonly RasterZeile[];
  einsatzId: number;
  auftraegeZustand: AbrufZustand;
  kontext: StatusKontext;
  rueckmeldung: RueckmeldungSpalte;
  imEinsatz: ImEinsatzSpalte;
  sprungGesperrt: SprungGesperrt;
  staerkeBekannt: boolean;
  ladend: boolean;
  leerText: ReactNode;
}

export default function MeldeblattDruck({
  raster,
  einsatzId,
  auftraegeZustand,
  kontext,
  rueckmeldung,
  imEinsatz,
  sprungGesperrt,
  staerkeBekannt,
  ladend,
  leerText,
}: MeldeblattDruckProps) {
  // Das Blatt trägt nur die Grundspalten (LFH-1109): Funkrufname und „Fahrzeuge und Personal“
  // ließen der Einheitenspalte auf A4 gut 120 px.
  const spalten = rasterSpalten(
    einsatzId,
    auftraegeZustand,
    kontext,
    rueckmeldung,
    imEinsatz,
    sprungGesperrt,
    staerkeBekannt,
  ).filter((spalte) => !NUR_AM_SCHIRM.has(spalte.key));
  return (
    <div className="kraefte-nur-druck" data-lfh="meldeblatt-druck">
      <Datensicht
        bezeichnung={modulName('kraefteuebersicht')}
        form="tabelle"
        spalten={spalten}
        daten={raster}
        zeilenSchluessel="key"
        ladend={ladend}
        leerText={leerText}
        baum={{
          kinder: 'children',
          aufgeklappt: aufklappbareSchluessel(raster),
          onAufgeklappt: () => undefined,
        }}
        zeilenKlasse={(z) =>
          istProblemZeile(z) || istRueckmeldungProblem(rueckmeldung.jeZeile.get(z.key))
            ? 'meldebild-problemzeile'
            : undefined
        }
        karte={{
          art: 'plan',
          titel: { spalte: 'einheit' },
          sekundaer: ['abschnitt', 'staerke', 'auftrag'],
        }}
      />
    </div>
  );
}
