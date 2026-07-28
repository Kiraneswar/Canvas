
class CanvasManager {
  constructor(canvasElement) {
    this.canvas = canvasElement;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: false });

    this.currentTool = 'brush'; // 'brush' | 'eraser'
    this.currentColor = '#000000';
    this.currentWidth = 4;

    this.userId = null;
    this.userColor = '#000000';

    this.activeStroke = null;

    this.remoteActiveStrokes = new Map();

    this.strokeHistory = [];

    this.minPointDistance = 3;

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

  startStroke(point) {
    const strokeId = `stroke_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
    this.activeStroke = {
      id: strokeId,
      userId: this.userId,
      tool: this.currentTool,
      color: this.currentTool === 'eraser' ? '#FFFFFF' : this.currentColor,
      width: this.currentWidth,
      points: [point],
      timestamp: Date.now()
    };

    this.drawSegment(
      this.activeStroke.color,
      this.activeStroke.width,
      point,
      point,
      this.activeStroke.tool
    );

    return this.activeStroke;
  }

  addPointToActiveStroke(point) {
    if (!this.activeStroke) return null;

    const points = this.activeStroke.points;
    const lastPoint = points[points.length - 1];

    const dx = point.x - lastPoint.x;
    const dy = point.y - lastPoint.y;
    const distanceSq = dx * dx + dy * dy;

    if (distanceSq < this.minPointDistance * this.minPointDistance) {
      return null;
    }

    points.push(point);

    this.drawSegment(
      this.activeStroke.color,
      this.activeStroke.width,
      lastPoint,
      point,
      this.activeStroke.tool
    );

    return point;
  }

  endStroke() {
    if (!this.activeStroke) return null;
    const completedStroke = this.activeStroke;
    this.activeStroke = null;
    return completedStroke;
  }

  drawSegment(color, width, p1, p2, tool = 'brush') {
    this.ctx.save();
    this.ctx.lineWidth = width;
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';

    if (tool === 'eraser') {
      this.ctx.strokeStyle = '#FFFFFF';
    } else {
      this.ctx.strokeStyle = color;
    }

    this.ctx.beginPath();
    this.ctx.moveTo(p1.x, p1.y);
    this.ctx.lineTo(p2.x, p2.y);
    this.ctx.stroke();
    this.ctx.restore();
  }

  drawFullStroke(stroke) {
    if (!stroke || !stroke.points || stroke.points.length === 0) return;

    const { color, width, points, tool } = stroke;

    if (points.length === 1) {
      this.drawSegment(color, width, points[0], points[0], tool);
      return;
    }

    this.ctx.save();
    this.ctx.lineWidth = width;
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';
    this.ctx.strokeStyle = tool === 'eraser' ? '#FFFFFF' : color;

    this.ctx.beginPath();
    this.ctx.moveTo(points[0].x, points[0].y);

    for (let i = 1; i < points.length; i++) {
      this.ctx.lineTo(points[i].x, points[i].y);
    }
    this.ctx.stroke();
    this.ctx.restore();
  }

  redrawFromHistory(history) {
    this.strokeHistory = history || [];
    this.clearCanvas();

    for (const stroke of this.strokeHistory) {
      this.drawFullStroke(stroke);
    }
  }

  clearCanvas() {
    this.ctx.save();
    this.ctx.fillStyle = '#FFFFFF';
    this.ctx.fillRect(0, 0, this.canvas.width / this.dpr, this.canvas.height / this.dpr);
    this.ctx.restore();
  }

  handleRemoteStrokeStart(stroke) {
    this.remoteActiveStrokes.set(stroke.id, stroke);
    if (stroke.points && stroke.points.length > 0) {
      this.drawSegment(stroke.color, stroke.width, stroke.points[0], stroke.points[0], stroke.tool);
    }
  }

  handleRemoteStrokeUpdate(strokeId, newPoints) {
    const remoteStroke = this.remoteActiveStrokes.get(strokeId);
    if (!remoteStroke) return;

    const oldPoints = remoteStroke.points;
    const lastPoint = oldPoints[oldPoints.length - 1];

    for (const pt of newPoints) {
      remoteStroke.points.push(pt);
    }

    if (lastPoint && newPoints.length > 0) {
      this.drawSegment(
        remoteStroke.color,
        remoteStroke.width,
        lastPoint,
        newPoints[newPoints.length - 1],
        remoteStroke.tool
      );
    }
  }

  handleRemoteStrokeEnd(stroke) {
    if (stroke && stroke.id) {
      this.remoteActiveStrokes.delete(stroke.id);
      this.strokeHistory.push(stroke);
    }
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = CanvasManager;
}
