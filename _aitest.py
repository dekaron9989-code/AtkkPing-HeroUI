# -*- coding: utf-8 -*-
"""点一次「检查更新」，然后长时间观察下载/替换/重启。"""
import ctypes, time, os, struct, sys
from ctypes import wintypes as W

u = ctypes.windll.user32
g = ctypes.windll.gdi32


def find():
    found = []

    @ctypes.WINFUNCTYPE(ctypes.c_bool, W.HWND, W.LPARAM)
    def cb(hwnd, lp):
        if u.IsWindowVisible(hwnd):
            n = u.GetWindowTextLengthW(hwnd)
            if n:
                b = ctypes.create_unicode_buffer(n + 1)
                u.GetWindowTextW(hwnd, b, n + 1)
                if "atkkping" in b.value.lower():
                    found.append(hwnd)
        return True

    u.EnumWindows(cb, 0)
    return found[0] if found else None


class BIH(ctypes.Structure):
    _fields_ = [("biSize", W.DWORD), ("biWidth", W.LONG), ("biHeight", W.LONG),
                ("biPlanes", W.WORD), ("biBitCount", W.WORD), ("biCompression", W.DWORD),
                ("biSizeImage", W.DWORD), ("biXPelsPerMeter", W.LONG), ("biYPelsPerMeter", W.LONG),
                ("biClrUsed", W.DWORD), ("biClrImportant", W.DWORD)]


class BI(ctypes.Structure):
    _fields_ = [("bmiHeader", BIH), ("bmiColors", W.DWORD * 3)]


def shot(tag):
    hwnd = find()
    if not hwnd:
        print(tag, "no window")
        return
    r = W.RECT(); u.GetClientRect(hwnd, ctypes.byref(r))
    w, h = r.right, r.bottom
    hdc = u.GetDC(hwnd); mdc = g.CreateCompatibleDC(hdc)
    bmp = g.CreateCompatibleBitmap(hdc, w, h); g.SelectObject(mdc, bmp)
    u.PrintWindow(hwnd, mdc, 2)
    bi = BI(); bi.bmiHeader.biSize = ctypes.sizeof(BIH)
    bi.bmiHeader.biWidth = w; bi.bmiHeader.biHeight = -h
    bi.bmiHeader.biPlanes = 1; bi.bmiHeader.biBitCount = 32
    size = w * 4 * h
    buf = ctypes.create_string_buffer(size)
    g.GetDIBits(mdc, bmp, 0, h, buf, ctypes.byref(bi), 0)
    path = os.path.join(os.environ["TEMP"], "upd_%s.bmp" % tag)
    with open(path, "wb") as f:
        f.write(struct.pack("<2sIHHI", b"BM", 14 + 40 + size, 0, 0, 14 + 40))
        f.write(struct.pack("<IiiHHIIiiII", 40, w, -h, 1, 32, 0, size, 2835, 2835, 0, 0))
        f.write(buf.raw)
    g.DeleteObject(bmp); g.DeleteDC(mdc); u.ReleaseDC(hwnd, hdc)
    print(tag, "saved", w, h)


def click(x, y, hwnd):
    pt = W.POINT(0, 0); u.ClientToScreen(hwnd, ctypes.byref(pt))
    u.SetCursorPos(pt.x + x, pt.y + y)
    time.sleep(0.35)
    u.mouse_event(0x0002, 0, 0, 0, 0)
    time.sleep(0.08)
    u.mouse_event(0x0004, 0, 0, 0, 0)


hwnd = find()
if not hwnd:
    sys.exit("no window")
u.ShowWindow(hwnd, 9); u.SetForegroundWindow(hwnd); time.sleep(0.8)
click(1020, 22, hwnd)
time.sleep(1.0)
click(940, 311, hwnd)
time.sleep(4.0); shot("1check")
time.sleep(20.0); shot("2down")
time.sleep(25.0); shot("3done")
print("done")
