import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Modal } from 'antd';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { loeseEinheitAuf } from '../../api/einheiten';
import { einsatzKeys } from '../../api/queryKeys';
import type { Einheit, EinsatzFahrzeug, EinsatzPersonal, Einsatzabschnitt } from '../../api/types';
import { Knopfreihe } from '../../components/instrument';
import type { MenueEintrag } from '../../components/MenueAusloeser';
import { SpeicherFehler } from '../../components/SpeicherHinweis';
import { useNewGesture } from '../../pages/einsatzabschnitte/useNewGesture';
import { abschnittRang } from '../kraeftebaumKern';
import type { RasterZeile } from '../meldebildRaster';
import {
  aufloesenFolge,
  fahrzeugSperre,
  namenAus,
  personZiele,
  unterstellZiele,
  zugZuSchritt,
  type Schritt,
  type ZiehDaten,
  type ZielDaten,
} from './umgliedernKern';
import EinheitEntlassen from './EinheitEntlassen';
import { useUmgliedern, type UmgliedernApi } from './useUmgliedern';
import ZielWahl, { type ZielFrage } from './ZielWahl';

/** Menüwege einer Person auf der Tafel (LLH-2541). */
export interface PersonUmgliedern {
  person: (p: RasterZeile, karte: RasterZeile) => readonly MenueEintrag[];
  onPerson: (key: string, p: RasterZeile, karte: RasterZeile) => void;
}

export interface TafelUmgliedernEingabe {
  einsatzId: number;
  einheiten: readonly Einheit[];
  fahrzeuge: readonly EinsatzFahrzeug[];
  personal: readonly EinsatzPersonal[];
  /** Abschnitte; `null` ohne Freigabe (dann fehlt „Abschnitt“ im Menü). */
  abschnitte: readonly Einsatzabschnitt[] | null;
  /** Warum Einheiten nicht geschrieben werden dürfen; `null` mit Recht. */
  einheitenGrund: string | null;
  /** Warum Fahrzeuge nicht geschrieben werden dürfen; `null` mit Recht. */
  fahrzeugGrund: string | null;
  /** „Ansehen“ einer Person: Seitenblick der Karte mit hervorgehobener Person. */
  onAnsehen: (karteKey: string, mittelKey: string) => void;
}

export interface TafelUmgliedern {
  /**
   * Einträge fürs ⋮ einer Karte: Abschnitt ▸, Unterstellen unter …, Entlassen … und Auflösen …
   * (Gefahr).
   */
  kartenEintraege: (z: RasterZeile) => readonly MenueEintrag[];
  /** Bedient einen Eintrag aus {@link kartenEintraege}; `false` für fremde Schlüssel. */
  onKarte: (key: string, z: RasterZeile) => boolean;
  personen: PersonUmgliedern;
  /** Ziehen ist möglich (Schreibrecht Einheiten). */
  ziehbar: boolean;
  /** Fahrzeugzeilen sind Ziele (Schreibrecht Fahrzeuge). */
  fahrzeugZiele: boolean;
  ziehe: (z: ZiehDaten, ziel: ZielDaten) => void;
  api: UmgliedernApi;
  /** Ein Dialog ist offen: die Tafel hält (Schleuse). */
  offen: boolean;
  dialoge: ReactNode;
}

const OHNE = 'abschnitt:ohne';

/**
 * Umgliedern auf der Kräfte-Tafel (LLH-2541, Entwurf
 * `docs/superpowers/specs/2026-12-09-jcfdl3w5-kraefte-umgliedern-design.md`): die Menüwege an Karte
 * und Name, der Weg zum Ziehen, die Rückfrage vor dem Auflösen und die Quittung. Die Seite reicht
 * Listen und Rechte herein und hängt `dialoge` einmal ein.
 */
