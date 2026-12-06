/**
 * Bedienung der Kanalbelegung (Funkplan › Sprechgruppen, LLH-2413): die Kanalbelegung ist das Ende
 * „Sprechgruppe“ der Verknüpfung zu Führungsstelle, Abschnitt, Einheit, externer Stelle und
 * Komponente (`fernmeldewesen/AGENTS.md`, „Sprechgruppen“). Hier steht, was die Zeile und ihre
 * Teilnehmer anbieten: das ⋮ der Zeile („Teilnehmer hinzufügen …“, bei der einsatzlokalen dazu
 * „Bearbeiten …“, „Entfernen“) und je Teilnehmer „Aus ‹Zeichen› lösen“ mit Rückgängig.
 *
 * Geschrieben wird nur über `SkizzenAktionen` (`ordneZu`, `loese`), dieselben Einzelwege wie am
 * anderen Ende. Eine selbst gelöste Zeile hält ihre Stelle als „Gelöst · Rückgängig“
 * (`components/useHoldGeloest.ts`), bis die Bedienung den Baustein verlassen hat.
 */
import { App } from 'antd';
import { useMutation } from '@tanstack/react-query';
import { createContext, useCallback, useMemo, useState } from 'react';
import type { MenueEintrag } from '../components/MenueAusloeser';
import type { PrimaerAktion, WeitereAktionen } from '../components/Datensicht';
import { useHoldGeloest } from '../components/useHoldGeloest';
import { useZeilenFehler, type ZeilenGrund } from '../components/useZeilenFehler';
import { schliesseRueckgaengig, zeigeRueckgaengig } from '../kommunikation/rueckgaengig';
import type { Fernmeldenetz } from './fernmeldeskizze';
import type { SkizzenAktionen } from './skizzenAktionen';
import { bedingungszeichenText } from './skizzenZeichen';
import { entfernenLage } from './sprechgruppeEntfernen';
import type { SprechgruppenTeilnehmer, SprechgruppenZeile } from './sprechgruppenplan';

export interface KanalBedienung {
  /** Der Schreibweg; `null`, wenn er gerade fehlt (ohne Verbindung, kein Schreibrecht). */
  aktionen: SkizzenAktionen | null;
  /** Warum der Schreibweg fehlt; die Kanalbelegung nennt es einmal über der Liste. */
  gesperrtGrund: string | null;
  netz: Fernmeldenetz;
  onZuordnen: (sprechgruppeId: number) => void;
  onBearbeiten: (sprechgruppeId: number) => void;
  onEntfernen: (sprechgruppeId: number) => void;
}

/** Betriebsart und Bezeichnung wie am Bedingungszeichen, z. B. „DMO 505“. */
export const kanalZeichen = (z: Pick<SprechgruppenZeile, 'betriebsart' | 'bezeichnung'>) =>
  bedingungszeichenText(z.betriebsart, z.bezeichnung);

/** „Teilnehmer hinzufügen …“ als sichtbarer Knopf: nur der Kartenplan, die Tabelle führt es im ⋮. */
export function kanalAktion(b: KanalBedienung): PrimaerAktion<SprechgruppenZeile> {
  return {
    etikett: 'Teilnehmer hinzufügen …',
    zugaenglicherName: (z) => `Teilnehmer hinzufügen … zu ${kanalZeichen(z)}`,
    gesperrt: () => b.aktionen === null,
    onKlick: (z) => b.onZuordnen(z.id),
  };
}

type ZeilenSchluessel = 'zuordnen' | 'bearbeiten' | 'entfernen';

/**
 * Das ⋮ der Zeile. Die Tabelle trägt nur das ⋮ (`mitZuordnen`): „Teilnehmer hinzufügen …“ steht
 * als erster Eintrag darin, auch bei der Katalogzeile, denn der Knopf daneben sprengte am Fükw die
 * Breite (e2e `funkplan.spec.ts`). Die Karte zeigt „Teilnehmer hinzufügen …“ als sichtbaren
 * Knopf (`kanalAktion`) und lässt es im ⋮ weg, damit es nicht doppelt steht. Bearbeiten und
 * Entfernen gibt es nur bei der einsatzlokalen Sprechgruppe (Stammdaten sind Admin-Fläche). Ohne
 * Schreibweg stehen die Einträge gesperrt da; „Entfernen“ nennt zusätzlich, was es sperrt
 * (Teilnehmer nicht vollständig bekannt, kein Schreibrecht an einem Teilnehmer).
 */
