import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ApiError, fehlerText, isVeraltet } from '../../api/client';
import { EINHEIT_NAME_MAX } from '../../api/eingabegrenzen';
import { bildeEinheit, createEinheitAusVorlage, loadEinheitAusVorlage } from '../../api/einheiten';
import { listeEinheitTypen } from '../../api/einheitTypen';
import { loadEinheitVorlagen } from '../../api/einheitVorlagen';
import { einsatzKeys, globalKeys } from '../../api/queryKeys';
import type { AusVorlageErgebnis, EinsatzAnzeige, ModulFreigaben } from '../../api/types';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { staerkeText } from '../../anzeige/staerke';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
import {
  alleFahrzeuge,
  buildAnfrage,
  deckelGrund,
  gewaehlteZeilen,
  gruendeJeZeile,
  isNameVergeben,
  LEERE_WAHL,
  ohneGesperrteTeile,
  reconcileWahl,
  vorlageSperren,
  type Wahl as VorlageWahl,
} from '../../einheit/ausVorlageKern';
import type { KraefteLage } from '../../kraefte/tafel/useKraefteLage';
import { datenstandAufServeruhr } from '../../offline/serveruhr';
import { kraefteuebersichtPfad } from '../../routing/deeplinks';
import type { PlatzAdresse } from '../../routing/platzAdresse';
import { orderAsTree, vorlagePfad } from '../../stammdaten/einheitVorlagenBaum';
import {
  Angabe,
  Akte,
  Feld,
  Haekchen,
  Klappe,
  Taste,
  useAkteEntwurf,
  Wahl,
  Zustandszeile,
} from '../bausteine';
import { useUmstaende } from '../rahmen/useUmstaende';
import { AkteTeil } from './AkteTeil';
import {
  bildenFolge,
  bildenText,
  buildGruppen,
  findMitkommende,
  gebildetText,
  groessterText,
  reconcileGueltig,
  suggestName,
  type BildenZeile,
} from './bildenKern';
import { readFrisch } from './readFrisch';
import { BildungUngewiss, NichtGesendet, useBilden, type Bildungen } from './useBilden';
import { useFormular } from './useFormular';
import { useReload } from './useReload';
import { besatzungWeg, einheitWeg, fahrzeugWeg, personWeg, type Rueckwege } from './useRueckwege';
import { wahlOptionen } from './wahlOptionen';
import './EinheitBilden.css';

interface EinheitBildenProps {
  einsatz: EinsatzAnzeige;
  freigaben: ModulFreigaben | undefined;
  lage: KraefteLage;
  /** Unter welcher Einheit sie entsteht, wenn jemand aus deren Akte kommt. */
  unter: number | null;
  /** Kommt jemand über „Aus Vorlage“, stehen die Vorlagen gleich offen da. */
  isVorlageOffen: boolean;
  adresse: Pick<PlatzAdresse, 'open'>;
  gesperrt?: string;
  wege: Rueckwege;
  bildungen: Bildungen;
}

/** Was jemand geändert hat; das Übrige folgt der Vorbelegung. */
interface Getippt {
  name?: string;
  typ?: number | null;
  abschnitt?: number | null;
  ueber?: number | null;
}

/** Mehr Zeilen als das stehen erst zugeklappt da, damit die Haupttaste und der Rest zu finden sind. */
const KURZ = 6;

const OHNE_OBEREINHEIT = 'Aus einer Vorlage nur ohne Obereinheit, danach verschieben';
const OHNE_VORLAGE = 'Unter einer Einheit geht es nur ohne Vorlage';
const nichts = async () => undefined;

