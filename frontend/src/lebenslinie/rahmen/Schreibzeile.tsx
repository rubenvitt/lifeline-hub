import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { flushSync } from 'react-dom';
import { FRAME_QUERY } from '../../api/frameQuery';
import type { EinsatzAnzeige } from '../../api/types';
import { enterKeyHintFuer, isSendeTaste } from '../../components/enterVertrag';
import { baueVorschlagsliste } from '../../components/stammdatenFeldKern';
import { useViewport } from '../../components/useViewport';
import { useFunkrufnamen } from '../../etb/funkrufnamen';
import { useFunktionsVorschlaege } from '../../fuehrung/useFunktionsVorschlaege';
import { IconStift, IconWarndreieck } from '../../icons';
import { useFunkrufnamenQuellen } from '../../stammdaten/vorschlagsquellen';
import { etbTyp } from '../../theme/statusFarben';
import { Aufklapper, Rueckfrage, Taste, TastenRuheContext, useDismissQuittung } from '../bausteine';
import { Blatt, blattId } from './Blatt';
import { BlattKnopf } from './BlattKnopf';
import type { EintragenVorgabe } from './eintragenKontext';
import { BeiseiteListe, BeiseiteTaste } from './SchreibBeiseite';
import { SchreibDazu } from './SchreibDazu';
import { punktId, SchreibMenue } from './SchreibMenue';
import type { Seite } from './schreibzeileKern';
import type { Ablehnungen } from './useAblehnungen';
import { useBlattTasten } from './useBlattTasten';
import { useSchreibMenue } from './useSchreibMenue';
import {
  hasText,
  OHNE_AENDERUNG,
  useSchreibzeile,
  type SchreibEingabe,
  type SchreibFeld,
  type SchreibStand,
  type ZeitRoh,
} from './useSchreibzeile';
import type { Hand, Licht } from './useUmstaende';
import './Schreibzeile.css';

interface EintragenProps {
  ort: 'kopf' | 'leiste' | 'linie' | 'reihe';
  stand: SchreibStand;
  isOffen: boolean;
  /** Die Zeile darüber hat kein eigenes „Schließen“; ein Blatt hat eines. */
  isSchliessen?: boolean;
  onBlatt: (art: 'eintragen', knopf: HTMLElement) => void;
}

/**
 * „Eintragen“, wo die Zeile nicht ständig steht. An der Taste ist zu sehen, dass ein Entwurf begonnen
 * ist oder der Server ihn abgelehnt hat.
 */
export function Eintragen({ ort, stand, isOffen, isSchliessen = false, onBlatt }: EintragenProps) {
  const dismissQuittung = useDismissQuittung();
  const text = isOffen && isSchliessen ? 'Schließen' : 'Eintragen';
  const entwurf =
    stand === 'leer'
      ? null
      : stand === 'abgelehnt'
        ? 'Entwurf nicht eingetragen'
        : stand === 'beiseite'
          ? 'Entwurf beiseite'
          : 'Entwurf begonnen';
  return (
    <>
      {/* Füllt die Reihe bis zur Taste. Dort ist Platz, es zu sagen; der Text selbst bleibt zu. */}
      {ort === 'reihe' && !isOffen && <span className="ll-eintragen-entwurf">{entwurf}</span>}
      <BlattKnopf
        art="eintragen"
        klasse={`ll-eintragen ll-eintragen-${ort}`}
        stand={stand === 'abgelehnt' ? 'abgelehnt' : entwurf ? 'begonnen' : undefined}
        // Nie nur „Eintragen“: So heißt im offenen Blatt die Taste, die sendet.
        name={`${text}, ${entwurf ?? 'neuer Eintrag'}`}
        isOffen={isOffen}
        onUmschalten={(knopf) => {
          // Sie läge sonst über den Feldern.
          dismissQuittung?.();
          onBlatt('eintragen', knopf);
        }}
      >
        {stand === 'abgelehnt' ? <IconWarndreieck /> : <IconStift />}
        <span>{text}</span>
      </BlattKnopf>
    </>
  );
}

