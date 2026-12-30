import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { useRuhigeGestalt } from '../../einsatz/neuerRahmen';
import { KEINE_BERECHTIGUNG, modulName } from '../../einsatz/modulRegistry';
import { useSprungSperre } from '../../einsatz/useSprungSperre';
import { Link, useParams, useSearchParams } from 'react-router';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Breadcrumb, Button, Input, Spin, Typography, theme } from 'antd';
import type { BewertungEingabe } from '../../api/gefahren';
import { isNichtGeladen } from '../../api/abrufZustand';
import { einsatzKeys } from '../../api/queryKeys';
import {
  benenneGefahrengebiet,
  bestaetigeBeurteilung,
  gefahrengebietName,
  ladeGefahrengebiete,
  setzeBewertung,
} from '../../api/gefahren';
import { ladeEinsatz } from '../../api/einsaetze';
import { darfImEinsatzSchreiben } from '../../einsatz/schreibrecht';
import { useViewport } from '../../components/useViewport';
import { lagekartePfad } from '../../routing/deeplinks';
import { deeplinkStand, useQueryParamSelektion } from '../../routing/useQueryParamSelektion';
import { DeeplinkHinweis } from '../../components/DeeplinkHinweis';
import { warnstufeFlaeche } from '../../theme/statusFarben';
import { gefahrenMatrixAbfrage } from './gefahrenMatrixAbfrage';
import GefahrenMatrix, { zellSchluessel } from './GefahrenMatrix';
import GefahrenBeurteilung from './GefahrenBeurteilung';
import { beurteilungText, istBeurteilt } from './beurteilung';
import { gebietAussage, gebietEtikett } from './gebietAussage';
import { Liste, ListenEintrag } from '../../components/Liste';
import { SeitenLeer } from '../../components/SeitenZustand';
import { SeitenAnfang } from '../../components/SeitenAnfang';
import { IconWarndreieck } from '../../icons';
import { gemeinsamerDatenstand } from '../../components/Datenstand';
import EinsatzSeite, { type SeitenNebenwege } from '../../components/EinsatzSeite';
import { Paneel, Stapel, useTrenner } from '../../components/instrument';
import { InlineAngabe } from '../../components/InlineAngabe';
import { useFeldKonflikt } from '../../components/useFeldKonflikt';
import { GEFAHR_GEBIET_LABEL_MAX } from '../../api/eingabegrenzen';
import { KennungsLink } from '../../components/kennungsLink';
import { einsatzRechteGrund } from '../../components/nurAnsicht';
import { RechteHinweis, SpeicherFehler } from '../../components/SpeicherHinweis';
import Druckkopf from '../../components/druck/Druckkopf';
import { useDruckNebenwege } from '../../components/druck/useDruckNebenwege';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import './gefahrenPrint.css';
import { flaeche } from '../../theme/tokens';
import { Status } from '../../components/instrument/Status';
import EinsatzZeichen from '../../zeichen/EinsatzZeichen';
import { useZeichenTheme } from '../../zeichen/useZeichenTheme';
import { gefahrTz } from '../lagekarte/taktischesZeichen';

/**
 * Trefflächenboden der Gebietszeile. Sie ist ein handgebautes Bedienziel (`ListenEintrag` legt
 * `onClick` auf ein nacktes `<div>`), ihre Höhe käme sonst nur aus der Polsterung der kleinen Liste
 * — im Handschuh-Betrieb grob 36 px statt 72. Deshalb zwei Angaben: `minHeight` aus `controlHeight`
 * plus Polsterung (ohne die klebte der Text an der Kante).
 *
 * Aufgelöste Tokens, nie `var(--lfh-*)` (Arbeitsteilung in `theme/rollen.css`). Schablone ist
 * `bedienzielStil` in `pages/lagekarte/Sidebar.tsx`, importiert wird bewusst nichts.
 * `display`/`alignItems` setzt `ListenEintrag` selbst. Rein und exportiert, damit die Zusicherung
 * ohne Render prüfbar ist.
 *
 * Nicht gelöst: Tastaturbedienbarkeit des `<div onClick>` (LFH-335).
 */
