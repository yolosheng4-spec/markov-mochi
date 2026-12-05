"""
Markov-Symbiont — macOS Desktop Hardware & Window Symbiont (v3.1, Multi-Monitor Safe)
- Bypasses pywebview's single-screen move/moved coordinate mismatch on multi-monitor macOS setups
- Uses unified Quartz top-left global coordinates + AppHelper.callAfter -> NSWindow.setFrameTopLeftPoint_
- Enforces physical multi-display bounds clamping so the window can NEVER fly off-screen
"""
from __future__ import annotations

import asyncio
import json
import math
import os
import socket
import threading
import time
from pathlib import Path
from typing import Any

import psutil
import uvicorn
import webview
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

ROOT_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIR = ROOT_DIR / "frontend"
DATA_DIR = ROOT_DIR / "data"
FOSSILS_FILE = DATA_DIR / "fossils.json"

app = FastAPI(title="Markov-Symbiont Desktop v3.1")
MY_PID = os.getpid()


class FossilPayload(BaseModel):
    timestamp: str
    n: int
    m: int
    hue: str
    entropy_avg: float
    cpu_avg: float
    pixels: list[str]
    data_url: str


def _load_fossils() -> list[dict[str, Any]]:
    if not FOSSILS_FILE.exists():
        return []
    try:
        return json.loads(FOSSILS_FILE.read_text(encoding="utf-8"))
    except Exception:
        return []


def _save_fossil(item: dict[str, Any]) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    items = _load_fossils()
    items.insert(0, item)
    items = items[:36]
    FOSSILS_FILE.write_text(json.dumps(items, ensure_ascii=False, indent=2), encoding="utf-8")


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/fossils")
def get_fossils() -> dict[str, Any]:
    return {"fossils": _load_fossils()}


@app.post("/api/fossils")
def post_fossil(payload: FossilPayload) -> dict[str, str]:
    _save_fossil(payload.model_dump())
    return {"status": "saved"}


def _get_primary_screen_size() -> tuple[int, int]:
    try:
        import Quartz

        bounds = Quartz.CGDisplayBounds(Quartz.CGMainDisplayID())
        return int(bounds.size.width), int(bounds.size.height)
    except Exception:
        return 1440, 900


def _get_all_display_rects() -> list[tuple[float, float, float, float]]:
    """Return all active display rectangles [(x, y, w, h), ...] in Quartz top-left global coords."""
    try:
        import Quartz

        err, ids, count = Quartz.CGGetActiveDisplayList(16, None, None)
        if err == 0 and ids:
            rects = []
            for did in ids[:count]:
                b = Quartz.CGDisplayBounds(did)
                rects.append((float(b.origin.x), float(b.origin.y), float(b.size.width), float(b.size.height)))
            if rects:
                return rects
    except Exception:
        pass
    pw, ph = _get_primary_screen_size()
    return [(0.0, 0.0, float(pw), float(ph))]


def _clamp_to_visible_screens(
    qx: float,
    qy: float,
    w: float,
    h: float,
    screens: list[tuple[float, float, float, float]] | None = None,
) -> tuple[float, float]:
    """Clamp (qx, qy) so the window (w, h) stays strictly inside the nearest physical display."""
    rects = screens if screens is not None else _get_all_display_rects()
    cx = qx + w * 0.5
    cy = qy + h * 0.5

    best_rect = rects[0]
    best_dist = float("inf")
    for rx, ry, rw, rh in rects:
        px = max(rx, min(cx, rx + rw))
        py = max(ry, min(cy, ry + rh))
        d = (cx - px) ** 2 + (cy - py) ** 2
        if d < best_dist:
            best_dist = d
            best_rect = (rx, ry, rw, rh)

    rx, ry, rw, rh = best_rect
    pad_x = 12.0
    pad_top = 28.0
    pad_bot = 12.0
    clamped_x = max(rx + pad_x, min(qx, rx + rw - w - pad_x))
    clamped_y = max(ry + pad_top, min(qy, ry + rh - h - pad_bot))
    return clamped_x, clamped_y


def _quartz_to_cocoa_top_left(qx: float, qy: float, primary_h: float) -> tuple[float, float]:
    """Convert Quartz top-left global coords to Cocoa bottom-left NSPoint for setFrameTopLeftPoint_."""
    return float(qx), float(primary_h - qy)


def _get_global_mouse() -> tuple[float, float] | None:
    try:
        import Quartz

        ev = Quartz.CGEventCreate(None)
        if ev is not None:
            loc = Quartz.CGEventGetLocation(ev)
            return float(loc.x), float(loc.y)
    except Exception:
        pass
    return None


