import KuerzelErklaerung from '../../anzeige/KuerzelErklaerung';
import { Button, Popconfirm, Space } from 'antd';
import { istPfadGesperrt, istSprungGesperrt } from '../../einsatz/modulRegistry';
import { useModulFreigaben } from '../../einsatz/useSprungSperre';
import { useId, useMemo, useState } from 'react';
import { renderSvg } from '@einsatzzeichen/core';
import { Select } from '../../components/Select';
import FeldLabel from '../../components/FeldLabel';
import GeoKennzahlen from '../../components/GeoKennzahlen';
import { Link } from 'react-router';
import { GesperrterSprung } from '../../components/Sprung';
import { etbPfad } from '../../routing/deeplinks';
import type { KarteMarker, MarkerTyp } from './marker';
import { markerToUrl } from './markerToUrl';
import { KACHEL_SVG_OPTIONEN, markerZeichen } from './markerIcons';
import { zeichenTheme } from '../../zeichen/zeichenTheme';
import { geoKennzahlen } from './geo';
import KartenDetailCard from './KartenDetailCard';
import KoordinatenAnzeige from '../../anzeige/KoordinatenAnzeige';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import {
  Augenbraue,
  FELD_KLASSE,
  Feldetikett,
  Stapel,
  Status,
  Textstufe,
  monoStil,
  schriftStil,
  tonVonRolle,
  useRollen,
} from '../../components/instrument';
import {
  LEERE_ROHDATEN,
  auswahlRaster,
  auswahlUnterzeile,
  letzteMeldungBlock,
  type AuswahlRoh,
  type RasterFeld,
} from './leistenDaten';
import { FACHAUFGABE_OPTIONS, ORGANISATION_OPTIONS } from './taktischesZeichen';
import LageAngabenBearbeiten from '../../meldungen/LageAngabenBearbeiten';

interface InspectorProps {
  einsatzId: number;
  marker: KarteMarker;
  darfSchreiben: boolean;
  /**
   * Darf der Benutzer im Modul Meldungen schreiben? Die Lage-Angaben einer Lagemeldung ändern die
   * Meldung, nicht die Karte (LLH-2282).
   */
  darfMeldungSchreiben?: boolean;
  onSchliessen: () => void;
  onVerortungLoeschen: (marker: KarteMarker) => void;
  onSymbolAendern?: (
    marker: KarteMarker,
    patch: { tz_fachaufgabe?: string | null; tz_organisation?: string | null },
  ) => void;
  /** Rohlisten für das Datenraster (Stärke, Abschnitt, Status …); ohne Angabe nur Ort. */
  roh?: AuswahlRoh;
  /**
   * „Abschnitt fokussieren“ (LLH-1057): nur an einem Abschnitt. Ohne Handler fehlt der Knopf, etwa
   * wenn genau dieser Abschnitt schon im Fokus steht — dann trägt das Fuß-Band „Fokus aufheben“.
   * Darstellung, kein Schreiben: auch ohne Schreibrecht und im Historien-Modus.
   */
  onAbschnittFokussieren?: () => void;
  /**
   * Objekt ohne Ort (LLH-1033): ein Abschnitt ohne Fläche, gewählt über die Objektliste. Ohne
   * Koordinate und ohne „Verortung löschen“ — es gibt keine; Fokus und Sprünge bleiben.
   */
  ohneOrt?: boolean;
}

const TAKTISCHE_TYPEN: MarkerTyp[] = ['einheit', 'fahrzeug', 'fuehrung', 'abschnitt'];

/**
 * Marker-Typ → Backend-Tag für den exclude-Parameter der Ort-Vorschau. `fuehrung` → `personal`
 * (Führungskraft liegt in der personal-Tabelle); `abschnitt` hat kein eindeutiges Tag → undefined.
 */
function inspectorExclude(m: KarteMarker, einsatzId: number): string | undefined {
  switch (m.typ) {
    case 'einsatzort':
      return `einsatzort:${einsatzId}`;
    // Die Ort-Vorschau kennt die Führungsstelle nicht als Peilungsquelle.
    case 'fuehrungsstelle':
      return undefined;
    case 'uhs':
      return `uhs:${m.id}`;
    case 'schaden':
      return `schaden:${m.id}`;
    case 'einheit':
      return `einheit:${m.id}`;
    case 'fahrzeug':
      return `fahrzeug:${m.id}`;
    case 'fuehrung':
      return `personal:${m.id}`;
    case 'lagemeldung':
      return `lagemeldung:${m.id}`;
    // Freie Zeichen haben kein Fachobjekt-Backend-Tag → keine Ort-Vorschau-Exklusion.
    case 'freies_zeichen':
      return undefined;
    case 'abschnitt':
      return undefined;
    // Betroffene stehen in keiner Peilungsquelle der Ort-Vorschau (sie prüft nur den
    // Einsatz-Lesezugriff und darf keine Personen kennen).
    case 'person':
      return undefined;
    // Betreuungsstellen ebenso: die Peilung kennt nur, was jeder Einsatz-Leser sehen darf.
    case 'betreuungsstelle':
      return undefined;
    // Bereitstellungsräume ebenso (LLH-1107).
    case 'bereitstellungsraum':
      return undefined;
    // Tiere ebenso (LLH-1123).
    case 'tier':
      return undefined;
    // Sammelstellen ebenso (LLH-1393): sie hängen am Modul Evakuierung.
    case 'sammelstelle':
      return undefined;
  }
}

