import { useQuery } from '@tanstack/react-query';
import { AutoComplete, Button, Input, theme, type InputRef, type RefSelectProps } from 'antd';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { Quelle } from '../../api/abrufZustand';
import { listeFahrzeuge } from '../../api/fahrzeuge';
import { globalKeys } from '../../api/queryKeys';
import type { Betriebsart, EinsatzFahrzeug, Sprechgruppe } from '../../api/types';
import { OFFEN_LASSEN } from '../../components/InlineAngabe';
import {
  FeldFehler,
  Feldetikett,
  FELD_KLASSE,
  Knopfreihe,
  useRollen,
} from '../../components/instrument';
import { mitBetriebsart } from '../../components/kommunikationsmittel';
import { Select } from '../../components/Select';
import { SpeicherFehler } from '../../components/SpeicherHinweis';
import {
  rufnameFilter,
  rufnameOptions,
  rufnamePlaceholder,
  rufnameVorschlaege,
  rufnameVorschlaegeFuerStelle,
} from '../rufnameVorschlaege';
import { HandlungVerfallen, type SkizzenAktionen } from '../skizzenAktionen';
import {
  entwurfAus,
  FELD_ETIKETT,
  istLeer,
  istNeu,
  pruefeEntwurf,
  schreibplan,
  type AngabenEntwurf,
  type AngabenFeld,
  type KommunikationsAngaben,
  type SprechgruppenWahl,
} from './kommunikationsangaben';
import { kanteneinzug, randkante, stattKante } from '../../theme/randkante';

/**
 * Das Formular der Eingabe am Ort (LLH-2600, Bild K2 aus LLH-2309): Kopf mit Name und Einordnung,
 * dann Funkrufname mit Vorschlägen, Sprechgruppe(n), Festnetz, Mobil, E-Mail. Gespeichert wird nur
 * ausdrücklich (Enter im Textfeld oder „Speichern“), nie beim Verlassen; Escape bricht ab, solange
 * keine Auswahlliste offen ist (die schließt zuerst allein). Kein Text erklärt die Tasten
 * (`frontend/AGENTS.md`, „Text erklärt nie die Bedienung“).
 *
 * Geschrieben wird je Teil nur das Geänderte gegen den Stand beim Öffnen (`schreibplan`), in fester
 * Folge: neue Sprechgruppen anlegen, Funkrufname, Verbindungen, dann Sprechgruppen lösen und
 * zuordnen. Jeder Schritt wartet, bis der neue Stand im Cache liegt; scheitert einer, bleibt die
 * Eingabe offen, und der Vergleichsstand rückt auf den gespeicherten Teil vor (ein zweites
 * „Speichern“ schickt nur den Rest).
 */

/** Wert einer neuen Sprechgruppe in der Auswahl: `neu:<Betriebsart>:<Bezeichnung>`. */
const NEU_PRAEFIX = 'neu:';

function neuWert(betriebsart: Betriebsart, bezeichnung: string): string {
  return `${NEU_PRAEFIX}${betriebsart}:${bezeichnung}`;
}

function alsWahl(wert: number | string): SprechgruppenWahl {
  if (typeof wert === 'number') return wert;
  const rest = wert.slice(NEU_PRAEFIX.length);
  const i = rest.indexOf(':');
  return { betriebsart: rest.slice(0, i) as Betriebsart, bezeichnung: rest.slice(i + 1) };
}

function alsWert(w: SprechgruppenWahl): number | string {
  return istNeu(w) ? neuWert(w.betriebsart, w.bezeichnung) : w;
}

export interface KommunikationsFormularProps {
  /** Die Angaben, wie sie JETZT im Cache stehen (live). */
  angaben: KommunikationsAngaben;
  /** Der angeklickte Teil: er bekommt den Fokus. */
  feld: AngabenFeld;
  aktionen: SkizzenAktionen;
  /** Die Sprechgruppen des Einsatzes (Katalog und lokale) für die Auswahl. */
  sprechgruppen: Quelle<Sprechgruppe>;
  /** Disponierte Fahrzeuge für die Rufname-Vorschläge; `null` ohne Quelle. */
  disponiert: readonly EinsatzFahrzeug[] | null;
  /** Darf neue Sprechgruppen anlegen (Recht am Fernmeldewesen). */
  darfAnlegen: boolean;
  /** Meldet, ob der Entwurf vom Stand beim Öffnen abweicht (Klick daneben schließt dann nicht). */
  onGeaendert: (geaendert: boolean) => void;
  /** Meldet, ob gerade gesendet wird (Klick daneben und Escape wirken dann nicht). */
  onSendet: (sendet: boolean) => void;
  /** Schließen nach dem Speichern oder Abbrechen. */
  onSchliessen: () => void;
}

