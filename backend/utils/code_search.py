"""Deterministic chunk retrieval with optional resolved-graph expansion."""
import re
from pathlib import Path
from functools import lru_cache
from config import CACHE_MODELS, CHUNK_LINES, CONTEXT_CHARS, RETRIEVAL_SEEDS, RETRIEVAL_CHUNKS
STOP = {'the', 'is', 'a', 'an', 'of', 'to', 'in', 'and', 'how', 'what', 'does', 'this', 'it', 'are', 'for', 'with', 'code', 'explain'}

def tokens(text):
    text = re.sub(r'([a-z])([A-Z])', r'\1 \2', text)
    return set(re.findall(r'[a-z][a-z0-9]+', text.lower())) - STOP

@lru_cache(maxsize=CACHE_MODELS)
def chunks(model):
    result = []
    for rel, file in model.by_path.items():
        lines = Path(file).read_text(encoding='utf-8', errors='replace').splitlines()
        spans = [(d['lineno'], d['end_lineno']) for d in model.data.get(file, {}).get('definitions', [])]
        covered = set()
        for start, end in spans:
            for first in range(start, end + 1, CHUNK_LINES):
                last = min(first + CHUNK_LINES - 1, end)
                result.append(dict(path=rel, start_line=first, end_line=last, content='\n'.join(lines[first-1:last])))
                covered.update(range(first, last + 1))
        start = 1
        while start <= len(lines):
            if start in covered: start += 1; continue
            end = start
            while end < min(start + CHUNK_LINES - 1, len(lines)) and end + 1 not in covered: end += 1
            result.append(dict(path=rel, start_line=start, end_line=end, content='\n'.join(lines[start-1:end])))
            start = end + 1
    return result

def retrieve(question, model, mode='graph', budget=CONTEXT_CHARS):
    query = tokens(question)
    if not query: return []
    candidates = [dict(c) for c in chunks(model)]
    for c in candidates: c['score'] = 3 * len(query & tokens(c['path'])) + len(query & tokens(c['content']))
    ranked = sorted(candidates, key=lambda c: (-c['score'], c['path'], c['start_line']))
    seeds = {c['path'] for c in ranked[:RETRIEVAL_SEEDS] if c['score'] > 0}
    if mode == 'graph':
        related = set()
        for seed in seeds: related.update(model.adj[seed] | model.reverse[seed])
        for c in ranked:
            if c['path'] in related: c['score'] += 1
        ranked.sort(key=lambda c: (-c['score'], c['path'], c['start_line']))
    selected, size = [], 0
    for c in ranked:
        if c['score'] <= 0 or len(selected) >= RETRIEVAL_CHUNKS: break
        if size + len(c['content']) > budget: continue
        selected.append(c); size += len(c['content'])
    return selected
