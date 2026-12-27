import type { ComponentProps, ReactNode } from 'react';
import { staerkeSumme } from '../../anzeige/staerke';
import type { AbrufZustand } from '../../api/abrufZustand';
import type { Einheit } from '../../api/types';
import { funktionText } from '../../kraefte/einsatzfunktionKern';
import {
  fremdText,
  type FahrzeugImBaum,
  type MittelDerEinheit,
  type PersonImBaum,
} from '../../kraefte/kraeftebaumKern';
import type { RasterZeile } from '../../kraefte/meldebildRaster';
import { Kennung, Klappe } from '../bausteine';
import { AkteTeil } from './AkteTeil';
import { EinheitStatus, FahrzeugStatus } from './FahrzeugStatus';
import { unbekanntText } from './kraefteText';

/** Ab so vielen Personen auf einem Fahrzeug steht ihre Liste zu: Sonst verschwände der Rest darunter. */
const BESATZUNG_OFFEN = 20;

interface AkteBesatzungProps {
  zeile: RasterZeile;
  /** Aus `mittelDerEinheit`; was eine Liste nicht hergibt, sagen die Zustände. */
  mittel: MittelDerEinheit;
  fahrzeuge: AbrufZustand;
  personal: AbrufZustand;
  status: Omit<ComponentProps<typeof FahrzeugStatus>, 'fahrzeug'>;
  /** Darf die Person den Stand der Fahrzeuge setzen? */
  isStatusOffen: boolean;
  /** Die Einheit, wenn sie ohne Fahrzeuge ist und die Person ihren Stand setzen darf. */
  handStand?: Einheit;
}

/** „2 von 3“; ohne Soll nur, wie viele es sind. Zu wenige sind kein Alarm. */
export function besatzungZahl({ ist, soll }: Pick<FahrzeugImBaum, 'ist' | 'soll'>): string {
  const n = staerkeSumme(ist) ?? 0;
  return soll ? `${n} von ${staerkeSumme(soll)}` : `${n} ${n === 1 ? 'Person' : 'Personen'}`;
}

function PersonZeile({ person, isFuehrer, faehrtAuf }: PersonImBaum) {
  return (
    <li>
      {[
        person.name,
        funktionText(person),
        isFuehrer && 'führt die Einheit',
        faehrtAuf && `fährt auf ${faehrtAuf}`,
      ]
        .filter(Boolean)
        .join(', ')}
    </li>
  );
}

function Personen({ personen }: { personen: readonly PersonImBaum[] }) {
  if (personen.length === 0) return null;
  const liste = (
    <ul className="ll-akte-liste">
      {personen.map((p) => (
        <PersonZeile key={p.person.id} {...p} />
      ))}
    </ul>
  );
  return personen.length < BESATZUNG_OFFEN ? (
    liste
  ) : (
    <Klappe titel="Besatzung" zahl={personen.length}>
      {liste}
    </Klappe>
  );
}

/** Die Fahrzeuge mit ihrem Stand und wer darauf sitzt, danach wer auf keinem sitzt. */
export function AkteBesatzung({
  zeile,
  mittel,
  fahrzeuge,
  personal,
  status,
  isStatusOffen,
  handStand,
}: AkteBesatzungProps) {
  const { ohneFahrzeug } = mittel;
  // Ohne die Fahrzeuge weiß niemand, ob jemand auf einem sitzt.
  const ohneName = fahrzeuge === 'daten' ? 'ohne Fahrzeug' : 'Personen';
  const raster = new Map((zeile.children ?? []).map((z) => [z.key, z]));
  const renderStand = (f: FahrzeugImBaum): ReactNode => {
    if (isStatusOffen) return <FahrzeugStatus {...status} fahrzeug={f.fahrzeug} />;
    const gezeigt = raster.get(`ef-${f.fahrzeug.id}`)?.status;
    return (
      <div className="ll-akte-fahrzeug-kopf">
        <Kennung>{f.fahrzeug.funkrufname}</Kennung>
        <span>
          {gezeigt && 'code' in gezeigt && gezeigt.code ? `${gezeigt.code} ` : ''}
          {f.fahrzeug.status_label ?? gezeigt?.wort ?? 'ohne Status'}
        </span>
      </div>
    );
  };
  const isLeer =
    fahrzeuge === 'daten' &&
    personal === 'daten' &&
    mittel.fahrzeuge.length === 0 &&
    ohneFahrzeug.length === 0;
  return (
    <AkteTeil titel="Fahrzeuge und Besatzung">
      {handStand && <EinheitStatus {...status} stelle={handStand} />}
      {fahrzeuge !== 'daten' && (
        <p className="ll-akte-satz">{unbekanntText('Fahrzeuge', fahrzeuge)}</p>
      )}
      {personal !== 'daten' && (
        <p className="ll-akte-satz">{unbekanntText('Personal', personal)}</p>
      )}
      {isLeer && <p className="ll-akte-satz">Noch keine Kräfte</p>}
      {mittel.fahrzeuge.map((f) => (
        <div
          key={f.fahrzeug.id}
          role="group"
          aria-label={f.fahrzeug.funkrufname}
          className="ll-akte-fahrzeug"
        >
          {renderStand(f)}
          <div className="ll-akte-neben">
            {[f.fahrzeug.fahrzeugtyp, personal === 'daten' && besatzungZahl(f), fremdText(f)]
              .filter(Boolean)
              .join(', ')}
          </div>
          <Personen personen={f.besatzung} />
        </div>
      ))}
      {ohneFahrzeug.length > 0 && (
        <div role="group" aria-label={ohneName} className="ll-akte-fahrzeug">
          {mittel.fahrzeuge.length > 0 && <div className="ll-akte-neben">{ohneName}</div>}
          <Personen personen={ohneFahrzeug} />
        </div>
      )}
    </AkteTeil>
  );
}
