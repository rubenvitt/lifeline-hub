#!/usr/bin/env python3
"""Erzeugt die Boards des Entwurfs LLH-2298 (Material im Feld am Tablet) als .dc.html.

Farben aus project/tokens.json des Design Systems „Lifeline Hub“ (Nacht/Tag), Dichten aus
theme/tokens.ts (komfortabel 48 px, handschuh 72 px). Namen und Daten aus der Übungslage.
"""
import json
import os

OUT = os.path.join(os.path.dirname(__file__), "project")
os.makedirs(OUT, exist_ok=True)

NACHT = dict(
    grund="#08090b", flaeche="#151719", flaeche2="#1f2123", flaeche3="#27292b", linie="#22262b",
    linie_stark="#2e343a", text="#e8ebee", text2="#c6ccd2", gedaempft="#9fa7b0", schwach="#9199a2",
    bedien="#4d94d6", bedien_text="#8ec2f0", auf_bedien="#08090b", auswahl="#08172b",
    steuer="#6c747d", gesperrt="#9ca4ad",
    normal="#52c41a", normal_text="#7ddc4a", normal_fl="#0d1a0a",
    achtung="#e8cc3a", achtung_text="#e8cc3a", achtung_fl="#1c1705",
    alarm="#ff6b6b", alarm_text="#ff6b6b", alarm_fl="#1c0a0d",
    bedien_fl="#0d1620", neutral_fl="#27292b", neutral_text="#c6ccd2", neutral_kante="#9199a2",
    sammel="#2e343a",
)
TAG = dict(
    grund="#e6e7e9", flaeche="#ffffff", flaeche2="#f2f3f5", flaeche3="#dbdcde", linie="#d4d8dd",
    linie_stark="#b9bfc6", text="#111418", text2="#272d34", gedaempft="#323941", schwach="#3d454e",
    bedien="#154e84", bedien_text="#114577", auf_bedien="#ffffff", auswahl="#dbe7f5",
    steuer="#747c85", gesperrt="#525a63",
    normal="#1c6640", normal_text="#155234", normal_fl="#e3f1e8",
    achtung="#7a5200", achtung_text="#604200", achtung_fl="#f7efd5",
    alarm="#b02318", alarm_text="#88140d", alarm_fl="#f9e3e3",
    bedien_fl="#e4edf7", neutral_fl="#dbdcde", neutral_text="#272d34", neutral_kante="#3d454e",
    sammel="#b9bfc6",
)
# Rahmen (Gerätekopf, Navigation) in beiden Modi dunkel.
RAHMEN = dict(grund="#0c0e11", aktiv="#16191d", linie="#22262b", text="#e8ebee",
              gedaempft="#a0a8b1", alarm="#ff7070", bedien="#4d94d6")

DICHTE = {
    "komfortabel": dict(ctl=48, kopf=56, nav=64, pad=24, gap=12, zeile=64),
    "handschuh": dict(ctl=72, kopf=72, nav=88, pad=24, gap=16, zeile=104),
}

STATUS = {
    "einsatzbereit": ("normal", "●"),
    "im Einsatz": ("bedien", "●"),
    "defekt": ("alarm", "▲"),
    "verbraucht": ("alarm", "▲"),
    "Desinfektion nötig": ("achtung", "◆"),
    "aufgebraucht": ("alarm", "▲"),
    "knapp": ("achtung", "◆"),
}


def chip(c, label, gross=False):
    rolle, zeichen = STATUS[label]
    fl = {"normal": c["normal_fl"], "bedien": c["bedien_fl"], "alarm": c["alarm_fl"], "achtung": c["achtung_fl"]}[rolle]
    tx = {"normal": c["normal_text"], "bedien": c["bedien_text"], "alarm": c["alarm_text"], "achtung": c["achtung_text"]}[rolle]
    ka = {"normal": c["normal"], "bedien": c["bedien"], "alarm": c["alarm"], "achtung": c["achtung"]}[rolle]
    h = 32 if gross else 24
    fs = 14 if gross else 12
    return (f'<span style="display:inline-flex;align-items:center;gap:6px;height:{h}px;padding:0 10px;'
            f'background:{fl};color:{tx};border:1px solid {ka};font-size:{fs}px;white-space:nowrap">'
            f'<span aria-hidden="true" style="color:{ka};font-size:{fs-2}px">{zeichen}</span>{label}</span>')


