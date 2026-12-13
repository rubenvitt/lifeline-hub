import { useEffect, useId, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { App } from 'antd';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { listPlanSymbole, listPlanZonen } from '../api/planungen';
import { globalKeys } from '../api/queryKeys';
import type { LageZone } from '../api/types';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { rollenwerte, useRollen } from '../components/instrument';
import { zeigeRueckgaengig } from '../kommunikation/rueckgaengig';
import BearbeitenSteuerung from '../pages/lagekarte/BearbeitenSteuerung';
import FreiesZeichenInspector from '../pages/lagekarte/FreiesZeichenInspector';
import { kreisAusZone, parseGeometry, stuetzpunkte } from '../pages/lagekarte/geo';
import type { KartenHandle, KartenflaecheProps } from '../pages/lagekarte/Kartenflaeche';
import type { KartenKontextAnker, KartenKontextPunkt } from '../pages/lagekarte/Kartenflaeche';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import { useViewport } from '../components/useViewport';
import EigenesZeichenDialog from '../pages/lagekarte/EigenesZeichenDialog';
import SchnellwahlAnker, { OrtsRing } from '../pages/lagekarte/SchnellwahlAnker';
import {
  zonenPlakette,
  type ZoneFeature,
  type ZonenPlakette,
} from '../pages/lagekarte/kartenLayer';
import { ZEICHENWERKZEUGE_KNOPF, ZEICHEN_KNOPF } from '../pages/lagekarte/KartenUeberlagerung';
import {
  kontextEintraege,
  kontextMenueItems,
  kopiereKoordinate,
} from '../pages/lagekarte/kontextmenue';
import KreisSteuerung from '../pages/lagekarte/KreisSteuerung';
import { buildFreieZeichenMarker, type KarteMarker } from '../pages/lagekarte/marker';
import type { MessForm } from '../pages/lagekarte/messung';
import PlatzierSteuerung, { type PlatzierModus } from '../pages/lagekarte/PlatzierSteuerung';
import Schnellwahl from '../pages/lagekarte/Schnellwahl';
import { stempelName } from '../pages/lagekarte/stempelName';
import { stempelZeiger } from '../pages/lagekarte/stempelZeiger';
import { useKartenFehler } from '../pages/lagekarte/useKartenFehler';
import { useKartenInteraktion } from '../pages/lagekarte/useKartenInteraktion';
import Werkzeugmenue from '../pages/lagekarte/Werkzeugmenue';
import { heftAn } from '../pages/lagekarte/angeheftet';
import { LEERER_ZEICHENSTAND, type ZeichenStand } from '../pages/lagekarte/zeichnen';
import { escGehoertOverlay, escStufe, QUITTUNG_VERWORFEN } from '../pages/lagekarte/zeichnenEsc';
import ZeichnenSteuerung from '../pages/lagekarte/ZeichnenSteuerung';
import ZonenInspector from '../pages/lagekarte/ZonenInspector';
import {
  PLANUNG_ZONEN_TYPEN,
  planSymbolAlsFreiesZeichen,
  planungAblage,
  planZoneAlsLageZone,
} from '../pages/lagekarte/zeichnungsAblage';
import { istGeaendert, kannEntfernen, punktZahl } from '../pages/lagekarte/zonenBearbeitung';
import {
  kreisBeschriftung,
  zonenBeschriftung,
  zoneStil,
  zoneTypLabel,
} from '../pages/lagekarte/zonenStil';
import { KartenFehlerHinweis } from '../pages/lagekarte/KartenFehlerHinweis';
import type { KartenTheme } from '../pages/lagekarte/basemapStil';

/** Die Planung, an deren Karte gezeichnet wird (LLH-2582). */
export interface PlanungKarte {
  id: number;
  bezeichnung: string;
  /** Nach der Übernahme in einen Einsatz nur noch lesen (LLH-1587). */
  schreibbar: boolean;
}

/** Was die Karte der Planung zur Karte ohne Einsatz beiträgt; `KartePage` setzt es ein. */
export interface KartenZeichnen {
  /** Props der Kartenfläche: Zonen, Zeichen, Zeichnen, Kreis, Bearbeiten, Messen, Kontextmenü. */
  flaeche: Partial<KartenflaecheProps>;
  /** Knöpfe „Zeichen“ und „Zeichenwerkzeuge“ der Knopfspalte (nur mit Schreibrecht). */
  zeichen?: { offen: boolean; steuert: string; onUmschalten: (quelle: 'maus' | 'touch') => void };
  zeichenwerkzeuge?: { offen: boolean; steuert: string; onUmschalten: () => void };
  /** Bänder und Flächen im Kartenfuß. */
  fuss: ReactNode;
  /** Inspector der gewählten Zone oder des gewählten Zeichens. */
  inspector: ReactNode | null;
  /** Abgelehnte Handlungen über der Karte. */
  fehler: ReactNode;
  /** Über der Kartenfläche in der Kartenspalte: die Schnellwahl am Punkt samt Ring (LLH-2576). */
  ueberKarte: ReactNode;
  dialoge: ReactNode;
  messForm: MessForm | null;
  onMessenStart: (form: MessForm) => void;
  onMessenBeenden: () => void;
  /** Ein exklusiver Modus läuft (Zeichnen, Kreis, Bearbeiten, Stempel, Messen). */
  modusAktiv: boolean;
  /** Klasse und Zeiger der Kartenspalte beim Stempeln. */
  kartenKlasse?: string;
  stempelZeiger?: string | null;
}

/**
 * Zonen der Planung als Features der Zonenebene: Stil und Beschriftung wie auf der Lagekarte,
 * ohne Gefahrengebiet und Bezirk (beides gibt es an einer Planung nicht).
 */
export function planungZonenFeatures(
  zonen: readonly LageZone[],
  plakette?: ZonenPlakette,
): ZoneFeature[] {
  return zonen.flatMap((z) => {
    const g = parseGeometry(z.geometrie);
    if (!g) return [];
    const grund = zonenBeschriftung(z.label, null);
    const kreis = kreisAusZone(z);
    return [
      {
        id: z.id,
        geometrie: g,
        label: kreis ? kreisBeschriftung(grund, z.typ, kreis.radiusM) : grund,
        rohLabel: z.label,
        ...(kreis ? { kreis } : {}),
        typ: z.typ,
        stil: zoneStil(z.typ, z.farbe),
        ...(plakette ? { plakette } : {}),
      },
    ];
  });
}

/** Esc am Fenster, solange `aktiv`: nicht beim Schreiben, nicht bei offenem Overlay. */
function useEscTaste(aktiv: boolean, ausfuehren: () => void) {
  const ref = useRef(ausfuehren);
  ref.current = ausfuehren;
  useEffect(() => {
    if (!aktiv) return;
    const taste = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.repeat) return;
      const ziel = e.target instanceof Element ? e.target : null;
      if (ziel?.closest('input, textarea, [contenteditable="true"]')) return;
      if (escGehoertOverlay(e)) return;
      e.preventDefault();
      ref.current();
    };
    window.addEventListener('keydown', taste);
    return () => window.removeEventListener('keydown', taste);
  }, [aktiv]);
}