export default function KommunikationsFormular({
  angaben,
  feld,
  aktionen,
  sprechgruppen,
  disponiert,
  darfAnlegen,
  onGeaendert,
  onSendet,
  onSchliessen,
}: KommunikationsFormularProps) {
  const { token } = theme.useToken();
  const { rollen } = useRollen();
  const formId = useId();
  const id = (teil: string) => `${formId}-${teil}`;

  // Vergleichsstand: die Angaben beim Öffnen; nach einem Teilerfolg die frischen aus dem Cache.
  const basisRef = useRef<KommunikationsAngaben>(angaben);
  const aktuellRef = useRef(angaben);
  aktuellRef.current = angaben;
  const [entwurf, setEntwurf] = useState<AngabenEntwurf>(() => entwurfAus(angaben));
  const [sendet, setSendet] = useState(false);
  const [fehler, setFehler] = useState<unknown>(null);
  const [pruefGrund, setPruefGrund] = useState<string | null>(null);
  const [suche, setSuche] = useState('');

  const geaendert = !istLeer(schreibplan(basisRef.current, entwurf));
  useEffect(() => onGeaendert(geaendert), [geaendert, onGeaendert]);
  useEffect(() => onSendet(sendet), [sendet, onSendet]);

  // ── Fokus auf den angeklickten Teil ─────────────────────────────────────────────────────────
  const rufnameRef = useRef<RefSelectProps>(null);
  const sprechgruppeRef = useRef<RefSelectProps>(null);
  const festnetzRef = useRef<InputRef>(null);
  const mobilRef = useRef<InputRef>(null);
  const emailRef = useRef<InputRef>(null);
  useEffect(() => {
    const ziel =
      feld === 'rufname' && angaben.traegtRufname
        ? rufnameRef
        : feld === 'sprechgruppe'
          ? sprechgruppeRef
          : feld === 'mobil'
            ? mobilRef
            : feld === 'email'
              ? emailRef
              : feld === 'telefon'
                ? festnetzRef
                : null;
    // preventScroll: Das Popover steht beim ersten Fokus noch nicht ausgerichtet; ohne
    // würde die Seite an seinen Vorplatz springen und der Auslöser aus dem Blick rollen.
    ziel?.current?.focus({ preventScroll: true });
    // Nur beim Öffnen und wenn ein anderer Teil derselben Stelle angeklickt wird.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feld]);

  // ── Funkrufname ─────────────────────────────────────────────────────────────────────────────
  const stammQuery = useQuery({
    queryKey: globalKeys.fahrzeugeListe('im-dienst'),
    queryFn: () => listeFahrzeuge(true),
    enabled: angaben.traegtRufname,
  });
  const stamm = stammQuery.data ?? null;
  const bezug = angaben.vorschlagsBezug;
  const rufnameGruppen = useMemo(() => {
    if (!bezug) return [];
    if (bezug.art === 'fuehrungsstelle') {
      return rufnameVorschlaege({ fahrzeugIds: bezug.fahrzeugIds, disponiert, stamm });
    }
    return rufnameVorschlaegeFuerStelle(bezug, disponiert, stamm);
  }, [bezug, disponiert, stamm]);
  const rufnameNavigiert = useRef(false);

  // ── Sprechgruppen ───────────────────────────────────────────────────────────────────────────
  // Offene Auswahllisten: Escape schließt zuerst sie allein (wie `InlineAngabe`).
  const popupOffen = useRef(new Set<string>());
  const escImPopup = useRef(false);
  const popup = (name: string) => (offen: boolean) => {
    if (offen) popupOffen.current.add(name);
    else popupOffen.current.delete(name);
  };

  const bekannte = useMemo(() => {
    const m = new Map<number, Sprechgruppe>();
    for (const s of sprechgruppen.daten) m.set(s.id, s);
    // Zugeordnete stehen auch dann mit Namen da, wenn die Liste fehlt.
    for (const s of angaben.sprechgruppen) if (!m.has(s.id)) m.set(s.id, s);
    return m;
  }, [sprechgruppen.daten, angaben.sprechgruppen]);
  const getippt = suche.trim();
  const sprechgruppenOptionen = useMemo(() => {
    const labelVon = (s: Sprechgruppe) =>
      s.einsatz_lokal
        ? `${mitBetriebsart(s.betriebsart, s.bezeichnung)} (lokal)`
        : mitBetriebsart(s.betriebsart, s.bezeichnung);
    const alle = [...bekannte.values()];
    const gruppe = (ba: Betriebsart) => ({
      label: ba,
      title: ba,
      options: alle
        .filter((s) => s.betriebsart === ba)
        .map((s) => ({ value: s.id as number | string, label: labelVon(s) })),
    });
    const neue = entwurf.sprechgruppen.filter(istNeu).map((n) => ({
      value: neuWert(n.betriebsart, n.bezeichnung) as number | string,
      label: `${mitBetriebsart(n.betriebsart, n.bezeichnung)} (neu)`,
    }));
    const vorhanden = (ba: Betriebsart) =>
      alle.some((s) => s.betriebsart === ba && s.bezeichnung === getippt) ||
      entwurf.sprechgruppen.some(
        (w) => istNeu(w) && w.betriebsart === ba && w.bezeichnung === getippt,
      );
    const anlegen =
      darfAnlegen && getippt !== ''
        ? (['TMO', 'DMO'] as const)
            .filter((ba) => !vorhanden(ba))
            .map((ba) => ({
              value: neuWert(ba, getippt) as number | string,
              label: `„${getippt}“ als ${ba} anlegen`,
            }))
        : [];
    return [
      gruppe('TMO'),
      gruppe('DMO'),
      { label: 'Neu', title: 'Neu', options: [...neue, ...anlegen] },
    ].filter((g) => g.options.length > 0);
  }, [bekannte, entwurf.sprechgruppen, getippt, darfAnlegen]);

  const abschnitt = angaben.abschnitt;
  const wieAbschnitt = () => {
    if (!abschnitt) return;
    setEntwurf((e) => ({ ...e, sprechgruppen: abschnitt.sprechgruppen.map((s) => s.id) }));
  };

  // ── Speichern ───────────────────────────────────────────────────────────────────────────────
  const speichern = async () => {
    if (sendet) return;
    const grund = pruefeEntwurf(entwurf);
    setPruefGrund(grund);
    if (grund) return;
    const plan = schreibplan(basisRef.current, entwurf);
    if (istLeer(plan)) {
      onSchliessen();
      return;
    }
    setSendet(true);
    setFehler(null);
    const stelle = angaben.stelle;
    try {
      const zuordnen = [...plan.zuordnen];
      for (const neu of plan.anlegen) {
        const sg = await aktionen.legeSprechgruppeAn(neu.bezeichnung, neu.betriebsart);
        // Ein zweites Speichern legt sie nicht noch einmal an.
        setEntwurf((e) => ({
          ...e,
          sprechgruppen: e.sprechgruppen.map((w) =>
            istNeu(w) && w.bezeichnung === neu.bezeichnung && w.betriebsart === neu.betriebsart
              ? sg.id
              : w,
          ),
        }));
        zuordnen.push(sg.id);
      }
      if (plan.rufname !== undefined) {
        await aktionen.setzeRufname(stelle, plan.rufname, basisRef.current.rufname);
      }
      if (plan.verbindungen) {
        await aktionen.setzeVerbindungen(stelle, plan.verbindungen, basisRef.current.verbindungen);
      }
      for (const sid of plan.loesen) await aktionen.loese(stelle, sid);
      // Eine externe Stelle bekommt eine neue Zuordnung als „bestehend“ (Entscheidung 15.12.).
      const status = angaben.art === 'extern' ? 'bestehend' : undefined;
      for (const sid of zuordnen) await aktionen.ordneZu(stelle, sid, status);
      onSchliessen();
    } catch (e) {
      if (e instanceof HandlungVerfallen) {
        if (e.ergebnis === OFFEN_LASSEN) basisRef.current = aktuellRef.current;
        else onSchliessen();
        return;
      }
      // Der gespeicherte Teil liegt schon im Cache (jeder Weg wartet darauf): er ist der neue
      // Vergleichsstand, damit ein zweites „Speichern“ nur den Rest schickt.
      basisRef.current = aktuellRef.current;
      setFehler(e);
    } finally {
      setSendet(false);
    }
  };

  const tastenVorab = (e: KeyboardEvent) => {
    escImPopup.current = e.key === 'Escape' && popupOffen.current.size > 0;
  };
  const tasten = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || escImPopup.current || sendet) return;
    e.preventDefault();
    e.stopPropagation();
    onSchliessen();
  };

  const textfeld = (
    mittel: 'festnetz' | 'mobil' | 'email',
    feldName: AngabenFeld,
    ref: React.Ref<InputRef>,
  ) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: token.marginXXS }}>
      <Feldetikett als="label" htmlFor={id(mittel)}>
        {FELD_ETIKETT[feldName]}
      </Feldetikett>
      <Input
        id={id(mittel)}
        ref={ref}
        value={entwurf[mittel]}
        inputMode={mittel === 'email' ? 'email' : 'tel'}
        autoComplete="off"
        onChange={(e) => {
          const wert = e.target.value;
          setEntwurf((alt) => ({ ...alt, [mittel]: wert }));
        }}
      />
    </div>
  );

  return (
    <form
      aria-label={`Kommunikation ${angaben.titel}`}
      data-lfh="eingabe-am-ort"
      onSubmit={(e) => {
        e.preventDefault();
        void speichern();
      }}
      onKeyDownCapture={tastenVorab}
      onKeyDown={tasten}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: token.marginSM,
        minWidth: 0,
        // Ungespeichert sichtbar (LLH-1829): Achtungskante, solange ein Entwurf offen ist.
        ...(geaendert
          ? {
              borderInlineStart: randkante(rollen.achtung, 2),
              paddingInlineStart: kanteneinzug(token.paddingXS),
            }
          : {}),
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'baseline',
          gap: token.marginSM,
          flexWrap: 'wrap',
        }}
      >
        <strong>{angaben.titel}</strong>
        {angaben.einordnung ? (
          <span style={{ color: rollen.gedaempft }}>{angaben.einordnung}</span>
        ) : null}
      </div>

      {angaben.traegtRufname ? (
        <div
          className={FELD_KLASSE}
          style={{ display: 'flex', flexDirection: 'column', gap: token.marginXXS }}
        >
          <Feldetikett als="label" htmlFor={id('rufname')}>
            {FELD_ETIKETT.rufname}
          </Feldetikett>
          <div
            onKeyDownCapture={(e) => {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') rufnameNavigiert.current = true;
              // Enter ohne Pfeilwahl nimmt den getippten Text, nicht den ersten Vorschlag.
              else if (e.key === 'Enter' && !rufnameNavigiert.current) e.stopPropagation();
            }}
          >
            <AutoComplete
              id={id('rufname')}
              ref={rufnameRef}
              data-schrift="kennung"
              options={rufnameOptions(rufnameGruppen)}
              filterOption={rufnameFilter}
              placeholder={
                bezug?.art === 'fuehrungsstelle'
                  ? rufnamePlaceholder(bezug.fahrzeugIds, disponiert)
                  : undefined
              }
              value={entwurf.rufname}
              onOpenChange={popup('rufname')}
              onChange={(v?: string) => {
                rufnameNavigiert.current = false;
                setEntwurf((e) => ({ ...e, rufname: v ?? '' }));
              }}
            />
          </div>
        </div>
      ) : null}

      <div
        className={FELD_KLASSE}
        style={{ display: 'flex', flexDirection: 'column', gap: token.marginXXS }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: token.marginSM,
            flexWrap: 'wrap',
          }}
        >
          <Feldetikett als="label" htmlFor={id('sprechgruppe')}>
            {FELD_ETIKETT.sprechgruppe}
          </Feldetikett>
          {abschnitt ? (
            abschnitt.sprechgruppen.length > 0 ? (
              <Button type="link" onClick={wieAbschnitt}>
                {`wie ${abschnitt.kurz}`}
              </Button>
            ) : (
              <span
                style={{ color: rollen.achtungText }}
              >{`${abschnitt.kurz} hat noch keine`}</span>
            )
          ) : null}
        </div>
        <Select<(number | string)[]>
          id={id('sprechgruppe')}
          ref={sprechgruppeRef}
          mode="multiple"
          value={entwurf.sprechgruppen.map(alsWert)}
          options={sprechgruppenOptionen}
          onChange={(werte) => {
            setSuche('');
            setEntwurf((e) => ({ ...e, sprechgruppen: werte.map(alsWahl) }));
          }}
          onOpenChange={popup('sprechgruppe')}
          showSearch={{ optionFilterProp: 'label', searchValue: suche, onSearch: setSuche }}
          notFoundContent={
            sprechgruppen.zustand === 'daten' ? undefined : 'Sprechgruppen nicht geladen'
          }
        />
      </div>

      {textfeld('festnetz', 'telefon', festnetzRef)}
      {textfeld('mobil', 'mobil', mobilRef)}
      {textfeld('email', 'email', emailRef)}

      <FeldFehler>{pruefGrund}</FeldFehler>
      <SpeicherFehler fehler={fehler} />
      <Knopfreihe fuss>
        <Button type="primary" htmlType="submit" loading={sendet}>
          Speichern
        </Button>
        <Button disabled={sendet} onClick={onSchliessen}>
          Abbrechen
        </Button>
      </Knopfreihe>
      {geaendert ? (
        <div aria-live="polite" {...stattKante('achtung')} style={{ color: rollen.achtungText }}>
          Nicht gespeichert
        </div>
      ) : null}
    </form>
  );
}