def knopf(c, d, label, art="sek", breite=None, gesperrt=False, extra=""):
    h = DICHTE[d]["ctl"]
    w = f"min-width:{breite}px;" if breite else ""
    if art == "pri":
        st = f"background:{c['bedien']};color:{c['auf_bedien']};border:1px solid {c['bedien']};font-weight:600;"
    elif art == "txt":
        st = f"background:transparent;color:{c['bedien_text']};border:1px solid transparent;"
    else:
        st = f"background:{c['flaeche2']};color:{c['text']};border:1px solid {c['steuer']};font-weight:600;"
    if gesperrt:
        st = f"background:{c['flaeche3']};color:{c['gesperrt']};border:1px solid {c['linie_stark']};font-weight:600;"
    dis = " disabled" if gesperrt else ""
    return (f'<button type="button"{dis} style="height:{h}px;{w}padding:0 20px;font:inherit;font-size:15px;{st}'
            f'display:inline-flex;align-items:center;justify-content:center;gap:8px;cursor:pointer;box-sizing:border-box;{extra}">{label}</button>')


WLAN = ('<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="{f}" stroke-width="2">'
        '<path d="M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0"/><path d="M12 19.5h.01"/>{x}</svg>')


def kopf(d, stelle, geraet, stand, offline=False):
    h = DICHTE[d]["kopf"]
    r = RAHMEN
    wl = WLAN.format(f=r["alarm"] if offline else "#52c41a", x='<path d="M3 3l18 18"/>' if offline else "")
    verb = (f'<span style="color:{r["alarm"]};font-size:12px;font-weight:600;letter-spacing:.14em">OFFLINE</span>'
            if offline else "")
    zelle = f"height:{h}px;display:flex;align-items:center;padding:0 20px;border-left:1px solid {r['linie']};gap:10px"
    return f'''<header style="height:{h}px;flex-shrink:0;background:{r['grund']};border-bottom:1px solid {r['linie']};display:flex;align-items:center;color:{r['text']}">
  <div style="width:{h+16}px;height:{h}px;display:flex;align-items:center;justify-content:center;border-right:1px solid {r['linie']}"><div aria-hidden="true" style="width:14px;height:14px;background:#a8071a"></div></div>
  <div style="flex:1;display:flex;align-items:baseline;gap:10px;padding:0 20px"><strong style="font-size:15px">{stelle}</strong><span style="color:{r['gedaempft']};font-size:15px">{geraet}</span></div>
  <div style="{zelle};font-size:12px;color:{r['gedaempft']}">Kopplung noch 23 h</div>
  <div style="{zelle}">{wl}{verb}</div>
  <div style="{zelle}"><span class="mono" style="font-size:15px">{stand}</span></div>
  <div style="{zelle}"><button type="button" aria-label="Gerätemenü" style="background:none;border:0;color:{r['text']};width:{min(h,72)-16}px;height:{min(h,72)-16}px;font-size:22px;cursor:pointer">≡</button></div>
</header>'''


ICON = {
    "Patienten": '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14c2.8 0 5 2.2 5 5"/>',
    "Aufnahme": '<circle cx="10" cy="8" r="3.5"/><path d="M3 20c0-3.6 3.1-6.5 7-6.5"/><circle cx="17.5" cy="17.5" r="3.5"/><path d="M17.5 15.5v4M15.5 17.5h4"/>',
    "Grundriss": '<rect x="3" y="4" width="18" height="16"/><path d="M3 10h18M3 15h18M9 4v16M15 4v16"/>',
    "Material": '<path d="M3 8l9-4 9 4-9 4-9-4z"/><path d="M3 8v8l9 4 9-4V8"/><path d="M12 12v8"/>',
    "Raum": '<rect x="3" y="5" width="18" height="14"/><path d="M3 9h18M8 13h3M8 16h6"/>',
    "Melden": '<path d="M4 5h16v11H9l-5 4z"/>',
}


def nav(d, tabs, aktiv):
    h = DICHTE[d]["nav"]
    r = RAHMEN
    teile = []
    for t in tabs:
        ist = t == aktiv
        bg = r["aktiv"] if ist else r["grund"]
        kante = f"box-shadow:inset 0 3px 0 {r['bedien']};" if ist else ""
        cur = ' aria-current="page"' if ist else ""
        teile.append(
            f'<a href="#"{cur} style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;'
            f'text-decoration:none;color:{r["text"] if ist else r["gedaempft"]};background:{bg};{kante}font-size:13px">'
            f'<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">{ICON[t]}</svg>{t}</a>')
    return (f'<nav aria-label="Ansicht" style="height:{h}px;flex-shrink:0;display:flex;background:{r["grund"]};'
            f'border-top:1px solid {r["linie"]}">' + "".join(teile) + "</nav>")


