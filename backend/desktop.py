"""
Markov-Mochi v4.1 — Stationary Dual-Screen Fish Tank & System Audio Reactor
- Zero automatic window movement: tank stays strictly where the user places it
- Unrestricted dual-monitor dragging (move_by) + one-click move_to_next_screen()
- 3-tier non-blocking AudioReactor (pysysaudio Core Audio Process Tap -> sounddevice mic -> silent 0.0)
  with 3-band numpy FFT: audio_low (40-250Hz), audio_mid (250-2000Hz), audio_high (2000-8000Hz)
- psutil hardware telemetry with macOS background noise filtering
"""
from __future__ import annotations

import asyncio
import json
import math
import os
import socket
import subprocess
import threading
import time
from pathlib import Path
from typing import Any

import numpy as np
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

app = FastAPI(title="Markov-Mochi v4.1 Digital Fish Tank")

# Hardware noise filter thresholds
NET_NOISE_FLOOR_KB = 18.0
NET_COOLDOWN_SEC = 0.45
DISK_NOISE_FLOOR_KB = 80.0
DISK_COOLDOWN_SEC = 1.20
CPU_STORM_HIGH = 40.0
CPU_STORM_LOW = 25.0
CPU_STORM_COOLDOWN_SEC = 4.0


class TelemetryFilter:
    """Stateful noise gate, cooldown throttle, and hysteresis filter for macOS psutil telemetry."""

    def __init__(self) -> None:
        self.cpu_smooth = 15.0
        self.cpu_storm = False
        self._cpu_low_since: float | None = None
        self._last_net_spawn = 0.0
        self._last_disk_spawn = 0.0

    def process(
        self,
        raw_cpu: float,
        raw_net_kb: float,
        raw_disk_write_kb: float,
        now: float,
    ) -> dict[str, Any]:
        self.cpu_smooth = self.cpu_smooth * 0.65 + raw_cpu * 0.35
        if self.cpu_smooth >= CPU_STORM_HIGH:
            self.cpu_storm = True
            self._cpu_low_since = None
        elif self.cpu_smooth <= CPU_STORM_LOW:
            if self._cpu_low_since is None:
                self._cpu_low_since = now
            elif now - self._cpu_low_since >= CPU_STORM_COOLDOWN_SEC:
                self.cpu_storm = False
        else:
            self._cpu_low_since = None

        net_kb = raw_net_kb if raw_net_kb >= NET_NOISE_FLOOR_KB else 0.0
        spawn_plankton = False
        if net_kb > 0.0 and (now - self._last_net_spawn) >= NET_COOLDOWN_SEC:
            spawn_plankton = True
            self._last_net_spawn = now

        disk_write_kb = raw_disk_write_kb if raw_disk_write_kb >= DISK_NOISE_FLOOR_KB else 0.0
        spawn_crumb = False
        if disk_write_kb > 0.0 and (now - self._last_disk_spawn) >= DISK_COOLDOWN_SEC:
            spawn_crumb = True
            self._last_disk_spawn = now

        return {
            "cpu": round(self.cpu_smooth, 1),
            "cpu_storm": self.cpu_storm,
            "net_kb": round(net_kb, 1),
            "disk_write_kb": round(disk_write_kb, 1),
            "spawn_plankton": spawn_plankton,
            "spawn_crumb": spawn_crumb,
        }


