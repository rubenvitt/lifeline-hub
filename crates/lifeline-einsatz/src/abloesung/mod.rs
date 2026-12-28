//! Teil von `abloesung` in Fach A (LLH-2699, ADR-0204): nur, was Module hier brauchen. Das Modul
//! selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben Pfad weiter.

use std::collections::{HashMap, HashSet};

pub mod repo;
pub mod schichtplan;

/// Knoten-Vererbung (LLH-1118 Punkt 1), rein: je Einheit ohne eigene laufende Schicht der
/// nächste Vorfahr mit einer (`erbende → Träger`). `ueber` ordnet jeder Einheit ihre
/// übergeordnete zu, `mit_schicht` sind die Einheiten mit eigener laufender Schicht. Eine
/// Einheit, deren Kette ohne Träger endet, fehlt. Iterativ mit Besucht-Menge (Muster
/// `einheit::repo::kumuliere`), damit ein korrupter Zyklus terminiert.
pub fn vererbung(
    ueber: &HashMap<i64, Option<i64>>,
    mit_schicht: &HashSet<i64>,
) -> HashMap<i64, i64> {
    let mut erbt = HashMap::new();
    for &einheit in ueber.keys() {
        if mit_schicht.contains(&einheit) {
            continue;
        }
        let mut besucht = HashSet::from([einheit]);
        let mut knoten = ueber.get(&einheit).copied().flatten();
        while let Some(k) = knoten {
            if !besucht.insert(k) {
                break;
            }
            if mit_schicht.contains(&k) {
                erbt.insert(einheit, k);
                break;
            }
            knoten = ueber.get(&k).copied().flatten();
        }
    }
    erbt
}