def seite(titel, w, h, c, body, helm=""):
    return f'''<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<title>{titel}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<style>
@font-face{{font-family:"LFH Archivo";src:url("ds/lifeline-hub/fonts/lfh-archivo-400.woff2") format("woff2");font-weight:400}}
@font-face{{font-family:"LFH Archivo";src:url("ds/lifeline-hub/fonts/lfh-archivo-600.woff2") format("woff2");font-weight:600}}
@font-face{{font-family:"LFH Mono";src:url("ds/lifeline-hub/fonts/lfh-jetbrains-mono-500.woff2") format("woff2");font-weight:500}}
body{{margin:0}}
a{{color:{c['bedien_text']}}}a:hover{{color:{c['bedien']}}}
.mono{{font-family:"LFH Mono",ui-monospace,monospace;font-weight:500;font-variant-numeric:tabular-nums}}
.aug{{font-size:11px;letter-spacing:.14em;text-transform:uppercase;font-weight:600;color:{c['schwach']}}}
{helm}
</style>
</helmet>
<div style="width:{w}px;height:{h}px;background:{c['grund']};font-family:'LFH Archivo',system-ui,sans-serif;font-size:15px;color:{c['text']};display:flex;flex-direction:column;overflow:hidden;position:relative">
{body}
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{{"$preview":{{"width":{w},"height":{h}}}}}'>
class Component extends DCLogic {{
  renderVals() {{ return {{}}; }}
}}
</script>
</body>
</html>
'''


def restbalken(c, menge, rest, gezaehlt=0, ausstehend=0, breite=200, hoehe=8):
    """Balken: entnommen (gedämpft) | Sammlung (bedien) | ausstehend (schraffiert) | Rest (Grund)."""
    def px(n):
        return round(breite * n / menge)
    entn = menge - rest
    teile = [
        (px(rest - gezaehlt - ausstehend), c["normal"] if rest / menge > 0.2 else c["achtung"]),
        (px(ausstehend), c["sammel"]),
        (px(gezaehlt), c["bedien"]),
        (px(entn), c["flaeche3"]),
    ]
    inner = "".join(f'<span style="width:{w}px;background:{f}"></span>' for w, f in teile if w > 0)
    return (f'<span aria-hidden="true" style="display:flex;width:{breite}px;height:{hoehe}px;gap:2px;'
            f'background:{c["flaeche3"]}">{inner}</span>')


# ---------------------------------------------------------------- Daten der Übungslage (UHS)
VERBRAUCH = [
    # bezeichnung, kategorie, menge, rest, status, marke
    ("Rettungsdecken", "Wärmeerhalt", 50, 38, "einsatzbereit", None),
    ("Verbandpäckchen groß", "Verbandmaterial", 40, 7, "einsatzbereit", "knapp"),
    ("Kühlkompressen", "Verbandmaterial", 20, 0, "einsatzbereit", "aufgebraucht"),
    ("Wasserflaschen 0,5 l", "Spende · ad-hoc", 96, 66, "einsatzbereit", None),
]
GERAETE = [
    ("Absaugpumpe", "Absaugung · Inv. 0417", "einsatzbereit"),
    ("Vakuummatratze", "Lagerung · Inv. 0212", "Desinfektion nötig"),
    ("Trage", "Transport", "im Einsatz"),
]


def zeile_verbrauch(c, d, b, kat, menge, rest, status, marke, ausstehend=0, offline=False):
    D = DICHTE[d]
    marken = chip(c, marke) if marke else ""
    gesperrt = rest == 0
    aus = (f'<span class="mono" style="color:{c["bedien_text"]};font-size:13px">−{ausstehend} ausstehend</span>'
           if ausstehend else "")
    knopf_label = "Entnehmen"
    return f'''<div style="height:{D['zeile']}px;display:flex;align-items:center;gap:20px;padding:0 20px;border-bottom:1px solid {c['linie']};background:{c['flaeche']}">
  <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:2px">
    <span style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{b}</span>
    <span style="font-size:12px;color:{c['schwach']}">{kat}</span>
  </div>
  <div style="width:220px;display:flex;flex-direction:column;gap:6px">
    <span style="display:flex;align-items:baseline;gap:6px"><span class="mono" style="font-size:22px">{rest}</span><span style="font-size:13px;color:{c['gedaempft']}">von <span class="mono">{menge}</span></span>{aus}</span>
    {restbalken(c, menge, rest, ausstehend=ausstehend, breite=200, hoehe=6)}
  </div>
  <div style="width:150px;display:flex;justify-content:flex-start">{marken}</div>
  {knopf(c, d, knopf_label, art="sek", breite=210, gesperrt=gesperrt)}
</div>'''


