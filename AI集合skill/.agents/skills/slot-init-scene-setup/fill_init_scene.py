# -*- coding: utf-8 -*-
"""Fill RemotePlugin (GameSetting) fields in InitScene.scene.

Only the value part of each target key line is rewritten; the file is never
re-serialized, so the diff stays minimal and Cocos's formatting is preserved.

Usage: python fill_init_scene.py <InitScene.scene> <values.json>
"""
import io
import json
import re
import sys

scene_path, values_path = sys.argv[1], sys.argv[2]
values = json.load(io.open(values_path, encoding='utf-8'))

with io.open(scene_path, encoding='utf-8', newline='') as f:
    text = f.read()
lines = text.split('\n')

start = next((i for i, l in enumerate(lines) if re.match(r'^\s*"gameID"\s*:', l)), None)
if start is None:
    sys.exit('ERROR: "gameID" not found - InitScene.scene has no RemotePlugin(GameSetting) component')
end = next((i for i in range(start, len(lines)) if re.match(r'^\s*"_id"\s*:', lines[i])), None)
if end is None:
    sys.exit('ERROR: end of GameSetting block not found')

changed, unchanged, missing = [], [], []
for key, val in values.items():
    pat = re.compile(r'^(\s*"%s"\s*:\s*)(.*?)(,?)$' % re.escape(key))
    for i in range(start, end):
        m = pat.match(lines[i])
        if not m:
            continue
        new = json.dumps(val, ensure_ascii=False)
        if m.group(2) == new:
            unchanged.append(key)
        else:
            lines[i] = m.group(1) + new + m.group(3)
            changed.append('%s: %s -> %s' % (key, m.group(2), new))
        break
    else:
        missing.append(key)

with io.open(scene_path, 'w', encoding='utf-8', newline='') as f:
    f.write('\n'.join(lines))

out = io.open(sys.stdout.fileno(), 'w', encoding='utf-8', errors='replace', closefd=False)
out.write('changed (%d):\n' % len(changed))
for c in changed:
    out.write('  ' + c + '\n')
if unchanged:
    out.write('already correct (%d): %s\n' % (len(unchanged), ', '.join(unchanged)))
if missing:
    out.write('not present in scene, skipped: %s\n' % ', '.join(missing))
out.flush()
