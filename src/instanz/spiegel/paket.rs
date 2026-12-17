//! Das Paket des Abgleichs (design.md D6): dieselbe Form in Anfrage und Antwort von
//! `POST /api/instance/mirror`. Jede Liste hat eine Obergrenze, das Ganze [`SPIEGEL_MAX`]; ein
//! neues Feld kommt mit `serde(default)` hinzu, damit eine ältere Gegenseite es überliest.

use crate::helfer::vermittlung::sichtung::{
    self as helfer_sichtung, HelferSichtung, HelferSichtungErgebnis,
};
use crate::helfer::vermittlung::{self, HelferEntscheid, HelferMeldung, HelferPosition};
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Größte Anfrage und größte Antwort des Abgleichs.
pub const SPIEGEL_MAX: usize = 2 * 1024 * 1024;
/// Platz für Hülle, Stände, Anträge, Quittungen und Hinweise (höchstens
/// [`super::hinweis::HINWEISE_BYTES_MAX`]) neben den Zeilen; die Zeilen bekommen den Rest. Die
/// genannten Akten ohne Spiegel (`akten`) gehen wie die Anträge eigens vom Budget ab.
pub const RESERVE: usize = 256 * 1024;
/// Höchstzahl Einsätze je Paket (Lieferungen und Stände je für sich).
pub const EINSAETZE_MAX: usize = 256;
/// Höchstzahl Zeilen je Paket über alle Lieferungen, ohne mitgelieferte Abhängigkeiten.
pub const ZEILEN_MAX: usize = 2000;
/// Höchstzahl mitgelieferter Abhängigkeiten je Paket.
pub const ABHAENGIGE_MAX: usize = 2000;
/// Höchstzahl Konten je Lieferung.
pub const KONTEN_MAX: usize = 1000;
/// Höchstzahl Anträge und Quittungen je Paket.
pub const ANTRAEGE_MAX: usize = 200;
/// Größte erfasste Daten eines Antrags; größere lehnt der Spiegel beim Beantragen ab, damit ein
/// Antrag das Paket nicht sprengt.
pub const ANTRAG_DATEN_MAX: usize = 64 * 1024;
/// Höchstens so viele Bytes Anträge je Paket; sie gehen vor den Lieferungen vom Budget ab.
pub const ANTRAEGE_BYTES_MAX: usize = 512 * 1024;
/// Größte einzelne Zeile samt Bezügen, die ein Paket trägt (LLH-1630): so viel bleibt dem ersten
/// Einsatz eines Pakets immer, auch neben Anträgen bis [`ANTRAEGE_BYTES_MAX`] und genannten Akten
/// bis [`AKTEN_BYTES_MAX`]. Größere gehen als [`Zeile::zu_gross`], damit kein Paket über
/// [`SPIEGEL_MAX`] wächst und den Abgleich der ganzen Kopplung anhält.
pub const ZEILE_MAX: usize = SPIEGEL_MAX - RESERVE - ANTRAEGE_BYTES_MAX - AKTEN_BYTES_MAX;
/// Höchstzahl Anhang-Abrufe und -Stücke je Paket.
pub const ANHAENGE_MAX: usize = 64;
/// Größe eines Anhang-Stücks (D8).
pub const TEIL_GROESSE: usize = 256 * 1024;
/// Höchstzahl Zeilen einer Bruchstelle je Frage und je Antwort (LLH-1641, E6).
pub const BRUCH_MAX: usize = 1000;
/// Höchstlänge einer genannten Aktenkennung in Byte. Eine echte Kennung
/// (`<Instanzkennung>/<ID>-<Zufall>`) braucht etwa 55; in der Meldung dürfte eine Akte bis 500
/// beliebige Zeichen tragen (`fuehrung::austausch`), und 256 solcher Kennungen einer fehlerhaften
/// Instanz sprengten das Paket jeder anderen. Was [`is_kennung_nennbar`] nicht besteht, nennt
/// `fuehrung::repo::list_ohne_spiegel` nicht.
pub const KENNUNG_BYTES_MAX: usize = 200;
/// Höchstens so viele Bytes belegen die genannten Akten in einem Paket (JSON: Kennung,
/// Anführungszeichen, Komma). Sie gehen wie die Anträge vom Budget der Zeilen ab.
pub const AKTEN_BYTES_MAX: usize = EINSAETZE_MAX * (KENNUNG_BYTES_MAX + 3);

/// Ob eine Aktenkennung genannt werden darf: höchstens [`KENNUNG_BYTES_MAX`] Byte und nur
/// druckbares ASCII ohne `"` und `\`. So belegt sie im JSON des Pakets genau ihre Länge; ein
/// Steuerzeichen belegte dort sechs Byte und unterliefe [`AKTEN_BYTES_MAX`]. Echte Kennungen
/// (UUID, `/`, Ziffern, `-`, Hex) bestehen das immer.
pub fn is_kennung_nennbar(kennung: &str) -> bool {
    kennung.len() <= KENNUNG_BYTES_MAX
        && kennung
            .bytes()
            .all(|b| b.is_ascii_graphic() && b != b'"' && b != b'\\')
}

