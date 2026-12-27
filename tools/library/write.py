"""The list for the site from what was found out.  write.py WORK [OUT.json]
A game is on it when one of its JARs plays. One entry for a game: by an English file when one plays, and `in` has
the best file of every language that one does not speak, {"it": {"title", "file", ...}}."""
import math,multiprocessing as mp,sys,os,re,json,base64,collections,hashlib,urllib.parse,zipfile,io
P,PL,JD,ZJ=(sys.argv[1]+x for x in('/picks.json','/plays.jsonl','/jars','/zips.json'));H=os.path.dirname(os.path.abspath(__file__));OUT=sys.argv[2] if len(sys.argv)>2 else H+'/../../web/catalog/archive.json';sys.path.insert(0,H+'/..')
SAID=json.load(open(sys.argv[1]+'/attrs.json'));SHOW={base64.urlsafe_b64decode(g['sum']+'==').hex():g for g in json.load(open(H+'/../../web/catalog/showcase.json'))}
import survey,doubles,packs
plays={};old=json.load(open(H+'/looked.json'));was={base64.urlsafe_b64decode(g['sum']+'==').hex():g for g in old['games']}
for l in open(PL):r=json.loads(l);plays[r['sha']]=r
MAKERS=[('Gameloft',r'game ?loft'),('EA Mobile',r'\bea\b|electronic arts|jamdat|ea mobile|eamobile'),('Glu',r'\bglu\b|sorrent|i-?fone|macrospace'),('Digital Chocolate',r'digital choc|sumea'),('THQ',r'\bthq'),('Disney',r'disney|living mobile'),('Mr.Goodliving',r'goodliving'),('Fishlabs',r'fishlabs'),('HandyGames',r'handy-?games'),('In-Fusio',r'in-?fusio'),('Namco',r'namco'),('Sega',r'\bsega'),('Konami',r'konami'),('Capcom',r'capcom'),('Inlogic',r'inlogic'),('Hands-On Mobile',r'hands-?on|mforma'),('Elite',r'elite'),('Player X',r'player ?x'),('Vivendi',r'vivendi|sierra'),('Mobile Scope',r'mobile ?scope'),('Siemens',r'siemens'),('Nokia',r'nokia'),('Kiloo',r'kiloo'),('Digital Red',r'digital ?red'),('RealArcade',r'realarcade|real ?networks|real arcade'),('Com2uS',r'come?2us|com 2 us'),('Gamevil',r'gamevil'),('Square Enix',r'square ?enix|eidos'),('Ubisoft',r'ubi ?soft'),('AMA',r'^ama\b|anymobile'),('Twistbox',r'twistbox|waat|charismathics'),('I-play',r'i-?play'),('Superscape',r'superscape'),('Jamba',r'jamba|jamster'),('Artificial Life',r'artificial life'),('Herocraft',r'hero ?craft'),('Qplaze',r'q ?plaze'),('Micazook',r'micazook'),('Infospace',r'info ?space'),('Mobile2win',r'mobile2win'),('Indiagames',r'india ?games'),('Rovio',r'rovio'),('PopCap',r'pop ?cap'),('Taito',r'taito'),('Atari',r'atari'),('Activision',r'activision'),('Sony Pictures',r'sony pictures|sony online'),('Vodafone',r'vodafone'),('Lemonquest',r'lemon ?quest'),('Gamelion',r'gamelion|blstream'),('Bluesky',r'blue ?sky'),('Net Lizard',r'net ?lizard|netliz'),('Oxygen',r'oxygen')]
JUNK=re.compile(r'^(unknown|vendor|midlet.*|sun.*|noname|none|na|n/a|default|company|your .*|my .*|test.*|java.*|j2me.*|user|admin|author|home|private|.{0,2}|.*(www|http|\.(com|net|ru|cn|org|in|ua|mobi)|crack|hack|\bby\b|retail|team|\d{5}|wap|warez|konno|masyaka|serviak|users|seus|freud|pascha|unknown|[_*@]).*)$',re.I)
def maker(v):
    v=re.sub(r'\(kryak\)','',v or '',flags=re.I);v=re.sub(r'^\W*\(?c\)\s*(\d{4})?\s*','',(v or '').strip(),flags=re.I)
    for n,r in MAKERS:
        if re.search(r,v,re.I):return n
    v=re.sub(r',?\s*\b(inc|ltd|llc|gmbh|s\.?a\.?|s\.?r\.?[lo]\.?|co|corp|corporation|limited|b\.?v|oy|ab|a/s|plc|pty|pvt|technologies|sp\.? ?z.*)\b\.?.*$','',v,flags=re.I).strip(' ,.©(')
    v=re.split(r'\s*[,/|]|\s+(?:retail|cracked)\b',v,flags=re.I)[0].strip() # who made it, not who passed it on
    return None if JUNK.match(v) or not re.fullmatch(r"[\x20-\x7eÀ-ž]{3,32}",v) or not re.search('[A-Za-z]{2}',v) else v.title() if v.isupper() and len(v)>5 else v
