/**
 * Kräfteverlauf eines Einsatzes (LLH-2297, Entwurf `/mnt/project-files/LLH-2297/entwurf.md`,
 * freigegeben 08.12.2026): oben die Stärke als Stufenlinie mit „vor Ort“ hell darunter, je Einheit
 * eine Zeile mit ihren Perioden, darunter die Ereignisse der Einheiten, neueste oben.
 *
 * Ein eigenständiger Baustein: er holt seine Listen selbst (derselbe Cache wie Kräfteübersicht,
 * Personal und Einsatzbericht) und hängt an keiner Seite. Heute zeigt ihn die Kräfteübersicht als
 * Darstellung „Verlauf“ (`?ansicht=verlauf`); beim Neuentwurf (LLH-2294) zieht er mit um.
 *
 * Gerechnet wird nur im Kern (`verlaufKern.ts`). Gezeichnet mit `VerlaufBild.tsx` (Baukasten
 * ADR-0139, auch im Einsatzbericht, LLH-2546): ein Bild mit Aussage, Ablesung je voller Stunde, am Beginn und jetzt. Die Namen im
 * Bild sind `aria-hidden`; wer eine Einheit sucht, findet sie in der Liste darunter, dort öffnet
 * ihr Name den Arbeitsplatz der Einheit.
 */
import { Button } from 'antd';
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useUhr } from '../../abloesung/useUhr';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
import {
  schlechtesterZustand,
  zustandNachFreigabe,
  ZUSTAND_GRUND,
  type AbrufZustand,
} from '../../api/abrufZustand';
import { listeEinheiten } from '../../api/einheiten';
import { listeEinheitenPerioden, listePersonalPerioden } from '../../api/kraefteZeitachse';
import { einsatzKeys } from '../../api/queryKeys';
import {
  Kennzahl,
  Kennzahlenband,
  Paneel,
  PaneelZustand,
  Zeitachseneintrag,
  monoStil,
  useRollen,
  type PaneelDatenzustand,
  useTrenner,
} from '../../components/instrument';
import { type Zeitfenster } from '../../components/instrument/diagramm';
import { freigabeVon } from '../../einsatz/modulRegistry';
import { useModulFreigabenStand } from '../../einsatz/useSprungSperre';
import { ART_WORT } from '../zeitachse';
import { VerlaufBild, VerlaufLegende } from './VerlaufBild';
import {
  bildeVerlauf,
  einheitenAn,
  hoechststand,
  msWire,
  staerkeAn,
  verlaufFenster,
  wireMs,
  type Kraefteverlauf as Verlauf,
} from './verlaufKern';

export interface KraefteverlaufProps {
  einsatzId: number;
  /** Abschluss des Einsatzes (Wirestring); ohne ihn endet der Verlauf jetzt. */
  abgeschlossenAt?: string | null;
  /** Öffnet den Arbeitsplatz der Einheit; ohne steht der Name als Text. */
  onEinheit?: (einheitId: number) => void;
}

export default function Kraefteverlauf({
  einsatzId,
  abgeschlossenAt,
  onEinheit,
}: KraefteverlaufProps) {
  const { token } = useRollen();
  const { freigaben, gescheitert, wiederholen } = useModulFreigabenStand(einsatzId);
  const frei = {
    einheiten: freigabeVon('einheiten', freigaben),
    personal: freigabeVon('personal', freigaben),
  };
  const einheitenQuery = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
    enabled: frei.einheiten === true,
  });
  const einheitenPeriodenQuery = useQuery({
    queryKey: einsatzKeys.kraefteZeitachseEinheiten(einsatzId),
    queryFn: () => listeEinheitenPerioden(einsatzId),
    enabled: frei.einheiten === true,
  });
  const personalPeriodenQuery = useQuery({
    queryKey: einsatzKeys.kraefteZeitachsePersonal(einsatzId),
    queryFn: () => listePersonalPerioden(einsatzId),
    enabled: frei.personal === true,
  });
  const einheitenZustand = schlechtesterZustand(
    zustandNachFreigabe(einheitenQuery, frei.einheiten, gescheitert),
    zustandNachFreigabe(einheitenPeriodenQuery, frei.einheiten, gescheitert),
  );
  const personalZustand = zustandNachFreigabe(personalPeriodenQuery, frei.personal, gescheitert);

  const jetzt = useUhr().valueOf();
  const ende = wireMs(abgeschlossenAt) ?? jetzt;
  const verlauf = useMemo(
    () =>
      bildeVerlauf({
        einheiten: einheitenQuery.data ?? [],
        einheitenPerioden: einheitenPeriodenQuery.data ?? [],
        personen: personalZustand === 'daten' ? (personalPeriodenQuery.data ?? []) : null,
      }),
    [einheitenQuery.data, einheitenPeriodenQuery.data, personalPeriodenQuery.data, personalZustand],
  );

  const neuladen = () => {
    if (gescheitert) wiederholen();
    if (frei.einheiten === true) {
      void einheitenQuery.refetch();
      void einheitenPeriodenQuery.refetch();
    }
    if (frei.personal === true) void personalPeriodenQuery.refetch();
  };

  const fenster = verlaufFenster(verlauf.beginn, ende);
  const paneelZustand: PaneelDatenzustand =
    einheitenZustand === 'laden'
      ? 'laden'
      : einheitenZustand === 'fehler'
        ? 'fehler'
        : fenster == null
          ? 'leer'
          : 'daten';

  return (
    <div
      data-lfh="kraefteverlauf"
      style={{ display: 'flex', flexDirection: 'column', gap: token.margin }}
    >
      <VerlaufKennzahlen
        verlauf={verlauf}
        ende={ende}
        einheitenZustand={einheitenZustand}
        personalZustand={personalZustand}
      />
      <Paneel titel="Kräfteverlauf" meta={fenster ? <FensterMeta fenster={fenster} /> : undefined}>
        <PaneelZustand
          zustand={einheitenZustand === 'gesperrt' ? 'leer' : paneelZustand}
          titel="Kräfteverlauf"
          leerText={
            einheitenZustand === 'gesperrt'
              ? `Einheiten ${ZUSTAND_GRUND.gesperrt}`
              : 'Noch keine Kraft alarmiert oder eingetroffen'
          }
          onNeuladen={neuladen}
        >
          {fenster && (
            <div style={{ padding: token.paddingSM }}>
              <VerlaufBild verlauf={verlauf} fenster={fenster} laufend={ende === jetzt} />
              <VerlaufLegende laufend={ende === jetzt} />
            </div>
          )}
        </PaneelZustand>
      </Paneel>
      {fenster && verlauf.ereignisse.length > 0 && (
        <Paneel
          titel="Ereignisse der Einheiten"
          meta={<span style={monoStil('mono')}>{verlauf.ereignisse.length}</span>}
        >
          <EreignisListe verlauf={verlauf} onEinheit={onEinheit} />
        </Paneel>
      )}
    </div>
  );
}