interface Props {
  planung: PlanungKarte;
  kartenRef: RefObject<KartenHandle | null>;
  kartenTheme: KartenTheme;
  /** Suchnadel der Ortssuche: eine Mitte für den Kreis auf Knopfdruck. */
  suchnadel: { lat: number; lon: number } | null;
  /** Meldet, ob ein exklusiver Modus läuft: die Leiste der Seite richtet sich danach. */
  onModus: (aktiv: boolean) => void;
  children: (zeichnen: KartenZeichnen) => ReactNode;
}

/**
 * Zeichnen an der Karte einer Planung (LLH-2582, ADR-0181): dieselben Werkzeuge, Modi und
 * Quittungen wie die Lagekarte (`useKartenInteraktion`), geschrieben über die Ablage der Planung.
 * Nur die Zonentypen der reinen Zeichnung und freie taktische Zeichen; Einsatzwege (Verorten,
 * Abschnitte, Bilder) gibt es hier nicht. Als Komponente mit Render-Funktion, damit `KartePage`
 * ohne Planung keinen dieser Hooks ruft.
 */
export default function PlanungZeichnen({
  planung,
  kartenRef,
  kartenTheme,
  suchnadel,
  onModus,
  children,
}: Props) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const { token } = useRollen();
  const { formatKoordinate } = useAnzeigeKonventionen();
  const darfSchreiben = planung.schreibbar;
  const ablage = useMemo(() => planungAblage(qc, planung.id), [qc, planung.id]);
  const kartenFehler = useKartenFehler(planung.id);

  const zonenQuery = useQuery({
    queryKey: globalKeys.planungZonen(planung.id),
    queryFn: () => listPlanZonen(planung.id),
  });
  const zeichenQuery = useQuery({
    queryKey: globalKeys.planungZeichen(planung.id),
    queryFn: () => listPlanSymbole(planung.id),
  });
  const zonen = useMemo(() => (zonenQuery.data ?? []).map(planZoneAlsLageZone), [zonenQuery.data]);
  const freieZeichen = useMemo(
    () => (zeichenQuery.data ?? []).map(planSymbolAlsFreiesZeichen),
    [zeichenQuery.data],
  );
  const marker = useMemo(() => buildFreieZeichenMarker(freieZeichen, token), [freieZeichen, token]);
  const waehlbarRef = useRef<readonly KarteMarker[]>(marker);
  waehlbarRef.current = marker;
  const plakette = useMemo(() => zonenPlakette(rollenwerte(token)), [token]);
  const zonenFeatures = useMemo(() => planungZonenFeatures(zonen, plakette), [zonen, plakette]);

  const [zeichenStand, setZeichenStand] = useState<ZeichenStand>(LEERER_ZEICHENSTAND);
  const werkzeugmenueId = useId();
  const [werkzeugmenueOffen, setWerkzeugmenueOffen] = useState(false);
  const schnellwahlId = useId();
  const [schnellwahl, setSchnellwahl] = useState<{ quelle: 'maus' | 'touch' } | null>(null);
  // Baukasten „Eigenes Zeichen“ (LLH-2578); `punkt`: aus der Schnellwahl am Punkt (LLH-2576).
  const [zeichenWahl, setZeichenWahl] = useState<{
    offen: boolean;
    quelle: 'maus' | 'touch';
    vorlage: string | null;
    punkt?: KartenKontextPunkt;
  }>({ offen: false, quelle: 'maus', vorlage: null });
  // Schnellwahl am Punkt (LLH-2576) wie auf der Lagekarte: langer Druck oder Rechtsklick.
  const { abBreite } = useViewport();
  const [ortWahl, setOrtWahl] = useState<{
    nr: number;
    punkt: KartenKontextPunkt;
    anker: KartenKontextAnker;
  } | null>(null);
  const ortNrRef = useRef(0);

  const k = useKartenInteraktion({
    ablage,
    darfSchreiben,
    waehlbarRef,
    beginneHandlung: kartenFehler.beginne,
    verwirfHandlung: kartenFehler.verwirf,
    erfolg: (text) => message.success(text),
    rueckgaengig: (text, aufRueckgaengig) =>
      zeigeRueckgaengig(message, text, aufRueckgaengig, 'planungskarte-stempel'),
    warnung: (text) => message.warning(text),
  });

  const modusAktiv = k.exklusiverModusAktiv;
  useEffect(() => onModus(modusAktiv), [onModus, modusAktiv]);

  const ausgewaehlteZone = zonen.find((z) => z.id === k.zoneAuswahl) ?? null;
  const ausgewaehltesZeichen =
    freieZeichen.find((z) => `freies_zeichen-${z.id}` === k.auswahl) ?? null;
  const bearbeiteteZone = zonen.find((z) => z.id === k.bearbeiteteZoneId) ?? null;
  const bearbeitungFarbe = bearbeiteteZone
    ? zoneStil(bearbeiteteZone.typ, bearbeiteteZone.farbe).lineColor
    : '#000';
  const zonenKarte = useMemo(
    () =>
      k.bearbeiteteZoneId == null
        ? zonenFeatures
        : zonenFeatures.filter((z) => z.id !== k.bearbeiteteZoneId),
    [zonenFeatures, k.bearbeiteteZoneId],
  );

  // Esc beim Zeichnen zweistufig wie auf der Lagekarte (LFH-712): erst die Figur, dann der Modus.
  const zeichenmodusAktiv = k.zoneEntwurf != null || k.zonenBearbeitung != null;
  useEscTaste(zeichenmodusAktiv, () => {
    const stufe = escStufe({
      phase: k.zoneBestaetigung != null ? 'bestaetigen' : 'zeichnen',
      speichernLaeuft: k.zoneSpeichern || !!k.zonenBearbeitung?.speichern,
      punkte: k.zonenBearbeitung
        ? Number(istGeaendert(k.zonenBearbeitung.stand))
        : k.kreisBearbeitung
          ? Number(k.kreisBearbeitungGeaendert)
          : k.kreisEntwurf
            ? k.kreisEntwurf.mitte
              ? 1
              : 0
            : zeichenStand.punkte,
      serieGespeichert: k.zonenBearbeitung ? 0 : k.zoneSerieAnzahl,
    });
    if (stufe === 'zurueckZumZeichnen') {
      k.onBestaetigungZurueck();
      message.info(QUITTUNG_VERWORFEN);
    } else if (stufe === 'verwerfen') {
      kartenRef.current?.zugBeenden();
      if (k.zonenBearbeitung) k.onBearbeitung({ art: 'verwerfen' });
      else if (k.kreisEntwurf) k.onKreisVerwerfen();
      else kartenRef.current?.zeichnungVerwerfen();
      message.info(QUITTUNG_VERWORFEN);
    } else if (stufe === 'fertig') {
      k.onZoneZeichnenFertig();
    } else if (stufe === 'abbrechen') {
      if (k.zonenBearbeitung) k.onBearbeitenAbbrechen();
      else k.onZeichnenAbbrechen();
    }
  });
  // Esc beendet den Stempel wie „Fertig“ (LLH-2575) und das Messen.
  useEscTaste(k.zeichenPlatzieren != null, k.onZeichenPlatzierenFertig);
  useEscTaste(k.messForm != null, k.onMessenBeenden);
  // Esc hebt eine offene Auswahl auf, solange kein Modus die Taste braucht.
  const auswahlOffen = ausgewaehlteZone != null || ausgewaehltesZeichen != null;
  useEscTaste(auswahlOffen && !k.exklusiverModusAktiv, () => {
    k.setZoneAuswahl(null);
    k.setAuswahl(null);
  });

  const ortsAktion = (key: string, p: KartenKontextPunkt) => {
    if (key === 'kopieren')
      void kopiereKoordinate(formatKoordinate(p.lat, p.lng), navigator.clipboard, message);
    else if (key === 'messen') k.onMessenAb(p);
    else if (key === 'kreis' && darfSchreiben) k.onKreisHier(p);
  };
  // Ein offener Fehler gehört zum vorigen Ort: Öffnen und Schließen räumen ihn (LFH-1077).
  const raeumeOrtFehler = () => {
    const sp = k.zeichenAnPunktSpeicherung;
    if (!sp.isPending && sp.error != null) sp.reset();
  };
  const schliesseOrtWahl = () => {
    if (ortWahl) raeumeOrtFehler();
    setOrtWahl(null);
  };
  if ((k.exklusiverModusAktiv || !darfSchreiben) && ortWahl) setOrtWahl(null);
  const kontextmenue: KartenflaecheProps['kontextmenue'] = k.exklusiverModusAktiv
    ? null
    : {
        inhalt: (p) => ({
          kopf: formatKoordinate(p.lat, p.lng),
          items: kontextMenueItems(kontextEintraege({ darfSchreiben })),
        }),
        onWaehlen: ortsAktion,
        ort: darfSchreiben
          ? {
              oeffnen: (punkt, anker) => {
                raeumeOrtFehler();
                ortNrRef.current += 1;
                setSchnellwahl(null);
                setWerkzeugmenueOffen(false);
                setOrtWahl({ nr: ortNrRef.current, punkt, anker });
              },
              schliessen: schliesseOrtWahl,
            }
          : undefined,
      };
  const ueberKarte =
    darfSchreiben && ortWahl ? (
      <>
        <OrtsRing anker={ortWahl.anker} />
        <SchnellwahlAnker
          key={`anker-${ortWahl.nr}`}
          anker={ortWahl.anker}
          art={abBreite('md') ? 'stelle' : 'bahn'}
        >
          <Schnellwahl
            id={schnellwahlId}
            quelle={ortWahl.punkt.quelle}
            lage="frei"
            onSchliessen={schliesseOrtWahl}
            fokusZiel={() =>
              document.querySelector<HTMLElement>('[data-lfh="kartenspalte"] .maplibregl-canvas')
            }
            onWahl={(spec, benennung) => {
              const nr = ortWahl.nr;
              k.legeZeichenAnPunkt(spec, ortWahl.punkt, {
                benennung,
                nachErfolg: () => setOrtWahl((offen) => (offen?.nr === nr ? null : offen)),
              });
            }}
            onEigenes={(quelle, vorlage) =>
              setZeichenWahl({ offen: true, quelle, vorlage, punkt: ortWahl.punkt })
            }
            ort={{
              koordinate: formatKoordinate(ortWahl.punkt.lat, ortWahl.punkt.lng),
              laeuft: k.zeichenAnPunktLaeuft,
              fehler:
                k.zeichenAnPunktSpeicherung.error != null ? (
                  <SpeicherFehler
                    fehler={k.zeichenAnPunktSpeicherung.error}
                    titel="Zeichen nicht angelegt"
                    fallback="Anlegen fehlgeschlagen"
                  />
                ) : undefined,
              aktionen: kontextEintraege({ darfSchreiben }),
              onAktion: (key) => ortsAktion(key, ortWahl.punkt),
            }}
          />
        </SchnellwahlAnker>
      </>
    ) : null;

  const entwurfTyp = k.zoneBestaetigung?.typ ?? k.zoneEntwurf?.typ;
  const entwurfModus = k.zoneBestaetigung?.modus ?? k.zoneEntwurf?.modus;
  const platzierModus: PlatzierModus | null = k.zeichenPlatzieren
    ? {
        art: 'zeichen',
        name: (k.zeichenBenennung ?? stempelName(k.zeichenPlatzieren.zeichen_spec)).name,
        anzahl: k.zeichenSerieAnzahl,
        onFertig: k.onZeichenPlatzierenFertig,
        escBeendet: true,
      }
    : null;

  const fuss = (
    <>
      {darfSchreiben && schnellwahl && (
        <Schnellwahl
          id={schnellwahlId}
          quelle={schnellwahl.quelle}
          onSchliessen={() => setSchnellwahl(null)}
          onWahl={k.onZeichenPlatzierenStart}
          onEigenes={(quelle, vorlage) => setZeichenWahl({ offen: true, quelle, vorlage })}
          knopf={() => document.querySelector<HTMLElement>(`[data-lfh="${ZEICHEN_KNOPF}"]`)}
        />
      )}
      {darfSchreiben && werkzeugmenueOffen && (
        <Werkzeugmenue
          id={werkzeugmenueId}
          typen={PLANUNG_ZONEN_TYPEN}
          onSchliessen={() => setWerkzeugmenueOffen(false)}
          onZone={k.onZoneZeichnenStart}
          knopf={() =>
            document.querySelector<HTMLElement>(`[data-lfh="${ZEICHENWERKZEUGE_KNOPF}"]`)
          }
        />
      )}
      <ZeichnenSteuerung
        aktiv={(k.zoneEntwurf != null && k.kreisEntwurf == null) || k.zoneBestaetigung != null}
        titel={`${entwurfTyp ? zoneTypLabel(entwurfTyp) : 'Zone'} · ${entwurfModus === 'linie' ? 'Linie' : 'Fläche'}`}
        phase={k.zoneBestaetigung != null ? 'bestaetigen' : 'zeichnen'}
        speichernLaeuft={k.zoneSpeichern}
        abschliessenMoeglich={zeichenStand.bereit}
        punkte={
          k.zoneBestaetigung != null
            ? stuetzpunkte(k.zoneBestaetigung.geometrie)
            : zeichenStand.punkte
        }
        figur={k.zoneEntwurf?.modus === 'linie' ? 'linie' : 'flaeche'}
        punktZurueckMoeglich={zeichenStand.kannZurueck}
        onPunktZurueck={() => kartenRef.current?.punktZurueck()}
        onAbschliessen={() => {
          if (!kartenRef.current?.zoneAbschliessen()) {
            message.warning(
              k.zoneEntwurf?.modus === 'linie'
                ? 'Mindestens 2 verschiedene Punkte für eine Linie'
                : 'Mindestens 3 verschiedene Punkte für eine Fläche',
            );
          }
        }}
        onAbbrechen={k.onZeichnenAbbrechen}
        onSpeichern={k.bestaetigungSpeichern}
        onVerwerfen={k.bestaetigungVerwerfen}
        serie={k.kreisBearbeitung ? undefined : k.zoneSerie}
        onSerieWechsel={k.kreisBearbeitung ? undefined : k.setZoneSerie}
        serieAnzahl={k.kreisBearbeitung ? undefined : k.zoneSerieAnzahl}
        onFertig={k.kreisBearbeitung ? undefined : k.onZoneZeichnenFertig}
      />
      <KreisSteuerung
        aktiv={k.kreisEntwurf != null && k.zoneEntwurf != null}
        typ={k.zoneEntwurf?.typ ?? 'absperrbereich'}
        typen={PLANUNG_ZONEN_TYPEN}
        onTyp={k.onKreisTyp}
        mitte={k.kreisEntwurf?.mitte ?? null}
        mitteText={
          k.kreisEntwurf?.mitte
            ? formatKoordinate(k.kreisEntwurf.mitte.lat, k.kreisEntwurf.mitte.lon)
            : null
        }
        suchnadel={suchnadel}
        onMitte={k.onKreisMitte}
        radiusM={k.kreisEntwurf?.radiusM ?? null}
        onRadius={k.onKreisRadius}
        speichernLaeuft={k.zoneSpeichern}
        onUebernehmen={k.kreisUebernehmen}
        onAbbrechen={k.onZeichnenAbbrechen}
        serie={k.kreisBearbeitung ? undefined : k.zoneSerie}
        onSerieWechsel={k.kreisBearbeitung ? undefined : k.setZoneSerie}
        serieAnzahl={k.kreisBearbeitung ? undefined : k.zoneSerieAnzahl}
        onFertig={k.kreisBearbeitung ? undefined : k.onZoneZeichnenFertig}
        bearbeiten={k.kreisBearbeitung ? { geaendert: k.kreisBearbeitungGeaendert } : undefined}
      />
      {k.zonenBearbeitung && (
        <BearbeitenSteuerung
          aktiv
          titel={`${bearbeiteteZone?.label ? `${zoneTypLabel(k.zonenBearbeitung.typ)} «${bearbeiteteZone.label}»` : zoneTypLabel(k.zonenBearbeitung.typ)} bearbeiten`}
          punkte={punktZahl(k.zonenBearbeitung.stand)}
          figur={k.zonenBearbeitung.stand.geometrie.type === 'LineString' ? 'linie' : 'flaeche'}
          kreis={k.zonenBearbeitung.kreis}
          geaendert={istGeaendert(k.zonenBearbeitung.stand)}
          kannEntfernen={kannEntfernen(k.zonenBearbeitung.stand)}
          kannZurueck={k.zonenBearbeitung.stand.verlauf.length > 0}
          speichernLaeuft={k.zonenBearbeitung.speichern}
          onEntfernen={() => k.onBearbeitung({ art: 'entfernen' })}
          onZurueck={() => k.onBearbeitung({ art: 'zurueck' })}
          onUebernehmen={k.bearbeitungUebernehmen}
          onAbbrechen={k.onBearbeitenAbbrechen}
        />
      )}
      <PlatzierSteuerung modus={platzierModus} />
    </>
  );

  const inspector = ausgewaehltesZeichen ? (
    <FreiesZeichenInspector
      key={ausgewaehltesZeichen.id}
      zeichen={ausgewaehltesZeichen}
      darfSchreiben={darfSchreiben}
      onSchliessen={() => k.setAuswahl(null)}
      onAendern={(spec) => k.zeichenAendern(ausgewaehltesZeichen.id, spec)}
      onLoeschen={() => k.zeichenLoeschen(ausgewaehltesZeichen.id)}
      ansichten={[]}
      onVerschieben={() => {}}
    />
  ) : ausgewaehlteZone ? (
    <ZonenInspector
      zone={ausgewaehlteZone}
      gebiete={[]}
      typen={PLANUNG_ZONEN_TYPEN}
      darfSchreiben={darfSchreiben}
      onSchliessen={() => k.setZoneAuswahl(null)}
      onAendern={(patch) => k.zoneAendern(ausgewaehlteZone.id, patch)}
      onMatrixOeffnen={() => {}}
      onLoeschen={() => k.zoneLoeschen(ausgewaehlteZone.id)}
      onPunkteBearbeiten={() => k.onPunkteBearbeiten(ausgewaehlteZone)}
      onMitteVerschieben={() => k.onMitteVerschieben(ausgewaehlteZone)}
      ansichten={[]}
    />
  ) : null;

  const dialoge = (
    <>
      {darfSchreiben && (
        <EigenesZeichenDialog
          offen={zeichenWahl.offen}
          vorlage={zeichenWahl.vorlage}
          zweck={zeichenWahl.punkt ? 'hier' : 'setzen'}
          quelle={zeichenWahl.quelle}
          anheftbar
          onFertig={(zeichenSpec, { anheften }) => {
            const punkt = zeichenWahl.punkt;
            setZeichenWahl((z) => ({ ...z, offen: false }));
            if (anheften) heftAn(zeichenSpec);
            if (punkt)
              k.legeZeichenAnPunkt({ zeichen_spec: zeichenSpec }, punkt, { fehlerAmRand: true });
            else k.onZeichenPlatzierenStart({ zeichen_spec: zeichenSpec });
          }}
          onAbbrechen={() => setZeichenWahl((z) => ({ ...z, offen: false }))}
        />
      )}
    </>
  );

  return children({
    flaeche: {
      markers: marker,
      onMarkerKlick: (schluessel) => {
        if (!k.exklusiverModusAktiv) k.onMarkerWaehlen(schluessel);
      },
      onKarteKlick: k.onKarteKlick,
      flyToZiel: k.flyToZiel,
      sichtZiel: k.sichtZiel,
      zonen: zonenKarte,
      zoneZeichnen: k.zoneEntwurf && k.zoneEntwurf.modus !== 'kreis' ? k.zoneEntwurf.modus : null,
      kreis:
        k.kreisEntwurf && k.zoneEntwurf
          ? {
              ...k.kreisEntwurf,
              farbe: zoneStil(k.zoneEntwurf.typ, k.zoneEntwurf.farbe).lineColor,
            }
          : null,
      onKreisRadius: (r) => k.onKreisRadius(r),
      onKreisMitte: (m) => k.onKreisMitte(m),
      bearbeitung: k.zonenBearbeitung
        ? {
            geometrie: k.zonenBearbeitung.stand.geometrie,
            gewaehlt: k.zonenBearbeitung.stand.gewaehlt,
            farbe: bearbeitungFarbe,
          }
        : null,
      onBearbeitung: k.onBearbeitung,
      zoneZeichnenNonce: k.zoneZeichnenNonce,
      onZoneKlick: k.onZoneKlick,
      flaechenwahl: !k.exklusiverModusAktiv,
      onZoneGezeichnet: k.onZoneGezeichnet,
      onZeichnenStandAenderung: setZeichenStand,
      messen: k.messForm,
      messStart: k.messStart,
      kontextmenue,
    },
    zeichen: darfSchreiben
      ? {
          offen: schnellwahl != null,
          steuert: schnellwahlId,
          onUmschalten: (quelle) => {
            setSchnellwahl((alt) => (alt ? null : { quelle }));
            setWerkzeugmenueOffen(false);
            setOrtWahl(null);
          },
        }
      : undefined,
    zeichenwerkzeuge: darfSchreiben
      ? {
          offen: werkzeugmenueOffen,
          steuert: werkzeugmenueId,
          onUmschalten: () => {
            setSchnellwahl(null);
            setOrtWahl(null);
            setWerkzeugmenueOffen((offen) => !offen);
          },
        }
      : undefined,
    fuss,
    inspector,
    fehler: (
      <KartenFehlerHinweis gruende={kartenFehler.gruende} onSchliessen={kartenFehler.verwirf} />
    ),
    dialoge,
    ueberKarte,
    messForm: k.messForm,
    onMessenStart: k.onMessenStart,
    onMessenBeenden: k.onMessenBeenden,
    modusAktiv: k.exklusiverModusAktiv,
    kartenKlasse: k.zeichenPlatzieren != null ? 'lfh-karte-setzen lfh-karte-stempel' : undefined,
    stempelZeiger: k.zeichenPlatzieren
      ? stempelZeiger(k.zeichenPlatzieren.zeichen_spec, kartenTheme)
      : null,
  });
}
