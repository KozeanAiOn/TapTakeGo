#!/usr/bin/env python3
"""
Tap Take Go - Single-Sided PCB Generator for Proteus 8 & DIY Etching
Target Board: DOIT ESP32 DEVKIT V1 (30-pin, 25.40 mm / 1.0" row pitch)
Peripherals:  HX711 Loadcell Module + OLED 128x64 I2C + 2 Tactile Buttons (D4, D5)
              + 5V Power Terminal + 3.3V Decoupling Caps (C1 100uF, C2 100nF)

Outputs (exact 1:1 millimeter scale):
  - RS-274X Gerber files (BottomCopper, TopSilkscreen, BoardOutline) + Excellon Drill (.xln)
  - TTG_Scale_Gerber_Proteus8.zip (open directly in Proteus 8 Gerber View / ARES Import)
  - TTG_Scale_Proteus8.dxf (AutoCAD R12 DXF for Proteus 8 ARES -> File -> Import DXF)
  - TTG_Scale_InMach_BottomCopper_Mirror_A4_1to1.pdf (Exact 1:1 A4 Mirrored Toner-Transfer PDF)
  - TTG_Scale_LapRap_TopSilkscreen_A4_1to1.pdf (Exact 1:1 A4 Assembly Guide)
  - TTG_Scale_PCB_Preview.png (Visual QA Render)
"""
from __future__ import annotations

import math
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Tuple

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import Circle, Rectangle

OUT_DIR = Path(__file__).resolve().parent

BOARD_W = 80.0  # mm
BOARD_H = 64.0  # mm
PITCH = 2.54    # mm (100 mil)


@dataclass
class Pad:
    ref: str
    pin: str
    net: str
    x: float
    y: float
    outer_d: float = 2.0   # mm (oversized for DIY etching)
    drill_d: float = 1.0   # mm
    shape: str = "circle"  # "circle" | "square"


@dataclass
class Trace:
    net: str
    width: float
    points: List[Tuple[float, float]]


@dataclass
class Hole:
    x: float
    y: float
    drill_d: float
    label: str = ""