/// Anfrage und Antwort des Abgleichs.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SpiegelPaket {
    /// Ergebnisse von Anträgen, die das Gegenüber gestellt hat (D11).
    #[serde(default)]
    pub quittungen: Vec<AntragQuittung>,
    /// Anträge an Einsätze, die das Gegenüber führt (D9).
    #[serde(default)]
    pub antraege: Vec<Antrag>,
    /// Bis wohin ich die Einsätze des Gegenübers übernommen habe.
    #[serde(default)]
    pub staende: Vec<EinsatzStand>,
    /// Zeilen der Einsätze, die ich führe.
    #[serde(default)]
    pub lieferungen: Vec<EinsatzLieferung>,
    /// Anhänge, deren Inhalt ich brauche (D8).
    #[serde(default)]
    pub abrufe: Vec<AnhangAbruf>,
    /// Stücke von Anhängen, die das Gegenüber angefordert hat.
    #[serde(default)]
    pub anhang_teile: Vec<AnhangTeil>,
    /// Lebensende von Einsätzen, die ich führe (LLH-1494, design.md D3): gelöscht oder zur
    /// Verwahrung übergeben.
    #[serde(default)]
    pub lebensende: Vec<Lebensende>,
    /// Antworten auf übergebene Einsätze (D4).
    #[serde(default)]
    pub lebensende_quittungen: Vec<LebensendeQuittung>,
    /// Antworten auf die Bruchstellen in den Ständen des Gegenübers (LLH-1641, E6): welche der
    /// gefragten Zeilen ich als Führer nicht kenne.
    #[serde(default)]
    pub bruch_antworten: Vec<BruchAntwort>,
    /// Anlässe von Hinweisen zu Einsätzen, die ich führe (LLH-1495, design.md D2).
    #[serde(default)]
    pub hinweise: Vec<super::hinweis::HinweisAnlass>,
    /// Kennungen der Hinweise des Gegenübers, die ich angenommen oder verworfen habe.
    #[serde(default)]
    pub hinweis_quittungen: Vec<i64>,
    /// Kennungen von Führungsakten, die ich ohne lokalen Einsatz halte (LLH-1699, Change
    /// `h7shm5au-loeschsignal-spiegellose-akten`, D1). Das Gegenüber meldet in `lebensende` als
    /// `geloescht`, welche dieser Einsätze es endgültig nicht mehr hat; ein älteres überliest das
    /// Feld.
    #[serde(default)]
    pub akten: Vec<String>,
    /// Mitgliedschaften, die ich gegen einen älteren Führer als `mitarbeit` festgehalten habe und
    /// die der Führer nachtragen soll (LLH-2007).
    #[serde(default)]
    pub mitarbeit_nachtraege: Vec<super::nachtrag::MitarbeitNachtrag>,
    /// Kennungen der Nachträge des Gegenübers, die ich verarbeitet habe.
    #[serde(default)]
    pub mitarbeit_quittungen: Vec<i64>,
    /// Fahrzeugortung (LLH-2119): Kennungen eines Zugangs des Gegenübers, deren letzte Position
    /// ich brauche. Der Hub liest höchstens [`TRACKING_ANFRAGEN_MAX`]; ein älteres Gegenüber
    /// überliest das Feld.
    #[serde(default)]
    pub tracking_requests: Vec<RemoteTrackingRequest>,
    /// Org-Kennungen, für die ich die Kennungen des Gegenübers sehen will (Koppeldialog).
    #[serde(default)]
    pub tracking_candidates_wanted: Vec<String>,
    /// Antwort auf `tracking_requests`: je Anfrage höchstens eine Position.
    #[serde(default)]
    pub tracking_positions: Vec<RemoteTrackingPosition>,
    /// Antwort auf `tracking_candidates_wanted`, ohne Koordinaten.
    #[serde(default)]
    pub tracking_candidates: Vec<RemoteTrackingCandidates>,
    /// Vermittlung der Helfergeräte (LLH-2392, ADR-0153), Antwort des Hubs: Meldungen seines
    /// Ausgangs an das ELW, älteste zuerst. Wie alle Helferfelder nur gesendet, wenn nicht leer;
    /// ein älteres Gegenüber überliest sie.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub helfer_meldungen: Vec<HelferMeldung>,
    /// Antwort des Hubs: Kennungen der Entscheide des ELW, die der Hub umgesetzt hat.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub helfer_entscheid_quittungen: Vec<String>,
    /// Antwort des Hubs: Positionen auf `helfer_positionen_gewuenscht`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub helfer_positionen: Vec<HelferPosition>,
    /// Anfrage des ELW: Kennungen der Meldungen aus `helfer_meldungen`, die das ELW verarbeitet
    /// hat; der Hub löscht sie aus seinem Ausgang.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub helfer_meldung_quittungen: Vec<i64>,
    /// Anfrage des ELW: Entscheide zu vermittelten Helfer-Kopplungen.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub helfer_entscheide: Vec<HelferEntscheid>,
    /// Anfrage des ELW: Kennungen, deren letzte Position das ELW braucht.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub helfer_positionen_gewuenscht: Vec<String>,
    /// Sichtungen der Helfer-App (LLH-2450, ADR-0184), Antwort des Hubs: Stücke vermittelter
    /// Sendungen an das ELW, nur an ein ELW mit der Fähigkeit `helfer_sichtung`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub helfer_sichtungen: Vec<HelferSichtung>,
    /// Antwort des Hubs: Kennungen der Antworten aus `helfer_sichtung_ergebnisse`, die der Hub
    /// übernommen hat; das ELW löscht sie.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub helfer_sichtung_quittungen: Vec<i64>,
    /// Anfrage des ELW: seine Antworten auf `helfer_sichtungen`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub helfer_sichtung_ergebnisse: Vec<HelferSichtungErgebnis>,
}

/// Höchstens so viele Ortungsanfragen je Paket beantwortet der Hub; Überzählige überliest er.
pub const TRACKING_ANFRAGEN_MAX: usize = 200;
/// Höchstens so viele Kennungen je Org trägt eine Kandidatenliste, die jüngsten zuerst.
pub const TRACKING_KANDIDATEN_MAX: usize = 200;

/// Anfrage nach der letzten Position einer Kennung (`org` ist die Org-Kennung des Abgleichs).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RemoteTrackingRequest {
    pub org: String,
    pub access_id: String,
    pub device_id: String,
}

/// Die letzte Position einer angefragten Kennung (`measured_at` im Format von `zeit::FORMAT`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RemoteTrackingPosition {
    pub org: String,
    pub access_id: String,
    pub device_id: String,
    pub lat: f64,
    pub lon: f64,
    pub measured_at: String,
}

/// Eine Kennung der letzten 24 Stunden, bewusst ohne Koordinaten.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RemoteTrackingCandidate {
    pub access_id: String,
    pub access_name: String,
    pub device_id: String,
    pub received_at: String,
}

/// Kennungen einer Org des Hubs; `tracking_enabled` ist ihr Org-Schalter „Ortung im Einsatz“.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RemoteTrackingCandidates {
    pub org: String,
    pub tracking_enabled: bool,
    pub items: Vec<RemoteTrackingCandidate>,
}

/// Wie ein Einsatz beim Führer endet (D3).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Lebensende {
    pub kennung: String,
    /// `geloescht`: der Führer hat den Einsatz nicht mehr, der Spiegel räumt ab. `verwahrt`: die
    /// meldende Seite übergibt ihn der erreichten (D4). Text, damit eine ältere Seite eine neue Art
    /// überliest statt am Lesen zu scheitern.
    pub art: String,
    /// Bei `verwahrt` der höchste Stand im Änderungslog des Führers; sonst 0.
    #[serde(default)]
    pub stand: i64,
    /// Bei `verwahrt` die Fristen je Datenkategorie, die am Führer gelten.
    #[serde(default)]
    pub kategorien: Vec<KategorieFrist>,
}

