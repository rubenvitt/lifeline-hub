#!/usr/bin/env python3
"""Messlauf LLH-2754 (Wegwerf): tastet jede Sekunde /proc ab und meldet nach außen.

Der Prozess hält sich selbst im Speicher fest (mlockall) und fasst im Betrieb keine Platte an.
So meldet er auch dann noch, wenn die Platte steht oder der Speicher knapp ist. Kommt nichts mehr,
steht die ganze Maschine.
"""
import ctypes, http.client, json, os, socket, ssl, sys, threading, time

Z = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
REPO, SHA, KONTEXT = os.environ.get("REPO"), os.environ.get("SHA"), os.environ.get("KONTEXT")
TOKEN = os.environ.get("GH_TOKEN")
STAND = os.environ.get("STAND", "/dev/shm/zyklus")
GRENZE = int(os.environ.get("MELDUNGEN", "230"))
ROHDATEN = os.environ.get("ROHDATEN", "/dev/shm/messung.tsv")


def c(x, teiler):
    return Z[max(0, min(61, int(x / teiler)))]


def meminfo():
    d = {}
    with open("/proc/meminfo") as f:
        for z in f:
            k, v = z.split(":")
            d[k] = int(v.split()[0]) / 1024
    return d


def psi(art):
    try:
        with open("/proc/pressure/" + art) as f:
            for z in f:
                if z.startswith("full"):
                    return int(z.rsplit("total=", 1)[1])
    except OSError:
        pass
    return 0


def platte():
    w = 0
    with open("/proc/diskstats") as f:
        for z in f:
            t = z.split()
            n = t[2]
            if (n.startswith("sd") and n[-1].isalpha()) or (n.startswith(("vd", "nvme")) and "p" not in n[4:] and not n[-1:].isdigit() or n.endswith("n1")):
                w += int(t[9])
    return w / 2048


def linker():
    n = r = 0
    for p in os.listdir("/proc"):
        if p.isdigit():
            try:
                with open(f"/proc/{p}/comm") as f:
                    k = f.read().strip()
                if k in ("rust-lld", "ld.lld"):
                    n += 1
                elif k == "rustc":
                    r += 1
            except OSError:
                pass
    return n, r


proben, kern, spitze = [], [], {"avail_min": 1e9, "anon_max": 0, "dirty_max": 0, "swap_max": 0, "lld_max": 0, "schreib_max": 0, "io_max": 0, "mem_max": 0}
schloss = threading.Lock()


def tasten():
    io0, me0, pl0, t0 = psi("io"), psi("memory"), platte(), time.monotonic()
    with open(ROHDATEN, "w") as roh:
        roh.write("zeit\tzyklus\tavail\tfree\tanon\tdirty\tswap\tio%\tmem%\tlld\trustc\tMB/s\n")
        while True:
            time.sleep(1)
            m, io, me, pl, t = meminfo(), psi("io"), psi("memory"), platte(), time.monotonic()
            dt = t - t0
            iop, mep, mbs = (io - io0) / dt / 1e4, (me - me0) / dt / 1e4, (pl - pl0) / dt
            io0, me0, pl0, t0 = io, me, pl, t
            n, r = linker()
            dirty, swap = m["Dirty"] + m["Writeback"], m["SwapTotal"] - m["SwapFree"]
            try:
                zyk = open(STAND).read().strip()
            except OSError:
                zyk = "-"
            s = "".join([c(m["MemAvailable"], 256), c(m["MemFree"], 256), c(m["AnonPages"], 256), c(dirty, 128), c(swap, 64), c(iop, 2), c(mep, 2), c(n, 1), c(r, 1), c(mbs, 20)])
            if dt > 2.5:
                s += f"+{dt:.0f}s"
            knapp = m["MemAvailable"] < 4000 or iop > 50 or mep > 15 or dt > 2.5
            roh.write(f"{time.strftime('%H:%M:%S')}\t{zyk}\t{m['MemAvailable']:.0f}\t{m['MemFree']:.0f}\t{m['AnonPages']:.0f}\t{dirty:.0f}\t{swap:.0f}\t{iop:.0f}\t{mep:.0f}\t{n}\t{r}\t{mbs:.0f}\n")
            roh.flush()
            with schloss:
                proben.append((time.strftime("%H%M%S"), zyk, s, knapp))
                del proben[:-12]
                sp = spitze
                sp["avail_min"] = min(sp["avail_min"], m["MemAvailable"])
                for k, v in (("anon_max", m["AnonPages"]), ("dirty_max", dirty), ("swap_max", swap), ("lld_max", n), ("schreib_max", mbs), ("io_max", iop), ("mem_max", mep)):
                    sp[k] = max(sp[k], v)


def kernlog():
    try:
        fd = os.open("/dev/kmsg", os.O_RDONLY)
        os.lseek(fd, 0, os.SEEK_END)
    except OSError:
        return
    while True:
        try:
            z = os.read(fd, 8192).decode("utf8", "replace")
        except OSError:
            continue
        kopf, _, text = z.partition(";")
        if int(kopf.split(",")[0]) & 7 <= 4:
            with schloss:
                kern.append(text.split("\n")[0])
                del kern[:-40]


class Draht:
    def __init__(self):
        self.ctx, self.ip, self.v = ssl.create_default_context(), socket.gethostbyname("api.github.com"), None

    def verbinden(self):
        v = http.client.HTTPSConnection("api.github.com", timeout=10, context=self.ctx)
        v._create_connection = lambda _a, timeout=10, source_address=None: socket.create_connection((self.ip, 443), timeout)
        return v

    def status(self, kontext, text, zustand="pending"):
        if not TOKEN:
            print(kontext, "|", text, flush=True)
            return
        b = json.dumps({"state": zustand, "context": kontext, "description": text[:140]})
        for _ in range(3):
            try:
                self.v = self.v or self.verbinden()
                self.v.request("POST", f"/repos/{REPO}/statuses/{SHA}", b, {"Authorization": "Bearer " + TOKEN, "User-Agent": "messlauf", "Accept": "application/vnd.github+json"})
                self.v.getresponse().read()
                return
            except Exception:
                self.v = None


def main():
    libc = ctypes.CDLL(None, use_errno=True)
    fest = libc.mlockall(3)
    os.nice(-15) if os.geteuid() == 0 else None
    d = Draht()
    d.status(KONTEXT, f"Messung läuft, mlockall={fest}")
    for f in (tasten, kernlog):
        threading.Thread(target=f, daemon=True).start()
    zuletzt, n, kern_n = time.monotonic(), 1, 0
    while True:
        time.sleep(1)
        with schloss:
            p, k = list(proben), list(kern)
            kern.clear()
        if k and kern_n < 60:
            kern_n += 1
            d.status(KONTEXT + " Kern", " / ".join(x[:100] for x in k[:3]))
        if not p:
            continue
        alt = time.monotonic() - zuletzt
        # Knapp: alle 6 s, sonst alle 30 s. So bleibt der Lauf unter der Grenze des Jobtokens.
        if (alt >= 30 and n < GRENZE) or (alt >= 6 and any(x[3] for x in p[-6:]) and n < GRENZE + 120):
            d.status(KONTEXT, f"{p[-1][0]} z{p[-1][1]} " + " ".join(x[2] for x in p[-11:]))
            zuletzt, n = time.monotonic(), n + 1


main()
