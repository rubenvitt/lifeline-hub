import { useMemo, useRef, useState, type ReactNode } from 'react';
import { Breadcrumb, Button, message, Typography } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { ladeKarteConfig } from '../api/karte';
import { sucheOrtInOrg } from '../api/ortSuche';
import { globalKeys } from '../api/queryKeys';
import type { FachebeneQuelle } from '../api/fachebenen';
import type { GefundenerOrt } from '../anzeige/ortssuche';
import FensterRahmen from '../components/FensterRahmen';
import { ListenRueckweg } from '../components/ListenRueckweg';
import { Ortspfad, seitenkopfStil, seitentitelStil } from '../components/EinsatzSeite';
import { planungenPfad, planungPfad } from '../routing/deeplinks';
import { Knopfreihe, useRollen } from '../components/instrument';
import { useModusFarben } from '../components/rahmenStil';
import { useViewport } from '../components/useViewport';
import { useThemeMode } from '../theme/ThemeModeProvider';
import { waehleInitialeBasemap } from '../pages/lagekarte/basemapAuswahl';
import type { BasemapModus } from '../pages/lagekarte/basemapStil';
import FachebenenAbschnitt from '../pages/lagekarte/FachebenenAbschnitt';
import FachebenenInspector from '../pages/lagekarte/FachebenenInspector';
import { braucheViewportBbox, rasterBbox } from '../pages/lagekarte/fachebenen';
import {
  defaultFachebenenSichtbar,
  type FachebenenSichtbar,
} from '../pages/lagekarte/fachebenenAuswahl';
import Kartenflaeche, { type KartenHandle } from '../pages/lagekarte/Kartenflaeche';
import { KartenFuss, bandStil } from '../pages/lagekarte/KartenFuss';
import KartenUeberlagerung, {
  GrundlageHinweis,
  GrundlageLeiste,
} from '../pages/lagekarte/KartenUeberlagerung';
import {
  blindHinweis,
  grundlageAufloesen,
  grundlageOptionen,
  grundlageWert,
  type BaumKnoten,
} from '../pages/lagekarte/leistenDaten';
import { leisteSichtbar, useBaumKlapp, useLeistenWahl } from '../pages/lagekarte/leistenWahl';
import MarkerSuche from '../pages/lagekarte/MarkerSuche';
import { erzeugeZeigerQuelle } from '../pages/lagekarte/mausPosition';
import { erzeugeMessQuelle } from '../pages/lagekarte/messQuelle';
import MessSteuerung from '../pages/lagekarte/MessSteuerung';
import SuchnadelBand from '../pages/lagekarte/SuchnadelBand';
import { useBasemap } from '../pages/lagekarte/useBasemap';
import {
  EIGENPOSITION_SPERRGRUND,
  useEigenposition,
  type Eigenposition,
} from '../pages/lagekarte/useEigenposition';
import { useFachebenen } from '../pages/lagekarte/useFachebenen';
import { ohneAbgeschaltete } from '../pages/lagekarte/fachebenen';
import KartenZeichnen, {
  type KartenZeichnen as KartenZeichnenTeile,
  type ZeichenQuelle,
} from './KartenZeichnen';
import { SkizzenAbschnitt, useEntwurfAblegen } from './Skizzen';
import { useEntwurfQuelle, usePlanungQuelle, type PlanungKarte } from './zeichenQuellen';
import { zeichnungsStart } from './zeichnungsStart';

/** Breite der Leiste ab `lg`, wie `LEISTE_BREITE` der Lagekarte (ein Import zöge die ganze Seite ins Bündel). */
const LEISTE_BREITE = 300;

/** Gewählte Fachebene im Inspector: dieselbe Form wie auf der Lagekarte. */
interface FachebenenWahl {
  quelle: FachebeneQuelle;
  properties: Record<string, unknown>;
  geometrie?: { type: string; coordinates: unknown } | null;
}

/**
 * Karte ohne Einsatz (LLH-2574, `docs/superpowers/specs/2026-12-11-yxe6kpem-karte-ohne-einsatz-design.md`):
 * Grundkarte, Ortssuche, Fachebenen, Messen und Eigenposition für jedes angemeldete Konto. Setzt
 * Bausteine der Lagekarte zusammen und ruft nie eine Einsatzroute (`pages/lagekarte/AGENTS.md`,
 * „Karte ohne Einsatz“). Kartenwahl und Ebenen leben in der Seite.
 *
 * Gezeichnet wird mit den Werkzeugen der Lagekarte (`KartenZeichnen`): an `/karte` in einen
 * Entwurf, der mit „Ablegen“ zur Skizze wird (LLH-2583, ADR-0182); mit `planung` an die Karte
 * dieser Planung (LLH-2582, ADR-0181). Die Seite ruft auch dann keine Einsatzroute; Zeichnungen
 * kommen erst mit einer Übernahme in einen Einsatz.
 */
