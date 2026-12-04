import { useState } from 'react';
import type { Nebenweg } from '../EinsatzSeite';
import { useDrucken } from './useDrucken';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import type { Schreibweise } from '../../anzeige/schreibweise';
import { DRUCK_VARIANTEN_NAME, druckVarianten } from './druckVarianten';
import { useDruckVorschau } from './DruckVorschau';

/**
 * Wortlaut der Druckeinstiege nach ihrer Wirkung (LLH-1836, `druck/AGENTS.md`, „Wortlaut und
 * Platz“): `DRUCKEN` öffnet sofort den Druckdialog (wie am `DruckKnopf`), `DRUCKANSICHT` öffnet eine
 * eigene Druckseite. Kein Druckeinstieg trägt einen anderen Namen.
 */
export const DRUCKEN = 'Drucken / als PDF';
export const DRUCKANSICHT = 'Druckansicht';

/** Druckseite eines anderen Dokuments als der Seite des Einstiegs: „Einsatzbericht – Druckansicht“. */
export function druckansichtVon(dokument: string): string {
  return `${dokument} – ${DRUCKANSICHT}`;
}

/**
 * Der Einstieg in eine Druckseite als `Nebenweg` (Seitenkopf oder Objektkopf über
 * `NebenwegeImKopf`): ab `md` ein Link in Knopfgestalt, Strg/⌘+Klick öffnet einen Tab.
 */
export function druckansichtNebenweg({
  ziel,
  navigate,
  dokument,
}: {
  ziel: string;
  navigate: (ziel: string) => void;
  /** Nur, wenn die Druckseite ein anderes Dokument druckt als die Seite des Einstiegs. */
  dokument?: string;
}): Nebenweg {
  return {
    key: 'druck',
    label: dokument ? druckansichtVon(dokument) : DRUCKANSICHT,
    ziel,
    onWahl: () => navigate(ziel),
  };
}

/**
 * „Drucken / als PDF“ als Nebenweg des Seitenkopfs (LFH-1079) für Seiten, die sich selbst drucken
 * (`window.print()` über {@link useDrucken}). Dasselbe Verhalten wie `DruckKnopf`, nur als Eintrag
 * für `EinsatzSeite.weitere`: ab `md` ein Knopf, unter `md` ein Menüeintrag.
 *
 * Kann die Organisation nicht geladen werden, steht der Druck GESPERRT da und nennt den Grund im
 * Text (nicht versteckt, LFH-345 · M16); „Organisation erneut laden“ folgt als eigener Eintrag,
 * damit der Weg zurück auch unter `md` erreichbar bleibt.
 *
 * `vorbereiten` (Lageplan, LLH-1051): baut das Druckstück erst auf Wahl, etwa das Bild der Karte.
 * Der Druck folgt, wenn es `true` meldet; bis dahin läuft der Eintrag. Meldet es `false`, hat der
 * Aufrufer den Grund schon an seinen Ort gegeben.
 *
 * `vorDemDruck` (Meldebild, Funkplan, Organigramm, LLH-1836): läuft synchron im selben Zug vor dem
 * Druck wie `DruckKnopf.vorbereiten`, etwa um alles aufzuklappen; `useDrucken` öffnet den Dialog
 * erst nach dem Commit.
 *
 * Schreibweise (LLH-2435): der Eintrag druckt in der des Einsatzes; seine Abwandlungen (Pfeil ab
 * `md`, sonst eigene Menüeinträge) in Taktisch bzw. Datum und Uhrzeit. In einer Druckansicht
 * (`DruckVorschau`) gilt deren Wahl, dort gibt es keine Abwandlungen.
 */
export function useDruckNebenwege({
  vorbereiten,
  vorDemDruck,
}: {
  /** Bekommt die Schreibweise des Drucks: was es baut, trägt deren Zeiten (Lageplan). */
  vorbereiten?: (wahl: Schreibweise) => Promise<boolean>;
  vorDemDruck?: () => void;
} = {}): Nebenweg[] {
  const { drucken, zustand, wiederholen } = useDrucken();
  const [bereitetVor, setBereitetVor] = useState(false);
  const { konventionenOhneGeraet } = useAnzeigeKonventionen();
  const inVorschau = useDruckVorschau() !== null;
  if (zustand === 'fehler') {
    return [
      {
        key: 'druck',
        label: `${DRUCKEN} (Organisation nicht geladen)`,
        gesperrt: true,
        onWahl: drucken,
      },
      { key: 'organisation-laden', label: 'Organisation erneut laden', onWahl: wiederholen },
    ];
  }
  const starte = (wahl: Schreibweise) => {
    if (!vorbereiten) {
      vorDemDruck?.();
      drucken(wahl);
      return;
    }
    if (bereitetVor) return;
    setBereitetVor(true);
    void vorbereiten(wahl)
      .then((bereit) => {
        if (bereit) drucken(wahl);
      })
      .catch(() => undefined)
      .finally(() => setBereitetVor(false));
  };
  return [
    {
      key: 'druck',
      label: DRUCKEN,
      ...(vorbereiten ? { laeuft: bereitetVor } : {}),
      onWahl: () => starte('einsatz'),
      ...(inVorschau
        ? {}
        : {
            varianten: {
              name: DRUCK_VARIANTEN_NAME,
              eintraege: druckVarianten(konventionenOhneGeraet.zeitdarstellung, starte),
            },
          }),
    },
  ];
}
