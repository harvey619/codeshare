# Browser-native Pygame shim for Pyodide (same canvas + event bridge pattern as turtle.py).
# Supports standard beginner/classroom Pygame loops unmodified:
#   display, Surface, Rect, draw, image.load, transform, font, event, key, mouse, time.Clock, mixer.Sound, sprite, math.Vector2.
import base64
import json
import math as _math
import os
import struct
import sys
import time as _time
import types

try:
    from pyodide.ffi import can_run_sync, run_sync
    from js import pgSend, pgTick, pgTakeEvents, pgLoadImage, pgPlaySound, pgMusic, pgNote
    _IN_BROWSER = True
except Exception:
    _IN_BROWSER = False
    def can_run_sync(): return False
    def run_sync(p): return p
    def pgSend(s): pass
    def pgTick(ms): pass
    def pgTakeEvents(): return "[]"
    def pgLoadImage(sid, b64, mime): pass
    def pgPlaySound(b64, mime, vol): pass
    def pgMusic(cmd, data): pass
    def pgNote(msg): pass

# ---- Constants ----
QUIT = 256
KEYDOWN = 768
KEYUP = 769
MOUSEMOTION = 1024
MOUSEBUTTONDOWN = 1025
MOUSEBUTTONUP = 1026
USEREVENT = 32866

SRCALPHA = 65536
RESIZABLE = 16
FULLSCREEN = -2147483648
DOUBLEBUF = 1073741824
HWSURFACE = 1

K_BACKSPACE = 8
K_TAB = 9
K_RETURN = 13
K_ESCAPE = 27
K_SPACE = 32
K_DELETE = 127
K_UP = 1073741906
K_DOWN = 1073741905
K_RIGHT = 1073741903
K_LEFT = 1073741904
K_LSHIFT = 1073742049
K_RSHIFT = 1073742053
K_LCTRL = 1073742048
K_RCTRL = 1073742052
K_LALT = 1073742050
K_RALT = 1073742054

for _ch in "abcdefghijklmnopqrstuvwxyz":
    globals()[f"K_{_ch}"] = ord(_ch)
for _d in "0123456789":
    globals()[f"K_{_d}"] = ord(_d)

K_MINUS = ord("-")
K_EQUALS = ord("=")
K_COMMA = ord(",")
K_PERIOD = ord(".")
K_SLASH = ord("/")
K_SEMICOLON = ord(";")

_KEY_MAP = {
    "ArrowUp": K_UP, "ArrowDown": K_DOWN, "ArrowLeft": K_LEFT, "ArrowRight": K_RIGHT,
    " ": K_SPACE, "Enter": K_RETURN, "Escape": K_ESCAPE, "Backspace": K_BACKSPACE,
    "Tab": K_TAB, "Delete": K_DELETE, "Shift": K_LSHIFT, "Control": K_LCTRL, "Alt": K_LALT,
}

# ---- Internal bridge state ----
_ops = []
_next_id = 1
_screen = None
_start_ms = _time.monotonic() * 1000.0
_keys_down = set()
_mouse_pos = (0, 0)
_mouse_buttons = [False, False, False]
_event_queue = []
_quit_requested = False
_jspi_warned = False


def _alloc_id():
    global _next_id
    sid = _next_id
    _next_id += 1
    return sid


def _emit(*op):
    _ops.append(list(op))


def _flush():
    if _ops:
        pgSend(json.dumps(_ops))
        _ops.clear()


def _color_css(c):
    if isinstance(c, Color):
        return f"rgba({c.r},{c.g},{c.b},{c.a / 255:.4f})"
    if isinstance(c, str):
        return c
    if isinstance(c, (tuple, list)):
        if len(c) == 3:
            return f"rgb({int(c[0])},{int(c[1])},{int(c[2])})"
        if len(c) >= 4:
            return f"rgba({int(c[0])},{int(c[1])},{int(c[2])},{int(c[3]) / 255:.4f})"
    if isinstance(c, int):
        return f"rgb({(c >> 16) & 255},{(c >> 8) & 255},{c & 255})"
    return "black"


