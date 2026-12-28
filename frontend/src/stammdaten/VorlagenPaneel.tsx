import { isNichtGeladen } from '../api/abrufZustand';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { loadEinheitVorlagen } from '../api/einheitVorlagen';
import { POSITION_LABELS } from '../api/personal';
import { globalKeys } from '../api/queryKeys';
import {
  Paneel,
  PaneelZeile,
  PaneelZustand,
  Stapel,
  Status,
  monoStil,
} from '../components/instrument';
import { KennungsLink } from '../components/kennungsLink';
import {
  einheitVorlageDetailPath,
  einheitVorlageListPath,
  fahrzeugDetailPfad,
} from './stammdatenDetail';
import {
  vorlagenMitFahrzeug,
  vorlagenMitPerson,
  type VorlagenFahrzeug,
  type VorlagenVerweis,
} from './vorlagenVerweise';

/**
 * Paneel „Einheiten-Vorlagen“ an der Fahrzeug- und der Personal-Detailseite (LLH-2416,
 * `frontend/AGENTS.md`, „Eine Verknüpfung steht an beiden Enden“, Punkt 5). Nennt jede Vorlage,
 * die das Fahrzeug oder die Person bindet, als Link; die Person dazu mit dem Fahrzeug der
 * Stammbesetzung und ihrer Position in der Vorlage. Nur lesend: geändert wird an der Vorlage
 * (Entscheidung LLH-2275, 03.12.2026). Die Daten leitet `vorlagenVerweise.ts` aus der
 * Vorlagenliste ab; dieselbe Query wie Vorlagen-Tab und -Detailseite, also ein Cache-Fach.
 */

const TITEL = 'Einheiten-Vorlagen';

function useVorlagen() {
  return useQuery({
    queryKey: globalKeys.einheitVorlagenListe('alle'),
    queryFn: () => loadEinheitVorlagen('alle'),
  });
}

/** Der Rahmen: Laden, Fehler und Leer im Körper, sonst eine Zeile je Verweis. */
function VorlagenRahmen<T extends VorlagenVerweis>({
  verweise,
  zustand,
  onNeuladen,
  zeile,
}: {
  verweise: readonly T[];
  zustand: 'laden' | 'fehler' | 'daten';
  onNeuladen: () => void;
  zeile: (v: T) => ReactNode;
}) {
  const navigate = useNavigate();
  const koerper = zustand === 'daten' && verweise.length === 0 ? 'leer' : zustand;
  return (
    <Paneel
      titel={TITEL}
      meta={zustand === 'daten' ? verweise.length : undefined}
      style={{ marginBlockStart: 'var(--lfh-luft-4)' }}
    >
      <PaneelZustand
        zustand={koerper}
        titel={TITEL}
        leerText="In keiner Einheiten-Vorlage"
        // Kein Leerzustand ohne Ausweg: eingetragen wird an der Vorlage.
        leerAktion="Zu den Einheiten-Vorlagen"
        onLeerAktion={() => navigate(einheitVorlageListPath())}
        onNeuladen={onNeuladen}
      >
        {verweise.map((v, i) => (
          <PaneelZeile key={`${v.vorlageId}-${i}`}>
            <Stapel richtung="zeile" umbruch abstand="sm" ausrichten="mitte">
              <KennungsLink to={einheitVorlageDetailPath(v.vorlageId)}>{v.name}</KennungsLink>
              {!v.aktiv && <Status groesse="klein" ton="neutral" wort="Inaktiv" />}
              {zeile(v)}
            </Stapel>
          </PaneelZeile>
        ))}
      </PaneelZustand>
    </Paneel>
  );
}

function zustandAus(
  q: Parameters<typeof isNichtGeladen>[0] & { isLoading: boolean },
): 'laden' | 'fehler' | 'daten' {
  if (isNichtGeladen(q)) return 'fehler';
  return q.isLoading ? 'laden' : 'daten';
}

/** „auf RTW 1“: das Fahrzeug der Vorlage als Kennung mit Link (auch Ort einer Material-Position). */
export function AufFahrzeug({ fahrzeug }: { fahrzeug: VorlagenFahrzeug }) {
  return (
    <span>
      auf{' '}
      <KennungsLink
        to={fahrzeugDetailPfad(fahrzeug.id)}
        data-schrift="kennung"
        style={monoStil('mono')}
      >
        {fahrzeug.funkrufname}
      </KennungsLink>
    </span>
  );
}

export function FahrzeugVorlagenPaneel({ fahrzeugId }: { fahrzeugId: number }) {
  const q = useVorlagen();
  return (
    <VorlagenRahmen
      verweise={vorlagenMitFahrzeug(q.data ?? [], fahrzeugId)}
      zustand={zustandAus(q)}
      onNeuladen={() => void q.refetch()}
      zeile={() => null}
    />
  );
}

export function PersonVorlagenPaneel({ personalId }: { personalId: number }) {
  const q = useVorlagen();
  return (
    <VorlagenRahmen
      verweise={vorlagenMitPerson(q.data ?? [], personalId)}
      zustand={zustandAus(q)}
      onNeuladen={() => void q.refetch()}
      zeile={(v) => (
        <>
          {v.fahrzeug && <AufFahrzeug fahrzeug={v.fahrzeug} />}
          {v.position && <span>{POSITION_LABELS[v.position]}</span>}
        </>
      )}
    />
  );
}
