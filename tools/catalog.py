#!/usr/bin/env python3
"""Builds the game list the site ships with, from surveys of JARs that were really run.

    catalog.py OUT_DIR NAME BASE  SURVEY.json:FRAMES_DIR:JAR_DIR:PLACES.json ...

SURVEY and FRAMES come from tools/survey.py. PLACES maps the MD5 of a JAR to its address, relative
to BASE or absolute. Only games that ran and drew something make the list, one JAR per title: the
one for the largest screen. The list holds names and addresses only: no part of a game is kept here.
The site fetches each JAR from its address, and draws cover pictures by playing it in the visitor's browser.
"""
import collections, json, os, re, sys, zipfile

BLUE = re.compile(r'xxx|sex|strip|erot|porn|nude|naked|kama|hentai|boob|bikini|babe|playboy|adult|lingerie|puta|sperm|condom|hooters|penis|hitler|nazi', re.I)
TOOL = re.compile(r'e-?book|reader|calculat|calend|icq|messenger|browser|currency|dictionar|translat|converter|organi[sz]er|notepad|clock|alarm|stopwatch|gps|mail|torch|flashlight|remote control|timetable|horoscop|biorythm|biorhythm|demo app|sample|hello ?world|gameapi|periodic|metro map|exchange|budget|tip calc|mobile bible|bible|koran|quran|cookbook|wallpaper|screen ?saver|phone ?book|file ?manager|sms|midlet ?pascal|test', re.I)
MAKERS = [('Gameloft', r'gameloft'), ('EA Mobile', r'\bea\b|electronic arts|jamdat'), ('Glu', r'\bglu\b|sorrent|i-?fone|macrospace'), ('Digital Chocolate', r'digital choc|sumea'), ('THQ', r'thq'), ('Disney', r'disney|living mobile'), ('Mr.Goodliving', r'goodliving'), ('Fishlabs', r'fishlabs'), ('HandyGames', r'handy-?games'), ('In-Fusio', r'in-?fusio'), ('Namco', r'namco'), ('Sega', r'\bsega'), ('Konami', r'konami'), ('Capcom', r'capcom'), ('Inlogic', r'inlogic'), ('Hands-On Mobile', r'hands-?on|mforma'), ('Elite', r'elite'), ('Player X', r'player ?x'), ('Vivendi', r'vivendi|sierra'), ('Mobile Scope', r'mobile ?scope'), ('Siemens', r'siemens'), ('Nokia', r'nokia'), ('Kiloo', r'kiloo'), ('Digital Red', r'digital ?red'), ('RealArcade', r'realarcade|real ?networks|real arcade')]
JUNK = re.compile(r'^(unknown|vendor|midlet.*|sun.*|noname|none|na|n/a|default|company|.{0,2}|.*(www|http|\.(com|net|ru|cn|org)|crack|hack|by ).*)$', re.I)

def facts(path):
    try:
        with zipfile.ZipFile(path) as z:
            t = z.read(next(n for n in z.namelist() if n.upper() == 'META-INF/MANIFEST.MF')).decode('utf8', 'replace')
        t = re.sub(r'\r?\n ', '', t)
        return {k.strip().lower(): v.strip() for k, v in (l.split(':', 1) for l in t.splitlines() if ':' in l)}
    except Exception:
        return {}

def tidy(t):
    t = re.sub(r'[_+]+', ' ', t); t = re.sub(r'\((?!\d{4}\)).*?\)|\[.*?\]', ' ', t)
    t = re.sub(r'\s-\s*(java|demo|v?\d|full|trial|\d+\s*kb|free|j2me|motorola|nokia|siemens|sony).*$', '', t, flags=re.I)
    t = re.sub(r'\b(v|ver|version)\.?\s?\d[\d.]*\b.*$|\b\d+\s?kb\b.*$|\b\d{3}\s?[x*]\s?\d{3}\b.*$|\b(for )?(nokia|motorola|siemens|sonyericsson|samsung)\b.*$|\bs[34]0\b.*$|\bs60.*$|\bk\d{3}i?\b.*$|\b(retail|cracked|multilang\w*|english|bluetooth)\b.*$', '', t, flags=re.I)
    t = re.sub(r'([a-z])([A-Z])', r'\1 \2', t) if ' ' not in t.strip() else t
    t = re.sub(r'\b(wap king|ww|cn|\d{4,5})\s*$', '', t.strip(), flags=re.I) if re.search('[A-Za-z]', re.sub(r'\d{4,5}$', '', t)) and not re.search(r'\b(19|20)\d\d$', t.strip()) else t
    t = re.sub(r'(?<=[a-z]{4})of (?=[A-Z])|(?<=[a-z]s)n (?=[A-Z])', lambda m: ' ' + m[0], t); t = re.sub(r'(?<=[a-z]{3})(\d)$', r' \1', t)
    t = re.sub(r'\b(?!of|the|and|to|in|on|for|a|an|vs|at|by|or|with|de|la|el|los|le|n|der|die|das|und)([a-z])(?=[a-z])', lambda m: m[1].upper(), t)
    t = re.sub(r'\b(ii|iii|iv|vi|vii|viii|xiii)\b', lambda m: m[1].upper(), t, flags=re.I)
    t = re.sub(r'\s+', ' ', t).strip(' -.,:&'); t = t[:1].upper() + t[1:]
    return t[:1].upper() + t[1:] if t.islower() else t.title() if t.isupper() and len(t) > 5 else t

