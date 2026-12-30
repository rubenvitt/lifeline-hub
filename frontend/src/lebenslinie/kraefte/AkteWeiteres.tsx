import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLayoutEffect, useRef } from 'react';
import { abrufZustand } from '../../api/abrufZustand';
import { listeAbloesungen } from '../../api/abloesungen';
import { loeseEinheitAuf, storniereEinheit, storniereUebernahme } from '../../api/einheiten';
import { einsatzKeys } from '../../api/queryKeys';
import type { Einheit } from '../../api/types';
import { abloesungZiel } from '../../kraefte/meldebild/abloesungAusweg';
import {
  auftraegePfad,
  einsatzEinstellungenPfad,
  einsatzHelferPfad,
  einsatzkraftPfad,
  fahrzeugePfad,
  kraefteuebersichtPfad,
  materialPfad,
  personalPfad,
} from '../../routing/deeplinks';
import { Klappe, Rueckfrage, Taste, Verweis } from '../bausteine';
import { unbekanntText } from './kraefteText';
import type { Senden } from './useFormular';
import { useReload } from './useReload';
import { einheitWeg, type Rueckwege } from './useRueckwege';
import { ENDGUELTIG } from './zuordnen';
import { mitNamen } from '../../kraefte/besatzungNamen';
import './AkteWeiteres.css';

/** Welche Seiten die Person öffnen darf. */
export interface WeitereZiele {
  personal: boolean;
  fahrzeuge: boolean;
  material: boolean;
  auftraege: boolean;
  abloesung: boolean;
  /** Helfer alarmieren und Geräte koppeln darf nur, wer das Recht dazu hat. */
  helfer: boolean;
  geraete: boolean;
}

interface AkteWeiteresProps {
  einsatzId: number;
  einheit: Einheit;
  ziele: WeitereZiele;
  /** Wer und was an ihr hängt, mit ganzem Namen. */
  haengt: {
    /** Ohne Freigabe Personal ohne Namen (LLH-2694): dann nur gezählt. */
    personen: readonly { id: number; name?: string | null }[];
    /** Nur ihre Zahl, wo die Liste der Fahrzeuge fehlt. */
    fahrzeuge: readonly { id: number; name: string }[] | number;
    material: readonly { id: number; name: string }[];
    untereinheiten: number;
  };
  /** Fehlt, wo es nur zu lesen gibt. */
  schreiben?: {
    gesperrt?: string;
    /** An der Einheit läuft noch ein Schritt. */
    isBelegt: boolean;
    /** Alles, woran an der Einheit etwas laufen kann. */
    sachen: readonly string[];
    wege: Rueckwege;
    onSenden: Senden;
    /** Sie ist weg: Was an ihr davor scheiterte, ist überholt. */
    onWeg: () => void;
    onUntereinheit: () => void;
    /** Darf die Person die Übernahme aus einer Nachforderung stornieren? */
    isUebernahmeStornierbar: boolean;
  };
}

const zahlwort = (n: number, eins: string, viele: string) =>
  n === 1 ? `1 ${eins}` : `${n} ${viele}`;

function buildFolgen({
  personen,
  fahrzeuge,
  material,
  untereinheiten,
}: AkteWeiteresProps['haengt']) {
  const anzahl = typeof fahrzeuge === 'number' ? fahrzeuge : fahrzeuge.length;
  const frei = [
    ...(personen.length > 0 ? [zahlwort(personen.length, 'Person', 'Personen')] : []),
    ...(typeof fahrzeuge !== 'number'
      ? fahrzeuge.map((f) => f.name)
      : anzahl > 0
        ? [zahlwort(anzahl, 'Fahrzeug', 'Fahrzeuge')]
        : []),
    ...(material.length > 0
      ? [zahlwort(material.length, 'Posten Material', 'Posten Material')]
      : []),
  ];
  const isEins = personen.length + anzahl + material.length === 1;
  return [
    frei.length > 0 && `Frei ${isEins ? 'wird' : 'werden'} ${frei.join(', ')}.`,
    untereinheiten > 0 &&
      `${zahlwort(untereinheiten, 'Untereinheit rückt', 'Untereinheiten rücken')} eine Ebene hoch.`,
    'Gekoppelte Geräte enden.',
  ].filter(Boolean);
}

