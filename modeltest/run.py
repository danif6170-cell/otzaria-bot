import json,subprocess,time,urllib.request,urllib.error,sys,os,re
repos,pat=sys.argv[1].split(','),sys.argv[2]
def get(u):
    h={'User-Agent':'t'}
    if 'api.github' in u: h['Authorization']='Bearer '+os.environ['GH_TOKEN']
    r=urllib.request.urlopen(urllib.request.Request(u,headers=h),timeout=60); return json.load(r)
f=None
for r in repos:
    try: s=get(f'https://huggingface.co/api/models/{r}/tree/main?recursive=1')
    except urllib.error.HTTPError as e: print(r,e.code); continue
    c=[x for x in s if x['path'].endswith('.gguf') and re.search(pat,x['path'],re.I) and not re.search('mmproj|mtp|imatrix',x['path'],re.I)]
    print(r,[(x['path'],round(x['size']/1e9,2)) for x in s if x['path'].endswith('.gguf')][:30])
    if c: f=(r,sorted(c,key=lambda x:x['size'])[0]); break
if not f:
    for w in ('DictaLM-3.0','gemma-4 GGUF','Qwen3.5 GGUF'): print([m['id'] for m in get('https://huggingface.co/api/models?limit=40&search='+w.replace(' ','%20'))])
    sys.exit('no file')
b=None
for rel in get('https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=12'):
    n=[a['name'] for a in rel['assets']]; print(rel['tag_name'],n if b is None else len(n)); c=[a for a in rel['assets'] if re.search(r'ubuntu.*x64\.(zip|tar\.gz)$',a['name']) and not re.search('vulkan|rocm|cuda|sycl|openvino|hip',a['name'])]
    if c: b=c[0]; break
print(b['name'])
subprocess.check_call(f'mkdir -p /tmp/l; cd /tmp/l; curl -fsSL -o a {b["browser_download_url"]}; tar xf a 2>/dev/null || unzip -qo a',shell=True)
print('MODEL',f[0],f[1]['path'],round(f[1]['size']/1e9,2),'GB'); subprocess.check_call(['curl','-fsSL','--retry','4','-o','/tmp/m.gguf',f'https://huggingface.co/{f[0]}/resolve/main/{f[1]["path"]}'])
exe=subprocess.check_output("find /tmp/l -name llama-server | head -1",shell=True,text=True).strip()
p=subprocess.Popen([exe,'-m','/tmp/m.gguf','-c','8192','-t','4','-np','1','--port','8099','--jinja','--reasoning-budget','0'],stdout=open('/tmp/log','w'),stderr=subprocess.STDOUT,env={**os.environ,'LD_LIBRARY_PATH':os.path.dirname(exe)})
for i in range(300):
    try: get('http://127.0.0.1:8099/health'); break
    except Exception: time.sleep(1)
    if p.poll() is not None: print(open('/tmp/log').read()[-3000:]); sys.exit(1)
def chat(sys_,user,n,schema=None):
    q={'messages':[{'role':'system','content':sys_},{'role':'user','content':user}],'temperature':0.2,'max_tokens':n,'chat_template_kwargs':{'enable_thinking':False}}
    if schema: q['response_format']={'type':'json_schema','json_schema':{'name':'x','schema':schema}}
    t=time.time(); r=json.load(urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8099/v1/chat/completions',json.dumps(q).encode(),{'Content-Type':'application/json'}),timeout=1500)); return r['choices'][0]['message'].get('content') or '',r.get('timings',{}),time.time()-t
S='אתה עוזר ללומד תורה. ענה בעברית, אך ורק מתוך המקורות הממוספרים שלפניך. אחרי כל טענה כתוב את מספר המקור בסוגריים מרובעים, למשל [2]. אל תוסיף שום ידיעה שאינה במקורות. אם המקורות אינם עונים על השאלה, כתוב רק: לא נמצאה תשובה במקורות. ענה בקצרה, עד חמישה משפטים.'
P='אתה עוזר לחפש בספרי הש"ס והפוסקים. לשאלה של הלומד החזר עד שלושה חיפושים. כל חיפוש הוא שתיים עד ארבע מילים שמופיעות בלשון הגמרא או הפוסקים עצמם, ולא בלשון ימינו.'
W={'type':'object','properties':{'searches':{'type':'array','maxItems':3,'items':{'type':'array','maxItems':4,'items':{'type':'string'}}}},'required':['searches']}
for q in json.load(open('modeltest/questions.json')):
    a,t,s=chat(P,q['q'],150,W); print('\n#### ',q['q'],'\nSEARCH:',a.replace('\n',' '),f'({s:.0f}s)')
    a,t,s=chat(S,'המקורות:\n'+'\n\n'.join(f"[{i+1}] {x['at']}\n{x['text']}" for i,x in enumerate(q['src']))+'\n\nהשאלה: '+q['q'],400); print('ANSWER:',a.strip(),f"\n({s:.0f}s, prompt {t.get('prompt_n')} tok {t.get('prompt_per_second',0):.0f}/s, answer {t.get('predicted_n')} tok {t.get('predicted_per_second',0):.1f}/s)")
print('RAM',[l.strip() for l in open(f'/proc/{p.pid}/status') if 'VmHWM' in l or 'VmRSS' in l]); p.kill()
