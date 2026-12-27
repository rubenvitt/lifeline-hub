import { Fragment } from 'react';
import type { Einheit, LetztePerson } from '../../api/types';
import { funktionText } from '../../kraefte/einsatzfunktionKern';
import { groupLetzteBesetzung } from '../../pages/einheit/einheitAnsichtKern';
import { Kennung } from '../bausteine';
import { AkteTeil } from './AkteTeil';

interface EinheitAufgeloestProps {
  einheit: Einheit;
  zeit: (utc: string) => string;
  /** Fehlt das Leserecht, stehen weder Namen noch Funkrufnamen noch Posten da. */
  isPersonalFrei: boolean;
  isFahrzeugeFrei: boolean;
  isMaterialFrei: boolean;
}

/**
 * Eine aufgelöste Einheit, nur zum Lesen: Der Server nimmt an ihr nichts mehr an, und ihre Kräfte
 * gehören inzwischen anderswohin. Darum steht hier nur, was beim Auflösen festgehalten wurde.
 */
export function EinheitAufgeloest({
  einheit,
  zeit,
  isPersonalFrei,
  isFahrzeugeFrei,
  isMaterialFrei,
}: EinheitAufgeloestProps) {
  const { letzte_besetzung: letzte } = einheit;
  const angaben = [
    ['Typ', einheit.typ_label],
    ['Funkrufname', einheit.funkrufname],
    ['Bemerkung', einheit.bemerkung],
  ].filter(([, wert]) => wert);
  const personen = (liste: readonly LetztePerson[]) =>
    isPersonalFrei &&
    liste.length > 0 && (
      <ul className="ll-akte-liste">
        {liste.map((p) => (
          <li key={p.ep_id}>
            {[p.name, funktionText(p), p.ist_fuehrer && 'führte die Einheit']
              .filter(Boolean)
              .join(', ')}
          </li>
        ))}
      </ul>
    );
  const gruppen = letzte && groupLetzteBesetzung(letzte);
  const ohne = (isFahrzeugeFrei ? gruppen?.ohneFahrzeug : letzte?.personal) ?? [];
  return (
    <>
      <p className="ll-akte-satz">
        {einheit.aufgeloest_at ? `Aufgelöst um ${zeit(einheit.aufgeloest_at)}` : 'Aufgelöst'}
      </p>
      {angaben.length > 0 && (
        <dl className="ll-einheit-angaben">
          {angaben.map(([name, wert]) => (
            <Fragment key={name}>
              <dt>{name}</dt>
              <dd>{name === 'Funkrufname' ? <Kennung>{wert!}</Kennung> : wert}</dd>
            </Fragment>
          ))}
        </dl>
      )}
      <AkteTeil titel="Letzte Besatzung">
        {!gruppen && (
          <p className="ll-akte-satz">
            Letzte Besatzung nicht festgehalten: Die Einheit wurde aufgelöst, bevor das System sie
            festhielt.
          </p>
        )}
        {gruppen && !isFahrzeugeFrei && <p className="ll-akte-satz">Fahrzeuge: keine Freigabe</p>}
        {gruppen && !isPersonalFrei && <p className="ll-akte-satz">Personal: keine Freigabe</p>}
        {letzte && letzte.fahrzeuge.length + letzte.personal.length === 0 && (
          <p className="ll-akte-satz">keine Kräfte</p>
        )}
        {isFahrzeugeFrei &&
          gruppen?.fahrzeuge.map(({ fahrzeug, besatzung }) => (
            <div
              key={fahrzeug.ef_id}
              role="group"
              aria-label={fahrzeug.funkrufname}
              className="ll-akte-fahrzeug"
            >
              <div className="ll-akte-fahrzeug-kopf">
                <Kennung>{fahrzeug.funkrufname}</Kennung>
                {fahrzeug.fahrzeugtyp && <span>{fahrzeug.fahrzeugtyp}</span>}
              </div>
              {personen(besatzung)}
            </div>
          ))}
        {gruppen && isPersonalFrei && ohne.length > 0 && (
          <div
            role="group"
            aria-label={isFahrzeugeFrei ? 'ohne Fahrzeug' : 'Personen'}
            className="ll-akte-fahrzeug"
          >
            {personen(ohne)}
          </div>
        )}
      </AkteTeil>
      {letzte && letzte.material.length > 0 && (
        <AkteTeil titel="Material">
          {isMaterialFrei ? (
            <ul className="ll-akte-liste">
              {letzte.material.map((m) => (
                <li key={m.em_id}>{`${m.bezeichnung}, ${m.menge}`}</li>
              ))}
            </ul>
          ) : (
            <p className="ll-akte-satz">Material: keine Freigabe</p>
          )}
        </AkteTeil>
      )}
    </>
  );
}
