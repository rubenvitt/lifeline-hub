import { dauerZwischen } from '../../anzeige/dauer';
import type { Auftrag, BefehlKopf } from '../../api/types';
import {
  findOhneQuittung,
  getBefehlSchritt,
  getSchritt,
  isAltDringend,
  isBefehlAlt,
  isOffen,
  isQuittungUeberfaellig,
  isVollzugUeberfaellig,
} from './schritt';

const NAMEN_MAX = 3;

/** „41-1 und 41-2“; ab vier „4 Stellen“, die Akte nennt sie alle. */
export function joinNamen(namen: readonly string[]): string {
  if (namen.length > NAMEN_MAX) return `${namen.length} Stellen`;
  if (namen.length < 2) return namen.join();
  return `${namen.slice(0, -1).join(', ')} und ${namen[namen.length - 1]}`;
}
const nameEmpfaenger = (an: readonly { snap_anzeige: string }[]): string =>
  joinNamen(an.map((e) => e.snap_anzeige.trim()).filter(Boolean));

export const auftragName = (a: Pick<Auftrag, 'lfd_nr'>): string =>
  a.lfd_nr == null ? 'Auftrag' : `Auftrag ${a.lfd_nr}`;

const BEFEHL_TITEL_MAX = 60;
/** Ein Befehl hat keine Nummer: Er heißt nach seinem Titel. */
export const befehlName = ({ titel }: Pick<BefehlKopf, 'titel'>): string =>
  `Befehl „${titel.length > BEFEHL_TITEL_MAX ? `${titel.slice(0, BEFEHL_TITEL_MAX - 1)}…` : titel}“`;

export interface ZeilenStand {
  art: 'handeln' | 'beachten' | 'ruhig';
  inArbeit?: boolean;
  text: string;
  /** Statt `text`, wo daneben die Spalten stehen: ohne, was sie schon sagen. */
  nebenSpalten?: string;
}

export interface StandUhr {
  /** Die Uhr des Servers. */
  jetzt: Date;
  /** Schreibt einen Zeitpunkt vom Server kurz. */
  zeit: (utc: string) => string;
}

export const satz = (...teile: (string | null | undefined | false)[]): string =>
  teile.filter(Boolean).join(', ');
const seit = (at: string, jetzt: Date): string =>
  `seit ${dauerZwischen(at, null, jetzt.getTime())}`;

/**
 * Was fehlt, bei wem und bis wann. Rot nur, was der Server überfällig nennt; ohne Frist wird eine
 * fehlende Quittung mit der Zeit gelb.
 */
export function buildAuftragStand(
  a: Auftrag,
  /** `isInArbeit`: Jemand der Führung hat ihn übernommen. */
  { jetzt, zeit, isInArbeit }: StandUhr & { isInArbeit: boolean },
): ZeilenStand[] {
  const alle = nameEmpfaenger(a.empfaenger);
  const ruhig = (text: string, nebenSpalten?: string): ZeilenStand[] =>
    text ? [{ art: 'ruhig', text, nebenSpalten }] : [];
  const schritt = getSchritt(a);
  switch (schritt) {
    case 'aufgehoben':
      return ruhig(satz(alle, `aufgehoben${a.aufgehoben_at ? ` ${zeit(a.aufgehoben_at)}` : ''}`));
    case 'abgenommen':
      return ruhig(
        satz(alle, `abgenommen${a.abgenommen_at ? ` ${zeit(a.abgenommen_at)}` : ''}`),
        alle,
      );
    case 'abnahme':
      return ruhig(
        satz('Abnahme fehlt', alle, `vollzogen${a.vollzogen_at ? ` ${zeit(a.vollzogen_at)}` : ''}`),
        alle,
      );
  }
  const isQuittung = schritt === 'quittung';
  const erledigen = a.erledigungsfrist_at && zeit(a.erledigungsfrist_at);
  const isSpaet = isVollzugUeberfaellig(a);
  const vollzug: ZeilenStand[] = isSpaet
    ? [
        {
          art: 'handeln',
          inArbeit: isInArbeit,
          text: satz('Vollzug fehlt', !isQuittung && alle, erledigen && `bis ${erledigen}`),
          nebenSpalten: satz(
            'Vollzug überfällig',
            !isQuittung && alle,
            erledigen && `seit ${erledigen}`,
          ),
        },
      ]
    : ruhig(satz(!isQuittung && alle, erledigen && `erledigen bis ${erledigen}`));
  // Mit der Ablehnung aus der Helfer-App gilt er als quittiert: Sie steht auch ohne offene Quittung da.
  const ablehnende = a.empfaenger.filter((e) => e.abgelehnt_at);
  const abgelehnt: ZeilenStand[] =
    ablehnende.length > 0
      ? [
          {
            art: 'beachten',
            inArbeit: isInArbeit,
            text: `abgelehnt von ${nameEmpfaenger(ablehnende)}`,
          },
        ]
      : [];
  if (!isQuittung) return [...abgelehnt, ...vollzug];

  const offen = findOhneQuittung(a.empfaenger);
  const isAlt = isAltDringend(a, jetzt);
  return [
    ...abgelehnt,
    {
      art: isQuittungUeberfaellig(a) ? 'handeln' : isAlt ? 'beachten' : 'ruhig',
      inArbeit: isInArbeit,
      text: satz(
        'Quittung fehlt',
        nameEmpfaenger(offen),
        a.frist_at ? `bis ${zeit(a.frist_at)}` : isAlt && seit(a.erteilt_at, jetzt),
      ),
      nebenSpalten: isQuittungUeberfaellig(a)
        ? satz(
            'Quittung überfällig',
            nameEmpfaenger(offen),
            a.frist_at && `seit ${zeit(a.frist_at)}`,
          )
        : undefined,
    },
    ...vollzug,
  ];
}

