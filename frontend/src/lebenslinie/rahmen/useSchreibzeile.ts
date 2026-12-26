import { useEffect, useEffectEvent, useRef, useState, type RefObject } from 'react';
import { ApiError, fehlerText } from '../../api/client';
import type { EinsatzAnzeige, EtbTyp } from '../../api/types';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { relativ } from '../../anzeige/dauer';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
import { deuteZeit } from '../../anzeige/zeitParser';
import { zukunftGrund } from '../../anzeige/zukunftGrund';
import { useAuth } from '../../auth/AuthContext';
import { aktuelleSpeicherKennung } from '../../auth/identitaet';
import { useUngewoehnlich } from '../../components/ungewoehnlich';
import { darfImEinsatzErfassen, istSpiegel, nurErfassen } from '../../einsatz/schreibrecht';
import { useSprungSperre } from '../../einsatz/useSprungSperre';
import { istLeer, zuWerte, type EntwurfWerte } from '../../etb/entwuerfe/entwurfModell';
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
import { describeWeitere, findSeiten, type Seite } from './schreibzeileKern';

export type SchreibFeld = 'zeit' | Seite | 'text';

/**
 * Was in der Schreibzeile steht: nichts, ein Entwurf ohne Text, Text zum Eintragen, oder Text, den der
 * Server abgelehnt hat und an dem seither niemand etwas geändert hat.
 */
export type SchreibStand = 'leer' | 'begonnen' | 'text' | 'abgelehnt';

/** Steht Text zum Eintragen da? Dann ist nur ihr „Eintragen“ blau. */
export const hasText = (stand: SchreibStand): boolean => stand === 'text' || stand === 'abgelehnt';

interface Fehler {
  feld: SchreibFeld;
  text: string;
}

const NAME: Record<Seite, string> = { von: 'Von', an: 'An' };

const LEER: EntwurfWerte = { inhalt: '', typ: 'meldung', metadaten: {} };

/**
 * Der Eintrag, der in der Schreibzeile entsteht: derselbe Entwurf wie auf der Seite des ETB, nach
 * denselben Regeln geprüft und auf demselben Weg gesendet (`etb/Schnellerfassung.tsx`).
 */