/** Eine Einheit bilden, mit oder ohne Vorlage, im Seitenplatz neben der Tafel. */
export function EinheitBilden({
  einsatz,
  freigaben,
  lage,
  unter,
  isVorlageOffen,
  adresse,
  gesperrt,
  wege,
  bildungen,
}: EinheitBildenProps) {
  const einsatzId = einsatz.id;
  const { einheiten, abschnitte } = lage.roh;
  const id = useId();
  const queryClient = useQueryClient();
  const reload = useReload(einsatzId);
  const { konventionen } = useAnzeigeKonventionen();
  const { hand } = useUmstaende();
  const { begin, verwerfen } = useAkteEntwurf();
  const { ungewisse, findNeue, drop, bilde, isGeladen } = useBilden(einsatzId, bildungen);

  const [getippt, setGetippt] = useState<Getippt>({});
  const [vorlageId, setVorlageId] = useState<number | null>(null);
  const [rohWahl, setRohWahl] = useState<VorlageWahl>(LEERE_WAHL);
  const [nameFehler, setNameFehler] = useState<string>();
  const [gruende, setGruende] = useState<ReadonlyMap<string, string>>(new Map());
  /** Namen der gesendeten Zeilen: Ein Grund nennt sie, auch wenn die Vorlage sie nicht mehr hat. */
  const [gesendet, setGesendet] = useState<ReadonlyMap<string, string>>(new Map());
  const [ablehnung, setAblehnung] = useState<string>();
  const [ohneAntwort, setOhneAntwort] = useState<{ name: string }>();
  const [laeuft, setLaeuft] = useState(false);
  /** Was gerade gebildet ist: Bleibt das Formular stehen, sendet es dasselbe nicht noch einmal. */
  const [gebildet, setGebildet] = useState<string>();
  /** Hält auch zwischen zwei Drücken vor dem nächsten Bild. */
  const isZu = useRef(false);

  const pfad = kraefteuebersichtPfad(einsatzId);
  const { flaeche, beginSenden, meldeErfolg, meldeAblehnung, track, isUnterwegs } = useFormular({
    ziel: `${pfad}?bilden=${unter === null ? 'neu' : `unter-${unter}`}`,
    hasFehler: nameFehler !== undefined || gruende.size > 0,
  });

  const typen = useQuery({ queryKey: globalKeys.einheitTypen(), queryFn: listeEinheitTypen });
  const vorlagen = useQuery({
    queryKey: globalKeys.einheitVorlagenListe('aktiv'),
    queryFn: () => loadEinheitVorlagen('aktiv'),
  });
  const vorschauAbruf = (von: number) => ({
    queryKey: einsatzKeys.einheitAusVorlage(einsatzId, von),
    queryFn: () => loadEinheitAusVorlage(einsatzId, von),
  });
  const vorschauQuery = useQuery({ ...vorschauAbruf(vorlageId ?? 0), enabled: vorlageId !== null });

  const roh = vorlageId === null ? undefined : vorschauQuery.data;
  const sperren = roh ? vorlageSperren(roh, einsatz, freigaben) : {};
  const vorschau = roh && ohneGesperrteTeile(roh, sperren);
  // Festgehalten, sobald eine Zeile dasteht: Nur so fällt auf, dass sie jemand danach vergeben hat.
  const [abgeglichen, setAbgeglichen] = useState(roh);
  if (vorschau && roh !== abgeglichen) {
    setAbgeglichen(roh);
    setRohWahl(reconcileWahl(rohWahl, vorschau));
  }
  const { wahl, verloren } = vorschau
    ? reconcileGueltig(vorschau, reconcileWahl(rohWahl, vorschau))
    : { wahl: rohWahl, verloren: [] };

  const change = () => {
    setAblehnung(undefined);
    if (gebildet === undefined) return;
    setGebildet(undefined);
    isZu.current = false;
  };
  const type = (neu: Getippt) => {
    setGetippt((alt) => ({ ...alt, ...neu }));
    setNameFehler(undefined);
    change();
  };
  const setZeile = (zeile: BildenZeile, an: boolean) => {
    setRohWahl((alt) => zeile.set(alt, an));
    setGruende((alt) => new Map([...alt].filter(([key]) => key !== zeile.key)));
    change();
  };
  const setZeilen = (zeilen: readonly BildenZeile[], an: boolean) => {
    begin();
    setRohWahl((alt) => zeilen.reduce((w, z) => z.set(w, an), alt));
    change();
  };
  /** Der Vorschlag kommt mit der Wahl der Vorlage und ändert sich danach nicht von selbst. */
  const [vorschlag, setVorschlag] = useState('');
  const chooseVorlage = (neu: number | null) => {
    setVorlageId(neu);
    setRohWahl(LEERE_WAHL);
    setGruende(new Map());
    setNameFehler(undefined);
    const gewaehlt = vorlagen.data?.find((v) => v.id === neu);
    setVorschlag(gewaehlt ? suggestName(gewaehlt.name, einheiten) : '');
    change();
  };

  const ueberId = getippt.ueber === undefined ? unter : getippt.ueber;
  const ueber = einheiten.find((e) => e.id === ueberId);
  const isUeberWeg = ueberId !== null && !ueber && lage.einheitenZustand === 'daten';
  const abschnittId =
    getippt.abschnitt === undefined ? (ueber?.abschnitt_id ?? null) : getippt.abschnitt;
  const name = getippt.name ?? vorschlag;
  const personal = lage.personalZustand === 'daten' ? lage.roh.personal : null;
  const mitkommende = vorschau ? findMitkommende(vorschau, wahl, personal, einheiten) : [];
  const gruppen = vorschau && buildGruppen(vorschau, wahl, mitkommende, einheiten);

  const sachen = [
    ...(ueberId === null ? [] : [einheitWeg(ueberId)]),
    ...(vorschau
      ? [
          ...gewaehlteZeilen(vorschau, wahl).fahrzeuge.flatMap((f) => [
            ...(f.ef_id == null ? [] : [fahrzeugWeg(f.ef_id)]),
            ...(f.einheit_id == null ? [] : [besatzungWeg(f.einheit_id)]),
          ]),
          ...gewaehlteZeilen(vorschau, wahl).personal.flatMap((p) => [
            ...(p.ep_id == null ? [] : [personWeg(p.ep_id)]),
            ...(p.einheit_id == null ? [] : [besatzungWeg(p.einheit_id)]),
          ]),
        ]
      : []),
  ];

  const isVorlageFehlt = vorlageId !== null && !vorschau;
  /** Zuerst, was jede Bildung aufhält, dann, was an dieser fehlt. */
  const neue = ungewisse.map((b) => findNeue(b, einheiten)).find(Boolean);
  const grund =
    gesperrt ??
    (gebildet !== undefined
      ? `„${gebildet}“ ist gebildet`
      : neue
        ? `Erst klären, ob „${neue.name}“ die eigene ist`
        : isUeberWeg
          ? 'Die Obereinheit gibt es nicht mehr'
          : isVorlageFehlt
            ? vorschauQuery.isError
              ? 'Vorlage nicht geladen'
              : 'Vorlage lädt noch'
            : ((vorschau && deckelGrund(vorschau, wahl)) ??
              (sachen.some(wege.isBelegt) && !laeuft
                ? 'Ein eigener Schritt daran läuft noch'
                : undefined)));

  // Der Hinweis steht oben, gedrückt wird unten: Wer gerollt hat, sähe ihn sonst nicht.
  useEffect(() => {
    if (!ohneAntwort) return;
    const hinweise = flaeche.current?.querySelectorAll<HTMLElement>('[data-ungewiss]') ?? [];
    const eigener = [...hinweise].find((h) => h.dataset.ungewiss === ohneAntwort.name);
    // Aufhalten kann das Senden auch eine andere, die noch offen ist.
    (eigener ?? hinweise[0])?.focus();
  }, [ohneAntwort, flaeche]);

  const submit = async () => {
    if (isZu.current || isUnterwegs || grund) return;
    const neuerName = name.trim();
    if (!neuerName || neuerName.length > EINHEIT_NAME_MAX) {
      return setNameFehler(
        neuerName ? `Höchstens ${EINHEIT_NAME_MAX} Zeichen` : 'Ein Name ist nötig',
      );
    }
    isZu.current = true;
    // Unverändert vorbelegt hat noch kein Feld eine Eingabe gemeldet.
    begin();
    beginSenden();
    setNameFehler(undefined);
    setGruende(new Map());
    setAblehnung(undefined);
    setLaeuft(true);
    const eingabe =
      vorschau &&
      buildAnfrage({ vorlageId: vorlageId!, name: neuerName, abschnittId, vorschau, wahl });
    const zeilen = gruppen
      ? [
          ...gruppen.kommtMit.flatMap((k) => k.zeilen),
          ...gruppen.personen,
          ...gruppen.woanders,
          ...gruppen.gehtNicht,
        ]
      : [];
    const namen = new Map(zeilen.map((z) => [z.key, z.name]));
    setGesendet(namen);
    const send = async (): Promise<{ id: number; antwort?: AusVorlageErgebnis }> => {
      if (eingabe) {
        const antwort = await createEinheitAusVorlage(einsatzId, eingabe);
        return { id: antwort.einheit_id, antwort };
      }
      const einheit = await bildeEinheit(einsatzId, {
        name: neuerName,
        typ_id: getippt.typ ?? null,
        abschnitt_id: abschnittId,
        ...(ueberId !== null && { ueber_einheit_id: ueberId }),
      });
      return { id: einheit.id };
    };
    /** Die Vorschau von jetzt, damit neben dem Grund auch der neue Zustand steht. */
    const reloadVorschau = async () => {
      if (vorlageId === null) return false;
      const abruf = vorschauAbruf(vorlageId);
      await queryClient.cancelQueries({ queryKey: abruf.queryKey });
      return readFrisch(queryClient, abruf, new Error()).then(
        () => true,
        () => false,
      );
    };
    try {
      const { neu, isDa } = await track(() =>
        wege.track(sachen, async () => {
          const ergebnis = await bilde(neuerName, send);
          return { neu: ergebnis, isDa: await isGeladen(ergebnis.id) };
        }),
      );
      setGebildet(neuerName);
      meldeErfolg();
      wege.end(einheitWeg(neu.id), gebildetText(neuerName, neu.antwort));
      verwerfen(isDa ? () => adresse.open(`?einheit=${neu.id}`, { ersetzt: true }) : undefined);
    } catch (e) {
      isZu.current = false;
      if (e instanceof BildungUngewiss || e instanceof NichtGesendet) {
        // Was ungewiss ist, steht oben im Formular und geht mit dem neuen Stand mit.
        if (e instanceof NichtGesendet) setAblehnung(e.message);
        setOhneAntwort({ name: neuerName });
        meldeAblehnung(e.message);
        return;
      }
      const isAlt = isVeraltet(e);
      const isStandNeu =
        (isAlt || (e instanceof ApiError && e.zeilen.length > 0)) && (await reloadVorschau());
      const jeZeile = gruendeJeZeile(e);
      setGruende(jeZeile);
      const text = isAlt
        ? `Die Vorlage hat inzwischen jemand geändert${isStandNeu ? ', sie steht jetzt neu da' : ''}`
        : fehlerText(e);
      setAblehnung(`Nichts gebildet: ${text}`);
      const zeilenText = [...jeZeile].map(([key, warum]) => `${namen.get(key) ?? key} ${warum}`);
      meldeAblehnung(
        `„${neuerName}“ nicht gebildet: ${zeilenText.length > 0 ? zeilenText.join(', ') : text}`,
      );
      void reload();
    } finally {
      setLaeuft(false);
    }
  };

  const typName = typen.data?.find((t) => t.id === getippt.typ)?.label;
  const ohneVorlageText = (typ?: string) =>
    `${typ ?? (ueberId === null ? 'Einheit' : 'Untereinheit')} bilden`;
  const isWartend = laeuft || isUnterwegs;
  const isBesatzungOffen =
    personal === null && !!vorschau && alleFahrzeuge(vorschau).some((f) => f.ef_id != null);
  const gezeigt = new Set(
    gruppen
      ? [
          ...gruppen.kommtMit.flatMap((k) => k.zeilen),
          ...gruppen.personen,
          ...gruppen.woanders,
          ...gruppen.gehtNicht,
        ].map((z) => z.key)
      : [],
  );
  const verwaist = [...gruende].filter(([key]) => !gezeigt.has(key));

  const renderZeilen = (zeilen: readonly BildenZeile[]) => (
    <div className="ll-bilden-zeilen">
      {zeilen.map((z) => (
        <Haekchen
          key={z.key}
          name={z.name}
          neben={z.neben || undefined}
          an={z.an}
          gesperrt={z.fest}
          laeuft={laeuft}
          fehler={gruende.get(z.key)}
          onWert={(an) => setZeile(z, an)}
        />
      ))}
    </div>
  );
  const isKurz = (zeilen: number) => hand !== 'handschuh' && zeilen <= KURZ;
  const hasGrund = (zeilen: readonly BildenZeile[]) => zeilen.some((z) => gruende.has(z.key));

  return (
    <Akte
      titel={unter === null ? 'Einheit bilden' : 'Untereinheit bilden'}
      kopf={unter === null ? null : ueber && `unter ${ueber.name}`}
      fuss={
        <>
          {ablehnung && (
            <p className="ll-akte-folge ll-akte-ablehnung" role="alert">
              {ablehnung}
              {verwaist.map(([key, warum]) => (
                <span key={key} className="ll-bilden-verwaist">
                  {gesendet.get(key) ?? 'Eine Zeile'} {warum}
                </span>
              ))}
            </p>
          )}
          {verloren.length > 0 && (
            <p className="ll-akte-folge" role="status">
              Kommt nicht mehr mit: {verloren.join('; ')}
            </p>
          )}
          {!isVorlageFehlt && (
            <p className="ll-akte-folge">{bildenFolge(vorschau, wahl, mitkommende)}</p>
          )}
          <Taste
            haupt
            gesperrt={isWartend ? undefined : grund}
            laeuft={isWartend}
            laeuftText="Wird gespeichert"
            platzText={vorschau && groessterText(vorschau, isBesatzungOffen)}
            kuerzel="Strg+Enter"
            onClick={() => void submit()}
          >
            {vorschau ? bildenText(vorschau, wahl, mitkommende) : ohneVorlageText(typName)}
          </Taste>
        </>
      }
    >
      <div
        ref={flaeche}
        className="ll-formular"
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.repeat || e.defaultPrevented)
            return;
          e.preventDefault();
          void submit();
        }}
      >
        {ungewisse.map((b) => {
          const da = findNeue(b, einheiten);
          const isNeuGeladen = lage.einheitenQuery.dataUpdatedAt > b.seit;
          return (
            <UngewisserHinweis
              key={b.name}
              name={b.name}
              text={
                da
                  ? `Auf „${b.name} bilden“ kam keine Antwort. Jetzt gibt es „${da.name}“, vorher stand sie nicht da. Ist es die eigene, sind die Eingaben hier erledigt.`
                  : `Auf „${b.name} bilden“ kam keine Antwort, ob es sie gibt, ist ungewiss.${
                      isNeuGeladen
                        ? ` Um ${zeitKurz(datenstandAufServeruhr(lage.einheitenQuery.dataUpdatedAt), konventionen)} gab es sie nicht.`
                        : ''
                    }`
              }
            >
              {da && (
                <>
                  <Taste onClick={() => adresse.open(`?einheit=${da.id}`)}>
                    „{da.name}“ öffnen
                  </Taste>
                  <Taste
                    laeuft={isWartend}
                    onClick={() => {
                      drop((x) => x === b);
                      meldeErfolg();
                      verwerfen(() => adresse.open(`?einheit=${da.id}`, { ersetzt: true }));
                    }}
                  >
                    Ist die eigene
                  </Taste>
                </>
              )}
              {/* Ohne ihn sendete der nächste Druck, ohne vorher nachzusehen. */}
              <Taste
                gesperrt={da || isNeuGeladen ? undefined : 'Erst mit neuem Stand der Einheiten'}
                laeuft={isWartend}
                onClick={() => drop((x) => x === b)}
              >
                {da ? 'Ist eine andere' : 'Hinweis schließen'}
              </Taste>
            </UngewisserHinweis>
          );
        })}

        <VorlageTeil
          vorlagen={vorlagen}
          wert={vorlageId}
          gesperrt={ueberId === null ? undefined : OHNE_VORLAGE}
          offen={isVorlageOffen}
          laeuft={laeuft}
          onWahl={chooseVorlage}
        />
        <div>
          <Feld
            name="Name"
            wert={name}
            onWert={(neu) => type({ name: neu })}
            onUebernehmen={() => void submit()}
            laeuft={laeuft}
            fehler={nameFehler}
            hinweis={isNameVergeben(name, einheiten) ? `${id}-name` : undefined}
          />
          {isNameVergeben(name, einheiten) && (
            <p id={`${id}-name`} className="ll-akte-satz">
              „{name.trim()}“ gibt es schon.
            </p>
          )}
        </div>
        {vorlageId !== null ? (
          <Angabe
            name="Typ"
            wert={vorlagen.data?.find((v) => v.id === vorlageId)?.typ_label ?? ''}
            gesperrt="Kommt aus der Vorlage"
            onUebernehmen={nichts}
          />
        ) : typen.isError ? (
          <Zustandszeile zustand="nichtGeladen" text="Typen" />
        ) : (
          <Klappe titel="Typ" zusatz={typName ?? 'ohne Typ'}>
            <Wahl
              name="Einheitstyp"
              wert={getippt.typ ?? null}
              optionen={wahlOptionen<number | null>([
                { value: null, label: 'ohne Typ' },
                ...(typen.data ?? []).map((t) => ({ value: t.id, label: t.label })),
              ])}
              laeuft={laeuft}
              onWahl={(typ) => type({ typ })}
            />
          </Klappe>
        )}
        {lage.abschnitteZustand === 'daten' ? (
          <Klappe
            titel="Abschnitt"
            zusatz={abschnitte.find((a) => a.id === abschnittId)?.name ?? 'ohne Abschnitt'}
          >
            <Wahl
              name="Einsatzabschnitt"
              wert={abschnittId}
              optionen={wahlOptionen<number | null>([
                { value: null, label: 'ohne Abschnitt' },
                ...abschnitte.map((a) => ({ value: a.id, label: a.name })),
              ])}
              laeuft={laeuft}
              onWahl={(abschnitt) => type({ abschnitt })}
            />
          </Klappe>
        ) : (
          <Zustandszeile
            zustand={
              lage.abschnitteZustand === 'laden'
                ? 'laedt'
                : lage.abschnitteZustand === 'fehler'
                  ? 'nichtGeladen'
                  : 'keineFreigabe'
            }
            text="Einsatzabschnitte"
          />
        )}
        {vorlageId !== null ? (
          <Angabe
            name="Unterstellt"
            wert="keiner Einheit"
            gesperrt={OHNE_OBEREINHEIT}
            onUebernehmen={nichts}
          />
        ) : (
          einheiten.length > 0 && (
            <Klappe
              titel="Unterstellt"
              zusatz={ueber?.name ?? (isUeberWeg ? 'gibt es nicht mehr' : 'keiner Einheit')}
              offen={isUeberWeg}
            >
              <Wahl
                name="Obereinheit"
                wert={ueberId}
                optionen={wahlOptionen<number | null>([
                  { value: null, label: 'keiner Einheit' },
                  ...einheiten.map((e) => ({ value: e.id, label: e.name })),
                ])}
                laeuft={laeuft}
                onWahl={(neu) => type({ ueber: neu })}
              />
            </Klappe>
          )
        )}

        {isVorlageFehlt &&
          (vorschauQuery.isError ? (
            <div className="ll-kraefte-zeile">
              <Zustandszeile zustand="nichtGeladen" text="Vorlage" />
              <Taste laeuft={vorschauQuery.isFetching} onClick={() => void vorschauQuery.refetch()}>
                Noch einmal laden
              </Taste>
              <Taste onClick={() => chooseVorlage(null)}>Ohne Vorlage bilden</Taste>
            </div>
          ) : (
            <Zustandszeile zustand="laedt" text="Vorlage" />
          ))}
        {gruppen && (
          <>
            <AkteTeil
              titel="Kommt mit"
              taste={
                <AlleTaste
                  zeilen={gruppen.kommtMit.flatMap((k) => k.zeilen)}
                  laeuft={laeuft}
                  onSet={setZeilen}
                  alle="alle"
                />
              }
            >
              {gruppen.kommtMit.map((k, i) => {
                const an = k.zeilen.filter((z) => z.an).length;
                const isKlein = gruppen.kommtMit.flatMap((x) => x.zeilen).length <= KURZ;
                const kopf = [
                  k.isNameVergeben && 'gibt es schon',
                  k.name !== k.typ && k.typ,
                  k.soll && `Soll\u00a0${staerkeText(k.soll)}`,
                  k.zeilen.length > 0 && `${an} von ${k.zeilen.length}`,
                ];
                const zusatz = kopf.filter(Boolean).join(', ');
                return k.zeilen.length > 0 ? (
                  <Klappe
                    key={k.id}
                    titel={k.name}
                    zusatz={zusatz}
                    offen={hasGrund(k.zeilen) || (hand !== 'handschuh' && (i === 0 || isKlein))}
                  >
                    {renderZeilen(k.zeilen)}
                  </Klappe>
                ) : (
                  <p key={k.id} className="ll-akte-satz">
                    <strong>{k.name}</strong>
                    {zusatz && <span className="ll-akte-neben">, {zusatz}</span>}
                  </p>
                );
              })}
              {(['fahrzeuge', 'material'] as const).map(
                (teil) =>
                  sperren[teil] && (
                    <p key={teil} className="ll-akte-satz ll-akte-neben">
                      {teil === 'fahrzeuge' ? 'Fahrzeuge' : 'Material'} der Vorlage kommt nicht mit:{' '}
                      {sperren[teil]}
                    </p>
                  ),
              )}
            </AkteTeil>
            {(gruppen.personen.length > 0 || sperren.personal) && (
              <AkteTeil
                titel="Wer ist wirklich dabei?"
                taste={
                  <AlleTaste
                    zeilen={gruppen.personen}
                    laeuft={laeuft}
                    onSet={setZeilen}
                    alle={`alle ${gruppen.personen.filter((z) => !z.fest).length} übernehmen`}
                  />
                }
              >
                {sperren.personal ? (
                  <p className="ll-akte-satz ll-akte-neben">
                    Personen der Vorlage kommen nicht mit: {sperren.personal}
                  </p>
                ) : (
                  <Klappe
                    titel="In der Vorlage"
                    zahl={gruppen.personen.length}
                    zusatz={`${gruppen.personen.filter((z) => z.an).length} dabei`}
                    offen={hasGrund(gruppen.personen) || isKurz(gruppen.personen.length)}
                  >
                    {renderZeilen(gruppen.personen)}
                  </Klappe>
                )}
              </AkteTeil>
            )}
            {gruppen.woanders.length > 0 && (
              <Klappe
                titel="Schon woanders eingesetzt"
                zahl={gruppen.woanders.length}
                zusatz={`${gruppen.woanders.filter((z) => z.an).length} dabei`}
                offen={hasGrund(gruppen.woanders) || isKurz(gruppen.woanders.length)}
              >
                {renderZeilen(gruppen.woanders)}
              </Klappe>
            )}
            {gruppen.gehtNicht.length > 0 && (
              <Klappe
                titel="Geht nicht"
                zahl={gruppen.gehtNicht.length}
                offen={hasGrund(gruppen.gehtNicht) || isKurz(gruppen.gehtNicht.length)}
              >
                <ul className="ll-akte-liste">
                  {gruppen.gehtNicht.map((z) => (
                    <li key={z.key}>
                      {z.name}, {z.neben}
                    </li>
                  ))}
                </ul>
              </Klappe>
            )}
          </>
        )}
      </div>
    </Akte>
  );
}

