import { Input, Switch, Typography, theme } from 'antd';
import { useId, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import SektionHeader from '../../components/SektionHeader';
import { Select } from '../../components/Select';
import { useViewport } from '../../components/useViewport';
import {
  kategorien,
  moduleNachKategorie,
  istModulAusblendbar,
  type ModulEintrag,
} from '../../einsatz/modulRegistry';
import { ROLLEN_OPTIONEN } from './optionen';
import { ROLLEN_LISTE_SCHMAL, rollenOptionRender } from '../../einsatz/rollenOption';
import { Stapel, Textstufe } from '../../components/instrument';
import KantenWort from '../../components/KantenWort';
import { randkante } from '../../theme/randkante';

/**
 * Trefflächenboden der Beschriftungszeile — rein und exportiert, damit die Zusicherung ohne Render
 * prüfbar ist. Zwei Angaben: `minHeight` aus `controlHeight` plus Polsterung (die allein käme im
 * Handschuh-Betrieb auf grob 54 statt 72 px). Aufgelöste Tokens, nie `var(--lfh-*)`. Bewusst lokal
 * statt aus `Anmeldeverfahren.tsx` importiert.
 */
export function modulZeilenStil(token: {
  controlHeight: number;
  paddingSM: number;
  padding: number;
}): CSSProperties {
  return {
    display: 'flex',
    alignItems: 'center',
    minHeight: token.controlHeight,
    padding: `${token.paddingSM}px ${token.padding}px`,
  };
}

/**
 * Spurvorschrift des breiten Rasters — rein und exportiert (LFH-474). Die Rollen-Spalte trägt
 * eine FESTE Spur statt `auto`: ein `<Select>` mit `width: 100%` bringt keine Inhaltsbreite mit,
 * und die `auto`-Spur fiel bei 1280 px auf rund 56 px zusammen („Führungskraft" abgeschnitten).
 *
 * Die Spur statt einer `minWidth` am Auswähler: die Spur gilt nur im breiten Raster, unter `md`
 * stapelt die Zeile (`1fr`) und der Auswähler nimmt die ganze Kartenbreite. Eine Mindestbreite am
 * Steuerelement gälte auch dort und drängte es aus der schmalen Karte (vgl. `Datensicht.tsx`,
 * LFH-369). Fest statt `minmax(…, auto)`: jede Zeile ist ein eigenes Raster, und nur eine feste
 * Spur hält die Rollen-Spalte über alle Zeilen und den Kopf bündig; der Hinweis darunter bricht um.
 *
 * Die Breite folgt der Grundschrift der Dichte (18 Schriftgrade: 243 px bei 13,5, 270 px bei 15),
 * damit die längste Option in jeder Stufe samt Pfeil lesbar steht: „Führungskraft der
 * Organisation“ misst in Archivo 186 bzw. 207 px, der Auswähler braucht rund 42 px für Innenabstand,
 * Pfeil und Rand (LFH-1150; vorher zwölf Grade für „Führungskraft“). Ohne Sichtbar-Spalte hat
 * die Zeile zwei Kinder und bekommt genau zwei Spuren — sonst fiele der Auswähler in die
 * `auto`-Spur des Schalters.
 */
export function modulRasterSpalten(vorgabe: { mitSichtbar: boolean; fontSize: number }): string {
  const rollenSpur = `${Math.round(vorgabe.fontSize * 18)}px`;
  return vorgabe.mitSichtbar ? `minmax(0, 1fr) auto ${rollenSpur}` : `minmax(0, 1fr) ${rollenSpur}`;
}

/** Warum eine Zeile gesperrt ist — je Zeile genau EINER, auch wenn mehrere Quellen greifen. */
type ModulSperrGrund = 'modul' | 'rechte' | 'laeuft';

/**
 * Die drei Sperrquellen einer Zeile, getrennt statt in einem `disabled`-Ausdruck. Rein und
 * exportiert. Vorrang: Modul vor Recht vor Schreibvorgang — die Modul-Eigenschaft gilt auch für
 * Verwaltende und ist die genauere Aussage; der Schreibvorgang ist vorübergehend.
 */
export function modulSperrGrund(zeile: {
  ausblendbar: boolean;
  darfVerwalten: boolean;
  laeuft: boolean;
}): ModulSperrGrund | null {
  if (!zeile.ausblendbar) return 'modul';
  if (!zeile.darfVerwalten) return 'rechte';
  if (zeile.laeuft) return 'laeuft';
  return null;
}

/**
 * Sperrgrund der Modul-Eigenschaft (Selbst-Aussperr-Schutz: Einsatzdaten und Einstellungen lassen
 * sich weder ausblenden noch auf eine Rolle beschränken). In den Tests wörtlich gepinnt.
 */
const MODUL_GRUND = 'immer sichtbar, nicht ausblendbar';

/**
 * Rückfall ohne Wortlaut vom Aufrufer — ein Wort, das in jedem Fall stimmt: auf Einsatz-Ebene
 * sperrt auch ein abgeschlossener Einsatz, „nur Verwaltung" widerspräche dort dem Seitenkopf.
 */
const RECHTE_GRUND_RUECKFALL = 'nur lesen';

interface SichtbarSpalte {
  /** Spaltenüberschrift, z. B. „Sichtbar". */
  titel: string;
  sichtbarVon: (modulKey: string) => boolean;
  aufSichtbar: (modulKey: string, sichtbar: boolean) => void;
}

interface ModulEinstellungsListeProps {
  /** Überschrift der Rollen-Spalte („Benötigte Rolle" bzw. „… (Vorgabe)"). */
  rollenSpalte: string;
  /** Aktuelle Rolle des Moduls; '' = frei. */
  rolleVon: (modulKey: string) => string;
  aufRolle: (modulKey: string, rolle: string) => void;
  /** Fehlt sie, hat die Liste zwei Spalten und keinen Schalter (Org-Ebene). */
  sichtbarSpalte?: SichtbarSpalte;
  /** Darf der Benutzer hier überhaupt etwas ändern? */
  darfVerwalten: boolean;
  /**
   * Warum `darfVerwalten` fehlt, in wenigen Wörtern (`components/nurAnsicht.ts`) — vom Aufrufer,
   * weil nur er die Ursache kennt (Rolle oder abgeschlossener Einsatz). Fehlt es, steht „nur
   * lesen".
   */
  rechteGrund?: string;
  /** Modul-Key der gerade mutierenden Zeile; nur diese ist gesperrt. */
  laeuftKey?: string | null;
  /** Modul-Key der zuletzt fehlgeschlagenen Zeile; nur diese wird markiert. */
  fehlerKey?: string | null;
  /** Gedämpfter Zusatz unter dem Select, z. B. die geerbte Vorgabe der Organisation. */
  hinweisVon?: (modulKey: string) => ReactNode;
  /**
   * Zusatz in der Modulspalte unter dem Namen (LLH-1179): Herkunft der Sichtbarkeit und „Vorgabe
   * übernehmen“. Steht neben der Beschriftung, nicht darin — ein Knopf im `<label>` legte sonst den
   * Schalter mit um.
   */
  zusatzVon?: (modulKey: string) => ReactNode;
}

/**
 * Modul-Zeilenliste der Einstellungsseiten, für Einsatz-Ebene (drei Spalten mit Sichtbar-Schalter)
 * und Org-Ebene (zwei Spalten).
 *
 * Callbacks statt einer Mutation als Prop: die Payloads unterscheiden sich fachlich, und der
 * Aufrufer kennt seinen Endpunkt. `istModulAusblendbar` wird hier ausgewertet: das ist eine
 * Eigenschaft des Moduls, keine Berechtigungsfrage, und gilt auch für Verwaltende.
 *
 * Raster aus `modulRasterSpalten` (fließende Modul-Spalte, feste Rollen-Spur); der Rollen-Select
 * nimmt die volle Spurbreite. Unter `md` gestapelt, und die Spaltenköpfe fallen dann ganz weg.
 * Die Köpfe stehen einmal über allen Blöcken, weil das Raster über alle Gruppen dasselbe ist.
 *
 * `laeuftKey` sperrt nur die schreibende Zeile. Der fehlgeschlagene Wert springt von selbst zurück
 * (kein optimistisches Update); `fehlerKey` markiert die Zeile am linken Rand.
 *
 * Gruppierung und Reihenfolge aus `kategorien` (`einsatz/modulRegistry.ts`), dieselbe Quelle wie
 * die Icon-Rail. Das Filterfeld trägt ein echtes `<label htmlFor>`; eine Kategorie ohne Treffer
 * fällt ganz weg, und trifft der Filter nirgends, sagt die Liste das.
 *
 * Sperrgründe je Zeile (`modulSperrGrund`): Modul-Eigenschaft und fehlendes Recht tragen ein
 * gedämpftes Kurzwort, ohne Erklär-Tooltip (LFH-1078; Tablet: kein Hover). Das Kurzwort
 * steht auch dann, wenn der `RechteHinweis` dasselbe sagt — ein grauer Schalter ohne Wort ist eine
 * Ein-Kanal-Aussage. Der Schreibvorgang zeigt sich nur als `loading` am Steuerelement; das
 * `aria-label` des Schalters schlägt das Lade-Icon.
 */
export default function ModulEinstellungsListe({
  rollenSpalte,
  rolleVon,
  aufRolle,
  sichtbarSpalte,
  darfVerwalten,
  rechteGrund = RECHTE_GRUND_RUECKFALL,
  laeuftKey,
  fehlerKey,
  hinweisVon,
  zusatzVon,
}: ModulEinstellungsListeProps) {
  const { token } = theme.useToken();
  const { istSchmal } = useViewport();
  const [filter, setFilter] = useState('');
  // `useId`: zwei Instanzen auf einer Seite trügen sonst dieselbe `id`.
  const filterId = useId();

  const suchtext = filter.trim().toLowerCase();
  const gruppen = kategorien
    .map((kategorie) => ({
      kategorie,
      module: moduleNachKategorie(kategorie.key).filter(
        (m) => !suchtext || m.label.toLowerCase().includes(suchtext),
      ),
    }))
    .filter((g) => g.module.length > 0);

  // `minmax(0, 1fr)` statt `1fr`, damit ein langes Label die Nachbarspalten nicht aus dem Container
  // schiebt.
  const raster: CSSProperties = istSchmal
    ? { display: 'grid', gridTemplateColumns: '1fr', gap: token.marginXXS }
    : {
        display: 'grid',
        gridTemplateColumns: modulRasterSpalten({
          mitSichtbar: Boolean(sichtbarSpalte),
          fontSize: token.fontSize,
        }),
        alignItems: 'center',
        gap: token.margin,
      };

  function zeile(m: ModulEintrag) {
    const ausblendbar = istModulAusblendbar(m.key);
    const laeuft = laeuftKey === m.key;
    const sperrGrund = modulSperrGrund({ ausblendbar, darfVerwalten, laeuft });
    const gesperrt = sperrGrund !== null;
    // Nur die zwei dauerhaften Gründe tragen einen Text; der Schreibvorgang zeigt sich als
    // `loading`.
    const sperrWort =
      sperrGrund === 'modul' ? MODUL_GRUND : sperrGrund === 'rechte' ? rechteGrund : null;
    const hinweis = hinweisVon?.(m.key);
    const zusatz = zusatzVon?.(m.key);
    const hatFehler = fehlerKey === m.key;
    const feldId = `modul-sichtbar-${m.key}`;
    // Ein `<label htmlFor>` nur an der bedienbaren Zeile (Klick auf `disabled` leitet der Browser
    // nicht weiter). Das `aria-label` am Switch schlägt das Label, die Namen ändern sich nicht.
    const bedienbar = Boolean(sichtbarSpalte) && !gesperrt;
    const beschriftungStil: CSSProperties = {
      ...modulZeilenStil(token),
      minWidth: 0,
      gap: token.marginXS,
      flexWrap: 'wrap',
    };
    // Der Modulname steht in einem eigenen Element: sonst fände eine Abfrage auf den Namen die
    // Zeile nicht mehr (`textContent` der Hülle wäre „Einsatzdatenimmer sichtbar …").
    const beschriftung = (
      <>
        <span>{m.label}</span>
        {hatFehler && <KantenWort>nicht gespeichert</KantenWort>}
        {sperrWort && (
          <Textstufe stufe="textKlein" ton="gedaempft">
            {sperrWort}
          </Textstufe>
        )}
      </>
    );
    const beschriftungsZelle = bedienbar ? (
      <label htmlFor={feldId} style={{ ...beschriftungStil, cursor: 'pointer' }}>
        {beschriftung}
      </label>
    ) : (
      <span style={beschriftungStil}>{beschriftung}</span>
    );
    return (
      <div
        key={m.key}
        data-modul-zeile={m.key}
        data-fehler={hatFehler ? 'true' : undefined}
        style={{
          ...raster,
          borderInlineStart: hatFehler ? randkante(token.colorError) : undefined,
        }}
      >
        {zusatz ? (
          <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
            {beschriftungsZelle}
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: token.marginXS,
                paddingInline: token.padding,
                paddingBlockEnd: token.paddingXS,
              }}
            >
              {zusatz}
            </div>
          </div>
        ) : (
          beschriftungsZelle
        )}
        {sichtbarSpalte && (
          <div style={{ textAlign: istSchmal ? 'start' : 'center' }}>
            <Switch
              id={feldId}
              aria-label={`Sichtbar: ${m.label}`}
              checked={ausblendbar ? sichtbarSpalte.sichtbarVon(m.key) : true}
              disabled={gesperrt}
              loading={laeuft}
              onChange={(checked) => sichtbarSpalte.aufSichtbar(m.key, checked)}
            />
          </div>
        )}
        <Stapel abstand="xxs">
          <Select
            aria-label={`Benötigte Rolle: ${m.label}`}
            value={rolleVon(m.key)}
            disabled={gesperrt}
            loading={laeuft}
            options={ROLLEN_OPTIONEN}
            optionRender={rollenOptionRender}
            {...ROLLEN_LISTE_SCHMAL}
            onChange={(val) => aufRolle(m.key, val)}
          />
          {hinweis && (
            <Textstufe stufe="textKlein" ton="gedaempft">
              {hinweis}
            </Textstufe>
          )}
        </Stapel>
      </div>
    );
  }

  return (
    <Stapel abstand="md">
      <div style={{ width: '100%', maxWidth: 'var(--lfh-feld-mittel)' }}>
        <label htmlFor={filterId} style={{ display: 'block', marginBottom: token.marginXXS }}>
          Modul filtern
        </label>
        <Input
          id={filterId}
          allowClear
          placeholder="Modulname"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </div>
      {gruppen.length === 0 ? (
        <Typography.Text type="secondary">Kein Modul passt zum Filter.</Typography.Text>
      ) : (
        <>
          {!istSchmal && (
            <div style={{ ...raster, opacity: 0.6 }}>
              <Textstufe stufe="textKlein">Modul</Textstufe>
              {sichtbarSpalte && (
                <span style={{ textAlign: 'center' }}>
                  <Textstufe stufe="textKlein">{sichtbarSpalte.titel}</Textstufe>
                </span>
              )}
              <Textstufe stufe="textKlein">{rollenSpalte}</Textstufe>
            </div>
          )}
          {gruppen.map((g) => (
            <div key={g.kategorie.key}>
              <SektionHeader titel={g.kategorie.label} ueberschrift="h3" />
              <Stapel abstand="xxs">{g.module.map(zeile)}</Stapel>
            </div>
          ))}
        </>
      )}
    </Stapel>
  );
}