SMALL=r'Of|And|To|In|On|For|A|An|Vs|At|By|Or|With|From|De|La|El|Los|Le'
CAPS=re.compile(r'\b(csi|ny|nba|nfl|nhl|mlb|pga|fifa|pes|ufc|wwe|wwf|gt|rf|ama|atv|bmx|f1|usa|uk|fbi|cia|ufo|uefa|wrc|dtm|nyc|sms|rpg|ea|la|tv|dj|pc|wsop|mtv|bbc|gta|nfs|lma|tna|espn|xxx|wtc|bmw|vw|ww2|wwii|3d|2d)\b',re.I)
def title(t):
    t=re.sub(r'\s+',' ',t.replace('’',"'")).strip(' -.,:_/');t=re.sub(r'\s+-\s+(?=\S)',': ',t,count=1)
    t=re.sub(r'^((?:19|20)\d\d)(?=[A-Z])',r'\1 ',t)
    if t.isupper() and len(t)>5 or t.islower():t=CAPS.sub(lambda m:m[1].upper(),re.sub(r"[A-Za-zÀ-ž']+",lambda m:m[0].capitalize(),t))
    t=re.sub(rf"(?<=[^:] )({SMALL})(?= )",lambda m:m[1].lower(),t);t=re.sub(r'\b(of|in|to|on|for|from|and|at|with|by|into|over|under) The\b',r'\1 the',t);t=re.sub(r"\b(Ii|Iii|Iv|Vi|Vii|Viii|Ix|Xi|Xii|Xiii)\b",lambda m:m[1].upper(),t)
    t=re.sub(r"\b(3|2)d\b",r'\1D',t);t=re.sub(r"'S\b","'s",t)
    # Apostrophes that file names cannot have.
    t=re.sub(r"\b(Dont|Cant|Wont|Lets|Its a|Worlds|Assassins|Schumachers|Clancys|Sids|Meiers|Hells|Beckhams|Tonys|Hawks|Conans|Devils|Kings|Ripleys|Whos|Thats|Im)\b(?= )",lambda m:{'Dont':"Don't",'Cant':"Can't",'Wont':"Won't",'Lets':"Let's",'Its a':"It's a",'Assassins':"Assassin's",'Schumachers':"Schumacher's",'Clancys':"Clancy's",'Meiers':"Meier's",'Whos':"Who's",'Thats':"That's",'Im':"I'm",'Ripleys':"Ripley's"}.get(m[1],m[1]),t)
    return t[:1].upper()+t[1:]