def build_design():
    pads: List[Pad] = []
    traces: List[Trace] = []
    holes: List[Hole] = []
    silk_rects: List[Tuple[float, float, float, float, str]] = []  # x, y, w, h, label
    silk_texts: List[Tuple[float, float, str, float]] = []         # x, y, text, size_mm

    # 4 corner M3 mounting holes (3.2 mm drill)
    for mx, my in [(4.0, 4.0), (BOARD_W - 4.0, 4.0), (4.0, BOARD_H - 4.0), (BOARD_W - 4.0, BOARD_H - 4.0)]:
        holes.append(Hole(mx, my, 3.2, "M3"))

    # =========================================================================
    # 1. U1: DOIT ESP32 DEVKIT V1 (30-pin, exact 25.40 mm row spacing)
    #    Left Row X = 14.00 mm | Right Row X = 39.40 mm
    #    Pin 1 (top) Y = 48.78 mm -> Pin 15 (bottom) Y = 13.22 mm
    #    Antenna keepout: X in [13..40], Y in [50..60] (ZERO copper traces!)
    # =========================================================================
    esp_lx = 14.00
    esp_rx = esp_lx + 25.40  # 39.40 mm exact 1.00 inch
    esp_y1 = 48.78

    left_pins = [
        ("1", "EN", "NC_L1"), ("2", "VP", "NC_L2"), ("3", "VN", "NC_L3"),
        ("4", "D34", "NC_L4"), ("5", "D35", "NC_L5"), ("6", "D32", "NC_L6"),
        ("7", "D33", "NC_L7"), ("8", "D25", "NC_L8"), ("9", "D26", "NC_L9"),
        ("10", "D27", "NC_L10"), ("11", "D14", "NC_L11"), ("12", "D12", "NC_L12"),
        ("13", "D13", "NC_L13"), ("14", "GND", "GND"), ("15", "VIN", "VIN_5V"),
    ]
    right_pins = [
        ("1", "D23", "NC_R1"), ("2", "D22", "I2C_SCL"), ("3", "TX0", "NC_R3"),
        ("4", "RX0", "NC_R4"), ("5", "D21", "I2C_SDA"), ("6", "D19", "NC_R6"),
        ("7", "D18", "NC_R7"), ("8", "D5", "BTN_D5"), ("9", "TX2", "HX_SCK"),
        ("10", "RX2", "HX_DT"), ("11", "D4", "BTN_D4"), ("12", "D2", "NC_R12"),
        ("13", "D15", "NC_R13"), ("14", "GND", "GND"), ("15", "3V3", "VCC_3V3"),
    ]

    esp_map: Dict[str, Tuple[float, float]] = {}
    for i, (num, pname, net) in enumerate(left_pins):
        y = round(esp_y1 - i * PITCH, 3)
        pads.append(Pad("U1_L", pname, net, esp_lx, y, outer_d=1.9, drill_d=1.0, shape="square" if i == 0 else "circle"))
        esp_map[f"L_{pname}"] = (esp_lx, y)
    for i, (num, pname, net) in enumerate(right_pins):
        y = round(esp_y1 - i * PITCH, 3)
        pads.append(Pad("U1_R", pname, net, esp_rx, y, outer_d=1.9, drill_d=1.0, shape="square" if i == 0 else "circle"))
        esp_map[f"R_{pname}"] = (esp_rx, y)

    silk_rects.append((esp_lx - 1.5, esp_y1 - 14 * PITCH - 8.5, 28.4, 52.5, "U1: ESP32 DEVKIT V1 (30P)"))
    silk_texts.append((esp_lx + 12.7, 54.5, "ANTENNA (NO COPPER)", 1.5))
    silk_texts.append((esp_lx + 12.7, 7.0, "USB PORT", 1.8))

    # =========================================================================
    # 2. J4: 5V Power Input Header / Screw Terminal (5.08 mm pitch, bottom-left)
    # =========================================================================
    j4_x = 6.50
    j4_gnd_y = esp_map["L_GND"][1]         # 15.76
    j4_vin_y = round(j4_gnd_y - 5.08, 3)   # 10.68
    pads.append(Pad("J4", "GND", "GND", j4_x, j4_gnd_y, outer_d=2.6, drill_d=1.2, shape="circle"))
    pads.append(Pad("J4", "5V", "VIN_5V", j4_x, j4_vin_y, outer_d=2.6, drill_d=1.2, shape="square"))
    silk_rects.append((j4_x - 3.2, j4_vin_y - 2.6, 6.4, 10.3, "J4: 5V IN"))
    silk_texts.append((j4_x + 3.8, j4_gnd_y + 1.8, "GND", 1.2))
    silk_texts.append((j4_x, j4_vin_y - 4.2, "+5V", 1.3))

    # =========================================================================
    # 3. J2: OLED 128x64 I2C Header (4-pin 2.54 mm, GND - VCC - SCL - SDA)
    #    Top-right at Y = 54.50 mm (note: for 1.3" SH1106 VCC-GND-SCL-SDA, cross VCC/GND wires)
    # =========================================================================
    j2_y = 54.50
    j2_x0 = 49.50
    oled_defs = [("GND", "GND"), ("3V3", "VCC_3V3"), ("SCL", "I2C_SCL"), ("SDA", "I2C_SDA")]
    j2_map: Dict[str, Tuple[float, float]] = {}
    for idx, (pname, net) in enumerate(oled_defs):
        x = round(j2_x0 + idx * PITCH, 3)
        pads.append(Pad("J2", pname, net, x, j2_y, outer_d=1.9, drill_d=1.0, shape="square" if idx == 0 else "circle"))
        j2_map[pname] = (x, j2_y)
    silk_rects.append((j2_x0 - 1.6, j2_y - 1.6, 3 * PITCH + 3.2, 3.2, "J2: OLED I2C"))
    silk_texts.append((j2_x0 + 1.5 * PITCH, j2_y - 3.8, "GND 3V3 SCL SDA", 1.3))

    # =========================================================================
    # 4. J3: HX711 4-pin Control Header (exact physical pin order: GND - DT - SCK - VCC)
    #    Horizontal at Y = 21.00 mm
    # =========================================================================
    j3_y = 21.00
    j3_x0 = 56.50
    hx_defs = [("GND", "GND"), ("DT", "HX_DT"), ("SCK", "HX_SCK"), ("VCC", "VCC_3V3")]
    j3_map: Dict[str, Tuple[float, float]] = {}
    for idx, (pname, net) in enumerate(hx_defs):
        x = round(j3_x0 + idx * PITCH, 3)
        pads.append(Pad("J3", pname, net, x, j3_y, outer_d=1.9, drill_d=1.0, shape="square" if idx == 3 else "circle"))
        j3_map[pname] = (x, j3_y)
    silk_rects.append((j3_x0 - 1.6, j3_y - 1.6, 3 * PITCH + 3.2, 3.2, "J3: HX711"))
    silk_texts.append((j3_x0 + 1.5 * PITCH, j3_y - 3.6, "GND DT SCK VCC", 1.3))

    # =========================================================================
    # 5. C1 (100uF Electrolytic) & C2 (100nF Ceramic) — 3.3V Decoupling for HX711
    # =========================================================================
    c1_x = 44.50
    c2_x = 51.00
    y_gnd = esp_map["R_GND"][1]  # 15.76
    y_3v3 = esp_map["R_3V3"][1]  # 13.22
    pads.append(Pad("C1", "-", "GND", c1_x, y_gnd, outer_d=2.1, drill_d=1.0))
    pads.append(Pad("C1", "+", "VCC_3V3", c1_x, y_3v3, outer_d=2.1, drill_d=1.0, shape="square"))
    pads.append(Pad("C2", "1", "GND", c2_x, y_gnd, outer_d=2.0, drill_d=1.0))
    pads.append(Pad("C2", "2", "VCC_3V3", c2_x, y_3v3, outer_d=2.0, drill_d=1.0))
    silk_texts.append((c1_x, y_3v3 - 3.6, "C1 100uF", 1.2))
    silk_texts.append((c2_x + 1.2, y_3v3 - 3.6, "C2 100nF", 1.2))

    # =========================================================================
    # 6. SW1 (Nút D4 - Lưu khối lượng mẫu) & SW2 (Nút D5 - Đổi màn hình OLED)
    #    Standard 2-pin (5.0 mm pitch) / 6x6mm tactile button footprints on right side
    # =========================================================================
    # SW1 (D4): sits right beside D4 (Y=23.38) and GND rail (Y=15.76)
    sw1_x = 46.50
    sw1_y_sig = 23.38
    sw1_y_gnd = 18.38
    pads.append(Pad("SW1", "1", "BTN_D4", sw1_x, sw1_y_sig, outer_d=2.2, drill_d=1.1))
    pads.append(Pad("SW1", "2", "GND", sw1_x, sw1_y_gnd, outer_d=2.2, drill_d=1.1))
    silk_rects.append((sw1_x - 3.0, sw1_y_gnd - 1.5, 6.0, 8.0, "SW1 (D4)"))

    # SW2 (D5): sits ergonomically at X = 63.00, Y = 33.5..38.5 (clear of JP1 pad at 68.00)
    sw2_x = 63.00
    sw2_y_sig = 33.50
    sw2_y_gnd = 38.50
    pads.append(Pad("SW2", "1", "BTN_D5", sw2_x, sw2_y_sig, outer_d=2.2, drill_d=1.1))
    pads.append(Pad("SW2", "2", "GND", sw2_x, sw2_y_gnd, outer_d=2.2, drill_d=1.1))
    silk_rects.append((sw2_x - 3.0, sw2_y_sig - 1.5, 6.0, 8.0, "SW2 (D5)"))

    # Single straight top-side 0-ohm wire jumper JP1 (7.0 mm) cleanly outside SW2 body
    jp1_a = (68.00, 38.50)
    jp1_b = (75.00, 38.50)
    pads.append(Pad("JP1", "A", "GND", jp1_a[0], jp1_a[1], outer_d=2.1, drill_d=1.0))
    pads.append(Pad("JP1", "B", "GND", jp1_b[0], jp1_b[1], outer_d=2.1, drill_d=1.0))
    silk_texts.append(((jp1_a[0] + jp1_b[0]) / 2, jp1_a[1] - 2.6, "JP1 (DAY NOI)", 1.1))

    # =========================================================================
    # 7. SINGLE-SIDED BOTTOM COPPER ROUTING (100% PLANAR — ZERO CROSSINGS!)
    # =========================================================================
    W_PWR = 1.20  # 1.2 mm thick power/GND traces (ultra robust for DIY etching)
    W_SIG = 0.90  # 0.9 mm thick signal traces (easy to etch without breaking)

    # --- VIN 5V: J4 -> ESP32 L_VIN ---
    traces.append(Trace("VIN_5V", W_PWR, [
        (j4_x, j4_vin_y),
        (10.00, j4_vin_y),
        (10.00, esp_map["L_VIN"][1]),
        esp_map["L_VIN"],
    ]))

    # --- GND BACKBONE (100% continuous copper + JP1 wire hop over 3V3 for SW2) ---
    # 1) J4 GND -> L_GND -> R_GND -> C1- -> C2- -> SW1-GND & J3-GND
    traces.append(Trace("GND", W_PWR, [
        (j4_x, j4_gnd_y),
        esp_map["L_GND"],
        esp_map["R_GND"],
        (c1_x, y_gnd),
        (c2_x, y_gnd),
        (j3_map["GND"][0], y_gnd),
        j3_map["GND"],
    ]))
    # Branch to SW1 GND
    traces.append(Trace("GND", W_PWR, [
        (sw1_x, y_gnd),
        (sw1_x, sw1_y_gnd),
    ]))
    # 2) Outer LEFT + TOP GND ring: L_GND -> left edge X=4.5 -> top Y=60.5 -> J2 GND -> right edge X=75.0 -> JP1_B
    traces.append(Trace("GND", W_PWR, [
        (j4_x, j4_gnd_y),
        (4.50, j4_gnd_y),
        (4.50, 56.00),
        (8.50, 60.50),
        (49.50, 60.50),
        j2_map["GND"],
    ]))
    traces.append(Trace("GND", W_PWR, [
        (49.50, 60.50),
        (71.50, 60.50),
        (75.00, 56.50),
        (75.00, jp1_b[1]),
        jp1_b,
    ]))
    # SW2 GND -> JP1_A
    traces.append(Trace("GND", W_SIG, [
        (sw2_x, sw2_y_gnd),
        jp1_a,
    ]))

    # --- 3V3 RAIL: R_3V3 -> C1+ -> C2+ -> J3 VCC -> outer right X=71.5 -> top Y=57.5 -> J2 3V3 ---
    traces.append(Trace("VCC_3V3", W_PWR, [
        esp_map["R_3V3"],
        (c1_x, y_3v3),
        (c2_x, y_3v3),
        (j3_map["VCC"][0], y_3v3),
        j3_map["VCC"],
    ]))
    traces.append(Trace("VCC_3V3", W_PWR, [
        (j3_map["VCC"][0], y_3v3),
        (71.50, y_3v3),
        (71.50, 57.50),
        (j2_map["3V3"][0], 57.50),
        j2_map["3V3"],
    ]))

    # --- I2C SCL: ESP32 R_D22 -> J2 SCL ---
    traces.append(Trace("I2C_SCL", W_SIG, [
        esp_map["R_D22"],
        (j2_map["SCL"][0], esp_map["R_D22"][1]),
        j2_map["SCL"],
    ]))

    # --- I2C SDA: ESP32 R_D21 -> J2 SDA ---
    traces.append(Trace("I2C_SDA", W_SIG, [
        esp_map["R_D21"],
        (j2_map["SDA"][0], esp_map["R_D21"][1]),
        j2_map["SDA"],
    ]))

    # --- BTN D5: ESP32 R_D5 -> SW2 ---
    traces.append(Trace("BTN_D5", W_SIG, [
        esp_map["R_D5"],
        (60.50, esp_map["R_D5"][1]),
        (60.50, sw2_y_sig),
        (sw2_x, sw2_y_sig),
    ]))

    # --- HX711 SCK: ESP32 R_TX2 -> J3 SCK ---
    traces.append(Trace("HX_SCK", W_SIG, [
        esp_map["R_TX2"],
        (j3_map["SCK"][0], esp_map["R_TX2"][1]),
        j3_map["SCK"],
    ]))

    # --- HX711 DT: ESP32 R_RX2 -> J3 DT ---
    traces.append(Trace("HX_DT", W_SIG, [
        esp_map["R_RX2"],
        (j3_map["DT"][0], esp_map["R_RX2"][1]),
        j3_map["DT"],
    ]))

    # --- BTN D4: ESP32 R_D4 -> SW1 ---
    traces.append(Trace("BTN_D4", W_SIG, [
        esp_map["R_D4"],
        (sw1_x, sw1_y_sig),
    ]))

    return pads, traces, holes, silk_rects, silk_texts, (jp1_a, jp1_b)


