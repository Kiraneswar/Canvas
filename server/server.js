
const http = require('http');
const path = require('path');
const express = require('express');
const WebSocket = require('ws');
const RoomManager = require('./rooms');

const PORT = process.env.PORT || 3000;
const STORAGE_DIR = path.join(__dirname, '../storage');

const app = express();
const server = http.createServer(app);

app.use(express.static(path.join(__dirname, '../client')));

const roomManager = new RoomManager(STORAGE_DIR);

const wss = new WebSocket.Server({ server });

function sendJSON(ws, type, data = {}) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type, ...data }));
  }
}

function broadcastToRoom(roomId, type, data, excludeSocketId = null) {
  const room = roomManager.rooms.get(roomId);
  if (!room) return;

  const payload = JSON.stringify({ type, ...data });

  for (const [socketId, user] of room.users.entries()) {
    if (excludeSocketId && socketId === excludeSocketId) {
      continue; // Skip sender if requested
    }
    if (user.socket && user.socket.readyState === WebSocket.OPEN) {
      user.socket.send(payload);
    }
  }
}

let socketIdCounter = 0;

wss.on('connection', (ws) => {
  const socketId = `socket_${++socketIdCounter}`;
  ws.id = socketId;

  let currentRoomId = null;
  let currentUserId = null;

  console.log(`WebSocket client connected: ${socketId}`);

  ws.on('message', (messageRaw) => {
    try {
      const message = JSON.parse(messageRaw);
      const { type } = message;

      switch (type) {
        case 'join-room': {
          const { roomId, userId, userName } = message;
          currentRoomId = roomId || 'default-room';

          const { user, room } = roomManager.addUserToRoom(currentRoomId, ws, userId, userName);
          currentUserId = user.userId;

          sendJSON(ws, 'room:joined', {
            roomId: room.id,
            user: {
              userId: user.userId,
              name: user.name,
              color: user.color
            },
            history: room.drawingState.getHistory(),
            users: roomManager.getRoomUsersList(room.id)
          });

          broadcastToRoom(room.id, 'user:joined', {
            user: {
              userId: user.userId,
              name: user.name,
              color: user.color
            },
            users: roomManager.getRoomUsersList(room.id)
          }, ws.id);

          break;
        }

        case 'user:update-name': {
          const { userName } = message;
          const result = roomManager.updateUserName(ws.id, userName);
          if (result && result.room) {
            broadcastToRoom(result.room.id, 'user:joined', {
              user: {
                userId: result.user.userId,
                name: result.user.name,
                color: result.user.color
              },
              users: roomManager.getRoomUsersList(result.room.id)
            });
          }
          break;
        }

        case 'stroke:start': {
          if (!currentRoomId) return;
          broadcastToRoom(currentRoomId, 'stroke:start', {
            stroke: message.stroke
          }, ws.id);
          break;
        }

        case 'stroke:update': {
          if (!currentRoomId) return;
          broadcastToRoom(currentRoomId, 'stroke:update', {
            strokeId: message.strokeId,
            points: message.points
          }, ws.id);
          break;
        }

        case 'stroke:end': {
          if (!currentRoomId) return;
          const room = roomManager.rooms.get(currentRoomId);
          if (room && message.stroke) {
            room.drawingState.addStroke(message.stroke);

            broadcastToRoom(currentRoomId, 'stroke:end', {
              stroke: message.stroke
            }, ws.id);
          }
          break;
        }

        case 'cursor:move': {
          if (!currentRoomId) return;
          broadcastToRoom(currentRoomId, 'cursor:move', {
            userId: currentUserId,
            x: message.x,
            y: message.y
          }, ws.id);
          break;
        }

        case 'history:undo': {
          if (!currentRoomId) return;
          const room = roomManager.rooms.get(currentRoomId);
          if (room) {
            const undoneStroke = room.drawingState.undo();
            if (undoneStroke) {
              broadcastToRoom(currentRoomId, 'history:sync', {
                history: room.drawingState.getHistory()
              });
            }
          }
          break;
        }

        case 'history:redo': {
          if (!currentRoomId) return;
          const room = roomManager.rooms.get(currentRoomId);
          if (room) {
            const restoredStroke = room.drawingState.redo();
            if (restoredStroke) {
              broadcastToRoom(currentRoomId, 'history:sync', {
                history: room.drawingState.getHistory()
              });
            }
          }
          break;
        }

        default:
          console.warn(`Unknown WebSocket message type received: ${type}`);
      }
    } catch (err) {
      console.error('Error handling WebSocket message:', err);
    }
  });

  ws.on('close', () => {
    console.log(`WebSocket client disconnected: ${ws.id}`);
    if (currentRoomId) {
      const result = roomManager.removeUserFromRoom(currentRoomId, ws.id);
      if (result && result.user) {
        broadcastToRoom(currentRoomId, 'user:left', {
          userId: result.user.userId,
          users: roomManager.getRoomUsersList(currentRoomId)
        });
      }
    }
  });

  ws.on('error', (err) => {
    console.error(`WebSocket error on ${ws.id}:`, err);
  });
});

server.listen(PORT, () => {
  console.log(`====================================================`);
  console.log(`Collaborative Canvas Server running at: http://localhost:${PORT}`);
  console.log(`Open multiple browser tabs to test real-time drawing.`);
  console.log(`====================================================`);
});
