//! Teil von `abloesung::schichtplan::kopplung` in Fach A (LLH-2699, ADR-0204): nur, was Module
//! hier brauchen. Das Modul selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter
//! demselben Pfad weiter.

/// Wer bis zu so viele Minuten vor einem Wechselpunkt beginnt, gehört schon zum Block danach;
/// ebenso beginnt ein Folgeblock höchstens so viele Minuten nach dem Wechselpunkt.
pub const WECHSEL_TOLERANZ_MINUTEN: i64 = 15;

/// SQL-Literal der Toleranz für `datetime(…, <toleranz>)`. Die 15 im Text hält
/// `toleranz_im_sql_wie_die_konstante` gleich [`WECHSEL_TOLERANZ_MINUTEN`]; jede Abfrage mit
/// der Toleranz nimmt dieses Makro statt eines eigenen Literals.
#[doc(hidden)]
#[macro_export]
macro_rules! __toleranz_sql {
    () => {
        "'+15 minutes'"
    };
}
pub use crate::__toleranz_sql as toleranz_sql;

/// SQL-Ausdruck: der Wechselzeitpunkt der Schicht mit dem Alias `a` in Minuten seit 1970, die
/// Kennung des Bezugs `schichtplan_wechsel`, unter dem sich alle Schichten dieses Zeitpunkts
/// gebündelt melden (LLH-1555 Welle 3).
///
/// Wie in der Wechsel-Leiste (`wechselpunkte`) ist das das Ende des Blocks: Ist die Schicht zum
/// Beginn eines Folgeblocks fällig, der binnen der Toleranz nach dem Ende eines Blocks ihrer
/// Einheit beginnt (sie begann außerhalb des Plans in der Lücke), zählt dieses Ende. Sonst die
/// Fälligkeit.
#[doc(hidden)]
#[macro_export]
macro_rules! __wechselminute_sql {
    () => {
        concat!(
            "(CAST(strftime('%s', COALESCE( \
               (SELECT MAX(p.bis) FROM einsatz_planschicht p \
                WHERE p.einsatz_id = a.einsatz_id AND p.posten_art = 'einheit' \
                  AND p.einheit_id = a.einheit_id AND p.bis <= a.faellig_at \
                  AND datetime(p.bis, ",
            $crate::abloesung::schichtplan::kopplung::toleranz_sql!(),
            ") >= a.faellig_at \
                  AND EXISTS (SELECT 1 FROM einsatz_planschicht f \
                              WHERE f.einsatz_id = a.einsatz_id AND f.posten_art = 'einheit' \
                                AND f.einheit_id = a.einheit_id AND f.von = a.faellig_at)), \
               a.faellig_at)) AS INTEGER) / 60)"
        )
    };
}
pub use crate::__wechselminute_sql as wechselminute_sql;
