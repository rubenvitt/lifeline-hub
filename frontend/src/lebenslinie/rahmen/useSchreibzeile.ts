import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { ApiError, fehlerText } from '../../api/client';
import { ETB_INHALT_MAX, ETB_PARTEI_MAX } from '../../api/eingabegrenzen';
import type { EinsatzAnzeige, EtbTyp, MeldeWeg } from '../../api/types';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { relativ } from '../../anzeige/dauer';
import { anderesJahrGrund } from '../../anzeige/anderesJahrGrund';
import { zeitKurz, zeitMitTagwort } from '../../anzeige/zeitDarstellung';
import { deuteZeit, GRUND } from '../../anzeige/zeitParser';
import { zukunftGrund } from '../../anzeige/zukunftGrund';
import { useAuth } from '../../auth/AuthContext';
import { aktuelleSpeicherKennung } from '../../auth/identitaet';
import { modulSperre } from '../../components/nurAnsicht';
import { useUngewoehnlich } from '../../components/ungewoehnlich';
import { istZuLang } from '../../components/zeichenGrenze';
import { KEINE_BERECHTIGUNG } from '../../einsatz/modulRegistry';
import { darfImEinsatzErfassen, istSpiegel, nurErfassen } from '../../einsatz/schreibrecht';
import { useSprungSperre } from '../../einsatz/useSprungSperre';
import { istLeer, zuWerte, type EntwurfWerte } from '../../etb/entwuerfe/entwurfModell';
import { useEntwurfsDateien } from '../../etb/entwuerfe/useEntwurfsDateien';
import { useEtbEntwuerfe } from '../../etb/entwuerfe/useEtbEntwuerfe';
import { checkEintrag, isEingangMoeglich } from '../../etb/eintragPruefung';
import {
  baueEintrag,
  nachtragMinuten,
  parseTypBefehl,
  parseZeitBefehl,
  TYP_BEFEHLE,
  TYP_BEFEHLE_MITARBEIT,
  type MetadatenWerte,
} from '../../etb/schnellerfassungModell';
import { auchInMeldungseingang, wirksameMetadaten } from '../../etb/standardRufname';
import { useStandardRufname } from '../../etb/useStandardRufname';
import { queueLaden } from '../../offline/queue';
import { useEtbErfassung } from '../../offline/useEtbErfassung';
import { serverJetzt } from '../../offline/serveruhr';
import { KONTEXT_FUNKRUFNAME, merkeZuletzt } from '../../stammdaten/zuletztVerwendet';
import { useDismissQuittung, useQuittung } from '../bausteine';
import type { Ablehnungen } from './useAblehnungen';
import { describeDateien, findSeiten, getGesetztes, type Seite } from './schreibzeileKern';

/** Felder, die verschwinden, sobald nichts mehr darin steht, aber nie unter dem Fokus. */
type FluechtigesFeld = Seite | 'meldeweg' | 'veranlassung';

export type SchreibFeld = 'zeit' | FluechtigesFeld | 'text';

export type SchreibEingabe = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/**
 * Was in der Schreibzeile steht: nichts, ein Entwurf ohne Text, Text zum Eintragen, oder Text, den der
 * Server abgelehnt hat und an dem seither niemand etwas geändert hat.
 */
export type SchreibStand = 'leer' | 'begonnen' | 'text' | 'abgelehnt';

/** Steht Text zum Eintragen da? Dann ist nur ihr „Eintragen“ blau. */
export const hasText = (stand: SchreibStand): boolean => stand === 'text' || stand === 'abgelehnt';

/** Das Getippte im Feld Zeit, bis es verlassen wird; es gilt nur für diesen Entwurf. */
export interface ZeitRoh {
  id: string | null;
  text: string;
}

interface Fehler {
  feld: SchreibFeld;
  text: string;
}

/** Ein Hinweis mit seinem Ausweg: Er holt einen anderen Entwurf in die Zeile. */
export interface Verweis {
  text: string;
  /** Ein abgelehnter Eintrag ist ein Fehler, ein wartender Entwurf nur ein Hinweis. */
  isFehler: boolean;
  onZeigen: () => void;
}

const NAME: Record<Seite, string> = { von: 'Von', an: 'An' };

const LEER: EntwurfWerte = { inhalt: '', typ: 'meldung', metadaten: {} };

