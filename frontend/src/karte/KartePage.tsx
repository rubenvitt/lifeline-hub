import { useEffect, useMemo, useRef, useState } from 'react';
import { Breadcrumb, message, Typography } from 'antd';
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
import { useRollen } from '../components/instrument';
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
import type { MessForm } from '../pages/lagekarte/messung';
import SuchnadelBand from '../pages/lagekarte/SuchnadelBand';
import { useBasemap } from '../pages/lagekarte/useBasemap';
import {
  EIGENPOSITION_SPERRGRUND,
  useEigenposition,
  type Eigenposition,
} from '../pages/lagekarte/useEigenposition';
import { useFachebenen } from '../pages/lagekarte/useFachebenen';
import { ohneAbgeschaltete } from '../pages/lagekarte/fachebenen';
import PlanungZeichnen, { type KartenZeichnen, type PlanungKarte } from './PlanungZeichnen';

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
 * „Karte ohne Einsatz“). Nichts wird gespeichert: Kartenwahl und Ebenen leben in der Seite.
 *
 * Mit `planung` ist es die Karte dieser Planung (LLH-2582, ADR-0181): dazu kommen Zonen und freie
 * taktische Zeichen der Planung, gezeichnet mit den Werkzeugen der Lagekarte (`PlanungZeichnen`).
 * Die Seite ruft auch dann keine Einsatzroute; die Zeichnungen gehen mit der Übernahme in den
 * Einsatz.
 */
export default function KartePage({ planung }: { planung?: PlanungKarte } = {}) {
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

  const [messForm, setMessForm] = useState<MessForm | null>(null);
  const [suchnadel, setSuchnadel] = useState<GefundenerOrt | null>(null);
  const [flugZiel, setFlugZiel] = useState<{ lng: number; lat: number } | null>(null);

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

  // Esc beendet das Messen wie auf der Lagekarte.
  useEffect(() => {
    if (!messForm) return;
    const taste = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMessForm(null);
    };
    window.addEventListener('keydown', taste);
    return () => window.removeEventListener('keydown', taste);
  }, [messForm]);

  // Ein Modus der Planungskarte (Zeichnen, Stempel, Messen) zählt wie das Messen hier.
  const [zeichenModus, setZeichenModus] = useState(false);
  const leistenWahl = useLeistenWahl(breit, messForm != null || zeichenModus);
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

  const seite = (z: KartenZeichnen | null) => {
    // Messen: mit Planung führt die Zeichenschicht den Modus (ein Modus zur Zeit), sonst die Seite.
    const messen = z ? z.messForm : messForm;
    const messenStarten = z ? z.onMessenStart : setMessForm;
    const messenBeenden = z ? z.onMessenBeenden : () => setMessForm(null);
    const modusAktiv = z ? z.modusAktiv : messForm != null;
    const leisteIstSichtbar = leisteSichtbar({
      gemerkt: leistenWahl.wahl,
      breit,
      istSchmal,
      istBeruehrung,
      erzwungen: fachebeneWahl != null || z?.inspector != null,
      modusAktiv,
      imModus: leistenWahl.imModus,
    });

    const onlineStyles = config?.online_styles ?? [];
    const grundlageWahlen = grundlageOptionen(onlineStyles, !!config?.offline_verfuegbar);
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
          }}
        >
          {planung && (
            <Ortspfad farben={farben} className="lfh-ortspfad--ab-md">
              <Breadcrumb
                items={[
                  { title: <ListenRueckweg to={planungenPfad()}>Planungen</ListenRueckweg> },
                  {
                    title: (
                      <ListenRueckweg to={planungPfad(planung.id)}>
                        {planung.bezeichnung}
                      </ListenRueckweg>
                    ),
                  },
                  { title: 'Karte' },
                ]}
              />
            </Ortspfad>
          )}
          <Typography.Title level={1} style={seitentitelStil(farben)}>
            Karte
          </Typography.Title>
          {planung && <span data-lfh="seitenkopf-meta">{planung.bezeichnung}</span>}
        </div>
      </div>
    );

    const karte = (
      <div
        data-lfh="kartenspalte"
        className={z?.kartenKlasse}
        style={{
          flex: 1,
          minWidth: 0,
          minHeight: 0,
          position: 'relative',
          ...(z?.stempelZeiger ? { ['--lfh-stempel-zeiger' as string]: z.stempelZeiger } : {}),
        }}
      >
        <Kartenflaeche
          ref={kartenRef}
          style={style}
          kartenTheme={zeichenTheme}
          attribution={attribution}
          markers={[]}
          flyToZiel={flugZiel}
          {...z?.flaeche}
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
          zeichen={z?.zeichen}
          zeichenwerkzeuge={z?.zeichenwerkzeuge}
        />
        {z?.ueberKarte}
        <KartenFuss>
          {z?.fuss}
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
        {z?.inspector ??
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
          ...(z
            ? { flex: 1 }
            : {
                height: 'calc(100% + var(--lfh-seiten-polsterung))',
                marginInline: 'calc(-1 * var(--lfh-seiten-polsterung))',
              }),
        }}
      >
        {karte}
        {leiste}
      </div>
    );

    return (
      <FensterRahmen kopf={kopf} mindestHoehe={360}>
        {z ? (
          // Abgelehnte Handlungen stehen im Fluss über der Karte wie auf der Lagekarte (LFH-1077).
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
          </div>
        ) : (
          flaeche
        )}
      </FensterRahmen>
    );
  };

  return planung ? (
    <PlanungZeichnen
      planung={planung}
      kartenRef={kartenRef}
      kartenTheme={zeichenTheme}
      suchnadel={suchnadel ? { lat: suchnadel.lat, lon: suchnadel.lon } : null}
      onModus={setZeichenModus}
    >
      {seite}
    </PlanungZeichnen>
  ) : (
    seite(null)
  );
}
