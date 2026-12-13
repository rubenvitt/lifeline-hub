import { Button, Input, Popconfirm } from 'antd';
import { useEffect, useRef, useState } from 'react';
import { parseAnySpec, serializeAnySpec } from '@einsatzzeichen/core/exact';
import type { FreiesZeichen, FreiesZeichenPatch, KartenAnsicht } from '../../api/types';
import KartenDetailCard from './KartenDetailCard';
import EigenesZeichenDialog from './EigenesZeichenDialog';
import { ZeichenAufPlatte } from './zeichenKachel';
import AnsichtZuordnung from './AnsichtZuordnung';
import { Datenfeld, Datenraster, Stapel, useRollen } from '../../components/instrument';
import {
  ALT_FELDER,
  altform,
  freiesZeichen,
  fuellfarbe,
  type FreiesZeichenEingabe,
} from '../../zeichen/freiesZeichen';
import { ZEICHEN_KARTEN_PX } from './markerIcons';
import { zeichenTeile } from './zeichenWahl';

export interface FreiesZeichenInspectorProps {
  zeichen: FreiesZeichen;
  darfSchreiben: boolean;
  onSchliessen: () => void;
  /** Zeichen und Bezeichnung als Ganzes (lat/lon unveränderbar in v1). */
  onAendern: (spec: FreiesZeichenPatch) => void;
  onLoeschen: () => void;
  ansichten: KartenAnsicht[];
  onVerschieben: (ansichtId: number | null) => void;
}

function eingabe(z: FreiesZeichen): FreiesZeichenEingabe {
  return {
    zeichen_spec: z.zeichen_spec,
    grundzeichen: z.grundzeichen,
    organisation: z.organisation,
    fachaufgabe: z.fachaufgabe,
    symbol: z.symbol,
    einheit: z.einheit,
    funktion: z.funktion,
    farbe: z.farbe,
  };
}

/**
 * Das gespeicherte Zeichen als Vorlage des Baukastens (LFH-836, design.md D5): eine lesbare Spec
 * so, wie sie gespeichert ist (kanonisch), sonst die wirksame Spec des Leseadapters. Eine Altzeile
 * wird so erst beim Tauschen als Zeichenbeschreibung gespeichert; eine Umbenennung sendet nur die
 * Bezeichnung und lässt Alt-Kennung, Alt-Farbe und unlesbare Specs stehen (LFH-836 Review).
 */
function vorlageVon(z: FreiesZeichen): string {
  if (z.zeichen_spec) {
    try {
      return serializeAnySpec(parseAnySpec(z.zeichen_spec));
    } catch {
      // Unlesbar: wie eine Altzeile über den Adapter.
    }
  }
  return serializeAnySpec(freiesZeichen(eingabe(z)).spec);
}

/**
 * Die Alt-Kennung eines Altzeichens (`gefahr · abc · #cc0000`), sonst `null` — aus der Hülle einer
 * Altzeile (LLH-1160) wie aus den Feldern eines Lage-Snapshots von vorher.
 */
function altKennung(z: FreiesZeichen): string | null {
  const alt = altform(eingabe(z));
  if (!alt) return null;
  const teile = ALT_FELDER.map((f) => alt[f]).filter((w): w is string => !!w);
  return teile.length > 0 ? teile.join(' · ') : null;
}

/**
 * Detail-Inspector eines freien taktischen Zeichens. Schreibend: die Bezeichnung als Feld (beim
 * Verlassen und mit Enter übernommen) und „Zeichen tauschen …“, das den Baukasten „Eigenes Zeichen“
 * mit dem Zeichen als Vorlage öffnet (LLH-2578); Bezeichnung und Ort bleiben dabei. Read-only: die
 * Werte. Die Symbolkachel zeigt das Zeichen, wie die Bibliothek es zeichnet. Der Parent hält ihn
 * per `key={zeichen.id}` je Record frisch.
 */