interface SchreibzeileProps {
  einsatz: EinsatzAnzeige;
  ablehnungen: Ablehnungen;
  /** Das Getippte im Feld Zeit. Wie die Ablehnungen überdauert es die Zeile. */
  zeitRest: RefObject<ZeitRoh>;
  /** `reihe` steht am unteren Rand im Fluss, `blatt` geht darüber auf. */
  form: 'reihe' | 'blatt';
  /** Sie steht hier ständig. Sonst sind die Felder erst auf Druck da. */
  isStaendig: boolean;
  /** Der Knopf, der sie geöffnet hat, solange sie offen ist. */
  knopf: RefObject<HTMLElement | null> | null;
  licht: Licht;
  hand: Hand;
  /** Was eine Seite oder die Quittung hier begonnen haben will (`useEintragen`). */
  auftrag: EintragenVorgabe | null;
  onAuftrag: () => void;
  onStand: (stand: SchreibStand) => void;
  onSchliessen: () => void;
}

/**
 * Die eine Stelle, an der man ins Tagebuch schreibt, auf jeder Seite außer dem Tagebuch selbst. Sie
 * hält den Entwurf auch zugeklappt; der Rahmen setzt sie aus, wo niemand eintragen darf.
 */
export function Schreibzeile({
  einsatz,
  ablehnungen,
  zeitRest,
  form,
  isStaendig,
  knopf,
  licht,
  hand,
  auftrag,
  onAuftrag,
  onStand,
  onSchliessen,
}: SchreibzeileProps) {
  const id = useId();
  const felder = useRef<Felder>({});
  const reihe = useRef<HTMLDivElement>(null);
  const isOffen = isStaendig || knopf !== null;
  const { istBeruehrung, istNiedrigerAls } = useViewport();
  /** Flaches Fenster: Die Sendetaste steht oben neben „Schließen“, der Text bekommt die Zeile. */
  const isFlach = istNiedrigerAls(500);
  const funkrufnamen = useFunkrufnamen(einsatz.id, FRAME_QUERY);

  /** Wohin der Fokus geht, sobald die Felder weg sind. */
  const rueckweg = useRef<HTMLElement | null>(null);
  /** Wie die Zeile gerade steht: Eine Antwort des Servers kann auf einen späteren Stand treffen. */
  const jetzt = useRef({ isStaendig, knopf });
  const closeMitFokus = () => {
    rueckweg.current = jetzt.current.knopf?.current ?? null;
    onSchliessen();
  };
  useLayoutEffect(() => {
    jetzt.current = { isStaendig, knopf };
    if (knopf) return;
    // Steht er woanders, arbeitet dort jemand.
    if (document.activeElement === document.body) rueckweg.current?.focus({ preventScroll: true });
    rueckweg.current = null;
  }, [isStaendig, knopf]);

  const isFokusHier = () =>
    (reihe.current ?? document.getElementById(blattId('eintragen')))?.contains(
      document.activeElement,
    ) ?? false;

  const zeile = useSchreibzeile({
    einsatz,
    ablehnungen,
    zeitRest,
    felder,
    isFokusFrei: () => document.activeElement === document.body || isFokusHier(),
    onEingetragen: (isWeiter) => {
      // Wer schon am nächsten schreibt, schreibt dort weiter.
      if (isWeiter) return;
      if (jetzt.current.isStaendig) {
        if (isFokusHier()) zeile.focus('text');
      }
      // Ist sie schon zu, steht dort vielleicht ein anderes Blatt. Es gehört dieser Antwort nicht.
      else if (jetzt.current.knopf) closeMitFokus();
    },
  });
  const { stand, isGeladen, verweise, hinweise, berichtigt, beiseite } = zeile;
  /** Fehlt eine Datei, steht der Halt bei ihr (`SchreibDateien`). */
  const fehler = zeile.dateien.halt === null ? zeile.fehler : null;

  /** Womit sie begonnen hat, gilt als erledigt: In StrictMode läuft der Effekt zweimal. */
  const erledigt = useRef<EintragenVorgabe>(null);
  const start = useEffectEvent((vorgabe: EintragenVorgabe) => {
    if (erledigt.current === vorgabe) return;
    erledigt.current = vorgabe;
    zeile.open(vorgabe);
    onAuftrag();
  });
  useEffect(() => {
    if (auftrag && isGeladen && isOffen) start(auftrag);
  }, [auftrag, isGeladen, isOffen]);
  const end = useEffectEvent(() => zeile.leaveUnveraendert());
  useEffect(() => {
    if (isGeladen && !isOffen) end();
  }, [isGeladen, isOffen]);

  // Dieselben Quellen wie im ETB, geholt erst, wenn hier jemand schreibt.
  const vorschlaege = useFunkrufnamenQuellen({
    einsatzId: einsatz.id,
    funktionen: useFunktionsVorschlaege(zeile.isBenutzt ? einsatz.id : undefined, FRAME_QUERY),
    uebernahme: false,
    aktiv: zeile.isBenutzt,
    options: FRAME_QUERY,
  });
  const menue = useSchreibMenue({
    inhalt: zeile.inhalt,
    typ: zeile.typ,
    typen: zeile.typen,
    isNurSlash: berichtigt !== null,
    bausteine: zeile.bausteine ?? [],
    gesetzteFelder: zeile.gesetzteFelder,
    namen: funkrufnamen,
    onWahl: zeile.choose,
  });

  useLayoutEffect(() => {
    onStand(stand);
  }, [stand, onStand]);
  useLayoutEffect(() => () => onStand('leer'), [onStand]);

  /** „Dazu“ bleibt offen, bis jemand es oder das Blatt schließt: Wer funkt, setzt den Weg jedes Mal. */
  const [isDazuOffen, setIsDazuOffen] = useState(false);
  if (!isOffen && isDazuOffen) setIsDazuOffen(false);
  const [isListeOffen, setIsListeOffen] = useState(false);
  if (isListeOffen && (!isOffen || beiseite.liste.length < 2)) setIsListeOffen(false);

  if (!isOffen || !isGeladen) return null;

  const liste = baueVorschlagsliste(vorschlaege, '');
  /** In der Zeile gibt es keinen Kopf, der es nennt. */
  const isMitBerichtigt = berichtigt !== null && form === 'reihe';
  const hasMeldung =
    fehler !== null || verweise.length > 0 || hinweise.length > 0 || isMitBerichtigt;
  const enter = { mehrzeilig: true, inZeile: true, istBeruehrung };
  const feld = (name: SchreibFeld) => ({
    ref: (el: SchreibEingabe | null) => {
      felder.current[name] = el;
    },
    className: 'll-feld-eingabe',
    autoComplete: 'off',
    'aria-invalid': fehler?.feld === name ? (true as const) : undefined,
    'aria-describedby': hasMeldung ? `${id}-hinweis` : undefined,
    onFocus: () => zeile.enter(name),
    onBlur: () => zeile.leave(),
  });
  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.target === felder.current.text && !e.nativeEvent.isComposing) {
      const text = e.target as HTMLTextAreaElement;
      if (menue.handleKey(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      // Tab geht von Lücke zu Lücke und nach der letzten weiter wie überall.
      if (e.key === 'Tab' && !e.shiftKey && zeile.showLuecke(text.selectionEnd)) {
        e.preventDefault();
        return;
      }
    }
    if (e.key === 'Escape' && form === 'reihe' && !isStaendig && !e.nativeEvent.isComposing) {
      e.preventDefault();
      closeMitFokus();
      return;
    }
    if (e.key !== 'Enter') return;
    const ziel = e.target as HTMLElement;
    const isMitStrg = e.ctrlKey || e.metaKey;
    if (ziel === felder.current.von || ziel === felder.current.an) {
      e.preventDefault();
      // Enter übernimmt dort einen Vorschlag; es führt weiter, statt schon zu senden.
      if (!isMitStrg) return zeile.focus('text');
    } else if (ziel === felder.current.veranlassung && istBeruehrung && !isMitStrg) {
      // Mit dem Finger sendet nur die Taste.
      e.preventDefault();
      return zeile.focus('text');
    } else if (ziel.tagName === 'BUTTON' || (ziel.tagName === 'SELECT' && !isMitStrg)) return;
    const isText = ziel === felder.current.text;
    if (!isSendeTaste(e.nativeEvent, isText ? enter : { ...enter, mehrzeilig: false })) return;
    e.preventDefault();
    void zeile.submit();
  };

  const abbrechen = berichtigt && (
    <TastenRuheContext value={false}>
      {berichtigt.isUnveraendert ? (
        <Taste onClick={zeile.discard}>Abbrechen</Taste>
      ) : (
        <Rueckfrage
          taste="Abbrechen"
          tasteJa="Verwerfen"
          frage={`Berichtigung von Nr. ${berichtigt.laufende_nummer} verwerfen?`}
          folge="Der Eintrag bleibt, wie er ist."
          onJa={zeile.discard}
        />
      )}
    </TastenRuheContext>
  );
  const verwerfen = zeile.isBegonnen && !berichtigt && (
    <Rueckfrage
      taste="Verwerfen"
      frage="Eintrag verwerfen?"
      folge="Text, Angaben und Dateien sind dann weg."
      onJa={zeile.discard}
    />
  );
  /** Den abgelehnten verwirft man gleich neben dem Grund. */
  const isMitVerwerfen = zeile.isAbgelehnt && verwerfen;
  const meldungen = hasMeldung && (
    <div id={`${id}-hinweis`} className="ll-schreibzeile-hinweise">
      {isMitBerichtigt && (
        <>
          <span className="ll-schreibzeile-berichtigt">
            Berichtigt Nr. {berichtigt.laufende_nummer}
          </span>
          {abbrechen}
        </>
      )}
      {fehler && (
        <span role="alert" className="ll-schreibzeile-fehler">
          {fehler.text}
        </span>
      )}
      {isMitVerwerfen}
      {verweise.map((v) => (
        <span key={v.text} className="ll-schreibzeile-verweis">
          <span
            role={v.isFehler ? 'alert' : undefined}
            className={v.isFehler ? 'll-schreibzeile-fehler' : undefined}
          >
            {v.text}
          </span>
          <TastenRuheContext value={false}>
            <Taste onClick={v.onZeigen}>Zeigen</Taste>
          </TastenRuheContext>
        </span>
      ))}
      {hinweise.map((h) => (
        <span key={h}>{h}</span>
      ))}
    </div>
  );
  const partei = (seite: Seite, name: string) => (
    <label key={seite} className="ll-schreibfeld ll-schreibfeld-partei">
      <span>{name}</span>
      <input
        {...feld(seite)}
        type="text"
        list={`${id}-namen`}
        enterKeyHint="next"
        placeholder={berichtigt ? zeile.wirksam[seite] : undefined}
        value={zeile.metadaten[seite] ?? ''}
        onChange={(e) => zeile.changeSeite(seite, e.target.value)}
      />
    </label>
  );
  const isMitDazuImKopf = form === 'blatt' && isFlach;
  const beiseiteProps = {
    beiseite,
    liste: `${id}-beiseite`,
    isOffen: isListeOffen,
    onOffen: setIsListeOffen,
  };
  const neu = zeile.isBegonnen && !berichtigt?.isUnveraendert && (
    <Taste onClick={zeile.startNeu}>Neuer Eintrag</Taste>
  );
  /** Wo unten kein Platz ist, steht „Neuer Eintrag“ unter „Dazu“. */
  const isNeuUnten = form === 'blatt' && !isFlach;
  const neuDazu = !isNeuUnten && neu;
  const verwerfenDazu = !isMitVerwerfen && verwerfen;
  const zusatz = (neuDazu || verwerfenDazu) && (
    <>
      {neuDazu}
      {verwerfenDazu}
    </>
  );
  const dazuTaste = (
    <Aufklapper
      offen={isDazuOffen}
      flaeche={`${id}-dazu`}
      onUmschalten={() => {
        flushSync(() => setIsDazuOffen(!isDazuOffen));
        if (isDazuOffen) return;
        // Reicht der Platz nicht für alles, bleibt das erste Feld im Bild.
        scrollAnsEnde(felder.current.meldeweg);
        zeile.focus('meldeweg');
      }}
    >
      Dazu
    </Aufklapper>
  );
  const dazu = (
    <SchreibDazu
      id={`${id}-dazu`}
      zeile={zeile}
      form={form}
      isOffen={isDazuOffen}
      feld={feld}
      vorschlaege={`${id}-namen`}
      istBeruehrung={istBeruehrung}
      isBerichtigung={berichtigt !== null}
      zusatz={zusatz}
      taste={
        isNeuUnten ? (
          <>
            <div className="ll-schreibbeiseite">
              {neu}
              <BeiseiteTaste {...beiseiteProps} />
            </div>
            {dazuTaste}
          </>
        ) : undefined
      }
    />
  );
  const eingaben = (
    <>
      {/* Im Blatt eine Reihe über dem Text, in der Zeile ohne eigenen Kasten. */}
      <div className="ll-schreibfelder">
        <label className="ll-schreibfeld ll-schreibfeld-zeit">
          <span>Zeit</span>
          <input
            {...feld('zeit')}
            type="text"
            enterKeyHint="send"
            value={zeile.zeitText}
            onFocus={(e) => {
              zeile.enter('zeit');
              e.target.select();
            }}
            onBlur={zeile.leaveZeit}
            onChange={(e) => zeile.changeZeit(e.target.value)}
          />
        </label>
        {!berichtigt && (
          <label className="ll-schreibfeld ll-schreibfeld-art">
            <span>Art</span>
            <select
              className="ll-feld-eingabe"
              value={zeile.typ}
              onFocus={() => zeile.enter('art')}
              onChange={(e) => {
                const typ = zeile.typen.find((t) => t === e.target.value);
                if (typ) zeile.changeTyp(typ);
              }}
            >
              {/* Ein Entwurf kann eine Art tragen, die hier nicht mehr zur Wahl steht. */}
              {[...new Set([...zeile.typen, zeile.typ])].map((t) => (
                <option key={t} value={t}>
                  {etbTyp[t].label}
                </option>
              ))}
            </select>
          </label>
        )}
        {zeile.seiten.map((seite) => partei(seite, seite === 'von' ? 'Von' : 'An'))}
      </div>
      <div className="ll-schreibfeld ll-schreibfeld-text">
        <label htmlFor={`${id}-text`}>Text</label>
        <div className="ll-schreibfeld-platz">
          <div className="ll-schreibfeld-stapel">
            {form === 'reihe' && <BeiseiteListe {...beiseiteProps} />}
            {form === 'reihe' && dazu}
            {meldungen}
            <div className="ll-schreibfeld-nah">
              {menue.isOffen && <SchreibMenue id={`${id}-menue`} menue={menue} />}
              <textarea
                {...feld('text')}
                id={`${id}-text`}
                rows={form === 'reihe' ? 1 : 3}
                enterKeyHint={enterKeyHintFuer(enter)}
                value={zeile.inhalt}
                aria-autocomplete="list"
                aria-controls={menue.isOffen ? `${id}-menue` : undefined}
                aria-activedescendant={
                  menue.isOffen && menue.gruppen.length > 0
                    ? punktId(`${id}-menue`, menue.aktiv)
                    : undefined
                }
                onChange={(e) => {
                  zeile.changeText(e.target.value);
                  menue.update(e.target.value, e.target.selectionStart);
                }}
                onBlur={() => {
                  menue.close();
                  zeile.leave();
                }}
                onClick={(e) => {
                  // Ein Tipp in eine Lücke wählt sie ganz; sonst löschte man sie Zeichen für Zeichen.
                  const { selectionStart, selectionEnd } = e.currentTarget;
                  const luecke =
                    selectionStart === selectionEnd && zeile.findLuecke(selectionStart);
                  if (luecke) e.currentTarget.setSelectionRange(luecke.start, luecke.end);
                }}
              />
            </div>
          </div>
        </div>
      </div>
      {form === 'blatt' && <BeiseiteListe {...beiseiteProps} />}
      {form === 'blatt' && dazu}
      <datalist id={`${id}-namen`}>
        {[...liste.gruppen.flatMap((g) => g.eintraege), ...liste.demo].map(({ wert, label }) => (
          <option
            key={wert}
            value={wert}
            label={label === wert ? undefined : label.replace(' · ', ', ')}
          />
        ))}
      </datalist>
    </>
  );
  const taste = (
    <TastenRuheContext value={false}>
      <Taste
        haupt={hasText(stand)}
        gesperrt={berichtigt?.isUnveraendert ? OHNE_AENDERUNG : undefined}
        onClick={() => void zeile.submit()}
      >
        {zeile.tastenText}
      </Taste>
    </TastenRuheContext>
  );

  if (form === 'blatt')
    return (
      <>
        <Blatt
          art="eintragen"
          knopf={knopf!}
          lage="fuss"
          titel={berichtigt ? `Berichtigt Nr. ${berichtigt.laufende_nummer}` : 'Eintragen'}
          kopf={
            isMitDazuImKopf ? (
              <>
                <BeiseiteTaste {...beiseiteProps} />
                {dazuTaste}
                {taste}
                {/* Beides geht nicht in den Kopf; ohne Änderung tut „Schließen“ dasselbe. */}
                {!berichtigt?.isUnveraendert && abbrechen}
              </>
            ) : undefined
          }
          licht={licht}
          hand={hand}
          fuss={
            isMitDazuImKopf ? null : (
              <>
                {taste}
                {abbrechen}
              </>
            )
          }
          onSchliessen={onSchliessen}
        >
          <div className="ll-schreibblatt" onKeyDown={handleKeyDown}>
            {eingaben}
          </div>
        </Blatt>
        <FocusText felder={felder} />
      </>
    );
  return (
    <div
      ref={reihe}
      id={isStaendig ? undefined : blattId('eintragen')}
      className="ll-schreibzeile"
      role="group"
      aria-label="Eintragen"
      data-ll-blatt={isStaendig ? undefined : 'eintragen'}
      onKeyDown={handleKeyDown}
    >
      {!isStaendig && <ReihenTasten reihe={reihe} knopf={knopf!} onSchliessen={closeMitFokus} />}
      <div className="ll-schreibzeile-felder">{eingaben}</div>
      <div className="ll-schreibzeile-tasten">
        <BeiseiteTaste {...beiseiteProps} />
        {dazuTaste}
        {taste}
      </div>
      {!isStaendig && <FocusText felder={felder} />}
    </div>
  );
}