export function gebietszeileStil(token: {
  controlHeight: number;
  paddingSM: number;
  padding: number;
}) {
  return {
    cursor: 'pointer',
    minHeight: token.controlHeight,
    padding: `${token.paddingSM}px ${token.padding}px`,
  } as const;
}

export default function GefahrenPage() {
  const { id } = useParams();
  const einsatzId = Number(id);
  // Sprünge auf die Lagekarte nur, wenn sie frei ist (LFH-888, design.md D4).
  const karteGesperrt = useSprungSperre(einsatzId)('lagekarte');
  const qc = useQueryClient();

  const { token } = theme.useToken();
  const isRuhig = useRuhigeGestalt();
  const trenner = useTrenner();
  const zeichenTheme = useZeichenTheme();
  const [gewaehlt, setGewaehlt] = useState<number | null>(null);
  const titelId = useId();
  const [searchParams] = useSearchParams();
  const { abBreite } = useViewport();
  const breit = abBreite('lg');
  // Druck des gewählten Gebiets (LLH-1364): „Drucken / als PDF“ als Nebenweg des Seitenkopfs.
  const druckWege = useDruckNebenwege();
  const { zeitpunkt } = useAnzeigeKonventionen();

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const gebieteQuery = useQuery({
    queryKey: einsatzKeys.gefahrengebiete(einsatzId),
    queryFn: () => ladeGefahrengebiete(einsatzId),
  });

  // Stabile Referenz → der Auswahl-Effekt läuft nicht bei jedem Render neu.
  const gebiete = useMemo(() => gebieteQuery.data ?? [], [gebieteQuery.data]);
  // Das Deeplink-Ziel `?gefahrengebiet=<id>` wird EINMAL angewandt und geräumt (apply-then-clean).
  // Eigener Effekt, getaktet nur über die Adresse: hinge er an `gewaehlt`, wendete ein Klick das
  // Ziel erneut an, solange der Data Router das Räumen noch nicht übernommen hat — die Auswahl
  // sprang zurück (LFH-1153).
  // Ein unbekanntes Gebiet meldet die Hinweisleiste (LLH-1827); die Wahl eines Gebiets schließt sie.
  const deeplinkHinweis = useQueryParamSelektion(
    'gefahrengebiet',
    deeplinkStand([gebieteQuery]),
    (ziel) => {
      if (!gebiete.some((g) => g.id === ziel)) return false;
      setGewaehlt(ziel);
    },
  );
  // Default aufs erste Gebiet bzw. korrigieren, wenn das gewählte verschwindet. Solange die Adresse
  // ein Ziel trägt, entscheidet der Deeplink (StrictMode-fest, LFH-150).
  const zielInAdresse = searchParams.has('gefahrengebiet');
  useEffect(() => {
    if (!gebieteQuery.isSuccess) return;
    if (gebiete.length === 0) {
      setGewaehlt(null);
      return;
    }
    if (zielInAdresse) return;
    if (gewaehlt == null || !gebiete.some((g) => g.id === gewaehlt)) setGewaehlt(gebiete[0].id);
  }, [gebieteQuery.isSuccess, gebiete, gewaehlt, zielInAdresse]);

  const matrixQuery = useQuery({
    // Dieselben Optionen wie die Gefahrengebiet-Vorschau der Sprungpalette.
    ...gefahrenMatrixAbfrage(einsatzId, gewaehlt),
    enabled: gewaehlt != null,
  });
  // Die Matrix jedes beurteilten Gebiets für den Zusatz der Gebietszeile („3 Gefahren · hoch“,
  // LLH-1102). Derselbe Schlüssel wie Lagebild und Matrix oben: Cache geteilt, das Live-Ereignis
  // `gefahr` invalidiert alle. Ein unbestätigtes Gebiet trägt „unbestätigt“ im Etikett und braucht
  // keinen Abruf.
  const gebietsMatrizen = useQueries({
    queries: gebiete.map((g) => ({
      ...gefahrenMatrixAbfrage(einsatzId, g.id),
      enabled: istBeurteilt(g),
    })),
  });

  // Kein `onError`-Toast (LFH-966, „Speicherfehler an die Seite“): ein abgelehnter Stufenwechsel
  // steht als Hinweis über der Matrix, ein abgelehntes Detail-Speichern im Dialog. Zwei
  // Mutationen, damit jeder Fehler an SEINEM Ort steht und der eine den anderen nicht räumt.
  const bewertungGespeichert = () => {
    qc.invalidateQueries({ queryKey: einsatzKeys.gefahrenmatrix(einsatzId, gewaehlt) });
    qc.invalidateQueries({ queryKey: einsatzKeys.gefahrengebiete(einsatzId) });
  };
  const setzen = useMutation({
    mutationFn: (d: BewertungEingabe) => setzeBewertung(einsatzId, gewaehlt as number, d),
    onSuccess: bewertungGespeichert,
  });
  const detailsSetzen = useMutation({
    mutationFn: (d: BewertungEingabe) => setzeBewertung(einsatzId, gewaehlt as number, d),
    onSuccess: bewertungGespeichert,
  });
  const laufend = setzen.isPending ? setzen : detailsSetzen.isPending ? detailsSetzen : null;
  // Kein `onError`-Toast: `InlineAngabe` zeigt die Ablehnung an der Zeile (`mutateAsync` lehnt
  // ab). `onSuccess` gibt die Invalidierung zurück, damit `mutateAsync` erst mit dem neuen Namen
  // im Cache erfüllt.
  // Bestätigen der Beurteilung (LLH-1090): Antwort ist das Gebiet, die Liste lädt nach.
  const beurteilen = useMutation({
    mutationFn: (gebietId: number) => bestaetigeBeurteilung(einsatzId, gebietId),
    onSuccess: () => qc.invalidateQueries({ queryKey: einsatzKeys.gefahrengebiete(einsatzId) }),
  });
  // Ein Fehler gehört zu seinem Gebiet: beim Wechsel steht er nicht am nächsten.
  const beurteilenFehler =
    beurteilen.isError && beurteilen.variables === gewaehlt ? beurteilen.error : null;
  const umbenennen = useMutation({
    mutationFn: (v: { label: string; erwartet?: { label: string | null } }) =>
      benenneGefahrengebiet(einsatzId, gewaehlt as number, v.label, v.erwartet),
    onSuccess: () => qc.invalidateQueries({ queryKey: einsatzKeys.gefahrengebiete(einsatzId) }),
  });
  /*
   * Feld-CAS der Bezeichnung (LLH-1945, `components/useFeldKonflikt`): die Bezeichnung beim Öffnen
   * geht als Altwert mit; nach einem 409 fragt die Seite mit dem frisch geladenen Stand.
   */
  const konflikt = useFeldKonflikt();
  const saveBezeichnung = (gebietId: number, neu: string, beimOeffnen: string) =>
    konflikt({
      etikett: 'Bezeichnung',
      erwartet: { label: beimOeffnen.trim() === '' ? null : beimOeffnen.trim() },
      speichern: async (erwartet) => {
        await umbenennen.mutateAsync({ label: neu, erwartet });
      },
      ladeFrisch: async () => {
        const liste = await qc.fetchQuery({
          queryKey: einsatzKeys.gefahrengebiete(einsatzId),
          queryFn: () => ladeGefahrengebiete(einsatzId),
          staleTime: 0,
        });
        return liste.find((g) => g.id === gebietId);
      },
      aktuell: (frisch) => frisch && { wert: { label: frisch.label?.trim() || null } },
      text: (w) => w.label ?? '',
      leer: (w) => w.label == null,
    });

  if (einsatzQuery.isLoading)
    return (
      <div style={{ textAlign: 'center', paddingTop: flaeche.zustandOben }}>
        <Spin size="large" />
      </div>
    );
  if (!einsatzQuery.data)
    return <Alert type="error" title="Einsatz nicht gefunden oder kein Zugriff" showIcon />;

  const einsatz = einsatzQuery.data;
  const darfSchreiben = darfImEinsatzSchreiben(einsatz, 'gefahrenzonen');

  // Seitenkopf für alle Zweige unterhalb des Einsatzes (Laden, Fehler, leer, Matrix).
  const seite = (inhalt: ReactNode, dataUpdatedAt?: number, weitere?: SeitenNebenwege) => (
    <EinsatzSeite
      titel={modulName('gefahrenzonen')}
      weitere={weitere}

      // Leer keine Null: die Startfläche sagt, dass keins gezeichnet ist (LLH-2640).
      meta={
        gebieteQuery.isSuccess && gebiete.length > 0
          ? `${gebiete.length} Gefahrengebiete`
          : undefined
      }
      dataUpdatedAt={dataUpdatedAt}
      breadcrumb={
        <Breadcrumb
          items={[
            { title: <Link to="/einsaetze">Einsätze</Link> },
            { title: einsatz.bezeichnung },
            { title: modulName('gefahrenzonen') },
          ]}
        />
      }
    >
      <div className="gefahren-no-print">
        <DeeplinkHinweis lage={deeplinkHinweis} sache="Gefahrengebiet" />
      </div>
      {inhalt}
    </EinsatzSeite>
  );

  if (gebieteQuery.isLoading)
    return seite(
      <div style={{ textAlign: 'center', paddingTop: flaeche.zustandOben }}>
        <Spin size="large" />
      </div>,
    );
  // Ohne Netz angehalten und ohne Stand: nicht geladen, nicht „Noch keine Gefahrengebiete“
  // (LLH-2376).
  if (isNichtGeladen(gebieteQuery))
    return seite(
      <Alert type="error" title="Gefahrengebiete konnten nicht geladen werden" showIcon />,
    );

  if (gebiete.length === 0) {
    /**
     * Ein Gefahrengebiet entsteht durch Zeichnen auf der Lagekarte — deshalb trägt dieser
     * Leerzustand die Primäraktion dorthin, als Zeichen-Auftrag (LFH-825, `routing/deeplinks.ts`):
     * die Karte beginnt sofort zu zeichnen. Startfläche (LLH-2640): ohne Schreibrecht gesperrt mit
     * Grund; ohne Freigabe der Lagekarte fehlt der Weg, dann steht nur der Titel.
     */
    return seite(
      karteGesperrt ? (
        <div style={{ marginTop: flaeche.zustandOben, textAlign: 'center' }}>
          <SeitenLeer titel="Noch keine Gefahrengebiete" />
        </div>
      ) : (
        <SeitenAnfang
          titel="Noch keine Gefahrengebiete"
          gesperrt={darfSchreiben ? null : einsatzRechteGrund(einsatz, 'gefahrenzonen')}
          einstiege={[
            {
              label: 'Erstes Gefahrengebiet zeichnen',
              icon: IconWarndreieck,
              pfad: lagekartePfad(einsatzId, { zeichnen: { typ: 'gefahrengebiet' } }),
            },
          ]}
        />
      ),
      gebieteQuery.dataUpdatedAt,
    );
  }

  const aktuell = gebiete.find((g) => g.id === gewaehlt);
  // Zusatz je Gebietszeile, in der Reihenfolge von `gebiete` wie `gebietsMatrizen`.
  const aussagen = gebiete.map((g, i) => gebietAussage(g, gebietsMatrizen[i]?.data, trenner));
  // Gedruckt wird nur ein Gebiet mit geladener Matrix: vorher stünde eine Matrix ohne Aussage auf
  // dem Blatt (LLH-1364). Lesen genügt, wie bei jedem Druck.
  const druckbar = aktuell != null && matrixQuery.data !== undefined;

  const blatt = seite(
    <div
      data-gefahren-rahmen
      style={{
        display: 'flex',
        // Unter `lg` stapeln — dieselbe Schwelle wie die Drawer-Navigation in `EinsatzLayout.tsx`.
        // Die Matrix bleibt auch schmal eine Tabelle mit waagerechtem Bildlauf: Karten je
        // Gefahrentyp zerstörten den Überblick über beide Achsen. Begründung: Prüfliste Kriterium
        // 14 (`docs/superpowers/specs/2026-07-30-gefahrenmatrix-pruefliste.md`).
        flexDirection: breit ? 'row' : 'column',
        gap: token.margin,
        alignItems: breit ? 'flex-start' : 'stretch',
      }}
    >
      <Paneel
        titel="Gefahrengebiete"
        meta={String(gebiete.length)}
        className="gefahren-no-print"
        style={breit ? { width: 240, flexShrink: 0 } : { width: '100%' }}
      >
        <Liste
          size="small"
          dataSource={gebiete}
          renderItem={(g, i) => (
            <ListenEintrag
              onClick={() => {
                setGewaehlt(g.id);
                deeplinkHinweis.schliesse();
              }}
              style={{
                // Trefflächenboden zuerst, die Färbung danach — `ListenEintrag` spreizt `style`
                // zuletzt, damit `padding` gegen die Längsformen der Liste gewinnt.
                ...gebietszeileStil(token),
                // `colorPrimaryBg` ist die Rolle `auswahlFlaeche` (LFH-984, `antdToken`): Text und
                // Beschreibung halten darauf den Textboden beider Modi.
                background: g.id === gewaehlt ? token.colorPrimaryBg : undefined,
              }}
            >
              {/* `wrap`: in der 240-px-Spalte bricht die Zeile zwischen den Angaben um, nicht in
                  einem Wort. */}
              <Stapel richtung="zeile" umbruch abstand="xs" ausrichten="mitte">
                {/* Etikett über `Status`, nicht `color`-Prop: für einen Nicht-Preset rechnet
                    antd ein statisches Farbpaar, der Modus erreichte es nicht. */}
                {/* Stufe und Vorläufigkeit in EINEM Etikett: „hoch · unbestätigt“ (LLH-1745). */}
                <Status darstellung={gebietEtikett(g, trenner)} />
                {/* Zeichen der führenden Gefahr (LLH-2306); das Wort steht im Zusatz und in der Matrix. */}
                {g.gefahrentypen?.[0] && (
                  <span
                    aria-hidden="true"
                    data-lfh="gebiet-gefahrzeichen"
                    style={{ display: 'inline-flex' }}
                  >
                    <EinsatzZeichen
                      tz={gefahrTz(g.gefahrentypen[0])}
                      size={20}
                      theme={zeichenTheme}
                    />
                  </span>
                )}
                <span>{gefahrengebietName(g.label, g.id)}</span>
                {/* Was im Gebiet los ist (LLH-1102): „3 Gefahren · hoch“; unbestätigt trägt es das
                    Etikett der Stufe (LLH-1745) — hier wählt man, was zu tun ist. Die Zonenzahl steht am Sprung zur
                    Karte. Ohne geladene Matrix kein Zusatz statt einer erfundenen Zahl. */}
                {aussagen[i] != null && (
                  <Typography.Text type="secondary" style={{ whiteSpace: 'nowrap' }}>
                    {aussagen[i]}
                  </Typography.Text>
                )}
              </Stapel>
            </ListenEintrag>
          )}
        />
      </Paneel>
      <Paneel
        titel="Bewertung"
        koerperPolster
        style={{ flex: 1, minWidth: 0, width: breit ? undefined : '100%' }}
      >
        {aktuell && (
          <div
            data-lfh="gefahrengebiet-kopf"
            className="gefahren-no-print"
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: `${token.marginXS}px ${token.margin}px`,
              marginBottom: token.marginXS,
            }}
          >
            {/* h3 unter dem Paneel „Bewertung" (h2); Satz bleibt der von h5. Reiner Text: das
                Umbenennen hat einen eigenen Auslöser (LFH-969) statt antds 13-px-Stift. */}
            <Typography.Title
              level={3}
              id={titelId}
              style={{ margin: 0, fontSize: token.fontSizeHeading5, minWidth: 0 }}
            >
              {gefahrengebietName(aktuell.label, aktuell.id)}
            </Typography.Title>
            {/* `sm` (8/12/16): zwei Bedienziele halten den Zielabstand der Stufe. */}
            <Stapel richtung="zeile" umbruch abstand="sm" ausrichten="mitte">
              {/* Pflichtangabe (frontend/AGENTS.md, „Inline-Bearbeitung und Status"): leer sendet
                  nichts. Früher setzte ein leerer Name still auf „Gefahrengebiet #<id>" zurück.
                  `key` je Gebiet: ein offener Entwurf wandert nicht ins nächste Gebiet. */}
              {/* Eigene Spalte: der Pflicht-Hinweis steht UNTER dem Knopf und schiebt den Sprung
                  nicht weg; das offene Formular bekommt eine lesbare Breite. */}
              <Stapel abstand="xxs">
                <InlineAngabe<string>
                  key={aktuell.id}
                  etikett="Bezeichnung"
                  wert={aktuell.label ?? ''}
                  anzeige={null}
                  leer={(w) => w.trim() === ''}
                  gleich={(a, b) => a.trim() === b.trim()}
                  darfSchreiben={darfSchreiben}
                  pflicht
                  eingabe={({ feld, value, onChange }) => (
                    // Mindestbreite über die Hülle; das Raster streckt die Eingabe auf ihre Breite.
                    <div style={{ display: 'grid', minWidth: 'min(var(--lfh-feld-schmal), 100%)' }}>
                      <Input
                        {...feld}
                        maxLength={GEFAHR_GEBIET_LABEL_MAX}
                        value={value}
                        onChange={(e) => onChange(e.target.value)}
                      />
                    </div>
                  )}
                  // Keine Größen-Prop: die Trefffläche kommt vom ConfigProvider (`controlHeight`).
                  ausloeser={({ ref, onClick }) => (
                    // Der Name ist die Handlung; die Überschrift nennt das Gebiet als Beschreibung.
                    <Button ref={ref} onClick={onClick} aria-describedby={titelId}>
                      Umbenennen
                    </Button>
                  )}
                  onSpeichern={(w, { beimOeffnen }) =>
                    saveBezeichnung(aktuell.id, w.trim(), beimOeffnen)
                  }
                />
              </Stapel>
              {/* Reverse-Deeplink zur Lagekarte (LFH-155): selektiert das Gebiet + fliegt es an.
                  Ein Sprung ist keine Handlung (LFH-616): EIN Link mit „›", kein Knopf darin
                  (LFH-969). `KennungsLink` trägt den Boden, ein `<a>` erbt keine Steuerhöhe. */}
              {/* Die Zonenzahl steht beim Sprung (LLH-1102), außerhalb des Links: sein Name bleibt
                  die Handlung. Zahl vor Wort, mit Einheit (LFH-971). */}
              <span
                data-lfh="karte-zonen"
                style={{ display: 'inline-flex', alignItems: 'center', gap: token.marginXXS }}
              >
                {karteGesperrt ? (
                  <Button disabled title={KEINE_BERECHTIGUNG}>
                    Auf Karte zeigen
                  </Button>
                ) : (
                  <KennungsLink to={lagekartePfad(einsatzId, { gefahrengebiet: aktuell.id })}>
                    Auf Karte zeigen{' '}
                    <span aria-hidden="true" className="lfh-sprung-zeichen">
                      ›
                    </span>
                  </KennungsLink>
                )}
                <Typography.Text type="secondary" style={{ whiteSpace: 'nowrap' }}>
                  {`${isRuhig ? '' : '· '}${aktuell.zonen_ids.length === 1 ? '1 Zone' : `${aktuell.zonen_ids.length} Zonen`}`}
                </Typography.Text>
              </span>
            </Stapel>
          </div>
        )}
        {aktuell && (
          <GefahrenBeurteilung
            // Je Gebiet ein eigener Zustand: nichts wandert ins nächste.
            key={aktuell.id}
            // Auf Papier steht die Beurteilung im Druckkopf (`gefahrenPrint.css`).
            className="gefahren-no-print"
            gebiet={aktuell}
            darfSchreiben={darfSchreiben}
            matrixLaedt={matrixQuery.isPending}
            laeuft={beurteilen.isPending && beurteilen.variables === aktuell.id}
            fehler={beurteilenFehler}
            onBestaetigen={() => beurteilen.mutate(aktuell.id)}
          />
        )}
        {!darfSchreiben && (
          <div className="gefahren-no-print" style={{ marginBottom: token.margin }}>
            <RechteHinweis sichtbar text={einsatzRechteGrund(einsatz, 'gefahrenzonen')} />
          </div>
        )}
        {setzen.isError && (
          <div data-fehler className="gefahren-no-print" style={{ marginBottom: token.margin }}>
            <SpeicherFehler fehler={setzen.error} titel="Bewertung nicht gespeichert" />
          </div>
        )}
        {/* Ohne Netz angehalten lädt die Matrix nicht: Ladefehler statt endlosem Laden (LLH-2376). */}
        {isNichtGeladen(matrixQuery) ? (
          <Alert type="error" title="Matrix konnte nicht geladen werden" showIcon />
        ) : (
          <GefahrenMatrix
            matrix={matrixQuery.data ?? []}
            // Ohne Daten zeigte jede Zelle „keine“ — eine Aussage, die niemand geprüft hat.
            laedt={matrixQuery.isPending}
            darfSchreiben={darfSchreiben}
            // Nur die Zelle des laufenden PUT sperren; `variables` ist genau die Eingabe der
            // laufenden Mutation, kein Parallel-State.
            laufendeZelle={
              laufend?.variables
                ? zellSchluessel(laufend.variables.gefahrentyp, laufend.variables.schutzobjekt)
                : null
            }
            onSetzen={(d) => setzen.mutate(d)}
            // `mutateAsync`: der Detail-Dialog braucht die Ablehnung, sonst leert die Hülle den
            // Wortlaut trotz 422. Den Grund zeigt der Dialog, die Ablehnung fängt `abschicken` in
            // der Hülle.
            onDetailsSpeichern={(d) => detailsSetzen.mutateAsync(d)}
            detailsFehler={detailsSetzen.error}
            onDetailsSchliessen={() => detailsSetzen.reset()}
          />
        )}
      </Paneel>
    </div>,
    gemeinsamerDatenstand(gebieteQuery.dataUpdatedAt, matrixQuery.dataUpdatedAt),
    { name: 'Weitere Aktionen zu den Gefahren', eintraege: druckbar ? druckWege : [] },
  );

  // Druckwurzel (LLH-1364): Mechanik in `druck/druck.css`, Eigenheiten in `gefahrenPrint.css`.
  // Gedruckt wird das gewählte Gebiet: Legende, Matrix und Liste „Erläuterungen“.
  return (
    <div className="gefahren-print-root" data-lfh="druckwurzel">
      {/* Nur auf Papier: Gebiet, Warnstufe und Beurteilung stehen am Schirm in Gebietsliste und
          Gebietskopf, die auf Papier wegfallen. */}
      {aktuell && (
        <Druckkopf
          dokumentart="Gefahrenbewertung"
          titel={gefahrengebietName(aktuell.label, aktuell.id)}
          einsatz={einsatz}
          sichtbarkeit="druck"
          zeilen={[
            { etikett: 'Warnstufe', wert: warnstufeFlaeche[aktuell.hoechste_warnstufe].label },
            { etikett: 'Beurteilung', wert: beurteilungText(aktuell, zeitpunkt) },
          ]}
        />
      )}
      {blatt}
    </div>
  );
}
