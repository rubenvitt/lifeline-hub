/**
 * Kern des Dialogs „Sprechgruppe zuordnen“ (LLH-2432, `SprechgruppeZuordnenDialog.tsx`): was er
 * aus dem Netz anbietet und wie er zuordnet. Die Lücken „Einsatzlokale Sprechgruppen ohne
 * Zuordnung“ und „Sprechgruppen mit nur einem Teilnehmer“ bieten ihn am Treffer an
 * (`frontend/AGENTS.md`, „Ein Hinweis trägt seinen Ausweg“). Geschrieben wird nur über den
 * Einzelweg `SkizzenAktionen.ordneZu`, je Stelle eine Anfrage. Herleitung:
 * `docs/superpowers/specs/2026-12-04-w3usu761-funkplan-luecken-feldsprung-design.md`.
 */
import {
  einheitDetailPfad,
  einsatzabschnittePfad,
  einsatzdatenPfad,
  kommunikationsplanPfad,
} from '../routing/deeplinks';
import type { Fernmeldenetz, NetzStelle } from './fernmeldeskizze';
import { rechtGrund } from './skizze/bedienung';
import type { SkizzenAktionen } from './skizzenAktionen';
import { bedingungszeichenText } from './skizzenZeichen';

/** Eine Stelle in der Auswahl des Dialogs. */
export interface WaehlbareStelle {
  /** Stellenschlüssel wie in der Skizze (`fs`, `ab-<id>`, `eh-<id>`, `ks-<id>`, `ko-<id>`). */
  key: string;
  bezeichnung: string;
  rufname: string | null;
  /** Kurzgrund, wenn am Datensatz der Stelle das Schreibrecht fehlt (M16), sonst `null`. */
  gesperrt: string | null;
}

export interface StellenGruppe {
  titel: string;
  stellen: WaehlbareStelle[];
}

/** Die Gruppen der Auswahl, in der Folge der Kanalbelegung (`luecken.ts:kanalbelegung`). */
const GRUPPEN: readonly { art: NetzStelle['art']; titel: string }[] = [
  { art: 'fuehrungsstelle', titel: 'Führungsstelle' },
  { art: 'abschnitt', titel: 'Abschnitte' },
  { art: 'einheit', titel: 'Einheiten' },
  { art: 'extern', titel: 'Externe Stellen' },
  { art: 'komponente', titel: 'Komponenten' },
];

export interface ZuordnenLage {
  /** Betriebsart und Bezeichnung wie am Bedingungszeichen der Skizze, z. B. „DMO 505“. */
  zeichen: string;
  /** Die Stellen, die die Sprechgruppe heute tragen. */
  teilnehmer: NetzStelle[];
  /** Alle übrigen Stellen des Netzes; eine Gruppe ohne Stelle fehlt. */
  gruppen: StellenGruppe[];
}

/**
 * Was der Dialog für eine Sprechgruppe zeigt, aus dem aktuellen Netz; `null`, wenn das Netz sie
 * nicht (mehr) kennt (gelöscht, während der Dialog offen ist).
 */
export function zuordnenLage(netz: Fernmeldenetz, sprechgruppeId: number): ZuordnenLage | null {
  const schiene = netz.schienen.find((s) => s.id === sprechgruppeId);
  const sprechgruppe = netz.sprechgruppen.find((s) => s.id === sprechgruppeId);
  if (!schiene && !sprechgruppe) return null;
  const traegt = new Set(schiene?.teilnehmer.map((t) => t.element) ?? []);
  return {
    zeichen:
      schiene?.zeichen ??
      bedingungszeichenText(sprechgruppe!.betriebsart, sprechgruppe!.bezeichnung),
    teilnehmer: netz.stellen.filter((s) => traegt.has(s.key)),
    gruppen: GRUPPEN.map(({ art, titel }) => ({
      titel,
      stellen: netz.stellen
        .filter((s) => s.art === art && !traegt.has(s.key))
        .map((s) => ({
          key: s.key,
          bezeichnung: s.bezeichnung,
          rufname: s.rufname,
          gesperrt: s.schreibbar ? null : rechtGrund(s.recht),
        })),
    })).filter((g) => g.stellen.length > 0),
  };
}

/**
 * Wohin ein Teilnehmer führt: an die Stelle, an der man seine Zuordnung löst. Abschnitt und
 * Einheit mit Feldmarke auf „Sprechgruppen“, die Führungsstelle auf ihr Paneel der Einsatzdaten,
 * eine externe Stelle auf den Kommunikationsplan. Eine Komponente lebt nur in der Skizze: `null`.
 * `NetzStelle.ziel` (Eigenschaftspaneel, Kanalbelegung) führt auf den Datensatz und bleibt so.
 */
export function teilnehmerZiel(einsatzId: number, stelle: NetzStelle): string | null {
  switch (stelle.art) {
    case 'abschnitt':
      return einsatzabschnittePfad(einsatzId, { abschnitt: stelle.id, feld: 'sprechgruppen' });
    case 'einheit':
      return einheitDetailPfad(einsatzId, stelle.id, { feld: 'sprechgruppen' });
    case 'fuehrungsstelle':
      return einsatzdatenPfad(einsatzId, { paneel: 'fuehrungsstelle' });
    case 'extern':
      return kommunikationsplanPfad(einsatzId);
    case 'komponente':
      return null;
  }
}

/**
 * Ordnet die Sprechgruppe den Stellen zu, eine Anfrage nach der anderen in der Folge der Auswahl
 * (Vorbild `components/SprechgruppenAngabe.tsx:schreibeSprechgruppen`). Die erste Ablehnung hält
 * an: Angekommenes bleibt, der Rest wird nicht versucht. `fehler` ist `null`, wenn alles ankam.
 */
export async function ordneStellenZu(p: {
  stellen: readonly string[];
  sprechgruppeId: number;
  ordneZu: SkizzenAktionen['ordneZu'];
  onSchritt?: (key: string) => void;
}): Promise<{ angekommen: string[]; fehler: unknown }> {
  const angekommen: string[] = [];
  for (const key of p.stellen) {
    try {
      await p.ordneZu(key, p.sprechgruppeId);
    } catch (fehler) {
      return { angekommen, fehler };
    }
    angekommen.push(key);
    p.onSchritt?.(key);
  }
  return { angekommen, fehler: null };
}