function FensterMeta({ fenster }: { fenster: Zeitfenster }) {
  const { konventionen } = useAnzeigeKonventionen();
  return (
    <span style={monoStil('mono')}>
      {zeitKurz(msWire(fenster.von), konventionen)}–{zeitKurz(msWire(fenster.bis), konventionen)}
    </span>
  );
}

function VerlaufKennzahlen({
  verlauf,
  ende,
  einheitenZustand,
  personalZustand,
}: {
  verlauf: Verlauf;
  ende: number;
  einheitenZustand: AbrufZustand;
  personalZustand: AbrufZustand;
}) {
  const { konventionen } = useAnzeigeKonventionen();
  const kennzahlZustand = (z: AbrufZustand) =>
    z === 'laden' ? 'laden' : z === 'fehler' ? 'fehler' : 'daten';
  const stand = verlauf.stufen ? staerkeAn(verlauf.stufen, ende) : null;
  const spitze = verlauf.stufen ? hoechststand(verlauf.stufen, ende) : null;
  const imEinsatz = einheitenAn(verlauf.zeilen, ende);
  const ohnePersonal = personalZustand === 'gesperrt' ? `Personal ${ZUSTAND_GRUND.gesperrt}` : null;
  return (
    <Kennzahlenband
      alsInhalt
      beschriftung="Kräfteverlauf in Zahlen"
      notizZeilen={1}
      notizZeilenSchmal={2}
    >
      <Kennzahl
        titel="Stärke jetzt"
        wert={stand ? String(stand.imEinsatz) : '—'}
        notiz={ohnePersonal ?? (stand ? `davon vor Ort ${stand.vorOrt}` : undefined)}
        zustand={kennzahlZustand(personalZustand)}
      />
      <Kennzahl
        titel="Höchststand"
        wert={spitze ? String(spitze.wert) : '—'}
        notiz={
          ohnePersonal ?? (spitze ? `um ${zeitKurz(msWire(spitze.t), konventionen)}` : undefined)
        }
        zustand={kennzahlZustand(personalZustand)}
      />
      <Kennzahl
        titel="Einheiten im Einsatz"
        wert={einheitenZustand === 'gesperrt' ? '—' : String(imEinsatz)}
        notiz={
          einheitenZustand === 'gesperrt'
            ? `Einheiten ${ZUSTAND_GRUND.gesperrt}`
            : `von ${verlauf.zeilen.length} bisher`
        }
        zustand={kennzahlZustand(einheitenZustand)}
      />
    </Kennzahlenband>
  );
}

function EreignisListe({
  verlauf,
  onEinheit,
}: {
  verlauf: Verlauf;
  onEinheit?: (einheitId: number) => void;
}) {
  const { rollen } = useRollen();
  const trenner = useTrenner();
  const { konventionen } = useAnzeigeKonventionen();
  const farben = { kante: rollen.linieStark, wort: rollen.gedaempft };
  return (
    <ol data-lfh="kraefteverlauf-ereignisse" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
      {[...verlauf.ereignisse].reverse().map((e, i) => {
        const zahlen = [
          e.personen != null
            ? `${e.personen > 0 ? '+' : e.personen < 0 ? '−' : '±'}${Math.abs(e.personen)}`
            : null,
          e.staerkeDanach != null ? `Stärke ${e.staerkeDanach}` : null,
        ].filter(Boolean);
        return (
          <Zeitachseneintrag
            key={`${e.t}-${e.einheitId}-${e.art}-${i}`}
            als="li"
            data-lfh="kraefteverlauf-ereignis"
            zeit={<span style={monoStil('mono')}>{zeitKurz(msWire(e.t), konventionen)}</span>}
            farben={farben}
            typwort={ART_WORT[e.art]}
            meta={
              zahlen.length ? (
                <span style={monoStil('mono')}>{zahlen.join(trenner)}</span>
              ) : undefined
            }
          >
            {onEinheit && !e.aufgeloest ? (
              <Button
                type="link"
                style={{ padding: 0, height: 'auto' }}
                onClick={() => onEinheit(e.einheitId)}
              >
                {e.name}
              </Button>
            ) : (
              <span style={{ color: e.aufgeloest ? rollen.gedaempft : undefined }}>
                {e.name}
                {e.aufgeloest ? ' (aufgelöst)' : ''}
              </span>
            )}
          </Zeitachseneintrag>
        );
      })}
    </ol>
  );
}
