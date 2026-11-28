"""Generates docs/architecture.svg (v3: flat, square, minimal).

Run from anywhere:  python3 docs/architecture.gen.py
Optional argument: an output path (default: architecture.svg next to this file).
"""
import os
import sys

OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "architecture.svg")

W, H = 1120, 536
BG = "#141414"; RULE = "#2e2e2e"; WIRE = "#5e5e5e"
TEXT = "#ededed"; SOFT = "#a3a3a3"; MARK = "#8f8f8f"
GREEN = "#6fd3a0"; PURPLE = "#b89cf5"; PURPLE_T = "#d9ccfb"; PURPLE_S = "#b3a6d6"

CHIP = '<path d="M7 7h10v10H7z"/><path d="M10 3.5V7M14 3.5V7M10 17v3.5M14 17v3.5M3.5 10H7M3.5 14H7M17 10h3.5M17 14h3.5"/>'
CLOUD = '<path d="M7.5 18.5h9.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.1 9.6 4.5 4.5 0 0 0 7.5 18.5z"/>'


def icon(paths, x, y, color, size=22, sw=1.8):
    s = size / 24
    return (f'<g transform="translate({x} {y}) scale({s:g})" fill="none" stroke="{color}" '
            f'stroke-width="{sw / s:g}" stroke-linecap="square" stroke-linejoin="miter">{paths}</g>')


# grid
M = 64                      # outer margin
A, B, C = 64, 344, 604      # device columns (marker x)
K = 872                     # cloud column
DIV = 808                   # device | cloud divider
R1, R2, R3 = 184, 304, 436  # title baselines
HEAD = 84                   # heading baseline
TX = 20                     # text offset from marker
MS = 8                      # marker size


def node(x, y, title, lines, mark=MARK, size=16, line_fill=None):
    s = [f'<rect x="{x}" y="{y - 11}" width="{MS}" height="{MS}" fill="{mark}"/>',
         f'<text x="{x + TX}" y="{y}" font-size="{size}" font-weight="600" fill="{TEXT}">{title}</text>']
    for i, (ln, fill) in enumerate(lines):
        s.append(f'<text x="{x + TX}" y="{y + 24 + i * 21}" font-size="14" fill="{fill or SOFT}">{ln}</text>')
    return "\n".join(s)


def cx(x):  # wire x through a marker's centre
    return x + MS // 2


MY = lambda y: y - 11 + MS // 2  # marker centre y for a title baseline

o = []
o.append(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" '
         f'font-family="system-ui, -apple-system, \'Segoe UI\', Roboto, Helvetica, Arial, sans-serif" role="img" aria-labelledby="t d">')
o.append('<title id="t">How Sidekick is put together: everything on your device, one approved question to the cloud</title>')
o.append('<desc id="d">Left of a dividing line, on your device inside Chrome: a page script on the web page hears clicks, typing and copies '
         'and reads a short excerpt, and sends events to the service worker, which keeps the event log (it also draws the owl and the focus note onto pages). '
         'The service worker passes the log to the core, a hidden page. The core cuts activity into batches, writes a note for each and files it under a task, '
         'owns memory, and decides focus, catch-up and what is worth looking up. It is the only part that calls a model: it sends prompts to Gemini Nano, '
         'Chrome\'s built-in on-device model, and gets answers back. The core feeds the side panel (your tasks, catch-up, focus, Ask) and decides what the '
         'corner owl on the page shows. Right of the line, in the cloud: Gemini with Google Search, via Firebase AI Logic. A single arrow crosses the line: '
         'one approved question goes from the core to Gemini, and an answer with sources comes back. The cloud sees only the question you approved.</desc>')
o.append(f'''<defs>
  <marker id="w" viewBox="0 0 8 8" refX="8" refY="4" markerWidth="7" markerHeight="7" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M0 0 L8 4 L0 8 z" fill="{WIRE}"/></marker>
  <marker id="q" viewBox="0 0 12 12" refX="12" refY="6" markerWidth="14" markerHeight="14" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0 L12 6 L0 12 z" fill="{PURPLE}"/></marker>
  <marker id="r" viewBox="0 0 8 8" refX="8" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0 L8 4 L0 8 z" fill="{PURPLE_S}"/></marker>
</defs>''')
o.append(f'<rect width="{W}" height="{H}" fill="{BG}"/>')