def _get_active_window_info() -> tuple[dict[str, float] | None, str | None]:
    try:
        import Quartz

        opts = (
            Quartz.kCGWindowListOptionOnScreenOnly
            | Quartz.kCGWindowListExcludeDesktopElements
        )
        win_list = Quartz.CGWindowListCopyWindowInfo(opts, Quartz.kCGNullWindowID)
        if not win_list:
            return None, None

        for w in win_list:
            layer = w.get("kCGWindowLayer", 0)
            pid = w.get("kCGWindowOwnerPID", 0)
            owner = str(w.get("kCGWindowOwnerName", ""))
            if layer != 0 or pid == MY_PID or owner in (
                "Dock",
                "Window Server",
                "Control Center",
                "Notification Center",
                "SystemUIServer",
            ):
                continue
            bounds = w.get("kCGWindowBounds")
            if not bounds:
                continue
            bw = float(bounds.get("Width", 0))
            bh = float(bounds.get("Height", 0))
            if bw < 160 or bh < 120:
                continue
            return (
                {
                    "x": float(bounds.get("X", 0)),
                    "y": float(bounds.get("Y", 0)),
                    "w": bw,
                    "h": bh,
                },
                owner,
            )
    except Exception:
        pass
    return None, None


def _compute_nearest_edge_target(
    wx: float,
    wy: float,
    ww: float,
    wh: float,
    active_rect: dict[str, float],
    screens: list[tuple[float, float, float, float]] | None = None,
) -> tuple[float, float]:
    """Project spirit center onto the 4 outer edges of active_rect and return the closest visible target."""
    rx = active_rect["x"]
    ry = active_rect["y"]
    rw = active_rect["w"]
    rh = active_rect["h"]
    cx = wx + ww * 0.5
    cy = wy + wh * 0.5

    x_lo = rx
    x_hi = max(rx, rx + rw - ww)
    y_lo = ry
    y_hi = max(ry, ry + rh - wh)
    proj_x = max(x_lo, min(cx - ww * 0.5, x_hi))
    proj_y = max(y_lo, min(cy - wh * 0.5, y_hi))

    raw_candidates = [
        (proj_x, ry - wh * 0.62),       # Top outer edge
        (proj_x, ry + rh - wh * 0.38),  # Bottom outer edge
        (rx - ww * 0.62, proj_y),       # Left outer edge
        (rx + rw - ww * 0.38, proj_y),  # Right outer edge
    ]

    best_pt = (wx, wy)
    best_d2 = float("inf")
    for cand_x, cand_y in raw_candidates:
        tx, ty = _clamp_to_visible_screens(cand_x, cand_y, ww, wh, screens)
        d2 = (tx - wx) ** 2 + (ty - wy) ** 2
        if d2 < best_d2:
            best_d2 = d2
            best_pt = (tx, ty)
    return best_pt


