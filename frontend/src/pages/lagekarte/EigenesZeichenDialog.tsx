/**
 * Baukasten „Eigenes Zeichen“ (LLH-2578, Entwurf
 * `docs/superpowers/specs/2026-12-12-t2c1osq9-baukasten-eigenes-zeichen-design.md`): der seltene Weg
 * zu einem Zeichen ohne Katalogwort. Er fragt in Wörtern, in der Reihenfolge einer Führungskraft
 * (Was ist es? · Aufgabe · Organisation · Stärke, dazu „Mehr“), und beginnt bei einer Vorlage.
 *
 * Der Entwurf ist immer eine `AnySpec`; die Schritte lesen ihren Stand aus ihr (`baukasten.ts`),
 * nie aus eigenem Zustand. Angeboten wird nur, was zeichnet (Wächter in `baukasten.test.ts`); ein
 * Schritt ohne Angebot fehlt ganz. Ein zweiter Tipp auf den gewählten Knopf hebt ihn auf.
 *
 * Ein Dialog, drei Zwecke: `setzen` (Stempeln), `hier` (Setzen am Punkt), `tauschen` (Übernehmen).
 * Kein `<Form>`: der Hauptknopf und Enter melden `onFertig`, der Aufrufer schließt.
 */
import { useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Button, Checkbox, Collapse, Input, Modal } from 'antd';
import { serializeAnySpec } from '@einsatzzeichen/core/exact';
import type { AnySpec } from '@einsatzzeichen/schema';
import { MASKE_HAELT_FOKUS } from '../../components/maskeHaeltFokus';
import { Select } from '../../components/Select';
import { useViewport } from '../../components/useViewport';
import {
  Knopfreihe,
  Segmentleiste,
  Stapel,
  Textstufe,
  monoStil,
  useRollen,
} from '../../components/instrument';
import type { SegmentOption } from '../../components/instrument/Segmentleiste';
import { freiesZeichen } from '../../zeichen/freiesZeichen';
import { katalogEintraegeZu } from '../../zeichen/wortkatalog';
import {
  ARTEN,
  FAHRZEUGE,
  aufgabeOptionen,
  aufgabeVon,
  artVon,
  baukastenName,
  boxSymbolOptionen,
  boxSymbolVon,
  fahrzeugVon,
  farbOptionen,
  farbeVon,
  funktionOptionen,
  funktionVon,
  grundformOptionen,
  grundformVon,
  mitArt,
  mitAufgabe,
  mitBoxSymbol,
  mitFahrzeug,
  mitFarbe,
  mitFunktion,
  mitGrundform,
  mitOrganisation,
  mitStaerke,
  mitZustand,
  organisationOptionen,
  organisationVon,
  staerkeOptionen,
  staerkeVon,
  zustandOptionen,
  zustandVon,
  type Art,
  type BaukastenOption,
} from './baukasten';
import { Farbfeld, Raster, ZeichenAufPlatte, type RasterEintrag } from './zeichenKachel';
import { leseEntwurf, mitSymbol, symbolOptionen, symbolVon } from './zeichenWahl';

export type EigenesZeichenZweck = 'setzen' | 'hier' | 'tauschen';

export interface EigenesZeichenDialogProps {
  offen: boolean;
  /** Startzeichen (`serializeAnySpec`): Katalogtreffer, gespeichertes Zeichen; `null` = leer. */
  vorlage: string | null;
  zweck: EigenesZeichenZweck;
  /** Woher das Öffnen kam: per Finger kein Fokus ins Suchfeld (die Tastatur klappte hoch). */
  quelle: 'maus' | 'touch';
  /**
   * Zeigt „in der Schnellwahl anheften“ (LLH-2577 liefert die Ablage). Vorgewählt, außer beim
   * Tauschen: wer tauscht, korrigiert meist ein Einzelstück.
   */
  anheftbar?: boolean;
  onFertig: (zeichenSpec: string, optionen: { anheften: boolean }) => void;
  onAbbrechen: () => void;
}

const HAUPTKNOPF: Record<EigenesZeichenZweck, string> = {
  setzen: 'Stempeln',
  hier: 'Setzen',
  tauschen: 'Übernehmen',
};

