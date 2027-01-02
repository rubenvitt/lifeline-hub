import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { registrierAnzeige } from '../../api/einsatzPerson';
import type { Person, Sichtungskategorie } from '../../api/types';
import { personenPfad } from '../../routing/deeplinks';
import { Feld, Haekchen, isAbgelehnt, Taste } from '../bausteine';
import { sichtungKurz } from '../bausteine/sichtungText';
import { useEntwurf } from '../kraefte/useEntwurf';
import type { useHandlung } from '../kraefte/useHandlung';
import { betroffenWeg } from '../kraefte/useRueckwege';
import { useRuhe } from '../liste/useRuhe';
import { INS_TAGEBUCH, type BlickLage } from './blickHandlung';
import { SichtungFlaechen } from './SichtungFlaechen';
import { StatusFehlt, type PersonSchritte } from './usePersonSchritte';

/** Worunter der Text einer Person steht, gleich mit welchen Filtern der Seitenblick aufging. */
export const sichtenZiel = (einsatzId: number, personId: number) =>
  personenPfad(einsatzId, { blick: personId });

interface SichtenArgs {
  einsatzId: number;
  person: Person;
  lage: BlickLage;
  schritte: PersonSchritte;
  zeit: (utc: string) => string;
  handlung: ReturnType<typeof useHandlung>;
  /** Was sonst noch Tasten verschiebt: Ändert es sich, nimmt kurz keine etwas an. */
  stelle: string;
  /** Die eigenen, die der Server noch nicht hat. */
  eigene: readonly Sichtungskategorie[];
  /** Woraus der Status „verstorben“ sie austrägt: „UHS Nord“; leer, wenn aus nichts. */
  verlaesst: string;
  /** Ein Versuch ist zu Ende. */
  onEnde: (isGelungen: boolean) => void;
}

const standVon = (p: Person) => `${p.aktuelle_sichtung ?? ''} ${p.aktuelle_sichtung_at ?? ''}`;

/**
 * Eine Person sichten: eine Fläche, dann die Taste. Das Bauteil gehört zu einer Person (`key`): Wahl,
 * Häkchen und Ablehnung enden mit dem Schließen; nur der Text bleibt, an seiner Person.
 */
