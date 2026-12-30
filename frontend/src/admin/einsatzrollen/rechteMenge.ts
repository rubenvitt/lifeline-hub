import type { PermissionCatalog } from '../../api/types';
import {
  istModulAusblendbar,
  kategorien,
  MODUL_KEYS,
  modulRegistry,
  type KategorieKey,
  type ModulEintrag,
} from '../../einsatz/modulRegistry';
import { ERFASSBARE_MODULE, modulRecht, type EinsatzRecht } from '../../einsatz/rechte';

/**
 * Logik des Rechtebaums der Seite „Einsatzrollen“ (LLH-2282, Entwurf
 * `docs/superpowers/specs/2026-12-07-ryz4tkb6-rechtematrix-einsatzrollen-design.md`, §1 und §10).
 * Reine Funktionen über einer Menge von Rechte-Schlüsseln; Matrix und Baum zeichnen nur.
 *
 * Eine Gruppe ist eine Menge von Rechten: die Kopfzelle „Lage · Schreiben“ der Matrix, ein Knoten
 * „Einsatz verwalten“ im Baum. Sie ist an, aus oder teilweise gesetzt; umschalten setzt eine nicht
 * volle Gruppe ganz und nimmt eine volle ganz heraus.
 *
 * Abhängigkeit wie am Server (`pruefe_rechte`, 422 sonst): Lesen ⊂ Erfassen ⊂ Schreiben (LLH-2526),
 * Erfassen nur, wo es das gibt. Schreiben oder Erfassen an setzt die Stufen darunter mit; Lesen
 * oder Erfassen ab nimmt die Stufen darüber mit.
 */

export type Rechtemenge = ReadonlySet<string>;

/** Eine Gruppe von Rechten, wie Matrix und Baum sie schalten. */
export interface RechteGruppe {
  rechte: readonly string[];
}

export type GruppenZustand = 'an' | 'aus' | 'teil';

const ERFASSBAR: ReadonlySet<string> = new Set(ERFASSBARE_MODULE);

/** `module:<m>:<stufe>` zerlegt; `null` bei einem Recht auf den Einsatz. */
function modulTeile(recht: string): { modul: string; stufe: string } | null {
  const teile = recht.split(':');
  if (teile.length !== 3 || teile[0] !== 'module') return null;
  return { modul: teile[1], stufe: teile[2] };
}

/** Wie viel der Gruppe gesetzt ist. Eine leere Gruppe ist aus. */
export function zustand(gruppe: RechteGruppe, menge: Rechtemenge): GruppenZustand {
  const gesetzt = gruppe.rechte.filter((r) => menge.has(r)).length;
  if (gesetzt === 0) return 'aus';
  return gesetzt === gruppe.rechte.length ? 'an' : 'teil';
}

/** Die Stufen, die eine Stufe des Moduls voraussetzt: Schreiben Erfassen (wo es das gibt) und
 *  Lesen, Erfassen Lesen. */
function voraussetzungen(modul: string, stufe: string): string[] {
  if (stufe === 'write') {
    return ERFASSBAR.has(modul)
      ? [modulRecht(modul, 'record'), modulRecht(modul, 'read')]
      : [modulRecht(modul, 'read')];
  }
  if (stufe === 'record') return [modulRecht(modul, 'read')];
  return [];
}

/** Hält „Lesen ⊂ Erfassen ⊂ Schreiben“: nach dem Setzen kommen die vorausgesetzten Stufen dazu,
 *  nach dem Entfernen fällt jede Stufe weg, der eine Voraussetzung fehlt. */
function abschliessen(menge: Set<string>, gesetzt: boolean): Set<string> {
  for (const recht of [...menge]) {
    const teile = modulTeile(recht);
    if (!teile) continue;
    const fehlt = voraussetzungen(teile.modul, teile.stufe).filter((v) => !menge.has(v));
    if (fehlt.length === 0) continue;
    if (gesetzt) fehlt.forEach((v) => menge.add(v));
    else menge.delete(recht);
  }
  return menge;
}

/**
 * Schaltet eine Gruppe oder ein einzelnes Recht um und gibt die neue Menge zurück; die übergebene
 * bleibt unverändert.
 */
export function umschalten(ziel: RechteGruppe | string, menge: Rechtemenge): Set<string> {
  const gruppe: RechteGruppe = typeof ziel === 'string' ? { rechte: [ziel] } : ziel;
  const neu = new Set(menge);
  const setzen = zustand(gruppe, menge) !== 'an';
  for (const recht of gruppe.rechte) {
    if (setzen) neu.add(recht);
    else neu.delete(recht);
  }
  return abschliessen(neu, setzen);
}

/** Kurzwort je Recht auf den Einsatz in der Zusammenfassung, wie am Server; `null` = eigener Teil. */
const VERWALTET: Record<EinsatzRecht, string | null> = {
  'incident:edit': 'Kopfdaten',
  'incident:modules': 'Module',
  'incident:members': 'Zugriff',
  'incident:devices': 'Geräte',
  'incident:helpers': 'Helfer',
  'incident:sharing': 'Freigaben',
  'incident:close': 'Abschluss',
  'incident:retention': 'Fristen',
  'incident:archive_read': null,
  'incident:privacy': 'Datenschutz',
  'incident:leadership': null,
  'incident:command': 'Führungswechsel',
  'incident:exercise': 'Übung',
};

function moduleText(n: number): string {
  return n === 1 ? '1 Modul' : `${n} Modulen`;
}

/** Ausblendbare Module (nur sie tragen Modulrechte), aus der Registry. */
const RECHTE_MODULE = MODUL_KEYS.filter(istModulAusblendbar);