def zeile_geraet(c, d, b, kat, status, offline=False):
    D = DICHTE[d]
    return f'''<div style="height:{D['zeile']}px;display:flex;align-items:center;gap:20px;padding:0 20px;border-bottom:1px solid {c['linie']};background:{c['flaeche']}">
  <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:2px">
    <span style="font-weight:600">{b}</span>
    <span style="font-size:12px;color:{c['schwach']}">{kat}</span>
  </div>
  <div style="width:220px;flex-shrink:0"><span class="mono" style="font-size:22px">1</span> <span style="font-size:13px;color:{c['gedaempft']}">Stück</span></div>
  <div style="width:150px"></div>
  {knopf(c, d, chip(c, status), art="sek", breite=210, gesperrt=offline, extra="padding:0 12px;width:210px;")}
</div>'''


def seitenkopf(c, d, titel, meta, rechts="", zurueck=None):
    D = DICHTE[d]
    zb = ""
    if zurueck:
        zb = (f'<a href="#" style="height:{D["ctl"]}px;display:inline-flex;align-items:center;gap:8px;padding:0 16px 0 8px;'
              f'border:1px solid {c["steuer"]};background:{c["flaeche2"]};color:{c["text"]};text-decoration:none;font-weight:600">'
              f'<span aria-hidden="true" style="font-size:20px">‹</span>{zurueck}</a>')
    return f'''<div style="display:flex;align-items:center;gap:16px;padding:{12 if d=='komfortabel' else 16}px {D['pad']}px;border-bottom:1px solid {c['linie']};flex-shrink:0">
  {zb}
  <h1 style="margin:0;font-size:{16 if d=='komfortabel' else 20}px;font-weight:600">{titel}</h1>
  <span style="font-size:12px;color:{c['schwach']}">{meta}</span>
  <span style="flex:1"></span>
  {rechts}
</div>'''


UHS_TABS = ["Patienten", "Aufnahme", "Grundriss", "Material"]


# ---------------------------------------------------------------- Board 1: Liste, komfortabel
def board_liste(c, d="komfortabel"):
    zeilen_v = "\n".join(zeile_verbrauch(c, d, *v) for v in VERBRAUCH)
    zeilen_g = "\n".join(zeile_geraet(c, d, *g) for g in GERAETE)
    body = kopf(d, "Turnhalle Musterstadt", "Tablet Eingang", "1033")
    body += f'''<main style="flex:1;min-height:0;display:flex;flex-direction:column">
{seitenkopf(c, d, "Material", "Turnhalle Musterstadt · Stand 1033", knopf(c, d, "Nachschub melden"))}
<div style="flex:1;overflow:hidden;padding:12px 24px 0;display:flex;flex-direction:column;gap:8px">
  <div style="display:flex;align-items:center;gap:16px;font-size:13px;color:{c['gedaempft']}"><span><span class="mono">7</span> Posten</span><span><span class="mono" style="color:{c['achtung_text']}">1</span> knapp</span><span><span class="mono" style="color:{c['alarm_text']}">2</span> Ausfall</span></div>
  <div class="aug" style="padding-top:4px">Verbrauchsgut</div>
  <div style="border:1px solid {c['linie']};border-bottom:0">{zeilen_v}</div>
  <div class="aug" style="padding-top:8px">Gerät</div>
  <div style="border:1px solid {c['linie']};border-bottom:0">{zeilen_g}</div>
</div>
</main>
{nav(d, UHS_TABS, "Material")}'''
    return body


