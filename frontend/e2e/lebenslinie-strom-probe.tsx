import { useSyncExternalStore } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Seite, Strom, Taste, type StromLage } from '../src/lebenslinie/bausteine';

/**
 * Musterseite für `lebenslinie-strom.spec.ts`: ein Strom, wie ihn das Tagebuch baut, mit erfundenen
 * Einträgen. Die Spec liefert sie anstelle von „Material“ aus; Rahmen, „Eintragen“, Router und CSS sind
 * die der App. Der Test bestimmt mit dem Ereignis `probe-strom`, was wann ankommt. Mit `?zahl=3000`
 * beginnt sie mit so vielen, `?ziel=12` steuert einen an, `?ungelesen=30` setzt die Marke. Wie oft eine
 * Zeile gezeichnet wurde, zählt `window.probeGezeichnet`.
 */
declare global {
  interface Window {
    probeGezeichnet?: number;
  }
}

interface Eintrag {
  key: string;
  nr: number | null;
  minute: number;
  art: string;
  von: string;
  an: string;
  text: string;
  isEigen?: boolean;
}

export type Schritt =
  | { art: 'fremd' | 'aeltere' | 'neuere'; zahl: number }
  | { art: 'eigen' | 'vormerken' | 'senden' | 'nachtrag' };

const TEXTE = [
  'Lage unverändert, Pegel 312 fallend.',
  'Deichfuß auf 40 m durchweicht, Sandsäcke reichen noch für zwei Stunden. Zweite Lage Folie liegt bereit, Ablösung der Füllgruppe um 23:30 nötig.',
  'Abschnitt Nord meldet Einsatzbereitschaft mit 1/1/6.',
  'Straße „Am Wehr“ ist für Fahrzeuge über 3,5 t gesperrt, Umleitung über die B 7.',
  'Verpflegung für 80 Personen kommt 22:15 an der Turnhalle an.',
];
const ARTEN = ['Meldung', 'Meldung', 'Anordnung', 'Meldung', 'Lage', 'Entscheidung'];
const STELLEN = ['EL', 'EA Nord', 'EA Süd', 'Leitstelle', 'Florian Musterstadt 44/1'];

const build = (nr: number, mehr: Partial<Eintrag> = {}): Eintrag => ({
  key: `c-${nr}`,
  nr,
  minute: nr * 3,
  art: ARTEN[nr % ARTEN.length],
  von: STELLEN[nr % STELLEN.length],
  an: STELLEN[(nr + 2) % STELLEN.length],
  text: TEXTE[nr % TEXTE.length],
  ...mehr,
});

let stand: {
  eintraege: readonly Eintrag[];
  vorgemerkt: readonly Eintrag[];
  offen: string | null;
  isGelesen: boolean;
} | null = null;
const zuhoerer = new Set<() => void>();
/** So viele hat das Buch hinter dem Fenster noch. */
let rest = 0;

function update(neu: Partial<NonNullable<typeof stand>>) {
  stand = { ...stand!, ...neu };
  zuhoerer.forEach((melde) => melde());
}

/** Nummern über der letzten, auch des Vorgemerkten. */
let naechste = 0;

function apply(schritt: Schritt) {
  const { eintraege, vorgemerkt } = stand!;
  switch (schritt.art) {
    case 'fremd':
      return update({
        eintraege: [...eintraege, ...Array.from({ length: schritt.zahl }, () => build(naechste++))],
      });
    case 'eigen':
      return update({
        eintraege: [
          ...eintraege,
          build(naechste++, { isEigen: true, text: 'Eigener Eintrag, eben gesendet.' }),
        ],
      });
    case 'vormerken': {
      const nr = naechste++;
      return update({
        vorgemerkt: [
          ...vorgemerkt,
          build(nr, { nr: null, isEigen: true, text: 'Wartet, bis wieder Netz da ist.' }),
        ],
      });
    }
    case 'senden':
      return update({
        vorgemerkt: [],
        eintraege: [...eintraege, ...vorgemerkt.map((e) => ({ ...e, nr: Number(e.key.slice(2)) }))],
      });
    case 'nachtrag': {
      const mitte = Math.floor(eintraege.length / 2);
      return update({
        eintraege: [
          ...eintraege.slice(0, mitte),
          build(naechste++, { text: 'Nachgetragen.' }),
          ...eintraege.slice(mitte),
        ],
      });
    }
    case 'aeltere': {
      const erste = eintraege[0].nr!;
      const neu = Array.from({ length: schritt.zahl }, (_, i) => build(erste - schritt.zahl + i));
      return update({ eintraege: [...neu, ...eintraege] });
    }
    case 'neuere': {
      // Wie das Fenster der Seite: Unten kommt eine Seite dazu, oben fällt eine heraus.
      const letzte = eintraege[eintraege.length - 1].nr!;
      const neu = Array.from({ length: schritt.zahl }, (_, i) => build(letzte + 1 + i));
      rest -= schritt.zahl;
      naechste = Math.max(naechste, letzte + schritt.zahl + 1);
      return update({ eintraege: [...eintraege.slice(schritt.zahl), ...neu] });
    }
  }
}

