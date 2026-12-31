import type { ReactNode } from 'react';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { zeitraumZeit } from '../../anzeige/zeitfenster';
import { isStandVeraltet } from '../../api/abrufZustand';
import { useLetzteLagebesprechung } from '../../lagebesprechung/useLetzteLagebesprechung';
import { serverJetzt } from '../../offline/serveruhr';
import type { RichtungFilter } from '../../routing/deeplinks';
import { Taste, Zustandszeile } from '../bausteine';
import { Ausstehend, type AusstehendeGruppe } from './Ausstehend';
import { BisHierEingearbeitet } from './BisHierEingearbeitet';
import { GehalteneZeilen } from '../liste/GehalteneZeilen';
import { GRUPPE_TITEL } from './gruppen';
import { LageEingrenzen } from './LageEingrenzen';
import {
  describeLageFilter,
  findNachtraege,
  getNachtragVon,
  toEinarbeiten,
  type LageGruppe,
} from './lageSicht';
import { LageZeile } from './LageZeile';
import { AlterStand, OhneListe } from '../liste/ListenStand';
import { nenntNeues } from './neues';
import type { HalteGruppe } from '../liste/useGehalteneZeilen';
import type { LageSchritte, Lagemeldungen } from './useLage';
import type { MeldungenAdresse } from './useMeldungenAdresse';
import { meldungZiel, type Ziel } from './ziel';

interface LageListeProps {
  einsatzId: number;
  lagemeldungen: Lagemeldungen;
  /** Was der Filter übrig lässt, und davon, was die Suche trifft. */
  eingegrenzt: number;
  gruppen: readonly LageGruppe[];
  isSuchend: boolean;
  isOhneNetz: boolean;
  adresse: MeldungenAdresse;
  richtung: RichtungFilter;
  /** `id` der Fläche mit den Filtern; `null`: zugeklappt. */
  eingrenzen: string | null;
  /** Klappt sie zu: Mit der Wahl steht da, was sie übrig lässt. */
  onEingegrenzt: () => void;
  /** Darf die Person „Eingearbeitet“ setzen? */
  darf: boolean;
  /** Liest sie auch die Meldungen, aus denen etwas in die Lage kommt? */
  hasMeldungen: boolean;
  zeit: (utc: string) => string;
  standText: (query: { dataUpdatedAt: number }) => string;
  aktiv: Ziel | null;
  arbeiteAlleEin: LageSchritte['arbeiteAlleEin'];
  /** Was hier erfasst ist und der Server noch nicht hat. */
  ausstehende: readonly AusstehendeGruppe[];
  /** Siehe `GehalteneZeilen`. */
  bekannte: ReadonlySet<Ziel>;
  ansicht: string;
  schritt: string;
}

