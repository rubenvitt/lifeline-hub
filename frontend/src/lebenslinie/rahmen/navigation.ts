import type { QueryClient } from '@tanstack/react-query';
import type { Path } from 'react-router';
import { EINSATZ_KEYS } from '../../api/queryKeys';
import type { ModulFreigaben } from '../../api/types';
import { LISTEN } from '../../einsatz/gesperrteListen';
import { loadKategorieModul, rueckkehrModul } from '../../einsatz/kategorieModul';
import {
  istModulGesperrt,
  istModulSichtbar,
  kategorien,
  KEINE_BERECHTIGUNG,
  modulAusPfad,
  modulZielRoute,
  navigationsModule,
  type Kategorie,
  type KategorieKey,
  type ModulEintrag,
  type ModulKey,
  type ModulZaehlerQuelle,
} from '../../einsatz/modulRegistry';
import { modulZeilenPfad } from '../../einsatz/modulZeilenPfad';
import type { ModulZaehlerMap } from '../../einsatz/useModulZaehler';
import { isAlteKraefteAnsicht } from '../../kraefte/kraefteWeiche';
import { einsatzModulPfad } from '../../routing/deeplinks';
import { isAlteAuftraegeAnsicht } from '../auftraege/auftraegeWeiche';
import { isAlteBetroffeneAnsicht } from '../../personen/betroffeneWeiche';

/** Die fünf Bereiche. „Einstellungen“ ist keiner: Sie liegen im Bereich Führung. */
export type BereichKey = Exclude<KategorieKey, 'einstellungen'>;

/**
 * Module, deren Seite ein `Seite` ist. Der Rahmen kennt daran schon vor dem Laden ihr Licht; ohne den
 * Eintrag begänne sie nachts in Dämmerung. Das Paket, das eine Seite umstellt, trägt sie hier ein.
 */
export const NEUE_MODULE: ReadonlySet<string> = new Set<ModulKey>([
  'kraefteuebersicht',
  'einheiten',
  'etb',
  'meldungen',
  'lagemeldungen',
  'auftraege',
  'personen',
  'ueberblick',
]);

/** Führt diese Adresse zu einer neuen Seite? Ein Modul kann daneben noch alte Ansichten haben. */
export function isNeueSeite(ort: Pick<Path, 'pathname' | 'search'>): boolean {
  const modul = modulAusPfad(ort.pathname);
  if (modul === null || !NEUE_MODULE.has(modul.key)) return false;
  // Gedruckt wird aus der bisherigen Druckseite.
  if (modul.key === 'etb') return !ort.pathname.endsWith('/druck');
  return (
    !isAlteKraefteAnsicht(ort) &&
    !isAlteAuftraegeAnsicht(ort.pathname) &&
    !isAlteBetroffeneAnsicht(ort.pathname, ort.search)
  );
}

/** Zahlen, die etwas zu tun geben. Bestandszahlen wie „ETB 167“ stehen auf ihrer Seite. */
const ZU_TUN: ReadonlySet<ModulZaehlerQuelle> = new Set<ModulZaehlerQuelle>([
  'abloesung',
  'auftraege',
  'chat',
  'erinnerungen',
  'lagemeldungen',
  'meldungen',
  'nachforderungen',
  'wetter-pegel',
]);

/** Was ein Modul ohne Netz zeigen könnte, wo es die Liste für gesperrte Module nicht sagt. */
const WEITERE_DATEN: Readonly<Record<string, readonly string[]>> = {
  chat: [EINSATZ_KEYS.chatKanaele],
  dokumente: [EINSATZ_KEYS.dokumente],
  lageberichte: [EINSATZ_KEYS.lageberichte],
  nachforderungen: [EINSATZ_KEYS.nachforderungen],
};

export interface ModulPunkt {
  key: string;
  text: string;
  beschreibung?: string;
  pfad: string;
  /** Der Grund der Sperre. */
  gesperrt?: string;
  /** Was zu tun ist; `null`, solange die Zahl nicht stimmt. Ohne Arbeit fehlt sie. */
  zahl?: { wert: number; beschreibung: string } | null;
  /** Ohne Netz hat das Modul nichts vorzuzeigen. */
  isNichtGeladen: boolean;
}

export interface Bereich {
  key: BereichKey;
  text: string;
  icon: Kategorie['icon'];
  punkte: ModulPunkt[];
  /** Das zuletzt benutzte Modul, sonst das erste freie; `null`, wenn sicher keines frei ist. */
  pfad: string | null;
}

interface Umgebung {
  einsatzId: number;
  benutzerId: number | undefined;
  freigaben: ModulFreigaben | undefined;
  zaehler: ModulZaehlerMap;
  /** Ohne Netz der Cache, sonst `null`. */
  vorrat: QueryClient | null;
}

/** Für den Text am Punkt: ab 100 steht „99+“, das Modulblatt zeigt die volle Zahl. */
export const kurzeZahl = (wert: number): string => (wert > 99 ? '99+' : String(wert));

function zahlVon(modul: ModulEintrag, { freigaben, zaehler }: Umgebung): ModulPunkt['zahl'] {
  const quelle = modul.zaehlerQuelle;
  if (!quelle || !ZU_TUN.has(quelle) || istModulGesperrt(modul, freigaben)) return undefined;
  const stand = zaehler[quelle];
  // Das Wetter meldet ohne verwertbaren Stand nichts, dort hieße „—“ dauerhaft „lädt“.
  if (!stand) return quelle === 'wetter-pegel' && freigaben ? undefined : null;
  return stand.wert > 0 ? stand : undefined;
}