/** Was nach einer verlorenen Antwort offen ist, mit dem, was sich daraus tun lässt. */
function UngewisserHinweis({
  name,
  text,
  children,
}: {
  name: string;
  text: string;
  children: ReactNode;
}) {
  return (
    <div className="ll-akte-hinweise">
      <p role="alert" className="ll-akte-satz ll-akte-ablehnung" data-ungewiss={name} tabIndex={-1}>
        {text}
      </p>
      <div className="ll-akte-reihe">{children}</div>
    </div>
  );
}

/** Setzt oder nimmt alle Zeilen einer Gruppe; an derselben Stelle steht danach das Gegenteil. */
function AlleTaste({
  zeilen,
  alle,
  laeuft,
  onSet,
}: {
  zeilen: readonly BildenZeile[];
  alle: string;
  laeuft: boolean;
  onSet: (zeilen: readonly BildenZeile[], an: boolean) => void;
}) {
  const offene = zeilen.filter((z) => !z.fest);
  if (offene.length < 2) return null;
  const isAlle = offene.every((z) => z.an);
  return (
    <Taste laeuft={laeuft} platzText={alle} onClick={() => onSet(offene, !isAlle)}>
      {isAlle ? 'keine' : alle}
    </Taste>
  );
}

/** Aus welcher Vorlage. Ohne eine im Bestand entfällt die Frage; lädt sie nicht, geht es ohne weiter. */
function VorlageTeil({
  vorlagen,
  wert,
  gesperrt,
  offen,
  laeuft,
  onWahl,
}: {
  vorlagen: {
    data: Awaited<ReturnType<typeof loadEinheitVorlagen>> | undefined;
    isError: boolean;
    isFetching: boolean;
    refetch: () => unknown;
  };
  wert: number | null;
  gesperrt?: string;
  offen: boolean;
  laeuft: boolean;
  onWahl: (id: number | null) => void;
}) {
  const { data } = vorlagen;
  if (gesperrt)
    return data?.length === 0 ? null : (
      <Angabe name="Vorlage" wert="ohne Vorlage" gesperrt={gesperrt} onUebernehmen={nichts} />
    );
  if (!data)
    return vorlagen.isError ? (
      <div className="ll-kraefte-zeile">
        <Zustandszeile zustand="nichtGeladen" text="Vorlagen" />
        <Taste laeuft={vorlagen.isFetching} onClick={() => void vorlagen.refetch()}>
          Noch einmal laden
        </Taste>
        <span>Ohne Vorlage geht es weiter.</span>
      </div>
    ) : (
      <Zustandszeile zustand="laedt" text="Vorlagen" />
    );
  if (data.length === 0) return null;
  const optionen = wahlOptionen<number | null>([
    { value: null, label: 'ohne Vorlage' },
    ...orderAsTree(data).map(({ vorlage: v }) => ({
      value: v.id,
      label: `${vorlagePfad(data, v)}${v.ist_demo ? ' (Demo)' : ''}`,
    })),
  ]);
  return (
    <Klappe titel="Vorlage" zusatz={optionen.find((o) => o.wert === wert)?.text} offen={offen}>
      <Wahl name="Aus Vorlage" wert={wert} optionen={optionen} laeuft={laeuft} onWahl={onWahl} />
    </Klappe>
  );
}
