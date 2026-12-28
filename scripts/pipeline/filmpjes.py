#!/usr/bin/env python3
"""Kandidaten voor het tabblad 'Filmpjes' (nieuwsfilmpjes) op de Dagelijks Nieuws-Page.

Gebruik:
  python3 filmpjes.py              -> JSON {"filmpjes": [...], "status": {...}}
  python3 filmpjes.py --filmpjes   -> alleen de nieuwsfilmpjes
  python3 filmpjes.py --uren 24    -> tijdvenster van N uur terug i.p.v. de standaard
                                      (standaard: vanaf 00:00 vandaag, Europe/Amsterdam)

Velden per filmpje: titel, ai, bron, href, embed, thumb, populariteit, tijd (HH:MM Europe/Amsterdam),
embed = afspeel-URL: HLS-stream (.m3u8) of YouTube youtube-nocookie-embed (een Canvas staat geen <iframe> toe, dus YouTube
speelt daar niet af en de Page valt terug op de link; de Page speelt alleen .m3u8/.mp4 af in <video>).
plus hulpvelden _kanaal, _score, _gepubliceerd (weghalen voor de Page). 'ai' is ruwe brontekst
(beschrijving); de routine maakt er één korte, neutrale zin van en filtert op echt nieuws.

Bronnen:
  YouTube   kanaal-RSS van nieuwskanalen (met views uit media:statistics)
  YouTube trending NL via Invidious: overgeslagen (geeft alleen livestreams met 0 views).
  TikTok: geen snelle open route; overgeslagen.
Elk filmpje krijgt "soort": "short" (YouTube Shorts) of "journaal" (uitzending/reportage).
"""
import html, json, re, sys, time, urllib.error, urllib.parse, urllib.request
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from ontdubbel import ontdubbel

TZ = ZoneInfo("Europe/Amsterdam")
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"

YT_NIEUWS = {  # kanaalnaam -> channel_id
    "NOS": "UC5xziMuoFAOpX9mwUVhe2Jw",
    "RTL Nieuws": "UCv4NUJ5BGSpJz_leIfayDzQ",
    "NU.nl": "UCCw1aOc9x3sEjrUzT-qmMGw",
    "Hart van Nederland": "UCgOkhebo_ZU8rawIXsbyPXQ",
    "RTL Boulevard": "UC2Jbya_u-rQ0xBNHBYXvpTg",
    "Shownieuws": "UCnZkUwDLBgLFEpXSeyEx3YA",
    "NH Nieuws": "UCSpctzQgGRJV84At2dV73qg",
    "PowNews": "UCHTtspK-G7Wt68awRpTSkiw",
    "WNL": "UCUSrVHoJrz68z3Q5qHZZC4w",
    "EenVandaag": "UCjxk-pBIdYXjBQGie4uJGoA",
    "RTL Z": "UC3lleI2WsaIiW8IzkJ0kIYA",
    "BNR": "UCWALr0VavEm8SgPXGafhFDQ",
    "NOS Stories": "UCoakeH4bmdUYtptWdmoUrRQ",
    "Nieuwsuur": "UCExcZNwh_3Mwm4fF4VSiu2w",
    "Omroep PowNed": "UCihqgpWn_ns1gJUdhNLsSMQ",
    "Radar": "UCGUhzuD1eYIgJoSGe0c_rNg",
    "NOS Sport": "UCT4oPufBQa0f6C67Fw_HXNg",
    "Haarlem105": "UCFDVl_p6fwkloGr8lraSZgQ",
    "GeenStijl": "UCE51aiJ30nQY14kFY021urg",
    "De Telegraaf": "UC1Et9K-hHf-P_LzQkE_Q3Jw",
    "Ziggo Sport": "UCueOZEvMffxjJyVO1fGiJNQ",
    "ESPN NL": "UCXnPiEv1DoUCDAqDUXT9shQ",
    "OnsOranje": "UCpnmJcBhJqKIHFkKvgdkdMQ",
    "FORMULA 1": "UCB_qr75-ydFVKSF9Dmo6izg",
    "AutoWeek": "UCzToShYR6Sw_k1i6FsdEr6g",
    "Autovisie": "UCAkqAwuyz_qu3vfgAMQPCBw",
}
# Politieke YouTube-kanalen uit feeds.json.
def _politiek():
    yt = {}
    try:
        for f in json.load(open("/workspace/nieuws/feeds.json")):
            if f.get("cat") != "politiek" or not f.get("werkt", True):
                continue
            n = re.sub(r"\s*\(YouTube\)$", "", f.get("naam", ""))
            m = re.search(r"channel_id=([\w-]+)", f.get("url", ""))
            if m:
                yt[n] = m.group(1)
    except Exception as ex:
        print(f"Politieke feeds: {type(ex).__name__}", file=sys.stderr)
    return yt
YT_POLITIEK = _politiek()
# Shorts vs. Journaals: zelfde regels als soortVan/JOURNAAL_RE in src/soort.ts (gedeeld door site en Worker); houd ze gelijk
# (tests/soort.test.ts controleert het patroon).
JOURNAAL_RE = re.compile(r"journaal|nieuwsuitzending|\buitzending\b|bulletin|nieuwsoverzicht|het nieuws van|"
                         r"nieuws van (de dag|vandaag)|\b(nos|rtl) nieuws (om )?\d{1,2}[:.]\d{2}|\b(8|20|18|19)[:.]00 ?uur", re.I)