/// Frist einer Datenkategorie, wie sie in `einsatz_aufbewahrung_kategorie` steht.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, sqlx::FromRow)]
pub struct KategorieFrist {
    pub kategorie: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub frist_bis: Option<String>,
    pub rechtsgrundlage: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub vorgemerkt_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub geschwaerzt_at: Option<String>,
    /// Wann die Frist am Führer gesetzt wurde: der Karenz-Beginn der Phase K1 rechnet damit
    /// (LFH-1049). Fehlt bei einem älteren Führer; dann gilt wie bisher der Lauf selbst.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub frist_gesetzt_at: Option<String>,
}

/// Antwort der erreichten Seite auf `verwahrt` (D4).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LebensendeQuittung {
    pub kennung: String,
    /// `angenommen` oder `wartet`.
    pub ergebnis: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub grund: Option<String>,
    /// Bei `angenommen`: die Epoche, mit der die erreichte Seite den Einsatz führt (LLH-1647).
    /// Die meldende Seite räumt nicht ab, wenn ihre Akte schon darüber hinaus ist, weil sie die
    /// Verwahrung inzwischen abgelehnt hat. Fehlt ohne Führung je Einsatz.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub epoche: Option<crate::instanz::fuehrung::Epoche>,
}

/// Art eines Lebensendes: gelöscht.
pub const LEBENSENDE_GELOESCHT: &str = "geloescht";
/// Art eines Lebensendes: zur Verwahrung übergeben.
pub const LEBENSENDE_VERWAHRT: &str = "verwahrt";
/// Ergebnis einer Verwahrung: angenommen.
pub const VERWAHRUNG_ANGENOMMEN: &str = "angenommen";
/// Ergebnis einer Verwahrung: wartet (Grund dabei).
pub const VERWAHRUNG_WARTET: &str = "wartet";
/// Höchstzahl Kategorie-Fristen je Lebensende.
pub const KATEGORIEN_MAX: usize = 16;

/// Stand eines gespiegelten Einsatzes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EinsatzStand {
    pub kennung: String,
    pub stand: i64,
    /// Zeilen (Art, Schlüssel beim Spiegel), die der Spiegel vor dem Führungswechsel selbst
    /// geändert hat (Bruchstelle, LLH-1641 E6): Der Führer sagt, welche er nicht kennt.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub bruch: Vec<[String; 2]>,
    /// Wohin der Spiegel die Zusammenfassung eines Lagevortrags zur Information weitergibt
    /// (LLH-2586): seine eigenen Links und Monitore für den Einsatz. Nennt nur, wer spiegelt;
    /// fehlt bei älteren Gegenstellen.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub aussen: Option<AussenZahl>,
}

/// Empfänger der Zusammenfassung an einer Instanz (LLH-2586), gezählt wie
/// [`crate::lagebericht::aussen::zaehle`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct AussenZahl {
    pub links: i64,
    pub monitors: i64,
}

/// Antwort des Führers auf eine Bruchstelle (LLH-1641, E6).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BruchAntwort {
    pub kennung: String,
    /// Der Führer kann die Frage beantworten (er bekam den Einsatz als Spiegel dieser Kopplung).
    /// Sonst kennt er keine Zeile in den Schlüsseln des Spiegels, und `unbekannt` bleibt leer: Der
    /// Spiegel entfernt dann bis `bis` alles, was nicht über `spiegel_herkunft` von einem Führer
    /// stammt (`fuehrung::nicht_vom_fuehrer`, LLH-1854).
    pub kennt: bool,
    /// Die gefragten Zeilen, die der Führer nicht kennt.
    #[serde(default)]
    pub unbekannt: Vec<[String; 2]>,
    /// Die letzte gefragte Zeile (die Fragen sind nach Art und Schlüssel geordnet): Bis hierher
    /// ist die Bruchstelle geklärt, dahinter fragt der Spiegel in der nächsten Runde weiter.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bis: Option<[String; 2]>,
}

/// Zeilen eines Einsatzes seit einem Stand (D6).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct EinsatzLieferung {
    pub kennung: String,
    /// Kennung der Org an der erreichten Seite (`<instanzkennung>/<org_id>`), wie in Melden.
    pub org: String,
    /// Org-ID des Einsatzes beim Absender; Org-Verweise mit diesem Wert zeigen auf die Org der
    /// Zuordnung.
    pub org_id: i64,
    /// Wire-Wert von [`super::Freigabestufe`]; Text, damit eine ältere Seite eine neue Stufe
    /// erkennt, statt am Lesen zu scheitern.
    pub freigabestufe: String,
    pub seit: i64,
    /// Höchster vollständig gelieferter Stand; so weit darf der Spiegel vorrücken.
    pub bis: i64,
    #[serde(default)]
    pub zeilen: Vec<Zeile>,
    /// Die Konten, auf die die Zeilen verweisen (D5).
    #[serde(default)]
    pub konten: Vec<KontoAngabe>,
    /// Der Absender liefert genutzte Katalog-Sprechgruppen mit (LLH-1629); ein älterer nicht
    /// (siehe [`super::katalog::OHNE_KATALOG`]).
    #[serde(default)]
    pub katalog: bool,
}

/// Eine gelieferte Zeile.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Zeile {
    /// Tabelle.
    pub art: String,
    /// Schlüssel beim Absender, wie im Änderungslog.
    pub schluessel: String,
    pub stand: i64,
    /// Wire-Wert von [`super::SpiegelKategorie`].
    pub kategorie: String,
    #[serde(default)]
    pub geloescht: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub daten: Option<Value>,
    /// Inhalt auf Abruf (D8): nur Größe und Prüfsumme.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub blob: Option<BlobAngabe>,
    /// Schlüssel beim Empfänger, wenn der Absender ihn kennt: eine Katalogzeile mit Herkunft der
    /// Stammdaten (LLH-1629, [`super::katalog`]).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gegen: Option<String>,
    /// Die Zeile (mit ihren Bezügen) ist größer als [`ZEILE_MAX`] und kommt ohne `daten` (LLH-1630).
    /// Der Spiegel behält seine bisherige Fassung und zeigt einen Hinweis; eine ältere Gegenseite
    /// überliest das Feld und lässt die Zeile ohne Daten ebenfalls aus.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub zu_gross: bool,
    /// Ursprungskennungen der Verweise auf Stammdaten, je Spalte (LLH-1497, design.md D5): bei
    /// einem einzelnen Verweis der Text, bei Qualifikationslisten ein Objekt „ID beim Absender →
    /// Ursprung“. Immer aus den Kennungen des Absenders vor jeder Übersetzung.
    #[serde(default, skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub ursprung: std::collections::BTreeMap<String, Value>,
}

/// Größe und SHA-256 (hex) eines Inhalts auf Abruf.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BlobAngabe {
    pub groesse: i64,
    pub sha256: String,
}

