# Technical Architecture & Design Document

## 1. Data Flow Diagram

The diagram below illustrates the complete end-to-end lifecycle of a stroke event—from initial user interaction on Client A, through WebSocket transport and server state processing, to final rendering on Client B.

```
+-----------------------------------------------------------------------------------+
| CLIENT A (Local Artist)                                                            |
|                                                                                   |
|  [mousedown]  ---> 1. CanvasManager.startStroke()                                 |
|                       └─> Immediate local draw (0ms latency feedback)             |
|                       └─> wsClient.sendStrokeStart()                              |
|                                                                                   |
|  [mousemove]  ---> 2. Distance Sample Filter (>=3px threshold)                    |
|                       └─> CanvasManager.addPointToActiveStroke() (Incremental)   |
|                       └─> Queue point in pendingStrokePoints buffer               |
|                       └─> Batch Flush Interval (~35ms timer)                      |
|                            └─> wsClient.send('stroke:update', batchedPoints)     |
|                                                                                   |
|  [mouseup]    ---> 3. CanvasManager.endStroke()                                   |
|                       └─> Flush remaining points                                  |
|                       └─> wsClient.send('stroke:end', finalizedStroke)            |
+------------------------------------------│----------------------------------------+
                                           │ WebSocket Message (JSON)
                                           ▼
+-----------------------------------------------------------------------------------+
| NODE.JS WEBSOCKET SERVER                                                           |
|                                                                                   |
|  4. Server `ws.on('message')`                                                      |
|       ├─> 'stroke:start'  : Broadcast to Room (exclude Client A)                    |
|       ├─> 'stroke:update' : Broadcast batched points to Room (exclude Client A)   |
|       └─> 'stroke:end'    : Append finalized stroke to `DrawingState.history[]`   |
|                             └─> Broadcast 'stroke:end' to Room                    |
+------------------------------------------│----------------------------------------+
                                           │ WebSocket Broadcast
                                           ▼
+-----------------------------------------------------------------------------------+
| CLIENT B (Remote Collaborator)                                                    |
|                                                                                   |
|  5. wsClient.on('stroke:start')  ---> CanvasManager.handleRemoteStrokeStart()       |
|  6. wsClient.on('stroke:update') ---> CanvasManager.handleRemoteStrokeUpdate()      |
|                                         └─> Renders incremental points on canvas  |
|  7. wsClient.on('stroke:end')    ---> CanvasManager.handleRemoteStrokeEnd()         |
|                                         └─> Appends stroke to local history cache |
+-----------------------------------------------------------------------------------+
```

---

## 2. WebSocket Protocol Schema

All WebSocket communication uses structured JSON payloads containing a mandatory `type` discriminator field.

| Message Name | Direction | Payload Shape | Purpose |
| :--- | :--- | :--- | :--- |
| `join-room` | Client ➔ Server | `{ roomId, userId, userName }` | Request entry into a specific room. Triggers room allocation and color assignment. |
| `room:joined` | Server ➔ Client | `{ roomId, user: {userId, name, color}, history, users }` | Response payload containing user identity, current room participants, and full historical stroke data. |
| `user:joined` | Server ➔ Client | `{ user: {userId, name, color}, users }` | Presence broadcast sent to room members when a new participant joins. |
| `user:left` | Server ➔ Client | `{ userId, users }` | Presence broadcast sent when a participant disconnects or leaves. |
| `stroke:start` | Dual-Direction | `{ stroke: { id, userId, tool, color, width, points, timestamp } }` | Signals that a user has initiated a new stroke. Client B creates a remote stroke tracker. |
| `stroke:update` | Dual-Direction | `{ strokeId, points: [{x, y}, ...] }` | Batched point payload emitted every ~35ms during active drawing. |
| `stroke:end` | Dual-Direction | `{ stroke: { id, userId, tool, color, width, points, timestamp } }` | Finalized stroke object. Server appends to `history[]` log and clears redo stack. |
| `cursor:move` | Dual-Direction | `{ userId, x, y }` | Throttled (~10–15/sec) cursor position broadcast for live remote cursor tracking. |
| `history:undo` | Client ➔ Server | `{}` | Requests removal of the last stroke from the server's global history log. |
| `history:redo` | Client ➔ Server | `{}` | Requests restoration of the last undone stroke from the server's undone stack. |
| `history:sync` | Server ➔ Client | `{ history: [ strokeObjects... ] }` | Broadcast containing full authoritative history array. Forces clients to clear and re-render canvas. |

---

## 3. Undo/Redo Strategy

### Global Centralized History Log vs. Per-User Undo Stacks

During the architectural phase, two primary approaches for undo/redo in collaborative applications were evaluated:

