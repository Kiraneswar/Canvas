
document.addEventListener('DOMContentLoaded', () => {
  const canvasElement = document.getElementById('paintCanvas');
  const cursorOverlay = document.getElementById('cursorOverlay');
  const toolBrushBtn = document.getElementById('toolBrush');
  const toolEraserBtn = document.getElementById('toolEraser');
  const colorPickerInput = document.getElementById('colorPicker');
  const colorSwatchesContainer = document.getElementById('colorSwatches');
  const strokeWidthInput = document.getElementById('strokeWidth');
  const strokeWidthValDisplay = document.getElementById('strokeWidthValue');
  const undoBtn = document.getElementById('btnUndo');
  const redoBtn = document.getElementById('btnRedo');
  const usersListContainer = document.getElementById('usersList');
  const connectionStatusDisplay = document.getElementById('connectionStatus');
  const roomIdInput = document.getElementById('roomIdInput');
  const joinRoomBtn = document.getElementById('btnJoinRoom');
  const shareRoomBtn = document.getElementById('btnShareRoom');
  const copyNotice = document.getElementById('copyNotice');

  const canvasManager = new CanvasManager(canvasElement);
  const wsClient = new WebSocketClient();

  const cursorElements = new Map();

  let isDrawing = false;

  const urlParams = new URLSearchParams(window.location.search);
  let activeRoomId = urlParams.get('room') || 'default-room';
  roomIdInput.value = activeRoomId;

  let userId = localStorage.getItem('canvas_user_id');
  if (!userId) {
    userId = `user_${Math.random().toString(36).substr(2, 9)}`;
    localStorage.setItem('canvas_user_id', userId);
  }
  let userName = localStorage.getItem('canvas_user_name') || `Artist ${Math.floor(Math.random() * 900 + 100)}`;

  wsClient.connect(null, activeRoomId, userId, userName);

  canvasManager.userId = userId;


  wsClient.on('connection:status', ({ state, message }) => {
    connectionStatusDisplay.textContent = message;
    connectionStatusDisplay.className = `status-badge status-${state}`;
  });

  wsClient.on('room:joined', (payload) => {
    const { room, user, history, users } = payload;
    
    canvasManager.userColor = user.color;
    
    canvasManager.redrawFromHistory(history);

    renderUsersList(users);
  });

  wsClient.on('user:joined', (payload) => {
    renderUsersList(payload.users);
  });

  wsClient.on('user:left', (payload) => {
    renderUsersList(payload.users);
    if (payload.userId && cursorElements.has(payload.userId)) {
      cursorElements.get(payload.userId).remove();
      cursorElements.delete(payload.userId);
    }
  });

  wsClient.on('stroke:start', (payload) => {
    canvasManager.handleRemoteStrokeStart(payload.stroke);
  });

  wsClient.on('stroke:update', (payload) => {
    canvasManager.handleRemoteStrokeUpdate(payload.strokeId, payload.points);
  });

  wsClient.on('stroke:end', (payload) => {
    canvasManager.handleRemoteStrokeEnd(payload.stroke);
  });

  wsClient.on('history:sync', (payload) => {
    canvasManager.redrawFromHistory(payload.history);
  });

  wsClient.on('cursor:move', (payload) => {
    const { userId: remoteUserId, x, y } = payload;
    updateRemoteCursor(remoteUserId, x, y);
  });



  function handlePointerDown(e) {
    e.preventDefault();
    isDrawing = true;

    const point = canvasManager.getCanvasPoint(e.touches ? e.touches[0] : e);
    const stroke = canvasManager.startStroke(point);

    if (stroke) {
      wsClient.sendStrokeStart(stroke);
    }
  }

  function handlePointerMove(e) {
    e.preventDefault();
    const eventObj = e.touches ? e.touches[0] : e;
    const point = canvasManager.getCanvasPoint(eventObj);

    wsClient.sendCursorMove(point.x, point.y);

    if (isDrawing) {
      const addedPoint = canvasManager.addPointToActiveStroke(point);
      if (addedPoint) {
        wsClient.queueStrokePoint(addedPoint);
      }
    }
  }

  function handlePointerUp(e) {
    if (!isDrawing) return;
    isDrawing = false;

    const completedStroke = canvasManager.endStroke();
    if (completedStroke) {
      wsClient.sendStrokeEnd(completedStroke);
    }
  }

  canvasElement.addEventListener('mousedown', handlePointerDown);
  canvasElement.addEventListener('mousemove', handlePointerMove);
  window.addEventListener('mouseup', handlePointerUp);

  canvasElement.addEventListener('touchstart', handlePointerDown, { passive: false });
  canvasElement.addEventListener('touchmove', handlePointerMove, { passive: false });
  window.addEventListener('touchend', handlePointerUp);

  window.addEventListener('resize', () => {
    canvasManager.setupCanvasDimensions();
    canvasManager.redrawFromHistory(canvasManager.strokeHistory);
  });



  toolBrushBtn.addEventListener('click', () => {
    canvasManager.currentTool = 'brush';
    toolBrushBtn.classList.add('active');
    toolEraserBtn.classList.remove('active');
  });

  toolEraserBtn.addEventListener('click', () => {
    canvasManager.currentTool = 'eraser';
    toolEraserBtn.classList.add('active');
    toolBrushBtn.classList.remove('active');
  });

  colorPickerInput.addEventListener('input', (e) => {
    canvasManager.currentColor = e.target.value;
    canvasManager.currentTool = 'brush';
    toolBrushBtn.classList.add('active');
    toolEraserBtn.classList.remove('active');
  });

  colorSwatchesContainer.addEventListener('click', (e) => {
    if (e.target.classList.contains('swatch')) {
      const selectedColor = e.target.getAttribute('data-color');
      canvasManager.currentColor = selectedColor;
      colorPickerInput.value = selectedColor;

      document.querySelectorAll('.swatch').forEach(s => s.classList.remove('active'));
      e.target.classList.add('active');

      canvasManager.currentTool = 'brush';
      toolBrushBtn.classList.add('active');
      toolEraserBtn.classList.remove('active');
    }
  });

  strokeWidthInput.addEventListener('input', (e) => {
    const val = parseInt(e.target.value, 10);
    canvasManager.currentWidth = val;
    strokeWidthValDisplay.textContent = `${val}px`;
  });

  undoBtn.addEventListener('click', () => {
    wsClient.sendUndo();
  });

  redoBtn.addEventListener('click', () => {
    wsClient.sendRedo();
  });

  joinRoomBtn.addEventListener('click', () => {
    const newRoom = roomIdInput.value.trim();
    if (newRoom && newRoom !== activeRoomId) {
      const newUrl = `${window.location.pathname}?room=${encodeURIComponent(newRoom)}`;
      window.history.pushState({ path: newUrl }, '', newUrl);
      window.location.reload();
    }
  });

  shareRoomBtn.addEventListener('click', () => {
    const shareableUrl = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(roomIdInput.value.trim())}`;
    navigator.clipboard.writeText(shareableUrl).then(() => {
      copyNotice.classList.add('show');
      setTimeout(() => copyNotice.classList.remove('show'), 2500);
    }).catch(err => {
      console.error('Failed to copy share link:', err);
    });
  });



  function renderUsersList(users) {
    if (!users) return;
    usersListContainer.innerHTML = '';

    for (const u of users) {
      const badge = document.createElement('div');
      badge.className = 'user-badge';
      if (u.userId === userId) {
        badge.classList.add('is-me');
      }

      const avatar = document.createElement('span');
      avatar.className = 'user-avatar';
      avatar.style.backgroundColor = u.color;
      avatar.textContent = u.name.charAt(0).toUpperCase();

      const label = document.createElement('span');
      label.className = 'user-name';
      label.textContent = u.userId === userId ? `${u.name} (You)` : u.name;

      badge.appendChild(avatar);
      badge.appendChild(label);
      usersListContainer.appendChild(badge);
    }
  }

  function updateRemoteCursor(remoteUserId, x, y) {
    if (!cursorElements.has(remoteUserId)) {
      const cursorEl = document.createElement('div');
      cursorEl.className = 'remote-cursor';

      const pointerIcon = document.createElement('div');
      pointerIcon.className = 'cursor-pointer';

      const label = document.createElement('span');
      label.className = 'cursor-label';
      label.textContent = remoteUserId.substr(0, 8);

      cursorEl.appendChild(pointerIcon);
      cursorEl.appendChild(label);
      cursorOverlay.appendChild(cursorEl);

      cursorElements.set(remoteUserId, cursorEl);
    }

    const el = cursorElements.get(remoteUserId);
    el.style.transform = `translate(${x}px, ${y}px)`;
  }
});
