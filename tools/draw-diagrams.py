#!/usr/bin/env python3
"""Redraws Codecii's photographed maps and slot charts as clean diagrams (SVG -> PNG).

Maps are drawn to scale from the measurements printed on them (inches, 72 x 48 board).
Slot charts use our own role badges (a circle with the role's short name), not the book's icons.
"""
import json, subprocess, sys, html
from pathlib import Path

OUT = Path(__file__).resolve().parent / 'diagrams-out'; OUT.mkdir(exist_ok=True)
INK, MUTED, LINE = '#2b2b2b', '#6b6b6b', '#8a8a8a'
ZONE = {'a': '#cfcac4', 'b': '#dedad5', 'c': '#ebe8e4', 'd': '#bdb7b0'}
FONT = "DejaVu Serif, Georgia, serif"
esc = html.escape

# ---------------- maps ----------------
S = 9          # px per inch
BOARD = [72, 48]   # inches; set per map with board()
PAD_L, PAD_T, PAD_R, PAD_B = 34, 58, 64, 58

def P(x, y):
    return PAD_L + x * S, PAD_T + y * S

def arrow(x1, y1, x2, y2, label, off=(0, 0), size=12):
    """Dimension arrow in board inches, label at the midpoint."""
    (a, b), (c, d) = P(x1, y1), P(x2, y2)
    mx, my = (a + c) / 2 + off[0], (b + d) / 2 + off[1]
    return (f'<line x1="{a}" y1="{b}" x2="{c}" y2="{d}" stroke="{INK}" stroke-width="1.2" marker-start="url(#ah)" marker-end="url(#ah)"/>'
            f'<rect x="{mx-15}" y="{my-8}" width="30" height="15" fill="white" fill-opacity=".85"/>'
            f'<text x="{mx}" y="{my+4}" font-size="{size}" text-anchor="middle" fill="{INK}">{esc(label)}</text>')

def objective(x, y, value=None, colour=INK):
    cx, cy = P(x, y)
    r = 11
    s = (f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="white" stroke="{colour}" stroke-width="2.4"/>'
         + ''.join(f'<line x1="{cx+dx*(r-5)}" y1="{cy+dy*(r-5)}" x2="{cx+dx*(r+5)}" y2="{cy+dy*(r+5)}" stroke="{colour}" stroke-width="2.4"/>'
                   for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))))
    if value is not None:
        s += f'<text x="{cx}" y="{cy+5}" font-size="13" font-weight="bold" text-anchor="middle" fill="{colour}">{value}</text>'
    return s

def label(x, y, text, size=13, weight='normal', anchor='middle', box=False):
    cx, cy = P(x, y)
    lines = text.split('\n')
    out = ''
    if box:
        w = max(len(l) for l in lines) * size * 0.62 + 14
        h = len(lines) * (size + 3) + 8
        out += f'<rect x="{cx-w/2}" y="{cy-h/2}" width="{w}" height="{h}" fill="white" stroke="{LINE}"/>'
    y0 = cy - (len(lines) - 1) * (size + 3) / 2 + size * 0.35
    for i, l in enumerate(lines):
        out += f'<text x="{cx}" y="{y0+i*(size+3)}" font-size="{size}" font-weight="{weight}" text-anchor="{anchor}" fill="{INK}">{esc(l)}</text>'
    return out

def poly(points, fill):
    pts = ' '.join(f'{P(x, y)[0]},{P(x, y)[1]}' for x, y in points)
    return f'<polygon points="{pts}" fill="{fill}" stroke="{LINE}" stroke-width="1"/>'

def dotted(x1, y1, x2, y2):
    (a, b), (c, d) = P(x1, y1), P(x2, y2)
    return f'<line x1="{a}" y1="{b}" x2="{c}" y2="{d}" stroke="{LINE}" stroke-width="1" stroke-dasharray="2 4"/>'

def edge_text(text, side):
    bw, bh = BOARD
    if side == 'top':
        x, y = PAD_L + bw / 2 * S, PAD_T - 10; return f'<text x="{x}" y="{y}" font-size="12" text-anchor="middle" fill="{MUTED}">{esc(text)}</text>'
    if side == 'bottom':
        x, y = PAD_L + bw / 2 * S, PAD_T + bh * S + 46; return f'<text x="{x}" y="{y}" font-size="12" text-anchor="middle" fill="{MUTED}">{esc(text)}</text>'
    if side == 'left':
        x, y = PAD_L - 12, PAD_T + bh / 2 * S; return f'<text x="{x}" y="{y}" font-size="11" text-anchor="middle" fill="{MUTED}" transform="rotate(-90 {x} {y})">{esc(text)}</text>'
    x, y = PAD_L + bw * S + 46, PAD_T + bh / 2 * S
    return f'<text x="{x}" y="{y}" font-size="11" text-anchor="middle" fill="{MUTED}" transform="rotate(90 {x} {y})">{esc(text)}</text>'