/**
 * Das Zeichen eines Markers als Bild-URL für die Symbol-Kachel — aus derselben Quelle wie die
 * Karten-Icons (`markerZeichen`, LFH-835). Freie Zeichen zeigt dieser Inspector nicht, sie haben den
 * `FreiesZeichenInspector` (LFH-836). `null`, wenn es sich nicht bauen lässt; dann trägt die Kachel
 * das Kürzel. Auf dunklem Paneel mit dem Render-Theme `dark` wie die Lagekarte (LLH-1141,
 * `zeichen/zeichenTheme.ts`): das Zeichen selbst ist hell hinterlegt, keine Platte dahinter.
 */
function markerBildUrl(mk: KarteMarker, dunkel: boolean): string | null {
  if (mk.typ === 'freies_zeichen') return null;
  const zeichen = markerZeichen(mk);
  if (!zeichen) return null;
  const theme = zeichenTheme(dunkel);
  const svg = renderSvg(
    zeichen.drawing,
    theme ? { ...KACHEL_SVG_OPTIONEN, theme } : KACHEL_SVG_OPTIONEN,
  );
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Ein Feld des Datenrasters: Feldetikett über dem Wert; mit Statusrolle als getönter Chip. */
function RasterZelle({ feld }: { feld: RasterFeld }) {
  const { rollen } = useRollen();
  const ton = feld.rolle ? tonVonRolle(feld.rolle) : null;
  return (
    <Stapel abstand="xs">
      <Feldetikett als="dt">
        {feld.label}
        {feld.labelKuerzel && (
          <>
            {' '}
            <KuerzelErklaerung kuerzel={feld.labelKuerzel} />
          </>
        )}
      </Feldetikett>
      <dd style={{ margin: 0, minWidth: 0, overflowWrap: 'anywhere' }}>
        {ton ? (
          <Status groesse="klein" ton={ton} wort={feld.wert} />
        ) : feld.mono === false ? (
          <Textstufe>{feld.wert}</Textstufe>
        ) : (
          <span style={{ ...monoStil(15), color: rollen.text }}>{feld.wert}</span>
        )}
      </dd>
    </Stapel>
  );
}

/**
 * Marker-Inspector im Paneel „Ausgewählt": Symbol-Kachel, Name, Mono-Unterzeile, Datenraster (nur
 * Felder mit Datenquelle, siehe `auswahlRaster`), bei einer Einheit die letzte Meldung, Ort und
 * Aktionen.
 */
export default function Inspector({
  einsatzId,
  marker,
  darfSchreiben,
  darfMeldungSchreiben = false,
  onSchliessen,
  onVerortungLoeschen,
  onSymbolAendern,
  roh = LEERE_ROHDATEN,
  onAbschnittFokussieren,
  ohneOrt = false,
}: InspectorProps) {
  const { token, rollen, dunkel } = useRollen();
  const { zeitKurz } = useAnzeigeKonventionen();
  // Eigene ids: der Inspector kann neben Feldern derselben Beschriftung stehen.
  const fachaufgabeId = useId();
  const organisationId = useId();
  const modulLink = markerToUrl(marker, einsatzId);
  // Sprünge nur in freie Module (LFH-888, design.md D4): das Ziel entsteht aus dem Marker, also
  // über den Pfad geprüft; gesperrt steht der Knopf mit Grund da.
  const freigaben = useModulFreigaben(einsatzId);
  const fachmodulGesperrt = istPfadGesperrt(modulLink, freigaben);
  const etbGesperrt = istSprungGesperrt('etb', freigaben);
  const fachmodulText = marker.typ === 'lagemeldung' ? 'Zur Quell-Meldung' : 'Im Fachmodul öffnen';
  // Geometrie-Kennzahlen (z. B. Abschnittsfläche), rein clientseitig.
  const kennzahlen = marker.geometrie ? geoKennzahlen(marker.geometrie) : null;
  const bild = useMemo(() => markerBildUrl(marker, dunkel), [marker, dunkel]);
  const raster = auswahlRaster(marker, roh, zeitKurz);
  const letzte = letzteMeldungBlock(marker, roh, zeitKurz);

  const symbolAuswahl = darfSchreiben && onSymbolAendern && TAKTISCHE_TYPEN.includes(marker.typ);
  // Lage-Text und Verortung einer Lagemeldung (LLH-1066): schreibt in die Meldung, also mit deren
  // Freigabe und dem Schreibrecht dort (LLH-2282); im Historien-Modus ist `darfSchreiben` aus. Der Schlüssel des Markers hält den
  // offenen Zustand an genau dieser Lagemeldung.
  const lageBearbeitbar =
    darfSchreiben &&
    darfMeldungSchreiben &&
    marker.typ === 'lagemeldung' &&
    marker.lageMeldung != null &&
    !istSprungGesperrt('meldungen', freigaben);
  const [lageOffenFuer, setLageOffenFuer] = useState<string | null>(null);
  const lageOffen = lageBearbeitbar && lageOffenFuer === marker.schluessel;

  return (
    <KartenDetailCard
      titel={marker.label}
      akzentFarbe={marker.farbe}
      onSchliessen={onSchliessen}
      unterzeile={auswahlUnterzeile(marker, roh)}
      kachel={
        bild ? (
          <img
            src={bild}
            alt=""
            style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
          />
        ) : undefined
      }
    >
      {raster.length > 0 && (
        <dl
          data-lfh="auswahl-raster"
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
            gap: token.marginSM,
            margin: 0,
          }}
        >
          {raster.map((f) => (
            <RasterZelle key={f.label} feld={f} />
          ))}
        </dl>
      )}
      {/* Eigener Block neben dem Raster: ein Meldungstext ist kein Feld, und im zweispaltigen
          `dl` bräche er auf halbe Breite. */}
      {letzte && (
        <section data-lfh="auswahl-letzte-meldung" aria-label="Letzte Meldung">
          <Stapel abstand="xs">
            <Augenbraue>Letzte Meldung</Augenbraue>
            <Textstufe stufe="textKlein" ton="text2" umbruch="ueberall">
              {letzte.text}
            </Textstufe>
            <span style={{ ...schriftStil('meta'), color: rollen.schwach }}>{letzte.meta}</span>
          </Stapel>
        </section>
      )}
      {marker.typ === 'lagemeldung' && marker.lageMeldung && !lageOffen && (
        <Textstufe als="p" stufe="textKlein" ton="text2">
          {marker.lageMeldung.inhalt}
        </Textstufe>
      )}
      {lageOffen && marker.lageMeldung && (
        <LageAngabenBearbeiten
          einsatzId={einsatzId}
          lage={{
            meldung_id: marker.lageMeldung.meldungId,
            meldung_lfd_nr: marker.lageMeldung.meldungLfdNr,
            text: marker.lageMeldung.inhalt,
            lat: marker.lat,
            lon: marker.lon,
          }}
          onFertig={() => setLageOffenFuer(null)}
        />
      )}
      {!ohneOrt && (
        <Stapel abstand="xs">
          <Feldetikett>Koordinate</Feldetikett>
          {/* Drei Zeilen statt der vollen Adresse, die die 300-px-Leiste sonst füllte. Nicht zwei:
            der Tooltip mit dem vollen Wortlaut hängt an Hover/Fokus, und auf Touch muss das
            Sichtbare tragen. Die Koordinate darüber bleibt ungekürzt. */}
          <KoordinatenAnzeige
            lat={marker.lat}
            lon={marker.lon}
            einsatzId={einsatzId}
            exclude={inspectorExclude(marker, einsatzId)}
            maxOrtZeilen={3}
          />
        </Stapel>
      )}
      {/* `GeoKennzahlen` rendert ohne Kennzahlen nichts — also kein Wrapper mit Abstand. */}
      {kennzahlen && <GeoKennzahlen kennzahlen={kennzahlen} />}
      {symbolAuswahl && (
        // `FELD_KLASSE` streckt beide Auswahlen auf die volle Breite der Leiste.
        <Stapel abstand="xs" className={FELD_KLASSE}>
          {/* Das FeldLabel trägt den Namen; ein zusätzliches `aria-label` gewönne und koppelte
              den sichtbaren Text vom Accessible Name ab. */}
          <FeldLabel text="Fachaufgabe" htmlFor={fachaufgabeId}>
            <Select
              id={fachaufgabeId}
              allowClear
              value={marker.tz?.fachaufgabe ?? undefined}
              options={FACHAUFGABE_OPTIONS}
              onChange={(v) => onSymbolAendern!(marker, { tz_fachaufgabe: v ?? null })}
            />
          </FeldLabel>
          <FeldLabel text="Organisation (Override)" htmlFor={organisationId}>
            <Select
              id={organisationId}
              allowClear
              value={marker.tz?.organisation ?? undefined}
              options={ORGANISATION_OPTIONS}
              onChange={(v) => onSymbolAendern!(marker, { tz_organisation: v ?? null })}
            />
          </FeldLabel>
        </Stapel>
      )}
      {/* Senkrecht: die zwei volltextigen Knöpfe passen in der 300-px-Leiste in keiner
          Dichtestufe nebeneinander (wie `ZonenInspector`, `FreiesZeichenInspector`). Kein
          Dreipunkt-Menü: es bleiben höchstens zwei Handlungen. Die Sprünge „Im Fachmodul öffnen"
          und „ETB" zählen als eine Zeile Navigation, nicht als Aktionen. `size="middle"`: Rot
          steht nicht bündig unter Blau. */}
      <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
        {/* Fokus (LLH-1057): eine Handlung an der Karte, keine Änderung am Abschnitt. */}
        {marker.typ === 'abschnitt' && onAbschnittFokussieren && (
          <Button block onClick={onAbschnittFokussieren}>
            Abschnitt fokussieren
          </Button>
        )}
        {/* Umbrechende Zeile: in der Handschuh-Stufe bricht „ETB ›" unter den Fachmodul-Knopf,
            statt abgeschnitten zu werden. */}
        <div
          data-lfh="inspector-sprung"
          style={{ display: 'flex', flexWrap: 'wrap', gap: token.marginXS }}
        >
          {/* `display: block` am inline-Anker, sonst bliebe die Zeile auf Textbreite. Das ›
              steht `aria-hidden`. */}
          {/* Gesperrt nennt der Sprung seinen Grund im sichtbaren Text (`GesperrterSprung`); das
              Raster lässt ihn die Breite füllen wie den freien Knopf. */}
          {fachmodulGesperrt ? (
            <div style={{ display: 'grid', flex: '1 1 auto' }}>
              <GesperrterSprung>{fachmodulText}</GesperrterSprung>
            </div>
          ) : (
            <Link to={modulLink} style={{ display: 'block', flex: '1 1 auto' }}>
              <Button type="primary" block>
                {fachmodulText}
                <span aria-hidden="true" className="lfh-sprung-zeichen">
                  ›
                </span>
              </Button>
            </Link>
          )}
          {marker.typ === 'einheit' && etbGesperrt && (
            <div style={{ display: 'grid', flex: '1 1 auto' }}>
              <GesperrterSprung>ETB</GesperrterSprung>
            </div>
          )}
          {marker.typ === 'einheit' && !etbGesperrt && (
            // Der zugängliche Name trägt die Einheit: „ETB" allein sagte nicht, wessen.
            <Link
              to={etbPfad(einsatzId, { einheit_id: marker.id })}
              aria-label={`Einsatztagebuch zu ${marker.label}`}
              style={{ display: 'block', flex: '1 1 auto' }}
            >
              <Button block>
                ETB
                <span aria-hidden="true" className="lfh-sprung-zeichen">
                  ›
                </span>
              </Button>
            </Link>
          )}
        </div>
        {lageBearbeitbar && !lageOffen && (
          <Button block onClick={() => setLageOffenFuer(marker.schluessel)}>
            Lage-Angaben bearbeiten
          </Button>
        )}
        {/* Eine Lagemeldung verliert ihren Ort über „Lage-Angaben bearbeiten“ (LLH-1066), nicht
            über „Verortung löschen“. Die Führungsstelle wird in den Einsatzdaten gepflegt
            (LFH-1181). */}
        {darfSchreiben &&
          !ohneOrt &&
          marker.typ !== 'einsatzort' &&
          marker.typ !== 'fuehrungsstelle' &&
          marker.typ !== 'lagemeldung' &&
          (marker.typ === 'abschnitt' ? (
            // Ein Abschnitt steht nur mit Fläche auf der Karte, sein Löschen schickt
            // `flaeche_geojson: null` — unumkehrbar, also Rückfrage. Käme je ein Abschnitt als
            // Punkt dazu, gehörte diese Bedingung an die Geometrie.
            <Popconfirm
              title={`Fläche von „${marker.label}“ löschen?`}
              description="Die Fläche geht verloren."
              okText="Löschen"
              okButtonProps={{ danger: true }}
              cancelText="Abbrechen"
              onConfirm={() => onVerortungLoeschen(marker)}
            >
              <Button danger block>
                Verortung löschen
              </Button>
            </Popconfirm>
          ) : (
            // Ein Punkt lässt sich über „Auf Karte verorten" neu setzen: umkehrbar, keine
            // Rückfrage.
            <Button danger block onClick={() => onVerortungLoeschen(marker)}>
              Verortung löschen
            </Button>
          ))}
      </Space>
    </KartenDetailCard>
  );
}
