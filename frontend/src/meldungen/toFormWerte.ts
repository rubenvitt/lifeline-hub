import type { NeueMeldung } from '../api/types';
import { alsZeitpunkt } from '../anzeige/zeitEingabe';
import { ortsfeldAusGespeichert } from '../anzeige/ortsfeldFormular';
import type { MeldungFormWerte } from './MeldungFormular';

/** Eine abgelehnte Meldung zurück in die Felder ihres Formulars: Umkehrung von dessen `absenden`. */
export const toFormWerte = (d: NeueMeldung): MeldungFormWerte => ({
  von:
    d.einheit_id != null
      ? `einheit:${d.einheit_id}`
      : d.abschnitt_id != null
        ? `abschnitt:${d.abschnitt_id}`
        : undefined,
  absender: d.absender,
  empfaenger: d.empfaenger ?? '',
  empfaenger_funktion: d.empfaenger_funktion,
  meldeweg: d.meldeweg,
  meldungsart: d.meldungsart ?? 'sonstige',
  prioritaet: d.prioritaet ?? 'normal',
  richtung: d.richtung ?? 'intern',
  // Ohne Angabe war es der Augenblick des Sendens. Der gilt weiter, nicht der des zweiten Versuchs.
  ereigniszeit: alsZeitpunkt(d.ereigniszeit) ?? null,
  inhalt: d.inhalt,
  bestaetigung_pflicht: d.bestaetigung_pflicht ?? false,
  frist_min: d.bestaetigung_frist_min ?? null,
  ort: d.lage_ort || d.lat != null ? ortsfeldAusGespeichert(d.lage_ort, d.lat, d.lon) : undefined,
});