1. **Per-User Local Undo Stacks (REJECTED)**
   - *How it works:* Each user maintains a private stack of strokes they personally drew. Undoing pops only their own last stroke, leaving other users' strokes intact.
   - *Why it was rejected:* In a 2D pixel raster canvas without vector layers, strokes drawn by User B often visually overlap or intersect strokes drawn earlier by User A. If User A removes an underlying stroke, User B's stroke now floats over empty pixels that were previously filled, creating visual corruption. Furthermore, resolving conflicting spatial edits requires complex Operational Transform (OT) or Conflict-free Replicated Data Types (CRDT), which introduce massive implementation overhead and CPU latency.

2. **Global Server-Authoritative History Log (CHOSEN)**
   - *How it works:* The server maintains a single, ordered timeline array (`history[]`) containing every finalized stroke in the exact sequence received. Undo pops the most recent stroke from the tail of `history[]` regardless of who drew it, pushes it to `undoneStack[]`, and broadcasts `history:sync` to all clients.
   - *Why it was chosen:* 
     - **Guaranteed Consistency:** All clients replay the exact same sequence of strokes, guaranteeing 100% identical canvas pixels across all connected devices.
     - **Deterministic State:** Eliminates race conditions and divergent canvas states entirely.
     - **Simplicity & Performance:** Operates in constant $O(1)$ stack pop time on the server.

---

## 4. Performance Decisions

### 1. Point Batching (~35ms) vs. Event-Driven Mousemove Emits
- **Problem:** Native browser `mousemove` events fire 60 to 144 times per second depending on monitor refresh rates. Transmitting a WebSocket frame for every single mouse position generates over 100 HTTP/WS frames per second per active drawer.
- **Solution:** Local points are accumulated in an in-memory queue (`pendingStrokePoints[]`) and flushed via a 35ms timer. This reduces network packet overhead by up to **90%** while maintaining smooth visual continuity for remote viewers.

### 2. Distance-Based Point Filtering (3px Threshold)
- **Problem:** Moving a mouse slowly records dozens of points within 1–2 pixels of each other, creating bloated point arrays without improving visual line quality.
- **Solution:** Points are evaluated against a spatial threshold using Euclidean distance squared ($dx^2 + dy^2 \ge 3^2$). Points closer than 3 pixels are discarded before reaching the batch queue.

### 3. Incremental Canvas Segment Rendering vs. Full Redraws
- **Problem:** Clearing and redrawing the entire stroke history array on every mouse position during live drawing scales at $O(N \cdot P)$ where $N$ is total strokes and $P$ is points per stroke. As drawing history grows, framerates drop below 15 FPS.
- **Solution:** During active mouse movement, the app renders **ONLY** the single line segment connecting the previous point ($P_{n-1}$) to the newest point ($P_n$) on the 2D rendering context. Full history replays are reserved strictly for canvas resizes and global `history:sync` events.

### 4. Separate Cursor Movement Throttling (~10–15/sec)
- **Problem:** Live remote cursors require high responsiveness, but including cursor position data inside stroke payloads bloats stroke structure logic.
- **Solution:** Cursor coordinates are transmitted on a independent throttled channel max once every ~65ms. Remote cursors are rendered using CSS 3D transforms (`translate3d`) on an overlay `<div>` above the canvas, bypassing 2D canvas context renders entirely.

---

## 5. Conflict Resolution

### Resolving Concurrency via Centralized Serialization

In a real-time collaborative application with multiple participants drawing simultaneously, concurrency conflicts occur when:
- Two users draw in the same canvas region at the same millisecond.
- User A clicks **Undo** at the exact instant User B completes a new stroke.

### How Conflicts Are Resolved

This application uses **Server-Side Sequential Serialization**:
1. **Single Source of Truth:** The Node.js event loop processes incoming WebSocket messages sequentially. When competing messages arrive (e.g. `stroke:end` from Client A and `history:undo` from Client B), Node processes them one after another in order of arrival.
2. **Server-Side Timeline Validation:** If `stroke:end` arrives first, it is appended to `history[]` and `undoneStack[]` is cleared. If `history:undo` arrives next, it pops that newly appended stroke. The server then broadcasts `history:sync`, causing both clients to immediately update to the validated state.
3. **No Local Optimistic History Mutations:** Clients NEVER permanently modify their internal historical stroke log locally. Local clients draw incrementally for immediate visual feedback, but they defer to the server's `history:sync` array as the final authority.

### Tradeoff Analysis at Higher Scale

| Scale | Architecture | Tradeoff |
| :--- | :--- | :--- |
| **Small-to-Medium (Current: <100 users/room)** | Server-Authoritative Global Log + History Sync | **Pros:** Zero client desync, crisp code, fast O(1) server execution.<br>**Cons:** Global undo affects other users' recent strokes. |
| **Enterprise / Massive Scale (>10,000 users)** | CRDT (e.g. Yjs / LWW-Element-Set) or Spatial OT | **Pros:** Per-user selective undo, offline edit merging.<br>**Cons:** Extreme complexity, high memory footprint, complex tombstone garbage collection. |