/** Ohne Organisation; entfernt das Feld. */
const KEINE = 'keine';
/** Kein Knopf der Reihe ist gewählt (eine Grundform aus „Mehr“, noch keine Wahl). */
const OHNE_WAHL = '';
/** Höchstens so viele Suchtreffer als Knöpfe; genauer tippen grenzt ein. */
const TREFFER_MAX = 12;
const VORSCHAU_BILD = 96;
const VORSCHAU_BILD_SCHMAL = 56;

const segmente = (optionen: readonly BaukastenOption[]): SegmentOption<string>[] =>
  optionen.map((o) => ({ wert: o.wert, label: o.label, ...(o.name ? { name: o.name } : {}) }));

const auswahl = (optionen: readonly BaukastenOption[]) =>
  optionen.map((o) => ({ value: o.wert, label: o.label }));

function startEntwurf(vorlage: string | null): AnySpec | null {
  return vorlage ? leseEntwurf(vorlage) : null;
}

export default function EigenesZeichenDialog({
  offen,
  vorlage,
  zweck,
  quelle,
  anheftbar = false,
  onFertig,
  onAbbrechen,
}: EigenesZeichenDialogProps) {
  const { token, rollen } = useRollen();
  const { istSchmal } = useViewport();

  const [entwurf, setEntwurf] = useState<AnySpec | null>(() => startEntwurf(vorlage));
  /** „nur Symbol“ gewählt, aber noch kein Symbol: der Entwurf ist dann noch `null`. */
  const [nurSymbol, setNurSymbol] = useState(false);
  const [anheften, setAnheften] = useState(zweck !== 'tauschen');
  const [aufgabeSuche, setAufgabeSuche] = useState('');
  // Jedes Öffnen beginnt bei der Vorlage (Zustand im Render nachgeführt, kein Effekt).
  const [geoeffnet, setGeoeffnet] = useState<{ offen: boolean; vorlage: string | null }>({
    offen,
    vorlage,
  });
  if (geoeffnet.offen !== offen || (offen && geoeffnet.vorlage !== vorlage)) {
    setGeoeffnet({ offen, vorlage });
    if (offen) {
      setEntwurf(startEntwurf(vorlage));
      setNurSymbol(false);
      setAnheften(zweck !== 'tauschen');
      setAufgabeSuche('');
    }
  }

  const zeichenSpec = entwurf ? serializeAnySpec(entwurf) : null;
  const art: Art | null = artVon(entwurf) ?? (nurSymbol ? 'symbol' : null);
  const istKoerper = entwurf != null && art !== 'symbol';

  const vorschau = useMemo(
    () => (zeichenSpec ? freiesZeichen({ zeichen_spec: zeichenSpec }).drawing : null),
    [zeichenSpec],
  );
  const vorlageEintrag = useMemo(() => katalogEintraegeZu(vorlage)[0] ?? null, [vorlage]);

  const fertig = () => {
    // Nach dem Schließen (Tastenwiederholung während der Ausblendung) nichts zweimal melden.
    if (offen && zeichenSpec) onFertig(zeichenSpec, { anheften: anheftbar && anheften });
  };

  // --- Schritt 1 -------------------------------------------------------------------------------
  const waehleArt = (neu: Art) => {
    if (neu === art) {
      // Zweiter Tipp: zurück auf „noch nichts gewählt“.
      setEntwurf(null);
      setNurSymbol(false);
      return;
    }
    setNurSymbol(neu === 'symbol');
    setEntwurf(mitArt(entwurf, neu));
  };

  // --- Schritt 2 -------------------------------------------------------------------------------
  const funktionen = useMemo(
    () => (art === 'fuehrung' ? funktionOptionen(entwurf) : []),
    [art, entwurf],
  );
  const aufgaben = useMemo(
    () => (istKoerper && art !== 'fuehrung' ? aufgabeOptionen(entwurf) : []),
    [art, entwurf, istKoerper],
  );
  const aufgabe = aufgabeVon(entwurf);
  const aufgabeKnoepfe = useMemo(() => {
    const begriff = aufgabeSuche.trim().toLowerCase();
    const sichtbar = begriff
      ? aufgaben
          .filter((o) =>
            [o.label, o.name ?? '', o.suche].some((t) => t.toLowerCase().includes(begriff)),
          )
          .slice(0, TREFFER_MAX)
      : aufgaben.filter((o) => o.haeufig);
    // Ein gewählter Treffer bleibt stehen, auch wenn er nicht zu den häufigen gehört.
    const gewaehlt = aufgaben.find((o) => o.wert === aufgabe);
    return gewaehlt && !sichtbar.includes(gewaehlt) ? [...sichtbar, gewaehlt] : sichtbar;
  }, [aufgaben, aufgabeSuche, aufgabe]);

  const symbolEintraege = useMemo<RasterEintrag[]>(
    () => (art === 'symbol' ? symbolOptionen(null) : []),
    [art],
  );

  // --- Schritt 3 und 4 -------------------------------------------------------------------------
  const organisationen = useMemo(
    () => (istKoerper ? organisationOptionen(entwurf) : []),
    [entwurf, istKoerper],
  );
  const staerken = useMemo(
    () => (istKoerper ? staerkeOptionen(entwurf) : []),
    [entwurf, istKoerper],
  );

  // --- Mehr ------------------------------------------------------------------------------------
  const zustaende = useMemo(
    () => (istKoerper ? zustandOptionen(entwurf) : []),
    [entwurf, istKoerper],
  );
  const farben = useMemo(() => (istKoerper ? farbOptionen(entwurf) : []), [entwurf, istKoerper]);
  const boxSymbole = useMemo(
    () => (istKoerper ? boxSymbolOptionen(entwurf) : []),
    [entwurf, istKoerper],
  );
  const grundformen = useMemo(() => grundformOptionen(), []);

  /** Wechsel mit Aufheben: derselbe Wert ein zweites Mal setzt `null`. */
  const umschalten =
    (
      aktuell: string | null,
      setze: (spec: AnySpec | null, wert: string | null) => AnySpec | null,
    ) =>
    (wert: string) =>
      setEntwurf(setze(entwurf, wert === aktuell ? null : wert));

  /**
   * Enter drückt den Hauptknopf, solange ein Zeichen steht. Ausnahmen: Wortknöpfe wählen sich selbst
   * (Pfeile wandern nur, `aktivierung="manuell"`, damit Blättern den Entwurf nicht umbaut), Enter in
   * der Aufgabensuche nimmt den ersten Treffer, Auswahllisten und Symbol-Raster haben ihr eigenes.
   */
  const aufTaste = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Enter' || e.defaultPrevented) return;
    const ziel = e.target as HTMLElement;
    if (
      ziel.closest(
        '.ant-select, .ant-collapse-header, [role="radio"], [data-lfh="baukasten-symbol"]',
      )
    )
      return;
    if (ziel instanceof HTMLInputElement && ziel.type === 'checkbox') return;
    e.preventDefault();
    if (ziel.closest('[data-lfh="aufgabe-suche"]') && aufgabeSuche.trim()) {
      const erster = aufgabeKnoepfe.find((o) => o.wert !== aufgabe) ?? aufgabeKnoepfe[0];
      if (erster && erster.wert !== aufgabe) setEntwurf(mitAufgabe(entwurf, erster.wert));
      return;
    }
    fertig();
  };

  const bild = istSchmal ? VORSCHAU_BILD_SCHMAL : VORSCHAU_BILD;
  const vorschauFlaeche = (
    <div
      data-lfh="baukasten-vorschau"
      style={{
        display: 'flex',
        flexDirection: istSchmal ? 'row' : 'column',
        alignItems: istSchmal ? 'center' : 'flex-start',
        gap: token.marginSM,
        // rahmen-oben: frei — klebt im Scrollbereich des Dialogs, nicht im Dokument.
        ...(istSchmal
          ? {
              position: 'sticky',
              top: 0,
              zIndex: 1,
              background: token.colorBgElevated,
              paddingBlock: token.paddingXS,
              borderBottom: `1px solid ${rollen.linie}`,
            }
          : {}),
      }}
    >
      <span
        style={{
          width: bild,
          height: bild,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          border: `1px solid ${rollen.linie}`,
          flex: 'none',
        }}
      >
        {vorschau ? (
          <ZeichenAufPlatte drawing={vorschau} size={bild - 8} />
        ) : (
          <Textstufe ton="gedaempft">?</Textstufe>
        )}
      </span>
      <Textstufe als="p" ton={entwurf ? 'text' : 'gedaempft'}>
        {entwurf ? baukastenName(entwurf) : 'Was ist es?'}
      </Textstufe>
    </div>
  );

  const schritt = (nummer: number, titel: string, inhalt: ReactNode) => (
    <section aria-label={titel}>
      <Stapel abstand="xs">
        <Textstufe als="h3" stufe="augenbraue">
          <span style={{ ...monoStil, marginInlineEnd: token.marginXS }}>{nummer}</span>
          {titel}
        </Textstufe>
        {inhalt}
      </Stapel>
    </section>
  );

  const funktion = funktionVon(entwurf);
  const organisation = organisationVon(entwurf);
  const staerke = staerkeVon(entwurf);

  return (
    <Modal
      open={offen}
      title="Eigenes Zeichen"
      width={820}
      onCancel={onAbbrechen}
      // Ein Tipp neben den Dialog verwirft den Entwurf nicht (LLH-2010, „Erfassungs-Norm“).
      mask={{ closable: false }}
      wrapProps={MASKE_HAELT_FOKUS}
      destroyOnHidden
      footer={
        <Knopfreihe fuss>
          {anheftbar ? (
            <Checkbox
              checked={anheften}
              onChange={(e) => setAnheften(e.target.checked)}
              style={{ marginInlineEnd: 'auto', alignSelf: 'center' }}
            >
              in der Schnellwahl anheften
            </Checkbox>
          ) : null}
          <Button onClick={onAbbrechen}>Abbrechen</Button>
          {/* Ohne Zeichen (noch keine Art, „nur Symbol“ ohne Symbol) gesperrt. */}
          <Button type="primary" disabled={!zeichenSpec} onClick={fertig}>
            {HAUPTKNOPF[zweck]}
          </Button>
        </Knopfreihe>
      }
    >
      <div
        data-lfh="baukasten"
        onKeyDown={aufTaste}
        style={{
          display: 'grid',
          gridTemplateColumns: istSchmal ? 'minmax(0, 1fr)' : '180px minmax(0, 1fr)',
          gap: token.marginLG,
          alignItems: 'start',
        }}
      >
        {vorschauFlaeche}
        <Stapel abstand="md">
          {vorlageEintrag ? (
            <Textstufe ton="gedaempft">
              Vorlage: {vorlageEintrag.name} ({vorlageEintrag.kuerzel})
            </Textstufe>
          ) : null}

          {schritt(
            1,
            'Was ist es?',
            <Stapel abstand="xs">
              <Segmentleiste
                aktivierung="manuell"
                beschriftung="Was ist es?"
                optionen={segmente(ARTEN)}
                wert={art ?? OHNE_WAHL}
                onWechsel={(w) => waehleArt(w as Art)}
              />
              {art === 'fahrzeug' ? (
                <Segmentleiste
                  aktivierung="manuell"
                  beschriftung="Fahrzeug"
                  optionen={segmente(FAHRZEUGE)}
                  wert={fahrzeugVon(entwurf) ?? OHNE_WAHL}
                  onWechsel={(w) => setEntwurf(mitFahrzeug(entwurf, w))}
                />
              ) : null}
            </Stapel>,
          )}

          {art === 'fuehrung' && funktionen.length > 0
            ? schritt(
                2,
                'Funktion',
                <Segmentleiste
                  aktivierung="manuell"
                  beschriftung="Funktion"
                  optionen={segmente(funktionen)}
                  wert={funktion ?? OHNE_WAHL}
                  onWechsel={umschalten(funktion, mitFunktion)}
                />,
              )
            : null}

          {art === 'symbol'
            ? schritt(
                2,
                'Symbol',
                <div data-lfh="baukasten-symbol">
                  <Raster
                    gruppenName="Symbol"
                    suchName="Symbol suchen"
                    autoFocus={quelle === 'maus'}
                    eintraege={symbolEintraege}
                    gewaehlt={entwurf ? symbolVon(entwurf) : null}
                    onWaehle={(id) => setEntwurf(mitSymbol(null, id))}
                    onWaehleUndSende={(id) => {
                      const spec = mitSymbol(null, id);
                      setEntwurf(spec);
                      if (spec)
                        onFertig(serializeAnySpec(spec), { anheften: anheftbar && anheften });
                    }}
                  />
                </div>,
              )
            : null}

          {aufgaben.length > 0
            ? schritt(
                2,
                'Aufgabe',
                <Stapel abstand="xs">
                  <Input
                    data-lfh="aufgabe-suche"
                    aria-label="Aufgabe suchen"
                    placeholder="Aufgabe suchen"
                    allowClear
                    autoFocus={quelle === 'maus' && entwurf != null}
                    value={aufgabeSuche}
                    onChange={(e) => setAufgabeSuche(e.target.value)}
                  />
                  {aufgabeKnoepfe.length > 0 ? (
                    <Segmentleiste
                      aktivierung="manuell"
                      beschriftung="Aufgabe"
                      optionen={segmente(aufgabeKnoepfe)}
                      wert={aufgabe ?? OHNE_WAHL}
                      onWechsel={umschalten(aufgabe, mitAufgabe)}
                    />
                  ) : (
                    <Textstufe ton="gedaempft">Keine Aufgabe gefunden</Textstufe>
                  )}
                </Stapel>,
              )
            : null}

          {organisationen.length > 0
            ? schritt(
                3,
                'Organisation',
                <Segmentleiste
                  aktivierung="manuell"
                  beschriftung="Organisation"
                  optionen={[...segmente(organisationen), { wert: KEINE, label: 'keine' }]}
                  wert={organisation ?? KEINE}
                  onWechsel={(w) =>
                    setEntwurf(
                      mitOrganisation(entwurf, w === KEINE || w === organisation ? null : w),
                    )
                  }
                />,
              )
            : null}

          {staerken.length > 0
            ? schritt(
                4,
                'Stärke',
                <Segmentleiste
                  aktivierung="manuell"
                  beschriftung="Stärke"
                  optionen={segmente(staerken)}
                  wert={staerke ?? OHNE_WAHL}
                  onWechsel={umschalten(staerke, mitStaerke)}
                />,
              )
            : null}

          {art !== 'symbol' ? (
            <Collapse
              ghost
              items={[
                {
                  key: 'mehr',
                  label: 'Mehr: Zustand, Farbe, freies Symbol, Grundform',
                  children: (
                    <Stapel abstand="sm">
                      {zustaende.length > 0 ? (
                        <Select
                          aria-label="Zustand"
                          allowClear
                          placeholder="Zustand"
                          value={zustandVon(entwurf) ?? undefined}
                          options={auswahl(zustaende)}
                          onChange={(v?: string) => setEntwurf(mitZustand(entwurf, v ?? null))}
                        />
                      ) : null}
                      {farben.length > 0 ? (
                        <Select
                          aria-label="Farbe"
                          allowClear
                          placeholder="Farbe"
                          value={farbeVon(entwurf) ?? undefined}
                          options={farben.map((f) => ({
                            value: f.wert,
                            label: f.label,
                            farbe: f.farbe,
                          }))}
                          optionRender={(o) => (
                            <span>
                              <Farbfeld farbe={o.data.farbe} rand={rollen.steuerRahmen} />
                              {o.data.label}
                            </span>
                          )}
                          onChange={(v?: string) => setEntwurf(mitFarbe(entwurf, v ?? null))}
                        />
                      ) : null}
                      {boxSymbole.length > 0 ? (
                        <Select
                          aria-label="Freies Symbol"
                          allowClear
                          placeholder="Freies Symbol"
                          value={boxSymbolVon(entwurf) ?? undefined}
                          options={auswahl(boxSymbole)}
                          onChange={(v?: string) => setEntwurf(mitBoxSymbol(entwurf, v ?? null))}
                        />
                      ) : null}
                      <Select
                        aria-label="Grundform"
                        placeholder="Grundform"
                        value={grundformVon(entwurf) ?? undefined}
                        options={auswahl(grundformen)}
                        onChange={(v: string) => {
                          setNurSymbol(false);
                          setEntwurf(mitGrundform(entwurf, v));
                        }}
                      />
                    </Stapel>
                  ),
                },
              ]}
            />
          ) : null}
        </Stapel>
      </div>
    </Modal>
  );
}