def _key_code(name):
    if name in _KEY_MAP:
        return _KEY_MAP[name]
    if isinstance(name, str) and len(name) == 1:
        return ord(name.lower())
    return 0


def _drain_browser_events():
    global _mouse_pos, _quit_requested
    raw = pgTakeEvents()
    if not raw or raw == "[]":
        return
    for ev in json.loads(raw):
        t = ev.get("type")
        if t == "keydown":
            k = _key_code(ev.get("key", ""))
            _keys_down.add(k)
            u = ev.get("key", "") if len(ev.get("key", "")) == 1 else ""
            _event_queue.append(Event(KEYDOWN, key=k, unicode=u, mod=0))
        elif t == "keyup":
            k = _key_code(ev.get("key", ""))
            _keys_down.discard(k)
            _event_queue.append(Event(KEYUP, key=k, mod=0))
        elif t == "mousedown":
            pos = (int(ev.get("x", 0)), int(ev.get("y", 0)))
            btn = int(ev.get("btn", 1))
            _mouse_pos = pos
            if 1 <= btn <= 3:
                _mouse_buttons[btn - 1] = True
            _event_queue.append(Event(MOUSEBUTTONDOWN, pos=pos, button=btn))
        elif t == "mouseup":
            pos = (int(ev.get("x", 0)), int(ev.get("y", 0)))
            btn = int(ev.get("btn", 1))
            _mouse_pos = pos
            if 1 <= btn <= 3:
                _mouse_buttons[btn - 1] = False
            _event_queue.append(Event(MOUSEBUTTONUP, pos=pos, button=btn))
        elif t == "mousemove":
            pos = (int(ev.get("x", 0)), int(ev.get("y", 0)))
            rel = (pos[0] - _mouse_pos[0], pos[1] - _mouse_pos[1])
            _mouse_pos = pos
            _event_queue.append(Event(MOUSEMOTION, pos=pos, rel=rel, buttons=tuple(_mouse_buttons)))
        elif t == "quit":
            _quit_requested = True
            _event_queue.append(Event(QUIT))


def _yield_ms(ms):
    global _jspi_warned
    _flush()
    if can_run_sync():
        run_sync(pgTick(max(0, int(ms))))
        _drain_browser_events()
    else:
        if not _jspi_warned:
            _jspi_warned = True
            pgNote("Interactive Pygame game loops work best in Chrome or Edge. Showing initial frame.")
        _drain_browser_events()


# ---- Color ----
class Color:
    def __init__(self, r, g=None, b=None, a=255):
        if isinstance(r, str):
            h = r.lstrip("#")
            if len(h) == 6:
                self.r, self.g, self.b, self.a = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), 255
            else:
                self.r, self.g, self.b, self.a = 0, 0, 0, 255
        elif isinstance(r, (tuple, list)):
            self.r, self.g, self.b = int(r[0]), int(r[1]), int(r[2])
            self.a = int(r[3]) if len(r) > 3 else 255
        else:
            self.r, self.g, self.b, self.a = int(r), int(g or 0), int(b or 0), int(a)

    def __iter__(self):
        return iter((self.r, self.g, self.b, self.a))

    def __getitem__(self, i):
        return (self.r, self.g, self.b, self.a)[i]

    def __len__(self):
        return 4