export default function FreiesZeichenInspector({
  zeichen,
  darfSchreiben,
  onSchliessen,
  onAendern,
  onLoeschen,
  ansichten,
  onVerschieben,
}: FreiesZeichenInspectorProps) {
  const { rollen } = useRollen();
  // Die Vorlage gilt ab dem Öffnen: ein fremder Serverstand verwürfe sonst still die eigenen Griffe.
  const [tauschen, setTauschen] = useState<{ quelle: 'maus' | 'touch'; vorlage: string } | null>(
    null,
  );
  const tauschQuelle = useRef<'maus' | 'touch'>('maus');

  /**
   * Die Bezeichnung ist kontrolliert, mit eigenem Tipp-Merker: das Feld folgt dem Serverstand,
   * solange nicht getippt wird, und übernommen wird nur Getipptes. Ein `defaultValue` zeigte nach
   * einer fremden Änderung den alten Namen und schriebe ihn beim Verlassen zurück. Nach dem
   * Übernehmen bleibt der eigene Wortlaut stehen, bis ein neuer Serverstand kommt — sonst spränge
   * das Feld bis zum Echo auf den alten Namen zurück.
   */
  const serverLabel = zeichen.label ?? '';
  const [bezeichnung, setBezeichnung] = useState(serverLabel);
  const [tipp, setTipp] = useState<'ruht' | 'tippt' | 'gesendet'>('ruht');
  const [gesehenesLabel, setGesehenesLabel] = useState(serverLabel);
  if (gesehenesLabel !== serverLabel) {
    setGesehenesLabel(serverLabel);
    if (tipp === 'gesendet') setTipp('ruht');
  }
  if (tipp === 'ruht' && bezeichnung !== serverLabel) setBezeichnung(serverLabel);

  const onAendernRef = useRef(onAendern);
  /** Getipptes, das beim Abbau (Inspector zu, ohne das Feld zu verlassen) noch raus muss. */
  const offen = useRef<string | null>(null);
  const serverLabelRef = useRef(serverLabel);
  useEffect(() => {
    onAendernRef.current = onAendern;
    serverLabelRef.current = serverLabel;
    offen.current = tipp === 'tippt' ? bezeichnung : null;
  });
  /** Sendet die Bezeichnung, wenn sie sich vom Serverstand unterscheidet; meldet, ob gesendet. */
  const sendeBezeichnung = (roh: string): boolean => {
    const label = roh.trim() || null;
    if ((label ?? '') === serverLabelRef.current) return false;
    onAendernRef.current({ label });
    return true;
  };
  const bezeichnungUebernehmen = () => {
    if (tipp !== 'tippt') return;
    offen.current = null;
    setTipp(sendeBezeichnung(bezeichnung) ? 'gesendet' : 'ruht');
  };
  // Beim Abbau nachholen, was getippt, aber nicht übernommen ist. Leere Deps: läuft einmal beim
  // Abbau und liest über Refs.
  useEffect(
    () => () => {
      if (offen.current != null) sendeBezeichnung(offen.current);
    },
    [],
  );

  const titel = zeichen.label?.trim() ? zeichen.label : 'Taktisches Zeichen';
  const bild = freiesZeichen(eingabe(zeichen));
  const alt = altKennung(zeichen);
  const vorlage = vorlageVon(zeichen);

  return (
    <KartenDetailCard
      titel={titel}
      akzentFarbe={
        // Mit Füllung deren Palettenfarbe; ohne eine Textrolle: die Kartentinte verschwände auf dem
        // dunklen Paneel (LFH-797, Spec `lagekarte-taktische-zeichen`).
        fuellfarbe(bild.spec) ?? rollen.text2
      }
      kachel={<ZeichenAufPlatte drawing={bild.drawing} size={ZEICHEN_KARTEN_PX} />}
      unterzeile={
        bild.vereinfacht ? (
          <span data-lfh="zeichen-vereinfacht">
            vereinfacht dargestellt{alt ? ` · ${alt}` : ''}
          </span>
        ) : undefined
      }
      onSchliessen={onSchliessen}
    >
      {darfSchreiben ? (
        <Stapel abstand="xs">
          <Input
            aria-label="Bezeichnung"
            placeholder="Bezeichnung"
            value={bezeichnung}
            onChange={(e) => {
              setBezeichnung(e.target.value);
              setTipp('tippt');
            }}
            onBlur={(e) => {
              // Der Weg zu „Löschen“ verlässt das Feld: Getipptes wartet auf die Rückfrage, statt
              // vorher noch gespeichert zu werden (bestätigt → verworfen, abgebrochen → bleibt).
              if ((e.relatedTarget as HTMLElement | null)?.closest('[data-lfh="zeichen-loeschen"]'))
                return;
              bezeichnungUebernehmen();
            }}
            onPressEnter={bezeichnungUebernehmen}
          />
          <Button
            block
            onPointerDown={(e) => {
              tauschQuelle.current = e.pointerType === 'mouse' ? 'maus' : 'touch';
            }}
            onClick={() => {
              setTauschen({ quelle: tauschQuelle.current, vorlage });
              tauschQuelle.current = 'maus';
            }}
          >
            Zeichen tauschen …
          </Button>
          <EigenesZeichenDialog
            offen={tauschen != null}
            vorlage={tauschen?.vorlage ?? vorlage}
            zweck="tauschen"
            quelle={tauschen?.quelle ?? 'maus'}
            onFertig={(zeichenSpec) => {
              setTauschen(null);
              // Unverändert übernommen: nichts senden, eine Altzeile bleibt, wie sie ist.
              if (zeichenSpec !== tauschen?.vorlage) onAendern({ zeichen_spec: zeichenSpec });
            }}
            onAbbrechen={() => setTauschen(null)}
          />
          <AnsichtZuordnung
            ansichten={ansichten}
            wert={zeichen.ansicht_id}
            disabled={!darfSchreiben}
            onChange={onVerschieben}
          />
          {/* Hart gelöscht (`freies_zeichen/repo.rs`), also Rückfrage mit rotem OK. */}
          <Popconfirm
            title={`„${titel}“ löschen?`}
            okText="Löschen"
            okButtonProps={{ danger: true }}
            cancelText="Abbrechen"
            onConfirm={() => {
              // Getipptes wird verworfen, nicht beim Abbau nachgeholt (PATCH auf gelöschtes
              // Zeichen → 404). Erst beim Bestätigen — ein Abbrechen darf es nicht verlieren.
              offen.current = null;
              setTipp('ruht');
              onLoeschen();
            }}
          >
            <Button danger block data-lfh="zeichen-loeschen">
              Löschen
            </Button>
          </Popconfirm>
        </Stapel>
      ) : (
        <Datenraster spalten={1} beschriftung="Zeichen">
          {zeichenTeile(bild.spec).map((t, i) => (
            <Datenfeld key={`${t.achse}-${i}`} label={t.achse}>
              {t.name}
            </Datenfeld>
          ))}
        </Datenraster>
      )}
    </KartenDetailCard>
  );
}