def board(w, h):
    """Set the board size in inches before drawing a map (72 x 48 is the usual table; Zone Mortalis boards are smaller)."""
    BOARD[:] = [w, h]

def map_svg(title, body, edges=()):
    bw, bh = BOARD
    W, H = PAD_L + bw * S + PAD_R, PAD_T + bh * S + PAD_B
    (x0, y0), (x1, y1) = P(0, 0), P(bw, bh)
    frame = (f'<rect x="{x0}" y="{y0}" width="{x1-x0}" height="{y1-y0}" fill="white"/>' + body +
             f'<rect x="{x0}" y="{y0}" width="{x1-x0}" height="{y1-y0}" fill="none" stroke="{INK}" stroke-width="1.5"/>')
    # overall size, as on every printed map
    a = (f'<line x1="{x0}" y1="{y1+22}" x2="{x1}" y2="{y1+22}" stroke="{INK}" stroke-width="1.2" marker-start="url(#ah)" marker-end="url(#ah)"/>'
         f'<rect x="{(x0+x1)/2-16}" y="{y1+14}" width="32" height="16" fill="white"/><text x="{(x0+x1)/2}" y="{y1+27}" font-size="12" text-anchor="middle">{bw:g}"</text>'
         f'<line x1="{x1+24}" y1="{y0}" x2="{x1+24}" y2="{y1}" stroke="{INK}" stroke-width="1.2" marker-start="url(#ah)" marker-end="url(#ah)"/>'
         f'<rect x="{x1+12}" y="{(y0+y1)/2-9}" width="32" height="16" fill="white"/><text x="{x1+28}" y="{(y0+y1)/2+4}" font-size="12" text-anchor="middle">{bh:g}"</text>')
    e = ''.join(edge_text(t, s) for s, t in edges)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" font-family="{FONT}">'
            f'<defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="{INK}"/></marker></defs>'
            f'<rect width="100%" height="100%" fill="white"/>'
            f'<text x="{W/2}" y="26" font-size="18" font-weight="bold" text-anchor="middle" fill="{INK}">{esc(title)}</text>'
            + frame + a + e + '</svg>')

def grid(cols=(18, 36, 54), rows=(12, 24, 36)):
    return ''.join(dotted(c, 0, c, 48) for c in cols) + ''.join(dotted(0, r, 72, r) for r in rows)

MAPS = {}

# Forges of Saturn: Ignis Sector Assault
MAPS['map-ignis-sector'] = map_svg('Deployment Map: Ignis Sector Assault',
    poly([(0, 0), (72, 0), (72, 12), (0, 12)], ZONE['b']) + poly([(0, 36), (72, 36), (72, 48), (0, 48)], ZONE['a'])
    + poly([(0, 36), (18, 24), (36, 36)], ZONE['c']) + poly([(36, 36), (54, 24), (72, 36)], ZONE['c'])
    + dotted(18, 0, 18, 48) + dotted(54, 0, 54, 48) + dotted(0, 24, 72, 24)
    + label(18, 32, 'Spearhead\nSector') + label(54, 32, 'Spearhead\nSector')
    + arrow(4, 0, 4, 12, '12"', (14, 0)) + arrow(4, 36, 4, 48, '12"', (14, 0))
    + arrow(18, 0, 18, 18, '18"', (16, 0)) + arrow(54, 0, 54, 18, '18"', (16, 0)) + arrow(36, 0, 36, 24, '24"', (16, 0)) + arrow(36, 24, 36, 48, '24"', (16, 0))
    + arrow(0, 26.5, 18, 26.5, '18"')
    + objective(18, 18, 2) + objective(54, 18, 2) + objective(36, 24, 3),
    [('top', "Defender's Battlefield Edge"), ('bottom', "Attacker's Battlefield Edge")])

