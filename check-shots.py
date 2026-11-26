#!/usr/bin/env python3
"""Pixel guards for the TIDELINE RESCUE shots: the cockpit view must not be
a flat glass wash (near-zero centre variance), and the cover must stay
saturated (no fog-grey wash). Run after capture.mjs."""
import sys
from PIL import Image
import statistics

def centre_stddev(path):
    im = Image.open(path).convert('L')
    w, h = im.size
    crop = im.crop((w // 2 - 200, h // 2 - 150, w // 2 + 200, h // 2 + 150))
    return statistics.pstdev(list(crop.getdata()))

def mean_saturation(path):
    im = Image.open(path).convert('HSV')
    w, h = im.size
    crop = im.crop((0, 0, w, h // 2))
    return sum(crop.getdata(band=1)) / (w * (h // 2)) / 255.0

ok = True
sd = centre_stddev('screenshots/02-night.jpg')
print(f'02-night centre stddev: {sd:.1f} (need > 12, else the cockpit view is a flat wash)')
if sd <= 12:
    ok = False
sat = mean_saturation('screenshots/01-cover.jpg')
print(f'01-cover top-half mean saturation: {sat:.2f} (need > 0.25, else fog-grey wash)')
if sat <= 0.25:
    ok = False
print('PIXEL GUARDS PASS' if ok else 'PIXEL GUARDS FAIL')
sys.exit(0 if ok else 1)
