import { abrufZustand, geladeneDaten, type AbrufZustand } from '../../api/abrufZustand';
import type { AuftragKennzahlen } from '../../api/types';
import { toGezaehlt } from '../liste/frage';
import {
  buildFragen,
  eingrenzungText,
  findEintraege,
  findEmpfaengerName,
  grenzeEin,
  isEingegrenzt,
} from './fragen';
import { buildGruppen, keepBis, type Dinge, type GruppenKey } from './gruppen';
import { getBefehlSchritt, getSchritt } from './schritt';
import type { AuftraegeDaten } from './useAuftraege';
import type { AuftraegeAdresse } from './useAuftraegeAdresse';

const zaehleVollzogene = ({ auftraege }: Dinge): number =>
  auftraege.filter((a) => getSchritt(a) === 'abnahme').length;

/**
 * Wie viel abgeschlossen ist. Der Server zählt nur die Aufträge, und die vollzogenen zu den
 * abgeschlossenen; die Befehle zählt die Seite. Fehlt eins davon, ist die Zahl unbekannt.
 */
function zaehleAbgeschlossene(
  server: AuftragKennzahlen | undefined,
  vollzogene: number | null,
  befehle: Dinge['befehle'] | null,
): number | null {
  if (!server || vollzogene === null || !befehle) return null;
  const fertige = befehle.filter((b) => getBefehlSchritt(b) === 'abgeschlossen').length;
  // Beides kommt aus zwei Abrufen: Dazwischen kann einer abgenommen sein.
  return Math.max(0, server.abgeschlossen - vollzogene) + fertige;
}

/** Eine Liste nur mit Befehlen braucht vom Server keine Zahl. */
const KEINE_AUFTRAEGE: AuftragKennzahlen = { offen: 0, abgeschlossen: 0 };

/**
 * Was die Seite zeigt: erst, was der Link eingrenzt, dann die Suche, zuletzt die Frage; dazu, was die
 * Fragen zählen. In den abgeschlossenen Aufträgen sucht der Server, er kennt auch die nicht geladenen.
 */
export function buildListe(
  { laufende, befehle, sofortmeldungen, abgeschlossene, quellen, zahlen }: AuftraegeDaten,
  { frage, eingrenzung, suchtext, begriff }: AuftraegeAdresse,
) {
  const isAbgeschlossen = frage === 'abgeschlossen';
  const { isNurBefehle } = eingrenzung;
  // Ein Link auf die Befehle meint alle, auch die fertigen.
  const isGezeigt = (key: GruppenKey) =>
    frage ? key === frage : key !== 'abgeschlossen' || isNurBefehle;
  const zaehle = (dinge: Dinge) =>
    buildGruppen(dinge)
      .filter((g) => isGezeigt(g.key))
      .reduce((n, g) => n + g.eintraege.length, 0);

  const alles: Dinge = {
    auftraege: laufende,
    befehle,
    sofortmeldungen: sofortmeldungen.ohneAuftrag,
  };
  const ohneNur = grenzeEin(alles, { ...eingrenzung, nur: undefined });
  const eingegrenzt = grenzeEin(alles, eingrenzung);
  const text = isAbgeschlossen ? begriff : suchtext;
  const isSuchend = text.trim() !== '';
  const gesucht = findEintraege(eingegrenzt, text);
  const gruppen = buildGruppen({
    ...gesucht,
    auftraege: [...gesucht.auftraege, ...(isNurBefehle ? [] : abgeschlossene.liste)],
    befehle: keepBis(gesucht.befehle, abgeschlossene.letzter),
  }).filter((g) => isGezeigt(g.key));

  const readZahl = (query: typeof zahlen.alle) =>
    isNurBefehle ? KEINE_AUFTRAEGE : geladeneDaten(query);
  const nurDa = <T>(quelle: 'vollzogene' | 'befehle', wert: T): T | null =>
    quellen[quelle] === 'daten' ? wert : null;
  const zahlAbgeschlossen = zaehleAbgeschlossene(
    readZahl(zahlen.eingegrenzt),
    isNurBefehle ? 0 : nurDa('vollzogene', zaehleVollzogene(ohneNur)),
    nurDa('befehle', ohneNur.befehle),
  );
  const zahlGesucht = !isSuchend
    ? zahlAbgeschlossen
    : zaehleAbgeschlossene(
        readZahl(zahlen.gesucht),
        isNurBefehle ? 0 : (geladeneDaten(zahlen.vollzogeneGesucht)?.length ?? null),
        nurDa('befehle', gesucht.befehle),
      );
  /** Warum die Zahl fehlt: der erste Grund, der nicht „lädt“ heißt. */
  const zustand: AbrufZustand =
    [abrufZustand(zahlen.eingegrenzt), quellen.vollzogene, quellen.befehle].find(
      (z) => z === 'fehler' || z === 'gesperrt',
    ) ?? 'laden';

  const isVollstaendig = Object.values(quellen).every((z) => z === 'daten' || z === 'gesperrt');
  const zaehleGesamt = (): number | null => {
    const server = geladeneDaten(zahlen.alle);
    if (!isVollstaendig) return null;
    if (isAbgeschlossen) return zaehleAbgeschlossene(server, zaehleVollzogene(alles), befehle);
    if (!isNurBefehle) return zaehle(alles);
    return server
      ? server.offen + server.abgeschlossen + befehle.length + alles.sofortmeldungen.length
      : null;
  };
  /** Mit der Eingrenzung, ohne die Suche. */
  const zahl = isAbgeschlossen ? zahlAbgeschlossen : isVollstaendig ? zaehle(eingegrenzt) : null;

  return {
    alles,
    gruppen,
    isGezeigt,
    isSuchend,
    isVollstaendig,
    zahl,
    /** Wie viele die Suche trifft. */
    treffer: isAbgeschlossen ? zahlGesucht : gruppen.reduce((n, g) => n + g.eintraege.length, 0),
    zahlAbgeschlossen,
    fragen: buildFragen({
      gruppen: buildGruppen(ohneNur),
      quellen,
      abgeschlossen: toGezaehlt(zahlAbgeschlossen, zustand),
    }),
    /** „3 von 13, nur überfällige“; `null` ohne Eingrenzung. */
    hinweis: isEingegrenzt(eingrenzung)
      ? eingrenzungText(
          eingrenzung,
          eingrenzung.empf ? findEmpfaengerName(alles, eingrenzung.empf) : null,
          zahl,
          zaehleGesamt(),
        )
      : null,
    /** Wechselt sie, beginnt die Liste von vorn. */
    ansicht: [frage, ...Object.values(eingrenzung), text].join('|'),
  };
}