# Forges of Saturn: Line Advance (numbered markers start there; blank ones are the positions they advance to)
cells = [(9 + 18 * c, 6 + 12 * r) for r in range(3) for c in range(4)]
MAPS['map-line-advance'] = map_svg('Deployment Map: Line Advance',
    poly([(0, 0), (72, 0), (72, 12), (0, 12)], ZONE['c']) + poly([(0, 36), (72, 36), (72, 48), (0, 48)], ZONE['a']) + grid()
    + ''.join(objective(x, y, 1 if y == 30 else None) for x, y in cells)
    + arrow(0, 40, 18, 40, '18"') + arrow(18, 36, 18, 48, '12"', (16, 0)),
    [('top', "Defender's Battlefield Edge"), ('bottom', "Attacker's Battlefield Edge")])

# Forges of Saturn: Breakthrough (Onslaught)
pos = {(0, 0): None, (1, 0): None, (2, 0): None, (3, 0): None, (0, 1): None, (1, 1): 1, (2, 1): 1, (3, 1): None, (0, 2): 1, (3, 2): 1}
MAPS['map-breakthrough-onslaught'] = map_svg('Deployment Map: Breakthrough',
    poly([(18, 0), (54, 0), (54, 24), (18, 24)], ZONE['c']) + poly([(0, 36), (72, 36), (72, 48), (0, 48)], ZONE['a']) + grid()
    + ''.join(objective(9 + 18 * c, 6 + 12 * r, v) for (c, r), v in pos.items())
    + arrow(0, 40, 18, 40, '18"') + arrow(18, 36, 18, 48, '12"', (16, 0)),
    [('top', "Defender's Battlefield Edge"), ('bottom', "Attacker's Battlefield Edge")])

# Isstvan V: The First Wave
MAPS['map-first-wave'] = map_svg('Deployment Map: The First Wave',
    poly([(0, 0), (72, 0), (72, 10), (0, 10)], ZONE['b']) + poly([(0, 28), (72, 28), (72, 38), (0, 38)], ZONE['b']) + poly([(0, 38), (72, 38), (72, 48), (0, 48)], ZONE['a'])
    + label(36, 5, "Defender's\nDeployment Zone") + label(36, 33, "Attacker's\nDeployment Zone 1") + label(36, 43, "Attacker's\nDeployment Zone 2")
    + arrow(68, 0, 68, 10, '10"', (16, 0)) + arrow(68, 28, 68, 38, '10"', (16, 0)) + arrow(68, 38, 68, 48, '10"', (16, 0))
    + arrow(12, 10, 12, 20, '10"', (16, 0)) + arrow(24, 10, 24, 16, '6"', (14, 0)) + arrow(48, 10, 48, 16, '6"', (-14, 0)) + arrow(60, 10, 60, 20, '10"', (-16, 0))
    + arrow(0, 20, 12, 20, '12"', (0, 14)) + arrow(12, 16, 24, 16, '12"', (0, -2)) + arrow(48, 16, 60, 16, '12"', (0, -2)) + arrow(60, 20, 72, 20, '12"', (0, 14))
    + objective(12, 20, 2) + objective(24, 16, 2) + objective(48, 16, 2) + objective(60, 20, 2))

# Mailed Fist: The Charge of the Khalekaorus (attack runs left to right)
MAPS['map-khalekaorus'] = map_svg('Deployment Map: The Charge of the Khalekaorus',
    poly([(0, 0), (18, 0), (18, 48), (0, 48)], ZONE['c']) + poly([(36, 0), (54, 0), (54, 48), (36, 48)], ZONE['c'])
    + poly([(13, 0), (27, 0), (27, 48), (13, 48)], ZONE['b']) + poly([(54, 0), (72, 0), (72, 48), (54, 48)], ZONE['a'])
    + dotted(18, 0, 18, 48) + dotted(36, 0, 36, 48) + dotted(27, 24, 72, 24)
    + label(8, 8, 'Sector 1') + label(31, 41, 'Sector 2') + label(45, 8, 'Sector 3') + label(63, 8, 'Sector 4')
    + label(20, 29, "Defender's\nDeployment Zone") + label(63, 30, "Attacker's\nDeployment Zone")
    + arrow(0, 3, 18, 3, '18"') + arrow(18, 0, 18, 12, '12"', (16, 0)) + arrow(18, 36, 18, 48, '12"', (16, 0)) + arrow(27, 0, 27, 24, '24"', (16, 0))
    + arrow(0, 24, 27, 24, '27"', (0, -2)) + arrow(13, 33, 27, 33, '14"')
    + arrow(18, 46, 36, 46, '18"') + arrow(36, 46, 54, 46, '18"') + arrow(54, 46, 72, 46, '18"')
    + objective(18, 12) + objective(18, 36) + objective(27, 24),
    [('left', "Defender's Reserves Entry Zone"), ('right', "Attacker's Battlefield Edge")])