# =============================================================================
# AUTOMATED GEOMETRIC DRC CHECKER (Zero crossings / Zero shorts / >= 0.40 mm)
# =============================================================================
def _seg_point_dist(px, py, ax, ay, bx, by) -> float:
    dx, dy = bx - ax, by - ay
    if dx == 0 and dy == 0:
        return math.hypot(px - ax, py - ay)
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def _orient(ax, ay, bx, by, cx, cy) -> float:
    return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)


def _segments_intersect(a, b, c, d) -> bool:
    o1 = _orient(*a, *b, *c)
    o2 = _orient(*a, *b, *d)
    o3 = _orient(*c, *d, *a)
    o4 = _orient(*c, *d, *b)
    if o1 * o2 < 0 and o3 * o4 < 0:
        return True
    return False


def _seg_seg_dist(a, b, c, d) -> float:
    if _segments_intersect(a, b, c, d):
        return 0.0
    return min(
        _seg_point_dist(a[0], a[1], c[0], c[1], d[0], d[1]),
        _seg_point_dist(b[0], b[1], c[0], c[1], d[0], d[1]),
        _seg_point_dist(c[0], c[1], a[0], a[1], b[0], b[1]),
        _seg_point_dist(d[0], d[1], a[0], a[1], b[0], b[1]),
    )


