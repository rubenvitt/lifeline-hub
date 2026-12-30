import { useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { staerkeSumme } from '../../anzeige/staerke';
import type { AbrufZustand } from '../../api/abrufZustand';
import type { Einheit, EinsatzFahrzeug, EinsatzPersonal } from '../../api/types';
import type { AktiverHelfer } from '../../kraefte/arbeitsplatz/helferAnzeige';
import {
  fremdText,
  type FahrzeugImBaum,
  type MittelDerEinheit,
  type PersonImBaum,
} from '../../kraefte/kraeftebaumKern';
import type { RasterZeile } from '../../kraefte/meldebildRaster';
import type { Namen } from '../../kraefte/tafel/umgliedernKern';
import { Kennung, Klappe, Taste } from '../bausteine';
import { AkteKann } from './AkteKann';
import { AktePerson, type PersonZiele } from './AktePerson';
import { AkteTeil } from './AkteTeil';
import { AkteZuordnen } from './AkteZuordnen';
import { AlleSetzen } from './AlleSetzen';
import { EinheitStatus, FahrzeugStatus, useStatusKatalog } from './FahrzeugStatus';
import { unbekanntText } from './kraefteText';
import { SchrittMeldung } from './SchrittMeldung';
import { useBesatzung } from './useBesatzung';
import { useKeepFocus } from './useKeepFocus';
import { besatzungWeg, fahrzeugWeg } from './useRueckwege';
import type { StammRechte } from './useStamm';
import { ENDGUELTIG, isFahrzeugEndgueltig, isPersonEndgueltig } from './zuordnen';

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
  /** Fehlt, solange die Einheit nicht geladen ist. */
  einheit: Einheit | undefined;
  roh: {
    einheiten: readonly Einheit[];
    personal: readonly EinsatzPersonal[];
    fahrzeuge: readonly EinsatzFahrzeug[];
  };
  namen: Namen;
  /** Darf die Person sagen, wer zur Einheit gehört? */
  isAenderbar: boolean;
  /** Warum sie an der Besatzung der Fahrzeuge nichts ändern darf. */
  fahrzeugGrund?: string;
  stamm: StammRechte;
  helfer: ReadonlyMap<number, AktiverHelfer>;
}

/** „2 von 3“; ohne Soll nur, wie viele es sind. Zu wenige sind kein Alarm. */
export function besatzungZahl({ ist, soll }: Pick<FahrzeugImBaum, 'ist' | 'soll'>): string {
  const n = staerkeSumme(ist) ?? 0;
  return soll ? `${n} von ${staerkeSumme(soll)}` : `${n} ${n === 1 ? 'Person' : 'Personen'}`;
}

