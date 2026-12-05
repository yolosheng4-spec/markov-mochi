# Markov-Symbiont (马尔可夫共生体)

An open-source Artificial Life (ALife) macOS desktop symbiont & web simulation inspired by Karl Friston's 2013 paper *"Life as we know it"* (Primordial Soup & Markov Blanket emergence).

基于 Karl Friston 2013 年经典论文 *"Life as we know it"*（原始汤、自由能原理与马尔可夫毯涌现）打造的开源人工生命（ALife）macOS 桌面共生体与网页物理模拟项目。

---

## Demo

> *[Demo GIF placeholder — record your Pixel Spirit ↔ Research Observatory `Tab` toggle, Crystal Lock, Cursor Capture, and Window Perching here]*

---

## Key Features / 核心特性

- **Friston (2013) Primordial Soup Engine (`N = 128`)**: Double-buffered Euler-Maruyama coupled 3D Lorenz oscillators with dynamic Markov Blanket identification (`internal k=8`, `sensory`, `active`, `external`) via power iteration on $B = \bar{A} + \bar{A}^T + \bar{A}^T\bar{A}$.
- **Dual-View Toggle (`Tab` / Right-Click) / 双视图一键透视**:
  - **128×128 2D SDF Pixel Spirit (像素灵模式)**: Crisp cel-shaded jelly arch spirit with physics-driven squash-and-stretch, pulsing internal core light, blinking cursor-tracking eyes, and transparent frameless macOS floating window.
  - **Research Observatory Mode (科研观测台模式)**: High-DPI topological view of $A_{ij}$ edges, convex Markov Blanket hull, real-time Free Energy / Surprise sparkline, closed-particle ratio, and interactive parameter sliders.
- **Boundary Phase Transitions / 边界相变**:
  - **Elastic Homeostasis (弹性稳态)**: 33% closed outer particles (`42/128`), responsive and self-healing.
  - **Crystal Lock (死晶体闭锁)**: Repeated chaotic poking spikes closed particles to **75% (`96/128`)**, growing a jagged deep-blue crystalline shell that blocks sensory input until calm.
  - **Boundary Dissolution (边界溶解)**: Prolonged neglect triggers probing scan ripples and autonomous crawling/wandering.
- **Rhythm Phase-Locking & Cursor Capture / 节律锁相捕获光标**: Circle your cursor steadily around the spirit (no clicking) to synchronize its internal 8-core oscillators and capture your pointer with a luminous pixel halo.
- **Shannon Entropy File Digestion & Chladni Neural Fossils / 信息熵投喂与神经化石标本馆**: Drag & drop any file onto the spirit to compute its Shannon entropy (low-entropy ordered files trigger calm resonance; high-entropy chaos causes indigestion). Every REM sleep cycle crystallizes a unique 64×64 Chladni neural fossil into the Observatory gallery.
- **macOS Hardware & Window Symbiont (`backend/desktop.py`)**:
  - Multi-monitor safe **Nearest Window Edge Perching** (`Quartz.CGWindowListCopyWindowInfo`, right-click to toggle Auto-Follow; 15s cooldown after manual drag; `R` to recall).
  - Non-invasive `psutil` CPU/network pulse sensing & `0.1 Hz` Flow-Anchor calming biofeedback on rapid app switching.

---

## Quick Start / 快速开始

### 1. Zero-Setup Web Mode (零配置网页版)
No installation required — simply double-click:
```text
frontend/index.html
```

### 2. macOS Desktop Symbiont Mode (macOS 透明桌面共生体)
```bash
python3 -m venv venv
./venv/bin/pip install -r requirements.txt
./venv/bin/python backend/desktop.py
```
Or simply double-click `Markov-Symbiont.command` after installing dependencies.

---

## Controls / 交互说明
- **Left Click**: Poke the Markov Blanket (rapid poking triggers Crystal Lock).
- **Left Drag (Desktop Mode)**: Move the floating window freely (pauses auto-follow for 15s).
- **Hover Circling**: Phase-lock internal oscillators to capture your cursor.
- **Drag & Drop File**: Feed file Shannon entropy to the organism (original file is never modified).
- **`Tab` / Right-Click**: Toggle Pixel Spirit ⇄ Research Observatory, toggle Auto-Follow Window, Induce REM Sleep, or Recall to Center (`R`).
