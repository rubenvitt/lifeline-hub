import { useQuery } from '@tanstack/react-query';
import { staerkeText } from '../../anzeige/staerke';
import { EINHEIT_BEMERKUNG_MAX, EINHEIT_NAME_MAX } from '../../api/eingabegrenzen';
import { patcheEinheit, patchEinheitZeichen, type EinheitPatch } from '../../api/einheiten';
import { listeEinheitTypen } from '../../api/einheitTypen';
import { globalKeys } from '../../api/queryKeys';
import type { Einheit } from '../../api/types';
import { grenzeText, istZuLang } from '../../components/zeichenGrenze';
import { FACHAUFGABE_OPTIONS, ORGANISATION_OPTIONS } from '../../pages/lagekarte/taktischesZeichen';
import { nachforderungenPfad } from '../../routing/deeplinks';
import { Klappe, Verweis } from '../bausteine';
import { AkteAngabe, AkteWert, type AngabenLage } from './AkteAngabe';
import { AkteQualiSoll } from './AkteQualiSoll';
import { mitNamen } from '../../kraefte/besatzungNamen';

const toWert = (id: number | null | undefined) => (id == null ? null : String(id));
const toId = (wert: string | null) => (wert === null ? null : Number(wert));

const SOLL = /^\s*(\d+)\s*\/\s*(\d+)\s*\/\s*(\d+)\s*$/;
const sollText = ({ soll }: Einheit) => (soll ? staerkeText(soll).split('//')[0] : null);
/** Alle 3 oder keine: So verlangt es der Server. */
const toSoll = (wert: string | null): EinheitPatch => {
  const [, f, uf, m] = SOLL.exec(wert ?? '') ?? [];
  return {
    soll_fuehrer: toId(f ?? null),
    soll_unterfuehrer: toId(uf ?? null),
    soll_mannschaft: toId(m ?? null),
  };
};

/** Die Möglichkeiten, dazu eine, die das Feld leert, solange etwas eingetragen ist. */
const mitLeer = (
  optionen: readonly { wert: string; text: string }[],
  wert: unknown,
  ohne: string,
) => (wert == null ? optionen : [...optionen, { wert: '', text: ohne }]);

const toOptionen = (optionen: readonly { value: string; label: string }[]) =>
  optionen.map((o) => ({ wert: o.value, text: o.label }));

interface AkteAngabenProps {
  lage: AngabenLage;
  /** Darf die Person lesen, wer dazugehört? `undefined`, solange es nicht bekannt ist. */
  isPersonalFrei: boolean | undefined;
  /** Darf die Person die Nachforderungen öffnen? */
  isHerkunftOffen: boolean;
  /** Ein Verweis führt hierher. */
  offen?: boolean;
}

