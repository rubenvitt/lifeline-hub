import { Button, Input } from 'antd';
import { useId, useState, type DragEvent } from 'react';
import type { AbrufZustand } from '../../api/abrufZustand';
import { ZUSTAND_GRUND } from '../../api/abrufZustand';
import { MenueAusloeser } from '../../components/MenueAusloeser';
import { Augenbraue, monoStil, schriftStil, useRollen } from '../../components/instrument';
import { ZeilenFehler } from '../../components/SpeicherHinweis';
import type { ZeilenGrund } from '../../components/useZeilenFehler';
import type { PersonenFilter, PersonenPool as Pool, PoolPerson } from './arbeitsplatzKern';
import { innenkante } from '../../theme/randkante';

/** Datentyp beim Ziehen einer Person auf die Besatzung (nur innerhalb der Seite). */
export const PERSON_ZIEHEN_TYP = 'application/x-lfh-einsatzperson';

interface PersonenPoolProps {
  pool: Pool;
  zustand: AbrufZustand;
  filter: PersonenFilter;
  onFilter: (f: PersonenFilter) => void;
  suche: string;
  onSuche: (s: string) => void;
  /** Name der geöffneten Einheit, für „→ <Einheit>“. */
  einheitName: string;
  /** Der geöffneten Einheit zuordnen; ohne Recht `null` (dann keine Knöpfe, nichts ziehbar). */
  onZuordnen: ((epId: number) => void) | null;
  /** Einer anderen Einheit zuordnen („Andere Einheit“), Einträge ohne die geöffnete. */
  andere: readonly { key: string; label: string }[];
  onZuordnenAndere: ((epId: number, einheitId: number) => void) | null;
  /** Die Zuordnung dieser Person läuft. */
  laeuft: (epId: number) => boolean;
  /** Grund einer Ablehnung je Person. */
  fehler: (epId: number) => ZeilenGrund | null;
  /** „Disponieren“: Personal in den Einsatz holen; ohne Recht `null`. */
  onDisponieren: (() => void) | null;
}

/**
 * Personen rechts im Arbeitsplatz (LLH-2542, Entwurf LLH-2294): Suche und Filter (Frei, Alle, die
 * häufigsten Qualifikationen, Pause), freie Personen mit dem Hauptknopf „→ <Einheit>“, darunter
 * die Personen anderer Einheiten. Ziehen auf die Besatzung geht auch, ist aber nie der einzige Weg
 * (Fükw zuerst, Tablet mitdenken): der Knopf leistet dasselbe.
 */