/// Ein Konto, auf das gelieferte Zeilen verweisen (D5).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct KontoAngabe {
    /// Kennung beim Absender.
    pub id: i64,
    pub anzeigename: String,
    /// Kennung beim Empfänger, wenn der Absender sie kennt (Herkunft der Stammdaten).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gegen_id: Option<i64>,
    /// Ursprungskennung des Kontos (LLH-1497, design.md D5); fehlt bei Stellvertretern und bei
    /// Protokoll 2.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ursprung: Option<String>,
}

/// Ein Antrag an den Führer (D9, D11).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Antrag {
    /// Kennung des Antrags beim Antragsteller.
    pub id: i64,
    /// Einsatz beim Führer.
    pub kennung: String,
    pub art: String,
    pub methode: String,
    pub pfad_vorlage: String,
    /// Pfadparameter mit den Kennungen des Führers.
    #[serde(default)]
    pub pfad_parameter: serde_json::Map<String, Value>,
    pub daten: Value,
    pub konto: KontoAngabe,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub client_id: Option<String>,
    pub erfasst_at: String,
    /// Ursprungskennungen der Verweise auf Stammdaten im Body, je Pfad (etwa
    /// `vorlage.vorlage_id`), mit den Kennungen des Antragstellers (LLH-1497, design.md D5).
    #[serde(default, skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub ursprung: std::collections::BTreeMap<String, String>,
}

/// Ergebnis eines Antrags (D11).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AntragQuittung {
    pub id: i64,
    /// `uebernommen` oder `abgelehnt`.
    pub ergebnis: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub grund: Option<String>,
    /// Art und Schlüssel der entstandenen Zeile beim Führer.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ergebnis_art: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ergebnis_schluessel: Option<String>,
}

/// Anforderung des Inhalts eines Anhangs ab `ab` (D8).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AnhangAbruf {
    pub kennung: String,
    pub art: String,
    /// Schlüssel beim Führer.
    pub schluessel: String,
    pub sha256: String,
    pub ab: i64,
}

/// Ein Stück eines Anhangs (D8).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AnhangTeil {
    pub kennung: String,
    pub art: String,
    pub schluessel: String,
    pub sha256: String,
    pub ab: i64,
    /// Base64 (Standard, mit Auffüllung).
    pub daten: String,
}