export function kanalWeitere(
  b: KanalBedienung,
  { mitZuordnen = false }: { mitZuordnen?: boolean } = {},
): WeitereAktionen<SprechgruppenZeile> {
  return {
    eintraege: (z) => {
      const ohneWeg = b.aktionen === null;
      const sperre = ohneWeg ? { gesperrt: true as const } : {};
      const zuordnen: MenueEintrag<ZeilenSchluessel>[] = mitZuordnen
        ? [{ key: 'zuordnen', label: 'Teilnehmer hinzufügen …', ...sperre }]
        : [];
      if (z.herkunft !== 'einsatzlokal') return zuordnen;
      const grund = ohneWeg ? null : (entfernenLage(b.netz, z.id, z.teilnehmer)?.gesperrt ?? null);
      const bearbeiten: MenueEintrag<ZeilenSchluessel> = {
        key: 'bearbeiten',
        label: 'Bearbeiten …',
        ...sperre,
      };
      const entfernen: MenueEintrag<ZeilenSchluessel> = {
        key: 'entfernen',
        label: grund ? `Entfernen (${grund})` : 'Entfernen',
        gefahr: true,
        ...(ohneWeg || grund ? { gesperrt: true as const } : {}),
      };
      return [...zuordnen, bearbeiten, entfernen];
    },
    zugaenglicherName: (z) => `Aktionen zu ${kanalZeichen(z)}`,
    onWahl: (key, z) => {
      if (key === 'zuordnen') b.onZuordnen(z.id);
      else if (key === 'bearbeiten') b.onBearbeiten(z.id);
      else if (key === 'entfernen') b.onEntfernen(z.id);
    },
  };
}

/** Ein Teilnehmer einer Zeile, wie ihn die Haltefolge führt; `pos` ist seine Stelle in der Zeile. */
export interface KanalPosten {
  id: number;
  zeile: SprechgruppenZeile;
  t: SprechgruppenTeilnehmer;
  pos: number;
}

/**
 * Setzt die gehaltenen (selbst gelösten) Teilnehmer an ihre Stelle zurück; eine Zeile, die mit dem
 * letzten Teilnehmer aus dem Plan fiel (Katalog ohne Zuordnung), steht mit ihnen am Ende.
 * Taucht ein Teilnehmer wieder in der Quelle auf, gewinnt die echte Zeile. Ist `imNetz` gegeben,
 * setzt nur eine Sprechgruppe, die noch im Netz steht, ihre Zeile wieder ein: eine entfernte
 * (hier oder an einem anderen Arbeitsplatz) hinterlässt keine Geisterzeile.
 */
export function verschmelzeGehaltene(
  daten: readonly SprechgruppenZeile[],
  gehalten: readonly KanalPosten[],
  imNetz?: ReadonlySet<number>,
): readonly SprechgruppenZeile[] {
  if (gehalten.length === 0) return daten;
  const je = new Map<number, KanalPosten[]>();
  for (const p of gehalten) je.set(p.zeile.id, [...(je.get(p.zeile.id) ?? []), p]);
  const inReihenfolge = (liste: readonly KanalPosten[]) => [...liste].sort((a, b) => a.pos - b.pos);
  const ergebnis = daten.map((z) => {
    const h = je.get(z.id);
    if (!h || z.teilnehmer.art === 'unbekannt') return z;
    const liste = [...z.teilnehmer.teilnehmer];
    const keys = new Set(liste.map((t) => t.key));
    for (const p of inReihenfolge(h)) {
      if (!keys.has(p.t.key)) liste.splice(Math.min(p.pos, liste.length), 0, p.t);
    }
    return { ...z, teilnehmer: { ...z.teilnehmer, teilnehmer: liste } };
  });
  const da = new Set(daten.map((z) => z.id));
  for (const [id, h] of je) {
    if (da.has(id) || (imNetz && !imNetz.has(id))) continue;
    ergebnis.push({
      ...h[0].zeile,
      teilnehmer: { art: 'vollstaendig', teilnehmer: inReihenfolge(h).map((p) => p.t) },
    });
  }
  return ergebnis;
}

/** Was die Teilnehmerzelle von der Kanalbelegung braucht; ohne Kontext ist sie nur Anzeige. */
export interface KanalTeilnehmerKontextWert {
  bedienung: KanalBedienung;
  posten: (zeile: SprechgruppenZeile, t: SprechgruppenTeilnehmer) => KanalPosten;
  isGeloest: (p: KanalPosten) => boolean;
  isLaufend: (p: KanalPosten) => boolean;
  isRueckgaengigLaufend: (p: KanalPosten) => boolean;
  grund: (p: KanalPosten) => ZeilenGrund | null;
  loese: (p: KanalPosten) => void;
  rueckgaengig: (p: KanalPosten) => void;
}

export const KanalTeilnehmerKontext = createContext<KanalTeilnehmerKontextWert | null>(null);

/**
 * Lösen und Rückgängig je Teilnehmer samt Haltefolge. `daten` kommt mit den gehaltenen
 * Teilnehmern zurück; `rootProps` gehören an den Baustein, der sie umschließt.
 */
