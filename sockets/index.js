const { Server } = require('socket.io');
const logger = require('../config/logger');

let io = null;

function initSocket(httpServer, sessionMiddleware) {
  io = new Server(httpServer, {
    cors: { origin: false },
    pingTimeout: 30000,
    pingInterval: 25000,
  });

  // Share Express session with Socket.IO handshake for strict auth
  io.use((socket, next) => {
    sessionMiddleware(socket.request, {}, next);
  });

  io.use((socket, next) => {
    const sess = socket.request.session;
    if (!sess || !sess.userId) {
      return next(new Error('Unauthorized socket connection'));
    }
    socket.userId = sess.userId;
    socket.organizationId = sess.organizationId || null;
    socket.userRole = sess.userRole || null;
    return next();
  });

  io.on('connection', (socket) => {
    socket.join(`user:${socket.userId}`);
    if (socket.organizationId) {
      socket.join(`org:${socket.organizationId}`);
    }
    if (socket.userRole === 'super_admin') {
      socket.join('super_admin');
    }

    logger.debug('Socket connected', { userId: socket.userId, orgId: socket.organizationId });

    socket.on('disconnect', () => {
      logger.debug('Socket disconnected', { userId: socket.userId });
    });
  });

  return io;
}

function getIO() {
  return io;
}

function emitToUser(userId, event, payload) {
  if (io && userId) {
    io.to(`user:${userId}`).emit(event, payload);
  }
}

function emitToOrg(orgId, event, payload) {
  if (io && orgId) {
    io.to(`org:${orgId}`).emit(event, payload);
  }
}

module.exports = { initSocket, getIO, emitToUser, emitToOrg };
