import { Button, Drawer, Typography } from 'antd';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { GefahrBewertung, Gefahrentyp, Schutzobjekt } from '../../api/types';
import type { BewertungEingabe } from '../../api/gefahren';
import {
  MetaZeile,
  NUR_VORLESER,
  Segmentleiste,
  Stapel,
  Status,
  useRollen,
} from '../../components/instrument';
import { STATUS_MASSE } from '../../components/instrument/Status';
import { IconChevronRechts } from '../../icons';
import { warnstufeBalkenFarbe, warnstufeFlaeche, warnstufeKarte } from '../../theme/statusFarben';
import {
  GEFAHRENTYPEN_ALPHABETISCH,
  SCHUTZOBJEKTE,
  WARNSTUFEN,
  kombinationGueltig,
} from './gefahrenSchema';
import { hatErlaeuterung, zellTitel } from './erlaeuterungen';
import { SPALTENKOPF, ZELLE_LAEDT, zellSchluessel, zellStufe } from './matrixZelle';
import './gefahrenListe.css';

const RANG = new Map(WARNSTUFEN.map((w, i) => [w.wert, i]));

const gueltigeObjekte = (typ: Gefahrentyp) =>
  SCHUTZOBJEKTE.filter((o) => kombinationGueltig(typ, o.wert));

interface GefahrenListeProps {
  matrix: readonly GefahrBewertung[];
  darfSchreiben: boolean;
  laedt: boolean;
  /** Die Zelle, deren PUT unterwegs ist (`zellSchluessel`). */
  laufendeZelle: string | null;
  onSetzen: (daten: BewertungEingabe) => void;
  onErlaeutern: (typ: Gefahrentyp, objekt: Schutzobjekt) => void;
  /** Zelle, die ein Tipp in „Erläuterungen“ ohne Schreibrecht hervorhebt; hier ihre Zeile. */
  hervorgehoben: string | null;
  /**
   * Der Dialog „Erläuterung“. Er hängt im offenen Blatt, sonst läge er beim zweiten Öffnen darunter:
   * antd stapelt nach der Folge, in der die Hüllen zum ersten Mal aufgingen.
   */
  dialog: ReactNode;
}

/**
 * Die Gefahrenmatrix am Handy im neuen Rahmen (nj8658vv): je Gefahr eine Zeile mit den betroffenen
 * Schutzgütern, höchste Stufe zuerst. Ein Druck öffnet ein Blatt mit allen Stufen, der zweite
 * setzt eine, so viele Griffe wie im Raster (Zelle, Stufe). Das Blatt bleibt für das nächste Schutzgut
 * offen und liest den Stand aus `matrix`.
 */
