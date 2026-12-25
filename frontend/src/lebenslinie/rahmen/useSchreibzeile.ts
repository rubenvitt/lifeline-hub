import { useEffect, useRef, useState, type RefObject } from 'react';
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
import {
  baueEintrag,
  fehlendeSeiten,
  laengenVerstoss,
  nachtragMinuten,
  parseNurBefehl,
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
import { useDismissQuittung, useQuittung } from '../bausteine';
import { describeWeitere, findSeiten, type Seite } from './schreibzeileKern';

export type SchreibFeld = 'zeit' | Seite | 'text';

/** Was in der Schreibzeile steht: nichts, ein Entwurf ohne Text, oder Text zum Eintragen. */
export type SchreibStand = 'leer' | 'begonnen' | 'text';

const NAME: Record<Seite, string> = { von: 'Von', an: 'An' };

const LEER: EntwurfWerte = { inhalt: '', typ: 'meldung', metadaten: {} };

/**
 * Der Eintrag, der in der Schreibzeile entsteht: derselbe Entwurf wie auf der Seite des ETB, nach
 * denselben Regeln geprüft und auf demselben Weg gesendet (`etb/Schnellerfassung.tsx`).
 */
export function useSchreibzeile({
  einsatz,
  felder,
  onEingetragen,
}: {
  einsatz: EinsatzAnzeige;
  /** Die Eingabefelder, für den Fokus. Ohne sie ist die Zeile zu. */
  felder: RefObject<Partial<Record<SchreibFeld, HTMLInputElement | HTMLTextAreaElement | null>>>;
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
  const [fehler, setFehler] = useState<{ feld: SchreibFeld; text: string } | null>(null);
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
  // Ein Feld kann erst mit diesem Fehler dazukommen.
  useEffect(() => {
    if (fehler) felder.current[fehler.feld]?.focus({ preventScroll: true });
  }, [fehler, felder]);

  const change = (
    neu: Partial<Omit<EntwurfWerte, 'metadaten'>> & { metadaten?: MetadatenWerte },
  ) => {
    if (!id || unterwegs.current) return;
    dismissQuittung?.();
    setFehler(null);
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

  const halt = (feld: SchreibFeld, text: string) => setFehler({ feld, text });

  const submit = async () => {
    if (!id || unterwegs.current) return;
    dismissQuittung?.();
    if (inhalt.trim() === '') {
      // Gleich nach einem Eintrag gilt der Druck der Quittung.
      if (dismissQuittung) focus('text');
      else halt('text', 'Text fehlt');
      return;
    }
    const zeitBefehl = parseZeitBefehl(inhalt, {
      zone: konventionen.zeitzone,
      jetzt: serverJetzt(),
    });
    if (zeitBefehl && !zeitBefehl.ok) return halt('text', `Zeit nicht lesbar: ${zeitBefehl.grund}`);
    if (zeitBefehl) {
      setZeitRoh(null);
      return change({ inhalt: zeitBefehl.rest, metadaten: { ereigniszeit: zeitBefehl.zeitpunkt } });
    }
    const nurBefehl = parseNurBefehl(inhalt, typen);
    if (nurBefehl?.art === 'typ') return change({ typ: nurBefehl.typ, inhalt: '' });
    if (nurBefehl)
      return halt(
        'text',
        `„${inhalt.trim()}“ ist kein Eintrag. Zeit, Art, Von und An haben hier Felder.`,
      );
    const [fehlt] = fehlendeSeiten(wirksam);
    if (fehlt) return halt(fehlt, `${NAME[fehlt]} fehlt`);
    const zuLang = laengenVerstoss(inhalt, wirksam);
    if (zuLang) return halt('text', zuLang);
    if (isZeitOffen) {
      const deutung = deute(zeitRoh.text);
      if (!deutung.ok) return halt('zeit', `Zeit nicht lesbar: ${deutung.grund}`);
    }
    if (!zukunft.vorAbsenden(wirksam.ereigniszeit)) return;

    const isEingangMoeglich =
      (typ === 'meldung' || (typ === 'lage' && !nurErfassen(einsatz, 'meldungen'))) &&
      !isModulGesperrt('meldungen') &&
      darfImEinsatzErfassen(einsatz, 'meldungen');
    const jetztIso = serverJetzt().toISOString();
    unterwegs.current = true;
    setIsUnterwegs(true);
    setFehler(null);
    try {
      const eintrag = await erfassen({
        ...baueEintrag({ inhalt: inhalt.trim(), typ, metadaten: wirksam, jetztIso }),
        client_id: id,
        in_meldungseingang:
          isEingangMoeglich && auchInMeldungseingang(nurProtokollieren, wirksam, rufname.standard),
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
      if (e instanceof ApiError && e.status === 409) await entwuerfe.entwurfNeuAusweisen(id);
      const grund = `Nicht eingetragen: ${fehlerText(e, 'Senden fehlgeschlagen')}`;
      setFehler({ feld: 'text', text: grund });
      if (!felder.current.text) melde({ text: grund });
    } finally {
      unterwegs.current = false;
      setIsUnterwegs(false);
    }
  };

  const zeit = metadaten.ereigniszeit
    ? zeitKurz(metadaten.ereigniszeit, konventionen, serverJetzt())
    : 'jetzt';
  const stand: SchreibStand = inhalt.trim() ? 'text' : istLeer(werte) ? 'leer' : 'begonnen';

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
      if (feld === 'von' || feld === 'an') setBearbeitet(feld);
    },
    leave: () => setBearbeitet(null),
    focus,
    submit,
  };
}