impl SpiegelPaket {
    /// Prüft die Listen gegen ihre Grenzen (`src/AGENTS.md`, Listen von außen).
    pub fn check(&self) -> Result<(), String> {
        if self.lieferungen.len() > EINSAETZE_MAX
            || self.staende.len() > EINSAETZE_MAX
            || self.lebensende.len() > EINSAETZE_MAX
            || self.lebensende_quittungen.len() > EINSAETZE_MAX
        {
            return Err(format!("mehr als {EINSAETZE_MAX} Einsätze im Paket"));
        }
        let zeilen: usize = self.lieferungen.iter().map(|l| l.zeilen.len()).sum();
        if zeilen > ZEILEN_MAX + ABHAENGIGE_MAX {
            return Err("zu viele Zeilen im Paket".into());
        }
        if self.lieferungen.iter().any(|l| l.konten.len() > KONTEN_MAX) {
            return Err("zu viele Konten in einer Lieferung".into());
        }
        if self.antraege.len() > ANTRAEGE_MAX || self.quittungen.len() > ANTRAEGE_MAX {
            return Err(format!("mehr als {ANTRAEGE_MAX} Anträge oder Quittungen"));
        }
        if self.bruch_antworten.len() > EINSAETZE_MAX
            || self.staende.iter().any(|s| s.bruch.len() > BRUCH_MAX)
            || self
                .bruch_antworten
                .iter()
                .any(|a| a.unbekannt.len() > BRUCH_MAX)
        {
            return Err(format!("mehr als {BRUCH_MAX} Zeilen einer Bruchstelle"));
        }
        if self.hinweise.len() > super::hinweis::HINWEISE_MAX
            || self.hinweis_quittungen.len() > super::hinweis::HINWEISE_MAX
        {
            return Err(format!(
                "mehr als {} Hinweise im Paket",
                super::hinweis::HINWEISE_MAX
            ));
        }
        if self.akten.len() > EINSAETZE_MAX {
            return Err(format!("mehr als {EINSAETZE_MAX} Akten im Paket"));
        }
        if self.akten.iter().any(|k| !is_kennung_nennbar(k)) {
            return Err(format!(
                "Kennung einer Akte über {KENNUNG_BYTES_MAX} Byte oder nicht druckbares ASCII"
            ));
        }
        let nachtraege = super::nachtrag::NACHTRAEGE_MAX;
        if self.mitarbeit_nachtraege.len() > nachtraege
            || self.mitarbeit_quittungen.len() > nachtraege
        {
            return Err(format!(
                "mehr als {nachtraege} Mitarbeit-Nachträge oder Quittungen"
            ));
        }
        let schluessel_max = super::nachtrag::SCHLUESSEL_BYTES_MAX;
        if self.mitarbeit_nachtraege.iter().any(|n| {
            !is_kennung_nennbar(&n.kennung)
                || n.schluessel.len() > schluessel_max
                || n.gegen.as_ref().is_some_and(|g| g.len() > schluessel_max)
        }) {
            return Err(
                "Mitarbeit-Nachtrag mit ungültiger Kennung oder zu langem Schlüssel".into(),
            );
        }
        // Fahrzeugortung (LLH-2119, LLH-2144): beide Paketrichtungen tragen die Felder; ein
        // regelkonformes Gegenüber bleibt unter diesen Grenzen.
        if self.tracking_requests.len() > TRACKING_ANFRAGEN_MAX
            || self.tracking_candidates_wanted.len() > TRACKING_ANFRAGEN_MAX
            || self.tracking_positions.len() > TRACKING_ANFRAGEN_MAX
            || self.tracking_candidates.len() > TRACKING_ANFRAGEN_MAX
            || self
                .tracking_candidates
                .iter()
                .any(|k| k.items.len() > TRACKING_KANDIDATEN_MAX)
        {
            return Err("zu viele Ortungseinträge im Paket".into());
        }
        // Vermittlung der Helfergeräte (LLH-2392): beide Paketrichtungen tragen die Felder. Kein
        // Fehlertext nennt Kennung, Koordinaten oder Daten.
        if self.helfer_meldungen.len() > vermittlung::HELFER_MELDUNGEN_MAX {
            return Err(format!(
                "mehr als {} Helfer-Meldungen im Paket",
                vermittlung::HELFER_MELDUNGEN_MAX
            ));
        }
        let quittungen = vermittlung::HELFER_QUITTUNGEN_MAX;
        if self.helfer_meldung_quittungen.len() > quittungen
            || self.helfer_entscheid_quittungen.len() > quittungen
        {
            return Err(format!(
                "mehr als {quittungen} Quittungen der Helfer-Vermittlung im Paket"
            ));
        }
        if self.helfer_entscheide.len() > vermittlung::HELFER_ENTSCHEIDE_MAX {
            return Err(format!(
                "mehr als {} Helfer-Entscheide im Paket",
                vermittlung::HELFER_ENTSCHEIDE_MAX
            ));
        }
        let positionen = vermittlung::HELFER_POSITIONEN_MAX;
        if self.helfer_positionen.len() > positionen
            || self.helfer_positionen_gewuenscht.len() > positionen
        {
            return Err(format!("mehr als {positionen} Helfer-Positionen im Paket"));
        }
        let gueltig = |k: &String| vermittlung::is_kennung_gueltig(k);
        if !self.helfer_meldungen.iter().all(|m| gueltig(&m.kennung))
            || !self.helfer_entscheide.iter().all(|e| gueltig(&e.kennung))
            || !self.helfer_positionen.iter().all(|p| gueltig(&p.kennung))
            || !self.helfer_positionen_gewuenscht.iter().all(gueltig)
            || !self.helfer_entscheid_quittungen.iter().all(gueltig)
        {
            return Err(format!(
                "Kennung eines Helfers über {} Byte oder nicht druckbares ASCII",
                vermittlung::KENNUNG_BYTES_MAX
            ));
        }
        if !self
            .helfer_meldungen
            .iter()
            .all(|m| is_kennung_nennbar(&m.einsatz))
        {
            return Err("Helfer-Meldung mit ungültiger Einsatzkennung".into());
        }
        // Die Summen (`HELFER_ANFRAGE_BYTES_MAX`, `HELFER_ANTWORT_BYTES_MAX`) hält schon das Bauen
        // des Pakets ein; hier nur die Längen der Textfelder ohne eigene Grenze.
        let (art, zeit) = (vermittlung::ART_BYTES_MAX, vermittlung::ZEITPUNKT_BYTES_MAX);
        if self
            .helfer_meldungen
            .iter()
            .any(|m| m.art.len() > art || m.seit.len() > zeit)
            || self.helfer_entscheide.iter().any(|e| e.art.len() > art)
            || self
                .helfer_positionen
                .iter()
                .any(|p| p.zeitpunkt.len() > zeit)
        {
            return Err(format!(
                "Art über {art} oder Zeitpunkt über {zeit} Byte in einem Helferfeld"
            ));
        }
        if !self
            .helfer_meldungen
            .iter()
            .all(|m| vermittlung::is_daten_klein(&m.daten))
            || !self
                .helfer_entscheide
                .iter()
                .all(|e| vermittlung::is_daten_klein(&e.daten))
        {
            return Err(format!(
                "Daten einer Helfer-Meldung oder eines Entscheids über {} Byte",
                vermittlung::HELFER_DATEN_BYTES_MAX
            ));
        }
        if !self
            .helfer_positionen
            .iter()
            .all(HelferPosition::is_gueltig)
        {
            return Err("Helfer-Position außerhalb des Wertebereichs".into());
        }
        // Sichtungen der Helfer-App (LLH-2450): wie die übrigen Helferfelder ohne Kennung,
        // Nummer oder Daten im Fehlertext.
        if self.helfer_sichtungen.len() > helfer_sichtung::SICHTUNGEN_MAX
            || self.helfer_sichtung_ergebnisse.len() > helfer_sichtung::ERGEBNISSE_MAX
            || self.helfer_sichtung_quittungen.len() > helfer_sichtung::QUITTUNGEN_MAX
        {
            return Err("zu viele Sichtungseinträge der Helfer-Vermittlung im Paket".into());
        }
        if !self
            .helfer_sichtungen
            .iter()
            .all(HelferSichtung::is_gueltig)
            || !self
                .helfer_sichtung_ergebnisse
                .iter()
                .all(HelferSichtungErgebnis::is_gueltig)
        {
            return Err("ungültiger Sichtungseintrag der Helfer-Vermittlung im Paket".into());
        }
        if self.abrufe.len() > ANHAENGE_MAX || self.anhang_teile.len() > ANHAENGE_MAX {
            return Err(format!("mehr als {ANHAENGE_MAX} Anhänge im Paket"));
        }
        // `seit > bis` ließe `clamp` in der Übernahme in Panik geraten (und damit den Takt für alle
        // Kopplungen enden).
        if self.lieferungen.iter().any(|l| l.seit > l.bis) {
            return Err("Lieferung mit Stand vor ihrem Beginn".into());
        }
        if self
            .lebensende
            .iter()
            .any(|l| l.kategorien.len() > KATEGORIEN_MAX)
        {
            return Err("zu viele Kategorie-Fristen an einem Lebensende".into());
        }
        let mut gesehen = std::collections::HashSet::new();
        if !self.lieferungen.iter().all(|l| gesehen.insert(&l.kennung)) {
            return Err("ein Einsatz doppelt im Paket".into());
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn leeres_paket_und_paket_ohne_neue_felder_sind_lesbar() {
        let p: SpiegelPaket = serde_json::from_str("{}").unwrap();
        assert!(p.check().is_ok());
        assert!(p.lebensende.is_empty() && p.lebensende_quittungen.is_empty());
        assert!(
            p.akten.is_empty(),
            "ein älteres Gegenüber nennt keine Akten"
        );
        assert!(
            p.mitarbeit_nachtraege.is_empty() && p.mitarbeit_quittungen.is_empty(),
            "ein älteres Gegenüber nennt keine Mitarbeit-Nachträge"
        );
        let l: Lebensende = serde_json::from_str(r#"{"kennung":"a/1","art":"geloescht"}"#).unwrap();
        assert_eq!((l.stand, l.kategorien.len()), (0, 0));
        let l: EinsatzLieferung = serde_json::from_str(
            r#"{"kennung":"a/1","org":"h/1","org_id":1,"freigabestufe":"alles","seit":0,"bis":3}"#,
        )
        .unwrap();
        assert!(l.zeilen.is_empty() && l.konten.is_empty());
    }

    fn nachtrag(n: i64) -> super::super::nachtrag::MitarbeitNachtrag {
        super::super::nachtrag::MitarbeitNachtrag {
            id: n,
            kennung: "a/1".into(),
            schluessel: "[1,2]".into(),
            gegen: Some("[3,4]".into()),
        }
    }

    /// Review-Befund 3: Die Nachträge gehen nach den Lieferungen aus der Reserve ab; auch das
    /// größte Paket, das `check` zulässt, bleibt in ihrem Anteil.
    #[test]
    fn groesste_nachtraege_passen_in_ihren_teil_der_reserve() {
        use super::super::nachtrag::{NACHTRAEGE_BYTES_MAX, NACHTRAEGE_MAX, SCHLUESSEL_BYTES_MAX};
        let n = super::super::nachtrag::MitarbeitNachtrag {
            id: i64::MAX,
            kennung: "k".repeat(KENNUNG_BYTES_MAX),
            schluessel: "s".repeat(SCHLUESSEL_BYTES_MAX),
            gegen: Some("g".repeat(SCHLUESSEL_BYTES_MAX)),
        };
        let p = SpiegelPaket {
            mitarbeit_nachtraege: vec![n; NACHTRAEGE_MAX],
            mitarbeit_quittungen: vec![i64::MAX; NACHTRAEGE_MAX],
            ..Default::default()
        };
        assert!(p.check().is_ok());
        let leer = serde_json::to_vec(&SpiegelPaket::default()).unwrap().len();
        let groesse = serde_json::to_vec(&p).unwrap().len() - leer;
        assert!(groesse <= NACHTRAEGE_BYTES_MAX, "{groesse} Byte");
        assert!(NACHTRAEGE_BYTES_MAX + super::super::hinweis::HINWEISE_BYTES_MAX <= RESERVE / 2);
    }

    #[test]
    fn zu_viele_oder_zu_lange_nachtraege_lehnt_check_ab() {
        use super::super::nachtrag::{NACHTRAEGE_MAX, SCHLUESSEL_BYTES_MAX};
        let max = NACHTRAEGE_MAX as i64;
        let mut p = SpiegelPaket {
            mitarbeit_nachtraege: (0..max).map(nachtrag).collect(),
            mitarbeit_quittungen: (0..max).collect(),
            ..Default::default()
        };
        assert!(p.check().is_ok(), "an der Grenze");
        p.mitarbeit_nachtraege.push(nachtrag(max));
        assert!(p.check().is_err(), "ein Nachtrag zu viel");
        p.mitarbeit_nachtraege.pop();
        p.mitarbeit_quittungen.push(max);
        assert!(p.check().is_err(), "eine Quittung zu viel");
        p.mitarbeit_quittungen.pop();
        p.mitarbeit_nachtraege[0].kennung = "a/\"1".into();
        assert!(p.check().is_err(), "Kennung nicht nennbar");
        p.mitarbeit_nachtraege[0] = nachtrag(0);
        p.mitarbeit_nachtraege[0].schluessel = "x".repeat(SCHLUESSEL_BYTES_MAX + 1);
        assert!(p.check().is_err(), "Schlüssel zu lang");
        p.mitarbeit_nachtraege[0] = nachtrag(0);
        p.mitarbeit_nachtraege[0].gegen = Some("x".repeat(SCHLUESSEL_BYTES_MAX + 1));
        assert!(p.check().is_err(), "Gegenstück zu lang");
        p.mitarbeit_nachtraege[0].gegen = Some("x".repeat(SCHLUESSEL_BYTES_MAX));
        assert!(p.check().is_ok(), "Gegenstück an der Grenze");
    }

    #[test]
    fn listen_ueber_der_grenze_und_doppelte_einsaetze_sind_ungueltig() {
        let l = EinsatzLieferung {
            kennung: "a/1".into(),
            ..Default::default()
        };
        let mut p = SpiegelPaket {
            lieferungen: vec![l.clone(), l],
            ..Default::default()
        };
        assert!(p.check().is_err(), "doppelt");
        p.lieferungen.pop();
        assert!(p.check().is_ok());
        p.staende = vec![
            EinsatzStand {
                kennung: "x".into(),
                stand: 0,
                bruch: Vec::new(),
                aussen: None,
            };
            EINSAETZE_MAX + 1
        ];
        assert!(p.check().is_err());
        p.staende.clear();
        let ende = Lebensende {
            kennung: "x".into(),
            art: LEBENSENDE_GELOESCHT.into(),
            stand: 0,
            kategorien: Vec::new(),
        };
        p.lebensende = vec![ende.clone(); EINSAETZE_MAX + 1];
        assert!(p.check().is_err(), "zu viele Lebensenden");
        p.lebensende = vec![Lebensende {
            kategorien: vec![
                KategorieFrist {
                    kategorie: "anhaenge".into(),
                    frist_bis: None,
                    rechtsgrundlage: "RG".into(),
                    vorgemerkt_at: None,
                    geschwaerzt_at: None,
                    frist_gesetzt_at: None,
                };
                KATEGORIEN_MAX + 1
            ],
            ..ende
        }];
        assert!(p.check().is_err(), "zu viele Kategorien");
        p.lebensende.clear();
        p.lebensende_quittungen = vec![
            LebensendeQuittung {
                kennung: "x".into(),
                ergebnis: VERWAHRUNG_WARTET.into(),
                grund: None,
                epoche: None,
            };
            EINSAETZE_MAX + 1
        ];
        assert!(p.check().is_err(), "zu viele Quittungen");
    }

    #[test]
    fn zu_viele_akten_und_ueberlange_kennungen_sind_ungueltig() {
        let mut p = SpiegelPaket {
            akten: vec!["a/1-x".into(); EINSAETZE_MAX],
            ..Default::default()
        };
        assert!(p.check().is_ok());
        p.akten.push("a/2-y".into());
        assert!(p.check().is_err(), "zu viele Akten");
        p.akten = vec!["k".repeat(KENNUNG_BYTES_MAX)];
        assert!(p.check().is_ok());
        p.akten = vec!["k".repeat(KENNUNG_BYTES_MAX + 1)];
        assert!(p.check().is_err(), "Kennung zu lang");
        // Nur druckbares ASCII ohne Anführungszeichen und Rückstrich: Alles andere belegte im
        // JSON mehr als seine Länge (ein Steuerzeichen sechs Byte).
        for k in ["hub/ä", "hub/\u{1}", "hub/a b", "hub/\"", "hub/\\"] {
            p.akten = vec![k.to_string()];
            assert!(p.check().is_err(), "{k:?}");
        }
        p.akten = vec!["3f2a9c1e-0000-4000-8000-123456789abc/42-ab12cd34".into()];
        assert!(p.check().is_ok());
    }

    /// Eine nennbare Kennung belegt im Paket genau ihre Länge plus Anführungszeichen und Komma:
    /// Darauf rechnen `AKTEN_BYTES_MAX` und das Budget in `abgleich`.
    #[test]
    fn nennbare_kennungen_belegen_im_json_hoechstens_das_berechnete() {
        let voll = vec!["!".repeat(KENNUNG_BYTES_MAX); EINSAETZE_MAX];
        assert!(voll.iter().all(|k| is_kennung_nennbar(k)));
        let json = serde_json::to_vec(&voll).unwrap();
        assert!(json.len() <= AKTEN_BYTES_MAX + 2, "{}", json.len());
        // Jedes druckbare ASCII-Zeichen außer `"` und `\` steht im JSON unverändert.
        let alle: String = (0x21u8..0x7f)
            .filter(|b| *b != b'"' && *b != b'\\')
            .map(char::from)
            .collect();
        assert!(is_kennung_nennbar(&alle));
        assert_eq!(
            serde_json::to_string(&alle).unwrap().len(),
            alle.len() + 2,
            "keine Maskierung"
        );
    }

    fn meldung(id: i64) -> HelferMeldung {
        HelferMeldung {
            id,
            kennung: "00000000-0000-4000-8000-000000000001".into(),
            einsatz: "elw/1-ab".into(),
            art: vermittlung::MeldungArt::Abgemeldet.as_str().into(),
            daten: serde_json::json!({}),
            seit: "2026-12-03 08:00:00".into(),
        }
    }

    fn position() -> HelferPosition {
        HelferPosition {
            kennung: "00000000-0000-4000-8000-000000000001".into(),
            lat: 52.5,
            lon: 13.4,
            genauigkeit: Some(12.0),
            zeitpunkt: "2026-12-03 08:00:00".into(),
        }
    }

    /// LLH-2392: Eine Meldungsart, die diese Seite nicht kennt, macht das Paket nicht unlesbar
    /// (additives Protokoll, `PROTOKOLL` bleibt 6): Sie ist als unbekannt erkennbar, die übrigen
    /// Meldungen bleiben nutzbar.
    #[test]
    fn unbekannte_meldungsart_bricht_das_paket_nicht() {
        let json = serde_json::json!({
            "helfer_meldungen": [
                {"id": 1, "kennung": "00000000-0000-4000-8000-000000000001",
                 "einsatz": "elw/1-ab", "art": "standort", "daten": {"x": 1},
                 "seit": "2026-12-03 08:00:00"},
                {"id": 2, "kennung": "00000000-0000-4000-8000-000000000001",
                 "einsatz": "elw/1-ab", "art": "raus", "daten": {},
                 "seit": "2026-12-03 08:00:01"},
            ],
        });
        let p: SpiegelPaket = serde_json::from_value(json).expect("Paket muss lesbar bleiben");
        assert_eq!(p.helfer_meldungen.len(), 2);
        assert_eq!(p.helfer_meldungen[0].art(), None, "unbekannt erkennbar");
        assert_eq!(
            p.helfer_meldungen[1].art(),
            Some(vermittlung::MeldungArt::Raus)
        );
        assert!(
            p.check().is_ok(),
            "die Prüfung lässt die unbekannte Art durch"
        );
    }

    /// LLH-2392: Anzahlen, Kennungen, Daten und Koordinaten der Helferfelder haben Grenzen.
    #[test]
    fn helferfelder_haben_grenzen() {
        use vermittlung::{
            HELFER_DATEN_BYTES_MAX, HELFER_ENTSCHEIDE_MAX, HELFER_MELDUNGEN_MAX,
            HELFER_POSITIONEN_MAX, HELFER_QUITTUNGEN_MAX, KENNUNG_BYTES_MAX as HELFER_KENNUNG,
        };
        let entscheid = HelferEntscheid {
            kennung: "00000000-0000-4000-8000-000000000001".into(),
            art: "bestaetigt".into(),
            daten: serde_json::json!({}),
        };
        let voll = SpiegelPaket {
            helfer_meldungen: (0..HELFER_MELDUNGEN_MAX as i64).map(meldung).collect(),
            helfer_entscheid_quittungen: vec!["k".into(); HELFER_QUITTUNGEN_MAX],
            helfer_positionen: vec![position(); HELFER_POSITIONEN_MAX],
            helfer_meldung_quittungen: vec![1; HELFER_QUITTUNGEN_MAX],
            helfer_entscheide: vec![entscheid.clone(); HELFER_ENTSCHEIDE_MAX],
            helfer_positionen_gewuenscht: vec!["k".into(); HELFER_POSITIONEN_MAX],
            ..Default::default()
        };
        assert!(voll.check().is_ok(), "an der Grenze");
        let mut p = voll.clone();
        p.helfer_meldungen
            .push(meldung(HELFER_MELDUNGEN_MAX as i64));
        assert!(p.check().is_err(), "201 Meldungen");
        let mut p = voll.clone();
        p.helfer_meldung_quittungen.push(1);
        assert!(p.check().is_err(), "eine Meldungs-Quittung zu viel");
        let mut p = voll.clone();
        p.helfer_entscheid_quittungen.push("k".into());
        assert!(p.check().is_err(), "eine Entscheid-Quittung zu viel");
        let mut p = voll.clone();
        p.helfer_entscheide.push(entscheid);
        assert!(p.check().is_err(), "ein Entscheid zu viel");
        let mut p = voll.clone();
        p.helfer_positionen.push(position());
        assert!(p.check().is_err(), "eine Position zu viel");
        let mut p = voll.clone();
        p.helfer_positionen_gewuenscht.push("k".into());
        assert!(p.check().is_err(), "eine gewünschte Position zu viel");

        let lang = "k".repeat(HELFER_KENNUNG + 1);
        assert_eq!(lang.len(), 37);
        let mut p = voll.clone();
        p.helfer_meldungen[0].kennung = lang.clone();
        assert!(p.check().is_err(), "Kennung mit 37 Byte");
        let mut p = voll.clone();
        p.helfer_meldungen[0].kennung = "k".repeat(HELFER_KENNUNG);
        assert!(p.check().is_ok(), "Kennung mit 36 Byte");
        let mut p = voll.clone();
        p.helfer_entscheide[0].kennung = lang.clone();
        assert!(p.check().is_err(), "Kennung eines Entscheids");
        let mut p = voll.clone();
        p.helfer_positionen[0].kennung = lang.clone();
        assert!(p.check().is_err(), "Kennung einer Position");
        let mut p = voll.clone();
        p.helfer_positionen_gewuenscht[0] = lang.clone();
        assert!(p.check().is_err(), "gewünschte Kennung");
        let mut p = voll.clone();
        p.helfer_entscheid_quittungen[0] = lang;
        assert!(p.check().is_err(), "quittierte Kennung");
        let mut p = voll.clone();
        p.helfer_meldungen[0].einsatz = "e".repeat(KENNUNG_BYTES_MAX + 1);
        assert!(p.check().is_err(), "Einsatzkennung nicht nennbar");

        let gross = serde_json::json!({ "x": "d".repeat(HELFER_DATEN_BYTES_MAX) });
        let mut p = voll.clone();
        p.helfer_meldungen[0].daten = gross.clone();
        assert!(p.check().is_err(), "Daten einer Meldung über 16 KiB");
        let mut p = voll.clone();
        p.helfer_entscheide[0].daten = gross;
        assert!(p.check().is_err(), "Daten eines Entscheids über 16 KiB");

        for (lat, lon, genauigkeit, was) in [
            (91.0, 13.4, None, "lat 91"),
            (-90.5, 13.4, None, "lat unter -90"),
            (52.5, 180.5, None, "lon über 180"),
            (52.5, -181.0, None, "lon unter -180"),
            (52.5, 13.4, Some(-1.0), "Genauigkeit negativ"),
            (52.5, 13.4, Some(f64::INFINITY), "Genauigkeit unendlich"),
            (f64::NAN, 13.4, None, "lat keine Zahl"),
        ] {
            let mut p = voll.clone();
            p.helfer_positionen[0].lat = lat;
            p.helfer_positionen[0].lon = lon;
            p.helfer_positionen[0].genauigkeit = genauigkeit;
            let fehler = p.check().expect_err(was);
            assert!(
                !fehler.contains("91"),
                "keine Koordinate im Fehlertext: {fehler}"
            );
        }
        let mut p = voll;
        p.helfer_positionen[0].lat = 90.0;
        p.helfer_positionen[0].lon = -180.0;
        p.helfer_positionen[0].genauigkeit = Some(0.0);
        assert!(p.check().is_ok(), "Ränder gelten");
    }

    /// LLH-2392: `art` von Meldung und Entscheid und die Zeitpunkte `seit` und `zeitpunkt` haben
    /// eine Längengrenze; ohne sie trüge ein Paket beliebig lange Texte bis an die Paketgrenze.
    #[test]
    fn helferfelder_begrenzen_art_und_zeitpunkt() {
        use vermittlung::{ART_BYTES_MAX, ZEITPUNKT_BYTES_MAX};
        assert_eq!((ART_BYTES_MAX, ZEITPUNKT_BYTES_MAX), (32, 40));
        let entscheid = HelferEntscheid {
            kennung: "00000000-0000-4000-8000-000000000001".into(),
            art: "a".repeat(ART_BYTES_MAX),
            daten: serde_json::json!({}),
        };
        let mut grenze = SpiegelPaket {
            helfer_meldungen: vec![meldung(1)],
            helfer_entscheide: vec![entscheid],
            helfer_positionen: vec![position()],
            ..Default::default()
        };
        grenze.helfer_meldungen[0].art = "a".repeat(ART_BYTES_MAX);
        grenze.helfer_meldungen[0].seit = "s".repeat(ZEITPUNKT_BYTES_MAX);
        grenze.helfer_positionen[0].zeitpunkt = "z".repeat(ZEITPUNKT_BYTES_MAX);
        assert!(grenze.check().is_ok(), "an der Grenze");
        assert!(grenze.helfer_meldungen[0].is_gueltig());
        assert!(grenze.helfer_positionen[0].is_gueltig());

        let mut p = grenze.clone();
        p.helfer_entscheide[0].art.push('a');
        assert!(p.check().is_err(), "Art eines Entscheids mit 33 Byte");
        let mut p = grenze.clone();
        p.helfer_meldungen[0].art.push('a');
        assert!(p.check().is_err(), "Art einer Meldung mit 33 Byte");
        assert!(
            !p.helfer_meldungen[0].is_gueltig(),
            "der Hub stellt sie nicht zu"
        );
        let mut p = grenze.clone();
        p.helfer_meldungen[0].seit.push('s');
        assert!(p.check().is_err(), "`seit` mit 41 Byte");
        let mut p = grenze;
        p.helfer_positionen[0].zeitpunkt.push('z');
        assert!(p.check().is_err(), "`zeitpunkt` mit 41 Byte");
        assert!(!p.helfer_positionen[0].is_gueltig());
    }

    /// Die Helferfelder gehen wie Nachträge und Hinweise aus der Reserve: die Antwort des Hubs
    /// in sieben Achteln, die Anfrage des ELW in drei Vierteln.
    #[test]
    fn helferfelder_passen_in_die_reserve() {
        use super::super::hinweis::HINWEISE_BYTES_MAX;
        use super::super::nachtrag::NACHTRAEGE_BYTES_MAX;
        use vermittlung::{HELFER_ANFRAGE_BYTES_MAX, HELFER_ANTWORT_BYTES_MAX};
        assert!(
            NACHTRAEGE_BYTES_MAX + HINWEISE_BYTES_MAX + HELFER_ANTWORT_BYTES_MAX <= RESERVE * 7 / 8
        );
        assert!(
            NACHTRAEGE_BYTES_MAX + HINWEISE_BYTES_MAX + HELFER_ANFRAGE_BYTES_MAX <= RESERVE * 3 / 4
        );
    }

    #[test]
    fn altes_paket_ohne_helferfelder_liest_sich() {
        let p: SpiegelPaket = serde_json::from_str(r#"{"staende":[]}"#).unwrap();
        assert!(p.helfer_meldungen.is_empty());
        assert!(p.helfer_entscheid_quittungen.is_empty());
        assert!(p.helfer_positionen.is_empty());
        assert!(p.helfer_meldung_quittungen.is_empty());
        assert!(p.helfer_entscheide.is_empty());
        assert!(p.helfer_positionen_gewuenscht.is_empty());
        assert!(p.check().is_ok());
        let json = serde_json::to_string(&SpiegelPaket::default()).unwrap();
        assert!(
            !json.contains("helfer_"),
            "leere Felder gehen nicht hinaus: {json}"
        );
        let p = SpiegelPaket {
            helfer_meldung_quittungen: vec![7],
            ..Default::default()
        };
        let json = serde_json::to_value(&p).unwrap();
        assert_eq!(json["helfer_meldung_quittungen"], serde_json::json!([7]));
        assert!(json.get("helfer_meldungen").is_none());
        let zurueck: SpiegelPaket = serde_json::from_value(json).unwrap();
        assert_eq!(zurueck.helfer_meldung_quittungen, [7]);
    }

    #[test]
    fn lieferung_mit_stand_vor_dem_beginn_ist_ungueltig() {
        let mut p = SpiegelPaket {
            lieferungen: vec![EinsatzLieferung {
                kennung: "a/1".into(),
                seit: 5,
                bis: 5,
                ..Default::default()
            }],
            ..Default::default()
        };
        assert!(p.check().is_ok());
        p.lieferungen[0].seit = 6;
        assert!(p.check().is_err());
    }
}