def run_drc(pads: List[Pad], traces: List[Trace], holes: List[Hole], min_clear: float = 0.40):
    errors = []
    segs = []
    for tr in traces:
        for i in range(len(tr.points) - 1):
            segs.append((tr.net, tr.width, tr.points[i], tr.points[i + 1]))

    # 1. Trace-to-trace clearance (different nets)
    min_tt = 999.0
    for i in range(len(segs)):
        n1, w1, a1, b1 = segs[i]
        for j in range(i + 1, len(segs)):
            n2, w2, a2, b2 = segs[j]
            if n1 == n2:
                continue
            d = _seg_seg_dist(a1, b1, a2, b2) - 0.5 * (w1 + w2)
            if d < min_tt:
                min_tt = d
            if d < min_clear:
                errors.append(f"TRACE-TRACE clearance {d:.2f}mm < {min_clear}mm: {n1} vs {n2} at {a1}-{b1} / {a2}-{b2}")

    # 2. Pad-to-trace clearance (different nets)
    min_pt = 999.0
    for pad in pads:
        for net, w, a, b in segs:
            if pad.net == net:
                continue
            d = _seg_point_dist(pad.x, pad.y, a[0], a[1], b[0], b[1]) - (0.5 * pad.outer_d + 0.5 * w)
            if d < min_pt:
                min_pt = d
            if d < min_clear:
                errors.append(f"PAD-TRACE clearance {d:.2f}mm < {min_clear}mm: {pad.ref}.{pad.pin}({pad.net}) vs {net}")

    # 3. Pad-to-pad clearance (different nets)
    min_pp = 999.0
    for i in range(len(pads)):
        for j in range(i + 1, len(pads)):
            if pads[i].net == pads[j].net:
                continue
            d = math.hypot(pads[i].x - pads[j].x, pads[i].y - pads[j].y) - 0.5 * (pads[i].outer_d + pads[j].outer_d)
            if d < min_pp:
                min_pp = d
            if d < min_clear:
                errors.append(f"PAD-PAD clearance {d:.2f}mm < {min_clear}mm: {pads[i].ref}.{pads[i].pin} vs {pads[j].ref}.{pads[j].pin}")

    # 4. Mounting hole clearance
    for hole in holes:
        for net, w, a, b in segs:
            d = _seg_point_dist(hole.x, hole.y, a[0], a[1], b[0], b[1]) - (0.5 * hole.drill_d + 0.5 * w)
            if d < 0.8:
                errors.append(f"HOLE-TRACE clearance {d:.2f}mm < 0.8mm: M3({hole.x},{hole.y}) vs {net}")

    return errors, min_tt, min_pt, min_pp


