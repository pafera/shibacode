"""Scrape string/byte literals from the test modules of R:shibacode-lang (read-only) into test_literals.json.
Adjacent literals inside concat!(..) are joined. Usage: python3 scrape.py <R>/shibacode-lang/src/lang > test_literals.json"""
import json, os, re, sys

def lex(src):
    """Yield (start, end, value) of string literals; skips comments and char literals."""
    out, i, n = [], 0, len(src)
    while i < n:
        c = src[i]
        if src.startswith('//', i):
            j = src.find('\n', i); i = n if j < 0 else j; continue
        if src.startswith('/*', i):
            j = src.find('*/', i); i = n if j < 0 else j + 2; continue
        if c == "'":
            if src[i+1:i+2] == '\\':
                j = src.find("'", i+3); i = j + 1 if j > 0 else i + 1
            elif src[i+2:i+3] == "'": i += 3
            else: i += 1
            continue
        if c in 'rb' and (i == 0 or not (src[i-1].isalnum() or src[i-1] == '_')):
            m = re.compile(r'b?r(#*)"').match(src, i)
            if m:
                end = '"' + m.group(1); j = src.find(end, m.end())
                if j < 0: break
                out.append((i, j + len(end), src[m.end():j])); i = j + len(end); continue
        if c == '"' or (c == 'b' and src[i+1:i+2] == '"' and (i == 0 or not src[i-1].isalnum())):
            s = i
            if c == 'b': i += 1
            i += 1; buf = []
            while i < n and src[i] != '"':
                if src[i] == '\\':
                    d = src[i+1]
                    if d == 'n': buf.append('\n'); i += 2
                    elif d == 't': buf.append('\t'); i += 2
                    elif d == 'r': buf.append('\r'); i += 2
                    elif d == '0': buf.append('\0'); i += 2
                    elif d in '"\\\'': buf.append(d); i += 2
                    elif d == 'x': buf.append(chr(int(src[i+2:i+4], 16))); i += 4
                    elif d == 'u':
                        j = src.find('}', i); buf.append(chr(int(src[i+3:j].replace('_', ''), 16))); i = j + 1
                    elif d in '\r\n':
                        i += 2
                        while i < n and src[i] in ' \t\r\n': i += 1
                    else: buf.append(src[i:i+2]); i += 2
                else:
                    buf.append(src[i]); i += 1
            out.append((s, i + 1, ''.join(buf))); i += 1; continue
        i += 1
    return out

def join_concat(src, lits):
    res, used = [], set()
    for m in re.finditer(r'concat!\s*\(', src):
        p = m.end(); parts = []
        for k, (s, e, v) in enumerate(lits):
            if s >= p:
                gap = re.sub(r'//[^\n]*', '', src[p:s])
                if gap.strip(' \n\t,') == '':
                    parts.append(v); used.add(k); p = e
                else: break
        if parts: res.append(''.join(parts))
    for k, (s, e, v) in enumerate(lits):
        if k not in used: res.append(v)
    return res

LANG = {'rust.rs': 'rust', 'go.rs': 'go', 'python.rs': 'python', 'cpp.rs': 'cpp', 'csharp.rs': 'csharp',
        'php.rs': 'php', 'swift.rs': 'swift', 'shiba.rs': 'shiba', 'mod.rs': None}
def lang_of(rel):
    d = rel.split('/')[0]
    if d in ('typescript',): return 'typescript'
    if d in ('java', 'ruby', 'kotlin', 'dart'): return d
    if rel == 'mod.rs': return 'typescript'  # vitest consts
    return LANG.get(rel)

root = sys.argv[1]; seen = set(); out = []
for dp, _, fs in os.walk(root):
    for f in sorted(fs):
        if not f.endswith('.rs'): continue
        rel = os.path.relpath(os.path.join(dp, f), root)
        lg = lang_of(rel)
        if not lg: continue
        src = open(os.path.join(dp, f), encoding='utf-8').read()
        k = src.find('#[cfg(test)]')
        if k < 0: continue
        body = src[k:]
        for v in join_concat(body, lex(body)):
            if len(v) < 12 or ('\n' not in v and len(v) < 25): continue
            if (lg, v) in seen: continue
            seen.add((lg, v)); out.append({'lang': lg, 'src': rel, 'lit': v})
out.sort(key=lambda x: (x['lang'], x['src'], x['lit']))
json.dump(out, sys.stdout, ensure_ascii=False, indent=0, sort_keys=True)
