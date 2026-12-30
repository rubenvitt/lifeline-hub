import { Kette, Wortlaut } from '../components/instrument/kette';
import { wireAlsEpoche } from '../pages/lage-dashboard/lagebild';
import { datenstandText } from '../components/Datenstand';
import { useOhneVerbindung } from '../offline/verbindung';
import { aufServeruhr, serverJetztMs } from '../offline/serveruhr';
import { useServeruhrVersatz } from '../offline/useServeruhrVersatz';
import { useRef } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from 'antd';
import type { AbrufZustand } from '../api/abrufZustand';
import type { EinsatzAnzeige, LagebesprechungStand, ModulFreigaben } from '../api/types';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { Paneel, PaneelZeile, Textstufe, monoStil, useRollen } from '../components/instrument';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import { istKeyFreigegeben } from '../einsatz/modulRegistry';
import { darfImEinsatzSchreiben } from '../einsatz/schreibrecht';
import { lageberichtDetailPfad } from '../routing/deeplinks';
import { VORGABE_VORLAGE } from '../lageberichte/NeuerLagevortragKnopf';
import { legeLagevortragAn } from '../lageberichte/lagevortragAnlegen';
import { useVorbereitung } from './useVorbereitung';

interface Props {
  einsatzId: number;
  einsatz: EinsatzAnzeige;
  freigaben: ModulFreigaben | undefined;
  besprechung: LagebesprechungStand | undefined;
  besprechungZustand: AbrufZustand;
  besprechungStand: number;
}

/**
 * Paneel „Vorbereitung" der Seite Lagebesprechung (LFH-550, seit LLH-1111 nicht mehr am Stab): der Lagestand zur nächsten Lagebesprechung.
 *
 * Die Zahlen kommen aus DERSELBEN Zusammenstellung wie das Lage-Dashboard (`useLagebild` +
 * `baueLagebild`) und aus dem Modulzähler — das Paneel rechnet nichts selbst
 * (`lagebesprechung/vorbereitung.ts`). Jede Zeile nennt ihre Quelle; eine gesperrte Quelle steht als „—" mit
 * Grund da. Die Vorbereitung speichert nichts und ist kein Bericht (LLH-2293): „Lagevortrag
 * anlegen" legt über den gemeinsamen Anlegeweg der Lageberichte (`lageberichte/lagevortragAnlegen.ts`)
 * einen Lagevortrag zur Information mit Startinhalt an, EIN Aufruf, und öffnet ihn.
 */