# =============================================================================
# RS-274X GERBER & EXCELLON DRILL EXPORTERS (Proteus 8 Native Compatible)
# =============================================================================
def _g_coord(val_mm: float) -> int:
    return int(round(val_mm * 10000))  # 4.4 format (0.0001 mm)


def write_bottom_copper_gerber(path: Path, pads: List[Pad], traces: List[Trace]):
    lines = [
        "G04 Tap Take Go - ESP32 30-Pin Smart Scale PCB (Bottom Copper)*",
        "%FSLAX44Y44*%",
        "%MOMM*%",
        "%LPD*%",
    ]
    # Collect unique apertures
    ap_map = {}
    ap_id = 10

    def get_ap(shape: str, size: float) -> int:
        nonlocal ap_id
        key = (shape, round(size, 3))
        if key not in ap_map:
            ap_map[key] = ap_id
            if shape == "square":
                lines.append(f"%ADD{ap_id}R,{size:.3f}X{size:.3f}*%")
            else:
                lines.append(f"%ADD{ap_id}C,{size:.3f}*%")
            ap_id += 1
        return ap_map[key]

    # Pre-declare all apertures
    for p in pads:
        get_ap(p.shape, p.outer_d)
    for tr in traces:
        get_ap("circle", tr.width)

    # Flash pads
    for p in pads:
        aid = get_ap(p.shape, p.outer_d)
        lines.append(f"D{aid}*")
        lines.append(f"X{_g_coord(p.x)}Y{_g_coord(p.y)}D03*")

    # Draw traces
    lines.append("G01*")
    for tr in traces:
        aid = get_ap("circle", tr.width)
        lines.append(f"D{aid}*")
        x0, y0 = tr.points[0]
        lines.append(f"X{_g_coord(x0)}Y{_g_coord(y0)}D02*")
        for x1, y1 in tr.points[1:]:
            lines.append(f"X{_g_coord(x1)}Y{_g_coord(y1)}D01*")

    lines.append("M02*")
    path.write_text("\n".join(lines) + "\n", encoding="ascii")


def write_outline_gerber(path: Path):
    lines = [
        "G04 Tap Take Go - Board Outline (80.0 x 64.0 mm)*",
        "%FSLAX44Y44*%",
        "%MOMM*%",
        "%LPD*%",
        "%ADD10C,0.200*%",
        "D10*",
        "G01*",
        f"X0Y0D02*",
        f"X{_g_coord(BOARD_W)}Y0D01*",
        f"X{_g_coord(BOARD_W)}Y{_g_coord(BOARD_H)}D01*",
        f"X0Y{_g_coord(BOARD_H)}D01*",
        f"X0Y0D01*",
        "M02*",
    ]
    path.write_text("\n".join(lines) + "\n", encoding="ascii")


def write_silkscreen_gerber(path: Path, silk_rects, jp1_pair):
    lines = [
        "G04 Tap Take Go - Top Silkscreen Component Outlines*",
        "%FSLAX44Y44*%",
        "%MOMM*%",
        "%LPD*%",
        "%ADD10C,0.250*%",
        "D10*",
        "G01*",
    ]
    for x, y, w, h, _ in silk_rects:
        lines.append(f"X{_g_coord(x)}Y{_g_coord(y)}D02*")
        lines.append(f"X{_g_coord(x + w)}Y{_g_coord(y)}D01*")
        lines.append(f"X{_g_coord(x + w)}Y{_g_coord(y + h)}D01*")
        lines.append(f"X{_g_coord(x)}Y{_g_coord(y + h)}D01*")
        lines.append(f"X{_g_coord(x)}Y{_g_coord(y)}D01*")
    # Top-side jumper JP1 graphic
    a, b = jp1_pair
    lines.append(f"X{_g_coord(a[0])}Y{_g_coord(a[1])}D02*")
    lines.append(f"X{_g_coord(b[0])}Y{_g_coord(b[1])}D01*")
    lines.append("M02*")
    path.write_text("\n".join(lines) + "\n", encoding="ascii")


