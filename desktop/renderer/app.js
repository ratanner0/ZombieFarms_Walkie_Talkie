// renderer/app.js
// Main logic for the admin console.
// Handles socket connection, audio engine wiring, PTT, and UI updates.

// io is injected via preload.js as window.io
const io = window.io;

// ── Get saved login info ─────────────────────────────────────
const serverAddress = localStorage.getItem('serverAddress') || 'localhost';
const token         = localStorage.getItem('authToken');
const currentUser   = JSON.parse(localStorage.getItem('currentUser') || '{}');

if (!token) window.electronAPI.navigate('login');

document.getElementById('adminName').textContent = currentUser.display_name || '';

// ── Connect to server ────────────────────────────────────────
const socket = io(`http://${serverAddress}:3000`, {
  auth: { token },
  reconnectionAttempts: 10,
  reconnectionDelay: 2000,
});

// ── Connection status ────────────────────────────────────────
const statusBadge = document.getElementById('connectionStatus');

socket.on('connect', () => {
  statusBadge.textContent = 'Connected';
  statusBadge.className   = 'status-badge status-connected';
});

socket.on('disconnect', () => {
  statusBadge.textContent = 'Disconnected';
  statusBadge.className   = 'status-badge status-error';
});

socket.on('connect_error', () => {
  statusBadge.textContent = 'Connection Error';
  statusBadge.className   = 'status-badge status-error';
});

socket.on('auth_error', () => {
  localStorage.removeItem('authToken');
  window.electronAPI.navigate('login');
});

// ── Audio Engine Setup ───────────────────────────────────────
const audioStatusLabel = document.getElementById('audioStatus');
const pttControls      = document.getElementById('pttControls');
const pttBtn           = document.getElementById('pttBtn');
const pttChannelSelect = document.getElementById('pttChannel');
const monitorMuteBtn   = document.getElementById('monitorMuteBtn');

let monitorMuted = false;

// Initialize microphone when user first clicks anywhere
// (browsers/Electron require a user gesture before audio starts)
async function initAudio() {
  audioStatusLabel.textContent = '🎙️ Requesting microphone access...';
  const success = await window.audioEngine.init();

  if (success) {
    await window.audioEngine.resume();
    audioStatusLabel.classList.add('hidden');
    pttControls.classList.remove('hidden');

    // Wire up audio chunk callback — send over socket.
    // FIX: Attach a unique chunk_id to every transmission so that
    // receivers who are in multiple channel rooms only play it once.
    window.audioEngine.onAudioChunk = ({ channel_id, audio_data, mime_type }) => {
      const selected = pttChannelSelect.value;
      const chunkId  = `${socket.id}_${Date.now()}`;   // unique per transmission

      if (selected === 'all') {
        [1, 2, 3].forEach(ch => {
          socket.emit('audio_chunk', { channel_id: ch, audio_data, mime_type, chunk_id: chunkId });
        });
      } else {
        socket.emit('audio_chunk', { channel_id, audio_data, mime_type, chunk_id: chunkId });
      }
    };

    window.audioEngine.onTransmitStart = (channelId) => {
      pttBtn.classList.add('ptt-active');
      pttBtn.textContent = '🔴 Transmitting...';
    };

    window.audioEngine.onTransmitStop = () => {
      pttBtn.classList.remove('ptt-active');
      pttBtn.textContent = '🎙️ Hold to Talk';
    };

  } else {
    audioStatusLabel.textContent =
      '⚠️ Microphone unavailable — check permissions';
  }

  // Remove the one-time listener
  document.removeEventListener('click', initAudio);
}

document.addEventListener('click', initAudio, { once: true });

// ── PTT Button — mouse (desktop) ────────────────────────────
pttBtn.addEventListener('mousedown', () => {
  const selected = pttChannelSelect.value;

  if (selected === 'all') {
    // Emit ptt_start ONCE — the server only needs one to mark the user as
    // transmitting. Sending three would create three independent auto-cut
    // timers and three user_speaking events, making the admin appear stuck
    // speaking even after they release PTT.
    socket.emit('ptt_start', { target_channel: 1 });
    window.audioEngine.startTransmit(1); // records once; onAudioChunk fans out to all channels
  } else {
    const channelId = parseInt(selected);
    socket.emit('ptt_start', { target_channel: channelId });
    window.audioEngine.startTransmit(channelId);
  }
});