/** Ab hier gilt eine Antwort als langsam, und „Wird gespeichert“ steht da. */
const LANGSAM_MS = 300;

/** Rollt ein Blatt in sich, bis das Feld samt Namen zu sehen ist. Die Seite bleibt stehen. */
function showInBlatt(feld: HTMLElement) {
  const inhalt = feld.closest('.ll-akte-inhalt');
  if (!inhalt) return;
  const { top, bottom } = (feld.closest('.ll-schreibfeld') ?? feld).getBoundingClientRect();
  const sicht = inhalt.getBoundingClientRect();
  if (top < sicht.top) inhalt.scrollTop -= sicht.top - top;
  else if (bottom > sicht.bottom) inhalt.scrollTop += bottom - sicht.bottom;
}

/**
 * Der Eintrag, der in der Schreibzeile entsteht: derselbe Entwurf wie auf der Seite des ETB, nach
 * denselben Regeln geprüft und auf demselben Weg gesendet (`etb/Schnellerfassung.tsx`).
 */
export function useSchreibzeile({
  einsatz,
  ablehnungen,
  zeitRest,
  felder,
  isFokusFrei,
  onEingetragen,
}: {
  einsatz: EinsatzAnzeige;
  /** Was der Server nicht annahm. Es überdauert die Zeile. */
  ablehnungen: Ablehnungen;
  /** Das Getippte im Feld Zeit, vom Rahmen gehalten: Der Entwurf kennt nur, was sich lesen lässt. */
  zeitRest: RefObject<ZeitRoh | null>;
  /** Die Eingabefelder, für den Fokus. Ohne sie ist die Zeile zu. */
  felder: RefObject<Partial<Record<SchreibFeld, SchreibEingabe | null>>>;
  /** Steht der Fokus noch in der Zeile oder nirgends? Nur dann bewegt ihn eine Antwort des Servers. */
  isFokusFrei: () => boolean;
  /**
   * Der Eintrag ist angenommen oder vorgemerkt. `isWeiter`: In der Zeile steht inzwischen schon der
   * nächste; dann bleibt sie, wie sie ist.
   */
  onEingetragen: (isWeiter: boolean) => void;
}) {
  const benutzerId = useAuth().benutzer?.id ?? null;
  const entwuerfe = useEtbEntwuerfe(benutzerId, einsatz.id);
  const dateien = useEntwurfsDateien();
  const { erfassen } = useEtbErfassung(einsatz.id, benutzerId ?? undefined);
  const rufname = useStandardRufname();
  const isModulGesperrt = useSprungSperre(einsatz.id);
  const { konventionen } = useAnzeigeKonventionen();
  const melde = useQuittung();
  const dismissQuittung = useDismissQuittung();

  const entwurf = entwuerfe.entwuerfe.find((e) => e.id === entwuerfe.aktiverId);
  const id = entwurf?.id ?? null;
  const werte = entwurf ? zuWerte(entwurf) : LEER;
  const { inhalt, typ, metadaten, nurProtokollieren } = werte;
  const typen = nurErfassen(einsatz, 'etb') ? TYP_BEFEHLE_MITARBEIT : TYP_BEFEHLE;

  const deute = (text: string) =>
    deuteZeit(text, { zone: konventionen.zeitzone, jetzt: serverJetzt(), art: 'ereignis' });
  // Was sich lesen ließ, steht im Entwurf, und den kann das ETB inzwischen geändert haben.
  const [zeitRoh, setZeitRoh] = useState<ZeitRoh | null>(() =>
    zeitRest.current && !deute(zeitRest.current.text).ok ? zeitRest.current : null,
  );
  useEffect(() => {
    zeitRest.current = zeitRoh;
  }, [zeitRoh, zeitRest]);
  const [bearbeitet, setBearbeitet] = useState<FluechtigesFeld | null>(null);
  /** Was beim Betreten in „Von“ oder „An“ stand: Nur ein neuer Wert gilt als verwendet. */
  const vorher = useRef<string | undefined>(undefined);
  /** Von der eigenen Prüfung vor dem Senden. Was der Server ablehnt, steht in `ablehnungen`. */
  const [pruefung, setPruefung] = useState<Fehler | null>(null);
  const grund = ablehnungen.findGrund(id, werte);
  const fehler: Fehler | null = pruefung ?? (grund === null ? null : { feld: 'text', text: grund });
  /** Die wievielte Ablehnung in dieser Zeile, für den Fokus. */
  const [ablehnungNr, setAblehnungNr] = useState(0);
  /**
   * Die Entwürfe, die gerade hinausgehen. Die Zeile steht dann schon auf dem nächsten; der gesendete
   * bleibt im Gerätespeicher, bis der Server geantwortet hat. Hält auch zwischen zwei Drücken vor dem
   * nächsten Rendern.
   */
  const unterwegs = useRef(new Set<string>());
  const [zahlUnterwegs, setZahlUnterwegs] = useState(0);
  /** Einer nach dem anderen: Die Nummern folgen den Drücken. */
  const kette = useRef<Promise<unknown>>(Promise.resolve());
  const isUnterwegs = zahlUnterwegs > 0;
  /** Erst wenn es dauert, steht es da; sonst blitzte der Hinweis bei jedem Eintrag auf. */
  const [isLangsam, setIsLangsam] = useState(false);
  useEffect(() => {
    if (!isUnterwegs) return;
    const uhr = setTimeout(() => setIsLangsam(true), LANGSAM_MS);
    return () => {
      clearTimeout(uhr);
      setIsLangsam(false);
    };
  }, [isUnterwegs]);
  /** Was jetzt in der Zeile steht, für eine Antwort, die später kommt. */
  const jetzt = useRef<{ id: string | null; isLeer: boolean; isMontiert: boolean }>({
    id: null,
    isLeer: true,
    isMontiert: true,
  });

  const ungewoehnlich = useUngewoehnlich(
    metadaten.ereigniszeit,
    (zeit) =>
      zukunftGrund(zeit, serverJetzt()) ?? anderesJahrGrund(zeit, konventionen, serverJetzt()),
    (a, b) => a?.valueOf() === b?.valueOf(),
  );
  const wirksam = wirksameMetadaten(metadaten, rufname.standard, typ);
  const nachtrag = nachtragMinuten(metadaten.ereigniszeit, serverJetzt());

  const isEingang = isEingangMoeglich(typ, einsatz);
  // Ohne Freigabe oder Recht lehnte der Server den ganzen Eintrag ab.
  const eingangGesperrt = isModulGesperrt('meldungen')
    ? modulSperre(['Meldungen'])!
    : darfImEinsatzErfassen(einsatz, 'meldungen')
      ? undefined
      : KEINE_BERECHTIGUNG;
  const isImEingang =
    isEingang &&
    !eingangGesperrt &&
    auchInMeldungseingang(nurProtokollieren, wirksam, rufname.standard);

  // Hat der Entwurf seither eine Zeit, kam sie aus dem ETB: Unlesbares nähme sie sonst wieder weg.
  const isZeitOffen =
    zeitRoh !== null && zeitRoh.id === id && (!metadaten.ereigniszeit || deute(zeitRoh.text).ok);

  const focus = (name: SchreibFeld) => {
    const feld = felder.current[name];
    feld?.focus({ preventScroll: true });
    if (feld) showInBlatt(feld);
  };
  const showPruefung = useEffectEvent(({ feld }: Fehler) => focus(feld));
  // Ein Feld kann erst mit diesem Fehler dazukommen.
  useEffect(() => {
    if (pruefung) showPruefung(pruefung);
  }, [pruefung]);
  // Seit dem Druck ist Zeit vergangen: Der Fokus kann längst woanders arbeiten.
  const showAblehnung = useEffectEvent(() => {
    if (isFokusFrei()) focus('text');
  });
  // Nur wenn sie gerade eintrifft: Von einer anderen Seite zurück nimmt die Zeile den Fokus nicht.
  useEffect(() => {
    if (ablehnungNr > 0) showAblehnung();
  }, [ablehnungNr]);

  const change = (
    neu: Partial<Omit<EntwurfWerte, 'metadaten'>> & { metadaten?: MetadatenWerte },
  ) => {
    if (!id || unterwegs.current.has(id)) return;
    dismissQuittung?.();
    setPruefung(null);
    ablehnungen.forget(id);
    entwuerfe.entwurfAktualisieren(
      id,
      { ...werte, ...neu, metadaten: { ...metadaten, ...neu.metadaten } },
      // Auch geleert bleibt er, sonst hingen seine Dateien im ETB an keinem Entwurf mehr.
      { festhalten: (dateien.je[id]?.length ?? 0) > 0 },
    );
  };

  const changeText = (text: string) => {
    // Wer den Befehl mit Leerzeichen abschließt, wählt damit Art oder Zeit, wie im ETB.
    const befehl = parseTypBefehl(text, typen);
    if (befehl) return change({ typ: befehl.typ, inhalt: befehl.rest });
    const zeit = parseZeitBefehl(text, { zone: konventionen.zeitzone, jetzt: serverJetzt() });
    if (zeit?.ok && zeit.abgeschlossen && text.length === inhalt.length + 1) {
      setZeitRoh(null);
      return change({ inhalt: zeit.rest, metadaten: { ereigniszeit: zeit.zeitpunkt } });
    }
    change({ inhalt: text });
  };

  const changeZeit = (text: string) => {
    if (id && unterwegs.current.has(id)) return;
    setZeitRoh({ id, text });
    const deutung = deute(text);
    const isJetzt = /^\s*(j|jetzt)?\s*$/i.test(text);
    change({
      metadaten: {
        ereigniszeit: deutung.ok && !isJetzt ? (deutung.zeitpunkt ?? undefined) : undefined,
      },
    });
  };

  /** Am Spiegel kommt auch ein angenommener Eintrag ohne Nummer zurück: Er wartet dann nicht hier. */
  const isBeantragt = async (kennung: string) =>
    istSpiegel(einsatz) &&
    benutzerId !== null &&
    !(await queueLaden(benutzerId, einsatz.id, aktuelleSpeicherKennung())).some(
      (a) => a.eintrag.client_id === kennung,
    );

  /** Ein übernommenes Von oder An steht danach unter „Zuletzt verwendet“, wie aus dem ETB. */
  const learnSeite = () => {
    if (bearbeitet !== 'von' && bearbeitet !== 'an') return;
    if (metadaten[bearbeitet] === vorher.current) return;
    vorher.current = metadaten[bearbeitet];
    merkeZuletzt(KONTEXT_FUNKRUFNAME, vorher.current);
  };

  const halt = (feld: SchreibFeld, text: string) => setPruefung({ feld, text });

  /** Holt `ziel` in die Zeile. Ein leerer Entwurf, der dort stand, entfällt. */
  const show = (ziel: string) => {
    const { id: hier, isLeer } = jetzt.current;
    entwuerfe.aktivenSetzen(ziel);
    if (hier && hier !== ziel && isLeer) void entwuerfe.entwurfSchliessen(hier);
  };

  const submit = async () => {
    if (!id || unterwegs.current.has(id)) return;
    dismissQuittung?.();
    const zeitDeutung = isZeitOffen ? deute(zeitRoh.text) : null;
    const stop = checkEintrag({
      inhalt,
      typen,
      wirksam,
      zeitBefehl: parseZeitBefehl(inhalt, { zone: konventionen.zeitzone, jetzt: serverJetzt() }),
      zeitGrund: zeitDeutung && !zeitDeutung.ok ? zeitDeutung.grund : null,
    });
    switch (stop?.art) {
      case 'leer':
        // Gleich nach einem Eintrag gilt der Druck der Quittung, oder dem, der noch hinausgeht.
        return dismissQuittung || unterwegs.current.size > 0
          ? focus('text')
          : halt('text', 'Text fehlt');
      case 'zeit':
        setZeitRoh(null);
        return change({ inhalt: stop.rest, metadaten: { ereigniszeit: stop.zeitpunkt } });
      case 'befehl':
        if (stop.befehl.art === 'typ') return change({ typ: stop.befehl.typ, inhalt: '' });
        return halt(
          'text',
          `„${inhalt.trim()}“ ist kein Eintrag. ${
            stop.befehl.art === 'feld' &&
            (stop.befehl.feld === 'meldeweg' || stop.befehl.feld === 'veranlassung')
              ? 'Meldeweg und Veranlassung stehen unter „Dazu“.'
              : 'Zeit, Art, Von und An haben hier Felder.'
          }`,
        );
      case 'pflicht':
        return halt(stop.seiten[0], `${NAME[stop.seiten[0]]} fehlt`);
      case 'zuLang':
        return halt(
          !istZuLang(inhalt, ETB_INHALT_MAX) && istZuLang(metadaten.veranlassung, ETB_PARTEI_MAX)
            ? 'veranlassung'
            : 'text',
          stop.grund,
        );
      case 'zeitUnlesbar':
        return halt(
          stop.angabe ? 'text' : 'zeit',
          stop.grund === GRUND.unlesbar
            ? 'Zeit nicht lesbar. Beispiel: 1405'
            : `Zeit: ${stop.grund}`,
        );
    }
    if (!ungewoehnlich.vorAbsenden(wirksam.ereigniszeit)) return;

    // Die Zeit gilt ab dem Druck, auch wenn der Eintrag hinter einem anderen wartet.
    const neu = {
      ...baueEintrag({
        inhalt: inhalt.trim(),
        typ,
        metadaten: wirksam,
        jetztIso: serverJetzt().toISOString(),
      }),
      client_id: id,
      in_meldungseingang: isImEingang,
    };
    const gesendet = werte;
    // Strg+Enter sendet auch aus „Von“, ohne es zu verlassen.
    learnSeite();
    unterwegs.current.add(id);
    setZahlUnterwegs(unterwegs.current.size);
    setPruefung(null);
    ablehnungen.forget(id);
    setZeitRoh(null);
    ungewoehnlich.zuruecksetzen();
    // Gleich weiter: Wer zu einem abgelehnten zurückging, schreibt am alten weiter, sonst am leeren.
    const wartend = ablehnungen.wartend;
    if (wartend && wartend !== id && entwuerfe.entwuerfe.some((e) => e.id === wartend)) {
      entwuerfe.aktivenSetzen(wartend);
      ablehnungen.setWartend(null);
    } else entwuerfe.neuerEntwurf();

    const vorher = kette.current;
    const lauf = (async () => {
      await vorher;
      try {
        const eintrag = await erfassen(neu);
        melde({
          text: eintrag
            ? `Nr. ${eintrag.lfd_nr} eingetragen, ${zeitMitTagwort(eintrag.ereigniszeit, konventionen, serverJetzt())}`
            : (await isBeantragt(id))
              ? 'Beantragt, noch ohne Nummer'
              : 'Vorgemerkt, noch nicht gesendet',
        });
        void entwuerfe.entwurfSchliessen(id);
        dateien.verwerfen(id);
        onEingetragen(!jetzt.current.isLeer);
      } catch (e) {
        // Die Kennung steht schon für einen anderen Eintrag; mit ihr käme dieser nie durch.
        const neueId =
          e instanceof ApiError && e.status === 409
            ? await entwuerfe.entwurfNeuAusweisen(id)
            : null;
        const ablehnung = `Nicht eingetragen: ${fehlerText(e, 'Senden fehlgeschlagen')}`;
        const abgelehnt = neueId ?? id;
        if (neueId) dateien.umhaengen(id, neueId);
        ablehnungen.remember(abgelehnt, gesendet, ablehnung);
        // Steht noch nichts Neues da, kommt er zurück; sonst wartet er, bis jemand ihn zeigt.
        if (jetzt.current.isMontiert && jetzt.current.isLeer) {
          show(abgelehnt);
          setAblehnungNr((nr) => nr + 1);
        }
        if (!felder.current.text) melde({ text: ablehnung, isKurz: true });
      } finally {
        unterwegs.current.delete(id);
        setZahlUnterwegs(unterwegs.current.size);
      }
    })();
    kette.current = lauf;
    await lauf;
  };

  const zeit = metadaten.ereigniszeit
    ? zeitKurz(metadaten.ereigniszeit, konventionen, serverJetzt())
    : 'jetzt';
  const zahlDateien = (id && dateien.je[id]?.length) || 0;
  const isLeer = istLeer(werte) && zahlDateien === 0;
  useLayoutEffect(() => {
    jetzt.current = { id, isLeer, isMontiert: true };
  });
  useEffect(
    () => () => {
      jetzt.current.isMontiert = false;
    },
    [],
  );

  // Abgelehnt, während hier schon der nächste stand: Er wartet neben der Zeile.
  const verdeckt = entwuerfe.entwuerfe
    .filter((e) => e.id !== id)
    .map((e) => ({ id: e.id, grund: ablehnungen.findGrund(e.id, zuWerte(e)) }))
    .find((a): a is { id: string; grund: string } => a.grund !== null);
  const wartend =
    ablehnungen.wartend !== null &&
    ablehnungen.wartend !== id &&
    entwuerfe.entwuerfe.some((e) => e.id === ablehnungen.wartend)
      ? ablehnungen.wartend
      : null;
  const verweise: Verweis[] = [];
  if (verdeckt)
    verweise.push({
      text: verdeckt.grund.replace(/^Nicht eingetragen/, 'Vorheriger Eintrag nicht eingetragen'),
      isFehler: true,
      onZeigen: () => {
        // Was hier begonnen ist, wartet; ein leerer Entwurf entfällt.
        if (id && !isLeer) ablehnungen.setWartend(id);
        show(verdeckt.id);
      },
    });
  if (wartend)
    verweise.push({
      text: 'Begonnener Eintrag wartet',
      isFehler: false,
      onZeigen: () => {
        ablehnungen.setWartend(null);
        show(wartend);
      },
    });

  const stand: SchreibStand =
    grund || verdeckt
      ? 'abgelehnt'
      : inhalt.trim()
        ? 'text'
        : isLeer && !verdeckt
          ? 'leer'
          : 'begonnen';

  return {
    isGeladen: entwurf !== undefined,
    stand,
    typ,
    typen,
    inhalt,
    metadaten,
    zeitText: isZeitOffen ? zeitRoh.text : zeit,
    seiten: findSeiten({
      typ,
      metadaten,
      standard: rufname.standard,
      isEntschieden: rufname.entschieden ?? rufname.geladen,
      bearbeitet,
    }),
    bearbeitet,
    dazu: {
      meldeweg: metadaten.meldeweg,
      veranlassung: metadaten.veranlassung ?? '',
      eingang: {
        isMoeglich: isEingang,
        /** Genau das geht hinaus. */
        isAn: isImEingang,
        isVorgabe: nurProtokollieren === undefined,
        /** Warum er aus ist und sich nicht einschalten lässt. */
        gesperrt: eingangGesperrt,
      },
      gesetzt: getGesetztes({ metadaten, nurProtokollieren, isEingangMoeglich: isEingang }),
    },
    fehler,
    verweise,
    hinweise: [
      isUnterwegs && isLangsam && 'Wird gespeichert',
      nachtrag !== null && `Nachtrag, ${relativ(nachtrag, 'vor')}`,
      ungewoehnlich.grund && `Zeit ${ungewoehnlich.grund}`,
      describeDateien(zahlDateien),
    ].filter((h): h is string => Boolean(h)),
    tastenText: ungewoehnlich.bereit
      ? 'Trotzdem eintragen'
      : zahlDateien > 0
        ? `Ohne ${zahlDateien === 1 ? 'Datei' : 'Dateien'} eintragen`
        : nachtrag !== null
          ? `Eintragen als ${zeitMitTagwort(metadaten.ereigniszeit, konventionen, serverJetzt())}`
          : 'Eintragen',
    changeText,
    changeZeit,
    changeTyp: (neu: EtbTyp) => change({ typ: neu }),
    changeSeite: (seite: Seite, wert: string) => change({ metadaten: { [seite]: wert } }),
    changeMeldeweg: (weg: MeldeWeg | undefined) => change({ metadaten: { meldeweg: weg } }),
    changeVeranlassung: (veranlassung: string) =>
      change({ metadaten: { veranlassung: veranlassung || undefined } }),
    /** Eine Wahl von Hand; bis zum Senden gilt sie statt der Vorgabe, auch wenn die Art wechselt. */
    changeEingang: (isAn: boolean) => change({ nurProtokollieren: !isAn }),
    leaveZeit: () => {
      // Was sich nicht lesen lässt, bleibt stehen.
      if (isZeitOffen && deute(zeitRoh.text).ok) setZeitRoh(null);
    },
    enter: (feld: SchreibFeld | 'art') => {
      // Im Text steht der Fokus nach dem Eintragen von selbst; dort schiebt erst das Schreiben sie weg.
      if (feld !== 'text') dismissQuittung?.();
      // Schließt das Blatt unter dem Fokus, meldet das Feld kein Verlassen: Das nächste holt es nach.
      if (feld === 'zeit' || feld === 'art' || feld === 'text') return setBearbeitet(null);
      setBearbeitet(feld);
      vorher.current = metadaten[feld];
    },
    leave: () => {
      learnSeite();
      setBearbeitet(null);
    },
    focus,
    submit,
  };
}