/**
 * Was die Menge erlaubt, in einer Zeile — Spiegel von `einsatzrolle::zusammenfassung` am Server,
 * damit die Zeile „Darf“ schon vor dem Speichern stimmt und gleich bleibt, wenn der Server sie
 * danach liefert (`IncidentRole.summary`).
 */
export function zusammenfassung(menge: Rechtemenge): string {
  const liest = RECHTE_MODULE.filter((m) => menge.has(modulRecht(m, 'read'))).length;
  const schreibt = RECHTE_MODULE.filter((m) => menge.has(modulRecht(m, 'write'))).length;
  const erfasst = RECHTE_MODULE.filter(
    (m) => menge.has(modulRecht(m, 'record')) && !menge.has(modulRecht(m, 'write')),
  ).length;
  const teile: string[] = [];
  // Lesen je Modul (LLH-2526): nur genannt, wenn die Rolle nicht alles liest.
  if (liest === 0) teile.push('liest kein Modul');
  else if (liest < RECHTE_MODULE.length)
    teile.push(`liest ${liest} von ${RECHTE_MODULE.length} Modulen`);
  if (schreibt === RECHTE_MODULE.length) teile.push('schreibt in allen Modulen');
  else if (schreibt > 0) teile.push(`schreibt in ${moduleText(schreibt)}`);
  if (erfasst > 0) teile.push(`erfasst in ${moduleText(erfasst)}`);
  const verwaltet = (Object.keys(VERWALTET) as EinsatzRecht[])
    .filter((r) => menge.has(r) && VERWALTET[r] !== null)
    .map((r) => VERWALTET[r]);
  if (verwaltet.length > 0) teile.push(`verwaltet ${verwaltet.join(', ')}`);
  if (menge.has('incident:leadership')) teile.push('gehört zur Führung');
  if (menge.has('incident:archive_read')) teile.push('liest nach der Lesefrist');
  return teile.length === 0 ? 'liest nur' : teile.join('; ');
}

// ── Gestalt aus dem Katalog ──────────────────────────────────────────────────────────────

/** Eine Zeile der Matrix: ein Modul mit seinen Rechten (Erfassen nur, wo es das gibt). */
export interface MatrixModul {
  key: string;
  label: string;
  lesen: string;
  erfassen: string | null;
  schreiben: string;
}

/** Eine Kategorie der Navigation mit ihren Modulen, Kopf der Matrix. */
export interface MatrixKategorie {
  key: KategorieKey | 'weitere';
  label: string;
  module: MatrixModul[];
}

/** Eine Gruppe des Baums (alle Gruppen außer den Modulen). */
export interface BaumGruppe {
  key: string;
  rechte: string[];
}

/**
 * Die Module des Katalogs nach Kategorie der Navigation, in der Folge der Registry (Entwurf §10:
 * „Zeilen = Module nach Kategorie der Navigation“). Ein Modul, das die Registry nicht kennt (neuer
 * Server, älterer Client), steht unter „Weitere“ mit seinem Schlüssel, statt zu fehlen.
 */
export function matrixKategorien(katalog: PermissionCatalog): MatrixKategorie[] {
  const gruppe = katalog.groups.find((g) => g.key === 'module');
  const je = new Map<string, MatrixModul>();
  for (const recht of gruppe?.permissions ?? []) {
    if (!recht.module) continue;
    const modul = je.get(recht.module) ?? {
      key: recht.module,
      label: recht.module,
      lesen: modulRecht(recht.module, 'read'),
      erfassen: null,
      schreiben: modulRecht(recht.module, 'write'),
    };
    if (recht.level === 'read') modul.lesen = recht.key;
    if (recht.level === 'record') modul.erfassen = recht.key;
    if (recht.level === 'write') modul.schreiben = recht.key;
    je.set(recht.module, modul);
  }
  const nachRegistry = (eintraege: ModulEintrag[]) =>
    eintraege.flatMap((e) => {
      const modul = je.get(e.key);
      if (!modul) return [];
      je.delete(e.key);
      return [{ ...modul, label: e.label }];
    });
  const ergebnis: MatrixKategorie[] = kategorien
    .map((k) => ({
      key: k.key,
      label: k.label,
      module: nachRegistry(modulRegistry.filter((m) => m.kategorie === k.key)),
    }))
    .filter((k) => k.module.length > 0);
  if (je.size > 0) ergebnis.push({ key: 'weitere', label: 'Weitere', module: [...je.values()] });
  return ergebnis;
}

/** Die Gruppen des Baums in der Folge des Katalogs. */
export function baumGruppen(katalog: PermissionCatalog): BaumGruppe[] {
  return katalog.groups
    .filter((g) => g.key !== 'module')
    .map((g) => ({ key: g.key, rechte: g.permissions.map((p) => p.key) }));
}

/** Die Menge als Liste in der Folge des Katalogs (so sendet und vergleicht die Seite); was der
 *  Katalog nicht kennt, steht am Ende, damit der Server es benennen kann. */
export function inKatalogFolge(menge: Rechtemenge, katalog: PermissionCatalog): string[] {
  const folge = katalog.groups.flatMap((g) => g.permissions.map((p) => p.key));
  const bekannt = new Set(folge);
  return [...folge.filter((k) => menge.has(k)), ...[...menge].filter((k) => !bekannt.has(k))];
}

/** Lesen in allen Modulen des Katalogs: die Menge, mit der „Neue Rolle“ beginnt (LLH-2526). */
export function nurLesen(katalog: PermissionCatalog): string[] {
  return (katalog.groups.find((g) => g.key === 'module')?.permissions ?? [])
    .filter((p) => p.level === 'read')
    .map((p) => p.key);
}