# Names that promise nudity, and what the game itself says of itself.
ADULT=re.compile(r'\bxxx|\bsex(y|ual|o|iest)?\b|sexo\b|\bplay ?(mate|boy)|tones ?of ?love|\bstrip(per|pers|tease|ping|poker)?\b|striptease|\berot|porn|\bnudes?\b|\bnaked|\bnudist|kama ?sutra|hentai|\bboobs?|bikini|\bbabes?\b|\badults?\b|lingerie|\bputas?\b|sperm|condom|hooters|\bpenis|\bmilfs?\b|topless|\bescort|brothel|\bbdsm|\bfetish|\bhorny|\bslut|\bwhore|\borgasm|pin-?up|undress|\bcum\b|\btits?\b|\bmanga girls|\bsluts?|gigolo|\bhot (girls?|chicks?)|girls gone wild|penthouse|hustler|private (dancer|show)|dirty (jack|girls|sanchez)|virgin(s|ity)?\b(?! (mobile|racing))|kissing (?!game)|love position|\bg-?string|peep ?show|voyeur|jenna jameson',re.I)
NOT=re.compile(r'air ?strip|strip ?(mall|mine|cartoon)|comic strip|babes? in toyland|sussex|essex|\bbabe ?ruth|baby',re.I)
STRONG=re.compile(rb'(?<![a-z])(striptease|undress|topless|erotic|boobs|nipple|porn|horny|orgasm|penis|vagina|panties|hentai|blowjob|tits|masturbat|naked|nude|stripper)(?:s|es|ed|ing|ion)?(?![a-z])')
def words(sha):
    said=set()
    with zipfile.ZipFile(io.BytesIO(packs.jar(sys.argv[1],sha,FROM[sha]))) as z:
        for i in z.infolist():
            if i.file_size>400000 or re.search(r'\.(png|gif|jpe?g|midi?|mmf|wav|amr)$',i.filename,re.I):continue
            try:b=z.read(i).lower()
            except Exception:continue
            if b.count(0)>len(b)*.3:b=b.replace(b'\0',b'')
            # Only words in a sentence count: the word lists of crosswords have them all.
            for m in STRONG.finditer(b):
                if (b[max(0,m.start()-12):m.start()]+b[m.end():m.end()+12]).count(b' ')>=2:said.add(m[1].decode())
    return sorted(said)
def grown(names,said):
    n=' | '.join(re.sub(r'(?<=[a-z])(?=[A-Z])',' ',x) for x in names if x)
    if ADULT.search(NOT.sub(' ',n)):return 'name'
    # Quizzes ask about everything.
    if re.search(r'trivia|quiz|\btp\b|power of 10|hackers',n,re.I):return None
    return 'text' if len(said)>=4 or 'undress' in said and {'naked','nude','topless','striptease'}&set(said) else None
def address(at):
    item,z,n=at
    if item=='loose':return n if n.startswith('https:') else 'https://archive.org/cors/'+urllib.parse.quote(n)
    if item=='1000_J2ME_Games_Pack':return n
    return 'https://archive.org/download/'+urllib.parse.quote(item)+'/'+urllib.parse.quote(z)+'/'+'/'.join(urllib.parse.quote(x) for x in n.split('/'))
def summ(h):return base64.urlsafe_b64encode(bytes.fromhex(h)).decode().rstrip('=')
for s,g in was.items():plays.setdefault(s,dict(sha=s,md5='',screen=g['screen'],still=g.get('still',''),verdict='plays')) # tried before
area=lambda s:math.prod(map(int,s.split('x')))
def fit(screen,j,L=None):
    # The screen it really has, then the language, then the order it was picked in.
    w,h=map(int,screen.split('x'));s=4 if (w,h)==(240,320) else 3.6 if w==240 and 260<=h<=330 else 3 if w==240 else 2.6 if 200<=w<240 else 2.4 if w in(320,352) else 2.2 if w>=170 else 1.4 if w>=128 else 1
    L=L or j.get('langs') or [j['lang']]
    return s-(0 if 'en' in L else .6 if '?' in L else 9)+.2*(len(L)>1)-.5*(len(L)==2 and L[1]=='en')+(1.5 if j['sha'] in was else 0)+(99 if j['sha'] in SHOW else 0)-g['jars'].index(j)*.05
