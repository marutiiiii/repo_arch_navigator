"""Reproducible synthetic evaluation. Not a substitute for held-out repositories."""
import argparse
import json
import platform
import tempfile
import time
from pathlib import Path
from utils.model import RepositoryModel
from utils.code_search import retrieve, tokens

FIXTURES = [
    dict(name='python_import_chain', files={'app.py':'from service import checkout\ncheckout()', 'service.py':'from store import save\ndef checkout():\n return save()', 'store.py':'def save():\n return True'}, edges=[['app.py','service.py'],['service.py','store.py']], changed='store.py', impacted=['app.py','service.py'], questions=[dict(question='How does checkout save?', relevant=['service.py','store.py'])]),
    dict(name='typescript_alias_barrel', files={'tsconfig.json':'{"compilerOptions":{"paths":{"@/*":["src/*"]}}}', 'src/main.ts':'import { invoice } from "@/lib"; invoice();', 'src/lib/index.ts':'export { invoice } from "./invoice";', 'src/lib/invoice.ts':'export function invoice() { return 42; }'}, edges=[['src/main.ts','src/lib/index.ts'],['src/lib/index.ts','src/lib/invoice.ts']], changed='src/lib/invoice.ts', impacted=['src/lib/index.ts','src/main.ts'], questions=[dict(question='Where is invoice implemented?',relevant=['src/lib/invoice.ts'])]),
    dict(name='duplicate_names', files={'main.ts':'import { render } from "./web/util"; render();','web/util.ts':'export function render() { return "web"; }','server/util.ts':'export function audit() { return "server"; }'},edges=[['main.ts','web/util.ts']],changed='web/util.ts',impacted=['main.ts'],questions=[dict(question='render web',relevant=['web/util.ts'])]),
    dict(name='late_function',files={'app.py':'# unrelated filler\n'*400+'def reconcile_invoice():\n return "invoice reconciled"'},edges=[],changed='app.py',impacted=[],questions=[dict(question='reconcile invoice',relevant=['app.py'])]),
]

def metrics(predicted, expected):
    true = len(predicted & expected)
    return dict(precision=true/len(predicted) if predicted else (1.0 if not expected else 0.0), recall=true/len(expected) if expected else 1.0, true_positives=true, predicted=len(predicted), expected=len(expected))

def evaluate():
    root = Path(__file__).resolve().parent/'tests'/'.tmp'; root.mkdir(parents=True,exist_ok=True)
    results=[]
    for fixture in FIXTURES:
        with tempfile.TemporaryDirectory(dir=root) as temporary:
            folder=Path(temporary).resolve(); assert folder.is_relative_to(root.resolve())
            for name, text in fixture['files'].items():
                p=folder/name; p.parent.mkdir(parents=True,exist_ok=True); p.write_text(text,encoding='utf-8')
            start=time.perf_counter(); model=RepositoryModel(folder); elapsed=time.perf_counter()-start
            retrieval=[]
            for q in fixture['questions']:
                row=dict(question=q['question'],relevant=q['relevant'])
                for mode in ('legacy_prefix','keyword','graph'):
                    start=time.perf_counter()
                    if mode=='legacy_prefix':
                        ranked=sorted(((3*len(tokens(q['question']) & tokens(name))+len(tokens(q['question']) & tokens(text[:2500])),name) for name,text in fixture['files'].items()),reverse=True)
                        predicted={name for score,name in ranked[:3] if score>0}
                    else: predicted={c['path'] for c in retrieve(q['question'],model,mode)}
                    row[mode]=dict(**metrics(predicted,set(q['relevant'])),seconds=round(time.perf_counter()-start,6))
                retrieval.append(row)
            results.append(dict(name=fixture['name'],files=len(model.files),analysis_seconds=round(elapsed,6),
                dependencies=metrics(set(model.edges),{tuple(e) for e in fixture['edges']}), impact=metrics({i['file'] for i in model.impact({fixture['changed']})},set(fixture['impacted'])),retrieval=retrieval))
    return dict(scope='Four synthetic fixtures; not real-world accuracy or LLM-answer evaluation.',python=platform.python_version(),platform=platform.platform(),results=results)

if __name__=='__main__':
    parser=argparse.ArgumentParser(); parser.add_argument('--output'); args=parser.parse_args()
    report=json.dumps(evaluate(),indent=2)
    if args.output:
        output=Path(args.output); output.parent.mkdir(parents=True,exist_ok=True); output.write_text(report+'\n',encoding='utf-8')
    print(report)