/** Was die Einheit ist und haben soll. Wohin sie gehört, ändert „Verschieben“. */
export function AkteAngaben({ lage, isPersonalFrei, isHerkunftOffen, offen }: AkteAngabenProps) {
  const { einsatzId, einheit, darf } = lage;
  const typen = useQuery({
    queryKey: globalKeys.einheitTypen(),
    queryFn: listeEinheitTypen,
    enabled: darf,
  });
  const patch = (neu: EinheitPatch, gesehen: EinheitPatch) =>
    patcheEinheit(einsatzId, einheit.id, neu, gesehen);
  const typLage = {
    ...lage,
    gesperrt:
      lage.gesperrt ??
      (typen.data ? undefined : typen.isError ? 'Typen nicht geladen' : 'Typen laden'),
  };
  const herkunft = einheit.nachforderung_id;

  return (
    <Klappe titel="Angaben" teil="angaben" offen={offen}>
      <AkteAngabe
        lage={lage}
        name="Name"
        feld="name"
        valueOf={(e) => e.name}
        pruefe={(neu) =>
          neu === null
            ? 'Name fehlt'
            : istZuLang(neu, EINHEIT_NAME_MAX)
              ? `höchstens ${grenzeText(EINHEIT_NAME_MAX)} Zeichen`
              : undefined
        }
        save={(neu, gesehen) => patch({ name: neu!.trim() }, { name: gesehen! })}
      />
      <AkteAngabe
        lage={typLage}
        name="Typ"
        feld="typ_id"
        valueOf={(e) => toWert(e.typ_id)}
        text={einheit.typ_label}
        optionen={mitLeer(
          (typen.data ?? []).map((t) => ({ wert: String(t.id), text: t.label })),
          einheit.typ_id,
          'ohne Typ',
        )}
        save={(neu, gesehen) => patch({ typ_id: toId(neu) }, { typ_id: toId(gesehen) })}
      />
      {isPersonalFrei ? (
        <AkteAngabe
          lage={{
            ...lage,
            gesperrt:
              lage.gesperrt ??
              (einheit.personal_mitglieder.length > 0 ? undefined : 'niemand zugeordnet'),
          }}
          name="Einheitsführer"
          feld="fuehrer_id"
          valueOf={(e) => toWert(e.fuehrer_id)}
          text={einheit.fuehrer_name}
          optionen={mitLeer(
            mitNamen(einheit.personal_mitglieder).map((p) => ({
              wert: String(p.ep_id),
              text: p.name,
            })),
            einheit.fuehrer_id,
            'ohne Einheitsführer',
          )}
          save={(neu, gesehen) => patch({ fuehrer_id: toId(neu) }, { fuehrer_id: toId(gesehen) })}
        />
      ) : (
        // Der Einheitsführer ist eine Führungsangabe und kommt ohne Freigabe Personal; wählen
        // braucht die Namen der Besatzung (LLH-2694, ADR-0206).
        einheit.fuehrer_name && <AkteWert name="Einheitsführer">{einheit.fuehrer_name}</AkteWert>
      )}
      <AkteAngabe
        lage={lage}
        name="Soll F/UF/M"
        feld="soll"
        valueOf={sollText}
        pruefe={(neu) =>
          neu === null || SOLL.test(neu) ? undefined : 'Führer/Unterführer/Mannschaft, etwa 1/2/9'
        }
        // Ob es gerade vom Typ kommt, sagt der Server nicht: Der Satz stimmt für beide.
        folge={
          einheit.typ_id == null
            ? undefined
            : 'Ein eigenes Soll folgt nicht mehr dem Typ, leer gilt wieder das des Typs'
        }
        save={(neu, gesehen) => patch(toSoll(neu), toSoll(gesehen))}
      />
      <AkteQualiSoll lage={lage} />
      <AkteAngabe
        lage={lage}
        name="Bemerkung"
        feld="bemerkung"
        mehrzeilig
        valueOf={(e) => e.bemerkung ?? null}
        pruefe={(neu) =>
          istZuLang(neu, EINHEIT_BEMERKUNG_MAX)
            ? `höchstens ${grenzeText(EINHEIT_BEMERKUNG_MAX)} Zeichen`
            : undefined
        }
        save={(neu, gesehen) => patch({ bemerkung: neu }, { bemerkung: gesehen })}
      />
      <AkteAngabe
        lage={lage}
        name="Fachaufgabe"
        feld="tz_fachaufgabe"
        valueOf={(e) => e.tz_fachaufgabe ?? null}
        optionen={mitLeer(
          toOptionen(FACHAUFGABE_OPTIONS),
          einheit.tz_fachaufgabe,
          'ohne Fachaufgabe',
        )}
        save={(neu, gesehen) =>
          patchEinheitZeichen(einsatzId, einheit.id, { tz_fachaufgabe: neu }, gesehen)
        }
      />
      <AkteAngabe
        lage={lage}
        name="Organisation"
        feld="tz_organisation"
        valueOf={(e) => e.tz_organisation ?? null}
        optionen={mitLeer(
          toOptionen(ORGANISATION_OPTIONS),
          einheit.tz_organisation,
          'ohne Organisation',
        )}
        save={(neu, gesehen) =>
          patchEinheitZeichen(einsatzId, einheit.id, { tz_organisation: neu }, gesehen)
        }
      />
      {herkunft != null && (
        <AkteWert name="Herkunft">
          {isHerkunftOffen ? (
            <Verweis ziel={nachforderungenPfad(einsatzId, { nachforderung: herkunft })}>
              {`Nachforderung Nr. ${herkunft}`}
            </Verweis>
          ) : (
            `Nachforderung Nr. ${herkunft}`
          )}
        </AkteWert>
      )}
    </Klappe>
  );
}
