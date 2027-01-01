import { useEffect, useRef, useState, type ReactNode } from 'react';
import { registrierAnzeige } from '../../api/einsatzPerson';
import type { Person, Sichtungskategorie } from '../../api/types';
import { personenPfad } from '../../routing/deeplinks';
import { Feld, Haekchen, isAbgelehnt, Taste } from '../bausteine';
import { sichtungKurz } from '../bausteine/sichtungText';
import { useSchritte } from '../kraefte/SchritteContext';
import { useEntwurf } from '../kraefte/useEntwurf';
import { useFormular } from '../kraefte/useFormular';
import { useHandlung } from '../kraefte/useHandlung';
import { betroffenWeg } from '../kraefte/useRueckwege';
import { useRuhe } from '../liste/useRuhe';
import { SichtungFlaechen } from './SichtungFlaechen';
import { StatusFehlt, type PersonSchritte } from './usePersonSchritte';

/** Worunter der Text einer Person steht, gleich mit welchen Filtern der Seitenblick aufging. */
export const sichtenZiel = (einsatzId: number, personId: number) =>
  personenPfad(einsatzId, { blick: personId });

export interface SichtenLage {
  /** Warum diese Person gerade niemand sichten kann: „R-009 ist abgemeldet“. */
  sperre: string | null;
  /** Ob die Person sichten darf, steht noch nicht fest. */
  isLadend: boolean;
  ohneNetz: boolean;
  /** Der Einsatz ist hier ein Spiegel: Was hinausgeht, ist ein Antrag. */
  isAntrag: boolean;
  /** Warum der Status nicht mitgeht. */
  statusSperre?: string;
}

interface SichtenArgs {
  einsatzId: number;
  person: Person;
  lage: SichtenLage;
  schritte: PersonSchritte;
  zeit: (utc: string) => string;
  /** Die Sichtung ist eingetragen oder vorgemerkt. */
  onFertig: () => void;
  /** Der Seitenblick steht an Stelle der Liste: Danach geht es dort weiter. */
  isStatt: boolean;
}

const standVon = (p: Person) => `${p.aktuelle_sichtung ?? ''} ${p.aktuelle_sichtung_at ?? ''}`;

/**
 * Eine Person sichten: eine Fläche, dann die Taste. Das Bauteil gehört zu einer Person (`key`): Wahl,
 * Häkchen und Ablehnung enden mit ihm; nur der Text bleibt, an seiner Person.
 */
