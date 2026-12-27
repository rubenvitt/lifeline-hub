/**
 * Frist bis zur Antwort eines CSV-Vollexports (LFH-728); die Bytes danach haben keine feste
 * Gesamtdauer (`ladeBlob`, LLH-2342). Der Server nimmt die Export-Routen aus seinem
 * 60-s-Budget heraus, weil die Dauer mit der Lage wächst (`crates/lifeline-fachmodule/src/zulassung.rs`,
 * `OHNE_ZULASSUNGSGRENZE`); die 15 s eines Listen-GET brächen einen großen Export vorher ab.
 */
export const EXPORT_TIMEOUT_MS = 120_000;