# Mailed Fist: Clash of Behemoths (attacker on the left)
MAPS['map-clash-of-behemoths'] = map_svg('Deployment Map: Clash of Behemoths',
    poly([(0, 0), (18, 0), (27, 24), (18, 48), (0, 48)], ZONE['a']) + poly([(45, 0), (72, 0), (72, 48), (45, 48)], ZONE['b'])
    + poly([(54, 0), (72, 0), (72, 48), (54, 48)], ZONE['a'])
    + dotted(18, 0, 18, 48) + dotted(36, 0, 36, 48) + dotted(54, 0, 54, 48) + dotted(27, 24, 63, 24)
    + label(9, 44, 'Sector 1') + label(27, 44, 'Sector 2') + label(45, 22, 'Sector 3') + label(63, 44, 'Sector 4')
    + label(12, 20, "Attacker's\nDeployment Zone") + label(58, 38, "Defender's\nDeployment Zone")
    + arrow(0, 24, 27, 24, '27"', (0, 12)) + arrow(31, 0, 31, 24, '24"', (16, 0)) + arrow(45, 0, 45, 14, '14"', (16, 0)) + arrow(45, 34, 45, 48, '14"', (16, 0))
    + arrow(45, 30, 72, 30, '27"') + arrow(63, 0, 63, 24, '24"', (16, 0)) + arrow(63, 24, 72, 24, '9"', (0, -2))
    + arrow(0, 47, 18, 47, '18"') + arrow(18, 47, 36, 47, '18"') + arrow(36, 26, 54, 26, '18"') + arrow(54, 47, 72, 47, '18"')
    + objective(27, 24, 2) + objective(45, 14, 2) + objective(45, 34, 2) + objective(63, 24, 2),
    [('left', "Attacker's Battlefield Edge")])

# Mailed Fist: Rolling Bastions
MAPS['map-rolling-bastions'] = map_svg('Deployment Map: Rolling Bastions',
    poly([(0, 0), (72, 0), (72, 12), (0, 12)], ZONE['b']) + poly([(0, 30), (72, 30), (72, 48), (0, 48)], ZONE['a'])
    + dotted(36, 0, 36, 48) + dotted(0, 24, 72, 24)
    + label(36, 6, "Defender's\nDeployment Zone") + label(36, 41, "Attacker's\nDeployment Zone")
    + label(9, 18, 'Sector 1') + label(63, 18, 'Sector 2') + label(9, 27, 'Sector 3') + label(63, 27, 'Sector 4')
    + arrow(18, 0, 18, 12, '12"', (16, 0)) + arrow(54, 0, 54, 12, '12"', (16, 0)) + arrow(18, 36, 18, 48, '12"', (16, 0)) + arrow(54, 36, 54, 48, '12"', (16, 0))
    + arrow(0, 12, 18, 12, '18"', (0, -2)) + arrow(54, 12, 72, 12, '18"', (0, -2)) + arrow(0, 36, 18, 36, '18"', (0, -2)) + arrow(54, 36, 72, 36, '18"', (0, -2))
    + arrow(44, 30, 44, 48, '18"', (16, 0))
    + objective(18, 12) + objective(54, 12) + objective(18, 36) + objective(54, 36),
    [('bottom', "Attacker's Battlefield Edge")])

