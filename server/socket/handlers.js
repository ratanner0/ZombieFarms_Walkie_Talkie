// socket/handlers.js
// All real-time logic lives here.
// Handles: user presence, PTT start/stop, audio streaming,
// channel routing, muting, and emergency mode.

const jwt    = require('jsonwebtoken');
const config = require('../config');

// Tracks everyone currently connected
// Key: socket.id
// Value: { userId, username, display_name, role, channel_id, isMuted, isTransmitting, transmitTimers[] }
const connectedUsers = new Map();

module.exports = function registerSocketHandlers(io) {

  io.on('connection', (socket) => {

    // ââ Step 1: Authenticate âââââââââââââââââââââââââââââââââ
    const token = socket.handshake.auth.token;
    let userInfo;

    try {
      userInfo = jwt.verify(token, config.JWT_SECRET);
    } catch (err) {
      console.log('[SOCKET] Rejected connection â invalid token');
      socket.emit('auth_error', { message: 'Invalid or expired token. Please log in again.' });
      socket.disconnect();
      return;
    }

    // Store connected user
    connectedUsers.set(socket.id, {
      socketId:       socket.id,
      userId:         userInfo.id,
      username:       userInfo.username,
      display_name:   userInfo.display_name,
      role:           userInfo.role,
      channel_id:     userInfo.channel_id,
      channel_name:   userInfo.channel_name,
      marker_number:  userInfo.marker_number,
      isMuted:        false,
      isTransmitting: false,
      transmitTimers: [],   // array so multiple channels don't clobber each other
    });

    // ââ Join socket.io rooms based on role âââââââââââââââââââ
    if (userInfo.role === 'staff') {
      if (!userInfo.channel_id) {
        console.log(`[SOCKET] WARNING: ${userInfo.username} has no channel_id â they won't receive any audio!`);
      } else {
        socket.join(`channel_${userInfo.channel_id}`);
        console.log(`[SOCKET] ${userInfo.username} joined channel_${userInfo.channel_id}`);
      }
    } else {
      // Management and admin join all channels
      socket.join('channel_1');
      socket.join('channel_2');
      socket.join('channel_3');
      socket.join('admin_monitor');
      console.log(`[SOCKET] ${userInfo.username} (${userInfo.role}) joined all channels + admin_monitor`);
    }

    console.log(`[SOCKET] Connected: ${userInfo.username} (${userInfo.role})`);
    broadcastUserList(io);

    // ââ PTT Start ââââââââââââââââââââââââââââââââââââââââââââ
    socket.on('ptt_start', ({ target_channel } = {}) => {
      const user = connectedUsers.get(socket.id);
      if (!user || user.isMuted) return;

      // Ignore duplicate ptt_start if already transmitting (prevents multiple timers)
      if (user.isTransmitting) return;

      user.isTransmitting = true;

      const channelId = target_channel || user.channel_id;
      const isMultiChannel = (user.role === 'admin' || user.role === 'management') && !user.channel_id;

      // Remember what channel this transmission is on so endTransmission can
      // send the correct channel_id — null channel_id causes ghost indicators on clients
      user.transmittingOnChannel = isMultiChannel ? null : channelId;

      console.log(`[PTT] ${user.display_name} started transmitting on channel ${isMultiChannel ? 'ALL' : channelId}`);

      const speakingPayload = {
        userId:        user.userId,
        username:      user.username,
        display_name:  user.display_name,
        marker_number: user.marker_number,
      };

      if (isMultiChannel) {
        // Broadcast user_speaking to all three channel rooms.
        // Admin/management are members of all three rooms so they will receive
        // all three events automatically — no separate admin_monitor emit needed,
        // and sending channel_id: null would break setChannelSpeaking on the desktop.
        [1, 2, 3].forEach(ch => {
          io.to(`channel_${ch}`).emit('user_speaking', { ...speakingPayload, channel_id: ch });
        });
      } else {
        io.to(`channel_${channelId}`).emit('user_speaking', { ...speakingPayload, channel_id: channelId });
        io.to('admin_monitor').emit('user_speaking', { ...speakingPayload, channel_id: channelId });
      }

      // Single auto-cut timer — ptt_start is now only ever emitted once per
      // transmission so there is no risk of multiple stacked timers
      const timer = setTimeout(() => {
        console.log(`[SOCKET] Auto-cut: ${user.username} exceeded ${config.MAX_TRANSMISSION_SECONDS}s`);
        socket.emit('transmission_timeout', {
          message: `Transmission automatically ended after ${config.MAX_TRANSMISSION_SECONDS} seconds.`,
        });
        endTransmission(io, socket, user);
      }, config.MAX_TRANSMISSION_SECONDS * 1000);

      user.transmitTimers.push(timer);

      broadcastUserList(io);
    });

    // ââ Audio Chunk ââââââââââââââââââââââââââââââââââââââââââ
    // Routes encoded audio to correct channel + admin monitors
    socket.on('audio_chunk', ({ channel_id, audio_data, mime_type }) => {
      const user = connectedUsers.get(socket.id);
      if (!user || user.isMuted) return;

      // Auto-set transmitting if chunks arrive before ptt_start
      // (race condition on mobile where the chunk can beat the ptt_start event)
      if (!user.isTransmitting) {
        console.log(`[DEBUG] audio_chunk arrived before ptt_start for ${user.username} â auto-setting transmitting`);
        user.isTransmitting = true;
      }

      console.log(`[DEBUG] audio_chunk received from ${user.username}, channel: ${channel_id}, size: ${audio_data?.length}`);

      // Log room membership to help debug routing issues
      const targetRoom = io.sockets.adapter.rooms.get(`channel_${channel_id}`);
      console.log(`[DEBUG] Sockets in channel_${channel_id}:`, targetRoom ? Array.from(targetRoom) : 'EMPTY â nobody in this room!');

      const payload = {
        userId:        user.userId,
        username:      user.username,
        display_name:  user.display_name,
        channel_id,
        audio_data,
        mime_type,
        marker_number: user.marker_number,
      };

      // Send to all channel members except the sender
      socket.to(`channel_${channel_id}`).emit('audio_chunk', payload);

      // Send to admin_monitor room members ONLY if they are NOT already
      // in the channel room â prevents admins receiving the same chunk twice
      for (const [sid, u] of connectedUsers) {
        if (sid === socket.id) continue;  // skip sender
        if (u.role === 'admin' || u.role === 'management') {
          const adminSocket = io.sockets.sockets.get(sid);
          if (adminSocket && !adminSocket.rooms.has(`channel_${channel_id}`)) {
            adminSocket.emit('audio_chunk', payload);
          }
        }
      }
    });

    // ââ PTT Stop âââââââââââââââââââââââââââââââââââââââââââââ
    socket.on('ptt_stop', () => {
      const user = connectedUsers.get(socket.id);
      if (!user) return;
      endTransmission(io, socket, user);
    });

    // ââ Admin: Mute All Staff âââââââââââââââââââââââââââââââââ
    socket.on('admin_mute_all', () => {
      const requestingUser = connectedUsers.get(socket.id);
      if (!requestingUser || requestingUser.role !== 'admin') return;

      for (const [sid, u] of connectedUsers) {
        if (u.role === 'staff') {
          u.isMuted = true;
          if (u.isTransmitting) {
            endTransmission(io, io.sockets.sockets.get(sid), u);
          }
          io.to(sid).emit('you_are_muted', { muted: true });
        }
      }
      console.log(`[ADMIN] ${requestingUser.username} triggered EMERGENCY MUTE ALL`);
      broadcastUserList(io);
    });

    // ââ Admin: Unmute All ââââââââââââââââââââââââââââââââââââ
    socket.on('admin_unmute_all', () => {
      const requestingUser = connectedUsers.get(socket.id);
      if (!requestingUser || requestingUser.role !== 'admin') return;

      for (const [sid, u] of connectedUsers) {
        u.isMuted = false;
        io.to(sid).emit('you_are_muted', { muted: false });
      }
      console.log(`[ADMIN] ${requestingUser.username} unmuted ALL users`);
      broadcastUserList(io);
    });

    // ââ Admin: Mute Individual User ââââââââââââââââââââââââââ
    socket.on('admin_mute_user', ({ target_user_id }) => {
      const requestingUser = connectedUsers.get(socket.id);
      if (!requestingUser || requestingUser.role !== 'admin') return;

      for (const [sid, u] of connectedUsers) {
        if (u.userId === target_user_id) {
          u.isMuted = true;
          if (u.isTransmitting) {
            endTransmission(io, io.sockets.sockets.get(sid), u);
          }
          io.to(sid).emit('you_are_muted', { muted: true });
          console.log(`[ADMIN] ${requestingUser.username} muted ${u.username}`);
        }
      }
      broadcastUserList(io);
    });

    // ââ Admin: Unmute Individual User ââââââââââââââââââââââââ
    socket.on('admin_unmute_user', ({ target_user_id }) => {
      const requestingUser = connectedUsers.get(socket.id);
      if (!requestingUser || requestingUser.role !== 'admin') return;

      for (const [sid, u] of connectedUsers) {
        if (u.userId === target_user_id) {
          u.isMuted = false;
          io.to(sid).emit('you_are_muted', { muted: false });
          console.log(`[ADMIN] ${requestingUser.username} unmuted ${u.username}`);
        }
      }
      broadcastUserList(io);
    });

    // ââ Disconnect âââââââââââââââââââââââââââââââââââââââââââ
    socket.on('disconnect', () => {
      const user = connectedUsers.get(socket.id);
      if (user) {
        console.log(`[SOCKET] Disconnected: ${user.username}`);
        // Clear ALL pending auto-cut timers
        user.transmitTimers.forEach(t => clearTimeout(t));
        user.transmitTimers = [];
        connectedUsers.delete(socket.id);
        broadcastUserList(io);
      }
    });

  }); // end io.on('connection')

}; // end registerSocketHandlers