export default function GefahrenListe({
  matrix,
  darfSchreiben,
  laedt,
  laufendeZelle,
  onSetzen,
  onErlaeutern,
  hervorgehoben,
  dialog,
}: GefahrenListeProps) {
  const { token, rollen } = useRollen();
  const wurzel = useRef<HTMLUListElement>(null);
  const [isOffen, setIsOffen] = useState(false);
  /** Bleibt beim Schließen stehen, sonst leerte sich das Blatt, während es hinausfährt. */
  const [gewaehlt, setGewaehlt] = useState<Gefahrentyp | null>(null);

  useEffect(() => {
    if (hervorgehoben == null) return;
    wurzel.current
      ?.querySelector<HTMLElement>('[data-hervorgehoben="true"]')
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [hervorgehoben]);

  const zelleVon = (typ: Gefahrentyp, objekt: Schutzobjekt) =>
    matrix.find((m) => m.gefahrentyp === typ && m.schutzobjekt === objekt);

  const zeile = ({ wert: typ, label }: (typeof GEFAHRENTYPEN_ALPHABETISCH)[number]) => {
    const zellen = gueltigeObjekte(typ).map((o) => ({
      objekt: o.wert,
      zelle: zelleVon(typ, o.wert),
    }));
    const betroffen = zellen
      .map(({ objekt, zelle }) => ({ objekt, stufe: zellStufe(zelle) }))
      .filter(({ stufe }) => stufe !== 'keine')
      // Stabil: Gleiche Stufen bleiben in der Spaltenfolge des Rasters.
      .sort((a, b) => RANG.get(b.stufe)! - RANG.get(a.stufe)!);
    const hoechste = laedt ? undefined : (betroffen[0]?.stufe ?? 'keine');
    const mitErlaeuterung = zellen.some(({ zelle }) => zelle != null && hatErlaeuterung(zelle));
    const speichert = zellen.some(({ objekt }) => zellSchluessel(typ, objekt) === laufendeZelle);
    const isHervorgehoben = zellen.some(
      ({ objekt }) => zellSchluessel(typ, objekt) === hervorgehoben,
    );
    const zusatz = [mitErlaeuterung && 'mit Erläuterung', speichert && 'speichert'].filter(Boolean);
    const inhalt = (
      <>
        <span style={{ flex: '1 1 auto', minWidth: 0 }}>
          <strong style={{ display: 'block' }}>{label}</strong>
          <span
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              columnGap: token.marginSM,
              // So hoch wie ein Etikett, auch beim Laden: Die Zeile wächst dann nicht, wenn eines kommt.
              minHeight: STATUS_MASSE.normal.hoehe,
              color: rollen.text2,
            }}
          >
            {laedt && ZELLE_LAEDT.label}
            {hoechste === 'keine' && warnstufeFlaeche.keine.label}
            {!laedt &&
              betroffen.map(({ objekt, stufe }, i) => {
                const { rolle, label: wort } = warnstufeKarte[stufe];
                return (
                  <span key={objekt}>
                    {i > 0 && <span style={NUR_VORLESER}>, </span>}
                    <Status
                      darstellung={{ rolle, label: `${SPALTENKOPF[objekt].kurz} ${wort}` }}
                      // Das Zeichen für „achtung“ ist ein stehender Balken; das Wort reicht.
                      form={rolle === 'alarm' ? 'dreieck' : null}
                      // Nur die höchste Stufe trägt die Fläche, die übrigen Zeichen und Wort.
                      style={
                        stufe === hoechste
                          ? undefined
                          : { background: 'transparent', paddingInline: 0 }
                      }
                    />
                  </span>
                );
              })}
            {zusatz.length > 0 && (
              <span>
                {betroffen.length > 0 && <span style={NUR_VORLESER}>, </span>}
                {zusatz.join(' · ')}
              </span>
            )}
          </span>
        </span>
        {darfSchreiben && (
          <span aria-hidden="true" style={{ display: 'inline-flex', flex: '0 0 auto' }}>
            <IconChevronRechts size={16} />
          </span>
        )}
      </>
    );
    const attribute = {
      className: 'gefahren-zeile',
      'data-lfh': 'gefahren-zeile',
      'data-gefahr': typ,
      'data-warnstufe': hoechste,
      'data-hervorgehoben': isHervorgehoben ? 'true' : undefined,
      style: {
        display: 'flex',
        alignItems: 'center',
        gap: token.marginXS,
        minHeight: token.controlHeight,
        padding: `${token.paddingXXS}px ${token.paddingSM}px`,
        ...(isHervorgehoben ? { boxShadow: `inset 0 0 0 2px ${rollen.bedien}` } : {}),
      } satisfies CSSProperties,
    };
    return (
      <li key={typ} style={{ borderBlockEnd: `1px solid ${rollen.linie}` }}>
        {darfSchreiben ? (
          <button
            type="button"
            {...attribute}
            disabled={laedt}
            aria-haspopup="dialog"
            onClick={() => {
              setGewaehlt(typ);
              setIsOffen(true);
            }}
          >
            {inhalt}
          </button>
        ) : (
          <div {...attribute}>{inhalt}</div>
        )}
      </li>
    );
  };

  const label = GEFAHRENTYPEN_ALPHABETISCH.find((g) => g.wert === gewaehlt)?.label;

  return (
    <>
      <ul
        ref={wurzel}
        aria-label="Bewertung je Gefahr"
        style={{
          listStyle: 'none',
          margin: 0,
          padding: 0,
          borderBlockStart: `1px solid ${rollen.linie}`,
        }}
      >
        {GEFAHRENTYPEN_ALPHABETISCH.map(zeile)}
      </ul>
      {!isOffen && dialog}
      <Drawer
        open={isOffen}
        onClose={() => setIsOffen(false)}
        placement="bottom"
        size="auto"
        title={`Bewertung ${label ?? ''}`}
        destroyOnHidden
        // Bis zu fünf Schutzgüter sind höher als ein kleiner Schirm: Ohne Deckel stünde der Anfang über dem
        // oberen Rand, statt dass der Inhalt rollt.
        styles={{ section: { maxHeight: '100dvh' }, body: { paddingBlock: token.paddingSM } }}
      >
        {gewaehlt && (
          <Stapel abstand="sm">
            {gueltigeObjekte(gewaehlt).map((o) => {
              const zelle = zelleVon(gewaehlt, o.wert);
              const stufe = zellStufe(zelle);
              const speichert = zellSchluessel(gewaehlt, o.wert) === laufendeZelle;
              const titel = zellTitel(gewaehlt, o.wert);
              const { icon: Icon } = SPALTENKOPF[o.wert];
              return (
                <div key={o.wert}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: token.marginXS,
                      minHeight: token.controlHeight,
                      // „Erläuterung …“ und die Stufen darunter sind zwei Ziele.
                      marginBlockEnd: token.marginSM,
                    }}
                  >
                    <Icon aria-hidden size={16} />
                    <strong>{o.label}</strong>
                    {speichert && (
                      <MetaZeile>
                        <MetaZeile.Teil>speichert …</MetaZeile.Teil>
                      </MetaZeile>
                    )}
                    <Button
                      type="text"
                      aria-label={`Erläuterung … zu ${titel}`}
                      style={{ marginInlineStart: 'auto' }}
                      onClick={() => onErlaeutern(gewaehlt, o.wert)}
                    >
                      Erläuterung …
                    </Button>
                  </div>
                  <Segmentleiste
                    beschriftung={titel}
                    // Jede Wahl speichert sofort: Ein Pfeil darf im Vorbeigehen keine Stufe setzen.
                    aktivierung="manuell"
                    optionen={WARNSTUFEN.map((w) => ({
                      wert: w.wert,
                      label: w.label,
                      punkt: warnstufeBalkenFarbe(w.wert, token) ?? undefined,
                      gesperrt: speichert ? 'wird gespeichert' : undefined,
                    }))}
                    wert={stufe}
                    onWechsel={(warnstufe) => {
                      if (warnstufe === stufe) return;
                      onSetzen({
                        gefahrentyp: gewaehlt,
                        schutzobjekt: o.wert,
                        warnstufe,
                        beschreibung: zelle?.beschreibung ?? null,
                        gemeldet_von: zelle?.gemeldet_von ?? null,
                      });
                    }}
                  />
                  {zelle && hatErlaeuterung(zelle) && (
                    <Typography.Paragraph
                      type="secondary"
                      style={{ margin: `${token.marginXXS}px 0 0`, whiteSpace: 'pre-line' }}
                    >
                      {zelle.beschreibung?.trim()}
                    </Typography.Paragraph>
                  )}
                </div>
              );
            })}
          </Stapel>
        )}
        {isOffen && dialog}
      </Drawer>
    </>
  );
}