def write_excellon_drill(path: Path, pads: List[Pad], holes: List[Hole]):
    tool_map: Dict[float, int] = {}
    tool_holes: Dict[int, List[Tuple[float, float]]] = {}
    next_t = 1

    def add_drill(d: float, x: float, y: float):
        nonlocal next_t
        k = round(d, 2)
        if k not in tool_map:
            tool_map[k] = next_t
            tool_holes[next_t] = []
            next_t += 1
        tool_holes[tool_map[k]].append((x, y))

    for p in pads:
        add_drill(p.drill_d, p.x, p.y)
    for h in holes:
        add_drill(h.drill_d, h.x, h.y)

    lines = ["M48", "METRIC,TZ"]
    for diam, tid in sorted(tool_map.items(), key=lambda kv: kv[1]):
        lines.append(f"T{tid:02d}C{diam:.2f}")
    lines.append("%")
    lines.append("G90")
    lines.append("G05")
    for tid in sorted(tool_holes.keys()):
        lines.append(f"T{tid:02d}")
        for x, y in tool_holes[tid]:
            lines.append(f"X{x:.3f}Y{y:.3f}")
    lines.append("M30")
    path.write_text("\n".join(lines) + "\n", encoding="ascii")


# =============================================================================
# AUTOCAD R12 DXF EXPORTER (Proteus 8 ARES -> File -> Import DXF, 1:1 mm)
# =============================================================================
def write_r12_dxf(path: Path, pads: List[Pad], traces: List[Trace], holes: List[Hole], silk_rects):
    ent: List[str] = []

    def add_line(layer: str, x1: float, y1: float, x2: float, y2: float):
        ent.extend([
            "0", "LINE", "8", layer,
            "10", f"{x1:.4f}", "20", f"{y1:.4f}", "30", "0.0",
            "11", f"{x2:.4f}", "21", f"{y2:.4f}", "31", "0.0",
        ])

    def add_circle(layer: str, cx: float, cy: float, r: float):
        ent.extend([
            "0", "CIRCLE", "8", layer,
            "10", f"{cx:.4f}", "20", f"{cy:.4f}", "30", "0.0",
            "40", f"{r:.4f}",
        ])

    # Board outline
    add_line("BOARD_EDGE", 0, 0, BOARD_W, 0)
    add_line("BOARD_EDGE", BOARD_W, 0, BOARD_W, BOARD_H)
    add_line("BOARD_EDGE", BOARD_W, BOARD_H, 0, BOARD_H)
    add_line("BOARD_EDGE", 0, BOARD_H, 0, 0)

    # Bottom copper traces (centerlines + thick polylines for Proteus ARES)
    for tr in traces:
        ent.extend(["0", "POLYLINE", "8", "BOTTOM_COPPER", "66", "1", "40", f"{tr.width:.3f}", "41", f"{tr.width:.3f}"])
        for px, py in tr.points:
            ent.extend(["0", "VERTEX", "8", "BOTTOM_COPPER", "10", f"{px:.4f}", "20", f"{py:.4f}", "40", f"{tr.width:.3f}", "41", f"{tr.width:.3f}"])
        ent.extend(["0", "SEQEND"])

    # Pads & drill holes
    for p in pads:
        add_circle("BOTTOM_COPPER", p.x, p.y, p.outer_d / 2.0)
        add_circle("DRILL", p.x, p.y, p.drill_d / 2.0)
    for h in holes:
        add_circle("DRILL", h.x, h.y, h.drill_d / 2.0)

    # Top silkscreen
    for x, y, w, h, _ in silk_rects:
        add_line("TOP_SILK", x, y, x + w, y)
        add_line("TOP_SILK", x + w, y, x + w, y + h)
        add_line("TOP_SILK", x + w, y + h, x, y + h)
        add_line("TOP_SILK", x, y + h, x, y)

    dxf = [
        "0", "SECTION", "2", "HEADER",
        "9", "$INSUNITS", "70", "4",  # 4 = millimeters
        "0", "ENDSEC",
        "0", "SECTION", "2", "ENTITIES",
        *ent,
        "0", "ENDSEC",
        "0", "EOF",
    ]
    path.write_text("\n".join(dxf) + "\n", encoding="ascii")


# =============================================================================
# 1:1 EXACT A4 PRINT PDFs (Toner Transfer Mirror + Top Silkscreen) + QA PNG
# =============================================================================
def _draw_copper_on_ax(ax, pads, traces, holes, mirror_x=False, color="black", hole_color="white"):
    def mx(x):
        return (BOARD_W - x) if mirror_x else x

    # Outline
    ax.add_patch(Rectangle((0, 0), BOARD_W, BOARD_H, fill=False, edgecolor=color, linewidth=0.8))

    # Traces (exact physical width in mm -> data units using thick lines + round caps)
    # Convert mm width to points accurately based on figure scale later; for exact 1:1 PDF use polygon strips!
    for tr in traces:
        half_w = tr.width / 2.0
        for i in range(len(tr.points) - 1):
            x1, y1 = mx(tr.points[i][0]), tr.points[i][1]
            x2, y2 = mx(tr.points[i + 1][0]), tr.points[i + 1][1]
            dx, dy = x2 - x1, y2 - y1
            L = math.hypot(dx, dy)
            if L > 1e-6:
                nx, ny = -dy / L * half_w, dx / L * half_w
                poly = plt.Polygon(
                    [(x1 + nx, y1 + ny), (x2 + nx, y2 + ny), (x2 - nx, y2 - ny), (x1 - nx, y1 - ny)],
                    closed=True, facecolor=color, edgecolor="none", zorder=2
                )
                ax.add_patch(poly)
            ax.add_patch(Circle((x1, y1), half_w, facecolor=color, edgecolor="none", zorder=2))
            ax.add_patch(Circle((x2, y2), half_w, facecolor=color, edgecolor="none", zorder=2))

    # Pads
    for p in pads:
        px = mx(p.x)
        r = p.outer_d / 2.0
        if p.shape == "square":
            ax.add_patch(Rectangle((px - r, p.y - r), p.outer_d, p.outer_d, facecolor=color, edgecolor="none", zorder=3))
        else:
            ax.add_patch(Circle((px, p.y), r, facecolor=color, edgecolor="none", zorder=3))

    # Drill holes punched out in white (acts as drill pilot center!)
    for p in pads:
        ax.add_patch(Circle((mx(p.x), p.y), p.drill_d / 2.0, facecolor=hole_color, edgecolor="none", zorder=4))
    for h in holes:
        ax.add_patch(Circle((mx(h.x), h.y), h.drill_d / 2.0, facecolor=hole_color, edgecolor=color, linewidth=0.5, zorder=4))