def soort_van(f):
    """'journaal' = uitzending/reportage (liggend, langer); 'short' = kort clipje (YouTube Shorts)."""
    if f.get("soort") in ("short", "journaal"):
        return f["soort"]
    if JOURNAAL_RE.search(f.get("titel") or ""):
        return "journaal"
    u = f"{f.get('href') or ''} {f.get('embed') or ''}"
    if re.search(r"youtube\.com/shorts/", u, re.I):
        return "short"
    if re.search(r"youtube(?:-nocookie)?\.com/(?:watch|embed|live)|youtu\.be/", u, re.I):
        return "journaal"
    return "short"

# AD heeft geen herkenbaar officieel YouTube-kanaal (zoekresultaten zijn andere 'AD'-kanalen).


def get(url, timeout=20):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "nl-NL,nl;q=0.9,en;q=0.8"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", "replace")


def kort_getal(n, eenheid):
    if n is None:
        return ""
    if n >= 1_000_000:
        s = f"{n/1_000_000:.1f}".replace(".", ",").replace(",0", "") + "M"
    elif n >= 1000:
        s = f"{n/1000:.1f}".replace(".", ",").replace(",0", "") + "k"
    else:
        s = str(n)
    return f"{s} {eenheid}"


def iso2dt(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def hhmm(dt):
    return dt.astimezone(TZ).strftime("%H:%M")


def strip(h):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", h or ""))).strip()




# ---------------- YouTube nieuwskanalen ----------------
def yt_kanaal(naam, cid, since):
    t = get(f"https://www.youtube.com/feeds/videos.xml?channel_id={cid}")
    out = []
    for e in re.findall(r"<entry>.*?</entry>", t, re.S):
        pub = iso2dt(re.search(r"<published>(.*?)</published>", e).group(1))
        if pub < since:
            continue
        vid = re.search(r"<yt:videoId>(.*?)</yt:videoId>", e).group(1)
        views = re.search(r'views="(\d+)"', e)
        views = int(views.group(1)) if views else None
        desc = re.search(r"<media:description>(.*?)</media:description>", e, re.S)
        link = re.search(r'<link rel="alternate" href="([^"]+)"', e)
        out.append({
            "titel": html.unescape(re.search(r"<title>(.*?)</title>", e).group(1)).strip(),
            "ai": strip(desc.group(1))[:300] if desc else "",
            "bron": "YouTube",
            "href": link.group(1) if link else f"https://www.youtube.com/watch?v={vid}",
            "embed": f"https://www.youtube-nocookie.com/embed/{vid}?autoplay=1&rel=0",  # iframe-embed (niet afspeelbaar in een Canvas)
            "thumb": f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg",
            "populariteit": kort_getal(views, "views") if views is not None else "",
            "tijd": hhmm(pub),
            "_kanaal": naam,
            "_score": views or 0,
            "_gepubliceerd": pub.isoformat(),
        })
    return out


def toegelaten_filmpje(f):
    for veld in ("href", "embed"):
        host = (urllib.parse.urlsplit(f.get(veld) or "").hostname or "").lower().rstrip(".")
        if any(host == domein or host.endswith("." + domein) for domein in ("instagram.com", "x.com", "twitter.com")):
            return False
    return True


def main():
    nu = datetime.now(timezone.utc)
    if "--uren" in sys.argv:
        uren = int(sys.argv[sys.argv.index("--uren") + 1])
        since = nu - timedelta(hours=uren)
    else:  # standaard: alleen nieuws van vandaag, vanaf 00:00 Europe/Amsterdam
        since = datetime.now(TZ).replace(hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc)
    status, filmpjes = {}, []

    def run(naam, fn, *a):
        try:
            r = fn(*a)
            status[naam] = f"ok ({len(r)})"
            return r
        except Exception as ex:
            status[naam] = f"fout: {ex}"
            return []

    with ThreadPoolExecutor(12) as ex:
        fut_y = [ex.submit(run, f"YouTube {n}", yt_kanaal, n, c, since) for n, c in YT_NIEUWS.items()]
        fut_y += [ex.submit(run, f"YouTube politiek {n}", lambda n, c, s_: yt_kanaal(n, c, s_)[:2], n, c, since) for n, c in YT_POLITIEK.items()]
        for f in fut_y:
            filmpjes += f.result()

    status["YouTube trending (Invidious)"] = "overgeslagen: alleen livestreams met 0 views, niet NL-specifiek"
    status["TikTok"] = "overgeslagen: geen snelle open route"
    # strenge ontdubbeling (zelfde regels als src/dedup.ts): zelfde id/link/stream of bijna-gelijke titel
    filmpjes = [f for f in filmpjes if toegelaten_filmpje(f)]
    for f in filmpjes:
        f["soort"] = soort_van(f)
    ff, weg = ontdubbel(sorted(filmpjes, key=lambda x: -x["_score"]))
    status["Ontdubbeld"] = f"{weg} dubbele filmpjes weggehaald"
    out = {"filmpjes": ff, "status": status}
    print(json.dumps(out, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
