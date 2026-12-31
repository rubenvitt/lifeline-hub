import { useQueryClient } from '@tanstack/react-query';
import { use, useEffect, useId, useState } from 'react';
import { ApiError, fehlerText } from '../../api/client';
import { nimmFahrzeugeStatusZurueck, setzeFahrzeugeStatus } from '../../api/einsatzFahrzeuge';
import { einsatzKeys } from '../../api/queryKeys';
import type {
  EinsatzFahrzeug,
  FahrzeugStatus,
  NichtGeaendert,
  SammelStatusAntwort,
} from '../../api/types';
import { STAND_BLEIBT } from '../../kraefte/datenWeg';
import { fmsStatusOptionen } from '../../kraefte/fmsTableauKern';
import { ohneBeleg, statusKurz } from '../../kraefte/useStatusQuittung';
import { Haekchen, Taste, Wahl } from '../bausteine';
import { AkteEntwurfContext } from '../bausteine/akteEntwurf';
import { useIsLetzteEingabe } from '../bausteine/letzteEingabe';
import { RueckwegZeile } from './RueckwegZeile';
import type { Senden } from './useFormular';
import { alleFahrzeugeWeg, fahrzeugWeg, type Rueckwege } from './useRueckwege';
import './AlleSetzen.css';

interface AlleSetzenProps {
  einsatzId: number;
  einheitId: number;
  /** Name der Einheit, für Quittung und Ablehnung. */
  einheit: string;
  /** Die eigenen Fahrzeuge der Einheit, ohne die ihrer Untereinheiten. */
  fahrzeuge: readonly EinsatzFahrzeug[];
  katalog: readonly FahrzeugStatus[] | undefined;
  /** Die Wahl steht offen; die Taste dazu steht im Kopf des Teils. */
  isOffen: boolean;
  onZu: () => void;
  gesperrt?: string;
  /** An einem der Fahrzeuge läuft ein anderer Schritt: So lange nimmt die Wahl nichts an. */
  laeuft?: boolean;
  wege: Rueckwege;
  onSenden: Senden;
  onUeberholt: (vorgang: string) => void;
  onVerlust: () => void;
}

type Beleg = { ef_id: number } & NonNullable<
  SammelStatusAntwort['gesetzt'][number]['status_ruecknahme']
>;

const anzahl = (n: number) => (n === 1 ? '1 Fahrzeug' : `${n} Fahrzeuge`);

/** Was an einem übersprungenen Fahrzeug jetzt gilt. */
const nichtText = (
  u: NichtGeaendert,
  katalog: readonly FahrzeugStatus[] | undefined,
  wie: 'gesetzt' | 'zurückgenommen',
) =>
  u.grund === 'unveraendert'
    ? `${u.funkrufname} stand schon auf ${statusKurz(katalog, u.status_id)}`
    : u.grund === 'frist'
      ? `${u.funkrufname} nicht ${wie}: nicht mehr zurückzunehmen`
      : `${u.funkrufname} nicht ${wie}: inzwischen ${statusKurz(katalog, u.status_id)}`;

/**
 * Den Status mehrerer Fahrzeuge der Einheit in einem Schritt setzen (LLH-2693): Status wählen,
 * vorher steht je Fahrzeug, was sich ändert. Danach ein Rückweg für alle; was der Server ausließ,
 * steht mit Namen darunter, bis zum nächsten Schritt.
 */