export default function KartePage({ planung }: { planung?: PlanungKarte } = {}) {
  return planung ? <PlanungKarteInhalt planung={planung} /> : <KarteMitEntwurf />;
}

/** Karte einer Planung: Ortspfad zur Planung, ihr Name neben dem Titel. */
function PlanungKarteInhalt({ planung }: { planung: PlanungKarte }) {
  const quelle = usePlanungQuelle(planung);
  return (
    <KartenSeite
      quelle={quelle}
      pfad={[
        { title: <ListenRueckweg to={planungenPfad()}>Planungen</ListenRueckweg> },
        {
          title: (
            <ListenRueckweg to={planungPfad(planung.id)}>{planung.bezeichnung}</ListenRueckweg>
          ),
        },
        { title: 'Karte' },
      ]}
      meta={planung.bezeichnung}
    />
  );
}

/** `/karte`: gezeichnet wird in den Entwurf; „Ablegen“ macht ihn zur Skizze (LLH-2583). */
function KarteMitEntwurf() {
  const quelle = useEntwurfQuelle();
  const ablegen = useEntwurfAblegen(quelle.entwurf);
  return (
    <KartenSeite
      quelle={quelle}
      aktionen={ablegen.aktionen}
      leisteZusatz={<SkizzenAbschnitt />}
      dialoge={ablegen.dialoge}
    />
  );
}

interface KartenSeiteProps {
  quelle: ZeichenQuelle;
  /** Ortspfad über dem Titel (Karte einer Planung oder Skizze). */
  pfad?: { title: ReactNode }[];
  /** Neben dem Titel: Name der Planung oder Skizze. */
  meta?: ReactNode;
  /** Rechts im Seitenkopf: „Ablegen“, Menü der Skizze. */
  aktionen?: ReactNode;
  /** In der Leiste unter der Ortssuche: die Skizzen. */
  leisteZusatz?: ReactNode;
  dialoge?: ReactNode;
}

