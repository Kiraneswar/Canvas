# Collaborative Real-Time Drawing Canvas

A production-grade, real-time collaborative drawing canvas built from first principles using **Vanilla JavaScript (HTML5 Canvas API)** on the frontend and **Node.js + WebSockets (`ws`)** on the backend.

No frontend frameworks (React/Vue/Svelte) or drawing libraries (Fabric.js/Paper.js/Konva) were used. All path sampling, point batching, incremental canvas rendering, cursor overlays, and global undo/redo algorithms are implemented directly via native APIs.

---

## Folder Structure

```
collaborative-canvas/
├── client/
│   ├── index.html          # UI layout, toolbar, canvas viewport & live cursor layer
│   ├── style.css           # Glassmorphism styling, toolbar layout, cursor styles
│   ├── canvas.js           # Low-level Canvas API operations, incremental rendering & replay
│   ├── websocket.js        # Transport layer, point batching, backoff reconnect & throttling
│   └── main.js             # Application coordinator, DOM handlers & presence updates
├── server/
│   ├── server.js           # Express static server & WebSocket message router
│   ├── rooms.js            # Isolated room management & user color palette assignment
│   └── drawing-state.js    # Per-room authoritative stroke history & global undo/redo log
├── package.json            # Node.js dependencies (express, ws) and scripts
├── README.md               # User setup, testing guide & limitations
└── ARCHITECTURE.md          # Data flow diagrams, protocol schema, and design decisions
```

---

## Getting Started

### Prerequisites
- **Node.js** v16.x or higher
- **npm** v7.x or higher

### Installation & Launch

1. Open your terminal in the `collaborative-canvas` directory:
   ```bash
   cd collaborative-canvas
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Start the server:
   ```bash
   npm start
   ```

4. Open your web browser and navigate to:
   ```
   http://localhost:3000
   ```

---

## How to Test with Multiple Users

### Method 1: Multiple Browser Windows / Tabs (Local Test)
1. Open `http://localhost:3000` in Tab 1.
2. Open `http://localhost:3000` in Tab 2 (or in an Incognito window).
3. Both tabs automatically join `default-room` by default.
4. Draw on Tab 1 — watch the line segments and remote user cursor appear instantly on Tab 2.
5. Click **Undo** on Tab 1 — notice how the last stroke is removed globally across both tabs.

### Method 2: Multi-Room Testing
1. In Tab 1, enter `room-alpha` into the Room input and click **Join**.
2. In Tab 2, enter `room-beta` into the Room input and click **Join**.
3. Confirm that drawings made in `room-alpha` are isolated and do not appear in `room-beta`.

### Method 3: Local Network (LAN) Testing across Devices / Phones
1. Find your local machine's IP address (e.g. `192.168.1.50` using `ipconfig` or `ifconfig`).
2. On a mobile phone or secondary laptop connected to the same Wi-Fi network, open `http://192.168.1.50:3000`.
3. Test drawing on mobile touchscreens simultaneously with your desktop mouse.

---

## Known Limitations

1. **Pixel-Based Eraser in Multi-Layer Replays:**
   - The eraser tool renders with white strokes (`#FFFFFF`) onto the 2D canvas context. If background transparency or background image layers are added in the future, white stroke erasing would obscure background elements instead of clearing alpha channels.

2. **In-Memory Room State Volatility (Without Storage Persistence):**
   - By default, room states are stored in memory (`Map`). While an optional file-backed persistence module is provided in `drawing-state.js`, active in-progress unfinalized strokes are lost if the server process crashes mid-stroke.

3. **Full Canvas Replay Overhead on Massive Histories:**
   - Global Undo/Redo forces a full canvas clear and replay of the `history[]` array. For canvases with over 10,000 active strokes, full re-renders may experience minor frame drops (5–15ms). A canvas spatial indexing layer or offscreen snapshot caching would be required at massive scales (>50,000 strokes).

4. **Network Reconnection Re-sync:**
   - When a client disconnects and reconnects via exponential backoff, it receives the complete server history snapshot. Active in-progress strokes that were interrupted by the network drop are discarded in favor of finalized server history.

---

## Time Spent

- **Architecture & System Design:** 3 hours
- **Server State & Room Management Logic:** 2 hour
- **Client Canvas Incremental Engine & Batching:** 2 hours
- **WebSocket Transport & Reconnection:** 1 hour
- **UI Design, Glassmorphism Styling & Cursor Overlays:** 1 hour
- **Documentation & Verification:** 1 hour
- **Total Time Spent:** 10 hours