export function useKanalTeilnehmer(
  einsatzId: number,
  daten: readonly SprechgruppenZeile[],
  bedienung: KanalBedienung | null,
) {
  const { message } = App.useApp();
  // Die Haltefolge führt Posten über eine Zahl; der Teilnehmer hat nur einen Schlüssel je Zeile.
  // Die Zuweisung ist stabil und je Schlüssel einmalig, also unabhängig vom Renderzeitpunkt.
  const [register] = useState(() => new Map<string, number>());
  const idFuer = useCallback(
    (sprechgruppeId: number, key: string) => {
      const schluessel = `${sprechgruppeId}|${key}`;
      const da = register.get(schluessel);
      if (da !== undefined) return da;
      const neu = register.size + 1;
      register.set(schluessel, neu);
      return neu;
    },
    [register],
  );
  const posten = useMemo(
    () =>
      daten.flatMap((zeile) =>
        zeile.teilnehmer.art === 'unbekannt'
          ? []
          : zeile.teilnehmer.teilnehmer.map((t, pos) => ({
              id: idFuer(zeile.id, t.key),
              zeile,
              t,
              pos,
            })),
      ),
    [daten, idFuer],
  );
  const halten = useHoldGeloest(posten, String(einsatzId));
  const gehalten = useMemo(
    () => halten.rows.filter((r) => r.isGeloest).map((r) => r.p),
    [halten.rows],
  );
  const gehaltenIds = useMemo(() => new Set(gehalten.map((p) => p.id)), [gehalten]);
  const netzSprechgruppen = bedienung?.netz.sprechgruppen;
  const verschmolzen = useMemo(
    () =>
      verschmelzeGehaltene(
        daten,
        gehalten,
        netzSprechgruppen && new Set(netzSprechgruppen.map((sg) => sg.id)),
      ),
    [daten, gehalten, netzSprechgruppen],
  );

  const fehler = useZeilenFehler<number>();
  const [laufend, setLaufend] = useState<ReadonlySet<number>>(() => new Set());
  const markiere = (id: number, an: boolean) =>
    setLaufend((alt) => {
      const neu = new Set(alt);
      if (an) neu.add(id);
      else neu.delete(id);
      return neu;
    });
  const aktionen = bedienung?.aktionen ?? null;

  const rueckgaengig = useMutation({
    mutationFn: (p: KanalPosten) => {
      if (!aktionen) throw new Error('Nicht änderbar');
      return aktionen.ordneZu(p.t.key, p.zeile.id, p.t.status);
    },
    onMutate: (p) => fehler.beginne(p.id),
    onSuccess: (_d, p) => halten.release(p.id),
    onError: (e, p) => fehler.melde(p.id, e, 'Rückgängig fehlgeschlagen'),
  });
  const loesen = useMutation({
    mutationFn: (p: KanalPosten) => {
      if (!aktionen) throw new Error('Nicht änderbar');
      return aktionen.loese(p.t.key, p.zeile.id);
    },
    onMutate: (p) => {
      fehler.beginne(p.id);
      markiere(p.id, true);
    },
    onSuccess: (_d, p) => {
      halten.add(p);
      zeigeRueckgaengig(message, `${p.t.name} aus ${kanalZeichen(p.zeile)} gelöst`, () =>
        rueckgaengig.mutate(p),
      );
    },
    onError: (e, p) => fehler.melde(p.id, e, 'Lösen fehlgeschlagen'),
    onSettled: (_d, _e, p) => markiere(p.id, false),
  });

  const kontext = useMemo<KanalTeilnehmerKontextWert | null>(
    () =>
      bedienung === null
        ? null
        : {
            bedienung,
            posten: (zeile, t) => ({
              id: idFuer(zeile.id, t.key),
              zeile,
              t,
              pos:
                zeile.teilnehmer.art === 'unbekannt' ? 0 : zeile.teilnehmer.teilnehmer.indexOf(t),
            }),
            isGeloest: (p) => gehaltenIds.has(p.id),
            isLaufend: (p) => laufend.has(p.id),
            isRueckgaengigLaufend: (p) =>
              rueckgaengig.isPending && rueckgaengig.variables?.id === p.id,
            grund: (p) => fehler.grund(p.id),
            loese: (p) => {
              if (!gehaltenIds.has(p.id) && !laufend.has(p.id)) loesen.mutate(p);
            },
            rueckgaengig: (p) => {
              if (rueckgaengig.isPending) return;
              // Derselbe Rückweg wie im Hinweis: der schließt sich, sonst schriebe sein Knopf
              // die Rücknahme ein zweites Mal.
              schliesseRueckgaengig(message);
              rueckgaengig.mutate(p);
            },
          },
    [bedienung, idFuer, gehaltenIds, laufend, rueckgaengig, loesen, fehler, message],
  );

  return { daten: verschmolzen, rootProps: halten.rootProps, kontext };
}
