import { useState } from 'react';
import { funktionText } from '../../kraefte/einsatzfunktionKern';
import type { AktiverHelfer } from '../../kraefte/arbeitsplatz/helferAnzeige';
import type { PersonImBaum } from '../../kraefte/kraeftebaumKern';
import { istPause } from '../../kraefte/meldebildRaster';
import type { EinsatzPersonal } from '../../api/types';
import type { PlatzierungBody } from '../../api/einsatzPersonal';
import { verbindungsVerweis } from '../../components/verbindungen';
import { Angabe } from '../bausteine';

/** Wohin eine Person der Einheit gesetzt werden kann. */
export interface PersonZiele {
  einheitId: number;
  fahrzeuge: readonly { id: number; funkrufname: string }[];
  /** Warum die Person kein Fahrzeug wechseln darf; ihre Einheit wechselt sie dann nur ohne eines. */
  fahrzeugGrund?: string;
  gesperrt?: string;
  isBelegt: (person: EinsatzPersonal) => boolean;
  /** Was sich an einem Wechsel nicht zurücknehmen ließe. */
  endgueltig: (person: EinsatzPersonal) => string | undefined;
  onPlatz: (person: EinsatzPersonal, nach: PlatzierungBody) => Promise<unknown>;
}

interface AktePersonProps extends PersonImBaum {
  /** Fehlt, wo die Person nichts umsetzen darf. */
  ziele?: PersonZiele;
  /** Hat die Person die Helfer-App gekoppelt? */
  helfer?: AktiverHelfer;
}

const OHNE = 'ohne';
const AUS = 'aus';
const auf = (id: number) => `auf-${id}`;

function Telefon({ phone }: AktiverHelfer) {
  const verweis = phone && verbindungsVerweis('mobil', phone);
  return (
    <div className="ll-akte-neben">
      Helfer-App,{' '}
      {verweis ? (
        <a className="ll-verweis" href={verweis}>
          {phone}
        </a>
      ) : (
        (phone ?? 'ohne Telefon')
      )}
    </div>
  );
}

/** Wer zur Einheit gehört und was er tut. Angetippt nennt die Zeile, wohin er wechseln kann. */
export function AktePerson({ person, isFuehrer, faehrtAuf, ziele, helfer }: AktePersonProps) {
  const [isOffen, setIsOffen] = useState(false);
  const isAusgefallen = person.status_kategorie === 'nicht_verfuegbar' && !istPause(person);
  const teile = [
    isAusgefallen && (person.status_label ?? 'ausgefallen'),
    funktionText(person),
    isFuehrer && 'führt die Einheit',
    faehrtAuf && `fährt auf ${faehrtAuf}`,
  ].filter(Boolean);
  const telefon = helfer && <Telefon {...helfer} />;
  if (!ziele)
    return (
      <li data-person={person.id}>
        {[person.name, ...teile].join(', ')}
        {telefon}
      </li>
    );
  const { einheitId, fahrzeuge, fahrzeugGrund, gesperrt, isBelegt, endgueltig, onPlatz } = ziele;
  // Wer auf einem Fahrzeug sitzt, stiege mit jeder Wahl ab.
  const abstieg = person.fahrzeug_id == null ? undefined : fahrzeugGrund;
  return (
    <li data-person={person.id}>
      <Angabe
        name={person.name}
        wert={person.fahrzeug_id == null ? OHNE : auf(person.fahrzeug_id)}
        anzeige={teile.length > 0 ? teile.join(', ') : undefined}
        gesperrt={gesperrt}
        laeuft={isBelegt(person)}
        hinweis={isOffen ? endgueltig(person) : undefined}
        onOffen={setIsOffen}
        optionen={[
          ...fahrzeuge.map((f) => ({
            wert: auf(f.id),
            text: `auf ${f.funkrufname}`,
            gesperrt: fahrzeugGrund,
          })),
          { wert: OHNE, text: 'ohne Fahrzeug', gesperrt: abstieg },
          {
            wert: AUS,
            text: isFuehrer ? 'aus der Einheit, Führung endet' : 'aus der Einheit',
            gesperrt: abstieg,
          },
        ]}
        onUebernehmen={async (neu) => {
          await onPlatz(person, {
            unit_id: neu === AUS ? null : einheitId,
            vehicle_id: fahrzeuge.find((f) => auf(f.id) === neu)?.id ?? null,
          });
        }}
      />
      {telefon}
    </li>
  );
}
