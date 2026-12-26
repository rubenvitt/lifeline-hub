import type { ReactNode } from 'react';
import { isNichtGeladen } from '../../api/abrufZustand';
import { funktionText } from '../../kraefte/einsatzfunktionKern';
import { einheitDetailPfad } from '../../routing/deeplinks';
import { Kennung, Klappe, Verweis, Zustandszeile } from '../bausteine';
import type { BeendeteQueries } from '../../kraefte/useBeendete';

interface BeendeteProps {
  einsatzId: number;
  beendete: BeendeteQueries;
  zeit: (utc: string) => string;
}

interface Zeile {
  key: string;
  name: ReactNode;
  zusatz?: string | null;
  um?: string | null;
}

/** „Entlassen 3, Aufgelöst 1, Aus dem Einsatz genommen 2“ unter der Tafel, jedes zum Aufklappen. */
export function Beendete({ einsatzId, beendete, zeit }: BeendeteProps) {
  const { personal, fahrzeuge, einheiten, material } = beendete;
  const gruppen: { titel: string; isUnvollstaendig: boolean; zeilen: Zeile[] }[] = [
    {
      titel: 'Entlassen',
      isUnvollstaendig: isNichtGeladen(personal) || isNichtGeladen(fahrzeuge),
      zeilen: [
        ...(personal.data ?? []).map((p) => ({
          key: `p-${p.id}`,
          name: p.name,
          zusatz: funktionText(p),
          um: p.beendet_at,
        })),
        ...(fahrzeuge.data ?? []).map((f) => ({
          key: `f-${f.id}`,
          name: <Kennung>{f.funkrufname}</Kennung>,
          zusatz: f.fahrzeugtyp,
          um: f.beendet_at,
        })),
      ],
    },
    {
      titel: 'Aufgelöst',
      isUnvollstaendig: isNichtGeladen(einheiten),
      zeilen: (einheiten.data ?? []).map((e) => ({
        key: `e-${e.id}`,
        name: (
          <Verweis ziel={einheitDetailPfad(einsatzId, e.id, { ansicht: 'seite' })}>
            {e.name}
          </Verweis>
        ),
        um: e.aufgeloest_at,
      })),
    },
    {
      titel: 'Aus dem Einsatz genommen',
      isUnvollstaendig: isNichtGeladen(material),
      zeilen: (material.data ?? []).map((m) => ({
        key: `m-${m.id}`,
        name: m.bezeichnung,
        zusatz: `Menge ${m.menge}`,
        um: m.beendet_at,
      })),
    },
  ];
  return gruppen.map(({ titel, isUnvollstaendig, zeilen }) => (
    <div key={titel}>
      {zeilen.length > 0 && (
        <Klappe titel={titel} zahl={zeilen.length}>
          <ul className="ll-beendete">
            {zeilen.map(({ key, name, zusatz, um }) => (
              <li key={key}>
                <span>
                  {name}
                  {zusatz && `, ${zusatz}`}
                </span>
                {um && <span className="ll-beendete-zeit">{zeit(um)}</span>}
              </li>
            ))}
          </ul>
        </Klappe>
      )}
      {isUnvollstaendig && <Zustandszeile zustand="nichtGeladen" text={titel} />}
    </div>
  ));
}