# Mailed Fist: Break the Lines (four bands, each with one marker worth its Sector number)
MAPS['map-break-the-lines'] = map_svg('Deployment Map: Break the Lines',
    poly([(0, 0), (72, 0), (72, 18), (0, 18)], ZONE['b']) + poly([(0, 48), (36, 30), (72, 48)], ZONE['a'])
    + dotted(0, 12, 72, 12) + dotted(0, 24, 72, 24) + dotted(0, 36, 72, 36)
    + label(64, 6, 'Sector 1') + label(8, 18, 'Sector 2') + label(64, 30, 'Sector 3') + label(8, 42, 'Sector 4')
    + label(26, 15, "Defender's Deployment Zone") + label(50, 44, "Attacker's\nDeployment Zone")
    + arrow(0, 9, 36, 9, '36"', (0, -2)) + arrow(36, 0, 36, 9, '9"', (14, 0)) + arrow(52, 0, 52, 20, '20"', (-16, 0)) + arrow(58, 0, 58, 18, '18"', (16, 0))
    + arrow(52, 20, 72, 20, '20"', (0, -2)) + arrow(0, 28, 20, 28, '20"', (0, -2)) + arrow(20, 28, 20, 48, '20"', (16, 0))
    + arrow(36, 39, 72, 39, '36"', (0, -2)) + arrow(36, 39, 36, 48, '9"', (14, 0)) + arrow(30, 30, 30, 48, '18"', (-16, 0))
    + objective(36, 9, 1) + objective(52, 20, 2) + objective(20, 28, 3) + objective(36, 39, 4),
    [('bottom', "Attacker's Battlefield Edge")])

# Steel Hand of Mars
MAPS['map-vaults-of-tharsis'] = map_svg('Deployment Map: Tharsis Vault Entrance',
    poly([(0, 0), (24, 48), (0, 48)], ZONE['b']) + poly([(72, 0), (72, 48), (48, 48)], ZONE['a']) + dotted(0, 24, 72, 24) + dotted(36, 0, 36, 48)
    + label(7, 40, 'Deployment\nZone A') + label(65, 40, 'Deployment\nZone B')
    + arrow(0, 46, 24, 46, '24"') + arrow(48, 46, 72, 46, '24"') + arrow(36, 0, 36, 12, '12"', (16, 0)) + arrow(36, 36, 36, 48, '12"', (16, 0))
    + arrow(18, 12, 36, 12, '18"', (0, -2)) + arrow(36, 12, 54, 12, '18"', (0, -2)) + arrow(27, 36, 45, 36, '18"', (0, -2))
    + objective(36, 12, 1) + label(36, 16.5, 'Relic', 11, box=True)
    + ''.join(objective(x, y, None, '#8a6a2a') + label(x, y - 5, 'Concealed\nSentinel', 10, box=True) for x, y in ((18, 12), (54, 12), (27, 36), (45, 36))))

MAPS['map-clash-of-the-line'] = map_svg('Deployment Map: Clash of the Line',
    poly([(0, 0), (72, 0), (72, 24)], ZONE['b']) + poly([(0, 24), (0, 48), (72, 48)], ZONE['a']) + dotted(0, 24, 72, 24) + dotted(36, 0, 36, 48)
    + label(56, 7, 'Deployment Zone B') + label(16, 42, 'Deployment Zone A')
    + arrow(70, 0, 70, 24, '24"', (-16, 0)) + arrow(2, 24, 2, 48, '24"', (16, 0))
    + arrow(12, 20, 24, 20, '12"') + arrow(36, 20, 48, 20, '12"') + arrow(24, 28, 36, 28, '12"') + arrow(48, 28, 60, 28, '12"')
    + ''.join(objective(x, 24) for x in (12, 24, 36, 48, 60)))

MAPS['map-breakthrough'] = map_svg('Deployment Map: Breakthrough',
    poly([(0, 0), (24, 24), (0, 48)], ZONE['b']) + poly([(72, 0), (48, 24), (72, 48)], ZONE['a']) + dotted(0, 24, 72, 24) + dotted(36, 0, 36, 48)
    + label(8, 34, 'Deployment\nZone A') + label(64, 34, 'Deployment\nZone B')
    + arrow(0, 24, 24, 24, '24"', (0, -2)) + arrow(48, 24, 72, 24, '24"', (0, -2))
    + ''.join(objective(x, y) for x, y in ((36, 24), (24, 12), (48, 12), (24, 36), (48, 36))))

dx, dy = 10.1, -6.5   # 12" steps along the printed diagonal
MAPS['map-dawn-of-war'] = map_svg('Deployment Map: Dawn of War',
    poly([(0, 0), (72, 0), (72, 12), (0, 12)], ZONE['b']) + poly([(0, 36), (72, 36), (72, 48), (0, 48)], ZONE['a']) + grid()
    + label(36, 6, 'Deployment Zone B') + label(36, 42, 'Deployment Zone A')
    + arrow(2, 0, 2, 12, '12"', (16, 0)) + arrow(66, 36, 66, 48, '12"', (16, 0))
    + ''.join(arrow(36 + dx * k, 24 + dy * k, 36 + dx * (k + 1), 24 + dy * (k + 1), '12"', (10, 8)) for k in (-2, -1, 0, 1))
    + ''.join(objective(36 + dx * k, 24 + dy * k) for k in (-2, -1, 0, 1, 2)))