// ââ Helper: End a transmission cleanly ââââââââââââââââââââââ
function endTransmission(io, socket, user) {
  if (!user.isTransmitting) return;
  user.isTransmitting = false;

  // Clear ALL pending auto-cut timers
  user.transmitTimers.forEach(t => clearTimeout(t));
  user.transmitTimers = [];

  console.log(`[PTT] ${user.display_name} stopped transmitting`);

  // Use transmittingOnChannel (set in ptt_start) rather than user.channel_id.
  // Management/admin have channel_id: null so sending that would leave ghost
  // "speaking" indicators on every client that keyed off the channel_id.
  const stoppedChannel = user.transmittingOnChannel ?? user.channel_id ?? null;
  user.transmittingOnChannel = undefined;

  io.emit('user_stopped_speaking', {
    userId:     user.userId,
    username:   user.username,
    channel_id: stoppedChannel,
  });

  broadcastUserList(io);
}

// ââ Helper: Broadcast user list to all clients âââââââââââââââ
function broadcastUserList(io) {
  const userList = Array.from(connectedUsers.values()).map(u => ({
    userId:         u.userId,
    username:       u.username,
    display_name:   u.display_name,
    role:           u.role,
    channel_id:     u.channel_id,
    channel_name:   u.channel_name,
    marker_number:  u.marker_number,
    isMuted:        u.isMuted,
    isTransmitting: u.isTransmitting,
    online:         true,
  }));

  io.emit('user_list_update', { users: userList });
}