/** Was ihn benennt und was an ihm vom Gewöhnlichen abweicht. `bei`: wer sich kümmert, „S3“ oder „mir“. */
export function buildAuftragAngaben(a: Auftrag, bei: string | undefined): string {
  const isDa = isOffen(a) || getSchritt(a) === 'abnahme';
  const quittiert = a.empfaenger.length - findOhneQuittung(a.empfaenger).length;
  return satz(
    auftragName(a),
    isDa && a.prioritaet !== 'normal' && a.prioritaet,
    a.richtung === 'extern' && 'nach außen',
    getSchritt(a) === 'quittung' &&
      quittiert > 0 &&
      `${quittiert} von ${a.empfaenger.length} quittiert`,
    isOffen(a) && a.bearbeitungsstatus === 'in_arbeit' && 'in Arbeit',
    isDa && bei && `bei ${bei}`,
  );
}

export function buildBefehlStand(b: BefehlKopf, { jetzt, zeit }: StandUhr): ZeilenStand {
  const schritt = getBefehlSchritt(b);
  if (schritt === 'entwurf') return { art: 'ruhig', text: `Stand ${zeit(b.zeitstand)}` };
  if (schritt === 'quittung') {
    const isAlt = isBefehlAlt(b, jetzt);
    return {
      art: isAlt ? 'beachten' : 'ruhig',
      text: satz(
        'Quittung fehlt',
        nameEmpfaenger(findOhneQuittung(b.verteiler)),
        isAlt && b.freigegeben_at && seit(b.freigegeben_at, jetzt),
      ),
    };
  }
  if (!b.is_quittierbar) return { art: 'ruhig', text: 'ersetzt' };
  return {
    art: 'ruhig',
    text: satz(
      nameEmpfaenger(b.verteiler),
      `freigegeben${b.freigegeben_at ? ` ${zeit(b.freigegeben_at)}` : ''}`,
    ),
    nebenSpalten: nameEmpfaenger(b.verteiler),
  };
}

/** Je Art: wie sie heißt und wie „neu“ und „weiter“ davor enden. */
const ARTEN = {
  auftrag: { eins: 'Auftrag', viele: 'Aufträge', endung: 'er' },
  befehl: { eins: 'Befehl', viele: 'Befehle', endung: 'er' },
  meldung: { eins: 'Sofortmeldung', viele: 'Sofortmeldungen', endung: 'e' },
} as const;

/** Was am unteren Rand steht: „2 neue Aufträge, 1 neuer Befehl“. `weitere` stehen nur an anderer Stelle. */
export function nenntNeues(neue: readonly string[], weitere: readonly string[]): string {
  const zaehle = (keys: readonly string[], wort: string) =>
    Object.entries(ARTEN).map(([art, { eins, viele, endung }]) => {
      const n = keys.filter((key) => key.startsWith(`${art}-`)).length;
      return n > 0 && (n === 1 ? `1 ${wort}${endung} ${eins}` : `${n} ${wort}e ${viele}`);
    });
  if (neue.length === 0) return satz(...zaehle(weitere, 'weiter'));
  return satz(...zaehle(neue, 'neu'), weitere.length > 0 && `${weitere.length} weitere`);
}
