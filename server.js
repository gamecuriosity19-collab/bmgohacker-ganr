const express = require('express');
const path = require('path');
const cors = require('cors');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

const publicDir = path.join(__dirname, 'public');
app.use(express.static(publicDir));

const BOT_SECRET = process.env.BOT_SECRET || 'eluvion-secret';
const DISCORD_WEBHOOK_URL = process.env.DISCORD_WEBHOOK_URL || '';

const rooms = new Map();
const WEAPON_DAMAGE = { rifle: 25, blaster: 15, cannon: 50 };
const WIN_KILLS = 5;

function getOrCreateRoom(code, size = 2) {
  const cleanCode = String(code || 'LOBBY').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 12) || 'LOBBY';
  if (!rooms.has(cleanCode)) {
    rooms.set(cleanCode, {
      code: cleanCode,
      size: Math.max(2, Math.min(16, Number(size) || 2)),
      players: {},
      started: false,
      winner: null,
      coins: [
        { id: 0, x: 0, z: -12, active: true },
        { id: 1, x: 12, z: 0, active: true },
        { id: 2, x: -12, z: 0, active: true },
        { id: 3, x: 0, z: 12, active: true }
      ]
    });
  }
  return rooms.get(cleanCode);
}

async function notifyDiscordWinner(room, winner) {
  if (!DISCORD_WEBHOOK_URL) return;
  try {
    await fetch(DISCORD_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: `🏆 **ELUVION WINNER!** **${winner.name}** won room **${room.code}** (${winner.score} kills)!`
      })
    });
  } catch (e) {
    console.error('Webhook error:', e.message);
  }
}

// Bot API: Create Room
app.post('/api/rooms', (req, res) => {
  if (req.headers['x-bot-secret'] !== BOT_SECRET) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const { code, size } = req.body || {};
  const room = getOrCreateRoom(code, size);
  res.json({
    code: room.code,
    size: room.size,
    online: Object.keys(room.players).length
  });
});

// Bot API: Room Status
app.get('/api/rooms/:code', (req, res) => {
  const code = String(req.params.code || '').toUpperCase();
  const room = rooms.get(code);
  if (!room) return res.status(404).json({ error: 'Room not found' });
  res.json({
    code: room.code,
    size: room.size,
    online: Object.keys(room.players).length,
    started: room.started,
    winner: room.winner
  });
});

app.get('/', (req, res) => res.sendFile(path.join(publicDir, 'index.html')));

io.on('connection', (socket) => {
  let currentRoomCode = 'LOBBY';

  socket.on('joinRoom', (payload = {}) => {
    const room = getOrCreateRoom(payload.room || 'LOBBY', payload.size || 2);
    currentRoomCode = room.code;
    socket.join(room.code);

    const onlineCount = Object.keys(room.players).length;
    if (onlineCount >= room.size) {
      socket.emit('roomFull', { code: room.code, size: room.size });
      return;
    }

    room.players[socket.id] = {
      id: socket.id,
      name: String(payload.name || 'Soldier').trim().slice(0, 15) || 'Soldier',
      device: payload.device === 'pc' ? 'pc' : 'mobile',
      weapon: ['rifle', 'blaster', 'cannon'].includes(payload.weapon) ? payload.weapon : 'rifle',
      skin: /^#[0-9a-fA-F]{6}$/.test(payload.skin) ? payload.skin : '#00ffcc',
      x: (Math.random() - 0.5) * 18,
      y: 1,
      z: (Math.random() - 0.5) * 18,
      ry: 0,
      hp: 100,
      score: 0,
      sliding: false
    };

    const countNow = Object.keys(room.players).length;
    if (countNow >= room.size && !room.winner) {
      room.started = true;
    }

    socket.emit('init', {
      id: socket.id,
      room: { code: room.code, size: room.size, started: room.started, winner: room.winner },
      players: room.players,
      coins: room.coins
    });

    io.to(room.code).emit('lobbyUpdate', {
      code: room.code,
      online: countNow,
      size: room.size,
      started: room.started,
      players: room.players
    });
  });

  socket.on('move', (data) => {
    const room = rooms.get(currentRoomCode);
    const p = room?.players[socket.id];
    if (!p || !data) return;
    p.x = Number(data.x) || 0;
    p.y = Number(data.y) || 1;
    p.z = Number(data.z) || 0;
    p.ry = Number(data.ry) || 0;
    p.sliding = Boolean(data.sliding);
    socket.to(room.code).emit('playerMoved', p);
  });

  socket.on('shoot', (b) => {
    const room = rooms.get(currentRoomCode);
    if (!room || !room.started || room.winner || !b) return;
    socket.to(room.code).emit('playerShot', { shooterId: socket.id, ...b });
  });

  socket.on('hit', ({ targetId, weapon }) => {
    const room = rooms.get(currentRoomCode);
    if (!room || !room.started || room.winner) return;
    const attacker = room.players[socket.id];
    const target = room.players[targetId];
    if (!attacker || !target || targetId === socket.id) return;

    target.hp -= WEAPON_DAMAGE[weapon] || 25;
    if (target.hp <= 0) {
      target.hp = 100;
      target.x = (Math.random() - 0.5) * 18;
      target.z = (Math.random() - 0.5) * 18;
      attacker.score += 1;

      if (attacker.score >= WIN_KILLS) {
        room.winner = { id: attacker.id, name: attacker.name, score: attacker.score, skin: attacker.skin };
        io.to(room.code).emit('matchWinner', room.winner);
        notifyDiscordWinner(room, room.winner);
      }
    }

    io.to(room.code).emit('lobbyUpdate', {
      code: room.code,
      online: Object.keys(room.players).length,
      size: room.size,
      started: room.started,
      players: room.players
    });
  });

  socket.on('pickupCoin', (coinId) => {
    const room = rooms.get(currentRoomCode);
    const coin = room?.coins.find(c => c.id === coinId);
    if (!coin || !coin.active) return;
    coin.active = false;
    io.to(room.code).emit('coinTaken', { coinId, playerId: socket.id });
    setTimeout(() => {
      coin.active = true;
      io.to(room.code).emit('coinSpawned', coinId);
    }, 12000);
  });

  socket.on('chat', (text) => {
    const room = rooms.get(currentRoomCode);
    const p = room?.players[socket.id];
    if (!p || typeof text !== 'string') return;
    const clean = text.trim().slice(0, 120);
    if (clean) io.to(room.code).emit('chatMessage', { name: p.name, skin: p.skin, text: clean });
  });

  socket.on('disconnect', () => {
    const room = rooms.get(currentRoomCode);
    if (!room) return;
    delete room.players[socket.id];
    io.to(room.code).emit('playerLeft', socket.id);
    io.to(room.code).emit('lobbyUpdate', {
      code: room.code,
      online: Object.keys(room.players).length,
      size: room.size,
      started: room.started,
      players: room.players
    });
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Eluvion v2 running on ' + PORT));