# ---------------- slot charts ----------------
ROLES = {  # short code shown in the badge
    'Warlord': 'WL', 'Lord of War': 'LoW', 'High Command': 'HC', 'Command': 'Cmd', 'Retinue': 'Ret', 'Elites': 'Eli',
    'War-engine': 'WE', 'Troops': 'Tr', 'Support': 'Sup', 'Transport': 'Tpt', 'Heavy Assault': 'HA', 'Heavy Transport': 'HT',
    'Armour': 'Arm', 'Recon': 'Rcn', 'Fast Attack': 'FA',
}

def badge(cx, cy, role, prime=False, r=30):
    s = ''
    if prime:
        import math
        for k in range(8):
            a = k * math.pi / 4
            x1, y1 = cx + math.cos(a) * (r + 14), cy + math.sin(a) * (r + 14)
            l, rr = a + 0.16, a - 0.16
            s += (f'<polygon points="{x1},{y1} {cx+math.cos(l)*(r+3)},{cy+math.sin(l)*(r+3)} {cx+math.cos(rr)*(r+3)},{cy+math.sin(rr)*(r+3)}" fill="{INK}"/>')
        s += f'<circle cx="{cx}" cy="{cy}" r="{r+4}" fill="white" stroke="{INK}" stroke-width="2"/>'
    s += f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="{INK if prime else "white"}" stroke="{INK}" stroke-width="2.5"/>'
    s += f'<text x="{cx}" y="{cy+6}" font-size="17" font-weight="bold" text-anchor="middle" fill="{"white" if prime else INK}">{ROLES[role]}</text>'
    lab = ('Prime ' if prime else '') + role
    words = lab.split(' ')
    lines = [lab]
    if len(lab) > 12 and len(words) > 1:
        cut = max(range(1, len(words)), key=lambda k: -abs(len(' '.join(words[:k])) - len(lab) / 2))
        lines = [' '.join(words[:cut]), ' '.join(words[cut:])]
    for i, l in enumerate(lines):
        s += f'<text x="{cx}" y="{cy+r+24+i*15}" font-size="12.5" text-anchor="middle" fill="{INK}">{esc(l)}</text>'
    return s

def panel(x, y, title, kind, rows, width):
    """rows: list of lists of (role, prime)"""
    h = 70 + len(rows) * 118
    s = f'<rect x="{x}" y="{y}" width="{width}" height="{h}" fill="white" stroke="{LINE}" stroke-width="1.5"/>'
    s += f'<text x="{x+width-16}" y="{y+30}" font-size="17" font-weight="bold" text-anchor="end" fill="{INK}">{esc(title)}</text>'
    if kind:
        s += f'<text x="{x+width-16}" y="{y+50}" font-size="13" text-anchor="end" fill="{MUTED}">[{esc(kind)}]</text>'
    for ri, row in enumerate(rows):
        n = len(row); gap = 120
        x0 = x + width / 2 - (n - 1) * gap / 2
        for i, (role, prime) in enumerate(row):
            s += badge(x0 + i * gap, y + 106 + ri * 118, role, prime)
    return s, h

def chart_svg(panels, foot=None):
    """panels: list of (title, kind, rows)"""
    width = max(130 + max(len(r) for r in rows) * 120 for _, _, rows in panels)
    width = max(width, 360)
    y, body = 10, ''
    for title, kind, rows in panels:
        s, h = panel(10, y, title, kind, rows, width)
        body += s; y += h + 14
    if foot:
        body += f'<text x="{10+width/2}" y="{y+8}" font-size="11.5" text-anchor="middle" fill="{MUTED}">{esc(foot)}</text>'; y += 18
    W, H = width + 20, y
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" font-family="{FONT}">'
            f'<rect width="100%" height="100%" fill="white"/>' + body + '</svg>')

def R(*spec):
    """'P:Troops', 'Troops*2' → [(role, prime)]"""
    out = []
    for s in spec:
        prime = s.startswith('P:')
        s = s[2:] if prime else s
        name, _, n = s.partition('*')
        out += [(name, prime)] * int(n or 1)
    return out