const uhr = (minute: number) =>
  `${String(Math.floor(minute / 60) % 24).padStart(2, '0')}${String(minute % 60).padStart(2, '0')}`;
const keyVon = (e: Eintrag) => e.key;
const kopfVon = (e: Eintrag) => `Tag ${1 + Math.floor(e.minute / 1440)}`;
const isEigen = (e: Eintrag) => e.isEigen === true;
const zeile = (e: Eintrag, { isVorgemerkt }: StromLage) => {
  window.probeGezeichnet = (window.probeGezeichnet ?? 0) + 1;
  return (
    <span className="probe-zeile">
      <span>{uhr(e.minute)}</span>
      <span>{isVorgemerkt ? '' : e.nr}</span>
      <span className={e.art === 'Anordnung' || e.art === 'Entscheidung' ? 'probe-fett' : ''}>
        {e.art}
      </span>
      <span>
        {e.von} an {e.an}
      </span>
      <span>{e.text}</span>
    </span>
  );
};
const offen = (e: Eintrag) => (
  <div className="probe-offen">
    <p>{`${e.text}\nErfasst am Führungswagen.`}</p>
    <label>
      Notiz <input className="ll-feld-eingabe" />
    </label>
    <Link to="../kraefte">Auftrag öffnen</Link>
    <Taste onClick={() => update({ offen: null })}>Schließen</Taste>
  </div>
);
const onOeffnen = (e: Eintrag) => update({ offen: stand!.offen === e.key ? null : e.key });

const CSS = `
.probe-zeile { display: grid; grid-template-columns: 3em 3em 7em 14em 1fr; gap: 0 0.6em; }
.probe-fett { font-weight: 600; }
.probe-offen { display: grid; gap: var(--ll-a); justify-items: start; white-space: pre-line; }
.probe-offen a { display: inline-flex; align-items: center; min-height: var(--ll-ziel); }
.probe-offen p { margin: 0; }
@container (max-width: 44em) {
  .probe-zeile { grid-template-columns: 2.6em 3em auto 1fr; }
  .probe-zeile > :last-child { grid-column: 1 / -1; }
}`;

export default function StromProbe() {
  const [suche] = useSearchParams();
  if (!stand) {
    const zahl = Number(suche.get('zahl') ?? 120);
    const erste = Number(suche.get('ab') ?? 1001);
    rest = Number(suche.get('rest') ?? 0);
    naechste = erste + zahl;
    stand = {
      eintraege: Array.from({ length: zahl }, (_, i) => build(erste + i)),
      vorgemerkt: [],
      offen: null,
      isGelesen: false,
    };
    window.addEventListener('probe-strom', (e) => apply((e as CustomEvent<Schritt>).detail));
  }
  const jetzt = useSyncExternalStore(
    (melde) => {
      zuhoerer.add(melde);
      return () => void zuhoerer.delete(melde);
    },
    () => stand!,
  );
  const ungelesen = suche.get('ungelesen');
  const zielNr = suche.get('ziel');
  return (
    <Seite
      titel="Einsatztagebuch"
      form="strom"
      inhalt={
        <>
          <style>{CSS}</style>
          <Strom<Eintrag>
            eintraege={jetzt.eintraege}
            keyVon={keyVon}
            kopfVon={kopfVon}
            zeile={zeile}
            offen={offen}
            isOffen={(e) => e.key === jetzt.offen}
            onOeffnen={onOeffnen}
            isEigen={isEigen}
            vorgemerkt={jetzt.vorgemerkt}
            ungelesenAb={ungelesen && !jetzt.isGelesen ? `c-${ungelesen}` : null}
            neuSeit={{
              text: 'Neu seit 2134',
              taste: 'Als gelesen merken',
              onTaste: () => update({ isGelesen: true }),
            }}
            onAeltere={() => apply({ art: 'aeltere', zahl: 100 })}
            onNeuere={rest > 0 ? () => apply({ art: 'neuere', zahl: 100 }) : undefined}
            ziel={zielNr ? `c-${zielNr}` : null}
          />
        </>
      }
    />
  );
}