/** Was die Akte nicht selbst kann und wohin es dafür geht, und wie die Einheit endet. */
export function AkteWeiteres({ einsatzId, einheit, ziele, haengt, schreiben }: AkteWeiteresProps) {
  const queryClient = useQueryClient();
  const reload = useReload(einsatzId);
  const { id, name } = einheit;
  const bilden = useRef<HTMLDivElement>(null);
  // Mit der Übernahme geht auch ihre Taste, aber erst, wenn der neue Stand da ist.
  const isEigenerStorno = useRef(false);
  const isStornierbar = schreiben?.isUebernahmeStornierbar ?? false;
  useLayoutEffect(() => {
    if (isStornierbar || !isEigenerStorno.current) return;
    isEigenerStorno.current = false;
    if (document.activeElement === document.body) bilden.current?.querySelector('button')?.focus();
  }, [isStornierbar]);
  const abloesungen = useQuery({
    queryKey: einsatzKeys.abloesungListe(einsatzId, 'laufend'),
    queryFn: () => listeAbloesungen(einsatzId, 'laufend'),
    enabled: ziele.abloesung,
  });
  const abloesungZustand = abrufZustand(abloesungen);

  const dorthin = [
    ziele.personal && { ziel: personalPfad(einsatzId), text: 'Personal' },
    { ziel: kraefteuebersichtPfad(einsatzId, { ansicht: 'verlauf' }), text: 'Verlauf der Kräfte' },
    ziele.auftraege && {
      ziel: auftraegePfad(einsatzId, { empf: `einheit:${id}` }),
      text: 'Aufträge der Einheit',
    },
    ziele.abloesung && {
      // Ohne die Ablösungen weiß niemand, ob es um eine laufende geht oder um eine neue.
      ziel:
        abloesungZustand === 'daten' ? abloesungZiel(einsatzId, id, abloesungen.data!) : undefined,
      text:
        abloesungZustand === 'daten'
          ? 'Ablösung planen'
          : unbekanntText('Ablösung planen', abloesungZustand),
    },
    ziele.helfer && { ziel: einsatzHelferPfad(einsatzId), text: 'Helfer alarmieren' },
    ziele.geraete && {
      ziel: einsatzEinstellungenPfad(einsatzId, 'geraete', { einheit: id }),
      text: 'Gerät koppeln',
    },
  ].filter((v) => v !== false && v !== undefined);
  const einzeln = [
    ...(ziele.personal
      ? mitNamen(haengt.personen).map((p) => ({ ...p, ziel: einsatzkraftPfad(einsatzId, p.id) }))
      : []),
    ...(ziele.fahrzeuge && typeof haengt.fahrzeuge !== 'number'
      ? haengt.fahrzeuge.map((f) => ({ ...f, ziel: fahrzeugePfad(einsatzId, { fahrzeug: f.id }) }))
      : []),
    ...(ziele.material
      ? haengt.material.map((m) => ({ ...m, ziel: materialPfad(einsatzId, { material: m.id }) }))
      : []),
  ];

  const beende = (
    vorgang: string,
    send: () => Promise<unknown>,
    was: string,
    geschehen: string,
  ) => {
    const { wege, sachen, onSenden, onWeg } = schreiben!;
    return onSenden({
      vorgang,
      send: () =>
        wege.track(sachen, async () => {
          await send();
          onWeg();
          wege.end(einheitWeg(id), `${was} ${geschehen}`);
          void queryClient.invalidateQueries({ queryKey: einsatzKeys.nachforderungen(einsatzId) });
          void reload();
        }),
      ablehnung: (grund) => `${was} nicht ${geschehen}: ${grund}`,
    });
  };
  const annulUebernahme = async () => {
    await storniereUebernahme(einsatzId, id);
    isEigenerStorno.current = true;
  };
  const frage = schreiben && { gesperrt: schreiben.gesperrt, wartet: schreiben.isBelegt };

  return (
    <Klappe titel="Weiteres">
      <div className="ll-formular">
        <ul className="ll-akte-liste ll-akte-ziele">
          {dorthin.map(({ ziel, text }) => (
            <li key={text}>
              {ziel ? (
                <Verweis ziel={ziel}>{text}</Verweis>
              ) : (
                <span className="ll-akte-neben">{text}</span>
              )}
            </li>
          ))}
        </ul>
        {einzeln.length > 0 && (
          <section aria-label="Einzeln ansehen">
            <div className="ll-akte-neben">Einzeln ansehen</div>
            <ul className="ll-akte-liste ll-akte-ziele">
              {einzeln.map((e) => (
                <li key={e.ziel}>
                  <Verweis ziel={e.ziel}>{e.name}</Verweis>
                </li>
              ))}
            </ul>
          </section>
        )}
        {schreiben && (
          <>
            <div ref={bilden} className="ll-akte-reihe">
              <Taste gesperrt={schreiben.gesperrt} onClick={schreiben.onUntereinheit}>
                Untereinheit bilden
              </Taste>
            </div>

            {isStornierbar && (
              <div className="ll-akte-reihe">
                <Rueckfrage
                  {...frage}
                  taste="Übernahme stornieren"
                  frage={`Übernahme aus Nachforderung ${einheit.nachforderung_id} stornieren?`}
                  folge={`Wurde ${name} dabei angelegt, verlässt sie den Raum und wird aufgelöst. War sie schon da, bleibt sie. ${ENDGUELTIG}`}
                  onJa={() =>
                    beende(
                      'uebernahme-storno',
                      annulUebernahme,
                      `Übernahme von ${name}`,
                      'storniert',
                    )
                  }
                />
              </div>
            )}
            <div className="ll-akte-reihe">
              <Rueckfrage
                {...frage}
                taste={`${name} auflösen`}
                frage={`${name} auflösen?`}
                folge={[...buildFolgen(haengt), ENDGUELTIG].join(' ')}
                onJa={() =>
                  beende('aufloesen', () => loeseEinheitAuf(einsatzId, id), name, 'aufgelöst')
                }
              />
            </div>
            <div className="ll-akte-reihe">
              <Rueckfrage
                {...frage}
                taste={`${name} stornieren`}
                frage={`${name} stornieren?`}
                folge={`Für versehentlich Angelegtes: ${name} wird gelöscht. Geht nur, solange nichts daran hängt. ${ENDGUELTIG}`}
                onJa={() =>
                  beende('storno', () => storniereEinheit(einsatzId, id), name, 'storniert')
                }
              />
            </div>
          </>
        )}
      </div>
    </Klappe>
  );
}
