<div align="center">

# 🫧 Markov-Mochi · 马尔可夫生态鱼缸

**Not a scripted chatbot pet — a living Free-Energy digital aquarium powered by your Mac's real-time network, disk, CPU, and system audio.**

**不是预设动画的聊天桌宠——而是一座以你电脑的实时网络流量、硬盘写入、CPU 热量与系统音浪为食的“自由能数字生态鱼缸”。**

[![License: GPLv3](https://img.shields.io/badge/License-GPLv3-38bdf8.svg)](LICENSE)
[![Python 3.11+](https://img.shields.io/badge/Python-3.11%2B-3776ab.svg)](https://www.python.org/)
[![macOS 14.2+](https://img.shields.io/badge/macOS-14.2%2B%20CoreAudio%20Tap-000000.svg)](https://developer.apple.com/)
[![Zero-Setup Web](https://img.shields.io/badge/Web-Zero--Setup%20HTML5-22d3ee.svg)](frontend/index.html)
[![Theory: Friston 2013](https://img.shields.io/badge/Theory-Friston%202013%20FEP-818cf8.svg)](#theoretical-inspiration--理论灵感)

</div>

---

## 🎬 Demo / 效果展示

<table>
  <tr>
    <td align="center" width="50%">
      <img src="assets/aquascape.jpg" alt="Pixel Glass Aquascape" />
      <br />
      <sub><b>192×120 Pixel Glass Aquascape</b> · Matriarch + 3 Juveniles, Plankton, Crumbs &amp; Bass Rings</sub>
    </td>
    <td align="center" width="50%">
      <img src="assets/observatory.jpg" alt="Research Observatory" />
      <br />
      <sub><b>Research Observatory (Tab)</b> · Multi-Blanket Convex Hulls &amp; Live System Audio (40%)</sub>
    </td>
  </tr>
</table>

---

## ✨ Why Markov-Mochi? / 为什么它与众不同？

1. **True Dynamical Emergence, Not Scripted Animations / 真正的物理涌现，而非脚本动画**
   Underneath the cute pixel surface runs a **128-particle coupled 3D Lorenz oscillator system** inspired by Karl Friston's *"Life as we know it"* (2013). Dynamic **Markov Blankets** (`internal k=8`, `sensory`, `active`, `external`) emerge in real time via power iteration on the dependency matrix $B = \bar{A} + \bar{A}^T + \bar{A}^T\bar{A}$.
2. **Zero-Privacy Hardware Food Chain / 零隐私风险的硬件食物链**
   It never reads your files, screen, or keystrokes. Instead, it turns raw physical telemetry (`psutil` byte counters + Core Audio Process Tap) directly into underwater currents, plankton, crumbs, and thermal bubbles.
3. **One-Key X-Ray Dual View (`Tab`) / 一键 X 光透视双视图**
   Switch seamlessly between the **192×120 Pixel Glass Aquascape** and the **Research Observatory** to inspect the live $A_{ij}$ topology, multi-organism Markov Blanket hulls, and real-time Free Energy / Surprise sparkline.

---

## 🌊 Ecological Food Chain & 3-Band Audio / 生态食物链与三频段音浪

| Physical Signal / 物理信号 | Tank Phenomenon / 鱼缸现象 | Biological Response / 生物响应 |
| :--- | :--- | :--- |
| **Network Traffic** (`net_kb ≥ 18 KB/s`) | Horizontal water current + **Cyan Plankton** (`青色浮游生物`) | Swaying kelp leans with flow; well-fed mochis undergo **Mitosis** (splits 1 → 4) |
| **Disk Write** (`disk_write_kb ≥ 80 KB/s`) | Water surface ripples + sinking **Warm Yellow Crumbs** (`暖黄碎屑`) | Organisms swim up to forage, calming Free Energy / Surprise |
| **CPU Load** (`cpu_smooth ≥ 40%`) | Bottom-right air stone thermal plume + **Red Heat Bubbles** (`红色热气泡`) | All mochis **Merge** into 1 giant armored mochi to swallow the thermal storm |
| **Audio LOW** (`40–250 Hz`) | Surface wave bounce + deep-sea floor **Bass Rings** | Gentle water pressure oscillation across the tank |
| **Audio MID** (`250–2000 Hz`) | Bioluminescent **`3×3` Chest Core** aura pulsing | Real-time vocal/melody synchronization |
| **Audio HIGH** (`2000–8000 Hz`) | Rising **Fluorescent Micro-Bubbles** | Delicate high-frequency underwater shimmer |

---

## 🏗️ Architecture / 系统架构

```mermaid
flowchart LR
    subgraph MAC["macOS Hardware & Audio (backend/desktop.py)"]
        PS["psutil Telemetry<br/>Net · Disk · CPU (Noise Filtered)"]
        AU["AudioReactor (3-Tier Fallback)<br/>pysysaudio Tap → sounddevice → 0.0"]
        FFT["numpy rfft<br/>LOW / MID / HIGH"]
        AU --> FFT
    end

    WS["FastAPI WebSocket /ws (~12.5 Hz)"]
    PS --> WS
    FFT --> WS

    subgraph CORE["Frontend Engine (frontend/physics.js)"]
        FP["128-Particle Friston Soup<br/>1..4 Organisms · Split / Merge"]
        CF["2D Current Field<br/>Net Flow + CPU Plume + Ripples"]
    end

    WS --> CORE

    subgraph VIEW["Dual-View Renderer (frontend/renderer.js)"]
        PX["192×120 Pixel Glass Aquascape<br/>420×260 Dual-Screen Tank"]
        OBS["Research Observatory (Tab)<br/>Multi-Blanket Hulls · Sparkline · Sim"]
    end

    CORE --> PX
    CORE --> OBS
```

---

## 🚀 Quick Start / 快速开始

### 1. Zero-Setup Web Mode — Cross-Platform (零配置网页版 · 全平台通用)
Works on **macOS, Windows, and Linux** with zero installation — simply double-click:
```text
frontend/index.html
```
> **Tip for non-macOS / offline users**: Press **`Tab`** to open the **Research Observatory**, where you can click **`🌊 刷流量浮游`**, **`🍞 保存碎屑`**, **`🔥 CPU 风暴`**, and **`🎵 模拟音浪`** to test the full particle evolution, mitosis/merge, and audio-reactive water physics offline.

### 2. macOS Desktop Fish Tank Mode (macOS 桌面透明玻璃鱼缸)
Requires **macOS 14.2+** (for native Core Audio Process Tap system audio capture without virtual soundcards) and **Python 3.11+**:
```bash
git clone https://github.com/yolosheng4-spec/markov-mochi.git
cd markov-mochi
python3 -m venv venv
./venv/bin/pip install -r requirements.txt
./venv/bin/python backend/desktop.py
```
Or simply double-click **`Markov-Symbiont.command`** after installing dependencies.

---

## 🎮 Controls / 交互说明

| Action / 操作 | Effect / 效果 |
| :--- | :--- |
| **Left-Click inside Tank** | **Tap the Glass** — creates water ripples and startles nearby mochis to hide behind the kelp for 3s |
| **Drag Top Edge Bar** | Move the `420×260` glass fish tank freely across primary & secondary displays |
| **`Tab` / Right-Click** | Toggle **Pixel Fish Tank ⇄ Research Observatory**, switch **Glass / Pure Transparent**, **Move to Next Screen (`🖥️`)**, or **Induce Sleep** |
| **`R` Key** | Recall the fish tank to the center of the primary display |

---

## 📚 Theoretical Inspiration / 理论灵感

- **Karl Friston (2013)**, *"Life as we know it"*, *Journal of the Royal Society Interface* — Primordial soup of coupled stochastic oscillators spontaneously partitioning into internal, sensory, active, and external states via Markov Blankets.

---

## 📄 License & Usage Notice / 开源协议与使用声明

- **Code License**: Distributed under the [GNU GPLv3](LICENSE) (requiring any derivative works to remain open-source under the same license).
- **Non-Commercial Notice / 版权与禁止商用声明**：本项目仅限个人学习与科研交流，未经作者 `yolosheng4-spec` 书面授权，严禁任何个人或机构将本项目（含打包衍生品）用于商业售卖或上架商业平台。
