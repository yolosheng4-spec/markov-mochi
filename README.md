# Markov-Mochi (马尔可夫生态鱼缸)

An open-source Artificial Life (ALife) macOS digital fish tank & web ecosystem inspired by Karl Friston's 2013 paper *"Life as we know it"* (Primordial Soup & Markov Blanket emergence).

基于 Karl Friston 2013 年经典论文 *"Life as we know it"*（原始汤、自由能原理与马尔可夫毯涌现）打造的开源人工生命（ALife）macOS 桌面数字生态鱼缸与网页物理模拟项目。

---

## Demo

> *[Demo GIF placeholder — record your 192×120 Pixel Aquascape ↔ Research Observatory `Tab` toggle, Mitosis (1→4), CPU Storm Merge, and Audio-Reactive Waves here]*

---

## Key Features / 核心特性

- **192×120 Pixel Glass Aquascape (`420×260`) / 半透明像素玻璃生态缸**:
  - Undulating water surface caustics, seabed reef rocks, swaying pixel kelp (hiding spot when startled), and a bottom-right CPU air stone.
  - **Matriarch & Juveniles**: 1 deep-sapphire Matriarch cruising calmly near the lower tank + up to 3 nimble bright-aqua Juveniles foraging across the entire tank with pulse-glide swimming and directional turning.
  - **Tap the Glass**: Left-click inside the tank to create water ripples that send nearby mochis hiding behind the kelp.
- **Hardware Telemetry Food Chain (`psutil` with Noise Filtering) / 硬件暗流食物链**:
  - **Network Traffic (`≥18 KB/s`) → Cyan Plankton**: Drifts in on horizontal currents; eating enough triggers **Mitosis** (splits up to 4 mochis).
  - **Disk Write (`≥80 KB/s`) → Warm Yellow Crumbs**: Drops from the surface with entry ripples, calming free energy.
  - **CPU Load (`≥40%` on, `<25%` for 4s off) → Red Heat Bubbles**: Triggers **Collective Merge** into 1 giant armored mochi to swallow the thermal storm.
- **2D Water Current Field & 3-Band Audio Reactivity (`pysysaudio` + `numpy` FFT)**:
  - **LOW (`40–250 Hz`)**: Drives surface waves, gentle water pressure, and deep-sea floor bass rings.
  - **MID (`250–2000 Hz`)**: Pulses each mochi's bioluminescent `3×3` chest core aura.
  - **HIGH (`2000–8000 Hz`)**: Spawns rising fluorescent micro-bubbles.
- **Dual-View Toggle (`Tab` / Right-Click) / 双视图一键透视**:
  - Switch between the **Pixel Fish Tank** and the **Research Observatory** (showing independent Markov Blanket convex hulls per organism, $A_{ij}$ edges, Free Energy sparkline, and offline simulation buttons).
- **Stationary Dual-Screen Support**: Drag the top bar freely across multiple displays or right-click **`🖥️ 移至另一块屏幕`** to jump between monitors.

---

## Quick Start / 快速开始

### 1. Zero-Setup Web Mode (零配置网页版)
Simply double-click:
```text
frontend/index.html
```
Use the **`🌊 刷流量浮游`**, **`🍞 保存碎屑`**, **`🔥 CPU 风暴`**, and **`🎵 模拟音浪`** buttons in the Research Observatory to test all behaviors offline.

### 2. macOS Desktop Fish Tank Mode (macOS 桌面生态鱼缸)
```bash
python3 -m venv venv
./venv/bin/pip install -r requirements.txt
./venv/bin/python backend/desktop.py
```
Or double-click `Markov-Symbiont.command` after installing dependencies.