export function useSichten({
  einsatzId,
  person: p,
  lage,
  schritte,
  zeit,
  handlung: { run, laeuftAn },
  stelle,
  eigene,
  verlaesst,
  onEnde,
}: SichtenArgs) {
  const { sperre, isLadend, ohneNetz, isAntrag } = lage;
  const nr = registrierAnzeige(p.registrier_nr);
  const ziel = sichtenZiel(einsatzId, p.id);
  const sachen = [betroffenWeg(p.id)];
  const text = useEntwurf(ziel, { text: '' });

  const [wahl, setWahl] = useState<Sichtungskategorie | null>(null);
  const [isMitStatus, setIsMitStatus] = useState(false);
  /** Der Server nimmt es so nicht: Erst eine andere Wahl oder ein neuer Stand der Person ist ein neuer Versuch. */
  const [abgelehnt, setAbgelehnt] = useState<string | null>(null);
  /** Gesichtet ist schon, es fehlt nur noch der Status. */
  const [isNurStatus, setIsNurStatus] = useState(false);
  /** Die Sichtung, die beim Öffnen dastand oder die eigene letzte. Was davon abweicht, kam von anderen. */
  const [gesehen, setGesehen] = useState(standVon(p));

  /** Was von hier vorgemerkt wurde: Kommt es beim Server an, ist es keine fremde. */
  const [unterwegs, setUnterwegs] = useState(eigene);
  const merkeUnterwegs = (neue: readonly Sichtungskategorie[]) =>
    setUnterwegs((alt) => [...new Set([...alt, ...neue])]);
  if (eigene.some((k) => !unterwegs.includes(k))) merkeUnterwegs(eigene);
  if (standVon(p) !== gesehen && unterwegs.some((k) => k === p.aktuelle_sichtung)) {
    setGesehen(standVon(p));
    setUnterwegs(eigene);
  }

  const laeuft = laeuftAn(sachen);
  const isFremd = !laeuft && !!p.aktuelle_sichtung && standVon(p) !== gesehen;
  const inzwischen = isFremd
    ? `inzwischen ${sichtungKurz(p.aktuelle_sichtung!)}, ${zeit(p.aktuelle_sichtung_at!)}`
    : null;
  const isStatusOffen = isNurStatus && p.status !== 'verstorben';
  const statusSperre = lage.direktSperre;
  const personStand = `${p.status} ${p.storniert_at ?? ''}`;
  const isSoAbgelehnt = abgelehnt === personStand;

  const { riegel } = useRuhe(`${p.id} ${inzwischen ?? ''} ${isStatusOffen} ${stelle}`);
  const gruppe = useRef<HTMLDivElement>(null);
  const taste = useRef<HTMLButtonElement>(null);
  // Eine andere begonnene Eingabe hält den Seitenblick über das Schließen hinaus: Die Wahl kommt nicht wieder.
  useLayoutEffect(() => {
    setWahl(null);
    setIsMitStatus(false);
    setIsNurStatus(false);
    setAbgelehnt(null);
    setGesehen(standVon(p));
    // Nur beim Öffnen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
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

  const isVerstorben = wahl === 'tot' && isMitStatus && !statusSperre;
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
            istVerstorben: isVerstorben,
          });
          if (neu) setGesehen(`${neu.kategorie} ${neu.gesichtet_at}`);
          else merkeUnterwegs([wahl]);
        } catch (e) {
          if (isAbgelehnt(e)) setAbgelehnt(personStand);
          if (e instanceof StatusFehlt) {
            if (e.sichtung) setGesehen(`${e.sichtung.kategorie} ${e.sichtung.gesichtet_at}`);
            else merkeUnterwegs([wahl]);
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
    if (isGelungen) {
      setWahl(null);
      setIsMitStatus(false);
      text.clear();
    }
    onEnde(isGelungen);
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
    onEnde(true);
  };

  const verb = isAntrag ? 'beantragen' : ohneNetz ? 'vormerken' : 'sichten';
  const renderFolge = (isMitAustritt: boolean, zurueck: string) => (
    <p className="ll-akte-folge ll-akte-neben ll-blick-folge">
      {[INS_TAGEBUCH, isMitAustritt && verlaesst && `Trägt auch aus ${verlaesst} aus.`, zurueck]
        .filter(Boolean)
        .join(' ')}
    </p>
  );
  const renderTaste = (): ReactNode => {
    if (isStatusOffen)
      return (
        <>
          <Taste
            ref={taste}
            haupt
            gesperrt={statusSperre ?? sperre ?? undefined}
            laeuft={laeuft}
            onClick={() => !riegel.gesperrt() && void setStatus()}
          >
            {nr} auf verstorben setzen
          </Taste>
          {renderFolge(true, 'Zurück geht der Status nur in der Akte.')}
        </>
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
        {renderFolge(
          isVerstorben,
          `Zurück geht es nur mit einer neuen Sichtung${isVerstorben ? ', beim Status nur in der Akte' : ''}.`,
        )}
      </>
    );
  };

  // Fällt das Recht oder die Person während der Wahl weg, bleibt sie mit dem Grund stehen.
  const isWaehlbar = !sperre || wahl !== null;
  return {
    /** Die Wahl und was dazugehört. */
    inhalt: (
      <div className="ll-sichten">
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
    fuss: (isWaehlbar || isStatusOffen) && renderTaste(),
    /** Es ist eine Kategorie gewählt und noch nicht gesendet. */
    isGewaehlt: wahl !== null,
    /** Wählt über ein Tastenkürzel und führt zur Taste: Gesendet wird erst mit ihr. */
    chooseMitTaste: (neu: Sichtungskategorie): boolean => {
      if (!isWaehlbar) return false;
      if (choose(neu)) taste.current?.focus({ preventScroll: true });
      return true;
    },
    /** Eben geöffnet oder verrutscht: So lange nimmt nichts einen Druck an. */
    riegel,
  };
}
