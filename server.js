const express = require('express');
const path = require('path');
const app = express();
const http = require('http').createServer(app);
const io = require('socket.io')(http);

const publicDir = path.join(__dirname, 'public');
app.use(express.static(publicDir));

app.get('/', (req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

const players = {};
const coins = [
  { id: 0, x: 0, z: -12, active: true },
  { id: 1, x: 12, z: 0, active: true },
  { id: 2, x: -12, z: 0, active: true },
  { id: 3, x: 0, z: 12, active: true }
];

const WEAPON_DAMAGE = {
  rifle: 25,
  blaster: 15,
  cannon: 50
};

io.on('connection', (socket) => {
  players[socket.id] = {
    id: socket.id,
    name: 'Player_' + socket.id.substring(0, 4),
    device: 'mobile',
    x: (Math.random() - 0.5) * 18,
    y: 1,
    z: (Math.random() - 0.5) * 18,
    ry: 0,
    hp: 100,
    score: 0,
    color: '#00ffcc',
    weapon: 'rifle',
    sliding: false
  };

  socket.emit('init', { id: socket.id, players, coins });
  socket.broadcast.emit('playerJoined', players[socket.id]);

  socket.on('joinGame', (info) => {
    const p = players[socket.id];
    if (!p || !info) return;
    p.name = String(info.name || 'Soldier').trim().substring(0, 15) || 'Soldier';
    p.device = info.device === 'pc' ? 'pc' : 'mobile';
    if (/^#[0-9a-fA-F]{6}$/.test(info.color)) {
      p.color = info.color;
    }
    io.emit('updatePlayers', players);
  });

  socket.on('move', (data) => {
    const p = players[socket.id];
    if (!p || !data) return;
    p.x = Number(data.x) || 0;
    p.y = Number(data.y) || 1;
    p.z = Number(data.z) || 0;
    p.ry = Number(data.ry) || 0;
    p.sliding = Boolean(data.sliding);
    p.weapon = ['rifle', 'blaster', 'cannon'].includes(data.weapon) ? data.weapon : 'rifle';
    socket.broadcast.emit('playerMoved', p);
  });

  socket.on('shoot', (bulletData) => {
    if (!bulletData) return;
    const weapon = ['rifle', 'blaster', 'cannon'].includes(bulletData.weapon) ? bulletData.weapon : 'rifle';
    socket.broadcast.emit('playerShot', {
      shooterId: socket.id,
      weapon,
      x: Number(bulletData.x) || 0,
      y: Number(bulletData.y) || 1.5,
      z: Number(bulletData.z) || 0,
      dx: Number(bulletData.dx) || 0,
      dy: Number(bulletData.dy) || 0,
      dz: Number(bulletData.dz) || -1
    });
  });

  socket.on('hit', (payload) => {
    const targetId = typeof payload === 'string' ? payload : payload?.targetId;
    const weapon = typeof payload === 'object' ? payload?.weapon : 'rifle';
    const dmg = WEAPON_DAMAGE[weapon] || 25;

    if (players[targetId] && players[socket.id] && targetId !== socket.id) {
      players[targetId].hp -= dmg;
      if (players[targetId].hp <= 0) {
        players[targetId].hp = 100;
        players[targetId].x = (Math.random() - 0.5) * 18;
        players[targetId].z = (Math.random() - 0.5) * 18;
        players[socket.id].score += 1;
        io.emit('playerRespawned', players[targetId]);
      }
      io.emit('updatePlayers', players);
    }
  });

  socket.on('pickupCoin', (coinId) => {
    const coin = coins.find(c => c.id === coinId);
    if (coin && coin.active) {
      coin.active = false;
      io.emit('coinTaken', { coinId, playerId: socket.id });
      setTimeout(() => {
        coin.active = true;
        io.emit('coinSpawned', coinId);
      }, 12000);
    }
  });

  socket.on('chat', (text) => {
    const p = players[socket.id];
    if (!p || typeof text !== 'string') return;
    const clean = text.trim().substring(0, 120);
    if (!clean) return;
    io.emit('chatMessage', { name: p.name, color: p.color, text: clean });
  });

  socket.on('disconnect', () => {
    delete players[socket.id];
    io.emit('playerLeft', socket.id);
  });
});

const PORT = process.env.PORT || 3000;
http.listen(PORT, () => console.log('Eluvion running on port ' + PORT));
