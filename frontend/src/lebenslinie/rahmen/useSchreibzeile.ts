import { useQuery } from '@tanstack/react-query';
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { ApiError, AusgangUnbekannt, fehlerText, NetzFehler } from '../../api/client';
import { ETB_ANHAENGE_MAX, ETB_INHALT_MAX, ETB_PARTEI_MAX } from '../../api/eingabegrenzen';
import { listeBausteine } from '../../api/etbBaustein';
import { FRAME_QUERY } from '../../api/frameQuery';
import { globalKeys } from '../../api/queryKeys';
import type {
  EinsatzAnzeige,
  EtbBaustein,
  EtbEintragAnzeige,
  EtbTyp,
  MeldeWeg,
} from '../../api/types';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { relativ } from '../../anzeige/dauer';
import { anderesJahrGrund } from '../../anzeige/anderesJahrGrund';
import { zeitKurz, zeitMitTagwort } from '../../anzeige/zeitDarstellung';
import { deuteZeit, GRUND } from '../../anzeige/zeitParser';
import { zukunftGrund } from '../../anzeige/zukunftGrund';
import { useAuth } from '../../auth/AuthContext';
import { aktuelleSpeicherKennung } from '../../auth/identitaet';
import { modulSperre, spiegelGrund } from '../../components/nurAnsicht';
import { useUngewoehnlich } from '../../components/ungewoehnlich';
import { useBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';
import { istZuLang } from '../../components/zeichenGrenze';
import { KEINE_BERECHTIGUNG } from '../../einsatz/modulRegistry';
import { darfImEinsatzErfassen, istSpiegel, nurErfassen } from '../../einsatz/schreibrecht';
import { useSprungSperre } from '../../einsatz/useSprungSperre';
import {
  addAnhaenge,
  AnhangFehler,
  releaseAnhaenge,
  uploadAnhaenge,
  type AnhangFortschritt,
} from '../../etb/anhaenge';
import { darfBerichtigen } from '../../etb/berichtigen';
import { describeNichtAngehaengt, isDateiwahlOffen, openDateiwahl } from '../../etb/dateiwahl';
import {
  describeDateiHalt,
  entwurfLabel,
  isBegonnen,
  isUnveraendert,
  zuWerte,
  type EntwurfWerte,
  type EtbEntwurf,
} from '../../etb/entwuerfe/entwurfModell';
import {
  beginUnterwegs,
  isUnterwegs as isEntwurfUnterwegs,
  retractUnterwegs,
  sendeRiegel,
  useUnterwegs,
} from '../../etb/entwuerfe/unterwegs';
import {
  dropDateien,
  replaceDateien,
  toZustand,
  useEntwurfsDateien,
  type DateiStand,
} from '../../etb/entwuerfe/useEntwurfsDateien';
import { useEtbEntwuerfe } from '../../etb/entwuerfe/useEtbEntwuerfe';
import { checkEintrag, isEingangMoeglich } from '../../etb/eintragPruefung';
import { describeSchonImEtb, isKennungKonflikt } from '../../etb/kennungKonflikt';
import {
  baueEintrag,
  nachtragMinuten,
  parseTypBefehl,
  parseZeitBefehl,
  TYP_BEFEHLE,
  TYP_BEFEHLE_MITARBEIT,
  einheitAusSchluessel,
  type MetadatenWerte,
  type MetaFeld,
  type SlashEintrag,
} from '../../etb/schnellerfassungModell';
import { auchInMeldungseingang, wirksameMetadaten } from '../../etb/standardRufname';
import { useStandardRufname } from '../../etb/useStandardRufname';
import { queueLaden } from '../../offline/queue';
import { useEtbErfassung } from '../../offline/useEtbErfassung';
import { serverJetzt } from '../../offline/serveruhr';
import { useOnline } from '../../offline/useOnline';
import { KONTEXT_FUNKRUFNAME, merkeZuletzt } from '../../stammdaten/zuletztVerwendet';
import { scheiterText, useDismissQuittung, useQuittung } from '../bausteine';
import { useEintragen, type EintragenVorgabe } from './eintragenKontext';
import { fillBaustein, findLuecken, getLueckenNamen, insertText, type Luecke } from './luecken';
import type { Ablehnungen } from './useAblehnungen';
import { showInBlatt } from './showInBlatt';
import { useEigeneStelle } from './useEigeneStelle';
import type { Ausloeser } from './useSchreibMenue';
import { findSeiten, getGesetztes, type Seite } from './schreibzeileKern';

/** Felder, die verschwinden, sobald nichts mehr darin steht, aber nie unter dem Fokus. */
type FluechtigesFeld = Seite | 'meldeweg' | 'veranlassung' | 'dateien' | 'stelle';

export type SchreibFeld = 'zeit' | FluechtigesFeld | 'text';

export type SchreibEingabe =
  HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLButtonElement;

/**
 * Was in der Schreibzeile steht: nichts, nichts und ein Entwurf liegt beiseite, ein Entwurf ohne neuen
 * Text, Text zum Eintragen, oder Text, den der Server abgelehnt hat und an dem seither niemand etwas
 * geändert hat.
 */
export type SchreibStand = 'leer' | 'beiseite' | 'begonnen' | 'text' | 'abgelehnt';

/** Steht Text zum Eintragen da? Dann ist nur ihr „Eintragen“ blau. */
export const hasText = (stand: SchreibStand): boolean => stand === 'text' || stand === 'abgelehnt';

/** Das Getippte im Feld Zeit, bis es verlassen wird, je Entwurf. Was sich nicht lesen lässt, bleibt. */
export type ZeitRoh = Readonly<Record<string, string>>;

/** Eine Stelle in einem Textfeld. */
interface Bereich {
  start: number;
  end: number;
}

interface Fehler {
  feld: SchreibFeld;
  text: string;
  /** Was dort gleich ausgewählt wird. */
  bereich?: Bereich;
}

/** Ein Hinweis mit seinem Ausweg: der abgelehnte Eintrag oder die offene Lücke. */
export interface Verweis {
  text: string;
  isFehler: boolean;
  onZeigen: () => void;
}

const NAME: Record<Seite, string> = { von: 'Von', an: 'An' };

const LEER: EntwurfWerte = { inhalt: '', typ: 'meldung', metadaten: {} };

/** Ab hier gilt eine Antwort als langsam, und „Wird gespeichert“ steht da. */
const LANGSAM_MS = 300;

/** Warum eine Berichtigung so nicht hinausgeht. */
export const OHNE_AENDERUNG = 'Noch nichts geändert';

/** Was eine Sperre sagt, die nur ohne Netz gilt. */
const BRAUCHT_NETZ = 'Braucht Netz';

const TROTZDEM = 'Trotzdem eintragen';
const SCHON_IM_ETB = describeSchonImEtb('Nicht eingetragen', TROTZDEM);

/** „/zeit“ und die übrigen Feldbefehle führen in dieses Feld. */
const toFeld = (feld: MetaFeld): SchreibFeld => (feld === 'ereigniszeit' ? 'zeit' : feld);

/** Der Grund einer Ablehnung. Scheitert eine Datei, ist der Eintrag gar nicht erst entstanden. */
function describeAblehnung(e: unknown): string {
  if (!(e instanceof AnhangFehler)) return fehlerText(e, 'Senden fehlgeschlagen');
  const { name } = e.datei;
  if (e.cause instanceof AusgangUnbekannt)
    return `${name} blieb ohne Antwort. „Eintragen“ lädt die Datei noch einmal hoch`;
  if (e.cause instanceof NetzFehler) return `${name} nicht hochgeladen, keine Verbindung`;
  return `${name} nicht hochgeladen: ${fehlerText(e.cause, 'unbekannter Fehler')}`;
}

const describeFortschritt = ({ n, von, stand }: AnhangFortschritt): string => {
  const datei = von === 1 ? 'Datei' : `Datei ${n} von ${von}`;
  if (stand.phase === 'pruefen') return `${datei} wird geprüft`;
  return `${datei} wird hochgeladen${stand.anteil === null ? '' : `, ${Math.floor(stand.anteil * 100)} %`}`;
};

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
  zeitRest: RefObject<ZeitRoh>;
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
  const unterwegs = useUnterwegs();
  const entwuerfe = useEtbEntwuerfe(benutzerId, einsatz.id, { mitBerichtigungen: true });
  const dateien = useEntwurfsDateien();
  const { erfassen } = useEtbErfassung(einsatz.id, benutzerId ?? undefined);
  const rufname = useStandardRufname();
  const isModulGesperrt = useSprungSperre(einsatz.id, FRAME_QUERY);
  const { konventionen } = useAnzeigeKonventionen();
  const melde = useQuittung();
  const dismissQuittung = useDismissQuittung();
  const eintragen = useEintragen();

  const entwurf = entwuerfe.entwuerfe.find((e) => e.id === entwuerfe.aktiverId);
  const id = entwurf?.id ?? null;
  const werte = entwurf ? zuWerte(entwurf) : LEER;
  const { inhalt, typ, metadaten, nurProtokollieren } = werte;
  const berichtigt = entwurf?.berichtigt ?? null;
  // Eine Berichtigung bleibt eine, auch wenn ihr Text mit „/lage“ beginnt.
  const typen = berichtigt ? [] : nurErfassen(einsatz, 'etb') ? TYP_BEFEHLE_MITARBEIT : TYP_BEFEHLE;

  const deute = (text: string) =>
    deuteZeit(text, { zone: konventionen.zeitzone, jetzt: serverJetzt(), art: 'ereignis' });
  // Was sich lesen ließ, steht im Entwurf, und den kann das ETB inzwischen geändert haben.
  const [zeitenRoh, setZeitenRoh] = useState<ZeitRoh>(() =>
    Object.fromEntries(Object.entries(zeitRest.current).filter(([, text]) => !deute(text).ok)),
  );
  useEffect(() => {
    zeitRest.current = zeitenRoh;
  }, [zeitenRoh, zeitRest]);
  const zeitRoh = id === null ? undefined : zeitenRoh[id];
  const setZeitRoh = (text: string | null) => {
    if (id === null) return;
    setZeitenRoh((alle) =>
      Object.fromEntries([
        ...Object.entries(alle).filter(([andere]) => andere !== id),
        ...(text === null ? [] : [[id, text]]),
      ]),
    );
  };
  const [bearbeitet, setBearbeitet] = useState<FluechtigesFeld | null>(null);
  /** Was beim Betreten in „Von“ oder „An“ stand: Nur ein neuer Wert gilt als verwendet. */
  const vorher = useRef<string | undefined>(undefined);
  /** Von der eigenen Prüfung vor dem Senden. Was der Server ablehnt, steht in `ablehnungen`. */
  const [pruefung, setPruefung] = useState<Fehler | null>(null);
  const findGrund = (e: EtbEntwurf) =>
    ablehnungen.findGrund(e.id, zuWerte(e)) ?? (e.schon_im_etb ? SCHON_IM_ETB : null);
  const grund = entwurf ? findGrund(entwurf) : null;
  const isSchonImEtb = entwurf?.schon_im_etb ?? false;
  /** Wer noch einmal drückt, weil die Antwort auf sich warten ließ, legt keinen zweiten Eintrag an. */
  const schonRiegel = useBestaetigungsRiegel();
  const lockSchon = useEffectEvent(() => {
    if (isSchonImEtb) schonRiegel.angefragt();
  });
  useLayoutEffect(() => lockSchon(), [id, isSchonImEtb]);
  /** Die wievielte Ablehnung in dieser Zeile, für den Fokus. */
  const [ablehnungNr, setAblehnungNr] = useState(0);
  /**
   * Wie viele Entwürfe gerade hinausgehen. Die Zeile steht dann schon auf dem nächsten; der gesendete
   * bleibt im Gerätespeicher, bis der Server geantwortet hat.
   */
  const [zahlUnterwegs, setZahlUnterwegs] = useState(0);
  /** Einer nach dem anderen: Die Nummern folgen den Drücken. */
  const kette = useRef<Promise<unknown>>(Promise.resolve());
  const isUnterwegs = zahlUnterwegs > 0;
  const [fortschritt, setFortschritt] = useState<AnhangFortschritt | null>(null);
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
  const jetzt = useRef({
    id: null as string | null,
    isLeer: true,
    /** Geht nichts verloren, wenn er entfällt? Auch eine Berichtigung, an der nichts geändert ist. */
    isEntbehrlich: true,
    isMontiert: true,
  });

  const ungewoehnlich = useUngewoehnlich(
    metadaten.ereigniszeit,
    (zeit) =>
      zukunftGrund(zeit, serverJetzt()) ?? anderesJahrGrund(zeit, konventionen, serverJetzt()),
    (a, b) => a?.valueOf() === b?.valueOf(),
  );
  const { dateien: anhaenge, fehlen }: DateiStand = entwurf
    ? dateien.getStand(entwurf)
    : { dateien: [], fehlen: [] };
  const zahlDateien = anhaenge.length + fehlen.length;
  const isOnline = useOnline();
  /** Was sich von der letzten Wahl nicht nehmen ließ, für diesen Entwurf. */
  const [dateiGrund, setDateiGrund] = useState<{ id: string; text: string } | null>(null);
  const dateiSperre = istSpiegel(einsatz)
    ? spiegelGrund(einsatz.spiegel!)
    : isOnline
      ? null
      : BRAUCHT_NETZ;
  /** Nie still ohne sie: Hinaus geht der Eintrag nur mit seinen Dateien, oder jemand nimmt sie weg. */
  const dateiHalt =
    fehlen.length > 0
      ? describeDateiHalt('Nicht eingetragen', fehlen)
      : anhaenge.length > 0 && dateiSperre !== null
        ? `${istSpiegel(einsatz) ? 'Am Spiegel' : 'Ohne Netz'} geht der Eintrag nicht mit ${
            anhaenge.length === 1 ? 'seiner Datei' : 'seinen Dateien'
          } hinaus`
        : null;
  // Gilt der Halt nicht mehr, stimmt auch der Satz nicht mehr.
  const isPruefungAlt = pruefung?.feld === 'dateien' && dateiHalt === null;
  const fehler: Fehler | null =
    pruefung && !isPruefungAlt ? pruefung : grund === null ? null : { feld: 'text', text: grund };
  const isDateienVoll = anhaenge.length >= ETB_ANHAENGE_MAX;

  const stelle = useEigeneStelle({
    einsatz,
    rufname,
    // Vor der Antwort sähe das Feld leer aus, und „Übernehmen“ überschriebe, was gilt.
    gesperrt: !isOnline
      ? BRAUCHT_NETZ
      : (rufname.entschieden ?? rufname.geladen)
        ? null
        : 'Wird geladen',
    onEingabe: () => {
      dismissQuittung?.();
      setPruefung(null);
    },
  });

  /** Seit hier jemand im Feld stand, lohnt es, Vorschläge und Bausteine zu holen. */
  const [isBenutzt, setIsBenutzt] = useState(false);
  const bausteinAbfrage = useQuery({
    queryKey: globalKeys.etbBausteine(),
    queryFn: listeBausteine,
    // Mit einer Klammer im Text könnte eine Lücke offen sein.
    enabled: isBenutzt || inhalt.includes('['),
  });
  const bausteine = bausteinAbfrage.data;
  const lueckenNamen = getLueckenNamen(bausteine ?? [], einsatz, konventionen);
  const luecken: (Luecke & { feld: 'text' | 'veranlassung' })[] = [
    ...findLuecken(inhalt, lueckenNamen).map((l) => ({ ...l, feld: 'text' as const })),
    ...findLuecken(metadaten.veranlassung ?? '', lueckenNamen).map((l) => ({
      ...l,
      feld: 'veranlassung' as const,
    })),
  ];
  /** Die Lücken, nach denen schon gefragt ist. Ändert sich eine, fragt die Taste wieder. */
  const [lueckenGefragt, setLueckenGefragt] = useState<string | null>(null);
  const lueckenRiegel = useBestaetigungsRiegel();
  const lueckenStand = `${id} ${JSON.stringify(luecken)}`;
  const isLueckeBereit = luecken.length > 0 && lueckenGefragt === lueckenStand;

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
  const isZeitOffen = zeitRoh !== undefined && (!metadaten.ereigniszeit || deute(zeitRoh).ok);

  const focus = (name: SchreibFeld, bereich?: Bereich) => {
    const feld = felder.current[name];
    feld?.focus({ preventScroll: true });
    if (feld) showInBlatt(feld);
    if (bereich && (feld instanceof HTMLTextAreaElement || feld instanceof HTMLInputElement))
      feld.setSelectionRange(bereich.start, bereich.end);
  };
  /** Wohin es nach der nächsten Änderung geht: Feld und Text stehen erst nach ihr da. */
  const [sprung, setSprung] = useState<{ feld: SchreibFeld; bereich?: Bereich } | null>(null);
  const jump = useEffectEvent((ziel: { feld: SchreibFeld; bereich?: Bereich }) =>
    focus(ziel.feld, ziel.bereich),
  );
  useLayoutEffect(() => {
    if (sprung) jump(sprung);
  }, [sprung]);
  const jumpTo = (feld: SchreibFeld, bereich?: Bereich) => {
    // Ein leeres Feld steht erst da, wenn es bearbeitet wird.
    if (feld !== 'zeit' && feld !== 'text') setBearbeitet(feld);
    setSprung({ feld, bereich });
  };
  const showPruefung = useEffectEvent(({ feld, bereich }: Fehler) => focus(feld, bereich));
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
    if (!id || isEntwurfUnterwegs(id)) return;
    sendeRiegel.freigeben();
    dismissQuittung?.();
    setPruefung(null);
    ablehnungen.forget(id);
    entwuerfe.entwurfAktualisieren(id, {
      ...werte,
      ...neu,
      metadaten: { ...metadaten, ...neu.metadaten },
    });
  };

  /** Ändert die Dateien und merkt es dem Entwurf an, gleich welcher hier steht. */
  const changeDateien = (e: EtbEntwurf, aendern: (bisher: DateiStand) => DateiStand) =>
    entwuerfe.setDateien(e.id, toZustand(dateien.change(e, aendern)));
  const setDateien = (aendern: (bisher: DateiStand) => DateiStand) => {
    if (!entwurf || isEntwurfUnterwegs(entwurf.id)) return;
    dismissQuittung?.();
    setPruefung(null);
    ablehnungen.forget(entwurf.id);
    setDateiGrund(null);
    changeDateien(entwurf, aendern);
  };
  /**
   * Was die Dateiwahl brachte, gehört dem Entwurf, der beim Druck offen war. Inzwischen kann hier ein
   * anderer stehen, oder die Zeile ist zu.
   */
  const addDateien = (e: EtbEntwurf, gewaehlt: File[]) => {
    const isWeg = isEntwurfUnterwegs(e.id);
    if (isWeg || istSpiegel(einsatz))
      return melde({
        text: describeNichtAngehaengt(gewaehlt, isWeg ? undefined : 'Nicht am Spiegel'),
      });
    dismissQuittung?.();
    setPruefung(null);
    ablehnungen.forget(e.id);
    changeDateien(e, (bisher) => {
      const { dateien: neu, gruende } = addAnhaenge(bisher.dateien, gewaehlt);
      setDateiGrund(gruende.length > 0 ? { id: e.id, text: gruende.join(', ') } : null);
      return replaceDateien(bisher, neu);
    });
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
    if (id && isEntwurfUnterwegs(id)) return;
    setZeitRoh(text);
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

  const halt = (feld: SchreibFeld, text: string, bereich?: Bereich) =>
    setPruefung({ feld, text, bereich });

  /** Wählt die nächste Lücke im Text nach `ab`; ohne eine bleibt alles, wie es ist. */
  const showLuecke = (ab: number): boolean => {
    const naechste = luecken.find((l) => l.feld === 'text' && l.start >= ab);
    if (naechste) focus('text', naechste);
    return naechste !== undefined;
  };

  /** Setzt einen Textbaustein ein, statt `bereich` oder am Ende. Was schon dasteht, bleibt. */
  const insertBaustein = (baustein: EtbBaustein, bereich?: Bereich) => {
    const felder = fillBaustein(baustein, einsatz, konventionen);
    const neu = insertText(
      inhalt,
      bereich ?? { start: inhalt.length, end: inhalt.length },
      felder.inhalt,
    );
    change({
      inhalt: neu.text,
      typ: typen.includes(felder.typ) ? felder.typ : typ,
      metadaten: {
        meldeweg: metadaten.meldeweg ?? felder.meldeweg,
        veranlassung: metadaten.veranlassung || felder.veranlassung,
      },
    });
    const ende = neu.start + felder.inhalt.length;
    jumpTo(
      'text',
      findLuecken(neu.text, lueckenNamen).find((l) => l.start >= neu.start && l.end <= ende) ?? {
        start: ende,
        end: ende,
      },
    );
  };

  /** Eine Wahl aus dem Menü von „/“ oder „@“; der getippte Befehl verlässt den Text. */
  const choose = (punkt: SlashEintrag, { start, end }: Ausloeser) => {
    if (punkt.art === 'baustein') {
      const baustein = bausteine?.find((b) => String(b.id) === punkt.key);
      if (baustein) insertBaustein(baustein, { start, end });
      return;
    }
    const ohne = inhalt.slice(0, start) + inhalt.slice(end);
    const caret = { start, end: start };
    if (punkt.art === 'typ') change({ inhalt: ohne, typ: punkt.key as EtbTyp });
    else if (punkt.art === 'einheit') {
      const { feld, wert } = einheitAusSchluessel(punkt.key);
      change({ inhalt: ohne, metadaten: { [feld]: wert } });
    } else {
      change({ inhalt: ohne });
      return jumpTo(toFeld(punkt.key as MetaFeld));
    }
    jumpTo('text', caret);
  };

  const isLeer = !entwurf || (!isBegonnen(entwurf) && zahlDateien === 0);
  /** An der Berichtigung ist noch nichts anders als am Eintrag. */
  const isOhneAenderung = !!entwurf && isUnveraendert(entwurf) && zahlDateien === 0 && !isZeitOffen;

  /** Alle übrigen, der zuletzt weggelegte zuerst. Was hinausgeht, gehört nicht mehr dazu. */
  const andere = entwuerfe.entwuerfe
    .filter((e) => e.id !== id && !unterwegs.has(e.id))
    .filter((e) => {
      const stand = dateien.getStand(e);
      return isBegonnen(e) || stand.dateien.length > 0 || stand.fehlen.length > 0;
    })
    .map((e) => ({
      entwurf: e,
      seit: e.beiseite?.seit ?? e.geaendert_at,
      grund: findGrund(e),
    }))
    .sort((a, b) => b.seit.localeCompare(a.seit));

  /**
   * Entfernt einen Entwurf, so wie er hier steht. Er gilt gleich als weg (`unterwegs.ts`), nicht erst, wenn
   * der Gerätespeicher es sagt; hat ein anderes Fenster ihn weitergeschrieben, kommt dessen Fassung wieder.
   */
  const close = (weg: string, isGesendet = false) =>
    void entwuerfe.entwurfSchliessen(weg, { isGesendet });
  /** Verlässt den Entwurf, der hier steht: Er liegt beiseite, oder er entfällt, wenn nichts verloren geht. */
  const layAside = (wartet: boolean) => {
    const { id: hier, isEntbehrlich } = jetzt.current;
    if (!hier) return;
    if (isEntbehrlich) close(hier);
    else entwuerfe.setBeiseite(hier, { seit: serverJetzt().toISOString(), wartet });
  };
  /** Holt `ziel` in die Zeile. Was hier begonnen ist, wartet und kommt danach von selbst zurück. */
  const show = (ziel: string) => {
    if (jetzt.current.id === ziel) return;
    entwuerfe.setBeiseite(ziel, null);
    entwuerfe.aktivenSetzen(ziel);
    layAside(true);
  };
  /** Weiter mit dem Eintrag, den der hier unterbrach, sonst mit einem leeren. */
  const goWeiter = () => {
    const wartend = andere.find((a) => a.entwurf.beiseite?.wartet);
    if (!wartend) return entwuerfe.neuerEntwurf();
    entwuerfe.setBeiseite(wartend.entwurf.id, null);
    entwuerfe.aktivenSetzen(wartend.entwurf.id);
  };
  const jumpAnsEnde = (text: string) => jumpTo('text', { start: text.length, end: text.length });
  /** Alles, was nur für diesen Druck galt. */
  const reset = () => {
    dismissQuittung?.();
    setPruefung(null);
    ungewoehnlich.zuruecksetzen();
  };

  const fetchEntwurf = (e: EtbEntwurf) => {
    reset();
    show(e.id);
    jumpAnsEnde(e.inhalt);
  };

  /** Verwirft einen Entwurf samt Dateien. Der Aufrufer hat gefragt. */
  const discard = (ziel: string) => {
    if (isEntwurfUnterwegs(ziel)) return;
    reset();
    if (ziel === id) goWeiter();
    ablehnungen.forget(ziel);
    dateien.verwerfen(ziel);
    close(ziel);
    jumpTo('text');
  };

  /** Ein leerer Eintrag; der begonnene liegt beiseite, bis ihn jemand holt. */
  const startNeu = () => {
    reset();
    entwuerfe.neuerEntwurf();
    layAside(false);
    jumpTo('text');
  };

  const correct = (eintrag: EtbEintragAnzeige) => {
    if (berichtigt?.id === eintrag.id) return jumpAnsEnde(inhalt);
    const begonnen = andere.find((a) => a.entwurf.berichtigt?.id === eintrag.id)?.entwurf;
    if (begonnen) return fetchEntwurf(begonnen);
    reset();
    entwuerfe.addBerichtigung(eintrag);
    layAside(true);
    jumpAnsEnde(eintrag.inhalt);
  };

  /** Von einer Seite aus geöffnet. Wer einen Eintrag schreiben will, schreibt ihn nie in eine Berichtigung. */
  const open = ({ berichtigt: eintrag }: EintragenVorgabe) => {
    if (eintrag) return correct(eintrag);
    if (!berichtigt) return jumpAnsEnde(inhalt);
    reset();
    goWeiter();
    layAside(false);
    jumpTo('text');
  };

  const submit = async () => {
    if (!entwurf || !id || isEntwurfUnterwegs(id) || sendeRiegel.gesperrt()) return;
    dismissQuittung?.();
    if (isOhneAenderung) return halt('text', OHNE_AENDERUNG);
    const zeitDeutung = isZeitOffen ? deute(zeitRoh) : null;
    const stop = checkEintrag({
      inhalt,
      typen,
      wirksam,
      zeitBefehl: parseZeitBefehl(inhalt, { zone: konventionen.zeitzone, jetzt: serverJetzt() }),
      zeitGrund: zeitDeutung && !zeitDeutung.ok ? zeitDeutung.grund : null,
    });
    // Vor „Von fehlt“: Mit ihr wäre die Seite vielleicht gefüllt.
    if (stelle.isGeaendert && (stop === null || stop.art === 'pflicht'))
      return halt('stelle', 'Eigene Stelle noch nicht übernommen');
    switch (stop?.art) {
      case 'leer':
        // Gleich nach einem Eintrag gilt der Druck der Quittung, oder dem, der noch hinausgeht.
        return dismissQuittung || isUnterwegs ? focus('text') : halt('text', 'Text fehlt');
      case 'zeit':
        setZeitRoh(null);
        return change({ inhalt: stop.rest, metadaten: { ereigniszeit: stop.zeitpunkt } });
      case 'befehl':
        if (stop.befehl.art === 'typ') return change({ typ: stop.befehl.typ, inhalt: '' });
        if (stop.befehl.art === 'feld') {
          change({ inhalt: '' });
          return jumpTo(toFeld(stop.befehl.feld));
        }
        return halt('text', `„${inhalt.trim()}“ ist kein Eintrag. Mit „/“ stehen alle da.`);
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
    if (luecken.length > 0 && !(isLueckeBereit && !lueckenRiegel.gesperrt())) {
      if (isLueckeBereit) return;
      setLueckenGefragt(lueckenStand);
      lueckenRiegel.angefragt();
      return halt(luecken[0].feld, `Lücke „${luecken[0].name}“ ist noch offen`, luecken[0]);
    }
    if (!ungewoehnlich.vorAbsenden(wirksam.ereigniszeit)) return;
    if (dateiHalt !== null) return halt('dateien', dateiHalt);
    if (isSchonImEtb && schonRiegel.gesperrt()) return;

    // Die Zeit gilt ab dem Druck, auch wenn der Eintrag hinter einem anderen wartet.
    const neu = {
      ...baueEintrag({
        inhalt: inhalt.trim(),
        typ,
        metadaten: wirksam,
        berichtigungZuId: berichtigt?.id,
        jetztIso: serverJetzt().toISOString(),
      }),
      client_id: id,
      in_meldungseingang: isImEingang,
    };
    const gesendet = werte;
    // Strg+Enter sendet auch aus „Von“, ohne es zu verlassen.
    learnSeite();
    beginUnterwegs(id);
    sendeRiegel.angefragt();
    setZahlUnterwegs((zahl) => zahl + 1);
    setPruefung(null);
    ablehnungen.forget(id);
    setZeitRoh(null);
    ungewoehnlich.zuruecksetzen();
    goWeiter();

    const vorher = kette.current;
    const lauf = (async () => {
      await vorher;
      try {
        // Erst die Dateien, dann der Eintrag: Kommt eine nicht hoch, gibt es ihn noch nicht.
        // Jede Nummer steht am Entwurf, bevor er hinausgeht: Neu geladen, erkennt der Server ihn daran.
        const anhang_ids = await uploadAnhaenge(einsatz.id, anhaenge, setFortschritt, () =>
          changeDateien(entwurf, (bisher) => bisher),
        );
        setFortschritt(null);
        const eintrag = await erfassen(anhang_ids.length > 0 ? { ...neu, anhang_ids } : neu);
        melde({
          text: !eintrag
            ? (await isBeantragt(id))
              ? 'Beantragt, noch ohne Nummer'
              : 'Vorgemerkt, noch nicht gesendet'
            : berichtigt
              ? `Nr. ${eintrag.lfd_nr} berichtigt Nr. ${berichtigt.laufende_nummer}`
              : `Nr. ${eintrag.lfd_nr} eingetragen, ${zeitMitTagwort(eintrag.ereigniszeit, konventionen, serverJetzt())}`,
          handlung:
            eintrag && eintragen && darfBerichtigen(einsatz, eintrag, benutzerId)
              ? { text: 'Berichtigen', onClick: () => eintragen.open({ berichtigt: eintrag }) }
              : undefined,
        });
        close(id, true);
        dateien.verwerfen(id);
        // Unter einer offenen Dateiwahl schlösse sonst das Blatt, für dessen Entwurf jemand wählt.
        onEingetragen(!jetzt.current.isLeer || isDateiwahlOffen());
      } catch (e) {
        setFortschritt(null);
        changeDateien(entwurf, (bisher) => dropDateien(bisher, releaseAnhaenge(bisher.dateien, e)));
        // Die Kennung steht schon für einen anderen Eintrag; mit ihr käme dieser nie durch.
        const isKonflikt = isKennungKonflikt(e);
        const neueId =
          e instanceof ApiError && e.status === 409
            ? entwuerfe.entwurfNeuAusweisen(id, isKonflikt)
            : null;
        const ablehnung = isKonflikt
          ? SCHON_IM_ETB
          : scheiterText('Nicht eingetragen', e, describeAblehnung(e));
        const abgelehnt = neueId ?? id;
        // Mit neuer id kommt die alte nie wieder.
        if (neueId) dateien.umhaengen(id, neueId);
        else retractUnterwegs(id);
        // Dass schon einer im ETB steht, trägt der Entwurf selbst.
        if (!isKonflikt) ablehnungen.remember(abgelehnt, gesendet, ablehnung);
        // Steht noch nichts Neues da, kommt er zurück; sonst wartet er, bis jemand ihn zeigt. Wer gerade
        // eine Datei wählt, hat für den hier schon etwas vor.
        if (jetzt.current.isMontiert && jetzt.current.isLeer && !isDateiwahlOffen()) {
          show(abgelehnt);
          setAblehnungNr((nr) => nr + 1);
        }
        if (!felder.current.text) melde({ text: ablehnung, isKurz: true });
      } finally {
        setZahlUnterwegs((zahl) => zahl - 1);
      }
    })();
    kette.current = lauf;
    await lauf;
  };

  const zeit = metadaten.ereigniszeit
    ? zeitKurz(metadaten.ereigniszeit, konventionen, serverJetzt())
    : 'jetzt';
  useLayoutEffect(() => {
    jetzt.current = { id, isLeer, isEntbehrlich: isLeer || isOhneAenderung, isMontiert: true };
  });
  useEffect(
    () => () => {
      jetzt.current.isMontiert = false;
    },
    [],
  );

  // Abgelehnt, während hier schon der nächste stand: Er wartet neben der Zeile.
  const verdeckt = andere.find((a) => a.grund !== null);
  const verweise: Verweis[] = [];
  if (verdeckt) {
    const nr = verdeckt.entwurf.berichtigt?.laufende_nummer;
    verweise.push({
      text: verdeckt.grund!.replace(
        /^Nicht/,
        nr === undefined ? 'Vorheriger Eintrag nicht' : `Berichtigung von Nr. ${nr} nicht`,
      ),
      isFehler: true,
      onZeigen: () => fetchEntwurf(verdeckt.entwurf),
    });
  }
  const beiseite = andere.filter((a) => a !== verdeckt);

  if (luecken.length > 0 && !(pruefung && isLueckeBereit))
    verweise.push({
      text: `${luecken.length === 1 ? 'Lücke' : 'Lücken'} offen: ${luecken.map((l) => l.name).join(', ')}`,
      isFehler: false,
      onZeigen: () => focus(luecken[0].feld, luecken[0]),
    });

  const stand: SchreibStand =
    grund || verdeckt
      ? 'abgelehnt'
      : inhalt.trim() && !isOhneAenderung
        ? 'text'
        : !isLeer
          ? 'begonnen'
          : beiseite.length > 0
            ? 'beiseite'
            : 'leer';

  return {
    isGeladen: entwurf !== undefined,
    stand,
    /** Die Berichtigung, die hier entsteht. */
    berichtigt: berichtigt && {
      laufende_nummer: berichtigt.laufende_nummer,
      isUnveraendert: isOhneAenderung,
    },
    beiseite: {
      liste: beiseite.map(({ entwurf: e, seit, grund }) => {
        const anfang = e.inhalt.trim() ? entwurfLabel(e) : 'Ohne Text';
        return {
          id: e.id,
          text: e.berichtigt ? `Berichtigt Nr. ${e.berichtigt.laufende_nummer}: ${anfang}` : anfang,
          zeit: zeitKurz(seit, konventionen, serverJetzt()),
          isAbgelehnt: grund !== null,
        };
      }),
      show: (ziel: string) => {
        const e = beiseite.find((a) => a.entwurf.id === ziel)?.entwurf;
        if (e) fetchEntwurf(e);
      },
      discard,
    },
    /** Steht hier etwas, das „Neuer Eintrag“ beiseitelegen oder „Verwerfen“ wegwerfen kann? */
    isBegonnen: !isLeer,
    /** Der Server hat genau das nicht angenommen, was hier steht. */
    isAbgelehnt: grund !== null,
    startNeu,
    discard: () => {
      if (id) discard(id);
    },
    open,
    /** Die Zeile ging zu: Eine Berichtigung ohne Änderung nähme sonst den nächsten Eintrag auf. */
    leaveUnveraendert: () => {
      if (!isOhneAenderung || !id || isEntwurfUnterwegs(id)) return;
      goWeiter();
      close(id);
    },
    typ,
    typen,
    inhalt,
    metadaten,
    /** Was ein leeres Von oder An beim Senden trägt. */
    wirksam,
    zeitText: isZeitOffen ? zeitRoh : zeit,
    // Eine Berichtigung zeigt beide: Was sie an Von oder An ändert, soll niemand übersehen.
    seiten: berichtigt
      ? (['von', 'an'] as const)
      : findSeiten({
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
      gesetzt: getGesetztes({
        metadaten,
        nurProtokollieren,
        isEingangMoeglich: isEingang,
        zahlDateien,
      }),
    },
    dateien: {
      liste: anhaenge,
      /** Lässt sich hier und jetzt eine dazu wählen? */
      isErlaubt: dateiSperre === null && !isDateienVoll,
      /** Warum nicht, oder was sich von der letzten Wahl nicht nehmen ließ. */
      grund:
        dateiSperre ??
        (dateiGrund?.id === id ? dateiGrund?.text : null) ??
        (isDateienVoll ? `Höchstens ${ETB_ANHAENGE_MAX} Dateien je Eintrag` : null),
      /** Öffnet die Dateiwahl für den Entwurf, der jetzt hier steht. */
      choose: () => {
        if (entwurf) openDateiwahl((gewaehlt) => addDateien(entwurf, gewaehlt));
      },
      add: (gewaehlt: File[]) => {
        if (entwurf) addDateien(entwurf, gewaehlt);
      },
      remove: (index: number) =>
        setDateien((bisher) =>
          replaceDateien(
            bisher,
            bisher.dateien.filter((_, i) => i !== index),
          ),
        ),
      clear: () => setDateien((bisher) => replaceDateien(bisher, [])),
      /** Die Namen der Dateien, die seit dem Neuladen fehlen. */
      fehlen,
      /** Das Senden hielt ihretwegen an. Der Satz steht an ihrer Stelle, nicht noch einmal am Text. */
      halt: fehlen.length > 0 && fehler?.feld === 'dateien' ? fehler.text : null,
      /** Ohne sie weiter. */
      omit: () => setDateien((bisher) => ({ ...bisher, fehlen: [] })),
    },
    stelle,
    bausteine: berichtigt ? [] : bausteine,
    isBausteinFehler: bausteinAbfrage.isError || bausteinAbfrage.fetchStatus === 'paused',
    insertBaustein: (baustein: EtbBaustein) => insertBaustein(baustein),
    choose,
    /** Für das Menü: Was davon gesetzt ist, auch durch die eigene Stelle. */
    gesetzteFelder: (Object.keys(wirksam) as MetaFeld[]).filter((f) => wirksam[f] != null),
    /** Seit dem ersten Feld, das jemand betrat. */
    isBenutzt,
    showLuecke,
    /** Die Lücke, in der die Stelle liegt. */
    findLuecke: (caret: number) =>
      luecken.find((l) => l.feld === 'text' && l.start < caret && caret < l.end),
    fehler,
    verweise,
    hinweise: [
      fortschritt
        ? describeFortschritt(fortschritt)
        : isUnterwegs && isLangsam && 'Wird gespeichert',
      nachtrag !== null && `Nachtrag, ${relativ(nachtrag, 'vor')}`,
      ungewoehnlich.grund && `Zeit ${ungewoehnlich.grund}`,
    ].filter((h): h is string => Boolean(h)),
    tastenText:
      ungewoehnlich.bereit || isLueckeBereit || isSchonImEtb
        ? TROTZDEM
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
      if (isZeitOffen && deute(zeitRoh).ok) setZeitRoh(null);
    },
    enter: (feld: SchreibFeld | 'art') => {
      // Im Text steht der Fokus nach dem Eintragen von selbst; dort schiebt erst das Schreiben sie weg.
      if (feld !== 'text') dismissQuittung?.();
      // Schließt das Blatt unter dem Fokus, meldet das Feld kein Verlassen: Das nächste holt es nach.
      setIsBenutzt(true);
      if (feld === 'zeit' || feld === 'art' || feld === 'text') return setBearbeitet(null);
      setBearbeitet(feld);
      if (feld === 'von' || feld === 'an') vorher.current = metadaten[feld];
    },
    leave: () => {
      learnSeite();
      setBearbeitet(null);
    },
    focus,
    submit,
  };
}
