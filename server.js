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

io.on('connection', (socket) => {
  console.log('Player joined:', socket.id);

  players[socket.id] = {
    id: socket.id,
    name: 'Player_' + socket.id.substring(0, 4),
    x: (Math.random() - 0.5) * 20,
    y: 1,
    z: (Math.random() - 0.5) * 20,
    ry: 0,
    hp: 100,
    score: 0,
    color: Math.floor(Math.random() * 0xffffff)
  };

  socket.emit('init', { id: socket.id, players });
  socket.broadcast.emit('playerJoined', players[socket.id]);

  socket.on('setName', (name) => {
    if (players[socket.id] && typeof name === 'string') {
      players[socket.id].name = name.trim().substring(0, 15) || 'Soldier';
      io.emit('updatePlayers', players);
    }
  });

  socket.on('move', (data) => {
    if (players[socket.id] && data) {
      players[socket.id].x = Number(data.x) || 0;
      players[socket.id].y = Number(data.y) || 1;
      players[socket.id].z = Number(data.z) || 0;
      players[socket.id].ry = Number(data.ry) || 0;
      socket.broadcast.emit('playerMoved', players[socket.id]);
    }
  });

  socket.on('shoot', (bulletData) => {
    if (!bulletData) return;
    socket.broadcast.emit('playerShot', {
      shooterId: socket.id,
      x: Number(bulletData.x) || 0,
      y: Number(bulletData.y) || 1.5,
      z: Number(bulletData.z) || 0,
      dx: Number(bulletData.dx) || 0,
      dy: Number(bulletData.dy) || 0,
      dz: Number(bulletData.dz) || -1
    });
  });

  socket.on('hit', (targetId) => {
    if (players[targetId] && players[socket.id] && targetId !== socket.id) {
      players[targetId].hp -= 25;
      if (players[targetId].hp <= 0) {
        players[targetId].hp = 100;
        players[targetId].x = (Math.random() - 0.5) * 20;
        players[targetId].z = (Math.random() - 0.5) * 20;
        players[socket.id].score += 1;
        io.emit('playerRespawned', players[targetId]);
      }
      io.emit('updatePlayers', players);
    }
  });

  socket.on('disconnect', () => {
    delete players[socket.id];
    io.emit('playerLeft', socket.id);
  });
});

const PORT = process.env.PORT || 3000;
http.listen(PORT, () => console.log('Eluvion running on port ' + PORT));