class AudioReactor:
    """
    Non-blocking 3-band FFT audio analyzer:
      Tier 1: pysysaudio (macOS Core Audio Process Tap — works with headphones!)
      Tier 2: sounddevice microphone fallback
      Tier 3: silent 0.0 fallback (never blocks or raises)
    """

    def __init__(self) -> None:
        self.low = 0.0
        self.mid = 0.0
        self.high = 0.0
        self.source = "none"
        self._lock = threading.Lock()
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None
        self._sd_stream: Any = None
        self._peak_low = 0.08
        self._peak_mid = 0.06
        self._peak_high = 0.03

    def analyze_fft(self, samples: np.ndarray, sample_rate: int) -> tuple[float, float, float]:
        """Compute normalized (low, mid, high) band energies from a 1D float PCM chunk."""
        arr = np.asarray(samples, dtype=np.float32).reshape(-1)
        if arr.size < 64:
            return 0.0, 0.0, 0.0

        arr = arr - float(np.mean(arr))
        window = np.hanning(arr.size).astype(np.float32)
        spec = np.abs(np.fft.rfft(arr * window)) / max(1, arr.size)
        freqs = np.fft.rfftfreq(arr.size, d=1.0 / max(8000, sample_rate))

        low_mask = (freqs >= 40.0) & (freqs < 250.0)
        mid_mask = (freqs >= 250.0) & (freqs < 2000.0)
        high_mask = (freqs >= 2000.0) & (freqs <= 8000.0)

        raw_low = float(np.sqrt(np.mean(spec[low_mask] ** 2))) if np.any(low_mask) else 0.0
        raw_mid = float(np.sqrt(np.mean(spec[mid_mask] ** 2))) if np.any(mid_mask) else 0.0
        raw_high = float(np.sqrt(np.mean(spec[high_mask] ** 2))) if np.any(high_mask) else 0.0

        # Adaptive peak tracking with gentle floor so silence stays 0.0
        self._peak_low = max(0.015, self._peak_low * 0.992, raw_low)
        self._peak_mid = max(0.010, self._peak_mid * 0.992, raw_mid)
        self._peak_high = max(0.005, self._peak_high * 0.992, raw_high)

        n_low = min(1.0, max(0.0, (raw_low - 0.001) / self._peak_low))
        n_mid = min(1.0, max(0.0, (raw_mid - 0.0008) / self._peak_mid))
        n_high = min(1.0, max(0.0, (raw_high - 0.0004) / self._peak_high))
        return n_low, n_mid, n_high

    def _update_envelope(self, raw_l: float, raw_m: float, raw_h: float) -> None:
        with self._lock:
            self.low = raw_l if raw_l > self.low else self.low * 0.78 + raw_l * 0.22
            self.mid = raw_m if raw_m > self.mid else self.mid * 0.78 + raw_m * 0.22
            self.high = raw_h if raw_h > self.high else self.high * 0.75 + raw_h * 0.25

    def get_bands(self) -> dict[str, Any]:
        with self._lock:
            return {
                "audio_low": round(self.low, 3),
                "audio_mid": round(self.mid, 3),
                "audio_high": round(self.high, 3),
                "audio_source": self.source,
            }

    def start(self) -> None:
        if self._thread is not None or self._sd_stream is not None:
            return
        self._stop_event.clear()

        # Tier 1: Try macOS Core Audio Process Tap via pysysaudio
        if self._try_start_pysysaudio():
            return
        # Tier 2: Fallback to sounddevice microphone
        if self._try_start_sounddevice():
            return
        # Tier 3: Silent 0.0
        self.source = "none"

    def _try_start_pysysaudio(self) -> bool:
        try:
            from pysysaudio import SystemAudioRecorder

            rec = SystemAudioRecorder(sample_rate=48000, channels=1, format="numpy", dtype="float32")
            rec.start_recording()
            self.source = "system"

            def _worker() -> None:
                try:
                    for chunk in rec.stream():
                        if self._stop_event.is_set():
                            break
                        if chunk is None or len(chunk) == 0:
                            continue
                        mono = chunk[:, 0] if getattr(chunk, "ndim", 1) > 1 else chunk
                        l, m, h = self.analyze_fft(mono, 48000)
                        self._update_envelope(l, m, h)
                except Exception:
                    pass
                finally:
                    try:
                        rec.stop_recording()
                    except Exception:
                        pass

            self._thread = threading.Thread(target=_worker, daemon=True)
            self._thread.start()
            return True
        except Exception:
            return False

    def _try_start_sounddevice(self) -> bool:
        try:
            import sounddevice as sd

            def _cb(indata, frames, _time_info, _status) -> None:
                if frames <= 0:
                    return
                l, m, h = self.analyze_fft(indata[:, 0], 16000)
                self._update_envelope(l, m, h)

            stream = sd.InputStream(samplerate=16000, blocksize=512, channels=1, callback=_cb)
            stream.start()
            self._sd_stream = stream
            self.source = "mic"
            return True
        except Exception:
            return False

    def stop(self) -> None:
        self._stop_event.set()
        if self._sd_stream is not None:
            try:
                self._sd_stream.stop()
                self._sd_stream.close()
            except Exception:
                pass
            self._sd_stream = None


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


