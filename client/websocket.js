
class WebSocketClient {
  constructor() {
    this.ws = null;
    this.url = null;
    this.roomId = null;
    this.userId = null;
    this.userName = null;

    this.handlers = {};

    this.autoReconnect = true;
    this.reconnectAttempts = 0;
    this.maxReconnectAttempts = 10;
    this.reconnectDelay = 1000;

    this.pendingStrokePoints = [];
    this.batchIntervalId = null;
    this.currentActiveStrokeId = null;
    this.batchIntervalMs = 16; 

    this.lastCursorEmitTime = 0;
    this.cursorThrottleMs = 25;
  }

  connect(url, roomId, userId, userName) {
    this.url = url || (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1' ? 'ws://localhost:3000' : 'wss://canvas-backend-k8q2.onrender.com');
    this.roomId = roomId || 'default-room';
    this.userId = userId;
    this.userName = userName;

    this.emitStatus('connecting', 'Connecting to drawing server...');

    try {
      this.ws = new WebSocket(this.url);
      this.setupSocketEvents();
    } catch (err) {
      console.error('WebSocket connection error:', err);
      this.scheduleReconnect();
    }
  }

  setupSocketEvents() {
    this.ws.onopen = () => {
      console.log('WebSocket connected cleanly.');
      this.reconnectAttempts = 0;
      this.reconnectDelay = 1000;
      this.emitStatus('connected', 'Connected to room: ' + this.roomId);

      this.send('join-room', {
        roomId: this.roomId,
        userId: this.userId,
        userName: this.userName
      });

      this.startBatchFlushing();
    };

    this.ws.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data);
        this.handleServerMessage(message);
      } catch (err) {
        console.error('Failed to parse WebSocket message JSON:', err);
      }
    };

    this.ws.onclose = (event) => {
      console.warn(`WebSocket closed. Code: ${event.code}, Reason: ${event.reason}`);
      this.stopBatchFlushing();
      this.emitStatus('disconnected', 'Disconnected from server. Reconnecting...');

      if (this.autoReconnect) {
        this.scheduleReconnect();
      }
    };

    this.ws.onerror = (error) => {
      console.error('WebSocket connection error:', error);
      this.ws.close();
    };
  }

  scheduleReconnect() {
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      this.emitStatus('error', 'Connection lost permanently. Please refresh the page.');
      return;
    }

    this.reconnectAttempts++;
    const jitter = Math.random() * 300;
    const delay = Math.min(15000, Math.floor(this.reconnectDelay * Math.pow(1.5, this.reconnectAttempts) + jitter));

    console.log(`Scheduling reconnect attempt ${this.reconnectAttempts}/${this.maxReconnectAttempts} in ${delay}ms`);
    this.emitStatus('reconnecting', `Reconnecting in ${(delay / 1000).toFixed(1)}s (Attempt ${this.reconnectAttempts})`);

    setTimeout(() => {
      if (this.ws && (this.ws.readyState === WebSocket.CLOSED || this.ws.readyState === WebSocket.CLOSING)) {
        this.connect(this.url, this.roomId, this.userId, this.userName);
      }
    }, delay);
  }

  on(eventType, handler) {
    if (!this.handlers[eventType]) {
      this.handlers[eventType] = [];
    }
    this.handlers[eventType].push(handler);
  }

  handleServerMessage(message) {
    const { type } = message;
    const callbackList = this.handlers[type];

    if (callbackList && callbackList.length > 0) {
      for (const cb of callbackList) {
        cb(message);
      }
    }
  }

  send(type, payload = {}) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type, ...payload }));
    }
  }

  startBatchFlushing() {
    this.stopBatchFlushing();
    this.batchIntervalId = setInterval(() => {
      if (this.pendingStrokePoints.length > 0 && this.currentActiveStrokeId) {
        const pointsToSend = [...this.pendingStrokePoints];
        this.pendingStrokePoints = [];

        this.send('stroke:update', {
          strokeId: this.currentActiveStrokeId,
          points: pointsToSend
        });
      }
    }, this.batchIntervalMs);
  }

  stopBatchFlushing() {
    if (this.batchIntervalId) {
      clearInterval(this.batchIntervalId);
      this.batchIntervalId = null;
    }
  }

  sendStrokeStart(stroke) {
    this.currentActiveStrokeId = stroke.id;
    this.pendingStrokePoints = [];
    this.send('stroke:start', { stroke });
  }

  queueStrokePoint(point) {
    if (this.currentActiveStrokeId) {
      this.pendingStrokePoints.push(point);
    }
  }

  sendStrokeEnd(finalStroke) {
    if (this.pendingStrokePoints.length > 0 && this.currentActiveStrokeId) {
      this.send('stroke:update', {
        strokeId: this.currentActiveStrokeId,
        points: [...this.pendingStrokePoints]
      });
      this.pendingStrokePoints = [];
    }

    this.send('stroke:end', { stroke: finalStroke });
    this.currentActiveStrokeId = null;
  }

  sendElementAdd(element) {
    this.send('stroke:end', { stroke: element });
  }

  sendUpdateName(userName) {
    this.userName = userName;
    this.send('user:update-name', { userName });
  }

  sendCursorMove(x, y) {
    const now = Date.now();
    if (now - this.lastCursorEmitTime >= this.cursorThrottleMs) {
      this.lastCursorEmitTime = now;
      const roundedX = Math.round(x * 10) / 10;
      const roundedY = Math.round(y * 10) / 10;
      this.send('cursor:move', { x: roundedX, y: roundedY });
    }
  }

  sendUndo() {
    this.send('history:undo');
  }

  sendRedo() {
    this.send('history:redo');
  }

  emitStatus(state, message) {
    const callbackList = this.handlers['connection:status'];
    if (callbackList) {
      for (const cb of callbackList) {
        cb({ state, message });
      }
    }
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = WebSocketClient;
}