function hasVorrat(vorrat: QueryClient, einsatzId: number, key: string): boolean {
  const praefixe = LISTEN[key]?.praefixe ?? WEITERE_DATEN[key];
  // Unbekannt: nichts behaupten.
  if (!praefixe) return true;
  return praefixe.some((praefix) =>
    vorrat
      .getQueryCache()
      .findAll({ queryKey: [praefix, einsatzId] })
      .some((q) => q.state.data !== undefined),
  );
}

function modulPunkt(modul: ModulEintrag, umgebung: Umgebung): ModulPunkt {
  const { einsatzId, freigaben, vorrat } = umgebung;
  const zahl = zahlVon(modul, umgebung);
  const isGesperrt = istModulGesperrt(modul, freigaben);
  return {
    key: modul.key,
    text: modul.label,
    beschreibung: modul.beschreibung,
    pfad: modulZeilenPfad(einsatzId, modul, Boolean(zahl)),
    gesperrt: isGesperrt ? KEINE_BERECHTIGUNG : undefined,
    zahl,
    isNichtGeladen: !isGesperrt && vorrat !== null && !hasVorrat(vorrat, einsatzId, modul.key),
  };
}

/**
 * Solange die Rechte unbekannt sind, steht der Bereich offen wie jedes Modul (`istSprungGesperrt`):
 * Ein Schloss behauptete, es fehle das Recht. Wer so früh drückt, landet im Modulwächter des Rahmens.
 */
function zielOhneRechte(kategorie: KategorieKey, gemerkt: string | null): ModulEintrag | null {
  const module = navigationsModule(kategorie).filter((m) => m.status === 'fertig');
  return module.find((m) => m.key === gemerkt) ?? module[0] ?? null;
}

/**
 * „Einheiten“ und „Kräfte“ führen hier auf dieselbe Seite. Wer „Kräfte“ öffnen darf, sieht nur das.
 * Sonst bleibt „Einheiten“ stehen und führt über `pages/EinheitenWeiterleitung.tsx` auf die Tafel:
 * Der Server meldet „Kräfte“ offen, sobald „Einheiten“ offen ist (LLH-2689), auch wenn „Kräfte“
 * selbst ausgeblendet oder nicht lesbar ist. Adresse und Suche kennen weiter beide.
 */
function isDoppelt(modul: ModulEintrag, freigaben: ModulFreigaben | undefined): boolean {
  if (modul.key !== 'einheiten') return false;
  const kraefte = navigationsModule(modul.kategorie).find((m) => m.key === 'kraefteuebersicht')!;
  return istModulSichtbar(kraefte, freigaben) && !istModulGesperrt(kraefte, freigaben);
}

/** Bereiche und Module, wie Kopf, Ortszeile und Modulblatt sie zeigen; Ausgeblendetes fehlt. */
export function buildBereiche(umgebung: Umgebung): Bereich[] {
  const { einsatzId, benutzerId, freigaben } = umgebung;
  return kategorien
    .filter((k): k is Kategorie & { key: BereichKey } => k.key !== 'einstellungen')
    .map(({ key, kurz, icon }) => {
      const gemerkt =
        benutzerId === undefined ? null : loadKategorieModul(benutzerId, einsatzId, key);
      const ziel = freigaben
        ? rueckkehrModul(key, gemerkt, freigaben)
        : zielOhneRechte(key, gemerkt);
      return {
        key,
        text: kurz,
        icon,
        punkte: navigationsModule(key)
          .filter((m) => istModulSichtbar(m, freigaben) && !isDoppelt(m, freigaben))
          .map((m) => modulPunkt(m, umgebung)),
        pfad: ziel && einsatzModulPfad(einsatzId, modulZielRoute(ziel)),
      };
    });
}

/** Module, die einander in der Navigation vertreten: Beide führen auf die Tafel. */
const VERTRETER: Readonly<Record<string, string>> = {
  einheiten: 'kraefteuebersicht',
  kraefteuebersicht: 'einheiten',
};

/**
 * Der Punkt, auf dem man steht: das Modul der Adresse. „Kräfte“ und „Einheiten“ vertreten einander,
 * denn beide führen auf die Tafel: an einer Einheit „Kräfte“, wo „Einheiten“ fehlt, und auf der Tafel
 * „Einheiten“, wo „Kräfte“ ausgeblendet ist (LLH-2689).
 */
export function currentPunkt(
  bereiche: readonly Bereich[],
  modul: Pick<ModulEintrag, 'key' | 'label'> | null,
): Pick<ModulPunkt, 'key' | 'text'> | null {
  if (!modul) return null;
  const punkte = bereiche.flatMap((b) => b.punkte);
  const vertreter = VERTRETER[modul.key];
  const stellvertretend = vertreter && punkte.find((p) => p.key === vertreter);
  if (stellvertretend && !punkte.some((p) => p.key === modul.key))
    return { key: stellvertretend.key, text: stellvertretend.text };
  return { key: modul.key, text: modul.label };
}

/** Der Bereich zu einer Kategorie der Adresse; Einstellungen und Unbekanntes gehören zur Führung. */
export const bereichVon = (kategorie: KategorieKey | null): BereichKey =>
  kategorie === null || kategorie === 'einstellungen' ? 'fuehrung' : kategorie;