export function useSchreibzeile({
  einsatz,
  ablehnungen,
  felder,
  isFokusFrei,
  onEingetragen,
}: {
  einsatz: EinsatzAnzeige;
  /** Was der Server nicht annahm. Es überdauert die Zeile. */
  ablehnungen: Ablehnungen;
  /** Die Eingabefelder, für den Fokus. Ohne sie ist die Zeile zu. */
  felder: RefObject<Partial<Record<SchreibFeld, HTMLInputElement | HTMLTextAreaElement | null>>>;
  /** Steht der Fokus noch in der Zeile oder nirgends? Nur dann bewegt ihn eine Antwort des Servers. */
  isFokusFrei: () => boolean;
  /** Der Eintrag ist angenommen oder vorgemerkt. */
  onEingetragen: () => void;
}) {
  const benutzerId = useAuth().benutzer?.id ?? null;
  const entwuerfe = useEtbEntwuerfe(benutzerId, einsatz.id);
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

  /** Das Getippte im Feld Zeit, bis es verlassen wird; es gilt nur für diesen Entwurf. */
  const [zeitRoh, setZeitRoh] = useState<{ id: string | null; text: string } | null>(null);
  const [bearbeitet, setBearbeitet] = useState<Seite | null>(null);
  /** Was beim Betreten in „Von“ oder „An“ stand: Nur ein neuer Wert gilt als verwendet. */
  const vorher = useRef<string | undefined>(undefined);
  /** Von der eigenen Prüfung vor dem Senden. Was der Server ablehnt, steht in `ablehnungen`. */
  const [pruefung, setPruefung] = useState<Fehler | null>(null);
  const grund = ablehnungen.findGrund(id, werte);
  const fehler: Fehler | null = pruefung ?? (grund === null ? null : { feld: 'text', text: grund });
  /** Die wievielte Ablehnung in dieser Zeile, für den Fokus. */
  const [ablehnungNr, setAblehnungNr] = useState(0);
  const [isUnterwegs, setIsUnterwegs] = useState(false);
  /** Hält auch zwischen zwei Drücken vor dem nächsten Rendern. */
  const unterwegs = useRef(false);

  const zukunft = useUngewoehnlich(
    metadaten.ereigniszeit,
    (zeit) => zukunftGrund(zeit, serverJetzt()),
    (a, b) => a?.valueOf() === b?.valueOf(),
  );
  const wirksam = wirksameMetadaten(metadaten, rufname.standard, typ);
  const nachtrag = nachtragMinuten(metadaten.ereigniszeit, serverJetzt());

  const deute = (text: string) =>
    deuteZeit(text, { zone: konventionen.zeitzone, jetzt: serverJetzt(), art: 'ereignis' });
  const isZeitOffen = zeitRoh !== null && zeitRoh.id === id;

  const focus = (feld: SchreibFeld) => felder.current[feld]?.focus({ preventScroll: true });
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
    if (!id || unterwegs.current) return;
    dismissQuittung?.();
    setPruefung(null);
    ablehnungen.forget(id);
    entwuerfe.entwurfAktualisieren(id, {
      ...werte,
      ...neu,
      metadaten: { ...metadaten, ...neu.metadaten },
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
    if (unterwegs.current) return;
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
    if (!bearbeitet || metadaten[bearbeitet] === vorher.current) return;
    vorher.current = metadaten[bearbeitet];
    merkeZuletzt(KONTEXT_FUNKRUFNAME, vorher.current);
  };

  const halt = (feld: SchreibFeld, text: string) => setPruefung({ feld, text });

  const submit = async () => {
    if (!id || unterwegs.current) return;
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
        // Gleich nach einem Eintrag gilt der Druck der Quittung.
        return dismissQuittung ? focus('text') : halt('text', 'Text fehlt');
      case 'zeit':
        setZeitRoh(null);
        return change({ inhalt: stop.rest, metadaten: { ereigniszeit: stop.zeitpunkt } });
      case 'befehl':
        if (stop.befehl.art === 'typ') return change({ typ: stop.befehl.typ, inhalt: '' });
        return halt(
          'text',
          `„${inhalt.trim()}“ ist kein Eintrag. Zeit, Art, Von und An haben hier Felder.`,
        );
      case 'pflicht':
        return halt(stop.seiten[0], `${NAME[stop.seiten[0]]} fehlt`);
      case 'zuLang':
        return halt('text', stop.grund);
      case 'zeitUnlesbar':
        return halt(stop.angabe ? 'text' : 'zeit', `Zeit nicht lesbar: ${stop.grund}`);
    }
    if (!zukunft.vorAbsenden(wirksam.ereigniszeit)) return;

    const inMeldungseingang =
      isEingangMoeglich(typ, einsatz) &&
      !isModulGesperrt('meldungen') &&
      darfImEinsatzErfassen(einsatz, 'meldungen') &&
      auchInMeldungseingang(nurProtokollieren, wirksam, rufname.standard);
    const jetztIso = serverJetzt().toISOString();
    // Strg+Enter sendet auch aus „Von“, ohne es zu verlassen.
    learnSeite();
    unterwegs.current = true;
    setIsUnterwegs(true);
    setPruefung(null);
    ablehnungen.forget(id);
    try {
      const eintrag = await erfassen({
        ...baueEintrag({ inhalt: inhalt.trim(), typ, metadaten: wirksam, jetztIso }),
        client_id: id,
        in_meldungseingang: inMeldungseingang,
      });
      melde({
        text: eintrag
          ? `Nr. ${eintrag.lfd_nr} eingetragen, ${zeitKurz(eintrag.ereigniszeit, konventionen, serverJetzt())}`
          : (await isBeantragt(id))
            ? 'Beantragt, noch ohne Nummer'
            : 'Vorgemerkt, noch nicht gesendet',
      });
      setZeitRoh(null);
      zukunft.zuruecksetzen();
      // Erst der leere: Die Zeile spränge sonst auf einen anderen Entwurf des ETB.
      entwuerfe.neuerEntwurf();
      void entwuerfe.entwurfSchliessen(id);
      onEingetragen();
    } catch (e) {
      // Die Kennung steht schon für einen anderen Eintrag; mit ihr käme dieser nie durch.
      const neueId =
        e instanceof ApiError && e.status === 409 ? await entwuerfe.entwurfNeuAusweisen(id) : null;
      const ablehnung = `Nicht eingetragen: ${fehlerText(e, 'Senden fehlgeschlagen')}`;
      ablehnungen.remember(neueId ?? id, werte, ablehnung);
      setAblehnungNr((nr) => nr + 1);
      if (!felder.current.text) melde({ text: ablehnung });
    } finally {
      unterwegs.current = false;
      setIsUnterwegs(false);
    }
  };

  const zeit = metadaten.ereigniszeit
    ? zeitKurz(metadaten.ereigniszeit, konventionen, serverJetzt())
    : 'jetzt';
  const stand: SchreibStand = grund
    ? 'abgelehnt'
    : inhalt.trim()
      ? 'text'
      : istLeer(werte)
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
    isUnterwegs,
    fehler,
    hinweise: [
      nachtrag !== null && `Nachtrag, ${relativ(nachtrag, 'vor')}`,
      zukunft.grund && `Zeit ${zukunft.grund}`,
      describeWeitere({ metadaten, nurProtokollieren }),
    ].filter((h): h is string => Boolean(h)),
    tastenText: zukunft.bereit
      ? 'Trotzdem eintragen'
      : nachtrag !== null
        ? `Eintragen als ${zeit}`
        : 'Eintragen',
    changeText,
    changeZeit,
    changeTyp: (neu: EtbTyp) => change({ typ: neu }),
    changeSeite: (seite: Seite, wert: string) => change({ metadaten: { [seite]: wert } }),
    leaveZeit: () => {
      // Was sich nicht lesen lässt, bleibt stehen.
      if (isZeitOffen && deute(zeitRoh.text).ok) setZeitRoh(null);
    },
    enter: (feld: SchreibFeld | 'art') => {
      // Im Text steht der Fokus nach dem Eintragen von selbst; dort schiebt erst das Schreiben sie weg.
      if (feld !== 'text') dismissQuittung?.();
      if (feld === 'von' || feld === 'an') {
        setBearbeitet(feld);
        vorher.current = metadaten[feld];
      }
    },
    leave: () => {
      learnSeite();
      setBearbeitet(null);
    },
    focus,
    submit,
  };
}