def _get_macos_theme() -> str:
    try:
        res = subprocess.run(
            ["defaults", "read", "-g", "AppleInterfaceStyle"],
            capture_output=True,
            text=True,
            timeout=0.3,
        )
        if res.returncode == 0 and "Dark" in res.stdout:
            return "dark"
    except Exception:
        pass
    return "light"


def _get_primary_screen_size() -> tuple[int, int]:
    try:
        import Quartz

        bounds = Quartz.CGDisplayBounds(Quartz.CGMainDisplayID())
        return int(bounds.size.width), int(bounds.size.height)
    except Exception:
        return 1440, 900


def _get_all_display_rects() -> list[tuple[float, float, float, float]]:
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


def _quartz_to_cocoa_top_left(qx: float, qy: float, primary_h: float) -> tuple[float, float]:
    return float(qx), float(primary_h - qy)


class DesktopBridge:
    """Stationary, unrestricted multi-monitor bridge for 420x260 glass fish tank."""

    def __init__(self) -> None:
        self.window: webview.Window | None = None
        self.compact_size = (420, 260)
        self.observatory_size = (960, 640)
        self.win_x = 160.0
        self.win_y = 160.0
        self._saved_tank_pos: tuple[float, float] | None = None
        self.is_obs = False

    def _get_ns_window(self) -> Any:
        if not self.window:
            return None
        try:
            from webview.platforms.cocoa import BrowserView

            inst = BrowserView.instances.get(self.window.uid)
            return inst.window if inst else None
        except Exception:
            return None

    def _move_global(self, qx: float, qy: float) -> None:
        """Move directly in unified Quartz global coords across all displays (no single-screen clamp)."""
        if not (math.isfinite(qx) and math.isfinite(qy)):
            return
        self.win_x = max(-8000.0, min(float(qx), 8000.0))
        self.win_y = max(-8000.0, min(float(qy), 8000.0))

        ns_win = self._get_ns_window()
        if not ns_win:
            return
        _, primary_h = _get_primary_screen_size()
        cocoa_x, cocoa_y = _quartz_to_cocoa_top_left(self.win_x, self.win_y, float(primary_h))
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

    def set_dragging(self, _dragging: bool) -> None:
        # Kept as no-op for clean JS compatibility
        pass

    def move_by(self, dx: float, dy: float) -> None:
        """Unrestricted drag across primary & secondary displays."""
        if not self.window:
            return
        self._move_global(self.win_x + float(dx), self.win_y + float(dy))

    def move_to_next_screen(self, screens: list[tuple[float, float, float, float]] | None = None) -> tuple[float, float]:
        """One-click jump to the center of the next physical display."""
        rects = screens if screens is not None else _get_all_display_rects()
        w, h = self.observatory_size if self.is_obs else self.compact_size
        cx = self.win_x + w * 0.5
        cy = self.win_y + h * 0.5

        cur_idx = 0
        best_dist = float("inf")
        for idx, (rx, ry, rw, rh) in enumerate(rects):
            px = max(rx, min(cx, rx + rw))
            py = max(ry, min(cy, ry + rh))
            d = (cx - px) ** 2 + (cy - py) ** 2
            if d < best_dist:
                best_dist = d
                cur_idx = idx

        next_idx = (cur_idx + 1) % len(rects)
        nrx, nry, nrw, nrh = rects[next_idx]
        tx = nrx + (nrw - w) * 0.5
        ty = nry + (nrh - h) * 0.45
        self._move_global(tx, ty)
        return self.win_x, self.win_y

    def reset_position(self) -> None:
        pw, ph = _get_primary_screen_size()
        w, h = self.observatory_size if self.is_obs else self.compact_size
        self._move_global((pw - w) * 0.5, (ph - h) * 0.45)

    def set_observatory_mode(self, is_obs: bool) -> None:
        if not self.window:
            return
        want_obs = bool(is_obs)
        if want_obs == self.is_obs:
            return
        self.is_obs = want_obs
        try:
            if self.is_obs:
                self._saved_tank_pos = (self.win_x, self.win_y)
                w, h = self.observatory_size
                self.window.resize(w, h)
                self._move_global(self.win_x - 200.0, self.win_y - 80.0)
            else:
                w, h = self.compact_size
                self.window.resize(w, h)
                if self._saved_tank_pos is not None:
                    self._move_global(self._saved_tank_pos[0], self._saved_tank_pos[1])
        except Exception:
            pass