AUX, APEX = 'Auxiliary Detachment', 'Apex Detachment'
CHARTS = {
    'core-p284-armoured-fist': [('Armoured Fist', AUX, [R('Transport*4'), R('Heavy Transport*4')])],
    'core-p284-tactical-support': [('Tactical Support', AUX, [R('Troops*2'), R('Support*2')])],
    'core-p284-armoured-support': [('Armoured Support', AUX, [R('Armour*2'), R('Armour*2')])],
    'core-p284-heavy-support': [('Heavy Support', AUX, [R('War-engine')])],
    'core-p284-combat-pioneer': [('Combat Pioneer', AUX, [R('Recon*2')])],
    'core-p284-shock-assault': [('Shock Assault', AUX, [R('Heavy Assault*2')])],
    'core-p284-first-strike': [('First Strike', AUX, [R('Fast Attack*2')])],
    'liber-blood-angels-revelation-host': [('Revelation Host', AUX, [R('P:Troops', 'Troops', 'Elites*2')])],
    'liber-dark-angels-ironwing-gauntlet': [('Ironwing Gauntlet', AUX, [R('Transport*2', 'Armour*2')])],
    'liber-dark-angels-dreadwing-cadre': [('Dreadwing Cadre', AUX, [R('P:Support', 'Support*2')])],
    'liber-dark-angels-stormwing-muster': [('Stormwing Muster', AUX, [R('P:Troops*2', 'Transport*2')])],
    'liber-dark-angels-deathwing-conclave': [('Deathwing Conclave', AUX, [R('P:Retinue', 'Elites', 'Heavy Assault')])],
    'liber-dark-angels-ravenwing-lance': [('Ravenwing Lance', AUX, [R('P:Fast Attack', 'Fast Attack', 'Recon*2')])],
    'liber-dark-angels-firewing-echelon': [('Firewing Echelon', AUX, [R('P:Recon', 'Recon', 'Elites*2')])],
    'liber-hereticus-ec-primacy-wing': [('Primacy Wing', AUX, [R('Retinue', 'Elites', 'Fast Attack*2')])],
    'liber-hereticus-ec-brotherhood-of-the-phoenix': [('Brotherhood of the Phoenix', None, [R('Warlord', 'P:High Command'), R('High Command*2', 'Command')])],
    'liber-imperial-fists-siege-gauntlet': [('Siege Gauntlet', AUX, [R('P:Troops', 'Troops', 'Heavy Assault', 'Support')])],
    'liber-iron-hands-spearhead-phalanx': [('Spearhead Phalanx', AUX, [R('Heavy Transport', 'Armour', 'Heavy Assault')])],
    'liber-iron-hands-medusan-vanguard': [('Medusan Vanguard', APEX, [R('P:Command', 'Heavy Assault*2'), R('Support', 'War-engine')])],
    'liber-hereticus-iw-ironfire-cohort': [('The Ironfire Cohort', AUX, [R('P:Armour', 'Armour', 'Support*2')])],
    'liber-hereticus-iw-hammer-of-olympia': [('The Hammer of Olympia', APEX, [R('P:Heavy Assault', 'Heavy Assault', 'Heavy Transport'), R('P:Troops', 'Troops')])],
    'liber-hereticus-nl-terror-assault': [('Terror Assault', AUX, [R('P:Troops', 'Troops', 'Fast Attack*2')])],
    'liber-hereticus-nl-atramentar-hunt': [('Atramentar Hunt', APEX, [R('P:Retinue', 'P:Heavy Assault*2')])],
    'liber-raven-guard-decapitation-cadre': [('Decapitation Cadre', AUX, [R('Recon*2', 'Elites*2')])],
    'liber-salamanders-immolation-covenant': [('Immolation Covenant', AUX, [R('P:Support', 'Support', 'Armour*2')])],
    'liber-space-wolves-bloodied-claw': [('Bloodied Claw', AUX, [R('P:Troops', 'Troops', 'Heavy Assault*2')])],
    'liber-ultramarines-primus-demi-company': [('Primus Demi-Company', AUX, [R('P:Command', 'Troops*2'), R('Support', 'Fast Attack')])],
    'liber-white-scars-chogorian-warband': [('Chogorian Warband', AUX, [R('P:Fast Attack', 'Fast Attack', 'Recon*2')])],
    'traitor-alpha-headhunter-leviathal': [('Headhunter Leviathal', AUX, [R('P:Recon*2', 'Elites*2')])],
    'detachments-legiones-astartes': [('Linebreaker Echelon', APEX, [R('P:Heavy Assault', 'Heavy Assault'), R('Retinue', 'War-engine')]),
                                      ('Maelstrom Sentry Battery', AUX, [R('Support*2'), R('Recon*3')])],
    'detachments-leviathan': [('Leviathan Armoured Fist', 'Apex Detachment · Attacker', [R('Lord of War*3')]),
                              ('Leviathan Bastion of Fire', 'Apex Detachment · Defender', [R('P:Support', 'Support*2')])],
    'apex-armoured-fist': [('Leviathan Armoured Fist', APEX, [R('Lord of War*3')])],
    'apex-bastion-of-fire': [('Leviathan Bastion of Fire', APEX, [R('P:Support', 'Support*2')])],
}