export function AlleSetzen({
  einsatzId,
  einheitId,
  einheit,
  fahrzeuge,
  katalog,
  isOffen,
  onZu,
  gesperrt,
  laeuft,
  wege,
  onSenden,
  onUeberholt,
  onVerlust,
}: AlleSetzenProps) {
  const qc = useQueryClient();
  const weg = alleFahrzeugeWeg(einheitId);
  /** Was der letzte Schritt ausließ, mit dem Schritt, zu dem es gehört. */
  const [ausgelassen, setAusgelassen] = useState<{ schritt: number; zeilen: string[] } | null>(
    null,
  );

  const neuLaden = () => {
    for (const queryKey of [
      einsatzKeys.fahrzeuge(einsatzId),
      einsatzKeys.einheiten(einsatzId),
      einsatzKeys.personal(einsatzId),
      einsatzKeys.etb(einsatzId),
    ])
      void qc.invalidateQueries({ queryKey });
  };

  const quittiere = (antwort: SammelStatusAntwort, neu: string) => {
    const { gesetzt, uebersprungen } = antwort;
    STAND_BLEIBT.update<EinsatzFahrzeug[]>(qc, einsatzKeys.fahrzeuge(einsatzId), (alt) =>
      alt.map((f) => {
        const jetzt = gesetzt.find((g) => g.id === f.id);
        return jetzt ? ohneBeleg(jetzt) : f;
      }),
    );
    neuLaden();
    setAusgelassen({
      schritt: wege.schritt(weg) + 1,
      zeilen: uebersprungen.map((u) => nichtText(u, katalog, 'gesetzt')),
    });
    const belege: Beleg[] = gesetzt.flatMap((g) =>
      g.status_ruecknahme ? [{ ef_id: g.id, ...g.status_ruecknahme }] : [],
    );
    if (belege.length === 0) {
      wege.end(weg, `${einheit}: kein Fahrzeug auf ${neu} gesetzt`);
      return;
    }
    const text = `${einheit}: ${neu} für ${anzahl(belege.length)}`;
    const sachen = belege.map((b) => fahrzeugWeg(b.ef_id));
    wege.add(weg, {
      text,
      zuruecknehmen: async () => {
        try {
          const r = await nimmFahrzeugeStatusZurueck(einsatzId, einheitId, belege);
          const nicht = r.nicht_zurueckgenommen.map((u) => nichtText(u, katalog, 'zurückgenommen'));
          if (r.zurueckgenommen.length === 0) throw new ApiError(409, nicht.join(', '));
          onUeberholt(weg);
          if (nicht.length > 0) return { text: `Zurückgenommen, außer: ${nicht.join(', ')}` };
        } finally {
          neuLaden();
        }
      },
      gilt: ({ fahrzeug }) =>
        !fahrzeug || belege.every((b) => fahrzeug(b.ef_id)?.status_id === b.status_id),
      davor: ({ fahrzeug }) =>
        fahrzeug !== null &&
        belege.every((b) => {
          const jetzt = fahrzeug(b.ef_id);
          return jetzt !== undefined && (jetzt.status_id ?? null) === (b.vorher_status_id ?? null);
        }),
      sachen,
      betrifft: sachen,
    });
  };

  const zeilen = ausgelassen?.schritt === wege.schritt(weg) ? ausgelassen.zeilen : [];
  return (
    <>
      {isOffen && katalog && (
        <Auswahl
          einsatzId={einsatzId}
          einheitId={einheitId}
          einheit={einheit}
          fahrzeuge={fahrzeuge}
          katalog={katalog}
          gesperrt={gesperrt}
          belegt={laeuft ?? false}
          wege={wege}
          onSenden={onSenden}
          onGesetzt={quittiere}
          onZu={onZu}
        />
      )}
      <RueckwegZeile
        wege={wege}
        eintrag={weg}
        onSenden={onSenden}
        onUeberholt={onUeberholt}
        onVerlust={onVerlust}
      />
      {!isOffen &&
        zeilen.map((z) => (
          <p key={z} className="ll-akte-satz">
            {z}
          </p>
        ))}
    </>
  );
}