# ---- Rect ----
class Rect:
    def __init__(self, *args):
        if len(args) == 1:
            a = args[0]
            if isinstance(a, Rect):
                x, y, w, h = a.x, a.y, a.w, a.h
            elif len(a) == 4:
                x, y, w, h = a
            else:
                (x, y), (w, h) = a
        elif len(args) == 2:
            (x, y), (w, h) = args
        elif len(args) == 4:
            x, y, w, h = args
        else:
            raise TypeError("Rect expects (x, y, w, h) or ((x, y), (w, h))")
        self.x = int(round(x))
        self.y = int(round(y))
        self.w = int(round(w))
        self.h = int(round(h))

    @property
    def width(self): return self.w
    @width.setter
    def width(self, v): self.w = int(round(v))

    @property
    def height(self): return self.h
    @height.setter
    def height(self, v): self.h = int(round(v))

    @property
    def size(self): return (self.w, self.h)
    @size.setter
    def size(self, v): self.w, self.h = int(round(v[0])), int(round(v[1]))

    @property
    def left(self): return self.x
    @left.setter
    def left(self, v): self.x = int(round(v))

    @property
    def right(self): return self.x + self.w
    @right.setter
    def right(self, v): self.x = int(round(v)) - self.w

    @property
    def top(self): return self.y
    @top.setter
    def top(self, v): self.y = int(round(v))

    @property
    def bottom(self): return self.y + self.h
    @bottom.setter
    def bottom(self, v): self.y = int(round(v)) - self.h

    @property
    def centerx(self): return self.x + self.w // 2
    @centerx.setter
    def centerx(self, v): self.x = int(round(v)) - self.w // 2

    @property
    def centery(self): return self.y + self.h // 2
    @centery.setter
    def centery(self, v): self.y = int(round(v)) - self.h // 2

    @property
    def center(self): return (self.centerx, self.centery)
    @center.setter
    def center(self, v): self.centerx, self.centery = v[0], v[1]

    @property
    def topleft(self): return (self.x, self.y)
    @topleft.setter
    def topleft(self, v): self.x, self.y = int(round(v[0])), int(round(v[1]))

    @property
    def topright(self): return (self.right, self.y)
    @topright.setter
    def topright(self, v): self.right, self.y = v[0], int(round(v[1]))

    @property
    def bottomleft(self): return (self.x, self.bottom)
    @bottomleft.setter
    def bottomleft(self, v): self.x, self.bottom = int(round(v[0])), v[1]

    @property
    def bottomright(self): return (self.right, self.bottom)
    @bottomright.setter
    def bottomright(self, v): self.right, self.bottom = v[0], v[1]

    @property
    def midtop(self): return (self.centerx, self.y)
    @midtop.setter
    def midtop(self, v): self.centerx, self.y = v[0], int(round(v[1]))

    @property
    def midbottom(self): return (self.centerx, self.bottom)
    @midbottom.setter
    def midbottom(self, v): self.centerx, self.bottom = v[0], v[1]

    @property
    def midleft(self): return (self.x, self.centery)
    @midleft.setter
    def midleft(self, v): self.x, self.centery = int(round(v[0])), v[1]

    @property
    def midright(self): return (self.right, self.centery)
    @midright.setter
    def midright(self, v): self.right, self.centery = v[0], v[1]

    def copy(self): return Rect(self.x, self.y, self.w, self.h)
    def move(self, dx, dy): return Rect(self.x + dx, self.y + dy, self.w, self.h)
    def move_ip(self, dx, dy): self.x += int(round(dx)); self.y += int(round(dy))
    def inflate(self, dw, dh): return Rect(self.x - dw // 2, self.y - dh // 2, self.w + dw, self.h + dh)
    def inflate_ip(self, dw, dh): self.x -= int(dw) // 2; self.y -= int(dh) // 2; self.w += int(dw); self.h += int(dh)

    def clamp(self, other):
        o = Rect(other)
        r = self.copy()
        r.clamp_ip(o)
        return r

    def clamp_ip(self, other):
        o = Rect(other)
        if self.w >= o.w: self.centerx = o.centerx
        elif self.left < o.left: self.left = o.left
        elif self.right > o.right: self.right = o.right
        if self.h >= o.h: self.centery = o.centery
        elif self.top < o.top: self.top = o.top
        elif self.bottom > o.bottom: self.bottom = o.bottom

    def colliderect(self, other):
        o = other if isinstance(other, Rect) else Rect(other)
        return self.x < o.x + o.w and self.x + self.w > o.x and self.y < o.y + o.h and self.y + self.h > o.y

    def collidepoint(self, *args):
        x, y = args[0] if len(args) == 1 else args
        return self.x <= x < self.x + self.w and self.y <= y < self.y + self.h

    def collidelist(self, rects):
        for i, r in enumerate(rects):
            if self.colliderect(r):
                return i
        return -1

    def collidelistall(self, rects):
        return [i for i, r in enumerate(rects) if self.colliderect(r)]

    def union(self, other):
        o = other if isinstance(other, Rect) else Rect(other)
        x = min(self.x, o.x); y = min(self.y, o.y)
        return Rect(x, y, max(self.right, o.right) - x, max(self.bottom, o.bottom) - y)

    def __iter__(self): return iter((self.x, self.y, self.w, self.h))
    def __getitem__(self, i): return (self.x, self.y, self.w, self.h)[i]
    def __len__(self): return 4
    def __eq__(self, o): return isinstance(o, Rect) and (self.x, self.y, self.w, self.h) == (o.x, o.y, o.w, o.h)
    def __repr__(self): return f"<rect({self.x}, {self.y}, {self.w}, {self.h})>"


# ---- Surface ----
class Surface:
    def __init__(self, size, flags=0, _id=None):
        self._w = max(1, int(round(size[0])))
        self._h = max(1, int(round(size[1])))
        self._alpha = 1.0
        if _id is None:
            self._id = _alloc_id()
            _emit("new", self._id, self._w, self._h)
        else:
            self._id = _id

    def get_width(self): return self._w
    def get_height(self): return self._h
    def get_size(self): return (self._w, self._h)

    def get_rect(self, **kwargs):
        r = Rect(0, 0, self._w, self._h)
        for k, v in kwargs.items():
            setattr(r, k, v)
        return r

    def fill(self, color, rect=None):
        if rect is None:
            _emit("fill", self._id, _color_css(color))
            return Rect(0, 0, self._w, self._h)
        r = rect if isinstance(rect, Rect) else Rect(rect)
        _emit("rect", self._id, _color_css(color), r.x, r.y, r.w, r.h, 0, 0)
        return r

    def blit(self, source, dest, area=None):
        if isinstance(dest, Rect):
            x, y = dest.x, dest.y
        else:
            x, y = dest[0], dest[1]
        if area is not None:
            a = area if isinstance(area, Rect) else Rect(area)
            _emit("blit", self._id, source._id, float(x), float(y), source._alpha, a.x, a.y, a.w, a.h)
            return Rect(x, y, a.w, a.h)
        _emit("blit", self._id, source._id, float(x), float(y), source._alpha)
        return Rect(x, y, source._w, source._h)

    def set_alpha(self, value):
        self._alpha = 1.0 if value is None else max(0.0, min(1.0, float(value) / 255.0))

    def get_alpha(self): return int(round(self._alpha * 255))
    def set_colorkey(self, color): pass
    def convert(self): return self
    def convert_alpha(self): return self

    def copy(self):
        out = Surface((self._w, self._h))
        out._alpha = self._alpha
        _emit("blit", out._id, self._id, 0, 0, 1.0)
        return out


# ---- Event ----
class Event:
    def __init__(self, etype, **attrs):
        self.type = etype
        self.__dict__.update(attrs)

    def __repr__(self):
        return f"<Event({self.type}, {self.__dict__})>"


# ---- Submodules ----
display = types.ModuleType("pygame.display")

def _set_mode(size=(640, 480), flags=0):
    global _screen
    w, h = max(1, int(size[0])), max(1, int(size[1]))
    _screen = Surface((w, h), _id=0)
    _emit("init", w, h)
    _flush()
    return _screen

def _set_caption(title, icontitle=""):
    _emit("title", str(title))

def _flip():
    _emit("flip")
    _flush()

def _update(rects=None):
    _flip()

display.set_mode = _set_mode
display.set_caption = _set_caption
display.get_surface = lambda: _screen
display.flip = _flip
display.update = _update
display.init = lambda: None
display.quit = lambda: None


draw = types.ModuleType("pygame.draw")

def _draw_rect(surf, color, rect, width=0, border_radius=0):
    r = rect if isinstance(rect, Rect) else Rect(rect)
    _emit("rect", surf._id, _color_css(color), r.x, r.y, r.w, r.h, int(width), int(border_radius))
    return r

def _draw_circle(surf, color, center, radius, width=0):
    cx, cy = float(center[0]), float(center[1])
    rad = float(radius)
    _emit("circle", surf._id, _color_css(color), cx, cy, rad, int(width))
    return Rect(cx - rad, cy - rad, rad * 2, rad * 2)

def _draw_ellipse(surf, color, rect, width=0):
    r = rect if isinstance(rect, Rect) else Rect(rect)
    _emit("ellipse", surf._id, _color_css(color), r.x, r.y, r.w, r.h, int(width))
    return r

def _draw_line(surf, color, start_pos, end_pos, width=1):
    x1, y1 = float(start_pos[0]), float(start_pos[1])
    x2, y2 = float(end_pos[0]), float(end_pos[1])
    _emit("line", surf._id, _color_css(color), x1, y1, x2, y2, int(width))
    return Rect(min(x1, x2), min(y1, y2), abs(x2 - x1), abs(y2 - y1))

def _draw_lines(surf, color, closed, points, width=1):
    pts = [[float(p[0]), float(p[1])] for p in points]
    _emit("lines", surf._id, _color_css(color), bool(closed), pts, int(width))
    return Rect(0, 0, surf._w, surf._h)

def _draw_polygon(surf, color, points, width=0):
    pts = [[float(p[0]), float(p[1])] for p in points]
    _emit("poly", surf._id, _color_css(color), pts, int(width))
    return Rect(0, 0, surf._w, surf._h)

draw.rect = _draw_rect
draw.circle = _draw_circle
draw.ellipse = _draw_ellipse
draw.line = _draw_line
draw.aaline = _draw_line
draw.lines = _draw_lines
draw.polygon = _draw_polygon


# ---- image ----
image = types.ModuleType("pygame.image")

def _sniff_image_dims(data):
    # PNG
    if len(data) >= 24 and data[:8] == b"\x89PNG\r\n\x1a\n":
        w, h = struct.unpack(">II", data[16:24])
        return w, h, "image/png"
    # GIF
    if len(data) >= 10 and data[:6] in (b"GIF87a", b"GIF89a"):
        w, h = struct.unpack("<HH", data[6:10])
        return w, h, "image/gif"
    # WebP
    if len(data) >= 30 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        chunk = data[12:16]
        if chunk == b"VP8X" and len(data) >= 30:
            w = 1 + int.from_bytes(data[24:27], "little")
            h = 1 + int.from_bytes(data[27:30], "little")
            return w, h, "image/webp"
        if chunk == b"VP8L" and len(data) >= 25:
            bits = struct.unpack("<I", data[21:25])[0]
            return (bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1, "image/webp"
        if chunk == b"VP8 " and len(data) >= 30:
            w, h = struct.unpack("<HH", data[26:30])
            return w & 0x3FFF, h & 0x3FFF, "image/webp"
    # JPEG
    if len(data) >= 4 and data[:2] == b"\xff\xd8":
        i = 2
        while i + 9 < len(data):
            if data[i] != 0xFF:
                i += 1
                continue
            marker = data[i + 1]
            if marker in (0xC0, 0xC1, 0xC2):
                h, w = struct.unpack(">HH", data[i + 5:i + 9])
                return w, h, "image/jpeg"
            if i + 4 >= len(data):
                break
            length = struct.unpack(">H", data[i + 2:i + 4])[0]
            i += 2 + max(2, length)
    return 64, 64, "image/png"

def _resolve_asset(path):
    p = str(path)
    if os.path.exists(p):
        return p
    base = os.path.basename(p)
    if base and os.path.exists(base):
        return base
    return p

def _image_load(path):
    with open(_resolve_asset(path), "rb") as f:
        data = f.read()
    w, h, mime = _sniff_image_dims(data)
    sid = _alloc_id()
    surf = Surface((w, h), _id=sid)
    _flush()
    pgLoadImage(sid, base64.b64encode(data).decode("ascii"), mime)
    return surf

image.load = _image_load


# ---- transform ----
transform = types.ModuleType("pygame.transform")

def _scale(surf, size):
    w, h = max(1, int(round(size[0]))), max(1, int(round(size[1])))
    out = Surface((w, h))
    _emit("scale", out._id, surf._id, w, h)
    return out

def _rotate(surf, angle):
    rad = _math.radians(angle)
    c, s = abs(_math.cos(rad)), abs(_math.sin(rad))
    nw = max(1, int(round(surf._w * c + surf._h * s)))
    nh = max(1, int(round(surf._w * s + surf._h * c)))
    out = Surface((nw, nh))
    _emit("rotate", out._id, surf._id, float(angle))
    return out

def _flip_surf(surf, xbool, ybool):
    out = Surface((surf._w, surf._h))
    _emit("flipSurf", out._id, surf._id, bool(xbool), bool(ybool))
    return out

transform.scale = _scale
transform.smoothscale = _scale
transform.rotate = _rotate
transform.flip = _flip_surf


# ---- font ----
font = types.ModuleType("pygame.font")

class _Font:
    def __init__(self, name=None, size=24, bold=False, italic=False):
        self._size = max(8, int(size or 24))
        self._bold = bool(bold)
        self._italic = bool(italic)
        fam = name if name and not str(name).endswith((".ttf", ".otf")) else "system-ui, sans-serif"
        self._css = f"{'italic ' if self._italic else ''}{'bold ' if self._bold else ''}{self._size}px {fam}"

    def size(self, text):
        s = str(text)
        return (max(1, int(round(len(s) * self._size * 0.58))), int(round(self._size * 1.25)))

    def render(self, text, antialias, color, background=None):
        s = str(text)
        w, h = self.size(s)
        surf = Surface((w, h))
        _emit("text", surf._id, s, self._css, _color_css(color), _color_css(background) if background is not None else None)
        return surf

font.init = lambda: None
font.quit = lambda: None
font.Font = lambda name=None, size=24: _Font(name, size)
font.SysFont = lambda name, size, bold=False, italic=False: _Font(name, size, bold, italic)


# ---- event ----
event = types.ModuleType("pygame.event")

def _event_get(eventtype=None):
    _drain_browser_events()
    if eventtype is None:
        out = list(_event_queue)
        _event_queue.clear()
        return out
    wanted = {eventtype} if isinstance(eventtype, int) else set(eventtype)
    out = [e for e in _event_queue if e.type in wanted]
    _event_queue[:] = [e for e in _event_queue if e.type not in wanted]
    return out

def _event_poll():
    _drain_browser_events()
    return _event_queue.pop(0) if _event_queue else Event(0)

def _event_pump():
    _drain_browser_events()

def _event_post(ev):
    _event_queue.append(ev)

event.get = _event_get
event.poll = _event_poll
event.pump = _event_pump
event.post = _event_post
event.clear = lambda: _event_queue.clear()


# ---- key ----
key = types.ModuleType("pygame.key")

class _KeyState:
    def __getitem__(self, code):
        return code in _keys_down

key.get_pressed = lambda: _KeyState()
key.name = lambda k: chr(k) if 32 <= k <= 126 else str(k)


# ---- mouse ----
mouse = types.ModuleType("pygame.mouse")
mouse.get_pos = lambda: _mouse_pos
mouse.get_pressed = lambda num_buttons=3: tuple(_mouse_buttons[:num_buttons])
mouse.set_visible = lambda v: True


# ---- time ----
time = types.ModuleType("pygame.time")

def _get_ticks():
    return int(_time.monotonic() * 1000.0 - _start_ms)

def _delay(ms):
    _yield_ms(ms)
    return int(ms)

class Clock:
    def __init__(self):
        self._last = _time.monotonic() * 1000.0
        self._dt = 16.0

    def tick(self, framerate=0):
        now = _time.monotonic() * 1000.0
        elapsed = now - self._last
        if framerate and framerate > 0:
            target = 1000.0 / float(framerate)
            wait = max(1.0, target - elapsed)
            _yield_ms(wait)
        else:
            _yield_ms(0)
        after = _time.monotonic() * 1000.0
        self._dt = max(1.0, after - self._last)
        self._last = after
        return int(round(self._dt))

    def get_fps(self):
        return 1000.0 / self._dt if self._dt > 0 else 0.0

    def get_time(self):
        return int(round(self._dt))

time.Clock = Clock
time.get_ticks = _get_ticks
time.delay = _delay
time.wait = _delay


# ---- mixer ----
mixer = types.ModuleType("pygame.mixer")

def _audio_mime(path):
    ext = os.path.splitext(str(path))[1].lower()
    return {".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".wav": "audio/wav", ".m4a": "audio/mp4"}.get(ext, "audio/mpeg")

class _Sound:
    def __init__(self, path):
        self._vol = 1.0
        resolved = _resolve_asset(path)
        self._mime = _audio_mime(resolved)
        with open(resolved, "rb") as f:
            self._b64 = base64.b64encode(f.read()).decode("ascii")

    def set_volume(self, v):
        self._vol = max(0.0, min(1.0, float(v)))

    def get_volume(self):
        return self._vol

    def play(self, loops=0):
        pgPlaySound(self._b64, self._mime, self._vol)

    def stop(self):
        pass

class _Music:
    def __init__(self):
        self._loaded = False
        self._playing = False
        self._vol = 1.0

    def load(self, path):
        resolved = _resolve_asset(path)
        mime = _audio_mime(resolved)
        with open(resolved, "rb") as f:
            b64 = base64.b64encode(f.read()).decode("ascii")
        self._loaded = True
        self._playing = False
        pgMusic("load", json.dumps({"b64": b64, "mime": mime, "vol": self._vol}))

    def play(self, loops=0, start=0.0):
        if not self._loaded:
            return
        self._playing = True
        pgMusic("play", json.dumps({"loop": loops == -1 or loops > 0, "vol": self._vol}))

    def stop(self):
        self._playing = False
        pgMusic("stop", "{}")

    def pause(self):
        self._playing = False
        pgMusic("pause", "{}")

    def unpause(self):
        if self._loaded:
            self._playing = True
            pgMusic("unpause", "{}")

    def set_volume(self, v):
        self._vol = max(0.0, min(1.0, float(v)))
        pgMusic("vol", json.dumps({"vol": self._vol}))

    def get_volume(self):
        return self._vol

    def get_busy(self):
        return self._playing

mixer.init = lambda *a, **kw: None
mixer.quit = lambda: pgMusic("stop", "{}")
mixer.Sound = _Sound
mixer.music = _Music()


# ---- sprite ----
sprite = types.ModuleType("pygame.sprite")

class Sprite:
    def __init__(self, *groups):
        self.__groups = set()
        self.add(*groups)

    def add(self, *groups):
        for g in groups:
            if isinstance(g, Group):
                g.add(self)

    def kill(self):
        for g in list(self.__groups):
            g.remove(self)

    def alive(self):
        return len(self.__groups) > 0

    def update(self, *args, **kwargs):
        pass

class Group:
    def __init__(self, *sprites):
        self._sprites = []
        self.add(*sprites)

    def sprites(self): return list(self._sprites)
    def add(self, *sprites):
        for s in sprites:
            if isinstance(s, (list, tuple, Group)):
                for sub in s:
                    self.add(sub)
            elif s not in self._sprites:
                self._sprites.append(s)
                if hasattr(s, "_Sprite__groups"):
                    s._Sprite__groups.add(self)

    def remove(self, *sprites):
        for s in sprites:
            if s in self._sprites:
                self._sprites.remove(s)
                if hasattr(s, "_Sprite__groups"):
                    s._Sprite__groups.discard(self)

    def empty(self):
        for s in list(self._sprites):
            self.remove(s)

    def update(self, *args, **kwargs):
        for s in list(self._sprites):
            s.update(*args, **kwargs)

    def draw(self, surface):
        for s in self._sprites:
            surface.blit(s.image, s.rect)

    def __iter__(self): return iter(list(self._sprites))
    def __len__(self): return len(self._sprites)
    def __bool__(self): return len(self._sprites) > 0

def spritecollide(spr, group, dokill):
    hits = [s for s in group if spr.rect.colliderect(s.rect)]
    if dokill:
        for s in hits:
            s.kill()
    return hits

def groupcollide(ga, gb, dokilla, dokillb):
    out = {}
    for a in list(ga):
        hits = spritecollide(a, gb, dokillb)
        if hits:
            out[a] = hits
            if dokilla:
                a.kill()
    return out

sprite.Sprite = Sprite
sprite.Group = Group
sprite.RenderPlain = Group
sprite.spritecollide = spritecollide
sprite.groupcollide = groupcollide


# ---- math.Vector2 ----
math = types.ModuleType("pygame.math")

class Vector2:
    def __init__(self, x=0.0, y=0.0):
        if isinstance(x, Vector2):
            self.x, self.y = float(x.x), float(x.y)
        elif isinstance(x, (tuple, list)):
            self.x, self.y = float(x[0]), float(x[1])
        else:
            self.x, self.y = float(x), float(y)

    def length(self): return _math.hypot(self.x, self.y)
    def normalize(self):
        l = self.length()
        return Vector2(self.x / l, self.y / l) if l else Vector2(0, 0)
    def distance_to(self, o):
        v = Vector2(o)
        return _math.hypot(self.x - v.x, self.y - v.y)
    def __add__(self, o): v = Vector2(o); return Vector2(self.x + v.x, self.y + v.y)
    def __sub__(self, o): v = Vector2(o); return Vector2(self.x - v.x, self.y - v.y)
    def __mul__(self, s): return Vector2(self.x * s, self.y * s)
    def __rmul__(self, s): return Vector2(self.x * s, self.y * s)
    def __truediv__(self, s): return Vector2(self.x / s, self.y / s)
    def __iter__(self): return iter((self.x, self.y))
    def __getitem__(self, i): return (self.x, self.y)[i]
    def __repr__(self): return f"Vector2({self.x}, {self.y})"

math.Vector2 = Vector2

locals = types.ModuleType("pygame.locals")
for _k, _v in list(globals().items()):
    if _k.startswith("K_") or _k in ("QUIT", "KEYDOWN", "KEYUP", "MOUSEMOTION", "MOUSEBUTTONDOWN", "MOUSEBUTTONUP", "SRCALPHA"):
        setattr(locals, _k, _v)

sys.modules["pygame.display"] = display
sys.modules["pygame.draw"] = draw
sys.modules["pygame.image"] = image
sys.modules["pygame.transform"] = transform
sys.modules["pygame.font"] = font
sys.modules["pygame.event"] = event
sys.modules["pygame.key"] = key
sys.modules["pygame.mouse"] = mouse
sys.modules["pygame.time"] = time
sys.modules["pygame.mixer"] = mixer
sys.modules["pygame.sprite"] = sprite
sys.modules["pygame.math"] = math
sys.modules["pygame.locals"] = locals


def init():
    global _start_ms, _quit_requested
    _start_ms = _time.monotonic() * 1000.0
    _quit_requested = False
    _keys_down.clear()
    _event_queue.clear()
    return (6, 0)


def quit():
    _flush()