class DesktopBridge:
    """Multi-monitor safe JS-to-Python bridge using native NSWindow global coordinates."""

    def __init__(self) -> None:
        self.window: webview.Window | None = None
        self.compact_size = (280, 280)
        self.observatory_size = (960, 640)
        self.win_x = 140.0
        self.win_y = 140.0
        self.is_obs = False
        self.auto_follow_window = False  # Default off: stays steady until user enables in right-click menu
        self.is_dragging = False
        self.manual_drag_until = 0.0
        self._latest_active_rect: dict[str, float] | None = None
        self.phase = "elastic"
        self.is_sleeping = False
        self.squeeze_x = 1.0
        self.squeeze_y = 1.0
        self._wander_t = 0.0

    def _get_ns_window(self) -> Any:
        if not self.window:
            return None
        try:
            from webview.platforms.cocoa import BrowserView

            inst = BrowserView.instances.get(self.window.uid)
            return inst.window if inst else None
        except Exception:
            return None

    def sync_pos_from_native(self) -> None:
        """Asynchronously refresh cached win_x/win_y from NSWindow on the main thread (no feedback loop)."""
        ns_win = self._get_ns_window()
        if not ns_win:
            return
        _, primary_h = _get_primary_screen_size()
        try:
            from PyObjCTools import AppHelper

            def _read() -> None:
                try:
                    f = ns_win.frame()
                    self.win_x = float(f.origin.x)
                    self.win_y = float(primary_h - (f.origin.y + f.size.height))
                except Exception:
                    pass

            AppHelper.callAfter(_read)
        except Exception:
            pass

    def _safe_move(self, qx: float, qy: float) -> None:
        w, h = self.observatory_size if self.is_obs else self.compact_size
        cx, cy = _clamp_to_visible_screens(qx, qy, float(w), float(h))
        self.win_x = cx
        self.win_y = cy

        ns_win = self._get_ns_window()
        if not ns_win:
            return
        _, primary_h = _get_primary_screen_size()
        cocoa_x, cocoa_y = _quartz_to_cocoa_top_left(cx, cy, float(primary_h))
        try:
            import AppKit
            from PyObjCTools import AppHelper

            def _apply() -> None:
                try:
                    ns_win.setFrameTopLeftPoint_(AppKit.NSPoint(cocoa_x, cocoa_y))
                except Exception:
                    pass

            AppHelper.callAfter(_apply)
        except Exception:
            pass

    def set_dragging(self, dragging: bool) -> None:
        was_dragging = self.is_dragging
        self.is_dragging = bool(dragging)
        if was_dragging and not self.is_dragging:
            self.manual_drag_until = time.time() + 15.0
            self.sync_pos_from_native()

    def set_auto_follow(self, enabled: bool) -> bool:
        self.auto_follow_window = bool(enabled)
        if self.auto_follow_window:
            self.manual_drag_until = 0.0
        return self.auto_follow_window

    def set_engine_state(self, phase: str, is_sleeping: bool) -> None:
        self.phase = str(phase)
        self.is_sleeping = bool(is_sleeping)

    def reset_position(self) -> None:
        """Recall the spirit to the center of the primary display."""
        pw, ph = _get_primary_screen_size()
        w, h = self.observatory_size if self.is_obs else self.compact_size
        self._safe_move((pw - w) * 0.5, (ph - h) * 0.45)

    def nudge_window(self, dx: float, dy: float) -> None:
        if not self.window or self.is_obs or self.is_dragging:
            return
        dx_c = max(-16.0, min(float(dx), 16.0))
        dy_c = max(-16.0, min(float(dy), 16.0))
        self._safe_move(self.win_x + dx_c, self.win_y + dy_c)

    def set_observatory_mode(self, is_obs: bool) -> None:
        if not self.window:
            return
        self.is_obs = bool(is_obs)
        try:
            if self.is_obs:
                w, h = self.observatory_size
                self.window.resize(w, h)
                self._safe_move(self.win_x - 200.0, self.win_y - 80.0)
            else:
                w, h = self.compact_size
                self.window.resize(w, h)
        except Exception:
            pass

    def step_window_physics(
        self,
        active_rect: dict[str, float] | None,
        dt: float,
        now: float | None = None,
        screens: list[tuple[float, float, float, float]] | None = None,
    ) -> None:
        if not self.window or self.is_obs or self.is_dragging or self.is_sleeping:
            self.squeeze_x = 1.0
            self.squeeze_y = 1.0
            return

        cur_time = time.time() if now is None else now
        in_drag_cooldown = cur_time < self.manual_drag_until

        wx = self.win_x
        wy = self.win_y
        ww, wh = self.compact_size
        cx = wx + ww * 0.5
        cy = wy + wh * 0.5

        sx = 1.0
        sy = 1.0

        if self.phase == "dissolve" and not in_drag_cooldown:
            self._wander_t += dt
            if active_rect and self.auto_follow_window:
                span = max(80.0, active_rect["w"] - 140.0)
                u = 0.5 + 0.5 * math.sin(self._wander_t * 0.45)
                tx = active_rect["x"] + 40 + u * span - ww * 0.5
                ty = active_rect["y"] - 165
            else:
                pw, ph = _get_primary_screen_size()
                tx = pw * 0.5 + math.sin(self._wander_t * 0.35) * (pw * 0.25) - ww * 0.5
                ty = ph * 0.45 + math.cos(self._wander_t * 0.28) * (ph * 0.20) - wh * 0.5
            tx, ty = _clamp_to_visible_screens(tx, ty, float(ww), float(wh), screens)
            alpha = 1.0 - math.exp(-3.5 * dt)
            nx = wx + (tx - wx) * alpha
            ny = wy + (ty - wy) * alpha
            if math.hypot(nx - wx, ny - wy) > 0.4:
                self._safe_move(nx, ny)
        elif self.auto_follow_window and active_rect and self.phase != "crystal" and not in_drag_cooldown:
            tx, ty = _compute_nearest_edge_target(wx, wy, float(ww), float(wh), active_rect, screens)
            dist = math.hypot(tx - wx, ty - wy)
            if dist > 600.0:
                # Instant teleport across long distances / monitors
                self._safe_move(tx, ty)
            elif dist < 2.0:
                # Snap-stop to eliminate trailing creep
                if dist > 0.25:
                    self._safe_move(tx, ty)
            else:
                # Snappy exponential easing (~0.5-0.8s settle time at 45fps)
                alpha = 1.0 - math.exp(-8.5 * dt)
                self._safe_move(wx + (tx - wx) * alpha, wy + (ty - wy) * alpha)

        if active_rect and not self.auto_follow_window:
            rx0, ry0 = active_rect["x"], active_rect["y"]
            rx1, ry1 = rx0 + active_rect["w"], ry0 + active_rect["h"]
            if rx0 < cx < rx1 and ry0 < cy < ry1:
                d_left = cx - rx0
                d_right = rx1 - cx
                d_top = cy - ry0
                d_bot = ry1 - cy
                m = min(d_left, d_right, d_top, d_bot)
                if m in (d_left, d_right):
                    sx = 0.78
                    sy = 1.22
                else:
                    sx = 1.22
                    sy = 0.78

        self.squeeze_x = sx
        self.squeeze_y = sy


