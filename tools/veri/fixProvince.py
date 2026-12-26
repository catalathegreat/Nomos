
import json

with open('public/data/countries-carthagerome.json', encoding='utf-8') as f:
    data = json.load(f)

seen = {}
for i, feat in enumerate(data.get('features', [])):
    p = feat.setdefault('properties', {})
    name = p.get('name', f'unknown-{i}')

    # 3-letter uppercase code from the name (Malta -> MLT, Gaza -> GAZ)
    code = ''.join(ch for ch in name.upper() if ch.isalpha())[:3] or f'X{i}'
    base = code
    k = 1
    while code in seen:
        code = f'{base}{k}'
        k += 1
    seen[code] = True

    feat['id'] = code
    p.setdefault('code', code)
    p.setdefault('iso', code)
    p.setdefault('nameTr', p.get('name', ''))
    p.setdefault('nameLong', p.get('name', ''))
    p.setdefault('continent', 'Asia')
    p.setdefault('mapcolor', (i % 10) + 1)

with open('public/data/countries-carthagerome.json', 'w', encoding='utf-8') as f:
    json.dump(data, f, ensure_ascii=False, separators=(',', ':'))

print(f'Fixed {len(data.get("features", []))} features')
