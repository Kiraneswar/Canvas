
const DrawingState = require('./drawing-state');

const PALETTE = [
  '#FF3B30', // Red
  '#007AFF', // Blue
  '#34C759', // Green
  '#FF9500', // Orange
  '#AF52DE', // Purple
  '#FF2D55', // Pink
  '#5856D6', // Indigo
  '#00C7BE', // Teal
  '#FFCC00', // Yellow
  '#8E8E93'  // Slate Gray
];

class RoomManager {
  constructor(storageDir = null) {
    this.rooms = new Map();
    this.storageDir = storageDir;
  }

  getOrCreateRoom(roomId) {
    const id = roomId || 'default-room';
    if (!this.rooms.has(id)) {
      const state = new DrawingState(id);
      if (this.storageDir) {
        state.loadFromDisk(this.storageDir);
      }

      this.rooms.set(id, {
        id: id,
        drawingState: state,
        users: new Map(), // socketId -> { userId, name, color, socket }
        colorIndex: 0
      });
      console.log(`Created new room: ${id}`);
    }
    return this.rooms.get(id);
  }

  addUserToRoom(roomId, socket, userId, userName) {
    const room = this.getOrCreateRoom(roomId);
    
    const color = PALETTE[room.colorIndex % PALETTE.length];
    room.colorIndex++;

    const user = {
      userId: userId || `user_${Math.random().toString(36).substr(2, 9)}`,
      name: userName || `Artist ${room.users.size + 1}`,
      color: color,
      socketId: socket.id || userId,
      socket: socket
    };

    room.users.set(user.socketId, user);
    console.log(`User ${user.name} (${user.userId}) joined room: ${room.id} with color ${user.color}`);

    return { user, room };
  }

  removeUserFromRoom(roomId, socketId) {
    if (!this.rooms.has(roomId)) {
      return null;
    }

    const room = this.rooms.get(roomId);
    const user = room.users.get(socketId);

    if (user) {
      room.users.delete(socketId);
      console.log(`User ${user.name} left room: ${roomId}`);

      if (room.users.size === 0) {
        if (this.storageDir) {
          room.drawingState.saveToDisk(this.storageDir);
        }
        this.rooms.delete(roomId);
        console.log(`Room ${roomId} is empty. Cleaned up room resources.`);
      }

      return { user, remainingCount: room.users.size };
    }

    return null;
  }

  findRoomBySocketId(socketId) {
    for (const [roomId, room] of this.rooms.entries()) {
      if (room.users.has(socketId)) {
        return room;
      }
    }
    return null;
  }

  updateUserName(socketId, newName) {
    for (const room of this.rooms.values()) {
      if (room.users.has(socketId)) {
        const user = room.users.get(socketId);
        user.name = newName || user.name;
        return { user, room };
      }
    }
    return null;
  }

  getRoomUsersList(roomId) {
    if (!this.rooms.has(roomId)) return [];
    const room = this.rooms.get(roomId);
    const list = [];
    for (const u of room.users.values()) {
      list.push({
        userId: u.userId,
        name: u.name,
        color: u.color
      });
    }
    return list;
  }
}

module.exports = RoomManager;