def legend_svg():
    roles = list(ROLES)
    cols, gw, gh = 3, 220, 118
    W = cols * gw + 20; rows = -(-len(roles) // cols); H = 70 + rows * gh + 70
    s = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" font-family="{FONT}"><rect width="100%" height="100%" fill="white"/>'
         f'<text x="{W/2}" y="32" font-size="19" font-weight="bold" text-anchor="middle" fill="{INK}">Battlefield Roles</text>'
         f'<text x="{W/2}" y="54" font-size="12" text-anchor="middle" fill="{MUTED}">Each badge is one Force Organisation slot. A filled, spiked badge is a Prime slot.</text>')
    for i, r in enumerate(roles):
        cx, cy = 10 + gw / 2 + (i % cols) * gw, 100 + (i // cols) * gh
        s += badge(cx, cy, r)
    s += badge(W / 2, H - 60, 'Troops', True)
    return s + '</svg>'

# ---------------- new books: draw from a JSON spec ----------------
def map_from_spec(m):
    """{"title", "board":[w,h], "zones":[{"points":[[x,y]..], "shade":"a|b|c|d", "label"?, "labelAt"?}],
       "lines":[[x1,y1,x2,y2]], "labels":[{"at":[x,y], "text", "box"?}], "objectives":[{"at":[x,y], "value"?}],
       "dims":[{"from":[x,y], "to":[x,y], "label", "offset"?:[dx,dy]}], "edges":{"top|bottom|left|right": text}}"""
    board(*m.get('board', [72, 48]))
    body = ''.join(poly(z['points'], ZONE[z.get('shade', 'a')]) for z in m.get('zones', []))
    body += ''.join(dotted(*l) for l in m.get('lines', []))
    body += ''.join(label(*z['labelAt'], z['label']) for z in m.get('zones', []) if z.get('label') and z.get('labelAt'))
    body += ''.join(label(*l['at'], l['text'], box=l.get('box', False)) for l in m.get('labels', []))
    body += ''.join(arrow(*d['from'], *d['to'], d['label'], tuple(d.get('offset', (0, 0)))) for d in m.get('dims', []))
    body += ''.join(objective(*o['at'], o.get('value')) for o in m.get('objectives', []))
    return map_svg(m['title'], body, list(m.get('edges', {}).items()))

def chart_from_spec(c):
    """{"panels":[{"title", "kind", "rows":[["P:Troops", "Troops*2", "Heavy Assault"], [...]]}]}"""
    return chart_svg([(p['title'], p.get('kind'), [R(*row) for row in p['rows']]) for p in c['panels']],
                     'Read from the printed slot icons. Badge letters are Codecii’s own.')

def render(svg, name):
    p = OUT / f'{name}.svg'; p.write_text(svg)
    subprocess.run(['rsvg-convert', '-z', '1.5', '-o', str(OUT / f'{name}.png'), str(p)], check=True)

if __name__ == '__main__':
    if len(sys.argv) > 1:   # python3 draw.py specs.json  -> one picture per key
        for k, v in json.load(open(sys.argv[1])).items():
            render(map_from_spec(v) if 'board' in v or 'zones' in v else chart_from_spec(v), k)
        sys.exit()
    for k, v in MAPS.items(): board(72, 48); render(v, k)
    for k, v in CHARTS.items(): render(chart_svg(v, 'Read from the printed slot icons. Badge letters are Codecii’s own.'), k)
    render(legend_svg(), 'core-p285-explainer')
    print(len(MAPS) + len(CHARTS) + 1, 'pictures drawn')
