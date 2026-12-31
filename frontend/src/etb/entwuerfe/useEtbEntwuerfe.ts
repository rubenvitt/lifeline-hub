import { useCallback, useEffect, useRef, useState } from 'react';
import type { EntwurfWerte, EntwurfZustand, EtbEntwurf } from './entwurfModell';
import { buildBerichtigung, isBehaltenswert, werteZuPatch } from './entwurfModell';
import {
  ENTWURF_ANGELEGT_EREIGNIS,
  ENTWURF_ERSETZT_EREIGNIS,
  ZUSTAND_EREIGNIS,
  aktivSchluessel,
  entwuerfeLaden,
  entwurfEntfernen,
  entwurfSpeichern,
  patchZustand,
} from './entwurfStore';
import { beginUnterwegs, isUnterwegs } from './unterwegs';
import type { EtbTyp } from '../../api/types';
import type { MetadatenWerte } from '../schnellerfassungModell';
import { neueClientId } from '../../offline/clientId';
import { sicherLesen, sicherSchreiben } from '../../lib/sichererSpeicher';
import { aktuelleKontoAnlage, aktuelleSpeicherKennung } from '../../auth/identitaet';

/**
 * Ein neuer, leerer Entwurf. Er trägt keine Von/An-Vorbelegung (LFH-894, design.md D2/D3): der
 * Standard-Rufname kommt erst beim Anzeigen und Absenden hinzu, der Entwurf hält nur, was die
 * Person ausdrücklich gesetzt hat. Damit entfiel auch die Marke `an_vorbelegung_geprueft`
 * (LFH-461); ältere Entwürfe tragen sie noch, sie wird nicht mehr gelesen.
 */
function leererEntwurf(
  benutzerId: number,
  einsatzId: number,
  metadaten: MetadatenWerte = {},
  typ: EtbTyp = 'meldung',
): EtbEntwurf {
  const jetzt = new Date().toISOString();
  return {
    id: neueClientId(),
    benutzer_id: benutzerId,
    einsatz_id: einsatzId,
    ...werteZuPatch({ inhalt: '', typ, metadaten }),
    erstellt_at: jetzt,
    geaendert_at: jetzt,
  };
}

/**
 * Protokolliert einen Plattenfehler eines Schreibauftrags, statt ihn unbehandelt zu lassen
 * (LLH-1152). Der Auftrag steht vor dem ersten `await` schon im Vorlauf, `entwuerfeLaden` holt
 * ihn beim nächsten Laden nach (LFH-521). Ein Hinweis an der Leiste unterbleibt: die Aufträge
 * fallen je Tastendruck an, und der Vorlauf hält die Fassung ohnehin.
 */
function plattenfehler(was: string) {
  return (fehler: unknown) => console.warn(`ETB-Entwürfe: ${was}`, fehler);
}

/**
 * Der Aufrufer montiert je Einsatz neu (key=einsatzId). `benutzerId` ist die angemeldete Person
 * (LFH-767): Sie sieht und schreibt nur ihre eigenen Entwürfe. Ohne Person lädt und speichert
 * der Hook nichts — `RequireAuth` lässt die Seite dann ohnehin nicht zu.
 *
 * `mitBerichtigungen` setzt nur die Schreibzeile der Lebenslinie. Die Reiter des ETB kennen den Bezug
 * nicht und sendeten eine Berichtigung ohne ihn; für sie gibt es solche Entwürfe nicht.
 *
 * Was schon hinausgeht (`unterwegs.ts`), liefert er mit, macht es aber nie zum aktiven Entwurf und nimmt
 * keine Änderung daran an. Der Aufrufer zeigt es nicht.
 */