pttBtn.addEventListener('mouseup',    stopTransmit);
pttBtn.addEventListener('mouseleave', stopTransmit);

function stopTransmit() {
  if (!window.audioEngine.isTransmitting) return;
  window.audioEngine.stopTransmit();
  socket.emit('ptt_stop');
}

// ── Monitor Mute Button ──────────────────────────────────────
monitorMuteBtn.addEventListener('click', () => {
  monitorMuted = !monitorMuted;
  window.audioEngine.setMonitorMute(monitorMuted);
  monitorMuteBtn.textContent = monitorMuted ? '🔇 Monitor Off' : '🔊 Monitor On';
  monitorMuteBtn.classList.toggle('btn-muted', monitorMuted);
});

// ── Incoming Audio ───────────────────────────────────────────
// FIX: Deduplicate incoming audio using chunk_id.
// Admin desktop users are in all three channel rooms, so a broadcast on
// "all channels" arrives three times. We track recently-seen IDs and skip
// any chunk we've already queued for playback.
const recentChunkIds = new Set();

socket.on('audio_chunk', ({ userId, audio_data, mime_type, channel_id, chunk_id }) => {
  if (chunk_id) {
    if (recentChunkIds.has(chunk_id)) {
      console.log(`[AUDIO] Duplicate chunk_id ${chunk_id} ignored (channel ${channel_id})`);
      return;
    }
    // Remember this ID for 5 s then discard to prevent unbounded growth
    recentChunkIds.add(chunk_id);
    setTimeout(() => recentChunkIds.delete(chunk_id), 5000);
  }

  window.audioEngine.playChunk(userId, audio_data);
});

// ── Speaking Indicators ──────────────────────────────────────
socket.on('user_speaking', ({ userId, display_name, channel_id }) => {
  setUserSpeaking(userId, true);
  if (channel_id != null) {
    setChannelSpeaking(channel_id, display_name, true);
  } else {
    // Fallback: null channel_id means a multi-channel broadcast — light up all panels
    [1, 2, 3].forEach(ch => setChannelSpeaking(ch, display_name, true));
  }
});

socket.on('user_stopped_speaking', ({ userId, channel_id }) => {
  window.audioEngine.clearUserQueue(userId);
  setUserSpeaking(userId, false);

  if (channel_id != null) {
    // Staff on a single channel — clear just that channel
    setChannelSpeaking(channel_id, null, false);
  } else {
    // Management/admin have no channel_id — clear all three channel
    // indicators so no ghost "speaking" state is left on screen
    [1, 2, 3].forEach(ch => setChannelSpeaking(ch, null, false));
  }
});

// ── User List ────────────────────────────────────────────────
socket.on('user_list_update', ({ users }) => renderUserList(users));