type Felder = Partial<Record<SchreibFeld, SchreibEingabe | null>>;

/** Ist das Blatt niedrig, rollt es in sich bis zu dem, was unten steht. Die Seite bleibt stehen. */
function scrollAnsEnde(feld: HTMLElement | null | undefined) {
  const inhalt = feld?.closest('.ll-akte-inhalt');
  if (inhalt) inhalt.scrollTop = inhalt.scrollHeight;
}

/**
 * Auf Druck geöffnet, beginnt man im Text; von selbst nimmt die Zeile den Fokus nie. Es steht hinter
 * dem Blatt, dessen Akte den Fokus sonst zuletzt holte.
 */
function FocusText({ felder }: { felder: RefObject<Felder> }): ReactNode {
  useEffect(() => {
    const text = felder.current.text;
    text?.focus({ preventScroll: true });
    scrollAnsEnde(text);
  }, [felder]);
  return null;
}

/** Esc am Knopf und Tab zwischen ihm und der aufgeklappten Zeile, wie bei jedem Blatt. */
function ReihenTasten({
  reihe,
  knopf,
  onSchliessen,
}: {
  reihe: RefObject<HTMLElement | null>;
  knopf: RefObject<HTMLElement | null>;
  onSchliessen: () => void;
}): ReactNode {
  useBlattTasten(reihe, knopf, onSchliessen, false);
  return null;
}