# headings
o.append(icon(CHIP, A - 3, HEAD - 18, GREEN))
o.append(f'<text x="{A + 28}" y="{HEAD}" font-size="18" font-weight="600" fill="{TEXT}">On your device</text>')
o.append(f'<text x="{A + 28}" y="{HEAD + 24}" font-size="14" fill="{SOFT}">Inside Chrome. Everything about you stays here.</text>')
o.append(icon(CLOUD, K - 3, HEAD - 18, PURPLE))
o.append(f'<text x="{K + 28}" y="{HEAD}" font-size="18" font-weight="600" fill="{TEXT}">Cloud</text>')
o.append(f'<text x="{K + 28}" y="{HEAD + 24}" font-size="14" fill="{PURPLE_S}">Sees only the question</text>')
o.append(f'<text x="{K + 28}" y="{HEAD + 45}" font-size="14" fill="{PURPLE_S}">you approved.</text>')

# divider, open where the question crosses
QY = MY(R2)            # the question travels on the core's title line
GAP_T, GAP_B = QY - 44, QY + 64
o.append(f'<path d="M{DIV} {HEAD - 24} V{GAP_T} M{DIV} {GAP_B} V{H - M}" stroke="{RULE}" stroke-width="1"/>')

# device nodes
o.append(node(A, R1, "Web page", [("A page script hears clicks,", None), ("typing and copies", None)]))
o.append(node(A, R2, "Service worker", [("Keeps the event log", None)]))
o.append(node(B, R1, "Gemini Nano", [("Chrome's on-device model", None)]))
o.append(node(B, R2, "Core", [("The only part that calls a model", GREEN), ("Writes notes, owns memory", None)], mark=GREEN, size=18))
o.append(node(B, R3, "Side panel", [("Tasks, catch-up, focus, Ask", None)]))
o.append(node(C, R3, "Corner owl", [("On the page itself", None)]))

# cloud node
o.append(node(K, R2, "Gemini", [("with Google Search,", PURPLE_S), ("via Firebase AI Logic", PURPLE_S)], mark=PURPLE, size=18))

# wires (hairline, right-angled)
BUS = R3 - 44
wires = [
    (f'M{cx(A)} {MY(R1) + 9} V{MY(R2) - 9}', "url(#w)", None),          # page -> service worker
    (f'M{A + 184} {MY(R2)} H{B - 6}', "url(#w)", None),               # service worker -> core
    (f'M{cx(B)} {MY(R1) + 9} V{MY(R2) - 9}', "url(#w)", "url(#w)"),   # nano <-> core
    (f'M{cx(B)} {MY(R2) + 9} V{MY(R3) - 9}', "url(#w)", None),        # core -> side panel
    (f'M{cx(B)} {BUS} H{cx(C)} V{MY(R3) - 9}', "url(#w)", None),      # core -> corner owl
]
o.append(f'<g fill="none" stroke="{WIRE}" stroke-width="1">')
for d, end, start in wires:
    o.append(f'<path d="{d}" marker-end="{end}"' + (f' marker-start="{start}"' if start else "") + '/>')
o.append('</g>')

# the one thing that leaves
QX0, QX1 = C + 20, K - 8
AY = QY + 26
o.append(f'<path d="M{QX0} {QY} H{QX1}" fill="none" stroke="{PURPLE}" stroke-width="2.5" marker-end="url(#q)"/>')
o.append(f'<path d="M{QX1} {AY} H{QX0}" fill="none" stroke="{PURPLE_S}" stroke-width="1" stroke-dasharray="4 4" marker-end="url(#r)"/>')
o.append(f'<text x="{(QX0 + QX1) // 2}" y="{QY - 16}" font-size="17" font-weight="600" fill="{PURPLE_T}" text-anchor="middle">one approved question</text>')
o.append(f'<text x="{(QX0 + QX1) // 2}" y="{AY + 24}" font-size="14" fill="{PURPLE_S}" text-anchor="middle">an answer, with sources</text>')

o.append('</svg>')
with open(OUT, "w") as f:
    f.write("\n".join(o) + "\n")