export function useSichten({
  einsatzId,
  person: p,
  lage,
  schritte,
  zeit,
  onFertig,
  isStatt,
}: SichtenArgs) {
  const { sperre, isLadend, ohneNetz, isAntrag } = lage;
  const nr = registrierAnzeige(p.registrier_nr);
  const ziel = sichtenZiel(einsatzId, p.id);
  const sachen = [betroffenWeg(p.id)];
  const { wege } = useSchritte();
  const { flaeche, senden } = useFormular({ ziel, hasFehler: false });
  const { run, laeuftAn, gruende } = useHandlung(wege, senden);
  const text = useEntwurf(ziel, { text: '' });

  const [wahl, setWahl] = useState<Sichtungskategorie | null>(null);
  const [isMitStatus, setIsMitStatus] = useState(false);
  /** Der Server nimmt es so nicht: Erst eine andere Wahl oder ein neuer Stand der Person ist ein neuer Versuch. */
  const [abgelehnt, setAbgelehnt] = useState<string | null>(null);
  /** Gesichtet ist schon, es fehlt nur noch der Status. */
  const [isNurStatus, setIsNurStatus] = useState(false);
  /** Die Sichtung, die beim Öffnen dastand oder die eigene letzte. Was davon abweicht, kam von anderen. */
  const [gesehen, setGesehen] = useState(standVon(p));

  const laeuft = laeuftAn(sachen);
  const isFremd = !laeuft && !!p.aktuelle_sichtung && standVon(p) !== gesehen;
  const inzwischen = isFremd
    ? `inzwischen ${sichtungKurz(p.aktuelle_sichtung!)}, ${zeit(p.aktuelle_sichtung_at!)}`
    : null;
  const isStatusOffen = isNurStatus && p.status !== 'verstorben';
  const statusSperre = ohneNetz ? 'ohne Netz nicht möglich' : lage.statusSperre;
  const personStand = `${p.status} ${p.storniert_at ?? ''}`;
  const isSoAbgelehnt = abgelehnt === personStand;

  const { riegel } = useRuhe(`${p.id} ${inzwischen ?? ''} ${isStatusOffen}`);
  const gruppe = useRef<HTMLDivElement>(null);
  const taste = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // Nach der `Akte`, die den Fokus beim Öffnen selbst nimmt. Hat sie ihn nicht, steht etwas vor ihr.
    if (document.activeElement?.matches('.ll-akte')) gruppe.current?.focus({ preventScroll: true });
  }, []);

  const isFest = laeuft || !!sperre;
  const choose = (neu: Sichtungskategorie) => {
    if (isFest || riegel.gesperrt()) return false;
    setWahl(neu);
    setIsMitStatus(false);
    setIsNurStatus(false);
    setAbgelehnt(null);
    return true;
  };

  const sichte = async () => {
    if (!wahl) return;
    const isGelungen = await run({
      vorgang: 'sichten',
      sachen,
      betrifft: () => sachen,
      send: async () => {
        try {
          const neu = await schritte.sichte(p, wahl, {
            grund: text.werte.text,
            istVerstorben: wahl === 'tot' && isMitStatus && !statusSperre,
          });
          if (neu) setGesehen(`${neu.kategorie} ${neu.gesichtet_at}`);
        } catch (e) {
          if (isAbgelehnt(e)) setAbgelehnt(personStand);
          if (e instanceof StatusFehlt) {
            if (e.sichtung) setGesehen(`${e.sichtung.kategorie} ${e.sichtung.gesichtet_at}`);
            setWahl(null);
            setIsMitStatus(false);
            setIsNurStatus(true);
            text.clear();
          }
          throw e;
        }
      },
      scheitert: `${nr} nicht gesichtet`,
      nennt: (e) => (e instanceof StatusFehlt ? e.message : undefined),
    });
    onFertig();
    if (!isGelungen) return;
    setWahl(null);
    setIsMitStatus(false);
    // An Stelle der Liste führt sie dorthin zurück, sonst wäre es ein Griff mehr als früher.
    if (isStatt) text.verwerfen();
    else text.clear();
  };
  const setStatus = async () => {
    const isGelungen = await run({
      vorgang: 'sichten',
      sachen,
      betrifft: () => sachen,
      send: () => schritte.setzeStatus(p, 'verstorben'),
      scheitert: `${nr}: Status nicht auf verstorben gesetzt`,
    });
    if (!isGelungen) return;
    setIsNurStatus(false);
    onFertig();
    if (isStatt) text.verwerfen();
  };

  const verb = isAntrag ? 'beantragen' : ohneNetz ? 'vormerken' : 'sichten';
  const renderTaste = (): ReactNode => {
    if (isStatusOffen)
      return (
        <Taste
          ref={taste}
          haupt
          gesperrt={statusSperre ?? sperre ?? undefined}
          laeuft={laeuft}
          onClick={() => !riegel.gesperrt() && void setStatus()}
        >
          {nr} auf verstorben setzen
        </Taste>
      );
    return (
      <>
        <Taste
          ref={taste}
          haupt
          gesperrt={
            sperre ?? (wahl ? (isSoAbgelehnt ? 'nicht angenommen' : undefined) : 'Kategorie wählen')
          }
          laeuft={laeuft || isLadend}
          onClick={() => !riegel.gesperrt() && void sichte()}
        >
          {wahl ? `${nr} auf ${sichtungKurz(wahl)} ${verb}` : `${nr} ${verb}`}
        </Taste>
        <p className="ll-akte-folge ll-akte-neben ll-sichten-zurueck">
          Zurück geht es nur mit einer neuen Sichtung.
        </p>
      </>
    );
  };

  // Fällt das Recht oder die Person während der Wahl weg, bleibt sie mit dem Grund stehen.
  const isWaehlbar = !sperre || wahl !== null;
  return {
    flaeche,
    /** Die Wahl und was dazugehört. */
    inhalt: (
      <div ref={flaeche} className="ll-sichten">
        {isWaehlbar ? (
          <>
            <p className="ll-sichten-kopf">
              <span className="ll-sichten-titel">Sichtung</span>{' '}
              <span role="status">{inzwischen}</span>
            </p>
            <SichtungFlaechen ref={gruppe} wert={wahl} onWahl={choose} isFest={isFest} />
            {wahl === 'tot' && p.status !== 'verstorben' && (
              <Haekchen
                name="Status auch auf verstorben setzen"
                an={isMitStatus && !statusSperre}
                onWert={setIsMitStatus}
                gesperrt={statusSperre}
                laeuft={laeuft}
              />
            )}
            <Feld
              name="Kurzbegründung, freiwillig"
              wert={text.werte.text}
              onWert={(neu) => {
                setAbgelehnt(null);
                if (neu) text.change({ text: neu });
                else text.clear();
              }}
              laeuft={laeuft}
              // Er überlebt das Schließen in `useEntwurf`; die Akte selbst muss dafür nicht stehen bleiben.
              ohneEntwurf
            />
          </>
        ) : (
          <p className="ll-akte-satz">{sperre}</p>
        )}
      </div>
    ),
    fuss: (
      <>
        {[...new Set(gruende)].map((grund) => (
          <p key={grund} role="alert" className="ll-akte-folge ll-akte-ablehnung">
            {grund}
          </p>
        ))}
        {(isWaehlbar || isStatusOffen) && renderTaste()}
      </>
    ),
    /** Wählt über ein Tastenkürzel und führt zur Taste: Gesendet wird erst mit ihr. */
    chooseMitTaste: (neu: Sichtungskategorie): boolean => {
      if (!isWaehlbar) return false;
      if (choose(neu)) taste.current?.focus({ preventScroll: true });
      return true;
    },
    /** Eben geöffnet oder verrutscht: So lange nimmt nichts einen Druck an. */
    isRuhe: () => riegel.gesperrt(),
  };
}