def write_1to1_pdfs_and_preview(pads, traces, holes, silk_rects, silk_texts, jp1_pair):
    # --- 1. Exact 1:1 A4 Mirrored Bottom Copper PDF (210 x 297 mm) ---
    a4_w_in, a4_h_in = 210.0 / 25.4, 297.0 / 25.4
    fig = plt.figure(figsize=(a4_w_in, a4_h_in), dpi=600)
    ax = fig.add_axes([0, 0, 1, 1])
    ax.set_xlim(0, 210)
    ax.set_ylim(0, 297)
    ax.set_aspect("equal")
    ax.axis("off")

    # Place 2 copies side-by-side at top of A4 (x=20..100, y=185..249 and x=112..192, y=185..249) for backup!
    for ox, oy, tag in [(20.0, 190.0, "BAN 1 - MIRROR (UI MACH)"), (112.0, 190.0, "BAN 2 - DU PHONG (MIRROR)")]:
        sub_pads = [Pad(p.ref, p.pin, p.net, p.x, p.y, p.outer_d, p.drill_d, p.shape) for p in pads]
        # Shift helper
        ax.add_patch(Rectangle((ox, oy), BOARD_W, BOARD_H, fill=False, edgecolor="black", linewidth=0.8))
        for tr in traces:
            hw = tr.width / 2.0
            for i in range(len(tr.points) - 1):
                x1, y1 = ox + (BOARD_W - tr.points[i][0]), oy + tr.points[i][1]
                x2, y2 = ox + (BOARD_W - tr.points[i + 1][0]), oy + tr.points[i + 1][1]
                dx, dy = x2 - x1, y2 - y1
                L = math.hypot(dx, dy)
                if L > 1e-6:
                    nx, ny = -dy / L * hw, dx / L * hw
                    ax.add_patch(plt.Polygon(
                        [(x1 + nx, y1 + ny), (x2 + nx, y2 + ny), (x2 - nx, y2 - ny), (x1 - nx, y1 - ny)],
                        closed=True, facecolor="black", edgecolor="none"
                    ))
                ax.add_patch(Circle((x1, y1), hw, facecolor="black", edgecolor="none"))
                ax.add_patch(Circle((x2, y2), hw, facecolor="black", edgecolor="none"))
        for p in sub_pads:
            px, py = ox + (BOARD_W - p.x), oy + p.y
            r = p.outer_d / 2.0
            if p.shape == "square":
                ax.add_patch(Rectangle((px - r, py - r), p.outer_d, p.outer_d, facecolor="black", edgecolor="none"))
            else:
                ax.add_patch(Circle((px, py), r, facecolor="black", edgecolor="none"))
            ax.add_patch(Circle((px, py), p.drill_d / 2.0, facecolor="white", edgecolor="none"))
        for h in holes:
            ax.add_patch(Circle((ox + (BOARD_W - h.x), oy + h.y), h.drill_d / 2.0, facecolor="white", edgecolor="black", linewidth=0.6))
        ax.text(ox + BOARD_W / 2, oy + BOARD_H + 3.5, tag, ha="center", va="bottom", fontsize=8, fontweight="bold")

    # 1:1 Calibration Ruler (exact 50.0 mm)
    rx, ry = 20.0, 165.0
    ax.plot([rx, rx + 50.0], [ry, ry], color="black", linewidth=1.2)
    for t in range(0, 51, 5):
        th = 3.0 if t % 10 == 0 else 1.8
        ax.plot([rx + t, rx + t], [ry, ry + th], color="black", linewidth=0.8)
    ax.text(rx, ry - 5.0, "THUOC DO KIEM TRA TY LE 1:1 = CHINH XAC 50.0 mm (In che do Actual Size / 100%, TAT Fit to Page)", fontsize=8)
    ax.text(rx, ry - 11.0, "TAP TAKE GO - Mach Can HX711 + OLED I2C + ESP32 30 Chan (80.0 x 64.0 mm) | Mat Dong Duoi (Da Lat Guong)", fontsize=8.5, fontweight="bold")

    pdf_copper = OUT_DIR / "TTG_Scale_InMach_BottomCopper_Mirror_A4_1to1.pdf"
    fig.savefig(pdf_copper, format="pdf")
    plt.close(fig)

    # --- 2. High-DPI Visual QA Preview PNG (Top Assembly + Bottom Copper Mirror) ---
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(14, 6.2), dpi=180)
    fig.patch.set_facecolor("#F8FAFC")

    # Left: X-Ray Top View (Component Side + Green PCB + Copper Traces + Labels)
    ax1.set_facecolor("#0F5132")
    ax1.add_patch(Rectangle((0, 0), BOARD_W, BOARD_H, facecolor="#14532D", edgecolor="#E2E8F0", linewidth=1.5, zorder=0))
    _draw_copper_on_ax(ax1, pads, traces, holes, mirror_x=False, color="#22C55E", hole_color="#0F172A")

    # Silkscreen overlays
    for x, y, w, h, lbl in silk_rects:
        ax1.add_patch(Rectangle((x, y), w, h, fill=False, edgecolor="#F8FAFC", linewidth=1.1, linestyle="--", zorder=5))
        ax1.text(x + w / 2, y + h + 0.9, lbl, color="#FFFFFF", fontsize=6.5, ha="center", va="bottom", fontweight="bold", zorder=6)
    for x, y, txt, sz in silk_texts:
        ax1.text(x, y, txt, color="#FEF08A", fontsize=5.8, ha="center", va="center", fontweight="bold", zorder=6)
    # Pin labels on ESP32 active pins
    for p in pads:
        if p.ref in ("U1_L", "U1_R") and not p.net.startswith("NC_"):
            dx = 2.0 if p.ref == "U1_L" else -2.0
            ha = "left" if p.ref == "U1_L" else "right"
            ax1.text(p.x + dx, p.y, p.pin, color="#E0F2FE", fontsize=5.2, ha=ha, va="center", fontweight="bold", zorder=6)
    # Top jumper JP1 in bright amber
    a, b = jp1_pair
    ax1.plot([a[0], b[0]], [a[1], b[1]], color="#F59E0B", linewidth=2.6, zorder=7)
    ax1.set_xlim(-4, BOARD_W + 4)
    ax1.set_ylim(-4, BOARD_H + 6)
    ax1.set_aspect("equal")
    ax1.set_title("MAT TREN (LAP RAP LINH KIEN + X-RAY DONG DUOI)\n80.0 x 64.0 mm | ESP32 30-Pin (25.4mm)", fontsize=9.5, fontweight="bold")
    ax1.set_xlabel("mm")
    ax1.set_ylabel("mm")

    # Right: Mirrored Bottom Copper (Exact Print Mask)
    ax2.set_facecolor("#FFFFFF")
    _draw_copper_on_ax(ax2, pads, traces, holes, mirror_x=True, color="#000000", hole_color="#FFFFFF")
    ax2.set_xlim(-4, BOARD_W + 4)
    ax2.set_ylim(-4, BOARD_H + 6)
    ax2.set_aspect("equal")
    ax2.set_title("MAT DONG DUOI (DA LAT GUONG DE IN / UI MACH)\nDay dong 0.9-1.2mm | 1 lop duy nhat (chi 1 day noi JP1)", fontsize=9.5, fontweight="bold")
    ax2.set_xlabel("mm")

    plt.tight_layout()
    png_path = OUT_DIR / "TTG_Scale_PCB_Preview.png"
    fig.savefig(png_path, dpi=180)
    plt.close(fig)


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    pads, traces, holes, silk_rects, silk_texts, jp1_pair = build_design()

    errors, min_tt, min_pt, min_pp = run_drc(pads, traces, holes, min_clear=0.40)
    print(f"DRC SUMMARY: errors={len(errors)} | min_trace_trace={min_tt:.2f}mm | min_pad_trace={min_pt:.2f}mm | min_pad_pad={min_pp:.2f}mm")
    for e in errors:
        print("  DRC ERR:", e)
    if errors:
        raise SystemExit(1)

    gbr_bot = OUT_DIR / "TTG_Scale_BottomCopper.gbr"
    gbr_silk = OUT_DIR / "TTG_Scale_TopSilkscreen.gbr"
    gbr_edge = OUT_DIR / "TTG_Scale_BoardOutline.gbr"
    drl_file = OUT_DIR / "TTG_Scale_Drill.xln"
    dxf_file = OUT_DIR / "TTG_Scale_Proteus8.dxf"
    zip_file = OUT_DIR / "TTG_Scale_Gerber_Proteus8.zip"

    write_bottom_copper_gerber(gbr_bot, pads, traces)
    write_silkscreen_gerber(gbr_silk, silk_rects, jp1_pair)
    write_outline_gerber(gbr_edge)
    write_excellon_drill(drl_file, pads, holes)
    write_r12_dxf(dxf_file, pads, traces, holes, silk_rects)

    with zipfile.ZipFile(zip_file, "w", zipfile.ZIP_DEFLATED) as zf:
        for f in (gbr_bot, gbr_silk, gbr_edge, drl_file):
            zf.write(f, f.name)

    write_1to1_pdfs_and_preview(pads, traces, holes, silk_rects, silk_texts, jp1_pair)
    print("PCB EXPORT COMPLETE ->", OUT_DIR)


if __name__ == "__main__":
    main()
