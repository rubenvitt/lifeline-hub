//! Modul Fernmeldewesen (LLH-1180): Kommunikationsplan (LFH-848), Fernmeldeskizze (LFH-893) und
//! Fassungen der Pläne (LLH-2604).
//! Seit LLH-1602 eigenes Modul im Code; vorher lagen beide unter `crate::stab`. Die API-Pfade
//! liegen unter `…/staff/comms-plan…` und `…/staff/comms-sketch…` (ADR-0085). Regeln: `frontend/src/fernmeldewesen/AGENTS.md`.

pub mod fassung;
pub mod fernmeldeskizze;
pub mod kommunikation;