# ---------------------------------------------------------------- Board 2: Zählansicht, Handschuh
def board_zaehlen(c, d="handschuh"):
    D = DICHTE[d]
    menge, rest, gezaehlt = 50, 38, 3
    kz = lambda aug, wert, einh, farbe=None, kante=None: (
        f'<div style="flex:1;padding:14px 20px;background:{c["flaeche"]};{"box-shadow:inset 4px 0 0 " + kante + ";" if kante else ""}">'
        f'<div class="aug">{aug}</div><div style="display:flex;align-items:baseline;gap:6px">'
        f'<span class="mono" style="font-size:40px;line-height:1.2;color:{farbe or c["text"]}">{wert}</span>'
        f'<span style="font-size:13px;color:{c["gedaempft"]}">{einh}</span></div></div>')
    seg = lambda label, an: (
        f'<button type="button" aria-pressed="{"true" if an else "false"}" style="flex:1;height:{D["ctl"]}px;font:inherit;font-size:15px;font-weight:600;cursor:pointer;'
        f'background:{c["auswahl"] if an else c["flaeche2"]};color:{c["text"]};border:1px solid {c["bedien"] if an else c["steuer"]};'
        f'{"box-shadow:inset 0 -3px 0 " + c["bedien"] + ";" if an else ""}">{label}</button>')
    buchung = lambda zeit, n, wer: (
        f'<div style="display:flex;align-items:center;gap:20px;height:48px;border-bottom:1px solid {c["linie"]};padding:0 4px">'
        f'<span class="mono" style="width:56px">{zeit}</span><span class="mono" style="width:56px">{n}</span>'
        f'<span style="color:{c["gedaempft"]};font-size:13px">{wer}</span></div>')
    zt = lambda label, w=96: knopf(c, d, label, breite=w)
    body = kopf(d, "Turnhalle Musterstadt", "Tablet Eingang", "1034")
    body += f'''<main style="flex:1;min-height:0;display:flex;flex-direction:column">
{seitenkopf(c, d, "Rettungsdecken", "Verbrauchsgut · Wärmeerhalt", knopf(c, d, "Nachschub melden"), zurueck="Material")}
<div style="flex:1;min-height:0;display:flex;gap:24px;padding:16px 24px">
  <div style="flex:1;display:flex;flex-direction:column;gap:16px">
    <div style="display:flex;gap:1px;background:{c['linie']};border:1px solid {c['linie']}">
      {kz("Bestand", menge, "Stück")}
      {kz("Entnommen", menge - rest, "Stück")}
      {kz("Rest", rest - gezaehlt, "Stück danach", kante=c['bedien'])}
    </div>
    <div style="display:flex;flex-direction:column;gap:6px">
      {restbalken(c, menge, rest, gezaehlt=gezaehlt, breite=748, hoehe=10)}
      <span style="font-size:13px;color:{c['gedaempft']}">entnommen <span class="mono">12</span> · gezählt <span class="mono">3</span> · Rest <span class="mono">35</span></span>
    </div>
    <div role="group" aria-label="Richtung" style="display:flex;gap:0">{seg("Entnehmen", True)}{seg("Zurücklegen", False)}</div>
  </div>
  <div style="width:380px;display:flex;flex-direction:column">
    <div class="aug" style="padding-bottom:6px;border-bottom:1px solid {c['linie_stark']}">Letzte Buchungen</div>
    {buchung("1031", "−5", "Tablet Eingang")}
    {buchung("1008", "−4", "UHS-Laptop")}
    {buchung("0947", "−3", "Tablet Eingang")}
    {buchung("0915", "+0", "Disponiert · 50 Stück") if False else ""}
  </div>
</div>
<div style="flex-shrink:0;display:flex;align-items:center;gap:16px;padding:16px 24px;background:{c['flaeche2']};border-top:1px solid {c['linie']}">
  {zt("−1")}{zt("Menge …", 150)}{zt("+5")}{zt("+10")}
  <span style="flex:1"></span>
  <div style="width:220px;display:flex;flex-direction:column;gap:4px">
    <span><span class="mono" style="font-size:22px">3</span> gezählt</span>
    <span aria-hidden="true" style="height:3px;background:{c['flaeche3']};display:block"><span style="display:block;width:60%;height:3px;background:{c['bedien']}"></span></span>
    <span style="font-size:12px;color:{c['schwach']}">noch nicht gebucht</span>
  </div>
  {knopf(c, d, "Buchen", breite=130)}
  <button type="button" style="width:136px;height:104px;font:inherit;font-size:28px;font-weight:600;background:{c['bedien']};color:{c['auf_bedien']};border:0;cursor:pointer">+1</button>
</div>
</main>
{nav(d, UHS_TABS, "Material")}'''
    return body


