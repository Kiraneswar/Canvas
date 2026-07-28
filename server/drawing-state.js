
const fs = require('fs');
const path = require('path');

class DrawingState {
  constructor(roomId) {
    this.roomId = roomId;
    this.history = [];
    this.undoneStack = [];
  }

  addStroke(stroke) {
    if (!stroke || !stroke.points || stroke.points.length === 0) {
      return;
    }
    this.history.push(stroke);
    this.undoneStack = [];
  }

  updateActiveStroke(stroke) {
    const index = this.history.findIndex(s => s.id === stroke.id);
    if (index !== -1) {
      this.history[index] = stroke;
    } else {
      this.history.push(stroke);
    }
  }

  undo() {
    if (this.history.length === 0) {
      return null;
    }
    const undoneStroke = this.history.pop();
    this.undoneStack.push(undoneStroke);
    return undoneStroke;
  }

  redo() {
    if (this.undoneStack.length === 0) {
      return null;
    }
    const restoredStroke = this.undoneStack.pop();
    this.history.push(restoredStroke);
    return restoredStroke;
  }

  getHistory() {
    return this.history;
  }

  saveToDisk(storageDir) {
    try {
      if (!fs.existsSync(storageDir)) {
        fs.mkdirSync(storageDir, { recursive: true });
      }
      const filePath = path.join(storageDir, `${this.roomId}.json`);
      fs.writeFileSync(filePath, JSON.stringify({
        roomId: this.roomId,
        history: this.history,
        savedAt: new Date().toISOString()
      }, null, 2));
    } catch (err) {
      console.error(`Failed to save drawing state for room ${this.roomId}:`, err);
    }
  }

  loadFromDisk(storageDir) {
    try {
      const filePath = path.join(storageDir, `${this.roomId}.json`);
      if (fs.existsSync(filePath)) {
        const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        if (Array.isArray(data.history)) {
          this.history = data.history;
          console.log(`Loaded ${this.history.length} strokes from disk for room: ${this.roomId}`);
        }
      }
    } catch (err) {
      console.error(`Failed to load drawing state for room ${this.roomId}:`, err);
    }
  }
}

module.exports = DrawingState;