function Personen({
  personen,
  ziele,
  helfer,
}: {
  personen: readonly PersonImBaum[];
  ziele?: PersonZiele;
  helfer: ReadonlyMap<number, AktiverHelfer>;
}) {
  if (personen.length === 0) return null;
  const liste = (
    <ul className="ll-akte-liste">
      {personen.map((p) => (
        <AktePerson key={p.person.id} {...p} ziele={ziele} helfer={helfer.get(p.person.id)} />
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
  einheit,
  roh,
  namen,
  isAenderbar,
  fahrzeugGrund,
  stamm,
  helfer,
}: AkteBesatzungProps) {
  const { ohneFahrzeug } = mittel;
  const { einsatzId, wege, gesperrt, onSenden, onUeberholt } = status;
  const einheitId = zeile.einheitId!;
  const schritte = useBesatzung({ einsatzId, einheitId, namen, wege, onSenden });
  const teil = useRef<HTMLDivElement>(null);
  const [isSuchend, setIsSuchend] = useState(false);
  const [isAlle, setIsAlle] = useState(false);
  const { katalog, grund: katalogGrund } = useStatusKatalog();
  // Jede Liste entscheidet für sich: Wer eine nicht lesen darf, ordnet aus der anderen zu. Nur eine, die
  // noch kommt oder scheiterte, hält beide auf; ohne sie fehlte in der Suche jemand, ohne dass es dasteht.
  const isZuordenbar = isAenderbar && (personal !== 'gesperrt' || fahrzeuge !== 'gesperrt');
  const fehlend = (
    [
      ['Personal', personal],
      ['Fahrzeuge', fahrzeuge],
    ] as const
  ).flatMap(([was, z]) => (z === 'laden' || z === 'fehler' ? [unbekanntText(was, z)] : []));
  const grund = gesperrt ?? fehlend[0];
  const isOffen = isSuchend && isZuordenbar && !grund;
  // Ab zwei Fahrzeugen lohnt ein Schritt für alle; der Stand gehört dem Fahrzeug (LLH-2693).
  const isAlleSetzbar = isStatusOffen && fahrzeuge === 'daten' && mittel.fahrzeuge.length >= 2;
  const alleGrund = gesperrt ?? katalogGrund;
  const isAlleOffen = isAlle && isAlleSetzbar && !alleGrund && !isOffen;
  // Geht die Wahl zu, steht der Fokus wieder auf „Alle setzen“.
  useKeepFocus(isAlleOffen, () =>
    teil.current
      ?.querySelector<HTMLElement>('.ll-akte-teil-kopf .ll-taste-platz:first-of-type > button')
      ?.focus({ preventScroll: true }),
  );

  /** Wer oder was sich gerade bewegt: Dort steht danach auch der Fokus. */
  const bewegt = useRef<number | null>(null);
  const focusTeil = () =>
    (
      (bewegt.current !== null &&
        teil.current?.querySelector<HTMLElement>(
          `[data-person="${bewegt.current}"] .ll-angabe-wert`,
        )) ||
      // Die letzte Taste im Kopf: „Zuordnen“, wo es sie gibt.
      teil.current?.querySelector<HTMLElement>(
        '.ll-akte-teil-kopf .ll-taste-platz:last-of-type > button',
      )
    )?.focus({ preventScroll: true });
  useKeepFocus(schritte.laeuft, focusTeil);
  const fahrzeugZiele = mittel.fahrzeuge.map((f) => f.fahrzeug);
  const ziele: PersonZiele | undefined =
    isAenderbar && personal === 'daten'
      ? {
          einheitId,
          fahrzeuge: fahrzeugZiele,
          fahrzeugGrund,
          gesperrt: grund,
          isBelegt: schritte.isBelegt.person,
          endgueltig: (person) => {
            const isImmer = isPersonEndgueltig(person, einheitId, { ...roh, namen });
            if (isImmer) return ENDGUELTIG;
            return isPersonEndgueltig(person, null, { ...roh, namen })
              ? `Endet die Führung: ${ENDGUELTIG}`
              : undefined;
          },
          onPlatz: (person, nach) => {
            bewegt.current = person.id;
            return schritte.personNach(person, nach);
          },
        }
      : undefined;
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
    <div ref={teil} data-teil="besatzung">
      <AkteTeil
        titel="Fahrzeuge und Besatzung"
        taste={
          isAlleOffen ? (
            <Taste onClick={() => setIsAlle(false)}>Behalten</Taste>
          ) : (
            (isAlleSetzbar || isZuordenbar) && (
              <span className="ll-akte-teil-tasten">
                {isAlleSetzbar && !isOffen && (
                  <Taste gesperrt={alleGrund} onClick={() => setIsAlle(true)}>
                    Alle setzen
                  </Taste>
                )}
                {isZuordenbar && (
                  <Taste gesperrt={grund} onClick={() => setIsSuchend(!isOffen)}>
                    {isOffen ? 'Fertig' : 'Zuordnen'}
                  </Taste>
                )}
              </span>
            )
          )
        }
      >
        <SchrittMeldung
          wege={wege}
          eintrag={besatzungWeg(einheitId)}
          gruende={schritte.gruende}
          onSenden={onSenden}
          onUeberholt={onUeberholt}
          onVerlust={focusTeil}
        />
        {isAlleSetzbar && (
          <AlleSetzen
            einsatzId={einsatzId}
            einheitId={einheitId}
            einheit={status.einheit}
            fahrzeuge={mittel.fahrzeuge.map((f) => f.fahrzeug)}
            katalog={katalog}
            isOffen={isAlleOffen}
            onZu={() => setIsAlle(false)}
            gesperrt={gesperrt}
            laeuft={mittel.fahrzeuge.some((f) => wege.isBelegt(fahrzeugWeg(f.fahrzeug.id)))}
            wege={wege}
            onSenden={onSenden}
            onUeberholt={onUeberholt}
            onVerlust={focusTeil}
          />
        )}
        {isOffen && (
          <AkteZuordnen
            einsatzId={einsatzId}
            quellen={{
              einheitId,
              personal: personal === 'daten' ? roh.personal : null,
              fahrzeuge: fahrzeuge === 'daten' ? roh.fahrzeuge : null,
              namen,
            }}
            stamm={{
              personal: stamm.personal && personal === 'daten',
              fahrzeuge: stamm.fahrzeuge && fahrzeuge === 'daten',
            }}
            ziele={fahrzeugZiele}
            fahrzeugGrund={fahrzeugGrund}
            ohneFahrzeug={ohneFahrzeug.map((p) => p.person)}
            schritte={schritte}
          />
        )}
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
            data-fahrzeug={f.fahrzeug.id}
            className="ll-akte-fahrzeug"
          >
            {renderStand(f)}
            <div className="ll-akte-neben">
              {[f.fahrzeug.fahrzeugtyp, personal === 'daten' && besatzungZahl(f), fremdText(f)]
                .filter(Boolean)
                .join(', ')}
            </div>
            <Personen personen={f.besatzung} ziele={ziele} helfer={helfer} />
            {isAenderbar &&
              isFahrzeugEndgueltig(
                f.fahrzeug,
                null,
                personal === 'daten' ? roh.personal : null,
              ) && <p className="ll-akte-neben">{ENDGUELTIG}</p>}
            {isAenderbar && (
              <Taste
                gesperrt={gesperrt}
                laeuft={schritte.isBelegt.fahrzeug(f.fahrzeug)}
                onClick={() => {
                  bewegt.current = null;
                  void schritte.loeseFahrzeug(f.fahrzeug);
                }}
              >
                Fahrzeug aus der Einheit
              </Taste>
            )}
          </div>
        ))}
        {ohneFahrzeug.length > 0 && (
          <div role="group" aria-label={ohneName} className="ll-akte-fahrzeug">
            {mittel.fahrzeuge.length > 0 && <div className="ll-akte-neben">{ohneName}</div>}
            <Personen personen={ohneFahrzeug} ziele={ziele} helfer={helfer} />
          </div>
        )}
        {einheit && personal === 'daten' && (
          <AkteKann
            einheit={einheit}
            einheiten={roh.einheiten}
            personal={roh.personal}
            darf={stamm.personal}
          />
        )}
      </AkteTeil>
    </div>
  );
}