export default function PersonenPool({
  pool,
  zustand,
  filter,
  onFilter,
  suche,
  onSuche,
  einheitName,
  onZuordnen,
  andere,
  onZuordnenAndere,
  laeuft,
  fehler,
  onDisponieren,
}: PersonenPoolProps) {
  const { token, rollen } = useRollen();
  const sucheId = useId();
  return (
    <aside aria-label="Personen" data-lfh="arbeitsplatz-personen" className="arbeitsplatz-spalte">
      <div className="arbeitsplatz-spaltenkopf">
        <Augenbraue als="h2">Personen</Augenbraue>
        {onDisponieren && <Button onClick={onDisponieren}>Disponieren</Button>}
      </div>
      <div style={{ padding: token.paddingSM, display: 'grid', gap: token.marginXS }}>
        <Input
          id={sucheId}
          aria-label="Personen suchen"
          allowClear
          placeholder="Name, Qualifikation"
          value={suche}
          onChange={(e) => onSuche(e.target.value)}
        />
        <div
          role="radiogroup"
          aria-label="Personen filtern"
          style={{ display: 'flex', flexWrap: 'wrap', gap: token.marginXXS }}
        >
          {pool.chips.map((c) => {
            const an = c.filter === filter;
            return (
              <button
                type="button"
                role="radio"
                aria-checked={an}
                key={c.filter}
                data-lfh="personen-filter"
                onClick={() => onFilter(c.filter)}
                className="arbeitsplatz-chip"
                style={{
                  border: `1px solid ${an ? rollen.bedien : rollen.linie}`,
                  background: an ? rollen.bedienFlaeche : rollen.flaeche2,
                  color: rollen.text,
                }}
              >
                {c.label} <span style={monoStil('monoKlein', 500)}>{c.zahl}</span>
              </button>
            );
          })}
        </div>
      </div>

      {zustand !== 'daten' ? (
        <p
          style={{ margin: token.paddingSM, color: rollen.gedaempft, ...schriftStil('textKlein') }}
        >
          {zustand === 'laden' ? 'Personen laden …' : ZUSTAND_GRUND[zustand]}
        </p>
      ) : (
        <>
          {pool.frei.length === 0 && pool.eingeteilt.length === 0 && pool.hier === 0 && (
            <p
              style={{
                margin: token.paddingSM,
                color: rollen.gedaempft,
                ...schriftStil('textKlein'),
              }}
            >
              {filter === 'frei' && suche.trim() === '' ? 'Niemand frei' : 'Keine Treffer'}
            </p>
          )}
          {pool.frei.length > 0 && (
            <ul aria-label="Frei" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {pool.frei.map((p) => (
                <FreiePerson
                  key={p.id}
                  person={p}
                  einheitName={einheitName}
                  onZuordnen={onZuordnen}
                  andere={andere}
                  onZuordnenAndere={onZuordnenAndere}
                  laeuft={laeuft(p.id)}
                  fehler={fehler(p.id)}
                />
              ))}
            </ul>
          )}
          {pool.eingeteilt.length > 0 && (
            <section style={{ paddingBlockStart: token.paddingSM }}>
              <Augenbraue als="h3" style={{ paddingInline: token.paddingSM, display: 'block' }}>
                Nicht frei · {pool.eingeteilt.length}
              </Augenbraue>
              <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {pool.eingeteilt.map((p) => (
                  <li
                    key={p.id}
                    data-lfh="personen-eingeteilt"
                    className="arbeitsplatz-personzeile"
                  >
                    <span style={{ minWidth: 0 }}>{p.name}</span>
                    <span
                      style={{ ...schriftStil('textKlein'), color: rollen.text2, textAlign: 'end' }}
                    >
                      {[p.einheitName ?? p.statusLabel, p.funktion ?? p.quali[0]]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {pool.hier > 0 && (
            <p
              style={{
                margin: 0,
                padding: token.paddingSM,
                color: rollen.text2,
                ...schriftStil('textKlein'),
              }}
            >
              + {pool.hier} in {einheitName}
            </p>
          )}
        </>
      )}
    </aside>
  );
}

function FreiePerson({
  person: p,
  einheitName,
  onZuordnen,
  andere,
  onZuordnenAndere,
  laeuft,
  fehler,
}: {
  person: PoolPerson;
  einheitName: string;
  onZuordnen: ((epId: number) => void) | null;
  andere: readonly { key: string; label: string }[];
  onZuordnenAndere: ((epId: number, einheitId: number) => void) | null;
  laeuft: boolean;
  fehler: ZeilenGrund | null;
}) {
  const { token, rollen } = useRollen();
  const [zieht, setZieht] = useState(false);
  const ziehbar = onZuordnen != null && !laeuft;
  const onDragStart = (e: DragEvent<HTMLLIElement>) => {
    e.dataTransfer.setData(PERSON_ZIEHEN_TYP, String(p.id));
    e.dataTransfer.effectAllowed = 'move';
    setZieht(true);
  };
  const zusatz = [p.quali.join(' · ') || p.funktion, p.statusLabel].filter(Boolean).join(' · ');
  return (
    <li
      data-lfh="personen-frei"
      data-person={p.id}
      draggable={ziehbar}
      onDragStart={ziehbar ? onDragStart : undefined}
      onDragEnd={() => setZieht(false)}
      style={{
        display: 'grid',
        gap: token.marginXXS,
        padding: token.paddingSM,
        borderBlockEnd: `1px solid ${rollen.linie}`,
        boxShadow: innenkante(rollen.normal),
        background: zieht ? rollen.bedienFlaeche : rollen.flaeche,
        cursor: ziehbar ? 'grab' : undefined,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: token.marginXS }}>
        <span style={{ fontWeight: 600, color: rollen.text, minWidth: 0 }}>{p.name}</span>
        <span
          style={{ ...schriftStil('textKlein'), color: rollen.normalText, whiteSpace: 'nowrap' }}
        >
          frei
        </span>
      </div>
      {zusatz && <span style={{ ...schriftStil('textKlein'), color: rollen.text2 }}>{zusatz}</span>}
      {onZuordnen && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: token.marginXS }}>
          <Button
            type="primary"
            data-lfh="person-zuordnen"
            loading={laeuft}
            onClick={() => onZuordnen(p.id)}
            aria-label={`${p.name} nach ${einheitName}`}
          >
            → {einheitName}
          </Button>
          {onZuordnenAndere && andere.length > 0 && (
            <MenueAusloeser
              label="Andere Einheit"
              winkel
              zugaenglicherName={`${p.name} einer anderen Einheit zuordnen`}
              eintraege={andere}
              gesperrt={laeuft}
              onWahl={(key) => onZuordnenAndere(p.id, Number(key))}
            />
          )}
        </div>
      )}
      {fehler && <ZeilenFehler fehler={fehler.fehler} fallback={fehler.fallback} />}
    </li>
  );
}
