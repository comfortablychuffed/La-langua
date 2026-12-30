# SPDX-License-Identifier: GPL-3.0-only
#
# Helpers for scripts/ci/smoke.sh: find things in a uiautomator screen dump, and make the
# touches of a finger drawing a circle.
#   python3 ui.py find ui.xml REGEX       -> "left top right bottom text" of the first match
#   python3 ui.py last ui.xml REGEX       -> the same, of the last one (a button under a text naming it)
#   python3 ui.py edit ui.xml             -> the text in the first text box
#   python3 ui.py editbox ui.xml          -> "left top right bottom" of the first text box
#   python3 ui.py texts ui.xml            -> every text on the screen, one per line
#   python3 ui.py circle CX CY RX RY N    -> adb shell commands drawing the circle

import math
import re
import sys
import xml.etree.ElementTree as ET


def nodes(path):
    try:
        root = ET.parse(path).getroot()
    except (ET.ParseError, OSError):
        return []
    out = []
    for n in root.iter('node'):
        b = [int(v) for v in re.findall(r'-?\d+', n.get('bounds', ''))]
        if len(b) != 4:
            continue
        out.append((n.get('text') or '', n.get('content-desc') or '', n.get('class') or '', *b))
    return out


def main(argv):
    cmd = argv[1] if len(argv) > 1 else ''
    if cmd in ('find', 'last'):
        rx = re.compile(argv[3])
        for text, desc, cls, l, t, r, b in nodes(argv[2])[::-1 if cmd == 'last' else 1]:
            if cls == 'android.widget.EditText':
                continue  # text boxes: see "edit" (a box can sit under a page that covers it)
            for s in (text.strip(), desc.strip()):
                if s and rx.search(s) and r > l and b > t:
                    print(l, t, r, b, s.replace(' ', '_'))
                    return 0
        return 1
    if cmd == 'edit':
        for text, _desc, cls, *_ in nodes(argv[2]):
            if cls == 'android.widget.EditText':
                print(text)
                return 0
        return 1
    if cmd == 'editbox':
        for _text, _desc, cls, l, t, r, b in nodes(argv[2]):
            if cls == 'android.widget.EditText' and r > l and b > t:
                print(l, t, r, b)
                return 0
        return 1
    if cmd == 'texts':
        for text, desc, *_ in nodes(argv[2]):
            if text.strip() or desc.strip():
                print(text.strip() or f'[{desc.strip()}]')
        return 0
    if cmd == 'circle':
        cx, cy, rx, ry, n = (int(float(v)) for v in argv[2:7])
        cmds = []
        x = y = 0
        # around once and a little past the start, the way a finger circles a word
        for i in range(n + 2):
            a = 2 * math.pi * i / n - math.pi / 2
            x, y = round(cx + rx * math.cos(a)), round(cy + ry * math.sin(a))
            cmds.append(f"input motionevent {'DOWN' if i == 0 else 'MOVE'} {x} {y}")
        cmds.append(f'input motionevent UP {x} {y}')
        print('; '.join(cmds))
        return 0
    print(__doc__ or 'usage: ui.py find|last|edit|texts|circle ...', file=sys.stderr)
    return 2


if __name__ == '__main__':
    sys.exit(main(sys.argv))