export function useTafelUmgliedern(e: TafelUmgliedernEingabe): TafelUmgliedern {
  const { einsatzId, einheiten, fahrzeuge, personal, einheitenGrund, fahrzeugGrund, onAnsehen } = e;
  const abschnitte = e.abschnitte;
  const qc = useQueryClient();
  const namen = useMemo(
    () => namenAus(einheiten, fahrzeuge, abschnitte ?? []),
    [einheiten, fahrzeuge, abschnitte],
  );
  const api = useUmgliedern(einsatzId, namen);
  const [frage, setFrage] = useState<ZielFrage | null>(null);
  const [aufloesenFuer, setAufloesenFuer] = useState<RasterZeile | null>(null);
  const [entlassenFuer, setEntlassenFuer] = useState<{ id: number; name: string } | null>(null);
  const darf = einheitenGrund == null;

  const einheitVon = useCallback(
    (eid: number | null) => (eid == null ? undefined : einheiten.find((x) => x.id === eid)),
    [einheiten],
  );
  const personVon = useCallback(
    (p: RasterZeile) =>
      p.mittelId == null ? undefined : personal.find((x) => x.id === p.mittelId),
    [personal],
  );

  /** Abschnitte in der Folge der Tafel: Sortierung, Unterabschnitte unter ihrem Abschnitt. */
  const abschnittFolge = useMemo(() => {
    if (!abschnitte) return [];
    const sortiert = [...abschnitte].sort((a, b) => a.sortier - b.sortier || a.id - b.id);
    const rang = abschnittRang(sortiert);
    return sortiert.sort((a, b) => (rang.get(a.id) ?? 0) - (rang.get(b.id) ?? 0));
  }, [abschnitte]);

  const kartenEintraege = useCallback(
    (z: RasterZeile): readonly MenueEintrag[] => {
      const x = einheitVon(z.einheitId);
      if (!x) return [];
      const gesperrt = darf ? {} : { gesperrt: true as const };
      const eigen = x.abschnitt_id ?? null;
      return [
        ...(abschnitte
          ? [
              {
                key: 'abschnitt',
                label: 'Abschnitt',
                ...gesperrt,
                unter: [
                  ...abschnittFolge.map((a) => ({
                    key: `abschnitt:${a.id}`,
                    label: a.name,
                    ...(eigen === a.id ? { gewaehlt: true as const } : {}),
                  })),
                  {
                    key: OHNE,
                    label: 'Ohne Abschnitt',
                    ...(eigen == null ? { gewaehlt: true as const } : {}),
                  },
                ],
              },
            ]
          : []),
        { key: 'unterstellen', label: 'Unterstellen unter …', ...gesperrt },
        { key: 'entlassen', label: 'Entlassen …', ...gesperrt },
        { key: 'aufloesen', label: 'Auflösen …', gefahr: true as const, ...gesperrt },
      ];
    },
    [einheitVon, darf, abschnitte, abschnittFolge],
  );

  const onKarte = useCallback(
    (key: string, z: RasterZeile): boolean => {
      const x = einheitVon(z.einheitId);
      if (!x) return false;
      if (key.startsWith('abschnitt:')) {
        const nach = key === OHNE ? null : Number(key.slice('abschnitt:'.length));
        api.fuehreAus({
          art: 'abschnitt',
          eid: x.id,
          name: x.name,
          von: x.abschnitt_id ?? null,
          nach,
        });
        return true;
      }
      if (key === 'unterstellen') {
        const von = x.ueber_einheit_id ?? null;
        const optionen = unterstellZiele(einheiten, abschnitte ?? [], x.id).filter(
          (o) => o.id !== von,
        );
        setFrage({
          titel: `${x.name} unterstellen unter …`,
          gruppen: [
            ...(von != null
              ? [
                  {
                    titel: null,
                    optionen: [
                      {
                        key: 'keine',
                        label: 'Keiner Einheit unterstellen',
                        tiefe: 0,
                        gesperrt: null,
                      },
                    ],
                  },
                ]
              : []),
            {
              titel: null,
              optionen: optionen.map((o) => ({
                key: String(o.id),
                label: o.name,
                tiefe: o.tiefe,
                gesperrt: null,
              })),
            },
          ],
          onWahl: (k) =>
            api.fuehreAus({
              art: 'unterstellen',
              eid: x.id,
              name: x.name,
              von,
              nach: k === 'keine' ? null : Number(k),
            }),
        });
        return true;
      }
      if (key === 'entlassen') {
        setEntlassenFuer({ id: x.id, name: x.name });
        return true;
      }
      if (key === 'aufloesen') {
        setAufloesenFuer(z);
        return true;
      }
      return false;
    },
    [einheitVon, einheiten, abschnitte, api],
  );

  const personen = useMemo<PersonUmgliedern>(
    () => ({
      person: (p) => {
        const ep = personVon(p);
        const gesperrt = darf ? {} : { gesperrt: true as const };
        // Vom Fahrzeug herunter braucht das Schreibrecht Fahrzeuge.
        const vomFahrzeug =
          ep && fahrzeugSperre({ unit_id: null, vehicle_id: ep.fahrzeug_id ?? null }, fahrzeugGrund)
            ? { gesperrt: true as const }
            : gesperrt;
        return [
          { key: 'einheit', label: 'In Einheit …', ...gesperrt },
          ...(ep?.einheit_id != null
            ? [{ key: 'loesen', label: 'Aus Einheit lösen', ...vomFahrzeug }]
            : []),
          { key: 'ansehen', label: 'Ansehen' },
        ];
      },
      onPerson: (key, p, karte) => {
        if (key === 'ansehen') {
          onAnsehen(karte.key, p.key);
          return;
        }
        const ep = personVon(p);
        if (!ep) return;
        const von = { unit_id: ep.einheit_id ?? null, vehicle_id: ep.fahrzeug_id ?? null };
        if (key === 'loesen') {
          api.fuehreAus({
            art: 'person',
            epId: ep.id,
            name: ep.name,
            von,
            nach: { unit_id: null, vehicle_id: null },
          });
          return;
        }
        if (key !== 'einheit') return;
        const gruppen = personZiele(einheiten, fahrzeuge, abschnitte ?? [], von, fahrzeugGrund);
        setFrage({
          titel: `${ep.name} in Einheit …`,
          gruppen: gruppen.map((g) => ({
            titel: g.titel,
            optionen: g.ziele.map((z) => ({
              key: z.key,
              label: z.fahrzeug == null ? z.einheit : `${z.einheit} · ${z.fahrzeug}`,
              tiefe: z.tiefe + (z.fahrzeug == null ? 0 : 1),
              gesperrt: z.gesperrt,
            })),
          })),
          onWahl: (k) => {
            const ziel = gruppen.flatMap((g) => g.ziele).find((z) => z.key === k);
            if (!ziel) return;
            api.fuehreAus({
              art: 'person',
              epId: ep.id,
              name: ep.name,
              von,
              nach: { unit_id: ziel.einheitId, vehicle_id: ziel.fahrzeugId },
            });
          },
        });
      },
    }),
    [personVon, darf, onAnsehen, api, einheiten, fahrzeuge, abschnitte, fahrzeugGrund],
  );

  const ziehe = useCallback(
    (z: ZiehDaten, ziel: ZielDaten) => {
      const s: Schritt | null = zugZuSchritt(z, ziel);
      if (s) api.fuehreAus(s);
    },
    [api],
  );

  const aufloesen = useMutation({
    mutationFn: (eid: number) => loeseEinheitAuf(einsatzId, eid),
    onSuccess: () => {
      setAufloesenFuer(null);
      for (const key of [
        einsatzKeys.einheiten(einsatzId),
        einsatzKeys.personal(einsatzId),
        einsatzKeys.fahrzeuge(einsatzId),
        einsatzKeys.etb(einsatzId),
      ]) {
        void qc.invalidateQueries({ queryKey: key });
      }
    },
  });
  const isNewGestureAufloesen = useNewGesture(aufloesenFuer !== null);
  const schliesseAufloesen = () => {
    if (aufloesen.isPending || !isNewGestureAufloesen()) return;
    setAufloesenFuer(null);
    aufloesen.reset();
  };
  const untereinheiten =
    aufloesenFuer?.einheitId != null
      ? einheiten.filter((x) => x.ueber_einheit_id === aufloesenFuer.einheitId && !x.aufgeloest_at)
          .length
      : 0;

  const dialoge = (
    <>
      <ZielWahl frage={frage} onSchliessen={() => setFrage(null)} />
      <EinheitEntlassen
        einsatzId={einsatzId}
        einheit={entlassenFuer}
        onSchliessen={() => setEntlassenFuer(null)}
        onEntlassen={(eid, name) => {
          setEntlassenFuer(null);
          api.zeigeEntlassung(eid, name);
        }}
      />
      {/* Die Rückfrage vor dem Unumkehrbaren steht als `<Modal>`, nicht im Menü (LFH-683). */}
      <Modal
        open={aufloesenFuer !== null}
        title={aufloesenFuer ? `${aufloesenFuer.bezeichnung} auflösen?` : undefined}
        onCancel={schliesseAufloesen}
        closable={!aufloesen.isPending}
        keyboard={!aufloesen.isPending}
        destroyOnHidden
        footer={
          <Knopfreihe fuss>
            <Button onClick={schliesseAufloesen} disabled={aufloesen.isPending}>
              Abbrechen
            </Button>
            <Button
              danger
              loading={aufloesen.isPending}
              onClick={() => {
                if (!aufloesenFuer?.einheitId || !isNewGestureAufloesen()) return;
                aufloesen.mutate(aufloesenFuer.einheitId);
              }}
            >
              Auflösen
            </Button>
          </Knopfreihe>
        }
      >
        {aufloesenFuer && <p>{aufloesenFolge(aufloesenFuer, untereinheiten)}</p>}
        {aufloesen.isError && (
          <SpeicherFehler
            fehler={aufloesen.error}
            titel="Nicht aufgelöst"
            fallback="Auflösen fehlgeschlagen"
          />
        )}
      </Modal>
    </>
  );

  return {
    kartenEintraege,
    onKarte,
    personen,
    ziehbar: darf,
    fahrzeugZiele: darf && fahrzeugGrund == null,
    ziehe,
    api,
    offen: frage !== null || aufloesenFuer !== null || entlassenFuer !== null,
    dialoge,
  };
}
