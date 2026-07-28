
class CanvasManager {
  constructor(canvasElement) {
    this.canvas = canvasElement;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: false });

    this.currentTool = 'brush';
    this.currentColor = '#000000';
    this.currentWidth = 4;

    this.panX = 0;
    this.panY = 0;
    this.zoom = 1.0;
    this.minZoom = 0.1;
    this.maxZoom = 5.0;

    this.userId = null;
    this.userColor = '#000000';

    this.activeStroke = null;
    this.remoteActiveStrokes = new Map(); // LOCAL: strokeId -> stroke

    this.strokeHistory = [];

    this.minPointDistance = 2.5;

    this.rafPending = false;

    this.setupCanvasDimensions();
  }

  setupCanvasDimensions() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;

    this.canvas.width = rect.width * dpr;
    this.canvas.height = rect.height * dpr;

    this.ctx.scale(dpr, dpr);
    this.dpr = dpr;

    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';
  }

  getCanvasPoint(event) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top
    };
  }

  screenToWorld(screenPt) {
    return {
      x: (screenPt.x - this.panX) / this.zoom,
      y: (screenPt.y - this.panY) / this.zoom
    };
  }

  worldToScreen(worldPt) {
    return {
      x: worldPt.x * this.zoom + this.panX,
      y: worldPt.y * this.zoom + this.panY
    };
  }

  getWorldPoint(event) {
    const screenPt = this.getCanvasPoint(event);
    return this.screenToWorld(screenPt);
  }

  zoomAtScreenPoint(screenPt, factor) {
    const newZoom = Math.min(this.maxZoom, Math.max(this.minZoom, this.zoom * factor));
    if (newZoom === this.zoom) return;

    const worldFocus = this.screenToWorld(screenPt);

    this.zoom = newZoom;

    this.panX = screenPt.x - worldFocus.x * this.zoom;
    this.panY = screenPt.y - worldFocus.y * this.zoom;

    this.requestRedraw();
  }

  panBy(dx, dy) {
    this.panY = Math.min(0, this.panY + dy);
    this.panX = 0;
    this.requestRedraw();
  }

  resetView() {
    this.panX = 0;
    this.panY = 0;
    this.zoom = 1.0;
    this.requestRedraw();
  }

  startStroke(worldPt) {
    const roundedPt = {
      x: Math.round(worldPt.x * 10) / 10,
      y: Math.round(worldPt.y * 10) / 10
    };

    const strokeId = `stroke_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
    this.activeStroke = {
      id: strokeId,
      type: 'stroke',
      userId: this.userId,
      tool: this.currentTool,
      color: this.currentTool === 'eraser' ? '#FFFFFF' : this.currentColor,
      width: this.currentWidth,
      points: [roundedPt],
      timestamp: Date.now()
    };

    this.requestRedraw();
    return this.activeStroke;
  }

  addPointToActiveStroke(worldPt) {
    if (!this.activeStroke) return null;

    const points = this.activeStroke.points;
    const lastPoint = points[points.length - 1];

    const dx = worldPt.x - lastPoint.x;
    const dy = worldPt.y - lastPoint.y;
    const distanceSq = dx * dx + dy * dy;

    if (distanceSq < this.minPointDistance * this.minPointDistance) {
      return null;
    }

    const roundedPt = {
      x: Math.round(worldPt.x * 10) / 10,
      y: Math.round(worldPt.y * 10) / 10
    };

    points.push(roundedPt);
    this.requestRedraw();
    return roundedPt;
  }

  endStroke() {
    if (!this.activeStroke) return null;
    const completedStroke = this.activeStroke;
    this.activeStroke = null;
    this.strokeHistory.push(completedStroke);
    this.requestRedraw();
    return completedStroke;
  }

  drawTextElement(element) {
    const { text, x, y, color, width, fontSize } = element;
    if (!text) return;

    const size = fontSize || Math.max(16, (width || 4) * 4);

    this.ctx.save();
    this.ctx.font = `${size}px Inter, -apple-system, BlinkMacSystemFont, sans-serif`;
    this.ctx.fillStyle = color || '#000000';
    this.ctx.textBaseline = 'top';

    const lines = text.split('\n');
    const lineHeight = size * 1.25;

    for (let i = 0; i < lines.length; i++) {
      this.ctx.fillText(lines[i], x, y + i * lineHeight);
    }

    this.ctx.restore();
  }

  drawElement(item) {
    if (!item) return;

    if (item.type === 'text') {
      this.drawTextElement(item);
      return;
    }

    const { color, width, points, tool } = item;
    if (!points || points.length === 0) return;

    this.ctx.save();
    this.ctx.lineWidth = width;
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';
    this.ctx.strokeStyle = tool === 'eraser' ? '#FFFFFF' : color;

    if (points.length === 1) {
      this.ctx.beginPath();
      this.ctx.arc(points[0].x, points[0].y, width / 2, 0, Math.PI * 2);
      this.ctx.fillStyle = tool === 'eraser' ? '#FFFFFF' : color;
      this.ctx.fill();
    } else {
      this.ctx.beginPath();
      this.ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i++) {
        this.ctx.lineTo(points[i].x, points[i].y);
      }
      this.ctx.stroke();
    }

    this.ctx.restore();
  }

  requestRedraw() {
    if (this.rafPending) return;
    this.rafPending = true;
    requestAnimationFrame(() => {
      this.rafPending = false;
      this.render();
    });
  }

  drawBackgroundGrid() {
    const width = this.canvas.width / this.dpr;
    const height = this.canvas.height / this.dpr;

    this.ctx.fillStyle = '#FFFFFF';
    this.ctx.fillRect(0, 0, width, height);
  }

  render() {
    this.drawBackgroundGrid();

    this.ctx.save();
    this.ctx.translate(this.panX, this.panY);
    this.ctx.scale(this.zoom, this.zoom);

    for (const item of this.strokeHistory) {
      this.drawElement(item);
    }

    for (const stroke of this.remoteActiveStrokes.values()) {
      this.drawElement(stroke);
    }

    if (this.activeStroke) {
      this.drawElement(this.activeStroke);
    }

    this.ctx.restore();
  }

  redrawFromHistory(history) {
    this.strokeHistory = history || [];
    this.requestRedraw();
  }

  handleRemoteStrokeStart(stroke) {
    this.remoteActiveStrokes.set(stroke.id, stroke);
    this.requestRedraw();
  }

  handleRemoteStrokeUpdate(strokeId, newPoints) {
    const remoteStroke = this.remoteActiveStrokes.get(strokeId);
    if (!remoteStroke) return;

    for (const pt of newPoints) {
      remoteStroke.points.push(pt);
    }
    this.requestRedraw();
  }

  handleRemoteStrokeEnd(stroke) {
    if (stroke && stroke.id) {
      this.remoteActiveStrokes.delete(stroke.id);
      this.strokeHistory.push(stroke);
      this.requestRedraw();
    }
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = CanvasManager;
}