/** Die offene Wahl: Status, je Fahrzeug alt → neu mit Haken, die Taste zum Setzen. */
function Auswahl({
  einsatzId,
  einheitId,
  einheit,
  fahrzeuge,
  katalog,
  gesperrt,
  belegt,
  wege,
  onSenden,
  onGesetzt,
  onZu,
}: Pick<
  AlleSetzenProps,
  'einsatzId' | 'einheitId' | 'einheit' | 'fahrzeuge' | 'gesperrt' | 'wege' | 'onSenden' | 'onZu'
> & {
  katalog: readonly FahrzeugStatus[];
  belegt: boolean;
  onGesetzt: (antwort: SammelStatusAntwort, neu: string) => void;
}) {
  const id = useId();
  const [statusId, setStatusId] = useState<number | null>(null);
  /** Was die Person selbst an- oder abgewählt hat; sonst gilt die Vorbelegung. */
  const [eigen, setEigen] = useState<ReadonlyMap<number, boolean>>(new Map());
  const [sendet, setSendet] = useState(false);
  const laeuft = sendet || belegt;
  const [fehler, setFehler] = useState<string>();

  // Mit gewähltem Status ginge beim Schließen der Akte etwas verloren.
  const akte = use(AkteEntwurfContext);
  const isBegonnen = statusId !== null;
  useEffect(() => {
    akte?.melde(id, isBegonnen);
    return () => akte?.melde(id, false);
  }, [akte, id, isBegonnen]);
  const isLetzte = useIsLetzteEingabe(isBegonnen ? String(statusId) : null);

  const kategorie = new Map(katalog.map((s) => [s.id, s.kategorie]));
  const neu = statusKurz(katalog, statusId);
  const name = fmsStatusOptionen(katalog)
    .find((o) => o.wert === statusId)
    ?.label.replace(' · ', ' ');

  const zeilen = fahrzeuge.map((f) => {
    const fest =
      f.status_id === statusId ? `${neu} steht` : f.ausser_dienst ? 'außer Dienst' : undefined;
    // Ein gemeldetes Problem rutscht nicht aus Versehen mit.
    const vorbelegt = f.status_id == null || kategorie.get(f.status_id) !== 'nicht_verfuegbar';
    return { f, fest, an: !fest && (eigen.get(f.id) ?? vorbelegt) };
  });
  const gewaehlt = zeilen.filter((z) => z.an).map((z) => z.f);

  const send = async () => {
    if (statusId === null || laeuft) return;
    const sachen = gewaehlt.map((f) => fahrzeugWeg(f.id));
    const weg = alleFahrzeugeWeg(einheitId);
    setFehler(undefined);
    setSendet(true);
    try {
      await onSenden({
        vorgang: weg,
        send: () =>
          wege.track([weg, ...sachen], async () => {
            const antwort = await setzeFahrzeugeStatus(
              einsatzId,
              einheitId,
              statusId,
              gewaehlt.map((f) => ({ ef_id: f.id, erwartet_status_id: f.status_id ?? null })),
            );
            onGesetzt(antwort, neu);
          }),
        ablehnung: (warum) => `${einheit}, Status für alle Fahrzeuge: ${warum}`,
        betrifft: () => sachen,
      });
    } catch (e) {
      setSendet(false);
      setFehler(fehlerText(e));
      return;
    }
    onZu();
  };

  return (
    <div className="ll-alle-setzen">
      {/* Die Wahl meldet selbst: Gesetzt oder behalten hält sie die Akte nicht mehr. */}
      <AkteEntwurfContext value={null}>
        <Wahl
          name="Status für alle Fahrzeuge"
          wert={statusId}
          laeuft={laeuft}
          optionen={katalog.map((s) => ({ wert: s.id, text: statusKurz(katalog, s.id) }))}
          onWahl={(wert) => {
            setFehler(undefined);
            setStatusId(wert);
          }}
        />
        {statusId !== null && (
          <>
            {name && <p className="ll-akte-neben">{name}</p>}
            <div className="ll-alle-setzen-liste">
              {zeilen.map(({ f, fest, an }) => (
                <Haekchen
                  key={f.id}
                  name={f.funkrufname}
                  neben={fest ? undefined : `${statusKurz(katalog, f.status_id)} → ${neu}`}
                  an={an}
                  gesperrt={fest}
                  laeuft={laeuft}
                  onWert={(jetzt) => setEigen((alt) => new Map(alt).set(f.id, jetzt))}
                />
              ))}
            </div>
            <Taste
              haupt={isLetzte}
              gesperrt={gewaehlt.length === 0 ? 'kein Fahrzeug gewählt' : gesperrt}
              laeuft={laeuft}
              onClick={() => void send()}
            >
              {`${anzahl(gewaehlt.length)} auf ${neu} setzen`}
            </Taste>
          </>
        )}
        {fehler && (
          <span role="alert" className="ll-akte-ablehnung">
            {fehler}
          </span>
        )}
      </AkteEntwurfContext>
    </div>
  );
}
