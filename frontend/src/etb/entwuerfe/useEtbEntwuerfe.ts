import { useCallback, useEffect, useRef, useState } from 'react';
import type { EntwurfWerte, EtbEntwurf } from './entwurfModell';
import { buildBerichtigung, isBegonnen, istLeer, werteZuPatch } from './entwurfModell';
import {
  ENTWURF_ANGELEGT_EREIGNIS,
  ENTWURF_ERSETZT_EREIGNIS,
  aktivSchluessel,
  entwuerfeLaden,
  entwurfEntfernen,
  entwurfSpeichern,
} from './entwurfStore';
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
 */
export function useEtbEntwuerfe(
  benutzerId: number | null,
  einsatzId: number,
  {
    mitBerichtigungen = false,
    isAbgegeben,
  }: {
    mitBerichtigungen?: boolean;
    /** Ist dieser Entwurf schon auf dem Weg zum Server? Mit ihm beginnt die Fläche dann nicht. */
    isAbgegeben?: (id: string) => boolean;
  } = {},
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
  const isAbgegebenRef = useRef(isAbgegeben);
  isAbgegebenRef.current = isAbgegeben;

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
      const gemerkt = sicherLesen(aktivSchluessel(benutzerId, einsatzId));
      const offen = geladen.filter((e) => !isAbgegebenRef.current?.(e.id));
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
      setEntwuerfe((prev) => [...prev, neu]);
      aktivenSetzen(neu.id);
      void entwurfSpeichern(neu).catch(plattenfehler('Berichtigung ließ sich nicht speichern'));
    },
    [benutzerId, einsatzId, aktivenSetzen],
  );

  /** Ändert, was neben den Werten am Entwurf steht. Das macht ihn nicht jünger. */
  const patchEntwurf = useCallback(
    (id: string, patch: Pick<EtbEntwurf, 'beiseite'> | Pick<EtbEntwurf, 'datei_namen'>) => {
      const bestand = entwuerfeRef.current.find((e) => e.id === id);
      if (!bestand) return;
      const neu = { ...bestand, ...patch };
      // Eine zweite Änderung vor dem nächsten Rendern baut darauf auf.
      entwuerfeRef.current = entwuerfeRef.current.map((e) => (e.id === id ? neu : e));
      setEntwuerfe((prev) => prev.map((e) => (e.id === id ? { ...e, ...patch } : e)));
      void (
        isBegonnen(neu) || neu.datei_namen?.length ? entwurfSpeichern(neu) : entwurfEntfernen(id)
      ).catch(plattenfehler('Entwurf ließ sich nicht speichern'));
    },
    [],
  );
  const setBeiseite = useCallback(
    (id: string, beiseite: NonNullable<EtbEntwurf['beiseite']> | null) =>
      patchEntwurf(id, { beiseite }),
    [patchEntwurf],
  );
  const setDateiNamen = useCallback(
    (id: string, datei_namen: string[]) => patchEntwurf(id, { datei_namen }),
    [patchEntwurf],
  );

  /**
   * `festhalten`: der Entwurf trägt gewählte Dateien (LFH-748). Dann wird auch ein geleerter
   * Stand gespeichert statt entfernt — sonst fehlte seine id nach dem nächsten Remount der
   * Reiter (Berichtigung), und die Dateien hingen an keinem Entwurf mehr.
   */
  const entwurfAktualisieren = useCallback(
    (id: string, werte: EntwurfWerte, { festhalten = false }: { festhalten?: boolean } = {}) => {
      const patch = werteZuPatch(werte);
      const geaendert_at = new Date().toISOString();
      const bestand = entwuerfeRef.current.find((e) => e.id === id);
      setEntwuerfe((prev) => prev.map((e) => (e.id === id ? { ...e, ...patch, geaendert_at } : e)));
      // Persistenz NACH dem seiteneffektfreien Updater. Der nächste Zustand wird aus Bestand +
      // patch gebildet und hängt nicht vom Updater-Ergebnis ab (id/einsatz_id/erstellt_at sind über
      // die Lebensdauer konstant). So läuft der Write unter React.StrictMode genau einmal (LFH-216).
      if (!bestand) return;
      if (istLeer(werte) && !festhalten && !bestand.berichtigt) {
        void entwurfEntfernen(id).catch(plattenfehler('Entwurf ließ sich nicht entfernen'));
      } else {
        void entwurfSpeichern({ ...bestand, ...patch, geaendert_at }).catch(
          plattenfehler('Entwurf ließ sich nicht speichern'),
        );
      }
    },
    [],
  );

  /**
   * Sichert einen Entwurf auch ohne Wert: trägt er gewählte Dateien, muss seine id einen Remount
   * der Reiter überleben (Berichtigung), sonst hingen die Dateien an keinem Entwurf mehr. Ein
   * leerer Entwurf entfällt beim nächsten leeren Aktualisieren.
   */
  const entwurfFesthalten = useCallback((id: string) => {
    const bestand = entwuerfeRef.current.find((e) => e.id === id);
    if (bestand) {
      void entwurfSpeichern(bestand).catch(plattenfehler('Entwurf ließ sich nicht festhalten'));
    }
  }, []);

  /**
   * Gibt einem Entwurf eine NEUE id, Inhalt unverändert. Die Entwurfs-id ist die client_id;
   * steht sie schon für einen anderen Eintrag (409, zweiter Browser-Tab), käme der Entwurf mit
   * ihr nie mehr durch. Liefert die neue id, oder `null`, wenn es den Entwurf nicht (mehr) gibt.
   */
  const entwurfNeuAusweisen = useCallback(async (id: string): Promise<string | null> => {
    const bestand = entwuerfeRef.current.find((e) => e.id === id);
    if (!bestand) return null;
    const neu: EtbEntwurf = {
      ...bestand,
      id: neueClientId(),
      geaendert_at: new Date().toISOString(),
    };
    window.dispatchEvent(new CustomEvent(ENTWURF_ERSETZT_EREIGNIS, { detail: { alt: id, neu } }));
    // Erst die neue Fassung, dann die alte entfernen (LLH-1152). Andersherum ließe ein
    // Plattenfehler beim Entfernen das Speichern ausfallen, und der Vorlauf der alten id
    // (`null`) löschte beim nächsten Laden die einzige Fassung. Ein Fehler wirft hier nicht:
    // der Aufrufer wirft die 409 weiter, und sie bleibt der Grund an der Erfassung.
    try {
      await entwurfSpeichern(neu);
    } catch (fehler) {
      // Die alte Fassung bleibt auf der Platte: lieber ein doppelter Reiter nach dem nächsten
      // Laden als ein verlorener Wortlaut, falls auch der Vorlauf nicht schreiben konnte.
      plattenfehler('neu ausgewiesener Entwurf ließ sich nicht speichern')(fehler);
      return neu.id;
    }
    await entwurfEntfernen(id).catch(
      plattenfehler('alte Fassung des neu ausgewiesenen Entwurfs ließ sich nicht entfernen'),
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
      let naechsteListe: EtbEntwurf[] = [];
      setEntwuerfe((prev) => {
        const rest = prev.filter((e) => e.id !== id);
        naechsteListe = rest.length === 0 ? [leer] : rest;
        return naechsteListe;
      });
      setAktiverId((aktuell) => {
        if (aktuell !== id) return aktuell; // nicht-aktiven Tab geschlossen → aktiven behalten
        // aktiven Tab geschlossen → auf den letzten der neuen Liste wechseln.
        const naechster = naechsteListe[naechsteListe.length - 1].id;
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
    setDateiNamen,
    entwurfSchliessen,
    schliessFehler,
    schliessFehlerVerwerfen,
    entwurfAktualisieren,
    entwurfFesthalten,
    entwurfNeuAusweisen,
    aktivenSetzen,
  };
}