/** Das Gerüst der Karte ohne Einsatz mit der Zeichenschicht der `quelle`. */
export function KartenSeite({
  quelle,
  pfad,
  meta,
  aktionen,
  leisteZusatz,
  dialoge,
}: KartenSeiteProps) {
  const { token } = useRollen();
  const farben = useModusFarben();
  const { effektiv } = useThemeMode();
  const { abBreite, istSchmal, istBeruehrung } = useViewport();
  const breit = abBreite('lg');
  const kartenRef = useRef<KartenHandle>(null);
  const zeigerQuelle = useMemo(() => erzeugeZeigerQuelle(), []);
  const messQuelle = useMemo(() => erzeugeMessQuelle(), []);
  const [massstabZiel, setMassstabZiel] = useState<HTMLDivElement | null>(null);

  const { data: config } = useQuery({
    queryKey: globalKeys.karteConfig(),
    queryFn: ladeKarteConfig,
  });
  const vorgabe = useMemo(() => (config ? waehleInitialeBasemap(config, null) : null), [config]);
  const [basemapWahl, setBasemapWahl] = useState<BasemapModus | null>(null);
  const [stilWahl, setStilWahl] = useState<string | null>(null);
  // Style-Ladefehler → nächst-robustere Grundlage, wie `useKartenAnsicht` es im Einsatz tut.
  const [fallback, setFallback] = useState<BasemapModus | null>(null);
  const basemap = basemapWahl ?? vorgabe?.modus ?? 'blind';
  const onlineStilName = stilWahl ?? vorgabe?.onlineView ?? null;
  const { style, basisAttribution, zeichenTheme } = useBasemap({
    basemap: fallback ?? basemap,
    onlineStilName,
    kartenTheme: 'auto',
    config,
    effektiv,
  });

  const [fachebenenSichtbar, setFachebenenSichtbar] =
    useState<FachebenenSichtbar>(defaultFachebenenSichtbar);
  const fachebenenAbgeschaltet = config?.fachebenen_abgeschaltet;
  const fachebenenWirksam = useMemo(
    () => ohneAbgeschaltete(fachebenenSichtbar, fachebenenAbgeschaltet),
    [fachebenenSichtbar, fachebenenAbgeschaltet],
  );
  const fach = useFachebenen({ fachebenenSichtbar: fachebenenWirksam, setFachebenenSichtbar });
  const [fachebeneWahl, setFachebeneWahl] = useState<FachebenenWahl | null>(null);

  const [suchnadel, setSuchnadel] = useState<GefundenerOrt | null>(null);
  const [flugZiel, setFlugZiel] = useState<{ lng: number; lat: number } | null>(null);

  // Startausschnitt aus den Zeichnungen (LLH-2594): ein Rahmen um alle Zonen und Zeichen, sobald
  // sie geladen sind; nichts gezeichnet → `null`, die Karte bleibt, wo sie startet. Die Karte
  // wendet ihn genau einmal an; eine Bedienung vorher verbraucht ihn (`Kartenflaeche`).
  const { geladen, zonen, freieZeichen } = quelle;
  const start = useMemo(
    () => (geladen ? zeichnungsStart(zonen, freieZeichen) : undefined),
    [geladen, zonen, freieZeichen],
  );

  // Der erste Standort fliegt an, solange seit dem Einschalten niemand die Karte bewegt hat
  // (LFH-766, wie auf der Lagekarte).
  const [eigenpositionAnflug, setEigenpositionAnflug] = useState<Eigenposition | null>(null);
  const bedientRef = useRef(false);
  const eigenposition = useEigenposition({
    onFehler: (text) => message.warning(text),
    onErsterFix: (p) => {
      if (!bedientRef.current) setEigenpositionAnflug(p);
    },
  });
  const attribution = useMemo(() => {
    const teile = [basisAttribution, ...fach.fachebenenAttribution].filter(Boolean) as string[];
    return teile.length ? teile.join(' · ') : null;
  }, [basisAttribution, fach.fachebenenAttribution]);

  // Ein Modus der Zeichenschicht (Zeichnen, Stempel, Messen) blendet die Leiste aus wie auf der
  // Lagekarte.
  const [zeichenModus, setZeichenModus] = useState(false);
  const leistenWahl = useLeistenWahl(breit, zeichenModus);
  const klapp = useBaumKlapp();

  const ortssuche = useMemo(
    () => ({
      queryKey: (begriff: string) => globalKeys.orgOrtSuche(begriff),
      suche: sucheOrtInOrg,
      onOrtWaehlen: (ort: GefundenerOrt) => {
        setSuchnadel(ort);
        setFlugZiel({ lng: ort.lon, lat: ort.lat });
      },
    }),
    [],
  );

  const seite = (z: KartenZeichnenTeile) => {
    // Messen führt die Zeichenschicht (ein Modus zur Zeit).
    const messen = z.messForm;
    const messenStarten = z.onMessenStart;
    const messenBeenden = z.onMessenBeenden;
    const modusAktiv = z.modusAktiv;
    const leisteIstSichtbar = leisteSichtbar({
      gemerkt: leistenWahl.wahl,
      breit,
      istSchmal,
      istBeruehrung,
      erzwungen: fachebeneWahl != null || z.inspector != null,
      modusAktiv,
      imModus: leistenWahl.imModus,
    });

    const onlineStyles = config?.online_styles ?? [];
    const grundlageWahlen = grundlageOptionen(
      onlineStyles,
      !!config?.offline_verfuegbar,
      !!config?.ohne_internet,
    );
    const grundlageAktiv = grundlageWert(basemap, onlineStilName, onlineStyles);
    const grundlageWahl = (
      <GrundlageLeiste
        einzeilig={!istSchmal}
        blindHinweisZeigen={!istSchmal}
        optionen={grundlageWahlen}
        wert={grundlageAktiv}
        onWechsel={(w) => {
          const { basemap: modus, stilName } = grundlageAufloesen(w);
          if (stilName) setStilWahl(stilName);
          setFallback(null);
          setBasemapWahl(modus);
        }}
      />
    );

    const kopf = (
      <div
        data-lfh="seitenkopf"
        style={{ ...seitenkopfStil(token, farben, true), marginBottom: 0 }}
      >
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            columnGap: token.marginXS * 3,
            rowGap: 2,
            minWidth: 0,
            flex: 1,
          }}
        >
          {pfad && (
            <Ortspfad farben={farben} className="lfh-ortspfad--ab-md">
              <Breadcrumb items={pfad} />
            </Ortspfad>
          )}
          <Typography.Title level={1} style={seitentitelStil(farben)}>
            Karte
          </Typography.Title>
          {meta != null && <span data-lfh="seitenkopf-meta">{meta}</span>}
        </div>
        {(aktionen || !breit) && (
          <Knopfreihe data-lfh="seitenkopf-aktionen">
            {aktionen}
            {/* Unter `lg` sitzt der Umschalter im Kopf wie auf der Lagekarte: Ortssuche,
                Skizzen und Fachebenen liegen in der Leiste. */}
            {!breit && (
              <Button
                aria-expanded={leisteIstSichtbar}
                aria-controls="karte-leiste"
                onClick={() =>
                  modusAktiv
                    ? leistenWahl.umschalteImModus(!leisteIstSichtbar)
                    : leistenWahl.merke(!leisteIstSichtbar)
                }
                disabled={fachebeneWahl != null}
                title={fachebeneWahl != null ? 'Auswahl offen' : undefined}
              >
                {leisteIstSichtbar ? 'Leiste ausblenden' : 'Leiste einblenden'}
              </Button>
            )}
          </Knopfreihe>
        )}
      </div>
    );

    const karte = (
      <div
        data-lfh="kartenspalte"
        className={z.kartenKlasse}
        style={{
          flex: 1,
          minWidth: 0,
          minHeight: 0,
          position: 'relative',
          ...(z.stempelZeiger ? { ['--lfh-stempel-zeiger' as string]: z.stempelZeiger } : {}),
        }}
      >
        <Kartenflaeche
          ref={kartenRef}
          style={style}
          kartenTheme={zeichenTheme}
          attribution={attribution}
          markers={[]}
          flyToZiel={flugZiel}
          startAnsicht={start}
          {...z.flaeche}
          onStyleFehler={() =>
            setFallback((f) => ((f ?? basemap) === 'online' ? 'offline' : 'blind'))
          }
          messen={messen}
          onMessung={(geometrie, fertig) => messQuelle.melde({ geometrie, fertig })}
          fachebenen={fach.aktiveFachebenen}
          onBboxAenderung={
            braucheViewportBbox(fachebenenWirksam)
              ? (b) => fach.setViewportBbox(rasterBbox(b))
              : undefined
          }
          onZoomAenderung={fach.setKartenZoom}
          onFachebeneKlick={(properties, quelle, geometrie) => {
            if (!modusAktiv) setFachebeneWahl({ quelle, properties, geometrie });
          }}
          onZeigerLage={zeigerQuelle.melde}
          massstabZiel={massstabZiel}
          eigenposition={eigenposition.position}
          eigenpositionAnflug={eigenpositionAnflug}
          onBedienung={() => {
            bedientRef.current = true;
          }}
          suchnadel={suchnadel}
        />
        <KartenUeberlagerung
          grundlage={
            istSchmal ? (
              <GrundlageHinweis
                zeilen={grundlageAktiv === 'blind' ? [blindHinweis(grundlageWahlen)] : []}
              />
            ) : (
              grundlageWahl
            )
          }
          zeigerQuelle={zeigerQuelle}
          onZoomRein={() => kartenRef.current?.zoomRein()}
          onZoomRaus={() => kartenRef.current?.zoomRaus()}
          onNorden={() => kartenRef.current?.nachNorden()}
          onMessen={() => {
            setFachebeneWahl(null);
            if (messen) messenBeenden();
            else messenStarten('strecke');
          }}
          messenAktiv={messen != null}
          eigenposition={{
            an: eigenposition.an,
            sperrGrund:
              eigenposition.verfuegbarkeit === 'bereit'
                ? null
                : EIGENPOSITION_SPERRGRUND[eigenposition.verfuegbarkeit],
            onUmschalten: () => {
              if (!eigenposition.an) bedientRef.current = false;
              eigenposition.umschalten();
            },
          }}
          leiste={
            breit
              ? {
                  sichtbar: leisteIstSichtbar,
                  sperrGrund: fachebeneWahl != null ? 'Auswahl offen' : null,
                  onUmschalten: () => leistenWahl.merke(!leisteIstSichtbar),
                }
              : undefined
          }
          zeichen={z.zeichen}
          zeichenwerkzeuge={z.zeichenwerkzeuge}
        />
        {z.ueberKarte}
        <KartenFuss>
          {z.fuss}
          <MessSteuerung
            form={messen}
            quelle={messQuelle}
            onForm={messenStarten}
            onAbschliessen={() => {
              if (!kartenRef.current?.messungAbschliessen()) {
                message.warning(
                  messen === 'flaeche'
                    ? 'Mindestens 3 verschiedene Punkte für eine Fläche'
                    : messen === 'radius'
                      ? 'Mitte und Rand für einen Radius'
                      : 'Mindestens 2 verschiedene Punkte für eine Strecke',
                );
              }
            }}
            onNeu={() => kartenRef.current?.neuMessen()}
            onBeenden={messenBeenden}
          />
          <SuchnadelBand ort={suchnadel} onEntfernen={() => setSuchnadel(null)} />
          <div
            ref={setMassstabZiel}
            className="lfh-massstab"
            data-lfh="massstab"
            aria-hidden="true"
            style={{
              ...bandStil('links'),
              display: 'flex',
              padding: `${token.paddingXXS}px ${token.paddingXS}px`,
              background: farben.kopf,
              border: `1px solid ${farben.linieStark}`,
            }}
          />
        </KartenFuss>
      </div>
    );

    const leiste = (
      <aside
        id="karte-leiste"
        aria-label="Kartenleiste"
        hidden={!leisteIstSichtbar}
        style={
          !leisteIstSichtbar
            ? { display: 'none' }
            : breit
              ? {
                  width: LEISTE_BREITE,
                  flex: `0 0 ${LEISTE_BREITE}px`,
                  minHeight: 0,
                  overflowY: 'auto',
                  borderInlineStart: `1px solid ${farben.linie}`,
                }
              : {
                  flex: '0 0 45%',
                  minHeight: 0,
                  overflowY: 'auto',
                  borderBlockStart: `1px solid ${farben.linie}`,
                }
        }
      >
        {z.inspector ??
          (fachebeneWahl ? (
            <FachebenenInspector
              quelle={fachebeneWahl.quelle}
              properties={fachebeneWahl.properties}
              geometrie={fachebeneWahl.geometrie}
              onSchliessen={() => setFachebeneWahl(null)}
              abgerufen={fach.fachebenenAbgerufen[fachebeneWahl.quelle]}
            />
          ) : (
            <>
              <MarkerSuche
                eintraege={[]}
                onMarkerWaehlen={() => {}}
                platzhalter="Ort suchen"
                nurOrte
                ortssuche={ortssuche}
              />
              {leisteZusatz}
              {istSchmal && <div style={{ padding: token.padding }}>{grundlageWahl}</div>}
              <FachebenenAbschnitt
                fachebenenSichtbar={fachebenenWirksam}
                onFachebeneToggle={fach.onFachebeneToggle}
                fachebenenStatus={fach.fachebenenStatus}
                fachebenenLaedt={fach.fachebenenLaedt}
                zoomZuKlein={fach.zoomZuKlein}
                fachebenenAbgerufen={fach.fachebenenAbgerufen}
                fachebenenAbgeschaltet={fachebenenAbgeschaltet}
                copernicus={fach.copernicus}
                copernicusBilder={fach.copernicusBilder}
                suche=""
                istOffen={(k: BaumKnoten) => klapp.offen[k]}
                umschalten={(k: BaumKnoten) => () => klapp.setze(k, !klapp.offen[k])}
              />
            </>
          ))}
      </aside>
    );

    const flaeche = (
      <div
        data-lfh="karte-flaeche"
        style={{
          display: 'flex',
          flexDirection: breit ? 'row' : 'column',
          minHeight: 0,
          flex: 1,
        }}
      >
        {karte}
        {leiste}
      </div>
    );

    return (
      <FensterRahmen kopf={kopf} mindestHoehe={360}>
        {/* Abgelehnte Handlungen stehen im Fluss über der Karte wie auf der Lagekarte (LFH-1077). */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            height: 'calc(100% + var(--lfh-seiten-polsterung))',
            marginInline: 'calc(-1 * var(--lfh-seiten-polsterung))',
            minHeight: 0,
          }}
        >
          {z.fehler}
          {flaeche}
          {z.dialoge}
          {dialoge}
        </div>
      </FensterRahmen>
    );
  };

  return (
    <KartenZeichnen
      quelle={quelle}
      kartenRef={kartenRef}
      kartenTheme={zeichenTheme}
      suchnadel={suchnadel ? { lat: suchnadel.lat, lon: suchnadel.lon } : null}
      onModus={setZeichenModus}
    >
      {seite}
    </KartenZeichnen>
  );
}
