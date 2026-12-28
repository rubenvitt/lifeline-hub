//! Teil von `adapter::zustand` in Fach A (LLH-2699, ADR-0204): die Fehlercodes eines Adapters,
//! die `benachrichtigung::adapter` in Text fasst. Das Modul selbst liegt in `lifeline-fachmodule`
//! und gibt diesen Teil unter demselben Pfad weiter.

use serde::Serialize;
use utoipa::ToSchema;

use crate::wire_enum::wire_enum;

wire_enum! {
    /// Warum ein Abruf scheiterte oder ein Adapter angehalten ist. Ein Code, nie Text des Ziels.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum AdapterFehler {
        /// Das Ziel antwortete mit einem Status außerhalb von 2xx (außer 401/403); er steht daneben.
        Status => "status",
        /// Das Ziel lehnte den Zugang ab (401/403): Schlüssel oder Recht falsch.
        Abgelehnt => "abgelehnt",
        /// Das Ziel wollte weiterleiten (3xx); dem folgt der Rahmen nie.
        Weiterleitung => "weiterleitung",
        /// Keine Antwort innerhalb des Zeitlimits.
        Zeitueberschreitung => "zeitueberschreitung",
        /// Die Verbindung kam nicht zustande oder brach ab.
        Verbindung => "verbindung",
        /// Das Zertifikat des Ziels wurde nicht anerkannt.
        Tls => "tls",
        /// Das Ziel liegt in einem gesperrten oder (ohne LAN-Ausnahme) privaten Netz.
        ZielIntern => "ziel_intern",
        /// Der Name des Ziels ließ sich nicht auflösen.
        Dns => "dns",
        /// Die Ziel-URL besteht die Prüfung nicht (Form, Schema).
        ZielUngueltig => "ziel_ungueltig",
        /// Die Antwort war größer als erlaubt.
        ZuGross => "zu_gross",
        /// Die Antwort ließ sich nicht lesen (Format).
        AntwortUngueltig => "antwort_ungueltig",
        /// Ein Pflicht-Geheimnis der Art ist nicht gesetzt.
        GeheimnisFehlt => "geheimnis_fehlt",
        /// Ein Geheimnis passt nicht zum geladenen Schlüssel (anderer Rechner, anderer Schlüssel).
        GeheimnisUnlesbar => "geheimnis_unlesbar",
        /// Der Server hat keinen Schlüssel für Geheimnisse (`LIFELINE_GEHEIMNIS_SCHLUESSEL`).
        GeheimnisspeicherGesperrt => "geheimnisspeicher_gesperrt",
        /// Die gespeicherten Einstellungen bestehen die Prüfung der Art nicht mehr.
        EinstellungUngueltig => "einstellung_ungueltig",
        /// Die Gegenstelle spricht eine Schnittstellenversion, die diese Art nicht kennt.
        VersionUnbekannt => "version_unbekannt",
        /// Fehler im Server; steht im Log.
        Intern => "intern",
        /// Der Schlüsselspeicher einer Matrix-Anbindung gehört zu einem anderen Gerät als dem des
        /// Tokens (LLH-2094): ein neues Access-Token anlegen.
        SchluesselPassenNicht => "schluessel_passen_nicht",
        /// Der Schlüsselspeicher einer Matrix-Anbindung lässt sich nicht öffnen oder nutzen
        /// (Passphrase, Inhalt, Krypto-Zustand; LLH-2145): ein Eingriff ist nötig.
        SchluesselspeicherUnlesbar => "schluesselspeicher_unlesbar",
    }
}
