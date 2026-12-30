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
import { globalKeys } from '../../api/queryKeys';
import type { EinsatzAnzeige, EtbBaustein, EtbTyp, MeldeWeg } from '../../api/types';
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
import { useDismissQuittung, useQuittung } from '../bausteine';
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

/** Was eine Sperre sagt, die nur ohne Netz gilt. */
const BRAUCHT_NETZ = 'Braucht Netz';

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
  const anhaenge = (id && dateien.je[id]) || [];
  const isOnline = useOnline();
  /** Was sich von der letzten Wahl nicht nehmen ließ, für diesen Entwurf. */
  const [dateiGrund, setDateiGrund] = useState<{ id: string; text: string } | null>(null);
  const dateiSperre = istSpiegel(einsatz)
    ? spiegelGrund(einsatz.spiegel!)
    : isOnline
      ? null
      : BRAUCHT_NETZ;
  // Ist die Sperre weg, stimmt auch der Satz nicht mehr.
  const isPruefungAlt = pruefung?.feld === 'dateien' && dateiSperre === null;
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
  const isZeitOffen =
    zeitRoh !== null && zeitRoh.id === id && (!metadaten.ereigniszeit || deute(zeitRoh.text).ok);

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
    if (!id || unterwegs.current.has(id)) return;
    dismissQuittung?.();
    setPruefung(null);
    ablehnungen.forget(id);
    entwuerfe.entwurfAktualisieren(
      id,
      { ...werte, ...neu, metadaten: { ...metadaten, ...neu.metadaten } },
      // Auch geleert bleibt er, sonst hingen seine Dateien im ETB an keinem Entwurf mehr.
      { festhalten: anhaenge.length > 0 },
    );
  };

  const setDateien = (neu: File[], grund: string | null) => {
    if (!id || unterwegs.current.has(id)) return;
    dismissQuittung?.();
    setPruefung(null);
    ablehnungen.forget(id);
    setDateiGrund(grund === null ? null : { id, text: grund });
    dateien.setzen(id, neu);
    // Auch ohne Text hält der Gerätespeicher den Entwurf fest, solange Dateien an ihm hängen.
    entwuerfe.entwurfAktualisieren(id, werte, { festhalten: neu.length > 0 });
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
    // Vor „Von fehlt“: Mit ihr wäre die Seite vielleicht gefüllt.
    if (stelle.isGeaendert && (stop === null || stop.art === 'pflicht'))
      return halt('stelle', 'Eigene Stelle noch nicht übernommen');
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
    // Nie still ohne sie: Hinaus geht der Eintrag nur mit seinen Dateien, oder jemand entfernt sie.
    if (anhaenge.length > 0 && dateiSperre !== null)
      return halt(
        'dateien',
        `${istSpiegel(einsatz) ? 'Am Spiegel' : 'Ohne Netz'} geht der Eintrag nicht mit ${
          anhaenge.length === 1 ? 'seiner Datei' : 'seinen Dateien'
        } hinaus`,
      );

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
        // Erst die Dateien, dann der Eintrag: Kommt eine nicht hoch, gibt es ihn noch nicht.
        const anhang_ids = await uploadAnhaenge(einsatz.id, anhaenge, setFortschritt);
        setFortschritt(null);
        const eintrag = await erfassen(anhang_ids.length > 0 ? { ...neu, anhang_ids } : neu);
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
        setFortschritt(null);
        releaseAnhaenge(anhaenge, e);
        // Die Kennung steht schon für einen anderen Eintrag; mit ihr käme dieser nie durch.
        const neueId =
          e instanceof ApiError && e.status === 409
            ? await entwuerfe.entwurfNeuAusweisen(id)
            : null;
        const ablehnung = `Nicht eingetragen: ${describeAblehnung(e)}`;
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
  const isLeer = istLeer(werte) && anhaenge.length === 0;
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

  if (luecken.length > 0 && !(pruefung && isLueckeBereit))
    verweise.push({
      text: `${luecken.length === 1 ? 'Lücke' : 'Lücken'} offen: ${luecken.map((l) => l.name).join(', ')}`,
      isFehler: false,
      onZeigen: () => focus(luecken[0].feld, luecken[0]),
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
      gesetzt: getGesetztes({
        metadaten,
        nurProtokollieren,
        isEingangMoeglich: isEingang,
        zahlDateien: anhaenge.length,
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
      add: (gewaehlt: Iterable<File>) => {
        if (dateiSperre !== null) return;
        const { dateien: neu, gruende } = addAnhaenge(anhaenge, gewaehlt);
        setDateien(neu, gruende.length > 0 ? gruende.join(', ') : null);
      },
      remove: (index: number) =>
        setDateien(
          anhaenge.filter((_, i) => i !== index),
          null,
        ),
      clear: () => setDateien([], null),
    },
    stelle,
    bausteine,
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
      ungewoehnlich.bereit || isLueckeBereit
        ? 'Trotzdem eintragen'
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