rows=[];why=collections.Counter();notes=[];untried=0;ask=[];rank={}
GAMES,LEFT=doubles.join(json.load(open(P)),json.load(open(sys.argv[1]+'/groups.json.links')),maker)
CALLED=collections.defaultdict(collections.Counter);FROM={j['sha']:j['at'] for g in GAMES for j in g['jars']};AT={j['sha']:i for i,g in enumerate(GAMES) for j in g['jars']}
for x in json.load(open(sys.argv[1]+'/groups.json')):
    i=next((AT[j['sha']] for j in x['jars'] if j['sha'] in AT),None)
    if i is not None:CALLED[i].update(j['name'] for j in x['jars'])
for i,g in enumerate(GAMES):
    g['title']=doubles.name(g,CALLED[i]);ok=[j for j in g['jars'] if (r:=plays.get(j['sha'])) and (r['verdict']=='plays' or survey.KNOWN.get(r['md5'],{}).get('plays')) and int(r['screen'].split('x')[0])>=96]
    j=max(ok,key=lambda j:fit(plays[j['sha']]['screen'],j),default=None)
    if not j:
        if all(j['sha'] in plays for j in g['jars'][:3]):why[plays[g['jars'][0]['sha']]['verdict']]+=1
        else:untried+=1
        continue
    r=plays[j['sha']];o=was.get(j['sha']);t=SHOW[j['sha']]['title'] if j['sha'] in SHOW else title(g['title']);k=survey.KNOWN.get(r['md5'],{})
    if len(t)<2 or re.fullmatch(r'(?=.*\d)(?=.*[a-z][A-Z])(?=.*[A-Z]{3})\w{8,}|\d+_\w+|(?=(?:.*\d){5})[A-Fa-f\d]{10,}|Bluetooth_\w+',t) or re.fullmatch(r'[\d\W]+',t) and len(t)>5:why['no name']+=1;continue
    v=next((m for m in [maker(j['vendor'])]+[maker(x['vendor']) for x in g['jars']]+[o and o.get('maker')] if m),None)
    e=dict(title=t,maker=v,file=SHOW[j['sha']]['file'] if j['sha'] in SHOW else address(j['at']),size=j['size'],sum=summ(j['sha']),screen=o['screen'] if o else r['screen'],still=o['still'] if o else r.get('still',''),attrs={**SAID.get(j['sha'],{}),**(o or {}).get('attrs',{}),**k.get('attrs',{})} or None)
    e={k:x for k,x in e.items() if x or k=='still'};speaks=set(j.get('langs') or [j['lang']]);other={}
    for l in sorted({l for x in ok for l in x.get('langs') or ()}-speaks-{'en','?'}):
        x=max((x for x in ok if l in x.get('langs',())),key=lambda x:fit(plays[x['sha']]['screen'],x,['en'])+(x['langs'][0]==l));p=plays[x['sha']];kx=survey.KNOWN.get(p['md5'],{})
        if x['langs'][0]!=l and len(x['langs'])<2:continue
        if math.sqrt(area(p['screen'])/area(r['screen']))<.6:why['edition for a much smaller screen']+=1;continue
        q=dict(title=x.get('called') and title(x['called']),file=address(x['at']),size=x['size'],sum=summ(x['sha']),screen=p['screen'],still=p.get('still',''),attrs={**SAID.get(x['sha'],{}),**(was.get(x['sha']) or {}).get('attrs',{}),**kx.get('attrs',{})} or None)
        other[l]={k:v for k,v in q.items() if v or k=='still'}
    if other:e['in']=other
    rows.append(e);rank[id(rows[-1])]=fit(r['screen'],j);ask.append(([t,j['inside'],urllib.parse.unquote(e['file']).split('/')[-1]],j['sha']))
# Reading the JARs takes minutes, so what they say is kept, by the words looked for.
WD=sys.argv[1]+'/words.json';W=json.load(open(WD)) if os.path.exists(WD) else {}
if W.get('for')!=STRONG.pattern.decode():W={'for':STRONG.pattern.decode()}
new=[s for _,s in ask if s not in W]
with mp.get_context('fork').Pool(6) as p:W.update(zip(new,p.imap(words,new,chunksize=20)))
json.dump(W,open(WD,'w'))
for r,(names,s) in zip(rows,ask):
    ad=grown(names,W[s])
    if ad:r['adult']=True
    if ad=='text':notes.append(r['title'])