bridge = DesktopBridge()
audio_reactor = AudioReactor()


@app.websocket("/ws")
async def desktop_symbiont_ws(websocket: WebSocket) -> None:
    await websocket.accept()
    audio_reactor.start()
    psutil.cpu_percent(interval=None)
    prev_net = psutil.net_io_counters()
    try:
        prev_disk = psutil.disk_io_counters()
    except Exception:
        prev_disk = None

    prev_time = time.time()
    last_theme_check = 0.0
    cur_theme = _get_macos_theme()
    tele_filter = TelemetryFilter()

    try:
        while True:
            await asyncio.sleep(0.08)  # ~12.5 Hz smooth audio & telemetry stream
            now = time.time()
            dt = max(0.02, now - prev_time)
            prev_time = now

            if now - last_theme_check > 5.0:
                cur_theme = _get_macos_theme()
                last_theme_check = now

            raw_cpu = psutil.cpu_percent(interval=None)
            cur_net = psutil.net_io_counters()
            net_bytes = (
                (cur_net.bytes_sent - prev_net.bytes_sent)
                + (cur_net.bytes_recv - prev_net.bytes_recv)
            )
            prev_net = cur_net
            raw_net_kb = max(0.0, (net_bytes / dt) / 1024.0)

            raw_disk_write_kb = 0.0
            try:
                cur_disk = psutil.disk_io_counters()
                if cur_disk is not None and prev_disk is not None:
                    w_bytes = cur_disk.write_bytes - prev_disk.write_bytes
                    raw_disk_write_kb = max(0.0, (w_bytes / dt) / 1024.0)
                prev_disk = cur_disk
            except Exception:
                pass

            filtered = tele_filter.process(raw_cpu, raw_net_kb, raw_disk_write_kb, now)
            bands = audio_reactor.get_bands()

            await websocket.send_json(
                {
                    **filtered,
                    **bands,
                    "theme": cur_theme,
                }
            )
    except WebSocketDisconnect:
        pass
    except Exception:
        pass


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
        title="Markov-Mochi Fish Tank",
        url=f"http://127.0.0.1:{port}/index.html?desktop=1",
        width=420,
        height=260,
        x=160,
        y=160,
        frameless=True,
        easy_drag=False,
        shadow=True,
        transparent=True,
        on_top=True,
        resizable=True,
        js_api=bridge,
    )
    bridge.window = win
    bridge.win_x = 160.0
    bridge.win_y = 160.0
    try:
        webview.start(debug=False)
    finally:
        audio_reactor.stop()


if __name__ == "__main__":
    main()
