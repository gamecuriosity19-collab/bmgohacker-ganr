const express = require('express');
const app = express();
const http = require('http').createServer(app);
const io = require('socket.io')(http);

app.use(express.static('public'));

const players = {};

io.on('connection', (socket) => {
  console.log('Player joined:', socket.id);

  // Create new player at random spot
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
    if (players[socket.id] && name) {
      players[socket.id].name = name.substring(0, 15);
      io.emit('updatePlayers', players);
    }
  });

  socket.on('move', (data) => {
    if (players[socket.id]) {
      players[socket.id].x = data.x;
      players[socket.id].y = data.y;
      players[socket.id].z = data.z;
      players[socket.id].ry = data.ry;
      socket.broadcast.emit('playerMoved', players[socket.id]);
    }
  });

  socket.on('shoot', (bulletData) => {
    socket.broadcast.emit('playerShot', {
      shooterId: socket.id,
      ...bulletData
    });
  });

  socket.on('hit', (targetId) => {
    if (players[targetId] && players[socket.id]) {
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