# ---------------------------------------------------------------- Board 3: Gerät, Handschuh
def board_geraet(c, d="handschuh"):
    D = DICHTE[d]
    flaechen = [("einsatzbereit", False), ("im Einsatz", False), ("defekt", True),
                ("verbraucht", False), ("Desinfektion nötig", False)]

    def fl(label, an):
        rolle, z = STATUS[label]
        ka = {"normal": c["normal"], "bedien": c["bedien"], "alarm": c["alarm"], "achtung": c["achtung"]}[rolle]
        flc = {"normal": c["normal_fl"], "bedien": c["bedien_fl"], "alarm": c["alarm_fl"], "achtung": c["achtung_fl"]}[rolle]
        return (f'<button type="button" aria-pressed="{"true" if an else "false"}" style="flex:1;height:112px;font:inherit;font-size:16px;font-weight:600;cursor:pointer;'
                f'display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;'
                f'background:{flc if an else c["flaeche"]};color:{c["text"]};border:{3 if an else 1}px solid {ka if an else c["steuer"]}">'
                f'<span aria-hidden="true" style="color:{ka};font-size:20px">{z}</span>{label}</button>')
    body = kopf(d, "Turnhalle Musterstadt", "Tablet Eingang", "1036")
    body += f'''<main style="flex:1;min-height:0;display:flex;flex-direction:column">
{seitenkopf(c, d, "Absaugpumpe", "Gerät · Absaugung · Inv. 0417", knopf(c, d, "Ausfall melden"), zurueck="Material")}
<div style="flex:1;min-height:0;display:flex;flex-direction:column;gap:20px;padding:20px 24px">
  <div class="aug">Status</div>
  <div role="group" aria-label="Status" style="display:flex;gap:16px">{"".join(fl(l, a) for l, a in flaechen)}</div>
  <div style="display:flex;align-items:center;gap:16px">
    {knopf(c, d, "Bemerkung hinzufügen")}
  </div>
  <span style="flex:1"></span>
  <div role="status" style="display:flex;align-items:center;gap:20px;padding:0 0 0 20px;background:{c['flaeche2']};border:1px solid {c['linie_stark']}">
    <span style="flex:1">Absaugpumpe: einsatzbereit → defekt</span>
    <span class="mono" style="color:{c['gedaempft']};font-size:13px">1036</span>
    {knopf(c, d, "Rückgängig", art="txt", breite=180)}
  </div>
</div>
</main>
{nav(d, UHS_TABS, "Material")}'''
    return body


# ---------------------------------------------------------------- Board 4: Liste ohne Netz, Handschuh
def board_offline(c, d="handschuh"):
    zeilen = "\n".join([
        zeile_verbrauch(c, d, "Rettungsdecken", "Wärmeerhalt", 50, 38, "einsatzbereit", None, ausstehend=3, offline=True),
        zeile_verbrauch(c, d, "Verbandpäckchen groß", "Verbandmaterial", 40, 7, "einsatzbereit", "knapp", offline=True),
        zeile_verbrauch(c, d, "Kühlkompressen", "Verbandmaterial", 20, 0, "einsatzbereit", "aufgebraucht", offline=True),
        zeile_geraet(c, d, "Absaugpumpe", "Absaugung · Inv. 0417", "defekt", offline=True),
    ])
    body = kopf(d, "Turnhalle Musterstadt", "Tablet Eingang", "1029", offline=True)
    body += f'''<main style="flex:1;min-height:0;display:flex;flex-direction:column">
{seitenkopf(c, d, "Material", "Turnhalle Musterstadt · Stand 1029", knopf(c, d, "Nachschub melden"))}
<div style="flex:1;overflow:hidden;padding:12px 24px 0;display:flex;flex-direction:column;gap:8px">
  <div style="display:flex;align-items:center;gap:16px;font-size:13px;color:{c['gedaempft']}"><span><span class="mono">7</span> Posten</span><span><span class="mono" style="color:{c['achtung_text']}">1</span> knapp</span><span><span class="mono" style="color:{c['alarm_text']}">2</span> Ausfall</span><span style="flex:1"></span><span style="color:{c['bedien_text']}">Offline vorgemerkt · <span class="mono">1</span> Buchung</span></div>
  <div style="border:1px solid {c['linie']};border-bottom:0">{zeilen}</div>
  <span style="font-size:12px;color:{c['schwach']};align-self:flex-end">Status: Ohne Verbindung nicht änderbar</span>
</div>
</main>
{nav(d, UHS_TABS, "Material")}'''
    return body


