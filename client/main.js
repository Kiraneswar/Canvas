
document.addEventListener('DOMContentLoaded', () => {
  const canvasElement = document.getElementById('paintCanvas');
  const canvasViewport = document.getElementById('canvasViewport');
  const cursorOverlay = document.getElementById('cursorOverlay');
  const cursorPreview = document.getElementById('cursorPreview');

  const toolBrushBtn = document.getElementById('toolBrush');
  const toolEraserBtn = document.getElementById('toolEraser');
  const toolTextBtn = document.getElementById('toolText');
  const toolPanBtn = document.getElementById('toolPan');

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

  const headerUserName = document.getElementById('headerUserName');
  const btnEditName = document.getElementById('btnEditName');
  const nameModal = document.getElementById('nameModal');
  const nameForm = document.getElementById('nameForm');
  const nameModalInput = document.getElementById('nameModalInput');

  const btnZoomIn = document.getElementById('btnZoomIn');
  const btnZoomOut = document.getElementById('btnZoomOut');
  const zoomDisplay = document.getElementById('zoomDisplay');
  const btnResetView = document.getElementById('btnResetView');

  const canvasManager = new CanvasManager(canvasElement);
  const wsClient = new WebSocketClient();

  const cursorElements = new Map();
  const remoteCursorPositions = new Map(); // LOCAL: userId -> { x (world), y (world) }
  const remoteUsersMap = new Map(); // LOCAL: userId -> { name, color }

  let isDrawing = false;
  let isPanning = false;
  let panStartScreen = { x: 0, y: 0 };
  let spacePressed = false;

  let activeTextarea = null;

  const urlParams = new URLSearchParams(window.location.search);
  let activeRoomId = urlParams.get('room') || 'default-room';
  roomIdInput.value = activeRoomId;

  let userId = localStorage.getItem('canvas_user_id');
  if (!userId) {
    userId = `user_${Math.random().toString(36).substr(2, 9)}`;
    localStorage.setItem('canvas_user_id', userId);
  }

  let userName = localStorage.getItem('canvas_user_name');
  const isDefaultName = !userName || /^Artist \d+$/.test(userName);

  if (isDefaultName) {
    userName = `Artist ${Math.floor(Math.random() * 900 + 100)}`;
    showNameModal(true);
  } else {
    updateLocalNameDisplay(userName);
  }

  canvasManager.userId = userId;
  wsClient.connect(null, activeRoomId, userId, userName);

  wsClient.on('connection:status', ({ state, message }) => {
    connectionStatusDisplay.textContent = message;
    connectionStatusDisplay.className = `status-badge status-${state}`;
  });

  wsClient.on('room:joined', (payload) => {
    const { room, user, history, users } = payload;
    canvasManager.userColor = user.color;
    canvasManager.redrawFromHistory(history);
    updateUsersList(users);
  });

  wsClient.on('user:joined', (payload) => {
    updateUsersList(payload.users);
  });

  wsClient.on('user:left', (payload) => {
    updateUsersList(payload.users);
    if (payload.userId) {
      remoteCursorPositions.delete(payload.userId);
      if (cursorElements.has(payload.userId)) {
        cursorElements.get(payload.userId).remove();
        cursorElements.delete(payload.userId);
      }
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
    remoteCursorPositions.set(remoteUserId, { x, y });
    renderRemoteCursors();
  });

  function setTool(tool) {
    if (activeTextarea) {
      commitActiveTextarea();
    }
    canvasManager.currentTool = tool;

    toolBrushBtn.classList.toggle('active', tool === 'brush');
    toolEraserBtn.classList.toggle('active', tool === 'eraser');
    toolTextBtn.classList.toggle('active', tool === 'text');
    toolPanBtn.classList.toggle('active', tool === 'pan');

    canvasViewport.className = `canvas-viewport tool-${tool}`;
    updateCursorPreviewVisibility();
  }

  toolBrushBtn.addEventListener('click', () => setTool('brush'));
  toolEraserBtn.addEventListener('click', () => setTool('eraser'));
  toolTextBtn.addEventListener('click', () => setTool('text'));
  toolPanBtn.addEventListener('click', () => setTool('pan'));

  function handlePointerDown(e) {
    if (e.button === 1 || spacePressed || canvasManager.currentTool === 'pan') {
      e.preventDefault();
      isPanning = true;
      const screenPt = canvasManager.getCanvasPoint(e.touches ? e.touches[0] : e);
      panStartScreen = screenPt;
      canvasViewport.classList.add('tool-panning');
      return;
    }

    if (e.button !== 0 && !e.touches) return;

    if (canvasManager.currentTool === 'text') {
      e.preventDefault();
      if (activeTextarea) {
        commitActiveTextarea();
      } else {
        openInlineTextEditor(e);
      }
      return;
    }

    if (canvasManager.currentTool === 'brush' || canvasManager.currentTool === 'eraser') {
      e.preventDefault();
      isDrawing = true;
      const worldPt = canvasManager.getWorldPoint(e.touches ? e.touches[0] : e);
      const stroke = canvasManager.startStroke(worldPt);
      if (stroke) {
        wsClient.sendStrokeStart(stroke);
      }
    }
  }

  function handlePointerMove(e) {
    const eventObj = e.touches ? e.touches[0] : e;
    const screenPt = canvasManager.getCanvasPoint(eventObj);
    const worldPt = canvasManager.screenToWorld(screenPt);

    wsClient.sendCursorMove(worldPt.x, worldPt.y);

    if (isPanning) {
      e.preventDefault();
      const dx = screenPt.x - panStartScreen.x;
      const dy = screenPt.y - panStartScreen.y;
      panStartScreen = screenPt;
      canvasManager.panBy(dx, dy);
      renderRemoteCursors();
      return;
    }

    updateEraserPreview(screenPt);

    if (isDrawing) {
      e.preventDefault();
      const addedPoint = canvasManager.addPointToActiveStroke(worldPt);
      if (addedPoint) {
        wsClient.queueStrokePoint(addedPoint);
      }
    }
  }

  function handlePointerUp(e) {
    if (isPanning) {
      isPanning = false;
      canvasViewport.classList.remove('tool-panning');
    }

    if (isDrawing) {
      isDrawing = false;
      const completedStroke = canvasManager.endStroke();
      if (completedStroke) {
        wsClient.sendStrokeEnd(completedStroke);
      }
    }
  }

  canvasElement.addEventListener('mousedown', handlePointerDown);
  canvasElement.addEventListener('mousemove', handlePointerMove);
  window.addEventListener('mouseup', handlePointerUp);

  canvasElement.addEventListener('touchstart', handlePointerDown, { passive: false });
  canvasElement.addEventListener('touchmove', handlePointerMove, { passive: false });
  window.addEventListener('touchend', handlePointerUp);

  canvasViewport.addEventListener('mouseleave', () => {
    cursorPreview.classList.remove('active');
  });

  canvasViewport.addEventListener('wheel', (e) => {
    e.preventDefault();
    const screenPt = canvasManager.getCanvasPoint(e);
    
    if (e.ctrlKey || e.metaKey) {
      const factor = e.deltaY < 0 ? 1.1 : 0.9;
      canvasManager.zoomAtScreenPoint(screenPt, factor);
      updateZoomDisplay();
    } else {
      canvasManager.panBy(-e.deltaX, -e.deltaY);
    }
    renderRemoteCursors();
  }, { passive: false });

  btnZoomIn.addEventListener('click', () => {
    const centerScreen = { x: canvasElement.clientWidth / 2, y: canvasElement.clientHeight / 2 };
    canvasManager.zoomAtScreenPoint(centerScreen, 1.2);
    updateZoomDisplay();
    renderRemoteCursors();
  });

  btnZoomOut.addEventListener('click', () => {
    const centerScreen = { x: canvasElement.clientWidth / 2, y: canvasElement.clientHeight / 2 };
    canvasManager.zoomAtScreenPoint(centerScreen, 0.8);
    updateZoomDisplay();
    renderRemoteCursors();
  });

  zoomDisplay.addEventListener('click', () => {
    canvasManager.resetView();
    updateZoomDisplay();
    renderRemoteCursors();
  });

  btnResetView.addEventListener('click', () => {
    canvasManager.resetView();
    updateZoomDisplay();
    renderRemoteCursors();
  });

  function updateZoomDisplay() {
    zoomDisplay.textContent = `${Math.round(canvasManager.zoom * 100)}%`;
  }

  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

    if (e.code === 'Space' && !spacePressed) {
      spacePressed = true;
      canvasViewport.classList.add('tool-pan');
    } else if (e.key === 'p' || e.key === 'P') {
      setTool('brush');
    } else if (e.key === 'e' || e.key === 'E') {
      setTool('eraser');
    } else if (e.key === 't' || e.key === 'T') {
      setTool('text');
    } else if (e.key === 'h' || e.key === 'H') {
      setTool('pan');
    } else if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
      e.preventDefault();
      wsClient.sendUndo();
    } else if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || (e.shiftKey && e.key === 'Z'))) {
      e.preventDefault();
      wsClient.sendRedo();
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') {
      spacePressed = false;
      if (canvasManager.currentTool !== 'pan') {
        canvasViewport.classList.remove('tool-pan');
      }
    }
  });

  function openInlineTextEditor(e) {
    const eventObj = e.touches ? e.touches[0] : e;
    const screenPt = canvasManager.getCanvasPoint(eventObj);
    const worldPt = canvasManager.screenToWorld(screenPt);

    const fontSize = Math.max(16, canvasManager.currentWidth * 4);

    const textarea = document.createElement('textarea');
    textarea.className = 'inline-text-editor';
    textarea.style.left = `${screenPt.x}px`;
    textarea.style.top = `${screenPt.y}px`;
    textarea.style.fontSize = `${fontSize * canvasManager.zoom}px`;
    textarea.style.color = canvasManager.currentColor;
    textarea.rows = 1;
    textarea.placeholder = 'Type text here...';

    textarea.dataset.worldX = worldPt.x;
    textarea.dataset.worldY = worldPt.y;
    textarea.dataset.fontSize = fontSize;

    cursorOverlay.appendChild(textarea);
    textarea.focus();
    activeTextarea = textarea;

    textarea.addEventListener('input', () => {
      textarea.style.height = 'auto';
      textarea.style.height = `${textarea.scrollHeight}px`;
      textarea.style.width = 'auto';
      textarea.style.width = `${Math.max(120, textarea.scrollWidth + 10)}px`;
    });

    textarea.addEventListener('keydown', (evt) => {
      if (evt.key === 'Enter' && !evt.shiftKey) {
        evt.preventDefault();
        commitActiveTextarea();
      } else if (evt.key === 'Escape') {
        evt.preventDefault();
        cancelActiveTextarea();
      }
    });

    textarea.addEventListener('blur', () => {
      setTimeout(() => {
        if (activeTextarea === textarea) {
          commitActiveTextarea();
        }
      }, 100);
    });
  }

  function commitActiveTextarea() {
    if (!activeTextarea) return;
    const text = activeTextarea.value.trim();
    const worldX = parseFloat(activeTextarea.dataset.worldX);
    const worldY = parseFloat(activeTextarea.dataset.worldY);
    const fontSize = parseFloat(activeTextarea.dataset.fontSize);

    const elToCommit = activeTextarea;
    activeTextarea = null;
    elToCommit.remove();

    if (text) {
      const textElement = {
        id: `text_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
        type: 'text',
        text: text,
        x: worldX,
        y: worldY,
        color: canvasManager.currentColor,
        fontSize: fontSize,
        width: canvasManager.currentWidth,
        userId: userId,
        timestamp: Date.now()
      };

      canvasManager.strokeHistory.push(textElement);
      canvasManager.requestRedraw();
      wsClient.sendElementAdd(textElement);
    }
  }

  function cancelActiveTextarea() {
    if (activeTextarea) {
      const el = activeTextarea;
      activeTextarea = null;
      el.remove();
    }
  }

  function updateEraserPreview(screenPt) {
    if (canvasManager.currentTool === 'eraser') {
      const sizeScreen = canvasManager.currentWidth * canvasManager.zoom;
      cursorPreview.style.width = `${sizeScreen}px`;
      cursorPreview.style.height = `${sizeScreen}px`;
      cursorPreview.style.transform = `translate(${screenPt.x}px, ${screenPt.y}px) translate(-50%, -50%)`;
      cursorPreview.classList.add('active');
    } else {
      cursorPreview.classList.remove('active');
    }
  }

  function updateCursorPreviewVisibility() {
    if (canvasManager.currentTool !== 'eraser') {
      cursorPreview.classList.remove('active');
    }
  }

  colorPickerInput.addEventListener('input', (e) => {
    canvasManager.currentColor = e.target.value;
    if (canvasManager.currentTool === 'eraser') {
      setTool('brush');
    }
  });

  colorSwatchesContainer.addEventListener('click', (e) => {
    if (e.target.classList.contains('swatch')) {
      const selectedColor = e.target.getAttribute('data-color');
      canvasManager.currentColor = selectedColor;
      colorPickerInput.value = selectedColor;

      document.querySelectorAll('.swatch').forEach(s => s.classList.remove('active'));
      e.target.classList.add('active');

      if (canvasManager.currentTool === 'eraser') {
        setTool('brush');
      }
    }
  });

  strokeWidthInput.addEventListener('input', (e) => {
    const val = parseInt(e.target.value, 10);
    canvasManager.currentWidth = val;
    strokeWidthValDisplay.textContent = `${val}px`;
  });

  undoBtn.addEventListener('click', () => wsClient.sendUndo());
  redoBtn.addEventListener('click', () => wsClient.sendRedo());

  function showNameModal(isInitial = false) {
    nameModalInput.value = userName || '';
    nameModal.classList.remove('hidden');
    setTimeout(() => nameModalInput.focus(), 50);
  }

  function hideNameModal() {
    nameModal.classList.add('hidden');
  }

  function updateLocalNameDisplay(name) {
    userName = name;
    localStorage.setItem('canvas_user_name', userName);
    headerUserName.textContent = userName;
  }

  btnEditName.addEventListener('click', () => showNameModal(false));
  headerUserName.addEventListener('click', () => showNameModal(false));

  nameForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const newName = nameModalInput.value.trim();
    if (newName) {
      updateLocalNameDisplay(newName);
      hideNameModal();
      wsClient.sendUpdateName(newName);
    }
  });

  function updateUsersList(users) {
    if (!users) return;
    usersListContainer.innerHTML = '';
    remoteUsersMap.clear();

    for (const u of users) {
      remoteUsersMap.set(u.userId, u);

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

    renderRemoteCursors();
  }

  function renderRemoteCursors() {
    for (const [remoteUserId, worldPos] of remoteCursorPositions.entries()) {
      if (remoteUserId === userId) continue;

      const screenPt = canvasManager.worldToScreen(worldPos);
      const userMeta = remoteUsersMap.get(remoteUserId) || { name: remoteUserId.substr(0, 8), color: '#2563EB' };

      if (!cursorElements.has(remoteUserId)) {
        const cursorEl = document.createElement('div');
        cursorEl.className = 'remote-cursor';

        const pointerIcon = document.createElement('div');
        pointerIcon.className = 'cursor-pointer';
        pointerIcon.innerHTML = `
          <svg viewBox="0 0 24 24" width="18" height="18" fill="${userMeta.color}" stroke="#FFFFFF" stroke-width="1.5">
            <path d="M3 3l7 18 3-7 7-3L3 3z"/>
          </svg>
        `;

        const label = document.createElement('span');
        label.className = 'cursor-label';
        label.style.setProperty('--user-color', userMeta.color);
        label.textContent = userMeta.name;

        cursorEl.appendChild(pointerIcon);
        cursorEl.appendChild(label);
        cursorOverlay.appendChild(cursorEl);

        cursorElements.set(remoteUserId, cursorEl);
      }

      const el = cursorElements.get(remoteUserId);
      const label = el.querySelector('.cursor-label');
      if (label) {
        label.textContent = userMeta.name;
        label.style.setProperty('--user-color', userMeta.color);
      }

      el.style.transform = `translate(${screenPt.x}px, ${screenPt.y}px)`;
    }
  }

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

  window.addEventListener('resize', () => {
    canvasManager.setupCanvasDimensions();
    canvasManager.requestRedraw();
    renderRemoteCursors();
  });
});