/** Die Sicht „Lage“: was noch einzuarbeiten ist und was schon in der Lage steht. */
export function LageListe({
  einsatzId,
  lagemeldungen: { query, zustand, liste },
  eingegrenzt,
  gruppen,
  isSuchend,
  isOhneNetz,
  adresse,
  richtung,
  eingrenzen,
  onEingegrenzt,
  darf,
  hasMeldungen,
  zeit,
  standText,
  aktiv,
  arbeiteAlleEin,
  ausstehende,
  bekannte,
  ansicht,
  schritt,
}: LageListeProps) {
  const { zeitzone: zone, zeitdarstellung: darstellung } = useAnzeigeKonventionen().konventionen;
  const { von: letzteLb, stand: besprechung } = useLetzteLagebesprechung(einsatzId);
  const { lageFilter: filter, setLageFilter, clearEingrenzung } = adresse;
  const bezug = { jetzt: serverJetzt(), zone, letzteLb, darstellung };
  const isDa = zustand === 'daten';
  const hinweis = describeLageFilter(
    filter,
    richtung,
    bezug,
    isDa ? eingegrenzt : null,
    isDa ? liste.length : null,
  );
  const nachtraege = findNachtraege(liste, filter, richtung, {
    von: letzteLb,
    abgehaltenAt: besprechung?.abgehalten_at,
  });
  const erneut = { query, isOhneNetz, onErneut: () => void query.refetch() };

  const renderListe = (): ReactNode => {
    if (zustand !== 'daten') return <OhneListe zustand={zustand} was="Lagemeldungen" {...erneut} />;
    const zeilen: HalteGruppe<Ziel>[] = [
      ...(isSuchend || hinweis ? [] : ausstehende).map((gruppe) => ({
        key: gruppe.key,
        titel: GRUPPE_TITEL[gruppe.key],
        zeilen: [],
        unten: <Ausstehend gruppe={gruppe} zeit={zeit} />,
      })),
      ...gruppen.map(({ key, titel, eintraege }) => ({
        key,
        titel,
        zahl: eintraege.length,
        zeilen: eintraege.map((l) => ({
          key: meldungZiel(l.meldung_id),
          id: meldungZiel(l.meldung_id),
          inhalt: <LageZeile eintrag={l} zeit={zeit} />,
        })),
        unten: (wartend: ReadonlySet<Ziel>) => {
          const stehen = eintraege.filter((l) => !wartend.has(meldungZiel(l.meldung_id)));
          // Eine allein ist in ihrer Akte mit einem Druck eingearbeitet.
          if (key !== 'einarbeiten' || !darf || stehen.length < 2) return null;
          return (
            <BisHierEingearbeitet
              {...toEinarbeiten([{ key, titel, eintraege: stehen }])}
              gesperrt={isOhneNetz ? 'ohne Netz' : undefined}
              adresse={adresse.grund}
              arbeiteAlleEin={arbeiteAlleEin}
            />
          );
        },
      })),
    ];
    return (
      <GehalteneZeilen<Ziel>
        gruppen={zeilen}
        // Nichts in der Lage eilt so, dass es sich vordrängt.
        sofort=""
        alle={liste.map((l) => meldungZiel(l.meldung_id))}
        bekannte={bekannte}
        ansicht={[ansicht, richtung, ...Object.values(filter)].join('|')}
        schritt={schritt}
        nennt={(neue, weitere) => nenntNeues(neue, weitere, 'Lagemeldung')}
        aktiv={aktiv}
        onWahl={(ziel) => adresse.open(ziel)}
        leer={
          gruppen.length === 0 && (
            <div className="ll-listenseite-zeile">
              {liste.length > 0 ? (
                <Zustandszeile zustand="gefiltertLeer" text="Lagemeldungen" />
              ) : (
                <p>
                  Noch keine Meldung in der Lage.
                  {hasMeldungen && ' In einer Meldung „In die Lage“ wählen.'}
                </p>
              )}
            </div>
          )
        }
      />
    );
  };

  return (
    <>
      {eingrenzen !== null && (
        <LageEingrenzen
          id={eingrenzen}
          filter={filter}
          bezug={bezug}
          onFilter={(neu) => {
            setLageFilter(neu);
            onEingegrenzt();
          }}
        />
      )}
      {isDa && (isStandVeraltet(query) || isOhneNetz) && (
        <AlterStand stand={standText(query)} {...erneut} />
      )}
      {hinweis && (
        <div className="ll-listenseite-zeile">
          <p role="status">{hinweis}</p>
          <Taste onClick={clearEingrenzung}>aufheben</Taste>
        </div>
      )}
      {nachtraege.length > 0 && letzteLb && !isSuchend && (
        <div className="ll-listenseite-zeile">
          <p role="status">
            {nachtraege.length === 1 ? '1 Nachtrag fehlt' : `${nachtraege.length} Nachträge fehlen`}{' '}
            hier: geschehen vor {zeitraumZeit(letzteLb, bezug)}.
          </p>
          <Taste onClick={() => setLageFilter({ von: getNachtragVon(nachtraege), bis: undefined })}>
            {nachtraege.length === 1 ? 'Nachtrag zeigen' : 'Nachträge zeigen'}
          </Taste>
        </div>
      )}
      {renderListe()}
    </>
  );
}