export default function VorbereitungPaneel({
  einsatzId,
  einsatz,
  freigaben,
  besprechung,
  besprechungZustand,
  besprechungStand,
}: Props) {
  const { token } = useRollen();
  // Die Anzeige folgt dem Gerät; Titel und Startinhalt werden gespeichert und nehmen die
  // Darstellung ohne Gerätewahl (LLH-1437, wie „Neuer Lagevortrag“).
  const { konventionen: konv, konventionenOhneGeraet } = useAnzeigeKonventionen();
  const qc = useQueryClient();
  const ohneNetz = useOhneVerbindung();
  const versatz = useServeruhrVersatz();
  const navigate = useNavigate();
  const { zeilen, standWire } = useVorbereitung({
    einsatzId,
    besprechung,
    besprechungZustand,
    besprechungStand,
  });

  // „Lagevortrag anlegen“ legt einen Lagebericht an: Schreibrecht im Modul Lageberichte UND Modul
  // frei (Freigabe vom Server; solange sie fehlt, gilt das Modul als nicht frei).
  // Die Zeilen der Vorbereitung gehen nicht in den Vortrag; der Startinhalt lädt seine Quellen
  // selbst, der Knopf wartet deshalb nicht auf sie.
  const darfAnlegen =
    darfImEinsatzSchreiben(einsatz, 'lageberichte') && istKeyFreigegeben('lageberichte', freigaben);

  // Riegel gegen den Doppelklick: zwischen Klick und Render der Ladeanzeige läge sonst ein
  // zweiter POST (wie `pages/LageberichtePage.tsx`).
  const sendet = useRef(false);
  const anlegen = useMutation({
    mutationFn: () =>
      legeLagevortragAn({
        qc,
        einsatzId,
        vorlage: VORGABE_VORLAGE,
        ausLagebild: true,
        konventionen: konventionenOhneGeraet,
      }),
    onSuccess: (lb) => navigate(lageberichtDetailPfad(einsatzId, lb.id)),
    onError: () => {
      sendet.current = false;
    },
  });

  return (
    <Paneel
      titel="Vorbereitung"
      // Eine Form für den Datenstand (LLH-1750, Spec `zeitdarstellung`).
      meta={
        standWire
          ? datenstandText(aufServeruhr(wireAlsEpoche(standWire), versatz), serverJetztMs(), {
              offline: ohneNetz,
              konv,
            })
          : undefined
      }
      style={{ marginBottom: token.margin }}
      fuss={
        darfAnlegen || anlegen.error != null ? (
          <div style={{ padding: `${token.paddingSM}px ${token.padding}px` }}>
            {darfAnlegen && (
              <Button
                loading={anlegen.isPending}
                onClick={() => {
                  if (sendet.current) return;
                  sendet.current = true;
                  anlegen.mutate();
                }}
              >
                Lagevortrag anlegen
              </Button>
            )}
            {anlegen.error != null && (
              <div style={{ marginBlockStart: token.marginSM }}>
                <SpeicherFehler
                  fehler={anlegen.error}
                  titel="Lagevortrag nicht angelegt"
                  fallback="Anlegen fehlgeschlagen"
                />
              </div>
            )}
          </div>
        ) : undefined
      }
    >
      {zeilen.map((z) => (
        <PaneelZeile key={z.schluessel}>
          <div
            data-lfh="vorbereitung-zeile"
            data-schluessel={z.schluessel}
            data-zustand={z.zustand}
            style={{
              display: 'grid',
              // Wert direkt neben der Bezeichnung (LLH-1747, Spec `lagebesprechung-vorbereitung`,
              // „Wert neben der Bezeichnung“): die Bezeichnungsspalte ist gedeckelt, 16 em am
              // Fükw, 40 % auf schmalen Schirmen; vorher stand der Wert rechtsbündig am Rand
              // der vollen Breite, bei 1920 px rund 1500 px von seiner Bezeichnung.
              // Beide Spalten dürfen schrumpfen: die Sichtung ist lang und bricht um, statt auf
              // 390 px über den Rand zu laufen. Nur hinter „ · “: im Teil und vor dem Punkt stehen
              // geschützte Leerzeichen (`sichtungText`, LFH-978); `overflowWrap` an der
              // Wertspalte bleibt Notbremse für einen Teil, der allein nicht passt.
              gridTemplateColumns: 'minmax(0, min(16em, 40%)) minmax(0, 1fr)',
              columnGap: token.marginSM,
              rowGap: token.marginXXS,
              width: '100%',
            }}
          >
            <span>{z.titel}</span>
            <span
              data-teil="wert"
              style={{
                ...monoStil(token.fontSize, 500),
                overflowWrap: 'anywhere',
              }}
            >
              <Kette>{z.wert}</Kette>
            </span>
            {/* Quelle unter der Bezeichnung, Notiz unter dem Wert. */}
            <Textstufe stufe="textKlein" ton="gedaempft">
              Quelle: {z.quelle}
            </Textstufe>
            <Textstufe stufe="textKlein" ton="gedaempft">
              <Kette>
                {z.notiz ?? ''}
                {z.wortlaut && (
                  <>
                    {' · '}
                    <Wortlaut>{z.wortlaut}</Wortlaut>
                  </>
                )}
              </Kette>
            </Textstufe>
          </div>
        </PaneelZeile>
      ))}
    </Paneel>
  );
}