# One spelling for a maker: the one most of its games have.
spelt=collections.defaultdict(collections.Counter);same_maker=lambda m:re.sub(r'(studio|game|mobile|app|solution|interactive|software|entertainment)s$',r'\1',re.sub(r'\W','',m.lower()))
for r in rows:
    if r.get('maker'):spelt[same_maker(r['maker'])][r['maker']]+=1
for r in rows:
    if r.get('maker'):r['maker']=max(spelt[same_maker(r['maker'])].items(),key=lambda x:(x[1],' ' in x[0],x[0]))[0]
# Two by one name and one maker are one game after all; by two makers they are two.
twins=collections.defaultdict(list)
RULES=doubles.rules();ONE={doubles.plain(a):RULES['>'].get(doubles.plain(b),b) for a,b,_ in RULES['='] if doubles.plain(a)!=doubles.plain(b)};flat=lambda t:re.sub(r'\W|\bthe\b','',re.sub(r'\band\b|&','n',t.lower().replace("'",'')))
for r in rows:
    k=doubles.plain(r['title']);r['title']=RULES['>'].get(k,r['title'])
    if k in ONE:r['title']=ONE[k];r['told']=1
    twins[flat(r['title'])].append(r)
for v in twins.values():
    v.sort(key=lambda r:-rank[id(r)]);seen=[]
    for r in v:
        if any(r.pop('told',0) or v[0].pop('told',0) or r.get('maker')==x or not r.get('maker') or not x for x in seen):r['drop']=1;why['the same name twice']+=1
        else:seen.append(r.get('maker'))
for r in rows:r.pop('told',0)
rows=[r for r in rows if 'drop' not in r]
rows.sort(key=lambda g:g['title'].lower())
Z=json.load(open(ZJ));used=collections.Counter();packs={}
for g in [x for r in rows for x in (r,*r.get('in',{}).values())]:
    u=urllib.parse.unquote(g['file'] if g['file'].startswith('https:') else old['base']+g['file']);u=re.sub(r'^https://archive\.org/(download|cors)/','',u);m=re.match(r'(.+?\.zip)/',u);used[m[1] if m else u]+=1
for p in used:
    z=next((z for z in Z if z['item']+'/'+z['name']==p),None);packs[p]=dict(size=z['size'],sha1=z['sha1']) if z else None
with open(OUT,'w') as f:
    f.write('{\n "name": %s,\n "base": %s,\n "packs": {\n  %s\n },\n "games": [\n  '%(json.dumps(old['name']),json.dumps(old['base']),',\n  '.join(json.dumps(k)+': '+json.dumps(v) for k,v in sorted(packs.items())))+',\n  '.join(json.dumps(r,ensure_ascii=False) for r in rows)+'\n ]\n}\n')
print(len(rows),'games,',untried,'not tried yet, left out:',dict(why),'| adult',sum('adult' in r for r in rows),'of them by their text',len(notes),notes[:40]);print(used.most_common(50));print('packs without a checksum',[p for p,v in packs.items() if not v])
tongues=collections.Counter(l for r in rows for l in r.get('in',{}));print('games with another edition for a language',sum('in' in r for r in rows),tongues.most_common())
print('without a maker',sum('maker' not in r for r in rows),'without a still',sum(not r['still'] for r in rows))
gone=[g['title'] for s,g in was.items() if summ(s) not in {r['sum'] for r in rows}];print('of the first list now by another file or gone:',len(gone))
# Pairs that share half of their pictures or more and are two games by their names: for a person to look at, see doubles.txt.
seen=set();pairs=[]
for s,a,b,i,j in LEFT:
    x=(a,b)
    if x not in seen:seen.add(x);pairs.append([s,a,b])
json.dump(pairs,open(sys.argv[1]+'/pairs.json','w'),ensure_ascii=False);print('pairs left apart',len(pairs))