export function useEtbEntwuerfe(
  benutzerId: number | null,
  einsatzId: number,
  { mitBerichtigungen = false }: { mitBerichtigungen?: boolean } = {},
) {
  const [entwuerfe, setEntwuerfe] = useState<EtbEntwurf[]>([]);
  const [aktiverId, setAktiverId] = useState<string | null>(null);
  /** Grund, aus dem das letzte Schließen den Entwurf nicht aus dem Gerätespeicher bekam (LFH-1139). */
  const [schliessFehler, setSchliessFehler] = useState<unknown>(null);
  const initialisiert = useRef(false);
  // Spiegel des aktuellen State, damit Callbacks den Bestand lesen können, ohne ihn im
  // setEntwuerfe-Updater zu berechnen (der bliebe sonst seiteneffektbehaftet). Render-Phase-
  // Zuweisung ist idempotent (StrictMode-Doppelrender unkritisch).
  const entwuerfeRef = useRef<EtbEntwurf[]>(entwuerfe);
  entwuerfeRef.current = entwuerfe;
  /**
   * Was dieses Fenster schon gespeichert vorfand oder selbst gespeichert hat. Fehlt so ein Entwurf auf der
   * Platte, hat ihn ein anderes Fenster gesendet; ein neuer dagegen war dort noch nie.
   */
  const aufPlatte = useRef(new Set<string>());

  useEffect(() => {
    if (initialisiert.current || benutzerId === null) return;
    let abgebrochen = false;
    void (async () => {
      const alle = await entwuerfeLaden(
        benutzerId,
        einsatzId,
        aktuelleSpeicherKennung(),
        aktuelleKontoAnlage(),
      );
      const geladen = mitBerichtigungen ? alle : alle.filter((e) => !e.berichtigt);
      if (abgebrochen || initialisiert.current) return;
      initialisiert.current = true;
      for (const e of geladen) aufPlatte.current.add(e.id);
      const gemerkt = sicherLesen(aktivSchluessel(benutzerId, einsatzId));
      const offen = geladen.filter((e) => !isUnterwegs(e.id));
      const start =
        offen.find((e) => e.id === gemerkt) ??
        // Beiseite liegt nur für die Schreibzeile etwas; die Reiter zeigen alles nebeneinander.
        offen.find((e) => !mitBerichtigungen || !e.beiseite) ??
        leererEntwurf(benutzerId, einsatzId);
      setEntwuerfe(geladen.includes(start) ? geladen : [...geladen, start]);
      setAktiverId(start.id);
    })();
    return () => {
      abgebrochen = true;
    };
  }, [benutzerId, einsatzId, mitBerichtigungen]);

  // Ein Entwurf von außen (LLH-1492, „Neu erfassen“ eines abgelehnten Antrags): die offene
  // Erfassung nimmt ihn auf und zeigt ihn, statt erst beim nächsten Laden.
  useEffect(() => {
    if (benutzerId === null) return;
    const listener = (e: Event) => {
      const neu = (e as CustomEvent<EtbEntwurf>).detail;
      if (neu?.benutzer_id !== benutzerId || neu.einsatz_id !== einsatzId) return;
      aufPlatte.current.add(neu.id);
      setEntwuerfe((prev) => (prev.some((x) => x.id === neu.id) ? prev : [...prev, neu]));
      setAktiverId(neu.id);
    };
    window.addEventListener(ENTWURF_ANGELEGT_EREIGNIS, listener);
    return () => window.removeEventListener(ENTWURF_ANGELEGT_EREIGNIS, listener);
  }, [benutzerId, einsatzId]);

  // Nach einer 409 hat der Entwurf eine neue id. Gesendet haben kann ihn eine Fläche, die es nicht mehr
  // gibt: Die Schreibzeile verschwindet auf Seiten ohne sie.
  useEffect(() => {
    const listener = (e: Event) => {
      const { alt, neu } = (e as CustomEvent<{ alt: string; neu: EtbEntwurf }>).detail;
      if (aufPlatte.current.delete(alt)) aufPlatte.current.add(neu.id);
      setEntwuerfe((prev) => prev.map((x) => (x.id === alt ? neu : x)));
      setAktiverId((aktuell) => {
        if (aktuell !== alt) return aktuell;
        sicherSchreiben(aktivSchluessel(neu.benutzer_id, neu.einsatz_id), neu.id);
        return neu.id;
      });
    };
    window.addEventListener(ENTWURF_ERSETZT_EREIGNIS, listener);
    return () => window.removeEventListener(ENTWURF_ERSETZT_EREIGNIS, listener);
  }, []);

  /** Ändert, was neben den Werten am Entwurf steht, auch zweimal vor dem nächsten Rendern. */
  const applyZustand = useCallback((id: string, patch: Partial<EntwurfZustand>) => {
    entwuerfeRef.current = entwuerfeRef.current.map((e) => (e.id === id ? { ...e, ...patch } : e));
    setEntwuerfe((prev) => prev.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  }, []);
  // Auch hier kann eine Fläche geändert haben, die es nicht mehr gibt: Eine Datei ist oben, während das
  // ETB schon offen ist.
  useEffect(() => {
    const listener = (e: Event) => {
      const { id, patch } = (e as CustomEvent<{ id: string; patch: Partial<EntwurfZustand> }>)
        .detail;
      applyZustand(id, patch);
    };
    window.addEventListener(ZUSTAND_EREIGNIS, listener);
    return () => window.removeEventListener(ZUSTAND_EREIGNIS, listener);
  }, [applyZustand]);

  const aktivenSetzen = useCallback(
    (id: string) => {
      setAktiverId(id);
      if (benutzerId !== null) sicherSchreiben(aktivSchluessel(benutzerId, einsatzId), id);
    },
    [benutzerId, einsatzId],
  );

  const neuerEntwurf = useCallback(
    /** `typ`: mit „Werte behalten“ der eben gesendete (LLH-1112), sonst „Meldung“. */
    (metadaten: MetadatenWerte = {}, typ: EtbTyp = 'meldung') => {
      if (benutzerId === null) return;
      const leer = leererEntwurf(benutzerId, einsatzId, metadaten, typ);
      setEntwuerfe((prev) => [...prev, leer]);
      aktivenSetzen(leer.id);
    },
    [benutzerId, einsatzId, aktivenSetzen],
  );

  /** Beginnt die Berichtigung eines Eintrags. Sie liegt gleich auf der Platte, wie ihr Text im Feld. */
  const addBerichtigung = useCallback(
    (eintrag: Parameters<typeof buildBerichtigung>[0]) => {
      if (benutzerId === null) return;
      const neu = { ...leererEntwurf(benutzerId, einsatzId), ...buildBerichtigung(eintrag) };
      aufPlatte.current.add(neu.id);
      setEntwuerfe((prev) => [...prev, neu]);
      aktivenSetzen(neu.id);
      void entwurfSpeichern(neu).catch(plattenfehler('Berichtigung ließ sich nicht speichern'));
    },
    [benutzerId, einsatzId, aktivenSetzen],
  );

  /**
   * Ändert, was neben den Werten am Entwurf steht. Das macht ihn nicht jünger und fasst den Wortlaut auf
   * der Platte nicht an (`patchZustand`).
   */
  const changeZustand = useCallback(
    (id: string, patch: Partial<EntwurfZustand>) => {
      // Selbst angewandt, nicht nur über das Ereignis: Eine abgehängte Fläche hört es nicht mehr, und
      // aus ihrem Stand entsteht nach einer 409 der Entwurf mit der neuen id.
      applyZustand(id, patch);
      const neu = entwuerfeRef.current.find((e) => e.id === id);
      if (!neu) return;
      const isNeu = !aufPlatte.current.has(id);
      if (isBehaltenswert(neu)) aufPlatte.current.add(id);
      else aufPlatte.current.delete(id);
      void patchZustand(id, patch, isNeu ? neu : undefined).catch(
        plattenfehler('Entwurf ließ sich nicht speichern'),
      );
    },
    [applyZustand],
  );
  const setBeiseite = useCallback(
    (id: string, beiseite: NonNullable<EtbEntwurf['beiseite']> | null) =>
      changeZustand(id, { beiseite }),
    [changeZustand],
  );
  /** Merkt dem Entwurf seine Dateien an (`toZustand` in `useEntwurfsDateien.ts`). */
  const setDateien = useCallback(
    (id: string, stand: Pick<EntwurfZustand, 'datei_namen' | 'hochgeladen'>) => {
      const read = (e?: typeof stand) =>
        JSON.stringify([e?.datei_namen ?? [], e?.hochgeladen ?? []]);
      const bestand = entwuerfeRef.current.find((e) => e.id === id);
      // Unverändert (eine Ablehnung ohne Dateien) entsteht kein Schreibauftrag, der andere aufhielte.
      if (read(bestand) !== read(stand)) changeZustand(id, stand);
    },
    [changeZustand],
  );

  /** Ein geleerter Entwurf fällt weg, außer er trägt noch Dateien oder ist eine Berichtigung. */
  const entwurfAktualisieren = useCallback((id: string, werte: EntwurfWerte) => {
    if (isUnterwegs(id)) return;
    const patch = werteZuPatch(werte);
    const geaendert_at = new Date().toISOString();
    const bestand = entwuerfeRef.current.find((e) => e.id === id);
    setEntwuerfe((prev) => prev.map((e) => (e.id === id ? { ...e, ...patch, geaendert_at } : e)));
    // Persistenz NACH dem seiteneffektfreien Updater. Der nächste Zustand wird aus Bestand +
    // patch gebildet und hängt nicht vom Updater-Ergebnis ab (id/einsatz_id/erstellt_at sind über
    // die Lebensdauer konstant). So läuft der Write unter React.StrictMode genau einmal (LFH-216).
    if (!bestand) return;
    const neu = { ...bestand, ...patch, geaendert_at };
    if (isBehaltenswert(neu)) {
      aufPlatte.current.add(id);
      void entwurfSpeichern(neu).catch(plattenfehler('Entwurf ließ sich nicht speichern'));
    } else {
      aufPlatte.current.delete(id);
      void entwurfEntfernen(id).catch(plattenfehler('Entwurf ließ sich nicht entfernen'));
    }
  }, []);

  /**
   * Gibt einem Entwurf eine NEUE id, Inhalt unverändert. Die Entwurfs-id ist die client_id;
   * steht sie schon für einen anderen Eintrag (409, zweiter Browser-Tab), käme der Entwurf mit
   * ihr nie mehr durch. `isSchonImEtb` merkt ihm an, dass es diesen anderen Eintrag gibt. Liefert die
   * neue id gleich, ohne auf die Platte zu warten: Dateien und Grund ziehen im selben Zug um. `null`,
   * wenn es den Entwurf nicht (mehr) gibt.
   */
  const entwurfNeuAusweisen = useCallback((id: string, isSchonImEtb = false): string | null => {
    const bestand = entwuerfeRef.current.find((e) => e.id === id);
    if (!bestand) return null;
    const neu: EtbEntwurf = {
      ...bestand,
      ...(isSchonImEtb ? { schon_im_etb: true } : {}),
      id: neueClientId(),
      geaendert_at: new Date().toISOString(),
    };
    window.dispatchEvent(new CustomEvent(ENTWURF_ERSETZT_EREIGNIS, { detail: { alt: id, neu } }));
    // Erst die neue Fassung, dann die alte entfernen (LLH-1152). Andersherum ließe ein
    // Plattenfehler beim Entfernen das Speichern ausfallen, und der Vorlauf der alten id
    // (`null`) löschte beim nächsten Laden die einzige Fassung. Ein Fehler wirft hier nicht:
    // der Aufrufer wirft die 409 weiter, und sie bleibt der Grund an der Erfassung.
    void entwurfSpeichern(neu).then(
      () =>
        entwurfEntfernen(id).catch(
          plattenfehler('alte Fassung des neu ausgewiesenen Entwurfs ließ sich nicht entfernen'),
        ),
      // Die alte Fassung bleibt auf der Platte: lieber ein doppelter Reiter nach dem nächsten
      // Laden als ein verlorener Wortlaut, falls auch der Vorlauf nicht schreiben konnte.
      plattenfehler('neu ausgewiesener Entwurf ließ sich nicht speichern'),
    );
    return neu.id;
  }, []);

  const entwurfSchliessen = useCallback(
    /**
     * `typ`: Typ des Folgeentwurfs, falls ein neuer entsteht — mit „Werte behalten“ der eben
     * erfasste (LLH-1112), sonst „Meldung“.
     */
    async (id: string, metadaten: MetadatenWerte = {}, typ: EtbTyp = 'meldung') => {
      if (benutzerId === null) return;
      // Ab jetzt zeigt und ändert ihn keine Fläche mehr, auch bevor die Platte fertig ist.
      beginUnterwegs(id);
      setSchliessFehler(null);
      // Scheitert das Entfernen, schließt der Reiter trotzdem (LFH-1139): `entwurfEntfernen` hat
      // den Auftrag vor dem ersten `await` im Vorlauf vermerkt, `entwuerfeLaden` holt ihn beim
      // nächsten Laden nach (LFH-521). Ein offen gebliebener Reiter zeigte dagegen einen Entwurf,
      // den die Person verworfen oder schon gesendet hat. Der Grund steht an der Entwurfsleiste;
      // gefangen wird hier, weil die Aufrufer mit `void` rufen.
      try {
        await entwurfEntfernen(id);
      } catch (fehler) {
        console.warn(
          'ETB-Entwürfe: Entwurf ließ sich nicht aus dem Gerätespeicher entfernen',
          fehler,
        );
        setSchliessFehler(fehler);
      }
      // leer EINMAL außerhalb der Updater erzeugen (stabile Id): unter React.StrictMode laufen
      // Updater doppelt, eine darin erzeugte randomUUID divergierte zwischen entwuerfe und
      // aktiverId (LFH-214). Beide Setter bleiben FUNKTIONAL (lesen den frisch committeten State)
      // und sind damit immun gegen Änderungen während des vorausgehenden await — ein
      // Closure-Snapshot ließe einen Zombie-Tab zurück.
      const leer = leererEntwurf(benutzerId, einsatzId, metadaten, typ);
      let naechster = leer.id;
      setEntwuerfe((prev) => {
        const rest = prev.filter((e) => e.id !== id);
        // Mit einem, der gerade hinausgeht, geht es nicht weiter.
        const offen = rest.filter((e) => !isUnterwegs(e.id));
        naechster = (offen[offen.length - 1] ?? leer).id;
        return offen.length === 0 ? [...rest, leer] : rest;
      });
      setAktiverId((aktuell) => {
        if (aktuell !== id) return aktuell; // nicht-aktiven Tab geschlossen → aktiven behalten
        // aktiven Tab geschlossen → auf den letzten der neuen Liste wechseln.
        sicherSchreiben(aktivSchluessel(benutzerId, einsatzId), naechster);
        return naechster;
      });
    },
    [benutzerId, einsatzId],
  );

  const schliessFehlerVerwerfen = useCallback(() => setSchliessFehler(null), []);

  return {
    entwuerfe,
    aktiverId,
    neuerEntwurf,
    addBerichtigung,
    setBeiseite,
    setDateien,
    entwurfSchliessen,
    schliessFehler,
    schliessFehlerVerwerfen,
    entwurfAktualisieren,
    entwurfNeuAusweisen,
    aktivenSetzen,
  };
}