function renderUserList(users) {
  const container = document.getElementById('userList');

  const sorted = [...users].sort((a, b) => {
    if (a.isTransmitting && !b.isTransmitting) return -1;
    if (!a.isTransmitting && b.isTransmitting) return 1;
    if (a.online && !b.online) return -1;
    if (!a.online && b.online) return 1;
    return a.display_name.localeCompare(b.display_name);
  });

  const onlineCount = users.filter(u => u.online).length;
  document.getElementById('onlineCount').textContent = `${onlineCount} online`;

  if (sorted.length === 0) {
    container.innerHTML =
      '<div class="user-list-empty">No users connected yet.</div>';
    return;
  }

  container.innerHTML = sorted.map(user => {
    const initials = user.display_name
      .split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);

    const isSpeaking = user.isTransmitting;
    const isMuted    = user.isMuted;
    const isOnline   = user.online;

    let cardClass = 'user-card';
    if (isSpeaking)     cardClass += ' speaking';
    else if (!isOnline) cardClass += ' offline';
    else if (isMuted)   cardClass += ' muted';

    let badgeClass, badgeText;
    if (isSpeaking)    { badgeClass = 'badge-speaking'; badgeText = '🎙 Speaking'; }
    else if (isMuted)  { badgeClass = 'badge-muted';    badgeText = '🔇 Muted';    }
    else if (isOnline) { badgeClass = 'badge-online';   badgeText = '● Online';    }
    else               { badgeClass = 'badge-offline';  badgeText = '○ Offline';   }

    const muteBtn = isOnline && !isMuted
      ? `<button class="btn btn-mute"
           onclick="muteUser(${user.userId})">Mute</button>` : '';
    const unmuteBtn = isMuted
      ? `<button class="btn btn-unmute"
           onclick="unmuteUser(${user.userId})">Unmute</button>` : '';

    return `
      <div class="${cardClass}" data-user-id="${user.userId}" data-marker="${user.marker_number ?? ''}">
        <div class="user-avatar ${isSpeaking ? 'speaking' : ''}">${initials}</div>
        <div class="user-info">
          <div class="user-name">${user.display_name}</div>
          <div class="user-meta">
            ${user.channel_name || 'No channel'} ·
            ${user.role.charAt(0).toUpperCase() + user.role.slice(1)}
          </div>
        </div>
        <span class="user-status-badge ${badgeClass}">${badgeText}</span>
        <div class="user-actions">${muteBtn}${unmuteBtn}</div>
      </div>`;
  }).join('');
}

// ── Admin Controls ───────────────────────────────────────────
document.getElementById('emergencyBtn').addEventListener('click', () => {
  if (!confirm('Mute ALL staff? Only use in emergencies.')) return;
  socket.emit('admin_mute_all');
  document.getElementById('emergencyBtn').classList.add('hidden');
  document.getElementById('unmuteAllBtn').classList.remove('hidden');
});

document.getElementById('unmuteAllBtn').addEventListener('click', () => {
  socket.emit('admin_unmute_all');
  document.getElementById('unmuteAllBtn').classList.add('hidden');
  document.getElementById('emergencyBtn').classList.remove('hidden');
});

document.getElementById('logoutBtn').addEventListener('click', () => {
  if (confirm('Log out of Zombie Farms Staff Communications?')) {
    localStorage.removeItem('authToken');
    localStorage.removeItem('currentUser');
    socket.disconnect();
    window.electronAPI.navigate('login');
  }
});

function muteUser(userId) {
  socket.emit('admin_mute_user', { target_user_id: userId });
}

function unmuteUser(userId) {
  socket.emit('admin_unmute_user', { target_user_id: userId });
}

// ── Speaking indicator helpers ───────────────────────────────
function setUserSpeaking(userId, speaking) {
  const card   = document.querySelector(`[data-user-id="${userId}"]`);
  const avatar = card?.querySelector('.user-avatar');
  const badge  = card?.querySelector('.user-status-badge');
  if (!card) return;

  if (speaking) {
    card.classList.add('speaking');
    avatar?.classList.add('speaking');
    if (badge) { badge.className = 'user-status-badge badge-speaking'; badge.textContent = '🎙 Speaking'; }
  } else {
    card.classList.remove('speaking');
    avatar?.classList.remove('speaking');
    if (badge) { badge.className = 'user-status-badge badge-online'; badge.textContent = '● Online'; }
  }
}

function setChannelSpeaking(channelId, displayName, speaking) {
  const card       = document.getElementById(`channel-${channelId}`);
  const speakerEl  = document.getElementById(`speaker-channel-${channelId}`);
  const activityEl = card?.querySelector('.channel-activity');
  if (!card) return;

  if (speaking) {
    card.classList.add('speaking');
    activityEl?.classList.remove('hidden');
    if (speakerEl) {
      speakerEl.textContent       = displayName;
      speakerEl.dataset.speakerId = '';
      speakerEl.classList.add('active');
    }
  } else {
    card.classList.remove('speaking');
    activityEl?.classList.add('hidden');
    if (speakerEl) {
      speakerEl.textContent = 'No active transmission';
      speakerEl.classList.remove('active');
    }
  }
}