# ---------------------------------------------------------------- Board 5: Weitergeben am BR
def board_weitergeben(c, d="komfortabel"):
    D = DICHTE[d]
    einheiten = [
        ("Bergungsgruppe 2", "THW OV Musterstadt · 0/2/7/9", "eingetroffen 0912", True),
        ("Wasserrettungszug Musterstadt", "DLRG · 1/3/12/16", "eingetroffen 0848", False),
        ("Fachgruppe Logistik", "THW OV Musterstadt · 0/1/5/6", "eingetroffen 0930", False),
        ("Betreuungsgruppe", "DRK · 0/1/8/9", "abgerufen 0955", False),
    ]

    def ez(n, meta, zeit, an):
        return (f'<button type="button" aria-pressed="{"true" if an else "false"}" style="width:100%;height:64px;font:inherit;text-align:left;cursor:pointer;'
                f'display:flex;align-items:center;gap:16px;padding:0 16px;background:{c["auswahl"] if an else c["flaeche"]};color:{c["text"]};'
                f'border:1px solid {c["bedien"] if an else c["linie"]};{"box-shadow:inset 4px 0 0 " + c["bedien"] + ";" if an else ""}">'
                f'<span style="flex:1;display:flex;flex-direction:column"><span style="font-weight:600">{n}</span>'
                f'<span style="font-size:12px;color:{c["schwach"]}">{meta}</span></span>'
                f'<span class="mono" style="font-size:13px;color:{c["gedaempft"]}">{zeit}</span></button>')
    body = kopf(d, "BR Sportplatz", "Tablet Einfahrt", "1002")
    body += f'''<main style="flex:1;min-height:0;display:flex;flex-direction:column">
{seitenkopf(c, d, "Sandsäcke weitergeben", "Verbrauchsgut · Hochwasserschutz · im Raum <span class='mono'>200</span>", "", zurueck="Raum")}
<div style="flex:1;min-height:0;display:flex;gap:32px;padding:20px 24px">
  <div style="width:440px;display:flex;flex-direction:column;gap:16px">
    <label class="aug" for="menge">Menge</label>
    <div style="display:flex;gap:8px">
      {knopf(c, d, "−10", breite=64)}{knopf(c, d, "−1", breite=56)}
      <input id="menge" value="50" inputmode="numeric" class="mono" style="width:120px;height:{D['ctl']}px;box-sizing:border-box;text-align:center;font-size:22px;background:{c['flaeche']};color:{c['text']};border:1px solid {c['steuer']}">
      {knopf(c, d, "+1", breite=56)}{knopf(c, d, "+10", breite=64)}
    </div>
    <div style="display:flex;gap:8px">{knopf(c, d, "25", breite=72)}{knopf(c, d, "50", breite=72)}{knopf(c, d, "100", breite=72)}{knopf(c, d, "alle 200", breite=120)}</div>
    <div style="margin-top:8px;padding:16px;background:{c['flaeche']};border:1px solid {c['linie']};display:flex;flex-direction:column;gap:8px">
      <div class="aug">Danach</div>
      <div style="display:flex;justify-content:space-between"><span>im Raum</span><span class="mono">150</span></div>
      <div style="display:flex;justify-content:space-between"><span>bei Bergungsgruppe 2</span><span class="mono">50</span></div>
    </div>
  </div>
  <div style="flex:1;display:flex;flex-direction:column;gap:8px">
    <div class="aug">An</div>
    {"".join(ez(*e) for e in einheiten)}
  </div>
</div>
<div style="flex-shrink:0;display:flex;justify-content:flex-end;gap:16px;padding:16px 24px;border-top:1px solid {c['linie']};background:{c['flaeche2']}">
  {knopf(c, d, "Abbrechen", art="txt")}{knopf(c, d, "Weitergeben", art="pri", breite=180)}
</div>
</main>
{nav(d, ["Raum", "Melden"], "Raum")}'''
    return body