def title(url, m):
    parts = url.split('/')
    if 'All Java Mobile Phone Games' in parts and len(parts) > 3: t = tidy(parts[-2])
    else:
        t = tidy(re.sub(r'\.jar$', '', parts[-1], flags=re.I)); n = tidy(m.get('midlet-name', ''))
        # The name inside is nearly always better written, unless it is a code or a mangled script.
        if len(n) >= 3 and re.fullmatch(r"[\x20-\x7eÀ-ž]+", n) and not re.search(r'midlet|\d{4,}|www|http', n, re.I) and n.lower() != 'game' and ' ' not in t: t = n
    return t

def maker(m):
    v = m.get('midlet-vendor', '').strip()
    for n, r in MAKERS:
        if re.search(r, v, re.I): return n
    v = re.sub(r',?\s*\b(inc|ltd|llc|gmbh|s\.?a\.?|s\.?r\.?[lo]\.?|co|corp|corporation|limited|b\.?v|oy|ab|a/s|plc|pty)\b\.?.*$', '', v, flags=re.I).strip(' ,.©(')
    return None if JUNK.match(v) or not re.fullmatch(r"[\x20-\x7eÀ-ž]{3,32}", v) else v

def main():
    out, name, base, *sets = sys.argv[1:]
    best, why = {}, collections.Counter()
    for s in sets:
        survey, frames, jars, places = s.split(':'); places = json.load(open(places))
        for r in json.load(open(survey)):
            url = places.get(r['md5'])
            if not url: why['no address'] += 1; continue
            m = facts(os.path.join(jars, r['path'])); t = title(url, m)
            if r.get('views', 0) < 4 or r.get('colors', 0) < 14 or r['code'] != 0 or not os.path.exists(f"{frames}/{r['md5']}.raw"): why['did not play'] += 1; continue
            if BLUE.search(url + t + m.get('midlet-name', '')): why['adult'] += 1; continue
            if TOOL.search(t) or TOOL.search(m.get('midlet-name', '')) or len(t) < 2 or re.fullmatch(r'[\d\s]+', t) and len(t) > 4: why['not a game'] += 1; continue
            if r['w'] < 120: why['tiny screen'] += 1; continue
            area = min(r['w'] * r['h'], 240 * 320)
            score = area / 76800 * 2 + (r['size'] > 60000) + min(r['colors'], 400) / 400 + min(r['size'], 400000) / 400000 + ('Demo' not in url) * 0.5
            g = dict(title=t, file=url, maker=maker(m), size=r['size'], screen=f"{r['w']}x{r['h']}", md5=r['md5'], frames=frames, score=score)
            k = re.sub(r'\W|^the|the$', '', t.lower())
            if k not in best or best[k]['score'] < score:
                if k in best: g['maker'] = g['maker'] or best[k]['maker']; why['another JAR of the same game'] += 1
                best[k] = g
            else: why['another JAR of the same game'] += 1
    games = sorted(best.values(), key=lambda g: -g['score'])
    os.makedirs(out, exist_ok=True)
    rows = [{k: v for k, v in dict(title=g['title'], maker=g['maker'], file=g['file'], size=g['size'], screen=g['screen']).items() if v} for g in games]
    with open(os.path.join(out, 'archive.json'), 'w') as f:
        f.write('{\n "name": %s,\n "base": %s,\n "games": [\n  ' % (json.dumps(name), json.dumps(base)) + ',\n  '.join(json.dumps(r, ensure_ascii=False) for r in rows) + '\n ]\n}\n')
    print(len(rows), 'games', dict(why))
main()