bridge = DesktopBridge()


@app.websocket("/ws")
async def desktop_symbiont_ws(websocket: WebSocket) -> None:
    await websocket.accept()
    psutil.cpu_percent(interval=None)
    prev_net = psutil.net_io_counters()
    prev_time = time.time()

    last_owner: str | None = None
    switch_times: list[float] = []

    async def _motion_loop() -> None:
        last_t = time.time()
        while True:
            await asyncio.sleep(0.022)  # ~45fps smooth window motion
            cur_t = time.time()
            mdt = min(0.05, max(0.005, cur_t - last_t))
            last_t = cur_t
            bridge.step_window_physics(bridge._latest_active_rect, mdt, now=cur_t)

    motion_task = asyncio.create_task(_motion_loop())

    try:
        while True:
            await asyncio.sleep(0.18)
            now = time.time()
            dt = max(0.05, now - prev_time)
            prev_time = now

            cpu = psutil.cpu_percent(interval=None)
            cur_net = psutil.net_io_counters()
            bytes_delta = (
                (cur_net.bytes_sent - prev_net.bytes_sent)
                + (cur_net.bytes_recv - prev_net.bytes_recv)
            )
            prev_net = cur_net
            net_burst = min(1.0, max(0.0, (bytes_delta / dt) / 250_000.0))

            mouse = _get_global_mouse()
            active_rect, owner = _get_active_window_info()
            bridge._latest_active_rect = active_rect
            if not bridge.auto_follow_window and bridge.phase != "dissolve":
                bridge.sync_pos_from_native()

            if owner and owner != last_owner:
                if last_owner is not None:
                    switch_times.append(now)
                last_owner = owner
            cutoff = now - 30.0
            while switch_times and switch_times[0] < cutoff:
                switch_times.pop(0)

            mouse_rel = None
            if mouse:
                wx = bridge.win_x + bridge.compact_size[0] * 0.5
                wy = bridge.win_y + bridge.compact_size[1] * 0.5
                mouse_rel = {
                    "x": round((mouse[0] - wx) / 70.0, 3),
                    "y": round((mouse[1] - wy) / 70.0, 3),
                }

            await websocket.send_json(
                {
                    "cpu": round(cpu, 1),
                    "net": round(net_burst, 3),
                    "mouse_rel": mouse_rel,
                    "app_switches_30s": len(switch_times),
                    "squeeze_x": bridge.squeeze_x,
                    "squeeze_y": bridge.squeeze_y,
                    "auto_follow": bridge.auto_follow_window,
                }
            )
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        motion_task.cancel()


app.mount("/", StaticFiles(directory=str(FRONTEND_DIR), html=True), name="frontend")


def _find_free_port(preferred: int = 8765) -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        if s.connect_ex(("127.0.0.1", preferred)) != 0:
            return preferred
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def main() -> None:
    port = _find_free_port(8765)

    server_thread = threading.Thread(
        target=uvicorn.run,
        args=(app,),
        kwargs={"host": "127.0.0.1", "port": port, "log_level": "warning"},
        daemon=True,
    )
    server_thread.start()

    win = webview.create_window(
        title="Markov-Symbiont",
        url=f"http://127.0.0.1:{port}/index.html?desktop=1",
        width=280,
        height=280,
        x=180,
        y=180,
        frameless=True,
        easy_drag=True,
        shadow=False,
        transparent=True,
        on_top=True,
        resizable=True,
        js_api=bridge,
    )
    bridge.window = win
    bridge.win_x = 180.0
    bridge.win_y = 180.0
    webview.start(debug=False)


if __name__ == "__main__":
    main()