# ---------------------------------------------------------------- Board 6: Nachschub melden
def board_nachschub(c, d="komfortabel"):
    D = DICHTE[d]
    seg = lambda opts, an: "".join(
        f'<button type="button" aria-pressed="{"true" if o == an else "false"}" style="height:{D["ctl"]}px;padding:0 20px;font:inherit;font-weight:600;cursor:pointer;'
        f'background:{c["auswahl"] if o == an else c["flaeche2"]};color:{c["text"]};border:1px solid {c["bedien"] if o == an else c["steuer"]}">{o}</button>'
        for o in opts)
    text = ("Nachschub UHS Turnhalle Musterstadt:\n– Verbandpäckchen groß: Rest 7 von 40\n"
            "– Kühlkompressen: aufgebraucht (0 von 20)")
    body = kopf(d, "Turnhalle Musterstadt", "Tablet Eingang", "1038")
    body += f'''<main style="flex:1;min-height:0;display:flex;flex-direction:column">
{seitenkopf(c, d, "Nachschub melden", "an die Einsatzleitung", "", zurueck="Material")}
<div style="flex:1;min-height:0;padding:20px 24px;display:flex;gap:32px">
  <form style="flex:1;max-width:760px;display:flex;flex-direction:column;gap:18px">
    <div style="display:flex;flex-direction:column;gap:6px">
      <label for="inhalt" style="font-size:13px;color:{c['gedaempft']}">Inhalt</label>
      <textarea id="inhalt" rows="5" style="font:inherit;font-size:15px;line-height:1.6;padding:12px;background:{c['flaeche']};color:{c['text']};border:1px solid {c['steuer']};resize:none;white-space:pre-line">{text}</textarea>
    </div>
    <div style="display:flex;flex-direction:column;gap:6px"><span style="font-size:13px;color:{c['gedaempft']}">Art</span><div style="display:flex">{seg(["Meldung", "Lagemeldung"], "Meldung")}</div></div>
    <div style="display:flex;flex-direction:column;gap:6px"><span style="font-size:13px;color:{c['gedaempft']}">Priorität</span><div style="display:flex">{seg(["normal", "dringend", "sofort"], "dringend")}</div></div>
    <div style="display:flex;gap:16px;padding-top:8px">{knopf(c, d, "Erfassen", art="pri", breite=160)}{knopf(c, d, "Abbrechen", art="txt")}</div>
  </form>
  <aside style="width:340px;display:flex;flex-direction:column;gap:8px">
    <div class="aug">Vorgeschlagen</div>
    <label style="display:flex;align-items:center;gap:12px;min-height:48px;padding:0 12px;background:{c['flaeche']};border:1px solid {c['linie']}"><input type="checkbox" checked style="width:22px;height:22px;accent-color:{c['bedien']}">Verbandpäckchen groß {chip(c, "knapp")}</label>
    <label style="display:flex;align-items:center;gap:12px;min-height:48px;padding:0 12px;background:{c['flaeche']};border:1px solid {c['linie']}"><input type="checkbox" checked style="width:22px;height:22px;accent-color:{c['bedien']}">Kühlkompressen {chip(c, "aufgebraucht")}</label>
    <label style="display:flex;align-items:center;gap:12px;min-height:48px;padding:0 12px;background:{c['flaeche']};border:1px solid {c['linie']}"><input type="checkbox" style="width:22px;height:22px;accent-color:{c['bedien']}">Rettungsdecken <span class="mono" style="color:{c['gedaempft']};font-size:13px">35 / 50</span></label>
  </aside>
</div>
</main>
{nav(d, UHS_TABS, "Material")}'''
    return body


BOARDS = [
    ("Main.dc.html", "UHS-Tablet · Reiter Material · komfortabel", NACHT, board_liste),
    ("Zaehlen.dc.html", "Entnehmen zählen · Handschuh · Nacht", NACHT, board_zaehlen),
    ("ZaehlenTag.dc.html", "Entnehmen zählen · Handschuh · Tag", TAG, board_zaehlen),
    ("Geraet.dc.html", "Gerät: Status setzen · Handschuh", NACHT, board_geraet),
    ("OhneNetz.dc.html", "Ohne Netz · Handschuh", NACHT, board_offline),
    ("Weitergeben.dc.html", "BR-Tablet: an Einheit weitergeben · komfortabel", NACHT, board_weitergeben),
    ("Nachschub.dc.html", "Nachschub melden · komfortabel", NACHT, board_nachschub),
]

W, H = 1280, 800
pos = {}
for i, (f, titel, c, fn) in enumerate(BOARDS):
    with open(os.path.join(OUT, f), "w") as fh:
        fh.write(seite(titel, W, H, c, fn(c)))
    pos[f] = {"x": (i % 2) * (W + 80), "y": (i // 2) * (H + 120), "w": W, "h": H, "title": titel}

canvas = {
    "v": 3,
    "createdOnFiles": {"v": 1, "at": "2026-12-08T18:40:00Z"},
    "title": "Material im Feld am Tablet (LLH-2298)",
    "launch": {"view": "canvas"},
    "pages": [],
    "boards": pos,
    "order": [b[0] for b in BOARDS],
    "notes": {
        "titel": {"x": 0, "y": -300, "text": "Material im Feld: UHS-Tablet und BR-Tablet buchen Verbrauch am eigenen Ort",
                  "kind": "title1", "maxW": 2640}
    },
    "designSystems": [{
        "title": "Lifeline Hub", "namespace": "lifeline-hub",
        "artifact": "https://claude.ai/artifact/DKJZJmJyX8CkE4dBJAPyF5",
        "version": None, "copiedAt": "2026-12-08T18:30:39Z",
    }],
}
with open(os.path.join(OUT, "canvas.json"), "w") as fh:
    json.dump(canvas, fh, ensure_ascii=False, indent=2)
print("ok", len(BOARDS))
